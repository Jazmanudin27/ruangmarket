import mysql from 'mysql2/promise';
import './env.js';

const DB_CONFIG = {
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'ruangmarket',
  password: process.env.DB_PASSWORD || 'Jazman@271998',
  database: process.env.DB_NAME || 'ruangmarket',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

export const pool = mysql.createPool(DB_CONFIG);

// Pool khusus untuk membaca langsung data tabel orders asli dari database Laravel (marketplace)
export const laravelPool = mysql.createPool({
  host: process.env.LARAVEL_DB_HOST || process.env.DB_HOST || '127.0.0.1',
  user: process.env.LARAVEL_DB_USER || 'marketplace',
  password: process.env.LARAVEL_DB_PASSWORD || process.env.DB_PASSWORD || 'Jazman@271998',
  database: process.env.LARAVEL_DB_NAME || 'marketplace',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Inisialisasi Skema Database Berbahasa Indonesia
export async function initDb() {
  try {
    const conn = await pool.getConnection();
    console.log('[MySQL] Berhasil terhubung ke database:', DB_CONFIG.database);

    // 1. Tabel Toko Terhubung (toko_marketplace)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS toko_marketplace (
        id VARCHAR(64) PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        saluran VARCHAR(32) NOT NULL COMMENT 'shopee, tiktok, lazada',
        nama_saluran VARCHAR(64) NOT NULL,
        nama_toko VARCHAR(128) NOT NULL,
        id_toko VARCHAR(128) NULL,
        logo_toko VARCHAR(255) DEFAULT '',
        cipher_toko VARCHAR(255) DEFAULT '',
        token_akses TEXT,
        token_refresh TEXT,
        kadaluarsa_pada DATETIME,
        status_koneksi VARCHAR(32) DEFAULT 'Aktif',
        sinkron_stok_otomatis TINYINT(1) DEFAULT 1,
        dibuat_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        diperbarui_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Daftar toko marketplace resmi terhubung';
    `);

    // 2. Tabel Produk Marketplace Staging (produk_marketplace)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS produk_marketplace (
        id VARCHAR(64) PRIMARY KEY,
        id_produk_marketplace VARCHAR(64) NOT NULL,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        saluran VARCHAR(32) NOT NULL,
        nama_saluran VARCHAR(64),
        nama_toko VARCHAR(128),
        id_toko VARCHAR(64),
        nama_produk VARCHAR(255) NOT NULL,
        sku_marketplace VARCHAR(128),
        harga_jual DECIMAL(15,2) DEFAULT 0,
        stok_marketplace INT DEFAULT 0,
        varian TEXT,
        status_mapping VARCHAR(32) DEFAULT 'Belum Dimapping',
        ditarik_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        diperbarui_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_produk_mkt (id_produk_marketplace)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tabel staging produk marketplace sebelum ke master data';
    `);

    // Auto-migrate column varian jika masih VARCHAR(128) dan update unique index agar setiap varian/SKU tersimpan
    try {
      await conn.query(`ALTER TABLE produk_marketplace MODIFY COLUMN varian TEXT`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_marketplace MODIFY COLUMN id VARCHAR(128) NOT NULL`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_marketplace DROP INDEX uq_produk_sku`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_marketplace DROP INDEX uq_produk_toko`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE toko_marketplace DROP INDEX id_toko`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE toko_marketplace MODIFY COLUMN id_toko VARCHAR(128) NULL`);
    } catch (e) {}
    try {
      // Sinkronisasi toko dari database marketplace terlebih dahulu sebelum update nama_toko di produk_marketplace
      try {
        await conn.query(`
          INSERT INTO toko_marketplace (
            id, kode_perusahaan, saluran, nama_saluran, nama_toko, id_toko, 
            logo_toko, cipher_toko, token_akses, token_refresh, kadaluarsa_pada, 
            status_koneksi, sinkron_stok_otomatis, dibuat_pada, diperbarui_pada
          )
          SELECT 
            CONCAT('tk_', c.code, '_', s.id) AS id,
            'RSG' AS kode_perusahaan,
            c.code AS saluran,
            c.name AS nama_saluran,
            s.store_name AS nama_toko,
            COALESCE(NULLIF(s.marketplace_store_id, ''), NULLIF(s.shop_cipher, ''), CONCAT('tk_', c.code, '_', s.id)) AS id_toko,
            COALESCE(s.logo_path, '') AS logo_toko,
            COALESCE(s.shop_cipher, '') AS cipher_toko,
            s.access_token AS token_akses,
            s.refresh_token AS token_refresh,
            s.token_expires_at AS kadaluarsa_pada,
            CASE 
              WHEN s.status = 'connected' THEN 'Aktif (Terhubung)'
              WHEN s.status = 'expired' THEN 'Kadaluarsa'
              ELSE s.status
            END AS status_koneksi,
            1 AS sinkron_stok_otomatis,
            COALESCE(s.created_at, NOW()) AS dibuat_pada,
            COALESCE(s.updated_at, NOW()) AS diperbarui_pada
          FROM marketplace.stores s
          JOIN marketplace.channels c ON s.channel_id = c.id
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
        `);
      } catch (eEarlySync) {}

      await conn.query(`
        UPDATE produk_marketplace pm
        JOIN toko_marketplace tm ON (
          (pm.saluran = 'tiktok' AND (
            (pm.id_toko IS NOT NULL AND pm.id_toko != '' AND (pm.id_toko = tm.id_toko OR pm.id_toko = tm.cipher_toko OR pm.id_toko = tm.id))
            OR (tm.cipher_toko IS NOT NULL AND tm.cipher_toko != '' AND pm.id LIKE CONCAT('%', tm.cipher_toko, '%'))
            OR (tm.id_toko IS NOT NULL AND tm.id_toko != '' AND pm.id LIKE CONCAT('tiktok_', tm.id_toko, '_%'))
            OR (LOWER(TRIM(pm.nama_toko)) = LOWER(TRIM(tm.nama_toko)))
          ))
          OR (pm.saluran != 'tiktok' AND (
            (pm.id_toko IS NOT NULL AND pm.id_toko != '' AND (tm.id_toko = pm.id_toko OR tm.id = pm.id_toko))
            OR (tm.id_toko IS NOT NULL AND tm.id_toko != '' AND pm.id LIKE CONCAT('shopee_', tm.id_toko, '_%'))
          ))
        )
        SET pm.nama_toko = tm.nama_toko,
            pm.id_toko = COALESCE(NULLIF(tm.id_toko, ''), NULLIF(tm.cipher_toko, ''), tm.id)
        WHERE tm.nama_toko IS NOT NULL AND tm.nama_toko != ''
      `);

      // Bersihkan duplikat satu kali jika diperlukan, gunakan subquery ID agar tidak mengunci tabel / bakar CPU
      try {
        await conn.query(`
          DELETE FROM produk_marketplace 
          WHERE id IN (
            SELECT id FROM (
              SELECT pm1.id
              FROM produk_marketplace pm1
              INNER JOIN produk_marketplace pm2 ON 
                pm1.saluran = pm2.saluran 
                AND pm1.nama_toko = pm2.nama_toko
                AND pm1.sku_marketplace IS NOT NULL 
                AND pm1.sku_marketplace != ''
                AND pm1.sku_marketplace = pm2.sku_marketplace
                AND pm1.id < pm2.id
              LIMIT 500
            ) AS dups
          )
        `);
      } catch (eDedup) {
        console.warn('[MySQL Dedup Warning]:', eDedup.message);
      }

      // Otomatis tarik ulang katalog produk untuk toko yang belum memiliki produk sama sekali di produk_marketplace
      setTimeout(async () => {
        try {
          const [allStores] = await pool.query(`
            SELECT id, saluran, nama_toko, id_toko, cipher_toko, token_akses, token_refresh
            FROM toko_marketplace
            WHERE token_akses IS NOT NULL AND token_akses != ''
          `);
          for (const st of allStores) {
            const [cntRows] = await pool.query(
              `SELECT COUNT(*) as cnt FROM produk_marketplace WHERE saluran = ? AND (LOWER(TRIM(nama_toko)) = LOWER(TRIM(?)) OR id_toko = ?)`,
              [st.saluran, st.nama_toko, st.id_toko || st.cipher_toko || st.id]
            );
            const count = Number(cntRows?.[0]?.cnt || 0);
            if (count === 0) {
              console.log(`[Auto-Sync Startup] Toko "${st.nama_toko}" (${st.saluran}) masih 0 produk. Menarik otomatis...`);
              try {
                if (st.saluran === 'tiktok') {
                  const { TiktokService } = await import('../services/tiktok.service.js');
                  const ttSvc = new TiktokService();
                  let token = st.token_akses;
                  let cipher = st.cipher_toko || st.id_toko;
                  const sId = st.id_toko || st.cipher_toko || st.id;
                  if (!cipher || cipher.startsWith('tk_')) {
                    try {
                      const shops = await ttSvc.getShopInfo(token);
                      const matched = shops.find(s => s.name?.toLowerCase().trim() === st.nama_toko?.toLowerCase().trim()) || shops[0];
                      if (matched?.cipher) cipher = matched.cipher;
                    } catch (eInfo) {}
                  }
                  let prods = [];
                  try {
                    prods = await ttSvc.syncProducts(token, cipher, st.nama_toko, sId);
                  } catch (eSync) {
                    if (st.token_refresh) {
                      const ref = await ttSvc.refreshAccessToken(st.token_refresh);
                      if (ref?.access_token) {
                        token = ref.access_token;
                        await pool.query('UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id = ?', [token, ref.refresh_token || st.token_refresh, st.id]);
                        prods = await ttSvc.syncProducts(token, cipher, st.nama_toko, sId);
                      }
                    }
                  }
                  for (const p of prods) {
                    const uId = `tiktok_${sId}_${p.item_id}_${p.sku_id || '0'}`;
                    await pool.query(`
                      INSERT INTO produk_marketplace (
                        id, id_produk_marketplace, kode_perusahaan, saluran, nama_saluran, nama_toko, id_toko,
                        nama_produk, sku_marketplace, harga_jual, stok_marketplace, varian, foto_produk, status_mapping
                      ) VALUES (?, ?, 'RSG', 'tiktok', 'TikTok Shop', ?, ?, ?, ?, ?, ?, ?, ?, 'Belum Dimapping')
                      ON DUPLICATE KEY UPDATE
                        nama_toko = VALUES(nama_toko), id_toko = VALUES(id_toko), stok_marketplace = VALUES(stok_marketplace), harga_jual = VALUES(harga_jual)
                    `, [uId, p.item_id, st.nama_toko, sId, p.nama_produk, p.sku_marketplace, p.harga_jual, p.stok_marketplace, p.varian_marketplace, p.foto_produk || '']);
                  }
                  console.log(`[Auto-Sync Startup] Berhasil menarik ${prods.length} produk untuk TikTok: ${st.nama_toko}`);
                } else if (st.saluran === 'shopee') {
                  const { ShopeeService } = await import('../services/shopee.service.js');
                  const spSvc = new ShopeeService();
                  let token = st.token_akses;
                  const sId = st.id_toko;
                  let prods = [];
                  try {
                    prods = await spSvc.syncProducts(sId, token, 100, st.nama_toko);
                  } catch (eSync) {
                    if (st.token_refresh) {
                      const ref = await spSvc.refreshAccessToken(st.token_refresh, sId, false);
                      if (ref?.access_token) {
                        token = ref.access_token;
                        await pool.query('UPDATE toko_marketplace SET token_akses = ?, token_refresh = ? WHERE id = ?', [token, ref.refresh_token || st.token_refresh, st.id]);
                        prods = await spSvc.syncProducts(sId, token, 100, st.nama_toko);
                      }
                    }
                  }
                  for (const p of prods) {
                    const uId = `shopee_${sId}_${p.item_id}_${p.model_id || '0'}`;
                    await pool.query(`
                      INSERT INTO produk_marketplace (
                        id, id_produk_marketplace, kode_perusahaan, saluran, nama_saluran, nama_toko, id_toko,
                        nama_produk, sku_marketplace, harga_jual, stok_marketplace, varian, foto_produk, status_mapping
                      ) VALUES (?, ?, 'RSG', 'shopee', 'Shopee Marketplace', ?, ?, ?, ?, ?, ?, ?, ?, 'Belum Dimapping')
                      ON DUPLICATE KEY UPDATE
                        nama_toko = VALUES(nama_toko), id_toko = VALUES(id_toko), stok_marketplace = VALUES(stok_marketplace), harga_jual = VALUES(harga_jual)
                    `, [uId, p.item_id, st.nama_toko, sId, (p.nama_produk || '').slice(0, 250), (p.sku_marketplace || '').slice(0, 120), p.harga_jual || 0, p.stok_marketplace || 0, (p.varian_marketplace || 'Standard').slice(0, 500), p.foto_produk || '']);
                  }
                  console.log(`[Auto-Sync Startup] Berhasil menarik ${prods.length} produk untuk Shopee: ${st.nama_toko}`);
                }
              } catch (eStoreSync) {
                console.warn(`[Auto-Sync Startup Warning] Gagal sync ${st.nama_toko}:`, eStoreSync.message);
              }
            }
          }
        } catch (eBg) {
          console.warn('[Auto-Sync Startup Error]:', eBg.message);
        }
      }, 3000);

      console.log('[MySQL] Berhasil sinkronisasi ulang nama_toko di produk_marketplace!');
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_marketplace ADD COLUMN foto_produk TEXT`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_master ADD COLUMN foto_produk TEXT`);
    } catch (e) {}

    // 3. Tabel Master Produk ERP (produk_master)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS produk_master (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        kode_sku VARCHAR(64) NOT NULL UNIQUE,
        nama_produk VARCHAR(255) NOT NULL,
        kategori VARCHAR(64),
        satuan VARCHAR(32) DEFAULT 'PCS',
        harga_jual DECIMAL(15,2) DEFAULT 0,
        harga_modal DECIMAL(15,2) DEFAULT 0,
        stok_fisik INT DEFAULT 0,
        status VARCHAR(32) DEFAULT 'Aktif',
        status_order VARCHAR(32) DEFAULT 'Ready Stok',
        dibuat_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        diperbarui_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Master data produk ERP RuangMarket';
    `);

    // Auto-migrate column kode_sku jika kurang panjang dan tambahkan status_order jika belum ada
    try {
      await conn.query(`ALTER TABLE produk_master MODIFY COLUMN kode_sku VARCHAR(255) NOT NULL`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_master ADD COLUMN status_order VARCHAR(32) DEFAULT 'Ready Stok'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_master ADD COLUMN tipe_set VARCHAR(32) DEFAULT 'Single'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_master ADD COLUMN bundle_items LONGTEXT NULL`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_master ADD COLUMN estimasi_kain VARCHAR(100) DEFAULT '200'`);
    } catch (e) {}
    try {
      await conn.query(`
        UPDATE produk_master 
        SET estimasi_kain = CAST(ROUND(CAST(estimasi_kain AS DECIMAL(10,2))) AS CHAR)
        WHERE estimasi_kain REGEXP '^[0-9]+(\\.[0-9]+)+$'
      `);
    } catch (e) {}

    // Auto-migrate: Bersihkan prefix RSG- dari kode_sku yang terlanjur tersimpan di produk_master
    try {
      await conn.query(`
        DELETE m1 FROM produk_master m1
        JOIN produk_master m2 ON SUBSTRING(m1.kode_sku, 5) = m2.kode_sku
        WHERE m1.kode_sku LIKE 'RSG-%'
      `);
      await conn.query(`UPDATE produk_master SET kode_sku = SUBSTRING(kode_sku, 5) WHERE kode_sku LIKE 'RSG-%'`);
      console.log('[MySQL] Berhasil membersihkan awalan RSG- pada kode_sku di produk_master!');
    } catch (e) {
      console.warn('[MySQL] Info clean RSG- prefix:', e.message);
    }

    // 3c. Tabel Master Kategori Produk (master_kategori)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS master_kategori (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        nama_kategori VARCHAR(100) NOT NULL UNIQUE,
        deskripsi TEXT NULL,
        status VARCHAR(32) DEFAULT 'Aktif',
        dibuat_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        diperbarui_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Master Kategori Produk ERP RuangMarket';
    `);

    // 4. Tabel Pesanan Marketplace & SPK Produksi (pesanan_marketplace)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS pesanan_marketplace (
        id VARCHAR(64) PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        no_pesanan VARCHAR(64) NOT NULL UNIQUE,
        saluran VARCHAR(32) NOT NULL,
        nama_toko VARCHAR(128),
        nama_pembeli VARCHAR(128),
        total_harga DECIMAL(15,2) DEFAULT 0,
        status_pesanan VARCHAR(32) DEFAULT 'Perlu Diproses',
        no_spk VARCHAR(64),
        rincian_item LONGTEXT,
        kurir VARCHAR(64),
        no_resi VARCHAR(64),
        waktu_pesanan DATETIME,
        ditarik_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Daftar pesanan marketplace yang terhubung ke SPK';
    `);

    // Auto-migrate column untuk rincian pesanan marketplace
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN rincian_item LONGTEXT`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN kurir VARCHAR(64)`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN no_resi VARCHAR(64)`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN waktu_pesanan DATETIME`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN batas_kirim DATETIME`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN status_cetak VARCHAR(32) DEFAULT 'Belum Print'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace MODIFY COLUMN status_cetak VARCHAR(32) DEFAULT 'Belum Print'`);
      await conn.query(`UPDATE pesanan_marketplace SET status_cetak = 'Belum Print' WHERE status_cetak = 'Sudah Print'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN status_verifikasi VARCHAR(32) DEFAULT 'Verified'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN alamat TEXT`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN no_telepon VARCHAR(64)`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN metode_bayar VARCHAR(64) DEFAULT 'Cash on Delivery'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN ongkir DECIMAL(15,2) DEFAULT 0`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN marketplace_fee DECIMAL(15,2) DEFAULT 0`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN fee_platform DECIMAL(15,2) DEFAULT 0`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN fee_free_shipping DECIMAL(15,2) DEFAULT 0`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN fee_service DECIMAL(15,2) DEFAULT 0`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN net_amount DECIMAL(15,2) DEFAULT 0`);
    } catch (e) {}
    try {
      await conn.query(`UPDATE pesanan_marketplace SET status_pesanan = 'READY_TO_SHIP' WHERE status_pesanan = 'PROCESSED'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN status_kemas VARCHAR(32) DEFAULT 'belum_dikemas'`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN waktu_kemas DATETIME`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN dikemas_oleh VARCHAR(100)`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE pesanan_marketplace ADD COLUMN catatan_kemas TEXT`);
    } catch (e) {}

    // 4b. Tabel Retur Barang (retur_barang)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS retur_barang (
        id VARCHAR(64) PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        id_retur_marketplace VARCHAR(64),
        no_pesanan VARCHAR(64) NOT NULL,
        saluran VARCHAR(32) NOT NULL,
        nama_toko VARCHAR(128),
        nama_pembeli VARCHAR(128),
        alasan_retur TEXT,
        tipe_retur VARCHAR(64) DEFAULT 'RETURN_REFUND',
        status_retur VARCHAR(64) DEFAULT 'Diajukan',
        kondisi_barang VARCHAR(64) DEFAULT 'Menunggu Penerimaan',
        no_resi_retur VARCHAR(64),
        kurir_retur VARCHAR(64),
        total_refund DECIMAL(15,2) DEFAULT 0,
        rincian_item LONGTEXT,
        sudah_restok TINYINT(1) DEFAULT 0,
        catatan TEXT,
        waktu_diajukan DATETIME,
        waktu_selesai DATETIME,
        dibuat_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        diperbarui_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_no_pesanan (no_pesanan),
        INDEX idx_saluran (saluran),
        INDEX idx_status_retur (status_retur)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tabel retur barang marketplace dan offline';
    `);

    // 5. Migrasi & Sinkronisasi Seluruh Toko dari Database marketplace ke ruangmarket
    try {
      await conn.query(`
        INSERT INTO toko_marketplace (
          id, kode_perusahaan, saluran, nama_saluran, nama_toko, id_toko, 
          logo_toko, cipher_toko, token_akses, token_refresh, kadaluarsa_pada, 
          status_koneksi, sinkron_stok_otomatis, dibuat_pada, diperbarui_pada
        )
        SELECT 
          CONCAT('tk_', c.code, '_', s.id) AS id,
          CASE s.tenant_id
            WHEN 2 THEN 'RSG'
            ELSE 'RSG'
          END AS kode_perusahaan,
          c.code AS saluran,
          c.name AS nama_saluran,
          s.store_name AS nama_toko,
          COALESCE(NULLIF(s.marketplace_store_id, ''), NULLIF(s.shop_cipher, ''), CONCAT('tk_', c.code, '_', s.id)) AS id_toko,
          COALESCE(s.logo_path, '') AS logo_toko,
          COALESCE(s.shop_cipher, '') AS cipher_toko,
          s.access_token AS token_akses,
          s.refresh_token AS token_refresh,
          s.token_expires_at AS kadaluarsa_pada,
          CASE 
            WHEN s.status = 'connected' THEN 'Aktif (Terhubung)'
            WHEN s.status = 'expired' THEN 'Kadaluarsa'
            ELSE s.status
          END AS status_koneksi,
          1 AS sinkron_stok_otomatis,
          COALESCE(s.created_at, NOW()) AS dibuat_pada,
          COALESCE(s.updated_at, NOW()) AS diperbarui_pada
        FROM marketplace.stores s
        JOIN marketplace.channels c ON s.channel_id = c.id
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
      `);
      console.log('[MySQL] Berhasil sinkronisasi seluruh toko dari database marketplace ke toko_marketplace!');
    } catch (storeMigrateErr) {
      console.warn('[MySQL Store Sync Warning]:', storeMigrateErr.message);
    }

    // 7. Tabel SPK Produksi & Batch (spk_batch)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS spk_batch (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        kode_produksi VARCHAR(64) NOT NULL,
        nama_pelanggan VARCHAR(255),
        no_telepon VARCHAR(64),
        instansi VARCHAR(255),
        tgl_pesan VARCHAR(32),
        deadline VARCHAR(32),
        status VARCHAR(64) DEFAULT 'Dalam Proses',
        catatan TEXT,
        spk_list LONGTEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_kode_produksi (kode_produksi),
        INDEX idx_kode_perusahaan (kode_perusahaan)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tabel SPK Produksi & Batch';
    `);

    // 8. Tabel Master Pelanggan (pelanggan_master)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS pelanggan_master (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        kode_pelanggan VARCHAR(64) NOT NULL UNIQUE,
        nama_pelanggan VARCHAR(255) NOT NULL,
        alamat TEXT,
        no_hp VARCHAR(64),
        status VARCHAR(32) DEFAULT 'Aktif',
        kategori_pelanggan VARCHAR(64) DEFAULT 'Reguler',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_kode_pelanggan (kode_pelanggan),
        INDEX idx_kode_perusahaan (kode_perusahaan)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tabel Master Pelanggan';
    `);


    // 9. Tabel Master Tahapan SPK (tahapan_spk_master)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS tahapan_spk_master (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        kode_tahapan VARCHAR(64) NOT NULL UNIQUE,
        nama_tahapan VARCHAR(128) NOT NULL,
        emoji VARCHAR(16) DEFAULT '📋',
        warna VARCHAR(32) DEFAULT 'info',
        urutan INT DEFAULT 0,
        status VARCHAR(32) DEFAULT 'Aktif',
        keterangan TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_kode_tahapan (kode_tahapan),
        INDEX idx_kode_perusahaan (kode_perusahaan)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tabel Master Tahapan SPK Produksi';
    `);

    // 10. Tabel Master HPP Produk (master_hpp_produk)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS master_hpp_produk (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        id_kategori_hpp VARCHAR(64) NOT NULL UNIQUE,
        nama_kategori_hpp VARCHAR(255) NOT NULL,
        keterangan TEXT NULL,
        total_hpp DECIMAL(15,2) DEFAULT 0,
        status VARCHAR(32) DEFAULT 'Aktif',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_id_kategori_hpp (id_kategori_hpp),
        INDEX idx_kode_perusahaan (kode_perusahaan)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Kategori Master HPP Produk';
    `);

    // 11. Tabel Detail Master HPP Produk (detail_master_hpp_produk)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS detail_master_hpp_produk (
        id INT AUTO_INCREMENT PRIMARY KEY,
        id_kategori_hpp VARCHAR(64) NOT NULL,
        nama_jasa VARCHAR(255) NOT NULL,
        jumlah DECIMAL(10,2) DEFAULT 1,
        harga DECIMAL(15,2) DEFAULT 0,
        total DECIMAL(15,2) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_detail_id_kategori_hpp (id_kategori_hpp)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Detail Komponen & Jasa HPP Produk';
    `);

    // Tambah kolom id_kategori_hpp di produk_master jika belum ada
    try {
      await conn.query(`ALTER TABLE produk_master ADD COLUMN id_kategori_hpp VARCHAR(64) NULL`);
    } catch (e) {}

    // 12. Tabel Master Kain (master_kain)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS master_kain (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        kode_sku_kain VARCHAR(64) NOT NULL UNIQUE,
        nama_kain VARCHAR(255) NOT NULL,
        jenis_kain VARCHAR(100) NULL,
        warna VARCHAR(100) NULL,
        satuan VARCHAR(32) DEFAULT 'METER',
        stok_kain DECIMAL(15,2) DEFAULT 0,
        harga_per_meter DECIMAL(15,2) DEFAULT 0,
        keterangan TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_kode_sku_kain (kode_sku_kain),
        INDEX idx_kode_perusahaan (kode_perusahaan)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Master Data Kain ERP RuangMarket';
    `);

    // Tambah kolom sku_kain di produk_master jika belum ada
    try {
      await conn.query(`ALTER TABLE produk_master ADD COLUMN sku_kain VARCHAR(64) NULL`);
    } catch (e) {}
    try {
      await conn.query(`ALTER TABLE produk_master ADD INDEX idx_sku_kain (sku_kain)`);
    } catch (e) {}

    // 13. Tabel Dompet & Saldo Marketplace (dompet_marketplace)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS dompet_marketplace (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kode_perusahaan VARCHAR(32) DEFAULT 'RSG',
        id_toko VARCHAR(100) NOT NULL,
        nama_toko VARCHAR(255) NOT NULL,
        saluran VARCHAR(50) NOT NULL,
        id_transaksi VARCHAR(100) NOT NULL,
        tanggal_transaksi DATETIME NOT NULL,
        tipe_transaksi VARCHAR(100) DEFAULT 'Pencairan',
        deskripsi TEXT NULL,
        nominal DECIMAL(15,2) NOT NULL DEFAULT 0,
        arah ENUM('in', 'out') NOT NULL DEFAULT 'in',
        saldo_akhir DECIMAL(15,2) NULL,
        raw_data LONGTEXT NULL,
        dibuat_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        diperbarui_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_toko_transaksi (id_toko, id_transaksi),
        INDEX idx_id_toko (id_toko),
        INDEX idx_saluran (saluran),
        INDEX idx_tanggal_transaksi (tanggal_transaksi)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Mutasi Saldo & Dompet Marketplace RuangMarket';
    `);

    conn.release();
    console.log('[MySQL] Tabel Bahasa Indonesia (toko_marketplace, produk_marketplace, produk_master, pesanan_marketplace, spk_batch, pelanggan_master, tahapan_spk_master, master_hpp_produk, detail_master_hpp_produk, master_kain, dompet_marketplace) siap!');
  } catch (err) {
    console.error('[MySQL Init Error]:', err.message);
  }
}
