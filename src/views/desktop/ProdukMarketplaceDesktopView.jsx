import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Search, 
  ArrowRight, 
  CheckCircle, 
  Trash2, 
  AlertCircle,
  Tag,
  Layers,
  Boxes,
  AlertTriangle,
  Package,
  Eye,
  X,
  CheckSquare,
  Store,
  Link2,
  UploadCloud,
  RefreshCw,
  Sparkles,
  Lock
} from 'lucide-react';
import { showConfirm, toastSuccess, toastError } from '../../utils/alert.util';
import { getActiveCompany } from '../../utils/tenant.util';
import { detectStatusOrder } from '../../utils/orderStatus.util';
import DeleteAllProductsPinModal from '../../components/DeleteAllProductsPinModal';

const STOP_WORDS = new Set(['dan', 'yang', 'size', 'pcs', 'untuk', 'the', 'set', 'pre', 'order', 'preorder', 'po', 'baju', 'seragam']);

/**
 * Cari 5 saran SKU Master terdekat berdasarkan nama produk, varian, & SKU marketplace
 */
function getSuggestedMasterProducts(item, masterOptions = []) {
  if (!item || !Array.isArray(masterOptions) || masterOptions.length === 0) return [];
  const rawText = `${item.nama_produk || ''} ${item.varian_marketplace || ''} ${item.sku_marketplace || ''}`.toLowerCase();
  const tokens = Array.from(new Set(
    rawText
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 2 && !STOP_WORDS.has(t))
  ));
  if (tokens.length === 0) return [];

  const sizeTokens = rawText
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter(t => ['xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl', '4xl', '5xl', 'all', 'jumbo'].includes(t));

  const scored = [];
  for (let i = 0; i < masterOptions.length; i++) {
    const m = masterOptions[i];
    const mSkuLow = (m.kode_sku || '').toLowerCase();
    const mNameLow = (m.nama_produk || '').toLowerCase();
    const mFull = `${mSkuLow} ${mNameLow}`;

    let score = 0;
    for (const tok of tokens) {
      if (mSkuLow.includes(tok)) score += 3;
      else if (mNameLow.includes(tok)) score += 2;
    }
    for (const sz of sizeTokens) {
      const szRegex = new RegExp(`(^|[-_\\s])${sz}($|[-_\\s])`, 'i');
      if (szRegex.test(mSkuLow)) score += 4;
      else if (szRegex.test(mFull)) score += 2;
    }
    if (score > 0) {
      scored.push({ item: m, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map(s => s.item);
}

/**
 * Searchable Master SKU Picker ringan (maksimal render 50 hasil teratas agar 5000+ SKU tetap 0ms)
 */
function MasterSkuSearchPicker({ value, masterOptions = [], onSelect, placeholder = 'Ketik SKU / nama produk master...' }) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const wrapRef = useRef(null);

  const selectedMaster = useMemo(() => {
    if (!value) return null;
    const target = String(value).trim().toLowerCase();
    return masterOptions.find(m => (m.kode_sku || '').trim().toLowerCase() === target) || null;
  }, [value, masterOptions]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return masterOptions.slice(0, 50);
    const terms = q.split(/\s+/).filter(Boolean);
    const matches = [];
    for (let i = 0; i < masterOptions.length; i++) {
      const m = masterOptions[i];
      const hay = `${m.kode_sku || ''} ${m.nama_produk || ''}`.toLowerCase();
      if (terms.every(t => hay.includes(t))) {
        matches.push(m);
        if (matches.length >= 50) break;
      }
    }
    return matches;
  }, [query, masterOptions]);

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '5px 8px',
        borderRadius: '6px',
        border: isOpen ? '1.5px solid #0284c7' : '1px solid #cbd5e1',
        backgroundColor: '#ffffff'
      }}>
        <Search size={13} color="#64748b" style={{ flexShrink: 0 }} />
        <input
          type="text"
          value={isOpen ? query : (selectedMaster ? `${selectedMaster.kode_sku} — ${selectedMaster.nama_produk}` : (value || query))}
          onFocus={() => {
            setQuery('');
            setIsOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          placeholder={placeholder}
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            fontSize: '11.5px',
            fontWeight: value ? '700' : '500',
            color: value ? '#0f172a' : '#475569',
            minWidth: 0
          }}
        />
        {value && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setQuery('');
              onSelect(null);
            }}
            title="Hapus pilihan"
            style={{
              border: 'none',
              background: 'transparent',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '2px',
              display: 'flex',
              alignItems: 'center'
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {isOpen && (
        <div style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 'calc(100% + 4px)',
          backgroundColor: '#ffffff',
          border: '1px solid #cbd5e1',
          borderRadius: '8px',
          boxShadow: '0 12px 28px rgba(15, 23, 42, 0.2)',
          zIndex: 10050,
          maxHeight: '220px',
          overflowY: 'auto',
          padding: '4px'
        }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '12px', textAlign: 'center', fontSize: '11.5px', color: '#94a3b8' }}>
              SKU / nama master tidak ditemukan
            </div>
          ) : (
            filtered.map((m) => {
              const isSelected = value && String(value).toLowerCase() === (m.kode_sku || '').toLowerCase();
              return (
                <button
                  key={m.id || m.kode_sku}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(m);
                    setIsOpen(false);
                    setQuery('');
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '6px 8px',
                    borderRadius: '5px',
                    border: 'none',
                    backgroundColor: isSelected ? '#e0f2fe' : 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '1px'
                  }}
                  onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = '#f1f5f9'; }}
                  onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontFamily: 'monospace', fontSize: '11.5px', fontWeight: '800', color: '#0284c7' }}>
                      {m.kode_sku}
                    </span>
                    <span style={{ fontSize: '10px', color: '#64748b', fontWeight: '700' }}>
                      Stok: {Number(m.stok_fisik || 0)}
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#334155', fontWeight: '600', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {m.nama_produk}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export const PRODUK_MARKETPLACE_KEY = 'ruangmarket_produk_marketplace_v1';
const PRODUK_MASTER_KEY = 'ruangmarket_produk_gamis_v4';

function formatRupiah(val) {
  return 'Rp ' + Number(val || 0).toLocaleString('id-ID');
}

async function apiUpdateProduct(id, fields) {
  const res = await fetch(`/api/marketplace/products/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields)
  });
  const json = await res.json();
  if (json.status !== 'success') throw new Error(json.message || 'Gagal memperbarui');
  return json;
}

const isMappedStatus = (status) => status === 'Sudah di Master' || status === 'Sudah Dimapping';

const FILTER_TABS = [
  { key: 'semua', color: 'blue', icon: Layers, label: 'Semua Produk' },
  { key: 'belum_dimapping', color: 'orange', icon: AlertCircle, label: 'Belum Dimapping' },
  { key: 'sudah_dimapping', color: 'green', icon: CheckCircle, label: 'Sudah Dimapping' },
  { key: 'tersedia', color: 'teal', icon: Boxes, label: 'Stok Tersedia' },
  { key: 'habis', color: 'red', icon: AlertTriangle, label: 'Stok Habis' }
];

export default function ProdukMarketplaceDesktopView({ onNavigate }) {
  const [activeCompany, setActiveCompany] = useState(getActiveCompany);
  const [search, setSearch] = useState('');
  const [filterChannel, setFilterChannel] = useState('Semua');
  const [filterToko, setFilterToko] = useState('Semua');
  const [tokoOptions, setTokoOptions] = useState([]);
  const [activeFilterTab, setActiveFilterTab] = useState('semua');
  const [filterMapping, setFilterMapping] = useState('Semua');
  const [filterStok, setFilterStok] = useState('Semua');
  const [currentPage, setCurrentPage] = useState(1);
  const [entriesPerPage, setEntriesPerPage] = useState(50);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [detailItem, setDetailItem] = useState(null);
  const [skuRemapModal, setSkuRemapModal] = useState(null);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);

  useEffect(() => {
    const handleCompanyChange = () => setActiveCompany(getActiveCompany());
    window.addEventListener('companyChange', handleCompanyChange);
    return () => window.removeEventListener('companyChange', handleCompanyChange);
  }, []);

  // Data staging produk marketplace
  const [mktProdukList, setMktProdukList] = useState([]);

  // Kumpulan SKU & daftar opsi Master Produk (diambil dari database)
  const [masterSkuSet, setMasterSkuSet] = useState(new Set());
  const [masterProductOptions, setMasterProductOptions] = useState([]);

  // Muat data master produk dan simpan set SKU + opsi dropdown pencarian
  const loadMasterSkus = () => {
    fetch('/api/marketplace/master-sku-options')
      .then(res => res.json())
      .then(json => {
        const data = Array.isArray(json) ? json : (json.data || []);
        if (Array.isArray(data)) {
          setMasterProductOptions(data);
          const skus = new Set();
          data.forEach(p => {
            const rawSku = (p.kode_sku || p.sku || '').trim().toLowerCase();
            if (rawSku) {
              skus.add(rawSku);
              const parts = rawSku.split('-');
              if (parts.length > 1) {
                skus.add(parts.slice(1).join('-'));
              }
            }
          });
          setMasterSkuSet(skus);
        }
      })
      .catch(() => {});
  };

  const [serverCounts, setServerCounts] = useState({
    semua: 0,
    belum_dimapping: 0,
    sudah_dimapping: 0,
    tersedia: 0,
    habis: 0
  });

  // Muat produk marketplace per halaman (Server-side Pagination)
  const loadMarketplaceProducts = async (page = currentPage, limit = entriesPerPage) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeCompany?.code) params.set('kode_perusahaan', activeCompany.code);
      params.set('page', page);
      params.set('limit', limit);
      if (search.trim()) params.set('search', search.trim());
      if (filterChannel !== 'Semua') params.set('channel', filterChannel);
      if (filterToko !== 'Semua') params.set('toko', filterToko);
      if (filterMapping !== 'Semua') params.set('mapping', filterMapping);
      if (activeFilterTab && activeFilterTab !== 'semua') params.set('tab', activeFilterTab);

      const res = await fetch(`/api/marketplace/products?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        if (json.status === 'success' && Array.isArray(json.data)) {
          setMktProdukList(json.data);
          const pagination = json.pagination || { total: json.data.length, totalPages: Math.ceil(json.data.length / limit) || 1 };
          setTotalCount(pagination.total);
          setTotalPages(pagination.totalPages);
          if (json.counts) {
            setServerCounts(json.counts);
          }
        }
      }
    } catch (e) {
      console.warn('Gagal memuat produk marketplace:', e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadMasterSkus();
    fetch('/api/marketplace/stores')
      .then(res => res.json())
      .then(json => {
        if (json.status === 'success' && Array.isArray(json.data)) {
          setTokoOptions(json.data);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadMarketplaceProducts(currentPage, entriesPerPage);
  }, [currentPage, entriesPerPage, search, filterChannel, filterToko, filterMapping, activeFilterTab, activeCompany?.code]);

  // Helper dinamis: produk dianggap terhubung jika sudah punya kode_sku_master, matched_master_sku, atau SKU cocok dg master
  const checkIsItemMapped = (item) => {
    if (!item) return false;
    if (item.status === 'Sudah di Master' || item.kode_sku_master || item.matched_master_sku) return true;
    const sku = (item.sku_marketplace || '').trim().toLowerCase();
    if (!sku) return false;
    const prefixSku = `${(item.company_code || activeCompany.code || 'RSG').toLowerCase()}-${sku}`;
    return masterSkuSet.has(sku) || masterSkuSet.has(prefixSku);
  };

  // ── SESUAIKAN / RAPIKAN SKU (MAPPING + PUSH UPDATE KE SHOPEE/TIKTOK) ──
  const openRemapSkuModal = (targetItems) => {
    const list = (Array.isArray(targetItems) ? targetItems : [targetItems]).filter(Boolean);
    if (list.length === 0) {
      toastError('Pilih minimal 1 produk untuk disesuaikan SKU-nya');
      return;
    }
    const rows = list.map((item) => {
      const initialMaster = item.kode_sku_master || item.matched_master_sku || '';
      return {
        id: item.id,
        item_id: item.item_id,
        channel: item.channel,
        channelName: item.channelName || (item.channel === 'shopee' ? 'Shopee' : 'TikTok'),
        shopName: item.shopName || '-',
        nama_produk: item.nama_produk || '',
        varian_marketplace: item.varian_marketplace || 'Standard',
        old_sku: item.sku_marketplace || '',
        master_sku: initialMaster,
        new_marketplace_sku: initialMaster || item.sku_marketplace || '',
        suggestions: getSuggestedMasterProducts(item, masterProductOptions)
      };
    });
    setSkuRemapModal({
      isOpen: true,
      rows,
      bulkMasterSku: '',
      bulkNewSku: '',
      isSubmitting: false,
      submitResult: null
    });
  };

  const handleUpdateRemapRow = (idx, patch) => {
    setSkuRemapModal((prev) => {
      if (!prev) return prev;
      const nextRows = [...prev.rows];
      nextRows[idx] = { ...nextRows[idx], ...patch };
      return { ...prev, rows: nextRows };
    });
  };

  const handleApplyBulkMasterSku = () => {
    setSkuRemapModal((prev) => {
      if (!prev) return prev;
      const targetMaster = (prev.bulkMasterSku || '').trim();
      const targetNew = (prev.bulkNewSku || targetMaster).trim();
      if (!targetMaster && !targetNew) {
        toastError('Pilih SKU Master atau ketik SKU tujuan terlebih dahulu');
        return prev;
      }
      const nextRows = prev.rows.map((r) => ({
        ...r,
        master_sku: targetMaster || r.master_sku,
        new_marketplace_sku: targetNew || r.new_marketplace_sku
      }));
      toastSuccess(`Diterapkan ke ${nextRows.length} baris terpilih`);
      return { ...prev, rows: nextRows };
    });
  };

  const handleSubmitRemapSku = async (pushToMarketplace = false) => {
    if (!skuRemapModal || skuRemapModal.isSubmitting) return;
    const validItems = skuRemapModal.rows
      .filter((r) => (r.master_sku && r.master_sku.trim()) || (pushToMarketplace && r.new_marketplace_sku && r.new_marketplace_sku.trim()))
      .map((r) => ({
        id: r.id,
        master_sku: (r.master_sku || '').trim(),
        new_marketplace_sku: (r.new_marketplace_sku || r.master_sku || '').trim()
      }));

    if (validItems.length === 0) {
      toastError('Pilih SKU Master tujuan minimal untuk 1 produk terlebih dahulu!');
      return;
    }

    if (pushToMarketplace) {
      const ok = await showConfirm(
        'Push Update SKU ke Toko Marketplace?',
        `Sistem akan menyimpan mapping lokal DAN mengirim perubahan SKU untuk ${validItems.length} produk langsung ke Shopee / TikTok Seller Center. Lanjutkan?`,
        'Ya, Push ke Toko',
        'Batal'
      );
      if (!ok) return;
    }

    setSkuRemapModal((prev) => prev ? { ...prev, isSubmitting: true, submitResult: null } : prev);
    try {
      const res = await fetch('/api/marketplace/products/remap-sku', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: validItems,
          push_to_marketplace: pushToMarketplace
        })
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal memproses penyesuaian SKU');
      }

      const sum = json.summary || {};
      if (pushToMarketplace) {
        if ((sum.push_failed || 0) === 0) {
          toastSuccess(`Berhasil push update SKU ke ${sum.pushed || 0} item di toko marketplace!`);
        } else {
          toastError(`Selesai: ${sum.pushed || 0} berhasil push, ${sum.push_failed || 0} gagal push (mapping lokal tetap tersimpan).`);
        }
      } else {
        toastSuccess(`Berhasil menyimpan mapping SKU untuk ${sum.mapped || validItems.length} produk!`);
      }

      setSkuRemapModal((prev) => prev ? { ...prev, isSubmitting: false, submitResult: json } : prev);
      setSelectedIds([]);
      await loadMarketplaceProducts(currentPage, entriesPerPage);
      loadMasterSkus();
    } catch (err) {
      toastError(`Gagal: ${err.message}`);
      setSkuRemapModal((prev) => prev ? { ...prev, isSubmitting: false } : prev);
    }
  };

  // Filter list by company
  const companyItems = mktProdukList;

  const tabCounts = {
    semua: serverCounts.semua || totalCount,
    belum_dimapping: serverCounts.belum_dimapping,
    sudah_dimapping: serverCounts.sudah_dimapping,
    tersedia: serverCounts.tersedia,
    habis: serverCounts.habis
  };

  const filteredItems = mktProdukList;
  const paginatedItems = mktProdukList;

  // Toggle item selection
  const toggleSelectOne = (id) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllPage = () => {
    const pageItemIds = paginatedItems.map(i => i.id);
    const allSelected = pageItemIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !pageItemIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...pageItemIds])));
    }
  };

  // Action: Salin produk marketplace MASAL ke Data Master Produk
  const handleBatchImportToMaster = async (importAll = false) => {
    if (importAll) {
      const totalUnmapped = Number(tabCounts.belum_dimapping || 0);
      if (totalUnmapped === 0) {
        toastError('Semua produk sudah terhubung ke Master Data!');
        return;
      }

      const confirmed = await showConfirm(
        'Jadikan Semua ke Master Produk?',
        `Salin semua ${totalUnmapped.toLocaleString('id-ID')} baris produk yang belum terhubung ke Data Master Produk ERP? (SKU yang sama lintas toko otomatis digabung menjadi 1 SKU unik di Master).`,
        'Ya, Salin Semua Sekarang',
        'Batal'
      );
      if (!confirmed) return;

      setIsBatchProcessing(true);
      try {
        const res = await fetch('/api/marketplace/products/import-all-to-master', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kode_perusahaan: activeCompany?.code || '',
            channel: filterChannel,
            toko: filterToko,
            search: search.trim()
          })
        });
        const json = await res.json();
        if (!res.ok || json.status !== 'success') {
          throw new Error(json.message || `Gagal memproses import massal (HTTP ${res.status})`);
        }

        try { localStorage.removeItem(PRODUK_MASTER_KEY); } catch (e) {}
        window.dispatchEvent(new Event('storage'));
        setSelectedIds([]);
        loadMasterSkus();
        setCurrentPage(1);
        await loadMarketplaceProducts(1, entriesPerPage);

        toastSuccess(`Berhasil! ${Number(json.inserted_master || 0).toLocaleString('id-ID')} SKU unik baru ditambahkan ke Master Produk (dari ${Number(json.total_unmapped_rows || 0).toLocaleString('id-ID')} baris marketplace).`);
      } catch (e) {
        toastError(`Gagal proses masal: ${e.message}`);
      } finally {
        setIsBatchProcessing(false);
      }
      return;
    }

    const unmappedList = companyItems.filter(
      item => selectedIds.includes(item.id) && !checkIsItemMapped(item)
    );

    if (unmappedList.length === 0) {
      toastError('Semua produk terpilih sudah terhubung ke Master Data!');
      return;
    }

    const confirmed = await showConfirm(
      'Jadikan Master Produk Terpilih?',
      `Salin ${unmappedList.length} produk terpilih ke Data Master Produk ERP?`,
      'Ya, Salin Massal',
      'Batal'
    );
    if (!confirmed) return;

    setIsBatchProcessing(true);
    try {
      const savedMaster = localStorage.getItem(PRODUK_MASTER_KEY);
      const masterList = savedMaster ? JSON.parse(savedMaster) : [];
      let currentMaxId = masterList.length > 0 ? Math.max(...masterList.map(p => Number(p.id) || 0)) : 0;

      const newProducts = unmappedList.map((item, idx) => {
        const nextId = currentMaxId + idx + 1;
        return {
          id: nextId,
          company_code: item.company_code || activeCompany.code || 'RSG',
          nama_produk: item.nama_produk,
          sku: (item.sku_marketplace || '').trim() || `PRD-${nextId}`,
          barcode: `899${String(1000 + nextId)}`,
          kategori: 'Gamis Casual',
          tipe_set: 'Single',
          status_order: detectStatusOrder(item.nama_produk, item.sku_marketplace),
          varian: item.varian_marketplace || 'All Size',
          stok: item.stok_marketplace,
          min_stok: 10,
          satuan: 'PCS',
          harga_beli: Math.round(Number(item.harga_jual || 0) * 0.65),
          harga_jual: item.harga_jual,
          estimasi_kain: 'Kain Drill / Ripstop Standar',
          panjang_kain_cm: 220,
          harga_kain_cm: 180,
          foto_produk: item.foto_produk || '',
          source: `${item.channelName || item.channel} (${item.shopName || ''})`
        };
      });

      const targetIds = unmappedList.map(i => i.id);

      // Simpan langsung ke database MySQL produk_master via /api/marketplace/master
      // Bagi per batch 200 item agar payload JSON tidak terlalu besar dan tidak kena batasan Nginx/Node
      const batchPayloadChunk = 200;
      for (let i = 0; i < newProducts.length; i += batchPayloadChunk) {
        const subChunk = newProducts.slice(i, i + batchPayloadChunk);
        const masterRes = await fetch('/api/marketplace/master', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(subChunk.map(p => ({
            kode_perusahaan: p.company_code,
            kode_sku: p.sku,
            nama_produk: p.nama_produk,
            kategori: p.kategori,
            satuan: p.satuan,
            harga_jual: p.harga_jual,
            harga_modal: p.harga_beli,
            stok_fisik: p.stok,
            status: 'Aktif',
            status_order: p.status_order
          })))
        });

        const contentType = masterRes.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          const text = await masterRes.text();
          throw new Error(`Server mengembalikan respon bukan JSON (HTTP ${masterRes.status}). Pastikan backend pm2 sudah direstart.`);
        }

        const masterJson = await masterRes.json();
        if (!masterRes.ok || masterJson.status !== 'success') {
          throw new Error(masterJson.message || `Gagal menyimpan ke database (HTTP ${masterRes.status})`);
        }
      }

      // Bersihkan cache localStorage secara aman tanpa crash quota
      try {
        localStorage.removeItem(PRODUK_MASTER_KEY);
      } catch (e) {}

      window.dispatchEvent(new Event('storage'));

      // Update di state
      setMktProdukList(prev => prev.map(p => targetIds.includes(p.id) ? { ...p, status: 'Sudah di Master' } : p));

      // Update di database MySQL
      await fetch('/api/marketplace/products/batch-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targetIds, status: 'Sudah di Master' })
      });

      loadMasterSkus();
      toastSuccess(`Berhasil menyalin ${newProducts.length} produk ke Master Data ERP & MySQL!`);
      setSelectedIds([]);
    } catch (e) {
      toastError(`Gagal proses masal: ${e.message}`);
    } finally {
      setIsBatchProcessing(false);
    }
  };

  // Action: Salin produk marketplace terpilih ke Data Master Produk
  const handleImportToMaster = async (item) => {
    const confirmed = await showConfirm(
      'Salin ke Master Produk?',
      `Masukkan "${item.nama_produk}" ke Data Master Produk ERP? Anda dapat melengkapi rincian kain setelah disalin.`,
      'Ya, Masukkan ke Master',
      'Batal'
    );
    if (!confirmed) return;

    try {
      const savedMaster = localStorage.getItem(PRODUK_MASTER_KEY);
      const masterList = savedMaster ? JSON.parse(savedMaster) : [];
      const nextId = masterList.length > 0 ? Math.max(...masterList.map(p => p.id)) + 1 : 1;

      const newMasterProduct = {
        id: nextId,
        company_code: item.company_code || activeCompany.code || 'RSG',
        nama_produk: item.nama_produk,
        sku: (item.sku_marketplace || '').trim() || `PRD-${nextId}`,
        barcode: `899${String(1000 + nextId)}`,
        kategori: 'Gamis Casual',
        tipe_set: 'Single',
        status_order: detectStatusOrder(item.nama_produk, item.sku_marketplace),
        varian: item.varian_marketplace || 'All Size',
        stok: item.stok_marketplace,
        min_stok: 10,
        satuan: 'PCS',
        harga_beli: Math.round(item.harga_jual * 0.65),
        harga_jual: item.harga_jual,
        estimasi_kain: 'Kain Drill / Ripstop Standar',
        panjang_kain_cm: 220,
        harga_kain_cm: 180,
        foto_produk: item.foto_produk || '',
        source: `${item.channelName} (${item.shopName})`
      };

      localStorage.setItem(PRODUK_MASTER_KEY, JSON.stringify([newMasterProduct, ...masterList]));
      window.dispatchEvent(new Event('storage'));

      // Simpan langsung ke database MySQL produk_master
      const masterRes = await fetch('/api/marketplace/master', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kode_perusahaan: newMasterProduct.company_code,
          kode_sku: newMasterProduct.sku,
          nama_produk: newMasterProduct.nama_produk,
          kategori: newMasterProduct.kategori,
          satuan: newMasterProduct.satuan,
          harga_jual: newMasterProduct.harga_jual,
          harga_modal: newMasterProduct.harga_beli,
          stok_fisik: newMasterProduct.stok,
          status: 'Aktif',
          status_order: newMasterProduct.status_order
        })
      });

      const masterJson = await masterRes.json();
      if (!masterRes.ok || masterJson.status !== 'success') {
        throw new Error(masterJson.message || `Gagal menyimpan ke database (HTTP ${masterRes.status})`);
      }

      // Update status staging (state + database)
      setMktProdukList(prev => prev.map(p => p.id === item.id ? { ...p, status: 'Sudah di Master' } : p));
      apiUpdateProduct(item.id, { status: 'Sudah di Master' }).catch(() => {});
      loadMasterSkus();

      toastSuccess(`Produk "${item.nama_produk}" berhasil disalin ke Data Master Produk & MySQL!`);
    } catch (e) {
      toastError(`Gagal: ${e.message}`);
    }
  };

  const handleDelete = async (id, name) => {
    const confirmed = await showConfirm('Hapus dari Antrian?', `Hapus "${name}" dari staging produk marketplace?`, 'Ya, Hapus', 'Batal');
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/marketplace/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.status !== 'success') throw new Error(json.message || 'Gagal menghapus');
      setMktProdukList(prev => prev.filter(p => p.id !== id));
      toastSuccess('Produk dihapus dari antrian');
    } catch (e) {
      toastError(`Gagal menghapus: ${e.message}`);
    }
  };

  const changeTab = (key) => {
    setActiveFilterTab(key);
    setCurrentPage(1);
  };

  const channelClass = (channel) =>
    channel === 'shopee' ? 'pm-channel--shopee' : channel === 'tiktok' ? 'pm-channel--tiktok' : 'pm-channel--other';

  const stockClass = (stok) =>
    stok > 10 ? 'pm-stock--ok' : stok > 0 ? 'pm-stock--low' : 'pm-stock--out';

  return (
    <div className="pm-page">
      
      {/* 1. HEADER CARD */}
      <div className="pm-header">
        <div className="pm-header-left">
          <div className="pm-header-icon">
            <Boxes size={20} />
          </div>
          <div>
            <div className="pm-header-title-row">
              <h1 className="pm-title">Data Induk Produk Marketplace & Varian Stok</h1>
              <span className="pm-company-badge">{activeCompany.code}</span>
            </div>
            <p className="pm-subtitle">
              Hasil sinkronisasi marketplace ({(tabCounts.semua || totalCount).toLocaleString('id-ID')} produk). Kelola katalog staging sebelum disalin ke Master Data ERP
            </p>
          </div>
        </div>

        {/* Global Action: Tombol Jadikan Master Produk Massal + Hapus Semua */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {tabCounts.belum_dimapping > 0 && (
            <button
              type="button"
              className="btn btn-success"
              style={{
                padding: '7px 14px',
                fontSize: '12px',
                fontWeight: '800',
                boxShadow: '0 2px 6px rgba(16, 185, 129, 0.35)'
              }}
              onClick={() => handleBatchImportToMaster(true)}
              disabled={isBatchProcessing}
              title="Salin SEMUA produk yang belum terhubung ke Master Data ERP sekaligus"
            >
              <ArrowRight size={14} />
              <span>{isBatchProcessing ? 'Memproses...' : `Jadikan Semua ke Master (${tabCounts.belum_dimapping})`}</span>
            </button>
          )}
          <button
            type="button"
            className="btn"
            style={{
              padding: '7px 13px',
              fontSize: '12px',
              fontWeight: '800',
              backgroundColor: '#dc2626',
              color: '#ffffff',
              border: '1px solid rgba(255,255,255,0.28)',
              boxShadow: '0 2px 6px rgba(185, 28, 28, 0.35)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
            onClick={() => setShowDeleteAllModal(true)}
            disabled={isBatchProcessing}
            title="Hapus semua produk marketplace dan/atau master produk (memerlukan PIN)"
          >
            <Trash2 size={14} />
            <Lock size={12} />
            <span>Hapus Semua</span>
          </button>
        </div>
      </div>

      {/* 2. FILTER TABS */}
      <div className="pm-tabs">
        {FILTER_TABS.map(({ key, color, icon: Icon, label }) => (
          <button
            key={key}
            type="button"
            className={`pm-tab pm-tab--${color}${activeFilterTab === key ? ' active' : ''}`}
            onClick={() => changeTab(key)}
          >
            <Icon size={13} />
            <span>{label} ({tabCounts[key]})</span>
          </button>
        ))}
      </div>

      {/* 3. FILTER CONTROLS BAR */}
      <div className="pm-filterbar">
        <div className="pm-search">
          <Search size={14} className="pm-search-icon" />
          <input
            type="text"
            className="pm-search-input"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
            placeholder="Cari nama produk Shopee/TikTok, SKU, varian, toko, item ID..."
          />
        </div>

        {/* Filter Saluran */}
        <select
          className="pm-select pm-select--channel"
          value={filterChannel}
          onChange={(e) => { setFilterChannel(e.target.value); setCurrentPage(1); }}
        >
          <option value="Semua">Semua Saluran</option>
          <option value="shopee">Shopee Marketplace</option>
          <option value="tiktok">TikTok Shop</option>
        </select>

        {/* Filter Toko Marketplace */}
        <select
          className="pm-select pm-select--store"
          value={filterToko}
          onChange={(e) => { setFilterToko(e.target.value); setCurrentPage(1); }}
          style={{ minWidth: '160px', fontWeight: '600' }}
        >
          <option value="Semua">🏬 Semua Toko</option>
          {tokoOptions.map((st, sIdx) => (
            <option key={sIdx} value={`${st.channel}|${st.shopName || st.shopId}`}>
              {st.channelName || (st.channel === 'shopee' ? 'Shopee' : 'TikTok')}: {st.shopName}
            </option>
          ))}
        </select>

        {/* Filter Status Mapping */}
        <select
          className="pm-select pm-select--mapping"
          value={filterMapping}
          onChange={(e) => { setFilterMapping(e.target.value); setCurrentPage(1); }}
        >
          <option value="Semua">Semua Status</option>
          <option value="Belum Dimapping">Belum Dimapping</option>
          <option value="Sudah Dimapping">Sudah Dimapping</option>
        </select>

        {/* Filter Stok */}
        <select
          className="pm-select pm-select--stok"
          value={filterStok}
          onChange={(e) => { setFilterStok(e.target.value); setCurrentPage(1); }}
        >
          <option value="Semua">Semua Stok</option>
          <option value="Tersedia">Stok Tersedia</option>
          <option value="Habis">Stok Habis</option>
        </select>

        {/* Entries Per Page */}
        <select
          className="pm-select pm-select--rows"
          value={entriesPerPage}
          onChange={(e) => { setEntriesPerPage(Number(e.target.value)); setCurrentPage(1); }}
        >
          <option value={10}>10 Baris</option>
          <option value={25}>25 Baris</option>
          <option value={50}>50 Baris</option>
          <option value={100}>100 Baris</option>
        </select>
      </div>

      {/* BATCH ACTION BAR (MUNCUL KETIKA ADA ITEM YANG DICENTANG) */}
      {selectedIds.length > 0 && (
        <div className="pm-batch-bar">
          <div className="pm-batch-info">
            <CheckSquare size={16} />
            <span>{selectedIds.length} produk terpilih</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{
                backgroundColor: '#7c3aed',
                color: '#ffffff',
                border: '1px solid #6d28d9',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
              onClick={() => {
                const picked = companyItems.filter(i => selectedIds.includes(i.id));
                openRemapSkuModal(picked);
              }}
              disabled={isBatchProcessing}
              title="Sesuaikan SKU produk terpilih (Mapping Master & Push Update SKU ke Shopee/TikTok)"
            >
              <Link2 size={13} />
              <span>Sesuaikan SKU Terpilih ({selectedIds.length})</span>
            </button>
            <button
              type="button"
              className="btn btn-success btn-sm"
              onClick={() => handleBatchImportToMaster(false)}
              disabled={isBatchProcessing}
            >
              <ArrowRight size={13} />
              <span>{isBatchProcessing ? 'Memproses...' : 'Jadikan Master Produk Terpilih'}</span>
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setSelectedIds([])}
              disabled={isBatchProcessing}
              title="Batalkan pilihan checklist"
            >
              <X size={13} />
              <span>Batal Pilih</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. DATA TABLE */}
      <div className="pm-table-card">
        <div className="pm-table-scroll">
          <table className="pm-table">
            <thead>
              <tr>
                <th className="pm-col-check">
                  <input
                    type="checkbox"
                    checked={paginatedItems.length > 0 && paginatedItems.every(i => selectedIds.includes(i.id))}
                    onChange={toggleSelectAllPage}
                    style={{ cursor: 'pointer' }}
                    title="Pilih Semua di Halaman Ini"
                  />
                </th>
                <th className="pm-col-no">NO</th>
                <th>NAMA PRODUK & SKU MARKETPLACE</th>
                <th>TOKO & SALURAN</th>
                <th>VARIAN & SPESIFIKASI STOK</th>
                <th className="pm-col-center">JUMLAH STOK</th>
                <th className="pm-col-right">HARGA JUAL</th>
                <th className="pm-col-center">STATUS MAPPING</th>
                <th className="pm-col-aksi" style={{ minWidth: '122px' }}>AKSI</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan="9" className="pm-empty">
                    <Package size={32} className="pm-empty-icon" />
                    <div className="pm-empty-title">Tidak ada produk di antrian staging</div>
                    <div className="pm-empty-desc">
                      {companyItems.length === 0 
                        ? 'Tarik produk dari Shopee/TikTok API lewat halaman Daftar Toko.' 
                        : 'Coba ubah kata kunci pencarian atau reset filter di atas.'}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedItems.map((item, index) => {
                  const stockNum = Number(item.stok_marketplace) || 0;
                  const isMapped = checkIsItemMapped(item);
                  const isSelected = selectedIds.includes(item.id);
                  const rowNumber = (currentPage - 1) * entriesPerPage + index + 1;

                  return (
                    <tr key={item.id} style={{ backgroundColor: isSelected ? '#f0fdf4' : undefined }}>
                      <td className="pm-col-check">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(item.id)}
                          style={{ cursor: 'pointer' }}
                        />
                      </td>
                      <td className="pm-cell-no">{rowNumber}</td>

                      <td className="pm-cell-produk">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {item.foto_produk ? (
                            <img 
                              src={item.foto_produk} 
                              alt={item.nama_produk} 
                              style={{ width: '38px', height: '38px', objectFit: 'cover', borderRadius: '6px', border: '1px solid #cbd5e1', flexShrink: 0 }}
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                            />
                          ) : (
                            <div style={{ width: '38px', height: '38px', borderRadius: '6px', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', flexShrink: 0 }}>
                              <Package size={18} />
                            </div>
                          )}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="pm-produk-nama">{item.nama_produk}</div>
                            <div className="pm-produk-meta">
                              <span className="pm-produk-sku">{item.sku_marketplace}</span>
                              <span className="pm-produk-dot">•</span>
                              <span className="pm-produk-item">Item ID: <code>{item.item_id}</code></span>
                            </div>
                            {item.matched_master_sku && item.matched_master_sku.toLowerCase() !== (item.sku_marketplace || '').toLowerCase() && (
                              <div style={{ marginTop: '3px' }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: '#ecfdf5',
                                  border: '1px solid #a7f3d0',
                                  color: '#047857',
                                  fontSize: '10px',
                                  fontWeight: '800',
                                  fontFamily: 'monospace'
                                }}>
                                  → Master: {item.matched_master_sku}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="pm-cell-nowrap">
                        <div className="pm-channel-row">
                          <span className={`pm-channel ${channelClass(item.channel)}`}>
                            {item.channelName || (item.channel === 'shopee' ? 'Shopee Marketplace' : 'TikTok Shop')}
                          </span>
                        </div>
                        <div className="pm-shop-name">{item.shopName}</div>
                      </td>

                      <td>
                        <div className="pm-varian-row">
                          <Tag size={11} className="pm-varian-icon" />
                          <span className="pm-varian-text">{item.varian_marketplace || 'Standard'}</span>
                        </div>
                        <div className="pm-varian-sync">Ditarik: {item.syncedAt || '-'}</div>
                      </td>

                      <td className="pm-col-center">
                        <span className={`pm-stock ${stockClass(stockNum)}`}>{stockNum} PCS</span>
                      </td>

                      <td className="pm-harga">{formatRupiah(item.harga_jual)}</td>

                      <td className="pm-col-center">
                        <span className={`pm-status ${isMapped ? 'pm-status--mapped' : 'pm-status--unmapped'}`}>
                          {isMapped ? 'Sudah di Master' : 'Belum Dimapping'}
                        </span>
                      </td>

                      <td className="pm-col-center">
                        <div className="pm-actions">
                          <button
                            type="button"
                            className="btn-aksi btn-aksi--success"
                            title={isMapped ? 'Sudah ada di Master Data' : 'Salin ke Master Data Produk'}
                            disabled={isMapped}
                            onClick={() => handleImportToMaster(item)}
                          >
                            <ArrowRight size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-aksi"
                            style={{
                              backgroundColor: '#f5f3ff',
                              color: '#7c3aed',
                              border: '1px solid #c4b5fd'
                            }}
                            title="Sesuaikan / Rapikan SKU (Mapping & Push ke Toko)"
                            onClick={() => openRemapSkuModal([item])}
                          >
                            <Link2 size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-aksi btn-aksi--info"
                            title="Lihat Detail Produk Lengkap"
                            onClick={() => setDetailItem(item)}
                          >
                            <Eye size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-aksi btn-aksi--danger"
                            title="Hapus Produk"
                            onClick={() => handleDelete(item.id, item.nama_produk)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* PAGING FOOTER */}
        <div className="pm-paging">
          <div>
            Menampilkan <strong>{filteredItems.length === 0 ? 0 : (currentPage - 1) * entriesPerPage + 1}</strong> sampai <strong>{Math.min(currentPage * entriesPerPage, totalCount)}</strong> dari <strong>{totalCount.toLocaleString('id-ID')}</strong> produk
          </div>

          <div className="pm-paging-nav">
            <button
              type="button"
              className="pm-page-btn"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            >
              Sebelumnya
            </button>
            <span className="pm-page-info">{currentPage} / {totalPages}</span>
            <button
              type="button"
              className="pm-page-btn"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            >
              Selanjutnya
            </button>
          </div>
        </div>
      </div>

      {/* MODAL DETAIL PRODUK (MENARIK & LENGKAP) */}
      {detailItem && (
        <div className="pm-modal-overlay" onClick={() => setDetailItem(null)}>
          <div className="pm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pm-modal-header" style={{ background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)', color: '#ffffff' }}>
              <h3 className="pm-modal-title" style={{ color: '#ffffff' }}>
                <Eye size={18} /> Detail Produk Marketplace
              </h3>
              <button type="button" className="pm-modal-close" onClick={() => setDetailItem(null)} style={{ color: '#ffffff' }}>
                <X size={18} />
              </button>
            </div>
            
            <div className="pm-modal-body">
              {/* Product Title Card */}
              <div className="pm-detail-box">
                <div className="pm-detail-name">{detailItem.nama_produk}</div>
                <div className="pm-detail-chips">
                  <span className={`pm-channel ${channelClass(detailItem.channel)}`}>
                    {detailItem.channelName || detailItem.channel}
                  </span>
                  <span className={`pm-status ${isMappedStatus(detailItem.status) ? 'pm-status--mapped' : 'pm-status--unmapped'}`}>
                    {detailItem.status || 'Belum Dimapping'}
                  </span>
                  <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '600' }}>
                    Toko: <strong>{detailItem.shopName || '-'}</strong>
                  </span>
                </div>
              </div>

              {/* Stat Highlight: Harga Jual & Stok */}
              <div className="pm-detail-stats">
                <div className="pm-detail-stat-card pm-detail-stat-card--price">
                  <span style={{ fontSize: '11px', fontWeight: '700', color: '#15803d', textTransform: 'uppercase' }}>Harga Jual</span>
                  <span style={{ fontSize: '18px', fontWeight: '800', color: '#166534', marginTop: '2px' }}>
                    {formatRupiah(detailItem.harga_jual)}
                  </span>
                </div>
                <div className="pm-detail-stat-card pm-detail-stat-card--stock">
                  <span style={{ fontSize: '11px', fontWeight: '700', color: '#0369a1', textTransform: 'uppercase' }}>Stok Marketplace</span>
                  <span style={{ fontSize: '18px', fontWeight: '800', color: '#075985', marginTop: '2px' }}>
                    {Number(detailItem.stok_marketplace) || 0} PCS
                  </span>
                </div>
              </div>

              {/* Detail Attribute Grid */}
              <div className="pm-detail-grid">
                <div>
                  <span className="pm-detail-label">SKU Marketplace</span>
                  <span className="pm-detail-value" style={{ color: '#0284c7' }}>{detailItem.sku_marketplace || '-'}</span>
                </div>
                <div>
                  <span className="pm-detail-label">Item ID Saluran</span>
                  <span className="pm-detail-value"><code>{detailItem.item_id}</code></span>
                </div>
                <div>
                  <span className="pm-detail-label">Varian / Model</span>
                  <span className="pm-detail-value">{detailItem.varian_marketplace || 'Standard'}</span>
                </div>
                <div>
                  <span className="pm-detail-label">Waktu Terakhir Ditarik</span>
                  <span className="pm-detail-value">{detailItem.syncedAt || '-'}</span>
                </div>
              </div>
            </div>

            <div className="pm-modal-footer">
              <button
                type="button"
                className="btn"
                style={{ backgroundColor: '#7c3aed', color: '#ffffff', border: '1px solid #6d28d9' }}
                onClick={() => {
                  const target = detailItem;
                  setDetailItem(null);
                  openRemapSkuModal([target]);
                }}
              >
                <Link2 size={14} />
                <span>Sesuaikan SKU</span>
              </button>
              {!checkIsItemMapped(detailItem) && (
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={() => {
                    handleImportToMaster(detailItem);
                    setDetailItem(null);
                  }}
                >
                  <ArrowRight size={14} />
                  <span>Jadikan Master Produk</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => setDetailItem(null)}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SESUAIKAN & RAPIKAN SKU (SINGLE & MASSAL ANTAR TOKO) */}
      {skuRemapModal?.isOpen && (() => {
        const isBulk = skuRemapModal.rows.length > 1;
        const resultData = skuRemapModal.submitResult;

        return (
          <div
            className="pm-modal-overlay"
            style={{ zIndex: 10020 }}
            onClick={() => !skuRemapModal.isSubmitting && setSkuRemapModal(null)}
          >
            <div
              className="pm-modal"
              style={{
                maxWidth: isBulk ? '1040px' : '640px',
                maxHeight: '90vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'visible'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div
                className="pm-modal-header"
                style={{
                  background: 'linear-gradient(135deg, #5b21b6 0%, #7c3aed 100%)',
                  color: '#ffffff',
                  borderTopLeftRadius: '10px',
                  borderTopRightRadius: '10px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Link2 size={18} />
                  <div>
                    <h3 className="pm-modal-title" style={{ color: '#ffffff', fontSize: '14.5px' }}>
                      {isBulk
                        ? `Sesuaikan & Rapikan SKU Massal (${skuRemapModal.rows.length} Produk)`
                        : 'Sesuaikan & Rapikan SKU Produk'}
                    </h3>
                    <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.85)', marginTop: '1px' }}>
                      Jodohkan ke SKU Master ERP & opsional push ubah SKU langsung ke Shopee / TikTok Seller Center
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="pm-modal-close"
                  disabled={skuRemapModal.isSubmitting}
                  onClick={() => setSkuRemapModal(null)}
                  style={{ color: '#ffffff' }}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Body */}
              <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1 }}>
                {/* Panel Hasil Eksekusi */}
                {resultData && (
                  <div style={{
                    marginBottom: '14px',
                    padding: '12px 14px',
                    borderRadius: '8px',
                    border: (resultData.summary?.push_failed || 0) > 0 ? '1px solid #fed7aa' : '1px solid #86efac',
                    backgroundColor: (resultData.summary?.push_failed || 0) > 0 ? '#fff7ed' : '#f0fdf4'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                      <div style={{ fontWeight: '800', fontSize: '12.5px', color: '#0f172a' }}>
                        Ringkasan Proses Penyesuaian SKU
                      </div>
                      <div style={{ display: 'flex', gap: '8px', fontSize: '11px', fontWeight: '700' }}>
                        <span style={{ color: '#047857' }}>✓ Mapping Lokal: {resultData.summary?.mapped || 0}</span>
                        <span style={{ color: '#0284c7' }}>☁ Push Toko Berhasil: {resultData.summary?.pushed || 0}</span>
                        {(resultData.summary?.push_failed || 0) > 0 && (
                          <span style={{ color: '#dc2626' }}>✕ Gagal Push: {resultData.summary.push_failed}</span>
                        )}
                      </div>
                    </div>
                    {(resultData.results || []).some(r => r.error) && (
                      <div style={{ maxHeight: '130px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
                        {resultData.results.filter(r => r.error).map((r, rIdx) => (
                          <div key={rIdx} style={{
                            fontSize: '11px',
                            color: '#991b1b',
                            backgroundColor: '#fef2f2',
                            border: '1px solid #fecaca',
                            borderRadius: '5px',
                            padding: '4px 8px'
                          }}>
                            <strong>[{r.nama_toko || r.saluran}] {r.old_sku || r.nama_produk}:</strong> {r.error}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Bulk Mode Shortcut Bar */}
                {isBulk && (
                  <div style={{
                    backgroundColor: '#f5f3ff',
                    border: '1px solid #ddd6fe',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    marginBottom: '12px'
                  }}>
                    <div style={{ fontSize: '11.5px', fontWeight: '800', color: '#5b21b6', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <Sparkles size={13} />
                      <span>Shortcut Massal: Terapkan 1 SKU Master ke Semua {skuRemapModal.rows.length} Baris Terpilih</span>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <div style={{ flex: 2, minWidth: '240px' }}>
                        <MasterSkuSearchPicker
                          value={skuRemapModal.bulkMasterSku}
                          masterOptions={masterProductOptions}
                          placeholder="Cari & pilih 1 SKU Master untuk diterapkan ke semua..."
                          onSelect={(m) => {
                            setSkuRemapModal((prev) => prev ? {
                              ...prev,
                              bulkMasterSku: m ? m.kode_sku : '',
                              bulkNewSku: m ? m.kode_sku : ''
                            } : prev);
                          }}
                        />
                      </div>
                      <input
                        type="text"
                        value={skuRemapModal.bulkNewSku}
                        onChange={(e) => setSkuRemapModal((prev) => prev ? { ...prev, bulkNewSku: e.target.value } : prev)}
                        placeholder="SKU baru untuk toko (opsional)"
                        style={{
                          flex: 1,
                          minWidth: '160px',
                          padding: '6px 9px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          fontSize: '11.5px',
                          fontFamily: 'monospace',
                          fontWeight: '700'
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleApplyBulkMasterSku}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: '#7c3aed',
                          color: '#ffffff',
                          fontSize: '11.5px',
                          fontWeight: '700',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        Terapkan ke Semua Baris
                      </button>
                    </div>
                  </div>
                )}

                {/* Single Mode Form vs Bulk Mode Table */}
                {!isBulk ? (() => {
                  const row = skuRemapModal.rows[0];
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {/* Info Produk Marketplace */}
                      <div className="pm-detail-box" style={{ marginBottom: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                          <span className={`pm-channel ${channelClass(row.channel)}`}>
                            {row.channelName} • {row.shopName}
                          </span>
                          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '700' }}>
                            Varian: <strong>{row.varian_marketplace}</strong>
                          </span>
                        </div>
                        <div className="pm-detail-name" style={{ fontSize: '13.5px', marginBottom: '6px' }}>{row.nama_produk}</div>
                        <div style={{ fontSize: '11.5px', color: '#475569' }}>
                          SKU Toko Saat Ini:{' '}
                          <code style={{ backgroundColor: '#fff1f2', color: '#be123c', padding: '2px 6px', borderRadius: '4px', fontWeight: '800' }}>
                            {row.old_sku || '(Kosong)'}
                          </code>
                        </div>
                      </div>

                      {/* Saran SKU Master Terdekat */}
                      {row.suggestions && row.suggestions.length > 0 && (
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: '800', color: '#475569', marginBottom: '5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Sparkles size={12} color="#7c3aed" />
                            <span>Saran SKU Master Terdekat (Klik untuk langsung pakai):</span>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                            {row.suggestions.map((sug) => {
                              const active = row.master_sku === sug.kode_sku;
                              return (
                                <button
                                  key={sug.kode_sku}
                                  type="button"
                                  onClick={() => handleUpdateRemapRow(0, {
                                    master_sku: sug.kode_sku,
                                    new_marketplace_sku: sug.kode_sku
                                  })}
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '6px',
                                    border: active ? '1.5px solid #7c3aed' : '1px solid #cbd5e1',
                                    backgroundColor: active ? '#f5f3ff' : '#f8fafc',
                                    color: active ? '#5b21b6' : '#334155',
                                    fontSize: '11px',
                                    fontWeight: '700',
                                    cursor: 'pointer',
                                    textAlign: 'left'
                                  }}
                                  title={sug.nama_produk}
                                >
                                  <span style={{ fontFamily: 'monospace', color: '#0284c7' }}>{sug.kode_sku}</span>
                                  <span style={{ marginLeft: '5px', fontWeight: '500', color: '#64748b' }}>
                                    — {sug.nama_produk.length > 36 ? `${sug.nama_produk.slice(0, 36)}...` : sug.nama_produk}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Pilih SKU Master Tujuan */}
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: '800', color: '#0f172a', marginBottom: '5px' }}>
                          1. Pilih SKU Master Tujuan (ERP RuangMarket):
                        </label>
                        <MasterSkuSearchPicker
                          value={row.master_sku}
                          masterOptions={masterProductOptions}
                          onSelect={(m) => handleUpdateRemapRow(0, {
                            master_sku: m ? m.kode_sku : '',
                            new_marketplace_sku: m ? m.kode_sku : row.new_marketplace_sku
                          })}
                        />
                      </div>

                      {/* SKU Baru untuk Marketplace */}
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: '800', color: '#0f172a', marginBottom: '5px' }}>
                          2. SKU Baru untuk Marketplace (hanya dipakai jika klik Push ke Toko):
                        </label>
                        <input
                          type="text"
                          value={row.new_marketplace_sku}
                          onChange={(e) => handleUpdateRemapRow(0, { new_marketplace_sku: e.target.value })}
                          placeholder="Masukkan kode SKU baru untuk Seller Center..."
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '12.5px',
                            fontFamily: 'monospace',
                            fontWeight: '700',
                            color: '#0f172a',
                            boxSizing: 'border-box'
                          }}
                        />
                        <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '4px' }}>
                          Tips: Jika produk sedang terkunci promo / Flash Sale di Shopee/TikTok, gunakan <strong>Simpan Mapping Saja</strong> — stok & order tetap tersambung ke Master.
                        </div>
                      </div>
                    </div>
                  );
                })() : (
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'visible' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #cbd5e1', color: '#475569', fontSize: '10.5px', textTransform: 'uppercase' }}>
                          <th style={{ padding: '7px 8px', textAlign: 'left' }}>Toko & Produk</th>
                          <th style={{ padding: '7px 8px', textAlign: 'left', width: '150px' }}>SKU Toko Lama</th>
                          <th style={{ padding: '7px 8px', textAlign: 'left', minWidth: '250px' }}>SKU Master Tujuan</th>
                          <th style={{ padding: '7px 8px', textAlign: 'left', width: '175px' }}>SKU Baru (Push Toko)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {skuRemapModal.rows.map((r, rIdx) => (
                          <tr key={r.id} style={{ borderBottom: rIdx < skuRemapModal.rows.length - 1 ? '1px solid #e2e8f0' : 'none', verticalAlign: 'top' }}>
                            <td style={{ padding: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '2px' }}>
                                <span className={`pm-channel ${channelClass(r.channel)}`}>{r.channelName}</span>
                                <span style={{ fontSize: '10.5px', fontWeight: '700', color: '#334155' }}>{r.shopName}</span>
                              </div>
                              <div style={{ fontWeight: '700', color: '#0f172a', lineHeight: 1.25 }}>{r.nama_produk}</div>
                              <div style={{ fontSize: '10.5px', color: '#64748b' }}>Varian: {r.varian_marketplace}</div>
                            </td>
                            <td style={{ padding: '8px' }}>
                              <code style={{ fontSize: '11px', color: '#be123c', backgroundColor: '#fff1f2', padding: '2px 5px', borderRadius: '4px', wordBreak: 'break-all' }}>
                                {r.old_sku || '-'}
                              </code>
                            </td>
                            <td style={{ padding: '8px' }}>
                              <MasterSkuSearchPicker
                                value={r.master_sku}
                                masterOptions={masterProductOptions}
                                placeholder="Cari SKU Master..."
                                onSelect={(m) => handleUpdateRemapRow(rIdx, {
                                  master_sku: m ? m.kode_sku : '',
                                  new_marketplace_sku: m ? m.kode_sku : r.new_marketplace_sku
                                })}
                              />
                              {r.suggestions && r.suggestions.length > 0 && !r.master_sku && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', marginTop: '4px' }}>
                                  {r.suggestions.slice(0, 2).map((sug) => (
                                    <button
                                      key={sug.kode_sku}
                                      type="button"
                                      onClick={() => handleUpdateRemapRow(rIdx, {
                                        master_sku: sug.kode_sku,
                                        new_marketplace_sku: sug.kode_sku
                                      })}
                                      style={{
                                        padding: '1px 5px',
                                        borderRadius: '4px',
                                        border: '1px solid #ddd6fe',
                                        backgroundColor: '#f5f3ff',
                                        color: '#5b21b6',
                                        fontSize: '10px',
                                        fontFamily: 'monospace',
                                        fontWeight: '700',
                                        cursor: 'pointer'
                                      }}
                                      title={sug.nama_produk}
                                    >
                                      ✦ {sug.kode_sku}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '8px' }}>
                              <input
                                type="text"
                                value={r.new_marketplace_sku}
                                onChange={(e) => handleUpdateRemapRow(rIdx, { new_marketplace_sku: e.target.value })}
                                placeholder="SKU baru..."
                                style={{
                                  width: '100%',
                                  padding: '5px 7px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  fontSize: '11px',
                                  fontFamily: 'monospace',
                                  fontWeight: '700',
                                  boxSizing: 'border-box'
                                }}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div
                className="pm-modal-footer"
                style={{
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  borderBottomLeftRadius: '10px',
                  borderBottomRightRadius: '10px'
                }}
              >
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  disabled={skuRemapModal.isSubmitting}
                  onClick={() => setSkuRemapModal(null)}
                >
                  Tutup
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-success"
                    disabled={skuRemapModal.isSubmitting}
                    onClick={() => handleSubmitRemapSku(false)}
                    title="Simpan penjodohan SKU di RuangMarket tanpa mengubah Seller Center"
                  >
                    {skuRemapModal.isSubmitting ? <RefreshCw size={14} className="spin-animate" /> : <CheckCircle size={14} />}
                    <span>Simpan Mapping Saja</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{
                      backgroundColor: '#7c3aed',
                      color: '#ffffff',
                      border: '1px solid #6d28d9',
                      fontWeight: '800',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                    disabled={skuRemapModal.isSubmitting}
                    onClick={() => handleSubmitRemapSku(true)}
                    title="Simpan mapping lokal sekaligus ubah kode SKU langsung di Shopee & TikTok Shop"
                  >
                    {skuRemapModal.isSubmitting ? <RefreshCw size={14} className="spin-animate" /> : <UploadCloud size={14} />}
                    <span>Mapping + Update SKU ke Toko</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <DeleteAllProductsPinModal
        isOpen={showDeleteAllModal}
        onClose={() => setShowDeleteAllModal(false)}
        defaultScope="marketplace"
        companyCode={activeCompany?.code || 'RSG'}
        onDeleted={() => {
          setSelectedIds([]);
          setCurrentPage(1);
          loadMarketplaceProducts(1, entriesPerPage);
          loadMasterSkus();
        }}
      />

    </div>
  );
}
