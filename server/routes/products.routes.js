import crypto from 'crypto';
import { sendJson, parseJsonBody } from '../utils/response.js';
import { detectSkuInduk } from '../utils/autoDetector.util.js';
import {
  formatMysqlDateTime,
  fetchLiveLaravelToken,
  mirrorTokenToLocal,
  syncRefreshedTokenToLaravel
} from '../utils/laravelToken.util.js';

function verifyDeleteAllPin(rawInput) {
  const expectedPin = String(process.env.DELETE_ALL_PIN || '123456').trim();
  const given = String(rawInput ?? '').trim();
  if (!given || !expectedPin) return false;
  const bufA = Buffer.from(given, 'utf8');
  const bufB = Buffer.from(expectedPin, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

let skuColumnsEnsured = false;
async function ensureSkuColumns(pool) {
  if (skuColumnsEnsured) return;
  try { await pool.query('ALTER TABLE produk_marketplace ADD COLUMN kode_sku_master VARCHAR(255) NULL'); } catch (_) {}
  try { await pool.query('ALTER TABLE produk_marketplace ADD COLUMN id_varian_marketplace VARCHAR(128) NULL'); } catch (_) {}
  try { await pool.query('ALTER TABLE produk_marketplace ADD INDEX idx_sku_master (kode_sku_master)'); } catch (_) {}
  try { await pool.query('ALTER TABLE produk_master ADD COLUMN sku_induk VARCHAR(255) NULL'); } catch (_) {}
  try { await pool.query('ALTER TABLE produk_master ADD INDEX idx_sku_induk (sku_induk)'); } catch (_) {}
  skuColumnsEnsured = true;
}

function isPlaceholderSku(sku) {
  const s = String(sku || '').trim();
  if (!s) return true;
  return /^(SHOPEE|TIKTOK|MKT|SKU)[-_]\d+/i.test(s);
}

async function syncMasterSkuOnMarketplaceChange(pool, { pmId, kodePerusahaan, oldSku, oldMasterSku, newSku }) {
  const cleanNew = String(newSku || '').trim().slice(0, 250);
  const cleanOldSku = String(oldSku || '').trim();
  const cleanOldMaster = String(oldMasterSku || '').trim();
  const company = String(kodePerusahaan || 'RSG').trim();

  if (!cleanNew || isPlaceholderSku(cleanNew)) return null;
  const newLower = cleanNew.toLowerCase();
  const candidates = Array.from(
    new Set([cleanOldMaster, cleanOldSku].filter((v) => v && v.toLowerCase() !== newLower))
  );
  if (candidates.length === 0) return null;

  // Cek apakah SKU baru sudah ada di produk_master
  const [targetRows] = await pool.query(
    `SELECT id, kode_sku FROM produk_master
     WHERE (kode_perusahaan IS NULL OR kode_perusahaan = ?)
       AND LOWER(TRIM(kode_sku)) = LOWER(?)
     LIMIT 1`,
    [company, cleanNew]
  );

  if (targetRows.length > 0) {
    const targetSku = targetRows[0].kode_sku;
    if (pmId) {
      await pool.query(
        `UPDATE produk_marketplace
         SET kode_sku_master = ?, status_mapping = 'Sudah di Master', diperbarui_pada = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [targetSku, pmId]
      );
    }
    return 'relinked';
  }

  // Cari baris lama di produk_master untuk di-rename (aman, stok & HPP tetap terjaga)
  let oldMasterRow = null;
  for (const cand of candidates) {
    const [found] = await pool.query(
      `SELECT id, kode_sku FROM produk_master
       WHERE (kode_perusahaan IS NULL OR kode_perusahaan = ?)
         AND (LOWER(TRIM(kode_sku)) = LOWER(?) OR LOWER(TRIM(kode_sku)) = LOWER(?))
       LIMIT 1`,
      [company, cand, `${company}-${cand}`]
    );
    if (found.length > 0) {
      oldMasterRow = found[0];
      break;
    }
  }
  if (!oldMasterRow) return null;

  // Pastikan tidak ada baris produk_marketplace lain yang masih memakai SKU lama sebagai sku_marketplace aktif
  if (!isPlaceholderSku(oldMasterRow.kode_sku)) {
    const [[otherRow]] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM produk_marketplace
       WHERE id != ? AND LOWER(TRIM(sku_marketplace)) = LOWER(?)`,
      [pmId || 0, oldMasterRow.kode_sku]
    );
    if (Number(otherRow?.cnt || 0) > 0) {
      return 'skipped';
    }
  }

  try {
    const newSkuInduk = detectSkuInduk(cleanNew) || cleanNew;
    await pool.query(
      `UPDATE produk_master SET kode_sku = ?, sku_induk = ? WHERE id = ?`,
      [cleanNew, newSkuInduk, oldMasterRow.id]
    );
    await pool.query(
      `UPDATE produk_marketplace
       SET kode_sku_master = ?, status_mapping = 'Sudah di Master', diperbarui_pada = CURRENT_TIMESTAMP
       WHERE id = ? OR LOWER(TRIM(kode_sku_master)) = LOWER(?)`,
      [cleanNew, pmId || 0, oldMasterRow.kode_sku]
    );
    return 'renamed';
  } catch (err) {
    console.warn('[Auto Sync Master SKU Warning]:', err.message);
    return null;
  }
}

let produkMarketplaceIdNumeric = null;
async function isProdukMarketplaceIdNumeric(pool) {
  if (produkMarketplaceIdNumeric !== null) return produkMarketplaceIdNumeric;
  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM produk_marketplace LIKE 'id'");
    const colType = String(cols?.[0]?.Type || '').toLowerCase();
    produkMarketplaceIdNumeric = /int|decimal|numeric|bigint|double|float/.test(colType);
  } catch (_) {
    produkMarketplaceIdNumeric = false;
  }
  return produkMarketplaceIdNumeric;
}

function buildProductBaseFilters({ kodePerusahaan, channel, toko, search }) {
  const whereClauses = [];
  const whereParams = [];

  if (kodePerusahaan) {
    whereClauses.push('(pm.kode_perusahaan IS NULL OR pm.kode_perusahaan = ?)');
    whereParams.push(kodePerusahaan);
  }
  if (channel && channel !== 'Semua') {
    whereClauses.push('pm.saluran = ?');
    whereParams.push(channel);
  }
  if (toko && toko !== 'Semua') {
    let targetSaluran = null;
    let cleanToko = String(toko).trim();
    if (cleanToko.includes('|')) {
      const parts = cleanToko.split('|');
      targetSaluran = parts[0].trim().toLowerCase();
      cleanToko = parts.slice(1).join('|').trim();
    }
    if (targetSaluran) {
      whereClauses.push('pm.saluran = ?');
      whereParams.push(targetSaluran);
    }
    whereClauses.push(`(
      LOWER(TRIM(pm.id_toko)) = LOWER(?) 
      OR LOWER(TRIM(pm.nama_toko)) = LOWER(?)
      OR EXISTS (
        SELECT 1 FROM toko_marketplace tm 
        WHERE ${targetSaluran ? 'tm.saluran = ? AND ' : ''}(LOWER(TRIM(tm.nama_toko)) = LOWER(?) OR tm.id_toko = ? OR tm.cipher_toko = ? OR tm.id = ?)
          AND pm.saluran = tm.saluran
          AND (
            pm.id_toko = tm.id_toko 
            OR pm.id_toko = tm.cipher_toko 
            OR pm.id_toko = tm.id 
            OR LOWER(TRIM(pm.nama_toko)) = LOWER(TRIM(tm.nama_toko))
            OR (tm.cipher_toko != '' AND pm.id LIKE CONCAT('%', tm.cipher_toko, '%'))
            OR (tm.id_toko != '' AND pm.id LIKE CONCAT('%_', tm.id_toko, '_%'))
          )
      )
    )`);
    if (targetSaluran) {
      whereParams.push(cleanToko, cleanToko, targetSaluran, cleanToko, cleanToko, cleanToko, cleanToko);
    } else {
      whereParams.push(cleanToko, cleanToko, cleanToko, cleanToko, cleanToko, cleanToko);
    }
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    whereClauses.push('(pm.nama_produk LIKE ? OR pm.sku_marketplace LIKE ? OR pm.kode_sku_master LIKE ? OR pm.nama_toko LIKE ? OR pm.varian LIKE ?)');
    whereParams.push(q, q, q, q, q);
  }

  return { whereClauses, whereParams };
}

export function getSyncAllStoresStatus() {
  return {
    ...syncAllStoresJob,
    failed_stores: [...syncAllStoresJob.failed_stores],
  };
}

export function cancelSyncAllStores() {
  if (syncAllStoresJob.running) {
    syncAllStoresJob.cancel_requested = true;
    return true;
  }
  return false;
}

const syncAllStoresJob = {
  running: false,
  cancel_requested: false,
  mode: null,
  started_at: null,
  finished_at: null,
  total_stores: 0,
  completed_stores: 0,
  current_store: null,
  total_products: 0,
  sku_renamed: 0,
  sku_relinked: 0,
  failed_stores: [],
  cancelled: false,
};

function runInternalProductRoute(pathnameWithQuery, ctx) {
  return new Promise((resolve) => {
    const urlObj = new URL(pathnameWithQuery, 'http://127.0.0.1');
    const mockReq = { method: 'GET', url: pathnameWithQuery, headers: {} };
    let statusCode = 200;
    const mockRes = {
      setHeader() {},
      writeHead(code) { statusCode = code; },
      end(payload) {
        try {
          const parsed = payload ? JSON.parse(String(payload)) : {};
          resolve({ statusCode, body: parsed });
        } catch (_) {
          resolve({ statusCode, body: { status: statusCode >= 400 ? 'error' : 'success' } });
        }
      },
    };
    handleProductsRoutes(mockReq, mockRes, urlObj.pathname, urlObj, ctx).catch((err) => {
      resolve({ statusCode: 500, body: { status: 'error', message: err.message } });
    });
  });
}

export function startSyncAllStoresProducts(ctx, mode = 'manual') {
  if (syncAllStoresJob.running) {
    return { started: false, already_running: true, job: getSyncAllStoresStatus() };
  }

  syncAllStoresJob.running = true;
  syncAllStoresJob.cancel_requested = false;
  syncAllStoresJob.cancelled = false;
  syncAllStoresJob.mode = mode;
  syncAllStoresJob.started_at = new Date().toISOString();
  syncAllStoresJob.finished_at = null;
  syncAllStoresJob.total_stores = 0;
  syncAllStoresJob.completed_stores = 0;
  syncAllStoresJob.current_store = null;
  syncAllStoresJob.total_products = 0;
  syncAllStoresJob.sku_renamed = 0;
  syncAllStoresJob.sku_relinked = 0;
  syncAllStoresJob.failed_stores = [];

  (async () => {
    try {
      const [stores] = await ctx.pool.query(
        `SELECT id, saluran, id_toko, cipher_toko, nama_toko
         FROM toko_marketplace
         WHERE saluran IN ('shopee', 'tiktok')
           AND (status_koneksi LIKE '%Aktif%' OR status_koneksi LIKE '%Terhubung%' OR status_koneksi LIKE '%connected%')
         ORDER BY saluran ASC, nama_toko ASC`
      );
      syncAllStoresJob.total_stores = stores.length;
      console.log(`[Sync All Products (${mode})] Memulai tarik produk untuk ${stores.length} toko...`);

      for (let i = 0; i < stores.length; i++) {
        if (syncAllStoresJob.cancel_requested) {
          syncAllStoresJob.cancelled = true;
          break;
        }
        const st = stores[i];
        syncAllStoresJob.current_store = {
          index: i + 1,
          nama_toko: st.nama_toko || st.id_toko,
          saluran: st.saluran,
        };

        try {
          let route = '';
          if (st.saluran === 'shopee') {
            const qs = new URLSearchParams({
              shop_id: String(st.id_toko || st.id),
              shop_name: String(st.nama_toko || ''),
              limit: '10000',
            });
            route = `/api/marketplace/shopee/products?${qs.toString()}`;
          } else {
            const qs = new URLSearchParams({
              shop_id: String(st.id_toko || st.id),
              shop_cipher: String(st.cipher_toko || ''),
              shop_name: String(st.nama_toko || ''),
            });
            route = `/api/marketplace/tiktok/products?${qs.toString()}`;
          }

          const { statusCode, body } = await runInternalProductRoute(route, ctx);
          if (statusCode >= 400 || body?.status === 'error') {
            syncAllStoresJob.failed_stores.push({
              nama_toko: st.nama_toko || st.id_toko,
              saluran: st.saluran,
              error: body?.message || `HTTP ${statusCode}`,
            });
          } else {
            syncAllStoresJob.total_products += Number(body?.count || 0);
            syncAllStoresJob.sku_renamed += Number(body?.sku_sync_summary?.renamed || 0);
            syncAllStoresJob.sku_relinked += Number(body?.sku_sync_summary?.relinked || 0);
          }
        } catch (stErr) {
          syncAllStoresJob.failed_stores.push({
            nama_toko: st.nama_toko || st.id_toko,
            saluran: st.saluran,
            error: stErr.message,
          });
        }

        syncAllStoresJob.completed_stores = i + 1;
        if (i < stores.length - 1 && !syncAllStoresJob.cancel_requested) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    } catch (err) {
      syncAllStoresJob.failed_stores.push({
        nama_toko: 'Sistem',
        saluran: '-',
        error: err.message,
      });
    } finally {
      syncAllStoresJob.running = false;
      syncAllStoresJob.current_store = null;
      syncAllStoresJob.finished_at = new Date().toISOString();
      console.log(
        `[Sync All Products (${mode})] Selesai: ${syncAllStoresJob.completed_stores}/${syncAllStoresJob.total_stores} toko, ` +
        `${syncAllStoresJob.total_products} produk, rename=${syncAllStoresJob.sku_renamed}, relink=${syncAllStoresJob.sku_relinked}, gagal=${syncAllStoresJob.failed_stores.length}`
      );
    }
  })();

  return { started: true, already_running: false, job: getSyncAllStoresStatus() };
}

export async function handleProductsRoutes(req, res, pathname, urlObj, { pool, laravelPool, shopeeService, tiktokService }) {
  // 00a. Summary jumlah produk Marketplace & Master sebelum hapus massal
  if (pathname === '/api/marketplace/products/delete-all-summary' && req.method === 'GET') {
    try {
      const kodePerusahaan = String(urlObj.searchParams.get('kode_perusahaan') || 'RSG').trim();
      const [[mktRow]] = await pool.query(
        'SELECT COUNT(*) AS cnt FROM produk_marketplace WHERE kode_perusahaan IS NULL OR kode_perusahaan = ?',
        [kodePerusahaan]
      );
      const [[masterRow]] = await pool.query(
        'SELECT COUNT(*) AS cnt FROM produk_master WHERE kode_perusahaan IS NULL OR kode_perusahaan = ?',
        [kodePerusahaan]
      );
      sendJson(res, 200, {
        status: 'success',
        kode_perusahaan: kodePerusahaan,
        marketplace_count: Number(mktRow?.cnt || 0),
        master_count: Number(masterRow?.cnt || 0)
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 00b. Hapus Semua Produk Marketplace / Master / Keduanya (Wajib Verifikasi PIN Server-Side)
  if (
    (pathname === '/api/marketplace/products/delete-all' ||
      pathname === '/api/marketplace/master/delete-all' ||
      pathname === '/api/produk/master/delete-all') &&
    req.method === 'POST'
  ) {
    try {
      const body = await parseJsonBody(req);
      const pin = body?.pin;
      const scope = String(body?.scope || '').trim().toLowerCase();
      const kodePerusahaan = String(body?.kode_perusahaan || 'RSG').trim();

      if (!['marketplace', 'master', 'both'].includes(scope)) {
        sendJson(res, 400, {
          status: 'error',
          message: 'Scope penghapusan tidak valid (marketplace, master, atau both)'
        });
        return true;
      }

      if (!String(pin ?? '').trim()) {
        sendJson(res, 400, { status: 'error', message: 'PIN keamanan wajib diisi' });
        return true;
      }

      if (!verifyDeleteAllPin(pin)) {
        sendJson(res, 403, { status: 'error', message: 'PIN salah! Penghapusan dibatalkan.' });
        return true;
      }

      if (scope === 'master') {
        await ensureSkuColumns(pool);
      }

      const conn = await pool.getConnection();
      let deletedMarketplace = 0;
      let deletedMaster = 0;

      try {
        await conn.beginTransaction();
        const whereClause = '(kode_perusahaan IS NULL OR kode_perusahaan = ?)';

        if (scope === 'marketplace' || scope === 'both') {
          const [resMkt] = await conn.query(
            `DELETE FROM produk_marketplace WHERE ${whereClause}`,
            [kodePerusahaan]
          );
          deletedMarketplace = Number(resMkt?.affectedRows || 0);
        }

        if (scope === 'master' || scope === 'both') {
          const [resMaster] = await conn.query(
            `DELETE FROM produk_master WHERE ${whereClause}`,
            [kodePerusahaan]
          );
          deletedMaster = Number(resMaster?.affectedRows || 0);

          if (scope === 'master') {
            await conn.query(
              `UPDATE produk_marketplace SET status_mapping = 'Belum Dimapping', kode_sku_master = NULL WHERE ${whereClause}`,
              [kodePerusahaan]
            );
          }
        }

        await conn.commit();
      } catch (txErr) {
        try {
          await conn.rollback();
        } catch (_) {}
        throw txErr;
      } finally {
        conn.release();
      }

      let message = '';
      if (scope === 'marketplace') {
        message = `Berhasil menghapus ${deletedMarketplace.toLocaleString('id-ID')} produk marketplace.`;
      } else if (scope === 'master') {
        message = `Berhasil menghapus ${deletedMaster.toLocaleString('id-ID')} master produk (status mapping marketplace direset).`;
      } else {
        message = `Berhasil menghapus ${deletedMarketplace.toLocaleString('id-ID')} produk marketplace & ${deletedMaster.toLocaleString('id-ID')} master produk.`;
      }

      sendJson(res, 200, {
        status: 'success',
        scope,
        kode_perusahaan: kodePerusahaan,
        deleted_marketplace: deletedMarketplace,
        deleted_master: deletedMaster,
        message
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0a. Lightweight endpoint untuk daftar opsi Master SKU (pencarian cepat)
  if (pathname === '/api/marketplace/master-sku-options' && req.method === 'GET') {
    try {
      const kodePerusahaan = urlObj.searchParams.get('kode_perusahaan');
      let sql = 'SELECT id, kode_sku, nama_produk, kategori, stok_fisik, harga_jual FROM produk_master';
      const params = [];
      if (kodePerusahaan) {
        sql += ' WHERE kode_perusahaan IS NULL OR kode_perusahaan = ?';
        params.push(kodePerusahaan);
      }
      sql += ' ORDER BY kode_sku ASC';
      const [rows] = await pool.query(sql, params);
      sendJson(res, 200, { status: 'success', data: rows });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0b. Sesuaikan / Remap SKU (Mapping lokal dan/atau Push Update SKU ke Shopee & TikTok)
  if (pathname === '/api/marketplace/products/remap-sku' && req.method === 'POST') {
    try {
      await ensureSkuColumns(pool);
      const body = await parseJsonBody(req);
      const items = Array.isArray(body?.items) ? body.items : [];
      const pushToMarketplace = Boolean(body?.push_to_marketplace);

      if (items.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Daftar items wajib diisi' });
        return true;
      }

      const results = [];
      let mappedCount = 0;
      let pushedCount = 0;
      let pushFailedCount = 0;

      for (const entry of items) {
        const id = entry?.id;
        const masterSku = String(entry?.master_sku || '').trim();
        const newMktSku = String(entry?.new_marketplace_sku || masterSku || '').trim();

        if (!id) {
          results.push({ id: null, mapped: false, pushed: false, error: 'ID produk kosong' });
          continue;
        }

        const [rows] = await pool.query('SELECT * FROM produk_marketplace WHERE id = ? LIMIT 1', [id]);
        if (!rows || rows.length === 0) {
          results.push({ id, mapped: false, pushed: false, error: 'Produk tidak ditemukan di database' });
          continue;
        }
        const row = rows[0];

        // 1. Simpan mapping lokal terlebih dahulu jika masterSku diisi
        let itemMapped = false;
        if (masterSku) {
          await pool.query(
            `UPDATE produk_marketplace SET kode_sku_master = ?, status_mapping = 'Sudah Dimapping', diperbarui_pada = CURRENT_TIMESTAMP WHERE id = ?`,
            [masterSku, id]
          );
          itemMapped = true;
          mappedCount++;
        }

        if (!pushToMarketplace || !newMktSku) {
          results.push({
            id,
            nama_produk: row.nama_produk,
            nama_toko: row.nama_toko,
            saluran: row.saluran,
            old_sku: row.sku_marketplace,
            master_sku: masterSku,
            new_sku: row.sku_marketplace,
            mapped: itemMapped,
            pushed: false,
            error: null
          });
          continue;
        }

        // 2. Push update SKU ke Shopee / TikTok Seller Center
        const itemId = row.id_produk_marketplace;
        let variantId = row.id_varian_marketplace || '';
        if (!variantId && row.id) {
          const parts = String(row.id).split('_');
          if (parts.length >= 4) {
            variantId = parts[parts.length - 1];
          }
        }

        const [storeRows] = await pool.query(
          `SELECT * FROM toko_marketplace WHERE saluran = ? AND (id_toko = ? OR cipher_toko = ? OR id = ? OR LOWER(TRIM(nama_toko)) = LOWER(TRIM(?))) LIMIT 1`,
          [row.saluran, row.id_toko || '', row.id_toko || '', row.id_toko || '', row.nama_toko || '']
        );
        const store = storeRows && storeRows[0];

        if (!store || !store.token_akses) {
          pushFailedCount++;
          results.push({
            id,
            nama_produk: row.nama_produk,
            nama_toko: row.nama_toko,
            saluran: row.saluran,
            old_sku: row.sku_marketplace,
            master_sku: masterSku,
            new_sku: newMktSku,
            mapped: itemMapped,
            pushed: false,
            error: 'Token toko tidak ditemukan / belum terhubung'
          });
          continue;
        }

        try {
          if (row.saluran === 'shopee') {
            const shopId = store.id_toko || row.id_toko;
            let token = store.token_akses;
            try {
              await shopeeService.updateSku(shopId, token, itemId, variantId, newMktSku);
            } catch (pushErr) {
              if (store.token_refresh && /token|auth|expired|invalid/i.test(pushErr.message)) {
                const ref = await shopeeService.refreshAccessToken(store.token_refresh, shopId, false);
                if (ref?.access_token) {
                  token = ref.access_token;
                  await pool.query(
                    'UPDATE toko_marketplace SET token_akses = ?, token_refresh = ?, diperbarui_pada = CURRENT_TIMESTAMP WHERE id = ?',
                    [token, ref.refresh_token || store.token_refresh, store.id]
                  );
                  await shopeeService.updateSku(shopId, token, itemId, variantId, newMktSku);
                } else {
                  throw pushErr;
                }
              } else {
                throw pushErr;
              }
            }
          } else if (row.saluran === 'tiktok') {
            let token = store.token_akses;
            let cipher = store.cipher_toko || store.id_toko;
            if (!cipher || String(cipher).startsWith('tk_')) {
              const shops = await tiktokService.getShopInfo(token).catch(() => []);
              const matched = shops.find(s => s.name?.toLowerCase().trim() === store.nama_toko?.toLowerCase().trim()) || shops[0];
              if (matched?.cipher) cipher = matched.cipher;
            }
            try {
              await tiktokService.updateSku(token, cipher, itemId, variantId, newMktSku);
            } catch (pushErr) {
              if (store.token_refresh && /token|auth|expired|105002|105004/i.test(pushErr.message)) {
                const ref = await tiktokService.refreshAccessToken(store.token_refresh);
                if (ref?.access_token) {
                  token = ref.access_token;
                  await pool.query(
                    'UPDATE toko_marketplace SET token_akses = ?, token_refresh = ?, diperbarui_pada = CURRENT_TIMESTAMP WHERE id = ?',
                    [token, ref.refresh_token || store.token_refresh, store.id]
                  );
                  await tiktokService.updateSku(token, cipher, itemId, variantId, newMktSku);
                } else {
                  throw pushErr;
                }
              } else {
                throw pushErr;
              }
            }
          } else {
            throw new Error(`Saluran "${row.saluran}" belum mendukung push update SKU otomatis`);
          }

          await pool.query(
            `UPDATE produk_marketplace SET sku_marketplace = ?, kode_sku_master = COALESCE(NULLIF(?, ''), kode_sku_master), status_mapping = 'Sudah Dimapping', diperbarui_pada = CURRENT_TIMESTAMP WHERE id = ?`,
            [newMktSku, masterSku, id]
          );
          pushedCount++;
          results.push({
            id,
            nama_produk: row.nama_produk,
            nama_toko: row.nama_toko,
            saluran: row.saluran,
            old_sku: row.sku_marketplace,
            master_sku: masterSku,
            new_sku: newMktSku,
            mapped: itemMapped,
            pushed: true,
            error: null
          });
        } catch (pushErr) {
          pushFailedCount++;
          results.push({
            id,
            nama_produk: row.nama_produk,
            nama_toko: row.nama_toko,
            saluran: row.saluran,
            old_sku: row.sku_marketplace,
            master_sku: masterSku,
            new_sku: newMktSku,
            mapped: itemMapped,
            pushed: false,
            error: pushErr.message
          });
        }
      }

      sendJson(res, 200, {
        status: 'success',
        summary: {
          total: items.length,
          mapped: mappedCount,
          pushed: pushedCount,
          push_failed: pushFailedCount
        },
        results
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0c. Salin SEMUA produk yang belum dimapping dari DB MySQL ke produk_master (Batch SQL)
  if (pathname === '/api/marketplace/products/import-all-to-master' && req.method === 'POST') {
    try {
      await ensureSkuColumns(pool);
      const body = await parseJsonBody(req);
      const { kode_perusahaan, channel, toko, search } = body || {};

      const { whereClauses, whereParams } = buildProductBaseFilters({
        kodePerusahaan: kode_perusahaan,
        channel,
        toko,
        search
      });
      whereClauses.unshift('(m0.id IS NULL AND m.id IS NULL AND m2.id IS NULL)');
      const whereSql = ` WHERE ${whereClauses.join(' AND ')}`;

      const [unmappedRows] = await pool.query(`
        SELECT pm.id, pm.id_produk_marketplace, pm.kode_perusahaan, pm.nama_produk,
               pm.sku_marketplace, pm.harga_jual, pm.stok_marketplace, pm.foto_produk
        FROM produk_marketplace pm
        LEFT JOIN produk_master m0
          ON m0.kode_sku = pm.kode_sku_master AND pm.kode_sku_master IS NOT NULL AND pm.kode_sku_master != ''
        LEFT JOIN produk_master m
          ON m.kode_sku = pm.sku_marketplace AND m.kode_sku != ''
        LEFT JOIN produk_master m2
          ON m2.kode_sku = CONCAT(IFNULL(pm.kode_perusahaan, 'RSG'), '-', pm.sku_marketplace) AND pm.sku_marketplace != ''
        ${whereSql}
        ORDER BY pm.ditarik_pada DESC
      `, whereParams);

      if (!unmappedRows || unmappedRows.length === 0) {
        sendJson(res, 200, {
          status: 'success',
          total_unmapped_rows: 0,
          unique_skus: 0,
          inserted_master: 0
        });
        return true;
      }

      const uniqueMasterMap = new Map();
      const emptySkuPatches = [];
      const allIds = [];

      for (const r of unmappedRows) {
        allIds.push(r.id);
        const origSku = (r.sku_marketplace || '').trim();
        const rawSku = (origSku || `MKT-${r.id_produk_marketplace || r.id}`).slice(0, 250);
        if (!origSku) {
          emptySkuPatches.push({ id: r.id, sku: rawSku });
        }
        const skuKey = rawSku.toLowerCase();
        if (!uniqueMasterMap.has(skuKey)) {
          const nama = (r.nama_produk || rawSku).trim().slice(0, 250);
          const statusOrder = (/\b(po|pre[\s-]?order)\b/i.test(nama) || /^po[-_\s]/i.test(rawSku))
            ? 'Pre Order'
            : 'Ready Stok';
          const tipeSet = (/^set[-_]/i.test(rawSku) || /\b(setelan|satu set|bundle)\b/i.test(nama))
            ? 'Bundle / Set'
            : 'Single';
          const hargaJual = Number(r.harga_jual || 0);
          const hargaModal = Math.round(hargaJual * 0.65);
          const stokFisik = parseInt(r.stok_marketplace || 0, 10) || 0;

          uniqueMasterMap.set(skuKey, [
            r.kode_perusahaan || kode_perusahaan || 'RSG',
            rawSku,
            detectSkuInduk(rawSku) || rawSku,
            nama,
            'Gamis Casual',
            'PCS',
            hargaJual,
            hargaModal,
            stokFisik,
            'Aktif',
            statusOrder,
            tipeSet,
            r.foto_produk || ''
          ]);
        }
      }

      const uniqueRows = Array.from(uniqueMasterMap.values());
      let insertedCount = 0;

      for (let i = 0; i < uniqueRows.length; i += 500) {
        const chunk = uniqueRows.slice(i, i + 500);
        const [insRes] = await pool.query(`
          INSERT IGNORE INTO produk_master (
            kode_perusahaan, kode_sku, sku_induk, nama_produk, kategori, satuan,
            harga_jual, harga_modal, stok_fisik, status, status_order, tipe_set, foto_produk
          ) VALUES ?
        `, [chunk]);
        insertedCount += Number(insRes?.affectedRows || 0);
      }

      for (let i = 0; i < allIds.length; i += 1000) {
        const idChunk = allIds.slice(i, i + 1000);
        await pool.query(
          `UPDATE produk_marketplace SET status_mapping = 'Sudah di Master' WHERE id IN (?)`,
          [idChunk]
        );
      }

      for (const patch of emptySkuPatches) {
        await pool.query(
          `UPDATE produk_marketplace SET kode_sku_master = ? WHERE id = ?`,
          [patch.sku, patch.id]
        );
      }

      sendJson(res, 200, {
        status: 'success',
        total_unmapped_rows: unmappedRows.length,
        unique_skus: uniqueRows.length,
        inserted_master: insertedCount
      });
      return true;
    } catch (err) {
      console.error('[Import All To Master Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0d. Cek perbedaan SKU antara produk_marketplace terbaru vs produk_master
  if (pathname === '/api/marketplace/products/sku-diff' && req.method === 'GET') {
    try {
      await ensureSkuColumns(pool);
      const kodePerusahaan = String(urlObj.searchParams.get('kode_perusahaan') || 'RSG').trim();
      const companyFilterPm = '(pm.kode_perusahaan IS NULL OR pm.kode_perusahaan = ?)';
      const companyFilterM = '(kode_perusahaan IS NULL OR kode_perusahaan = ?)';

      // 1) Baris yang sudah di-mapping (kode_sku_master -> produk_master), tapi sku_marketplace terbaru beda
      const [mappedDiffRows] = await pool.query(`
        SELECT
          pm.id AS pm_id,
          pm.id_produk_marketplace,
          pm.saluran,
          pm.nama_toko,
          pm.nama_produk,
          pm.varian,
          pm.foto_produk,
          TRIM(pm.sku_marketplace) AS new_sku,
          m0.id AS old_master_id,
          TRIM(m0.kode_sku) AS old_sku,
          m0.nama_produk AS old_master_nama,
          m0.stok_fisik AS old_stok
        FROM produk_marketplace pm
        INNER JOIN produk_master m0
          ON (m0.kode_perusahaan IS NULL OR m0.kode_perusahaan = ?)
         AND LOWER(TRIM(m0.kode_sku)) = LOWER(TRIM(pm.kode_sku_master))
        WHERE ${companyFilterPm}
          AND pm.kode_sku_master IS NOT NULL AND TRIM(pm.kode_sku_master) != ''
          AND pm.sku_marketplace IS NOT NULL AND TRIM(pm.sku_marketplace) != ''
          AND LOWER(TRIM(pm.sku_marketplace)) != LOWER(TRIM(m0.kode_sku))
        ORDER BY pm.ditarik_pada DESC
      `, [kodePerusahaan, kodePerusahaan]);

      // 2) Baris belum dimapping yg sudah punya SKU asli (bukan placeholder),
      //    cocok dg master SKU placeholder (SHOPEE-<item_id>-... / MKT-<item_id>... / TIKTOK-<item_id>...)
      const [placeholderMasterRows] = await pool.query(`
        SELECT id, TRIM(kode_sku) AS kode_sku, nama_produk, stok_fisik
        FROM produk_master
        WHERE ${companyFilterM}
          AND (
            kode_sku REGEXP '^(SHOPEE|TIKTOK|MKT|SKU)[-_][0-9]+'
          )
      `, [kodePerusahaan]);

      const [unmappedWithSkuRows] = await pool.query(`
        SELECT
          pm.id AS pm_id,
          pm.id_produk_marketplace,
          pm.saluran,
          pm.nama_toko,
          pm.nama_produk,
          pm.varian,
          pm.foto_produk,
          TRIM(pm.sku_marketplace) AS new_sku
        FROM produk_marketplace pm
        LEFT JOIN produk_master m0
          ON m0.kode_sku = pm.kode_sku_master AND pm.kode_sku_master IS NOT NULL AND pm.kode_sku_master != ''
        LEFT JOIN produk_master m
          ON LOWER(TRIM(m.kode_sku)) = LOWER(TRIM(pm.sku_marketplace)) AND pm.sku_marketplace != ''
        LEFT JOIN produk_master m2
          ON LOWER(TRIM(m2.kode_sku)) = LOWER(CONCAT(IFNULL(pm.kode_perusahaan, 'RSG'), '-', TRIM(pm.sku_marketplace))) AND pm.sku_marketplace != ''
        WHERE ${companyFilterPm}
          AND m0.id IS NULL AND m.id IS NULL AND m2.id IS NULL
          AND pm.sku_marketplace IS NOT NULL AND TRIM(pm.sku_marketplace) != ''
          AND pm.id_produk_marketplace IS NOT NULL AND TRIM(pm.id_produk_marketplace) != ''
        ORDER BY pm.ditarik_pada DESC
      `, [kodePerusahaan]);

      // Ambil semua SKU master untuk cek apakah new_sku sudah ada
      const [allMasterSkus] = await pool.query(
        `SELECT id, TRIM(kode_sku) AS kode_sku, stok_fisik FROM produk_master WHERE ${companyFilterM}`,
        [kodePerusahaan]
      );
      const masterByLowerSku = new Map();
      for (const mr of allMasterSkus) {
        if (mr.kode_sku) masterByLowerSku.set(mr.kode_sku.toLowerCase(), mr);
      }

      const diffMap = new Map();
      const addDiff = (entry) => {
        if (!entry.new_sku || isPlaceholderSku(entry.new_sku)) return;
        const key = `${entry.old_master_id}::${entry.new_sku.toLowerCase()}`;
        if (!diffMap.has(key)) {
          const target = masterByLowerSku.get(entry.new_sku.toLowerCase()) || null;
          diffMap.set(key, {
            key,
            old_master_id: entry.old_master_id,
            old_sku: entry.old_sku,
            old_master_nama: entry.old_master_nama,
            old_stok: Number(entry.old_stok || 0),
            new_sku: entry.new_sku,
            new_sku_induk: detectSkuInduk(entry.new_sku) || entry.new_sku,
            nama_produk: entry.nama_produk,
            varian: entry.varian || '',
            foto_produk: entry.foto_produk || '',
            saluran: entry.saluran,
            stores: entry.nama_toko ? [entry.nama_toko] : [],
            pm_ids: [entry.pm_id],
            target_master_exists: Boolean(target && target.id !== entry.old_master_id),
            target_master_id: target && target.id !== entry.old_master_id ? target.id : null,
            target_master_stok: target && target.id !== entry.old_master_id ? Number(target.stok_fisik || 0) : 0,
            action: target && target.id !== entry.old_master_id ? 'merge' : 'rename',
            is_placeholder_old: isPlaceholderSku(entry.old_sku),
            reason: entry.reason
          });
        } else {
          const existing = diffMap.get(key);
          if (!existing.pm_ids.includes(entry.pm_id)) existing.pm_ids.push(entry.pm_id);
          if (entry.nama_toko && !existing.stores.includes(entry.nama_toko)) existing.stores.push(entry.nama_toko);
        }
      };

      for (const r of mappedDiffRows) {
        addDiff({ ...r, reason: 'Mapping SKU berbeda' });
      }

      // Index placeholder master by embedded item_id
      const phByItemId = new Map();
      for (const ph of placeholderMasterRows) {
        const m = String(ph.kode_sku).match(/^(?:SHOPEE|TIKTOK|MKT|SKU)[-_](\d+)/i);
        if (m && m[1]) {
          const arr = phByItemId.get(m[1]) || [];
          arr.push(ph);
          phByItemId.set(m[1], arr);
        }
      }

      for (const r of unmappedWithSkuRows) {
        if (isPlaceholderSku(r.new_sku)) continue;
        const itemId = String(r.id_produk_marketplace || '').trim();
        const phList = phByItemId.get(itemId);
        if (!phList || phList.length === 0) continue;

        const cleanVarian = String(r.varian || '').trim().toLowerCase();
        const cleanNama = String(r.nama_produk || '').trim().toLowerCase();
        let matchedPh = phList.find((ph) => {
          const phNama = String(ph.nama_produk || '').trim().toLowerCase();
          if (cleanVarian && cleanVarian !== 'standard' && cleanVarian !== 'default' && phNama.includes(cleanVarian)) {
            return true;
          }
          return phNama === cleanNama;
        });
        if (!matchedPh && phList.length === 1) {
          matchedPh = phList[0];
        }
        if (matchedPh && matchedPh.kode_sku.toLowerCase() !== r.new_sku.toLowerCase()) {
          addDiff({
            ...r,
            old_master_id: matchedPh.id,
            old_sku: matchedPh.kode_sku,
            old_master_nama: matchedPh.nama_produk,
            old_stok: matchedPh.stok_fisik,
            reason: 'SKU lama placeholder cocok ID produk'
          });
        }
      }

      const items = Array.from(diffMap.values());
      sendJson(res, 200, {
        status: 'success',
        summary: {
          total: items.length,
          rename_count: items.filter((i) => i.action === 'rename').length,
          merge_count: items.filter((i) => i.action === 'merge').length
        },
        data: items
      });
      return true;
    } catch (err) {
      console.error('[SKU Diff Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0e. Terapkan sinkronisasi SKU dari Marketplace -> Master (Rename / Gabung)
  if (pathname === '/api/marketplace/products/sync-sku-from-marketplace' && req.method === 'POST') {
    try {
      await ensureSkuColumns(pool);
      const body = await parseJsonBody(req);
      const kodePerusahaan = String(body?.kode_perusahaan || 'RSG').trim();
      const items = Array.isArray(body?.items) ? body.items : [];
      const deleteMergedOld = Boolean(body?.delete_merged_old_master);

      if (items.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Pilih minimal 1 SKU untuk disinkronkan' });
        return true;
      }

      let renamed = 0;
      let merged = 0;
      let deletedOld = 0;
      let failed = 0;
      const results = [];

      for (const it of items) {
        const oldMasterId = it?.old_master_id;
        const oldSku = String(it?.old_sku || '').trim();
        const newSku = String(it?.new_sku || '').trim().slice(0, 250);
        const pmIds = Array.isArray(it?.pm_ids) ? it.pm_ids.filter(Boolean) : [];

        if (!oldMasterId || !oldSku || !newSku || oldSku.toLowerCase() === newSku.toLowerCase()) {
          failed++;
          results.push({ old_sku: oldSku, new_sku: newSku, status: 'failed', error: 'Data SKU tidak valid' });
          continue;
        }

        try {
          const [targetRows] = await pool.query(
            `SELECT id, kode_sku FROM produk_master
             WHERE (kode_perusahaan IS NULL OR kode_perusahaan = ?)
               AND LOWER(TRIM(kode_sku)) = LOWER(?)
             LIMIT 1`,
            [kodePerusahaan, newSku]
          );
          const targetExists = targetRows.length > 0 && String(targetRows[0].id) !== String(oldMasterId);

          if (!targetExists) {
            // Rename SKU Master (stok & HPP tetap aman)
            const newSkuInduk = detectSkuInduk(newSku) || newSku;
            await pool.query(
              `UPDATE produk_master SET kode_sku = ?, sku_induk = ? WHERE id = ?`,
              [newSku, newSkuInduk, oldMasterId]
            );
            if (pmIds.length > 0) {
              await pool.query(
                `UPDATE produk_marketplace SET kode_sku_master = ?, status_mapping = 'Sudah di Master', diperbarui_pada = CURRENT_TIMESTAMP WHERE id IN (?)`,
                [newSku, pmIds]
              );
            }
            await pool.query(
              `UPDATE produk_marketplace SET kode_sku_master = ?, status_mapping = 'Sudah di Master', diperbarui_pada = CURRENT_TIMESTAMP WHERE LOWER(TRIM(kode_sku_master)) = LOWER(?)`,
              [newSku, oldSku]
            );
            renamed++;
            results.push({ old_sku: oldSku, new_sku: newSku, status: 'renamed' });
          } else {
            // Merge: arahkan mapping marketplace ke Master target yang sudah ada
            const targetSku = targetRows[0].kode_sku;
            if (pmIds.length > 0) {
              await pool.query(
                `UPDATE produk_marketplace SET kode_sku_master = ?, status_mapping = 'Sudah di Master', diperbarui_pada = CURRENT_TIMESTAMP WHERE id IN (?)`,
                [targetSku, pmIds]
              );
            }
            await pool.query(
              `UPDATE produk_marketplace SET kode_sku_master = ?, status_mapping = 'Sudah di Master', diperbarui_pada = CURRENT_TIMESTAMP WHERE LOWER(TRIM(kode_sku_master)) = LOWER(?)`,
              [targetSku, oldSku]
            );
            let oldDeletedFlag = false;
            if (deleteMergedOld) {
              const [[stillUsed]] = await pool.query(
                `SELECT COUNT(*) AS cnt FROM produk_marketplace
                 WHERE LOWER(TRIM(sku_marketplace)) = LOWER(?) OR LOWER(TRIM(kode_sku_master)) = LOWER(?)`,
                [oldSku, oldSku]
              );
              if (Number(stillUsed?.cnt || 0) === 0) {
                const [delRes] = await pool.query('DELETE FROM produk_master WHERE id = ?', [oldMasterId]);
                if (Number(delRes?.affectedRows || 0) > 0) {
                  deletedOld++;
                  oldDeletedFlag = true;
                }
              }
            }
            merged++;
            results.push({ old_sku: oldSku, new_sku: targetSku, status: 'merged', deleted_old: oldDeletedFlag });
          }
        } catch (itemErr) {
          failed++;
          results.push({ old_sku: oldSku, new_sku: newSku, status: 'failed', error: itemErr.message });
        }
      }

      sendJson(res, 200, {
        status: 'success',
        summary: {
          total: items.length,
          renamed,
          merged,
          deleted_old: deletedOld,
          failed
        },
        results
      });
      return true;
    } catch (err) {
      console.error('[Sync SKU From Marketplace Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0f. Background Sync Semua Toko (Manual 1-klik / Anti-Timeout untuk puluhan toko & puluhan ribu produk)
  if (pathname === '/api/marketplace/products/sync-all-stores' && req.method === 'POST') {
    const result = startSyncAllStoresProducts({ pool, laravelPool, shopeeService, tiktokService }, 'manual');
    sendJson(res, 200, {
      status: result.already_running ? 'already_running' : 'started',
      job: result.job
    });
    return true;
  }

  if (pathname === '/api/marketplace/products/sync-all-status' && req.method === 'GET') {
    sendJson(res, 200, {
      status: 'success',
      job: getSyncAllStoresStatus()
    });
    return true;
  }

  if (pathname === '/api/marketplace/products/sync-all-cancel' && req.method === 'POST') {
    const cancelled = cancelSyncAllStores();
    sendJson(res, 200, {
      status: 'success',
      cancelled,
      job: getSyncAllStoresStatus()
    });
    return true;
  }

  // 1. API Ambil Data Produk Marketplace Staging dari MySQL
  if (pathname === '/api/marketplace/products' && req.method === 'GET') {
    try {
      await ensureSkuColumns(pool);
      const kodePerusahaan = urlObj.searchParams.get('kode_perusahaan');
      const pageParam = urlObj.searchParams.get('page');
      const limitParam = urlObj.searchParams.get('limit') || urlObj.searchParams.get('entriesPerPage');
      const search = urlObj.searchParams.get('search');
      const channel = urlObj.searchParams.get('channel');
      const toko = urlObj.searchParams.get('toko') || urlObj.searchParams.get('shop_id') || urlObj.searchParams.get('id_toko');
      const mapping = urlObj.searchParams.get('mapping'); // 'Belum Dimapping' | 'Sudah Dimapping'

      const isPaginated = pageParam !== null || limitParam !== null;
      const page = Math.max(1, parseInt(pageParam, 10) || 1);
      const limit = Math.max(1, Math.min(200, parseInt(limitParam, 10) || 50));
      const offset = (page - 1) * limit;

      const { whereClauses, whereParams } = buildProductBaseFilters({
        kodePerusahaan,
        channel,
        toko,
        search
      });
      const baseWhereSql = whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';
      const baseWhereParams = [...whereParams];

      const tabParam = urlObj.searchParams.get('tab');

      let havingClauses = [];
      if (mapping === 'Belum Dimapping' || tabParam === 'belum_dimapping') {
        havingClauses.push("status = 'Belum Dimapping'");
      } else if (mapping === 'Sudah Dimapping' || tabParam === 'sudah_dimapping') {
        havingClauses.push("status = 'Sudah di Master'");
      }

      if (tabParam === 'tersedia') {
        whereClauses.push('CAST(pm.stok_marketplace AS SIGNED) > 0');
      } else if (tabParam === 'habis') {
        whereClauses.push('(CAST(pm.stok_marketplace AS SIGNED) <= 0 OR pm.stok_marketplace IS NULL)');
      }

      const havingSql = havingClauses.length > 0 ? ` HAVING ${havingClauses.join(' AND ')}` : '';
      const whereSql = whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';

      // Hitung total jika dipaginasi
      let total = 0;
      if (isPaginated) {
        const countSql = `
          SELECT COUNT(*) as total FROM (
            SELECT 
              pm.id,
              CASE 
                WHEN m0.id IS NOT NULL THEN 'Sudah di Master'
                WHEN m.id IS NOT NULL THEN 'Sudah di Master'
                WHEN m2.id IS NOT NULL THEN 'Sudah di Master'
                ELSE 'Belum Dimapping'
              END as status
            FROM produk_marketplace pm
            LEFT JOIN produk_master m0 
              ON m0.kode_sku = pm.kode_sku_master AND pm.kode_sku_master IS NOT NULL AND pm.kode_sku_master != ''
            LEFT JOIN produk_master m 
              ON m.kode_sku = pm.sku_marketplace AND m.kode_sku != ''
            LEFT JOIN produk_master m2 
              ON m2.kode_sku = CONCAT(IFNULL(pm.kode_perusahaan, 'RSG'), '-', pm.sku_marketplace) AND pm.sku_marketplace != ''
            ${whereSql}
            ${havingSql}
          ) sub
        `;
        const [[countRow]] = await pool.query(countSql, whereParams);
        total = Number(countRow?.total || 0);
      }

      let sql = `
        SELECT 
          pm.id, 
          pm.id_produk_marketplace as item_id, 
          pm.id_varian_marketplace,
          pm.kode_perusahaan as company_code,
          pm.saluran as channel, 
          pm.nama_saluran as channelName, 
          pm.nama_toko as shopName,
          pm.id_toko as shopId, 
          pm.nama_produk, 
          pm.sku_marketplace, 
          pm.kode_sku_master,
          COALESCE(m0.kode_sku, m.kode_sku, m2.kode_sku) AS matched_master_sku,
          COALESCE(m0.nama_produk, m.nama_produk, m2.nama_produk) AS matched_master_name,
          pm.harga_jual,
          pm.stok_marketplace, 
          pm.varian as varian_marketplace, 
          pm.foto_produk,
          CASE 
            WHEN m0.id IS NOT NULL THEN 'Sudah di Master'
            WHEN m.id IS NOT NULL THEN 'Sudah di Master'
            WHEN m2.id IS NOT NULL THEN 'Sudah di Master'
            ELSE 'Belum Dimapping'
          END as status,
          DATE_FORMAT(pm.ditarik_pada, '%d %b %Y, %H:%i') as syncedAt
        FROM produk_marketplace pm
        LEFT JOIN produk_master m0 
          ON m0.kode_sku = pm.kode_sku_master AND pm.kode_sku_master IS NOT NULL AND pm.kode_sku_master != ''
        LEFT JOIN produk_master m 
          ON m.kode_sku = pm.sku_marketplace AND m.kode_sku != ''
        LEFT JOIN produk_master m2 
          ON m2.kode_sku = CONCAT(IFNULL(pm.kode_perusahaan, 'RSG'), '-', pm.sku_marketplace) AND pm.sku_marketplace != ''
        ${whereSql}
        ${havingSql}
        ORDER BY pm.ditarik_pada DESC
      `;

      let queryParams = [...whereParams];
      if (isPaginated) {
        sql += ' LIMIT ? OFFSET ?';
        queryParams.push(limit, offset);
      }

      // Hitung tab summary counts keseluruhan marketplace
      let tabCounts = { semua: 0, belum_dimapping: 0, sudah_dimapping: 0, tersedia: 0, habis: 0 };
      if (isPaginated) {
        const [[mktCountsRow]] = await pool.query(`
          SELECT 
            COUNT(*) as total_semua,
            SUM(CASE WHEN (m0.id IS NOT NULL OR m.id IS NOT NULL OR m2.id IS NOT NULL) THEN 1 ELSE 0 END) as total_sudah_dimapping,
            SUM(CASE WHEN (m0.id IS NULL AND m.id IS NULL AND m2.id IS NULL) THEN 1 ELSE 0 END) as total_belum_dimapping,
            SUM(CASE WHEN CAST(pm.stok_marketplace AS SIGNED) > 0 THEN 1 ELSE 0 END) as total_tersedia,
            SUM(CASE WHEN CAST(pm.stok_marketplace AS SIGNED) <= 0 OR pm.stok_marketplace IS NULL THEN 1 ELSE 0 END) as total_habis
          FROM produk_marketplace pm
          LEFT JOIN produk_master m0 
            ON m0.kode_sku = pm.kode_sku_master AND pm.kode_sku_master IS NOT NULL AND pm.kode_sku_master != ''
          LEFT JOIN produk_master m 
            ON m.kode_sku = pm.sku_marketplace AND m.kode_sku != ''
          LEFT JOIN produk_master m2 
            ON m2.kode_sku = CONCAT(IFNULL(pm.kode_perusahaan, 'RSG'), '-', pm.sku_marketplace) AND pm.sku_marketplace != ''
          ${baseWhereSql}
        `, baseWhereParams);

        if (mktCountsRow) {
          tabCounts = {
            semua: Number(mktCountsRow.total_semua || 0),
            belum_dimapping: Number(mktCountsRow.total_belum_dimapping || 0),
            sudah_dimapping: Number(mktCountsRow.total_sudah_dimapping || 0),
            tersedia: Number(mktCountsRow.total_tersedia || 0),
            habis: Number(mktCountsRow.total_habis || 0)
          };
        }
      }

      const [rows] = await pool.query(sql, queryParams);
      if (isPaginated) {
        sendJson(res, 200, {
          status: 'success',
          data: rows,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit) || 1
          },
          counts: tabCounts
        });
      } else {
        sendJson(res, 200, { status: 'success', data: rows });
      }
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 2. Update / Hapus satu produk marketplace staging
  const productIdMatch = pathname.match(/^\/api\/marketplace\/products\/([^/]+)$/);
  if (productIdMatch) productIdMatch[1] = decodeURIComponent(productIdMatch[1]);
  if (productIdMatch && req.method === 'PUT') {
    try {
      const body = await parseJsonBody(req);
      const columnMap = {
        nama_produk: 'nama_produk',
        sku_marketplace: 'sku_marketplace',
        harga_jual: 'harga_jual',
        stok_marketplace: 'stok_marketplace',
        varian_marketplace: 'varian',
        status: 'status_mapping'
      };
      const sets = [];
      const values = [];
      for (const [key, col] of Object.entries(columnMap)) {
        if (body[key] !== undefined) {
          sets.push(`${col} = ?`);
          values.push(key === 'varian_marketplace' ? String(body[key]).slice(0, 65000) : body[key]);
        }
      }
      if (sets.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Tidak ada field yang diubah' });
        return true;
      }
      values.push(productIdMatch[1]);
      const [result] = await pool.query(`UPDATE produk_marketplace SET ${sets.join(', ')} WHERE id = ?`, values);
      if (result.affectedRows === 0) {
        sendJson(res, 404, { status: 'error', message: 'Produk tidak ditemukan' });
        return true;
      }
      sendJson(res, 200, { status: 'success' });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  if (productIdMatch && req.method === 'DELETE') {
    try {
      const [result] = await pool.query('DELETE FROM produk_marketplace WHERE id = ?', [productIdMatch[1]]);
      if (result.affectedRows === 0) {
        sendJson(res, 404, { status: 'error', message: 'Produk tidak ditemukan' });
        return true;
      }
      sendJson(res, 200, { status: 'success' });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 3. Batch Update Status Produk Marketplace
  if (pathname === '/api/marketplace/products/batch-status' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { ids, status } = body;
      if (!Array.isArray(ids) || ids.length === 0 || !status) {
        sendJson(res, 400, { status: 'error', message: 'Parameter ids (array) dan status wajib diisi' });
        return true;
      }
      await pool.query('UPDATE produk_marketplace SET status_mapping = ? WHERE id IN (?)', [status, ids]);
      sendJson(res, 200, { status: 'success', count: ids.length });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 4. Shopee Products Sync API
  if (pathname === '/api/marketplace/shopee/products' && req.method === 'GET') {
    let shopId = urlObj.searchParams.get('shop_id') || '1030191310';
    let shopName = urlObj.searchParams.get('shop_name') || '';
    let accessToken = urlObj.searchParams.get('access_token');
    const limit = parseInt(urlObj.searchParams.get('limit')) || 100;

    try {
      let refreshToken = null;
      const [storeRows] = await pool.query(
        'SELECT id_toko, nama_toko, token_akses, token_refresh FROM toko_marketplace WHERE id_toko = ? OR id = ? LIMIT 1', 
        [shopId, shopId]
      );
      if (storeRows.length > 0) {
        shopId = storeRows[0].id_toko || shopId;
        shopName = shopName || storeRows[0].nama_toko;
        accessToken = storeRows[0].token_akses || accessToken;
        refreshToken = storeRows[0].token_refresh;
      }

      const liveTok = await fetchLiveLaravelToken(laravelPool, {
        channel: 'shopee',
        shopId,
        shopName
      });
      if (liveTok?.accessToken) {
        accessToken = liveTok.accessToken;
        refreshToken = liveTok.refreshToken || refreshToken;
        mirrorTokenToLocal(pool, shopId, 'shopee', liveTok);
      }

      console.log(`[Shopee] Syncing products for shop: ${shopName || shopId} (limit: ${limit})...`);
      let products = null;

      try {
        products = await shopeeService.syncProducts(shopId, accessToken, limit, shopName);
      } catch (syncErr) {
        console.log(`[Shopee Sync Warning]: ${syncErr.message}. Mencoba auto-refresh token...`);
        if (refreshToken) {
          const ref = await shopeeService.refreshAccessToken(refreshToken, shopId, false);
          if (ref && ref.access_token) {
            accessToken = ref.access_token;
            refreshToken = ref.refresh_token || refreshToken;
            const expiresAt = formatMysqlDateTime(new Date(Date.now() + Number(ref.expire_in || 14400) * 1000));
            
            await pool.query(`
              UPDATE toko_marketplace 
              SET token_akses = ?, token_refresh = ?, kadaluarsa_pada = ?, status_koneksi = 'Aktif (Terhubung)', diperbarui_pada = CURRENT_TIMESTAMP 
              WHERE id_toko = ?
            `, [accessToken, refreshToken, expiresAt, shopId]);

            syncRefreshedTokenToLaravel(laravelPool, liveTok?.laravel_store_id, {
              accessToken,
              refreshToken,
              expiresAt
            });

            console.log('[Shopee] Token berhasil di-refresh dan disimpan ke MySQL!');
            products = await shopeeService.syncProducts(shopId, accessToken, limit, shopName);
          } else {
            throw syncErr;
          }
        } else {
          throw syncErr;
        }
      }

      await ensureSkuColumns(pool);
      const numericId = await isProdukMarketplaceIdNumeric(pool);
      const skuSyncSummary = { renamed: 0, relinked: 0 };

      for (const p of products) {
        const finalShopName = shopName || p.shopName || 'Shopee Store';
        const cleanSku = (p.sku_marketplace || '').trim().slice(0, 120);
        const cleanVarian = (p.varian_marketplace || 'Standard').slice(0, 500);
        const cleanNama = (p.nama_produk || '').slice(0, 250);
        const cleanModelId = String(p.model_id || '');
        const cleanItemId = String(p.item_id || '');

        if (numericId) {
          const [existRows] = await pool.query(
            `SELECT id, sku_marketplace, kode_sku_master, kode_perusahaan FROM produk_marketplace
             WHERE saluran = 'shopee'
               AND id_produk_marketplace = ?
               AND (
                 (? != '' AND id_varian_marketplace = ?)
                 OR varian = ?
               )
             ORDER BY id ASC
             LIMIT 1`,
            [cleanItemId, cleanModelId, cleanModelId, cleanVarian]
          );

          if (existRows.length > 0) {
            const keepRow = existRows[0];
            const keepId = keepRow.id;
            await pool.query(
              `UPDATE produk_marketplace
               SET id_varian_marketplace = COALESCE(NULLIF(?, ''), id_varian_marketplace),
                   nama_produk = ?,
                   sku_marketplace = ?,
                   harga_jual = ?,
                   stok_marketplace = ?,
                   varian = ?,
                   nama_toko = ?,
                   id_toko = ?,
                   foto_produk = COALESCE(NULLIF(?, ''), foto_produk),
                   ditarik_pada = CURRENT_TIMESTAMP,
                   diperbarui_pada = CURRENT_TIMESTAMP
               WHERE id = ?`,
              [
                cleanModelId, cleanNama, cleanSku, p.harga_jual || 0, p.stok_marketplace || 0,
                cleanVarian, finalShopName, shopId, p.foto_produk || '', keepId
              ]
            );
            const syncRes = await syncMasterSkuOnMarketplaceChange(pool, {
              pmId: keepId,
              kodePerusahaan: keepRow.kode_perusahaan || 'RSG',
              oldSku: keepRow.sku_marketplace,
              oldMasterSku: keepRow.kode_sku_master,
              newSku: cleanSku
            });
            if (syncRes === 'renamed') skuSyncSummary.renamed++;
            else if (syncRes === 'relinked') skuSyncSummary.relinked++;
            if (cleanSku) {
              await pool.query(
                `DELETE FROM produk_marketplace WHERE saluran = 'shopee' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)) AND LOWER(TRIM(sku_marketplace)) = LOWER(?) AND id != ?`,
                [finalShopName, cleanSku, keepId]
              );
            }
          } else {
            if (cleanSku) {
              await pool.query(
                `DELETE FROM produk_marketplace WHERE saluran = 'shopee' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)) AND LOWER(TRIM(sku_marketplace)) = LOWER(?)`,
                [finalShopName, cleanSku]
              );
            }
            await pool.query(
              `INSERT INTO produk_marketplace (
                id_produk_marketplace, id_varian_marketplace, kode_perusahaan, saluran,
                nama_saluran, nama_toko, id_toko, nama_produk,
                sku_marketplace, harga_jual, stok_marketplace, varian, foto_produk, status_mapping
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                cleanItemId, cleanModelId, 'RSG', 'shopee',
                'Shopee Marketplace', finalShopName, shopId,
                cleanNama, cleanSku, p.harga_jual || 0, p.stok_marketplace || 0,
                cleanVarian, p.foto_produk || '', p.status || 'Belum Dimapping'
              ]
            );
          }
          continue;
        }

        const uniqueId = `shopee_${shopId}_${p.item_id}_${p.model_id || '0'}`;
        const [prevRows] = await pool.query(
          `SELECT id, sku_marketplace, kode_sku_master, kode_perusahaan FROM produk_marketplace WHERE id = ? LIMIT 1`,
          [uniqueId]
        );
        const prevRow = prevRows[0] || null;

        // Hapus baris lama di toko yang sama jika SKU-nya sama tapi beda ID, atau ItemID+model sama tapi beda toko
        if (cleanSku) {
          await pool.query(
            `DELETE FROM produk_marketplace WHERE saluran = 'shopee' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)) AND LOWER(TRIM(sku_marketplace)) = LOWER(?) AND id != ?`,
            [finalShopName, cleanSku, uniqueId]
          );
        }
        await pool.query(
          `DELETE FROM produk_marketplace WHERE saluran = 'shopee' AND id_produk_marketplace = ? AND varian = ? AND id != ?`,
          [cleanItemId, cleanVarian, uniqueId]
        );

        await pool.query(`
          INSERT INTO produk_marketplace (
            id, id_produk_marketplace, id_varian_marketplace, kode_perusahaan, saluran, 
            nama_saluran, nama_toko, id_toko, nama_produk, 
            sku_marketplace, harga_jual, stok_marketplace, varian, foto_produk, status_mapping
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            id_varian_marketplace = COALESCE(NULLIF(VALUES(id_varian_marketplace), ''), id_varian_marketplace),
            nama_produk = VALUES(nama_produk),
            sku_marketplace = VALUES(sku_marketplace),
            harga_jual = VALUES(harga_jual),
            stok_marketplace = VALUES(stok_marketplace),
            varian = VALUES(varian),
            nama_toko = VALUES(nama_toko),
            id_toko = VALUES(id_toko),
            foto_produk = COALESCE(NULLIF(VALUES(foto_produk), ''), foto_produk),
            ditarik_pada = CURRENT_TIMESTAMP,
            diperbarui_pada = CURRENT_TIMESTAMP
        `, [
          uniqueId, p.item_id, cleanModelId, 'RSG', 'shopee',
          'Shopee Marketplace', finalShopName, shopId,
          cleanNama, cleanSku, p.harga_jual || 0, p.stok_marketplace || 0,
          cleanVarian, p.foto_produk || '', p.status || 'Belum Dimapping'
        ]);

        if (prevRow) {
          const syncRes = await syncMasterSkuOnMarketplaceChange(pool, {
            pmId: uniqueId,
            kodePerusahaan: prevRow.kode_perusahaan || 'RSG',
            oldSku: prevRow.sku_marketplace,
            oldMasterSku: prevRow.kode_sku_master,
            newSku: cleanSku
          });
          if (syncRes === 'renamed') skuSyncSummary.renamed++;
          else if (syncRes === 'relinked') skuSyncSummary.relinked++;
        }
      }

      sendJson(res, 200, {
        status: 'success',
        count: products.length,
        sku_sync_summary: skuSyncSummary,
        data: products
      });
      return true;
    } catch (err) {
      console.error('[Shopee Sync Error]:', err.message);
      sendJson(res, 400, {
        status: 'error',
        message: err.message
      });
      return true;
    }
  }

  // 5. TikTok Products Sync API
  if (pathname === '/api/marketplace/tiktok/products' && req.method === 'GET') {
    let accessToken = urlObj.searchParams.get('access_token');
    let shopCipher = urlObj.searchParams.get('shop_cipher');
    let shopName = urlObj.searchParams.get('shop_name') || '';
    let shopId = urlObj.searchParams.get('shop_id') || '';

    try {
      let store = null;
      if (shopCipher || shopId || shopName) {
        const [matchedStores] = await pool.query(`
          SELECT id, id_toko, nama_toko, token_akses, token_refresh, cipher_toko 
          FROM toko_marketplace 
          WHERE saluran = 'tiktok' 
            AND (
              (? != '' AND (id_toko = ? OR cipher_toko = ? OR id = ?))
              OR (? != '' AND cipher_toko = ?)
              OR (? != '' AND nama_toko = ?)
            )
          LIMIT 1
        `, [
          shopId || '', shopId || '', shopId || '', shopId || '',
          shopCipher || '', shopCipher || '',
          shopName || '', shopName || ''
        ]);
        if (matchedStores.length > 0) store = matchedStores[0];
      }

      if (!store) {
        const [fallbackStores] = await pool.query("SELECT id, id_toko, nama_toko, token_akses, token_refresh, cipher_toko FROM toko_marketplace WHERE saluran = 'tiktok' LIMIT 1");
        if (fallbackStores.length > 0) store = fallbackStores[0];
      }

      if (store) {
        accessToken = store.token_akses || accessToken;
        shopCipher = store.cipher_toko || shopCipher || store.id_toko;
        shopId = store.id_toko || shopId || store.id;
        shopName = store.nama_toko || shopName;
      }

      const liveTok = await fetchLiveLaravelToken(laravelPool, {
        channel: 'tiktok',
        shopId,
        shopCipher,
        shopName
      });
      if (liveTok?.accessToken) {
        accessToken = liveTok.accessToken;
        shopCipher = liveTok.shopCipher || shopCipher;
        mirrorTokenToLocal(pool, store?.id || shopId, 'tiktok', liveTok);
      }
      const effectiveRefreshToken = liveTok?.refreshToken || store?.token_refresh;

      if (!shopCipher || shopCipher.startsWith('tk_')) {
        try {
          const shops = await tiktokService.getShopInfo(accessToken);
          if (shops && shops.length > 0) {
            const matched = shops.find(s => s.name?.toLowerCase().trim() === shopName?.toLowerCase().trim()) || shops[0];
            if (matched?.cipher) shopCipher = matched.cipher;
          }
        } catch (eInfo) {}
      }

      shopCipher = shopCipher || 'ROW_Hbd_fAAAAACqX58asQX4uCOsoefXXn4c';

      if (!accessToken) {
        sendJson(res, 400, { status: 'error', message: 'Token akses TikTok tidak ditemukan di database' });
        return true;
      }

      console.log(`[TikTok] Syncing all products for store: ${shopName || shopCipher} (ID: ${shopId})...`);
      let products = null;

      try {
        products = await tiktokService.syncProducts(accessToken, shopCipher, shopName, shopId);
      } catch (syncErr) {
        console.log(`[TikTok Sync Warning]: ${syncErr.message}. Mencoba auto-refresh token...`);
        if (effectiveRefreshToken) {
          const refreshed = await tiktokService.refreshAccessToken(effectiveRefreshToken);
          if (refreshed?.access_token) {
            accessToken = refreshed.access_token;
            const newRefreshToken = refreshed.refresh_token || effectiveRefreshToken;
            const rawExp = Number(refreshed.access_token_expire_in || 86400);
            const expDate = rawExp > 1000000000 ? new Date(rawExp * 1000) : new Date(Date.now() + rawExp * 1000);
            const expiresAt = formatMysqlDateTime(expDate);
            if (store?.id) {
              await pool.query(
                "UPDATE toko_marketplace SET token_akses = ?, token_refresh = ?, kadaluarsa_pada = ?, status_koneksi = 'Aktif (Terhubung)' WHERE id = ?",
                [accessToken, newRefreshToken, expiresAt, store.id]
              );
            }
            syncRefreshedTokenToLaravel(laravelPool, liveTok?.laravel_store_id, {
              accessToken,
              refreshToken: newRefreshToken,
              expiresAt
            });
            console.log('[TikTok] Token berhasil di-refresh dan disimpan!');
            products = await tiktokService.syncProducts(accessToken, shopCipher, shopName, shopId);
          } else {
            throw syncErr;
          }
        } else {
          throw syncErr;
        }
      }

      await ensureSkuColumns(pool);
      const numericId = await isProdukMarketplaceIdNumeric(pool);
      const skuSyncSummary = { renamed: 0, relinked: 0 };

      for (const p of products) {
        const finalShopName = p.shopName || shopName || 'TikTok Store';
        const finalShopId = p.shopId || shopId || shopCipher;
        const cleanSku = (p.sku_marketplace || '').trim().slice(0, 120);
        const cleanSkuId = String(p.sku_id || '');
        const cleanItemId = String(p.item_id || '');
        const cleanNama = (p.nama_produk || '').slice(0, 250);
        const cleanVarian = (p.varian_marketplace || 'Standard').slice(0, 500);

        if (numericId) {
          const [existRows] = await pool.query(
            `SELECT id, sku_marketplace, kode_sku_master, kode_perusahaan FROM produk_marketplace
             WHERE saluran = 'tiktok'
               AND id_produk_marketplace = ?
               AND (
                 (? != '' AND id_varian_marketplace = ?)
                 OR (? != '' AND COALESCE(varian, '') = ?)
                 OR COALESCE(sku_marketplace, '') = ?
               )
             ORDER BY id ASC
             LIMIT 1`,
            [cleanItemId, cleanSkuId, cleanSkuId, cleanVarian, cleanVarian, cleanSku]
          );

          if (existRows.length > 0) {
            const keepRow = existRows[0];
            const keepId = keepRow.id;
            await pool.query(
              `UPDATE produk_marketplace
               SET id_varian_marketplace = COALESCE(NULLIF(?, ''), id_varian_marketplace),
                   nama_produk = ?,
                   sku_marketplace = ?,
                   harga_jual = ?,
                   stok_marketplace = ?,
                   varian = ?,
                   nama_toko = ?,
                   id_toko = ?,
                   foto_produk = COALESCE(NULLIF(?, ''), foto_produk),
                   ditarik_pada = CURRENT_TIMESTAMP,
                   diperbarui_pada = CURRENT_TIMESTAMP
               WHERE id = ?`,
              [
                cleanSkuId, cleanNama, cleanSku, p.harga_jual || 0, p.stok_marketplace || 0,
                cleanVarian, finalShopName, finalShopId, p.foto_produk || '', keepId
              ]
            );
            const syncRes = await syncMasterSkuOnMarketplaceChange(pool, {
              pmId: keepId,
              kodePerusahaan: keepRow.kode_perusahaan || 'RSG',
              oldSku: keepRow.sku_marketplace,
              oldMasterSku: keepRow.kode_sku_master,
              newSku: cleanSku
            });
            if (syncRes === 'renamed') skuSyncSummary.renamed++;
            else if (syncRes === 'relinked') skuSyncSummary.relinked++;
            if (cleanSku) {
              await pool.query(
                `DELETE FROM produk_marketplace WHERE saluran = 'tiktok' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)) AND LOWER(TRIM(sku_marketplace)) = LOWER(?) AND id != ?`,
                [finalShopName, cleanSku, keepId]
              );
            }
          } else {
            if (cleanSku) {
              await pool.query(
                `DELETE FROM produk_marketplace WHERE saluran = 'tiktok' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)) AND LOWER(TRIM(sku_marketplace)) = LOWER(?)`,
                [finalShopName, cleanSku]
              );
            }
            await pool.query(
              `INSERT INTO produk_marketplace (
                id_produk_marketplace, id_varian_marketplace, kode_perusahaan, saluran,
                nama_saluran, nama_toko, id_toko, nama_produk,
                sku_marketplace, harga_jual, stok_marketplace, varian, foto_produk, status_mapping
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                cleanItemId, cleanSkuId, 'RSG', 'tiktok',
                'TikTok Shop', finalShopName, finalShopId,
                cleanNama, cleanSku, p.harga_jual || 0, p.stok_marketplace || 0,
                cleanVarian, p.foto_produk || '', p.status || 'Belum Dimapping'
              ]
            );
          }
          continue;
        }

        const uniqueId = p.id || `tiktok_${finalShopId}_${p.item_id}_${p.sku_id || '0'}`;
        const [prevRows] = await pool.query(
          `SELECT id, sku_marketplace, kode_sku_master, kode_perusahaan FROM produk_marketplace WHERE id = ? LIMIT 1`,
          [uniqueId]
        );
        const prevRow = prevRows[0] || null;

        // Hapus baris lama di toko yang sama jika SKU-nya sama tapi beda ID, atau ItemID+SKU sama tapi nyangkut di toko lain
        if (cleanSku) {
          await pool.query(
            `DELETE FROM produk_marketplace WHERE saluran = 'tiktok' AND LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)) AND LOWER(TRIM(sku_marketplace)) = LOWER(?) AND id != ?`,
            [finalShopName, cleanSku, uniqueId]
          );
        }
        await pool.query(
          `DELETE FROM produk_marketplace WHERE saluran = 'tiktok' AND id_produk_marketplace = ? AND COALESCE(sku_marketplace, '') = ? AND id != ?`,
          [cleanItemId, cleanSku, uniqueId]
        );

        await pool.query(`
          INSERT INTO produk_marketplace (
            id, id_produk_marketplace, id_varian_marketplace, kode_perusahaan, saluran, 
            nama_saluran, nama_toko, id_toko, nama_produk, 
            sku_marketplace, harga_jual, stok_marketplace, varian, foto_produk, status_mapping
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            id_varian_marketplace = COALESCE(NULLIF(VALUES(id_varian_marketplace), ''), id_varian_marketplace),
            nama_produk = VALUES(nama_produk),
            sku_marketplace = VALUES(sku_marketplace),
            harga_jual = VALUES(harga_jual),
            stok_marketplace = VALUES(stok_marketplace),
            varian = VALUES(varian),
            nama_toko = VALUES(nama_toko),
            id_toko = VALUES(id_toko),
            foto_produk = COALESCE(NULLIF(VALUES(foto_produk), ''), foto_produk),
            ditarik_pada = CURRENT_TIMESTAMP,
            diperbarui_pada = CURRENT_TIMESTAMP
        `, [
          uniqueId, p.item_id, cleanSkuId, 'RSG', 'tiktok',
          'TikTok Shop', finalShopName, finalShopId,
          cleanNama, cleanSku, p.harga_jual || 0, p.stok_marketplace || 0,
          cleanVarian, p.foto_produk || '', p.status || 'Belum Dimapping'
        ]);

        if (prevRow) {
          const syncRes = await syncMasterSkuOnMarketplaceChange(pool, {
            pmId: uniqueId,
            kodePerusahaan: prevRow.kode_perusahaan || 'RSG',
            oldSku: prevRow.sku_marketplace,
            oldMasterSku: prevRow.kode_sku_master,
            newSku: cleanSku
          });
          if (syncRes === 'renamed') skuSyncSummary.renamed++;
          else if (syncRes === 'relinked') skuSyncSummary.relinked++;
        }
      }

      sendJson(res, 200, {
        status: 'success',
        count: products.length,
        sku_sync_summary: skuSyncSummary,
        data: products
      });
      return true;
    } catch (err) {
      console.error('[TikTok Sync Error]:', err.message);
      sendJson(res, 400, {
        status: 'error',
        message: err.message
      });
      return true;
    }
  }

  return false;
}
