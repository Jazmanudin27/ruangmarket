import crypto from 'crypto';
import https from 'https';
import '../config/env.js';

export class ShopeeService {
  constructor(config = {}) {
    const cleanEnv = (v) => String(v || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    const rawPartnerId = config.partnerId || process.env.SHOPEE_PARTNER_ID || process.env.SHOPEE_LIVE_PARTNER_ID || 2036279;
    const rawPartnerKey =
      config.partnerKey ||
      process.env.SHOPEE_PARTNER_KEY ||
      process.env.SHOPEE_LIVE_PARTNER_KEY ||
      process.env.SHOPEE_PARTNER_SECRET ||
      'shpk59526e67746975637544656f774b525973634654617446624f6867646677';
    const rawBaseUrl = config.baseUrl || process.env.SHOPEE_BASE_URL || 'https://partner.shopeemobile.com';

    this.partnerId = Number(cleanEnv(rawPartnerId)) || 2036279;
    this.partnerKey = cleanEnv(rawPartnerKey);
    this.baseUrl = cleanEnv(rawBaseUrl);
  }

  // 1. Generate Signature Shopee HMAC-SHA256
  generateSignature(path, timestamp, accessToken = '', shopId = '') {
    const sId = String(shopId || '');
    let baseString = `${this.partnerId}${path}${timestamp}`;
    if (accessToken && sId) {
      baseString += `${accessToken}${sId}`;
    }
    return crypto.createHmac('sha256', this.partnerKey).update(baseString).digest('hex');
  }

  // Helper request HTTP(S) GET dengan Auto-Retry 2x & Timeout 10s (Cepat & Responsif)
  async requestGet(url, retries = 2) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        return await new Promise((resolve, reject) => {
          const parsed = new URL(url);
          const req = https.request({
            hostname: parsed.hostname,
            path: parsed.pathname + parsed.search,
            method: 'GET',
            family: 4,
            headers: {
              'User-Agent': 'GuzzleHttp/7 RuangMarket-Shopee/2.0',
              'Accept': 'application/json'
            },
            timeout: 10000
          }, (res) => {
            let raw = '';
            res.on('data', chunk => raw += chunk);
            res.on('end', () => {
              if (!raw || raw.trim() === '') {
                return reject(new Error(`Empty Response from Shopee (HTTP ${res.statusCode})`));
              }
              try {
                resolve(JSON.parse(raw));
              } catch (e) {
                reject(new Error(`Invalid JSON Response (HTTP ${res.statusCode}): ${raw.slice(0, 150)}`));
              }
            });
          });

          req.on('error', reject);
          req.on('timeout', () => {
            req.destroy();
            reject(new Error('Koneksi ke Shopee Timeout (10s)'));
          });
          req.end();
        });
      } catch (err) {
        if (attempt === retries) throw err;
        await new Promise(r => setTimeout(r, 500));
      }
    }
  }

  // Helper request HTTP(S) POST JSON dengan Auto-Retry 3x & Timeout 30s
  async requestPost(url, body, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        return await new Promise((resolve, reject) => {
          const parsed = new URL(url);
          const postData = typeof body === 'string' ? body : JSON.stringify(body);

          const req = https.request({
            hostname: parsed.hostname,
            path: parsed.pathname + parsed.search,
            method: 'POST',
            family: 4,
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(postData),
              'User-Agent': 'GuzzleHttp/7 RuangMarket-Shopee/2.0',
              'Accept': 'application/json'
            },
            timeout: 30000
          }, (res) => {
            let raw = '';
            res.on('data', chunk => raw += chunk);
            res.on('end', () => {
              if (!raw || raw.trim() === '') {
                return reject(new Error(`Empty Response from Shopee POST (HTTP ${res.statusCode})`));
              }
              try {
                resolve(JSON.parse(raw));
              } catch (e) {
                reject(new Error(`Invalid JSON Response POST (HTTP ${res.statusCode}): ${raw.slice(0, 150)}`));
              }
            });
          });

          req.on('error', reject);
          req.on('timeout', () => {
            req.destroy();
            reject(new Error('Koneksi POST ke Shopee Timeout (30s)'));
          });

          req.write(postData);
          req.end();
        });
      } catch (err) {
        if (attempt === retries) throw err;
        await new Promise(r => setTimeout(r, 1000));
      }
    }
  }

  // Helper request HTTP(S) untuk file biner (PDF AWB / Resi Marketplace)
  async requestBinary(url, body, method = 'POST') {
    return new Promise((resolve, reject) => {
      const parsed = new URL(url);
      const postData = typeof body === 'string' ? body : JSON.stringify(body);

      const req = https.request({
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        method: method,
        family: 4,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          'User-Agent': 'GuzzleHttp/7 RuangMarket-Shopee/2.0',
          'Accept': 'application/pdf, application/json, */*'
        },
        timeout: 30000
      }, (res) => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          const contentType = res.headers['content-type'] || '';
          
          if (contentType.includes('application/pdf') || (buffer.length >= 4 && buffer.slice(0, 4).toString() === '%PDF')) {
            return resolve({ isPdf: true, buffer, contentType: 'application/pdf' });
          }

          try {
            const json = JSON.parse(buffer.toString('utf8'));
            resolve({ isPdf: false, json });
          } catch (e) {
            resolve({ isPdf: false, raw: buffer.toString('utf8') });
          }
        });
      });

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Koneksi download label ke Shopee Timeout (30s)'));
      });

      if (method === 'POST') {
        req.write(postData);
      }
      req.end();
    });
  }
  async getAccessTokenFromCode(code, shopId) {
    const path = '/api/v2/auth/token/get';
    const timestamp = Math.floor(Date.now() / 1000);
    const sId = String(shopId);

    const baseString = `${this.partnerId}${path}${timestamp}`;
    const sign = crypto.createHmac('sha256', this.partnerKey).update(baseString).digest('hex');

    const query = new URLSearchParams({
      partner_id: this.partnerId,
      timestamp,
      sign
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const payload = JSON.stringify({
      shop_id: 0,
      code,
      partner_id: this.partnerId
    }).replace(':0,', `:${sId},`);

    const res = await this.requestPost(url, payload);
    if (res.error && res.error !== '') {
      throw new Error(`Shopee Token Get Error: ${res.message || res.error}`);
    }
    return res;
  }

  async getShopInfo(shopId, accessToken) {
    const path = '/api/v2/shop/get_shop_info';
    const timestamp = Math.floor(Date.now() / 1000);
    const sId = String(shopId);
    const sign = this.generateSignature(path, timestamp, accessToken, sId);

    const query = new URLSearchParams({
      partner_id: this.partnerId,
      timestamp,
      access_token: accessToken,
      shop_id: sId,
      sign
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const res = await this.requestGet(url);
    if (res.error && res.error !== '') {
      throw new Error(`Shopee Shop Info Error: ${res.message || res.error}`);
    }
    return {
      shop_name: res.shop_name || '',
      status: res.status || '',
      raw: res
    };
  }

  // 2. Refresh Token Shopee jika access_token sudah expired (Mendukung shop_id atau merchant_id)
  async refreshAccessToken(refreshToken, id, isMerchant = false) {
    const path = '/api/v2/auth/access_token/get';
    const timestamp = Math.floor(Date.now() / 1000);
    const sId = String(id);

    // Signature untuk auth/access_token/get: partner_id + path + timestamp
    const baseString = `${this.partnerId}${path}${timestamp}`;
    const sign = crypto.createHmac('sha256', this.partnerKey).update(baseString).digest('hex');

    const query = new URLSearchParams({
      partner_id: this.partnerId,
      timestamp,
      sign
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const idNum = Number(sId);
    const payload = isMerchant ? {
      merchant_id: idNum,
      refresh_token: refreshToken,
      partner_id: this.partnerId
    } : {
      shop_id: idNum,
      refresh_token: refreshToken,
      partner_id: this.partnerId
    };

    const res = await this.requestPost(url, payload);
    const keyName = isMerchant ? 'merchant_id' : 'shop_id';

    if (res.error && res.error !== '') {
      const errDetail = res.message || res.error;
      const isWrongSign = /error_sign|wrong sign/i.test(`${res.error} ${errDetail}`);
      const isNotLinked = /no linked|not linked|no_linked/i.test(`${res.error} ${errDetail}`);
      let hint = '';
      if (isWrongSign) {
        hint = ` (Cek SHOPEE_PARTNER_ID=${this.partnerId} & SHOPEE_PARTNER_KEY length=${this.partnerKey.length} di .env — pastikan sama persis dg .env Laravel & tidak terpotong)`;
      } else if (isNotLinked) {
        hint = ` (Server pakai SHOPEE_PARTNER_ID=${this.partnerId}, sedangkan toko ${sId} terdaftar di Partner lain. Samakan .env dg Partner ID Laravel atau klik Hubungkan Ulang)`;
      }
      throw new Error(`Shopee Refresh Token Error (${keyName}): ${errDetail}${hint}`);
    }

    return res;
  }

  // 3. Mendapatkan Seluruh Daftar Item ID Produk (Mendukung limit, default 100 produk pertama agar instan dan tidak 504)
  async getAllItemList(shopId, accessToken, limit = 100) {
    const sId = String(shopId);
    let allItems = [];
    let offset = 0;
    let hasNext = true;
    const pageSize = 50;

    while (hasNext && allItems.length < limit) {
      const path = '/api/v2/product/get_item_list';
      const timestamp = Math.floor(Date.now() / 1000);
      const sign = this.generateSignature(path, timestamp, accessToken, sId);

      const query = new URLSearchParams({
        partner_id: this.partnerId,
        timestamp,
        access_token: accessToken,
        shop_id: sId,
        sign,
        offset,
        page_size: Math.min(pageSize, limit - allItems.length),
        item_status: 'NORMAL'
      });

      const url = `${this.baseUrl}${path}?${query.toString()}`;
      const res = await this.requestGet(url);

      if (res.error && res.error !== '') {
        throw new Error(`Shopee API Error: ${res.message || res.error}`);
      }

      const items = res.response?.item || [];
      if (items.length === 0) break;

      allItems = allItems.concat(items);
      hasNext = res.response?.has_next_page === true;
      if (hasNext && res.response?.next_offset !== undefined && res.response?.next_offset !== offset) {
        offset = res.response.next_offset;
      } else {
        offset += items.length;
      }
    }

    return allItems.slice(0, limit);
  }

  // 3b. Helper Satu Halaman Item ID (Fallback)
  async getItemList(shopId, accessToken, pageSize = 50, offset = 0) {
    const path = '/api/v2/product/get_item_list';
    const timestamp = Math.floor(Date.now() / 1000);
    const sId = String(shopId);
    const sign = this.generateSignature(path, timestamp, accessToken, sId);

    const query = new URLSearchParams({
      partner_id: this.partnerId,
      timestamp,
      access_token: accessToken,
      shop_id: sId,
      sign,
      offset,
      page_size: pageSize,
      item_status: 'NORMAL'
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const res = await this.requestGet(url);

    if (res.error && res.error !== '') {
      throw new Error(`Shopee API Error: ${res.message || res.error}`);
    }

    return res.response?.item || [];
  }

  // 4. Mendapatkan Detail Lengkap Produk (Nama, SKU, Deskripsi)
  async getItemBaseInfo(shopId, accessToken, itemIds = []) {
    if (!itemIds || itemIds.length === 0) return [];

    const path = '/api/v2/product/get_item_base_info';
    const timestamp = Math.floor(Date.now() / 1000);
    const sId = String(shopId);
    const sign = this.generateSignature(path, timestamp, accessToken, sId);

    const query = new URLSearchParams({
      partner_id: this.partnerId,
      timestamp,
      access_token: accessToken,
      shop_id: sId,
      sign,
      item_id_list: itemIds.join(',')
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const res = await this.requestGet(url);

    if (res.error && res.error !== '') {
      throw new Error(`Shopee API Error: ${res.message || res.error}`);
    }

    return res.response?.item_list || [];
  }

  // Helper request HTTP(S) GET ringan tanpa auto-retry berlebihan
  async requestGetFast(url) {
    try {
      return await new Promise((resolve, reject) => {
        const parsed = new URL(url);
        const req = https.request({
          hostname: parsed.hostname,
          path: parsed.pathname + parsed.search,
          method: 'GET',
          family: 4,
          headers: {
            'User-Agent': 'GuzzleHttp/7 RuangMarket-Shopee/2.0',
            'Accept': 'application/json'
          },
          timeout: 4000
        }, (res) => {
          let raw = '';
          res.on('data', chunk => raw += chunk);
          res.on('end', () => {
            try {
              resolve(JSON.parse(raw));
            } catch (e) {
              resolve(null);
            }
          });
        });

        req.on('error', () => resolve(null));
        req.on('timeout', () => {
          req.destroy();
          resolve(null);
        });
        req.end();
      });
    } catch (e) {
      return null;
    }
  }

  // 4b. Mendapatkan Data Model / Varian Produk (Fast mode)
  async getModelList(shopId, accessToken, itemId) {
    try {
      const path = '/api/v2/product/get_model_list';
      const timestamp = Math.floor(Date.now() / 1000);
      const sId = String(shopId);
      const sign = this.generateSignature(path, timestamp, accessToken, sId);

      const query = new URLSearchParams({
        partner_id: this.partnerId,
        timestamp,
        access_token: accessToken,
        shop_id: sId,
        sign,
        item_id: String(itemId)
      });

      const url = `${this.baseUrl}${path}?${query.toString()}`;
      const res = await this.requestGetFast(url);
      if (!res || (res.error && res.error !== '')) {
        return null;
      }
      return res.response || null;
    } catch (e) {
      return null;
    }
  }

  // 5. Sinkronisasi Lengkap: Detail Base Info + Model Varian (Limit 100 produk, super cepat <5 detik)
  async syncProducts(shopId, accessToken, limit = 100, customShopName = '') {
    const sId = String(shopId);
    // 1. Ambil 100 item ID pertama toko
    const items = await this.getAllItemList(sId, accessToken, limit);
    if (!items || items.length === 0) return [];

    const itemIds = items.map(i => i.item_id);
    
    // 2. Shopee get_item_base_info maksimal 50 item per call (hanya 2x request untuk 100 item)
    let details = [];
    for (let i = 0; i < itemIds.length; i += 50) {
      const batchIds = itemIds.slice(i, i + 50);
      const batchDetails = await this.getItemBaseInfo(sId, accessToken, batchIds);
      details = details.concat(batchDetails);
    }

    // 3. Ambil data model / varian untuk SEMUA produk yang memiliki varian (has_model)
    const itemsNeedModel = details.filter(d => d.has_model);
    const modelMap = new Map();

    const concurrency = 20;
    for (let i = 0; i < itemsNeedModel.length; i += concurrency) {
      const chunk = itemsNeedModel.slice(i, i + concurrency);
      const chunkResults = await Promise.all(
        chunk.map(async item => {
          const mRes = await this.getModelList(sId, accessToken, item.item_id);
          return { itemId: item.item_id, modelData: mRes };
        })
      );
      for (const res of chunkResults) {
        if (res.modelData) {
          modelMap.set(String(res.itemId), res.modelData);
        }
      }
    }

    const flatProducts = [];

    for (const d of details) {
      const shopTitle = customShopName || d.shop_name || 'Shopee Store';
      const mData = modelMap.get(String(d.item_id));

      const defaultShopeeImage = d.image?.image_url_list?.[0] 
        || (d.image?.image_id_list?.[0] ? `https://down-id.img.susercontent.com/file/${d.image.image_id_list[0]}` : '')
        || '';

      // Jika produk punya variasi/model di Shopee, simpan setiap varian sebagai 1 baris produk mandiri
      if (mData && Array.isArray(mData.model) && mData.model.length > 0) {
        for (const m of mData.model) {
          const modelSku = (m.model_sku || '').trim() || (d.item_sku ? `${d.item_sku.trim()}-${m.model_id}` : `SHOPEE-${d.item_id}-${m.model_id}`);
          const modelName = m.model_name || 'Standard';

          const mPrice = m.price_info?.[0]?.current_price || m.price_info?.[0]?.original_price || m.price || 0;
          const mStock = m.stock_info_v2?.summary_info?.total_available_stock 
                      ?? m.stock_info?.[0]?.normal_stock 
                      ?? m.stock 
                      ?? 0;

          flatProducts.push({
            id: `shopee_${sId}_${d.item_id}_${m.model_id}`,
            item_id: String(d.item_id),
            model_id: String(m.model_id),
            channel: 'shopee',
            channelName: 'Shopee Marketplace',
            shopName: shopTitle,
            shopId: sId,
            nama_produk: d.item_name || 'Produk Shopee',
            sku_marketplace: modelSku,
            harga_jual: Number(mPrice) || 0,
            stok_marketplace: Number(mStock) || 0,
            varian_marketplace: modelName,
            foto_produk: m.image_url || defaultShopeeImage,
            status: 'Belum Dimapping',
            syncedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
          });
        }
      } else {
        // Produk tunggal tanpa varian
        let harga = 0;
        let stok = 0;
        let sku = (d.item_sku || '').trim() || `SHOPEE-${d.item_id}`;

        if (d.price_info && Array.isArray(d.price_info) && d.price_info.length > 0) {
          harga = d.price_info[0].current_price || d.price_info[0].original_price || 0;
        } else if (d.price) {
          harga = d.price;
        }

        if (d.stock_info_v2?.summary_info?.total_available_stock !== undefined) {
          stok = d.stock_info_v2.summary_info.total_available_stock;
        } else if (d.stock_info && Array.isArray(d.stock_info) && d.stock_info[0]?.normal_stock !== undefined) {
          stok = d.stock_info[0].normal_stock;
        } else if (d.stock !== undefined) {
          stok = d.stock;
        }

        flatProducts.push({
          id: `shopee_${sId}_${d.item_id}`,
          item_id: String(d.item_id),
          model_id: '',
          channel: 'shopee',
          channelName: 'Shopee Marketplace',
          shopName: shopTitle,
          shopId: sId,
          nama_produk: d.item_name || 'Produk Shopee',
          sku_marketplace: sku,
          harga_jual: Number(harga) || 0,
          stok_marketplace: Number(stok) || 0,
          varian_marketplace: 'Standard',
          foto_produk: defaultShopeeImage,
          status: 'Belum Dimapping',
          syncedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        });
      }
    }

    return flatProducts;
  }

  // 6. Mendapatkan Daftar Order SN Shopee
  // Shopee API membatasi time_from - time_to maksimal 15 hari per request.
  // Untuk historical pull, kita bagi menjadi beberapa window 15-hari + paginasi per window.
  async getOrderList(shopId, accessToken, pageSize = 50, days = 14) {
    const sId = String(shopId);
    const nowTs = Math.floor(Date.now() / 1000);
    const WINDOW = 15 * 86400; // maks 15 hari per request (batasan Shopee)

    // Bagi rentang total menjadi windows 15-hari dari awal → sekarang
    const windows = [];
    let winEnd = nowTs;
    const totalFrom = nowTs - days * 86400;
    while (winEnd > totalFrom) {
      const winStart = Math.max(winEnd - WINDOW, totalFrom);
      windows.push({ from: winStart, to: winEnd });
      winEnd = winStart;
    }

    const allOrderSns = new Map(); // deduplikasi by order_sn

    for (const win of windows) {
      let cursor = '';
      let hasNext = true;

      while (hasNext) {
        const path = '/api/v2/order/get_order_list';
        const ts = Math.floor(Date.now() / 1000);
        const sign = this.generateSignature(path, ts, accessToken, sId);

        const params = {
          partner_id: this.partnerId,
          timestamp: ts,
          access_token: accessToken,
          shop_id: sId,
          sign,
          time_range_field: 'create_time',
          time_from: win.from,
          time_to: win.to,
          page_size: pageSize
        };
        if (cursor) params.cursor = cursor;

        const query = new URLSearchParams(params);
        const url = `${this.baseUrl}${path}?${query.toString()}`;
        const res = await this.requestGet(url);

        if (res.error && res.error !== '') {
          console.warn(`[Shopee] getOrderList window error: ${res.message || res.error}`);
          break;
        }

        const orders = res.response?.order_list || [];
        for (const o of orders) {
          if (o.order_sn) allOrderSns.set(o.order_sn, o);
        }

        hasNext = res.response?.more === true;
        cursor = res.response?.next_cursor || '';
        if (!cursor) hasNext = false;

        // Jeda kecil antar halaman agar tidak rate-limit
        if (hasNext) await new Promise(r => setTimeout(r, 200));
      }

      // Jeda antar window
      await new Promise(r => setTimeout(r, 300));
    }

    return Array.from(allOrderSns.values());
  }

  // 7. Mendapatkan Detail Lengkap Order (Status, Buyer, Total, Items, Escrow, Shipping)
  async getOrderDetail(shopId, accessToken, orderSnList = []) {
    if (!orderSnList || orderSnList.length === 0) return [];

    const path = '/api/v2/order/get_order_detail';
    const timestamp = Math.floor(Date.now() / 1000);
    const sId = String(shopId);
    const sign = this.generateSignature(path, timestamp, accessToken, sId);

    const query = new URLSearchParams({
      partner_id: this.partnerId,
      timestamp,
      access_token: accessToken,
      shop_id: sId,
      sign,
      order_sn_list: orderSnList.join(','),
      response_optional_fields: 'buyer_user_id,buyer_username,item_list,total_amount,order_status,shipping_carrier,actual_shipping_fee,estimated_shipping_fee,recipient_address,payment_method,escrow_amount,shopee_shipping_rebate,pay_time,create_time,ship_by_date,package_list'
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const res = await this.requestGet(url);

    if (res.error && res.error !== '') {
      throw new Error(`Shopee Order Detail Error: ${res.message || res.error}`);
    }

    return res.response?.order_list || [];
  }

  // 7b. Ambil Escrow Detail per Order dari Shopee
  async getEscrowDetail(shopId, accessToken, orderSn) {
    try {
      const path = '/api/v2/payment/get_escrow_detail';
      const timestamp = Math.floor(Date.now() / 1000);
      const sId = String(shopId);
      const sign = this.generateSignature(path, timestamp, accessToken, sId);

      const query = new URLSearchParams({
        partner_id: this.partnerId,
        timestamp,
        access_token: accessToken,
        shop_id: sId,
        sign,
        order_sn: orderSn
      });

      const url = `${this.baseUrl}${path}?${query.toString()}`;
      const res = await this.requestGet(url);
      return res.response?.order_income || null;
    } catch (e) {
      return null;
    }
  }

  // 8. Sinkronisasi Pesanan Shopee Lengkap dengan Finansial & HPP
  async syncOrders(shopId, accessToken, fallbackShopName = 'Koperasi Sahabat Anak Bangsa', days = 14) {
    const sId = String(shopId);
    const isHistorical = days > 14; // historical = skip escrow (terlalu lambat untuk ratusan pesanan)
    const orderList = await this.getOrderList(sId, accessToken, 50, days);
    if (!orderList || orderList.length === 0) return [];

    const orderSns = orderList.map(o => o.order_sn).filter(Boolean);
    let details = [];
    for (let i = 0; i < orderSns.length; i += 50) {
      const batchSns = orderSns.slice(i, i + 50);
      const batchDetails = await this.getOrderDetail(sId, accessToken, batchSns);
      details = details.concat(batchDetails);
      // Jeda antar batch detail agar tidak rate-limit
      if (i + 50 < orderSns.length) await new Promise(r => setTimeout(r, 500));
    }

    // Ambil escrow detail — skip untuk historical (terlalu lambat untuk ratusan pesanan)
    const orders = [];
    for (const d of details) {
      const escrow = isHistorical ? null : await this.getEscrowDetail(sId, accessToken, d.order_sn);

      const items = (d.item_list || []).map(it => {
        const cleanSku = it.model_sku || it.item_sku || `SKU-${it.item_id}`;
        return {
          id: `item-${it.item_id}`,
          item_id: it.item_id,
          nama_produk: it.item_name || 'Produk Pesanan',
          sku: cleanSku,
          kategori: 'Marketplace Order',
          satuan: 'PCS',
          qty: it.model_quantity_purchased || 1,
          harga: it.model_discounted_price || it.model_original_price || 0,
          subtotal: (it.model_discounted_price || it.model_original_price || 0) * (it.model_quantity_purchased || 1),
          varian: it.model_name || 'Standard',
          foto_produk: it.image_info?.image_url || ''
        };
      });

      const subtotalPesanan = items.reduce((acc, it) => acc + (Number(it.subtotal) || 0), 0);
      const shippingFee = Number(escrow?.actual_shipping_fee || d.actual_shipping_fee || d.estimated_shipping_fee || 10000);

      // Hitung fee breakdown persis seperti Laravel Order.php & PullOrdersFromShopee.php
      let marketplaceFee = 0;
      let platformFee = 0;
      let freeShipping = 0;
      let serviceFee = 0;
      let netAmount = Number(d.total_amount) || 0;

      if (escrow) {
        platformFee = Math.abs(Number(escrow.commission_fee || 0));
        freeShipping = Math.abs(Number(escrow.service_fee || 0));
        serviceFee = Math.abs(Number(escrow.seller_order_processing_fee || 0));
        
        const sellerFee = Math.abs(Number(escrow.seller_coin_cash_back || 0))
          + platformFee
          + freeShipping
          + serviceFee
          + Math.abs(Number(escrow.seller_transaction_fee || 0))
          + Math.abs(Number(escrow.ams_commission_fee || 0));

        marketplaceFee = sellerFee;
        const rawEscrow = Number(escrow.escrow_amount_after_adjustment || escrow.escrow_amount || 0);
        netAmount = rawEscrow > 0 ? rawEscrow : Math.max(0, subtotalPesanan - marketplaceFee);
      } else {
        marketplaceFee = Math.round(subtotalPesanan * 0.095);
        netAmount = Math.max(0, subtotalPesanan - marketplaceFee);
      }

      orders.push({
        id: `shopee_${d.order_sn}`,
        no_pesanan: d.order_sn,
        saluran: 'shopee',
        nama_saluran: 'Shopee Marketplace',
        nama_toko: fallbackShopName,
        nama_pembeli: d.buyer_username || `Buyer #${d.buyer_user_id || 'Shopee'}`,
        telepon: d.recipient_address?.phone || '',
        alamat: d.recipient_address?.full_address || '',
        kurir: d.shipping_carrier || 'SPX Express',
        no_resi: d.package_list?.[0]?.tracking_number || d.tracking_number || '',
        total_harga: subtotalPesanan > 0 ? subtotalPesanan : (Number(d.total_amount) || 0),
        ongkir: shippingFee,
        shipping_fee: shippingFee,
        marketplace_fee: marketplaceFee,
        fee_platform: platformFee,
        fee_free_shipping: freeShipping,
        fee_service: serviceFee,
        net_amount: netAmount,
        status_pesanan: (() => {
          const raw = String(d.order_status || '').toUpperCase();
          if (raw === 'READY_TO_SHIP' || raw === 'PROCESSED') return 'READY_TO_SHIP';
          if (raw === 'SHIPPED') return 'TO_CONFIRM_RECEIVE';
          if (raw === 'COMPLETED') return 'COMPLETED';
          if (raw === 'CANCELLED' || raw === 'IN_CANCEL') return 'CANCELLED';
          if (raw === 'UNPAID') return 'UNPAID';
          return d.order_status || 'Perlu Diproses';
        })(),
        waktu_pesanan: d.create_time ? new Date(d.create_time * 1000).toISOString() : new Date().toISOString(),
        batas_kirim: d.ship_by_date ? new Date(d.ship_by_date * 1000).toISOString() : null,
        items: items
      });
    }

    return orders;
  }

  // 9. Ambil Label Pengiriman / Cetak Resi PDF Langsung dari Shopee Open API v2
  async getShippingDocument(shopId, accessToken, orderSn, documentType = 'THERMAL_AIR_WAYBILL') {
    const sId = String(shopId);

    // Langkah 0: Dapatkan nomor resi aktif (get_tracking_number) atau atur pengiriman (ship_order) jika belum diatur
    let trackingNumber = '';
    try {
      const trackPath = '/api/v2/logistics/get_tracking_number';
      const timestamp0 = Math.floor(Date.now() / 1000);
      const sign0 = this.generateSignature(trackPath, timestamp0, accessToken, sId);
      const trackUrl = `${this.baseUrl}${trackPath}?partner_id=${this.partnerId}&timestamp=${timestamp0}&access_token=${accessToken}&shop_id=${sId}&sign=${sign0}&order_sn=${orderSn}`;
      const trackRes = await this.requestGet(trackUrl, 1);
      trackingNumber = trackRes.response?.tracking_number || '';

      // Jika belum ada resi, panggil ship_order (dropoff / pickup)
      if (!trackingNumber) {
        const shipPath = '/api/v2/logistics/ship_order';
        const shipSign = this.generateSignature(shipPath, timestamp0, accessToken, sId);
        const shipUrl = `${this.baseUrl}${shipPath}?partner_id=${this.partnerId}&timestamp=${timestamp0}&access_token=${accessToken}&shop_id=${sId}&sign=${shipSign}`;
        await this.requestPost(shipUrl, {
          order_sn: orderSn,
          dropoff: {}
        }).catch(() => {});

        // Tunggu dan ambil kembali tracking number
        await new Promise(r => setTimeout(r, 800));
        const retryTrack = await this.requestGet(trackUrl, 1).catch(() => ({}));
        trackingNumber = retryTrack.response?.tracking_number || '';
      }
    } catch (trackErr) {
      console.log(`[Shopee Logistics]: tracking info error ${orderSn}:`, trackErr.message);
    }

    // Langkah 1: Buat Permintaan Dokumen Pengiriman (create_shipping_document)
    try {
      const createPath = '/api/v2/logistics/create_shipping_document';
      const timestamp1 = Math.floor(Date.now() / 1000);
      const sign1 = this.generateSignature(createPath, timestamp1, accessToken, sId);
      const createUrl = `${this.baseUrl}${createPath}?partner_id=${this.partnerId}&timestamp=${timestamp1}&access_token=${accessToken}&shop_id=${sId}&sign=${sign1}`;
      
      const orderItemPayload = { order_sn: orderSn };
      if (trackingNumber) {
        orderItemPayload.tracking_number = trackingNumber;
      }

      await this.requestPost(createUrl, {
        order_list: [orderItemPayload],
        shipping_document_type: documentType
      });
    } catch (createErr) {
      console.log(`[Shopee Logistics]: info create_shipping_document ${orderSn}:`, createErr.message);
    }

    // Langkah 2: Tunggu dan Cek Status Dokumen (get_shipping_document_result)
    const resultPath = '/api/v2/logistics/get_shipping_document_result';
    for (let i = 0; i < 4; i++) {
      try {
        const timestamp2 = Math.floor(Date.now() / 1000);
        const sign2 = this.generateSignature(resultPath, timestamp2, accessToken, sId);
        const resultUrl = `${this.baseUrl}${resultPath}?partner_id=${this.partnerId}&timestamp=${timestamp2}&access_token=${accessToken}&shop_id=${sId}&sign=${sign2}&order_sn_list=${orderSn}`;
        
        const res = await this.requestGet(resultUrl, 1);
        const statusItem = res.response?.result_list?.[0];
        if (statusItem && statusItem.status === 'READY') {
          break;
        }
      } catch (checkErr) {
        // Abaikan
      }
      await new Promise(r => setTimeout(r, 800));
    }

    // Langkah 3: Download File PDF Resi Asli (download_shipping_document)
    const downloadPath = '/api/v2/logistics/download_shipping_document';
    const timestamp3 = Math.floor(Date.now() / 1000);
    const sign3 = this.generateSignature(downloadPath, timestamp3, accessToken, sId);
    const downloadUrl = `${this.baseUrl}${downloadPath}?partner_id=${this.partnerId}&timestamp=${timestamp3}&access_token=${accessToken}&shop_id=${sId}&sign=${sign3}`;

    let result = await this.requestBinary(downloadUrl, {
      order_list: [{ order_sn: orderSn }],
      shipping_document_type: documentType
    });

    // Jika THERMAL gagal, fallback coba NORMAL_AIR_WAYBILL (Ukuran A4)
    if (!result.isPdf && documentType === 'THERMAL_AIR_WAYBILL') {
      const fallbackResult = await this.requestBinary(downloadUrl, {
        order_list: [{ order_sn: orderSn }],
        shipping_document_type: 'NORMAL_AIR_WAYBILL'
      });
      if (fallbackResult.isPdf) {
        return fallbackResult.buffer;
      }
    }

    if (result.isPdf) {
      return result.buffer;
    }

    const errMsg = result.json?.message || result.json?.error || 'Shopee belum merilis file PDF resi untuk pesanan ini. Pastikan pesanan sudah diatur pengiriman di Shopee Seller Center.';
    throw new Error(errMsg);
  }

  // 10. Ambil Label Pengiriman / Cetak Resi PDF Masal (Batch) dari Shopee Open API v2
  async getBatchShippingDocument(shopId, accessToken, orderSnList, documentType = 'THERMAL_AIR_WAYBILL') {
    const sId = String(shopId);
    if (!orderSnList || orderSnList.length === 0) {
      throw new Error('Daftar order_sn tidak boleh kosong');
    }

    const orderListPayload = orderSnList.map(sn => ({ order_sn: sn }));

    // Langkah 1: Buat Permintaan Dokumen Pengiriman Batch (create_shipping_document)
    try {
      const createPath = '/api/v2/logistics/create_shipping_document';
      const timestamp1 = Math.floor(Date.now() / 1000);
      const sign1 = this.generateSignature(createPath, timestamp1, accessToken, sId);
      const createUrl = `${this.baseUrl}${createPath}?partner_id=${this.partnerId}&timestamp=${timestamp1}&access_token=${accessToken}&shop_id=${sId}&sign=${sign1}`;
      
      await this.requestPost(createUrl, {
        order_list: orderListPayload,
        shipping_document_type: documentType
      });
    } catch (createErr) {
      console.log(`[Shopee Logistics]: info batch create_shipping_document:`, createErr.message);
    }

    // Langkah 2: Tunggu dan Cek Status Dokumen Batch (get_shipping_document_result)
    const resultPath = '/api/v2/logistics/get_shipping_document_result';
    const orderSnParams = orderSnList.join(',');
    for (let i = 0; i < 4; i++) {
      try {
        const timestamp2 = Math.floor(Date.now() / 1000);
        const sign2 = this.generateSignature(resultPath, timestamp2, accessToken, sId);
        const resultUrl = `${this.baseUrl}${resultPath}?partner_id=${this.partnerId}&timestamp=${timestamp2}&access_token=${accessToken}&shop_id=${sId}&sign=${sign2}&order_sn_list=${orderSnParams}`;
        
        const res = await this.requestGet(resultUrl, 1);
        const resultList = res.response?.result_list || [];
        const allReady = resultList.length > 0 && resultList.every(r => r.status === 'READY');
        if (allReady) {
          break;
        }
      } catch (checkErr) {
        // Abaikan
      }
      await new Promise(r => setTimeout(r, 700));
    }

    // Langkah 3: Download File PDF Resi Asli Gabungan (download_shipping_document)
    const downloadPath = '/api/v2/logistics/download_shipping_document';
    const timestamp3 = Math.floor(Date.now() / 1000);
    const sign3 = this.generateSignature(downloadPath, timestamp3, accessToken, sId);
    const downloadUrl = `${this.baseUrl}${downloadPath}?partner_id=${this.partnerId}&timestamp=${timestamp3}&access_token=${accessToken}&shop_id=${sId}&sign=${sign3}`;

    let result = await this.requestBinary(downloadUrl, {
      order_list: orderListPayload,
      shipping_document_type: documentType
    });

    if (!result.isPdf && documentType === 'THERMAL_AIR_WAYBILL') {
      const fallbackResult = await this.requestBinary(downloadUrl, {
        order_list: orderListPayload,
        shipping_document_type: 'NORMAL_AIR_WAYBILL'
      });
      if (fallbackResult.isPdf) {
        return fallbackResult.buffer;
      }
    }

    if (result.isPdf) {
      return result.buffer;
    }

    const errMsg = result.json?.message || result.json?.error || 'Shopee belum merilis file PDF resi gabungan untuk pesanan-pesanan ini.';
    throw new Error(errMsg);
  }

  // 11. Update SKU Produk / Varian langsung di Shopee Seller Center
  async updateSku(shopId, accessToken, itemId, modelId, newSku) {
    const sku = String(newSku || '').trim();
    const sId = String(shopId || '');
    const itemNum = Number(itemId);

    if (!itemNum || itemNum <= 0) {
      throw new Error('Item ID Shopee tidak valid');
    }
    if (!sku) {
      throw new Error('SKU baru tidak boleh kosong');
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const hasModel = modelId && String(modelId) !== '0' && String(modelId) !== '' && !isNaN(Number(modelId));

    const path = hasModel ? '/api/v2/product/update_model' : '/api/v2/product/update_item';
    const sign = this.generateSignature(path, timestamp, accessToken, sId);
    const query = new URLSearchParams({
      partner_id: this.partnerId,
      timestamp,
      access_token: accessToken,
      shop_id: sId,
      sign
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const payload = hasModel
      ? { item_id: itemNum, model: [{ model_id: Number(modelId), model_sku: sku }] }
      : { item_id: itemNum, item_sku: sku };

    const res = await this.requestPost(url, payload);
    if (res.error && res.error !== '') {
      throw new Error(`Shopee Update SKU Error: ${res.message || res.error}`);
    }
    return res;
  }

  // 12. Ambil Saldo Dompet (Seller Wallet Balance) langsung dari Shopee Open API v2
  async getWalletBalance(shopId, accessToken) {
    const sId = String(shopId || '');
    const timestamp = Math.floor(Date.now() / 1000);
    const path = '/api/v2/payment/get_wallet_balance';
    const sign = this.generateSignature(path, timestamp, accessToken, sId);

    const query = new URLSearchParams({
      partner_id: String(this.partnerId),
      timestamp: String(timestamp),
      access_token: String(accessToken),
      shop_id: sId,
      sign
    });

    const url = `${this.baseUrl}${path}?${query.toString()}`;
    const res = await this.requestGet(url, 2);
    if (res.error && res.error !== '' && res.error !== 'OK') {
      throw new Error(`Shopee Wallet Balance Error: ${res.message || res.error}`);
    }
    return res.response || {};
  }

  // 13. Ambil Daftar Transaksi & Saldo Dompet (Seller Wallet) dari Shopee Open API v2
  async getWalletTransactionList(shopId, accessToken, pageSize = 100, opts = {}) {
    const sId = String(shopId || '');
    const days = Number(opts?.days || 30);
    const pageNo = Number(opts?.pageNo || 1);
    const nowTs = Math.floor(Date.now() / 1000);
    const totalFrom = opts?.dateFrom ? Number(opts.dateFrom) : (nowTs - (days * 24 * 60 * 60));
    const totalTo = opts?.dateTo ? Number(opts.dateTo) : nowTs;

    // Shopee membatasi 15 hari rentang query per request (sama seperti SyncMarketplaceWallets.php)
    const chunkSize = 15 * 24 * 3600;
    const windows = [];
    let currentStart = totalFrom;
    while (currentStart < totalTo) {
      const currentEnd = Math.min(currentStart + chunkSize - 1, totalTo);
      windows.push({ from: currentStart, to: currentEnd });
      currentStart = currentEnd + 1;
    }
    if (windows.length === 0) {
      windows.push({ from: totalFrom, to: totalTo });
    }

    const typeMap = {
      WITHDRAW: 'Penarikan Dana',
      RECONCILED: 'Pelepasan Dana Pesanan',
      ADJUSTMENT: 'Penyesuaian Saldo',
      REFUND: 'Pengembalian Dana',
      SELLER_PAY: 'Pembayaran Penjual'
    };

    const txById = new Map();
    const pad = (n) => String(n).padStart(2, '0');

    for (const win of windows) {
      const timestamp = Math.floor(Date.now() / 1000);
      const path = '/api/v2/payment/get_wallet_transaction_list';
      const sign = this.generateSignature(path, timestamp, accessToken, sId);

      const query = new URLSearchParams({
        partner_id: String(this.partnerId),
        timestamp: String(timestamp),
        access_token: String(accessToken),
        shop_id: sId,
        sign,
        page_no: String(pageNo),
        page_size: String(pageSize),
        create_time_from: String(win.from),
        create_time_to: String(win.to)
      });

      const url = `${this.baseUrl}${path}?${query.toString()}`;
      const res = await this.requestGet(url, 2);
      if (res.error && res.error !== '' && res.error !== 'OK') {
        throw new Error(`Shopee Wallet Error: ${res.message || res.error}`);
      }

      const rawList = Array.isArray(res.response?.transaction_list) ? res.response.transaction_list : [];
      for (const tx of rawList) {
        const amtRaw = Number(tx.amount || 0);
        const walletTypeRaw = String(tx.wallet_type || tx.transaction_type || '').toUpperCase();
        const txTab = String(tx.transaction_tab_type || tx.transaction_type || '').toUpperCase();
        const isOut = amtRaw < 0 || txTab.includes('WITHDRAW') || String(tx.money_flow || '').toUpperCase() === 'MONEY_OUT';
        const createTs = Number(tx.create_time || 0);
        const txDate = createTs > 0 ? new Date(createTs * 1000) : new Date();
        const formattedDate = `${txDate.getFullYear()}-${pad(txDate.getMonth() + 1)}-${pad(txDate.getDate())} ${pad(txDate.getHours())}:${pad(txDate.getMinutes())}:${pad(txDate.getSeconds())}`;
        const txId = String(tx.transaction_id || tx.order_sn || `SHP-${createTs}-${Math.abs(amtRaw)}`);
        const mappedType = typeMap[walletTypeRaw] || String(tx.wallet_type || tx.transaction_type || (isOut ? 'Penarikan' : 'Pencairan'));

        txById.set(txId, {
          transaction_id: txId,
          transaction_date: formattedDate,
          type: mappedType.slice(0, 95),
          description: String(tx.description || tx.reason || tx.order_sn || tx.transaction_type || '—'),
          amount: Math.abs(amtRaw),
          direction: amtRaw >= 0 && !isOut ? 'in' : 'out',
          current_balance: tx.current_balance !== undefined && tx.current_balance !== null ? Number(tx.current_balance) : null,
          raw_data: JSON.stringify(tx)
        });
      }
    }

    const transactions = Array.from(txById.values()).sort((a, b) =>
      String(b.transaction_date).localeCompare(String(a.transaction_date))
    );
    const latestWithBal = transactions.find((t) => t.current_balance !== null);
    return {
      balance: latestWithBal ? Number(latestWithBal.current_balance || 0) : 0,
      transactions
    };
  }
}

