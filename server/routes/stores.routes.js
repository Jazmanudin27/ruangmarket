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

  // 4. DELETE Toko Terhubung dari Database MySQL
  const deleteMatch = pathname.match(/^\/api\/marketplace\/stores\/([^/]+)$/);
  if (deleteMatch && req.method === 'DELETE') {
    try {
      const storeId = decodeURIComponent(deleteMatch[1]);
      const [delRes] = await pool.query('DELETE FROM toko_marketplace WHERE id = ? OR id_toko = ?', [storeId, storeId]);
      sendJson(res, 200, {
        status: 'success',
        deleted: Number(delRes?.affectedRows || 0),
        message: 'Koneksi toko berhasil diputuskan dan dihapus dari database'
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  return false;
}
