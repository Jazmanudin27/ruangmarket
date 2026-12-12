import { PDFDocument } from 'pdf-lib';
import { sendJson, parseJsonBody } from '../utils/response.js';
import { deductWarehouseStock } from './penitipan-barang.routes.js';
import {
  formatMysqlDateTime,
  fetchLiveLaravelToken,
  mirrorTokenToLocal,
  syncRefreshedTokenToLaravel
} from '../utils/laravelToken.util.js';

export async function handleOrdersRoutes(req, res, pathname, urlObj, { pool, laravelPool, shopeeService, tiktokService }) {
  // Pastikan kolom status_kemas dkk tersedia di tabel pesanan_marketplace
  try {
    await pool.query("ALTER TABLE pesanan_marketplace ADD COLUMN status_kemas VARCHAR(32) DEFAULT 'belum_dikemas'");
  } catch (e) {}
  try {
    await pool.query("ALTER TABLE pesanan_marketplace ADD COLUMN waktu_kemas DATETIME");
  } catch (e) {}
  try {
    await pool.query("ALTER TABLE pesanan_marketplace ADD COLUMN dikemas_oleh VARCHAR(100)");
  } catch (e) {}
  try {
    await pool.query("ALTER TABLE pesanan_marketplace ADD COLUMN catatan_kemas TEXT");
  } catch (e) {}

  // 0. API Dashboard Utama & Analytics Bulanan (/api/marketplace/dashboard)
  if (pathname === '/api/marketplace/dashboard' && req.method === 'GET') {
    try {
      const year = parseInt(urlObj.searchParams.get('year') || new Date().getFullYear(), 10);
      const tokoParam = (urlObj.searchParams.get('toko') || 'Semua').trim();
      const companyCode = urlObj.searchParams.get('company') || 'RSG';

      let targetSaluran = null;
      let cleanToko = tokoParam;
      if (cleanToko !== 'Semua' && cleanToko.includes('|')) {
        const parts = cleanToko.split('|');
        targetSaluran = parts[0].trim().toLowerCase();
        cleanToko = parts.slice(1).join('|').trim();
      }

      // 1. Katalog Produk & Peringatan Stok
      let totalProduk = 0;
      let itemLow = 0;
      try {
        const [[prodStats]] = await pool.query(`
          SELECT 
            COUNT(*) as total_produk,
            SUM(CASE WHEN COALESCE(stok_fisik, 0) <= 5 THEN 1 ELSE 0 END) as item_low
          FROM produk_master
          WHERE kode_perusahaan = ? OR kode_perusahaan IS NULL OR kode_perusahaan = '' OR kode_perusahaan = 'RSG'
        `, [companyCode]);
        totalProduk = Number(prodStats?.total_produk || 0);
        itemLow = Number(prodStats?.item_low || 0);
      } catch (eProd) {}

      // Jika di database laravel (marketplace.products) ada peringatan stok spesifik, cek juga
      try {
        const [lProdCols] = await laravelPool.query('SHOW COLUMNS FROM products');
        const colNames = lProdCols.map(c => c.Field);
        const stockCol = colNames.includes('stock') ? 'stock' : (colNames.includes('qty') ? 'qty' : null);
        const minStockCol = colNames.includes('min_stock') ? 'min_stock' : (colNames.includes('low_stock_threshold') ? 'low_stock_threshold' : null);
        if (stockCol) {
          const cond = minStockCol ? `${stockCol} <= COALESCE(NULLIF(${minStockCol}, 0), 5)` : `${stockCol} <= 5`;
          const [[lLow]] = await laravelPool.query(`SELECT COUNT(*) as cnt, (SELECT COUNT(*) FROM products) as total_cnt FROM products WHERE ${cond}`);
          if (itemLow === 0 && Number(lLow?.cnt || 0) > 0) {
            itemLow = Number(lLow.cnt);
          }
          if (totalProduk === 0 && Number(lLow?.total_cnt || 0) > 0) {
            totalProduk = Number(lLow.total_cnt);
          }
        }
      } catch (eLProd) {}

      // 2. Kumpulkan seluruh pesanan unik (gabungan pesanan_marketplace + laravel marketplace.orders + pesanan_offline)
      const orderMap = new Map();

      // A. Dari tabel laravel marketplace.orders (jika tersedia)
      try {
        const [orderCols] = await laravelPool.query('SHOW COLUMNS FROM orders');
        const cNames = orderCols.map(c => c.Field);
        const idCol = ['order_marketplace_id', 'order_sn', 'order_number', 'invoice_number', 'id'].find(c => cNames.includes(c)) || 'id';
        const amountCol = ['total_amount', 'grand_total', 'total_price', 'total', 'subtotal', 'amount'].find(c => cNames.includes(c)) || 'total_amount';
        const dateCol = ['order_date', 'ordered_at', 'order_time', 'created_at'].find(c => cNames.includes(c)) || 'created_at';
        const statusCol = ['status', 'order_status'].find(c => cNames.includes(c)) || null;
        const hasStoreId = cNames.includes('store_id');

        const lSql = hasStoreId
          ? `SELECT o.${idCol} as order_key, o.${amountCol} as total_harga, o.${dateCol} as waktu, ${statusCol ? `o.${statusCol}` : "''"} as status, s.store_name as nama_toko, c.code as saluran
             FROM orders o
             LEFT JOIN stores s ON o.store_id = s.id
             LEFT JOIN channels c ON s.channel_id = c.id`
          : `SELECT ${idCol} as order_key, ${amountCol} as total_harga, ${dateCol} as waktu, ${statusCol ? statusCol : "''"} as status, '' as nama_toko, '' as saluran FROM orders`;

        const [lOrders] = await laravelPool.query(lSql);
        for (const r of (lOrders || [])) {
          const st = String(r.status || '').toUpperCase();
          if (['CANCELLED', 'BATAL', 'IN_CANCEL', 'DIBATALKAN', 'UNPAID'].includes(st)) continue;
          const dt = r.waktu ? new Date(r.waktu) : null;
          if (!dt || isNaN(dt.getTime())) continue;
          const key = String(r.order_key || '').trim();
          if (!key) continue;
          orderMap.set(key, {
            amount: Number(r.total_harga || 0),
            date: dt,
            shopName: String(r.nama_toko || '').trim(),
            channel: String(r.saluran || '').trim().toLowerCase()
          });
        }
      } catch (eLaravelOrders) {}

      // B. Dari tabel pesanan_marketplace (ruangmarket)
      try {
        const [rmOrders] = await pool.query(`
          SELECT no_pesanan, total_harga, COALESCE(waktu_pesanan, ditarik_pada) as waktu, status_pesanan, nama_toko, saluran
          FROM pesanan_marketplace
        `);
        for (const r of (rmOrders || [])) {
          const st = String(r.status_pesanan || '').toUpperCase();
          if (['CANCELLED', 'BATAL', 'IN_CANCEL', 'DIBATALKAN', 'UNPAID'].includes(st)) continue;
          const dt = r.waktu ? new Date(r.waktu) : null;
          if (!dt || isNaN(dt.getTime())) continue;
          const key = String(r.no_pesanan || '').trim();
          if (!key) continue;
          orderMap.set(key, {
            amount: Number(r.total_harga || 0),
            date: dt,
            shopName: String(r.nama_toko || '').trim(),
            channel: String(r.saluran || '').trim().toLowerCase()
          });
        }
      } catch (eRmOrders) {}

      // C. Dari tabel pesanan_offline (ruangmarket)
      try {
        const [offOrders] = await pool.query(`
          SELECT no_pesanan, total_harga, dibuat_pada as waktu, status_pesanan, COALESCE(nama_toko, 'Penjualan Offline') as nama_toko
          FROM pesanan_offline
        `);
        for (const r of (offOrders || [])) {
          const st = String(r.status_pesanan || '').toUpperCase();
          if (['CANCELLED', 'BATAL', 'DIBATALKAN', 'DRAFT'].includes(st)) continue;
          const dt = r.waktu ? new Date(r.waktu) : null;
          if (!dt || isNaN(dt.getTime())) continue;
          const key = String(r.no_pesanan || '').trim();
          if (!key) continue;
          orderMap.set(key, {
            amount: Number(r.total_harga || 0),
            date: dt,
            shopName: String(r.nama_toko || 'Penjualan Offline').trim(),
            channel: 'offline'
          });
        }
      } catch (eOffOrders) {}

      // 3. Hitung KPI Hari Ini, Bulan Ini, dan Grafik Bulanan (Jan - Des)
      const now = new Date();
      // Konversi ke tanggal lokal WIB (UTC+7)
      const wibNow = new Date(now.getTime() + (7 * 60 * 60 * 1000));
      const todayYear = wibNow.getUTCFullYear();
      const todayMonth = wibNow.getUTCMonth() + 1;
      const todayDate = wibNow.getUTCDate();

      let penjualanHariIni = 0;
      let pesananHariIni = 0;
      let omsetBulanIni = 0;
      let pesananBulanIni = 0;

      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const monthlyData = monthNames.map((label, idx) => ({
        month: idx + 1,
        label,
        omset: 0,
        trx: 0
      }));

      for (const ord of orderMap.values()) {
        // Filter toko jika dipilih
        if (cleanToko && cleanToko !== 'Semua') {
          if (targetSaluran && ord.channel !== targetSaluran) continue;
          if (ord.shopName.toLowerCase() !== cleanToko.toLowerCase()) continue;
        }

        const wibDt = new Date(ord.date.getTime() + (7 * 60 * 60 * 1000));
        const y = wibDt.getUTCFullYear();
        const m = wibDt.getUTCMonth() + 1;
        const d = wibDt.getUTCDate();

        if (y === todayYear && m === todayMonth) {
          omsetBulanIni += ord.amount;
          pesananBulanIni += 1;
          if (d === todayDate) {
            penjualanHariIni += ord.amount;
            pesananHariIni += 1;
          }
        }

        if (y === year && m >= 1 && m <= 12) {
          monthlyData[m - 1].omset += ord.amount;
          monthlyData[m - 1].trx += 1;
        }
      }

      const rataRataOrderBulanIni = pesananBulanIni > 0 ? Math.round(omsetBulanIni / pesananBulanIni) : 0;
      const totalOmsetTahun = monthlyData.reduce((acc, m) => acc + m.omset, 0);
      const totalOrderTahun = monthlyData.reduce((acc, m) => acc + m.trx, 0);
      const rataRataBulanan = Math.round(totalOmsetTahun / 12);

      return sendJson(res, 200, {
        status: 'success',
        data: {
          kpi: {
            penjualan_hari_ini: Math.round(penjualanHariIni),
            pesanan_hari_ini: pesananHariIni,
            omset_bulan_ini: Math.round(omsetBulanIni),
            pesanan_bulan_ini: pesananBulanIni,
            rata_rata_order_bulan_ini: rataRataOrderBulanIni,
            total_produk: totalProduk,
            item_low: itemLow
          },
          analytics: {
            year,
            toko: tokoParam,
            total_omset_tahun: Math.round(totalOmsetTahun),
            total_order_tahun: totalOrderTahun,
            rata_rata_bulanan: rataRataBulanan,
            monthly: monthlyData.map(m => ({
              ...m,
              omset: Math.round(m.omset)
            }))
          }
        }
      });
    } catch (err) {
      console.error('[Dashboard API Error]:', err);
      return sendJson(res, 500, { status: 'error', message: err.message });
    }
  }

  // 1. API Ambil Data Pesanan Marketplace dari MySQL (Terhubung ke ERP Aspartech)
  if (pathname === '/api/marketplace/orders' && req.method === 'GET') {
    try {
      const companyCode = urlObj.searchParams.get('company_code') || urlObj.searchParams.get('company') || 'RSG';
      const pageParam = urlObj.searchParams.get('page');
      const limitParam = urlObj.searchParams.get('limit') || urlObj.searchParams.get('per_page') || urlObj.searchParams.get('entriesPerPage');
      const tab = urlObj.searchParams.get('tab') || 'semua';
      const subTab = urlObj.searchParams.get('sub_tab') || 'semua';
      const channel = urlObj.searchParams.get('channel') || 'Semua';
      const statusParam = urlObj.searchParams.get('status') || 'Semua';
      const search = (urlObj.searchParams.get('search') || '').trim();
      const sort = urlObj.searchParams.get('sort') || 'terbaru';

      const isPaginated = pageParam !== null || limitParam !== null;
      const page = Math.max(1, parseInt(pageParam || '1', 10));
      const limit = Math.max(1, Math.min(200, parseInt(limitParam || '25', 10)));
      const offset = (page - 1) * limit;

      // Base company filter
      const baseWhereClauses = ['(kode_perusahaan = ? OR kode_perusahaan IS NULL OR kode_perusahaan = "" OR ? = "ALL")'];
      const baseWhereParams = [companyCode, companyCode];

      // Tab Badge Counts
      let counts = {
        total: 0,
        siap_kirim: 0,
        belum_diproses: 0,
        diproses: 0,
        dikirim: 0,
        selesai: 0,
        tiktok: 0,
        shopee: 0
      };

      try {
        const [[countsRow]] = await pool.query(`
          SELECT 
            COUNT(*) as total_semua,
            SUM(CASE WHEN UPPER(status_pesanan) IN ('READY_TO_SHIP', 'TO_SHIP', 'PROCESSED', 'SIAP DIKIRIM', 'PERLU DIPROSES', 'AWAITING_SHIPMENT', 'AWAITING_COLLECTION') THEN 1 ELSE 0 END) as total_siap_kirim,
            SUM(CASE WHEN UPPER(status_pesanan) IN ('READY_TO_SHIP', 'TO_SHIP', 'PROCESSED', 'SIAP DIKIRIM', 'PERLU DIPROSES', 'AWAITING_SHIPMENT', 'AWAITING_COLLECTION') AND ((no_resi IS NOT NULL AND TRIM(no_resi) != '' AND LOWER(no_resi) != 'belum ada resi') OR UPPER(status_pesanan) IN ('PROCESSED', 'AWAITING_COLLECTION')) THEN 1 ELSE 0 END) as total_diproses,
            SUM(CASE WHEN UPPER(status_pesanan) IN ('READY_TO_SHIP', 'TO_SHIP', 'PROCESSED', 'SIAP DIKIRIM', 'PERLU DIPROSES', 'AWAITING_SHIPMENT', 'AWAITING_COLLECTION') AND (no_resi IS NULL OR TRIM(no_resi) = '' OR LOWER(no_resi) = 'belum ada resi') AND UPPER(status_pesanan) NOT IN ('PROCESSED', 'AWAITING_COLLECTION') THEN 1 ELSE 0 END) as total_belum_diproses,
            SUM(CASE WHEN UPPER(status_pesanan) IN ('TO_CONFIRM_RECEIVE', 'SHIPPED', 'DIKIRIM', 'IN_TRANSIT', 'DELIVERED') THEN 1 ELSE 0 END) as total_dikirim,
            SUM(CASE WHEN UPPER(status_pesanan) IN ('COMPLETED', 'FINISHED', 'SELESAI', 'SETTLED') THEN 1 ELSE 0 END) as total_selesai,
            SUM(CASE WHEN saluran = 'tiktok' THEN 1 ELSE 0 END) as total_tiktok,
            SUM(CASE WHEN saluran = 'shopee' THEN 1 ELSE 0 END) as total_shopee
          FROM pesanan_marketplace
          WHERE ${baseWhereClauses.join(' AND ')}
        `, baseWhereParams);

        if (countsRow) {
          counts = {
            total: Number(countsRow.total_semua || 0),
            siap_kirim: Number(countsRow.total_siap_kirim || 0),
            belum_diproses: Number(countsRow.total_belum_diproses || 0),
            diproses: Number(countsRow.total_diproses || 0),
            dikirim: Number(countsRow.total_dikirim || 0),
            selesai: Number(countsRow.total_selesai || 0),
            tiktok: Number(countsRow.total_tiktok || 0),
            shopee: Number(countsRow.total_shopee || 0)
          };
        }
      } catch (eCounts) {
        console.warn('[Orders Counts Query Error]:', eCounts.message);
      }

      // Query Filter Berjalan
      const whereClauses = [...baseWhereClauses];
      const whereParams = [...baseWhereParams];

      if (tab === 'siap_kirim') {
        whereClauses.push("UPPER(status_pesanan) IN ('READY_TO_SHIP', 'TO_SHIP', 'PROCESSED', 'SIAP DIKIRIM', 'PERLU DIPROSES', 'AWAITING_SHIPMENT', 'AWAITING_COLLECTION')");
        if (subTab === 'belum_diproses') {
          whereClauses.push("(no_resi IS NULL OR TRIM(no_resi) = '' OR LOWER(no_resi) = 'belum ada resi') AND UPPER(status_pesanan) NOT IN ('PROCESSED', 'AWAITING_COLLECTION')");
        } else if (subTab === 'diproses') {
          whereClauses.push("((no_resi IS NOT NULL AND TRIM(no_resi) != '' AND LOWER(no_resi) != 'belum ada resi') OR UPPER(status_pesanan) IN ('PROCESSED', 'AWAITING_COLLECTION'))");
        }
      } else if (tab === 'dikirim') {
        whereClauses.push("UPPER(status_pesanan) IN ('TO_CONFIRM_RECEIVE', 'SHIPPED', 'DIKIRIM', 'IN_TRANSIT', 'DELIVERED')");
      } else if (tab === 'selesai') {
        whereClauses.push("UPPER(status_pesanan) IN ('COMPLETED', 'FINISHED', 'SELESAI', 'SETTLED')");
      } else if (tab === 'tiktok') {
        whereClauses.push("saluran = 'tiktok'");
      } else if (tab === 'shopee') {
        whereClauses.push("saluran = 'shopee'");
      }

      if (channel && channel !== 'Semua') {
        whereClauses.push("saluran = ?");
        whereParams.push(channel);
      }

      if (statusParam && statusParam !== 'Semua') {
        const target = statusParam.toUpperCase();
        if (target === 'SIAP DIKIRIM') {
          whereClauses.push("UPPER(status_pesanan) IN ('READY_TO_SHIP', 'TO_SHIP', 'PROCESSED', 'SIAP DIKIRIM', 'PERLU DIPROSES', 'AWAITING_SHIPMENT', 'AWAITING_COLLECTION')");
        } else if (target === 'DALAM PENGIRIMAN') {
          whereClauses.push("UPPER(status_pesanan) IN ('TO_CONFIRM_RECEIVE', 'SHIPPED', 'DIKIRIM', 'IN_TRANSIT')");
        } else if (target === 'SELESAI') {
          whereClauses.push("UPPER(status_pesanan) IN ('COMPLETED', 'FINISHED', 'SELESAI', 'DELIVERED')");
        } else if (target === 'DIBATALKAN') {
          whereClauses.push("UPPER(status_pesanan) IN ('CANCELLED', 'BATAL', 'IN_CANCEL', 'DIBATALKAN')");
        }
      }

      if (search) {
        whereClauses.push("(no_pesanan LIKE ? OR nama_pembeli LIKE ? OR nama_toko LIKE ? OR no_resi LIKE ? OR rincian_item LIKE ?)");
        const q = `%${search}%`;
        whereParams.push(q, q, q, q, q);
      }

      const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

      // Count filtered total
      let totalFiltered = counts.total;
      if (whereClauses.length > 1) {
        const [[filterCountRow]] = await pool.query(`SELECT COUNT(*) as total FROM pesanan_marketplace ${whereSql}`, whereParams);
        totalFiltered = Number(filterCountRow?.total || 0);
      }

      // Order By
      let orderBySql = 'ORDER BY COALESCE(waktu_pesanan, ditarik_pada) DESC, id DESC';
      if (sort === 'terlama') {
        orderBySql = 'ORDER BY COALESCE(waktu_pesanan, ditarik_pada) ASC, id ASC';
      } else if (sort === 'batas_kirim_asc') {
        orderBySql = 'ORDER BY batas_kirim ASC, id ASC';
      } else if (sort === 'batas_kirim_desc') {
        orderBySql = 'ORDER BY batas_kirim DESC, id DESC';
      }

      let querySql = `
        SELECT 
          id, kode_perusahaan as company_code, no_pesanan, saluran as channel,
          nama_toko as shopName, nama_pembeli as customerName, total_harga as totalPrice,
          status_pesanan as status, no_spk, rincian_item, kurir, no_resi,
          COALESCE(status_cetak, 'Belum Print') as status_cetak,
          COALESCE(status_verifikasi, 'Verified') as status_verifikasi,
          COALESCE(status_kemas, 'belum_dikemas') as status_kemas,
          DATE_FORMAT(waktu_kemas, '%d/%m/%Y %H:%i') as waktu_kemas,
          COALESCE(dikemas_oleh, '') as dikemas_oleh,
          COALESCE(catatan_kemas, '') as catatan_kemas,
          COALESCE(alamat, '') as alamat,
          COALESCE(no_telepon, '') as telepon,
          COALESCE(metode_bayar, 'Cash on Delivery') as metode_bayar,
          COALESCE(ongkir, 30000) as ongkir,
          COALESCE(marketplace_fee, 0) as marketplace_fee,
          COALESCE(fee_platform, 0) as fee_platform,
          COALESCE(fee_free_shipping, 0) as fee_free_shipping,
          COALESCE(fee_service, 0) as fee_service,
          COALESCE(net_amount, total_harga) as net_amount,
          DATE_FORMAT(COALESCE(waktu_pesanan, ditarik_pada), '%d/%m/%Y %H:%i') as orderTime,
          DATE_FORMAT(COALESCE(batas_kirim, DATE_ADD(COALESCE(waktu_pesanan, ditarik_pada), INTERVAL 1 DAY)), '%d/%m/%Y 23:59') as batasKirim,
          DATE_FORMAT(ditarik_pada, '%d/%m/%Y, %H:%i') as syncedAt,
          COALESCE(waktu_pesanan, ditarik_pada) as rawOrderTime
        FROM pesanan_marketplace
        ${whereSql}
        ${orderBySql}
      `;

      const queryParams = [...whereParams];
      if (isPaginated) {
        querySql += ' LIMIT ? OFFSET ?';
        queryParams.push(limit, offset);
      }

      const [rows] = await pool.query(querySql, queryParams);

      let masterRows = [];
      try {
        const [mRows] = await pool.query('SELECT kode_sku, nama_produk, harga_modal as hpp FROM produk_master');
        masterRows = mRows;
      } catch (errM) {
        try {
          const [mRows] = await pool.query('SELECT kode_sku, nama_produk, harga_pokok as hpp FROM produk_master');
          masterRows = mRows;
        } catch (e2) {
          masterRows = [];
        }
      }

      const hppMap = new Map();
      masterRows.forEach(m => {
        if (m.kode_sku) {
          hppMap.set(String(m.kode_sku).trim().toLowerCase(), Number(m.hpp) || 0);
        }
        if (m.nama_produk) {
          hppMap.set(String(m.nama_produk).trim().toLowerCase(), Number(m.hpp) || 0);
        }
      });

      const laravelIdMap = new Map();
      try {
        const orderMarketplaceIds = rows.map(r => r.no_pesanan).filter(Boolean);
        if (orderMarketplaceIds.length > 0) {
          const [lRows] = await laravelPool.query(
            'SELECT id, order_marketplace_id FROM orders WHERE order_marketplace_id IN (?)',
            [orderMarketplaceIds]
          );
          (lRows || []).forEach(lr => {
            if (lr.order_marketplace_id) {
              laravelIdMap.set(String(lr.order_marketplace_id).trim(), lr.id);
            }
          });
        }
      } catch (errL) {
        try {
          const orderMarketplaceIds = rows.map(r => r.no_pesanan).filter(Boolean);
          if (orderMarketplaceIds.length > 0) {
            const [lRows] = await pool.query(
              'SELECT id, order_marketplace_id FROM orders WHERE order_marketplace_id IN (?)',
              [orderMarketplaceIds]
            );
            (lRows || []).forEach(lr => {
              if (lr.order_marketplace_id) {
                laravelIdMap.set(String(lr.order_marketplace_id).trim(), lr.id);
              }
            });
          }
        } catch (e2) {}
      }

      const formatted = rows.map(r => {
        let items = [];
        try {
          if (r.rincian_item) {
            items = typeof r.rincian_item === 'string' ? JSON.parse(r.rincian_item) : r.rincian_item;
          }
        } catch (e) {
          items = [];
        }

        const enrichedItems = (Array.isArray(items) ? items : []).map(it => {
          const finalSku = String(it.sku || it.kode_sku || it.item_sku || it.model_sku || it.seller_sku || it.sku_marketplace || it.varian || '').trim();
          const itemSku = finalSku.toLowerCase();
          const itemName = String(it.nama_produk || '').trim().toLowerCase();
          const cleanSku = itemSku.replace(/^rsg-/, '');
          
          let hpp = Number(it.hpp || it.cost_price || 0);
          if (hpp <= 0) {
            hpp = hppMap.get(itemSku) || hppMap.get(cleanSku) || hppMap.get(itemName) || 0;
          }

          const qty = Number(it.qty || it.quantity || 1);
          const qtyDikemas = Number(it.qty_dikemas !== undefined ? it.qty_dikemas : (r.status_kemas === 'sudah_dikemas' ? qty : 0));
          const price = Number(it.harga || it.price || 0);
          const subtotal = Number(it.subtotal || (price * qty));
          const hppSubtotal = Number(it.hpp_subtotal || (hpp * qty));

          return {
            ...it,
            sku: finalSku || it.sku || '-',
            qty,
            qty_dikemas: qtyDikemas,
            hpp,
            cost_price: hpp,
            hpp_subtotal: hppSubtotal,
            subtotal
          };
        });

        const subtotalPesanan = enrichedItems.reduce((acc, it) => acc + (Number(it.subtotal) || 0), 0) || Number(r.totalPrice || 0);
        const hppTotal = enrichedItems.reduce((acc, it) => acc + (Number(it.hpp_subtotal) || 0), 0);
        const rawFee = Math.abs(Number(r.marketplace_fee || 0));
        const rawNet = Number(r.net_amount || 0);
        const netAmount = (rawNet > 0 && rawNet <= subtotalPesanan)
          ? rawNet
          : Math.max(0, subtotalPesanan - rawFee);
        const netProfit = netAmount - hppTotal;
        const profitMargin = netAmount > 0 ? ((netProfit / netAmount) * 100).toFixed(2) : '0';

        return {
          ...r,
          laravel_order_id: laravelIdMap.get(String(r.no_pesanan).trim()) || (typeof r.id === 'number' ? r.id : null),
          totalPrice: subtotalPesanan,
          hpp_total: hppTotal,
          net_profit: netProfit,
          profit_margin: profitMargin,
          items: enrichedItems
        };
      });

      sendJson(res, 200, {
        status: 'success',
        data: formatted,
        pagination: {
          total: totalFiltered,
          page: isPaginated ? page : 1,
          limit: isPaginated ? limit : formatted.length,
          total_pages: isPaginated ? Math.ceil(totalFiltered / limit) : 1
        },
        counts
      });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 2. Simpan / Update Pesanan Manual ke MySQL
  if (pathname === '/api/marketplace/orders' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const orders = Array.isArray(body) ? body : [body];
      for (const ord of orders) {
        const itemsJson = JSON.stringify(ord.items || []);
        await pool.query(`
          INSERT INTO pesanan_marketplace (
            id, kode_perusahaan, no_pesanan, saluran, 
            nama_toko, nama_pembeli, total_harga, status_pesanan, no_spk,
            rincian_item, kurir, no_resi, waktu_pesanan, ditarik_pada
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON DUPLICATE KEY UPDATE
            nama_pembeli = VALUES(nama_pembeli),
            total_harga = VALUES(total_harga),
            status_pesanan = VALUES(status_pesanan),
            rincian_item = VALUES(rincian_item),
            kurir = VALUES(kurir),
            no_resi = VALUES(no_resi),
            no_spk = COALESCE(VALUES(no_spk), no_spk)
        `, [
          ord.id || `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ord.kode_perusahaan || ord.company_code || 'RSG',
          ord.no_pesanan || ord.order_sn || `ORD-${Date.now()}`,
          ord.saluran || ord.channel || 'shopee',
          ord.nama_toko || ord.shopName || '',
          ord.nama_pembeli || ord.customerName || 'Pembeli Marketplace',
          ord.total_harga || ord.totalPrice || 0,
          ord.status_pesanan || ord.status || 'Perlu Diproses',
          ord.no_spk || null,
          itemsJson,
          ord.kurir || 'Standar',
          ord.no_resi || '',
          ord.waktu_pesanan ? new Date(ord.waktu_pesanan) : new Date()
        ]);
      }
      sendJson(res, 200, { 
        status: 'success', 
        message: 'Pesanan berhasil disimpan ke database MySQL', 
        count: orders.length 
      });
      return true;
    } catch (err) {
      console.error('[Save Orders Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 3. Update Status & SPK Pesanan Marketplace
  if (pathname === '/api/marketplace/orders/update-spk' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { ids, no_spk, status_pesanan } = body;
      if (!Array.isArray(ids) || ids.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Parameter ids diperlukan' });
        return true;
      }

      const sets = [];
      const values = [];
      if (no_spk !== undefined) {
        sets.push('no_spk = ?');
        values.push(no_spk);
      }
      if (status_pesanan !== undefined) {
        sets.push('status_pesanan = ?');
        values.push(status_pesanan);
      }

      if (sets.length === 0) {
        sendJson(res, 400, { status: 'error', message: 'Tidak ada data diperbarui' });
        return true;
      }

      await pool.query(`UPDATE pesanan_marketplace SET ${sets.join(', ')} WHERE id IN (?)`, [...values, ids]);
      sendJson(res, 200, { status: 'success', updated: ids.length });
      return true;
    } catch (err) {
      console.error('[Update SPK Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 3b. Scan Kemasan - Lookup Pesanan Marketplace by Barcode (No Pesanan / No Resi / No SPK / ID)
  if (pathname === '/api/marketplace/orders/scan-lookup' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const queryStr = String(body.keyword || body.query || '').trim();
      if (!queryStr) {
        sendJson(res, 400, { status: 'error', message: 'Barcode / Nomor Pesanan tidak boleh kosong' });
        return true;
      }

      // Query pesanan_marketplace exact match
      let [rows] = await pool.query(`
        SELECT 
          id, kode_perusahaan as company_code, no_pesanan, saluran as channel,
          nama_toko as shopName, nama_pembeli as customerName, total_harga as totalPrice,
          status_pesanan as status, no_spk, rincian_item, kurir, no_resi,
          COALESCE(status_cetak, 'Belum Print') as status_cetak,
          COALESCE(status_verifikasi, 'Verified') as status_verifikasi,
          COALESCE(status_kemas, 'belum_dikemas') as status_kemas,
          DATE_FORMAT(waktu_kemas, '%d/%m/%Y %H:%i') as waktu_kemas,
          COALESCE(dikemas_oleh, '') as dikemas_oleh,
          COALESCE(catatan_kemas, '') as catatan_kemas,
          COALESCE(alamat, '') as alamat,
          COALESCE(no_telepon, '') as telepon,
          COALESCE(metode_bayar, 'Cash on Delivery') as metode_bayar,
          DATE_FORMAT(COALESCE(waktu_pesanan, ditarik_pada), '%d/%m/%Y %H:%i') as orderTime
        FROM pesanan_marketplace
        WHERE no_pesanan = ? OR no_resi = ? OR no_spk = ? OR id = ?
        LIMIT 1
      `, [queryStr, queryStr, queryStr, queryStr]);

      if (!rows || rows.length === 0) {
        // Fallback: search with wildcards
        [rows] = await pool.query(`
          SELECT 
            id, kode_perusahaan as company_code, no_pesanan, saluran as channel,
            nama_toko as shopName, nama_pembeli as customerName, total_harga as totalPrice,
            status_pesanan as status, no_spk, rincian_item, kurir, no_resi,
            COALESCE(status_cetak, 'Belum Print') as status_cetak,
            COALESCE(status_verifikasi, 'Verified') as status_verifikasi,
            COALESCE(status_kemas, 'belum_dikemas') as status_kemas,
            DATE_FORMAT(waktu_kemas, '%d/%m/%Y %H:%i') as waktu_kemas,
            COALESCE(dikemas_oleh, '') as dikemas_oleh,
            COALESCE(catatan_kemas, '') as catatan_kemas,
            COALESCE(alamat, '') as alamat,
            COALESCE(no_telepon, '') as telepon,
            COALESCE(metode_bayar, 'Cash on Delivery') as metode_bayar,
            DATE_FORMAT(COALESCE(waktu_pesanan, ditarik_pada), '%d/%m/%Y %H:%i') as orderTime
          FROM pesanan_marketplace
          WHERE no_pesanan LIKE ? OR no_resi LIKE ? OR no_spk LIKE ?
          ORDER BY id DESC
          LIMIT 1
        `, [`%${queryStr}%`, `%${queryStr}%`, `%${queryStr}%`]);
      }

      if (!rows || rows.length === 0) {
        sendJson(res, 404, { 
          status: 'not_found', 
          message: `Pesanan dengan barcode/nomor "${queryStr}" tidak ditemukan di pesanan marketplace.` 
        });
        return true;
      }

      const order = rows[0];
      let items = [];
      try {
        if (order.rincian_item) {
          items = typeof order.rincian_item === 'string' ? JSON.parse(order.rincian_item) : order.rincian_item;
        }
      } catch (e) {
        items = [];
      }

      const parsedItems = (Array.isArray(items) ? items : []).map(it => {
        const finalSku = String(it.sku || it.kode_sku || it.item_sku || it.model_sku || it.seller_sku || it.sku_marketplace || it.varian || '').trim();
        const qty = Number(it.qty || it.quantity || 1);
        const qtyDikemas = Number(it.qty_dikemas !== undefined ? it.qty_dikemas : (order.status_kemas === 'sudah_dikemas' ? qty : 0));
        return {
          ...it,
          sku: finalSku || it.sku || '-',
          qty,
          qty_dikemas: qtyDikemas
        };
      });

      sendJson(res, 200, {
        status: 'success',
        data: {
          ...order,
          items: parsedItems
        }
      });
      return true;
    } catch (err) {
      console.error('[Scan Lookup Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 3c. Scan Kemasan - Simpan Verifikasi & Status Kemas
  if (pathname === '/api/marketplace/orders/save-pack' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { id, no_pesanan, items, status_kemas, dikemas_oleh, catatan_kemas, kurir, no_resi, status_pesanan } = body;
      
      const targetId = id || no_pesanan;
      if (!targetId) {
        sendJson(res, 400, { status: 'error', message: 'ID atau No Pesanan wajib diisi' });
        return true;
      }

      const itemsJson = JSON.stringify(Array.isArray(items) ? items : []);
      const finalStatusKemas = status_kemas || 'sudah_dikemas';
      const sets = [
        'rincian_item = ?',
        'status_kemas = ?',
        'waktu_kemas = CURRENT_TIMESTAMP',
        'dikemas_oleh = ?',
        'catatan_kemas = ?'
      ];
      const params = [itemsJson, finalStatusKemas, dikemas_oleh || 'Staff Packing', catatan_kemas || ''];

      if (kurir) {
        sets.push('kurir = ?');
        params.push(kurir);
      }
      if (no_resi) {
        sets.push('no_resi = ?');
        params.push(no_resi);
      }
      if (status_pesanan) {
        sets.push('status_pesanan = ?');
        params.push(status_pesanan);
      } else if (finalStatusKemas === 'sudah_dikemas') {
        // Otomatis ubah status pesanan menjadi 'Siap Kirim' jika sebelumnya 'Perlu Diproses'
        sets.push("status_pesanan = CASE WHEN status_pesanan = 'Perlu Diproses' THEN 'Siap Kirim' ELSE status_pesanan END");
      }

      params.push(targetId, targetId);
      await pool.query(
        `UPDATE pesanan_marketplace SET ${sets.join(', ')} WHERE id = ? OR no_pesanan = ?`,
        params
      );

      // Potong stok real-time sesuai sumber QR Code yang discan (Gudang Utama vs Titipan Konsinyasi)
      if (finalStatusKemas === 'sudah_dikemas' && Array.isArray(items)) {
        for (const it of items) {
          const sku = it.sku || it.kode_sku || it.sku_marketplace || it.seller_sku;
          const qty = Number(it.qty_dikemas !== undefined ? it.qty_dikemas : (it.qty || 1));
          const source = it.asal_stok === 'titipan' ? 'titipan' : 'gudang';
          if (sku && qty > 0) {
            try {
              await deductWarehouseStock(pool, {
                sku,
                qty,
                source,
                noRef: no_pesanan || targetId,
                keterangan: `Fulfillment Pesanan Marketplace ${no_pesanan || targetId} (${source === 'titipan' ? 'QR Code Titipan' : 'QR Code Gudang'})`,
                petugas: dikemas_oleh || 'Staff Packing'
              });
            } catch (errDeduct) {
              console.warn(`[Stock Deduct Warning on ${sku}]:`, errDeduct.message);
            }
          }
        }
      }

      sendJson(res, 200, {
        status: 'success',
        message: 'Status kemasan & verifikasi packing berhasil disimpan!',
        data: {
          id: targetId,
          status_kemas: finalStatusKemas,
          dikemas_oleh: dikemas_oleh || 'Staff Packing'
        }
      });
      return true;
    } catch (err) {
      console.error('[Save Pack Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 4. Hapus Pesanan Masuk by ID
  const orderIdMatch = pathname.match(/^\/api\/marketplace\/orders\/([^/]+)$/);
  if (orderIdMatch && req.method === 'DELETE') {
    try {
      await pool.query('DELETE FROM pesanan_marketplace WHERE id = ?', [orderIdMatch[1]]);
      sendJson(res, 200, { status: 'success' });
      return true;
    } catch (err) {
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 5. Cetak Resi Satuan (Print Label PDF)
  if (pathname === '/api/marketplace/orders/print-label' && req.method === 'GET') {
    const orderSn = urlObj.searchParams.get('order_sn');
    let channel = (urlObj.searchParams.get('channel') || '').toLowerCase();

    if (!orderSn) {
      sendJson(res, 400, { status: 'error', message: 'Parameter order_sn wajib diisi' });
      return true;
    }

    try {
      let laravelId = null;
      try {
        const [lRows] = await laravelPool.query('SELECT id FROM orders WHERE order_marketplace_id = ? OR id = ? LIMIT 1', [orderSn, orderSn]);
        if (lRows && lRows.length > 0) laravelId = lRows[0].id;
      } catch (e) {
        try {
          const [lRows] = await pool.query('SELECT id FROM orders WHERE order_marketplace_id = ? OR id = ? LIMIT 1', [orderSn, orderSn]);
          if (lRows && lRows.length > 0) laravelId = lRows[0].id;
        } catch (e2) {}
      }

      if (laravelId) {
        res.writeHead(302, { Location: `https://erp.aspartech.com/orders/${laravelId}/print` });
        res.end();
        return true;
      }

      let [orderRows] = await pool.query('SELECT * FROM pesanan_marketplace WHERE no_pesanan = ? OR id = ? LIMIT 1', [orderSn, orderSn]);
      const order = orderRows[0];
      if (order && !channel) {
        channel = (order.saluran || 'shopee').toLowerCase();
      }
      if (!channel) channel = 'shopee';

      const shopName = order?.nama_toko || '';

      let [stores] = await pool.query('SELECT * FROM toko_marketplace WHERE saluran = ? AND (status_koneksi LIKE "%Aktif%" OR status_koneksi LIKE "%Terhubung%")', [channel]);
      if (stores.length === 0) {
        [stores] = await pool.query('SELECT * FROM toko_marketplace WHERE saluran = ?', [channel]);
      }

      let store = stores.find(s => s.nama_toko === shopName) || stores[0];
      if (!store) {
        if (channel === 'shopee') {
          store = {
            id_toko: '1030191310',
            nama_toko: 'Koperasi Sahabat Anak Bangsa',
            token_akses: process.env.SHOPEE_ACCESS_TOKEN || '',
            token_refresh: process.env.SHOPEE_REFRESH_TOKEN || ''
          };
        } else {
          throw new Error(`Kredensial toko untuk saluran ${channel} tidak ditemukan di database.`);
        }
      }

      let pdfBuffer = null;

      if (channel === 'shopee') {
        try {
          pdfBuffer = await shopeeService.getShippingDocument(store.id_toko, store.token_akses, orderSn);
        } catch (shopeeErr) {
          const errStr = shopeeErr.message.toLowerCase();
          if (errStr.includes('token') || errStr.includes('auth') || errStr.includes('expired')) {
            console.log('[Shopee Label]: Token kadaluarsa, me-refresh token...');
            if (store.token_refresh) {
              const ref = await shopeeService.refreshAccessToken(store.token_refresh, store.id_toko, false);
              if (ref && ref.access_token) {
                await pool.query('UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id_toko = ?', [
                  ref.access_token,
                  ref.refresh_token || store.token_refresh,
                  store.id_toko
                ]);
                pdfBuffer = await shopeeService.getShippingDocument(store.id_toko, ref.access_token, orderSn);
              } else {
                throw shopeeErr;
              }
            } else {
              throw shopeeErr;
            }
          } else {
            throw shopeeErr;
          }
        }
      } else if (channel === 'tiktok') {
        pdfBuffer = await tiktokService.getShippingDocument(orderSn, store.token_akses, store.cipher_toko || '');
      }

      if (pdfBuffer && Buffer.isBuffer(pdfBuffer)) {
        pool.query('UPDATE pesanan_marketplace SET status_cetak = "Sudah Print" WHERE no_pesanan = ? OR id = ?', [orderSn, orderSn]).catch(() => {});

        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="resi-${orderSn}.pdf"`,
          'Content-Length': pdfBuffer.length
        });
        res.end(pdfBuffer);
        return true;
      }

      throw new Error('Gagal mendapatkan dokumen PDF resi dari marketplace');
    } catch (err) {
      console.error('[Cetak Resi PDF Error]:', err.message);
      sendJson(res, 502, {
        status: 'error',
        message: `Gagal cetak resi marketplace: ${err.message}`
      });
      return true;
    }
  }

  // 6. Cetak Resi Masal (Batch Print Labels PDF Gabungan)
  if (pathname === '/api/marketplace/orders/batch-print-label' && req.method === 'GET') {
    const orderSnsRaw = urlObj.searchParams.get('order_sns') || '';
    const orderSns = orderSnsRaw.split(',').map(s => s.trim()).filter(Boolean);

    if (orderSns.length === 0) {
      sendJson(res, 400, { status: 'error', message: 'Parameter order_sns wajib diisi (pisahkan dengan koma)' });
      return true;
    }

    try {
      const placeholders = orderSns.map(() => '?').join(',');
      const [orderRows] = await pool.query(
        `SELECT * FROM pesanan_marketplace WHERE no_pesanan IN (${placeholders}) OR id IN (${placeholders})`,
        [...orderSns, ...orderSns]
      );

      const [allStores] = await pool.query('SELECT * FROM toko_marketplace');

      const shopeeOrders = [];
      const tiktokOrders = [];

      for (const sn of orderSns) {
        const found = orderRows.find(o => String(o.no_pesanan) === String(sn) || String(o.id) === String(sn));
        const channel = (found?.saluran || (sn.length > 15 && /^\d+$/.test(sn) ? 'tiktok' : 'shopee')).toLowerCase();
        if (channel === 'tiktok') {
          tiktokOrders.push({ sn, order: found });
        } else {
          shopeeOrders.push({ sn, order: found });
        }
      }

      const collectedPdfBuffers = [];

      // A. Unduh PDF Shopee
      if (shopeeOrders.length > 0) {
        let shopeeStore = allStores.find(s => s.saluran === 'shopee' && (s.status_koneksi?.includes('Aktif') || s.status_koneksi?.includes('Terhubung')));
        if (!shopeeStore) shopeeStore = allStores.find(s => s.saluran === 'shopee');
        if (!shopeeStore) {
          shopeeStore = {
            id_toko: '1030191310',
            nama_toko: 'Koperasi Sahabat Anak Bangsa',
            token_akses: process.env.SHOPEE_ACCESS_TOKEN || '',
            token_refresh: process.env.SHOPEE_REFRESH_TOKEN || ''
          };
        }

        let currentToken = shopeeStore.token_akses;

        for (const sOrd of shopeeOrders) {
          try {
            const singlePdf = await shopeeService.getShippingDocument(shopeeStore.id_toko, currentToken, sOrd.sn);
            if (singlePdf && Buffer.isBuffer(singlePdf)) {
              collectedPdfBuffers.push(singlePdf);
            }
          } catch (firstErr) {
            const errStr = firstErr.message.toLowerCase();
            if ((errStr.includes('token') || errStr.includes('auth') || errStr.includes('expired')) && shopeeStore.token_refresh) {
              console.log('[Shopee Batch Label]: Token kadaluarsa saat fetch order', sOrd.sn, 'me-refresh token...');
              try {
                const ref = await shopeeService.refreshAccessToken(shopeeStore.token_refresh, shopeeStore.id_toko, false);
                if (ref && ref.access_token) {
                  currentToken = ref.access_token;
                  shopeeStore.token_akses = currentToken;
                  await pool.query('UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id_toko = ?', [
                    ref.access_token,
                    ref.refresh_token || shopeeStore.token_refresh,
                    shopeeStore.id_toko
                  ]);
                  const retryPdf = await shopeeService.getShippingDocument(shopeeStore.id_toko, currentToken, sOrd.sn);
                  if (retryPdf && Buffer.isBuffer(retryPdf)) {
                    collectedPdfBuffers.push(retryPdf);
                  }
                }
              } catch (refErr) {
                console.warn('[Shopee Batch Refresh Token Error]:', refErr.message);
              }
            } else {
              console.warn(`[Shopee Label] Order ${sOrd.sn} dilewati:`, firstErr.message);
            }
          }
        }
      }

      // B. Unduh PDF TikTok
      if (tiktokOrders.length > 0) {
        let tiktokStore = allStores.find(s => s.saluran === 'tiktok' && (s.status_koneksi?.includes('Aktif') || s.status_koneksi?.includes('Terhubung')));
        if (!tiktokStore) tiktokStore = allStores.find(s => s.saluran === 'tiktok');
        if (tiktokStore) {
          for (const tOrd of tiktokOrders) {
            try {
              const singlePdf = await tiktokService.getShippingDocument(tOrd.sn, tiktokStore.token_akses, tiktokStore.cipher_toko || '');
              if (singlePdf && Buffer.isBuffer(singlePdf)) {
                collectedPdfBuffers.push(singlePdf);
              }
            } catch (errTik) {
              console.warn(`[TikTok Label] Gagal fetch ${tOrd.sn}:`, errTik.message);
            }
          }
        }
      }

      if (collectedPdfBuffers.length === 0) {
        throw new Error('Tidak ada file PDF resi resmi yang berhasil diunduh dari marketplace untuk pesanan-pesanan yang dipilih.');
      }

      if (collectedPdfBuffers.length === 1) {
        const finalPdf = collectedPdfBuffers[0];
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="resi-masal-${Date.now()}.pdf"`,
          'Content-Length': finalPdf.length
        });
        res.end(finalPdf);
        return true;
      }

      // C. Gabungkan PDF dengan PDF-Lib
      const mergedPdfDoc = await PDFDocument.create();
      for (const pdfBuf of collectedPdfBuffers) {
        try {
          const donorDoc = await PDFDocument.load(pdfBuf, { ignoreEncryption: true });
          const copiedPages = await mergedPdfDoc.copyPages(donorDoc, donorDoc.getPageIndices());
          copiedPages.forEach((page) => mergedPdfDoc.addPage(page));
        } catch (mergeOneErr) {
          console.warn('[PDF-Lib Merge Page Warning]:', mergeOneErr.message);
        }
      }

      const mergedPdfBytes = await mergedPdfDoc.save();
      const mergedBuffer = Buffer.from(mergedPdfBytes);

      const updatePlaceholders = orderSns.map(() => '?').join(',');
      pool.query(`UPDATE pesanan_marketplace SET status_cetak = 'Sudah Print' WHERE no_pesanan IN (${updatePlaceholders}) OR id IN (${updatePlaceholders})`, [...orderSns, ...orderSns]).catch(() => {});

      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="resi-masal-${Date.now()}.pdf"`,
        'Content-Length': mergedBuffer.length
      });
      res.end(mergedBuffer);
      return true;

    } catch (err) {
      console.error('[Cetak Resi Masal Error]:', err.message);
      sendJson(res, 502, {
        status: 'error',
        message: `Gagal cetak resi masal marketplace: ${err.message}`
      });
      return true;
    }
  }

  // 7. Shopee Orders Sync API
  if (pathname === '/api/marketplace/shopee/orders' && req.method === 'GET') {
    let shopId = urlObj.searchParams.get('shop_id') || '1030191310';
    let accessToken = urlObj.searchParams.get('access_token');

    try {
      let refreshToken = null;
      let shopName = 'Koperasi Sahabat Anak Bangsa';
      const [storeRows] = await pool.query(
        'SELECT id_toko, nama_toko, token_akses, token_refresh FROM toko_marketplace WHERE id_toko = ? OR id = ? LIMIT 1',
        [shopId, shopId]
      );
      if (storeRows.length > 0) {
        shopId = storeRows[0].id_toko || shopId;
        accessToken = storeRows[0].token_akses || accessToken;
        refreshToken = storeRows[0].token_refresh;
        shopName = storeRows[0].nama_toko || shopName;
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

      console.log(`[Shopee] Syncing orders for shopId: ${shopId}...`);
      let orders = [];

      try {
        orders = await shopeeService.syncOrders(shopId, accessToken, shopName);
      } catch (syncErr) {
        console.log(`[Shopee Order Sync Warning]: ${syncErr.message}. Mencoba auto-refresh token...`);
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
            orders = await shopeeService.syncOrders(shopId, accessToken, shopName);
          } else {
            throw syncErr;
          }
        } else {
          throw syncErr;
        }
      }

      for (const ord of orders) {
        const itemsJson = JSON.stringify(ord.items || []);
        await pool.query(`
          INSERT INTO pesanan_marketplace (
            id, kode_perusahaan, no_pesanan, saluran, 
            nama_toko, nama_pembeli, total_harga, status_pesanan, no_spk,
            rincian_item, kurir, no_resi, waktu_pesanan, batas_kirim,
            ongkir, marketplace_fee, fee_platform, fee_free_shipping, fee_service, net_amount,
            ditarik_pada
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON DUPLICATE KEY UPDATE
            nama_pembeli = VALUES(nama_pembeli),
            total_harga = VALUES(total_harga),
            status_pesanan = VALUES(status_pesanan),
            rincian_item = VALUES(rincian_item),
            kurir = VALUES(kurir),
            no_resi = VALUES(no_resi),
            waktu_pesanan = VALUES(waktu_pesanan),
            batas_kirim = VALUES(batas_kirim),
            ongkir = VALUES(ongkir),
            marketplace_fee = VALUES(marketplace_fee),
            fee_platform = VALUES(fee_platform),
            fee_free_shipping = VALUES(fee_free_shipping),
            fee_service = VALUES(fee_service),
            net_amount = VALUES(net_amount),
            no_spk = COALESCE(VALUES(no_spk), no_spk)
        `, [
          ord.id,
          'RSG',
          ord.no_pesanan,
          'shopee',
          ord.nama_toko || shopName,
          ord.nama_pembeli,
          ord.total_harga || 0,
          ord.status_pesanan || 'Perlu Diproses',
          ord.no_spk || null,
          itemsJson,
          ord.kurir || 'SPX Express',
          ord.no_resi || '',
          ord.waktu_pesanan ? new Date(ord.waktu_pesanan) : new Date(),
          ord.batas_kirim ? new Date(ord.batas_kirim) : null,
          ord.ongkir || 0,
          ord.marketplace_fee || 0,
          ord.fee_platform || 0,
          ord.fee_free_shipping || 0,
          ord.fee_service || 0,
          ord.net_amount || ord.total_harga || 0
        ]);
      }

      sendJson(res, 200, {
        status: 'success',
        count: orders.length,
        data: orders
      });
      return true;
    } catch (err) {
      console.error('[Shopee Order Sync Error]:', err.message);
      sendJson(res, 400, {
        status: 'error',
        message: err.message
      });
      return true;
    }
  }

  // 8. TikTok Orders Sync API
  if (pathname === '/api/marketplace/tiktok/orders' && req.method === 'GET') {
    let shopCipher = urlObj.searchParams.get('shop_cipher');
    let accessToken = urlObj.searchParams.get('access_token');
    let shopName = urlObj.searchParams.get('shop_name') || '';

    try {
      let refreshToken = null;
      let storeId = null;

      const [storeRows] = await pool.query(`
        SELECT id, nama_toko, token_akses, token_refresh, cipher_toko, id_toko 
        FROM toko_marketplace 
        WHERE saluran = 'tiktok' 
          AND (
            (? != '' AND (id_toko = ? OR cipher_toko = ? OR id = ?))
            OR (? != '' AND nama_toko = ?)
          )
        LIMIT 1
      `, [shopCipher || '', shopCipher || '', shopCipher || '', shopCipher || '', shopName || '', shopName || '']);

      let matchedStore = storeRows[0];
      if (!matchedStore) {
        const [fallbackStore] = await pool.query("SELECT id, nama_toko, token_akses, token_refresh, cipher_toko, id_toko FROM toko_marketplace WHERE saluran = 'tiktok' LIMIT 1");
        matchedStore = fallbackStore[0];
      }

      if (matchedStore) {
        accessToken = matchedStore.token_akses || accessToken;
        refreshToken = matchedStore.token_refresh;
        shopCipher = matchedStore.cipher_toko || matchedStore.id_toko || shopCipher;
        shopName = matchedStore.nama_toko || shopName || 'TikTok Shop';
        storeId = matchedStore.id;
      }

      const liveTok = await fetchLiveLaravelToken(laravelPool, {
        channel: 'tiktok',
        shopId: matchedStore?.id_toko,
        shopCipher,
        shopName
      });
      if (liveTok?.accessToken) {
        accessToken = liveTok.accessToken;
        shopCipher = liveTok.shopCipher || shopCipher;
        refreshToken = liveTok.refreshToken || refreshToken;
        mirrorTokenToLocal(pool, storeId || matchedStore?.id_toko, 'tiktok', liveTok);
      }

      console.log(`[TikTok] Syncing orders for shop: ${shopName} (Cipher: ${shopCipher})...`);
      let orders = [];

      try {
        orders = await tiktokService.syncOrders(accessToken, shopCipher, shopName);
      } catch (syncErr) {
        const msg = syncErr.message.toLowerCase();
        if ((msg.includes('token') || msg.includes('auth') || msg.includes('105001') || msg.includes('expired')) && refreshToken) {
          console.log(`[TikTok Sync]: Auto-refreshing access token untuk ${shopName}...`);
          const refreshed = await tiktokService.refreshAccessToken(refreshToken);
          if (refreshed?.access_token) {
            accessToken = refreshed.access_token;
            refreshToken = refreshed.refresh_token || refreshToken;
            const rawExp = Number(refreshed.access_token_expire_in || 86400);
            const expDate = rawExp > 1000000000 ? new Date(rawExp * 1000) : new Date(Date.now() + rawExp * 1000);
            const expiresAt = formatMysqlDateTime(expDate);
            if (storeId) {
              await pool.query(
                "UPDATE toko_marketplace SET token_akses = ?, token_refresh = ?, kadaluarsa_pada = ?, status_koneksi = 'Aktif (Terhubung)' WHERE id = ?",
                [accessToken, refreshToken, expiresAt, storeId]
              );
            }
            syncRefreshedTokenToLaravel(laravelPool, liveTok?.laravel_store_id, {
              accessToken,
              refreshToken,
              expiresAt
            });
            orders = await tiktokService.syncOrders(accessToken, shopCipher, shopName);
          } else {
            throw syncErr;
          }
        } else {
          throw syncErr;
        }
      }

      await pool.query("DELETE FROM pesanan_marketplace WHERE saluran = 'tiktok' AND (nama_pembeli LIKE '%Pelanggan TikTok%' OR no_pesanan LIKE 'ORD-TT%' OR no_pesanan LIKE 'ORD-TIKTOK%')").catch(() => {});

      for (const ord of orders) {
        const itemsJson = JSON.stringify(ord.items || []);
        await pool.query(`
          INSERT INTO pesanan_marketplace (
            id, kode_perusahaan, no_pesanan, saluran, 
            nama_toko, nama_pembeli, total_harga, status_pesanan, no_spk,
            rincian_item, kurir, no_resi, waktu_pesanan, batas_kirim,
            ongkir, marketplace_fee, fee_platform, fee_free_shipping, fee_service, net_amount,
            alamat, no_telepon,
            ditarik_pada
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON DUPLICATE KEY UPDATE
            nama_pembeli = VALUES(nama_pembeli),
            total_harga = VALUES(total_harga),
            status_pesanan = VALUES(status_pesanan),
            rincian_item = VALUES(rincian_item),
            kurir = VALUES(kurir),
            no_resi = VALUES(no_resi),
            waktu_pesanan = VALUES(waktu_pesanan),
            batas_kirim = VALUES(batas_kirim),
            ongkir = VALUES(ongkir),
            marketplace_fee = VALUES(marketplace_fee),
            fee_platform = VALUES(fee_platform),
            fee_free_shipping = VALUES(fee_free_shipping),
            fee_service = VALUES(fee_service),
            net_amount = VALUES(net_amount),
            alamat = VALUES(alamat),
            no_telepon = VALUES(no_telepon),
            no_spk = COALESCE(VALUES(no_spk), no_spk)
        `, [
          ord.id,
          'RSG',
          ord.no_pesanan,
          'tiktok',
          ord.nama_toko || shopName,
          ord.nama_pembeli,
          ord.total_harga || 0,
          ord.status_pesanan || 'Perlu Diproses',
          ord.no_spk || null,
          itemsJson,
          ord.kurir || 'J&T Express',
          ord.no_resi || '',
          ord.waktu_pesanan ? new Date(ord.waktu_pesanan) : new Date(),
          ord.batas_kirim ? new Date(ord.batas_kirim) : null,
          ord.ongkir || 0,
          ord.marketplace_fee || 0,
          ord.fee_platform || 0,
          ord.fee_free_shipping || 0,
          ord.fee_service || 0,
          ord.net_amount || ord.total_harga || 0,
          ord.alamat || '',
          ord.telepon || ''
        ]);
      }

      sendJson(res, 200, {
        status: 'success',
        count: orders.length,
        data: orders
      });
      return true;
    } catch (err) {
      console.error('[TikTok Order Sync Error]:', err.message);
      sendJson(res, 400, {
        status: 'error',
        message: err.message
      });
      return true;
    }
  }

  // 9. Sync All Orders Sekaligus (Shopee & TikTok)
  if (pathname === '/api/marketplace/orders/sync-all' && req.method === 'POST') {
    try {
      const [stores] = await pool.query('SELECT * FROM toko_marketplace WHERE status_koneksi LIKE "%Aktif%" OR status_koneksi LIKE "%Terhubung%" OR status_koneksi LIKE "%connected%"');
      let totalSynced = 0;
      const results = [];

      for (const st of stores) {
        try {
          if (st.saluran === 'shopee') {
            const shopeeOrders = await shopeeService.syncOrders(st.id_toko, st.token_akses, st.nama_toko);
            for (const ord of shopeeOrders) {
              const itemsJson = JSON.stringify(ord.items || []);
              await pool.query(`
                INSERT INTO pesanan_marketplace (
                  id, kode_perusahaan, no_pesanan, saluran, 
                  nama_toko, nama_pembeli, total_harga, status_pesanan, no_spk,
                  rincian_item, kurir, no_resi, waktu_pesanan, batas_kirim,
                  ongkir, marketplace_fee, fee_platform, fee_free_shipping, fee_service, net_amount,
                  ditarik_pada
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                  nama_pembeli = VALUES(nama_pembeli),
                  total_harga = VALUES(total_harga),
                  status_pesanan = VALUES(status_pesanan),
                  rincian_item = VALUES(rincian_item),
                  kurir = VALUES(kurir),
                  no_resi = VALUES(no_resi),
                  waktu_pesanan = VALUES(waktu_pesanan),
                  batas_kirim = VALUES(batas_kirim),
                  ongkir = VALUES(ongkir),
                  marketplace_fee = VALUES(marketplace_fee),
                  fee_platform = VALUES(fee_platform),
                  fee_free_shipping = VALUES(fee_free_shipping),
                  fee_service = VALUES(fee_service),
                  net_amount = VALUES(net_amount),
                  no_spk = COALESCE(VALUES(no_spk), no_spk)
              `, [
                ord.id,
                st.kode_perusahaan || 'RSG',
                ord.no_pesanan,
                'shopee',
                ord.nama_toko || st.nama_toko,
                ord.nama_pembeli,
                ord.total_harga || 0,
                ord.status_pesanan || 'Perlu Diproses',
                ord.no_spk || null,
                itemsJson,
                ord.kurir || 'SPX Express',
                ord.no_resi || '',
                ord.waktu_pesanan ? new Date(ord.waktu_pesanan) : new Date(),
                ord.batas_kirim ? new Date(ord.batas_kirim) : null,
                ord.ongkir || 0,
                ord.marketplace_fee || 0,
                ord.fee_platform || 0,
                ord.fee_free_shipping || 0,
                ord.fee_service || 0,
                ord.net_amount || ord.total_harga || 0
              ]);
            }
            totalSynced += shopeeOrders.length;
            results.push({ store: st.nama_toko, channel: 'shopee', count: shopeeOrders.length });
          } else if (st.saluran === 'tiktok') {
            const cipher = st.cipher_toko || st.id_toko;
            let currentToken = st.token_akses;
            let ttOrders = [];

            try {
              ttOrders = await tiktokService.syncOrders(currentToken, cipher, st.nama_toko);
            } catch (ttErr) {
              const msg = ttErr.message.toLowerCase();
              if ((msg.includes('token') || msg.includes('auth') || msg.includes('105001') || msg.includes('expired')) && st.token_refresh) {
                console.log(`[TikTok Sync]: Refreshing access token untuk ${st.nama_toko}...`);
                const refreshed = await tiktokService.refreshAccessToken(st.token_refresh);
                if (refreshed?.access_token) {
                  currentToken = refreshed.access_token;
                  await pool.query('UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id = ?', [
                    refreshed.access_token,
                    refreshed.refresh_token || st.token_refresh,
                    st.id
                  ]);
                  ttOrders = await tiktokService.syncOrders(currentToken, cipher, st.nama_toko);
                } else {
                  throw ttErr;
                }
              } else {
                throw ttErr;
              }
            }

            await pool.query("DELETE FROM pesanan_marketplace WHERE saluran = 'tiktok' AND (nama_pembeli LIKE '%Pelanggan TikTok%' OR no_pesanan LIKE 'ORD-TT%' OR no_pesanan LIKE 'ORD-TIKTOK%')").catch(() => {});

            for (const ord of ttOrders) {
              const itemsJson = JSON.stringify(ord.items || []);
              await pool.query(`
                INSERT INTO pesanan_marketplace (
                  id, kode_perusahaan, no_pesanan, saluran, 
                  nama_toko, nama_pembeli, total_harga, status_pesanan, no_spk,
                  rincian_item, kurir, no_resi, waktu_pesanan, batas_kirim,
                  ongkir, marketplace_fee, fee_platform, fee_free_shipping, fee_service, net_amount,
                  alamat, no_telepon,
                  ditarik_pada
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                  nama_pembeli = VALUES(nama_pembeli),
                  total_harga = VALUES(total_harga),
                  status_pesanan = VALUES(status_pesanan),
                  rincian_item = VALUES(rincian_item),
                  kurir = VALUES(kurir),
                  no_resi = VALUES(no_resi),
                  waktu_pesanan = VALUES(waktu_pesanan),
                  batas_kirim = VALUES(batas_kirim),
                  ongkir = VALUES(ongkir),
                  marketplace_fee = VALUES(marketplace_fee),
                  fee_platform = VALUES(fee_platform),
                  fee_free_shipping = VALUES(fee_free_shipping),
                  fee_service = VALUES(fee_service),
                  net_amount = VALUES(net_amount),
                  alamat = VALUES(alamat),
                  no_telepon = VALUES(no_telepon),
                  no_spk = COALESCE(VALUES(no_spk), no_spk)
              `, [
                ord.id,
                st.kode_perusahaan || 'RSG',
                ord.no_pesanan,
                'tiktok',
                ord.nama_toko || st.nama_toko,
                ord.nama_pembeli,
                ord.total_harga || 0,
                ord.status_pesanan || 'Perlu Diproses',
                ord.no_spk || null,
                itemsJson,
                ord.kurir || 'J&T Express',
                ord.no_resi || '',
                ord.waktu_pesanan ? new Date(ord.waktu_pesanan) : new Date(),
                ord.batas_kirim ? new Date(ord.batas_kirim) : null,
                ord.ongkir || 0,
                ord.marketplace_fee || 0,
                ord.fee_platform || 0,
                ord.fee_free_shipping || 0,
                ord.fee_service || 0,
                ord.net_amount || ord.total_harga || 0,
                ord.alamat || '',
                ord.telepon || ''
              ]);
            }
            totalSynced += ttOrders.length;
            results.push({ store: st.nama_toko, channel: 'tiktok', count: ttOrders.length });
          }
        } catch (stErr) {
          console.warn(`[Sync All Store Error] ${st.nama_toko}:`, stErr.message);
        }
      }

      sendJson(res, 200, {
        status: 'success',
        totalSynced,
        results
      });
      return true;
    } catch (err) {
      console.error('[Sync All Orders Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  // 10. Sync Historical Orders — Tarik pesanan berdasarkan rentang hari (manual, tidak memengaruhi auto-sync)
  if (pathname === '/api/marketplace/orders/sync-historical' && req.method === 'POST') {
    try {
      const parsed = await parseJsonBody(req).catch(() => ({}));
      const days = Math.min(Math.max(Number(parsed.days) || 30, 1), 150); // 1–150 hari

      const [stores] = await pool.query('SELECT * FROM toko_marketplace WHERE status_koneksi LIKE "%Aktif%" OR status_koneksi LIKE "%Terhubung%" OR status_koneksi LIKE "%connected%"');
      let totalSynced = 0;
      const results = [];

      for (const st of stores) {
        try {
          if (st.saluran === 'shopee') {
            let token = st.token_akses;
            let shopeeOrders = [];
            try {
              shopeeOrders = await shopeeService.syncOrders(st.id_toko, token, st.nama_toko, days);
            } catch (syncErr) {
              if (st.token_refresh) {
                const ref = await shopeeService.refreshAccessToken(st.token_refresh, st.id_toko, false);
                if (ref?.access_token) {
                  token = ref.access_token;
                  await pool.query('UPDATE toko_marketplace SET token_akses=?, token_refresh=?, diperbarui_pada=CURRENT_TIMESTAMP WHERE id_toko=?', [token, ref.refresh_token || st.token_refresh, st.id_toko]);
                  shopeeOrders = await shopeeService.syncOrders(st.id_toko, token, st.nama_toko, days);
                } else throw syncErr;
              } else throw syncErr;
            }
            for (const ord of shopeeOrders) {
              const itemsJson = JSON.stringify(ord.items || []);
              await pool.query(`
                INSERT INTO pesanan_marketplace (
                  id, kode_perusahaan, no_pesanan, saluran,
                  nama_toko, nama_pembeli, total_harga, status_pesanan, no_spk,
                  rincian_item, kurir, no_resi, waktu_pesanan, batas_kirim,
                  ongkir, marketplace_fee, fee_platform, fee_free_shipping, fee_service, net_amount, ditarik_pada
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                  nama_pembeli=VALUES(nama_pembeli), total_harga=VALUES(total_harga),
                  status_pesanan=VALUES(status_pesanan), rincian_item=VALUES(rincian_item),
                  kurir=VALUES(kurir), no_resi=VALUES(no_resi),
                  waktu_pesanan=VALUES(waktu_pesanan), batas_kirim=VALUES(batas_kirim),
                  ongkir=VALUES(ongkir), marketplace_fee=VALUES(marketplace_fee),
                  fee_platform=VALUES(fee_platform), fee_free_shipping=VALUES(fee_free_shipping),
                  fee_service=VALUES(fee_service), net_amount=VALUES(net_amount),
                  no_spk=COALESCE(VALUES(no_spk), no_spk)
              `, [
                ord.id, st.kode_perusahaan || 'RSG', ord.no_pesanan, 'shopee',
                ord.nama_toko || st.nama_toko, ord.nama_pembeli, ord.total_harga || 0,
                ord.status_pesanan || 'Perlu Diproses', ord.no_spk || null,
                itemsJson, ord.kurir || 'SPX Express', ord.no_resi || '',
                ord.waktu_pesanan ? new Date(ord.waktu_pesanan) : new Date(),
                ord.batas_kirim ? new Date(ord.batas_kirim) : null,
                ord.ongkir || 0, ord.marketplace_fee || 0, ord.fee_platform || 0,
                ord.fee_free_shipping || 0, ord.fee_service || 0, ord.net_amount || ord.total_harga || 0
              ]);
            }
            totalSynced += shopeeOrders.length;
            results.push({ store: st.nama_toko, channel: 'shopee', count: shopeeOrders.length });

          } else if (st.saluran === 'tiktok') {
            const cipher = st.cipher_toko || st.id_toko;
            let currentToken = st.token_akses;
            let ttOrders = [];
            try {
              ttOrders = await tiktokService.syncOrders(currentToken, cipher, st.nama_toko, days);
            } catch (ttErr) {
              const msg = ttErr.message.toLowerCase();
              if ((msg.includes('token') || msg.includes('auth') || msg.includes('105001') || msg.includes('expired')) && st.token_refresh) {
                const refreshed = await tiktokService.refreshAccessToken(st.token_refresh);
                if (refreshed?.access_token) {
                  currentToken = refreshed.access_token;
                  await pool.query('UPDATE toko_marketplace SET token_akses=?, token_refresh=? WHERE id=?', [refreshed.access_token, refreshed.refresh_token || st.token_refresh, st.id]);
                  ttOrders = await tiktokService.syncOrders(currentToken, cipher, st.nama_toko, days);
                } else throw ttErr;
              } else throw ttErr;
            }
            for (const ord of ttOrders) {
              const itemsJson = JSON.stringify(ord.items || []);
              await pool.query(`
                INSERT INTO pesanan_marketplace (
                  id, kode_perusahaan, no_pesanan, saluran,
                  nama_toko, nama_pembeli, total_harga, status_pesanan, no_spk,
                  rincian_item, kurir, no_resi, waktu_pesanan, batas_kirim,
                  ongkir, marketplace_fee, fee_platform, fee_free_shipping, fee_service, net_amount,
                  alamat, no_telepon, ditarik_pada
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                  nama_pembeli=VALUES(nama_pembeli), total_harga=VALUES(total_harga),
                  status_pesanan=VALUES(status_pesanan), rincian_item=VALUES(rincian_item),
                  kurir=VALUES(kurir), no_resi=VALUES(no_resi),
                  waktu_pesanan=VALUES(waktu_pesanan), batas_kirim=VALUES(batas_kirim),
                  ongkir=VALUES(ongkir), marketplace_fee=VALUES(marketplace_fee),
                  fee_platform=VALUES(fee_platform), fee_free_shipping=VALUES(fee_free_shipping),
                  fee_service=VALUES(fee_service), net_amount=VALUES(net_amount),
                  alamat=VALUES(alamat), no_telepon=VALUES(no_telepon),
                  no_spk=COALESCE(VALUES(no_spk), no_spk)
              `, [
                ord.id, st.kode_perusahaan || 'RSG', ord.no_pesanan, 'tiktok',
                ord.nama_toko || st.nama_toko, ord.nama_pembeli, ord.total_harga || 0,
                ord.status_pesanan || 'Perlu Diproses', ord.no_spk || null,
                itemsJson, ord.kurir || 'J&T Express', ord.no_resi || '',
                ord.waktu_pesanan ? new Date(ord.waktu_pesanan) : new Date(),
                ord.batas_kirim ? new Date(ord.batas_kirim) : null,
                ord.ongkir || 0, ord.marketplace_fee || 0, ord.fee_platform || 0,
                ord.fee_free_shipping || 0, ord.fee_service || 0, ord.net_amount || ord.total_harga || 0,
                ord.alamat || '', ord.telepon || ''
              ]);
            }
            totalSynced += ttOrders.length;
            results.push({ store: st.nama_toko, channel: 'tiktok', count: ttOrders.length });
          }
        } catch (stErr) {
          console.warn(`[Historical Sync Error] ${st.nama_toko}:`, stErr.message);
          results.push({ store: st.nama_toko, error: stErr.message });
        }
      }

      sendJson(res, 200, { status: 'success', days, totalSynced, results });
      return true;
    } catch (err) {
      console.error('[Historical Sync Error]:', err.message);
      sendJson(res, 500, { status: 'error', message: err.message });
      return true;
    }
  }

  return false;
}

