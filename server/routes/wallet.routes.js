import { sendJson, parseJsonBody } from '../utils/response.js';

const ACTIVE_PENDING_STATUSES = [
  'READY_TO_SHIP', 'PROCESSED', 'SHIPPED', 'IN_TRANSIT',
  'DELIVERED', 'UNPAID', 'ON_HOLD', '111', '112', '114',
  'PERLU_DIKIRIM', 'DIKIRIM', 'MENUNGGU_DIKIRIM'
];

const COMPLETED_FEE_STATUSES = [
  'COMPLETED', 'SELESAI', 'DELIVERED', 'FINISHED', '122'
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatIsoDate(dateObj = new Date()) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (isNaN(d.getTime())) return formatIsoDate(new Date());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function subDaysIso(days) {
  return formatIsoDate(new Date(Date.now() - Number(days || 0) * 86400000));
}

function formatMysqlDateTime(dateObj = new Date()) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  return `${formatIsoDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function formatDateTimeSlash(val) {
  if (!val) return '-';
  const d = val instanceof Date ? val : new Date(String(val).replace(' ', 'T'));
  if (isNaN(d.getTime())) return String(val);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseFinancialBreakdown(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }
  return null;
}

function mapCompanyToTenantId(code) {
  const c = String(code || 'RSG').toUpperCase();
  if (c === 'EMR') return 1;
  if (c === 'DEMO') return 3;
  return 2; // RSG default
}

function calculateDynamicFeeRatio(completedRows, baseFeeRatio) {
  if (!Array.isArray(completedRows) || completedRows.length === 0) {
    return baseFeeRatio;
  }

  let totalGross = 0;
  let totalDeductions = 0;

  for (const ord of completedRows) {
    const gross = Number(ord.total_amount || 0);
    if (gross <= 0) continue;

    let escrowAmt = 0;
    const fb = parseFinancialBreakdown(ord.financial_breakdown);
    if (fb && typeof fb === 'object') {
      escrowAmt = Number(
        fb.escrow_amount_after_adjustment ??
        fb.escrow_amount ??
        fb.settlement_amount ??
        0
      );
    }

    const netAmt = Number(ord.net_amount || 0);
    if (escrowAmt <= 0 && netAmt > 0 && netAmt < gross) {
      escrowAmt = netAmt;
    }

    const mktFee = Number(ord.marketplace_fee || 0);
    if (escrowAmt > 0 && gross > escrowAmt) {
      totalGross += gross;
      totalDeductions += (gross - escrowAmt);
    } else if (mktFee > 0 && mktFee < gross) {
      totalGross += gross;
      totalDeductions += mktFee;
    }
  }

  if (totalGross > 0) {
    const calcRatio = totalDeductions / totalGross;
    if (calcRatio >= 0.05 && calcRatio <= 0.40) {
      return calcRatio;
    }
  }

  return baseFeeRatio;
}

function calculateOrderPendingAmounts(ord, feeRatio) {
  const gross = Number(ord.total_amount || 0);
  let escrowEstimate = 0;
  let feeEstimate = 0;

  const fb = parseFinancialBreakdown(ord.financial_breakdown);
  if (fb && typeof fb === 'object') {
    escrowEstimate = Number(
      fb.escrow_amount_after_adjustment ??
      fb.escrow_amount ??
      fb.settlement_amount ??
      0
    );
  }

  const netAmt = Number(ord.net_amount || 0);
  if (escrowEstimate <= 0 && netAmt > 0) {
    escrowEstimate = netAmt;
  }

  if (escrowEstimate <= 0) {
    const mktFee = Number(ord.marketplace_fee || 0);
    if (mktFee > 0) {
      feeEstimate = mktFee;
      escrowEstimate = Math.max(0, gross - feeEstimate);
    } else {
      feeEstimate = Math.round(gross * feeRatio * 100) / 100;
      escrowEstimate = Math.max(0, gross - feeEstimate);
    }
  } else {
    feeEstimate = Math.max(0, gross - escrowEstimate);
  }

  return {
    gross_amount: gross,
    fee_amount: feeEstimate,
    pending_amount: escrowEstimate
  };
}

/**
 * Resolve toko dari toko_marketplace dan pasangkan dengan store_id Laravel secara STRICT per channel.
 */
async function resolveStoresWithLaravelIds(pool, laravelPool, companyCode = 'RSG') {
  const cleanCompany = String(companyCode || 'RSG').trim().toUpperCase();
  const [storeRows] = await pool.query(`
    SELECT
      id, kode_perusahaan, saluran, nama_saluran, nama_toko,
      id_toko, logo_toko, cipher_toko, token_akses, token_refresh,
      status_koneksi, kadaluarsa_pada
    FROM toko_marketplace
    WHERE LOWER(saluran) IN ('shopee', 'tiktok')
      AND (? = 'ALL' OR UPPER(COALESCE(NULLIF(kode_perusahaan, ''), 'RSG')) = ?)
    ORDER BY id ASC
  `, [cleanCompany, cleanCompany]);

  let laravelStores = [];
  if (laravelPool) {
    try {
      const [rows] = await laravelPool.query(`
        SELECT
          s.id, s.tenant_id, s.store_name, s.marketplace_store_id,
          s.shop_cipher, s.access_token, s.refresh_token, s.status,
          LOWER(COALESCE(c.code, 'shopee')) AS channel_code,
          c.name AS channel_name
        FROM stores s
        LEFT JOIN channels c ON s.channel_id = c.id
        WHERE LOWER(COALESCE(c.code, '')) IN ('shopee', 'tiktok')
      `);
      laravelStores = rows || [];
    } catch (eLrv) {
      console.warn('[Wallet] Gagal membaca marketplace.stores:', eLrv.message);
    }
  }

  const lrvById = new Map();
  const lrvByChannelExtId = new Map();
  const lrvByChannelCipher = new Map();
  const lrvByChannelName = new Map();

  for (const ls of laravelStores) {
    const ch = String(ls.channel_code || '').trim().toLowerCase();
    lrvById.set(Number(ls.id), ls);

    const extId = String(ls.marketplace_store_id || '').trim();
    if (extId) lrvByChannelExtId.set(`${ch}_${extId}`, ls);

    const cipher = String(ls.shop_cipher || '').trim();
    if (cipher) lrvByChannelCipher.set(`${ch}_${cipher}`, ls);

    const nm = String(ls.store_name || '').trim().toLowerCase();
    if (nm) lrvByChannelName.set(`${ch}_${nm}`, ls);
  }

  const resolved = (storeRows || []).map((st) => {
    const ch = String(st.saluran || 'shopee').trim().toLowerCase();
    const shopId = String(st.id_toko || st.id || '').trim();
    const cipherToko = String(st.cipher_toko || '').trim();
    const storeName = String(st.nama_toko || 'Toko Marketplace').trim();
    const nameKey = storeName.toLowerCase();

    let matchedLrv = null;

    // 1. Cocokkan ID format tk_{channel}_{id}
    const idMatch = String(st.id || '').match(/^tk_(shopee|tiktok)_(\d+)$/i);
    if (idMatch && idMatch[1].toLowerCase() === ch) {
      const cand = lrvById.get(Number(idMatch[2]));
      if (cand && String(cand.channel_code || '').toLowerCase() === ch) {
        matchedLrv = cand;
      }
    }

    // 2. Cocokkan marketplace_store_id atau shop_cipher pada channel yang sama
    if (!matchedLrv && shopId) {
      matchedLrv = lrvByChannelExtId.get(`${ch}_${shopId}`) || lrvByChannelCipher.get(`${ch}_${shopId}`) || null;
    }
    if (!matchedLrv && cipherToko) {
      matchedLrv = lrvByChannelCipher.get(`${ch}_${cipherToko}`) || lrvByChannelExtId.get(`${ch}_${cipherToko}`) || null;
    }

    // 3. Cocokkan nama_toko pada channel yang sama (TIDAK pernah lintas channel)
    if (!matchedLrv && nameKey) {
      matchedLrv = lrvByChannelName.get(`${ch}_${nameKey}`) || null;
    }

    const statusStr = String(st.status_koneksi || matchedLrv?.status || 'Aktif (Terhubung)');
    const isExpired = /kadaluarsa|expired|putus|nonaktif|disconnected/i.test(statusStr);

    return {
      id: st.id,
      laravel_store_id: matchedLrv ? Number(matchedLrv.id) : null,
      laravel_tenant_id: matchedLrv ? Number(matchedLrv.tenant_id || 2) : mapCompanyToTenantId(st.kode_perusahaan),
      kode_perusahaan: st.kode_perusahaan || 'RSG',
      shop_id: shopId,
      cipher_toko: cipherToko || (matchedLrv?.shop_cipher || ''),
      store_name: storeName,
      channel: ch,
      channel_name: st.nama_saluran || matchedLrv?.channel_name || (ch === 'tiktok' ? 'TikTok Shop' : 'Shopee'),
      status_koneksi: statusStr,
      is_connected: !isExpired,
      token_akses: matchedLrv?.access_token || st.token_akses || '',
      token_refresh: matchedLrv?.refresh_token || st.token_refresh || ''
    };
  });

  resolved.sort((a, b) => {
    const aHas = a.laravel_store_id !== null;
    const bHas = b.laravel_store_id !== null;
    if (aHas && bHas && a.laravel_store_id !== b.laravel_store_id) {
      return a.laravel_store_id - b.laravel_store_id;
    }
    if (aHas !== bHas) return aHas ? -1 : 1;
    return String(a.id).localeCompare(String(b.id));
  });

  return resolved;
}

/**
 * Helper terpusat meniru V2\SaldoMarketplaceController::getPendingOrdersData().
 */
async function getPendingOrdersData(laravelPool, pool, store, opts = {}) {
  const dateFrom = (opts.dateFrom || '').trim() || subDaysIso(60);
  const dateTo = (opts.dateTo || '').trim() || subDaysIso(0);
  const search = (opts.search || '').trim();
  const statusFilter = (opts.statusFilter || '').trim();

  const isTiktok = store.channel === 'tiktok';
  const baseFeeRatio = isTiktok ? 0.1350 : 0.2300;
  let feeRatio = baseFeeRatio;

  const activePlaceholders = ACTIVE_PENDING_STATUSES.map(() => '?').join(',');
  const completedPlaceholders = COMPLETED_FEE_STATUSES.map(() => '?').join(',');
  const rangeStart = `${dateFrom} 00:00:00`;
  const rangeEnd = `${dateTo} 23:59:59`;

  // Primary: baca langsung dari database Laravel (marketplace.orders) jika laravel_store_id tersedia
  if (laravelPool && store.laravel_store_id) {
    try {
      const [recentCompleted] = await laravelPool.query(`
        SELECT total_amount, marketplace_fee, net_amount, financial_breakdown
        FROM orders
        WHERE store_id = ?
          AND order_status IN (${completedPlaceholders})
          AND total_amount > 0
          AND order_date >= DATE_SUB(NOW(), INTERVAL 60 DAY)
        LIMIT 50
      `, [store.laravel_store_id, ...COMPLETED_FEE_STATUSES]);

      feeRatio = calculateDynamicFeeRatio(recentCompleted, baseFeeRatio);

      const [availRows] = await laravelPool.query(`
        SELECT DISTINCT order_status
        FROM orders
        WHERE store_id = ?
          AND order_status IN (${activePlaceholders})
      `, [store.laravel_store_id, ...ACTIVE_PENDING_STATUSES]);

      const availableStatuses = (availRows || []).map(r => r.order_status).filter(Boolean);

      const conds = [
        'store_id = ?',
        `order_status IN (${activePlaceholders})`,
        'order_date BETWEEN ? AND ?'
      ];
      const params = [store.laravel_store_id, ...ACTIVE_PENDING_STATUSES, rangeStart, rangeEnd];

      if (statusFilter) {
        conds.push('order_status = ?');
        params.push(statusFilter);
      }

      if (search) {
        const sLike = `%${search}%`;
        conds.push('(order_marketplace_id LIKE ? OR invoice_number LIKE ? OR tracking_number LIKE ? OR buyer_name LIKE ?)');
        params.push(sLike, sLike, sLike, sLike);
      }

      const [orderRows] = await laravelPool.query(`
        SELECT
          id, order_marketplace_id, invoice_number, buyer_name,
          order_status, courier, tracking_number, order_date,
          total_amount, marketplace_fee, net_amount, financial_breakdown
        FROM orders
        WHERE ${conds.join(' AND ')}
        ORDER BY order_date DESC
      `, params);

      let totalPendingAmount = 0;
      let totalGrossAmount = 0;
      let totalFeeAmount = 0;

      const orders = (orderRows || []).map((ord) => {
        const calc = calculateOrderPendingAmounts(ord, feeRatio);
        totalGrossAmount += calc.gross_amount;
        totalFeeAmount += calc.fee_amount;
        totalPendingAmount += calc.pending_amount;

        return {
          id: ord.id,
          no_pesanan: ord.order_marketplace_id || ord.invoice_number || `ORD-${ord.id}`,
          invoice_number: ord.invoice_number || '',
          nama_pembeli: ord.buyer_name || '-',
          status_pesanan: ord.order_status || '-',
          kurir: ord.courier || '-',
          no_resi: ord.tracking_number || '-',
          waktu_pesanan: ord.order_date,
          date_formatted: formatDateTimeSlash(ord.order_date),
          gross_amount: calc.gross_amount,
          fee_amount: calc.fee_amount,
          pending_amount: calc.pending_amount
        };
      });

      return {
        pending_balance: totalPendingAmount,
        pending_count: orders.length,
        total_gross: totalGrossAmount,
        total_fee: totalFeeAmount,
        fee_ratio: feeRatio,
        available_statuses: availableStatuses,
        orders
      };
    } catch (eLrv) {
      console.warn(`[Wallet] Fallback pesanan_marketplace untuk store ${store.store_name} (${store.channel}):`, eLrv.message);
    }
  }

  // Fallback: tabel lokal ruangmarket.pesanan_marketplace (strict filter per channel + nama_toko)
  const storeNameLower = store.store_name.toLowerCase();
  const [recentLocalCompleted] = await pool.query(`
    SELECT total_harga AS total_amount, marketplace_fee, net_amount, NULL AS financial_breakdown
    FROM pesanan_marketplace
    WHERE LOWER(saluran) = ?
      AND LOWER(TRIM(nama_toko)) = ?
      AND UPPER(status_pesanan) IN (${completedPlaceholders})
      AND total_harga > 0
      AND COALESCE(waktu_pesanan, ditarik_pada) >= DATE_SUB(NOW(), INTERVAL 60 DAY)
    LIMIT 50
  `, [store.channel, storeNameLower, ...COMPLETED_FEE_STATUSES]).catch(() => [[]]);

  feeRatio = calculateDynamicFeeRatio(recentLocalCompleted, baseFeeRatio);

  const [availLocalRows] = await pool.query(`
    SELECT DISTINCT status_pesanan
    FROM pesanan_marketplace
    WHERE LOWER(saluran) = ?
      AND LOWER(TRIM(nama_toko)) = ?
      AND UPPER(status_pesanan) IN (${activePlaceholders})
  `, [store.channel, storeNameLower, ...ACTIVE_PENDING_STATUSES]).catch(() => [[]]);

  const availableStatuses = (availLocalRows || []).map(r => r.status_pesanan).filter(Boolean);

  const conds = [
    'LOWER(saluran) = ?',
    'LOWER(TRIM(nama_toko)) = ?',
    `UPPER(status_pesanan) IN (${activePlaceholders})`,
    'COALESCE(waktu_pesanan, ditarik_pada) BETWEEN ? AND ?'
  ];
  const params = [store.channel, storeNameLower, ...ACTIVE_PENDING_STATUSES, rangeStart, rangeEnd];

  if (statusFilter) {
    conds.push('UPPER(status_pesanan) = UPPER(?)');
    params.push(statusFilter);
  }
  if (search) {
    const sLike = `%${search}%`;
    conds.push('(no_pesanan LIKE ? OR no_resi LIKE ? OR nama_pembeli LIKE ?)');
    params.push(sLike, sLike, sLike);
  }

  const [localOrders] = await pool.query(`
    SELECT
      id, no_pesanan, nama_pembeli, status_pesanan, kurir, no_resi,
      COALESCE(waktu_pesanan, ditarik_pada) AS order_date,
      total_harga AS total_amount, marketplace_fee, net_amount, NULL AS financial_breakdown
    FROM pesanan_marketplace
    WHERE ${conds.join(' AND ')}
    ORDER BY COALESCE(waktu_pesanan, ditarik_pada) DESC
  `, params).catch(() => [[]]);

  let totalPendingAmount = 0;
  let totalGrossAmount = 0;
  let totalFeeAmount = 0;

  const orders = (localOrders || []).map((ord) => {
    const calc = calculateOrderPendingAmounts(ord, feeRatio);
    totalGrossAmount += calc.gross_amount;
    totalFeeAmount += calc.fee_amount;
    totalPendingAmount += calc.pending_amount;

    return {
      id: ord.id,
      no_pesanan: ord.no_pesanan || '-',
      invoice_number: '',
      nama_pembeli: ord.nama_pembeli || '-',
      status_pesanan: ord.status_pesanan || '-',
      kurir: ord.kurir || '-',
      no_resi: ord.no_resi || '-',
      waktu_pesanan: ord.order_date,
      date_formatted: formatDateTimeSlash(ord.order_date),
      gross_amount: calc.gross_amount,
      fee_amount: calc.fee_amount,
      pending_amount: calc.pending_amount
    };
  });

  return {
    pending_balance: totalPendingAmount,
    pending_count: orders.length,
    total_gross: totalGrossAmount,
    total_fee: totalFeeAmount,
    fee_ratio: feeRatio,
    available_statuses: availableStatuses,
    orders
  };
}

/**
 * Ambil saldo dompet terkini per toko (prioritas marketplace.marketplace_wallet_transactions,
 * fallback dompet_marketplace strict berdasarkan id_toko + channel).
 */
async function getLatestWalletBalanceForStore(laravelPool, pool, store) {
  if (laravelPool && store.laravel_store_id) {
    try {
      const [rows] = await laravelPool.query(`
        SELECT current_balance, transaction_date
        FROM marketplace_wallet_transactions
        WHERE store_id = ? AND current_balance IS NOT NULL
        ORDER BY transaction_date DESC, id DESC
        LIMIT 1
      `, [store.laravel_store_id]);

      if (rows && rows.length > 0) {
        let bal = Number(rows[0].current_balance || 0);
        if (store.channel === 'tiktok' && bal < 0) bal = 0;
        return { balance: bal, last_updated: rows[0].transaction_date || null };
      }
    } catch (_) {}
  }

  const keys = [store.shop_id, store.cipher_toko].filter(Boolean);
  if (keys.length > 0) {
    const ph = keys.map(() => '?').join(',');
    const [localRows] = await pool.query(`
      SELECT saldo_akhir, tanggal_transaksi
      FROM dompet_marketplace
      WHERE LOWER(saluran) = ?
        AND id_toko IN (${ph})
        AND saldo_akhir IS NOT NULL
      ORDER BY tanggal_transaksi DESC, id DESC
      LIMIT 1
    `, [store.channel, ...keys]).catch(() => [[]]);

    if (localRows && localRows.length > 0) {
      let bal = Number(localRows[0].saldo_akhir || 0);
      if (store.channel === 'tiktok' && bal < 0) bal = 0;
      return { balance: bal, last_updated: localRows[0].tanggal_transaksi || null };
    }
  }

  return { balance: 0, last_updated: null };
}

function findMatchingStore(stores, { storeId, laravelStoreId, channel }) {
  const ch = String(channel || '').trim().toLowerCase();
  const sId = String(storeId || '').trim();
  const lrvId = laravelStoreId ? Number(laravelStoreId) : null;

  if (lrvId) {
    const byLrv = stores.find(s => s.laravel_store_id === lrvId && (!ch || s.channel === ch));
    if (byLrv) return byLrv;
  }

  if (sId && sId !== 'all') {
    const matches = stores.filter(s =>
      String(s.id) === sId ||
      String(s.shop_id) === sId ||
      (s.cipher_toko && String(s.cipher_toko) === sId) ||
      (s.laravel_store_id && String(s.laravel_store_id) === sId)
    );
    if (ch) {
      const exactCh = matches.find(s => s.channel === ch);
      if (exactCh) return exactCh;
    }
    if (matches.length > 0) return matches[0];
  }

  return null;
}

async function saveTransactionsToStores(pool, laravelPool, store, txs) {
  if (!Array.isArray(txs) || txs.length === 0) return 0;

  // 1. Simpan ke ruangmarket.dompet_marketplace
  const rmRows = txs.map(t => [
    store.kode_perusahaan || 'RSG',
    store.shop_id || store.cipher_toko || store.id,
    store.store_name || 'Toko Marketplace',
    store.channel,
    t.transaction_id,
    t.transaction_date,
    t.type,
    t.description,
    t.amount,
    t.direction,
    t.current_balance,
    typeof t.raw_data === 'string' ? t.raw_data : JSON.stringify(t.raw_data || {})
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
      tipe_transaksi = VALUES(tipe_transaksi),
      arah = VALUES(arah),
      diperbarui_pada = CURRENT_TIMESTAMP
  `, [rmRows]);

  // 2. Sinkronkan ke marketplace.marketplace_wallet_transactions agar V2 & RuangMarket selalu identik
  if (laravelPool && store.laravel_store_id) {
    try {
      for (const t of txs) {
        const rawJson = typeof t.raw_data === 'string' ? t.raw_data : JSON.stringify(t.raw_data || {});
        const [existing] = await laravelPool.query(
          'SELECT id FROM marketplace_wallet_transactions WHERE store_id = ? AND transaction_id = ? LIMIT 1',
          [store.laravel_store_id, t.transaction_id]
        );
        if (existing && existing.length > 0) {
          await laravelPool.query(`
            UPDATE marketplace_wallet_transactions
            SET transaction_date = ?, type = ?, description = ?, amount = ?, direction = ?,
                current_balance = ?, raw_data = ?, updated_at = NOW()
            WHERE id = ?
          `, [
            t.transaction_date, t.type, t.description, t.amount, t.direction,
            t.current_balance, rawJson, existing[0].id
          ]);
        } else {
          await laravelPool.query(`
            INSERT INTO marketplace_wallet_transactions (
              tenant_id, store_id, transaction_id, transaction_date,
              type, description, amount, direction, current_balance, raw_data,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
          `, [
            store.laravel_tenant_id || 2, store.laravel_store_id, t.transaction_id,
            t.transaction_date, t.type, t.description, t.amount, t.direction,
            t.current_balance, rawJson
          ]);
        }
      }
    } catch (eLrvSave) {
      console.warn(`[Wallet] Gagal sync ke marketplace_wallet_transactions (${store.store_name}):`, eLrvSave.message);
    }
  }

  return rmRows.length;
}

export async function handleWalletRoutes(req, res, pathname, urlObj, { pool, laravelPool, shopeeService, tiktokService }) {
  // 0. GET /api/marketplace/wallet/overview - Ringkasan per toko identik Laravel V2 SaldoMarketplaceController::index
  if (pathname === '/api/marketplace/wallet/overview' && req.method === 'GET') {
    try {
      const company = urlObj.searchParams.get('company') || 'RSG';
      const stores = await resolveStoresWithLaravelIds(pool, laravelPool, company);

      const results = [];
      const BATCH_SIZE = 6;
      for (let i = 0; i < stores.length; i += BATCH_SIZE) {
        const chunk = stores.slice(i, i + BATCH_SIZE);
        const chunkData = await Promise.all(
          chunk.map(async (st) => {
            const [balInfo, pendingInfo] = await Promise.all([
              getLatestWalletBalanceForStore(laravelPool, pool, st),
              getPendingOrdersData(laravelPool, pool, st)
            ]);

            const saldoDapatDitarik = Number(balInfo.balance || 0);
            const saldoTertahan = Number(pendingInfo.pending_balance || 0);
            const pesananBerjalan = Number(pendingInfo.pending_count || 0);
            const estimasiTotalDana = saldoDapatDitarik + saldoTertahan;

            return {
              id: st.id,
              laravel_store_id: st.laravel_store_id,
              shop_id: st.shop_id,
              store_name: st.store_name,
              channel: st.channel,
              channel_name: st.channel_name,
              status_koneksi: st.status_koneksi,
              is_connected: st.is_connected,
              saldo_dapat_ditarik: saldoDapatDitarik,
              saldo_tertahan: saldoTertahan,
              pesanan_berjalan: pesananBerjalan,
              total_gross: Number(pendingInfo.total_gross || 0),
              total_fee: Number(pendingInfo.total_fee || 0),
              fee_ratio: Number(pendingInfo.fee_ratio || 0),
              estimasi_total_dana: estimasiTotalDana,
              last_updated: balInfo.last_updated
            };
          })
        );
        results.push(...chunkData);
      }

      let totalSaldoSiapDitarik = 0;
      let totalSaldoTertahan = 0;
      let totalPesananTertahan = 0;
      for (const r of results) {
        totalSaldoSiapDitarik += r.saldo_dapat_ditarik;
        totalSaldoTertahan += r.saldo_tertahan;
        totalPesananTertahan += r.pesanan_berjalan;
      }

      sendJson(res, 200, {
        status: 'success',
        data: {
          summary: {
            total_saldo_siap_ditarik: totalSaldoSiapDitarik,
            total_saldo_tertahan: totalSaldoTertahan,
            total_pesanan_tertahan: totalPesananTertahan,
            estimasi_total_dana: totalSaldoSiapDitarik + totalSaldoTertahan,
            total_stores: results.length
          },
          stores: results
        }
      });
      return true;
    } catch (err) {
      console.error('[GET /api/marketplace/wallet/overview Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0a. GET /api/marketplace/wallet/pending - Rincian Saldo Tertahan per Toko (identik Laravel V2 /saldo-marketplace/{store}/pending)
  if (pathname === '/api/marketplace/wallet/pending' && req.method === 'GET') {
    try {
      const company = urlObj.searchParams.get('company') || 'ALL';
      const storeId = urlObj.searchParams.get('store_id') || '';
      const laravelStoreId = urlObj.searchParams.get('laravel_store_id') || '';
      const channel = urlObj.searchParams.get('channel') || '';
      const dateFrom = urlObj.searchParams.get('date_from') || subDaysIso(60);
      const dateTo = urlObj.searchParams.get('date_to') || subDaysIso(0);
      const statusFilter = urlObj.searchParams.get('status') || '';
      const search = urlObj.searchParams.get('search') || '';

      const stores = await resolveStoresWithLaravelIds(pool, laravelPool, company);
      const targetStore = findMatchingStore(stores, { storeId, laravelStoreId, channel });

      if (!targetStore) {
        sendJson(res, 404, { status: 'error', message: 'Toko marketplace tidak ditemukan' });
        return true;
      }

      const pendingData = await getPendingOrdersData(laravelPool, pool, targetStore, {
        dateFrom,
        dateTo,
        statusFilter,
        search
      });

      sendJson(res, 200, {
        status: 'success',
        data: {
          store: {
            id: targetStore.id,
            laravel_store_id: targetStore.laravel_store_id,
            shop_id: targetStore.shop_id,
            store_name: targetStore.store_name,
            channel: targetStore.channel,
            channel_name: targetStore.channel_name
          },
          filters: {
            date_from: dateFrom,
            date_to: dateTo,
            status: statusFilter,
            search
          },
          summary: {
            pending_balance: pendingData.pending_balance,
            pending_count: pendingData.pending_count,
            total_gross: pendingData.total_gross,
            total_fee: pendingData.total_fee,
            fee_ratio: pendingData.fee_ratio
          },
          available_statuses: pendingData.available_statuses,
          orders: pendingData.orders
        }
      });
      return true;
    } catch (err) {
      console.error('[GET /api/marketplace/wallet/pending Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0b. POST /api/marketplace/wallet/refresh - Tarik saldo & mutasi dompet real-time (Shopee + TikTok)
  if (pathname === '/api/marketplace/wallet/refresh' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req).catch(() => ({}));
      const storeId = body?.store_id ? String(body.store_id).trim() : '';
      const laravelStoreId = body?.laravel_store_id ? String(body.laravel_store_id).trim() : '';
      const channel = body?.channel ? String(body.channel).trim().toLowerCase() : '';
      const days = Number(body?.days || 30);

      const stores = await resolveStoresWithLaravelIds(pool, laravelPool, 'ALL');
      let targets = stores;

      if (storeId || laravelStoreId) {
        const matched = findMatchingStore(stores, { storeId, laravelStoreId, channel });
        targets = matched ? [matched] : [];
      } else {
        targets = stores.filter(s => s.is_connected && Boolean(s.token_akses));
      }

      let syncedStores = 0;
      let transactionsSaved = 0;
      const errors = [];

      for (const st of targets) {
        if (!st.token_akses) continue;

        try {
          if (st.channel === 'shopee' && shopeeService && /^\d+$/.test(st.shop_id)) {
            let accessToken = st.token_akses;
            let walletRes;

            try {
              walletRes = await shopeeService.getWalletTransactionList(st.shop_id, accessToken, 100, { days });
            } catch (apiErr) {
              if (st.token_refresh) {
                const refreshed = await shopeeService.refreshAccessToken(st.token_refresh, st.shop_id, false).catch(() => null);
                if (refreshed?.access_token) {
                  accessToken = refreshed.access_token;
                  await pool.query(
                    'UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id = ?',
                    [accessToken, refreshed.refresh_token || st.token_refresh, st.id]
                  ).catch(() => {});
                  walletRes = await shopeeService.getWalletTransactionList(st.shop_id, accessToken, 100, { days });
                } else {
                  throw apiErr;
                }
              } else {
                throw apiErr;
              }
            }

            let txs = walletRes?.transactions || [];
            if (txs.length === 0) {
              const balRes = await shopeeService.getWalletBalance(st.shop_id, accessToken).catch(() => null);
              const bal = Number(balRes?.withdraw_balance ?? balRes?.current_balance ?? 0);
              if (balRes && (balRes.current_balance !== undefined || balRes.withdraw_balance !== undefined)) {
                txs = [{
                  transaction_id: `BAL-SYNC-${st.shop_id}-${formatIsoDate()}`,
                  transaction_date: formatMysqlDateTime(),
                  type: 'Penyesuaian Saldo',
                  description: 'Sinkronisasi Saldo Dompet Shopee',
                  amount: 0,
                  direction: 'in',
                  current_balance: bal,
                  raw_data: balRes
                }];
              }
            }

            transactionsSaved += await saveTransactionsToStores(pool, laravelPool, st, txs);
            syncedStores++;
          } else if (st.channel === 'tiktok' && tiktokService) {
            const cipher = st.cipher_toko || st.shop_id;
            if (!cipher) continue;

            let accessToken = st.token_akses;
            const nowTs = Math.floor(Date.now() / 1000);
            const startTs = nowTs - days * 86400;

            const fetchTiktokWithRetry = async () => {
              // 1. Statements untuk perkaya deskripsi
              const statementsMap = new Map();
              const chunkSec = 30 * 86400;
              for (let cur = startTs; cur < nowTs; cur += chunkSec) {
                const endCur = Math.min(cur + chunkSec - 1, nowTs);
                const sRes = await tiktokService.getFinanceTransactions(accessToken, cipher, cur, endCur).catch(() => ({}));
                const sList = sRes?.statement_list || sRes?.statements || [];
                for (const sItem of sList) {
                  if (sItem?.payment_id) statementsMap.set(String(sItem.payment_id), sItem);
                }
              }

              // 2. Withdrawals & settlements
              const allW = [];
              let pageToken = '';
              let pageGuard = 0;
              do {
                pageGuard++;
                const wRes = await tiktokService.getWithdrawalTransactions(accessToken, cipher, startTs, nowTs, pageToken);
                const wList = wRes?.withdrawals || [];
                if (wList.length === 0) break;
                allW.push(...wList);
                pageToken = wRes?.next_page_token || '';
              } while (pageToken && pageGuard < 20);

              return { statementsMap, allW };
            };

            let ttData;
            try {
              ttData = await fetchTiktokWithRetry();
            } catch (ttErr) {
              if (st.token_refresh) {
                const refreshed = await tiktokService.refreshAccessToken(st.token_refresh).catch(() => null);
                if (refreshed?.access_token) {
                  accessToken = refreshed.access_token;
                  await pool.query(
                    'UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id = ?',
                    [accessToken, refreshed.refresh_token || st.token_refresh, st.id]
                  ).catch(() => {});
                  ttData = await fetchTiktokWithRetry();
                } else {
                  throw ttErr;
                }
              } else {
                throw ttErr;
              }
            }

            const { statementsMap, allW } = ttData;
            allW.sort((a, b) => Number(a.create_time || 0) - Number(b.create_time || 0));

            let prevBalance = 0;
            if (allW.length > 0 && laravelPool && st.laravel_store_id) {
              const firstDate = formatMysqlDateTime(new Date(Number(allW[0].create_time || 0) * 1000));
              const [[prevRow]] = await laravelPool.query(`
                SELECT current_balance FROM marketplace_wallet_transactions
                WHERE store_id = ? AND transaction_date < ?
                ORDER BY transaction_date DESC, id DESC LIMIT 1
              `, [st.laravel_store_id, firstDate]).catch(() => [[null]]);
              prevBalance = Number(prevRow?.current_balance || 0);
            }

            let runningSum = prevBalance;
            const rawTxs = allW.map((w) => {
              const wId = String(w.id);
              const wType = String(w.type || '');
              const wAmount = Math.abs(Number(w.amount || 0));
              const wStatus = w.status || '—';
              const txDate = formatMysqlDateTime(new Date(Number(w.create_time || 0) * 1000));

              let type = wType;
              let direction = 'in';
              let desc = '';

              if (wType === 'SETTLE') {
                type = 'Earnings';
                direction = 'in';
                runningSum += wAmount;
                desc = `Earnings (Dana Bersih Settlement) | Status: ${wStatus}`;
                const stmt = statementsMap.get(wId);
                if (stmt) {
                  const rev = Number(stmt.revenue_amount || 0);
                  const fee = Number(stmt.fee_amount || 0);
                  const adj = Number(stmt.adjustment_amount || 0);
                  if (rev !== 0) desc += ` | Revenue: Rp ${Math.abs(rev).toLocaleString('id-ID')}`;
                  if (fee !== 0) desc += ` | Fee: Rp ${Math.abs(fee).toLocaleString('id-ID')}`;
                  if (adj !== 0) desc += ` | Adj: Rp ${Math.abs(adj).toLocaleString('id-ID')}`;
                }
              } else if (wType === 'WITHDRAW') {
                type = 'Penarikan Dana';
                direction = 'out';
                runningSum -= wAmount;
                desc = `Transfer Dana Bersih ke Rekening Bank | Status: ${wStatus}`;
              } else if (wType === 'TRANSFER') {
                type = 'Transfer';
                direction = 'out';
                runningSum -= wAmount;
                desc = `Transfer Saldo TikTok Shop | Status: ${wStatus}`;
              } else if (wType === 'REVERSE') {
                type = 'Penyesuaian';
                direction = 'in';
                runningSum += wAmount;
                desc = `Reversal (Penarikan Dana Gagal/Retur) | Status: ${wStatus}`;
              } else {
                const isNeg = Number(w.amount || 0) < 0 || String(wStatus).toLowerCase().includes('deduct');
                type = wType === 'ADJUSTMENT' ? 'Penyesuaian' : (wType || 'Transaksi');
                direction = isNeg ? 'out' : 'in';
                runningSum += direction === 'in' ? wAmount : -wAmount;
                desc = `Transaksi (${wType || 'Lainnya'}) | Status: ${wStatus}`;
              }

              return {
                transaction_id: wId,
                transaction_date: txDate,
                type,
                description: desc,
                amount: wAmount,
                direction,
                current_balance: runningSum,
                raw_data: w
              };
            });

            // Normalisasi agar saldo tidak minus
            const minBal = rawTxs.reduce((m, t) => Math.min(m, t.current_balance), 0);
            const offset = minBal < 0 ? Math.abs(minBal) : 0;
            const normalizedTxs = rawTxs.map(t => ({
              ...t,
              current_balance: Math.max(0, t.current_balance + offset)
            }));

            transactionsSaved += await saveTransactionsToStores(pool, laravelPool, st, normalizedTxs);
            syncedStores++;
          }
        } catch (storeErr) {
          errors.push({ store_name: st.store_name, channel: st.channel, shop_id: st.shop_id, message: storeErr.message });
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

  // 1. GET /api/marketplace/wallet - Mutasi dompet per toko (prioritas marketplace.marketplace_wallet_transactions)
  if (pathname === '/api/marketplace/wallet' && req.method === 'GET') {
    try {
      const storeId = urlObj.searchParams.get('store_id') || 'all';
      const laravelStoreIdParam = urlObj.searchParams.get('laravel_store_id') || '';
      const channel = (urlObj.searchParams.get('channel') || 'all').toLowerCase();
      const startDate = urlObj.searchParams.get('start_date') || '';
      const endDate = urlObj.searchParams.get('end_date') || '';
      const search = (urlObj.searchParams.get('search') || '').trim();
      const page = Math.max(1, parseInt(urlObj.searchParams.get('page') || '1', 10));
      const limit = Math.max(1, parseInt(urlObj.searchParams.get('limit') || '50', 10));
      const offset = (page - 1) * limit;

      const stores = await resolveStoresWithLaravelIds(pool, laravelPool, 'ALL');
      const targetStore = findMatchingStore(stores, {
        storeId,
        laravelStoreId: laravelStoreIdParam,
        channel: channel === 'all' ? '' : channel
      });

      // Primary: baca dari marketplace.marketplace_wallet_transactions apabila toko punya laravel_store_id
      if (laravelPool && targetStore && targetStore.laravel_store_id) {
        try {
          const conds = ['t.store_id = ?'];
          const params = [targetStore.laravel_store_id];

          if (startDate) {
            conds.push('t.transaction_date >= ?');
            params.push(`${startDate} 00:00:00`);
          }
          if (endDate) {
            conds.push('t.transaction_date <= ?');
            params.push(`${endDate} 23:59:59`);
          }
          if (search) {
            const sWild = `%${search}%`;
            conds.push('(t.transaction_id LIKE ? OR t.description LIKE ? OR t.type LIKE ?)');
            params.push(sWild, sWild, sWild);
          }

          const whereSql = `WHERE ${conds.join(' AND ')}`;

          const [[countRow]] = await laravelPool.query(
            `SELECT COUNT(*) AS total FROM marketplace_wallet_transactions t ${whereSql}`,
            params
          );
          const totalItems = Number(countRow?.total || 0);

          const [[totalsRow]] = await laravelPool.query(`
            SELECT
              COALESCE(SUM(CASE WHEN LOWER(t.direction) = 'in' THEN t.amount ELSE 0 END), 0) AS total_masuk,
              COALESCE(SUM(CASE WHEN LOWER(t.direction) = 'out' THEN t.amount ELSE 0 END), 0) AS total_keluar
            FROM marketplace_wallet_transactions t
            ${whereSql}
          `, params);

          const [txRows] = await laravelPool.query(`
            SELECT
              t.id, t.transaction_id, t.transaction_date, t.type,
              t.description, t.amount, t.direction, t.current_balance, t.created_at
            FROM marketplace_wallet_transactions t
            ${whereSql}
            ORDER BY t.transaction_date DESC, t.id DESC
            LIMIT ? OFFSET ?
          `, [...params, limit, offset]);

          const isTiktok = targetStore.channel === 'tiktok';

          sendJson(res, 200, {
            status: 'success',
            data: {
              summary: {
                total_masuk: Number(totalsRow?.total_masuk || 0),
                total_keluar: Number(totalsRow?.total_keluar || 0)
              },
              transactions: (txRows || []).map(r => {
                let bal = r.current_balance !== null && r.current_balance !== undefined ? Number(r.current_balance) : null;
                if (isTiktok && bal !== null && bal < 0) bal = 0;
                return {
                  id: r.id,
                  store_id: targetStore.shop_id,
                  store_name: targetStore.store_name,
                  channel: targetStore.channel,
                  channel_name: targetStore.channel.toUpperCase(),
                  transaction_id: r.transaction_id,
                  transaction_date: r.transaction_date,
                  type: r.type,
                  description: r.description,
                  amount: Number(r.amount || 0),
                  direction: String(r.direction || 'in').toLowerCase(),
                  current_balance: bal,
                  created_at: r.created_at
                };
              }),
              pagination: {
                page,
                limit,
                total_items: totalItems,
                total_pages: Math.ceil(totalItems / limit) || 1
              }
            }
          });
          return true;
        } catch (eLrvTx) {
          console.warn('[Wallet] Fallback dompet_marketplace mutasi:', eLrvTx.message);
        }
      }

      // Fallback: dompet_marketplace (strict channel + shop_id/cipher, tanpa nama_toko lintas channel)
      const whereConds = [];
      const whereParams = [];

      if (targetStore) {
        const idKeys = [targetStore.shop_id, targetStore.cipher_toko].filter(Boolean);
        whereConds.push('LOWER(d.saluran) = ?');
        whereParams.push(targetStore.channel);
        if (idKeys.length > 0) {
          whereConds.push(`d.id_toko IN (${idKeys.map(() => '?').join(',')})`);
          whereParams.push(...idKeys);
        } else {
          whereConds.push('LOWER(TRIM(d.nama_toko)) = ?');
          whereParams.push(targetStore.store_name.toLowerCase());
        }
      } else {
        if (channel !== 'all') {
          whereConds.push('LOWER(d.saluran) = ?');
          whereParams.push(channel);
        }
        if (storeId !== 'all') {
          whereConds.push('d.id_toko = ?');
          whereParams.push(storeId);
        }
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
        whereConds.push('(d.id_transaksi LIKE ? OR d.deskripsi LIKE ? OR d.tipe_transaksi LIKE ?)');
        const sWild = `%${search}%`;
        whereParams.push(sWild, sWild, sWild);
      }

      const whereClause = whereConds.length > 0 ? `WHERE ${whereConds.join(' AND ')}` : '';

      const [[countRow]] = await pool.query(
        `SELECT COUNT(*) AS total FROM dompet_marketplace d ${whereClause}`,
        whereParams
      ).catch(() => [[{ total: 0 }]]);
      const totalItems = Number(countRow?.total || 0);

      const [[totalsRow]] = await pool.query(`
        SELECT
          COALESCE(SUM(CASE WHEN LOWER(d.arah) = 'in' THEN d.nominal ELSE 0 END), 0) AS total_masuk,
          COALESCE(SUM(CASE WHEN LOWER(d.arah) = 'out' THEN d.nominal ELSE 0 END), 0) AS total_keluar
        FROM dompet_marketplace d
        ${whereClause}
      `, whereParams).catch(() => [[{ total_masuk: 0, total_keluar: 0 }]]);

      const [txRows] = await pool.query(`
        SELECT
          d.id, d.id_toko AS store_id, d.nama_toko AS store_name, d.saluran AS channel,
          d.id_transaksi AS transaction_id, d.tanggal_transaksi AS transaction_date,
          d.tipe_transaksi AS type, d.deskripsi AS description,
          d.nominal AS amount, d.arah AS direction, d.saldo_akhir AS current_balance,
          d.dibuat_pada AS created_at
        FROM dompet_marketplace d
        ${whereClause}
        ORDER BY d.tanggal_transaksi DESC, d.id DESC
        LIMIT ? OFFSET ?
      `, [...whereParams, limit, offset]).catch(() => [[]]);

      sendJson(res, 200, {
        status: 'success',
        data: {
          summary: {
            total_masuk: Number(totalsRow?.total_masuk || 0),
            total_keluar: Number(totalsRow?.total_keluar || 0)
          },
          transactions: (txRows || []).map(r => {
            const chLower = String(r.channel || '').toLowerCase();
            let bal = r.current_balance !== null && r.current_balance !== undefined ? Number(r.current_balance) : null;
            if (chLower === 'tiktok' && bal !== null && bal < 0) bal = 0;
            return {
              id: r.id,
              store_id: r.store_id,
              store_name: r.store_name || 'Toko',
              channel: chLower,
              channel_name: chLower.toUpperCase(),
              transaction_id: r.transaction_id,
              transaction_date: r.transaction_date,
              type: r.type,
              description: r.description,
              amount: Number(r.amount || 0),
              direction: String(r.direction || 'in').toLowerCase(),
              current_balance: bal,
              created_at: r.created_at
            };
          }),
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
