import mysql from 'mysql2/promise';
import '../server/config/env.js';
import { detectSkuInduk } from '../server/utils/autoDetector.util.js';

// CLI Flags:
//   node scripts/migrate-from-laravel.js                -> Default: tenant_id=2 (Ruang Seragam -> RSG)
//   node scripts/migrate-from-laravel.js --tenant=all   -> Semua tenant (2->RSG, 1->EMR, 3->DEMO, 4->RSG)
//   node scripts/migrate-from-laravel.js --tenant=1     -> Hanya tenant_id=1
const args = process.argv.slice(2);
const tenantArg = (args.find(a => a.startsWith('--tenant=')) || '--tenant=2').split('=')[1];
const onlyTablesArg = (args.find(a => a.startsWith('--only=')) || '').split('=')[1];
const onlyTables = onlyTablesArg ? new Set(onlyTablesArg.split(',').map(s => s.trim().toLowerCase())) : null;

const shouldRun = (name) => !onlyTables || onlyTables.has(name.toLowerCase());

function mapTenantCode(tenantId) {
  const tid = Number(tenantId || 2);
  if (tid === 2) return 'RSG';
  if (tid === 1) return 'EMR';
  if (tid === 3) return 'DEMO';
  return 'RSG';
}

function tenantWhere(col = 'tenant_id') {
  if (tenantArg === 'all') return { sql: '1=1', params: [] };
  const tid = parseInt(tenantArg, 10) || 2;
  return { sql: `${col} = ?`, params: [tid] };
}

function fmtDate(d) {
  if (!d) return null;
  if (d instanceof Date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  return String(d).slice(0, 19).replace('T', ' ');
}

function fmtDateOnly(d) {
  const s = fmtDate(d);
  return s ? s.slice(0, 10) : new Date().toISOString().slice(0, 10);
}

async function run() {
  const srcConfig = {
    host: process.env.LARAVEL_DB_HOST || process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.LARAVEL_DB_PORT || '3306', 10),
    user: process.env.LARAVEL_DB_USER || 'marketplace',
    password: process.env.LARAVEL_DB_PASSWORD || 'Jazman@271998',
    database: process.env.LARAVEL_DB_NAME || 'marketplace',
    dateStrings: true,
    decimalNumbers: true,
  };

  const dstConfig = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'ruangmarket',
    password: process.env.DB_PASSWORD || 'Jazman@271998',
    database: process.env.DB_NAME || 'ruangmarket',
    dateStrings: true,
    decimalNumbers: true,
  };

  console.log('============================================================');
  console.log(' MIGRASI DATA: marketplace (Laravel) -> ruangmarket (Node)');
  console.log(` Filter tenant: ${tenantArg}`);
  console.log('============================================================');

  const src = await mysql.createConnection(srcConfig);
  const dst = await mysql.createConnection(dstConfig);
  await dst.query('SET SESSION innodb_lock_wait_timeout = 120');

  const stats = {};
  const logStep = (name, count) => {
    stats[name] = count;
    console.log(`[OK] ${name.padEnd(28)}: ${count} baris tersinkron`);
  };

  async function runBatchUpsert(sqlPrefix, sqlSuffix, rows, batchSize = 250) {
    let total = 0;
    for (let i = 0; i < rows.length; i += batchSize) {
      const chunk = rows.slice(i, i + batchSize);
      if (chunk.length === 0) continue;
      await dst.query(`${sqlPrefix} VALUES ? ${sqlSuffix}`, [chunk]);
      total += chunk.length;
    }
    return total;
  }

  try {
    // ─── 1. TOKO MARKETPLACE (stores + channels -> toko_marketplace) ─────────
    const storeMap = new Map(); // store_id -> { id, saluran, nama_saluran, nama_toko, id_toko, tenant_id }
    const twStore = tenantWhere('s.tenant_id');
    const [stores] = await src.query(`
      SELECT s.*, c.code AS channel_code, c.name AS channel_name
      FROM stores s
      LEFT JOIN channels c ON c.id = s.channel_id
      WHERE ${twStore.sql}
    `, twStore.params);

    for (const s of stores) {
      const saluran = (s.channel_code || 'shopee').toLowerCase();
      const namaSaluran = s.channel_name || (saluran === 'tiktok' ? 'TikTok Shop' : 'Shopee');
      const uId = `tk_${saluran}_${s.id}`;
      const idToko = (s.marketplace_store_id || s.shop_cipher || uId).trim();
      storeMap.set(s.id, {
        uId, saluran, namaSaluran, namaToko: s.store_name || 'Toko', idToko, tenantId: s.tenant_id
      });

      if (shouldRun('stores')) {
        const statusKoneksi = s.status === 'connected' ? 'Aktif (Terhubung)' : (s.status === 'expired' ? 'Kadaluarsa' : (s.status || 'Aktif'));
        await dst.query(`
          INSERT INTO toko_marketplace (
            id, kode_perusahaan, saluran, nama_saluran, nama_toko, id_toko,
            logo_toko, cipher_toko, token_akses, token_refresh, kadaluarsa_pada,
            status_koneksi, sinkron_stok_otomatis, dibuat_pada, diperbarui_pada
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, COALESCE(?, NOW()), COALESCE(?, NOW()))
          ON DUPLICATE KEY UPDATE
            nama_toko = VALUES(nama_toko),
            saluran = VALUES(saluran),
            nama_saluran = VALUES(nama_saluran),
            id_toko = VALUES(id_toko),
            logo_toko = VALUES(logo_toko),
            cipher_toko = VALUES(cipher_toko),
            token_akses = VALUES(token_akses),
            token_refresh = VALUES(token_refresh),
            kadaluarsa_pada = VALUES(kadaluarsa_pada),
            status_koneksi = VALUES(status_koneksi),
            diperbarui_pada = VALUES(diperbarui_pada)
        `, [
          uId, mapTenantCode(s.tenant_id), saluran, namaSaluran, s.store_name || 'Toko', idToko,
          s.logo_path || '', s.shop_cipher || '', s.access_token || '', s.refresh_token || '',
          fmtDate(s.token_expires_at), statusKoneksi, fmtDate(s.created_at), fmtDate(s.updated_at)
        ]);
      }
    }
    if (shouldRun('stores')) logStep('toko_marketplace', stores.length);

    // ─── 2. KATEGORI PRODUK (categories -> master_kategori) ──────────────────
    const catMap = new Map();
    const twCat = tenantWhere('tenant_id');
    const [categories] = await src.query(`SELECT * FROM categories WHERE ${twCat.sql}`, twCat.params);
    for (const c of categories) {
      catMap.set(c.id, c.name);
      if (shouldRun('categories') && c.name) {
        await dst.query(`
          INSERT INTO master_kategori (kode_perusahaan, nama_kategori, status, dibuat_pada, diperbarui_pada)
          VALUES (?, ?, 'Aktif', COALESCE(?, NOW()), COALESCE(?, NOW()))
          ON DUPLICATE KEY UPDATE
            kode_perusahaan = VALUES(kode_perusahaan),
            diperbarui_pada = VALUES(diperbarui_pada)
        `, [mapTenantCode(c.tenant_id), c.name.trim(), fmtDate(c.created_at), fmtDate(c.updated_at)]);
      }
    }
    if (shouldRun('categories')) logStep('master_kategori', categories.length);

    // ─── 3. MASTER PRODUK (master_products + bundles -> produk_master) ───────
    const prodMap = new Map(); // master_product_id -> { sku, name, cost_price, price, unit, varian }
    const twProd = tenantWhere('tenant_id');
    const [masterProducts] = await src.query(`SELECT * FROM master_products WHERE ${twProd.sql}`, twProd.params);

    // Ambil bundle items (parent_id, child_id, quantity)
    const bundleMap = new Map();
    try {
      const [bundles] = await src.query(`
        SELECT b.parent_id, b.child_id, b.quantity, c.sku AS child_sku, c.name AS child_name, c.cost_price AS child_cost
        FROM master_product_bundles b
        LEFT JOIN master_products c ON c.id = b.child_id
      `);
      for (const b of bundles) {
        const parentId = b.parent_id;
        if (!parentId) continue;
        if (!bundleMap.has(parentId)) bundleMap.set(parentId, []);
        bundleMap.get(parentId).push({
          child_id: b.child_id,
          sku: (b.child_sku || '').trim(),
          nama_produk: (b.child_name || '').trim(),
          qty: Number(b.quantity || 1),
          child_cost: Number(b.child_cost || 0),
        });
      }
    } catch (eBnd) {
      console.warn('[Bundle Load Warning]:', eBnd.message);
    }

    let prodCount = 0;
    for (const p of masterProducts) {
      const sku = (p.sku || `SKU-${p.id}`).trim().slice(0, 250);
      const varian = [p.warna, p.ukuran].filter(Boolean).join(' / ') || 'Standard';
      const rawEst = Number(p.est_kain || 0);
      // Konversi meter -> CM jika nilai desimal/kecil (misal 1.3m -> 130cm)
      const estKainCm = rawEst > 0 && rawEst <= 20 ? Math.round(rawEst * 100) : Math.round(rawEst);

      prodMap.set(p.id, {
        id: p.id,
        tenant_id: p.tenant_id,
        sku,
        name: p.name || sku,
        cost_price: Number(p.cost_price || 0),
        price: Number(p.price || 0),
        unit: p.unit || 'PCS',
        varian,
        est_kain_cm: estKainCm,
        is_bundle: Boolean(p.is_bundle) || bundleMap.has(p.id),
      });

      if (shouldRun('products')) {
        const kategori = catMap.get(p.category_id) || p.sub_kategori || 'Umum';
        const statusOrder = p.is_preorder ? 'Pre Order' : 'Ready Stok';
        const isBundle = Boolean(p.is_bundle) || bundleMap.has(p.id);
        const tipeSet = isBundle ? 'Bundle / Set' : 'Single';
        const bundleItemsJson = bundleMap.has(p.id)
          ? JSON.stringify(bundleMap.get(p.id).map(b => ({ sku: b.sku, nama_produk: b.nama_produk, qty: b.qty })))
          : null;
        const estKain = estKainCm > 0 ? String(estKainCm) : '0';
        const skuInduk = ((p.sku_induk || '').trim() || detectSkuInduk(sku)).slice(0, 250);

        await dst.query(`
          INSERT INTO produk_master (
            kode_perusahaan, kode_sku, sku_induk, nama_produk, kategori, satuan,
            harga_jual, harga_modal, stok_fisik, status, status_order,
            tipe_set, bundle_items, estimasi_kain, foto_produk,
            dibuat_pada, diperbarui_pada
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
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
            tipe_set = VALUES(tipe_set),
            bundle_items = COALESCE(VALUES(bundle_items), bundle_items),
            estimasi_kain = VALUES(estimasi_kain),
            foto_produk = COALESCE(NULLIF(VALUES(foto_produk), ''), foto_produk),
            diperbarui_pada = VALUES(diperbarui_pada)
        `, [
          mapTenantCode(p.tenant_id), sku, skuInduk, (p.name || sku).slice(0, 250), kategori.slice(0, 60),
          (p.unit || 'PCS').slice(0, 30), Number(p.price || 0), Number(p.cost_price || 0),
          parseInt(p.stock || 0, 10), p.is_active === 0 ? 'Nonaktif' : 'Aktif', statusOrder,
          tipeSet, bundleItemsJson, estKain, p.image_url || '',
          fmtDate(p.created_at), fmtDate(p.updated_at)
        ]);
        prodCount++;
      }
    }
    if (shouldRun('products')) logStep('produk_master', prodCount);

    // ─── 4. PRODUK MARKETPLACE (marketplace_products -> produk_marketplace) ──
    if (shouldRun('marketplace_products')) {
      const storeIds = Array.from(storeMap.keys());
      let mpCount = 0;
      if (storeIds.length > 0) {
        const [mktProds] = await src.query(
          `SELECT * FROM marketplace_products WHERE store_id IN (?)`,
          [storeIds]
        );
        const nowStr = fmtDate(new Date());
        const mpRows = [];
        for (const mp of mktProds) {
          const st = storeMap.get(mp.store_id);
          if (!st) continue;
          const uId = `${st.saluran}_${st.idToko}_${mp.marketplace_product_id || mp.id}_${mp.marketplace_variant_id || mp.id}`.slice(0, 125);
          const statusMapping = mp.master_product_id ? 'Sudah Dimapping' : 'Belum Dimapping';
          mpRows.push([
            uId, String(mp.marketplace_product_id || mp.id).slice(0, 60),
            mapTenantCode(st.tenantId), st.saluran, st.namaSaluran,
            st.namaToko, st.idToko.slice(0, 60),
            (mp.name || mp.marketplace_sku || 'Produk').slice(0, 250),
            (mp.marketplace_sku || '').slice(0, 125),
            Number(mp.price || 0), parseInt(mp.stock || 0, 10),
            'Standard', mp.image_url || '', statusMapping,
            fmtDate(mp.created_at) || nowStr, fmtDate(mp.updated_at) || nowStr
          ]);
        }
        mpCount = await runBatchUpsert(
          `INSERT INTO produk_marketplace (
            id, id_produk_marketplace, kode_perusahaan, saluran, nama_saluran,
            nama_toko, id_toko, nama_produk, sku_marketplace, harga_jual,
            stok_marketplace, varian, foto_produk, status_mapping, ditarik_pada, diperbarui_pada
          )`,
          `ON DUPLICATE KEY UPDATE
            nama_toko = VALUES(nama_toko),
            id_toko = VALUES(id_toko),
            nama_produk = VALUES(nama_produk),
            sku_marketplace = VALUES(sku_marketplace),
            harga_jual = VALUES(harga_jual),
            stok_marketplace = VALUES(stok_marketplace),
            foto_produk = COALESCE(NULLIF(VALUES(foto_produk), ''), foto_produk),
            status_mapping = VALUES(status_mapping),
            diperbarui_pada = VALUES(diperbarui_pada)`,
          mpRows,
          250
        );
      }
      logStep('produk_marketplace', mpCount);
    }

    // ─── 5. PELANGGAN (customers -> pelanggan_master) ────────────────────────
    if (shouldRun('customers')) {
      const twCust = tenantWhere('tenant_id');
      const [customers] = await src.query(`SELECT * FROM customers WHERE ${twCust.sql}`, twCust.params);
      for (const c of customers) {
        const kode = `PLG-${c.id}`;
        await dst.query(`
          INSERT INTO pelanggan_master (
            kode_perusahaan, kode_pelanggan, nama_pelanggan, alamat, no_hp,
            status, kategori_pelanggan, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'Aktif', ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
          ON DUPLICATE KEY UPDATE
            nama_pelanggan = VALUES(nama_pelanggan),
            alamat = VALUES(alamat),
            no_hp = VALUES(no_hp),
            kategori_pelanggan = VALUES(kategori_pelanggan),
            updated_at = VALUES(updated_at)
        `, [
          mapTenantCode(c.tenant_id), kode, (c.name || 'Pelanggan').slice(0, 250),
          c.address || '', (c.phone || '').slice(0, 60),
          (c.category || 'Reguler').slice(0, 60), fmtDate(c.created_at), fmtDate(c.updated_at)
        ]);
      }
      logStep('pelanggan_master', customers.length);
    }

    // ─── 6. TAHAPAN SPK (master_production_stages -> tahapan_spk_master) ─────
    if (shouldRun('stages')) {
      const twStg = tenantWhere('tenant_id');
      const [stages] = await src.query(`SELECT * FROM master_production_stages WHERE ${twStg.sql}`, twStg.params);
      for (const stg of stages) {
        const kode = (stg.name || `stage_${stg.id}`).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
        await dst.query(`
          INSERT INTO tahapan_spk_master (
            kode_perusahaan, kode_tahapan, nama_tahapan, urutan, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
          ON DUPLICATE KEY UPDATE
            nama_tahapan = VALUES(nama_tahapan),
            urutan = VALUES(urutan),
            status = VALUES(status),
            updated_at = VALUES(updated_at)
        `, [
          mapTenantCode(stg.tenant_id), kode, stg.name || kode,
          parseInt(stg.sort_order || 0, 10), stg.is_active === 0 ? 'Nonaktif' : 'Aktif',
          fmtDate(stg.created_at), fmtDate(stg.updated_at)
        ]);
      }
      logStep('tahapan_spk_master', stages.length);
    }

    // ─── 7. PESANAN MARKETPLACE (orders + order_items -> pesanan_marketplace) ─
    const orderNoMap = new Map(); // order_id -> { no_pesanan, saluran, nama_toko, nama_pembeli }
    if (shouldRun('orders') || shouldRun('returns')) {
      const twOrd = tenantWhere('o.tenant_id');
      const [orders] = await src.query(`SELECT * FROM orders o WHERE ${twOrd.sql}`, twOrd.params);
      const [orderItems] = await src.query(`SELECT * FROM order_items`);
      const itemsByOrder = new Map();
      for (const it of orderItems) {
        if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
        itemsByOrder.get(it.order_id).push({
          id: it.id,
          sku: it.sku || it.seller_sku || '',
          nama_produk: it.product_name || 'Produk',
          varian: it.sku_name || '',
          qty: parseInt(it.quantity || 1, 10),
          harga: Number(it.price || 0),
          subtotal: Number(it.total_price || (Number(it.price || 0) * parseInt(it.quantity || 1, 10))),
          hpp: Number(it.cost_price || 0),
          foto: it.product_image || '',
        });
      }

      let ordCount = 0;
      for (const o of orders) {
        const st = storeMap.get(o.store_id) || { saluran: 'shopee', namaToko: 'Toko Marketplace' };
        const noPesanan = (o.order_marketplace_id || o.invoice_number || `ORD-${o.id}`).trim().slice(0, 60);
        orderNoMap.set(o.id, {
          noPesanan,
          saluran: st.saluran,
          namaToko: st.namaToko,
          namaPembeli: o.buyer_name || 'Pembeli',
          items: itemsByOrder.get(o.id) || [],
        });

        if (shouldRun('orders')) {
          const items = itemsByOrder.get(o.id) || [];
          const packStatus = ['packed', 'completed', 'done'].includes(String(o.packing_status || '').toLowerCase())
            ? 'sudah_dikemas'
            : 'belum_dikemas';

          await dst.query(`
            INSERT INTO pesanan_marketplace (
              id, kode_perusahaan, no_pesanan, saluran, nama_toko, nama_pembeli,
              total_harga, status_pesanan, rincian_item, kurir, no_resi,
              waktu_pesanan, batas_kirim, status_cetak, alamat, no_telepon,
              metode_bayar, ongkir, marketplace_fee, fee_platform,
              fee_free_shipping, fee_service, net_amount, status_kemas, waktu_kemas, ditarik_pada
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()))
            ON DUPLICATE KEY UPDATE
              saluran = VALUES(saluran),
              nama_toko = VALUES(nama_toko),
              nama_pembeli = VALUES(nama_pembeli),
              total_harga = VALUES(total_harga),
              status_pesanan = VALUES(status_pesanan),
              rincian_item = VALUES(rincian_item),
              kurir = COALESCE(NULLIF(VALUES(kurir), ''), kurir),
              no_resi = COALESCE(NULLIF(VALUES(no_resi), ''), no_resi),
              waktu_pesanan = VALUES(waktu_pesanan),
              batas_kirim = VALUES(batas_kirim),
              status_cetak = VALUES(status_cetak),
              alamat = COALESCE(NULLIF(VALUES(alamat), ''), alamat),
              no_telepon = COALESCE(NULLIF(VALUES(no_telepon), ''), no_telepon),
              metode_bayar = VALUES(metode_bayar),
              ongkir = VALUES(ongkir),
              marketplace_fee = VALUES(marketplace_fee),
              fee_platform = VALUES(fee_platform),
              fee_free_shipping = VALUES(fee_free_shipping),
              fee_service = VALUES(fee_service),
              net_amount = VALUES(net_amount),
              status_kemas = VALUES(status_kemas),
              waktu_kemas = COALESCE(VALUES(waktu_kemas), waktu_kemas)
          `, [
            `ord_${o.id}`, mapTenantCode(o.tenant_id), noPesanan, st.saluran,
            st.namaToko.slice(0, 125), (o.buyer_name || 'Pembeli').slice(0, 125),
            Number(o.total_amount || 0), (o.order_status || 'READY_TO_SHIP').slice(0, 30),
            JSON.stringify(items), (o.courier || '').slice(0, 60), (o.tracking_number || '').slice(0, 60),
            fmtDate(o.order_date || o.created_at), fmtDate(o.ship_before_date),
            o.is_printed ? 'Sudah Print' : 'Belum Print',
            o.shipping_address || '', (o.buyer_phone || '').slice(0, 60),
            (o.payment_method || 'Online').slice(0, 60),
            Number(o.shipping_fee || 0), Number(o.marketplace_fee || 0),
            Number(o.fee_platform_amount || 0), Number(o.fee_free_shipping_amount || 0),
            Number(o.fee_service_amount || 0), Number(o.net_amount || 0),
            packStatus, fmtDate(o.packed_at), fmtDate(o.created_at)
          ]);
          ordCount++;
        }
      }
      if (shouldRun('orders')) logStep('pesanan_marketplace', ordCount);
    }

    // ─── 8. RETUR BARANG (return_orders -> retur_barang) ─────────────────────
    if (shouldRun('returns')) {
      const twRet = tenantWhere('tenant_id');
      const [returns] = await src.query(`SELECT * FROM return_orders WHERE ${twRet.sql}`, twRet.params);
      for (const r of returns) {
        const ord = orderNoMap.get(r.order_id);
        const st = storeMap.get(r.store_id) || { saluran: ord?.saluran || 'shopee', namaToko: ord?.namaToko || 'Toko' };
        const kondisi = r.inspection_status === 'GOOD'
          ? 'Bagus / Layak Jual (Restok)'
          : (r.inspection_status === 'DEFECTIVE' ? 'Rusak / Reject' : (r.inspection_status || 'Menunggu Penerimaan'));

        await dst.query(`
          INSERT INTO retur_barang (
            id, kode_perusahaan, id_retur_marketplace, no_pesanan, saluran, nama_toko,
            nama_pembeli, alasan_retur, tipe_retur, status_retur, kondisi_barang,
            no_resi_retur, kurir_retur, total_refund, rincian_item, sudah_restok,
            catatan, waktu_diajukan, dibuat_pada, diperbarui_pada
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'RETURN_REFUND', ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
          ON DUPLICATE KEY UPDATE
            status_retur = VALUES(status_retur),
            kondisi_barang = VALUES(kondisi_barang),
            no_resi_retur = COALESCE(NULLIF(VALUES(no_resi_retur), ''), no_resi_retur),
            total_refund = VALUES(total_refund),
            sudah_restok = VALUES(sudah_restok),
            catatan = VALUES(catatan),
            diperbarui_pada = VALUES(diperbarui_pada)
        `, [
          `ret_${r.id}`, mapTenantCode(r.tenant_id), (r.return_sn || `RET-${r.id}`).slice(0, 60),
          (ord?.noPesanan || `ORD-${r.order_id || r.id}`).slice(0, 60),
          st.saluran, st.namaToko.slice(0, 125), (ord?.namaPembeli || 'Pembeli').slice(0, 125),
          r.reason || '', (r.status || 'Diajukan').slice(0, 60), kondisi.slice(0, 60),
          (r.return_tracking_number || '').slice(0, 60), (r.shipping_provider || '').slice(0, 60),
          Number(r.refund_amount || 0), JSON.stringify(ord?.items || []),
          r.is_restocked ? 1 : 0, r.inspection_notes || '',
          fmtDate(r.created_at), fmtDate(r.created_at), fmtDate(r.updated_at)
        ]);
      }
      logStep('retur_barang', returns.length);
    }

    // ─── 9. SPK PRODUKSI (spks + spk_items -> spk_batch) ─────────────────────
    if (shouldRun('spks')) {
      const twSpk = tenantWhere('tenant_id');
      const [spks] = await src.query(`SELECT * FROM spks WHERE ${twSpk.sql} ORDER BY id ASC`, twSpk.params);
      const [spkItems] = await src.query(`SELECT * FROM spk_items ORDER BY id ASC`);
      const itemsBySpk = new Map();
      for (const it of spkItems) {
        if (!itemsBySpk.has(it.spk_id)) itemsBySpk.set(it.spk_id, []);
        itemsBySpk.get(it.spk_id).push(it);
      }

      // Group SPKs by no_produksi
      const batches = new Map();
      for (const s of spks) {
        const kodeProduksi = (s.no_produksi || s.no_spk || `PRD-${s.id}`).trim();
        if (!batches.has(kodeProduksi)) {
          batches.set(kodeProduksi, {
            kode_perusahaan: mapTenantCode(s.tenant_id),
            kode_produksi: kodeProduksi,
            no_faktur: s.no_pesanan || null,
            nama_pelanggan: s.pemesan || 'Pelanggan SPK',
            no_telepon: s.no_hp_pemesan || '',
            instansi: s.instansi || '',
            tgl_pesan: fmtDateOnly(s.tanggal || s.created_at),
            deadline: fmtDateOnly(s.deadline || s.tanggal || s.created_at),
            status: s.is_batal ? 'Dibatalkan' : (s.tahap_saat_ini || 'Dalam Proses'),
            catatan: s.tambahan || '',
            spk_list: [],
            created_at: fmtDate(s.created_at),
            updated_at: fmtDate(s.updated_at),
          });
        }
        const rawItems = itemsBySpk.get(s.id) || [];
        const penjahit = rawItems.find(i => i.penjahit)?.penjahit || '';
        batches.get(kodeProduksi).spk_list.push({
          id: `spk_${s.id}`,
          no_spk: s.no_spk || `SPK-${s.id}`,
          nama_spk: `SPK ${s.no_spk || s.id}`,
          penjahit,
          tahapan: s.tahap_saat_ini || 'Perencanaan',
          design_url: s.image_url || s.mockup_url || '',
          produk_items: rawItems.map(it => ({
            id: it.id,
            sku: it.sku || '',
            nama_produk: it.nama_produk || it.sku || 'Produk',
            qty: parseInt(it.quantity || 1, 10),
            panjang_kain_cm: Math.round(Number(it.est_kain || 0)),
            kain_nama: it.sku_kain || 'Kain',
            hpp: Number(it.hpp || 0),
            catatan: it.catatan || '',
          }))
        });
      }

      try {
        await dst.query('ALTER TABLE spk_batch ADD COLUMN no_faktur VARCHAR(60) DEFAULT NULL');
      } catch (_) {}

      let spkCount = 0;
      for (const b of batches.values()) {
        const [existing] = await dst.query(
          'SELECT id FROM spk_batch WHERE kode_produksi = ? LIMIT 1',
          [b.kode_produksi]
        );
        const spkListJson = JSON.stringify(b.spk_list);
        if (existing.length > 0) {
          await dst.query(`
            UPDATE spk_batch SET
              kode_perusahaan = ?, no_faktur = COALESCE(?, no_faktur),
              nama_pelanggan = ?, no_telepon = ?, instansi = ?,
              tgl_pesan = ?, deadline = ?, status = ?, catatan = ?,
              spk_list = ?, updated_at = COALESCE(?, NOW())
            WHERE id = ?
          `, [
            b.kode_perusahaan, b.no_faktur, b.nama_pelanggan, b.no_telepon, b.instansi,
            b.tgl_pesan, b.deadline, b.status, b.catatan, spkListJson, b.updated_at, existing[0].id
          ]);
        } else {
          await dst.query(`
            INSERT INTO spk_batch (
              kode_perusahaan, kode_produksi, no_faktur, nama_pelanggan, no_telepon,
              instansi, tgl_pesan, deadline, status, catatan, spk_list, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
          `, [
            b.kode_perusahaan, b.kode_produksi, b.no_faktur, b.nama_pelanggan, b.no_telepon,
            b.instansi, b.tgl_pesan, b.deadline, b.status, b.catatan, spkListJson,
            b.created_at, b.updated_at
          ]);
        }
        spkCount++;
      }
      logStep('spk_batch', spkCount);
    }

    // ─── 10. PENJUALAN OFFLINE (offline_sales -> pesanan_offline) ────────────
    if (shouldRun('offline_sales')) {
      const twOff = tenantWhere('tenant_id');
      const [offSales] = await src.query(`SELECT * FROM offline_sales WHERE ${twOff.sql}`, twOff.params);
      const [offItems] = await src.query(`SELECT * FROM offline_sale_items`);
      const [offPays] = await src.query(`SELECT * FROM offline_sale_payments`);

      const offItemsById = new Map();
      for (const it of offItems) {
        if (!offItemsById.has(it.offline_sale_id)) offItemsById.set(it.offline_sale_id, []);
        offItemsById.get(it.offline_sale_id).push(it);
      }
      const offPaysById = new Map();
      for (const p of offPays) {
        if (!offPaysById.has(p.offline_sale_id)) offPaysById.set(p.offline_sale_id, []);
        offPaysById.get(p.offline_sale_id).push(p);
      }

      for (const os of offSales) {
        const idPesanan = `off_${os.id}`;
        const noPesanan = (os.sale_number || `OFF-${os.id}`).trim().slice(0, 58);
        const st = storeMap.get(os.store_id);
        const grandTotal = Number(os.grand_total || os.total_amount || 0);
        const paidAmt = Number(os.paid_amount || 0);
        const statusBayar = paidAmt >= grandTotal && grandTotal > 0 ? 'lunas' : (paidAmt > 0 ? 'dp' : 'belum_bayar');

        await dst.query(`
          INSERT INTO pesanan_offline (
            id, kode_perusahaan, no_pesanan, id_toko, nama_toko,
            nama_pembeli, no_telepon, is_dropship, nama_pengirim_ds, no_telp_pengirim_ds,
            no_resi, subtotal, diskon, total_harga, jenis_transaksi,
            metode_pembayaran, bank_tujuan, status_pembayaran, nominal_dp,
            status_pesanan, status_kemas, waktu_kemas, catatan, dibuat_pada, diperbarui_pada
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
          ON DUPLICATE KEY UPDATE
            nama_pembeli = VALUES(nama_pembeli),
            no_telepon = VALUES(no_telepon),
            subtotal = VALUES(subtotal),
            diskon = VALUES(diskon),
            total_harga = VALUES(total_harga),
            status_pembayaran = VALUES(status_pembayaran),
            nominal_dp = VALUES(nominal_dp),
            status_pesanan = VALUES(status_pesanan),
            status_kemas = VALUES(status_kemas),
            diperbarui_pada = VALUES(diperbarui_pada)
        `, [
          idPesanan, mapTenantCode(os.tenant_id), noPesanan,
          st?.idToko || null, st?.namaToko || os.institution_name || null,
          (os.buyer_name || os.institution_name || 'Pembeli Offline').slice(0, 195),
          (os.buyer_phone || '').slice(0, 28), os.is_dropship ? 1 : 0,
          os.dropshipper_name || null, os.dropshipper_phone || null,
          os.resi_number || null, Number(os.total_amount || 0),
          Number(os.discount_amount || 0), grandTotal,
          os.is_po ? 'po' : 'tunai', (os.payment_method || 'cash').slice(0, 28),
          os.payment_destination || null, statusBayar, paidAmt,
          (os.status || 'diproses').slice(0, 28),
          os.packing_status === 'packed' ? 'sudah_dikemas' : 'belum_dikemas',
          fmtDate(os.packed_at), os.notes || null,
          fmtDate(os.sold_at || os.created_at), fmtDate(os.updated_at)
        ]);

        // Refresh items & payments for this offline order
        await dst.query('DELETE FROM pesanan_offline_item WHERE id_pesanan = ?', [idPesanan]);
        for (const it of (offItemsById.get(os.id) || [])) {
          await dst.query(`
            INSERT INTO pesanan_offline_item (
              id_pesanan, sku, nama_produk, qty, qty_dikemas, harga_satuan, diskon_item, subtotal
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            idPesanan, it.sku || null, (it.product_name || it.sku || 'Produk').slice(0, 295),
            parseInt(it.quantity || 1, 10), parseInt(it.packed_quantity || 0, 10),
            Number(it.unit_price || 0), Number(it.discount_amount || 0), Number(it.subtotal || 0)
          ]);
        }

        await dst.query('DELETE FROM pesanan_offline_pembayaran WHERE id_pesanan = ?', [idPesanan]);
        for (const p of (offPaysById.get(os.id) || [])) {
          await dst.query(`
            INSERT INTO pesanan_offline_pembayaran (
              id_pesanan, tanggal_bayar, nominal, metode_pembayaran, bank_tujuan, keterangan, dibuat_pada
            ) VALUES (?, COALESCE(?, NOW()), ?, ?, ?, ?, COALESCE(?, NOW()))
          `, [
            idPesanan, fmtDate(p.payment_date || p.created_at), Number(p.amount || 0),
            (p.payment_method || 'transfer').slice(0, 28), p.payment_destination || null,
            (p.notes || p.reference_number || '').slice(0, 295), fmtDate(p.created_at)
          ]);
        }
      }
      logStep('pesanan_offline', offSales.length);
    }

    // ─── 11. BANK & KATEGORI KEUANGAN & MUTASI KAS ───────────────────────────
    if (shouldRun('finance')) {
      const twFin = tenantWhere('tenant_id');

      // 11a. bank_accounts -> master_bank
      const [banks] = await src.query(`SELECT * FROM bank_accounts WHERE ${twFin.sql}`, twFin.params);
      for (const b of banks) {
        const comp = mapTenantCode(b.tenant_id);
        const [ex] = await dst.query(
          'SELECT id FROM master_bank WHERE kode_perusahaan = ? AND nama_bank = ? AND no_rekening = ? LIMIT 1',
          [comp, b.bank_name || 'Bank', b.account_number || '']
        );
        if (ex.length === 0) {
          await dst.query(
            `INSERT INTO master_bank (kode_perusahaan, nama_bank, no_rekening, atas_nama, status) VALUES (?, ?, ?, ?, ?)`,
            [comp, b.bank_name || 'Bank', b.account_number || '', b.account_name || '', b.is_active === 0 ? 'Nonaktif' : 'Aktif']
          );
        }
      }
      logStep('master_bank', banks.length);

      // 11b. finance_categories -> kategori_mutasi
      const [finCats] = await src.query(`SELECT * FROM finance_categories WHERE ${twFin.sql}`, twFin.params);
      for (const fc of finCats) {
        const comp = mapTenantCode(fc.tenant_id);
        const jenis = fc.type === 'income' ? 'masuk' : (fc.type === 'expense' ? 'keluar' : 'semua');
        const [ex] = await dst.query(
          'SELECT id FROM kategori_mutasi WHERE kode_perusahaan = ? AND nama_kategori = ? LIMIT 1',
          [comp, fc.name || 'Umum']
        );
        if (ex.length === 0) {
          await dst.query(
            `INSERT INTO kategori_mutasi (kode_perusahaan, nama_kategori, jenis_mutasi) VALUES (?, ?, ?)`,
            [comp, fc.name || 'Umum', jenis]
          );
        }
      }
      logStep('kategori_mutasi', finCats.length);

      // 11c. incomes + expenses -> mutasi_kas
      const [incomes] = await src.query(`SELECT * FROM incomes WHERE ${twFin.sql}`, twFin.params);
      const [expenses] = await src.query(`SELECT * FROM expenses WHERE ${twFin.sql}`, twFin.params);
      let kasCount = 0;

      for (const inc of incomes) {
        const noBukti = `INC-${inc.id}`;
        const comp = mapTenantCode(inc.tenant_id);
        const [ex] = await dst.query('SELECT id FROM mutasi_kas WHERE no_bukti = ? LIMIT 1', [noBukti]);
        const ket = [inc.title, inc.description].filter(Boolean).join(' — ');
        if (ex.length > 0) {
          await dst.query(
            `UPDATE mutasi_kas SET tanggal=?, kode_bank=?, jumlah=?, keterangan=?, kategori=? WHERE id=?`,
            [fmtDateOnly(inc.income_date || inc.created_at), (inc.payment_destination || 'KAS TUNAI').slice(0, 48), Number(inc.amount || 0), ket, (inc.category || 'Pemasukan').slice(0, 98), ex[0].id]
          );
        } else {
          await dst.query(
            `INSERT INTO mutasi_kas (kode_perusahaan, tanggal, no_bukti, kode_bank, jumlah, keterangan, jenis_mutasi, kategori, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'masuk', ?, COALESCE(?, NOW()))`,
            [comp, fmtDateOnly(inc.income_date || inc.created_at), noBukti, (inc.payment_destination || 'KAS TUNAI').slice(0, 48), Number(inc.amount || 0), ket, (inc.category || 'Pemasukan').slice(0, 98), fmtDate(inc.created_at)]
          );
        }
        kasCount++;
      }

      for (const exp of expenses) {
        const noBukti = `EXP-${exp.id}`;
        const comp = mapTenantCode(exp.tenant_id);
        const [ex] = await dst.query('SELECT id FROM mutasi_kas WHERE no_bukti = ? LIMIT 1', [noBukti]);
        const ket = [exp.title, exp.description].filter(Boolean).join(' — ');
        if (ex.length > 0) {
          await dst.query(
            `UPDATE mutasi_kas SET tanggal=?, kode_bank=?, jumlah=?, keterangan=?, kategori=? WHERE id=?`,
            [fmtDateOnly(exp.expense_date || exp.created_at), (exp.payment_source || 'KAS TUNAI').slice(0, 48), Number(exp.amount || 0), ket, (exp.category || 'Pengeluaran').slice(0, 98), ex[0].id]
          );
        } else {
          await dst.query(
            `INSERT INTO mutasi_kas (kode_perusahaan, tanggal, no_bukti, kode_bank, jumlah, keterangan, jenis_mutasi, kategori, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'keluar', ?, COALESCE(?, NOW()))`,
            [comp, fmtDateOnly(exp.expense_date || exp.created_at), noBukti, (exp.payment_source || 'KAS TUNAI').slice(0, 48), Number(exp.amount || 0), ket, (exp.category || 'Pengeluaran').slice(0, 98), fmtDate(exp.created_at)]
          );
        }
        kasCount++;
      }
      logStep('mutasi_kas', kasCount);
    }

    // ─── 12. DOMPET MARKETPLACE (marketplace_wallet_transactions -> dompet_marketplace)
    if (shouldRun('wallet')) {
      const twWal = tenantWhere('tenant_id');
      const [wallets] = await src.query(`SELECT * FROM marketplace_wallet_transactions WHERE ${twWal.sql}`, twWal.params);
      const nowStr = fmtDate(new Date());
      const walRows = wallets.map(w => {
        const st = storeMap.get(w.store_id) || { idToko: `store_${w.store_id}`, namaToko: 'Toko', saluran: 'shopee' };
        const arah = String(w.direction || 'in').toLowerCase() === 'out' ? 'out' : 'in';
        const rawData = typeof w.raw_data === 'string' ? w.raw_data : (w.raw_data ? JSON.stringify(w.raw_data) : null);
        return [
          mapTenantCode(w.tenant_id), st.idToko.slice(0, 98), st.namaToko.slice(0, 250),
          st.saluran, String(w.transaction_id || `WAL-${w.id}`).slice(0, 98),
          fmtDate(w.transaction_date || w.created_at) || nowStr, (w.type || 'Pencairan').slice(0, 98),
          w.description || null, Number(w.amount || 0), arah,
          w.current_balance !== null && w.current_balance !== undefined ? Number(w.current_balance) : null,
          rawData, fmtDate(w.created_at) || nowStr, fmtDate(w.updated_at) || nowStr
        ];
      });
      const walCount = await runBatchUpsert(
        `INSERT INTO dompet_marketplace (
          kode_perusahaan, id_toko, nama_toko, saluran, id_transaksi,
          tanggal_transaksi, tipe_transaksi, deskripsi, nominal, arah,
          saldo_akhir, raw_data, dibuat_pada, diperbarui_pada
        )`,
        `ON DUPLICATE KEY UPDATE
          nominal = VALUES(nominal),
          saldo_akhir = VALUES(saldo_akhir),
          deskripsi = VALUES(deskripsi),
          diperbarui_pada = VALUES(diperbarui_pada)`,
        walRows,
        250
      );
      logStep('dompet_marketplace', walCount);
    }

    // ─── 13. MUTASI BARANG (stock_movements -> mutasi_barang) ────────────────
    if (shouldRun('stock_movements')) {
      const twSm = tenantWhere('tenant_id');
      const [movements] = await src.query(`SELECT * FROM stock_movements WHERE ${twSm.sql} ORDER BY id ASC`, twSm.params);
      const [existingRows] = await dst.query(`SELECT no_bukti FROM mutasi_barang WHERE no_bukti LIKE 'SM-%'`);
      const existingSet = new Set(existingRows.map(r => r.no_bukti));
      const nowStr = fmtDate(new Date());
      const smRows = [];
      for (const m of movements) {
        const noBukti = `SM-${m.id}`;
        if (existingSet.has(noBukti)) continue;
        const prod = prodMap.get(m.master_product_id) || { sku: `PROD-${m.master_product_id || 0}`, name: 'Produk', unit: 'PCS', varian: '' };
        const qtyRaw = parseInt(m.quantity || 0, 10);
        const typeStr = String(m.type || '').toLowerCase();
        const isOut = qtyRaw < 0 || ['out', 'sale', 'order', 'keluar', 'deduct', 'mutation_out'].includes(typeStr);
        const qtyAbs = Math.abs(qtyRaw);
        const balAfter = parseInt(m.balance_after || 0, 10);
        const balBefore = isOut ? balAfter + qtyAbs : Math.max(0, balAfter - qtyAbs);
        smRows.push([
          mapTenantCode(m.tenant_id), fmtDateOnly(m.created_at), noBukti,
          isOut ? 'keluar' : 'masuk', (m.type || (isOut ? 'Keluar' : 'Masuk')).slice(0, 98),
          prod.sku.slice(0, 98), prod.name.slice(0, 250), prod.varian.slice(0, 98),
          prod.unit.slice(0, 30), qtyAbs, balBefore, balAfter,
          (m.reference || '').slice(0, 98), `Migrasi Laravel (${m.type || '-'}) ${m.reference || ''}`.trim(),
          fmtDate(m.created_at) || nowStr
        ]);
      }
      const inserted = await runBatchUpsert(
        `INSERT INTO mutasi_barang (
          kode_perusahaan, tanggal, no_bukti, jenis_mutasi, kategori,
          kode_sku, nama_produk, varian, satuan, jumlah,
          stok_sebelum, stok_sesudah, no_referensi, keterangan, created_at
        )`,
        '',
        smRows,
        500
      );
      logStep('mutasi_barang', inserted + existingSet.size);
    }

    // ─── 14. PENITIPAN BARANG (supplier_consignments -> penitipan_barang) ────
    if (shouldRun('consignments')) {
      const twCon = tenantWhere('sc.tenant_id');
      const [cons] = await src.query(`
        SELECT sc.*, sup.name AS supplier_name, sup.phone AS supplier_phone, sup.address AS supplier_address
        FROM supplier_consignments sc
        LEFT JOIN suppliers sup ON sup.id = sc.supplier_id
        WHERE ${twCon.sql}
      `, twCon.params);
      const [conItems] = await src.query(`SELECT * FROM supplier_consignment_items`);
      const itemsByCon = new Map();
      for (const ci of conItems) {
        if (!itemsByCon.has(ci.supplier_consignment_id)) itemsByCon.set(ci.supplier_consignment_id, []);
        itemsByCon.get(ci.supplier_consignment_id).push(ci);
      }

      let conCount = 0;
      for (const sc of cons) {
        const comp = mapTenantCode(sc.tenant_id);
        const namaMitra = sc.supplier_name || `Supplier #${sc.supplier_id}`;
        let mitraId = null;
        const [exMitra] = await dst.query(
          'SELECT id FROM mitra_penitip WHERE kode_perusahaan = ? AND nama_mitra = ? LIMIT 1',
          [comp, namaMitra]
        );
        if (exMitra.length > 0) {
          mitraId = exMitra[0].id;
        } else {
          const [insM] = await dst.query(
            'INSERT INTO mitra_penitip (kode_perusahaan, nama_mitra, kontak, alamat) VALUES (?, ?, ?, ?)',
            [comp, namaMitra, sc.supplier_phone || '', sc.supplier_address || '']
          );
          mitraId = insM.insertId;
        }

        const noTitipan = (sc.reference_number || `TTP-${sc.id}`).slice(0, 58);
        for (const ci of (itemsByCon.get(sc.id) || [])) {
          const prod = prodMap.get(ci.master_product_id) || { sku: `PROD-${ci.master_product_id}`, name: 'Produk Titipan', unit: 'PCS', varian: '' };
          const [exItem] = await dst.query(
            'SELECT id FROM penitipan_barang WHERE no_titipan = ? AND kode_sku = ? LIMIT 1',
            [noTitipan, prod.sku]
          );
          if (exItem.length > 0) {
            await dst.query(
              `UPDATE penitipan_barang SET qty_titip=?, qty_terjual=?, harga_titip=?, status=? WHERE id=?`,
              [parseInt(ci.qty_received || 0, 10), parseInt(ci.qty_sold || 0, 10), Number(ci.unit_cost_price || 0), sc.status || 'Aktif', exItem[0].id]
            );
          } else {
            await dst.query(`
              INSERT INTO penitipan_barang (
                kode_perusahaan, mitra_id, no_titipan, tanggal, nama_penitip, kontak_penitip,
                kode_sku, nama_produk, varian, satuan, harga_titip, qty_titip, qty_terjual,
                status, keterangan, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()))
            `, [
              comp, mitraId, noTitipan, fmtDateOnly(sc.consignment_date || sc.created_at),
              namaMitra, sc.supplier_phone || '', prod.sku, prod.name, prod.varian, prod.unit,
              Number(ci.unit_cost_price || 0), parseInt(ci.qty_received || 0, 10),
              parseInt(ci.qty_sold || 0, 10), sc.status || 'Aktif', ci.notes || sc.notes || '',
              fmtDate(sc.created_at)
            ]);
          }
          conCount++;
        }
      }
      logStep('penitipan_barang', conCount);
    }

    // ─── 15. MASTER KAIN / BAHAN (inventory_items + materials -> master_kain) ─
    const invMap = new Map(); // inventory_item_id -> { sku, name, type, unit, cost_price, isKain }
    if (shouldRun('kain') || shouldRun('hpp')) {
      const twInv = tenantWhere('tenant_id');
      const [invItems] = await src.query(`SELECT * FROM inventory_items WHERE ${twInv.sql}`, twInv.params);
      let matItems = [];
      try {
        const [mRows] = await src.query(`SELECT * FROM materials WHERE ${twInv.sql}`, twInv.params);
        matItems = mRows;
      } catch (_) {}

      const allInv = [...invItems, ...matItems];
      for (const it of invItems) {
        const unitUp = String(it.unit || 'CM').trim().toUpperCase();
        const typeLow = String(it.type || '').trim().toLowerCase();
        const isKain = typeLow === 'bahan' || typeLow === 'kain' || unitUp === 'CM' || unitUp === 'METER' || unitUp === 'M';
        invMap.set(it.id, {
          sku: (it.sku || `KAIN-${it.id}`).trim(),
          name: it.name || `Bahan #${it.id}`,
          type: typeLow,
          unit: unitUp,
          cost_price: Number(it.cost_price || 0),
          isKain,
        });
      }

      if (shouldRun('kain')) {
        // Bersihkan item non-kain yang mungkin terlanjur masuk sebelumnya
        await dst.query(`DELETE FROM master_kain WHERE jenis_kain NOT IN ('bahan', 'kain', 'Kain', 'Bahan') AND satuan NOT IN ('CM', 'METER', 'M')`).catch(() => {});
        let kainCount = 0;
        for (const it of allInv) {
          const unitUp = String(it.unit || 'CM').trim().toUpperCase();
          const typeLow = String(it.type || '').trim().toLowerCase();
          const isKain = typeLow === 'bahan' || typeLow === 'kain' || unitUp === 'CM' || unitUp === 'METER' || unitUp === 'M';
          if (!isKain) continue;

          const skuKain = (it.sku || `KAIN-${it.id}`).trim().slice(0, 60);
          const rawCost = Number(it.cost_price || 0);
          const rawStock = Number(it.stock || 0);

          // Semua kain distandarkan ke satuan CM (1 meter = 100 cm)
          // harga_per_meter = harga 100 cm agar harga_per_meter / 100 = harga per CM tepat!
          const isMeter = unitUp === 'METER' || unitUp === 'M';
          const stokCm = isMeter ? Math.round(rawStock * 100) : Math.round(rawStock);
          const hargaPerMeter = isMeter ? Math.round(rawCost) : Math.round(rawCost * 100);

          await dst.query(`
            INSERT INTO master_kain (
              kode_perusahaan, kode_sku_kain, nama_kain, jenis_kain,
              satuan, stok_kain, harga_per_meter, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'CM', ?, ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
            ON DUPLICATE KEY UPDATE
              nama_kain = VALUES(nama_kain),
              jenis_kain = VALUES(jenis_kain),
              satuan = 'CM',
              stok_kain = VALUES(stok_kain),
              harga_per_meter = VALUES(harga_per_meter),
              updated_at = VALUES(updated_at)
          `, [
            mapTenantCode(it.tenant_id), skuKain, (it.name || skuKain).slice(0, 250),
            (it.type || 'bahan').slice(0, 98),
            stokCm, hargaPerMeter,
            fmtDate(it.created_at), fmtDate(it.updated_at)
          ]);
          kainCount++;
        }
        logStep('master_kain (satuan CM)', kainCount);
      }
    }

    // ─── 16. MASTER HPP (Single Recipes + Auto-Satukan HPP Bundle) ───────────
    if (shouldRun('hpp')) {
      const twRec = tenantWhere('tenant_id');
      const [recipes] = await src.query(`SELECT * FROM product_recipes WHERE ${twRec.sql} ORDER BY id ASC`, twRec.params);
      const [recItems] = await src.query(`SELECT * FROM product_recipe_items ORDER BY id ASC`);
      const [recLabors] = await src.query(`SELECT * FROM product_recipe_labors ORDER BY id ASC`);

      const recItemsById = new Map();
      for (const ri of recItems) {
        if (!recItemsById.has(ri.product_recipe_id)) recItemsById.set(ri.product_recipe_id, []);
        recItemsById.get(ri.product_recipe_id).push(ri);
      }
      const recLaborsById = new Map();
      for (const rl of recLabors) {
        if (!recLaborsById.has(rl.product_recipe_id)) recLaborsById.set(rl.product_recipe_id, []);
        recLaborsById.get(rl.product_recipe_id).push(rl);
      }

      // Simpan hasil HPP per master_product_id untuk kalkulasi otomatis produk Bundle
      const computedHppByProdId = new Map();
      let hppCount = 0;
      let detailCount = 0;

      for (const r of recipes) {
        const idKatHpp = `HPP-${r.id}`;
        const prod = prodMap.get(r.master_product_id);
        const namaKat = (r.name || prod?.name || `Resep HPP #${r.id}`).slice(0, 250);
        const batchQty = Math.max(1, Number(r.batch_qty || 1));

        const details = []; // Aksesoris + Jasa (Kain dipisah ke sku_kain & estimasi_kain agar tidak double count)
        let subtotalKain = 0;
        let totalKainCm = 0;
        let primarySkuKain = null;

        // 16a. Bahan dari product_recipe_items
        for (const ri of (recItemsById.get(r.id) || [])) {
          const inv = invMap.get(ri.inventory_item_id);
          const rawQty = Number(ri.quantity || 0);
          if (!inv) continue;

          if (inv.isKain) {
            const isMeter = inv.unit === 'METER' || inv.unit === 'M';
            const qtyCm = isMeter ? Math.round(rawQty * 100) : Math.round(rawQty);
            const pricePerCm = isMeter ? (inv.cost_price / 100) : inv.cost_price;
            subtotalKain += Math.round(qtyCm * pricePerCm);
            totalKainCm += qtyCm;
            if (!primarySkuKain) primarySkuKain = inv.sku;
          } else {
            // Aksesoris (kancing, plastik, label, dll) -> masuk rincian detail HPP
            const harga = Number(inv.cost_price || 0);
            const total = Math.round(rawQty * harga);
            details.push({
              nama_jasa: `${inv.name} (${inv.unit})`.slice(0, 250),
              jumlah: rawQty,
              harga,
              total,
            });
          }
        }

        // 16b. Jasa dari product_recipe_labors
        for (const rl of (recLaborsById.get(r.id) || [])) {
          const qty = Number(rl.qty || 1);
          const harga = Number(rl.unit_cost || rl.default_cost || 0);
          const total = Math.round(qty * harga);
          details.push({
            nama_jasa: (rl.service_name || 'Jasa Produksi').slice(0, 250),
            jumlah: qty,
            harga,
            total,
          });
        }

        const totalBiayaJasa = details.reduce((s, d) => s + d.total, 0);
        const totalHppPerPcs = Math.round((subtotalKain + totalBiayaJasa) / batchQty);
        const kainCmPerPcs = Math.round(totalKainCm / batchQty);

        await dst.query(`
          INSERT INTO master_hpp_produk (
            kode_perusahaan, id_kategori_hpp, nama_kategori_hpp, keterangan,
            total_hpp, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, NOW()), COALESCE(?, NOW()))
          ON DUPLICATE KEY UPDATE
            nama_kategori_hpp = VALUES(nama_kategori_hpp),
            keterangan = VALUES(keterangan),
            total_hpp = VALUES(total_hpp),
            status = VALUES(status),
            updated_at = VALUES(updated_at)
        `, [
          mapTenantCode(r.tenant_id), idKatHpp, namaKat,
          prod ? `SKU: ${prod.sku} • Kain: ${kainCmPerPcs} cm` : `Batch ${batchQty}`,
          totalHppPerPcs, r.is_active === 0 ? 'Nonaktif' : 'Aktif',
          fmtDate(r.created_at), fmtDate(r.updated_at)
        ]);

        // Refresh detail komponen (Aksesoris + Jasa)
        await dst.query('DELETE FROM detail_master_hpp_produk WHERE id_kategori_hpp = ?', [idKatHpp]);
        for (const d of details) {
          await dst.query(`
            INSERT INTO detail_master_hpp_produk (id_kategori_hpp, nama_jasa, jumlah, harga, total)
            VALUES (?, ?, ?, ?, ?)
          `, [idKatHpp, d.nama_jasa, d.jumlah, d.harga, d.total]);
          detailCount++;
        }

        // Hubungkan & update produk_master (sku_kain, estimasi_kain dalam CM, harga_modal)
        if (prod?.sku) {
          await dst.query(`
            UPDATE produk_master
            SET id_kategori_hpp = ?,
                sku_kain = COALESCE(?, sku_kain),
                estimasi_kain = CASE WHEN ? > 0 THEN ? ELSE estimasi_kain END,
                harga_modal = ?
            WHERE kode_sku = ?
          `, [idKatHpp, primarySkuKain, kainCmPerPcs, String(kainCmPerPcs), totalHppPerPcs, prod.sku]);

          computedHppByProdId.set(r.master_product_id, {
            hpp: totalHppPerPcs,
            kainCm: kainCmPerPcs,
            skuKain: primarySkuKain,
          });
        }
        hppCount++;
      }

      // 16c. AUTO-SATUKAN HPP PRODUK BUNDLE (Jumlahkan HPP & Kain CM seluruh produk anak)
      let bundleHppCount = 0;
      for (const [parentId, children] of bundleMap.entries()) {
        const parentProd = prodMap.get(parentId);
        if (!parentProd) continue;

        let totalBundleHpp = 0;
        let totalBundleKainCm = 0;
        let primaryBundleKain = null;
        const bundleDetails = [];
        const bundleItemsFormatted = [];

        for (const ch of children) {
          const childCalc = computedHppByProdId.get(ch.child_id);
          const childProd = prodMap.get(ch.child_id);
          const childHpp = childCalc?.hpp ?? childProd?.cost_price ?? ch.child_cost ?? 0;
          const childKainCm = childCalc?.kainCm ?? childProd?.est_kain_cm ?? 0;
          const qty = Number(ch.qty || 1);
          const subHpp = Math.round(childHpp * qty);

          totalBundleHpp += subHpp;
          totalBundleKainCm += Math.round(childKainCm * qty);
          if (!primaryBundleKain && childCalc?.skuKain) primaryBundleKain = childCalc.skuKain;

          bundleDetails.push({
            nama_jasa: `${ch.nama_produk || ch.sku || 'Item Bundle'} (${ch.sku})`.slice(0, 250),
            jumlah: qty,
            harga: childHpp,
            total: subHpp,
          });
          bundleItemsFormatted.push({
            sku: ch.sku,
            nama_produk: ch.nama_produk,
            qty,
            hpp: childHpp,
          });
        }

        const idKatBundle = `HPP-BND-${parentId}`;
        const namaKatBundle = `Bundle: ${parentProd.name}`.slice(0, 250);

        await dst.query(`
          INSERT INTO master_hpp_produk (
            kode_perusahaan, id_kategori_hpp, nama_kategori_hpp, keterangan,
            total_hpp, status
          ) VALUES (?, ?, ?, ?, ?, 'Aktif')
          ON DUPLICATE KEY UPDATE
            nama_kategori_hpp = VALUES(nama_kategori_hpp),
            keterangan = VALUES(keterangan),
            total_hpp = VALUES(total_hpp),
            updated_at = NOW()
        `, [
          mapTenantCode(parentProd.tenant_id), idKatBundle, namaKatBundle,
          `Gabungan ${children.length} produk • Kain: ${totalBundleKainCm} cm`,
          totalBundleHpp
        ]);

        await dst.query('DELETE FROM detail_master_hpp_produk WHERE id_kategori_hpp = ?', [idKatBundle]);
        for (const d of bundleDetails) {
          await dst.query(`
            INSERT INTO detail_master_hpp_produk (id_kategori_hpp, nama_jasa, jumlah, harga, total)
            VALUES (?, ?, ?, ?, ?)
          `, [idKatBundle, d.nama_jasa, d.jumlah, d.harga, d.total]);
          detailCount++;
        }

        await dst.query(`
          UPDATE produk_master
          SET tipe_set = 'Bundle / Set',
              bundle_items = ?,
              id_kategori_hpp = ?,
              sku_kain = COALESCE(?, sku_kain),
              estimasi_kain = CASE WHEN ? > 0 THEN ? ELSE estimasi_kain END,
              harga_modal = ?
          WHERE kode_sku = ?
        `, [
          JSON.stringify(bundleItemsFormatted),
          idKatBundle,
          primaryBundleKain,
          totalBundleKainCm,
          String(totalBundleKainCm),
          totalBundleHpp,
          parentProd.sku
        ]);

        bundleHppCount++;
      }

      logStep('master_hpp_produk (single)', hppCount);
      logStep('master_hpp_produk (bundle)', bundleHppCount);
      logStep('detail_master_hpp_produk', detailCount);
    }

    console.log('============================================================');
    console.log(' MIGRASI SELESAI 100%!');
    console.log('============================================================');
  } finally {
    await src.end();
    await dst.end();
  }
}

run().catch((err) => {
  console.error('[MIGRATION ERROR]:', err);
  process.exit(1);
});
