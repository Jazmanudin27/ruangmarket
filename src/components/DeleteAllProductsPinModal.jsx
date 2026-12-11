import React, { useState, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Lock,
  Trash2,
  X,
  Eye,
  EyeOff,
  Loader2,
  ShieldAlert,
  Boxes,
  Layers,
  Package
} from 'lucide-react';
import { toastSuccess, toastError } from '../utils/alert.util';

export default function DeleteAllProductsPinModal({
  isOpen,
  onClose,
  defaultScope = 'both',
  companyCode = 'RSG',
  onDeleted
}) {
  const [scope, setScope] = useState(defaultScope);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [counts, setCounts] = useState({ marketplace: null, master: null });
  const [isLoadingCounts, setIsLoadingCounts] = useState(false);
  const pinInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    setScope(defaultScope);
    setPin('');
    setShowPin(false);
    setErrorMsg('');
    setIsDeleting(false);

    let active = true;
    setIsLoadingCounts(true);

    fetch(`/api/marketplace/products/delete-all-summary?kode_perusahaan=${encodeURIComponent(companyCode)}`)
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json?.status === 'success') {
          setCounts({
            marketplace: Number(json.marketplace_count || 0),
            master: Number(json.master_count || 0)
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingCounts(false);
      });

    const timer = setTimeout(() => {
      pinInputRef.current?.focus();
    }, 60);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isOpen, defaultScope, companyCode]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isDeleting) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isDeleting, onClose]);

  if (!isOpen) return null;

  const marketplaceCount = counts.marketplace ?? 0;
  const masterCount = counts.master ?? 0;
  const bothCount = marketplaceCount + masterCount;

  const targetCount =
    scope === 'marketplace'
      ? marketplaceCount
      : scope === 'master'
        ? masterCount
        : bothCount;

  const scopeOptions = [
    {
      value: 'marketplace',
      title: 'Hanya Produk Marketplace',
      desc: 'Kosongkan tabel produk_marketplace (staging Shopee & TikTok)',
      count: counts.marketplace,
      icon: Package
    },
    {
      value: 'master',
      title: 'Hanya Master Produk',
      desc: 'Kosongkan produk_master & reset status mapping marketplace',
      count: counts.master,
      icon: Boxes
    },
    {
      value: 'both',
      title: 'Semua (Marketplace & Master)',
      desc: 'Hapus seluruh data produk_marketplace sekaligus produk_master',
      count: counts.marketplace === null || counts.master === null ? null : bothCount,
      icon: Layers
    }
  ];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanPin = String(pin || '').trim();
    if (!cleanPin) {
      setErrorMsg('PIN wajib diisi.');
      pinInputRef.current?.focus();
      return;
    }

    setIsDeleting(true);
    try {
      const res = await fetch('/api/marketplace/products/delete-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: cleanPin,
          scope,
          kode_perusahaan: companyCode
        })
      });
      const json = await res.json();

      if (!res.ok || json?.status !== 'success') {
        const msg = json?.message || 'Gagal menghapus produk';
        setErrorMsg(msg);
        toastError(msg);
        setTimeout(() => pinInputRef.current?.focus(), 40);
        return;
      }

      if (scope === 'master' || scope === 'both') {
        try {
          localStorage.removeItem('ruangmarket_produk_gamis_v4');
          window.dispatchEvent(new Event('storage'));
        } catch (_) {}
      }
      if (scope === 'marketplace' || scope === 'both') {
        try {
          localStorage.removeItem('ruangmarket_produk_marketplace_v1');
        } catch (_) {}
      }

      toastSuccess(json.message || 'Produk berhasil dihapus');
      onDeleted?.(json);
      onClose?.();
    } catch (err) {
      const msg = err?.message || 'Terjadi kesalahan jaringan';
      setErrorMsg(msg);
      toastError(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(15, 23, 42, 0.58)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={() => {
        if (!isDeleting) onClose?.();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '480px',
          backgroundColor: 'var(--card-bg)',
          border: 'var(--card-border)',
          borderRadius: 'var(--card-radius)',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.28)',
          overflow: 'hidden'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div
          style={{
            background: 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255, 255, 255, 0.18)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <ShieldAlert size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: '#ffffff', lineHeight: 1.25 }}>
                Hapus Semua Produk
              </h3>
              <p style={{ margin: 0, fontSize: '11.5px', color: 'rgba(255, 255, 255, 0.9)' }}>
                Verifikasi PIN diperlukan — Perusahaan {companyCode}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            aria-label="Tutup"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'rgba(255, 255, 255, 0.16)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: isDeleting ? 'not-allowed' : 'pointer'
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Scope Selector */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '12px', fontWeight: '700', color: '#334155' }}>
              Pilih Target Penghapusan
            </div>

            {scopeOptions.map((opt) => {
              const Icon = opt.icon;
              const isSelected = scope === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isDeleting}
                  onClick={() => {
                    setScope(opt.value);
                    setErrorMsg('');
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: isSelected ? '1.5px solid #dc2626' : '1px solid #cbd5e1',
                    backgroundColor: isSelected ? '#fef2f2' : '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    cursor: isDeleting ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '16px',
                        height: '16px',
                        borderRadius: '50%',
                        border: isSelected ? '5px solid #dc2626' : '2px solid #94a3b8',
                        backgroundColor: '#ffffff',
                        flexShrink: 0,
                        boxSizing: 'border-box'
                      }}
                    />
                    <Icon size={16} color={isSelected ? '#dc2626' : '#64748b'} style={{ flexShrink: 0 }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '12.5px', fontWeight: '800', color: isSelected ? '#991b1b' : '#0f172a' }}>
                        {opt.title}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', lineHeight: 1.3 }}>
                        {opt.desc}
                      </div>
                    </div>
                  </div>

                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: '800',
                      padding: '3px 8px',
                      borderRadius: '999px',
                      backgroundColor: isSelected ? '#fee2e2' : '#f1f5f9',
                      color: isSelected ? '#b91c1c' : '#334155',
                      whiteSpace: 'nowrap',
                      flexShrink: 0
                    }}
                  >
                    {isLoadingCounts || opt.count === null
                      ? '...'
                      : `${Number(opt.count).toLocaleString('id-ID')} data`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Warning Callout */}
          <div
            style={{
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              color: '#991b1b',
              fontSize: '11.5px',
              lineHeight: 1.45
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '1px', color: '#dc2626' }} />
            <div>
              <strong>Peringatan:</strong> Data yang dihapus tidak dapat dikembalikan. Pastikan sudah backup atau siap sinkron ulang.
            </div>
          </div>

          {/* PIN Input */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label
              htmlFor="delete-all-pin-input"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px',
                fontWeight: '700',
                color: '#1e293b'
              }}
            >
              <Lock size={13} color="#dc2626" />
              <span>Masukkan PIN Keamanan</span>
            </label>

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                ref={pinInputRef}
                id="delete-all-pin-input"
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="off"
                disabled={isDeleting}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="Masukkan PIN..."
                style={{
                  width: '100%',
                  padding: '9px 38px 9px 12px',
                  borderRadius: '7px',
                  border: errorMsg ? '1.5px solid #dc2626' : '1px solid #cbd5e1',
                  fontSize: '14px',
                  fontWeight: '700',
                  letterSpacing: '0.18em',
                  color: '#0f172a',
                  backgroundColor: '#ffffff',
                  outline: 'none'
                }}
              />
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowPin((prev) => !prev)}
                title={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                style={{
                  position: 'absolute',
                  right: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: '#64748b',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center'
                }}
              >
                {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {errorMsg && (
              <div
                style={{
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fca5a5',
                  color: '#b91c1c',
                  borderRadius: '6px',
                  padding: '7px 10px',
                  fontSize: '11.5px',
                  fontWeight: '700'
                }}
              >
                {errorMsg}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '8px',
              paddingTop: '6px',
              borderTop: '1px solid #e2e8f0'
            }}
          >
            <button
              type="button"
              disabled={isDeleting}
              onClick={onClose}
              style={{
                padding: '8px 14px',
                borderRadius: '7px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#334155',
                fontSize: '12.5px',
                fontWeight: '700',
                cursor: isDeleting ? 'not-allowed' : 'pointer'
              }}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isDeleting || !pin.trim() || (!isLoadingCounts && targetCount === 0)}
              style={{
                padding: '8px 16px',
                borderRadius: '7px',
                border: 'none',
                backgroundColor:
                  isDeleting || !pin.trim() || (!isLoadingCounts && targetCount === 0)
                    ? '#f87171'
                    : '#dc2626',
                color: '#ffffff',
                fontSize: '12.5px',
                fontWeight: '800',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor:
                  isDeleting || !pin.trim() || (!isLoadingCounts && targetCount === 0)
                    ? 'not-allowed'
                    : 'pointer'
              }}
            >
              {isDeleting ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
              <span>{isDeleting ? 'Menghapus...' : 'Verifikasi PIN & Hapus Semua'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
