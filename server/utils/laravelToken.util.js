function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatMysqlDateTime(dateObj = new Date()) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (isNaN(d.getTime())) return formatMysqlDateTime(new Date());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function mapLocalStatusFromLaravel(rawStatus) {
  return /expired|disconnect|kadaluarsa|putus|nonaktif/i.test(String(rawStatus || ''))
    ? 'Kadaluarsa'
    : 'Aktif (Terhubung)';
}

function buildLiveTokenPayload(row) {
  return {
    laravel_store_id: Number(row.id),
    channel: String(row.channel_code || 'shopee').trim().toLowerCase(),
    shopId: String(row.marketplace_store_id || '').trim(),
    shopCipher: String(row.shop_cipher || '').trim(),
    shopName: String(row.store_name || '').trim(),
    accessToken: String(row.access_token || '').trim(),
    refreshToken: String(row.refresh_token || '').trim(),
    expiresAt: row.token_expires_at ? formatMysqlDateTime(row.token_expires_at) : null,
    status: String(row.status || 'connected').trim()
  };
}

function pickBestLaravelMatch(rows, { channel, shopId, shopCipher, shopName }) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const ch = String(channel || '').trim().toLowerCase();
  const sId = String(shopId || '').trim();
  const sCipher = String(shopCipher || '').trim();
  const sName = String(shopName || '').trim().toLowerCase();

  const sameChannel = rows.filter((r) => String(r.channel_code || '').trim().toLowerCase() === ch);
  if (sameChannel.length === 0) return null;

  if (sId) {
    const byId = sameChannel.find((r) => String(r.marketplace_store_id || '').trim() === sId);
    if (byId) return byId;
  }

  const cipherTarget = sCipher || sId;
  if (cipherTarget) {
    const byCipher = sameChannel.find(
      (r) => String(r.shop_cipher || '').trim() === cipherTarget || String(r.marketplace_store_id || '').trim() === cipherTarget
    );
    if (byCipher) return byCipher;
  }

  if (sName) {
    const byName = sameChannel.find((r) => String(r.store_name || '').trim().toLowerCase() === sName);
    if (byName) return byName;
  }

  return null;
}

const LARAVEL_STORES_QUERY = `
  SELECT
    s.id,
    s.store_name,
    s.marketplace_store_id,
    s.shop_cipher,
    s.access_token,
    s.refresh_token,
    s.token_expires_at,
    s.status,
    LOWER(COALESCE(c.code, CASE WHEN s.channel_id = 1 THEN 'shopee' ELSE 'tiktok' END)) AS channel_code
  FROM stores s
  LEFT JOIN channels c ON s.channel_id = c.id
  WHERE s.access_token IS NOT NULL AND s.access_token != ''
`;

export async function fetchLiveLaravelToken(laravelPool, { channel, shopId, shopCipher, shopName }) {
  if (!laravelPool) return null;
  try {
    const [rows] = await laravelPool.query(LARAVEL_STORES_QUERY);
    const matched = pickBestLaravelMatch(rows, { channel, shopId, shopCipher, shopName });
    return matched ? buildLiveTokenPayload(matched) : null;
  } catch (err) {
    console.warn('[LaravelToken] Gagal membaca marketplace.stores:', err.message);
    return null;
  }
}

export async function mirrorTokenToLocal(pool, storeIdOrShopId, channel, liveTok) {
  if (!pool || !liveTok?.accessToken) return;
  try {
    const localStatus = mapLocalStatusFromLaravel(liveTok.status);
    const autoSync = localStatus === 'Kadaluarsa' ? 0 : 1;
    await pool.query(
      `UPDATE toko_marketplace
       SET token_akses = ?,
           token_refresh = COALESCE(NULLIF(?, ''), token_refresh),
           cipher_toko = COALESCE(NULLIF(?, ''), cipher_toko),
           kadaluarsa_pada = COALESCE(?, kadaluarsa_pada),
           status_koneksi = ?,
           sinkron_stok_otomatis = ?
       WHERE saluran = ? AND (id = ? OR id_toko = ?)`,
      [
        liveTok.accessToken,
        liveTok.refreshToken || '',
        liveTok.shopCipher || '',
        liveTok.expiresAt || null,
        localStatus,
        autoSync,
        String(channel || liveTok.channel || '').toLowerCase(),
        String(storeIdOrShopId || liveTok.shopId || ''),
        String(liveTok.shopId || storeIdOrShopId || '')
      ]
    );
  } catch (_) {}
}

export async function syncRefreshedTokenToLaravel(laravelPool, laravelStoreId, { accessToken, refreshToken, expiresAt }) {
  if (!laravelPool || !laravelStoreId || !accessToken) return;
  try {
    await laravelPool.query(
      `UPDATE stores
       SET access_token = ?,
           refresh_token = COALESCE(NULLIF(?, ''), refresh_token),
           token_expires_at = COALESCE(?, token_expires_at),
           status = 'connected',
           updated_at = NOW()
       WHERE id = ?`,
      [accessToken, refreshToken || '', expiresAt || null, laravelStoreId]
    );
  } catch (err) {
    console.warn('[LaravelToken] Gagal update token ke marketplace.stores:', err.message);
  }
}

export async function syncTokenFromLaravelToLocal(pool, laravelPool, storeRow) {
  if (!storeRow) return null;
  const liveTok = await fetchLiveLaravelToken(laravelPool, {
    channel: storeRow.saluran,
    shopId: storeRow.id_toko,
    shopCipher: storeRow.cipher_toko,
    shopName: storeRow.nama_toko
  });
  if (!liveTok?.accessToken) return null;

  const localStatus = mapLocalStatusFromLaravel(liveTok.status);
  const autoSync = localStatus === 'Kadaluarsa' ? 0 : 1;
  await pool.query(
    `UPDATE toko_marketplace
     SET token_akses = ?,
         token_refresh = COALESCE(NULLIF(?, ''), token_refresh),
         cipher_toko = COALESCE(NULLIF(?, ''), cipher_toko),
         kadaluarsa_pada = COALESCE(?, kadaluarsa_pada),
         status_koneksi = ?,
         sinkron_stok_otomatis = ?
     WHERE id = ?`,
    [
      liveTok.accessToken,
      liveTok.refreshToken || '',
      liveTok.shopCipher || '',
      liveTok.expiresAt || null,
      localStatus,
      autoSync,
      storeRow.id
    ]
  );

  return liveTok;
}

export async function syncAllTokensFromLaravel(pool, laravelPool) {
  const [localStores] = await pool.query('SELECT * FROM toko_marketplace ORDER BY id ASC');
  if (!laravelPool) {
    return { total: localStores.length, synced: [], unmatched: localStores };
  }

  let lrvRows = [];
  try {
    const [rows] = await laravelPool.query(LARAVEL_STORES_QUERY);
    lrvRows = rows || [];
  } catch (err) {
    console.warn('[LaravelToken] Gagal membaca semua toko marketplace.stores:', err.message);
    return { total: localStores.length, synced: [], unmatched: localStores };
  }

  const synced = [];
  const unmatched = [];

  for (const st of localStores) {
    const matched = pickBestLaravelMatch(lrvRows, {
      channel: st.saluran,
      shopId: st.id_toko,
      shopCipher: st.cipher_toko,
      shopName: st.nama_toko
    });

    if (!matched) {
      unmatched.push(st);
      continue;
    }

    const liveTok = buildLiveTokenPayload(matched);
    const localStatus = mapLocalStatusFromLaravel(liveTok.status);
    const autoSync = localStatus === 'Kadaluarsa' ? 0 : 1;

    await pool.query(
      `UPDATE toko_marketplace
       SET token_akses = ?,
           token_refresh = COALESCE(NULLIF(?, ''), token_refresh),
           cipher_toko = COALESCE(NULLIF(?, ''), cipher_toko),
           kadaluarsa_pada = COALESCE(?, kadaluarsa_pada),
           status_koneksi = ?,
           sinkron_stok_otomatis = ?
       WHERE id = ?`,
      [
        liveTok.accessToken,
        liveTok.refreshToken || '',
        liveTok.shopCipher || '',
        liveTok.expiresAt || null,
        localStatus,
        autoSync,
        st.id
      ]
    );

    synced.push({
      id: st.id,
      shopName: st.nama_toko,
      channel: st.saluran,
      expiresAt: liveTok.expiresAt || '-',
      source: 'laravel_db'
    });
  }

  return {
    total: localStores.length,
    synced,
    unmatched
  };
}
