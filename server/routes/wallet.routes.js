import { sendJson, parseJsonBody } from '../utils/response.js';

async function ensureWalletInitialSync(pool) {
  try {
    const [[countInit]] = await pool.query('SELECT COUNT(*) as cnt FROM dompet_marketplace');
    if (Number(countInit?.cnt || 0) === 0) {
      await pool.query(`
        INSERT IGNORE INTO dompet_marketplace (
          kode_perusahaan, id_toko, nama_toko, saluran, id_transaksi,
          tanggal_transaksi, tipe_transaksi, deskripsi, nominal, arah,
          saldo_akhir, raw_data, dibuat_pada, diperbarui_pada
        )
        SELECT 
          'RSG',
          COALESCE(NULLIF(s.marketplace_store_id, ''), NULLIF(s.shop_cipher, ''), CAST(t.store_id AS CHAR)),
          COALESCE(s.store_name, 'Toko Marketplace'),
          COALESCE(c.code, 'marketplace'),
          t.transaction_id,
          t.transaction_date,
          COALESCE(t.type, 'Pencairan'),
          t.description,
          t.amount,
          t.direction,
          t.current_balance,
          t.raw_data,
          t.created_at,
          t.updated_at
        FROM marketplace.marketplace_wallet_transactions t
        LEFT JOIN marketplace.stores s ON t.store_id = s.id
        LEFT JOIN marketplace.channels c ON s.channel_id = c.id
      `);
    }
  } catch (eSync) {
    console.warn('[Sync Wallet to RuangMarket Error]:', eSync.message);
  }
}

export async function handleWalletRoutes(req, res, pathname, urlObj, { pool, shopeeService }) {
  // 0. GET /api/marketplace/wallet/overview - Ringkasan per toko (Saldo Dapat Ditarik + Saldo Tertahan Escrow)
  if (pathname === '/api/marketplace/wallet/overview' && req.method === 'GET') {
    try {
      await ensureWalletInitialSync(pool);

      const [storeRows] = await pool.query(`
        SELECT
          id, kode_perusahaan, saluran, nama_saluran, nama_toko,
          id_toko, logo_toko, cipher_toko, status_koneksi, kadaluarsa_pada
        FROM toko_marketplace
        ORDER BY id ASC
      `);

      const [latestBalances] = await pool.query(`
        SELECT 
          d.id_toko as store_id,
          d.nama_toko as store_name,
          d.saluran as channel,
          (
            SELECT d2.saldo_akhir 
            FROM dompet_marketplace d2 
            WHERE d2.id_toko = d.id_toko AND d2.saldo_akhir IS NOT NULL 
            ORDER BY d2.tanggal_transaksi DESC, d2.id DESC 
            LIMIT 1
          ) as latest_balance,
          MAX(d.tanggal_transaksi) as last_updated
        FROM dompet_marketplace d
        GROUP BY d.id_toko, d.nama_toko, d.saluran
      `).catch(() => [[]]);

      const balanceByShopId = new Map();
      const balanceByName = new Map();
      for (const b of (latestBalances || [])) {
        const bal = Number(b.latest_balance || 0);
        const upd = b.last_updated || null;
        const sId = String(b.store_id || '').trim();
        const sName = String(b.store_name || '').trim().toLowerCase();
        if (sId) {
          balanceByShopId.set(sId, { balance: bal, last_updated: upd });
        }
        if (sName) {
          const prev = balanceByName.get(sName);
          if (!prev || (upd && (!prev.last_updated || new Date(upd) > new Date(prev.last_updated)))) {
            balanceByName.set(sName, { balance: bal, last_updated: upd });
          }
        }
      }

      // Ambil pesanan aktif (saldo tertahan / escrow) dari pesanan_marketplace
      const [activeOrders] = await pool.query(`
        SELECT
          no_pesanan, saluran, nama_toko, nama_pembeli,
          total_harga, net_amount, status_pesanan, kurir, no_resi, waktu_pesanan
        FROM pesanan_marketplace
        WHERE UPPER(COALESCE(status_pesanan, '')) NOT IN (
          'COMPLETED', 'SELESAI', 'CANCELLED', 'CANCELED', 'BATAL',
          'DIBATALKAN', 'IN_CANCEL', 'UNPAID', 'BELUM BAYAR',
          'TO_RETURN', 'RETURN', 'RETUR', 'REFUNDED'
        )
        ORDER BY waktu_pesanan DESC, ditarik_pada DESC
      `).catch(() => [[]]);

      const escrowByChannelName = new Map();
      const escrowByName = new Map();
      for (const o of (activeOrders || [])) {
        const ch = String(o.saluran || '').trim().toLowerCase();
        const nameKey = String(o.nama_toko || '').trim().toLowerCase();
        if (!nameKey) continue;

        const netVal = Number(o.net_amount || 0);
        const totalVal = Number(o.total_harga || 0);
        const escrowVal = netVal > 0 ? netVal : totalVal;

        const orderEntry = {
          no_pesanan: o.no_pesanan,
          waktu_pesanan: o.waktu_pesanan,
          nama_pembeli: o.nama_pembeli || '-',
          status_pesanan: o.status_pesanan || '-',
          kurir: o.kurir || '-',
          no_resi: o.no_resi || '-',
          total_harga: totalVal,
          estimasi_cair: escrowVal
        };

        const ck = `${ch}_${nameKey}`;
        if (!escrowByChannelName.has(ck)) escrowByChannelName.set(ck, { total: 0, orders: [] });
        const bucketCk = escrowByChannelName.get(ck);
        bucketCk.total += escrowVal;
        bucketCk.orders.push(orderEntry);

        if (!escrowByName.has(nameKey)) escrowByName.set(nameKey, { total: 0, orders: [] });
        const bucketName = escrowByName.get(nameKey);
        bucketName.total += escrowVal;
        bucketName.orders.push(orderEntry);
      }

      let totalSaldoSiapDitarik = 0;
      let totalSaldoTertahan = 0;
      let totalPesananTertahan = 0;

      const stores = (storeRows || []).map((st) => {
        const ch = String(st.saluran || 'shopee').trim().toLowerCase();
        const shopId = String(st.id_toko || st.id || '').trim();
        const storeName = String(st.nama_toko || 'Toko Marketplace').trim();
        const nameKey = storeName.toLowerCase();

        const balInfo = balanceByShopId.get(shopId) || balanceByName.get(nameKey) || { balance: 0, last_updated: null };
        const saldoDapatDitarik = Number(balInfo.balance || 0);

        const escrowInfo = escrowByChannelName.get(`${ch}_${nameKey}`) || escrowByName.get(nameKey) || { total: 0, orders: [] };
        const saldoTertahan = Number(escrowInfo.total || 0);
        const pesananBerjalan = escrowInfo.orders.length;
        const estimasiTotalDana = saldoDapatDitarik + saldoTertahan;

        const statusStr = String(st.status_koneksi || 'Aktif (Terhubung)');
        const isExpired = /kadaluarsa|expired|putus|nonaktif/i.test(statusStr);

        totalSaldoSiapDitarik += saldoDapatDitarik;
        totalSaldoTertahan += saldoTertahan;
        totalPesananTertahan += pesananBerjalan;

        return {
          id: st.id,
          shop_id: shopId,
          store_name: storeName,
          channel: ch,
          channel_name: st.nama_saluran || (ch === 'tiktok' ? 'TikTok Shop' : 'Shopee'),
          status_koneksi: statusStr,
          is_connected: !isExpired,
          saldo_dapat_ditarik: saldoDapatDitarik,
          saldo_tertahan: saldoTertahan,
          pesanan_berjalan: pesananBerjalan,
          estimasi_total_dana: estimasiTotalDana,
          last_updated: balInfo.last_updated,
          escrow_orders: escrowInfo.orders
        };
      });

      stores.sort((a, b) => {
        if (b.estimasi_total_dana !== a.estimasi_total_dana) {
          return b.estimasi_total_dana - a.estimasi_total_dana;
        }
        if (b.saldo_dapat_ditarik !== a.saldo_dapat_ditarik) {
          return b.saldo_dapat_ditarik - a.saldo_dapat_ditarik;
        }
        return String(a.store_name).localeCompare(String(b.store_name));
      });

      sendJson(res, 200, {
        status: 'success',
        data: {
          summary: {
            total_saldo_siap_ditarik: totalSaldoSiapDitarik,
            total_saldo_tertahan: totalSaldoTertahan,
            total_pesanan_tertahan: totalPesananTertahan,
            estimasi_total_dana: totalSaldoSiapDitarik + totalSaldoTertahan,
            total_stores: stores.length
          },
          stores
        }
      });
      return true;
    } catch (err) {
      console.error('[GET /api/marketplace/wallet/overview Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0b. POST /api/marketplace/wallet/refresh - Tarik saldo & mutasi dompet real-time dari Shopee API
  if (pathname === '/api/marketplace/wallet/refresh' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req).catch(() => ({}));
      const targetStoreId = body?.store_id ? String(body.store_id).trim() : '';

      const [stores] = targetStoreId
        ? await pool.query('SELECT * FROM toko_marketplace WHERE id = ? OR id_toko = ?', [targetStoreId, targetStoreId])
        : await pool.query("SELECT * FROM toko_marketplace WHERE LOWER(saluran) = 'shopee' AND token_akses IS NOT NULL AND token_akses != ''");

      let syncedStores = 0;
      let transactionsSaved = 0;
      const errors = [];

      for (const st of (stores || [])) {
        const ch = String(st.saluran || '').toLowerCase();
        const shopId = String(st.id_toko || '').trim();
        if (ch !== 'shopee' || !/^\d+$/.test(shopId) || !st.token_akses || !shopeeService) {
          continue;
        }

        try {
          let accessToken = st.token_akses;
          let walletRes;
          try {
            walletRes = await shopeeService.getWalletTransactionList(shopId, accessToken, 30);
          } catch (apiErr) {
            if (st.token_refresh) {
              const refreshed = await shopeeService.refreshAccessToken(st.token_refresh, shopId, false).catch(() => null);
              if (refreshed?.access_token) {
                accessToken = refreshed.access_token;
                await pool.query(
                  'UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id = ?',
                  [accessToken, refreshed.refresh_token || st.token_refresh, st.id]
                ).catch(() => {});
                walletRes = await shopeeService.getWalletTransactionList(shopId, accessToken, 30);
              } else {
                throw apiErr;
              }
            } else {
              throw apiErr;
            }
          }

          const txs = walletRes?.transactions || [];
          if (txs.length > 0) {
            const rows = txs.map((t) => [
              st.kode_perusahaan || 'RSG',
              shopId,
              st.nama_toko || 'Shopee Store',
              'shopee',
              t.transaction_id,
              t.transaction_date,
              t.type,
              t.description,
              t.amount,
              t.direction,
              t.current_balance,
              t.raw_data
            ]);

            await pool.query(`
              INSERT INTO dompet_marketplace (
                kode_perusahaan, id_toko, nama_toko, saluran, id_transaksi,
                tanggal_transaksi, tipe_transaksi, deskripsi, nominal, arah,
                saldo_akhir, raw_data
              ) VALUES ?
              ON DUPLICATE KEY UPDATE
                nominal = VALUES(nominal),
                saldo_akhir = VALUES(saldo_akhir),
                deskripsi = VALUES(deskripsi),
                diperbarui_pada = CURRENT_TIMESTAMP
            `, [rows]);
            transactionsSaved += rows.length;
          }
          syncedStores++;
        } catch (storeErr) {
          errors.push({ store_name: st.nama_toko, shop_id: shopId, message: storeErr.message });
        }
      }

      sendJson(res, 200, {
        status: 'success',
        synced_stores: syncedStores,
        transactions_saved: transactionsSaved,
        errors
      });
      return true;
    } catch (err) {
      console.error('[POST /api/marketplace/wallet/refresh Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 1. GET /api/marketplace/wallet - Ambil saldo & mutasi dompet dari database ruangmarket (dompet_marketplace)
  if (pathname === '/api/marketplace/wallet' && req.method === 'GET') {
    try {
      const storeId = urlObj.searchParams.get('store_id') || 'all';
      const storeName = (urlObj.searchParams.get('store_name') || '').trim();
      const channel = (urlObj.searchParams.get('channel') || 'all').toLowerCase();
      const startDate = urlObj.searchParams.get('start_date') || '';
      const endDate = urlObj.searchParams.get('end_date') || '';
      const search = (urlObj.searchParams.get('search') || '').trim();
      const page = parseInt(urlObj.searchParams.get('page') || '1', 10);
      const limit = parseInt(urlObj.searchParams.get('limit') || '50', 10);
      const offset = (page - 1) * limit;

      await ensureWalletInitialSync(pool);

      // 2. Ambil Ringkasan Saldo per Toko (Saldo Terkini) dari dompet_marketplace (ruangmarket)
      const [latestBalances] = await pool.query(`
        SELECT 
          d.id_toko as store_id,
          d.nama_toko as store_name,
          d.saluran as channel,
          (
            SELECT d2.saldo_akhir 
            FROM dompet_marketplace d2 
            WHERE d2.id_toko = d.id_toko AND d2.saldo_akhir IS NOT NULL 
            ORDER BY d2.tanggal_transaksi DESC, d2.id DESC 
            LIMIT 1
          ) as latest_balance,
          MAX(d.tanggal_transaksi) as last_updated
        FROM dompet_marketplace d
        GROUP BY d.id_toko, d.nama_toko, d.saluran
        ORDER BY latest_balance DESC
      `).catch(err => {
        console.warn('[Wallet Summary Query Error]:', err.message);
        return [[]];
      });

      let totalSaldoSemua = 0;
      let totalSaldoShopee = 0;
      let totalSaldoTiktok = 0;

      const storesList = (latestBalances || []).map(b => {
        const bal = Number(b.latest_balance || 0);
        totalSaldoSemua += bal;
        const ch = String(b.channel || '').toLowerCase();
        if (ch.includes('shopee')) totalSaldoShopee += bal;
        if (ch.includes('tiktok')) totalSaldoTiktok += bal;

        return {
          store_id: b.store_id,
          store_name: b.store_name || 'Toko',
          channel: ch || 'marketplace',
          channel_name: ch.toUpperCase(),
          balance: bal,
          last_updated: b.last_updated
        };
      });

      // 3. Query Daftar Mutasi Wallet dari dompet_marketplace (ruangmarket)
      const whereConds = [];
      const whereParams = [];

      if (storeId !== 'all' || storeName) {
        if (storeId !== 'all' && storeName) {
          whereConds.push('(d.id_toko = ? OR LOWER(TRIM(d.nama_toko)) = LOWER(TRIM(?)))');
          whereParams.push(storeId, storeName);
        } else if (storeId !== 'all') {
          whereConds.push('(d.id_toko = ? OR LOWER(TRIM(d.nama_toko)) = LOWER(TRIM(?)))');
          whereParams.push(storeId, storeId);
        } else if (storeName) {
          whereConds.push('LOWER(TRIM(d.nama_toko)) = LOWER(TRIM(?))');
          whereParams.push(storeName);
        }
      }

      if (channel !== 'all') {
        whereConds.push('LOWER(d.saluran) = ?');
        whereParams.push(channel);
      }

      if (startDate) {
        whereConds.push('d.tanggal_transaksi >= ?');
        whereParams.push(`${startDate} 00:00:00`);
      }

      if (endDate) {
        whereConds.push('d.tanggal_transaksi <= ?');
        whereParams.push(`${endDate} 23:59:59`);
      }

      if (search) {
        whereConds.push('(d.id_transaksi LIKE ? OR d.deskripsi LIKE ? OR d.nama_toko LIKE ?)');
        const sWild = `%${search}%`;
        whereParams.push(sWild, sWild, sWild);
      }

      const whereClause = whereConds.length > 0 ? `WHERE ${whereConds.join(' AND ')}` : '';

      // Hitung total data
      const [[countRow]] = await pool.query(`
        SELECT COUNT(*) as total
        FROM dompet_marketplace d
        ${whereClause}
      `, whereParams).catch(() => [[{ total: 0 }]]);

      const totalItems = Number(countRow?.total || 0);

      // Hitung total mutasi masuk & keluar dalam filter aktif
      const [[totalsRow]] = await pool.query(`
        SELECT 
          COALESCE(SUM(CASE WHEN LOWER(d.arah) = 'in' THEN d.nominal ELSE 0 END), 0) as total_masuk,
          COALESCE(SUM(CASE WHEN LOWER(d.arah) = 'out' THEN d.nominal ELSE 0 END), 0) as total_keluar
        FROM dompet_marketplace d
        ${whereClause}
      `, whereParams).catch(() => [[{ total_masuk: 0, total_keluar: 0 }]]);

      // Ambil baris transaksi paginasi dari tabel dompet_marketplace (ruangmarket)
      const [txRows] = await pool.query(`
        SELECT 
          d.id,
          d.id_toko as store_id,
          d.nama_toko as store_name,
          d.saluran as channel,
          d.id_transaksi as transaction_id,
          d.tanggal_transaksi as transaction_date,
          d.tipe_transaksi as type,
          d.deskripsi as description,
          d.nominal as amount,
          d.arah as direction,
          d.saldo_akhir as current_balance,
          d.dibuat_pada as created_at
        FROM dompet_marketplace d
        ${whereClause}
        ORDER BY d.tanggal_transaksi DESC, d.id DESC
        LIMIT ? OFFSET ?
      `, [...whereParams, limit, offset]).catch(err => {
        console.warn('[Wallet Tx Query Error]:', err.message);
        return [[]];
      });

      sendJson(res, 200, {
        status: 'success',
        data: {
          summary: {
            total_saldo: totalSaldoSemua,
            saldo_shopee: totalSaldoShopee,
            saldo_tiktok: totalSaldoTiktok,
            total_masuk: Number(totalsRow?.total_masuk || 0),
            total_keluar: Number(totalsRow?.total_keluar || 0),
            stores: storesList
          },
          transactions: (txRows || []).map(r => ({
            id: r.id,
            store_id: r.store_id,
            store_name: r.store_name || 'Toko',
            channel: (r.channel || '').toLowerCase(),
            channel_name: (r.channel || '').toUpperCase(),
            transaction_id: r.transaction_id,
            transaction_date: r.transaction_date,
            type: r.type,
            description: r.description,
            amount: Number(r.amount || 0),
            direction: (r.direction || 'in').toLowerCase(),
            current_balance: r.current_balance !== null ? Number(r.current_balance) : null,
            created_at: r.created_at
          })),
          pagination: {
            page,
            limit,
            total_items: totalItems,
            total_pages: Math.ceil(totalItems / limit) || 1
          }
        }
      });
      return true;
    } catch (err) {
      console.error('[GET /api/marketplace/wallet Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  return false;
}
