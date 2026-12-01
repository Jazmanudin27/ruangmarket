import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Search, Check, X } from 'lucide-react';

/**
 * GlobalSearchableSelect
 * Otomatis meng-upgrade seluruh elemen <select> di semua halaman, komponen,
 * dan modal (Desktop & Mobile) menjadi dropdown dengan fitur pencarian instan.
 */
export default function GlobalSearchableSelect() {
  const [activeState, setActiveState] = useState(null);
  // activeState: { selectEl, rect, options, selectedValue, isMobileViewport }
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const popoverRef = useRef(null);
  const searchInputRef = useRef(null);
  const activeSelectRef = useRef(null);

  const extractOptions = (selectEl) => {
    const items = [];
    const children = Array.from(selectEl.children || []);
    for (const child of children) {
      if (child.tagName === 'OPTGROUP') {
        const groupLabel = child.label || '';
        for (const opt of Array.from(child.children || [])) {
          if (opt.tagName === 'OPTION') {
            items.push({
              value: opt.value,
              label: (opt.textContent || opt.label || opt.value || '').trim(),
              disabled: opt.disabled || child.disabled,
              group: groupLabel,
            });
          }
        }
      } else if (child.tagName === 'OPTION') {
        items.push({
          value: child.value,
          label: (child.textContent || child.label || child.value || '').trim(),
          disabled: child.disabled,
          group: '',
        });
      }
    }
    return items;
  };

  const openForSelect = (selectEl) => {
    if (!selectEl || selectEl.disabled || selectEl.multiple) return;
    if (selectEl.dataset?.noSearch === 'true') return;

    const options = extractOptions(selectEl);
    if (options.length === 0) return;

    const rect = selectEl.getBoundingClientRect();
    const isMobileViewport = window.innerWidth < 640;

    activeSelectRef.current = selectEl;
    setQuery('');
    setHighlightIdx(options.findIndex((o) => o.value === selectEl.value));
    setActiveState({
      selectEl,
      rect: {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
      },
      options,
      selectedValue: selectEl.value,
      isMobileViewport,
    });

    // Blur native select agar picker OS tidak muncul di mobile
    try {
      selectEl.blur();
    } catch (_) {}

    setTimeout(() => {
      if (searchInputRef.current) {
        searchInputRef.current.focus();
      }
    }, 10);
  };

  const closePopover = () => {
    activeSelectRef.current = null;
    setActiveState(null);
    setQuery('');
    setHighlightIdx(-1);
  };

  const commitValue = (newValue) => {
    const selectEl = activeSelectRef.current;
    if (!selectEl) {
      closePopover();
      return;
    }

    const prevValue = selectEl.value;
    try {
      const valueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        'value'
      )?.set;
      if (selectEl._valueTracker) {
        selectEl._valueTracker.setValue(prevValue);
      }
      if (valueSetter) {
        valueSetter.call(selectEl, newValue);
      } else {
        selectEl.value = newValue;
      }
      selectEl.dispatchEvent(new Event('input', { bubbles: true }));
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (err) {
      console.warn('[GlobalSearchableSelect] Dispatch error:', err);
    }

    closePopover();
  };

  useEffect(() => {
    const handleMouseDown = (e) => {
      // Klik di dalam popover sendiri: biarkan
      if (popoverRef.current && popoverRef.current.contains(e.target)) {
        return;
      }

      const target = e.target;
      if (target && target.tagName === 'SELECT') {
        if (target.disabled || target.multiple || target.dataset?.noSearch === 'true') {
          return;
        }
        e.preventDefault();
        e.stopPropagation();

        // Toggle tutup jika klik select yang sama
        if (activeSelectRef.current === target) {
          closePopover();
          return;
        }
        openForSelect(target);
        return;
      }

      // Klik di luar popover -> tutup
      if (activeSelectRef.current) {
        closePopover();
      }
    };

    const handleKeyDown = (e) => {
      const target = e.target;
      if (
        !activeSelectRef.current &&
        target &&
        target.tagName === 'SELECT' &&
        !target.disabled &&
        !target.multiple &&
        target.dataset?.noSearch !== 'true' &&
        (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        e.stopPropagation();
        openForSelect(target);
        return;
      }

      if (activeSelectRef.current && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePopover();
      }
    };

    const handleResize = () => {
      if (activeSelectRef.current) {
        closePopover();
      }
    };

    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const filteredOptions = useMemo(() => {
    if (!activeState) return [];
    const q = query.trim().toLowerCase();
    if (!q) return activeState.options;
    return activeState.options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        String(opt.value || '').toLowerCase().includes(q) ||
        (opt.group && opt.group.toLowerCase().includes(q))
    );
  }, [activeState, query]);

  useEffect(() => {
    if (filteredOptions.length > 0) {
      const selIdx = filteredOptions.findIndex(
        (o) => o.value === activeState?.selectedValue && !o.disabled
      );
      setHighlightIdx(selIdx >= 0 ? selIdx : filteredOptions.findIndex((o) => !o.disabled));
    } else {
      setHighlightIdx(-1);
    }
  }, [query, activeState]);

  if (!activeState) return null;

  const { rect, selectedValue, isMobileViewport } = activeState;

  const handleSearchKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      let next = highlightIdx + 1;
      while (next < filteredOptions.length && filteredOptions[next].disabled) next++;
      if (next < filteredOptions.length) setHighlightIdx(next);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      let prev = highlightIdx - 1;
      while (prev >= 0 && filteredOptions[prev].disabled) prev--;
      if (prev >= 0) setHighlightIdx(prev);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const targetOpt = filteredOptions[highlightIdx];
      if (targetOpt && !targetOpt.disabled) {
        commitValue(targetOpt.value);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePopover();
    }
  };

  // Hitung posisi desktop agar tidak terpotong layar
  const dropdownWidth = Math.min(Math.max(rect.width, 230), window.innerWidth - 20);
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const spaceAbove = rect.top - 12;
  const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
  const maxListHeight = Math.min(260, Math.max(140, (openUpward ? spaceAbove : spaceBelow) - 56));
  const clampedLeft = Math.max(10, Math.min(rect.left, window.innerWidth - dropdownWidth - 10));

  const desktopStyle = {
    position: 'fixed',
    left: `${clampedLeft}px`,
    width: `${dropdownWidth}px`,
    ...(openUpward
      ? { bottom: `${window.innerHeight - rect.top + 4}px` }
      : { top: `${rect.bottom + 4}px` }),
    backgroundColor: '#ffffff',
    border: '1px solid #cbd5e1',
    borderRadius: '10px',
    boxShadow: '0 14px 36px rgba(15, 23, 42, 0.22), 0 2px 6px rgba(15, 23, 42, 0.08)',
    zIndex: 2147483647,
    overflow: 'hidden',
    fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  };

  const renderList = (maxH) => {
    if (filteredOptions.length === 0) {
      return (
        <div
          style={{
            padding: '18px 12px',
            textAlign: 'center',
            fontSize: '12px',
            color: '#94a3b8',
            fontWeight: 600,
          }}
        >
          Tidak ada pilihan cocok dengan "{query}"
        </div>
      );
    }

    let lastGroup = null;
    return (
      <div style={{ maxHeight: `${maxH}px`, overflowY: 'auto', padding: '4px' }}>
        {filteredOptions.map((opt, idx) => {
          const isSelected = opt.value === selectedValue;
          const isHighlighted = idx === highlightIdx;
          const showGroup = opt.group && opt.group !== lastGroup;
          if (showGroup) lastGroup = opt.group;

          return (
            <React.Fragment key={`${opt.value}_${idx}`}>
              {showGroup && (
                <div
                  style={{
                    padding: '6px 8px 3px',
                    fontSize: '10px',
                    fontWeight: 800,
                    color: '#64748b',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  {opt.group}
                </div>
              )}
              <button
                type="button"
                disabled={opt.disabled}
                onMouseEnter={() => !opt.disabled && setHighlightIdx(idx)}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!opt.disabled) commitValue(opt.value);
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: isMobileViewport ? '10px 12px' : '7px 10px',
                  border: 'none',
                  borderRadius: '6px',
                  textAlign: 'left',
                  fontSize: isMobileViewport ? '13px' : '12px',
                  fontWeight: isSelected ? 700 : 500,
                  cursor: opt.disabled ? 'not-allowed' : 'pointer',
                  color: opt.disabled
                    ? '#94a3b8'
                    : isSelected
                    ? '#0284c7'
                    : '#0f172a',
                  backgroundColor: isSelected
                    ? '#e0f2fe'
                    : isHighlighted
                    ? '#f1f5f9'
                    : 'transparent',
                  transition: 'background-color 0.1s ease',
                }}
              >
                <span style={{ flex: 1, wordBreak: 'break-word', lineHeight: 1.35 }}>
                  {opt.label || '(Kosong)'}
                </span>
                {isSelected && <Check size={14} color="#0284c7" style={{ flexShrink: 0 }} />}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  const searchBox = (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '7px',
        padding: isMobileViewport ? '10px 12px' : '8px 10px',
        borderBottom: '1px solid #e2e8f0',
        backgroundColor: '#f8fafc',
      }}
    >
      <Search size={14} color="#64748b" style={{ flexShrink: 0 }} />
      <input
        ref={searchInputRef}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={handleSearchKeyDown}
        placeholder="Cari pilihan..."
        style={{
          flex: 1,
          border: 'none',
          outline: 'none',
          background: 'transparent',
          fontSize: isMobileViewport ? '13.5px' : '12px',
          fontWeight: 600,
          color: '#0f172a',
          minWidth: 0,
        }}
      />
      {query && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setQuery('');
            searchInputRef.current?.focus();
          }}
          style={{
            border: 'none',
            background: 'transparent',
            padding: '2px',
            cursor: 'pointer',
            color: '#94a3b8',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );

  // Tampilan Mobile: Bottom Sheet / Modal agar nyaman dengan keyboard HP
  if (isMobileViewport) {
    return createPortal(
      <div
        ref={popoverRef}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) closePopover();
        }}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.55)',
          backdropFilter: 'blur(3px)',
          zIndex: 2147483647,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          padding: '12px',
          fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '460px',
            backgroundColor: '#ffffff',
            borderRadius: '18px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.35)',
            overflow: 'hidden',
            marginBottom: 'env(safe-area-inset-bottom, 4px)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px',
              backgroundColor: '#0f172a',
              color: '#ffffff',
            }}
          >
            <span style={{ fontSize: '12.5px', fontWeight: 800 }}>Pilih Opsi</span>
            <button
              type="button"
              onClick={closePopover}
              style={{
                border: 'none',
                background: 'rgba(255,255,255,0.15)',
                color: '#ffffff',
                borderRadius: '6px',
                width: '26px',
                height: '26px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={15} />
            </button>
          </div>
          {searchBox}
          {renderList(Math.min(340, window.innerHeight * 0.5))}
        </div>
      </div>,
      document.body
    );
  }

  // Tampilan Desktop: Floating Popover tepat di bawah/atas <select>
  return createPortal(
    <div
      ref={popoverRef}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={desktopStyle}
    >
      {searchBox}
      {renderList(maxListHeight)}
    </div>,
    document.body
  );
}
