import { sendJson } from '../utils/response.js';
import {
  formatMysqlDateTime,
  syncTokenFromLaravelToLocal,
  syncAllTokensFromLaravel
} from '../utils/laravelToken.util.js';

async function refreshSingleStoreToken(pool, shopeeService, tiktokService, store) {
  if (!store?.token_refresh) {
    throw new Error('Refresh token kosong — klik Hubungkan Ulang untuk otorisasi');
  }

  const channel = String(store.saluran || '').toLowerCase();
  if (channel === 'shopee') {
    const ref = await shopeeService.refreshAccessToken(store.token_refresh, store.id_toko, false);
    if (!ref?.access_token) {
      throw new Error('Access token baru tidak diterima dari Shopee');
    }
    const expireSec = Number(ref.expire_in || 14400);
    const expiresAt = formatMysqlDateTime(new Date(Date.now() + expireSec * 1000));
    const newRefresh = ref.refresh_token || store.token_refresh;

    await pool.query(
      `UPDATE toko_marketplace
       SET token_akses = ?, token_refresh = ?, kadaluarsa_pada = ?, status_koneksi = 'Aktif (Terhubung)', sinkron_stok_otomatis = 1
       WHERE id = ?`,
      [ref.access_token, newRefresh, expiresAt, store.id]
    );

    return {
      id: store.id,
      shopName: store.nama_toko,
      channel: 'shopee',
      expiresAt
    };
  }

  if (channel === 'tiktok') {
    const ref = await tiktokService.refreshAccessToken(store.token_refresh);
    if (!ref?.access_token) {
      throw new Error('Access token baru tidak diterima dari TikTok');
    }
    const rawExp = Number(ref.access_token_expire_in || 86400);
    const expDate = rawExp > 1000000000 ? new Date(rawExp * 1000) : new Date(Date.now() + rawExp * 1000);
    const expiresAt = formatMysqlDateTime(expDate);
    const newRefresh = ref.refresh_token || store.token_refresh;

    await pool.query(
      `UPDATE toko_marketplace
       SET token_akses = ?, token_refresh = ?, kadaluarsa_pada = ?, status_koneksi = 'Aktif (Terhubung)', sinkron_stok_otomatis = 1
       WHERE id = ?`,
      [ref.access_token, newRefresh, expiresAt, store.id]
    );

    return {
      id: store.id,
      shopName: store.nama_toko,
      channel: 'tiktok',
      expiresAt
    };
  }

  throw new Error(`Saluran "${store.saluran}" belum mendukung tarik token otomatis`);
}

export async function handleStoresRoutes(req, res, pathname, urlObj, { pool, laravelPool, shopeeService, tiktokService }) {
  // 1. GET Toko Terhubung dari Database MySQL
  if (pathname === '/api/marketplace/stores' && req.method === 'GET') {
    try {
      const [rows] = await pool.query(`
        SELECT 
          id, kode_perusahaan as company_code, saluran as channel, 
          nama_saluran as channelName, nama_toko as shopName, id_toko as shopId,
          logo_toko as logo, cipher_toko as cipher, token_akses as accessToken,
          token_refresh as refreshToken, kadaluarsa_pada as expiresAt,
          DATE_FORMAT(kadaluarsa_pada, '%d %b %Y, %H:%i') as expiresAtFormatted,
          DATE_FORMAT(dibuat_pada, '%d %b %Y, %H:%i') as connectedAt,
          status_koneksi as status, sinkron_stok_otomatis as autoSyncStok
        FROM toko_marketplace
        ORDER BY dibuat_pada DESC
      `);

      sendJson(res, 200, { status: 'success', data: rows });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 1b. Diagnostik koneksi token (Partner ID aktif, akses DB Laravel, kecocokan toko)
  if (pathname === '/api/marketplace/stores/token-diagnostic' && req.method === 'GET') {
    const diag = {
      shopee_partner_id: shopeeService?.partnerId || null,
      shopee_key_length: String(shopeeService?.partnerKey || '').length,
      tiktok_app_key: tiktokService?.appKey || null,
      laravel_db_name: process.env.LARAVEL_DB_NAME || 'marketplace',
      laravel_db_ok: false,
      laravel_db_error: null,
      laravel_store_count: 0,
      stores: []
    };

    let lrvRows = [];
    if (laravelPool) {
      try {
        const [rows] = await laravelPool.query(`
          SELECT s.id, s.store_name, s.marketplace_store_id, s.shop_cipher, s.token_expires_at,
                 (s.access_token IS NOT NULL AND s.access_token != '') AS has_token,
                 LOWER(COALESCE(c.code, CASE WHEN s.channel_id = 1 THEN 'shopee' ELSE 'tiktok' END)) AS channel_code
          FROM stores s
          LEFT JOIN channels c ON s.channel_id = c.id
        `);
        lrvRows = rows || [];
        diag.laravel_db_ok = true;
        diag.laravel_store_count = lrvRows.length;
      } catch (err) {
        diag.laravel_db_error = err.message;
      }
    } else {
      diag.laravel_db_error = 'laravelPool tidak tersedia';
    }

    try {
      const [localStores] = await pool.query('SELECT id, saluran, nama_toko, id_toko, cipher_toko FROM toko_marketplace ORDER BY id ASC');
      diag.stores = localStores.map((st) => {
        const ch = String(st.saluran || '').toLowerCase();
        const sId = String(st.id_toko || '').trim();
        const sCipher = String(st.cipher_toko || '').trim();
        const sName = String(st.nama_toko || '').trim().toLowerCase();
        const same = lrvRows.filter((r) => String(r.channel_code || '').toLowerCase() === ch);
        const m =
          same.find((r) => sId && String(r.marketplace_store_id || '').trim() === sId) ||
          same.find((r) => sCipher && String(r.shop_cipher || '').trim() === sCipher) ||
          same.find((r) => sName && String(r.store_name || '').trim().toLowerCase() === sName) ||
          null;
        return {
          id: st.id,
          channel: ch,
          nama_toko: st.nama_toko,
          id_toko: sId,
          laravel_match: m ? Number(m.id) : null,
          laravel_has_token: m ? Boolean(m.has_token) : false,
          laravel_token_expires_at: m?.token_expires_at || null
        };
      });
    } catch (err) {
      diag.local_error = err.message;
    }

    sendJson(res, 200, { status: 'success', data: diag });
    return true;
  }

  // 2. Tarik / Refresh Semua Token Toko (Prioritas ambil token live dari DB Laravel, fallback API Marketplace)
  if (pathname === '/api/marketplace/stores/refresh-all-tokens' && req.method === 'POST') {
    try {
      const { total, synced: laravelSynced, unmatched } = await syncAllTokensFromLaravel(pool, laravelPool);
      const apiSynced = [];
      const failed = [];

      for (const store of unmatched) {
        try {
          const result = await refreshSingleStoreToken(pool, shopeeService, tiktokService, store);
          apiSynced.push({ ...result, source: 'marketplace_api' });
        } catch (err) {
          failed.push({
            id: store.id,
            shopName: store.nama_toko,
            channel: store.saluran,
            message: err.message
          });
        }
      }

      const succeeded = [...laravelSynced, ...apiSynced];
      sendJson(res, 200, {
        status: 'success',
        total,
        from_laravel: laravelSynced.length,
        from_api: apiSynced.length,
        success_count: succeeded.length,
        failed_count: failed.length,
        succeeded,
        failed,
        message: `Tarik semua token selesai: ${laravelSynced.length} dari DB Laravel, ${apiSynced.length} dari API Marketplace, ${failed.length} gagal`
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 3. Tarik / Refresh Token Satu Toko (Prioritas ambil token live dari DB Laravel, fallback API Marketplace)
  const refreshMatch = pathname.match(/^\/api\/marketplace\/stores\/([^/]+)\/refresh-token$/);
  if (refreshMatch && req.method === 'POST') {
    try {
      const storeId = decodeURIComponent(refreshMatch[1]);
      const [rows] = await pool.query(
        'SELECT * FROM toko_marketplace WHERE id = ? OR id_toko = ? LIMIT 1',
        [storeId, storeId]
      );
      if (rows.length === 0) {
        sendJson(res, 404, { status: 'error', message: 'Toko tidak ditemukan di database' });
        return true;
      }

      const liveTok = await syncTokenFromLaravelToLocal(pool, laravelPool, rows[0]);
      if (liveTok) {
        sendJson(res, 200, {
          status: 'success',
          source: 'laravel_db',
          data: {
            id: rows[0].id,
            shopName: rows[0].nama_toko,
            channel: rows[0].saluran,
            expiresAt: liveTok.expiresAt || '-'
          },
          message: `Token live toko "${rows[0].nama_toko}" berhasil ditarik dari DB Laravel (berlaku s/d ${liveTok.expiresAt || '-'})`
        });
        return true;
      }

      const result = await refreshSingleStoreToken(pool, shopeeService, tiktokService, rows[0]);
      sendJson(res, 200, {
        status: 'success',
        source: 'marketplace_api',
        data: result,
        message: `Token toko "${result.shopName}" berhasil diperbarui (berlaku s/d ${result.expiresAt})`
      });
      return true;
    } catch (err) {
      sendJson(res, 400, { status: 'error', message: err.message });
      return true;
    }
  }

  // 4. DELETE Toko Terhubung dari Database MySQL (opsional sekalian hapus produk_marketplace toko tersebut)
  const deleteMatch = pathname.match(/^\/api\/marketplace\/stores\/([^/]+)$/);
  if (deleteMatch && req.method === 'DELETE') {
    try {
      const storeId = decodeURIComponent(deleteMatch[1]);
      const delProdParam = String(urlObj.searchParams.get('delete_products') || '').toLowerCase();
      const deleteProducts = delProdParam === '1' || delProdParam === 'true';

      const [storeRows] = await pool.query(
        'SELECT id, saluran, id_toko, cipher_toko, nama_toko FROM toko_marketplace WHERE id = ? OR id_toko = ? LIMIT 1',
        [storeId, storeId]
      );
      const targetStore = storeRows[0] || null;

      const [delRes] = await pool.query('DELETE FROM toko_marketplace WHERE id = ? OR id_toko = ?', [storeId, storeId]);

      let deletedProducts = 0;
      if (deleteProducts && targetStore) {
        const ch = String(targetStore.saluran || '').toLowerCase();
        const sId = String(targetStore.id_toko || '').trim();
        const sCipher = String(targetStore.cipher_toko || '').trim();
        const sName = String(targetStore.nama_toko || '').trim();

        const [delProdRes] = await pool.query(
          `DELETE FROM produk_marketplace
           WHERE LOWER(saluran) = ?
             AND (
               (? != '' AND id_toko = ?)
               OR (? != '' AND id_toko = ?)
               OR (? != '' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)))
             )`,
          [ch, sId, sId, sCipher, sCipher, sName, sName]
        );
        deletedProducts = Number(delProdRes?.affectedRows || 0);
      }

      const msg = deleteProducts
        ? `Koneksi toko diputuskan & ${deletedProducts.toLocaleString('id-ID')} produk marketplace toko ini ikut dihapus (Master Produk & Pesanan tetap aman).`
        : 'Koneksi toko berhasil diputuskan (data produk marketplace & master tetap aman).';

      sendJson(res, 200, {
        status: 'success',
        deleted: Number(delRes?.affectedRows || 0),
        deleted_products: deletedProducts,
        message: msg
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  return false;
}
