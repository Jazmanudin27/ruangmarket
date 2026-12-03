import React, { useState, useEffect, useCallback } from 'react';
import {
  Wallet,
  Hourglass,
  PiggyBank,
  ShoppingBag,
  Store,
  RefreshCw,
  List,
  Clock,
  ChevronRight,
  ChevronLeft,
  Search,
  Download,
  X,
  ArrowDownLeft,
  ArrowUpRight
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { toastSuccess, toastError } from '../../utils/alert.util';
import { getActiveCompany } from '../../utils/tenant.util';

function formatRupiah(val) {
  return 'Rp ' + Number(val || 0).toLocaleString('id-ID');
}

function formatDateTimeId(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function SaldoMarketplaceDesktopView() {
  const [activeCompany, setActiveCompany] = useState(getActiveCompany);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [refreshingStoreId, setRefreshingStoreId] = useState(null);

  const [summary, setSummary] = useState({
    total_saldo_siap_ditarik: 0,
    total_saldo_tertahan: 0,
    total_pesanan_tertahan: 0,
    estimasi_total_dana: 0,
    total_stores: 0
  });
  const [stores, setStores] = useState([]);

  // Modal 1: Rincian Saldo Tertahan (Escrow Orders)
  const [escrowModalStore, setEscrowModalStore] = useState(null);
  const [escrowSearch, setEscrowSearch] = useState('');

  // Modal 2: Mutasi Dompet per Toko
  const [mutasiModalStore, setMutasiModalStore] = useState(null);
  const [mutasiLoading, setMutasiLoading] = useState(false);
  const [mutasiSummary, setMutasiSummary] = useState({ total_masuk: 0, total_keluar: 0 });
  const [mutasiTransactions, setMutasiTransactions] = useState([]);
  const [mutasiPagination, setMutasiPagination] = useState({ page: 1, limit: 30, total_items: 0, total_pages: 1 });
  const [mutasiSearch, setMutasiSearch] = useState('');
  const [mutasiStartDate, setMutasiStartDate] = useState('');
  const [mutasiEndDate, setMutasiEndDate] = useState('');

  useEffect(() => {
    const handleCompanyChange = () => setActiveCompany(getActiveCompany());
    window.addEventListener('company_changed', handleCompanyChange);
    return () => window.removeEventListener('company_changed', handleCompanyChange);
  }, []);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/marketplace/wallet/overview');
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || `HTTP ${res.status}`);
      }
      setSummary(json.data?.summary || {
        total_saldo_siap_ditarik: 0,
        total_saldo_tertahan: 0,
        total_pesanan_tertahan: 0,
        estimasi_total_dana: 0,
        total_stores: 0
      });
      setStores(Array.isArray(json.data?.stores) ? json.data.stores : []);
    } catch (err) {
      console.error('[Saldo Overview Error]:', err);
      toastError('Gagal memuat Saldo Marketplace: ' + err.message);
    } finally {
      setIsLoading(false);
    }
  }, [activeCompany?.code]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleRefreshRealtime = async (storeId = null) => {
    if (storeId) {
      setRefreshingStoreId(storeId);
    } else {
      setIsRefreshingAll(true);
    }
    try {
      const res = await fetch('/api/marketplace/wallet/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(storeId ? { store_id: storeId } : {})
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal sinkronisasi saldo');
      }
      await loadOverview();
      toastSuccess(
        storeId
          ? `Saldo toko berhasil disinkronkan (${json.transactions_saved || 0} mutasi)`
          : `Sinkronisasi selesai: ${json.synced_stores || 0} toko diperbarui (${json.transactions_saved || 0} mutasi)`
      );
    } catch (err) {
      toastError('Gagal refresh saldo real-time: ' + err.message);
    } finally {
      setIsRefreshingAll(false);
      setRefreshingStoreId(null);
    }
  };

  const loadMutasiToko = useCallback(async (store, page = 1, searchVal = mutasiSearch, startVal = mutasiStartDate, endVal = mutasiEndDate) => {
    if (!store) return;
    setMutasiLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '30',
        store_id: String(store.shop_id || store.id || 'all'),
        store_name: String(store.store_name || ''),
        channel: String(store.channel || 'all'),
        search: searchVal,
        start_date: startVal,
        end_date: endVal
      });
      const res = await fetch(`/api/marketplace/wallet?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || `HTTP ${res.status}`);
      }
      setMutasiSummary({
        total_masuk: Number(json.data?.summary?.total_masuk || 0),
        total_keluar: Number(json.data?.summary?.total_keluar || 0)
      });
      setMutasiTransactions(Array.isArray(json.data?.transactions) ? json.data.transactions : []);
      setMutasiPagination(json.data?.pagination || { page: 1, limit: 30, total_items: 0, total_pages: 1 });
    } catch (err) {
      toastError('Gagal memuat mutasi dompet: ' + err.message);
    } finally {
      setMutasiLoading(false);
    }
  }, [mutasiSearch, mutasiStartDate, mutasiEndDate]);

  const openEscrowModal = (store) => {
    setEscrowModalStore(store);
    setEscrowSearch('');
  };

  const openMutasiModal = (store) => {
    setMutasiModalStore(store);
    setMutasiSearch('');
    setMutasiStartDate('');
    setMutasiEndDate('');
    loadMutasiToko(store, 1, '', '', '');
  };

  const handleExportMutasiExcel = () => {
    if (!mutasiTransactions || mutasiTransactions.length === 0) {
      toastError('Tidak ada data mutasi untuk diekspor!');
      return;
    }
    const rows = mutasiTransactions.map((t, idx) => ({
      No: idx + 1,
      Tanggal: formatDateTimeId(t.transaction_date),
      Toko: t.store_name,
      Channel: (t.channel || '').toUpperCase(),
      Tipe: t.type || '—',
      Deskripsi: t.description || '—',
      Arah: t.direction === 'in' ? 'Masuk' : 'Keluar',
      Nominal: t.amount,
      Saldo_Akhir: t.current_balance !== null ? t.current_balance : '—',
      ID_Transaksi: t.transaction_id || '—'
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Mutasi Dompet');
    const safeName = String(mutasiModalStore?.store_name || 'Toko').replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `Mutasi_Dompet_${safeName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toastSuccess('Berhasil ekspor mutasi dompet!');
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (escrowModalStore) setEscrowModalStore(null);
        if (mutasiModalStore) setMutasiModalStore(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [escrowModalStore, mutasiModalStore]);

  return (
    <div style={{ width: '100%', maxWidth: '100%', padding: '14px 20px 28px 20px', boxSizing: 'border-box', backgroundColor: '#f8fafc', minHeight: 'calc(100vh - 54px)' }}>
      {/* 1. HEADER HALAMAN */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        marginBottom: '16px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Wallet size={21} color="#2563eb" />
            <h1 style={{ margin: 0, fontSize: '19px', fontWeight: '800', color: '#0f172a', letterSpacing: '-0.02em' }}>
              Saldo Marketplace
            </h1>
          </div>
          <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
            Monitor real-time saldo dompet &amp; saldo tertahan (escrow) toko online
          </p>
        </div>

        <button
          type="button"
          disabled={isRefreshingAll || isLoading}
          onClick={() => handleRefreshRealtime()}
          style={{
            height: '34px',
            padding: '0 14px',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: '#1e293b',
            color: '#ffffff',
            fontSize: '12px',
            fontWeight: '700',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            cursor: isRefreshingAll ? 'wait' : 'pointer',
            opacity: isRefreshingAll ? 0.8 : 1,
            boxShadow: '0 2px 5px rgba(15, 23, 42, 0.2)'
          }}
        >
          <RefreshCw size={13} className={isRefreshingAll ? 'animate-spin' : ''} />
          <span>{isRefreshingAll ? 'Menyinkronkan...' : 'Refresh Saldo Real-Time'}</span>
        </button>
      </div>

      {/* 2. TIGA KARTU KPI BERBINGKAI WARNA */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '16px',
        marginBottom: '18px'
      }}>
        {/* KPI Biru: Total Saldo Siap Ditarik */}
        <div style={{
          backgroundColor: '#ffffff',
          border: '2px solid #2563eb',
          borderRadius: '10px',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          boxShadow: '0 1px 4px rgba(37, 99, 235, 0.08)'
        }}>
          <div>
            <div style={{ fontSize: '10.5px', fontWeight: '800', color: '#2563eb', letterSpacing: '0.03em', textTransform: 'uppercase' }}>
              TOTAL SALDO SIAP DITARIK
            </div>
            <div style={{ fontSize: '23px', fontWeight: '900', color: '#2563eb', margin: '4px 0 3px 0', letterSpacing: '-0.02em' }}>
              {formatRupiah(summary.total_saldo_siap_ditarik)}
            </div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>
              Saldo dompet yang dapat ditarik dari seluruh toko
            </div>
          </div>
          <Wallet size={38} color="#e2e8f0" strokeWidth={1.5} style={{ flexShrink: 0 }} />
        </div>

        {/* KPI Kuning: Total Saldo Tertahan */}
        <div style={{
          backgroundColor: '#ffffff',
          border: '2px solid #eab308',
          borderRadius: '10px',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          boxShadow: '0 1px 4px rgba(234, 179, 8, 0.08)'
        }}>
          <div>
            <div style={{ fontSize: '10.5px', fontWeight: '800', color: '#d97706', letterSpacing: '0.03em', textTransform: 'uppercase' }}>
              TOTAL SALDO TERTAHAN
            </div>
            <div style={{ fontSize: '23px', fontWeight: '900', color: '#d97706', margin: '4px 0 3px 0', letterSpacing: '-0.02em' }}>
              {formatRupiah(summary.total_saldo_tertahan)}
            </div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>
              {summary.total_pesanan_tertahan || 0} pesanan aktif belum selesai
            </div>
          </div>
          <Hourglass size={38} color="#e2e8f0" strokeWidth={1.5} style={{ flexShrink: 0 }} />
        </div>

        {/* KPI Hijau: Estimasi Total Dana */}
        <div style={{
          backgroundColor: '#ffffff',
          border: '2px solid #16a34a',
          borderRadius: '10px',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          boxShadow: '0 1px 4px rgba(22, 163, 74, 0.08)'
        }}>
          <div>
            <div style={{ fontSize: '10.5px', fontWeight: '800', color: '#15803d', letterSpacing: '0.03em', textTransform: 'uppercase' }}>
              ESTIMASI TOTAL DANA
            </div>
            <div style={{ fontSize: '23px', fontWeight: '900', color: '#15803d', margin: '4px 0 3px 0', letterSpacing: '-0.02em' }}>
              {formatRupiah(summary.estimasi_total_dana)}
            </div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>
              Akumulasi Saldo Dompet + Saldo Tertahan
            </div>
          </div>
          <PiggyBank size={38} color="#e2e8f0" strokeWidth={1.5} style={{ flexShrink: 0 }} />
        </div>
      </div>

      {/* 3. GRID KARTU TOKO (3 KOLOM) */}
      {isLoading ? (
        <div style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          padding: '60px 20px',
          textAlign: 'center',
          color: '#64748b'
        }}>
          <RefreshCw size={28} color="#2563eb" className="animate-spin" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontSize: '13.5px', fontWeight: '700', color: '#0f172a' }}>
            Memuat Data Saldo Toko Marketplace...
          </div>
        </div>
      ) : stores.length === 0 ? (
        <div style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          padding: '50px 20px',
          textAlign: 'center',
          color: '#64748b'
        }}>
          <Store size={36} color="#cbd5e1" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontSize: '13.5px', fontWeight: '700', color: '#334155' }}>
            Belum ada toko marketplace terdaftar
          </div>
        </div>
      ) : (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
          gap: '16px'
        }}>
          {stores.map((st) => {
            const isShopee = st.channel.includes('shopee');
            const isTiktok = st.channel.includes('tiktok');
            const isStoreSyncing = refreshingStoreId && (refreshingStoreId === st.shop_id || refreshingStoreId === st.id);

            return (
              <div
                key={st.id || st.shop_id}
                style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  padding: '15px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)'
                }}
              >
                {/* Header Kartu Toko */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '9px',
                      backgroundColor: isShopee ? '#ee4d2d' : (isTiktok ? '#0f172a' : '#0284c7'),
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)'
                    }}>
                      {isShopee ? <ShoppingBag size={18} /> : <Store size={18} />}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        title={st.store_name}
                        style={{
                          fontSize: '13px',
                          fontWeight: '800',
                          color: '#0f172a',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      >
                        {st.store_name}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '2px' }}>
                        <span style={{
                          padding: '1px 6px',
                          borderRadius: '4px',
                          fontSize: '9.5px',
                          fontWeight: '800',
                          backgroundColor: '#f1f5f9',
                          color: '#475569',
                          border: '1px solid #e2e8f0',
                          textTransform: 'uppercase'
                        }}>
                          {isShopee ? 'SHOPEE' : (isTiktok ? 'TIKTOK' : st.channel)}
                        </span>
                        <span style={{ fontSize: '10.5px', color: '#94a3b8', fontFamily: 'monospace' }}>
                          #{st.shop_id}
                        </span>
                      </div>
                    </div>
                  </div>

                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '999px',
                    fontSize: '10.5px',
                    fontWeight: '700',
                    backgroundColor: st.is_connected ? '#ecfdf5' : '#fef2f2',
                    color: st.is_connected ? '#15803d' : '#b91c1c',
                    border: st.is_connected ? '1px solid #bbf7d0' : '1px solid #fecaca',
                    flexShrink: 0
                  }}>
                    <span style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: st.is_connected ? '#16a34a' : '#dc2626'
                    }} />
                    <span>{st.is_connected ? 'Terhubung' : 'Kadaluarsa'}</span>
                  </span>
                </div>

                {/* Inner Balance Box */}
                <div style={{
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '10px', fontWeight: '800', color: '#64748b', letterSpacing: '0.03em' }}>
                        SALDO DAPAT DITARIK
                      </span>
                      <span style={{
                        padding: '1px 7px',
                        borderRadius: '4px',
                        fontSize: '10px',
                        fontWeight: '700',
                        backgroundColor: '#dcfce7',
                        color: '#15803d'
                      }}>
                        Siap Tarik
                      </span>
                    </div>
                    <div style={{ fontSize: '21px', fontWeight: '900', color: '#0f172a', letterSpacing: '-0.02em' }}>
                      {formatRupiah(st.saldo_dapat_ditarik)}
                    </div>
                  </div>

                  <div style={{ height: '1px', backgroundColor: '#e2e8f0' }} />

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#475569', fontWeight: '600' }}>
                      <Hourglass size={12} color="#d97706" />
                      <span>Saldo Tertahan:</span>
                    </span>
                    <span style={{ fontWeight: '800', color: '#0f172a' }}>
                      {formatRupiah(st.saldo_tertahan)}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11.5px' }}>
                    <span style={{ color: '#64748b' }}>Pesanan berjalan:</span>
                    <button
                      type="button"
                      onClick={() => openEscrowModal(st)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '2px',
                        padding: '2px 8px',
                        borderRadius: '999px',
                        border: '1px solid #fde047',
                        backgroundColor: '#fef9c3',
                        color: '#854d0e',
                        fontSize: '10.5px',
                        fontWeight: '800',
                        cursor: 'pointer'
                      }}
                    >
                      <span>{st.pesanan_berjalan} Pesanan</span>
                      <ChevronRight size={11} />
                    </button>
                  </div>

                  <div style={{ height: '1px', backgroundColor: '#e2e8f0' }} />

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                    <span style={{ fontWeight: '700', color: '#334155' }}>Estimasi Total Dana:</span>
                    <span style={{ fontWeight: '900', color: '#2563eb', fontSize: '13px' }}>
                      {formatRupiah(st.estimasi_total_dana)}
                    </span>
                  </div>
                </div>

                {/* Tombol Bawah Kartu */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  <button
                    type="button"
                    onClick={() => openEscrowModal(st)}
                    style={{
                      width: '100%',
                      height: '32px',
                      borderRadius: '7px',
                      border: '1px solid #facc15',
                      backgroundColor: '#fef9c3',
                      color: '#854d0e',
                      fontSize: '11.5px',
                      fontWeight: '700',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      cursor: 'pointer'
                    }}
                  >
                    <List size={13} />
                    <span>Rincian Saldo Tertahan ({st.pesanan_berjalan})</span>
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => openMutasiModal(st)}
                      style={{
                        flex: 1,
                        height: '34px',
                        borderRadius: '7px',
                        border: 'none',
                        backgroundColor: '#0284c7',
                        color: '#ffffff',
                        fontSize: '12px',
                        fontWeight: '700',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        cursor: 'pointer'
                      }}
                    >
                      <Clock size={13} />
                      <span>Mutasi Dompet</span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(isStoreSyncing) || isRefreshingAll}
                      onClick={() => handleRefreshRealtime(st.shop_id || st.id)}
                      title={`Refresh saldo real-time toko ${st.store_name}`}
                      style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '7px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                        color: '#475569',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: isStoreSyncing ? 'wait' : 'pointer',
                        flexShrink: 0
                      }}
                    >
                      <RefreshCw size={13} className={isStoreSyncing ? 'animate-spin' : ''} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ============================================================
          MODAL 1: RINCIAN SALDO TERTAHAN (PESANAN BERJALAN / ESCROW)
          ============================================================ */}
      {escrowModalStore && (() => {
        const allOrders = escrowModalStore.escrow_orders || [];
        const q = escrowSearch.trim().toLowerCase();
        const filteredOrders = q
          ? allOrders.filter(o =>
              `${o.no_pesanan || ''} ${o.nama_pembeli || ''} ${o.status_pesanan || ''} ${o.kurir || ''} ${o.no_resi || ''}`
                .toLowerCase()
                .includes(q)
            )
          : allOrders;

        return (
          <div
            onClick={() => setEscrowModalStore(null)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(3px)',
              zIndex: 2500,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '18px',
              boxSizing: 'border-box'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: '#ffffff',
                borderRadius: '12px',
                width: '100%',
                maxWidth: '1040px',
                maxHeight: '90vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.3)',
                border: '1px solid #cbd5e1'
              }}
            >
              {/* Header */}
              <div style={{
                padding: '12px 18px',
                background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexShrink: 0
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Hourglass size={18} color="#facc15" />
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: '800' }}>
                      Rincian Saldo Tertahan — {escrowModalStore.store_name}
                    </div>
                    <div style={{ fontSize: '11px', color: '#cbd5e1' }}>
                      {(escrowModalStore.channel || '').toUpperCase()} #{escrowModalStore.shop_id} • {allOrders.length} pesanan aktif ({formatRupiah(escrowModalStore.saldo_tertahan)})
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEscrowModalStore(null)}
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '6px',
                    border: '1px solid rgba(255,255,255,0.2)',
                    backgroundColor: 'rgba(255,255,255,0.1)',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Filter Search */}
              <div style={{ padding: '10px 18px', backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '400px' }}>
                  <Search size={13} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={escrowSearch}
                    onChange={(e) => setEscrowSearch(e.target.value)}
                    placeholder="Cari no pesanan, pembeli, status, resi..."
                    style={{
                      width: '100%',
                      padding: '6px 10px 6px 30px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                      backgroundColor: '#ffffff',
                      outline: 'none'
                    }}
                  />
                </div>
                <div style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  backgroundColor: '#fef9c3',
                  border: '1px solid #fde047',
                  fontSize: '12px',
                  fontWeight: '800',
                  color: '#854d0e'
                }}>
                  Total Tertahan: {formatRupiah(escrowModalStore.saldo_tertahan)}
                </div>
              </div>

              {/* Table */}
              <div style={{ flex: 1, overflow: 'auto', padding: '12px 18px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', textAlign: 'left', border: '1px solid #cbd5e1' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#f8fafc', color: '#475569', fontSize: '10.5px', fontWeight: '800', textTransform: 'uppercase' }}>
                      <th style={{ padding: '7px 8px', textAlign: 'center', border: '1px solid #cbd5e1', width: '42px' }}>NO</th>
                      <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1' }}>NO. PESANAN</th>
                      <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1' }}>TANGGAL</th>
                      <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1' }}>PEMBELI</th>
                      <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1' }}>STATUS</th>
                      <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1' }}>KURIR / RESI</th>
                      <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>TOTAL</th>
                      <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>ESTIMASI CAIR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>
                          Tidak ada pesanan tertahan untuk toko ini.
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((ord, idx) => (
                        <tr key={ord.no_pesanan || idx}>
                          <td style={{ padding: '6px 8px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>{idx + 1}</td>
                          <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontWeight: '700', color: '#0284c7', border: '1px solid #cbd5e1' }}>{ord.no_pesanan}</td>
                          <td style={{ padding: '6px 8px', whiteSpace: 'nowrap', color: '#334155', border: '1px solid #cbd5e1' }}>{formatDateTimeId(ord.waktu_pesanan)}</td>
                          <td style={{ padding: '6px 8px', fontWeight: '600', color: '#0f172a', border: '1px solid #cbd5e1' }}>{ord.nama_pembeli}</td>
                          <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>
                            <span style={{ padding: '2px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: '700', backgroundColor: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
                              {ord.status_pesanan}
                            </span>
                          </td>
                          <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>
                            <div style={{ fontWeight: '700', fontSize: '11px', color: '#1e293b' }}>{ord.kurir}</div>
                            <div style={{ fontSize: '10px', fontFamily: 'monospace', color: '#64748b' }}>{ord.no_resi}</div>
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'right', color: '#475569', border: '1px solid #cbd5e1', whiteSpace: 'nowrap' }}>{formatRupiah(ord.total_harga)}</td>
                          <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: '800', color: '#d97706', border: '1px solid #cbd5e1', whiteSpace: 'nowrap' }}>{formatRupiah(ord.estimasi_cair)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Footer */}
              <div style={{ padding: '10px 18px', borderTop: '1px solid #e2e8f0', backgroundColor: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11.5px', color: '#64748b' }}>
                <span>Menampilkan <b>{filteredOrders.length}</b> dari <b>{allOrders.length}</b> pesanan berjalan</span>
                <button
                  type="button"
                  onClick={() => setEscrowModalStore(null)}
                  style={{ padding: '6px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#334155', fontWeight: '700', fontSize: '12px', cursor: 'pointer' }}
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ============================================================
          MODAL 2: MUTASI DOMPET PER TOKO
          ============================================================ */}
      {mutasiModalStore && (
        <div
          onClick={() => setMutasiModalStore(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(3px)',
            zIndex: 2500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '18px',
            boxSizing: 'border-box'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '1080px',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.3)',
              border: '1px solid #cbd5e1'
            }}
          >
            {/* Header */}
            <div style={{
              padding: '12px 18px',
              background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Clock size={18} />
                <div>
                  <div style={{ fontSize: '14px', fontWeight: '800' }}>
                    Mutasi Dompet — {mutasiModalStore.store_name}
                  </div>
                  <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.88)' }}>
                    {(mutasiModalStore.channel || '').toUpperCase()} #{mutasiModalStore.shop_id} • Saldo Dapat Ditarik: {formatRupiah(mutasiModalStore.saldo_dapat_ditarik)}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={handleExportMutasiExcel}
                  style={{
                    height: '28px',
                    padding: '0 10px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#16a34a',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: '700',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer'
                  }}
                >
                  <Download size={12} />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMutasiModalStore(null)}
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '6px',
                    border: '1px solid rgba(255,255,255,0.25)',
                    backgroundColor: 'rgba(255,255,255,0.15)',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Summary + Filters */}
            <div style={{ padding: '10px 18px', backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontSize: '11.5px', fontWeight: '700' }}>
                  Saldo Dompet: <b>{formatRupiah(mutasiModalStore.saldo_dapat_ditarik)}</b>
                </span>
                <span style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: '11.5px', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <ArrowDownLeft size={13} /> Masuk: <b>+{formatRupiah(mutasiSummary.total_masuk)}</b>
                </span>
                <span style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '11.5px', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <ArrowUpRight size={13} /> Keluar: <b>-{formatRupiah(mutasiSummary.total_keluar)}</b>
                </span>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadMutasiToko(mutasiModalStore, 1, mutasiSearch, mutasiStartDate, mutasiEndDate);
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
              >
                <div style={{ position: 'relative', flex: '1 1 220px' }}>
                  <Search size={13} color="#94a3b8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={mutasiSearch}
                    onChange={(e) => setMutasiSearch(e.target.value)}
                    placeholder="Cari deskripsi, no pesanan, ID transaksi..."
                    style={{ width: '100%', padding: '5px 8px 5px 28px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11.5px', boxSizing: 'border-box' }}
                  />
                </div>
                <input
                  type="date"
                  value={mutasiStartDate}
                  onChange={(e) => setMutasiStartDate(e.target.value)}
                  style={{ height: '28px', padding: '0 6px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11px' }}
                />
                <span style={{ fontSize: '11px', color: '#64748b' }}>s/d</span>
                <input
                  type="date"
                  value={mutasiEndDate}
                  onChange={(e) => setMutasiEndDate(e.target.value)}
                  style={{ height: '28px', padding: '0 6px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11px' }}
                />
                <button
                  type="submit"
                  style={{ height: '28px', padding: '0 12px', borderRadius: '5px', border: 'none', backgroundColor: '#0284c7', color: '#ffffff', fontSize: '11.5px', fontWeight: '700', cursor: 'pointer' }}
                >
                  Cari
                </button>
              </form>
            </div>

            {/* Table */}
            <div style={{ flex: 1, overflow: 'auto', padding: '12px 18px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', textAlign: 'left', border: '1px solid #cbd5e1' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', color: '#475569', fontSize: '10.5px', fontWeight: '800', textTransform: 'uppercase' }}>
                    <th style={{ padding: '7px 8px', textAlign: 'center', width: '40px', border: '1px solid #cbd5e1' }}>NO</th>
                    <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1', width: '140px' }}>TANGGAL &amp; WAKTU</th>
                    <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1', width: '120px' }}>TIPE MUTASI</th>
                    <th style={{ padding: '7px 8px', border: '1px solid #cbd5e1' }}>DESKRIPSI / ID TRANSAKSI</th>
                    <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #cbd5e1', width: '120px' }}>NOMINAL</th>
                    <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #cbd5e1', width: '125px' }}>SALDO AKHIR</th>
                  </tr>
                </thead>
                <tbody>
                  {mutasiLoading ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '32px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>
                        <RefreshCw size={20} className="animate-spin" style={{ margin: '0 auto 6px' }} />
                        <div>Memuat mutasi dompet...</div>
                      </td>
                    </tr>
                  ) : mutasiTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '32px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>
                        Belum ada riwayat mutasi dompet untuk toko ini.
                      </td>
                    </tr>
                  ) : (
                    mutasiTransactions.map((tx, idx) => {
                      const isMasuk = tx.direction === 'in';
                      const rowNum = (mutasiPagination.page - 1) * mutasiPagination.limit + idx + 1;
                      return (
                        <tr key={tx.id || idx}>
                          <td style={{ padding: '6px 8px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>{rowNum}</td>
                          <td style={{ padding: '6px 8px', whiteSpace: 'nowrap', color: '#1e293b', fontWeight: '600', border: '1px solid #cbd5e1' }}>
                            {formatDateTimeId(tx.transaction_date)}
                          </td>
                          <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>
                            <span style={{
                              fontSize: '10px',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontWeight: '700',
                              backgroundColor: isMasuk ? '#ecfdf5' : '#fef2f2',
                              color: isMasuk ? '#047857' : '#b91c1c'
                            }}>
                              {tx.type || (isMasuk ? 'Pemasukan' : 'Pengeluaran')}
                            </span>
                          </td>
                          <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>
                            <div style={{ fontWeight: '600', color: '#0f172a' }}>{tx.description || '—'}</div>
                            {tx.transaction_id && (
                              <div style={{ fontSize: '9.5px', color: '#94a3b8', fontFamily: 'monospace' }}>
                                ID: {tx.transaction_id}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: '800', color: isMasuk ? '#16a34a' : '#dc2626', border: '1px solid #cbd5e1' }}>
                            {isMasuk ? '+' : '-'}{formatRupiah(tx.amount)}
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: '800', color: '#0f172a', border: '1px solid #cbd5e1' }}>
                            {tx.current_balance !== null ? formatRupiah(tx.current_balance) : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Pagination */}
            <div style={{
              padding: '8px 18px',
              backgroundColor: '#f8fafc',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11.5px',
              color: '#64748b',
              flexShrink: 0
            }}>
              <span>Menampilkan <b>{mutasiTransactions.length}</b> dari <b>{mutasiPagination.total_items}</b> mutasi</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  type="button"
                  disabled={mutasiPagination.page <= 1}
                  onClick={() => loadMutasiToko(mutasiModalStore, mutasiPagination.page - 1)}
                  style={{ height: '26px', padding: '0 8px', borderRadius: '5px', border: '1px solid #cbd5e1', backgroundColor: mutasiPagination.page <= 1 ? '#f1f5f9' : '#ffffff', cursor: mutasiPagination.page <= 1 ? 'not-allowed' : 'pointer' }}
                >
                  <ChevronLeft size={13} />
                </button>
                <span>Hal <b>{mutasiPagination.page}</b> / {mutasiPagination.total_pages}</span>
                <button
                  type="button"
                  disabled={mutasiPagination.page >= mutasiPagination.total_pages}
                  onClick={() => loadMutasiToko(mutasiModalStore, mutasiPagination.page + 1)}
                  style={{ height: '26px', padding: '0 8px', borderRadius: '5px', border: '1px solid #cbd5e1', backgroundColor: mutasiPagination.page >= mutasiPagination.total_pages ? '#f1f5f9' : '#ffffff', cursor: mutasiPagination.page >= mutasiPagination.total_pages ? 'not-allowed' : 'pointer' }}
                >
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setMutasiModalStore(null)}
                  style={{ marginLeft: '8px', height: '26px', padding: '0 14px', borderRadius: '5px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#334155', fontWeight: '700', cursor: 'pointer' }}
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
