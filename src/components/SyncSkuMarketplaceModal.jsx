import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, X, Search, ArrowRight, CheckCircle2, Loader2, GitMerge, Edit3 } from 'lucide-react';
import { toastSuccess, toastError } from '../utils/alert.util';

export default function SyncSkuMarketplaceModal({ isOpen, onClose, companyCode = 'RSG', onSynced }) {
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [items, setItems] = useState([]);
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [search, setSearch] = useState('');
  const [deleteMergedOld, setDeleteMergedOld] = useState(true);

  const fetchDiff = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/marketplace/products/sku-diff?kode_perusahaan=${encodeURIComponent(companyCode)}`);
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal memindai perbedaan SKU');
      }
      const list = Array.isArray(json.data) ? json.data : [];
      setItems(list);
      setSelectedKeys(new Set(list.map((it) => it.key)));
    } catch (err) {
      toastError(err.message || 'Gagal memindai perbedaan SKU');
      setItems([]);
      setSelectedKeys(new Set());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      fetchDiff();
    }
  }, [isOpen, companyCode]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        (it.old_sku || '').toLowerCase().includes(q) ||
        (it.new_sku || '').toLowerCase().includes(q) ||
        (it.nama_produk || '').toLowerCase().includes(q) ||
        (it.stores || []).some((s) => s.toLowerCase().includes(q))
    );
  }, [items, search]);

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((it) => selectedKeys.has(it.key));

  const toggleAllFiltered = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredItems.forEach((it) => next.delete(it.key));
      } else {
        filteredItems.forEach((it) => next.add(it.key));
      }
      return next;
    });
  };

  const toggleKey = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleApply = async () => {
    const chosen = items.filter((it) => selectedKeys.has(it.key));
    if (chosen.length === 0) return;
    setApplying(true);
    try {
      const res = await fetch('/api/marketplace/products/sync-sku-from-marketplace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kode_perusahaan: companyCode,
          delete_merged_old_master: deleteMergedOld,
          items: chosen.map((it) => ({
            old_master_id: it.old_master_id,
            old_sku: it.old_sku,
            new_sku: it.new_sku,
            pm_ids: it.pm_ids,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal menyinkronkan SKU');
      }
      const s = json.summary || {};
      const parts = [];
      if (s.renamed) parts.push(`${s.renamed} SKU di-rename`);
      if (s.merged) parts.push(`${s.merged} digabung`);
      if (s.deleted_old) parts.push(`${s.deleted_old} SKU lama dihapus`);
      if (s.failed) parts.push(`${s.failed} gagal`);
      toastSuccess(parts.length > 0 ? `Sinkronisasi selesai: ${parts.join(', ')}.` : 'Sinkronisasi SKU selesai.');
      if (onSynced) onSynced();
      onClose();
    } catch (err) {
      toastError(err.message || 'Gagal menyinkronkan SKU');
    } finally {
      setApplying(false);
    }
  };

  if (!isOpen) return null;

  const renameCount = items.filter((it) => it.action === 'rename').length;
  const mergeCount = items.filter((it) => it.action === 'merge').length;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        zIndex: 2600,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '8px',
          width: '100%',
          maxWidth: '920px',
          maxHeight: '86vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 30px -10px rgba(15, 23, 42, 0.35)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '10px 14px',
            background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <RefreshCw size={15} />
            <div>
              <div style={{ fontSize: '13px', fontWeight: '800' }}>
                Sinkronkan SKU dari Marketplace ke Master
              </div>
              <div style={{ fontSize: '10.5px', color: 'rgba(255,255,255,0.85)' }}>
                Cocokkan SKU Master yang berubah atau masih placeholder (SHOPEE-/TIKTOK-/MKT-) dengan SKU terbaru di Marketplace
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#ffffff',
              cursor: 'pointer',
              padding: '2px',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Toolbar */}
        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '11px' }}>
            <span style={{ padding: '2px 8px', borderRadius: '999px', backgroundColor: '#e0f2fe', color: '#0369a1', fontWeight: '700' }}>
              Total Beda: {items.length}
            </span>
            <span style={{ padding: '2px 8px', borderRadius: '999px', backgroundColor: '#dcfce7', color: '#15803d', fontWeight: '700' }}>
              Rename: {renameCount}
            </span>
            <span style={{ padding: '2px 8px', borderRadius: '999px', backgroundColor: '#fef3c7', color: '#b45309', fontWeight: '700' }}>
              Gabung: {mergeCount}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={12} color="#94a3b8" style={{ position: 'absolute', left: '8px' }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari SKU lama/baru atau produk..."
                style={{
                  padding: '5px 8px 5px 26px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  fontSize: '11px',
                  width: '220px',
                }}
              />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={fetchDiff}
              style={{
                padding: '5px 9px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#334155',
                fontSize: '11px',
                fontWeight: '700',
                cursor: loading ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <RefreshCw size={11} />
              <span>Scan Ulang</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px' }}>
          {loading ? (
            <div style={{ padding: '40px 12px', textAlign: 'center', color: '#64748b', fontSize: '12px' }}>
              <Loader2 size={20} style={{ marginBottom: '6px' }} />
              <div>Memindai perbedaan SKU Marketplace vs Master...</div>
            </div>
          ) : filteredItems.length === 0 ? (
            <div style={{ padding: '36px 16px', textAlign: 'center', color: '#475569' }}>
              <CheckCircle2 size={28} color="#10b981" style={{ marginBottom: '6px' }} />
              <div style={{ fontSize: '12.5px', fontWeight: '800', color: '#0f172a' }}>
                {items.length === 0 ? 'Semua SKU Master sudah sama dengan Produk Marketplace' : 'Tidak ada hasil cocok dengan pencarian'}
              </div>
              {items.length === 0 && (
                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
                  Jika baru mengubah SKU di Shopee/TikTok Seller Center, jalankan <b>Tarik Produk</b> dulu di menu Produk Marketplace.
                </div>
              )}
            </div>
          ) : (
            <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                    <th style={{ padding: '6px 8px', width: '28px', textAlign: 'center' }}>
                      <input type="checkbox" checked={allFilteredSelected} onChange={toggleAllFiltered} />
                    </th>
                    <th style={{ padding: '6px 8px', color: '#475569', fontWeight: '700' }}>Produk & Toko</th>
                    <th style={{ padding: '6px 8px', color: '#475569', fontWeight: '700' }}>SKU Lama (Master)</th>
                    <th style={{ padding: '6px 4px', width: '20px' }} />
                    <th style={{ padding: '6px 8px', color: '#475569', fontWeight: '700' }}>SKU Baru (Marketplace)</th>
                    <th style={{ padding: '6px 8px', color: '#475569', fontWeight: '700', textAlign: 'center' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((it, idx) => {
                    const checked = selectedKeys.has(it.key);
                    const isMerge = it.action === 'merge';
                    return (
                      <tr
                        key={it.key}
                        style={{
                          borderBottom: idx === filteredItems.length - 1 ? 'none' : '1px solid #f1f5f9',
                          backgroundColor: checked ? '#ffffff' : '#f8fafc',
                        }}
                      >
                        <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                          <input type="checkbox" checked={checked} onChange={() => toggleKey(it.key)} />
                        </td>
                        <td style={{ padding: '6px 8px', maxWidth: '280px' }}>
                          <div style={{ fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {it.nama_produk || it.old_master_nama}
                          </div>
                          <div style={{ fontSize: '9.5px', color: '#64748b' }}>
                            {it.saluran ? it.saluran.toUpperCase() : '-'} • {(it.stores || []).join(', ') || '-'}
                            {it.varian && it.varian !== 'Standard' ? ` • ${it.varian}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontSize: '10.5px', color: '#b91c1c', fontWeight: '700' }}>
                          {it.old_sku}
                          <div style={{ fontSize: '9.5px', color: '#64748b', fontFamily: 'sans-serif', fontWeight: '500' }}>
                            Stok: {it.old_stok}
                          </div>
                        </td>
                        <td style={{ padding: '6px 4px', textAlign: 'center', color: '#94a3b8' }}>
                          <ArrowRight size={13} />
                        </td>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontSize: '10.5px', color: '#047857', fontWeight: '800' }}>
                          {it.new_sku}
                          <div style={{ fontSize: '9.5px', color: '#64748b', fontFamily: 'sans-serif', fontWeight: '500' }}>
                            Induk: {it.new_sku_induk}
                            {isMerge ? ` • Stok target: ${it.target_master_stok}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                          {isMerge ? (
                            <span
                              title="SKU baru sudah ada di Master. Mapping akan dialihkan ke SKU baru."
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                backgroundColor: '#fef3c7',
                                color: '#b45309',
                                fontSize: '10px',
                                fontWeight: '800',
                              }}
                            >
                              <GitMerge size={10} /> Gabung
                            </span>
                          ) : (
                            <span
                              title="Ganti kode SKU di Master (stok & HPP tetap aman)."
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                backgroundColor: '#dcfce7',
                                color: '#15803d',
                                fontSize: '10px',
                                fontWeight: '800',
                              }}
                            >
                              <Edit3 size={10} /> Rename
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '9px 14px',
            borderTop: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#334155', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={deleteMergedOld}
              onChange={(e) => setDeleteMergedOld(e.target.checked)}
            />
            <span>Hapus SKU lama di Master setelah digabung (jika tidak dipakai toko lain)</span>
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '6px 12px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#475569',
                fontSize: '11.5px',
                fontWeight: '700',
                cursor: 'pointer',
              }}
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={applying || loading || selectedKeys.size === 0}
              onClick={handleApply}
              style={{
                padding: '6px 14px',
                borderRadius: '5px',
                border: 'none',
                backgroundColor: selectedKeys.size === 0 ? '#94a3b8' : '#0284c7',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: '800',
                cursor: applying || selectedKeys.size === 0 ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              {applying ? <Loader2 size={13} /> : <RefreshCw size={13} />}
              <span>{applying ? 'Menyinkronkan...' : `Samakan ${selectedKeys.size} SKU Terpilih`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
