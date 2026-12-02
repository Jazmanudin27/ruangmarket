import { sendJson, parseJsonBody } from '../utils/response.js';
import * as XLSX from 'xlsx';
import { detectSkuKain, detectIdKategoriHpp, detectSkuInduk } from '../utils/autoDetector.util.js';

let skuIndukEnsured = false;
async function ensureSkuIndukColumn(pool) {
  if (skuIndukEnsured) return;
  try { await pool.query('ALTER TABLE produk_master ADD COLUMN sku_induk VARCHAR(255) NULL'); } catch (_) {}
  try { await pool.query('ALTER TABLE produk_master ADD INDEX idx_sku_induk (sku_induk)'); } catch (_) {}
  skuIndukEnsured = true;
}

let skuIndukBackfillPromise = null;
async function backfillEmptySkuInduk(pool) {
  if (skuIndukBackfillPromise) return skuIndukBackfillPromise;
  skuIndukBackfillPromise = (async () => {
    try {
      const [emptyRows] = await pool.query(
        "SELECT id, kode_sku FROM produk_master WHERE sku_induk IS NULL OR sku_induk = ''"
      );
      if (!emptyRows || emptyRows.length === 0) return 0;

      const updates = [];
      for (const row of emptyRows) {
        const det = detectSkuInduk(row.kode_sku);
        if (det) {
          updates.push({ id: row.id, sku_induk: det });
        }
      }

      const chunkSize = 500;
      for (let i = 0; i < updates.length; i += chunkSize) {
        const chunk = updates.slice(i, i + chunkSize);
        const caseParts = chunk.map(() => 'WHEN ? THEN ?').join(' ');
        const params = [];
        const ids = [];
        for (const u of chunk) {
          params.push(u.id, u.sku_induk);
          ids.push(u.id);
        }
        params.push(ids);
        await pool.query(
          `UPDATE produk_master SET sku_induk = CASE id ${caseParts} END WHERE id IN (?)`,
          params
        );
      }
      return updates.length;
    } catch (err) {
      console.warn('[Auto Backfill SKU Induk Warning]:', err.message);
      return 0;
    } finally {
      skuIndukBackfillPromise = null;
    }
  })();
  return skuIndukBackfillPromise;
}

function extractVariantLabel(kodeSku = '', skuInduk = '') {
  let s = String(kodeSku || '').trim().toUpperCase();
  if (s.startsWith('RSG-')) s = s.substring(4);
  const ind = String(skuInduk || '').trim().toUpperCase();
  if (!s || !ind || s === ind) return '';

  if (s.startsWith(`${ind}-`) || s.startsWith(`${ind}_`)) {
    return s.slice(ind.length + 1).replace(/^(?:SIZE|UK)[-_]?/i, '').trim();
  }

  const SIZE_TOKEN = '(?:[2-8]XL|X{1,5}L|[2-3]XS|XXS|XS|S|M|L|ALL[\\s_-]?SIZE|FREE[\\s_-]?SIZE|JUMBO|NO\\.?[-_\\s]?(?:[1-9]|[1-4]\\d|50)|(?:[1-9]|[1-4]\\d|50))';
  const midMatch = s.match(new RegExp(`[-_](?:(?:SIZE|UK)[-_])?(${SIZE_TOKEN})(?=-(?:CLN|ROK|CELANA|JLB|RMP|BAWAHAN)-)`, 'i'));
  const endMatch = s.match(new RegExp(`[-_\\s]+(?:(?:SIZE|UK)[-_\\s]+)?(${SIZE_TOKEN})$`, 'i'));
  const midSize = midMatch ? midMatch[1].toUpperCase() : '';
  const endSize = endMatch ? endMatch[1].toUpperCase() : '';
  if (midSize && endSize) {
    return midSize === endSize ? endSize : `${midSize} / ${endSize}`;
  }
  return endSize || midSize || '';
}

const SIZE_WEIGHT_MAP = {
  XXS: 1, '2XS': 1, XS: 2, S: 3, M: 4, L: 5,
  XL: 6, XXL: 7, '2XL': 7, XXXL: 8, '3XL': 8,
  XXXXL: 9, '4XL': 9, XXXXXL: 10, '5XL': 10,
  '6XL': 11, '7XL': 12, '8XL': 13,
  ALLSIZE: 20, 'ALL SIZE': 20, FREESIZE: 21, 'FREE SIZE': 21, JUMBO: 22
};

function getSizeSortWeight(label = '') {
  const raw = String(label || '').trim().toUpperCase();
  if (!raw) return 9999;
  const firstToken = raw.split(/\s*\/\s*/)[0].replace(/^NO\.?\s*/i, '').trim();
  if (SIZE_WEIGHT_MAP[firstToken] !== undefined) return SIZE_WEIGHT_MAP[firstToken];
  const num = parseInt(firstToken, 10);
  if (!isNaN(num) && String(num) === firstToken) return 100 + num;
  return 999;
}

function cleanParentProductName(name = '') {
  let s = String(name || '').trim();
  if (!s) return '';
  s = s.replace(/\(\s*(?:size|uk\.?|ukuran)?\s*(?:[2-8]xl|x{1,5}l|[2-3]xs|xxs|xs|s|m|l|all[\s_-]?size|free[\s_-]?size|jumbo|no\.?\s*\d{1,2})\s*\)/gi, '');
  s = s.replace(/\b(?:size|uk\.?|ukuran)\s+(?:[2-8]xl|x{1,5}l|[2-3]xs|xxs|xs|s|m|l)\b/gi, '');
  s = s.replace(/\s*[-–]\s*(?:[2-8]xl|x{1,5}l|[2-3]xs|xxs|xs|s|m|l)\s*$/i, '');
  s = s.replace(/\s+,/g, ', ').replace(/\s{2,}/g, ' ').replace(/[-,\s]+$/, '').trim();
  return s || String(name || '').trim();
}

async function mapAndAttachStores(pool, laravelPool, rows) {
  if (!rows || rows.length === 0) return [];

  const skuList = rows.map(r => r.kode_sku).filter(Boolean);
  const skuListClean = skuList.map(s => s.replace(/^[A-Za-z0-9]+-/, ''));
  const skuListNoPo = skuList.map(s => s.replace(/^PO-/i, ''));
  const skuListCleanNoPo = skuList.map(s => s.replace(/^[A-Za-z0-9]+-PO-/i, ''));
  const skuListRsg = skuList.map(s => `RSG-${s}`);
  const skuListRsgClean = skuListClean.map(s => `RSG-${s}`);
  const skuListRsgNoPo = skuListNoPo.map(s => `RSG-${s}`);
  const allSearchSkus = Array.from(new Set([
    ...skuList,
    ...skuListClean,
    ...skuListNoPo,
    ...skuListCleanNoPo,
    ...skuListRsg,
    ...skuListRsgClean,
    ...skuListRsgNoPo
  ].filter(Boolean)));

  const namaList = Array.from(new Set(rows.map(r => r.nama_produk).filter(Boolean)));
  const storeMap = new Map();

  if (allSearchSkus.length > 0 || namaList.length > 0) {
    try {
      let pmSql = `
        SELECT 
          pm.sku_marketplace,
          pm.nama_produk,
          pm.saluran,
          pm.nama_saluran,
          pm.nama_toko,
          pm.id_toko,
          pm.stok_marketplace,
          pm.harga_jual,
          pm.id_produk_marketplace
        FROM produk_marketplace pm
        WHERE 1=1
      `;
      const pmParams = [];
      if (allSearchSkus.length > 0 && namaList.length > 0) {
        pmSql += ` AND (pm.sku_marketplace IN (?) OR pm.nama_produk IN (?))`;
        pmParams.push(allSearchSkus, namaList);
      } else if (allSearchSkus.length > 0) {
        pmSql += ` AND pm.sku_marketplace IN (?)`;
        pmParams.push(allSearchSkus);
      } else if (namaList.length > 0) {
        pmSql += ` AND pm.nama_produk IN (?)`;
        pmParams.push(namaList);
      }

      const [pmRows] = await pool.query(pmSql, pmParams).catch(() => [[]]);
      const allPmRows = Array.isArray(pmRows) ? [...pmRows] : [];

      if (laravelPool) {
        try {
          const [lpmRows] = await laravelPool.query(pmSql, pmParams).catch(() => [[]]);
          if (Array.isArray(lpmRows) && lpmRows.length > 0) {
            allPmRows.push(...lpmRows);
          }
        } catch (e1) {}
      }

      const addStoreEntry = (key, entry) => {
        if (!key) return;
        const k = String(key).trim().toLowerCase();
        if (!storeMap.has(k)) {
          storeMap.set(k, []);
        }
        const existing = storeMap.get(k);
        const isDup = existing.some(e => e.saluran === entry.saluran && String(e.nama_toko || '').toLowerCase().trim() === String(entry.nama_toko || '').toLowerCase().trim());
        if (!isDup) {
          existing.push(entry);
        }
      };

      for (const pm of allPmRows) {
        const entry = {
          saluran: pm.saluran,
          nama_saluran: pm.nama_saluran || (pm.saluran === 'shopee' ? 'Shopee' : 'TikTok Shop'),
          nama_toko: pm.nama_toko || (pm.saluran === 'shopee' ? 'Shopee Store' : 'TikTok Shop'),
          id_toko: pm.id_toko,
          stok_marketplace: Number(pm.stok_marketplace || 0),
          harga_jual: Number(pm.harga_jual || 0),
          id_produk_marketplace: pm.id_produk_marketplace,
          sku_marketplace: pm.sku_marketplace || ''
        };

        const s = String(pm.sku_marketplace || '').trim().toLowerCase();
        if (s) {
          addStoreEntry(s, entry);
          addStoreEntry(s.replace(/^[a-z0-9]+-/, ''), entry);
          addStoreEntry(s.replace(/^po-/, ''), entry);
          addStoreEntry(s.replace(/^[a-z0-9]+-po-/, ''), entry);
          if (!s.startsWith('rsg-')) {
            addStoreEntry(`rsg-${s}`, entry);
          }
        }

        const n = String(pm.nama_produk || '').trim().toLowerCase();
        if (n) {
          addStoreEntry(n, entry);
        }
      }
    } catch (errPm) {
      console.warn('[Master Products] Error getting connected stores:', errPm.message);
    }
  }

  return rows.map(r => {
    let parsedBundle = [];
    if (r.bundle_items) {
      try {
        parsedBundle = typeof r.bundle_items === 'string' ? JSON.parse(r.bundle_items) : r.bundle_items;
      } catch (e) {
        parsedBundle = [];
      }
    }
    const meterPrice = Number(r.harga_kain_meter) || 0;
    const computedHargaKainCm = meterPrice > 0 ? Math.round(meterPrice / 100) : 0;
    const numEst = parseFloat(String(r.estimasi_kain || '').replace(/[^0-9.]/g, ''));
    const cleanEstimasiKain = !isNaN(numEst) ? String(Math.round(numEst)) : (r.estimasi_kain || '200');

    const sKey = String(r.kode_sku || '').trim().toLowerCase();
    const sKeyClean = sKey.replace(/^[a-z0-9]+-/, '');
    const sKeyNoPo = sKey.replace(/^po-/, '');
    const sKeyCleanNoPo = sKey.replace(/^[a-z0-9]+-po-/, '');
    const sKeyRsg = `rsg-${sKey}`;
    const nKey = String(r.nama_produk || '').trim().toLowerCase();

    const candidateStores = [
      ...(storeMap.get(sKey) || []),
      ...(storeMap.get(sKeyClean) || []),
      ...(storeMap.get(sKeyNoPo) || []),
      ...(storeMap.get(sKeyCleanNoPo) || []),
      ...(storeMap.get(sKeyRsg) || []),
      ...(storeMap.get(nKey) || [])
    ];

    const connectedStores = [];
    const seenStoreKeys = new Set();
    for (const st of candidateStores) {
      const uKey = `${st.saluran}_${String(st.nama_toko || '').toLowerCase().trim()}`;
      if (!seenStoreKeys.has(uKey)) {
        seenStoreKeys.add(uKey);
        connectedStores.push(st);
      }
    }

    return {
      ...r,
      sku_induk: r.sku_induk || '',
      sku_induk_detected: detectSkuInduk(r.kode_sku),
      estimasi_kain: cleanEstimasiKain,
      bundle_items: parsedBundle,
      harga_kain_cm: computedHargaKainCm,
      toko_terhubung: connectedStores
    };
  });
}

export async function handleMasterRoutes(req, res, pathname, urlObj, { pool, laravelPool }) {
  // 0a. Download Template Master Produk (Excel / CSV)
  if ((pathname === '/api/produk/master/template' || pathname === '/api/marketplace/master/template') && req.method === 'GET') {
    try {
      await ensureSkuIndukColumn(pool);
      const format = (urlObj.searchParams.get('format') || 'xlsx').toLowerCase();
      const type = (urlObj.searchParams.get('type') || 'sample').toLowerCase();
      const templateHeaders = [
        'kode_sku',
        'sku_induk',
        'nama_produk',
        'kategori',
        'satuan',
        'harga_jual',
        'harga_modal',
        'stok_fisik',
        'status',
        'status_order',
        'tipe_set',
        'sku_kain',
        'estimasi_kain',
        'id_kategori_hpp'
      ];

      const sampleData = [
        {
          kode_sku: 'BB-TH-MERAH-LPJ-S',
          sku_induk: 'BB-TH-MERAH-LPJ',
          nama_produk: 'Baju Batik Tunas Harapan Merah Lengan Panjang Size S',
          kategori: 'Baju Batik',
          satuan: 'PCS',
          harga_jual: 85000,
          harga_modal: 55000,
          stok_fisik: 50,
          status: 'Aktif',
          status_order: 'Ready Stok',
          tipe_set: 'Single',
          sku_kain: 'KB-TH-MERAH',
          estimasi_kain: 200,
          id_kategori_hpp: ''
        },
        {
          kode_sku: 'ROK-SD-MERAH-M',
          sku_induk: 'ROK-SD-MERAH',
          nama_produk: 'Rok Rampel Merah SD Size M',
          kategori: 'Rok Seragam',
          satuan: 'PCS',
          harga_jual: 75000,
          harga_modal: 45000,
          stok_fisik: 40,
          status: 'Aktif',
          status_order: 'Ready Stok',
          tipe_set: 'Single',
          sku_kain: 'K-DRILL-UON',
          estimasi_kain: 180,
          id_kategori_hpp: ''
        },
        {
          kode_sku: 'PO-KP-GM-LPJ-SD-L',
          sku_induk: 'PO-KP-GM-LPJ-SD',
          nama_produk: 'Kemeja Putih Katun GM Lengan Panjang SD Size L',
          kategori: 'Kemeja',
          satuan: 'PCS',
          harga_jual: 70000,
          harga_modal: 40000,
          stok_fisik: 25,
          status: 'Aktif',
          status_order: 'PO',
          tipe_set: 'Single',
          sku_kain: 'K-GM',
          estimasi_kain: 190,
          id_kategori_hpp: ''
        }
      ];

      // Jika type === 'data' / 'aplikasi', ambil seluruh data master produk dari DB
      let exportRows = sampleData;
      const isFullData = (type === 'data' || type === 'current' || type === 'aplikasi');

      if (isFullData) {
        const [appProducts] = await pool.query(`
          SELECT 
            kode_sku, sku_induk, nama_produk, kategori, satuan, harga_jual, harga_modal,
            stok_fisik, status, status_order, tipe_set, sku_kain, estimasi_kain, id_kategori_hpp
          FROM produk_master
          WHERE LOWER(tipe_set) = 'single'
          ORDER BY id ASC
        `);
        if (appProducts && appProducts.length > 0) {
          exportRows = appProducts.map(p => ({
            kode_sku: p.kode_sku || '',
            sku_induk: p.sku_induk || detectSkuInduk(p.kode_sku) || '',
            nama_produk: p.nama_produk || '',
            kategori: p.kategori || 'Pakaian',
            satuan: p.satuan || 'PCS',
            harga_jual: Number(p.harga_jual || 0),
            harga_modal: Number(p.harga_modal || 0),
            stok_fisik: Number(p.stok_fisik || 0),
            status: p.status || 'Aktif',
            status_order: p.status_order || 'Ready Stok',
            tipe_set: p.tipe_set || 'Single',
            sku_kain: p.sku_kain || '',
            estimasi_kain: p.estimasi_kain ? (!isNaN(parseFloat(p.estimasi_kain)) ? Math.round(parseFloat(p.estimasi_kain)) : p.estimasi_kain) : '',
            id_kategori_hpp: p.id_kategori_hpp || ''
          }));
        }
      }

      if (format === 'csv') {
        const ws = XLSX.utils.json_to_sheet(exportRows, { header: templateHeaders });
        const csvContent = XLSX.utils.sheet_to_csv(ws);
        const csvName = isFullData ? 'data_master_produk_single.csv' : 'template_master_produk.csv';
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${csvName}"`
        });
        res.end(csvContent);
        return true;
      }

      // Ambil daftar SKU Kain, HPP & Kategori dari DB untuk tab referensi
      const [kainRows] = await pool.query('SELECT kode_sku_kain, nama_kain, jenis_kain, warna, harga_per_meter FROM master_kain ORDER BY id ASC');
      const [hppRows] = await pool.query('SELECT id_kategori_hpp, nama_kategori_hpp, total_hpp FROM master_hpp_produk ORDER BY id ASC');
      const [katRows] = await pool.query('SELECT nama_kategori, deskripsi, status FROM master_kategori ORDER BY nama_kategori ASC');

      const wb = XLSX.utils.book_new();

      // Sheet 1: Master_Produk
      const ws1 = XLSX.utils.json_to_sheet(exportRows, { header: templateHeaders });
      ws1['!cols'] = [
        { wch: 24 }, { wch: 22 }, { wch: 48 }, { wch: 18 }, { wch: 10 },
        { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 },
        { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 18 },
        { wch: 20 }
      ];
      XLSX.utils.book_append_sheet(wb, ws1, 'Master_Produk');

      // Sheet 2: Referensi SKU Kain (Dengan Harga Per Meter & Per CM)
      const refKain = kainRows.map(k => {
        const meter = Number(k.harga_per_meter || 0);
        return {
          KODE_SKU_KAIN: k.kode_sku_kain,
          NAMA_KAIN: k.nama_kain,
          JENIS: k.jenis_kain || '-',
          WARNA: k.warna || '-',
          HARGA_PER_METER: meter,
          HARGA_PER_CM: Math.round(meter / 100)
        };
      });
      const ws2 = XLSX.utils.json_to_sheet(refKain);
      ws2['!cols'] = [{ wch: 20 }, { wch: 32 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 16 }];
      XLSX.utils.book_append_sheet(wb, ws2, 'Referensi_SKU_Kain');

      // Sheet 3: Referensi Kategori HPP
      const refHpp = hppRows.map(h => ({
        ID_KATEGORI_HPP: h.id_kategori_hpp,
        NAMA_KATEGORI: h.nama_kategori_hpp,
        TOTAL_HPP: Number(h.total_hpp || 0)
      }));
      const ws3 = XLSX.utils.json_to_sheet(refHpp);
      ws3['!cols'] = [{ wch: 22 }, { wch: 35 }, { wch: 16 }];
      XLSX.utils.book_append_sheet(wb, ws3, 'Referensi_HPP');

      // Sheet 4: Referensi Kategori Produk
      const refKat = katRows.map(k => ({
        NAMA_KATEGORI: k.nama_kategori,
        DESKRIPSI: k.deskripsi || '-',
        STATUS: k.status || 'Aktif'
      }));
      const wsKat = XLSX.utils.json_to_sheet(refKat);
      wsKat['!cols'] = [{ wch: 25 }, { wch: 45 }, { wch: 12 }];
      XLSX.utils.book_append_sheet(wb, wsKat, 'Referensi_Kategori');

      // Sheet 5: Petunjuk Pengisian
      const panduan = [
        { ATURAN: 'Logika Upload Baru', PENJELASAN: 'Jika kode_sku belum ada di database, baris otomatis di-INSERT sebagai produk baru.' },
        { ATURAN: 'Logika Update', PENJELASAN: 'Jika kode_sku sudah ada dan ada kolom yang diubah (harga, stok, nama, dll), baris otomatis di-UPDATE.' },
        { ATURAN: 'Logika Skip', PENJELASAN: 'Jika kode_sku sudah ada dan seluruh datanya sama persis, baris otomatis di-SKIP tanpa query update.' },
        { ATURAN: 'Kategori Otomatis', PENJELASAN: 'Jika kategori yang diinput belum ada di Master Kategori, sistem akan OTOMATIS MENAMBAHKANNYA ke Master Kategori.' },
        { ATURAN: 'SKU Kain', PENJELASAN: 'Isi dengan kode SKU Kain dari sheet "Referensi_SKU_Kain" (misal: KB-TH-MERAH).' },
        { ATURAN: 'Estimasi Kain (CM)', PENJELASAN: 'Isi estimasi panjang kain yang dibutuhkan per pcs dalam satuan CM (misal: 200, 180, 190).' },
        { ATURAN: 'Status Order', PENJELASAN: 'Isi dengan "Ready Stok" atau "PO".' },
        { ATURAN: 'Tipe Set', PENJELASAN: 'Isi dengan "Single" atau "Satu Setel" / "Bundle".' }
      ];
      const ws5 = XLSX.utils.json_to_sheet(panduan);
      ws5['!cols'] = [{ wch: 22 }, { wch: 75 }];
      XLSX.utils.book_append_sheet(wb, ws5, 'Petunjuk_Pengisian');

      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      const excelFileName = isFullData ? 'data_master_produk_single.xlsx' : 'template_contoh_master_produk.xlsx';
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${excelFileName}"`
      });
      res.end(buffer);
      return true;
    } catch (err) {
      console.error('[Template API Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0b. Import & Smart Upsert Master Produk (Insert baru, Update jika ada perubahan, Skip jika sama)
  if ((pathname === '/api/produk/master/import' || pathname === '/api/marketplace/master/import') && req.method === 'POST') {
    try {
      await ensureSkuIndukColumn(pool);
      const body = await parseJsonBody(req);
      const items = Array.isArray(body?.items) ? body.items : (Array.isArray(body) ? body : []);
      const kainItems = Array.isArray(body?.kain_items) ? body.kain_items : [];
      const hppItems = Array.isArray(body?.hpp_items) ? body.hpp_items : [];
      const kategoriItems = Array.isArray(body?.kategori_items) ? body.kategori_items : [];

      if (items.length === 0 && kainItems.length === 0 && hppItems.length === 0 && kategoriItems.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Data baris tidak ditemukan pada file' });
        return true;
      }

      const kodePerusahaan = String(body.kode_perusahaan || 'RSG').slice(0, 32);

      // 0. Multi-Sheet Upsert: Referensi_SKU_Kain jika ada
      let refKainCount = 0;
      for (const k of kainItems) {
        const skuKain = String(k.kode_sku_kain || '').trim();
        if (!skuKain) continue;
        const namaKain = String(k.nama_kain || `Kain ${skuKain}`).trim();
        const jenisKain = k.jenis_kain ? String(k.jenis_kain).slice(0, 100) : null;
        const warna = k.warna ? String(k.warna).slice(0, 100) : null;
        const hargaPerMeter = Number(k.harga_per_meter) || 0;
        try {
          await pool.query(`
            INSERT INTO master_kain (
              kode_perusahaan, kode_sku_kain, nama_kain, jenis_kain, warna, satuan, harga_per_meter
            ) VALUES (?, ?, ?, ?, ?, 'METER', ?)
            ON DUPLICATE KEY UPDATE
              nama_kain = VALUES(nama_kain),
              jenis_kain = COALESCE(VALUES(jenis_kain), jenis_kain),
              warna = COALESCE(VALUES(warna), warna),
              harga_per_meter = VALUES(harga_per_meter)
          `, [kodePerusahaan, skuKain, namaKain, jenisKain, warna, hargaPerMeter]);
          refKainCount++;
        } catch (eKain) {
          console.warn('[Import Ref Kain Error]:', eKain.message);
        }
      }

      // 0. Multi-Sheet Upsert: Referensi_HPP jika ada
      let refHppCount = 0;
      for (const h of hppItems) {
        const idHpp = String(h.id_kategori_hpp || '').trim();
        const namaHpp = String(h.nama_kategori_hpp || '').trim();
        if (!idHpp && !namaHpp) continue;
        const finalId = idHpp || `HPP-${Date.now().toString().slice(-6)}`;
        const finalNama = namaHpp || finalId;
        const totalHpp = Number(h.total_hpp) || 0;
        try {
          await pool.query(`
            INSERT INTO master_hpp_produk (
              kode_perusahaan, id_kategori_hpp, nama_kategori_hpp, total_hpp, status
            ) VALUES (?, ?, ?, ?, 'Aktif')
            ON DUPLICATE KEY UPDATE
              nama_kategori_hpp = VALUES(nama_kategori_hpp),
              total_hpp = VALUES(total_hpp)
          `, [kodePerusahaan, finalId, finalNama, totalHpp]);
          refHppCount++;
        } catch (eHpp) {
          console.warn('[Import Ref HPP Error]:', eHpp.message);
        }
      }

      // 0. Multi-Sheet Upsert: Referensi_Kategori jika ada
      let refKatCount = 0;
      for (const kt of kategoriItems) {
        const namaKat = String(kt.nama_kategori || '').trim();
        if (!namaKat) continue;
        const deskripsi = kt.deskripsi ? String(kt.deskripsi).trim() : 'Ditambahkan dari template referensi';
        const status = kt.status ? String(kt.status).trim() : 'Aktif';
        try {
          await pool.query(`
            INSERT INTO master_kategori (
              kode_perusahaan, nama_kategori, deskripsi, status
            ) VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              deskripsi = VALUES(deskripsi),
              status = VALUES(status)
          `, [kodePerusahaan, namaKat, deskripsi, status]);
          refKatCount++;
        } catch (eKat) {
          console.warn('[Import Ref Kategori Error]:', eKat.message);
        }
      }

      // Ambil seluruh master produk yang ada untuk perbandingan cepat dalam memori
      const [existingRows] = await pool.query(`
        SELECT 
          id, kode_perusahaan, kode_sku, sku_induk, nama_produk, kategori, satuan,
          harga_jual, harga_modal, stok_fisik, status, status_order, tipe_set,
          sku_kain, estimasi_kain, id_kategori_hpp
        FROM produk_master
      `);

      const existingMap = new Map();
      for (const row of existingRows) {
        const cleanSku = String(row.kode_sku || '').trim().toUpperCase();
        existingMap.set(cleanSku, row);
        if (cleanSku.startsWith('RSG-')) {
          existingMap.set(cleanSku.substring(4), row);
        }
      }

      // Ambil daftar valid SKU Kain
      const [kainRows] = await pool.query('SELECT kode_sku_kain, nama_kain, harga_per_meter FROM master_kain');
      const kainMap = new Map();
      for (const k of kainRows) {
        kainMap.set(String(k.kode_sku_kain).trim().toUpperCase(), {
          nama_kain: k.nama_kain,
          harga_per_meter: Number(k.harga_per_meter) || 0
        });
      }

      // Ambil seluruh master kategori yang ada untuk deteksi & auto-tambah
      const [katRows] = await pool.query('SELECT id, nama_kategori FROM master_kategori');
      const katSet = new Set(katRows.map(k => String(k.nama_kategori || '').trim().toUpperCase()));
      const newCategoriesAdded = [];

      // Ambil referensi master_hpp_produk untuk auto-deteksi HPP jika kolom kosong
      const [hppMasterList] = await pool.query('SELECT id_kategori_hpp, nama_kategori_hpp FROM master_hpp_produk');

      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      let failed = 0;
      let autoKainCount = 0;
      let autoHppCount = 0;
      const details = [];

      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const rawSku = String(item.kode_sku || item.sku || '').trim();
        if (!rawSku) {
          failed++;
          details.push({
            row: idx + 1,
            sku: '(KOSONG)',
            action: 'FAIL',
            reason: 'Kolom kode_sku wajib diisi'
          });
          continue;
        }

        const cleanSku = (rawSku.startsWith('RSG-') ? rawSku.substring(4) : rawSku).slice(0, 255);
        const matchKey = cleanSku.toUpperCase();

        const namaProduk = String(item.nama_produk || item.nama || `Produk ${cleanSku}`).trim().slice(0, 255);
        const rawKategori = String(item.kategori || 'Pakaian').trim().slice(0, 64);
        const kategori = rawKategori || 'Pakaian';

        // Auto-tambah kategori ke master_kategori jika belum terdaftar
        const katKey = kategori.toUpperCase();
        if (!katSet.has(katKey)) {
          try {
            await pool.query(`
              INSERT IGNORE INTO master_kategori (kode_perusahaan, nama_kategori, deskripsi, status)
              VALUES (?, ?, 'Ditambahkan otomatis saat import produk', 'Aktif')
            `, [kodePerusahaan, kategori]);
            katSet.add(katKey);
            if (!newCategoriesAdded.includes(kategori)) {
              newCategoriesAdded.push(kategori);
            }
          } catch (katErr) {
            console.error('[Auto-Insert Kategori Error]:', katErr.message);
          }
        }

        const satuan = String(item.satuan || 'PCS').trim().slice(0, 32);
        const hargaJual = Number(item.harga_jual) || 0;
        const hargaModal = Number(item.harga_modal ?? item.harga_beli) || 0;
        const stokFisik = Number(item.stok_fisik ?? item.stok) || 0;
        const status = String(item.status || 'Aktif').trim().slice(0, 32);
        const statusOrder = String(item.status_order || 'Ready Stok').trim().slice(0, 32);
        const tipeSet = String(item.tipe_set || 'Single').trim().slice(0, 32);
        
        // Auto-deteksi SKU Kain jika kosong
        let rawSkuKain = item.sku_kain ? String(item.sku_kain).trim() : null;
        if (!rawSkuKain) {
          const detectedKain = detectSkuKain(cleanSku, namaProduk, null);
          if (detectedKain) {
            rawSkuKain = detectedKain;
            autoKainCount++;
          }
        }
        const skuKain = rawSkuKain ? rawSkuKain.slice(0, 64) : null;

        // Ambil estimasi kain (berapa cm, misal: 200, 180, 100, 120)
        let estimasiKain = '200';
        const rawEstimasi = (item.estimasi_kain !== undefined && item.estimasi_kain !== null && String(item.estimasi_kain).trim() !== '')
          ? String(item.estimasi_kain).trim()
          : (item.panjang_kain_cm ? String(item.panjang_kain_cm).trim() : '');

        if (rawEstimasi) {
          const numMatch = rawEstimasi.match(/([0-9]+(\.[0-9]+)?)/);
          if (numMatch) {
            estimasiKain = String(Math.round(parseFloat(numMatch[1])) || 200);
          } else {
            estimasiKain = rawEstimasi.slice(0, 100);
          }
        }

        // Auto-deteksi ID Kategori HPP jika kosong
        let idKategoriHpp = item.id_kategori_hpp ? String(item.id_kategori_hpp).trim().slice(0, 64) : null;
        if (!idKategoriHpp) {
          const detectedHpp = detectIdKategoriHpp(cleanSku, namaProduk, hppMasterList);
          if (detectedHpp) {
            idKategoriHpp = detectedHpp.slice(0, 64);
            autoHppCount++;
          }
        }

        const rawSkuInduk = item.sku_induk ? String(item.sku_induk).trim() : '';
        const skuInduk = (rawSkuInduk || detectSkuInduk(cleanSku) || cleanSku).slice(0, 255);

        // Jika sku_kain baru belum ada di master_kain, buat entri otomatis di master_kain
        if (skuKain && !kainMap.has(skuKain.toUpperCase())) {
          try {
            await pool.query(`
              INSERT IGNORE INTO master_kain (kode_perusahaan, kode_sku_kain, nama_kain)
              VALUES (?, ?, ?)
            `, [kodePerusahaan, skuKain, `Kain ${skuKain}`]);
            kainMap.set(skuKain.toUpperCase(), { nama_kain: `Kain ${skuKain}`, harga_per_meter: 0 });
          } catch (e) {}
        }

        const existing = existingMap.get(matchKey);

        if (existing) {
          // Bandingkan apakah ada perubahan
          const diffs = [];
          if ((existing.sku_induk || '') !== skuInduk) diffs.push(`sku_induk: "${existing.sku_induk || '-'}" -> "${skuInduk}"`);
          if (existing.nama_produk !== namaProduk) diffs.push(`nama_produk: "${existing.nama_produk}" -> "${namaProduk}"`);
          if (existing.kategori !== kategori) diffs.push(`kategori: "${existing.kategori}" -> "${kategori}"`);
          if (existing.satuan !== satuan) diffs.push(`satuan: "${existing.satuan}" -> "${satuan}"`);
          if (Number(existing.harga_jual) !== hargaJual) diffs.push(`harga_jual: ${existing.harga_jual} -> ${hargaJual}`);
          if (Number(existing.harga_modal) !== hargaModal) diffs.push(`harga_modal: ${existing.harga_modal} -> ${hargaModal}`);
          if (Number(existing.stok_fisik) !== stokFisik) diffs.push(`stok_fisik: ${existing.stok_fisik} -> ${stokFisik}`);
          if (existing.status !== status) diffs.push(`status: "${existing.status}" -> "${status}"`);
          if (existing.status_order !== statusOrder) diffs.push(`status_order: "${existing.status_order}" -> "${statusOrder}"`);
          if (existing.tipe_set !== tipeSet) diffs.push(`tipe_set: "${existing.tipe_set}" -> "${tipeSet}"`);
          if ((existing.sku_kain || null) !== skuKain) diffs.push(`sku_kain: "${existing.sku_kain || '-'}" -> "${skuKain || '-'}"`);
          
          const cleanExistingEst = String(existing.estimasi_kain || '').replace(/[^0-9.]/g, '');
          const cleanNewEst = String(estimasiKain).replace(/[^0-9.]/g, '');
          if (cleanExistingEst !== cleanNewEst && String(existing.estimasi_kain || '') !== String(estimasiKain)) {
            diffs.push(`estimasi_kain: "${existing.estimasi_kain || '-'}" -> "${estimasiKain}"`);
          }
          if ((existing.id_kategori_hpp || null) !== idKategoriHpp) diffs.push(`id_kategori_hpp: "${existing.id_kategori_hpp || '-'}" -> "${idKategoriHpp || '-'}"`);

          if (diffs.length === 0) {
            // Data identik -> SKIP
            skipped++;
            details.push({
              row: idx + 1,
              sku: cleanSku,
              nama_produk: namaProduk,
              action: 'SKIP',
              reason: 'Data identik (tidak ada perubahan)'
            });
          } else {
            // Ada perbedaan -> UPDATE
            await pool.query(`
              UPDATE produk_master SET
                sku_induk = ?,
                nama_produk = ?,
                kategori = ?,
                satuan = ?,
                harga_jual = ?,
                harga_modal = ?,
                stok_fisik = ?,
                status = ?,
                status_order = ?,
                tipe_set = ?,
                sku_kain = ?,
                estimasi_kain = ?,
                id_kategori_hpp = ?
              WHERE id = ?
            `, [
              skuInduk, namaProduk, kategori, satuan, hargaJual, hargaModal, stokFisik,
              status, statusOrder, tipeSet, skuKain, estimasiKain,
              idKategoriHpp, existing.id
            ]);
            updated++;
            existingMap.set(matchKey, {
              ...existing,
              sku_induk: skuInduk,
              nama_produk: namaProduk,
              kategori, satuan, harga_jual: hargaJual, harga_modal: hargaModal,
              stok_fisik: stokFisik, status, status_order: statusOrder,
              tipe_set: tipeSet, sku_kain: skuKain, estimasi_kain: estimasiKain,
              id_kategori_hpp: idKategoriHpp
            });
            details.push({
              row: idx + 1,
              sku: cleanSku,
              nama_produk: namaProduk,
              action: 'UPDATE',
              changes: diffs
            });
          }
        } else {
          // Belum ada -> INSERT
          const [insertRes] = await pool.query(`
            INSERT INTO produk_master (
              kode_perusahaan, kode_sku, sku_induk, nama_produk, kategori, satuan,
              harga_jual, harga_modal, stok_fisik, status, status_order,
              tipe_set, sku_kain, estimasi_kain, id_kategori_hpp
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            kodePerusahaan, cleanSku, skuInduk, namaProduk, kategori, satuan,
            hargaJual, hargaModal, stokFisik, status, statusOrder,
            tipeSet, skuKain, estimasiKain, idKategoriHpp
          ]);
          inserted++;
          existingMap.set(matchKey, {
            id: insertRes.insertId,
            kode_perusahaan: kodePerusahaan,
            kode_sku: cleanSku,
            sku_induk: skuInduk,
            nama_produk: namaProduk,
            kategori, satuan, harga_jual: hargaJual, harga_modal: hargaModal,
            stok_fisik: stokFisik, status, status_order: statusOrder,
            tipe_set: tipeSet, sku_kain: skuKain, estimasi_kain: estimasiKain,
            id_kategori_hpp: idKategoriHpp
          });
          details.push({
            row: idx + 1,
            sku: cleanSku,
            nama_produk: namaProduk,
            action: 'INSERT',
            reason: 'Produk baru ditambahkan'
          });
        }
      }

      sendJson(res, 200, {
        status: 'success',
        summary: {
          total: items.length,
          inserted,
          updated,
          skipped,
          failed,
          kategori_baru: newCategoriesAdded.length,
          kain_auto_terdeteksi: autoKainCount,
          hpp_auto_terdeteksi: autoHppCount,
          ref_kain_count: refKainCount,
          ref_hpp_count: refHppCount,
          ref_kategori_count: refKatCount
        },
        new_categories: newCategoriesAdded,
        details
      });
      return true;
    } catch (err) {
      console.error('[Import API Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0c. Auto-Detect Relasi Kain, HPP & SKU Induk untuk Semua Produk yang masih kosong
  if ((pathname === '/api/produk/master/auto-detect-all' || pathname === '/api/marketplace/master/auto-detect-all') && req.method === 'POST') {
    try {
      await ensureSkuIndukColumn(pool);
      const [prods] = await pool.query(`
        SELECT id, kode_sku, sku_induk, nama_produk, sku_kain, id_kategori_hpp
        FROM produk_master
        WHERE (sku_kain IS NULL OR sku_kain = '')
           OR (id_kategori_hpp IS NULL OR id_kategori_hpp = '')
           OR (sku_induk IS NULL OR sku_induk = '')
      `);

      const [hppMasterList] = await pool.query('SELECT id_kategori_hpp, nama_kategori_hpp FROM master_hpp_produk');
      const [kainRows] = await pool.query('SELECT kode_sku_kain, nama_kain FROM master_kain');
      const kainMap = new Set(kainRows.map(k => String(k.kode_sku_kain).trim().toUpperCase()));

      let kainFilled = 0;
      let hppFilled = 0;
      let skuIndukFilled = 0;
      let totalUpdated = 0;

      for (const p of prods) {
        let updateKain = false;
        let updateHpp = false;
        let updateInduk = false;
        let newKain = p.sku_kain;
        let newHpp = p.id_kategori_hpp;
        let newInduk = p.sku_induk;

        if (!p.sku_kain || String(p.sku_kain).trim() === '') {
          const det = detectSkuKain(p.kode_sku, p.nama_produk, null);
          if (det) {
            newKain = det;
            updateKain = true;
            kainFilled++;

            // Pastikan terdaftar di master_kain
            if (!kainMap.has(det.toUpperCase())) {
              try {
                await pool.query('INSERT IGNORE INTO master_kain (kode_perusahaan, kode_sku_kain, nama_kain) VALUES (?, ?, ?)', ['RSG', det, `Kain ${det}`]);
                kainMap.add(det.toUpperCase());
              } catch (e) {}
            }
          }
        }

        if (!p.id_kategori_hpp || String(p.id_kategori_hpp).trim() === '') {
          const detHpp = detectIdKategoriHpp(p.kode_sku, p.nama_produk, hppMasterList);
          if (detHpp) {
            newHpp = detHpp;
            updateHpp = true;
            hppFilled++;
          }
        }

        if (!p.sku_induk || String(p.sku_induk).trim() === '') {
          const detInduk = detectSkuInduk(p.kode_sku);
          if (detInduk) {
            newInduk = detInduk;
            updateInduk = true;
            skuIndukFilled++;
          }
        }

        if (updateKain || updateHpp || updateInduk) {
          await pool.query(
            'UPDATE produk_master SET sku_kain = ?, id_kategori_hpp = ?, sku_induk = ? WHERE id = ?',
            [newKain, newHpp, newInduk, p.id]
          );
          totalUpdated++;
        }
      }

      sendJson(res, 200, {
        status: 'success',
        message: `Berhasil mendeteksi otomatis! ${totalUpdated} produk diperbarui (${kainFilled} SKU Kain, ${hppFilled} Kategori HPP, ${skuIndukFilled} SKU Induk).`,
        summary: {
          scanned: prods.length,
          total_updated: totalUpdated,
          kain_filled: kainFilled,
          hpp_filled: hppFilled,
          sku_induk_filled: skuIndukFilled
        }
      });
      return true;
    } catch (err) {
      console.error('[Auto-Detect All Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0d. Ambil Daftar SKU Induk Unik beserta Jumlah Varian & Stok
  if ((pathname === '/api/produk/master/sku-induk-list' || pathname === '/api/marketplace/master/sku-induk-list') && req.method === 'GET') {
    try {
      await ensureSkuIndukColumn(pool);
      const kodePerusahaan = urlObj.searchParams.get('kode_perusahaan');
      const params = [];
      let companyFilter = '';
      if (kodePerusahaan && kodePerusahaan !== 'ALL') {
        companyFilter = ' AND (kode_perusahaan = ? OR kode_perusahaan IS NULL OR kode_perusahaan = "" OR kode_perusahaan = "RSG")';
        params.push(kodePerusahaan);
      }
      const [rows] = await pool.query(`
        SELECT sku_induk, COUNT(*) AS total_varian, SUM(COALESCE(stok_fisik, 0)) AS total_stok
        FROM produk_master
        WHERE sku_induk IS NOT NULL AND sku_induk != '' ${companyFilter}
        GROUP BY sku_induk
        ORDER BY sku_induk ASC
      `, params);
      sendJson(res, 200, { status: 'success', data: rows });
      return true;
    } catch (err) {
      console.error('[SKU Induk List Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 0e. Deteksi Massal SKU Induk (Batch CASE UPDATE per 500 baris)
  if ((pathname === '/api/produk/master/detect-sku-induk' || pathname === '/api/marketplace/master/detect-sku-induk') && req.method === 'POST') {
    try {
      await ensureSkuIndukColumn(pool);
      const body = await parseJsonBody(req).catch(() => ({}));
      const force = Boolean(body?.force);

      const selectSql = force
        ? 'SELECT id, kode_sku, sku_induk FROM produk_master'
        : "SELECT id, kode_sku, sku_induk FROM produk_master WHERE sku_induk IS NULL OR sku_induk = ''";
      const [prods] = await pool.query(selectSql);

      const updates = [];
      for (const row of prods) {
        const detected = detectSkuInduk(row.kode_sku);
        const current = (row.sku_induk || '').trim();
        if (detected && detected !== current) {
          updates.push({ id: row.id, sku_induk: detected });
        }
      }

      const chunkSize = 500;
      for (let i = 0; i < updates.length; i += chunkSize) {
        const chunk = updates.slice(i, i + chunkSize);
        const caseParts = chunk.map(() => 'WHEN ? THEN ?').join(' ');
        const params = [];
        const ids = [];
        for (const u of chunk) {
          params.push(u.id, u.sku_induk);
          ids.push(u.id);
        }
        params.push(ids);
        await pool.query(
          `UPDATE produk_master SET sku_induk = CASE id ${caseParts} END WHERE id IN (?)`,
          params
        );
      }

      const [[indukStats]] = await pool.query(
        "SELECT COUNT(DISTINCT sku_induk) AS total_induk FROM produk_master WHERE sku_induk IS NOT NULL AND sku_induk != ''"
      );
      const uniqueInduk = Number(indukStats?.total_induk || 0);

      sendJson(res, 200, {
        status: 'success',
        message: `Deteksi SKU Induk selesai! ${updates.length} produk diperbarui menjadi ${uniqueInduk} SKU Induk unik.`,
        summary: {
          scanned: prods.length,
          updated: updates.length,
          unique_induk: uniqueInduk
        }
      });
      return true;
    } catch (err) {
      console.error('[Detect SKU Induk Error]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 1. Ambil Master Produk ERP
  if ((pathname === '/api/produk/master' || pathname === '/api/marketplace/master') && req.method === 'GET') {
    try {
      await ensureSkuIndukColumn(pool);
      const kodePerusahaan = urlObj.searchParams.get('kode_perusahaan');
      const pageParam = urlObj.searchParams.get('page');
      const limitParam = urlObj.searchParams.get('limit') || urlObj.searchParams.get('entriesPerPage');
      const search = urlObj.searchParams.get('search');
      const kategori = urlObj.searchParams.get('kategori');
      const tipeSet = urlObj.searchParams.get('tipe_set');
      const statusOrder = urlObj.searchParams.get('status_order');
      const status = urlObj.searchParams.get('status');
      const skuIndukParam = urlObj.searchParams.get('sku_induk');
      const tokoParam = urlObj.searchParams.get('toko') || urlObj.searchParams.get('id_toko');
      const groupBy = urlObj.searchParams.get('group_by');

      if (groupBy === 'sku_induk') {
        await backfillEmptySkuInduk(pool);
      }

      const tabParam = urlObj.searchParams.get('tab');
      const sortParam = urlObj.searchParams.get('sort');
      const isPaginated = pageParam !== null || limitParam !== null;
      const page = Math.max(1, parseInt(pageParam, 10) || 1);
      const limit = Math.max(1, Math.min(5000, parseInt(limitParam, 10) || 50));
      const offset = (page - 1) * limit;

      const whereClauses = [];
      const whereParams = [];

      if (kodePerusahaan && kodePerusahaan !== 'ALL') {
        whereClauses.push('(p.kode_perusahaan = ? OR p.kode_perusahaan IS NULL OR p.kode_perusahaan = "" OR p.kode_perusahaan = "RSG")');
        whereParams.push(kodePerusahaan);
      }
      if (kategori && kategori !== 'Semua') {
        whereClauses.push('p.kategori = ?');
        whereParams.push(kategori);
      }
      if (tipeSet && tipeSet !== 'Semua') {
        whereClauses.push('p.tipe_set = ?');
        whereParams.push(tipeSet);
      }
      if (statusOrder && statusOrder !== 'Semua') {
        whereClauses.push('p.status_order = ?');
        whereParams.push(statusOrder);
      }
      if (status && status !== 'Semua') {
        whereClauses.push('p.status = ?');
        whereParams.push(status);
      }
      const skuKainParam = urlObj.searchParams.get('sku_kain');
      if (skuKainParam && skuKainParam !== 'Semua') {
        whereClauses.push('p.sku_kain = ?');
        whereParams.push(skuKainParam);
      }
      if (skuIndukParam && skuIndukParam !== 'Semua') {
        if (skuIndukParam === '__KOSONG__') {
          whereClauses.push("(p.sku_induk IS NULL OR p.sku_induk = '')");
        } else {
          whereClauses.push('p.sku_induk = ?');
          whereParams.push(skuIndukParam);
        }
      }
      if (tokoParam && tokoParam !== 'Semua') {
        let targetSaluran = null;
        let cleanToko = tokoParam.trim();
        if (cleanToko.includes('|')) {
          const parts = cleanToko.split('|');
          targetSaluran = parts[0].trim().toLowerCase();
          cleanToko = parts.slice(1).join('|').trim();
        }
        whereClauses.push(`EXISTS (
          SELECT 1 FROM produk_marketplace pm 
          WHERE ${targetSaluran ? 'pm.saluran = ? AND ' : ''}(LOWER(TRIM(pm.id_toko)) = LOWER(?) OR LOWER(TRIM(pm.nama_toko)) = LOWER(?))
            AND (
              pm.sku_marketplace = p.kode_sku 
              OR pm.sku_marketplace = REPLACE(p.kode_sku, 'PO-', '')
              OR pm.sku_marketplace = CONCAT('RSG-', p.kode_sku)
              OR p.kode_sku = CONCAT('RSG-', pm.sku_marketplace)
              OR pm.nama_produk = p.nama_produk
            )
        )`);
        if (targetSaluran) {
          whereParams.push(targetSaluran, cleanToko, cleanToko);
        } else {
          whereParams.push(cleanToko, cleanToko);
        }
      }
      if (search && search.trim()) {
        const q = `%${search.trim()}%`;
        whereClauses.push('(p.nama_produk LIKE ? OR p.kode_sku LIKE ? OR p.sku_induk LIKE ? OR p.sku_kain LIKE ? OR k.nama_kain LIKE ?)');
        whereParams.push(q, q, q, q, q);
      }

      // Filter berdasarkan Tab aktif
      if (tabParam === 'tersedia') {
        whereClauses.push('p.stok_fisik > 5');
      } else if (tabParam === 'menipis') {
        whereClauses.push('(p.stok_fisik > 0 AND p.stok_fisik <= 5)');
      } else if (tabParam === 'habis') {
        whereClauses.push('(p.stok_fisik <= 0 OR p.stok_fisik IS NULL)');
      } else if (tabParam === 'po') {
        whereClauses.push("p.status_order = 'PO'");
      } else if (tabParam === 'ready') {
        whereClauses.push("(p.status_order != 'PO' OR p.status_order IS NULL)");
      }

      const whereSql = whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';

      // Hitung total data untuk halaman aktif
      let total = 0;
      const grpExpr = "COALESCE(NULLIF(TRIM(p.sku_induk), ''), p.kode_sku)";
      if (isPaginated) {
        const countSql = groupBy === 'sku_induk'
          ? `
            SELECT COUNT(DISTINCT ${grpExpr}) as total
            FROM produk_master p
            LEFT JOIN master_kain k ON p.sku_kain = k.kode_sku_kain
            ${whereSql}
          `
          : `
            SELECT COUNT(*) as total 
            FROM produk_master p 
            LEFT JOIN master_kain k ON p.sku_kain = k.kode_sku_kain
            ${whereSql}
          `;
        const [[countRow]] = await pool.query(countSql, whereParams);
        total = Number(countRow?.total || 0);
      }

      // Hitung tab summary counts keseluruhan (Semua, Tersedia, Menipis, Habis, PO, Ready, Induk)
      let tabCounts = { semua: 0, tersedia: 0, menipis: 0, habis: 0, po: 0, ready: 0, induk: 0 };
      if (isPaginated) {
        const baseWhereClauses = [];
        const baseWhereParams = [];
        if (kodePerusahaan && kodePerusahaan !== 'ALL') {
          baseWhereClauses.push('(p.kode_perusahaan = ? OR p.kode_perusahaan IS NULL OR p.kode_perusahaan = "" OR p.kode_perusahaan = "RSG")');
          baseWhereParams.push(kodePerusahaan);
        }
        if (kategori && kategori !== 'Semua') {
          baseWhereClauses.push('p.kategori = ?');
          baseWhereParams.push(kategori);
        }
        if (tipeSet && tipeSet !== 'Semua') {
          baseWhereClauses.push('p.tipe_set = ?');
          baseWhereParams.push(tipeSet);
        }
        if (skuKainParam && skuKainParam !== 'Semua') {
          baseWhereClauses.push('p.sku_kain = ?');
          baseWhereParams.push(skuKainParam);
        }
        if (skuIndukParam && skuIndukParam !== 'Semua') {
          if (skuIndukParam === '__KOSONG__') {
            baseWhereClauses.push("(p.sku_induk IS NULL OR p.sku_induk = '')");
          } else {
            baseWhereClauses.push('p.sku_induk = ?');
            baseWhereParams.push(skuIndukParam);
          }
        }
        if (tokoParam && tokoParam !== 'Semua') {
          let targetSaluran = null;
          let cleanToko = tokoParam.trim();
          if (cleanToko.includes('|')) {
            const parts = cleanToko.split('|');
            targetSaluran = parts[0].trim().toLowerCase();
            cleanToko = parts.slice(1).join('|').trim();
          }
          baseWhereClauses.push(`EXISTS (
            SELECT 1 FROM produk_marketplace pm 
            WHERE ${targetSaluran ? 'pm.saluran = ? AND ' : ''}(LOWER(TRIM(pm.id_toko)) = LOWER(?) OR LOWER(TRIM(pm.nama_toko)) = LOWER(?))
              AND (
                pm.sku_marketplace = p.kode_sku 
                OR pm.sku_marketplace = REPLACE(p.kode_sku, 'PO-', '')
                OR pm.sku_marketplace = CONCAT('RSG-', p.kode_sku)
                OR p.kode_sku = CONCAT('RSG-', pm.sku_marketplace)
                OR pm.nama_produk = p.nama_produk
              )
          )`);
          if (targetSaluran) {
            baseWhereParams.push(targetSaluran, cleanToko, cleanToko);
          } else {
            baseWhereParams.push(cleanToko, cleanToko);
          }
        }
        if (search && search.trim()) {
          const q = `%${search.trim()}%`;
          baseWhereClauses.push('(p.nama_produk LIKE ? OR p.kode_sku LIKE ? OR p.sku_induk LIKE ? OR p.sku_kain LIKE ? OR k.nama_kain LIKE ?)');
          baseWhereParams.push(q, q, q, q, q);
        }
        const baseWhereSql = baseWhereClauses.length > 0 ? ` WHERE ${baseWhereClauses.join(' AND ')}` : '';
        const [[countsRow]] = await pool.query(`
          SELECT 
            COUNT(*) as total_semua,
            COUNT(DISTINCT ${grpExpr}) as total_induk,
            SUM(CASE WHEN p.stok_fisik > 5 THEN 1 ELSE 0 END) as total_tersedia,
            SUM(CASE WHEN p.stok_fisik > 0 AND p.stok_fisik <= 5 THEN 1 ELSE 0 END) as total_menipis,
            SUM(CASE WHEN p.stok_fisik <= 0 OR p.stok_fisik IS NULL THEN 1 ELSE 0 END) as total_habis,
            SUM(CASE WHEN p.status_order = 'PO' THEN 1 ELSE 0 END) as total_po,
            SUM(CASE WHEN p.status_order != 'PO' OR p.status_order IS NULL THEN 1 ELSE 0 END) as total_ready
          FROM produk_master p
          LEFT JOIN master_kain k ON p.sku_kain = k.kode_sku_kain
          ${baseWhereSql}
        `, baseWhereParams);

        if (countsRow) {
          tabCounts = {
            semua: Number(countsRow.total_semua || 0),
            tersedia: Number(countsRow.total_tersedia || 0),
            menipis: Number(countsRow.total_menipis || 0),
            habis: Number(countsRow.total_habis || 0),
            po: Number(countsRow.total_po || 0),
            ready: Number(countsRow.total_ready || 0),
            induk: Number(countsRow.total_induk || 0)
          };
        }
      }

      if (groupBy === 'sku_induk') {
        const orderByGroup = (sortParam === 'nama_produk' || sortParam === 'nama' || sortParam === 'asc')
          ? 'sku_induk ASC'
          : 'latest_id DESC';
        let groupSql = `
          SELECT
            ${grpExpr} AS sku_induk,
            MAX(p.id) AS latest_id,
            COUNT(*) AS total_varian,
            SUM(COALESCE(p.stok_fisik, 0)) AS total_stok,
            MIN(COALESCE(p.harga_jual, 0)) AS min_harga_jual,
            MAX(COALESCE(p.harga_jual, 0)) AS max_harga_jual,
            MIN(COALESCE(p.harga_modal, 0)) AS min_harga_modal,
            MAX(COALESCE(p.harga_modal, 0)) AS max_harga_modal
          FROM produk_master p
          LEFT JOIN master_kain k ON p.sku_kain = k.kode_sku_kain
          ${whereSql}
          GROUP BY ${grpExpr}
          ORDER BY ${orderByGroup}
        `;
        const groupParams = [...whereParams];
        if (isPaginated) {
          groupSql += ' LIMIT ? OFFSET ?';
          groupParams.push(limit, offset);
        }

        const [groupRows] = await pool.query(groupSql, groupParams);
        if (!groupRows || groupRows.length === 0) {
          sendJson(res, 200, {
            status: 'success',
            grouped: true,
            data: [],
            pagination: {
              page,
              limit,
              total,
              totalPages: Math.ceil(total / limit) || 1
            },
            counts: tabCounts
          });
          return true;
        }

        const groupKeys = groupRows.map(g => g.sku_induk);
        const childWhereParts = [...whereClauses, `${grpExpr} IN (?)`];
        const childParams = [...whereParams, groupKeys];
        const childSql = `
          SELECT 
            p.*,
            k.nama_kain,
            k.jenis_kain,
            k.warna as warna_kain,
            k.satuan as satuan_kain,
            k.stok_kain,
            k.harga_per_meter as harga_kain_meter,
            h.nama_kategori_hpp,
            h.total_hpp as hpp_kategori
          FROM produk_master p
          LEFT JOIN master_kain k ON p.sku_kain = k.kode_sku_kain
          LEFT JOIN master_hpp_produk h ON p.id_kategori_hpp = h.id_kategori_hpp
          WHERE ${childWhereParts.join(' AND ')}
          ORDER BY p.kode_sku ASC
        `;
        const [childRows] = await pool.query(childSql, childParams);
        const mappedChildren = await mapAndAttachStores(pool, laravelPool, childRows);

        const groupBuckets = new Map();
        for (const ch of mappedChildren) {
          const gKey = (ch.sku_induk && String(ch.sku_induk).trim()) ? String(ch.sku_induk).trim() : ch.kode_sku;
          if (!groupBuckets.has(gKey)) groupBuckets.set(gKey, []);
          groupBuckets.get(gKey).push(ch);
        }

        const groupedData = groupRows.map(g => {
          const rawVariants = groupBuckets.get(g.sku_induk) || [];
          const variants = rawVariants
            .map(v => ({
              ...v,
              size_label: extractVariantLabel(v.kode_sku, g.sku_induk)
            }))
            .sort((a, b) => {
              const wa = getSizeSortWeight(a.size_label);
              const wb = getSizeSortWeight(b.size_label);
              if (wa !== wb) return wa - wb;
              return String(a.kode_sku || '').localeCompare(String(b.kode_sku || ''));
            });

          const first = variants[0] || {};
          const rawName = (variants.find(v => v.nama_produk)?.nama_produk) || g.sku_induk;
          const displayName = variants.length > 1 ? cleanParentProductName(rawName) : rawName;
          const fotoProduk = (variants.find(v => v.foto_produk)?.foto_produk) || '';

          const poCount = variants.filter(v => v.status_order === 'PO').length;
          const statusOrderGroup = poCount === variants.length && variants.length > 0
            ? 'PO'
            : (poCount === 0 ? 'Ready Stok' : 'Campuran');

          const estValues = variants
            .map(v => Number(v.estimasi_kain))
            .filter(n => !isNaN(n) && n > 0);
          const minEst = estValues.length > 0 ? Math.min(...estValues) : 0;
          const maxEst = estValues.length > 0 ? Math.max(...estValues) : 0;

          const stokHabisCount = variants.filter(v => Number(v.stok_fisik || 0) <= 0).length;
          const stokMenipisCount = variants.filter(v => {
            const s = Number(v.stok_fisik || 0);
            return s > 0 && s <= 5;
          }).length;

          const allStores = [];
          const seenStores = new Set();
          for (const v of variants) {
            for (const st of (v.toko_terhubung || [])) {
              const uKey = `${st.saluran}_${String(st.nama_toko || '').toLowerCase().trim()}`;
              if (!seenStores.has(uKey)) {
                seenStores.add(uKey);
                allStores.push(st);
              }
            }
          }

          return {
            sku_induk: g.sku_induk,
            nama_produk: displayName,
            foto_produk: fotoProduk,
            kategori: first.kategori || 'Gamis Casual',
            tipe_set: first.tipe_set || 'Single',
            status_order: statusOrderGroup,
            satuan: first.satuan || 'PCS',
            sku_kain: (variants.find(v => v.sku_kain)?.sku_kain) || '',
            nama_kain: (variants.find(v => v.nama_kain)?.nama_kain) || '',
            harga_kain_cm: Number((variants.find(v => v.harga_kain_cm > 0)?.harga_kain_cm) || 0),
            min_estimasi_kain: minEst,
            max_estimasi_kain: maxEst,
            total_varian: Number(g.total_varian || variants.length),
            total_stok: Number(g.total_stok || 0),
            stok_habis_count: stokHabisCount,
            stok_menipis_count: stokMenipisCount,
            min_harga_jual: Number(g.min_harga_jual || 0),
            max_harga_jual: Number(g.max_harga_jual || 0),
            min_harga_modal: Number(g.min_harga_modal || 0),
            max_harga_modal: Number(g.max_harga_modal || 0),
            toko_terhubung: allStores,
            variants
          };
        });

        sendJson(res, 200, {
          status: 'success',
          grouped: true,
          data: groupedData,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit) || 1
          },
          counts: tabCounts
        });
        return true;
      }

      let sql = `
        SELECT 
          p.*,
          k.nama_kain,
          k.jenis_kain,
          k.warna as warna_kain,
          k.satuan as satuan_kain,
          k.stok_kain,
          k.harga_per_meter as harga_kain_meter,
          h.nama_kategori_hpp,
          h.total_hpp as hpp_kategori
        FROM produk_master p
        LEFT JOIN master_kain k ON p.sku_kain = k.kode_sku_kain
        LEFT JOIN master_hpp_produk h ON p.id_kategori_hpp = h.id_kategori_hpp
        ${whereSql}
        ${sortParam === 'nama_produk' || sortParam === 'nama' || sortParam === 'asc' ? 'ORDER BY p.nama_produk ASC, p.kode_sku ASC' : 'ORDER BY p.id DESC'}
      `;

      let queryParams = [...whereParams];
      if (isPaginated) {
        sql += ' LIMIT ? OFFSET ?';
        queryParams.push(limit, offset);
      }

      const [rows] = await pool.query(sql, queryParams);
      const mapped = await mapAndAttachStores(pool, laravelPool, rows);

      if (isPaginated) {
        sendJson(res, 200, {
          status: 'success',
          data: mapped,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit) || 1
          },
          counts: tabCounts
        });
      } else {
        sendJson(res, 200, mapped);
      }
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 2. Simpan / Batch Simpan ke Master Produk ERP
  if ((pathname === '/api/produk/master' || pathname === '/api/marketplace/master') && req.method === 'POST') {
    try {
      await ensureSkuIndukColumn(pool);
      const body = await parseJsonBody(req);
      const items = Array.isArray(body) ? body : [body];
      
      if (items.length === 0) {
        sendJson(res, 200, { status: 'success', count: 0 });
        return true;
      }

      console.log(`[API Master] Menyimpan ${items.length} produk ke produk_master...`);

      const chunkSize = 100;
      for (let i = 0; i < items.length; i += chunkSize) {
        const chunk = items.slice(i, i + chunkSize);
        const values = [];
        const placeholders = chunk.map((item, idx) => {
          const kodePerusahaan = String(item.kode_perusahaan || item.company_code || 'RSG').slice(0, 32);
          const rawSku = String(item.kode_sku || item.sku || `SKU-${Date.now()}-${i + idx}`).trim();
          const kodeSku = (rawSku.startsWith('RSG-') ? rawSku.substring(4) : rawSku).slice(0, 255);
          const skuInduk = (item.sku_induk && String(item.sku_induk).trim())
            ? String(item.sku_induk).trim().slice(0, 255)
            : detectSkuInduk(kodeSku);
          const namaProduk = String(item.nama_produk || 'Produk').slice(0, 255);
          const kategori = String(item.kategori || 'Gamis Casual').slice(0, 64);
          const satuan = String(item.satuan || 'PCS').slice(0, 32);
          const hargaJual = Number(item.harga_jual) || 0;
          const hargaModal = Number(item.harga_modal || item.harga_beli) || 0;
          const stokFisik = Number(item.stok_fisik || item.stok) || 0;
          const status = String(item.status || 'Aktif').slice(0, 32);
          const statusOrder = String(item.status_order || 'Ready Stok').slice(0, 32);
          const fotoProduk = String(item.foto_produk || item.image || '').slice(0, 1000);
          const tipeSet = String(item.tipe_set || 'Single').slice(0, 32);
          const bundleItems = item.bundle_items ? (typeof item.bundle_items === 'string' ? item.bundle_items : JSON.stringify(item.bundle_items)) : null;
          const rawEstStr = item.estimasi_kain ? String(item.estimasi_kain).slice(0, 100) : (item.panjang_kain_cm ? String(item.panjang_kain_cm) : '200');
          const numEst = parseFloat(rawEstStr.replace(/[^0-9.]/g, ''));
          const estimasiKain = !isNaN(numEst) ? String(Math.round(numEst)) : rawEstStr;
          const idKategoriHpp = item.id_kategori_hpp ? String(item.id_kategori_hpp).slice(0, 64) : null;
          const skuKain = item.sku_kain ? String(item.sku_kain).slice(0, 64) : null;

          values.push(kodePerusahaan, kodeSku, skuInduk, namaProduk, kategori, satuan, hargaJual, hargaModal, stokFisik, status, statusOrder, fotoProduk, tipeSet, bundleItems, estimasiKain, idKategoriHpp, skuKain);
          return '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
        }).join(', ');

        const sql = `
          INSERT INTO produk_master (
            kode_perusahaan, kode_sku, sku_induk, nama_produk, kategori, satuan,
            harga_jual, harga_modal, stok_fisik, status, status_order, foto_produk,
            tipe_set, bundle_items, estimasi_kain, id_kategori_hpp, sku_kain
          ) VALUES ${placeholders}
          ON DUPLICATE KEY UPDATE
            sku_induk = COALESCE(NULLIF(VALUES(sku_induk), ''), sku_induk),
            nama_produk = VALUES(nama_produk),
            kategori = VALUES(kategori),
            satuan = VALUES(satuan),
            harga_jual = VALUES(harga_jual),
            harga_modal = VALUES(harga_modal),
            stok_fisik = VALUES(stok_fisik),
            status = VALUES(status),
            status_order = VALUES(status_order),
            foto_produk = COALESCE(NULLIF(VALUES(foto_produk), ''), foto_produk),
            tipe_set = VALUES(tipe_set),
            bundle_items = VALUES(bundle_items),
            estimasi_kain = VALUES(estimasi_kain),
            id_kategori_hpp = VALUES(id_kategori_hpp),
            sku_kain = COALESCE(VALUES(sku_kain), sku_kain)
        `;

        await pool.query(sql, values);
      }

      console.log(`[API Master] Berhasil menyimpan ${items.length} produk ke produk_master MySQL!`);
      sendJson(res, 200, { status: 'success', count: items.length });
      return true;
    } catch (err) {
      console.error('[API Master ERROR]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 3. Batch Update status_order Master Produk ERP
  if ((pathname === '/api/produk/master/batch-status-order' || pathname === '/api/marketplace/master/batch-status-order') && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { ids, status_order, items } = body;

      if (Array.isArray(items) && items.length > 0) {
        for (const it of items) {
          if (it.id && it.status_order) {
            await pool.query('UPDATE produk_master SET status_order = ? WHERE id = ?', [it.status_order, it.id]);
          }
        }
        sendJson(res, 200, { status: 'success', updated: items.length });
        return true;
      }

      if (Array.isArray(ids) && ids.length > 0 && status_order) {
        await pool.query('UPDATE produk_master SET status_order = ? WHERE id IN (?)', [status_order, ids]);
        sendJson(res, 200, { status: 'success', updated: ids.length });
        return true;
      }

      sendJson(res, 400, { status: 'error', message: 'Parameter ids dan status_order diperlukan' });
      return true;
    } catch (err) {
      console.error('[API Batch Status Order ERROR]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 3b. Batch Update Bundle Set Master Produk ERP
  if ((pathname === '/api/produk/master/batch-bundle' || pathname === '/api/marketplace/master/batch-bundle') && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { items } = body;

      if (Array.isArray(items) && items.length > 0) {
        for (const it of items) {
          if (it.id) {
            const tipeSet = it.tipe_set || 'Single';
            const bundleItems = it.bundle_items ? (typeof it.bundle_items === 'string' ? it.bundle_items : JSON.stringify(it.bundle_items)) : null;
            await pool.query(
              'UPDATE produk_master SET tipe_set = ?, bundle_items = ? WHERE id = ?',
              [tipeSet, bundleItems, it.id]
            );
          }
        }
        sendJson(res, 200, { status: 'success', updated: items.length });
        return true;
      }

      sendJson(res, 400, { status: 'error', message: 'Parameter items diperlukan' });
      return true;
    } catch (err) {
      console.error('[API Batch Bundle ERROR]:', err);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 4. Update / Delete Master Produk by ID
  const masterIdMatch = pathname.match(/^\/api\/(?:produk|marketplace)\/master\/([^/]+)$/);
  if (masterIdMatch && req.method === 'PUT') {
    try {
      await ensureSkuIndukColumn(pool);
      const body = await parseJsonBody(req);
      const sets = [];
      const values = [];
      const allowed = [
        'nama_produk', 'kategori', 'satuan', 'harga_jual', 'harga_modal',
        'stok_fisik', 'status', 'status_order', 'kode_sku', 'sku_induk', 'kode_perusahaan',
        'tipe_set', 'bundle_items', 'estimasi_kain',
        'id_kategori_hpp', 'sku_kain'
      ];
      for (const col of allowed) {
        if (body[col] !== undefined) {
          sets.push(`${col} = ?`);
          if (col === 'bundle_items' && typeof body[col] === 'object' && body[col] !== null) {
            values.push(JSON.stringify(body[col]));
          } else if (col === 'sku_induk') {
            const trimmedInduk = String(body[col] || '').trim();
            const fallbackInduk = body.kode_sku ? detectSkuInduk(body.kode_sku) : '';
            values.push((trimmedInduk || fallbackInduk).slice(0, 255));
          } else {
            values.push(body[col]);
          }
        }
      }
      if (sets.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Tidak ada data diubah' });
        return true;
      }
      values.push(masterIdMatch[1]);
      await pool.query(`UPDATE produk_master SET ${sets.join(', ')} WHERE id = ?`, values);
      sendJson(res, 200, { status: 'success' });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  if (masterIdMatch && req.method === 'DELETE') {
    try {
      await pool.query('DELETE FROM produk_master WHERE id = ?', [masterIdMatch[1]]);
      sendJson(res, 200, { status: 'success' });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 5. Master Kategori CRUD Endpoints
  if ((pathname === '/api/kategori' || pathname === '/api/produk/kategori' || pathname === '/api/marketplace/kategori') && req.method === 'GET') {
    try {
      const [rows] = await pool.query(`
        SELECT id, kode_perusahaan, nama_kategori AS nama, deskripsi, status, dibuat_pada, diperbarui_pada
        FROM master_kategori
        ORDER BY nama_kategori ASC
      `);
      sendJson(res, 200, { status: 'success', data: rows });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  if ((pathname === '/api/kategori' || pathname === '/api/produk/kategori' || pathname === '/api/marketplace/kategori') && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const nama = String(body.nama || body.nama_kategori || '').trim();
      if (!nama) {
        sendJson(res, 400, { status: 'error', message: 'Nama kategori wajib diisi' });
        return true;
      }
      const kodePerusahaan = String(body.kode_perusahaan || 'RSG').slice(0, 32);
      const deskripsi = body.deskripsi ? String(body.deskripsi).trim() : null;
      const status = String(body.status || 'Aktif').trim().slice(0, 32);

      const [result] = await pool.query(`
        INSERT INTO master_kategori (kode_perusahaan, nama_kategori, deskripsi, status)
        VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          deskripsi = VALUES(deskripsi),
          status = VALUES(status)
      `, [kodePerusahaan, nama, deskripsi, status]);

      sendJson(res, 200, {
        status: 'success',
        id: result.insertId || undefined,
        nama,
        deskripsi,
        status
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  const kategoriIdMatch = pathname.match(/^\/api\/(?:kategori|produk\/kategori|marketplace\/kategori)\/([^/]+)$/);
  if (kategoriIdMatch && req.method === 'PUT') {
    try {
      const id = kategoriIdMatch[1];
      const body = await parseJsonBody(req);
      const nama = body.nama || body.nama_kategori;
      const deskripsi = body.deskripsi;
      const status = body.status;

      const sets = [];
      const values = [];
      if (nama !== undefined) {
        sets.push('nama_kategori = ?');
        values.push(String(nama).trim());
      }
      if (deskripsi !== undefined) {
        sets.push('deskripsi = ?');
        values.push(deskripsi ? String(deskripsi).trim() : null);
      }
      if (status !== undefined) {
        sets.push('status = ?');
        values.push(String(status).trim());
      }

      if (sets.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Tidak ada data diubah' });
        return true;
      }

      values.push(id);
      await pool.query(`UPDATE master_kategori SET ${sets.join(', ')} WHERE id = ?`, values);
      sendJson(res, 200, { status: 'success' });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  if (kategoriIdMatch && req.method === 'DELETE') {
    try {
      const id = kategoriIdMatch[1];
      await pool.query('DELETE FROM master_kategori WHERE id = ?', [id]);
      sendJson(res, 200, { status: 'success' });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  return false;
}
