import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Package, 
  Boxes, 
  Plus, 
  RotateCw, 
  Search, 
  Eye, 
  Edit3, 
  Trash2, 
  Clock, 
  X, 
  Sparkles, 
  Save,
  CheckCircle,
  AlertTriangle,
  QrCode,
  Tag,
  Printer,
  ShoppingBag,
  Store,
  Layers,
  ArrowUpDown,
  Filter,
  DollarSign,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
  Check,
  CheckSquare,
  Loader2,
  Upload,
  Download,
  FileSpreadsheet,
  FileText,
  CheckCircle2,
  HelpCircle,
  RefreshCw,
  ExternalLink,
  Calculator,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { showConfirm, toastSuccess, toastError } from '../../utils/alert.util';
import { INITIAL_PRODUK_DATA } from '../../data/initialProduk';
import { INITIAL_KATEGORI_DATA } from '../../data/initialKategori';
import { getActiveCompany, getActiveCompanyCode } from '../../utils/tenant.util';
import { detectStatusOrder, detectBundleSet, detectSkuInduk } from '../../utils/orderStatus.util';
import ModalDetailHPP from '../../components/ModalDetailHPP';

const STORAGE_KEY = 'ruangmarket_produk_gamis_v4';
const KATEGORI_STORAGE_KEY = 'ruangmarket_kategori_v1';

// Helper memecah SKU Bundle menjadi rincian komponen cerdas
export function parseBundleComponents(bundleSku = '', bundleName = '', allProducts = [], hargaBeli = 0, panjangKain = 200, hargaKainCm = 150) {
  const cleanSku = (bundleSku || '').replace(/^SET[-_]/i, '').trim();
  const splitRegex = /-(?=CLN-|ROK-|JLB-|RMP-|CELANA-|BAWAHAN-)/i;
  let part1Sku = '';
  let part2Sku = '';

  if (splitRegex.test(cleanSku)) {
    const parts = cleanSku.split(splitRegex);
    part1Sku = parts[0] || '';
    part2Sku = parts[1] || '';
  } else {
    // Cari produk terpanjang yang cocok di awal
    const candidates = [...allProducts]
      .filter(p => p.sku && !p.sku.startsWith('SET-') && cleanSku.startsWith(p.sku + '-'))
      .sort((a, b) => b.sku.length - a.sku.length);
    if (candidates.length > 0) {
      part1Sku = candidates[0].sku;
      part2Sku = cleanSku.slice(candidates[0].sku.length + 1);
    } else {
      part1Sku = cleanSku;
      part2Sku = '';
    }
  }

  // Komponen 1: Baju / Atasan
  const found1 = allProducts.find(p => p.sku && p.sku.toLowerCase() === part1Sku.toLowerCase());
  const comp1 = {
    id: `bi-${Date.now()}-1`,
    produk_id: found1 ? found1.id : null,
    sku: found1 ? found1.sku : (part1Sku || 'BP-KOMP'),
    nama_komponen: found1 ? found1.nama_produk : `Baju / Atasan (${part1Sku || 'Atasan'})`,
    qty: 1,
    kain_nama: found1?.nama_kain || found1?.sku_kain || 'Kain',
    estimasi_kain: Number(found1?.estimasi_kain || found1?.panjang_kain_cm) || Math.round((Number(panjangKain) || 200) * 0.55),
    harga_kain_cm: Number(found1?.harga_kain_cm) || Number(hargaKainCm || 150),
    harga_modal_item: Number(found1?.harga_beli) || Math.round((Number(hargaBeli) || 60000) * 0.55)
  };

  // Komponen 2: Celana / Bawahan
  const found2 = allProducts.find(p => p.sku && p.sku.toLowerCase() === part2Sku.toLowerCase());
  const isRok = /ROK/i.test(part2Sku);
  const comp2 = {
    id: `bi-${Date.now()}-2`,
    produk_id: found2 ? found2.id : null,
    sku: found2 ? found2.sku : (part2Sku || (isRok ? 'ROK-KOMP' : 'CLN-KOMP')),
    nama_komponen: found2 ? found2.nama_produk : (isRok ? `Rok Bawahan (${part2Sku || 'ROK'})` : `Celana Bawahan (${part2Sku || 'CLN'})`),
    qty: 1,
    kain_nama: found2?.nama_kain || found2?.sku_kain || 'Kain',
    estimasi_kain: Number(found2?.estimasi_kain || found2?.panjang_kain_cm) || Math.round((Number(panjangKain) || 200) * 0.45),
    harga_kain_cm: Number(found2?.harga_kain_cm) || Number(hargaKainCm || 150),
    harga_modal_item: Number(found2?.harga_beli) || Math.round((Number(hargaBeli) || 60000) * 0.45)
  };

  return [comp1, comp2];
}

// Searchable Select Component with integrated filter search and dropdown
function SearchableSelect({ label, value, onChange, options, placeholder = "Pilih opsi...", required = false }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setIsOpen(false);
        setSearchTerm('');
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  const filteredOptions = options.filter(opt => {
    const optLabel = typeof opt === 'string' ? opt : (opt.label || opt.value || '');
    const optSku = typeof opt === 'object' && opt.sku ? opt.sku : '';
    const q = searchTerm.toLowerCase();
    return optLabel.toLowerCase().includes(q) || optSku.toLowerCase().includes(q);
  });

  const selectedDisplay = () => {
    const found = options.find(opt => (typeof opt === 'string' ? opt === value : String(opt.value) === String(value)));
    if (!found) return placeholder;
    if (typeof found === 'string') return found.length > 50 ? `${found.slice(0, 50)}...` : found;
    const rawLabel = found.label || found.value || '';
    const cleanLabel = rawLabel.length > 45 ? `${rawLabel.slice(0, 45)}...` : rawLabel;
    return found.sku ? `[${found.sku}] ${cleanLabel}` : cleanLabel;
  };

  return (
    <div style={{ position: 'relative' }} ref={wrapperRef}>
      {label && (
        <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
          {label} {required && <span style={{ color: '#ef4444' }}>*</span>}
        </label>
      )}
      
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        style={{
          width: '100%',
          padding: '6px 9px',
          borderRadius: '5px',
          border: isOpen ? '1px solid #0284c7' : '1px solid #cbd5e1',
          fontSize: '11.5px',
          fontWeight: '600',
          color: value ? '#0f172a' : '#94a3b8',
          backgroundColor: '#ffffff',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          textAlign: 'left',
          boxShadow: isOpen ? '0 0 0 2px rgba(2, 132, 199, 0.15)' : 'none',
          transition: 'all 0.15s ease'
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selectedDisplay()}
        </span>
        <ChevronDown size={12} color="#64748b" style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease', flexShrink: 0 }} />
      </button>

      {isOpen && (
        <div style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          right: 0,
          marginTop: '4px',
          backgroundColor: '#ffffff',
          borderRadius: '6px',
          border: '1px solid #cbd5e1',
          boxShadow: '0 12px 24px -4px rgba(0, 0, 0, 0.22)',
          zIndex: 3500,
          padding: '6px',
          maxHeight: '260px',
          display: 'flex',
          flexDirection: 'column'
        }}>
          {/* Search box inside dropdown */}
          <div style={{
            position: 'relative',
            marginBottom: '6px'
          }}>
            <Search size={12} color="#94a3b8" style={{ position: 'absolute', left: '7px', top: '7px' }} />
            <input
              ref={inputRef}
              type="text"
              placeholder="Cari SKU atau nama produk..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '5px 7px 5px 24px',
                borderRadius: '4px',
                border: '1px solid #e2e8f0',
                fontSize: '11px',
                outline: 'none',
                backgroundColor: '#f8fafc'
              }}
              onClick={(e) => e.stopPropagation()}
            />
          </div>

          {/* Options list */}
          <div style={{ overflowY: 'auto', maxHeight: '190px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {filteredOptions.length > 0 ? (
              filteredOptions.slice(0, 50).map((opt, idx) => {
                const optVal = typeof opt === 'string' ? opt : opt.value;
                const optLabel = typeof opt === 'string' ? opt : (opt.label || opt.value);
                const optSku = typeof opt === 'object' ? opt.sku : '';
                const isSelected = String(optVal) === String(value);

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      onChange(optVal);
                      setIsOpen(false);
                      setSearchTerm('');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      padding: '5px 7px',
                      borderRadius: '4px',
                      border: isSelected ? '1px solid #bae6fd' : '1px solid transparent',
                      backgroundColor: isSelected ? '#f0f9ff' : 'transparent',
                      color: isSelected ? '#0369a1' : '#1e293b',
                      fontSize: '11px',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected) e.currentTarget.style.backgroundColor = '#f1f5f9';
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1, paddingRight: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        {optSku && (
                          <span style={{
                            fontFamily: 'monospace',
                            fontSize: '9.5px',
                            fontWeight: '800',
                            color: '#0284c7',
                            backgroundColor: '#e0f2fe',
                            padding: '1px 5px',
                            borderRadius: '3px',
                            flexShrink: 0
                          }}>
                            {optSku}
                          </span>
                        )}
                        <span 
                          title={optLabel}
                          style={{ 
                            fontSize: '11px', 
                            fontWeight: '700', 
                            color: '#0f172a', 
                            overflow: 'hidden', 
                            textOverflow: 'ellipsis', 
                            whiteSpace: 'nowrap' 
                          }}
                        >
                          {optLabel.length > 55 ? `${optLabel.slice(0, 55)}...` : optLabel}
                        </span>
                      </div>
                      {typeof opt === 'object' && (opt.estimasi_kain !== undefined || opt.panjang_kain_cm !== undefined) && (
                        <div style={{ fontSize: '9.5px', color: '#64748b', marginTop: '1px' }}>
                          Kain: <b>{opt.nama_kain || opt.sku_kain || '-'}</b> ({opt.estimasi_kain || opt.panjang_kain_cm || 0}cm) • Modal: Rp {Number(opt.harga_beli || 0).toLocaleString('id-ID')}
                        </div>
                      )}
                    </div>
                    {isSelected && <Check size={14} color="#0284c7" style={{ flexShrink: 0 }} />}
                  </button>
                );
              })
            ) : (
              <div style={{ padding: '8px', fontSize: '11px', color: '#94a3b8', textAlign: 'center' }}>
                Tidak ada produk cocok "{searchTerm}"
              </div>
            )}
            {filteredOptions.length > 50 && (
              <div style={{ padding: '4px 8px', fontSize: '9.5px', color: '#64748b', textAlign: 'center', backgroundColor: '#f8fafc', borderTop: '1px solid #f1f5f9' }}>
                Menampilkan 50 dari {filteredOptions.length} produk. Ketik untuk mencari lebih spesifik.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ProdukView() {
  const [activeCompany, setActiveCompany] = useState(getActiveCompany);

  useEffect(() => {
    const handleCompanyChange = () => setActiveCompany(getActiveCompany());
    window.addEventListener('company_changed', handleCompanyChange);
    return () => window.removeEventListener('company_changed', handleCompanyChange);
  }, []);

  const [produkList, setProdukList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [activeFilterTab, setActiveFilterTab] = useState('semua');
  const [search, setSearch] = useState('');
  const [filterKategori, setFilterKategori] = useState('Semua');
  const [filterTipeSet, setFilterTipeSet] = useState('Semua');
  const [filterStatusOrder, setFilterStatusOrder] = useState('Semua');
  const [filterStatus, setFilterStatus] = useState('Semua');
  const [filterSkuKain, setFilterSkuKain] = useState('Semua');
  const [filterSkuInduk, setFilterSkuInduk] = useState('Semua');
  const [filterToko, setFilterToko] = useState('Semua');
  const [tokoOptions, setTokoOptions] = useState([]);
  const [kainOptions, setKainOptions] = useState([]);
  const [skuIndukOptions, setSkuIndukOptions] = useState([]);
  const [isDetectingSkuInduk, setIsDetectingSkuInduk] = useState(false);
  const [viewMode, setViewMode] = useState('grouped'); // 'grouped' (Per SKU Induk) | 'flat' (Semua Varian)
  const [groupedList, setGroupedList] = useState([]);
  const [activeGroupSkuInduk, setActiveGroupSkuInduk] = useState(null);
  const [modalGroupSearch, setModalGroupSearch] = useState('');
  const [modalGroupSizeFilter, setModalGroupSizeFilter] = useState('Semua');
  const [currentPage, setCurrentPage] = useState(1);
  const [entriesPerPage, setEntriesPerPage] = useState(50);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [processMessage, setProcessMessage] = useState('Memproses...');

  // Modals state
  const [selectedProduk, setSelectedProduk] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [hppModalData, setHppModalData] = useState(null);

  // Modal Detail Integrasi Toko Marketplace (Persis Tampilan Laravel ERP)
  const [selectedIntegrasiProduk, setSelectedIntegrasiProduk] = useState(null);
  const [isIntegrasiModalOpen, setIsIntegrasiModalOpen] = useState(false);

  const handleOpenIntegrasi = (item) => {
    setSelectedIntegrasiProduk(item);
    setIsIntegrasiModalOpen(true);

    if (item && (item.sku || item.nama_produk)) {
      const cleanItemSku = (item.sku || '').toLowerCase().replace(/^(rsg|byr|off)-/i, '').replace(/^po-/i, '').trim();
      const cleanItemNama = (item.nama_produk || '').toLowerCase().trim();
      const q = cleanItemSku || (item.sku || '').trim() || cleanItemNama;

      fetch(`/api/marketplace/products?search=${encodeURIComponent(q)}&limit=250`)
        .then(res => res.json())
        .then(json => {
          const list = Array.isArray(json.data) ? json.data : [];
          const matchedStores = [...(item.toko_terhubung || [])];
          const seen = new Set(matchedStores.map(st => `${st.saluran}_${st.id_toko || st.nama_toko}_${st.sku_marketplace || ''}`));

          list.forEach(pm => {
            const pmSku = (pm.sku_marketplace || '').toLowerCase().trim();
            const pmSkuClean = pmSku.replace(/^(rsg|byr|off)-/i, '').replace(/^po-/i, '').trim();
            const pmNama = (pm.nama_produk || '').toLowerCase().trim();

            const isSkuMatch = cleanItemSku && pmSku && (
              pmSku === (item.sku || '').toLowerCase().trim() ||
              pmSkuClean === cleanItemSku ||
              pmSku.includes(cleanItemSku) ||
              cleanItemSku.includes(pmSkuClean)
            );
            const isNamaMatch = cleanItemNama && pmNama && (
              pmNama === cleanItemNama ||
              pmNama.includes(cleanItemNama) ||
              cleanItemNama.includes(pmNama)
            );

            if (isSkuMatch || isNamaMatch) {
              const uKey = `${pm.channel || pm.saluran}_${pm.shopId || pm.id_toko || pm.shopName || pm.nama_toko}_${pm.sku_marketplace || ''}`;
              if (!seen.has(uKey)) {
                seen.add(uKey);
                matchedStores.push({
                  saluran: pm.channel || pm.saluran || 'marketplace',
                  nama_saluran: pm.channelName || pm.nama_saluran || (pm.channel === 'shopee' ? 'Shopee' : 'TikTok Shop'),
                  nama_toko: pm.shopName || pm.nama_toko || (pm.channel === 'shopee' ? 'Shopee Store' : 'TikTok Shop'),
                  id_toko: pm.shopId || pm.id_toko,
                  stok_marketplace: Number(pm.stok_marketplace || 0),
                  harga_jual: Number(pm.harga_jual || 0),
                  sku_marketplace: pm.sku_marketplace || item.sku
                });
              }
            }
          });

          if (matchedStores.length > 0) {
            setSelectedIntegrasiProduk(prev => {
              if (prev && (prev.id === item.id || prev.sku === item.sku)) {
                return { ...prev, toko_terhubung: matchedStores };
              }
              return prev;
            });
            setSelectedProduk(prev => {
              if (prev && (prev.id === item.id || prev.sku === item.sku)) {
                return { ...prev, toko_terhubung: matchedStores };
              }
              return prev;
            });
          }
        })
        .catch(() => {});
    }
  };

  // Import Modal & Template state
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isTemplateMenuOpen, setIsTemplateMenuOpen] = useState(false);
  const [importRows, setImportRows] = useState([]);
  const [importKainRows, setImportKainRows] = useState([]);
  const [importHppRows, setImportHppRows] = useState([]);
  const [importKategoriRows, setImportKategoriRows] = useState([]);
  const [importFileName, setImportFileName] = useState('');
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [isSubmittingImport, setIsSubmittingImport] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [importFilterAction, setImportFilterAction] = useState('ALL'); // ALL, INSERT, UPDATE, SKIP, FAIL
  const importFileInputRef = useRef(null);
  const [showKainRefTable, setShowKainRefTable] = useState(false);
  const [kainRefSearch, setKainRefSearch] = useState('');

  // Helper deteksi SKU Kain di sisi client untuk preview modal
  const clientDetectSkuKain = (sku = '', nama = '') => {
    const s = String(sku || '').toUpperCase().trim();
    const n = String(nama || '').toUpperCase().trim();
    const cleanSku = s.startsWith('RSG-') ? s.substring(4) : s;

    // Bundle / Setelan
    if (cleanSku.startsWith('SET-')) {
      const afterSet = cleanSku.substring(4);
      const firstPart = afterSet.split(/-(?:CLN|ROK|CELANA)/)[0];
      const sub = clientDetectSkuKain(firstPart, n);
      if (sub) return sub;
    }

    // Batik Tunas Harapan (TH)
    if (cleanSku.includes('TH-MERAH') || (cleanSku.includes('TH') && (cleanSku.includes('MERAH') || cleanSku.includes('SD') || n.includes('SD') || n.includes('MERAH')))) return 'KB-TH-MERAH';
    if (cleanSku.includes('TH-BIRU') || cleanSku.includes('TH-SPM') || cleanSku.includes('TH-SMP') || (cleanSku.includes('TH') && (cleanSku.includes('BIRU') || cleanSku.includes('SMP') || cleanSku.includes('SPM') || n.includes('SMP') || n.includes('BIRU')))) return 'KB-TH-BIRU';
    if (cleanSku.includes('TH-ABU') || (cleanSku.includes('TH') && (cleanSku.includes('ABU') || cleanSku.includes('SMA') || n.includes('SMA') || n.includes('ABU')))) return 'KB-TH-ABU';
    if (cleanSku.includes('TH-HIJAU') || (cleanSku.includes('TH') && (cleanSku.includes('HIJAU') || n.includes('HIJAU')))) return 'KB-TH-HIJAU';

    // Motif Batik Lainnya
    if (cleanSku.includes('MI-JBR') || n.includes('MI JABAR')) return 'KB-MI-JBR';
    if (cleanSku.includes('BR-MERAH') || (cleanSku.includes('BR') && (cleanSku.includes('MERAH') || n.includes('MERAH')))) return 'KB-BR-MERAH';
    if (cleanSku.includes('BR-BIRU') || (cleanSku.includes('BR') && (cleanSku.includes('BIRU') || n.includes('BIRU')))) return 'KB-BR-BIRU';
    if (cleanSku.includes('BR-ABU') || (cleanSku.includes('BR') && (cleanSku.includes('ABU') || n.includes('ABU')))) return 'KB-BR-ABU';
    if (cleanSku.includes('BN-HIJAU') || (cleanSku.includes('BN') && (cleanSku.includes('HIJAU') || n.includes('HIJAU')))) return 'KB-BN-HIJAU';
    if (cleanSku.includes('BM-MERAH') || (cleanSku.includes('BM') && (cleanSku.includes('MERAH') || n.includes('MERAH')))) return 'KB-BM-MERAH';
    if (cleanSku.includes('BM-BIRU') || (cleanSku.includes('BM') && (cleanSku.includes('BIRU') || n.includes('BIRU')))) return 'KB-BM-BIRU';
    if (cleanSku.includes('BM-DONGKER') || (cleanSku.includes('BM') && (cleanSku.includes('DONGKER') || n.includes('DONGKER') || n.includes('NAVY')))) return 'KB-BM-DONGKER';
    if (cleanSku.includes('BB-MERAH') || (cleanSku.includes('BB') && (cleanSku.includes('MERAH') || n.includes('MERAH')))) return 'KB-BB-MERAH';
    if (cleanSku.includes('BL-MERAH') || (cleanSku.includes('BL') && (cleanSku.includes('MERAH') || n.includes('MERAH')))) return 'KB-BL-MERAH';
    if (cleanSku.includes('POR') || n.includes('BATIK POR')) return 'KB-POR';

    // Baju Putih / Kemeja Putih / Kurung Putih / Koko Putih
    if (
      cleanSku.startsWith('BP-') || 
      cleanSku.includes('PUTIH') || 
      cleanSku.includes('-PUTIH-') || 
      cleanSku.startsWith('SET-BP-') ||
      n.includes('PUTIH') || 
      n.includes('KEMEJA PUTIH') ||
      n.includes('KURUNG PUTIH') ||
      n.includes('KOKO PUTIH')
    ) {
      return 'K-CLF-PUTIH';
    }

    // Bahan Custom Khusus
    if (cleanSku.includes('PLY') || cleanSku.includes('POLYMICRO') || n.includes('POLYMICRO')) return 'K-PLY';
    if (cleanSku.includes('TYB') || cleanSku.includes('TOYOBO') || n.includes('TOYOBO')) return 'K-TYB';
    if (cleanSku.includes('BSY') || cleanSku.includes('BESWAY') || n.includes('BESWAY') || n.includes('BSY')) return 'K-BSY';
    if (cleanSku.includes('-PE-') || cleanSku.endsWith('-PE') || (cleanSku.includes('SETOLG') && cleanSku.includes('PE')) || n.includes('BAHAN PE')) return 'K-PE';
    if (cleanSku.includes('-CTN-') || cleanSku.endsWith('-CTN') || (cleanSku.includes('SETOLG') && cleanSku.includes('CTN')) || n.includes('CATOON') || n.includes('COTTON')) return 'K-CTN';
    if (cleanSku.includes('DIADORA') || n.includes('DIADORA')) return 'K-DIADORA';
    if (cleanSku.includes('LOTO') || n.includes('LOTO')) return 'K-LOTO';
    if (cleanSku.includes('KRUDUNG') || n.includes('KERUDUNG') || n.includes('JILBAB')) return 'K-CLF';

    // Kain Polos Umum
    if (cleanSku.includes('CLF-PUTIH')) return 'K-CLF-PUTIH';
    if (cleanSku.includes('CLF') || cleanSku.includes('CALISTA')) return 'K-CLF';
    if (cleanSku.includes('OXFORD') || cleanSku.includes('OXFRD') || n.includes('OXFORD')) return 'K-OXFRD';
    if (cleanSku.includes('GM') || n.includes('KATUN GM')) return 'K-GM';
    if (cleanSku.includes('DRILL-UON') || cleanSku.includes('DRIL-UON') || n.includes('UNION')) return 'K-DRILL-UON';
    if (cleanSku.includes('DRIL') || cleanSku.includes('DRILL') || n.includes('DRILL')) return 'K-DRIL';
    if (cleanSku.includes('SW') || n.includes('SEMI WOOL')) return 'K-SW';
    if (cleanSku.includes('CR')) return 'K-CR';
    if (cleanSku.includes('DN') || n.includes('DENIM') || n.includes('NAVY')) return 'K-DN';

    return null;
  };

  // Helper deteksi ID Kategori HPP di sisi client untuk preview modal
  const clientDetectIdKategoriHpp = (sku = '', nama = '', hppList = []) => {
    const s = String(sku || '').toUpperCase().trim();
    const n = String(nama || '').toUpperCase().trim();

    let jenjang = null;
    if (s.includes('TK') || n.includes('(TK)') || n.includes(' TK ') || n.endsWith(' TK')) jenjang = 'TK';
    else if (s.includes('SMP') || s.includes('SPM') || n.includes('(SMP)') || n.includes(' SMP ') || n.endsWith(' SMP')) jenjang = 'SMP';
    else if (s.includes('SMA') || s.includes('SMK') || n.includes('(SMA)') || n.includes(' SMA ') || n.endsWith(' SMA')) jenjang = 'SMA';
    else if (s.includes('SD') || n.includes('(SD)') || n.includes(' SD ') || n.endsWith(' SD')) jenjang = 'SD';
    else if (s.includes('DEWASA') || n.includes('(DEWASA)') || n.includes(' DEWASA')) jenjang = 'DEWASA';

    let model = null;
    if (s.includes('ROK-RAMPEL') || n.includes('ROK RAMPEL')) model = 'ROK-RAMPEL';
    else if (s.includes('ROK') || n.includes('ROK')) model = 'ROK';
    else if (s.includes('CLN') || s.includes('CELANA') || n.includes('CELANA')) model = 'CELANA';
    else if (s.includes('GAMIS') || n.includes('GAMIS')) model = 'GAMIS';
    else if (s.includes('TUNIK') || n.includes('TUNIK')) model = 'TUNIK';
    else if (s.includes('KURUNG') || n.includes('KURUNG')) model = 'KURUNG';
    else if (s.includes('KOKO') || n.includes('KOKO')) model = 'KOKO';
    else if (s.includes('ROMPI') || n.includes('ROMPI')) model = 'ROMPI';
    else if (s.includes('SETOLG') || s.includes('OLAHRAGA') || n.includes('OLAHRAGA')) model = 'OLAHRAGA';
    else if (s.includes('KEMEJA') || s.includes('KP-') || s.includes('BP-') || s.includes('BB-') || n.includes('KEMEJA') || n.includes('BATIK')) model = 'KEMEJA';

    let panjang = null;
    if (s.includes('LPJ') || s.includes('PNJ') || s.includes('PANJANG') || n.includes('PANJANG')) panjang = 'PANJANG';
    else if (s.includes('LPK') || s.includes('PNDK') || s.includes('PENDEK') || n.includes('PENDEK')) panjang = 'PENDEK';

    if (hppList && hppList.length > 0) {
      const exact = hppList.find(h => {
        const hid = (h.value || h.id_kategori_hpp || '').toUpperCase();
        if (jenjang && !hid.includes(jenjang)) return false;
        if (panjang && !hid.includes(panjang)) return false;
        if (model && !hid.includes(model)) return false;
        return true;
      });
      if (exact) return exact.value || exact.id_kategori_hpp;

      const fallback = hppList.find(h => {
        const hid = (h.value || h.id_kategori_hpp || '').toUpperCase();
        if (jenjang && !hid.includes(jenjang)) return false;
        if (model && !hid.includes(model)) return false;
        return true;
      });
      if (fallback) return fallback.value || fallback.id_kategori_hpp;
    }

    if (model && jenjang) {
      if (panjang) return `HPP-${model}-LENGAN-${panjang}-${jenjang}`;
      return `HPP-${model}-${jenjang}`;
    }
    return null;
  };

  const handleDownloadTemplate = (type = 'sample') => {
    setIsTemplateMenuOpen(false);
    const link = document.createElement('a');
    link.href = `/api/marketplace/master/template?format=xlsx&type=${type}`;
    link.setAttribute('download', type === 'data' ? 'data_master_produk_single.xlsx' : 'template_contoh_master_produk.xlsx');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenImportModal = () => {
    setIsImportModalOpen(true);
    setImportRows([]);
    setImportFileName('');
    setImportResult(null);
    setImportFilterAction('ALL');
    if (importFileInputRef.current) {
      importFileInputRef.current.value = '';
    }
  };

  const [isAutoDetectingRelations, setIsAutoDetectingRelations] = useState(false);

  const handleAutoDetectAllRelations = async () => {
    const confirmed = await showConfirm(
      'Auto-Deteksi Relasi Kain & HPP?',
      'Sistem akan memindai seluruh produk yang SKU Kain atau Kategori HPP-nya masih kosong dan mengisinya otomatis berdasarkan pola SKU & Kamus Standar.',
      'Ya, Jalankan Cerdas',
      'Batal'
    );
    if (!confirmed) return;

    setIsAutoDetectingRelations(true);
    try {
      const res = await fetch('/api/marketplace/master/auto-detect-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal auto deteksi relasi');
      }
      toastSuccess(json.message || 'Auto deteksi relasi selesai!');
      loadMasterProduk(currentPage, entriesPerPage);
    } catch (err) {
      toastError(`Gagal auto deteksi: ${err.message}`);
    } finally {
      setIsAutoDetectingRelations(false);
    }
  };

  const handleImportFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    setIsParsingImport(true);
    setImportResult(null);
    setImportKainRows([]);
    setImportHppRows([]);
    setImportKategoriRows([]);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      
      const sheetName = workbook.SheetNames.includes('Master_Produk') 
        ? 'Master_Produk' 
        : workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const rawJson = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

      // Multi-sheet parsing: Referensi_SKU_Kain
      let parsedKain = [];
      const kainSheetName = workbook.SheetNames.find(s => s.toLowerCase().includes('kain') || s.toLowerCase().includes('sku_kain'));
      if (kainSheetName) {
        const kainWs = workbook.Sheets[kainSheetName];
        const rawKainJson = XLSX.utils.sheet_to_json(kainWs, { defval: '' });
        parsedKain = rawKainJson.map(rk => {
          const getK = (keys, def = '') => {
            for (const k of keys) {
              if (rk[k] !== undefined && rk[k] !== '') return rk[k];
            }
            return def;
          };
          const skuKain = getK(['KODE_SKU_KAIN', 'kode_sku_kain', 'sku_kain', 'SKU Kain', 'kode_kain']);
          const namaKain = getK(['NAMA_KAIN', 'nama_kain', 'nama', 'Nama Kain']);
          const jenisKain = getK(['JENIS', 'jenis', 'jenis_kain', 'Jenis Kain']);
          const warna = getK(['WARNA', 'warna', 'Warna']);
          const meterPrice = Number(getK(['HARGA_PER_METER', 'harga_per_meter', 'harga_meter', 'Harga Per Meter', 'harga'], 0)) || 0;
          return {
            kode_sku_kain: String(skuKain).trim(),
            nama_kain: String(namaKain).trim(),
            jenis_kain: String(jenisKain).trim(),
            warna: String(warna).trim(),
            harga_per_meter: meterPrice
          };
        }).filter(k => k.kode_sku_kain);
        setImportKainRows(parsedKain);
      }

      // Multi-sheet parsing: Referensi_HPP
      let parsedHpp = [];
      const hppSheetName = workbook.SheetNames.find(s => s.toLowerCase().includes('hpp'));
      if (hppSheetName) {
        const hppWs = workbook.Sheets[hppSheetName];
        const rawHppJson = XLSX.utils.sheet_to_json(hppWs, { defval: '' });
        parsedHpp = rawHppJson.map(rh => {
          const getH = (keys, def = '') => {
            for (const k of keys) {
              if (rh[k] !== undefined && rh[k] !== '') return rh[k];
            }
            return def;
          };
          const idHpp = getH(['ID_KATEGORI_HPP', 'id_kategori_hpp', 'id_hpp', 'ID HPP', 'kode_hpp']);
          const namaHpp = getH(['NAMA_KATEGORI', 'nama_kategori_hpp', 'nama_kategori', 'nama', 'Nama Kategori']);
          const totalHpp = Number(getH(['TOTAL_HPP', 'total_hpp', 'total', 'Total HPP', 'hpp'], 0)) || 0;
          return {
            id_kategori_hpp: String(idHpp).trim(),
            nama_kategori_hpp: String(namaHpp).trim(),
            total_hpp: totalHpp
          };
        }).filter(h => h.id_kategori_hpp || h.nama_kategori_hpp);
        setImportHppRows(parsedHpp);
      }

      // Multi-sheet parsing: Referensi_Kategori
      let parsedKategori = [];
      const katSheetName = workbook.SheetNames.find(s => s.toLowerCase().includes('kategori') && !s.toLowerCase().includes('hpp'));
      if (katSheetName) {
        const katWs = workbook.Sheets[katSheetName];
        const rawKatJson = XLSX.utils.sheet_to_json(katWs, { defval: '' });
        parsedKategori = rawKatJson.map(rkt => {
          const getKt = (keys, def = '') => {
            for (const k of keys) {
              if (rkt[k] !== undefined && rkt[k] !== '') return rkt[k];
            }
            return def;
          };
          const namaKat = getKt(['NAMA_KATEGORI', 'nama_kategori', 'kategori', 'nama', 'Nama Kategori']);
          const deskripsi = getKt(['DESKRIPSI', 'deskripsi', 'keterangan']);
          const status = getKt(['STATUS', 'status'], 'Aktif');
          return {
            nama_kategori: String(namaKat).trim(),
            deskripsi: String(deskripsi).trim(),
            status: String(status).trim()
          };
        }).filter(kt => kt.nama_kategori);
        setImportKategoriRows(parsedKategori);
      }

      if (rawJson.length === 0 && parsedKain.length === 0 && parsedHpp.length === 0 && parsedKategori.length === 0) {
        toastError('File Excel/CSV kosong atau format baris tidak terdeteksi.');
        setImportRows([]);
        return;
      }

      const parsed = rawJson.map((r, i) => {
        const getVal = (keys, fallback = '') => {
          for (const k of keys) {
            if (r[k] !== undefined && r[k] !== '') return r[k];
          }
          return fallback;
        };

        const rawSku = getVal(['kode_sku', 'Kode SKU', 'sku', 'SKU', 'kode']);
        const nama = getVal(['nama_produk', 'Nama Produk', 'nama', 'Nama', 'product_name']);
        const kategori = getVal(['kategori', 'Kategori', 'category'], 'Pakaian');
        const satuan = getVal(['satuan', 'Satuan', 'unit'], 'PCS');
        const hargaJual = Number(getVal(['harga_jual', 'Harga Jual', 'price', 'harga'], 0)) || 0;
        const hargaModal = Number(getVal(['harga_modal', 'Harga Modal', 'harga_beli', 'Harga Beli', 'cogs'], 0)) || 0;
        const stokFisik = Number(getVal(['stok_fisik', 'Stok Fisik', 'stok', 'Stok', 'qty'], 0)) || 0;
        const status = getVal(['status', 'Status'], 'Aktif');
        const statusOrder = getVal(['status_order', 'Status Order'], 'Ready Stok');
        const tipeSet = getVal(['tipe_set', 'Tipe Set', 'tipe'], 'Single');
        let skuKain = getVal(['sku_kain', 'SKU Kain', 'kode_sku_kain'], '');
        let isAutoKain = false;
        if (!skuKain || String(skuKain).trim() === '') {
          const autoK = clientDetectSkuKain(rawSku, nama);
          if (autoK) {
            skuKain = autoK;
            isAutoKain = true;
          }
        }

        const rawEstimasi = getVal(['estimasi_kain', 'Estimasi Kain', 'estimasi_kain_cm', 'panjang_kain_cm', 'panjang_kain'], '');
        let estimasiKain = String(rawEstimasi).trim();
        if (estimasiKain) {
          const numEst = parseFloat(estimasiKain.replace(/[^0-9.]/g, ''));
          if (!isNaN(numEst)) {
            estimasiKain = String(Math.round(numEst));
          }
        }

        let idKategoriHpp = getVal(['id_kategori_hpp', 'ID Kategori HPP', 'kategori_hpp'], '');
        let isAutoHpp = false;
        if (!idKategoriHpp || String(idKategoriHpp).trim() === '') {
          const autoH = clientDetectIdKategoriHpp(rawSku, nama, hppOptions);
          if (autoH) {
            idKategoriHpp = autoH;
            isAutoHpp = true;
          }
        }

        return {
          _index: i + 1,
          kode_sku: String(rawSku).trim(),
          nama_produk: String(nama).trim(),
          kategori: String(kategori).trim(),
          satuan: String(satuan).trim(),
          harga_jual: hargaJual,
          harga_modal: hargaModal,
          stok_fisik: stokFisik,
          status: String(status).trim(),
          status_order: String(statusOrder).trim(),
          tipe_set: String(tipeSet).trim(),
          sku_kain: String(skuKain).trim(),
          is_auto_kain: isAutoKain,
          estimasi_kain: estimasiKain,
          id_kategori_hpp: String(idKategoriHpp).trim(),
          is_auto_hpp: isAutoHpp
        };
      }).filter(row => row.kode_sku || row.nama_produk);

      const autoKCount = parsed.filter(p => p.is_auto_kain).length;
      const autoHCount = parsed.filter(p => p.is_auto_hpp).length;
      const autoInfo = (autoKCount > 0 || autoHCount > 0) ? ` (${autoKCount} SKU Kain & ${autoHCount} HPP terisi otomatis)` : '';
      const multiInfoParts = [];
      if (parsedKain.length > 0) multiInfoParts.push(`${parsedKain.length} SKU Kain`);
      if (parsedHpp.length > 0) multiInfoParts.push(`${parsedHpp.length} HPP`);
      if (parsedKategori.length > 0) multiInfoParts.push(`${parsedKategori.length} Kategori`);
      const multiInfo = multiInfoParts.length > 0 ? ` + [${multiInfoParts.join(', ')}]` : '';

      setImportRows(parsed);
      toastSuccess(`Berhasil memuat ${parsed.length} baris produk${multiInfo}${autoInfo}`);
    } catch (err) {
      console.error('Error parse file:', err);
      toastError(`Gagal membaca file: ${err.message}`);
    } finally {
      setIsParsingImport(false);
    }
  };

  const handleExecuteImport = async () => {
    if (importRows.length === 0 && importKainRows.length === 0 && importHppRows.length === 0 && importKategoriRows.length === 0) {
      toastError('Tidak ada baris data untuk diimport!');
      return;
    }

    setIsSubmittingImport(true);
    try {
      const payload = {
        kode_perusahaan: activeCompany?.code || 'RSG',
        items: importRows,
        kain_items: importKainRows,
        hpp_items: importHppRows,
        kategori_items: importKategoriRows
      };

      const res = await fetch('/api/marketplace/master/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal import produk ke server');
      }

      setImportResult(json);
      const s = json.summary || {};
      const newKatMsg = s.kategori_baru ? ` (+${s.kategori_baru} Kategori Baru)` : '';
      const autoRelMsg = (s.kain_auto_terdeteksi || s.hpp_auto_terdeteksi) 
        ? ` (Auto-deteksi: +${s.kain_auto_terdeteksi || 0} Kain, +${s.hpp_auto_terdeteksi || 0} HPP)` 
        : '';
      const refParts = [];
      if (s.ref_kain_count > 0) refParts.push(`+${s.ref_kain_count} SKU Kain`);
      if (s.ref_hpp_count > 0) refParts.push(`+${s.ref_hpp_count} HPP`);
      if (s.ref_kategori_count > 0) refParts.push(`+${s.ref_kategori_count} Kategori`);
      const refMsg = refParts.length > 0 ? ` [Sheet Referensi: ${refParts.join(', ')}]` : '';

      toastSuccess(
        `Import selesai! +${s.inserted || 0} Baru, ~${s.updated || 0} Diupdate, =${s.skipped || 0} Skip${newKatMsg}${autoRelMsg}${refMsg}`
      );
      fetchHppList();
      fetchKainList();

      // Sinkronisasi kategori baru ke localStorage & state jika ada penambahan otomatis
      if (Array.isArray(json.new_categories) && json.new_categories.length > 0) {
        try {
          const saved = localStorage.getItem(KATEGORI_STORAGE_KEY);
          let currentList = [];
          if (saved) currentList = JSON.parse(saved);
          if (!Array.isArray(currentList)) currentList = [];

          json.new_categories.forEach(newKat => {
            const trimmed = String(newKat).trim();
            if (!currentList.some(k => String(k.nama || '').trim().toLowerCase() === trimmed.toLowerCase())) {
              currentList.push({
                id: Date.now() + Math.floor(Math.random() * 1000),
                nama: trimmed,
                deskripsi: 'Ditambahkan otomatis saat import produk',
                status: 'Aktif'
              });
            }
          });

          localStorage.setItem(KATEGORI_STORAGE_KEY, JSON.stringify(currentList));
          setKategoriOptions(currentList.filter(k => k.status !== 'Nonaktif').map(k => k.nama));
          window.dispatchEvent(new Event('kategori_updated'));
        } catch (e) {}
      }

      loadMasterProduk(1, entriesPerPage);
    } catch (err) {
      toastError(`Gagal import: ${err.message}`);
    } finally {
      setIsSubmittingImport(false);
    }
  };

  const [serverCounts, setServerCounts] = useState({
    semua: 0,
    tersedia: 0,
    menipis: 0,
    habis: 0,
    po: 0,
    ready: 0,
    induk: 0
  });

  const mapMasterItem = useCallback((p, allRaw = []) => {
    const detectedBundle = detectBundleSet(p.nama_produk, p.kode_sku);
    const tipeSet = p.tipe_set || (detectedBundle.isBundle ? 'Satu Setel' : 'Single');
    let bundleItems = [];
    try {
      bundleItems = Array.isArray(p.bundle_items) ? p.bundle_items : (typeof p.bundle_items === 'string' && p.bundle_items ? JSON.parse(p.bundle_items) : []);
    } catch (e) {
      bundleItems = [];
    }

    const baseItem = {
      id: p.id,
      company_code: p.kode_perusahaan || 'RSG',
      nama_produk: p.nama_produk,
      sku: p.kode_sku,
      sku_induk: p.sku_induk || '',
      size_label: p.size_label || '',
      kategori: p.kategori || 'Gamis Casual',
      tipe_set: tipeSet,
      bundle_items: bundleItems,
      status_order: p.status_order || detectStatusOrder(p.nama_produk, p.kode_sku),
      varian: p.varian || 'Standar',
      stok: Number(p.stok_fisik || 0),
      min_stok: 5,
      satuan: p.satuan || 'PCS',
      harga_beli: Number(p.harga_modal || 0),
      harga_jual: Number(p.harga_jual || 0),
      sku_kain: p.sku_kain || '',
      nama_kain: p.nama_kain || '',
      jenis_kain: p.jenis_kain || '',
      warna_kain: p.warna_kain || '',
      estimasi_kain: (() => {
        const raw = p.estimasi_kain ?? p.panjang_kain_cm;
        const num = parseFloat(String(raw ?? '').replace(/[^0-9.]/g, ''));
        return !isNaN(num) ? Math.round(num) : 200;
      })(),
      harga_kain_cm: Number(p.harga_kain_cm || 150),
      id_kategori_hpp: p.id_kategori_hpp || '',
      nama_kategori_hpp: p.nama_kategori_hpp || '',
      hpp_kategori: Number(p.hpp_kategori || 0),
      toko_terhubung: Array.isArray(p.toko_terhubung) ? p.toko_terhubung : []
    };

    if ((baseItem.tipe_set === 'Satu Setel' || baseItem.tipe_set === 'Bundle') || (baseItem.sku && baseItem.sku.startsWith('SET-'))) {
      const needsParse = !baseItem.bundle_items || baseItem.bundle_items.length === 0 || baseItem.bundle_items.some(bi => !bi.produk_id);
      if (needsParse) {
        const parsed = parseBundleComponents(baseItem.sku, baseItem.nama_produk, allRaw, baseItem.harga_beli, baseItem.estimasi_kain, baseItem.harga_kain_cm);
        const merged = parsed.map((pi, idx) => {
          const existing = baseItem.bundle_items?.[idx];
          return existing ? { ...existing, produk_id: existing.produk_id || pi.produk_id, sku: existing.sku || pi.sku } : pi;
        });
        return { ...baseItem, bundle_items: merged };
      }
    }
    return baseItem;
  }, []);

  // Fetch data produk langsung dari MySQL per halaman (Server-side Pagination)
  const loadMasterProduk = async (page = currentPage, limit = entriesPerPage) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeCompany?.code) params.set('kode_perusahaan', activeCompany.code);
      params.set('page', page);
      params.set('limit', limit);
      if (viewMode === 'grouped') params.set('group_by', 'sku_induk');
      if (search.trim()) params.set('search', search.trim());
      if (filterKategori !== 'Semua') params.set('kategori', filterKategori);
      if (filterTipeSet !== 'Semua') params.set('tipe_set', filterTipeSet);
      if (filterStatusOrder !== 'Semua') params.set('status_order', filterStatusOrder);
      if (filterStatus !== 'Semua') params.set('status', filterStatus);
      if (filterSkuKain !== 'Semua') params.set('sku_kain', filterSkuKain);
      if (filterSkuInduk !== 'Semua') params.set('sku_induk', filterSkuInduk);
      if (filterToko !== 'Semua') params.set('toko', filterToko);
      if (activeFilterTab && activeFilterTab !== 'semua') params.set('tab', activeFilterTab);

      const res = await fetch(`/api/marketplace/master?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        const rawData = Array.isArray(json) ? json : (json.data || []);
        const pagination = json.pagination || { total: rawData.length, totalPages: Math.ceil(rawData.length / limit) || 1 };

        if (json.counts) {
          setServerCounts(prev => ({ ...prev, ...json.counts }));
        }

        if (json.grouped) {
          const allFlatChildren = rawData.flatMap(g => Array.isArray(g.variants) ? g.variants : []);
          const mappedGroups = rawData.map(g => {
            const mappedVariants = (Array.isArray(g.variants) ? g.variants : []).map(v => mapMasterItem(v, allFlatChildren));
            return {
              ...g,
              variants: mappedVariants
            };
          });
          setGroupedList(mappedGroups);
          setProdukList(mappedGroups.flatMap(g => g.variants));
          setTotalCount(pagination.total);
          setTotalPages(pagination.totalPages);
          setIsLoading(false);
          return;
        }

        const mapped = rawData.map(p => mapMasterItem(p, rawData));
        setGroupedList([]);
        setProdukList(mapped);
        setTotalCount(pagination.total);
        setTotalPages(pagination.totalPages);
        setIsLoading(false);
        return;
      }
    } catch (err) {
      console.warn('Gagal load produk dari database:', err.message);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadMasterProduk(currentPage, entriesPerPage);
  }, [currentPage, entriesPerPage, viewMode, search, filterKategori, filterTipeSet, filterStatusOrder, filterStatus, filterSkuKain, filterSkuInduk, filterToko, activeFilterTab, activeCompany?.code]);

  // Form State
  const initialForm = {
    nama_produk: '',
    sku: '',
    sku_induk: '',
    barcode: '',
    kategori: 'Gamis Syari',
    tipe_set: 'Single',
    status_order: 'Ready Stok',
    varian: 'Hitam Jetblack - Size L',
    stok: 20,
    min_stok: 5,
    satuan: 'PCS',
    harga_beli: 150000,
    harga_jual: 250000,
    sku_kain: '',
    nama_kain: '',
    estimasi_kain: 200,
    harga_kain_cm: 200,
    id_kategori_hpp: '',
    bundle_items: [] // Komponen pemisah jika produk bertipe Bundle / Setel
  };
  const [formData, setFormData] = useState(initialForm);

  // Daftar opsi Kategori HPP dari master_hpp_produk
  const [hppOptions, setHppOptions] = useState([]);

  const fetchHppList = useCallback(async () => {
    try {
      const res = await fetch('/api/marketplace/hpp-produk');
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.data)) {
          setHppOptions(json.data.map(h => ({
            value: h.id_kategori_hpp,
            label: `${h.nama_kategori_hpp} (HPP: Rp ${Number(h.total_hpp || 0).toLocaleString('id-ID')})`,
            total_hpp: Number(h.total_hpp || 0)
          })));
        }
      }
    } catch (e) {
      console.warn('Gagal memuat HPP options:', e);
    }
  }, []);

  const fetchKainList = useCallback(async () => {
    try {
      const res = await fetch('/api/kain/master');
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.data)) {
          setKainOptions(json.data.map(k => ({
            value: k.kode_sku_kain,
            label: `${k.nama_kain} (${k.kode_sku_kain})${Number(k.harga_per_meter) > 0 ? ` - Rp ${Number(k.harga_per_meter).toLocaleString('id-ID')}/m` : ''}`,
            sku: k.kode_sku_kain,
            nama_kain: k.nama_kain,
            jenis_kain: k.jenis_kain,
            warna: k.warna,
            harga_per_meter: Number(k.harga_per_meter) || 0,
            harga_kain_cm: Math.round((Number(k.harga_per_meter) || 0) / 100)
          })));
        }
      }
    } catch (e) {
      console.warn('Gagal memuat Kain options:', e);
    }
  }, []);

  const fetchStoresList = useCallback(async () => {
    try {
      const res = await fetch('/api/marketplace/stores');
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.data)) {
          setTokoOptions(json.data);
        }
      }
    } catch (e) {}
  }, []);

  const fetchSkuIndukList = useCallback(async () => {
    try {
      const qs = activeCompany?.code ? `?kode_perusahaan=${encodeURIComponent(activeCompany.code)}` : '';
      const res = await fetch(`/api/marketplace/master/sku-induk-list${qs}`);
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.data)) {
          setSkuIndukOptions(json.data);
        }
      }
    } catch (e) {}
  }, [activeCompany?.code]);

  useEffect(() => {
    fetchHppList();
    fetchKainList();
    fetchStoresList();
  }, [fetchHppList, fetchKainList, fetchStoresList]);

  useEffect(() => {
    fetchSkuIndukList();
  }, [fetchSkuIndukList]);

  // Dynamic Kategori List from Storage
  const [kategoriOptions, setKategoriOptions] = useState(() => {
    try {
      const saved = localStorage.getItem(KATEGORI_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter(k => k.status !== 'Nonaktif').map(k => k.nama);
        }
      }
    } catch (e) {}
    return INITIAL_KATEGORI_DATA.map(k => k.nama);
  });

  useEffect(() => {
    const handleKategoriUpdate = () => {
      try {
        const saved = localStorage.getItem(KATEGORI_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setKategoriOptions(parsed.filter(k => k.status !== 'Nonaktif').map(k => k.nama));
          }
        }
      } catch (e) {}
    };

    const fetchKategoriFromDb = async () => {
      try {
        const res = await fetch('/api/marketplace/kategori');
        const json = await res.json();
        if (res.ok && json.status === 'success' && Array.isArray(json.data) && json.data.length > 0) {
          const activeList = json.data.filter(k => k.status !== 'Nonaktif').map(k => k.nama);
          if (activeList.length > 0) {
            setKategoriOptions(activeList);
            localStorage.setItem(KATEGORI_STORAGE_KEY, JSON.stringify(json.data));
          }
        }
      } catch (err) {}
    };

    fetchKategoriFromDb();

    window.addEventListener('kategori_updated', handleKategoriUpdate);
    window.addEventListener('storage', handleKategoriUpdate);
    return () => {
      window.removeEventListener('kategori_updated', handleKategoriUpdate);
      window.removeEventListener('storage', handleKategoriUpdate);
    };
  }, []);

  // Sync to local storage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(produkList));
      window.dispatchEvent(new Event('storage'));
    } catch (e) {}
  }, [produkList]);

  // Summary counts dari keseluruhan database (Server-side)
  const totalProduk = serverCounts.semua;
  const totalTersedia = serverCounts.tersedia;
  const totalMenipis = serverCounts.menipis;
  const totalHabis = serverCounts.habis;
  const totalPO = serverCounts.po;
  const totalReady = serverCounts.ready;

  // Data yang ditampilkan langsung berasal dari server yang sudah dipaginasi
  const paginatedList = produkList;

  const changeTab = (tab) => {
    setActiveFilterTab(tab);
    setCurrentPage(1);
  };

  const handleRefresh = () => {
    setSearch('');
    setActiveFilterTab('semua');
    setFilterKategori('Semua');
    setFilterTipeSet('Semua');
    setFilterStatusOrder('Semua');
    setFilterStatus('Semua');
    setFilterSkuKain('Semua');
    setFilterSkuInduk('Semua');
    setFilterToko('Semua');
    setCurrentPage(1);
    setSelectedIds([]);
    loadMasterProduk();
    fetchSkuIndukList();
    toastSuccess('Data produk berhasil diperbarui dari database');
  };

  const handleAutoDetectSkuInduk = async () => {
    if (isDetectingSkuInduk) return;
    const confirmed = await showConfirm(
      'Deteksi Otomatis SKU Induk?',
      'Sistem akan mendeteksi SKU Induk dari seluruh kode SKU produk di Master Produk (contoh: PO-BB-TK-LPJ-XL & PO-BB-TK-LPJ-L -> PO-BB-TK-LPJ) dan menyimpannya ke database MySQL.',
      'Ya, Deteksi Sekarang',
      'Batal'
    );
    if (!confirmed) return;

    setIsDetectingSkuInduk(true);
    try {
      const res = await fetch('/api/marketplace/master/detect-sku-induk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false })
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal mendeteksi SKU Induk');
      }
      toastSuccess(json.message || 'Deteksi SKU Induk selesai!');
      await fetchSkuIndukList();
      loadMasterProduk(1, entriesPerPage);
    } catch (err) {
      toastError(`Gagal deteksi SKU Induk: ${err.message}`);
    } finally {
      setIsDetectingSkuInduk(false);
    }
  };

  // Toggle item selection
  const toggleSelectOne = (id) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllPage = () => {
    const pageItemIds = viewMode === 'grouped'
      ? groupedList.flatMap(g => (g.variants || []).map(v => v.id))
      : paginatedList.map(i => i.id);
    const allSelected = pageItemIds.length > 0 && pageItemIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !pageItemIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...pageItemIds])));
    }
  };

  const toggleSelectGroup = (group) => {
    const groupIds = (group?.variants || []).map(v => v.id);
    if (groupIds.length === 0) return;
    const allSelected = groupIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !groupIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...groupIds])));
    }
  };

  const openGroupModal = (skuInduk) => {
    setActiveGroupSkuInduk(skuInduk);
    setModalGroupSearch('');
    setModalGroupSizeFilter('Semua');
  };

  const closeGroupModal = () => {
    setActiveGroupSkuInduk(null);
  };

  const activeGroupModal = activeGroupSkuInduk
    ? (groupedList.find(g => g.sku_induk === activeGroupSkuInduk) || null)
    : null;

  useEffect(() => {
    if (!activeGroupSkuInduk) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !isFormModalOpen && !isDetailModalOpen && !isIntegrasiModalOpen && !hppModalData) {
        closeGroupModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeGroupSkuInduk, isFormModalOpen, isDetailModalOpen, isIntegrasiModalOpen, hppModalData]);

  // Batch action: Ubah masal status order (PO atau Ready Stok)
  const handleBatchSetStatusOrder = async (targetStatus) => {
    if (selectedIds.length === 0) {
      toastError('Pilih setidaknya 1 produk terlebih dahulu!');
      return;
    }

    const confirmed = await showConfirm(
      `Ubah ke ${targetStatus}?`,
      `Ubah status order ${selectedIds.length} produk terpilih menjadi "${targetStatus}"?`,
      `Ya, Ubah ke ${targetStatus}`,
      'Batal'
    );
    if (!confirmed) return;

    setIsBatchProcessing(true);
    try {
      const res = await fetch('/api/marketplace/master/batch-status-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, status_order: targetStatus })
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal update status di server');
      }

      setProdukList(prev => prev.map(p => selectedIds.includes(p.id) ? { ...p, status_order: targetStatus } : p));
      if (viewMode === 'grouped') {
        await loadMasterProduk(currentPage, entriesPerPage);
      }
      toastSuccess(`Berhasil mengubah ${selectedIds.length} produk menjadi "${targetStatus}"!`);
      setSelectedIds([]);
    } catch (err) {
      toastError(`Gagal: ${err.message}`);
    } finally {
      setIsBatchProcessing(false);
    }
  };

  // Batch action: Deteksi otomatis masal (PO jika ada kata PO / Custom, bukan Polos)
  const handleBatchAutoDetectStatusOrder = async (useSelectionOnly = true) => {
    const targets = (useSelectionOnly && selectedIds.length > 0)
      ? produkList.filter(p => selectedIds.includes(p.id))
      : filteredList;

    if (targets.length === 0) {
      toastError('Tidak ada produk untuk dideteksi!');
      return;
    }

    const itemsToUpdate = targets.map(p => ({
      id: p.id,
      status_order: detectStatusOrder(p.nama_produk, p.sku)
    }));

    const countPO = itemsToUpdate.filter(i => i.status_order === 'PO').length;
    const countReady = itemsToUpdate.length - countPO;

    const confirmed = await showConfirm(
      'Deteksi Otomatis PO & Ready Stok?',
      `Sistem akan menganalisis nama & SKU dari ${targets.length} produk. Kata PO, Pre Order & Custom akan otomatis dijadikan PO, lainnya Ready Stok.\n\nHasil analisis: ${countPO} PO, ${countReady} Ready Stok. Terapkan?`,
      'Ya, Terapkan Sekarang',
      'Batal'
    );
    if (!confirmed) return;

    setProcessMessage(`Mendeteksi Status PO & Ready Stok untuk ${targets.length} produk...`);
    setIsBatchProcessing(true);
    try {
      const res = await fetch('/api/marketplace/master/batch-status-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: itemsToUpdate })
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal menyimpan hasil deteksi');
      }

      const mapUpdates = new Map(itemsToUpdate.map(it => [it.id, it.status_order]));
      setProdukList(prev => prev.map(p => mapUpdates.has(p.id) ? { ...p, status_order: mapUpdates.get(p.id) } : p));
      toastSuccess(`Berhasil! ${countPO} produk diset PO, ${countReady} produk diset Ready Stok.`);
      setSelectedIds([]);
    } catch (err) {
      toastError(`Gagal deteksi: ${err.message}`);
    } finally {
      setIsBatchProcessing(false);
    }
  };

  // Deteksi Otomatis Produk Bundle / Satu Setel (Mendeteksi SET-, Setelan, dll)
  const handleAutoDetectBundle = async (onlySelected = false) => {
    const targets = onlySelected && selectedIds.length > 0
      ? produkList.filter(p => selectedIds.includes(p.id))
      : filteredList;

    if (targets.length === 0) {
      toastError('Tidak ada produk untuk dideteksi!');
      return;
    }

    const itemsToUpdate = targets.map(p => {
      const detectedTipe = detectBundleSet(p.nama_produk, p.sku);
      let updatedBundleItems = Array.isArray(p.bundle_items) ? [...p.bundle_items] : [];
      
      // Jika terdeteksi Satu Setel / Bundle dan belum ada komponennya atau belum linked ke master
      if (detectedTipe === 'Satu Setel' && (updatedBundleItems.length === 0 || updatedBundleItems.some(bi => !bi.produk_id))) {
        updatedBundleItems = parseBundleComponents(p.sku, p.nama_produk, produkList, p.harga_beli, p.estimasi_kain, p.harga_kain_cm);
      }

      return {
        ...p,
        tipe_set: detectedTipe,
        bundle_items: updatedBundleItems
      };
    });

    const countBundle = itemsToUpdate.filter(i => i.tipe_set === 'Satu Setel').length;
    const countSingle = itemsToUpdate.length - countBundle;

    const confirmed = await showConfirm(
      'Deteksi Bundle / Satu Setel?',
      `Sistem akan menganalisis nama & SKU dari ${targets.length} produk. SKU berawalan "SET-" atau nama yang memuat "Setelan/1 Set/Bundle" akan diset sebagai Bundle (Satu Setel).\n\nHasil: ${countBundle} Bundle/Setel, ${countSingle} Single. Terapkan?`,
      'Ya, Terapkan Sekarang',
      'Batal'
    );
    if (!confirmed) return;

    setProcessMessage(`Mendeteksi & Menyimpan ${countBundle} Paket Bundle ke Database...`);
    setIsBatchProcessing(true);
    try {
      // 1. Simpan permanen ke database MySQL
      const payloadItems = itemsToUpdate.map(it => ({
        id: it.id,
        tipe_set: it.tipe_set,
        bundle_items: it.bundle_items
      }));

      try {
        await fetch('/api/marketplace/master/batch-bundle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: payloadItems })
        });
      } catch (apiErr) {
        console.warn('Gagal sync batch-bundle ke backend API:', apiErr);
      }

      const mapUpdates = new Map(itemsToUpdate.map(it => [it.id, it]));
      setProdukList(prev => prev.map(p => mapUpdates.has(p.id) ? mapUpdates.get(p.id) : p));
      
      const updatedAll = produkList.map(p => mapUpdates.has(p.id) ? mapUpdates.get(p.id) : p);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedAll));
      } catch (e) {}

      toastSuccess(`Berhasil! ${countBundle} produk diset Bundle dan disimpan permanen ke Database.`);
      setSelectedIds([]);
    } catch (err) {
      toastError(`Gagal deteksi bundle: ${err.message}`);
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleOpenAdd = (prefillGroup = null) => {
    setEditingId(null);
    const nextId = produkList.length > 0 ? Math.max(...produkList.map(p => p.id)) + 1 : 1;
    const defaultSku = `PRD-260${String(nextId).padStart(4, '0')}`;
    const hasPrefill = Boolean(prefillGroup && prefillGroup.sku_induk);
    setFormData({
      ...initialForm,
      sku: hasPrefill ? `${prefillGroup.sku_induk}-` : defaultSku,
      sku_induk: hasPrefill ? prefillGroup.sku_induk : '',
      nama_produk: hasPrefill ? (prefillGroup.nama_produk || '') : '',
      kategori: hasPrefill ? (prefillGroup.kategori || initialForm.kategori) : initialForm.kategori,
      tipe_set: hasPrefill ? (prefillGroup.tipe_set || 'Single') : initialForm.tipe_set,
      sku_kain: hasPrefill ? (prefillGroup.sku_kain || '') : '',
      nama_kain: hasPrefill ? (prefillGroup.nama_kain || '') : ''
    });
    setIsFormModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    setEditingId(item.id);
    let bundleItems = Array.isArray(item.bundle_items) ? JSON.parse(JSON.stringify(item.bundle_items)) : [];
    const isBundle = (item.tipe_set === 'Satu Setel' || item.tipe_set === 'Bundle') || (item.sku && item.sku.startsWith('SET-'));
    
    // Jika bundle tapi bundle_items kosong atau belum memiliki produk_id, auto-parse dari SKU
    if (isBundle && (bundleItems.length === 0 || bundleItems.some(bi => !bi.produk_id))) {
      const parsed = parseBundleComponents(item.sku, item.nama_produk, produkList, item.harga_beli, item.estimasi_kain, item.harga_kain_cm);
      bundleItems = parsed.map((pi, idx) => {
        const existing = bundleItems[idx];
        return existing ? { ...existing, produk_id: existing.produk_id || pi.produk_id, sku: existing.sku || pi.sku } : pi;
      });
    }

    setFormData({
      ...item,
      sku_induk: item.sku_induk || detectSkuInduk(item.sku),
      id_kategori_hpp: item.id_kategori_hpp || '',
      sku_kain: item.sku_kain || '',
      nama_kain: item.nama_kain || '',
      estimasi_kain: (() => { const r = item.estimasi_kain ?? item.panjang_kain_cm; const n = parseFloat(String(r ?? '').replace(/[^0-9.]/g, '')); return !isNaN(n) ? Math.round(n) : 200; })(),
      harga_kain_cm: item.harga_kain_cm !== undefined ? item.harga_kain_cm : 150,
      bundle_items: bundleItems
    });
    setIsFormModalOpen(true);
  };

  const handleOpenDetail = (item) => {
    let resolvedItem = { ...item };
    const isBundle = (item.tipe_set === 'Satu Setel' || item.tipe_set === 'Bundle') || (item.sku && item.sku.startsWith('SET-'));
    let bundleItems = Array.isArray(item.bundle_items) ? [...item.bundle_items] : [];
    if (isBundle && (bundleItems.length === 0 || bundleItems.some(bi => !bi.produk_id))) {
      const parsed = parseBundleComponents(item.sku, item.nama_produk, produkList, item.harga_beli, item.estimasi_kain, item.harga_kain_cm);
      bundleItems = parsed.map((pi, idx) => {
        const existing = bundleItems[idx];
        return existing ? { ...existing, produk_id: existing.produk_id || pi.produk_id, sku: existing.sku || pi.sku } : pi;
      });
      resolvedItem.bundle_items = bundleItems;
    }
    resolvedItem.toko_terhubung = Array.isArray(item.toko_terhubung) ? [...item.toko_terhubung] : [];
    setSelectedProduk(resolvedItem);
    setIsDetailModalOpen(true);

    // Tarik data toko terhubung terlengkap langsung dari API produk marketplace secara real-time
    if (item.sku || item.nama_produk) {
      const cleanItemSku = (item.sku || '').toLowerCase().replace(/^(rsg|byr|off)-/i, '').replace(/^po-/i, '').trim();
      const cleanItemNama = (item.nama_produk || '').toLowerCase().trim();
      const q = cleanItemSku || (item.sku || '').trim() || cleanItemNama;

      fetch(`/api/marketplace/products?search=${encodeURIComponent(q)}&limit=250`)
        .then(res => res.json())
        .then(json => {
          const list = Array.isArray(json.data) ? json.data : [];

          const matchedStores = [...(resolvedItem.toko_terhubung || [])];
          const seen = new Set(matchedStores.map(st => `${st.saluran}_${st.id_toko || st.nama_toko}_${st.sku_marketplace || ''}`));

          list.forEach(pm => {
            const pmSku = (pm.sku_marketplace || '').toLowerCase().trim();
            const pmSkuClean = pmSku.replace(/^(rsg|byr|off)-/i, '').replace(/^po-/i, '').trim();
            const pmNama = (pm.nama_produk || '').toLowerCase().trim();

            const isSkuMatch = cleanItemSku && pmSku && (
              pmSku === (item.sku || '').toLowerCase().trim() ||
              pmSkuClean === cleanItemSku ||
              pmSku.includes(cleanItemSku) ||
              cleanItemSku.includes(pmSkuClean)
            );
            const isNamaMatch = cleanItemNama && pmNama && (
              pmNama === cleanItemNama ||
              pmNama.includes(cleanItemNama) ||
              cleanItemNama.includes(pmNama)
            );

            if (isSkuMatch || isNamaMatch) {
              const uKey = `${pm.channel || pm.saluran}_${pm.shopId || pm.id_toko || pm.shopName || pm.nama_toko}_${pm.sku_marketplace || ''}`;
              if (!seen.has(uKey)) {
                seen.add(uKey);
                matchedStores.push({
                  saluran: pm.channel || pm.saluran || 'marketplace',
                  nama_saluran: pm.channelName || pm.nama_saluran || (pm.channel === 'shopee' ? 'Shopee' : 'TikTok Shop'),
                  nama_toko: pm.shopName || pm.nama_toko || (pm.channel === 'shopee' ? 'Shopee Store' : 'TikTok Shop'),
                  id_toko: pm.shopId || pm.id_toko,
                  stok_marketplace: Number(pm.stok_marketplace || 0),
                  harga_jual: Number(pm.harga_jual || 0),
                  sku_marketplace: pm.sku_marketplace || item.sku
                });
              }
            }
          });

          if (matchedStores.length > 0) {
            setSelectedProduk(prev => {
              if (prev && (prev.id === item.id || prev.sku === item.sku)) {
                return { ...prev, toko_terhubung: matchedStores };
              }
              return prev;
            });
            setProdukList(prev => prev.map(p => (p.id === item.id || p.sku === item.sku) ? { ...p, toko_terhubung: matchedStores } : p));
          }
        })
        .catch(err => console.warn('Gagal memuat toko terhubung:', err));
    }
  };

  // Helper Bundle / Paket Setel Components
  const handleAddBundleItem = () => {
    // Cari produk single pertama sebagai template
    const singleProds = produkList.filter(p => (p.tipe_set || 'Single') === 'Single');
    const pRef = singleProds[0] || produkList[0] || {
      id: 0,
      nama_produk: 'Komponen Baru (Baju/Celana/Dll)',
      sku: 'SKU-KOMP',
      nama_kain: 'Kain Polos',
      estimasi_kain: 100,
      harga_kain_cm: 150,
      harga_beli: 30000
    };

    const newItem = {
      id: `bi-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      produk_id: pRef.id || null,
      nama_komponen: pRef.nama_produk || 'Komponen Baju',
      sku: pRef.sku || '',
      qty: 1,
      kain_nama: pRef.nama_kain || pRef.sku_kain || 'Kain',
      estimasi_kain: (() => { const r = pRef.estimasi_kain ?? pRef.panjang_kain_cm; const n = parseFloat(String(r ?? '').replace(/[^0-9.]/g, '')); return !isNaN(n) ? Math.round(n) : 120; })(),
      harga_kain_cm: Number(pRef.harga_kain_cm || 150),
      harga_modal_item: Number(pRef.harga_beli || 35000)
    };

    setFormData(prev => {
      const nextItems = [...(prev.bundle_items || []), newItem];
      // Auto kalkulasi total modal dan estimasi kain dari gabungan item
      const totalModal = nextItems.reduce((acc, it) => acc + (Number(it.harga_modal_item || 0) * (Number(it.qty) || 1)), 0);
      const totalCm = Math.round(nextItems.reduce((acc, it) => acc + (Number(it.estimasi_kain || it.panjang_kain_cm || 0) * (Number(it.qty) || 1)), 0));
      const avgHargaCm = nextItems.length > 0 ? Math.round(nextItems.reduce((acc, it) => acc + Number(it.harga_kain_cm || 0), 0) / nextItems.length) : 150;

      return {
        ...prev,
        bundle_items: nextItems,
        harga_beli: totalModal > 0 ? totalModal : prev.harga_beli,
        estimasi_kain: totalCm > 0 ? totalCm : prev.estimasi_kain,
        harga_kain_cm: avgHargaCm
      };
    });
  };

  const handleRemoveBundleItem = (index) => {
    setFormData(prev => {
      const nextItems = (prev.bundle_items || []).filter((_, i) => i !== index);
      const totalModal = nextItems.reduce((acc, it) => acc + (Number(it.harga_modal_item || 0) * (Number(it.qty) || 1)), 0);
      const totalCm = Math.round(nextItems.reduce((acc, it) => acc + (Number(it.estimasi_kain || it.panjang_kain_cm || 0) * (Number(it.qty) || 1)), 0));
      const avgHargaCm = nextItems.length > 0 ? Math.round(nextItems.reduce((acc, it) => acc + Number(it.harga_kain_cm || 0), 0) / nextItems.length) : 150;

      return {
        ...prev,
        bundle_items: nextItems,
        harga_beli: totalModal > 0 ? totalModal : prev.harga_beli,
        estimasi_kain: totalCm > 0 ? totalCm : prev.estimasi_kain,
        harga_kain_cm: avgHargaCm
      };
    });
  };

  const handleUpdateBundleItem = (index, field, val) => {
    setFormData(prev => {
      const nextItems = [...(prev.bundle_items || [])];
      let updatedItem = { ...nextItems[index], [field]: val };

      // Jika user memilih produk dari master untuk komponen ini
      if (field === 'produk_id') {
        const found = produkList.find(p => String(p.id) === String(val));
        if (found) {
          updatedItem = {
            ...updatedItem,
            produk_id: found.id,
            nama_komponen: found.nama_produk,
            sku: found.sku,
            kain_nama: found.nama_kain || found.sku_kain || 'Kain',
            estimasi_kain: Number(found.estimasi_kain || found.panjang_kain_cm || 100),
            harga_kain_cm: Number(found.harga_kain_cm || 150),
            harga_modal_item: Number(found.harga_beli || 0)
          };
        } else {
          updatedItem.produk_id = val;
        }
      } else if (field === 'sku') {
        const found = produkList.find(p => p.sku && p.sku.toLowerCase() === (val || '').toLowerCase());
        if (found) {
          updatedItem = {
            ...updatedItem,
            produk_id: found.id,
            nama_komponen: found.nama_produk,
            sku: found.sku,
            kain_nama: found.nama_kain || found.sku_kain || 'Kain',
            estimasi_kain: Number(found.estimasi_kain || found.panjang_kain_cm || 100),
            harga_kain_cm: Number(found.harga_kain_cm || 150),
            harga_modal_item: Number(found.harga_beli || 0)
          };
        } else {
          updatedItem.sku = val;
        }
      }

      nextItems[index] = updatedItem;

      const totalModal = nextItems.reduce((acc, it) => acc + (Number(it.harga_modal_item || 0) * (Number(it.qty) || 1)), 0);
      const totalCm = Math.round(nextItems.reduce((acc, it) => acc + (Number(it.estimasi_kain || it.panjang_kain_cm || 0) * (Number(it.qty) || 1)), 0));
      const avgHargaCm = nextItems.length > 0 ? Math.round(nextItems.reduce((acc, it) => acc + Number(it.harga_kain_cm || 0), 0) / nextItems.length) : 150;

      return {
        ...prev,
        bundle_items: nextItems,
        harga_beli: totalModal > 0 ? totalModal : prev.harga_beli,
        estimasi_kain: totalCm > 0 ? totalCm : prev.estimasi_kain,
        harga_kain_cm: avgHargaCm
      };
    });
  };

  const handleDelete = async (item) => {
    const confirmed = await showConfirm(
      'Hapus Produk?',
      `Yakin ingin menghapus "${item.nama_produk}" (${item.sku})? Data yang dihapus tidak bisa dikembalikan.`,
      'Ya, Hapus Produk',
      'Batal'
    );
    if (confirmed) {
      try {
        await fetch(`/api/marketplace/master/${item.id}`, { method: 'DELETE' });
      } catch (e) {}
      setProdukList(prev => prev.filter(p => p.id !== item.id));
      if (viewMode === 'grouped') {
        await loadMasterProduk(currentPage, entriesPerPage);
        fetchSkuIndukList();
      }
      toastSuccess('Produk berhasil dihapus');
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!formData.nama_produk.trim()) {
      toastError('Nama produk wajib diisi!');
      return;
    }

    const resolvedSkuInduk = (formData.sku_induk || '').trim() || detectSkuInduk(formData.sku);

    if (editingId) {
      try {
        await fetch(`/api/marketplace/master/${editingId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nama_produk: formData.nama_produk,
            kategori: formData.kategori,
            satuan: formData.satuan,
            harga_jual: formData.harga_jual,
            harga_modal: formData.harga_beli,
            stok_fisik: formData.stok,
            status: formData.status || 'Aktif',
            status_order: formData.status_order || 'Ready Stok',
            kode_sku: formData.sku,
            sku_induk: resolvedSkuInduk,
            tipe_set: formData.tipe_set || 'Single',
            bundle_items: formData.bundle_items || [],
            estimasi_kain: Math.round(Number(formData.estimasi_kain) || 200),
            sku_kain: formData.sku_kain || null,
            id_kategori_hpp: formData.id_kategori_hpp || null
          })
        });
      } catch (err) {}
      const selectedHpp = hppOptions.find(h => h.value === formData.id_kategori_hpp);
      const selectedKain = kainOptions.find(k => k.value === formData.sku_kain);
      const updatedList = produkList.map(p => p.id === editingId ? { 
        ...formData, 
        sku_induk: resolvedSkuInduk,
        id: editingId,
        nama_kain: selectedKain ? selectedKain.nama_kain : p.nama_kain,
        harga_kain_cm: selectedKain ? (selectedKain.harga_kain_cm || 0) : p.harga_kain_cm,
        nama_kategori_hpp: selectedHpp ? selectedHpp.label.split(' (HPP:')[0] : '',
        hpp_kategori: selectedHpp ? selectedHpp.total_hpp : 0
      } : p);
      setProdukList(updatedList);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedList)); } catch (e) {}
      fetchSkuIndukList();
      if (viewMode === 'grouped') {
        loadMasterProduk(currentPage, entriesPerPage);
      }
      toastSuccess('Data produk berhasil diperbarui');
    } else {
      const newId = produkList.length > 0 ? Math.max(...produkList.map(p => p.id)) + 1 : 1;
      const selectedHpp = hppOptions.find(h => h.value === formData.id_kategori_hpp);
      const selectedKain = kainOptions.find(k => k.value === formData.sku_kain);
      const newProduk = {
        ...formData,
        sku_induk: resolvedSkuInduk,
        id: newId,
        company_code: activeCompany.code || 'RSG',
        status_order: formData.status_order || detectStatusOrder(formData.nama_produk, formData.sku),
        nama_kain: selectedKain ? selectedKain.nama_kain : '',
        harga_kain_cm: selectedKain ? (selectedKain.harga_kain_cm || 0) : 0,
        nama_kategori_hpp: selectedHpp ? selectedHpp.label.split(' (HPP:')[0] : '',
        hpp_kategori: selectedHpp ? selectedHpp.total_hpp : 0
      };

      try {
        await fetch('/api/marketplace/master', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kode_perusahaan: newProduk.company_code,
            kode_sku: newProduk.sku,
            sku_induk: resolvedSkuInduk,
            nama_produk: newProduk.nama_produk,
            kategori: newProduk.kategori,
            satuan: newProduk.satuan,
            harga_jual: newProduk.harga_jual,
            harga_modal: newProduk.harga_beli,
            stok_fisik: newProduk.stok,
            status: 'Aktif',
            status_order: newProduk.status_order,
            tipe_set: newProduk.tipe_set || 'Single',
            bundle_items: newProduk.bundle_items || [],
            estimasi_kain: Math.round(Number(newProduk.estimasi_kain) || 200),
            sku_kain: newProduk.sku_kain || null,
            id_kategori_hpp: newProduk.id_kategori_hpp || null
          })
        });
      } catch (err) {}

      const updatedList = [newProduk, ...produkList];
      setProdukList(updatedList);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedList)); } catch (e) {}
      fetchSkuIndukList();
      if (viewMode === 'grouped') {
        loadMasterProduk(currentPage, entriesPerPage);
      }
      toastSuccess('Produk baru berhasil ditambahkan');
    }
    setIsFormModalOpen(false);
  };

  const formatRupiah = (val) => {
    return 'Rp ' + Number(val || 0).toLocaleString('id-ID');
  };

  const renderProductRow = (item, { isChild = false, rowNumber = 1, sizeLabel = '' } = {}) => {
    const isSelected = selectedIds.includes(item.id);
    const savedInduk = (item.sku_induk || '').trim();
    const displayInduk = savedInduk || detectSkuInduk(item.sku);
    const isSavedInduk = Boolean(savedInduk);

    return (
      <tr
        key={isChild ? `child-${item.id}` : item.id}
        style={{
          backgroundColor: isSelected ? '#eff6ff' : (isChild ? '#f8fafc' : 'transparent'),
          transition: 'background-color 0.15s ease',
          cursor: 'default'
        }}
        onMouseEnter={(e) => {
          if (!isSelected) e.currentTarget.style.backgroundColor = isChild ? '#eef2ff' : '#f1f5f9';
        }}
        onMouseLeave={(e) => {
          if (!isSelected) e.currentTarget.style.backgroundColor = isChild ? '#f8fafc' : 'transparent';
        }}
      >
        {/* CHECKBOX */}
        <td style={{
          padding: '5px 8px',
          textAlign: 'center',
          border: '1px solid #cbd5e1',
          borderLeft: isChild ? '3px solid #6366f1' : '1px solid #cbd5e1'
        }}>
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => toggleSelectOne(item.id)}
            style={{ cursor: 'pointer' }}
          />
        </td>

        {/* NO / UKURAN VARIAN */}
        <td style={{ padding: '5px 8px', textAlign: 'center', color: '#64748b', fontWeight: '700', border: '1px solid #cbd5e1' }}>
          {isChild ? (
            <span style={{
              display: 'inline-block',
              padding: '2px 6px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: '800',
              fontFamily: 'monospace',
              backgroundColor: sizeLabel ? '#e0e7ff' : '#f1f5f9',
              color: sizeLabel ? '#3730a3' : '#64748b',
              border: sizeLabel ? '1px solid #c7d2fe' : '1px solid #cbd5e1'
            }}>
              {sizeLabel || '↳'}
            </span>
          ) : rowNumber}
        </td>

        {/* NAMA PRODUK & SKU */}
        <td style={{ padding: isChild ? '5px 8px 5px 20px' : '5px 8px', border: '1px solid #cbd5e1' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {item.foto_produk ? (
              <img
                src={item.foto_produk}
                alt={item.nama_produk}
                style={{
                  width: isChild ? '30px' : '36px',
                  height: isChild ? '30px' : '36px',
                  objectFit: 'cover',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  flexShrink: 0
                }}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            ) : null}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: '700', color: '#0f172a', fontSize: isChild ? '11.5px' : '12px', lineHeight: 1.2 }}>
                {item.nama_produk}
              </div>
              <div style={{ fontSize: '11px', color: '#0284c7', fontWeight: '700', fontFamily: 'monospace', marginTop: '1px' }}>
                {item.sku}
              </div>
              {!isChild && displayInduk && (
                <div style={{ marginTop: '2px' }}>
                  <span
                    onClick={(e) => {
                      if (!isSavedInduk) return;
                      e.stopPropagation();
                      setFilterSkuInduk(savedInduk);
                      setCurrentPage(1);
                    }}
                    title={isSavedInduk ? 'Klik untuk filter semua varian dari SKU Induk ini' : 'Preview deteksi otomatis (klik Deteksi SKU Induk untuk simpan)'}
                    style={{
                      display: 'inline-block',
                      padding: '1px 5px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: '700',
                      fontFamily: 'monospace',
                      backgroundColor: isSavedInduk ? '#eef2ff' : '#f8fafc',
                      color: isSavedInduk ? '#4338ca' : '#64748b',
                      border: isSavedInduk ? '1px solid #c7d2fe' : '1px dashed #cbd5e1',
                      cursor: isSavedInduk ? 'pointer' : 'default'
                    }}
                  >
                    Induk: {displayInduk}
                  </span>
                </div>
              )}
            </div>
          </div>
        </td>

        {/* KATEGORI & VARIAN (DISATUKAN) */}
        <td style={{ padding: '5px 8px', border: '1px solid #cbd5e1' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', marginBottom: '2px' }}>
            <span style={{
              display: 'inline-block',
              padding: '1px 6px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: '700',
              backgroundColor: item.kategori === 'Gamis Syari' ? '#ecfdf5' : item.kategori === 'Gamis Casual' ? '#eff6ff' : item.kategori === 'Gamis Pesta' ? '#faf5ff' : '#f8fafc',
              color: item.kategori === 'Gamis Syari' ? '#047857' : item.kategori === 'Gamis Casual' ? '#1d4ed8' : item.kategori === 'Gamis Pesta' ? '#7e22ce' : '#334155',
              border: item.kategori === 'Gamis Syari' ? '1px solid #a7f3d0' : item.kategori === 'Gamis Casual' ? '1px solid #bfdbfe' : item.kategori === 'Gamis Pesta' ? '1px solid #e9d5ff' : '1px solid #cbd5e1'
            }}>
              {item.kategori}
            </span>

            <span style={{
              display: 'inline-block',
              padding: '1px 6px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: '700',
              backgroundColor: (item.tipe_set === 'Satu Setel' || item.tipe_set === 'Bundle') ? '#f5f3ff' : '#f1f5f9',
              color: (item.tipe_set === 'Satu Setel' || item.tipe_set === 'Bundle') ? '#6d28d9' : '#475569',
              border: (item.tipe_set === 'Satu Setel' || item.tipe_set === 'Bundle') ? '1px solid #ddd6fe' : '1px solid #cbd5e1'
            }}>
              {(item.tipe_set === 'Satu Setel' || item.tipe_set === 'Bundle')
                ? `Bundle Set (${Array.isArray(item.bundle_items) ? item.bundle_items.length : 2} Komp)`
                : (item.tipe_set || 'Single')}
            </span>

            <span
              onClick={async (e) => {
                e.stopPropagation();
                const nextStatus = item.status_order === 'PO' ? 'Ready Stok' : 'PO';
                try {
                  await fetch(`/api/marketplace/master/${item.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status_order: nextStatus })
                  });
                  setProdukList(prev => prev.map(p => p.id === item.id ? { ...p, status_order: nextStatus } : p));
                  if (viewMode === 'grouped') {
                    setGroupedList(prev => prev.map(g => ({
                      ...g,
                      variants: (g.variants || []).map(v => v.id === item.id ? { ...v, status_order: nextStatus } : v)
                    })));
                  }
                  toastSuccess(`Status "${item.nama_produk}" diubah ke ${nextStatus}`);
                } catch (err) {}
              }}
              title="Klik untuk ubah cepat PO / Ready Stok"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '1px 6px',
                borderRadius: '4px',
                fontSize: '10px',
                fontWeight: '700',
                backgroundColor: item.status_order === 'PO' ? '#fff7ed' : '#f0fdf4',
                color: item.status_order === 'PO' ? '#c2410c' : '#15803d',
                border: item.status_order === 'PO' ? '1px solid #fed7aa' : '1px solid #bbf7d0',
                cursor: 'pointer'
              }}
            >
              {item.status_order === 'PO' ? 'PO' : 'Ready Stok'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Tag size={11} color="#0284c7" style={{ flexShrink: 0 }} />
            <span style={{ fontWeight: '700', color: '#0f172a', fontSize: '11px', lineHeight: 1.2 }}>
              {item.varian || 'Reguler'}
            </span>
          </div>

          {item.id_kategori_hpp ? (
            <div style={{ marginTop: '2px', display: 'flex', alignItems: 'center', gap: '3px' }}>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '1px 5px',
                borderRadius: '3px',
                fontSize: '9.5px',
                fontWeight: '700',
                backgroundColor: '#ecfdf5',
                color: '#047857',
                border: '1px solid #a7f3d0',
                whiteSpace: 'nowrap'
              }} title={`Terhubung ke HPP: ${item.nama_kategori_hpp || item.id_kategori_hpp} (Rp ${Number(item.hpp_kategori || 0).toLocaleString('id-ID')})`}>
                <span>HPP: {item.nama_kategori_hpp || item.id_kategori_hpp}</span>
              </span>
            </div>
          ) : null}
        </td>

        {/* ESTIMASI KAIN (CM & HARGA) */}
        <td style={{ padding: '5px 8px', border: '1px solid #cbd5e1', verticalAlign: 'middle' }}>
          <div style={{
            padding: '5px 8px',
            borderRadius: '6px',
            background: 'linear-gradient(135deg, #f0fdf4 0%, #f0f9ff 100%)',
            border: '1px solid #bae6fd',
            boxShadow: '0 1px 2px rgba(2, 132, 199, 0.05)',
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
            minWidth: '200px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Layers size={11} color="#0284c7" />
                <span style={{ fontWeight: '800', color: '#0f172a', fontSize: '11px', lineHeight: 1.2 }}>
                  {item.nama_kain || item.sku_kain || '-'}
                </span>
              </div>
              <span style={{
                padding: '1px 5px',
                borderRadius: '4px',
                backgroundColor: '#ffffff',
                color: '#0284c7',
                fontSize: '9.5px',
                fontWeight: '800',
                border: '1px solid #bfdbfe',
                whiteSpace: 'nowrap'
              }}>
                {Math.round(Number(item.estimasi_kain) || 0)} CM
              </span>
            </div>

            {item.sku_kain ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '3px', marginTop: '2px' }}>
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  padding: '1px 5px',
                  borderRadius: '3px',
                  fontSize: '9.5px',
                  fontWeight: '800',
                  backgroundColor: '#fef3c7',
                  color: '#92400e',
                  border: '1px solid #fde68a'
                }} title={`Master Kain: ${item.nama_kain || item.sku_kain}`}>
                  <span>SKU Kain: {item.sku_kain}</span>
                </span>
              </div>
            ) : null}

            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '4px',
              backgroundColor: '#ffffff',
              padding: '2px 6px',
              borderRadius: '4px',
              border: '1px solid #e2e8f0',
              fontSize: '9.5px'
            }}>
              <span style={{ color: '#64748b' }}>
                @Rp {Number(item.harga_kain_cm || 0).toLocaleString('id-ID')}/CM
              </span>
              <span style={{
                fontWeight: '800',
                color: '#059669',
                whiteSpace: 'nowrap'
              }}>
                Rp {Math.round((Number(item.estimasi_kain) || 0) * (Number(item.harga_kain_cm) || 0)).toLocaleString('id-ID')}/pcs
              </span>
            </div>
          </div>
        </td>

        {/* JUMLAH STOK TERSEDIA */}
        <td style={{ padding: '5px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}>
          <span style={{
            display: 'inline-block',
            padding: '2px 10px',
            borderRadius: '4px',
            fontSize: '11px',
            fontWeight: '800',
            backgroundColor: item.stok > item.min_stok ? '#ecfdf5' : item.stok > 0 ? '#fffbeb' : '#fef2f2',
            color: item.stok > item.min_stok ? '#059669' : item.stok > 0 ? '#d97706' : '#dc2626',
            border: item.stok > item.min_stok ? '1px solid #a7f3d0' : item.stok > 0 ? '1px solid #fde68a' : '1px solid #fecaca',
            whiteSpace: 'nowrap'
          }}>
            {item.stok} {item.satuan}
          </span>
        </td>

        {/* HARGA HPP */}
        <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: '700', color: '#475569', fontSize: '12px', whiteSpace: 'nowrap', border: '1px solid #cbd5e1' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', justifyContent: 'flex-end' }}>
            <span>{formatRupiah(item.harga_beli)}</span>
            <button
              type="button"
              onClick={() =>
                setHppModalData({
                  produkId: item.id,
                  sku: item.sku,
                  namaProduk: item.nama_produk,
                  currentHpp: item.harga_beli,
                  currentPanjangKain: item.estimasi_kain,
                  currentKainNama: item.nama_kain,
                  currentHargaKainCm: item.harga_kain_cm,
                })
              }
              title="Lihat / Edit Rincian HPP (Kain & Jasa) & Update ke Master"
              style={{
                width: '18px',
                height: '18px',
                borderRadius: '3px',
                border: '1px solid #bae6fd',
                backgroundColor: '#f0f9ff',
                color: '#0284c7',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              <Calculator size={10} />
            </button>
          </div>
        </td>

        {/* HARGA JUAL */}
        <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: '800', color: '#059669', fontSize: '12px', whiteSpace: 'nowrap', border: '1px solid #cbd5e1' }}>
          {formatRupiah(item.harga_jual)}
        </td>

        {/* TOKO MARKETPLACE */}
        <td style={{ padding: '5px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}>
          {item.toko_terhubung && item.toko_terhubung.length > 0 ? (
            <button
              type="button"
              onClick={() => handleOpenIntegrasi(item)}
              title="Klik untuk melihat Detail Integrasi Toko Marketplace"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '3px 8px',
                borderRadius: '5px',
                border: 'none',
                backgroundColor: '#059669',
                color: '#ffffff',
                fontSize: '11px',
                fontWeight: '800',
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(5, 150, 105, 0.3)',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#047857'}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#059669'}
            >
              <Store size={12} />
              <span>{item.toko_terhubung.length} Toko</span>
            </button>
          ) : (
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '2px 6px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: '700',
              backgroundColor: '#f8fafc',
              color: '#94a3b8',
              border: '1px dashed #cbd5e1'
            }}>
              Belum Terhubung
            </span>
          )}
        </td>

        {/* ACTION BUTTONS */}
        <td style={{ padding: '5px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <button
              onClick={() => handleOpenDetail(item)}
              title="Lihat Detail Produk"
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: '#06b6d4',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'opacity 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.opacity = '0.85'}
              onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
            >
              <Eye size={13} />
            </button>
            <button
              onClick={() => handleOpenEdit(item)}
              title="Edit Data Produk"
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: '#0284c7',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'opacity 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.opacity = '0.85'}
              onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
            >
              <Edit3 size={13} />
            </button>
            <button
              onClick={() => handleDelete(item)}
              title="Hapus Produk"
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: '#ef4444',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'opacity 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.opacity = '0.85'}
              onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div style={{ width: '100%', maxWidth: '100%', padding: '8px 16px', boxSizing: 'border-box' }}>
      
      {/* MASTER CONTAINER CARD */}
      <div style={{
        backgroundColor: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '10px',
        padding: '12px 14px',
        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.05)'
      }}>

        {/* HEADER TITLE & ACTION BUTTONS (BERWARNA BLUE GRADIENT) */}
        <div style={{
        background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
        borderRadius: '8px',
        padding: '10px 16px',
        color: '#ffffff',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '8px',
        marginBottom: '6px',
        boxShadow: '0 2px 6px rgba(2, 132, 199, 0.22)'
      }}>
        
        {/* Title and subtitle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            backgroundColor: 'rgba(255, 255, 255, 0.2)',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            backdropFilter: 'blur(4px)'
          }}>
            <Boxes size={20} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: '#ffffff', letterSpacing: '-0.01em', lineHeight: 1.2 }}>
              Data Induk Produk & Varian Stok
            </h1>
            <p style={{ margin: 0, fontSize: '11px', color: 'rgba(255, 255, 255, 0.88)' }}>
              Kelola data produk, SKU, varian, kategori, status stok, dan estimasi kain
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {/* Tombol Deteksi SKU Induk Massal */}
          <button
            type="button"
            disabled={isDetectingSkuInduk}
            onClick={handleAutoDetectSkuInduk}
            title="Deteksi otomatis SKU Induk (contoh: PO-BB-TK-LPJ-XL & PO-BB-TK-LPJ-L -> PO-BB-TK-LPJ)"
            style={{
              height: '30px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '0 13px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: isDetectingSkuInduk ? '#6366f1' : '#4f46e5',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              lineHeight: 1,
              cursor: isDetectingSkuInduk ? 'wait' : 'pointer',
              opacity: isDetectingSkuInduk ? 0.85 : 1,
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.15)',
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={(e) => { if (!isDetectingSkuInduk) e.currentTarget.style.backgroundColor = '#4338ca'; }}
            onMouseLeave={(e) => { if (!isDetectingSkuInduk) e.currentTarget.style.backgroundColor = '#4f46e5'; }}
          >
            {isDetectingSkuInduk ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
            <span>{isDetectingSkuInduk ? 'Mendeteksi...' : 'Deteksi SKU Induk'}</span>
          </button>

          {/* Tombol Import Excel & Smart Update */}
          <button
            type="button"
            onClick={handleOpenImportModal}
            title="Import Excel/CSV: SKU baru di-insert, SKU berubah di-update, SKU sama di-skip cerdas"
            style={{
              height: '30px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '0 13px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#059669',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              lineHeight: 1,
              cursor: 'pointer',
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.15)',
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#047857'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#059669'}
          >
            <Upload size={13} />
            <span>Import / Update SKU</span>
          </button>

          <button
            onClick={handleOpenAdd}
            style={{
              height: '30px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '0 14px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#ffffff',
              color: '#0284c7',
              fontSize: '12px',
              fontWeight: '800',
              lineHeight: 1,
              cursor: 'pointer',
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.15)',
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f0f9ff'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ffffff'}
          >
            <Plus size={14} />
            <span>Tambah</span>
          </button>

        </div>

      </div>

      {/* FILTER TABS (BERWARNA COLOR-CODED) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px', flexWrap: 'wrap' }}>
        
        {/* Tab 1: Semua Produk (Biru) */}
        <button
          onClick={() => changeTab('semua')}
          style={{
            height: '28px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '0 12px',
            borderRadius: '6px',
            border: activeFilterTab === 'semua' ? '1px solid #0284c7' : '1px solid #bfdbfe',
            backgroundColor: activeFilterTab === 'semua' ? '#0284c7' : '#eff6ff',
            color: activeFilterTab === 'semua' ? '#ffffff' : '#1d4ed8',
            fontSize: '12px',
            fontWeight: '700',
            lineHeight: 1,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            boxShadow: activeFilterTab === 'semua' ? '0 1px 4px rgba(2, 132, 199, 0.25)' : 'none'
          }}
        >
          <Layers size={13} />
          <span>Semua Produk ({totalProduk})</span>
        </button>

        {/* Tab 2: Produk Tersedia (Hijau) */}
        <button
          onClick={() => changeTab('tersedia')}
          style={{
            height: '28px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '0 12px',
            borderRadius: '6px',
            border: activeFilterTab === 'tersedia' ? '1px solid #059669' : '1px solid #a7f3d0',
            backgroundColor: activeFilterTab === 'tersedia' ? '#059669' : '#ecfdf5',
            color: activeFilterTab === 'tersedia' ? '#ffffff' : '#047857',
            fontSize: '12px',
            fontWeight: '700',
            lineHeight: 1,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            boxShadow: activeFilterTab === 'tersedia' ? '0 1px 4px rgba(5, 150, 105, 0.25)' : 'none'
          }}
        >
          <Store size={13} />
          <span>Produk Tersedia ({totalTersedia})</span>
        </button>

        {/* Tab 3: Stok Menipis (Oranye/Amber) */}
        <button
          onClick={() => changeTab('menipis')}
          style={{
            height: '28px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '0 12px',
            borderRadius: '6px',
            border: activeFilterTab === 'menipis' ? '1px solid #d97706' : '1px solid #fde68a',
            backgroundColor: activeFilterTab === 'menipis' ? '#d97706' : '#fffbeb',
            color: activeFilterTab === 'menipis' ? '#ffffff' : '#b45309',
            fontSize: '12px',
            fontWeight: '700',
            lineHeight: 1,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            boxShadow: activeFilterTab === 'menipis' ? '0 1px 4px rgba(217, 119, 6, 0.25)' : 'none'
          }}
        >
          <Clock size={13} />
          <span>Stok Menipis ({totalMenipis})</span>
        </button>

        {/* Tab 4: Stok Habis (Merah) */}
        <button
          onClick={() => changeTab('habis')}
          style={{
            height: '28px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '0 12px',
            borderRadius: '6px',
            border: activeFilterTab === 'habis' ? '1px solid #ef4444' : '1px solid #fecaca',
            backgroundColor: activeFilterTab === 'habis' ? '#ef4444' : '#fef2f2',
            color: activeFilterTab === 'habis' ? '#ffffff' : '#b91c1c',
            fontSize: '12px',
            fontWeight: '700',
            lineHeight: 1,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            boxShadow: activeFilterTab === 'habis' ? '0 1px 4px rgba(239, 68, 68, 0.25)' : 'none'
          }}
        >
          <AlertTriangle size={13} />
          <span>Stok Habis ({totalHabis})</span>
        </button>

        {/* Tab 5: Pre-Order / PO (Oranye Spesial) */}
        <button
          onClick={() => changeTab('po')}
          style={{
            height: '28px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '0 12px',
            borderRadius: '6px',
            border: activeFilterTab === 'po' ? '1px solid #ea580c' : '1px solid #fed7aa',
            backgroundColor: activeFilterTab === 'po' ? '#ea580c' : '#fff7ed',
            color: activeFilterTab === 'po' ? '#ffffff' : '#c2410c',
            fontSize: '12px',
            fontWeight: '700',
            lineHeight: 1,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            boxShadow: activeFilterTab === 'po' ? '0 1px 4px rgba(234, 88, 12, 0.25)' : 'none'
          }}
        >
          <Clock size={13} />
          <span>PO / Pre-Order ({totalPO})</span>
        </button>

        {/* Tab 6: Ready Stok (Hijau) */}
        <button
          onClick={() => changeTab('ready')}
          style={{
            height: '28px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '0 12px',
            borderRadius: '6px',
            border: activeFilterTab === 'ready' ? '1px solid #059669' : '1px solid #bbf7d0',
            backgroundColor: activeFilterTab === 'ready' ? '#059669' : '#f0fdf4',
            color: activeFilterTab === 'ready' ? '#ffffff' : '#15803d',
            fontSize: '12px',
            fontWeight: '700',
            lineHeight: 1,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            boxShadow: activeFilterTab === 'ready' ? '0 1px 4px rgba(5, 150, 105, 0.25)' : 'none'
          }}
        >
          <CheckCircle size={13} />
          <span>Ready Stok ({totalReady})</span>
        </button>

        {/* Segmented Toggle Tampilan: Per SKU Induk vs Semua Varian */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <div style={{
            display: 'inline-flex',
            backgroundColor: '#f1f5f9',
            borderRadius: '6px',
            padding: '2px',
            border: '1px solid #cbd5e1'
          }}>
            <button
              type="button"
              onClick={() => {
                if (viewMode !== 'grouped') {
                  setViewMode('grouped');
                  setCurrentPage(1);
                }
              }}
              style={{
                height: '24px',
                padding: '0 10px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: viewMode === 'grouped' ? '#4f46e5' : 'transparent',
                color: viewMode === 'grouped' ? '#ffffff' : '#475569',
                fontSize: '11.5px',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <Layers size={12} />
              <span>Per SKU Induk ({serverCounts.induk || 0})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (viewMode !== 'flat') {
                  setViewMode('flat');
                  setCurrentPage(1);
                }
              }}
              style={{
                height: '24px',
                padding: '0 10px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: viewMode === 'flat' ? '#0284c7' : 'transparent',
                color: viewMode === 'flat' ? '#ffffff' : '#475569',
                fontSize: '11.5px',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <Package size={12} />
              <span>Semua Varian ({totalProduk})</span>
            </button>
          </div>
        </div>

      </div>

      {/* FILTER CONTROLS BAR (MEPET 5-6PX) */}
      <div style={{
        backgroundColor: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        padding: '8px 12px',
        marginBottom: '6px',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        flexWrap: 'wrap',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
      }}>
        
        {/* Search input with icon */}
        <div style={{ flex: 1, minWidth: '220px', position: 'relative' }}>
          <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari nama produk, SKU, SKU induk, varian, tipe set, status order..."
            style={{
              width: '100%',
              padding: '6px 10px 6px 32px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              fontSize: '12px',
              outline: 'none',
              backgroundColor: '#f8fafc',
              transition: 'all 0.15s ease'
            }}
            onFocus={(e) => {
              e.target.style.borderColor = '#0284c7';
              e.target.style.backgroundColor = '#ffffff';
            }}
            onBlur={(e) => {
              e.target.style.borderColor = '#cbd5e1';
              e.target.style.backgroundColor = '#f8fafc';
            }}
          />
        </div>

        {/* Select Kategori */}
        <select
          value={filterKategori}
          onChange={(e) => {
            setFilterKategori(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '125px'
          }}
        >
          <option value="Semua">Semua Kategori</option>
          {kategoriOptions.map((kat, idx) => (
            <option key={idx} value={kat}>{kat}</option>
          ))}
        </select>

        {/* Select Tipe: Satu Setel / Single */}
        <select
          value={filterTipeSet}
          onChange={(e) => {
            setFilterTipeSet(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '115px'
          }}
        >
          <option value="Semua">Semua Tipe</option>
          <option value="Satu Setel">Satu Setel</option>
          <option value="Single">Single</option>
        </select>

        {/* Select Status Order: Ready Stok / PO */}
        <select
          value={filterStatusOrder}
          onChange={(e) => {
            setFilterStatusOrder(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '120px'
          }}
        >
          <option value="Semua">Semua Order</option>
          <option value="Ready Stok">Ready Stok</option>
          <option value="PO">PO (Pre-Order)</option>
        </select>

        {/* Select Status Stok Fisik */}
        <select
          value={filterStatus}
          onChange={(e) => {
            setFilterStatus(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '115px'
          }}
        >
          <option value="Semua">Semua Stok</option>
          <option value="Tersedia">Tersedia</option>
          <option value="Menipis">Menipis</option>
          <option value="Habis">Habis</option>
        </select>

        {/* Filter SKU Kain */}
        <select
          value={filterSkuKain}
          onChange={(e) => {
            setFilterSkuKain(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '135px'
          }}
        >
          <option value="Semua">Semua Bahan Kain</option>
          {kainOptions.map(k => (
            <option key={k.value} value={k.value}>{k.sku} ({k.nama_kain})</option>
          ))}
        </select>

        {/* Filter SKU Induk */}
        <select
          value={filterSkuInduk}
          onChange={(e) => {
            setFilterSkuInduk(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '150px',
            fontWeight: '600'
          }}
        >
          <option value="Semua">Semua SKU Induk</option>
          <option value="__KOSONG__">Belum Ada SKU Induk</option>
          {skuIndukOptions.map(opt => (
            <option key={opt.sku_induk} value={opt.sku_induk}>
              {opt.sku_induk} ({opt.total_varian} varian)
            </option>
          ))}
        </select>

        {/* Filter Toko Marketplace */}
        <select
          value={filterToko}
          onChange={(e) => {
            setFilterToko(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '145px',
            fontWeight: '600'
          }}
        >
          <option value="Semua">🏬 Semua Toko</option>
          {tokoOptions.map((st, sIdx) => (
            <option key={sIdx} value={`${st.channel}|${st.shopName || st.shopId}`}>
              {st.channelName || (st.channel === 'shopee' ? 'Shopee' : 'TikTok')}: {st.shopName}
            </option>
          ))}
        </select>

        {/* Select Baris Per Halaman (Paging) */}
        <select
          value={entriesPerPage}
          onChange={(e) => {
            setEntriesPerPage(Number(e.target.value));
            setCurrentPage(1);
          }}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '12px',
            color: '#334155',
            backgroundColor: '#ffffff',
            cursor: 'pointer',
            minWidth: '105px'
          }}
        >
          <option value={10}>10 Baris</option>
          <option value={25}>25 Baris</option>
          <option value={50}>50 Baris</option>
          <option value={100}>100 Baris</option>
          <option value={250}>250 Baris</option>
        </select>

      </div>

      {/* BATCH ACTION BAR (MUNCUL KETIKA ADA ITEM YANG DICENTANG) */}
      {selectedIds.length > 0 && (
        <div style={{
          backgroundColor: '#eff6ff',
          border: '1px solid #93c5fd',
          borderRadius: '8px',
          padding: '8px 14px',
          marginBottom: '6px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          boxShadow: '0 2px 6px rgba(2, 132, 199, 0.12)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: '800', color: '#1e40af' }}>
            <CheckSquare size={16} color="#0284c7" />
            <span>{selectedIds.length} produk terpilih</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {/* Tombol Masal: Ubah ke PO */}
            <button
              type="button"
              disabled={isBatchProcessing}
              onClick={() => handleBatchSetStatusOrder('PO')}
              style={{
                height: '28px',
                padding: '0 12px',
                borderRadius: '6px',
                border: '1px solid #f97316',
                backgroundColor: '#ea580c',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(234, 88, 12, 0.3)'
              }}
            >
              <Clock size={13} />
              <span>{isBatchProcessing ? 'Memproses...' : 'Ubah Masal ke PO'}</span>
            </button>

            {/* Tombol Masal: Ubah ke Ready Stok */}
            <button
              type="button"
              disabled={isBatchProcessing}
              onClick={() => handleBatchSetStatusOrder('Ready Stok')}
              style={{
                height: '28px',
                padding: '0 12px',
                borderRadius: '6px',
                border: '1px solid #059669',
                backgroundColor: '#10b981',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(16, 185, 129, 0.3)'
              }}
            >
              <CheckCircle size={13} />
              <span>{isBatchProcessing ? 'Memproses...' : 'Ubah Masal ke Ready Stok'}</span>
            </button>



            {/* Tombol Batal Pilih */}
            <button
              type="button"
              disabled={isBatchProcessing}
              onClick={() => setSelectedIds([])}
              style={{
                height: '28px',
                padding: '0 10px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#64748b',
                fontSize: '11.5px',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
            >
              <X size={13} />
              <span>Batal</span>
            </button>
          </div>
        </div>
      )}

      {/* DATA TABLE (MATCHING HEADER WIDTH & SIDE-TO-SIDE 16PX) */}
      <div style={{
        backgroundColor: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        overflow: 'hidden',
        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)'
      }}>
        <div style={{ overflowX: 'auto' }}>
          <table className="table-bordered-hover" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px', border: '1px solid #cbd5e1' }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', color: '#475569', fontSize: '11px', fontWeight: '800', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                <th style={{ padding: '5px 8px', textAlign: 'center', width: '36px', border: '1px solid #cbd5e1' }}>
                  {(() => {
                    const pageIds = viewMode === 'grouped'
                      ? groupedList.flatMap(g => (g.variants || []).map(v => v.id))
                      : paginatedList.map(i => i.id);
                    const allChecked = pageIds.length > 0 && pageIds.every(id => selectedIds.includes(id));
                    return (
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={toggleSelectAllPage}
                        style={{ cursor: 'pointer' }}
                        title="Pilih Semua di Halaman Ini"
                      />
                    );
                  })()}
                </th>
                <th style={{ padding: '5px 8px', textAlign: 'center', width: '45px', border: '1px solid #cbd5e1' }}>NO</th>
                <th style={{ padding: '5px 8px', border: '1px solid #cbd5e1' }}>NAMA PRODUK & SKU</th>
                <th style={{ padding: '5px 8px', border: '1px solid #cbd5e1' }}>KATEGORI & VARIAN</th>
                <th style={{ padding: '5px 8px', border: '1px solid #cbd5e1' }}>ESTIMASI KAIN (CM & HARGA)</th>
                <th style={{ padding: '5px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}>JUMLAH STOK TERSEDIA</th>
                <th style={{ padding: '5px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>HARGA HPP</th>
                <th style={{ padding: '5px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>HARGA JUAL</th>
                <th style={{ padding: '5px 8px', textAlign: 'center', width: '130px', border: '1px solid #cbd5e1' }}>TOKO MARKETPLACE</th>
                <th style={{ padding: '5px 8px', textAlign: 'center', width: '140px', border: '1px solid #cbd5e1' }}>AKSI</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan="10" style={{ padding: '48px 16px', textAlign: 'center', backgroundColor: '#fbfcfe', border: '1px solid #cbd5e1' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                      <div style={{
                        width: '46px',
                        height: '46px',
                        borderRadius: '50%',
                        background: 'linear-gradient(135deg, #e0f2fe 0%, #f0fdf4 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: '0 4px 12px rgba(2, 132, 199, 0.12)'
                      }}>
                        <Loader2 size={24} color="#0284c7" className="animate-spin" />
                      </div>
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: '800', color: '#0f172a', letterSpacing: '-0.01em' }}>
                          Menarik Data Master Produk...
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '3px' }}>
                          Sinkronisasi katalog dari database MySQL & perhitungan stok real-time
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (viewMode === 'grouped' ? groupedList.length === 0 : paginatedList.length === 0) ? (
                <tr>
                  <td colSpan="10" style={{ padding: '24px 16px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>
                    <Package size={32} color="#cbd5e1" style={{ marginBottom: '6px' }} />
                    <div style={{ fontWeight: '700', fontSize: '13px', color: '#334155' }}>Tidak ada produk ditemukan</div>
                    <div style={{ fontSize: '11px', marginTop: '2px' }}>Coba ubah kata kunci pencarian atau reset filter.</div>
                  </td>
                </tr>
              ) : viewMode === 'grouped' ? (
                groupedList.map((group, gIdx) => {
                  const rowNumber = (currentPage - 1) * entriesPerPage + gIdx + 1;
                  const variants = group.variants || [];
                  const isActiveModal = activeGroupSkuInduk === group.sku_induk;
                  const groupIds = variants.map(v => v.id);
                  const allGroupSelected = groupIds.length > 0 && groupIds.every(id => selectedIds.includes(id));
                  const someGroupSelected = !allGroupSelected && groupIds.some(id => selectedIds.includes(id));

                  const sizeChips = Array.from(new Set(variants.map(v => v.size_label).filter(Boolean)));
                  const visibleChips = sizeChips.slice(0, 6);
                  const remainingChips = sizeChips.length - visibleChips.length;

                  const hppMin = Number(group.min_harga_modal || 0);
                  const hppMax = Number(group.max_harga_modal || 0);
                  const jualMin = Number(group.min_harga_jual || 0);
                  const jualMax = Number(group.max_harga_jual || 0);
                  const minEst = Number(group.min_estimasi_kain || 0);
                  const maxEst = Number(group.max_estimasi_kain || 0);

                  return (
                    <tr
                      key={`group-${group.sku_induk}`}
                      onClick={() => openGroupModal(group.sku_induk)}
                      style={{
                        backgroundColor: allGroupSelected ? '#eff6ff' : (isActiveModal ? '#eef2ff' : '#ffffff'),
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease'
                      }}
                      onMouseEnter={(e) => {
                        if (!allGroupSelected && !isActiveModal) e.currentTarget.style.backgroundColor = '#f8fafc';
                      }}
                      onMouseLeave={(e) => {
                        if (!allGroupSelected) e.currentTarget.style.backgroundColor = isActiveModal ? '#eef2ff' : '#ffffff';
                      }}
                    >
                      {/* CHECKBOX GROUP */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}
                      >
                        <input
                          type="checkbox"
                          checked={allGroupSelected}
                          ref={(el) => { if (el) el.indeterminate = someGroupSelected; }}
                          onChange={() => toggleSelectGroup(group)}
                          style={{ cursor: 'pointer' }}
                          title={`Pilih semua ${variants.length} varian dari ${group.sku_induk}`}
                        />
                      </td>

                      {/* NO */}
                      <td style={{ padding: '6px 8px', textAlign: 'center', color: '#4338ca', fontWeight: '800', border: '1px solid #cbd5e1' }}>
                        {rowNumber}
                      </td>

                      {/* NAMA PRODUK & SKU INDUK + CHIPS UKURAN */}
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {group.foto_produk ? (
                            <img
                              src={group.foto_produk}
                              alt={group.nama_produk}
                              style={{ width: '38px', height: '38px', objectFit: 'cover', borderRadius: '6px', border: '1px solid #cbd5e1', flexShrink: 0 }}
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                            />
                          ) : (
                            <div style={{
                              width: '38px',
                              height: '38px',
                              borderRadius: '6px',
                              backgroundColor: '#eef2ff',
                              border: '1px solid #c7d2fe',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0
                            }}>
                              <Layers size={16} color="#4f46e5" />
                            </div>
                          )}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: '800', color: '#0f172a', fontSize: '12.5px', lineHeight: 1.25 }}>
                              {group.nama_produk}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', marginTop: '3px' }}>
                              <span style={{
                                display: 'inline-block',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                fontSize: '10.5px',
                                fontWeight: '800',
                                fontFamily: 'monospace',
                                backgroundColor: '#eef2ff',
                                color: '#4338ca',
                                border: '1px solid #c7d2fe'
                              }}>
                                SKU Induk: {group.sku_induk}
                              </span>
                              <span style={{
                                display: 'inline-block',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                fontSize: '10px',
                                fontWeight: '800',
                                backgroundColor: '#f5f3ff',
                                color: '#6d28d9',
                                border: '1px solid #ddd6fe'
                              }}>
                                {group.total_varian} Varian
                              </span>
                              {visibleChips.map((chip, cIdx) => (
                                <span
                                  key={cIdx}
                                  style={{
                                    display: 'inline-block',
                                    padding: '1px 5px',
                                    borderRadius: '3px',
                                    fontSize: '9.5px',
                                    fontWeight: '700',
                                    fontFamily: 'monospace',
                                    backgroundColor: '#f1f5f9',
                                    color: '#334155',
                                    border: '1px solid #cbd5e1'
                                  }}
                                >
                                  {chip}
                                </span>
                              ))}
                              {remainingChips > 0 && (
                                <span style={{ fontSize: '9.5px', fontWeight: '700', color: '#64748b' }}>
                                  +{remainingChips}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* KATEGORI & STATUS GROUP */}
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', marginBottom: '2px' }}>
                          <span style={{
                            display: 'inline-block',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontSize: '10px',
                            fontWeight: '700',
                            backgroundColor: '#eff6ff',
                            color: '#1d4ed8',
                            border: '1px solid #bfdbfe'
                          }}>
                            {group.kategori || 'Umum'}
                          </span>
                          <span style={{
                            display: 'inline-block',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontSize: '10px',
                            fontWeight: '700',
                            backgroundColor: (group.tipe_set === 'Satu Setel' || group.tipe_set === 'Bundle') ? '#f5f3ff' : '#f1f5f9',
                            color: (group.tipe_set === 'Satu Setel' || group.tipe_set === 'Bundle') ? '#6d28d9' : '#475569',
                            border: (group.tipe_set === 'Satu Setel' || group.tipe_set === 'Bundle') ? '1px solid #ddd6fe' : '1px solid #cbd5e1'
                          }}>
                            {group.tipe_set || 'Single'}
                          </span>
                          <span style={{
                            display: 'inline-block',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontSize: '10px',
                            fontWeight: '700',
                            backgroundColor: group.status_order === 'PO' ? '#fff7ed' : group.status_order === 'Campuran' ? '#fef3c7' : '#f0fdf4',
                            color: group.status_order === 'PO' ? '#c2410c' : group.status_order === 'Campuran' ? '#92400e' : '#15803d',
                            border: group.status_order === 'PO' ? '1px solid #fed7aa' : group.status_order === 'Campuran' ? '1px solid #fde68a' : '1px solid #bbf7d0'
                          }}>
                            {group.status_order || 'Ready Stok'}
                          </span>
                        </div>
                        <div style={{ fontSize: '10.5px', color: '#4f46e5', fontWeight: '700' }}>
                          Klik untuk buka rincian {group.total_varian} SKU
                        </div>
                      </td>

                      {/* ESTIMASI KAIN RINGKAS */}
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1', verticalAlign: 'middle' }}>
                        <div style={{
                          padding: '4px 8px',
                          borderRadius: '6px',
                          background: 'linear-gradient(135deg, #f0fdf4 0%, #f0f9ff 100%)',
                          border: '1px solid #bae6fd',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '2px',
                          minWidth: '185px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                            <span style={{ fontWeight: '800', color: '#0f172a', fontSize: '11px' }}>
                              {group.nama_kain || group.sku_kain || '-'}
                            </span>
                            <span style={{
                              padding: '1px 5px',
                              borderRadius: '4px',
                              backgroundColor: '#ffffff',
                              color: '#0284c7',
                              fontSize: '9.5px',
                              fontWeight: '800',
                              border: '1px solid #bfdbfe',
                              whiteSpace: 'nowrap'
                            }}>
                              {minEst === maxEst ? `${minEst} CM` : `${minEst}–${maxEst} CM`}
                            </span>
                          </div>
                          <div style={{ fontSize: '9.5px', color: '#64748b' }}>
                            @Rp {Number(group.harga_kain_cm || 0).toLocaleString('id-ID')}/CM
                          </div>
                        </div>
                      </td>

                      {/* TOTAL STOK GROUP */}
                      <td style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}>
                        <span style={{
                          display: 'inline-block',
                          padding: '2px 10px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          fontWeight: '800',
                          backgroundColor: group.total_stok > 5 ? '#ecfdf5' : group.total_stok > 0 ? '#fffbeb' : '#fef2f2',
                          color: group.total_stok > 5 ? '#059669' : group.total_stok > 0 ? '#d97706' : '#dc2626',
                          border: group.total_stok > 5 ? '1px solid #a7f3d0' : group.total_stok > 0 ? '1px solid #fde68a' : '1px solid #fecaca',
                          whiteSpace: 'nowrap'
                        }}>
                          {group.total_stok} {group.satuan || 'PCS'}
                        </span>
                        {(group.stok_habis_count > 0 || group.stok_menipis_count > 0) && (
                          <div style={{ fontSize: '9.5px', color: group.stok_habis_count > 0 ? '#dc2626' : '#d97706', fontWeight: '700', marginTop: '2px' }}>
                            {group.stok_habis_count > 0 ? `${group.stok_habis_count} habis` : ''}
                            {group.stok_habis_count > 0 && group.stok_menipis_count > 0 ? ' • ' : ''}
                            {group.stok_menipis_count > 0 ? `${group.stok_menipis_count} menipis` : ''}
                          </div>
                        )}
                      </td>

                      {/* RENTANG HARGA HPP */}
                      <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: '700', color: '#475569', fontSize: '11.5px', whiteSpace: 'nowrap', border: '1px solid #cbd5e1' }}>
                        {hppMin === hppMax ? formatRupiah(hppMin) : `${formatRupiah(hppMin)} – ${formatRupiah(hppMax)}`}
                      </td>

                      {/* RENTANG HARGA JUAL */}
                      <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: '800', color: '#059669', fontSize: '11.5px', whiteSpace: 'nowrap', border: '1px solid #cbd5e1' }}>
                        {jualMin === jualMax ? formatRupiah(jualMin) : `${formatRupiah(jualMin)} – ${formatRupiah(jualMax)}`}
                      </td>

                      {/* TOKO MARKETPLACE GROUP */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}
                      >
                        {group.toko_terhubung && group.toko_terhubung.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleOpenIntegrasi({
                              id: group.sku_induk,
                              sku: group.sku_induk,
                              nama_produk: group.nama_produk,
                              toko_terhubung: group.toko_terhubung
                            })}
                            title="Klik untuk melihat Detail Integrasi Toko Marketplace"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              borderRadius: '5px',
                              border: 'none',
                              backgroundColor: '#059669',
                              color: '#ffffff',
                              fontSize: '11px',
                              fontWeight: '800',
                              cursor: 'pointer',
                              boxShadow: '0 1px 2px rgba(5, 150, 105, 0.3)'
                            }}
                          >
                            <Store size={12} />
                            <span>{group.toko_terhubung.length} Toko</span>
                          </button>
                        ) : (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            fontSize: '10px',
                            fontWeight: '700',
                            backgroundColor: '#f8fafc',
                            color: '#94a3b8',
                            border: '1px dashed #cbd5e1'
                          }}>
                            Belum Terhubung
                          </span>
                        )}
                      </td>

                      {/* AKSI GROUP: BUKA MODAL FULLSCREEN RINCIAN */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}
                      >
                        <button
                          type="button"
                          onClick={() => openGroupModal(group.sku_induk)}
                          style={{
                            height: '26px',
                            padding: '0 10px',
                            borderRadius: '5px',
                            border: '1px solid #4f46e5',
                            backgroundColor: '#eef2ff',
                            color: '#4338ca',
                            fontSize: '11px',
                            fontWeight: '800',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer'
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = '#4f46e5';
                            e.currentTarget.style.color = '#ffffff';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = '#eef2ff';
                            e.currentTarget.style.color = '#4338ca';
                          }}
                        >
                          <Eye size={13} />
                          <span>Rincian ({group.total_varian})</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                paginatedList.map((item, index) =>
                  renderProductRow(item, { isChild: false, rowNumber: (currentPage - 1) * entriesPerPage + index + 1 })
                )
              )}
            </tbody>
          </table>
        </div>

        {/* PAGING FOOTER */}
        <div style={{
          padding: '8px 14px',
          borderTop: '1px solid #cbd5e1',
          backgroundColor: '#f8fafc',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          fontSize: '11.5px',
          color: '#64748b'
        }}>
          <div>
            Menampilkan <strong>{totalCount === 0 ? 0 : (currentPage - 1) * entriesPerPage + 1}</strong> sampai <strong>{Math.min(currentPage * entriesPerPage, totalCount)}</strong> dari <strong>{totalCount}</strong> {viewMode === 'grouped' ? `SKU Induk (Total ${totalProduk} Varian SKU)` : 'produk'}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              style={{
                padding: '4px 12px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                backgroundColor: currentPage <= 1 ? '#f1f5f9' : '#ffffff',
                color: currentPage <= 1 ? '#94a3b8' : '#334155',
                cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
                fontSize: '11.5px',
                fontWeight: '700',
                transition: 'all 0.15s ease'
              }}
            >
              Sebelumnya
            </button>
            <span style={{ padding: '0 8px', fontWeight: '800', color: '#0f172a', fontSize: '12px' }}>
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              style={{
                padding: '4px 12px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                backgroundColor: currentPage >= totalPages ? '#f1f5f9' : '#ffffff',
                color: currentPage >= totalPages ? '#94a3b8' : '#334155',
                cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
                fontSize: '11.5px',
                fontWeight: '700',
                transition: 'all 0.15s ease'
              }}
            >
              Selanjutnya
            </button>
          </div>
        </div>

      </div>

      </div>

      {/* ========================================================
          MODAL 1: FORM TAMBAH / EDIT PRODUK (FULL SCREEN COMPACT)
          ======================================================== */}
      {isFormModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: '#0f172a',
          zIndex: 2000,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}>
          
          {/* Modal Header (Dark Slate Fullscreen Compact) */}
          <div style={{
            height: '42px',
            padding: '0 16px',
            background: 'linear-gradient(135deg, #090d16 0%, #0f172a 50%, #1e293b 100%)',
            borderBottom: '1px solid #334155',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: '#ffffff',
            flexShrink: 0
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{
                width: '26px',
                height: '26px',
                borderRadius: '6px',
                backgroundColor: 'rgba(56, 189, 248, 0.15)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                color: '#38bdf8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Package size={14} />
              </div>
              <h3 style={{ margin: 0, fontSize: '13px', fontWeight: '800', color: '#ffffff', letterSpacing: '-0.01em' }}>
                {editingId ? 'Edit Data Produk' : 'Tambah Produk Baru'}
              </h3>
              <span style={{ fontSize: '11px', color: '#64748b' }}>•</span>
              <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                Form Manajemen Katalog, Spesifikasi, Stok & Harga
              </span>
            </div>
            
            <button 
              type="button"
              onClick={() => setIsFormModalOpen(false)}
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '5px',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#cbd5e1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.2)';
                e.currentTarget.style.color = '#ef4444';
                e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.4)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                e.currentTarget.style.color = '#cbd5e1';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.12)';
              }}
            >
              <X size={15} />
            </button>
          </div>

          {/* Modal Form Body (Fullscreen 2-Column Compact Layout) */}
          <form onSubmit={handleFormSubmit} style={{
            flex: 1,
            overflowY: 'auto',
            padding: '12px 16px',
            backgroundColor: '#f1f5f9',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
              gap: '10px',
              alignItems: 'start'
            }}>
              
              {/* LEFT COLUMN: IDENTITAS & SPESIFIKASI */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                
                {/* 1. Identitas Produk */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  padding: '10px 12px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #f1f5f9'
                  }}>
                    <Tag size={13} color="#0284c7" />
                    <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      1. Identitas Produk
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Nama Produk <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Contoh: Gamis Abaya Dubai Silk Jetblack"
                        value={formData.nama_produk}
                        onChange={(e) => setFormData({ ...formData, nama_produk: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '6px 9px',
                          borderRadius: '5px',
                          border: '1px solid #cbd5e1',
                          fontSize: '11.5px',
                          fontWeight: '600',
                          color: '#0f172a',
                          backgroundColor: '#ffffff'
                        }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                          Kode SKU <span style={{ color: '#ef4444' }}>*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="GMS-XXXX"
                          value={formData.sku}
                          onChange={(e) => {
                            const nextSku = e.target.value;
                            setFormData(prev => {
                              const prevAuto = detectSkuInduk(prev.sku);
                              const shouldAutoUpdate = !prev.sku_induk || prev.sku_induk === prevAuto;
                              return {
                                ...prev,
                                sku: nextSku,
                                sku_induk: shouldAutoUpdate ? detectSkuInduk(nextSku) : prev.sku_induk
                              };
                            });
                          }}
                          style={{
                            width: '100%',
                            padding: '6px 9px',
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            fontSize: '11.5px',
                            fontFamily: 'monospace',
                            fontWeight: '700',
                            color: '#0284c7',
                            backgroundColor: '#f8fafc'
                          }}
                        />
                      </div>

                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
                          <label style={{ fontSize: '10.5px', fontWeight: '700', color: '#334155' }}>
                            SKU Induk (Auto / Manual)
                          </label>
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, sku_induk: detectSkuInduk(prev.sku) }))}
                            title="Deteksi ulang SKU Induk dari Kode SKU"
                            style={{
                              padding: '1px 6px',
                              fontSize: '9.5px',
                              fontWeight: '700',
                              borderRadius: '4px',
                              border: '1px solid #c7d2fe',
                              backgroundColor: '#eef2ff',
                              color: '#4338ca',
                              cursor: 'pointer'
                            }}
                          >
                            Auto
                          </button>
                        </div>
                        <input
                          type="text"
                          placeholder="Contoh: PO-BB-TK-LPJ"
                          value={formData.sku_induk || ''}
                          onChange={(e) => setFormData({ ...formData, sku_induk: e.target.value })}
                          style={{
                            width: '100%',
                            padding: '6px 9px',
                            borderRadius: '5px',
                            border: '1px solid #c7d2fe',
                            fontSize: '11.5px',
                            fontFamily: 'monospace',
                            fontWeight: '700',
                            color: '#4338ca',
                            backgroundColor: '#eef2ff'
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Kategori & Spesifikasi */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #38bdf8',
                  padding: '10px 12px',
                  boxShadow: '0 1px 3px rgba(2, 132, 199, 0.08)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #e0f2fe'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Boxes size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        2. Kategori & Spesifikasi
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: '800',
                        padding: '1px 8px',
                        borderRadius: '4px',
                        backgroundColor: (formData.tipe_set === 'Satu Setel' || formData.tipe_set === 'Bundle') ? '#f3e8ff' : '#f0f9ff',
                        color: (formData.tipe_set === 'Satu Setel' || formData.tipe_set === 'Bundle') ? '#7e22ce' : '#0284c7',
                        border: (formData.tipe_set === 'Satu Setel' || formData.tipe_set === 'Bundle') ? '1px solid #d8b4fe' : '1px solid #bae6fd'
                      }}>
                        {(formData.tipe_set === 'Satu Setel' || formData.tipe_set === 'Bundle') ? 'Paket Bundle' : 'Single Item'}
                      </span>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: '800',
                        padding: '1px 8px',
                        borderRadius: '4px',
                        backgroundColor: formData.status_order === 'PO' ? '#fff7ed' : '#f0fdf4',
                        color: formData.status_order === 'PO' ? '#c2410c' : '#15803d',
                        border: formData.status_order === 'PO' ? '1px solid #fed7aa' : '1px solid #bbf7d0'
                      }}>
                        {formData.status_order === 'PO' ? 'PO' : 'Ready'}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <SearchableSelect
                        label="Kategori Produk"
                        value={formData.kategori}
                        onChange={(val) => setFormData({ ...formData, kategori: val })}
                        options={kategoriOptions}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Varian / Ukuran / Warna
                      </label>
                      <input
                        type="text"
                        placeholder="Contoh: Hitam Jetblack - Size L"
                        value={formData.varian}
                        onChange={(e) => setFormData({ ...formData, varian: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '6px 9px',
                          borderRadius: '5px',
                          border: '1px solid #cbd5e1',
                          fontSize: '11.5px',
                          fontWeight: '600',
                          color: '#0f172a',
                          backgroundColor: '#ffffff'
                        }}
                      />
                    </div>
                    <div>
                      <SearchableSelect
                        label="Tipe Produk"
                        value={formData.tipe_set || 'Single'}
                        onChange={(val) => {
                          setFormData(prev => {
                            const updated = { ...prev, tipe_set: val };
                            if ((val === 'Bundle' || val === 'Satu Setel') && (!prev.bundle_items || prev.bundle_items.length === 0)) {
                              // Inisialisasi awal 2 komponen (misal: Baju + Celana)
                              const singleProds = produkList.filter(p => (p.tipe_set || 'Single') === 'Single');
                              const p1 = singleProds[0] || { id: 0, nama_produk: 'Baju / Atasan', sku: 'SKU-ATAS', estimasi_kain: 120, harga_kain_cm: 150, harga_beli: 40000 };
                              const p2 = singleProds[1] || { id: 0, nama_produk: 'Celana / Bawahan', sku: 'SKU-BAWAH', estimasi_kain: 100, harga_kain_cm: 150, harga_beli: 35000 };
                              
                              const it1 = {
                                id: `bi-${Date.now()}-1`,
                                produk_id: p1.id || null,
                                nama_komponen: p1.nama_produk || 'Baju Kemeja Seragam',
                                sku: p1.sku || '',
                                qty: 1,
                                kain_nama: p1.nama_kain || p1.sku_kain || 'Kain',
                                estimasi_kain: Number(p1.estimasi_kain || p1.panjang_kain_cm || 120),
                                harga_kain_cm: Number(p1.harga_kain_cm || 150),
                                harga_modal_item: Number(p1.harga_beli || 40000)
                              };
                              const it2 = {
                                id: `bi-${Date.now()}-2`,
                                produk_id: p2.id || null,
                                nama_komponen: p2.nama_produk || 'Celana Seragam',
                                sku: p2.sku || '',
                                qty: 1,
                                kain_nama: p2.nama_kain || p2.sku_kain || 'Kain',
                                estimasi_kain: Number(p2.estimasi_kain || p2.panjang_kain_cm || 100),
                                harga_kain_cm: Number(p2.harga_kain_cm || 150),
                                harga_modal_item: Number(p2.harga_beli || 35000)
                              };
                              updated.bundle_items = [it1, it2];
                              updated.harga_beli = it1.harga_modal_item + it2.harga_modal_item;
                              updated.estimasi_kain = it1.estimasi_kain + it2.estimasi_kain;
                            }
                            return updated;
                          });
                        }}
                        options={[
                          { value: 'Single', label: 'Single (Satuan / Non-Bundle)' },
                          { value: 'Satu Setel', label: 'Bundle / Satu Setel (Multi Komponen: Baju + Celana dll)' }
                        ]}
                      />
                    </div>
                    <div>
                      <SearchableSelect
                        label="Status Order"
                        value={formData.status_order || 'Ready Stok'}
                        onChange={(val) => setFormData({ ...formData, status_order: val })}
                        options={[
                          { value: 'Ready Stok', label: 'Ready Stok' },
                          { value: 'PO', label: 'PO (Pre-Order)' }
                        ]}
                      />
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <SearchableSelect
                        label="Kategori HPP Produk (dari Master HPP)"
                        value={formData.id_kategori_hpp}
                        onChange={(val) => {
                          const chosen = hppOptions.find(h => h.value === val);
                          setFormData(prev => ({
                            ...prev,
                            id_kategori_hpp: val,
                            harga_beli: (chosen && chosen.total_hpp > 0) ? chosen.total_hpp : prev.harga_beli
                          }));
                        }}
                        options={[
                          { value: '', label: '-- Tidak Terhubung HPP --' },
                          ...hppOptions
                        ]}
                        placeholder="Pilih Kategori HPP (misal: Batik SMA, Kemeja SD, dll)..."
                      />
                      {formData.id_kategori_hpp && (
                        <div style={{ fontSize: '10px', color: '#0369a1', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span>✓ Terhubung ke: <b>{hppOptions.find(h => h.value === formData.id_kategori_hpp)?.label || formData.id_kategori_hpp}</b></span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* KOMPONEN PEMISAH BUNDLE / SATU SETEL (JIKA TIPE SATU SETEL) */}
                {(formData.tipe_set === 'Satu Setel' || formData.tipe_set === 'Bundle') && (
                  <div style={{
                    backgroundColor: '#ffffff',
                    borderRadius: '8px',
                    border: '1.5px solid #8b5cf6',
                    padding: '10px 12px',
                    boxShadow: '0 2px 5px rgba(139, 92, 246, 0.1)'
                  }}>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '8px',
                      paddingBottom: '5px',
                      borderBottom: '1px solid #ede9fe'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Boxes size={14} color="#7c3aed" />
                        <div>
                          <span style={{ fontSize: '11px', fontWeight: '800', color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            Komponen Pemisah Bundle ({(formData.bundle_items || []).length} Item)
                          </span>
                          <span style={{ display: 'block', fontSize: '9.5px', color: '#6b7280' }}>
                            Contoh: Setelan = Baju (120cm) + Celana (100cm). Modal & Kain otomatis terakumulasi!
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddBundleItem}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          padding: '3px 8px',
                          borderRadius: '4px',
                          border: '1px solid #c4b5fd',
                          backgroundColor: '#f5f3ff',
                          color: '#7c3aed',
                          fontSize: '10.5px',
                          fontWeight: '700',
                          cursor: 'pointer'
                        }}
                      >
                        <Plus size={12} />
                        <span>Tambah Komponen</span>
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {(() => {
                        const singleOptions = produkList.map(p => ({
                          value: p.id,
                          label: p.nama_produk,
                          sku: p.sku,
                          kategori: p.kategori,
                          estimasi_kain: p.estimasi_kain,
                          nama_kain: p.nama_kain,
                          harga_kain_cm: p.harga_kain_cm,
                          harga_beli: p.harga_beli
                        }));

                        return (formData.bundle_items || []).map((bi, bIdx) => (
                          <div
                            key={bIdx}
                            style={{
                              backgroundColor: '#fbfbfe',
                              border: '1px solid #e2e8f0',
                              borderRadius: '6px',
                              padding: '8px 10px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                              <span style={{ fontSize: '10px', fontWeight: '800', color: '#7c3aed', textTransform: 'uppercase' }}>
                                #{bIdx + 1}. Komponen: {bi.sku ? `(${bi.sku})` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveBundleItem(bIdx)}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  color: '#ef4444',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                                title="Hapus komponen ini"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr 1.1fr', gap: '8px' }}>
                              <div>
                                <label style={{ display: 'block', fontSize: '9.5px', fontWeight: '700', color: '#475569', marginBottom: '2px' }}>
                                  Pilih dari Master (Opsional)
                                </label>
                                <SearchableSelect
                                  value={bi.produk_id}
                                  options={singleOptions}
                                  placeholder="Pilih produk..."
                                  onChange={(val) => handleUpdateBundleItem(bIdx, 'produk_id', val)}
                                />
                              </div>
                              <div>
                                <label style={{ display: 'block', fontSize: '9.5px', fontWeight: '700', color: '#475569', marginBottom: '2px' }}>
                                  Kode SKU Komponen
                                </label>
                                <input
                                  type="text"
                                  value={bi.sku || ''}
                                  onChange={(e) => handleUpdateBundleItem(bIdx, 'sku', e.target.value)}
                                  placeholder="Contoh: BP-SMA-LPK-XXXL"
                                  style={{
                                    width: '100%',
                                    padding: '5px 8px',
                                    borderRadius: '4px',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '11px',
                                    fontWeight: '700',
                                    color: '#0284c7',
                                    backgroundColor: '#f8fafc'
                                  }}
                                />
                              </div>
                              <div>
                                <label style={{ display: 'block', fontSize: '9.5px', fontWeight: '700', color: '#475569', marginBottom: '2px' }}>
                                  Nama Komponen
                                </label>
                                <input
                                  type="text"
                                  value={bi.nama_komponen || ''}
                                  onChange={(e) => handleUpdateBundleItem(bIdx, 'nama_komponen', e.target.value)}
                                  placeholder="Contoh: Kemeja Seragam"
                                  style={{
                                    width: '100%',
                                    padding: '5px 8px',
                                    borderRadius: '4px',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '11px',
                                    fontWeight: '600',
                                    color: '#0f172a'
                                  }}
                                />
                              </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '6px', alignItems: 'center' }}>
                              <div>
                                <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                  JENIS KAIN
                                </label>
                                <input
                                  type="text"
                                  value={bi.kain_nama || ''}
                                  onChange={(e) => handleUpdateBundleItem(bIdx, 'kain_nama', e.target.value)}
                                  placeholder="Kain Drill"
                                  style={{
                                    width: '100%',
                                    padding: '4px 6px',
                                    borderRadius: '4px',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '10.5px',
                                    fontWeight: '600'
                                  }}
                                />
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                  EST. KAIN (CM)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={bi.estimasi_kain || bi.panjang_kain_cm || ''}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    handleUpdateBundleItem(bIdx, 'estimasi_kain', v);
                                    handleUpdateBundleItem(bIdx, 'panjang_kain_cm', v);
                                  }}
                                  placeholder="120"
                                  style={{
                                    width: '100%',
                                    padding: '4px 6px',
                                    borderRadius: '4px',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '10.5px',
                                    fontWeight: '700',
                                    textAlign: 'right',
                                    color: '#0284c7'
                                  }}
                                />
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                  HARGA/CM
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={bi.harga_kain_cm || ''}
                                  onChange={(e) => handleUpdateBundleItem(bIdx, 'harga_kain_cm', Number(e.target.value))}
                                  placeholder="150"
                                  style={{
                                    width: '100%',
                                    padding: '4px 6px',
                                    borderRadius: '4px',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '10.5px',
                                    fontWeight: '700',
                                    textAlign: 'right'
                                  }}
                                />
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                  MODAL ITEM (RP)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={bi.harga_modal_item || ''}
                                  onChange={(e) => handleUpdateBundleItem(bIdx, 'harga_modal_item', Number(e.target.value))}
                                  placeholder="35000"
                                  style={{
                                    width: '100%',
                                    padding: '4px 6px',
                                    borderRadius: '4px',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '10.5px',
                                    fontWeight: '800',
                                    textAlign: 'right',
                                    color: '#059669'
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}

              </div>

              {/* RIGHT COLUMN: INVENTARIS STOK & HARGA */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                
                {/* 3. Inventaris & Pengingat Stok */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  padding: '10px 12px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #f1f5f9'
                  }}>
                    <Package size={13} color="#0284c7" />
                    <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      3. Inventaris & Pengingat Stok
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Satuan Produk
                      </label>
                      <input
                        type="text"
                        placeholder="PCS"
                        value={formData.satuan}
                        onChange={(e) => setFormData({ ...formData, satuan: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '6px 8px',
                          borderRadius: '5px',
                          border: '1px solid #cbd5e1',
                          fontSize: '11.5px',
                          fontWeight: '600',
                          textAlign: 'center',
                          textTransform: 'uppercase'
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Stok Fisik Tersedia
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={formData.stok}
                        onChange={(e) => setFormData({ ...formData, stok: Number(e.target.value) })}
                        style={{
                          width: '100%',
                          padding: '6px 8px',
                          borderRadius: '5px',
                          border: '1px solid #cbd5e1',
                          fontSize: '11.5px',
                          fontWeight: '800',
                          textAlign: 'center',
                          color: formData.stok <= (formData.min_stok || 5) ? '#d97706' : '#059669',
                          backgroundColor: formData.stok <= (formData.min_stok || 5) ? '#fffbeb' : '#f0fdf4'
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Min. Stok Alert
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={formData.min_stok}
                        onChange={(e) => setFormData({ ...formData, min_stok: Number(e.target.value) })}
                        style={{
                          width: '100%',
                          padding: '6px 8px',
                          borderRadius: '5px',
                          border: '1px solid #cbd5e1',
                          fontSize: '11.5px',
                          fontWeight: '700',
                          textAlign: 'center',
                          color: '#64748b'
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* 4. Penetapan Harga & Profit */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  padding: '10px 12px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #f1f5f9'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <DollarSign size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        4. Penetapan Harga & Margin Profit
                      </span>
                    </div>
                    {formData.harga_jual > 0 && formData.harga_beli > 0 && (
                      <span style={{
                        fontSize: '10.5px',
                        fontWeight: '800',
                        padding: '1px 7px',
                        borderRadius: '4px',
                        backgroundColor: (formData.harga_jual - formData.harga_beli) >= 0 ? '#ecfdf5' : '#fef2f2',
                        color: (formData.harga_jual - formData.harga_beli) >= 0 ? '#059669' : '#dc2626',
                        border: (formData.harga_jual - formData.harga_beli) >= 0 ? '1px solid #a7f3d0' : '1px solid #fecaca'
                      }}>
                        Profit: {formatRupiah(formData.harga_jual - formData.harga_beli)} ({Math.round(((formData.harga_jual - formData.harga_beli) / formData.harga_jual) * 100)}%)
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Harga Beli / Modal (HPP)
                      </label>
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: '8px', top: '6px', fontSize: '10.5px', fontWeight: '700', color: '#64748b' }}>Rp</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formData.harga_beli ? Number(formData.harga_beli).toLocaleString('id-ID') : ''}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/\D/g, '');
                            setFormData({ ...formData, harga_beli: raw ? Number(raw) : 0 });
                          }}
                          placeholder="0"
                          style={{
                            width: '100%',
                            padding: '6px 10px 6px 28px',
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            fontSize: '11.5px',
                            fontWeight: '700',
                            textAlign: 'right',
                            color: '#0f172a'
                          }}
                        />
                      </div>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Harga Jual Konsumen
                      </label>
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: '8px', top: '6px', fontSize: '10.5px', fontWeight: '700', color: '#0284c7' }}>Rp</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formData.harga_jual ? Number(formData.harga_jual).toLocaleString('id-ID') : ''}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/\D/g, '');
                            setFormData({ ...formData, harga_jual: raw ? Number(raw) : 0 });
                          }}
                          placeholder="0"
                          style={{
                            width: '100%',
                            padding: '6px 10px 6px 28px',
                            borderRadius: '5px',
                            border: '1px solid #38bdf8',
                            fontSize: '11.5px',
                            fontWeight: '800',
                            textAlign: 'right',
                            color: '#0284c7',
                            backgroundColor: '#f0f9ff'
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Estimasi Kain & Kebutuhan Bahan (Per Pcs) */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #38bdf8',
                  padding: '10px 12px',
                  boxShadow: '0 1px 3px rgba(2, 132, 199, 0.08)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #e0f2fe'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Layers size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        5. Estimasi Kain & Kebutuhan Bahan (Otomatis ke SPK)
                      </span>
                    </div>
                    {Number(formData.estimasi_kain || 0) > 0 && (
                      <span style={{
                        fontSize: '10.5px',
                        fontWeight: '800',
                        padding: '1px 8px',
                        borderRadius: '4px',
                        backgroundColor: '#f0f9ff',
                        color: '#0284c7',
                        border: '1px solid #bae6fd'
                      }}>
                        Kain/Pcs: {Math.round(Number(formData.estimasi_kain) || 0)} CM ({((Math.round(Number(formData.estimasi_kain) || 0)) / 100).toFixed(1)} Meter) • Est. Biaya: {formatRupiah(Math.round(Number(formData.estimasi_kain) || 0) * (Number(formData.harga_kain_cm) || 0))}
                      </span>
                    )}
                  </div>

                  <div style={{ marginBottom: '8px' }}>
                    <SearchableSelect
                      label="Pilih SKU Master Kain"
                      value={formData.sku_kain || ''}
                      onChange={(val) => {
                        const found = kainOptions.find(k => k.value === val);
                        setFormData(prev => ({
                          ...prev,
                          sku_kain: val,
                          nama_kain: found ? found.nama_kain : prev.nama_kain
                        }));
                      }}
                      options={kainOptions}
                      placeholder="-- Pilih SKU Kain dari Master Kain --"
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Nama Kain (Dari Master Kain)
                      </label>
                      <div style={{
                        padding: '6px 10px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '11.5px',
                        fontWeight: '700',
                        color: '#0f172a',
                        backgroundColor: '#f8fafc',
                        minHeight: '20px'
                      }}>
                        {formData.nama_kain || (kainOptions.find(k => k.value === formData.sku_kain)?.nama_kain) || '-'}
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#334155', marginBottom: '3px' }}>
                        Estimasi Kain (CM / Pcs)
                      </label>
                      <div style={{ position: 'relative' }}>
                        <input
                          type="number"
                          min="0"
                          placeholder="Contoh: 100, 120, 200"
                          value={formData.estimasi_kain ? Math.round(Number(formData.estimasi_kain)) : ''}
                          onChange={(e) => setFormData({ ...formData, estimasi_kain: Math.round(Number(e.target.value) || 0) })}
                          style={{
                            width: '100%',
                            padding: '6px 36px 6px 10px',
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            fontSize: '11.5px',
                            fontWeight: '800',
                            textAlign: 'right',
                            color: '#0284c7'
                          }}
                        />
                        <span style={{ position: 'absolute', right: '8px', top: '7px', fontSize: '10.5px', fontWeight: '700', color: '#64748b' }}>CM</span>
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '3px' }}>
                        Harga Kain (Otomatis dari SKU Kain)
                      </label>
                      <div style={{
                        padding: '6px 10px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#f8fafc',
                        fontSize: '11.5px',
                        fontWeight: '800',
                        color: formData.sku_kain ? '#0284c7' : '#94a3b8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        minHeight: '20px'
                      }}>
                        {(() => {
                          const kFound = kainOptions.find(k => k.sku === formData.sku_kain || k.value === formData.sku_kain);
                          const cmPrice = kFound ? (kFound.harga_kain_cm || Math.round((kFound.harga_per_meter || 0) / 100)) : 0;
                          return (
                            <>
                              <span>
                                {formData.sku_kain ? (
                                  cmPrice > 0 ? `@Rp ${cmPrice.toLocaleString('id-ID')} / CM` : '@Rp 0 / CM'
                                ) : (
                                  'Pilih SKU Kain di atas'
                                )}
                              </span>
                              {kFound?.harga_per_meter > 0 && (
                                <span style={{ fontSize: '10px', color: '#64748b', fontWeight: '600' }}>
                                  (Rp {Number(kFound.harga_per_meter).toLocaleString('id-ID')} / m)
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

              </div>

            </div>

            {/* Bottom Sticky Action Toolbar */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 14px',
              backgroundColor: '#ffffff',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              marginTop: '10px',
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.05)'
            }}>
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                <span style={{ color: '#ef4444', fontWeight: '800' }}>*</span> Pastikan seluruh data katalog & inventaris terisi benar sebelum disimpan
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  style={{
                    height: '28px',
                    padding: '0 14px',
                    borderRadius: '5px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    color: '#64748b',
                    fontSize: '11.5px',
                    fontWeight: '700',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ffffff'}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  style={{
                    height: '28px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '0 16px',
                    borderRadius: '5px',
                    border: 'none',
                    backgroundColor: '#0284c7',
                    color: '#ffffff',
                    fontSize: '11.5px',
                    fontWeight: '800',
                    cursor: 'pointer',
                    boxShadow: '0 2px 4px rgba(2, 132, 199, 0.35)',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#0369a1'}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#0284c7'}
                >
                  <Save size={13} />
                  <span>Simpan Produk</span>
                </button>
              </div>
            </div>

          </form>

        </div>
      )}

      {/* ========================================================
          MODAL 2: DETAIL PRODUK (FULL SCREEN PREMIUM DASHBOARD)
          ======================================================== */}
      {isDetailModalOpen && selectedProduk && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100vw',
          height: '100vh',
          maxHeight: '100vh',
          backgroundColor: '#0f172a',
          zIndex: 2500,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}>
          {/* Header Bar Fullscreen (44px) */}
          <div style={{
            height: '44px',
            padding: '0 18px',
            background: 'linear-gradient(135deg, #090d16 0%, #0f172a 50%, #1e293b 100%)',
            borderBottom: '1px solid #334155',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: '#ffffff',
            flexShrink: 0
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <div style={{
                width: '26px',
                height: '26px',
                borderRadius: '6px',
                backgroundColor: 'rgba(56, 189, 248, 0.15)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                color: '#38bdf8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Eye size={14} />
              </div>
              <h3 style={{ margin: 0, fontSize: '13px', fontWeight: '800', color: '#ffffff', letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>
                Detail Produk & Estimasi Material
              </h3>
              <span style={{ fontSize: '11px', color: '#64748b' }}>•</span>
              <span style={{ fontSize: '11.5px', color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {selectedProduk.nama_produk}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  setIsDetailModalOpen(false);
                  handleOpenEdit(selectedProduk);
                }}
                style={{
                  height: '28px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '0 12px',
                  borderRadius: '5px',
                  border: '1px solid #38bdf8',
                  backgroundColor: 'rgba(56, 189, 248, 0.1)',
                  color: '#38bdf8',
                  fontSize: '11px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                <Edit3 size={12} />
                <span>Edit Produk</span>
              </button>

              <button
                type="button"
                onClick={() => setIsDetailModalOpen(false)}
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '5px',
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#cbd5e1',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.2)';
                  e.currentTarget.style.color = '#ef4444';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                  e.currentTarget.style.color = '#cbd5e1';
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Fullscreen Body (2-Column Layout Identical to Edit Modal) */}
          <div style={{
            flex: 1,
            height: 'calc(100vh - 44px)',
            overflowY: 'scroll',
            WebkitOverflowScrolling: 'touch',
            padding: '12px 16px 50px 16px',
            backgroundColor: '#f1f5f9',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
              gap: '10px',
              alignItems: 'start'
            }}>
              {/* LEFT COLUMN: IDENTITAS, KATEGORI, & KOMPONEN BUNDLE */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                
                {/* 1. Identitas Produk */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  padding: '10px 12px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #f1f5f9'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Tag size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        1. Identitas Produk
                      </span>
                    </div>
                    <span style={{
                      fontSize: '10px',
                      fontWeight: '800',
                      padding: '1px 8px',
                      borderRadius: '4px',
                      backgroundColor: '#e0f2fe',
                      color: '#0369a1',
                      border: '1px solid #bae6fd'
                    }}>
                      {selectedProduk.company_code || 'RSG'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Nama Produk
                      </span>
                      <div style={{
                        padding: '6px 9px',
                        borderRadius: '5px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#f8fafc',
                        fontSize: '12px',
                        fontWeight: '800',
                        color: '#0f172a',
                        lineHeight: 1.3
                      }}>
                        {selectedProduk.nama_produk}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div>
                        <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                          Kode SKU
                        </span>
                        <div style={{
                          padding: '6px 9px',
                          borderRadius: '5px',
                          border: '1px solid #e2e8f0',
                          backgroundColor: '#f8fafc',
                          fontSize: '11.5px',
                          fontFamily: 'monospace',
                          fontWeight: '800',
                          color: '#0284c7'
                        }}>
                          {selectedProduk.sku || '-'}
                        </div>
                      </div>
                      <div>
                        <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                          Barcode / EAN
                        </span>
                        <div style={{
                          padding: '6px 9px',
                          borderRadius: '5px',
                          border: '1px solid #e2e8f0',
                          backgroundColor: '#f8fafc',
                          fontSize: '11.5px',
                          fontFamily: 'monospace',
                          fontWeight: '700',
                          color: '#475569'
                        }}>
                          {selectedProduk.barcode || selectedProduk.sku || '-'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Kategori & Spesifikasi */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #38bdf8',
                  padding: '10px 12px',
                  boxShadow: '0 1px 3px rgba(2, 132, 199, 0.08)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #e0f2fe'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Boxes size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        2. Kategori & Spesifikasi
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: '800',
                        padding: '1px 8px',
                        borderRadius: '4px',
                        backgroundColor: (selectedProduk.tipe_set === 'Satu Setel' || selectedProduk.tipe_set === 'Bundle') ? '#f3e8ff' : '#f0f9ff',
                        color: (selectedProduk.tipe_set === 'Satu Setel' || selectedProduk.tipe_set === 'Bundle') ? '#7e22ce' : '#0284c7',
                        border: (selectedProduk.tipe_set === 'Satu Setel' || selectedProduk.tipe_set === 'Bundle') ? '1px solid #d8b4fe' : '1px solid #bae6fd'
                      }}>
                        {(selectedProduk.tipe_set === 'Satu Setel' || selectedProduk.tipe_set === 'Bundle') ? 'Paket Bundle' : 'Single Item'}
                      </span>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: '800',
                        padding: '1px 8px',
                        borderRadius: '4px',
                        backgroundColor: selectedProduk.status_order === 'PO' ? '#fff7ed' : '#f0fdf4',
                        color: selectedProduk.status_order === 'PO' ? '#c2410c' : '#15803d',
                        border: selectedProduk.status_order === 'PO' ? '1px solid #fed7aa' : '1px solid #bbf7d0'
                      }}>
                        {selectedProduk.status_order === 'PO' ? 'PO' : 'Ready'}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Kategori Produk
                      </span>
                      <div style={{
                        padding: '6px 9px',
                        borderRadius: '5px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                        fontSize: '11.5px',
                        fontWeight: '700',
                        color: '#0f172a'
                      }}>
                        {selectedProduk.kategori || 'Umum'}
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Varian / Ukuran / Warna
                      </span>
                      <div style={{
                        padding: '6px 9px',
                        borderRadius: '5px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                        fontSize: '11.5px',
                        fontWeight: '600',
                        color: '#0f172a'
                      }}>
                        {selectedProduk.varian || 'Standar'}
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Tipe Produk
                      </span>
                      <div style={{
                        padding: '6px 9px',
                        borderRadius: '5px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                        fontSize: '11.5px',
                        fontWeight: '700',
                        color: (selectedProduk.tipe_set === 'Satu Setel' || selectedProduk.tipe_set === 'Bundle') ? '#7e22ce' : '#334155'
                      }}>
                        {(selectedProduk.tipe_set === 'Satu Setel' || selectedProduk.tipe_set === 'Bundle') ? 'Bundle / Satu Setel' : 'Single Item (Satuan)'}
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Status Order
                      </span>
                      <div style={{
                        padding: '6px 9px',
                        borderRadius: '5px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                        fontSize: '11.5px',
                        fontWeight: '700',
                        color: selectedProduk.status_order === 'PO' ? '#c2410c' : '#15803d'
                      }}>
                        {selectedProduk.status_order === 'PO' ? 'Pre-Order (PO)' : 'Ready Stok'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* KOMPONEN PEMISAH BUNDLE / SATU SETEL (JIKA TIPE SATU SETEL) */}
                {(() => {
                  const isBundle = selectedProduk.tipe_set === 'Satu Setel' || selectedProduk.tipe_set === 'Bundle';
                  if (!isBundle && (!Array.isArray(selectedProduk.bundle_items) || selectedProduk.bundle_items.length === 0)) {
                    return null;
                  }

                  const activeBundleItems = (Array.isArray(selectedProduk.bundle_items) && selectedProduk.bundle_items.length > 0)
                    ? selectedProduk.bundle_items
                    : [
                        {
                          id: `bi-${selectedProduk.id}-1`,
                          nama_komponen: 'Baju Atasan',
                          sku: selectedProduk.sku || '',
                          qty: 1,
                          kain_nama: selectedProduk.nama_kain || selectedProduk.sku_kain || 'Kain',
                          estimasi_kain: Math.round((Number(selectedProduk.estimasi_kain) || 200) * 0.55),
                          harga_kain_cm: Number(selectedProduk.harga_kain_cm || 150),
                          harga_modal_item: Math.round((Number(selectedProduk.harga_beli) || 60000) * 0.55)
                        },
                        {
                          id: `bi-${selectedProduk.id}-2`,
                          nama_komponen: 'Celana / Bawahan',
                          sku: '',
                          qty: 1,
                          kain_nama: selectedProduk.nama_kain || selectedProduk.sku_kain || 'Kain',
                          estimasi_kain: Math.round((Number(selectedProduk.estimasi_kain) || 200) * 0.45),
                          harga_kain_cm: Number(selectedProduk.harga_kain_cm || 150),
                          harga_modal_item: Math.round((Number(selectedProduk.harga_beli) || 60000) * 0.45)
                        }
                      ];

                  const totalAccumCm = activeBundleItems.reduce((acc, it) => acc + (Number(it.estimasi_kain || it.panjang_kain_cm) || 0), 0);
                  const totalAccumModal = activeBundleItems.reduce((acc, it) => acc + (Number(it.harga_modal_item) || 0), 0);

                  return (
                    <div style={{
                      backgroundColor: '#ffffff',
                      borderRadius: '8px',
                      border: '1.5px solid #8b5cf6',
                      padding: '10px 12px',
                      boxShadow: '0 2px 5px rgba(139, 92, 246, 0.1)'
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '8px',
                        paddingBottom: '5px',
                        borderBottom: '1px solid #ede9fe'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Boxes size={14} color="#7c3aed" />
                          <div>
                            <span style={{ fontSize: '11px', fontWeight: '800', color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                              Komponen Pemisah Bundle ({activeBundleItems.length} Item)
                            </span>
                          </div>
                        </div>

                        <span style={{
                          fontSize: '10px',
                          fontWeight: '800',
                          padding: '2px 8px',
                          borderRadius: '4px',
                          backgroundColor: '#f5f3ff',
                          color: '#7c3aed',
                          border: '1px solid #ddd6fe'
                        }}>
                          Total: {totalAccumCm} CM • {formatRupiah(totalAccumModal)}
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {activeBundleItems.map((bi, bIdx) => {
                          const pctKain = totalAccumCm > 0 ? Math.round(((Number(bi.estimasi_kain || bi.panjang_kain_cm) || 0) / totalAccumCm) * 100) : 50;
                          return (
                            <div
                              key={bIdx}
                              style={{
                                backgroundColor: '#fbfbfe',
                                border: '1px solid #e2e8f0',
                                borderRadius: '6px',
                                padding: '8px 10px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '6px'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                <span style={{ fontSize: '10px', fontWeight: '800', color: '#7c3aed', textTransform: 'uppercase' }}>
                                  #{bIdx + 1}. Komponen: {bi.sku ? `(${bi.sku})` : ''}
                                </span>
                                <span style={{ fontSize: '10px', color: '#64748b', fontWeight: '700' }}>
                                  Proporsi: {pctKain}%
                                </span>
                              </div>

                              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr 1.1fr', gap: '8px' }}>
                                <div>
                                  <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                    Nama Komponen
                                  </label>
                                  <div style={{ padding: '4px 6px', borderRadius: '4px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', fontSize: '11px', fontWeight: '700', color: '#0f172a' }}>
                                    {bi.nama_komponen}
                                  </div>
                                </div>

                                <div>
                                  <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                    Kode SKU
                                  </label>
                                  <div style={{ padding: '4px 6px', borderRadius: '4px', backgroundColor: '#f0f9ff', border: '1px solid #bae6fd', fontSize: '11px', fontFamily: 'monospace', fontWeight: '800', color: '#0284c7' }}>
                                    {bi.sku || '-'}
                                  </div>
                                </div>

                                <div>
                                  <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                    Jenis Kain
                                  </label>
                                  <div style={{ padding: '4px 6px', borderRadius: '4px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', fontSize: '11px', fontWeight: '700', color: '#334155' }}>
                                    {bi.kain_nama || 'Kain Polos'}
                                  </div>
                                </div>
                              </div>

                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '6px', alignItems: 'center' }}>
                                <div>
                                  <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                    EST. KAIN (CM)
                                  </label>
                                  <div style={{ padding: '4px 6px', borderRadius: '4px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', fontSize: '11px', fontWeight: '800', color: '#0284c7', textAlign: 'right' }}>
                                    {bi.estimasi_kain || bi.panjang_kain_cm || 0} CM
                                  </div>
                                </div>

                                <div>
                                  <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                    HARGA/CM
                                  </label>
                                  <div style={{ padding: '4px 6px', borderRadius: '4px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', fontSize: '11px', fontWeight: '700', color: '#475569', textAlign: 'right' }}>
                                    Rp {Number(bi.harga_kain_cm || 0).toLocaleString('id-ID')}
                                  </div>
                                </div>

                                <div>
                                  <label style={{ display: 'block', fontSize: '9px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                                    MODAL ITEM (RP)
                                  </label>
                                  <div style={{ padding: '4px 6px', borderRadius: '4px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', fontSize: '11px', fontWeight: '800', color: '#059669', textAlign: 'right' }}>
                                    {formatRupiah(bi.harga_modal_item || 0)}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

              </div>

              {/* RIGHT COLUMN: INVENTARIS STOK, HARGA & ESTIMASI KAIN */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                
                {/* 3. Inventaris & Pengingat Stok */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  padding: '10px 12px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #f1f5f9'
                  }}>
                    <Package size={13} color="#0284c7" />
                    <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      3. Inventaris & Pengingat Stok
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Satuan Produk
                      </span>
                      <div style={{
                        padding: '6px 8px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '11.5px',
                        fontWeight: '700',
                        textAlign: 'center',
                        textTransform: 'uppercase',
                        color: '#0f172a',
                        backgroundColor: '#f8fafc'
                      }}>
                        {selectedProduk.satuan || 'PCS'}
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Stok Fisik Tersedia
                      </span>
                      <div style={{
                        padding: '6px 8px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                        fontWeight: '900',
                        textAlign: 'center',
                        color: selectedProduk.stok <= (selectedProduk.min_stok || 5) ? '#d97706' : '#059669',
                        backgroundColor: selectedProduk.stok <= (selectedProduk.min_stok || 5) ? '#fffbeb' : '#f0fdf4'
                      }}>
                        {selectedProduk.stok || 0}
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Min. Stok Alert
                      </span>
                      <div style={{
                        padding: '6px 8px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '11.5px',
                        fontWeight: '700',
                        textAlign: 'center',
                        color: '#64748b',
                        backgroundColor: '#f8fafc'
                      }}>
                        {selectedProduk.min_stok || 5}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4. Penetapan Harga & Profit */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  padding: '10px 12px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #f1f5f9'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <DollarSign size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        4. Penetapan Harga & Margin Profit
                      </span>
                    </div>

                    {selectedProduk.harga_jual > 0 && selectedProduk.harga_beli > 0 && (
                      <span style={{
                        fontSize: '10.5px',
                        fontWeight: '800',
                        padding: '1px 7px',
                        borderRadius: '4px',
                        backgroundColor: (selectedProduk.harga_jual - selectedProduk.harga_beli) >= 0 ? '#ecfdf5' : '#fef2f2',
                        color: (selectedProduk.harga_jual - selectedProduk.harga_beli) >= 0 ? '#059669' : '#dc2626',
                        border: (selectedProduk.harga_jual - selectedProduk.harga_beli) >= 0 ? '1px solid #a7f3d0' : '1px solid #fecaca'
                      }}>
                        Profit: {formatRupiah(selectedProduk.harga_jual - selectedProduk.harga_beli)} ({Math.round(((selectedProduk.harga_jual - selectedProduk.harga_beli) / selectedProduk.harga_jual) * 100)}%)
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Harga Beli / Modal (HPP)
                      </span>
                      <div style={{
                        padding: '6px 10px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                        fontWeight: '800',
                        textAlign: 'right',
                        color: '#0f172a',
                        backgroundColor: '#f8fafc'
                      }}>
                        {formatRupiah(selectedProduk.harga_beli || 0)}
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#0284c7', marginBottom: '2px' }}>
                        Harga Jual Konsumen
                      </span>
                      <div style={{
                        padding: '6px 10px',
                        borderRadius: '5px',
                        border: '1px solid #38bdf8',
                        fontSize: '12px',
                        fontWeight: '900',
                        textAlign: 'right',
                        color: '#0284c7',
                        backgroundColor: '#f0f9ff'
                      }}>
                        {formatRupiah(selectedProduk.harga_jual || 0)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Estimasi Kain & Kebutuhan Bahan (Per Pcs) */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #38bdf8',
                  padding: '10px 12px',
                  boxShadow: '0 1px 3px rgba(2, 132, 199, 0.08)'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px',
                    paddingBottom: '5px',
                    borderBottom: '1px solid #e0f2fe'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Layers size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        5. Estimasi Kain & Kebutuhan Bahan (Otomatis ke SPK)
                      </span>
                    </div>

                    {Number(selectedProduk.estimasi_kain || 0) > 0 && (
                      <span style={{
                        fontSize: '10.5px',
                        fontWeight: '800',
                        padding: '1px 8px',
                        borderRadius: '4px',
                        backgroundColor: '#f0f9ff',
                        color: '#0284c7',
                        border: '1px solid #bae6fd'
                      }}>
                        Kain/Pcs: {Math.round(Number(selectedProduk.estimasi_kain) || 0)} CM ({((Math.round(Number(selectedProduk.estimasi_kain) || 0)) / 100).toFixed(1)} Meter) • Est. Biaya: {formatRupiah(Math.round(Number(selectedProduk.estimasi_kain) || 0) * (Number(selectedProduk.harga_kain_cm) || 0))}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '8px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Nama Kain (Dari Master Kain)
                      </span>
                      <div style={{
                        padding: '6px 10px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '11.5px',
                        fontWeight: '700',
                        color: '#0f172a',
                        backgroundColor: '#f8fafc'
                      }}>
                        {selectedProduk.nama_kain || selectedProduk.sku_kain || '-'}
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Estimasi Kain (CM / Pcs)
                      </span>
                      <div style={{
                        padding: '6px 10px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '11.5px',
                        fontWeight: '800',
                        textAlign: 'right',
                        color: '#0284c7',
                        backgroundColor: '#f8fafc'
                      }}>
                        {Math.round(Number(selectedProduk.estimasi_kain) || 0)} CM
                      </div>
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#64748b', marginBottom: '2px' }}>
                        Harga Kain per CM (Dari SKU Kain)
                      </span>
                      <div style={{
                        padding: '6px 10px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        fontSize: '11.5px',
                        fontWeight: '800',
                        textAlign: 'right',
                        color: '#0284c7',
                        backgroundColor: '#f8fafc'
                      }}>
                        @Rp {Number(selectedProduk.harga_kain_cm || 0).toLocaleString('id-ID')} / CM
                      </div>
                    </div>
                  </div>
                </div>

                {/* 6. Integrasi Toko Marketplace Terhubung */}
                <div style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '8px',
                  border: '1px solid #38bdf8',
                  padding: '10px 12px',
                  boxShadow: '0 1px 3px rgba(2, 132, 199, 0.08)',
                  marginTop: '10px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Store size={13} color="#0284c7" />
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f172a', textTransform: 'uppercase' }}>
                        6. Integrasi Marketplace & Toko Terhubung
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {selectedProduk.toko_terhubung && selectedProduk.toko_terhubung.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenIntegrasi(selectedProduk)}
                          style={{
                            fontSize: '10px',
                            fontWeight: '800',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            backgroundColor: '#0284c7',
                            color: '#ffffff',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <ExternalLink size={10} />
                          Lihat Tabel Integrasi
                        </button>
                      )}
                      <span style={{
                        fontSize: '10px',
                        fontWeight: '800',
                        padding: '1px 8px',
                        borderRadius: '4px',
                        backgroundColor: (selectedProduk.toko_terhubung && selectedProduk.toko_terhubung.length > 0) ? '#f0fdf4' : '#f8fafc',
                        color: (selectedProduk.toko_terhubung && selectedProduk.toko_terhubung.length > 0) ? '#16a34a' : '#64748b',
                        border: (selectedProduk.toko_terhubung && selectedProduk.toko_terhubung.length > 0) ? '1px solid #bbf7d0' : '1px solid #cbd5e1'
                      }}>
                        {selectedProduk.toko_terhubung && selectedProduk.toko_terhubung.length > 0
                          ? `${selectedProduk.toko_terhubung.length} Toko Terhubung`
                          : 'Belum Terhubung'}
                      </span>
                    </div>
                  </div>

                  {selectedProduk.toko_terhubung && selectedProduk.toko_terhubung.length > 0 ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '6px' }}>
                      {selectedProduk.toko_terhubung.map((tk, tkIdx) => {
                        const isShopee = tk.saluran === 'shopee';
                        const isTiktok = tk.saluran === 'tiktok';
                        const badgeColor = isShopee ? '#ea580c' : (isTiktok ? '#0f172a' : '#0284c7');
                        const borderColor = isShopee ? '#fed7aa' : (isTiktok ? '#cbd5e1' : '#bae6fd');
                        const bgColor = isShopee ? '#fff7ed' : (isTiktok ? '#f8fafc' : '#f0f9ff');
                        return (
                          <div key={tkIdx} style={{
                            padding: '8px 10px',
                            borderRadius: '6px',
                            border: `1px solid ${borderColor}`,
                            backgroundColor: bgColor,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '3px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <span style={{
                                fontSize: '10px',
                                fontWeight: '800',
                                color: badgeColor,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}>
                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: badgeColor }} />
                                {tk.nama_saluran}
                              </span>
                              <span style={{ fontSize: '9.5px', color: '#059669', fontWeight: '800' }}>
                                Stok: {tk.stok_marketplace}
                              </span>
                            </div>
                            <div style={{ fontSize: '11px', fontWeight: '700', color: '#1e293b' }}>
                              {tk.nama_toko}
                            </div>
                            {tk.sku_marketplace && (
                              <div style={{ fontSize: '9px', color: '#64748b', fontFamily: 'monospace' }}>
                                SKU: {tk.sku_marketplace}
                              </div>
                            )}
                            <div style={{ fontSize: '9.5px', color: '#64748b' }}>
                              Harga Jual Toko: Rp {Number(tk.harga_jual || 0).toLocaleString('id-ID')}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ padding: '10px', textAlign: 'center', fontSize: '11px', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px dashed #cbd5e1' }}>
                      Produk ini belum dipetakan ke toko marketplace manapun. Anda dapat memetakan produk ini di menu <strong>Produk Marketplace</strong>.
                    </div>
                  )}
                </div>

              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DETAIL INTEGRASI TOKO MARKETPLACE (PERSIS TAMPILAN LARAVEL ERP) */}
      {isIntegrasiModalOpen && selectedIntegrasiProduk && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 3700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          boxSizing: 'border-box'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '10px',
            width: '100%',
            maxWidth: '820px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 40px rgba(0, 0, 0, 0.25)',
            border: '1px solid #cbd5e1',
            overflow: 'hidden'
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '12px 18px',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: '#ffffff'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Store size={18} color="#0284c7" />
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: '#0f172a' }}>
                  Detail Integrasi Toko Marketplace
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsIntegrasiModalOpen(false)}
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#f8fafc',
                  color: '#64748b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Subheader (Info Produk) */}
            <div style={{ padding: '12px 18px', borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
              <div style={{ fontSize: '13px', fontWeight: '800', color: '#0284c7', lineHeight: 1.4, marginBottom: '4px' }}>
                {selectedIntegrasiProduk.nama_produk}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#64748b' }}>
                <span>SKU Master:</span>
                <span style={{
                  padding: '2px 8px',
                  borderRadius: '4px',
                  backgroundColor: '#e0f2fe',
                  color: '#0369a1',
                  fontFamily: 'monospace',
                  fontWeight: '700'
                }}>
                  {selectedIntegrasiProduk.sku}
                </span>
              </div>
            </div>

            {/* Table Content */}
            <div style={{ padding: '12px 18px', overflowY: 'auto', flex: 1 }}>
              {selectedIntegrasiProduk.toko_terhubung && selectedIntegrasiProduk.toko_terhubung.length > 0 ? (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#64748b', fontSize: '11px', fontWeight: '800', textTransform: 'uppercase' }}>
                      <th style={{ padding: '8px 10px' }}>TOKO MARKETPLACE</th>
                      <th style={{ padding: '8px 10px' }}>CHANNEL</th>
                      <th style={{ padding: '8px 10px' }}>SKU MARKETPLACE</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>STATUS INTEGRASI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedIntegrasiProduk.toko_terhubung.map((tk, tkIdx) => {
                      const isShopee = (tk.saluran || '').toLowerCase().includes('shopee');
                      const isTiktok = (tk.saluran || '').toLowerCase().includes('tiktok');
                      return (
                        <tr key={tkIdx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '10px 10px', fontWeight: '800', color: '#0f172a', fontSize: '12px' }}>
                            {tk.nama_toko}
                          </td>
                          <td style={{ padding: '10px 10px' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '3px 8px',
                              borderRadius: '4px',
                              fontSize: '10.5px',
                              fontWeight: '700',
                              backgroundColor: isTiktok ? '#0f172a' : (isShopee ? '#dc2626' : '#0284c7'),
                              color: '#ffffff'
                            }}>
                              <span>{isTiktok ? 'TikTok Shop' : (isShopee ? 'Shopee' : (tk.nama_saluran || tk.saluran))}</span>
                            </span>
                          </td>
                          <td style={{ padding: '10px 10px', color: '#0284c7', fontFamily: 'monospace', fontWeight: '700', fontSize: '11px' }}>
                            {tk.sku_marketplace || selectedIntegrasiProduk.sku}
                          </td>
                          <td style={{ padding: '10px 10px', textAlign: 'center' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: '700',
                              backgroundColor: '#dcfce7',
                              color: '#15803d',
                              border: '1px solid #bbf7d0'
                            }}>
                              <CheckCircle size={12} color="#15803d" />
                              <span>Connected</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748b', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                  Belum ada toko marketplace yang terhubung dengan SKU produk ini.
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '12px 18px',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              justifyContent: 'center',
              backgroundColor: '#f8fafc'
            }}>
              <button
                type="button"
                onClick={() => setIsIntegrasiModalOpen(false)}
                style={{
                  padding: '7px 24px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#334155',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Tutup Modal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL IMPORT EXCEL & SMART UPSERT MASTER PRODUK */}
      {isImportModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 3500,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          boxSizing: 'border-box'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '960px',
            maxHeight: '92vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            border: '1px solid #cbd5e1',
            overflow: 'hidden'
          }}>
            {/* Modal Header */}
            <div style={{
              background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
              padding: '14px 20px',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800', lineHeight: 1.2 }}>
                    Import & Smart Update Master Produk
                  </h3>
                  <p style={{ margin: 0, fontSize: '11px', color: 'rgba(255, 255, 255, 0.88)' }}>
                    Unggah file Excel/CSV: Otomatis INSERT jika SKU baru, UPDATE jika berubah, SKIP jika sama
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (importResult) {
                    loadMasterProduk(1, entriesPerPage);
                  }
                  setIsImportModalOpen(false);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#ffffff',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(255, 255, 255, 0.15)'
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '14px' }}>
              
              {/* Rules Cards Banner */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '10px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                padding: '10px 12px'
              }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <div style={{ width: '22px', height: '22px', borderRadius: '50%', backgroundColor: '#dcfce7', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: '11px', fontWeight: '800' }}>+</div>
                  <div>
                    <div style={{ fontSize: '11.5px', fontWeight: '800', color: '#16a34a' }}>SKU Baru → INSERT</div>
                    <div style={{ fontSize: '10.5px', color: '#64748b', lineHeight: 1.3 }}>SKU belum ada di DB langsung didaftarkan jadi produk master baru.</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <div style={{ width: '22px', height: '22px', borderRadius: '50%', backgroundColor: '#e0f2fe', color: '#0284c7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: '11px', fontWeight: '800' }}>~</div>
                  <div>
                    <div style={{ fontSize: '11.5px', fontWeight: '800', color: '#0284c7' }}>SKU Berubah → UPDATE</div>
                    <div style={{ fontSize: '10.5px', color: '#64748b', lineHeight: 1.3 }}>SKU ada & data berbeda (nama, harga, stok, kain) otomatis di-update.</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <div style={{ width: '22px', height: '22px', borderRadius: '50%', backgroundColor: '#f1f5f9', color: '#64748b', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: '11px', fontWeight: '800' }}>=</div>
                  <div>
                    <div style={{ fontSize: '11.5px', fontWeight: '800', color: '#475569' }}>SKU Sama → SKIP</div>
                    <div style={{ fontSize: '10.5px', color: '#64748b', lineHeight: 1.3 }}>SKU ada & data sama persis dilewati tanpa query (hemat beban server).</div>
                  </div>
                </div>
              </div>

              {!importResult ? (
                <>
                  {/* Download Template Bar (2 Opsi: Sesuai Aplikasi vs Contoh) */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#ecfdf5',
                    border: '1px solid #a7f3d0',
                    flexWrap: 'wrap',
                    gap: '8px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <HelpCircle size={16} color="#059669" />
                      <span style={{ fontSize: '11.5px', fontWeight: '700', color: '#065f46' }}>
                        Pilihan File Acuan Excel (.xlsx):
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      {/* Opsi 1: Unduh Data Produk Aplikasi (Full Data) */}
                      <button
                        type="button"
                        onClick={() => handleDownloadTemplate('data')}
                        title="Unduh seluruh data produk master tipe Single yang ada di aplikasi saat ini untuk diedit/update masal"
                        style={{
                          height: '28px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '0 12px',
                          borderRadius: '6px',
                          border: '1px solid #059669',
                          backgroundColor: '#059669',
                          color: '#ffffff',
                          fontSize: '11px',
                          fontWeight: '800',
                          cursor: 'pointer',
                          boxShadow: '0 1px 3px rgba(5, 150, 105, 0.25)',
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#047857'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#059669'}
                      >
                        <FileSpreadsheet size={13} />
                        <span>Unduh Data Single Aplikasi (.xlsx)</span>
                      </button>

                      {/* Opsi 2: Unduh Template Contoh (Sample) */}
                      <button
                        type="button"
                        onClick={() => handleDownloadTemplate('sample')}
                        title="Unduh file format standar dengan beberapa baris contoh untuk input produk baru"
                        style={{
                          height: '28px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '0 12px',
                          borderRadius: '6px',
                          border: '1px solid #059669',
                          backgroundColor: '#ffffff',
                          color: '#059669',
                          fontSize: '11px',
                          fontWeight: '800',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f0fdf4'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ffffff'}
                      >
                        <Download size={13} />
                        <span>Unduh Template Contoh (.xlsx)</span>
                      </button>
                    </div>
                  </div>

                  {/* Dropzone Upload */}
                  <input
                    type="file"
                    ref={importFileInputRef}
                    accept=".xlsx,.xls,.csv"
                    onChange={handleImportFileChange}
                    style={{ display: 'none' }}
                  />

                  <div
                    onClick={() => importFileInputRef.current?.click()}
                    style={{
                      border: '2px dashed #059669',
                      borderRadius: '10px',
                      padding: '28px 20px',
                      backgroundColor: '#f0fdf4',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{
                      width: '48px',
                      height: '48px',
                      borderRadius: '50%',
                      backgroundColor: '#dcfce7',
                      color: '#059669',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      {isParsingImport ? (
                        <Loader2 size={24} className="animate-spin" />
                      ) : (
                        <Upload size={24} />
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: '800', color: '#065f46' }}>
                        {isParsingImport ? 'Membaca data file...' : 'Klik untuk Pilih File Excel / CSV'}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                        Mendukung format .xlsx, .xls, atau .csv (Sheet "Master_Produk" otomatis diprioritaskan)
                      </div>
                    </div>
                  </div>

                  {/* Preview Table If File Selected */}
                  {(importRows.length > 0 || importKainRows.length > 0 || importHppRows.length > 0 || importKategoriRows.length > 0) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {/* Multi-Sheet Detection Pill Banner */}
                      {(importKainRows.length > 0 || importHppRows.length > 0 || importKategoriRows.length > 0) && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 10px',
                          borderRadius: '6px',
                          backgroundColor: '#ecfdf5',
                          border: '1px solid #a7f3d0',
                          fontSize: '11px',
                          color: '#065f46',
                          flexWrap: 'wrap'
                        }}>
                          <span style={{ fontWeight: '800' }}>⚡ Multi-Sheet Terdeteksi:</span>
                          <span style={{ backgroundColor: '#ffffff', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bbf7d0', fontWeight: '700' }}>
                            📦 Master Produk: {importRows.length} baris
                          </span>
                          {importKainRows.length > 0 && (
                            <span style={{ backgroundColor: '#ffffff', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bbf7d0', fontWeight: '700', color: '#047857' }}>
                              🧵 Referensi Kain: {importKainRows.length} baris
                            </span>
                          )}
                          {importHppRows.length > 0 && (
                            <span style={{ backgroundColor: '#ffffff', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bbf7d0', fontWeight: '700', color: '#047857' }}>
                              💰 Referensi HPP: {importHppRows.length} baris
                            </span>
                          )}
                          {importKategoriRows.length > 0 && (
                            <span style={{ backgroundColor: '#ffffff', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bbf7d0', fontWeight: '700', color: '#047857' }}>
                              📁 Referensi Kategori: {importKategoriRows.length} baris
                            </span>
                          )}
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: '12px', fontWeight: '800', color: '#0f172a' }}>
                          File: <span style={{ color: '#059669' }}>{importFileName}</span> ({importRows.length} baris produk siap diproses)
                        </div>
                        <span style={{ fontSize: '11px', color: '#64748b' }}>
                          Menampilkan pratinjau 10 baris pertama
                        </span>
                      </div>

                      <div style={{
                        maxHeight: '220px',
                        overflow: 'auto',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        backgroundColor: '#ffffff'
                      }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                          <thead>
                            <tr style={{ backgroundColor: '#f1f5f9', color: '#334155', borderBottom: '1px solid #cbd5e1', position: 'sticky', top: 0 }}>
                              <th style={{ padding: '6px 8px', textAlign: 'center', width: '35px' }}>#</th>
                              <th style={{ padding: '6px 8px', textAlign: 'left' }}>Kode SKU</th>
                              <th style={{ padding: '6px 8px', textAlign: 'left' }}>Nama Produk</th>
                              <th style={{ padding: '6px 8px', textAlign: 'left' }}>Kategori</th>
                              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Harga Jual</th>
                              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Harga Modal</th>
                              <th style={{ padding: '6px 8px', textAlign: 'center' }}>Stok</th>
                              <th style={{ padding: '6px 8px', textAlign: 'left' }}>SKU Kain</th>
                              <th style={{ padding: '6px 8px', textAlign: 'left' }}>Kategori HPP</th>
                              <th style={{ padding: '6px 8px', textAlign: 'center' }}>Estimasi (CM)</th>
                              <th style={{ padding: '6px 8px', textAlign: 'center' }}>Tipe</th>
                              <th style={{ padding: '6px 8px', textAlign: 'center' }}>Status Order</th>
                            </tr>
                          </thead>
                          <tbody>
                            {importRows.slice(0, 10).map((row, idx) => (
                              <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                <td style={{ padding: '5px 8px', textAlign: 'center', color: '#94a3b8' }}>{row._index}</td>
                                <td style={{ padding: '5px 8px', fontWeight: '800', color: '#0f172a', fontFamily: 'monospace' }}>{row.kode_sku}</td>
                                <td style={{ padding: '5px 8px', color: '#334155' }}>{row.nama_produk}</td>
                                <td style={{ padding: '5px 8px', color: '#64748b' }}>{row.kategori}</td>
                                <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: '700', color: '#059669' }}>Rp {row.harga_jual.toLocaleString('id-ID')}</td>
                                <td style={{ padding: '5px 8px', textAlign: 'right', color: '#64748b' }}>Rp {row.harga_modal.toLocaleString('id-ID')}</td>
                                <td style={{ padding: '5px 8px', textAlign: 'center', fontWeight: '700' }}>{row.stok_fisik}</td>
                                <td style={{ padding: '5px 8px' }}>
                                  {row.sku_kain ? (
                                    <span style={{ backgroundColor: row.is_auto_kain ? '#fef3c7' : '#f0fdf4', color: row.is_auto_kain ? '#92400e' : '#16a34a', border: row.is_auto_kain ? '1px solid #fde68a' : '1px solid #bbf7d0', padding: '1px 5px', borderRadius: '4px', fontSize: '10px', fontFamily: 'monospace', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                      {row.sku_kain}
                                      {row.is_auto_kain && <span style={{ fontSize: '8.5px', color: '#b45309', fontWeight: '800' }}>[Auto]</span>}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#94a3b8' }}>-</span>
                                  )}
                                </td>
                                <td style={{ padding: '5px 8px' }}>
                                  {row.id_kategori_hpp ? (
                                    <span style={{ backgroundColor: row.is_auto_hpp ? '#f5f3ff' : '#ecfdf5', color: row.is_auto_hpp ? '#6d28d9' : '#047857', border: row.is_auto_hpp ? '1px solid #ddd6fe' : '1px solid #a7f3d0', padding: '1px 5px', borderRadius: '4px', fontSize: '10px', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                      {row.id_kategori_hpp}
                                      {row.is_auto_hpp && <span style={{ fontSize: '8.5px', color: '#7c3aed', fontWeight: '800' }}>[Auto]</span>}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#94a3b8' }}>-</span>
                                  )}
                                </td>
                                <td style={{ padding: '5px 8px', textAlign: 'center' }}>
                                  {row.estimasi_kain ? (
                                    <span style={{ backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '1px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: '700' }}>
                                      {(() => {
                                        const numEst = parseFloat(String(row.estimasi_kain).replace(/[^0-9.]/g, ''));
                                        const val = !isNaN(numEst) ? Math.round(numEst) : row.estimasi_kain;
                                        return String(val).includes('cm') ? val : `${val} cm`;
                                      })()}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#94a3b8' }}>-</span>
                                  )}
                                </td>
                                <td style={{ padding: '5px 8px', textAlign: 'center', color: '#64748b' }}>{row.tipe_set}</td>
                                <td style={{ padding: '5px 8px', textAlign: 'center' }}>
                                  <span style={{
                                    padding: '1px 6px',
                                    borderRadius: '4px',
                                    fontSize: '10px',
                                    fontWeight: '700',
                                    backgroundColor: row.status_order === 'PO' ? '#fef3c7' : '#e0f2fe',
                                    color: row.status_order === 'PO' ? '#b45309' : '#0369a1'
                                  }}>
                                    {row.status_order}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* RESULT SCREEN */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {/* Summary Metric Cards */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                    <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f0fdf4', border: '1.5px solid #86efac', textAlign: 'center' }}>
                      <div style={{ fontSize: '20px', fontWeight: '900', color: '#16a34a' }}>
                        +{importResult.summary?.inserted || 0}
                      </div>
                      <div style={{ fontSize: '11px', fontWeight: '700', color: '#15803d', marginTop: '2px' }}>
                        Baru Ditambahkan
                      </div>
                      <div style={{ fontSize: '10px', color: '#4ade80' }}>Action: INSERT</div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#eff6ff', border: '1.5px solid #93c5fd', textAlign: 'center' }}>
                      <div style={{ fontSize: '20px', fontWeight: '900', color: '#0284c7' }}>
                        ~{importResult.summary?.updated || 0}
                      </div>
                      <div style={{ fontSize: '11px', fontWeight: '700', color: '#0369a1', marginTop: '2px' }}>
                        Berhasil Diupdate
                      </div>
                      <div style={{ fontSize: '10px', color: '#60a5fa' }}>Action: UPDATE</div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1.5px solid #cbd5e1', textAlign: 'center' }}>
                      <div style={{ fontSize: '20px', fontWeight: '900', color: '#475569' }}>
                        ={importResult.summary?.skipped || 0}
                      </div>
                      <div style={{ fontSize: '11px', fontWeight: '700', color: '#334155', marginTop: '2px' }}>
                        Dilewati (Sama)
                      </div>
                      <div style={{ fontSize: '10px', color: '#94a3b8' }}>Action: SKIP</div>
                    </div>

                    <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#fef2f2', border: '1.5px solid #fca5a5', textAlign: 'center' }}>
                      <div style={{ fontSize: '20px', fontWeight: '900', color: '#dc2626' }}>
                        !{importResult.summary?.failed || 0}
                      </div>
                      <div style={{ fontSize: '11px', fontWeight: '700', color: '#b91c1c', marginTop: '2px' }}>
                        Gagal / Error
                      </div>
                      <div style={{ fontSize: '10px', color: '#f87171' }}>Action: FAIL</div>
                    </div>
                  </div>

                  {(importResult.summary?.kain_auto_terdeteksi > 0 || importResult.summary?.hpp_auto_terdeteksi > 0 || importResult.summary?.kategori_baru > 0) && (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      backgroundColor: '#f5f3ff',
                      border: '1px solid #ddd6fe',
                      fontSize: '12px',
                      color: '#6d28d9'
                    }}>
                      <Sparkles size={15} style={{ flexShrink: 0 }} />
                      <div>
                        <strong>Deteksi Otomatis Cerdas:</strong> Terdeteksi <strong>+{importResult.summary?.kain_auto_terdeteksi || 0}</strong> SKU Kain, <strong>+{importResult.summary?.hpp_auto_terdeteksi || 0}</strong> Kategori HPP, dan <strong>+{importResult.summary?.kategori_baru || 0}</strong> Kategori Baru ditambahkan otomatis.
                      </div>
                    </div>
                  )}

                  {/* Filter Tabs for Results */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', borderBottom: '1px solid #e2e8f0', paddingBottom: '8px' }}>
                    {[
                      { key: 'ALL', label: `Semua (${(importResult.details || []).length})` },
                      { key: 'INSERT', label: `Baru (+${importResult.summary?.inserted || 0})` },
                      { key: 'UPDATE', label: `Diupdate (~${importResult.summary?.updated || 0})` },
                      { key: 'SKIP', label: `Dilewati (=${importResult.summary?.skipped || 0})` },
                      { key: 'FAIL', label: `Gagal (!${importResult.summary?.failed || 0})` }
                    ].map(f => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setImportFilterAction(f.key)}
                        style={{
                          height: '26px',
                          padding: '0 10px',
                          borderRadius: '5px',
                          fontSize: '11px',
                          fontWeight: '700',
                          border: importFilterAction === f.key ? '1px solid #059669' : '1px solid #e2e8f0',
                          backgroundColor: importFilterAction === f.key ? '#059669' : '#ffffff',
                          color: importFilterAction === f.key ? '#ffffff' : '#475569',
                          cursor: 'pointer'
                        }}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {/* Details Breakdown Table */}
                  <div style={{
                    maxHeight: '280px',
                    overflowY: 'auto',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    backgroundColor: '#ffffff'
                  }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#f1f5f9', color: '#334155', borderBottom: '1px solid #cbd5e1', position: 'sticky', top: 0 }}>
                          <th style={{ padding: '6px 8px', textAlign: 'center', width: '45px' }}>Baris</th>
                          <th style={{ padding: '6px 8px', textAlign: 'left', width: '150px' }}>Kode SKU</th>
                          <th style={{ padding: '6px 8px', textAlign: 'left', width: '220px' }}>Nama Produk</th>
                          <th style={{ padding: '6px 8px', textAlign: 'center', width: '80px' }}>Aksi</th>
                          <th style={{ padding: '6px 8px', textAlign: 'left' }}>Rincian Perubahan / Keterangan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(importResult.details || [])
                          .filter(d => importFilterAction === 'ALL' || d.action === importFilterAction)
                          .map((d, i) => {
                            const isInsert = d.action === 'INSERT';
                            const isUpdate = d.action === 'UPDATE';
                            const isSkip = d.action === 'SKIP';
                            const isFail = d.action === 'FAIL';

                            return (
                              <tr key={i} style={{ borderBottom: '1px solid #e2e8f0', backgroundColor: isFail ? '#fef2f2' : 'transparent' }}>
                                <td style={{ padding: '6px 8px', textAlign: 'center', color: '#94a3b8' }}>#{d.row}</td>
                                <td style={{ padding: '6px 8px', fontWeight: '800', color: '#0f172a', fontFamily: 'monospace' }}>{d.sku}</td>
                                <td style={{ padding: '6px 8px', color: '#334155' }}>{d.nama_produk || '-'}</td>
                                <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                                  <span style={{
                                    display: 'inline-block',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontSize: '10px',
                                    fontWeight: '800',
                                    backgroundColor: isInsert ? '#dcfce7' : (isUpdate ? '#e0f2fe' : (isSkip ? '#f1f5f9' : '#fee2e2')),
                                    color: isInsert ? '#15803d' : (isUpdate ? '#0369a1' : (isSkip ? '#475569' : '#b91c1c'))
                                  }}>
                                    {d.action}
                                  </span>
                                </td>
                                <td style={{ padding: '6px 8px', color: '#334155' }}>
                                  {isUpdate && Array.isArray(d.changes) ? (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                      {d.changes.map((ch, idx) => (
                                        <span key={idx} style={{
                                          padding: '1px 6px',
                                          borderRadius: '3px',
                                          backgroundColor: '#eff6ff',
                                          border: '1px solid #bfdbfe',
                                          color: '#1e40af',
                                          fontSize: '10px',
                                          fontFamily: 'monospace'
                                        }}>
                                          {ch}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span style={{ color: isFail ? '#b91c1c' : (isSkip ? '#64748b' : '#15803d'), fontSize: '10.5px' }}>
                                      {d.reason || '-'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '12px 20px',
              backgroundColor: '#f8fafc',
              borderTop: '1px solid #cbd5e1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '10px',
              flexShrink: 0
            }}>
              {!importResult ? (
                <>
                  <button
                    type="button"
                    onClick={() => setIsImportModalOpen(false)}
                    style={{
                      height: '32px',
                      padding: '0 14px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      color: '#475569',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={(importRows.length === 0 && importKainRows.length === 0 && importHppRows.length === 0 && importKategoriRows.length === 0) || isSubmittingImport}
                    onClick={handleExecuteImport}
                    style={{
                      height: '32px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '0 16px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: ((importRows.length === 0 && importKainRows.length === 0 && importHppRows.length === 0 && importKategoriRows.length === 0) || isSubmittingImport) ? '#94a3b8' : '#059669',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: '800',
                      cursor: ((importRows.length === 0 && importKainRows.length === 0 && importHppRows.length === 0 && importKategoriRows.length === 0) || isSubmittingImport) ? 'not-allowed' : 'pointer',
                      boxShadow: '0 2px 4px rgba(5, 150, 105, 0.25)'
                    }}
                  >
                    {isSubmittingImport ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Upload size={14} />
                    )}
                    <span>
                      {isSubmittingImport 
                        ? 'Memproses Smart Upsert...' 
                        : `Mulai Import & Smart Update (${importRows.length} Baris)`}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setImportResult(null);
                      setImportRows([]);
                      setImportFileName('');
                    }}
                    style={{
                      height: '32px',
                      padding: '0 14px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      color: '#475569',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                  >
                    Import File Lain
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsImportModalOpen(false);
                      loadMasterProduk(1, entriesPerPage);
                    }}
                    style={{
                      height: '32px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '0 18px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: '#0284c7',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: '800',
                      cursor: 'pointer',
                      boxShadow: '0 2px 4px rgba(2, 132, 199, 0.25)'
                    }}
                  >
                    <CheckCircle2 size={14} />
                    <span>Selesai & Muat Ulang Produk</span>
                  </button>
                </>
              )}
            </div>

          </div>
        </div>
      )}

      {/* FULL SCREEN BATCH PROCESSING OVERLAY / POPUP */}
      {isBatchProcessing && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.72)',
          backdropFilter: 'blur(5px)',
          zIndex: 4000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '14px',
            border: '1.5px solid #e0f2fe',
            padding: '28px 36px',
            maxWidth: '460px',
            width: '100%',
            textAlign: 'center',
            boxShadow: '0 20px 40px -10px rgba(0, 0, 0, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '14px'
          }}>
            {/* Pulsing Spinner Icon */}
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #0284c7 0%, #7c3aed 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              boxShadow: '0 8px 24px rgba(2, 132, 199, 0.35)'
            }}>
              <Loader2 size={32} className="animate-spin" />
            </div>

            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '900', color: '#0f172a', letterSpacing: '-0.02em' }}>
                Sedang Memproses Data
              </h3>
              <p style={{ margin: '6px 0 0 0', fontSize: '12.5px', color: '#475569', lineHeight: 1.4, fontWeight: '600' }}>
                {processMessage}
              </p>
            </div>

            {/* Progress Bar Visual */}
            <div style={{ width: '100%', height: '6px', backgroundColor: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
              <div style={{
                width: '70%',
                height: '100%',
                background: 'linear-gradient(90deg, #0284c7 0%, #7c3aed 100%)',
                borderRadius: '3px'
              }} />
            </div>

            <span style={{ fontSize: '10.5px', color: '#94a3b8', fontStyle: 'italic' }}>
              Harap jangan menutup browser selama proses sinkronisasi berlangsung...
            </span>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL FULL-SCREEN: RINCIAN VARIAN SKU INDUK (SHOPEE STYLE)
          ======================================================== */}
      {activeGroupModal && (() => {
        const allVariants = activeGroupModal.variants || [];
        const uniqueSizes = Array.from(new Set(allVariants.map(v => v.size_label).filter(Boolean)));
        const q = modalGroupSearch.trim().toLowerCase();
        const filteredVariants = allVariants.filter(v => {
          if (modalGroupSizeFilter !== 'Semua' && v.size_label !== modalGroupSizeFilter) {
            return false;
          }
          if (q) {
            const hay = `${v.sku || ''} ${v.nama_produk || ''} ${v.varian || ''} ${v.size_label || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const visibleIds = filteredVariants.map(v => v.id);
        const allVisibleChecked = visibleIds.length > 0 && visibleIds.every(id => selectedIds.includes(id));
        const selectedInGroupIds = allVariants.map(v => v.id).filter(id => selectedIds.includes(id));

        const hppMin = Number(activeGroupModal.min_harga_modal || 0);
        const hppMax = Number(activeGroupModal.max_harga_modal || 0);
        const jualMin = Number(activeGroupModal.min_harga_jual || 0);
        const jualMax = Number(activeGroupModal.max_harga_jual || 0);

        return (
          <div style={{
            position: 'fixed',
            inset: 0,
            width: '100vw',
            height: '100vh',
            maxHeight: '100vh',
            backgroundColor: '#f1f5f9',
            zIndex: 1800,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}>
            {/* Modal Full-Screen Header */}
            <div style={{
              height: '48px',
              padding: '0 18px',
              background: 'linear-gradient(135deg, #090d16 0%, #0f172a 50%, #1e293b 100%)',
              borderBottom: '1px solid #334155',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              color: '#ffffff',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                {activeGroupModal.foto_produk ? (
                  <img
                    src={activeGroupModal.foto_produk}
                    alt={activeGroupModal.nama_produk}
                    style={{ width: '32px', height: '32px', objectFit: 'cover', borderRadius: '6px', border: '1px solid #475569', flexShrink: 0 }}
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                ) : (
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(99, 102, 241, 0.2)',
                    border: '1px solid rgba(129, 140, 248, 0.4)',
                    color: '#a5b4fc',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <Layers size={16} />
                  </div>
                )}

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 style={{
                      margin: 0,
                      fontSize: '13.5px',
                      fontWeight: '800',
                      color: '#ffffff',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      maxWidth: '520px'
                    }}>
                      {activeGroupModal.nama_produk}
                    </h3>
                    <span style={{
                      padding: '1px 7px',
                      borderRadius: '4px',
                      fontSize: '10.5px',
                      fontWeight: '800',
                      fontFamily: 'monospace',
                      backgroundColor: 'rgba(99, 102, 241, 0.25)',
                      color: '#c7d2fe',
                      border: '1px solid rgba(129, 140, 248, 0.45)',
                      flexShrink: 0
                    }}>
                      SKU Induk: {activeGroupModal.sku_induk}
                    </span>
                    <span style={{
                      padding: '1px 7px',
                      borderRadius: '4px',
                      fontSize: '10.5px',
                      fontWeight: '800',
                      backgroundColor: 'rgba(16, 185, 129, 0.2)',
                      color: '#6ee7b7',
                      border: '1px solid rgba(16, 185, 129, 0.4)',
                      flexShrink: 0
                    }}>
                      {activeGroupModal.total_varian} Varian SKU
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => handleOpenAdd(activeGroupModal)}
                  style={{
                    height: '28px',
                    padding: '0 12px',
                    borderRadius: '5px',
                    border: 'none',
                    backgroundColor: '#0284c7',
                    color: '#ffffff',
                    fontSize: '11.5px',
                    fontWeight: '800',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer'
                  }}
                >
                  <Plus size={13} />
                  <span>Tambah Varian</span>
                </button>

                <button
                  type="button"
                  onClick={closeGroupModal}
                  title="Tutup Modal (Esc)"
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '5px',
                    background: 'rgba(255, 255, 255, 0.1)',
                    border: '1px solid rgba(255, 255, 255, 0.18)',
                    color: '#e2e8f0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.25)';
                    e.currentTarget.style.color = '#fca5a5';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
                    e.currentTarget.style.color = '#e2e8f0';
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Summary KPI + Search & Filter Ukuran Bar */}
            <div style={{
              backgroundColor: '#ffffff',
              borderBottom: '1px solid #cbd5e1',
              padding: '10px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              flexShrink: 0
            }}>
              {/* Summary Strip */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#eef2ff', border: '1px solid #c7d2fe', fontSize: '11.5px', fontWeight: '700', color: '#3730a3' }}>
                    Total Varian: <strong>{allVariants.length} SKU</strong>
                  </div>
                  <div style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', fontSize: '11.5px', fontWeight: '700', color: '#065f46' }}>
                    Total Stok: <strong>{activeGroupModal.total_stok} {activeGroupModal.satuan || 'PCS'}</strong>
                    {(activeGroupModal.stok_habis_count > 0 || activeGroupModal.stok_menipis_count > 0) && (
                      <span style={{ marginLeft: '6px', color: '#dc2626', fontSize: '10.5px' }}>
                        ({activeGroupModal.stok_habis_count > 0 ? `${activeGroupModal.stok_habis_count} habis` : ''}{activeGroupModal.stok_habis_count > 0 && activeGroupModal.stok_menipis_count > 0 ? ', ' : ''}{activeGroupModal.stok_menipis_count > 0 ? `${activeGroupModal.stok_menipis_count} menipis` : ''})
                      </span>
                    )}
                  </div>
                  <div style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', fontSize: '11.5px', fontWeight: '700', color: '#334155' }}>
                    Rentang HPP: <strong>{hppMin === hppMax ? formatRupiah(hppMin) : `${formatRupiah(hppMin)} – ${formatRupiah(hppMax)}`}</strong>
                  </div>
                  <div style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: '11.5px', fontWeight: '700', color: '#15803d' }}>
                    Harga Jual: <strong>{jualMin === jualMax ? formatRupiah(jualMin) : `${formatRupiah(jualMin)} – ${formatRupiah(jualMax)}`}</strong>
                  </div>
                </div>

                {activeGroupModal.toko_terhubung && activeGroupModal.toko_terhubung.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleOpenIntegrasi({
                      id: activeGroupModal.sku_induk,
                      sku: activeGroupModal.sku_induk,
                      nama_produk: activeGroupModal.nama_produk,
                      toko_terhubung: activeGroupModal.toko_terhubung
                    })}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: '#059669',
                      color: '#ffffff',
                      fontSize: '11.5px',
                      fontWeight: '800',
                      cursor: 'pointer'
                    }}
                  >
                    <Store size={13} />
                    <span>{activeGroupModal.toko_terhubung.length} Toko Marketplace Terhubung</span>
                  </button>
                )}
              </div>

              {/* Search & Size Pill Filters */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', minWidth: '240px', flex: '0 1 320px' }}>
                  <Search size={13} color="#94a3b8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={modalGroupSearch}
                    onChange={(e) => setModalGroupSearch(e.target.value)}
                    placeholder="Cari kode SKU, ukuran, atau nama varian..."
                    style={{
                      width: '100%',
                      padding: '5px 10px 5px 28px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '11.5px',
                      backgroundColor: '#f8fafc',
                      outline: 'none'
                    }}
                  />
                </div>

                {uniqueSizes.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', flex: 1 }}>
                    <span style={{ fontSize: '11px', fontWeight: '700', color: '#64748b', marginRight: '2px' }}>Ukuran:</span>
                    <button
                      type="button"
                      onClick={() => setModalGroupSizeFilter('Semua')}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '5px',
                        fontSize: '11px',
                        fontWeight: '700',
                        border: modalGroupSizeFilter === 'Semua' ? '1px solid #4f46e5' : '1px solid #cbd5e1',
                        backgroundColor: modalGroupSizeFilter === 'Semua' ? '#4f46e5' : '#ffffff',
                        color: modalGroupSizeFilter === 'Semua' ? '#ffffff' : '#334155',
                        cursor: 'pointer'
                      }}
                    >
                      Semua ({allVariants.length})
                    </button>
                    {uniqueSizes.map(sz => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setModalGroupSizeFilter(sz)}
                        style={{
                          padding: '3px 9px',
                          borderRadius: '5px',
                          fontSize: '11px',
                          fontWeight: '800',
                          fontFamily: 'monospace',
                          border: modalGroupSizeFilter === sz ? '1px solid #4f46e5' : '1px solid #cbd5e1',
                          backgroundColor: modalGroupSizeFilter === sz ? '#4f46e5' : '#ffffff',
                          color: modalGroupSizeFilter === sz ? '#ffffff' : '#334155',
                          cursor: 'pointer'
                        }}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Local Batch Action Bar inside Modal */}
              {selectedInGroupIds.length > 0 && (
                <div style={{
                  backgroundColor: '#eff6ff',
                  border: '1px solid #93c5fd',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: '800', color: '#1e40af' }}>
                    <CheckSquare size={14} color="#0284c7" />
                    <span>{selectedInGroupIds.length} varian SKU dipilih</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={isBatchProcessing}
                      onClick={() => handleBatchSetStatusOrder('PO')}
                      style={{
                        height: '26px',
                        padding: '0 10px',
                        borderRadius: '5px',
                        border: 'none',
                        backgroundColor: '#ea580c',
                        color: '#ffffff',
                        fontSize: '11px',
                        fontWeight: '700',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      <Clock size={12} />
                      <span>Ubah ke PO</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBatchProcessing}
                      onClick={() => handleBatchSetStatusOrder('Ready Stok')}
                      style={{
                        height: '26px',
                        padding: '0 10px',
                        borderRadius: '5px',
                        border: 'none',
                        backgroundColor: '#10b981',
                        color: '#ffffff',
                        fontSize: '11px',
                        fontWeight: '700',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      <CheckCircle size={12} />
                      <span>Ubah ke Ready Stok</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(prev => prev.filter(id => !selectedInGroupIds.includes(id)))}
                      style={{
                        height: '26px',
                        padding: '0 10px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                        color: '#64748b',
                        fontSize: '11px',
                        fontWeight: '700',
                        cursor: 'pointer'
                      }}
                    >
                      Batal Pilih
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Scrollable Variant Table Body */}
            <div style={{ flex: 1, overflow: 'auto', padding: '12px 18px' }}>
              <div style={{
                backgroundColor: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                overflow: 'hidden',
                boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)'
              }}>
                <div style={{ overflowX: 'auto' }}>
                  <table className="table-bordered-hover" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px', border: '1px solid #cbd5e1' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#f8fafc', color: '#475569', fontSize: '11px', fontWeight: '800', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: '36px', border: '1px solid #cbd5e1' }}>
                          <input
                            type="checkbox"
                            checked={allVisibleChecked}
                            onChange={() => {
                              if (visibleIds.length === 0) return;
                              if (allVisibleChecked) {
                                setSelectedIds(prev => prev.filter(id => !visibleIds.includes(id)));
                              } else {
                                setSelectedIds(prev => Array.from(new Set([...prev, ...visibleIds])));
                              }
                            }}
                            style={{ cursor: 'pointer' }}
                            title="Pilih semua varian tampil"
                          />
                        </th>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: '65px', border: '1px solid #cbd5e1' }}>UKURAN</th>
                        <th style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>NAMA PRODUK & SKU</th>
                        <th style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>KATEGORI & VARIAN</th>
                        <th style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>ESTIMASI KAIN (CM & HARGA)</th>
                        <th style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #cbd5e1' }}>STOK</th>
                        <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>HARGA HPP</th>
                        <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>HARGA JUAL</th>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: '130px', border: '1px solid #cbd5e1' }}>TOKO MARKETPLACE</th>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: '120px', border: '1px solid #cbd5e1' }}>AKSI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredVariants.length === 0 ? (
                        <tr>
                          <td colSpan="10" style={{ padding: '24px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>
                            Tidak ada varian yang cocok dengan filter di SKU Induk ini.
                          </td>
                        </tr>
                      ) : (
                        filteredVariants.map((variant) =>
                          renderProductRow(variant, { isChild: true, sizeLabel: variant.size_label })
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer Bar Fullscreen */}
            <div style={{
              height: '44px',
              padding: '0 18px',
              backgroundColor: '#ffffff',
              borderTop: '1px solid #cbd5e1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexShrink: 0,
              fontSize: '11.5px',
              color: '#475569'
            }}>
              <div>
                Menampilkan <strong>{filteredVariants.length}</strong> dari <strong>{allVariants.length}</strong> varian SKU di induk <strong style={{ fontFamily: 'monospace', color: '#4338ca' }}>{activeGroupModal.sku_induk}</strong>
              </div>
              <button
                type="button"
                onClick={closeGroupModal}
                style={{
                  height: '28px',
                  padding: '0 16px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#f8fafc',
                  color: '#334155',
                  fontSize: '12px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Tutup
              </button>
            </div>
          </div>
        );
      })()}

      {/* Modal Detail & Edit HPP Produk */}
      {hppModalData && (
        <ModalDetailHPP
          isOpen={Boolean(hppModalData)}
          onClose={() => setHppModalData(null)}
          produkId={hppModalData.produkId}
          sku={hppModalData.sku}
          namaProduk={hppModalData.namaProduk}
          currentHpp={hppModalData.currentHpp}
          currentPanjangKain={hppModalData.currentPanjangKain}
          currentKainNama={hppModalData.currentKainNama}
          currentHargaKainCm={hppModalData.currentHargaKainCm}
          onSave={({ hpp }) => {
            setProdukList((prev) =>
              prev.map((p) => {
                if (p.id === hppModalData.produkId || p.sku === hppModalData.sku) {
                  return { ...p, harga_beli: Number(hpp || 0) };
                }
                return p;
              })
            );
            setHppModalData(null);
            loadMasterProduk(currentPage, entriesPerPage);
          }}
        />
      )}

    </div>
  );
}
