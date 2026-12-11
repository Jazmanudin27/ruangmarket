import { sendJson, parseJsonBody } from '../utils/response.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatMysqlDateTime(dateObj = new Date()) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (isNaN(d.getTime())) return formatMysqlDateTime(new Date());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

async function getNextStoreRowId(pool, fallbackId) {
  try {
    const [[row]] = await pool.query(
      "SELECT MAX(CAST(id AS UNSIGNED)) AS max_id FROM toko_marketplace WHERE id REGEXP '^[0-9]+$'"
    );
    const maxId = Number(row?.max_id || 0);
    if (!isNaN(maxId) && maxId >= 0) {
      return String(maxId + 1);
    }
  } catch (_) {}
  return fallbackId;
}

async function exchangeAndSaveShopeeToken(pool, shopeeService, { code, shopId, kodePerusahaan = 'RSG' }) {
  const sId = String(shopId || '').trim();
  const cleanCode = String(code || '').trim();
  if (!cleanCode || !sId) {
    throw new Error('Parameter code dan shop_id Shopee wajib diisi');
  }

  const tok = await shopeeService.getAccessTokenFromCode(cleanCode, sId);
  if (!tok?.access_token) {
    throw new Error('Access token Shopee tidak diterima dari API');
  }

  const expireSec = Number(tok.expire_in || 14400);
  const expiresAt = formatMysqlDateTime(new Date(Date.now() + expireSec * 1000));
  const accessToken = tok.access_token;
  const refreshToken = tok.refresh_token || '';

  const [existing] = await pool.query(
    "SELECT id, nama_toko FROM toko_marketplace WHERE saluran = 'shopee' AND id_toko = ? LIMIT 1",
    [sId]
  );

  if (existing.length > 0) {
    await pool.query(
      `UPDATE toko_marketplace
       SET token_akses = ?, token_refresh = ?, kadaluarsa_pada = ?, status_koneksi = 'Aktif (Terhubung)', sinkron_stok_otomatis = 1
       WHERE id = ?`,
      [accessToken, refreshToken, expiresAt, existing[0].id]
    );
    return {
      shopId: sId,
      shopName: existing[0].nama_toko,
      updated: true,
      expiresAt
    };
  }

  const info = await shopeeService.getShopInfo(sId, accessToken).catch(() => null);
  const shopName = info?.shop_name || `Shopee Store ${sId}`;
  const newId = await getNextStoreRowId(pool, `shp_${sId}`);

  await pool.query(
    `INSERT INTO toko_marketplace (
      id, kode_perusahaan, saluran, nama_saluran, nama_toko, id_toko,
      logo_toko, cipher_toko, token_akses, token_refresh, kadaluarsa_pada,
      status_koneksi, sinkron_stok_otomatis, dibuat_pada
    ) VALUES (?, ?, 'shopee', 'Shopee Marketplace', ?, ?, '', '', ?, ?, ?, 'Aktif (Terhubung)', 1, NOW())`,
    [newId, kodePerusahaan, shopName, sId, accessToken, refreshToken, expiresAt]
  );

  return {
    shopId: sId,
    shopName,
    updated: false,
    expiresAt
  };
}

async function exchangeAndSaveTiktokToken(pool, tiktokService, { code, kodePerusahaan = 'RSG' }) {
  const cleanCode = String(code || '').trim();
  if (!cleanCode) {
    throw new Error('Parameter code TikTok wajib diisi');
  }

  const tok = await tiktokService.getAccessTokenFromCode(cleanCode);
  if (!tok?.access_token) {
    throw new Error('Access token TikTok tidak diterima dari API');
  }

  const rawExp = Number(tok.access_token_expire_in || 86400);
  const expDate = rawExp > 1000000000 ? new Date(rawExp * 1000) : new Date(Date.now() + rawExp * 1000);
  const expiresAt = formatMysqlDateTime(expDate);
  const accessToken = tok.access_token;
  const refreshToken = tok.refresh_token || '';

  const shops = await tiktokService.getShopInfo(accessToken).catch(() => []);
  const targetShops =
    Array.isArray(shops) && shops.length > 0
      ? shops
      : [{ id: tok.open_id || '', cipher: '', name: tok.seller_name || 'TikTok Shop' }];

  const savedNames = [];
  for (const s of targetShops) {
    const sId = String(s.id || '').trim();
    const sCipher = String(s.cipher || '').trim();
    const sName = String(s.name || tok.seller_name || 'TikTok Shop').trim();

    const [existing] = await pool.query(
      `SELECT id, nama_toko FROM toko_marketplace
       WHERE saluran = 'tiktok'
         AND (
           (? != '' AND id_toko = ?)
           OR (? != '' AND cipher_toko = ?)
           OR (? != '' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)))
         )
       LIMIT 1`,
      [sId, sId, sCipher, sCipher, sName, sName]
    );

    if (existing.length > 0) {
      await pool.query(
        `UPDATE toko_marketplace
         SET id_toko = COALESCE(NULLIF(?, ''), id_toko),
             cipher_toko = COALESCE(NULLIF(?, ''), cipher_toko),
             token_akses = ?,
             token_refresh = ?,
             kadaluarsa_pada = ?,
             status_koneksi = 'Aktif (Terhubung)',
             sinkron_stok_otomatis = 1
         WHERE id = ?`,
        [sId, sCipher, accessToken, refreshToken, expiresAt, existing[0].id]
      );
      savedNames.push(existing[0].nama_toko || sName);
    } else {
      const newId = await getNextStoreRowId(pool, `tk_${sId || Date.now()}`);
      await pool.query(
        `INSERT INTO toko_marketplace (
          id, kode_perusahaan, saluran, nama_saluran, nama_toko, id_toko,
          logo_toko, cipher_toko, token_akses, token_refresh, kadaluarsa_pada,
          status_koneksi, sinkron_stok_otomatis, dibuat_pada
        ) VALUES (?, ?, 'tiktok', 'TikTok Shop', ?, ?, '', ?, ?, ?, ?, 'Aktif (Terhubung)', 1, NOW())`,
        [newId, kodePerusahaan, sName, sId || newId, sCipher, accessToken, refreshToken, expiresAt]
      );
      savedNames.push(sName);
    }
  }

  return {
    count: savedNames.length,
    shopName: savedNames.join(', '),
    expiresAt
  };
}

export async function handleAuthRoutes(req, res, pathname, urlObj, { pool, shopeeService, tiktokService }) {
  // 1. Endpoint Generate Auth URL
  if (pathname === '/api/marketplace/auth-url' && req.method === 'GET') {
    const channel = urlObj.searchParams.get('channel');
    if (channel === 'shopee') {
      const timestamp = Math.floor(Date.now() / 1000);
      const path = '/api/v2/shop/auth_partner';
      const redirect = 'https://market.ruangtech.com/shopee/callback';
      const sign = shopeeService.generateSignature(path, timestamp);
      const url = `${shopeeService.baseUrl}${path}?partner_id=${shopeeService.partnerId}&timestamp=${timestamp}&sign=${sign}&redirect=${encodeURIComponent(redirect)}`;
      sendJson(res, 200, { url });
      return true;
    }
    if (channel === 'tiktok') {
      const url = tiktokService.getAuthUrl();
      sendJson(res, 200, { url });
      return true;
    }
    sendJson(res, 400, { error: 'Unknown channel' });
    return true;
  }

  // 2. Callback Route Shopee -> Tukar code jadi token & simpan ke MySQL
  if (pathname === '/shopee/callback' && req.method === 'GET') {
    const code = urlObj.searchParams.get('code');
    const shopId = urlObj.searchParams.get('shop_id');
    console.log(`[Shopee Callback] Code: ${code ? code.slice(0, 8) + '...' : ''}, Shop ID: ${shopId}`);
    try {
      const result = await exchangeAndSaveShopeeToken(pool, shopeeService, { code, shopId });
      res.writeHead(302, {
        Location: `/#marketplace?auth_status=success&channel=shopee&shop_id=${encodeURIComponent(result.shopId)}&shop_name=${encodeURIComponent(result.shopName)}`
      });
      res.end();
    } catch (err) {
      console.error('[Shopee Callback Error]:', err.message);
      res.writeHead(302, {
        Location: `/#marketplace?auth_status=error&channel=shopee&msg=${encodeURIComponent(err.message)}`
      });
      res.end();
    }
    return true;
  }

  // 3. Callback Route TikTok -> Tukar code jadi token & simpan ke MySQL
  if (pathname === '/tiktok/callback' && req.method === 'GET') {
    const code = urlObj.searchParams.get('code');
    console.log(`[TikTok Callback] Code: ${code ? code.slice(0, 8) + '...' : ''}`);
    try {
      const result = await exchangeAndSaveTiktokToken(pool, tiktokService, { code });
      res.writeHead(302, {
        Location: `/#marketplace?auth_status=success&channel=tiktok&shop_name=${encodeURIComponent(result.shopName)}`
      });
      res.end();
    } catch (err) {
      console.error('[TikTok Callback Error]:', err.message);
      res.writeHead(302, {
        Location: `/#marketplace?auth_status=error&channel=tiktok&msg=${encodeURIComponent(err.message)}`
      });
      res.end();
    }
    return true;
  }

  // 4. SPA Fallback: Exchange auth code via API JSON
  if (pathname === '/api/marketplace/auth/exchange-token' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const channel = String(body?.channel || '').trim().toLowerCase();
      const code = body?.code;
      const shopId = body?.shop_id;
      const kodePerusahaan = String(body?.kode_perusahaan || 'RSG').trim();

      if (channel === 'shopee') {
        const result = await exchangeAndSaveShopeeToken(pool, shopeeService, { code, shopId, kodePerusahaan });
        sendJson(res, 200, { status: 'success', channel: 'shopee', ...result });
        return true;
      }
      if (channel === 'tiktok') {
        const result = await exchangeAndSaveTiktokToken(pool, tiktokService, { code, kodePerusahaan });
        sendJson(res, 200, { status: 'success', channel: 'tiktok', ...result });
        return true;
      }

      sendJson(res, 400, { status: 'error', message: 'Channel harus shopee atau tiktok' });
      return true;
    } catch (err) {
      sendJson(res, 400, { status: 'error', message: err.message });
      return true;
    }
  }

  return false;
}
