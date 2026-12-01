import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  Search, RotateCcw, Package, ShieldCheck, Clock, CheckCircle2, 
  ChevronLeft, ChevronRight, X, AlertCircle, Check, HelpCircle, 
  CheckCircle, RefreshCw, Camera, CameraOff, SwitchCamera, QrCode
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { formatRupiah, getChannelBadge } from '../utils/formatters';
import { fetchReturMasuk, submitReturQc } from '../api/metricsApi';

// Synthesizer Audio Web (Zero asset dependency)
function playTone(type = 'success') {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, ctx.currentTime);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    }
  } catch (_) {}
}

const STATUS_STYLE = (s) => {
  const v = String(s || '').toUpperCase();
  if (v.includes('REQUESTED')) return { bg: '#fef3c7', color: '#b45309', label: 'Diajukan' };
  if (v.includes('PROCESSING') || v.includes('ACCEPTED') || v.includes('JUDGING')) return { bg: '#dbeafe', color: '#1d4ed8', label: 'Diproses' };
  if (v.includes('REFUNDED') || v.includes('COMPLETED') || v.includes('SUCCESS') || v.includes('CLOSED')) return { bg: '#dcfce7', color: '#15803d', label: 'Selesai' };
  if (v.includes('CANCEL') || v.includes('REJECT')) return { bg: '#fee2e2', color: '#b91c1c', label: 'Ditolak/Batal' };
  return { bg: '#f1f5f9', color: '#475569', label: v || '-' };
};

export default function ReturMasukPage() {
  const [stats, setStats] = useState({ total: 0, pendingQc: 0, alreadyQc: 0, requested: 0, completed: 0, totalRefund: 0 });
  const [data, setData] = useState([]);
  const [stores, setStores] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, lastPage: 1, total: 0 });
  const [isLoading, setIsLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [storeId, setStoreId] = useState('');
  const [status, setStatus] = useState('');
  const [qcTab, setQcTab] = useState(''); // '', '0', '1'
  const [page, setPage] = useState(1);

  // QC Modal State
  const [qcModalData, setQcModalData] = useState(null);
  const [qcItemsState, setQcItemsState] = useState({});
  const [qcNotes, setQcNotes] = useState('');
  const [isSubmittingQc, setIsSubmittingQc] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  // Camera Barcode Scanner State
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraFacing, setCameraFacing] = useState('environment');
  const qrCodeScannerRef = useRef(null);
  const lastScannedTextRef = useRef('');
  const lastScanTimestampRef = useRef(0);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    const res = await fetchReturMasuk({ search, storeId, status, isRestocked: qcTab, page });
    if (res?.success) {
      setStats(res.stats || {});
      setData(res.data || []);
      setStores(res.filters?.stores || []);
      setStatuses(res.filters?.statuses || []);
      setPagination(res.pagination || { page: 1, lastPage: 1, total: 0 });
    }
    setIsLoading(false);
  }, [search, storeId, status, qcTab, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); setSearch(searchInput.trim()); }, 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  const showToast = (text, type = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const stopCamera = async () => {
    if (qrCodeScannerRef.current) {
      try {
        await qrCodeScannerRef.current.stop();
        qrCodeScannerRef.current.clear();
      } catch (_) {}
      qrCodeScannerRef.current = null;
    }

    try {
      const videoElem = document.querySelector('#retur-camera-viewfinder video');
      if (videoElem && videoElem.srcObject) {
        const stream = videoElem.srcObject;
        if (typeof stream.getTracks === 'function') {
          stream.getTracks().forEach(track => {
            try { track.stop(); } catch (_) {}
          });
        }
        videoElem.srcObject = null;
      }
    } catch (_) {}

    setIsCameraActive(false);
    setCameraLoading(false);
  };

  const handleCameraScanSuccess = async (decodedText) => {
    const now = Date.now();
    const clean = decodedText ? decodedText.trim() : '';
    if (!clean) return;

    if (clean === lastScannedTextRef.current && now - lastScanTimestampRef.current < 1200) {
      return;
    }
    lastScannedTextRef.current = clean;
    lastScanTimestampRef.current = now;

    playTone('success');
    await stopCamera();

    setSearchInput(clean);
    setSearch(clean);
    setPage(1);

    // Auto-lookup retur package
    setIsLoading(true);
    try {
      const res = await fetchReturMasuk({ search: clean, storeId: '', status: '', isRestocked: '', page: 1 });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        setStats(res.stats || {});
        setData(res.data || []);
        setPagination(res.pagination || { page: 1, lastPage: 1, total: res.data.length });
        const matched = res.data[0];
        openQcModal(matched);
        showToast(`Paket retur ditemukan: ${matched.orderInvoice || matched.returnNumber || clean}!`);
      } else {
        showToast(`Barcode terbaca: ${clean}. Belum ada data retur yang cocok.`, 'error');
      }
    } catch (e) {
      showToast('Gagal memproses barcode: ' + e.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const startCamera = async () => {
    setIsCameraActive(true);
    setCameraLoading(true);

    try {
      if (qrCodeScannerRef.current) {
        try { await qrCodeScannerRef.current.stop(); } catch (_) {}
      }

      await new Promise(r => setTimeout(r, 200));

      const scanner = new Html5Qrcode('retur-camera-viewfinder');
      qrCodeScannerRef.current = scanner;

      const config = {
        fps: 15,
        qrbox: (viewfinderWidth, viewfinderHeight) => {
          const vw = Number(viewfinderWidth) || 300;
          const vh = Number(viewfinderHeight) || 240;
          const minEdge = Math.min(vw, vh);
          const boxSize = Math.max(Math.floor(minEdge * 0.75), 180);
          return {
            width: Math.max(Math.min(boxSize, vw - 20), 140),
            height: Math.max(Math.min(Math.floor(boxSize * 0.65), vh - 20), 110)
          };
        },
        aspectRatio: 1.0,
      };

      await scanner.start(
        { facingMode: cameraFacing },
        config,
        (decodedText) => handleCameraScanSuccess(decodedText),
        () => {}
      );
      setCameraLoading(false);
    } catch (err) {
      console.warn('Camera scanner error:', err);
      setCameraLoading(false);
      showToast('Kamera HP belum aktif: ' + (err.message || 'Izin kamera diperlukan.'), 'error');
    }
  };

  const switchCameraFacing = async () => {
    const nextFacing = cameraFacing === 'environment' ? 'user' : 'environment';
    setCameraFacing(nextFacing);
    await stopCamera();
    setTimeout(() => startCamera(), 250);
  };

  useEffect(() => {
    return () => {
      if (qrCodeScannerRef.current) {
        try { qrCodeScannerRef.current.stop(); } catch (_) {}
      }
    };
  }, []);

  const openQcModal = (retur) => {
    const initialItems = {};
    (retur.items || []).forEach((it, idx) => {
      const key = it.id || it.orderItemId || `item_${idx}`;
      initialItems[key] = {
        id: it.id,
        orderItemId: it.orderItemId,
        inspection_status: it.inspectionStatus === 'DEFECTIVE' ? 'DEFECTIVE' : 'GOOD',
        inspection_notes: it.inspectionNotes || '',
      };
    });
    setQcItemsState(initialItems);
    setQcNotes(retur.inspectionNotes || '');
    setQcModalData(retur);
  };

  const handleItemStatusChange = (itemKey, newStatus) => {
    setQcItemsState(prev => ({
      ...prev,
      [itemKey]: {
        ...(prev[itemKey] || {}),
        inspection_status: newStatus
      }
    }));
  };

  const handleItemNoteChange = (itemKey, note) => {
    setQcItemsState(prev => ({
      ...prev,
      [itemKey]: {
        ...(prev[itemKey] || {}),
        inspection_notes: note
      }
    }));
  };

  const handleSubmitQc = async () => {
    if (!qcModalData) return;
    setIsSubmittingQc(true);

    const itemsPayload = Object.values(qcItemsState).map(it => ({
      id: it.id,
      orderItemId: it.orderItemId,
      inspection_status: it.inspection_status || 'GOOD',
      inspection_notes: it.inspection_notes || '',
    }));

    const hasGood = itemsPayload.some(it => it.inspection_status === 'GOOD');
    const overallStatus = hasGood ? 'GOOD' : 'DEFECTIVE';

    const res = await submitReturQc(qcModalData.id, {
      items: itemsPayload,
      inspection_status: overallStatus,
      inspection_notes: qcNotes,
    });

    setIsSubmittingQc(false);
    if (res?.success) {
      showToast(res.message || 'Pemeriksaan QC berhasil disimpan.');
      setQcModalData(null);
      loadData();
    } else {
      showToast(res?.message || 'Gagal menyimpan QC.', 'error');
    }
  };

  const qcTabs = [
    { id: '', label: 'Semua', count: stats.total },
    { id: '0', label: 'Belum QC', count: stats.pendingQc },
    { id: '1', label: 'Sudah QC', count: stats.alreadyQc },
  ];

  const selectStyle = {
    flex: 1, minWidth: 0, padding: '8px 10px', fontSize: '12px', borderRadius: '10px',
    border: '1px solid #e2e8f0', background: '#fff', color: '#334155', outline: 'none'
  };

  return (
    <div className="mobile-body-content" style={{ paddingTop: '14px', paddingBottom: '90px' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed', top: '16px', left: '16px', right: '16px', zIndex: 99999,
          background: toastMessage.type === 'error' ? '#ef4444' : '#10b981',
          color: '#fff', padding: '12px 16px', borderRadius: '12px', fontSize: '12.5px',
          fontWeight: '600', boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          display: 'flex', alignItems: 'center', gap: '8px'
        }}>
          {toastMessage.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* KPI */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginBottom: '12px' }}>
        {[
          { label: 'Total Retur', value: stats.total, icon: RotateCcw, color: '#dc2626', bg: '#fef2f2' },
          { label: 'Pengajuan Baru', value: stats.requested, icon: Clock, color: '#d97706', bg: '#fffbeb' },
          { label: 'Belum QC Gudang', value: stats.pendingQc, icon: Package, color: '#7c3aed', bg: '#f5f3ff' },
          { label: 'Selesai / Closed', value: stats.completed, icon: CheckCircle2, color: '#16a34a', bg: '#f0fdf4' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: k.bg, color: k.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon size={17} />
              </div>
              <div>
                <div style={{ fontSize: '10.5px', color: '#64748b' }}>{k.label}</div>
                <div style={{ fontSize: '16px', fontWeight: '800', color: '#0f172a' }}>{k.value || 0}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Search Bar & Barcode Scanner Button */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '8px' }}>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '9px 12px' }}>
          <Search size={15} color="#94a3b8" />
          <input
            type="text"
            placeholder="Cari / Scan No. Resi, Retur, Invoice..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{ border: 'none', outline: 'none', background: 'transparent', width: '100%', fontSize: '12.5px' }}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => { setSearchInput(''); setSearch(''); }}
              style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: '#94a3b8' }}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={startCamera}
          style={{
            height: '40px',
            padding: '0 14px',
            borderRadius: '12px',
            border: 'none',
            background: 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            fontWeight: '800',
            cursor: 'pointer',
            boxShadow: '0 3px 10px rgba(220, 38, 38, 0.35)',
            flexShrink: 0
          }}
          title="Buka Kamera Scan Barcode Resi / Retur"
        >
          <Camera size={16} />
          <span>Scan</span>
        </button>
      </div>

      {/* Filter Toko & Status */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
        <select value={storeId} onChange={(e) => { setStoreId(e.target.value); setPage(1); }} style={selectStyle}>
          <option value="">Semua Toko</option>
          {stores.map(s => <option key={s.id} value={s.id}>{s.name} ({s.channel || 'MP'})</option>)}
        </select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} style={selectStyle}>
          <option value="">Semua Status</option>
          {statuses.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {/* QC Tabs */}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
        {qcTabs.map(t => {
          const active = qcTab === t.id;
          return (
            <button
              key={t.id || 'all'}
              onClick={() => { setQcTab(t.id); setPage(1); }}
              style={{
                padding: '6px 12px', borderRadius: '999px', fontSize: '11.5px', fontWeight: '700', cursor: 'pointer',
                border: active ? 'none' : '1px solid #e2e8f0',
                background: active ? '#dc2626' : '#fff',
                color: active ? '#fff' : '#475569'
              }}
            >
              {t.label} <span style={{ opacity: 0.85 }}>({t.count || 0})</span>
            </button>
          );
        })}
      </div>

      {/* List */}
      {isLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {[1, 2, 3].map(i => <div key={i} style={{ background: '#fff', borderRadius: '16px', border: '1px solid #e2e8f0', height: '120px' }} />)}
        </div>
      ) : data.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 20px', background: '#fff', borderRadius: '16px', border: '1px solid #e2e8f0', color: '#94a3b8', fontSize: '12.5px' }}>
          <RotateCcw size={32} style={{ margin: '0 auto 8px' }} />
          Tidak ada data retur.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {data.map(r => {
            const st = STATUS_STYLE(r.status);
            const badge = getChannelBadge(r.channelCode || r.channelName);
            const isGood = r.inspectionStatus === 'GOOD';

            return (
              <div key={r.id} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '12px 14px', boxShadow: '0 2px 6px rgba(0,0,0,0.03)' }}>
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '12.5px', fontWeight: '800', color: '#2563eb' }}>{r.returnSn}</div>
                    <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '1px' }}>
                      Invoice: <strong style={{ color: '#0f172a' }}>{r.invoiceNumber}</strong>
                    </div>
                  </div>
                  <span className={`store-pill ${badge.class}`}>{r.storeName}</span>
                </div>

                {/* Items */}
                <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {(r.items || []).slice(0, 3).map((it, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      {it.image ? (
                        <img src={it.image} alt="" style={{ width: '34px', height: '34px', borderRadius: '8px', objectFit: 'cover', border: '1px solid #f1f5f9' }} />
                      ) : (
                        <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Package size={15} color="#94a3b8" />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '11.5px', fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.name}</div>
                        <div style={{ fontSize: '10px', color: '#94a3b8' }}>{it.sku}{it.variant ? ` • ${it.variant}` : ''}</div>
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: '800', color: '#dc2626' }}>x{it.qty}</span>
                    </div>
                  ))}
                  {(r.items || []).length > 3 && (
                    <span style={{ fontSize: '10.5px', color: '#64748b' }}>+{r.items.length - 3} item lainnya</span>
                  )}
                </div>

                {/* Reason */}
                {r.reason && (
                  <div style={{ marginTop: '8px', fontSize: '11px', color: '#b91c1c', background: '#fef2f2', padding: '6px 9px', borderRadius: '8px' }}>
                    Alasan: {r.reason}
                  </div>
                )}

                {/* Footer Info */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #e2e8f0' }}>
                  <div>
                    <div style={{ fontSize: '10px', color: '#64748b' }}>Refund</div>
                    <div style={{ fontSize: '13px', fontWeight: '800', color: '#dc2626' }}>{formatRupiah(r.refundAmount)}</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                    <span style={{ fontSize: '10px', fontWeight: '700', background: st.bg, color: st.color, padding: '2px 8px', borderRadius: '999px' }}>
                      {st.label}
                    </span>
                    <span style={{
                      fontSize: '10px', fontWeight: '700', padding: '2px 8px', borderRadius: '999px',
                      display: 'inline-flex', alignItems: 'center', gap: '3px',
                      background: r.isRestocked ? (isGood ? '#ecfdf5' : '#fef2f2') : '#f5f3ff',
                      color: r.isRestocked ? (isGood ? '#059669' : '#dc2626') : '#7c3aed'
                    }}>
                      <ShieldCheck size={11} />
                      {r.isRestocked ? (isGood ? 'QC Layak Jual (Restock)' : 'QC Cacat / Rusak') : 'Belum QC'}
                    </span>
                  </div>
                </div>

                <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '6px', marginBottom: '8px' }}>
                  {r.dateFormatted} • Pembeli: {r.buyerName}
                </div>

                {/* Tombol Terima Barang (QC) */}
                {!r.isRestocked ? (
                  <button
                    type="button"
                    onClick={() => openQcModal(r)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '10px',
                      background: 'linear-gradient(135deg, #059669, #047857)',
                      color: '#fff',
                      border: 'none',
                      fontSize: '12px',
                      fontWeight: '700',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      boxShadow: '0 2px 6px rgba(5,150,105,0.25)',
                      cursor: 'pointer'
                    }}
                  >
                    <CheckCircle size={15} /> Terima Barang (QC)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openQcModal(r)}
                    style={{
                      width: '100%',
                      padding: '7px 12px',
                      borderRadius: '10px',
                      background: '#f8fafc',
                      color: '#475569',
                      border: '1px solid #cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      cursor: 'pointer'
                    }}
                  >
                    <ShieldCheck size={14} color="#059669" /> Lihat / Edit Hasil QC
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {pagination.lastPage > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', marginTop: '14px' }}>
          <button
            disabled={page <= 1}
            onClick={() => setPage(p => Math.max(1, p - 1))}
            style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: '10px', padding: '6px 10px', opacity: page <= 1 ? 0.4 : 1 }}
          >
            <ChevronLeft size={15} />
          </button>
          <span style={{ fontSize: '12px', color: '#475569' }}>
            Hal {pagination.page} / {pagination.lastPage}
          </span>
          <button
            disabled={page >= pagination.lastPage}
            onClick={() => setPage(p => Math.min(pagination.lastPage, p + 1))}
            style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: '10px', padding: '6px 10px', opacity: page >= pagination.lastPage ? 0.4 : 1 }}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}

      {/* ── MODAL TERIMA BARANG (QC INSPEKSI GUDANG) ── */}
      {qcModalData && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay">
          <div style={{
            background: '#fff', width: '100%', maxWidth: '520px',
            maxHeight: '88vh', borderTopLeftRadius: '22px', borderTopRightRadius: '22px',
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
            boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.35)', animation: 'slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '14px 16px', background: 'linear-gradient(135deg, #059669, #047857)',
              color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between'
            }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldCheck size={18} /> Terima Barang & QC Gudang
                </div>
                <div style={{ fontSize: '11px', opacity: 0.9, marginTop: '2px' }}>
                  {qcModalData.returnSn} • {qcModalData.storeName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQcModalData(null)}
                style={{ background: 'rgba(255,255,255,0.2)', border: 'none', color: '#fff', width: '28px', height: '28px', borderRadius: '999px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '14px 16px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Info Ringkas */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '10px 12px', fontSize: '11.5px', color: '#475569' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span>Invoice:</span>
                  <strong style={{ color: '#0f172a' }}>{qcModalData.invoiceNumber}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span>Pembeli:</span>
                  <strong style={{ color: '#0f172a' }}>{qcModalData.buyerName}</strong>
                </div>
                {qcModalData.reason && (
                  <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px dashed #e2e8f0', color: '#dc2626' }}>
                    <strong>Alasan Retur:</strong> {qcModalData.reason}
                  </div>
                )}
              </div>

              {qcModalData.isRestocked && (
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '8px 12px', fontSize: '11px', color: '#166534', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle size={14} />
                  <span>Barang ini sudah pernah di-QC sebelumnya. Anda dapat memperbarui hasil pemeriksaan.</span>
                </div>
              )}

              {/* Items List */}
              <div style={{ fontSize: '12px', fontWeight: '800', color: '#0f172a' }}>
                Pemeriksaan Kondisi Item ({qcModalData.items?.length || 0}):
              </div>

              {(qcModalData.items || []).map((it, idx) => {
                const key = it.id || it.orderItemId || `item_${idx}`;
                const cur = qcItemsState[key] || { inspection_status: 'GOOD', inspection_notes: '' };
                const isGood = cur.inspection_status === 'GOOD';

                return (
                  <div key={key} style={{
                    border: '1px solid #e2e8f0', borderRadius: '14px', padding: '12px',
                    background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.02)'
                  }}>
                    {/* Item Name */}
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '10px' }}>
                      {it.image ? (
                        <img src={it.image} alt="" style={{ width: '36px', height: '36px', borderRadius: '8px', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Package size={16} color="#94a3b8" />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '12px', fontWeight: '700', color: '#0f172a' }}>{it.name}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748b' }}>
                          SKU: {it.sku} {it.variant ? `• ${it.variant}` : ''} • Qty: <strong style={{ color: '#dc2626' }}>{it.qty} pcs</strong>
                        </div>
                      </div>
                    </div>

                    {/* Status Options Toggle */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                      <button
                        type="button"
                        onClick={() => handleItemStatusChange(key, 'GOOD')}
                        style={{
                          padding: '8px 10px', borderRadius: '10px', fontSize: '11.5px', fontWeight: '700',
                          border: isGood ? '2px solid #059669' : '1px solid #e2e8f0',
                          background: isGood ? '#ecfdf5' : '#f8fafc',
                          color: isGood ? '#065f46' : '#64748b',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
                          cursor: 'pointer'
                        }}
                      >
                        <Check size={14} color={isGood ? '#059669' : '#94a3b8'} />
                        Layak Jual
                      </button>

                      <button
                        type="button"
                        onClick={() => handleItemStatusChange(key, 'DEFECTIVE')}
                        style={{
                          padding: '8px 10px', borderRadius: '10px', fontSize: '11.5px', fontWeight: '700',
                          border: !isGood ? '2px solid #dc2626' : '1px solid #e2e8f0',
                          background: !isGood ? '#fef2f2' : '#f8fafc',
                          color: !isGood ? '#991b1b' : '#64748b',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
                          cursor: 'pointer'
                        }}
                      >
                        <X size={14} color={!isGood ? '#dc2626' : '#94a3b8'} />
                        Cacat / Rusak
                      </button>
                    </div>

                    <div style={{ fontSize: '10.5px', color: isGood ? '#059669' : '#b91c1c', marginBottom: '6px', fontWeight: '600' }}>
                      {isGood ? '✓ Stok gudang master & marketplace otomatis bertambah' : '✗ Tidak menambah stok (barang rusak/cacat)'}
                    </div>

                    {/* Catatan Item */}
                    <input
                      type="text"
                      placeholder="Catatan fisik (mis: Segel utuh / ada noda)..."
                      value={cur.inspection_notes || ''}
                      onChange={(e) => handleItemNoteChange(key, e.target.value)}
                      style={{
                        width: '100%', padding: '7px 10px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '11.5px', outline: 'none', background: '#fff'
                      }}
                    />
                  </div>
                );
              })}

              {/* Catatan Tambahan Global */}
              <div>
                <label style={{ fontSize: '11.5px', fontWeight: '700', color: '#334155', display: 'block', marginBottom: '4px' }}>
                  Catatan Umum Pemeriksaan:
                </label>
                <textarea
                  rows={2}
                  placeholder="Catatan rangkuman hasil penerimaan barang retur..."
                  value={qcNotes}
                  onChange={(e) => setQcNotes(e.target.value)}
                  style={{
                    width: '100%', padding: '8px 10px', borderRadius: '10px',
                    border: '1px solid #cbd5e1', fontSize: '12px', outline: 'none',
                    resize: 'none', fontFamily: 'inherit'
                  }}
                />
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div style={{
              padding: '12px 16px max(24px, env(safe-area-inset-bottom, 24px))', borderTop: '1px solid #e2e8f0', background: '#f8fafc',
              display: 'flex', gap: '10px'
            }}>
              <button
                type="button"
                onClick={() => setQcModalData(null)}
                disabled={isSubmittingQc}
                style={{
                  flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid #cbd5e1',
                  background: '#fff', color: '#475569', fontSize: '12.5px', fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Batal
              </button>

              <button
                type="button"
                onClick={handleSubmitQc}
                disabled={isSubmittingQc}
                style={{
                  flex: 2, padding: '10px', borderRadius: '10px', border: 'none',
                  background: isSubmittingQc ? '#94a3b8' : 'linear-gradient(135deg, #059669, #047857)',
                  color: '#fff', fontSize: '12.5px', fontWeight: '700', cursor: isSubmittingQc ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  boxShadow: '0 2px 8px rgba(5,150,105,0.3)'
                }}
              >
                {isSubmittingQc ? (
                  <>
                    <RefreshCw size={15} className="spin-animate" /> Menyimpan...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={16} /> Simpan Hasil QC
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ─── FULLSCREEN CAMERA SCANNER OVERLAY ─── */}
      {isCameraActive && createPortal(
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: '#000000',
          zIndex: 999999,
          display: 'flex',
          flexDirection: 'column',
        }}>
          {/* Top Bar Navigation */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(10px)',
            color: '#ffffff',
            borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
            zIndex: 10,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: 'rgba(220, 38, 38, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#f87171'
              }}>
                <Camera size={18} />
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: '800' }}>Scan Paket Retur</div>
                <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>Arahkan kamera ke label barcode resi / retur</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                type="button"
                onClick={switchCameraFacing}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  backgroundColor: 'rgba(255, 255, 255, 0.1)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                title="Ganti Kamera Depan/Belakang"
              >
                <SwitchCamera size={18} />
              </button>

              <button
                type="button"
                onClick={stopCamera}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                title="Tutup Kamera"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Viewfinder Camera Stream */}
          <div style={{
            flex: 1,
            position: 'relative',
            backgroundColor: '#000000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden'
          }}>
            <div
              id="retur-camera-viewfinder"
              style={{
                width: '100%',
                height: '100%',
                maxHeight: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            />

            {cameraLoading && (
              <div style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '12px',
                color: '#ffffff',
                backgroundColor: 'rgba(0, 0, 0, 0.85)'
              }}>
                <RefreshCw size={32} className="spin-animate" color="#38bdf8" />
                <span style={{ fontSize: '13px', fontWeight: '600' }}>Mengaktifkan kamera HP...</span>
              </div>
            )}
          </div>

          {/* Bottom Guidance Box */}
          <div style={{
            padding: '16px 20px max(24px, env(safe-area-inset-bottom, 24px))',
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
            textAlign: 'center',
            color: '#cbd5e1',
            zIndex: 10
          }}>
            <div style={{ fontSize: '12.5px', fontWeight: '700', color: '#ffffff', marginBottom: '4px' }}>
              Deteksi Otomatis Barcode Aktif
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8' }}>
              Pastikan barcode resi pengiriman / resi retur kurir terlihat jelas dan cukup cahaya.
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
