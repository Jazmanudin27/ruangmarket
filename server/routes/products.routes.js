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

      for (const p of products) {
        const finalShopName = shopName || p.shopName || 'Shopee Store';
        const cleanSku = (p.sku_marketplace || '').trim().slice(0, 120);
        const cleanVarian = (p.varian_marketplace || 'Standard').slice(0, 500);
        const cleanNama = (p.nama_produk || '').slice(0, 250);
        const cleanModelId = String(p.model_id || '');
        const cleanItemId = String(p.item_id || '');

        if (numericId) {
          const [existRows] = await pool.query(
            `SELECT id FROM produk_marketplace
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
            const keepId = existRows[0].id;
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
      }

      sendJson(res, 200, {
        status: 'success',
        count: products.length,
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
            `SELECT id FROM produk_marketplace
             WHERE saluran = 'tiktok'
               AND id_produk_marketplace = ?
               AND (
                 (? != '' AND id_varian_marketplace = ?)
                 OR COALESCE(sku_marketplace, '') = ?
               )
             ORDER BY id ASC
             LIMIT 1`,
            [cleanItemId, cleanSkuId, cleanSkuId, cleanSku]
          );

          if (existRows.length > 0) {
            const keepId = existRows[0].id;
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
      }

      sendJson(res, 200, {
        status: 'success',
        count: products.length,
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
