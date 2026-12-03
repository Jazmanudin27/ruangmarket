import React, { useState, useEffect, useRef } from 'react';
import { 
  LayoutDashboard, 
  Package, 
  FileText, 
  Menu, 
  ChevronDown, 
  Maximize2, 
  Minimize2, 
  LogOut, 
  User, 
  ShieldCheck, 
  X,
  Sparkles,
  Layers,
  Clock,
  Boxes,
  Tag,
  Factory,
  Users,
  UserCheck,
  ClipboardList,
  Store,
  ShoppingBag,
  RotateCcw,
  Building,
  Check,
  Megaphone,
  Calculator,
  Send,
  DollarSign,
  Warehouse,
  Settings,
  Wallet,
  FileSpreadsheet
} from 'lucide-react';
import { getCompanies, getActiveCompany, setActiveCompanyCode } from '../utils/tenant.util';
import { useDeviceType } from '../hooks/useDeviceType';

// Desktop Views
import DashboardDesktopView from '../views/desktop/DashboardDesktopView';
import ProdukDesktopView from '../views/desktop/ProdukDesktopView';
import KategoriDesktopView from '../views/desktop/KategoriDesktopView';
import KaryawanDesktopView from '../views/desktop/KaryawanDesktopView';
import PelangganDesktopView from '../views/desktop/PelangganDesktopView';
import TahapanSPKDesktopView from '../views/desktop/TahapanSPKDesktopView';
import MasterHPPDesktopView from '../views/desktop/MasterHPPDesktopView';
import SPKDesktopView from '../views/desktop/SPKDesktopView';
import MarketplaceDesktopView from '../views/desktop/MarketplaceDesktopView';
import ProdukMarketplaceDesktopView from '../views/desktop/ProdukMarketplaceDesktopView';
import PesananMasukDesktopView from '../views/desktop/PesananMasukDesktopView';
import ReturBarangDesktopView from '../views/desktop/ReturBarangDesktopView';
import PenjualanOfflineView from '../views/desktop/PenjualanOfflineView';
import BlankTemplateDesktopView from '../views/desktop/BlankTemplateDesktopView';
import KainDesktopView from '../views/desktop/KainDesktopView';
import KeuanganDesktopView from '../views/desktop/KeuanganDesktopView';
import MutasiBarangDesktopView from '../views/desktop/MutasiBarangDesktopView';
import PenitipanBarangDesktopView from '../views/desktop/PenitipanBarangDesktopView';
import LaporanStokDesktopView from '../views/desktop/LaporanStokDesktopView';
import LaporanPenjualanCairDesktopView from '../views/desktop/LaporanPenjualanCairDesktopView';
import SaldoMarketplaceDesktopView from '../views/desktop/SaldoMarketplaceDesktopView';

// Mobile Views
import MarketplaceMobileView from '../views/mobile/MarketplaceMobileView';
import ProdukMarketplaceMobileView from '../views/mobile/ProdukMarketplaceMobileView';

import { showConfirm, toastSuccess } from '../utils/alert.util';
import { INITIAL_PRODUK_DATA } from '../data/initialProduk';

const TAB_STORAGE_KEY = 'template_active_tab';

export default function AdminLayout({ onSwitchToMobile }) {
  const getInitialTab = () => {
    const hash = window.location.hash.replace('#', '');
    if (hash && hash !== 'kelas') return hash;
    const saved = localStorage.getItem(TAB_STORAGE_KEY);
    if (saved && saved !== 'kelas') return saved;
    return 'produk';
  };

  const [activeTab, setActiveTab] = useState(getInitialTab);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState('');
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const userDropdownRef = useRef(null);
  const [isDataMasterOpen, setIsDataMasterOpen] = useState(false);
  const dataMasterRef = useRef(null);
  const [isProduksiOpen, setIsProduksiOpen] = useState(false);
  const produksiRef = useRef(null);
  const [isMarketingOpen, setIsMarketingOpen] = useState(false);
  const marketingRef = useRef(null);
  const [isMarketplaceOpen, setIsMarketplaceOpen] = useState(false);
  const marketplaceRef = useRef(null);
  const [isLaporanOpen, setIsLaporanOpen] = useState(false);
  const laporanRef = useRef(null);
  const [isKeuanganOpen, setIsKeuanganOpen] = useState(false);
  const keuanganRef = useRef(null);
  const [isGudangJadiOpen, setIsGudangJadiOpen] = useState(false);
  const gudangJadiRef = useRef(null);
  const [isCompanyDropdownOpen, setIsCompanyDropdownOpen] = useState(false);
  const companyDropdownRef = useRef(null);
  const [companies, setCompanies] = useState(getCompanies);
  const [activeCompany, setActiveCompany] = useState(getActiveCompany);

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (companyDropdownRef.current && !companyDropdownRef.current.contains(event.target)) {
        setIsCompanyDropdownOpen(false);
      }
      if (dataMasterRef.current && !dataMasterRef.current.contains(event.target)) {
        setIsDataMasterOpen(false);
      }
      if (produksiRef.current && !produksiRef.current.contains(event.target)) {
        setIsProduksiOpen(false);
      }
      if (marketingRef.current && !marketingRef.current.contains(event.target)) {
        setIsMarketingOpen(false);
      }
      if (marketplaceRef.current && !marketplaceRef.current.contains(event.target)) {
        setIsMarketplaceOpen(false);
      }
      if (laporanRef.current && !laporanRef.current.contains(event.target)) {
        setIsLaporanOpen(false);
      }
      if (keuanganRef.current && !keuanganRef.current.contains(event.target)) {
        setIsKeuanganOpen(false);
      }
      if (gudangJadiRef.current && !gudangJadiRef.current.contains(event.target)) {
        setIsGudangJadiOpen(false);
      }
      if (userDropdownRef.current && !userDropdownRef.current.contains(event.target)) {
        setIsUserDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Clean legacy kelas data & redirect hash
  useEffect(() => {
    try {
      localStorage.removeItem('template_kelas_data');
      if (window.location.hash === '#kelas') {
        window.location.hash = 'produk';
      }
    } catch (e) {}
  }, []);

  // Read total products for badge (filtered by active company)
  const [totalProdukCount, setTotalProdukCount] = useState(() => {
    try {
      const saved = localStorage.getItem('ruangmarket_produk_gamis_v4');
      if (saved) {
        const list = JSON.parse(saved);
        return list.filter(p => !p.company_code || p.company_code === activeCompany.code).length;
      }
    } catch (e) {}
    return INITIAL_PRODUK_DATA.filter(p => p.company_code === activeCompany.code).length;
  });

  // Listen for storage change & companyChange
  useEffect(() => {
    const handleStorageChange = () => {
      try {
        const currentComp = getActiveCompany();
        setActiveCompany(currentComp);
        const saved = localStorage.getItem('ruangmarket_produk_gamis_v4');
        if (saved) {
          const list = JSON.parse(saved);
          setTotalProdukCount(list.filter(p => !p.company_code || p.company_code === currentComp.code).length);
        }
      } catch (e) {}
    };
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('companyChange', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('companyChange', handleStorageChange);
    };
  }, [activeCompany.code]);

  // Realtime clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const options = { day: 'numeric', month: 'short', year: 'numeric' };
      const dateStr = now.toLocaleDateString('id-ID', options);
      const timeStr = now.toTimeString().split(' ')[0];
      setCurrentTime(`${dateStr} • ${timeStr}`);
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (userDropdownRef.current && !userDropdownRef.current.contains(e.target)) {
        setIsUserDropdownOpen(false);
      }
      if (dataMasterRef.current && !dataMasterRef.current.contains(e.target)) {
        setIsDataMasterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const changeTab = (tab) => {
    setActiveTab(tab);
    window.location.hash = tab;
    localStorage.setItem(TAB_STORAGE_KEY, tab);
    setIsMobileMenuOpen(false);
    setIsDataMasterOpen(false);
    setIsProduksiOpen(false);
    setIsMarketingOpen(false);
    setIsMarketplaceOpen(false);
    setIsLaporanOpen(false);
    setIsKeuanganOpen(false);
    setIsGudangJadiOpen(false);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleLogout = async () => {
    setIsUserDropdownOpen(false);
    const confirmed = await showConfirm(
      'Konfirmasi Keluar',
      'Keluar dari sesi administrator template?',
      'Ya, Keluar',
      'Batal'
    );
    if (confirmed) {
      toastSuccess('Berhasil keluar');
    }
  };

  const navItems = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'produk', label: 'Data Produk', icon: Package, badge: totalProdukCount },
    { id: 'kategori', label: 'Kategori Produk', icon: Tag }
  ];

  const { isMobile } = useDeviceType();

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardDesktopView onNavigate={changeTab} />;
      case 'produk':
        return <ProdukDesktopView />;
      case 'kategori':
        return <KategoriDesktopView />;
      case 'kain':
      case 'master_kain':
        return <KainDesktopView />;
      case 'karyawan':
        return <KaryawanDesktopView />;
      case 'pelanggan':
        return <PelangganDesktopView />;
      case 'tahapan_spk':
        return <TahapanSPKDesktopView />;
      case 'hpp_produk':
        return <MasterHPPDesktopView />;
      case 'produksi':
      case 'spk':
        return <SPKDesktopView />;
      case 'marketplace':
      case 'toko':
        return isMobile ? (
          <MarketplaceMobileView onBack={() => changeTab('dashboard')} onNavigate={changeTab} />
        ) : (
          <MarketplaceDesktopView onBack={() => changeTab('dashboard')} onNavigate={changeTab} />
        );
      case 'produk_marketplace':
        return isMobile ? (
          <ProdukMarketplaceMobileView onNavigate={changeTab} />
        ) : (
          <ProdukMarketplaceDesktopView onNavigate={changeTab} />
        );
      case 'pesanan_masuk':
      case 'pesanan':
        return <PesananMasukDesktopView onNavigate={changeTab} />;
      case 'retur_barang':
      case 'retur':
        return <ReturBarangDesktopView onNavigate={changeTab} />;
      case 'penjualan_offline':
      case 'offline':
        return <PenjualanOfflineView onNavigate={changeTab} />;
      case 'keuangan':
      case 'mutasi_kas':
      case 'kas':
        return <KeuanganDesktopView />;
      case 'saldo_marketplace':
      case 'wallet':
        return <SaldoMarketplaceDesktopView />;
      case 'mutasi_barang':
      case 'mutasi_stok':
      case 'mutasi':
        return <MutasiBarangDesktopView />;
      case 'penitipan_barang':
      case 'penitipan':
      case 'konsinyasi':
        return <PenitipanBarangDesktopView />;
      case 'laporan_stok':
      case 'laporan':
        return <LaporanStokDesktopView />;
      case 'laporan_penjualan_cair':
      case 'penjualan_cair':
        return <LaporanPenjualanCairDesktopView />;
      case 'blank':
        return <BlankTemplateDesktopView />;
      default:
        return <ProdukDesktopView />;
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-body)' }}>
      
      {/* TOP BAR NAVIGATION (FIXED & DARK MODE - SLIM & COMPACT) */}
      <header style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        width: '100%',
        zIndex: 1000,
        background: 'linear-gradient(135deg, #090d16 0%, #0f172a 45%, #1e293b 100%)',
        borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.45)',
        backdropFilter: 'blur(12px)',
        overflow: 'visible'
      }}>
        <div style={{
          width: '100%',
          height: '42px',
          padding: '0 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          overflow: 'visible'
        }}>
          
          {/* BRAND LOGO & TITLE (COMPACT) */}
          <div 
            onClick={() => changeTab('dashboard')} 
            style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', flexShrink: 0 }}
          >
            <div style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#38bdf8',
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)'
            }}>
              <Layers size={16} color="#38bdf8" />
            </div>
            <div>
              <div style={{ fontWeight: '800', color: '#ffffff', fontSize: '13px', letterSpacing: '-0.02em', lineHeight: 1.1 }}>
                RUANG MARKET
              </div>
              <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: '700', letterSpacing: '0.01em', lineHeight: 1 }}>
                Sistem Multi-Perusahaan
              </div>
            </div>
          </div>

          {/* COMPANY / TENANT SELECTOR DROPDOWN (DI-HIDDEN SEMENTARA ATAS PERMINTAAN USER) */}
          <div style={{ position: 'relative', display: 'none' }} ref={companyDropdownRef}>
            <button
              type="button"
              onClick={() => setIsCompanyDropdownOpen(!isCompanyDropdownOpen)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                borderRadius: '6px',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                backgroundColor: 'rgba(2, 132, 199, 0.15)',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(2, 132, 199, 0.25)'}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'rgba(2, 132, 199, 0.15)'}
            >
              <Building size={13} color="#38bdf8" />
              <span>{activeCompany.name}</span>
              <span style={{
                fontSize: '9.5px',
                padding: '1px 5px',
                borderRadius: '4px',
                backgroundColor: 'rgba(255, 255, 255, 0.12)',
                color: '#38bdf8',
                fontWeight: '800'
              }}>
                {activeCompany.code}
              </span>
              <ChevronDown size={11} color="#94a3b8" style={{ transform: isCompanyDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
            </button>

            {/* Dropdown Menu List Perusahaan */}
            {isCompanyDropdownOpen && (
              <div style={{
                position: 'absolute',
                left: 0,
                top: '100%',
                marginTop: '6px',
                backgroundColor: '#0f172a',
                borderRadius: '8px',
                border: '1px solid #334155',
                boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)',
                padding: '6px',
                minWidth: '220px',
                zIndex: 3000
              }}>
                <div style={{ padding: '4px 8px 6px 8px', fontSize: '10px', fontWeight: '800', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Pilih Perusahaan Aktif
                </div>
                {companies.map((c) => {
                  const isCurrent = c.code === activeCompany.code;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setActiveCompanyCode(c.code);
                        setActiveCompany(c);
                        setIsCompanyDropdownOpen(false);
                        toastSuccess(`Beralih ke perusahaan: ${c.name}`);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        width: '100%',
                        padding: '7px 8px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: isCurrent ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                        color: isCurrent ? '#38bdf8' : '#cbd5e1',
                        fontSize: '11.5px',
                        fontWeight: isCurrent ? '800' : '600',
                        cursor: 'pointer',
                        textAlign: 'left'
                      }}
                      onMouseEnter={(e) => {
                        if (!isCurrent) e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isCurrent) e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: c.color || '#38bdf8' }} />
                        <div>
                          <div>{c.name}</div>
                          <div style={{ fontSize: '10px', color: '#64748b' }}>Kode: {c.code}</div>
                        </div>
                      </div>
                      {isCurrent && <Check size={14} color="#38bdf8" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* DESKTOP NAV TABS (DARK MODE & SLEEK ACCENTS) */}
          <nav style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            flex: 1,
            marginLeft: '10px',
            overflow: 'visible'
          }} className="desktop-nav-links">
            
            {/* 1. Home */}
            <button
              type="button"
              onClick={() => changeTab('dashboard')}
              style={{
                height: '24px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                padding: '0 8px',
                borderRadius: '5px',
                border: activeTab === 'dashboard' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'dashboard' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: activeTab === 'dashboard' ? '#ffffff' : '#cbd5e1',
                fontSize: '11px',
                fontWeight: activeTab === 'dashboard' ? '800' : '600',
                lineHeight: 1,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
                boxShadow: activeTab === 'dashboard' ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
              }}
              onMouseEnter={(e) => {
                if (activeTab !== 'dashboard') {
                  e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                  e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                  e.currentTarget.style.color = '#ffffff';
                }
              }}
              onMouseLeave={(e) => {
                if (activeTab !== 'dashboard') {
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                  e.currentTarget.style.color = '#cbd5e1';
                }
              }}
            >
              <LayoutDashboard size={13} color={activeTab === 'dashboard' ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
              <span>Home</span>
            </button>

            {/* 2. Data Master (Dropdown with Data Produk) */}
            <div style={{ position: 'relative' }} ref={dataMasterRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsDataMasterOpen(prev => !prev);
                }}
                style={{
                  height: '24px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  padding: '0 8px',
                  borderRadius: '5px',
                  border: (activeTab === 'produk' || activeTab === 'produk_marketplace' || activeTab === 'kategori' || activeTab === 'kain' || activeTab === 'karyawan' || activeTab === 'pelanggan' || activeTab === 'tahapan_spk' || activeTab === 'hpp_produk' || isDataMasterOpen) ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: (activeTab === 'produk' || activeTab === 'produk_marketplace' || activeTab === 'kategori' || activeTab === 'kain' || activeTab === 'karyawan' || activeTab === 'pelanggan' || activeTab === 'tahapan_spk' || activeTab === 'hpp_produk' || isDataMasterOpen) ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                  color: (activeTab === 'produk' || activeTab === 'produk_marketplace' || activeTab === 'kategori' || activeTab === 'kain' || activeTab === 'karyawan' || activeTab === 'pelanggan' || activeTab === 'tahapan_spk' || activeTab === 'hpp_produk' || isDataMasterOpen) ? '#ffffff' : '#cbd5e1',
                  fontSize: '11px',
                  fontWeight: (activeTab === 'produk' || activeTab === 'produk_marketplace' || activeTab === 'kategori' || activeTab === 'kain' || activeTab === 'karyawan' || activeTab === 'pelanggan' || activeTab === 'tahapan_spk' || activeTab === 'hpp_produk' || isDataMasterOpen) ? '800' : '600',
                  lineHeight: 1,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                  boxShadow: (activeTab === 'produk' || activeTab === 'kategori' || activeTab === 'kain' || activeTab === 'karyawan' || activeTab === 'pelanggan' || activeTab === 'tahapan_spk' || activeTab === 'hpp_produk' || isDataMasterOpen) ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== 'produk' && activeTab !== 'produk_marketplace' && activeTab !== 'kategori' && activeTab !== 'kain' && activeTab !== 'karyawan' && activeTab !== 'pelanggan' && activeTab !== 'tahapan_spk' && activeTab !== 'hpp_produk' && !isDataMasterOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                    e.currentTarget.style.color = '#ffffff';
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== 'produk' && activeTab !== 'produk_marketplace' && activeTab !== 'kategori' && activeTab !== 'kain' && activeTab !== 'karyawan' && activeTab !== 'pelanggan' && activeTab !== 'tahapan_spk' && activeTab !== 'hpp_produk' && !isDataMasterOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.color = '#cbd5e1';
                  }
                }}
              >
                <Boxes size={13} color={(activeTab === 'produk' || activeTab === 'produk_marketplace' || activeTab === 'kategori' || activeTab === 'kain' || activeTab === 'karyawan' || activeTab === 'pelanggan' || activeTab === 'tahapan_spk' || activeTab === 'hpp_produk' || isDataMasterOpen) ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
                <span>Data Master</span>
                <ChevronDown 
                  size={11} 
                  color={(activeTab === 'produk' || activeTab === 'produk_marketplace' || activeTab === 'kategori' || activeTab === 'kain' || activeTab === 'karyawan' || activeTab === 'pelanggan' || activeTab === 'tahapan_spk' || activeTab === 'hpp_produk' || isDataMasterOpen) ? '#ffffff' : '#38bdf8'} 
                  style={{ 
                    transform: isDataMasterOpen ? 'rotate(180deg)' : 'none', 
                    transition: 'transform 0.15s ease',
                    marginLeft: '1px'
                  }} 
                />
              </button>

              {/* Data Master Dropdown Popup (Dark Mode) */}
              {isDataMasterOpen && (
                <div style={{
                  position: 'absolute',
                  left: 0,
                  top: '100%',
                  marginTop: '6px',
                  backgroundColor: '#0f172a',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)',
                  padding: '5px',
                  minWidth: '175px',
                  zIndex: 2000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px'
                }}>
                  {/* Submenu 1: Master Produk */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('produk');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'produk' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'produk' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'produk' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'produk') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'produk') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Package size={14} color={activeTab === 'produk' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Master Produk</span>
                  </button>

                  {/* Submenu 2: Produk Marketplace (Tepat di bawah Master Produk) */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('produk_marketplace');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'produk_marketplace' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'produk_marketplace' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'produk_marketplace' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'produk_marketplace') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'produk_marketplace') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <ShoppingBag size={14} color={activeTab === 'produk_marketplace' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Produk Marketplace</span>
                  </button>

                  {/* Submenu 2: Kategori Produk */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('kategori');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'kategori' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'kategori' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'kategori' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'kategori') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'kategori') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Tag size={14} color={activeTab === 'kategori' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Kategori Produk</span>
                  </button>

                  {/* Submenu: Data Kain */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('kain');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'kain' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'kain' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'kain' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'kain') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'kain') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Layers size={14} color={activeTab === 'kain' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Data Kain</span>
                  </button>

                  {/* Submenu 3: Data Karyawan */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('karyawan');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'karyawan' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'karyawan' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'karyawan' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'karyawan') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'karyawan') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Users size={14} color={activeTab === 'karyawan' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Data Karyawan</span>
                  </button>

                  {/* Submenu 5: Data Pelanggan */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('pelanggan');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'pelanggan' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'pelanggan' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'pelanggan' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'pelanggan') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'pelanggan') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <UserCheck size={14} color={activeTab === 'pelanggan' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Data Pelanggan</span>
                  </button>

                  {/* Submenu 6: Master Tahapan SPK */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('tahapan_spk');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'tahapan_spk' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'tahapan_spk' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'tahapan_spk' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'tahapan_spk') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'tahapan_spk') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Layers size={14} color={activeTab === 'tahapan_spk' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Tahapan SPK</span>
                  </button>

                  {/* Submenu 7: Master HPP Produk */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('hpp_produk');
                      setIsDataMasterOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'hpp_produk' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'hpp_produk' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'hpp_produk' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'hpp_produk') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'hpp_produk') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Calculator size={14} color={activeTab === 'hpp_produk' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Master HPP Produk</span>
                  </button>
                </div>
              )}
            </div>

            {/* 3. Produksi (Langsung buka SPK) */}
            <button
              type="button"
              onClick={() => changeTab('spk')}
              style={{
                height: '24px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                padding: '0 8px',
                borderRadius: '5px',
                border: (activeTab === 'spk' || activeTab === 'produksi') ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: (activeTab === 'spk' || activeTab === 'produksi') ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: (activeTab === 'spk' || activeTab === 'produksi') ? '#ffffff' : '#cbd5e1',
                fontSize: '11px',
                fontWeight: (activeTab === 'spk' || activeTab === 'produksi') ? '800' : '600',
                lineHeight: 1,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
                boxShadow: (activeTab === 'spk' || activeTab === 'produksi') ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
              }}
              onMouseEnter={(e) => {
                if (activeTab !== 'spk' && activeTab !== 'produksi') {
                  e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                  e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                  e.currentTarget.style.color = '#ffffff';
                }
              }}
              onMouseLeave={(e) => {
                if (activeTab !== 'spk' && activeTab !== 'produksi') {
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                  e.currentTarget.style.color = '#cbd5e1';
                }
              }}
            >
              <Factory size={13} color={(activeTab === 'spk' || activeTab === 'produksi') ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
              <span>Produksi</span>
            </button>

            {/* 3b. Marketing (Dropdown Menu: Pesanan Masuk & Retur Masuk) */}
            <div style={{ position: 'relative' }} ref={marketingRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMarketingOpen(prev => !prev);
                }}
                style={{
                  height: '24px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  padding: '0 8px',
                  borderRadius: '5px',
                  border: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan' || activeTab === 'retur_barang' || activeTab === 'retur' || activeTab === 'penjualan_offline' || activeTab === 'offline' || isMarketingOpen) ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan' || activeTab === 'retur_barang' || activeTab === 'retur' || activeTab === 'penjualan_offline' || activeTab === 'offline' || isMarketingOpen) ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                  color: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan' || activeTab === 'retur_barang' || activeTab === 'retur' || activeTab === 'penjualan_offline' || activeTab === 'offline' || isMarketingOpen) ? '#ffffff' : '#cbd5e1',
                  fontSize: '11px',
                  fontWeight: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan' || activeTab === 'retur_barang' || activeTab === 'retur' || activeTab === 'penjualan_offline' || activeTab === 'offline' || isMarketingOpen) ? '800' : '600',
                  lineHeight: 1,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                  boxShadow: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan' || activeTab === 'retur_barang' || activeTab === 'retur' || activeTab === 'penjualan_offline' || activeTab === 'offline' || isMarketingOpen) ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== 'pesanan_masuk' && activeTab !== 'pesanan' && activeTab !== 'retur_barang' && activeTab !== 'retur' && activeTab !== 'penjualan_offline' && activeTab !== 'offline' && !isMarketingOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                    e.currentTarget.style.color = '#ffffff';
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== 'pesanan_masuk' && activeTab !== 'pesanan' && activeTab !== 'retur_barang' && activeTab !== 'retur' && activeTab !== 'penjualan_offline' && activeTab !== 'offline' && !isMarketingOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.color = '#cbd5e1';
                  }
                }}
              >
                <Megaphone size={13} color={(activeTab === 'pesanan_masuk' || activeTab === 'pesanan' || activeTab === 'retur_barang' || activeTab === 'retur' || activeTab === 'penjualan_offline' || activeTab === 'offline' || isMarketingOpen) ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
                <span>Marketing</span>
                <ChevronDown 
                  size={11} 
                  color={(activeTab === 'pesanan_masuk' || activeTab === 'pesanan' || activeTab === 'retur_barang' || activeTab === 'retur' || activeTab === 'penjualan_offline' || activeTab === 'offline' || isMarketingOpen) ? '#ffffff' : '#38bdf8'} 
                  style={{ 
                    transform: isMarketingOpen ? 'rotate(180deg)' : 'none', 
                    transition: 'transform 0.15s ease',
                    marginLeft: '1px'
                  }} 
                />
              </button>

              {/* Marketing Dropdown Popup */}
              {isMarketingOpen && (
                <div style={{
                  position: 'absolute',
                  left: 0,
                  top: '100%',
                  marginTop: '6px',
                  backgroundColor: '#0f172a',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)',
                  padding: '5px',
                  minWidth: '170px',
                  zIndex: 2000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px'
                }}>
                  {/* Submenu 1: Pesanan Masuk */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('pesanan_masuk');
                      setIsMarketingOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'pesanan_masuk' && activeTab !== 'pesanan') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'pesanan_masuk' && activeTab !== 'pesanan') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <ShoppingBag size={14} color={(activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Pesanan Masuk</span>
                  </button>

                  {/* Submenu 2: Retur Masuk */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('retur_barang');
                      setIsMarketingOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: (activeTab === 'retur_barang' || activeTab === 'retur') ? 'rgba(239, 68, 68, 0.2)' : 'transparent',
                      color: (activeTab === 'retur_barang' || activeTab === 'retur') ? '#f87171' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: (activeTab === 'retur_barang' || activeTab === 'retur') ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'retur_barang' && activeTab !== 'retur') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'retur_barang' && activeTab !== 'retur') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <RotateCcw size={14} color={(activeTab === 'retur_barang' || activeTab === 'retur') ? '#f87171' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Retur Masuk</span>
                  </button>

                  {/* Submenu 3: Penjualan Offline */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('penjualan_offline');
                      setIsMarketingOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: (activeTab === 'penjualan_offline' || activeTab === 'offline') ? 'rgba(37, 211, 102, 0.2)' : 'transparent',
                      color: (activeTab === 'penjualan_offline' || activeTab === 'offline') ? '#25d366' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: (activeTab === 'penjualan_offline' || activeTab === 'offline') ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'penjualan_offline' && activeTab !== 'offline') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'penjualan_offline' && activeTab !== 'offline') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Send size={14} color={(activeTab === 'penjualan_offline' || activeTab === 'offline') ? '#25d366' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Penjualan Offline</span>
                  </button>
                </div>
              )}
            </div>

            {/* 5. Keuangan (Dropdown Mutasi Kas & Saldo Marketplace) */}
            <div style={{ position: 'relative' }} ref={keuanganRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsKeuanganOpen(prev => !prev);
                }}
                style={{
                  height: '24px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  padding: '0 8px',
                  borderRadius: '5px',
                  border: (activeTab === 'keuangan' || activeTab === 'mutasi_kas' || activeTab === 'saldo_marketplace' || activeTab === 'wallet' || isKeuanganOpen) ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: (activeTab === 'keuangan' || activeTab === 'mutasi_kas' || activeTab === 'saldo_marketplace' || activeTab === 'wallet' || isKeuanganOpen) ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                  color: (activeTab === 'keuangan' || activeTab === 'mutasi_kas' || activeTab === 'saldo_marketplace' || activeTab === 'wallet' || isKeuanganOpen) ? '#ffffff' : '#cbd5e1',
                  fontSize: '11px',
                  fontWeight: (activeTab === 'keuangan' || activeTab === 'mutasi_kas' || activeTab === 'saldo_marketplace' || activeTab === 'wallet' || isKeuanganOpen) ? '800' : '600',
                  lineHeight: 1,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                  boxShadow: (activeTab === 'keuangan' || activeTab === 'mutasi_kas' || activeTab === 'saldo_marketplace' || activeTab === 'wallet' || isKeuanganOpen) ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== 'keuangan' && activeTab !== 'mutasi_kas' && activeTab !== 'saldo_marketplace' && activeTab !== 'wallet' && !isKeuanganOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                    e.currentTarget.style.color = '#ffffff';
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== 'keuangan' && activeTab !== 'mutasi_kas' && activeTab !== 'saldo_marketplace' && activeTab !== 'wallet' && !isKeuanganOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.color = '#cbd5e1';
                  }
                }}
              >
                <DollarSign size={13} color={(activeTab === 'keuangan' || activeTab === 'mutasi_kas' || activeTab === 'saldo_marketplace' || activeTab === 'wallet' || isKeuanganOpen) ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
                <span>Keuangan</span>
                <ChevronDown 
                  size={11} 
                  color={(activeTab === 'keuangan' || activeTab === 'mutasi_kas' || activeTab === 'saldo_marketplace' || activeTab === 'wallet' || isKeuanganOpen) ? '#ffffff' : '#38bdf8'} 
                  style={{ 
                    transform: isKeuanganOpen ? 'rotate(180deg)' : 'none', 
                    transition: 'transform 0.15s ease',
                    marginLeft: '1px'
                  }} 
                />
              </button>

              {/* Keuangan Dropdown Popup */}
              {isKeuanganOpen && (
                <div style={{
                  position: 'absolute',
                  left: 0,
                  top: '100%',
                  marginTop: '6px',
                  backgroundColor: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '8px',
                  padding: '6px',
                  minWidth: '190px',
                  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
                  zIndex: 1000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px'
                }}>
                  {/* Submenu 1: Mutasi Kas */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('keuangan');
                      setIsKeuanganOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: (activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: (activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: (activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'keuangan' && activeTab !== 'mutasi_kas') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'keuangan' && activeTab !== 'mutasi_kas') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <DollarSign size={14} color={(activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Mutasi Kas</span>
                  </button>

                  {/* Submenu 2: Saldo Marketplace */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('saldo_marketplace');
                      setIsKeuanganOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: (activeTab === 'saldo_marketplace' || activeTab === 'wallet') ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: (activeTab === 'saldo_marketplace' || activeTab === 'wallet') ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: (activeTab === 'saldo_marketplace' || activeTab === 'wallet') ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'saldo_marketplace' && activeTab !== 'wallet') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'saldo_marketplace' && activeTab !== 'wallet') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Wallet size={14} color={(activeTab === 'saldo_marketplace' || activeTab === 'wallet') ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Saldo Marketplace</span>
                  </button>
                </div>
              )}
            </div>

            {/* 6. Gudang Jadi (Dropdown: Mutasi Barang & Penitipan Barang) */}
            <div style={{ position: 'relative' }} ref={gudangJadiRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsGudangJadiOpen(prev => !prev);
                }}
                style={{
                  height: '24px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  padding: '0 8px',
                  borderRadius: '5px',
                  border: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen) ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen) ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                  color: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen) ? '#ffffff' : '#cbd5e1',
                  fontSize: '11px',
                  fontWeight: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen) ? '800' : '600',
                  lineHeight: 1,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                  boxShadow: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen) ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
                }}
                onMouseEnter={(e) => {
                  const isActive = activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen;
                  if (!isActive) {
                    e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                    e.currentTarget.style.color = '#ffffff';
                  }
                }}
                onMouseLeave={(e) => {
                  const isActive = activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen;
                  if (!isActive) {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.color = '#cbd5e1';
                  }
                }}
              >
                <Warehouse size={13} color={(activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen) ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
                <span>Gudang Jadi</span>
                <ChevronDown
                  size={12}
                  color={(activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok' || activeTab === 'penitipan_barang' || activeTab === 'penitipan' || isGudangJadiOpen) ? '#ffffff' : '#94a3b8'}
                  style={{
                    transform: isGudangJadiOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.15s ease',
                    marginLeft: '1px'
                  }}
                />
              </button>

              {isGudangJadiOpen && (
                <div style={{
                  position: 'absolute',
                  left: 0,
                  top: '100%',
                  marginTop: '6px',
                  backgroundColor: '#0f172a',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)',
                  padding: '5px',
                  minWidth: '185px',
                  zIndex: 2000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px'
                }}>
                  {/* Submenu 1: Mutasi Barang */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('mutasi_barang');
                      setIsGudangJadiOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok') ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok') ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: (activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok') ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'mutasi_barang' && activeTab !== 'mutasi_stok') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'mutasi_barang' && activeTab !== 'mutasi_stok') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Boxes size={14} color={(activeTab === 'mutasi_barang' || activeTab === 'mutasi_stok') ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Mutasi Barang</span>
                  </button>

                  {/* Submenu 2: Penitipan Barang */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('penitipan_barang');
                      setIsGudangJadiOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: (activeTab === 'penitipan_barang' || activeTab === 'penitipan') ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: (activeTab === 'penitipan_barang' || activeTab === 'penitipan') ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: (activeTab === 'penitipan_barang' || activeTab === 'penitipan') ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'penitipan_barang' && activeTab !== 'penitipan') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'penitipan_barang' && activeTab !== 'penitipan') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Warehouse size={14} color={(activeTab === 'penitipan_barang' || activeTab === 'penitipan') ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Penitipan Barang</span>
                  </button>
                </div>
              )}
            </div>

            {/* 8. Laporan (Dropdown) */}
            <div style={{ position: 'relative' }} ref={laporanRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsLaporanOpen(prev => !prev);
                }}
                style={{
                  height: '24px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  padding: '0 8px',
                  borderRadius: '5px',
                  border: (activeTab === 'laporan_stok' || activeTab === 'laporan_penjualan_cair' || activeTab === 'laporan' || isLaporanOpen) ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: (activeTab === 'laporan_stok' || activeTab === 'laporan_penjualan_cair' || activeTab === 'laporan' || isLaporanOpen) ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                  color: (activeTab === 'laporan_stok' || activeTab === 'laporan_penjualan_cair' || activeTab === 'laporan' || isLaporanOpen) ? '#ffffff' : '#cbd5e1',
                  fontSize: '11px',
                  fontWeight: (activeTab === 'laporan_stok' || activeTab === 'laporan_penjualan_cair' || activeTab === 'laporan' || isLaporanOpen) ? '800' : '600',
                  lineHeight: 1,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                  boxShadow: (activeTab === 'laporan_stok' || activeTab === 'laporan_penjualan_cair' || activeTab === 'laporan' || isLaporanOpen) ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== 'laporan_stok' && activeTab !== 'laporan_penjualan_cair' && activeTab !== 'laporan' && !isLaporanOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                    e.currentTarget.style.color = '#ffffff';
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== 'laporan_stok' && activeTab !== 'laporan_penjualan_cair' && activeTab !== 'laporan' && !isLaporanOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.color = '#cbd5e1';
                  }
                }}
              >
                <FileSpreadsheet size={13} color={(activeTab === 'laporan_stok' || activeTab === 'laporan_penjualan_cair' || activeTab === 'laporan' || isLaporanOpen) ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
                <span>Laporan</span>
                <ChevronDown 
                  size={11} 
                  color={(activeTab === 'laporan_stok' || activeTab === 'laporan_penjualan_cair' || activeTab === 'laporan' || isLaporanOpen) ? '#ffffff' : '#38bdf8'} 
                  style={{ 
                    transform: isLaporanOpen ? 'rotate(180deg)' : 'none', 
                    transition: 'transform 0.15s ease',
                    marginLeft: '1px'
                  }} 
                />
              </button>

              {/* Laporan Dropdown Popup */}
              {isLaporanOpen && (
                <div style={{
                  position: 'absolute',
                  left: 0,
                  top: '100%',
                  marginTop: '6px',
                  backgroundColor: '#0f172a',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)',
                  padding: '5px',
                  minWidth: '185px',
                  zIndex: 2000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px'
                }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('laporan_stok');
                      setIsLaporanOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'laporan_stok' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'laporan_stok' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'laporan_stok' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'laporan_stok') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'laporan_stok') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <FileSpreadsheet size={14} color={activeTab === 'laporan_stok' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Stok Barang</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('laporan_penjualan_cair');
                      setIsLaporanOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'laporan_penjualan_cair' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'laporan_penjualan_cair' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'laporan_penjualan_cair' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'laporan_penjualan_cair') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'laporan_penjualan_cair') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <DollarSign size={14} color={activeTab === 'laporan_penjualan_cair' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Penjualan Cair</span>
                  </button>
                </div>
              )}
            </div>

            {/* 9. Settings (Marketplace & Toko Online) */}
            <div style={{ position: 'relative' }} ref={marketplaceRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMarketplaceOpen(prev => !prev);
                }}
                style={{
                  height: '24px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  padding: '0 8px',
                  borderRadius: '5px',
                  border: (activeTab === 'marketplace' || activeTab === 'toko' || isMarketplaceOpen) ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: (activeTab === 'marketplace' || activeTab === 'toko' || isMarketplaceOpen) ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                  color: (activeTab === 'marketplace' || activeTab === 'toko' || isMarketplaceOpen) ? '#ffffff' : '#cbd5e1',
                  fontSize: '11px',
                  fontWeight: (activeTab === 'marketplace' || activeTab === 'toko' || isMarketplaceOpen) ? '800' : '600',
                  lineHeight: 1,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                  boxShadow: (activeTab === 'marketplace' || activeTab === 'toko' || isMarketplaceOpen) ? '0 0 10px rgba(2, 132, 199, 0.5)' : 'none'
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== 'marketplace' && activeTab !== 'toko' && !isMarketplaceOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                    e.currentTarget.style.color = '#ffffff';
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== 'marketplace' && activeTab !== 'toko' && !isMarketplaceOpen) {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.color = '#cbd5e1';
                  }
                }}
              >
                <Settings size={13} color={(activeTab === 'marketplace' || activeTab === 'toko' || isMarketplaceOpen) ? '#ffffff' : '#38bdf8'} style={{ flexShrink: 0 }} />
                <span>Settings</span>
                <ChevronDown 
                  size={11} 
                  color={(activeTab === 'marketplace' || activeTab === 'toko' || isMarketplaceOpen) ? '#ffffff' : '#38bdf8'} 
                  style={{ 
                    transform: isMarketplaceOpen ? 'rotate(180deg)' : 'none', 
                    transition: 'transform 0.15s ease',
                    marginLeft: '1px'
                  }} 
                />
              </button>

              {/* Marketplace Dropdown Popup */}
              {isMarketplaceOpen && (
                <div style={{
                  position: 'absolute',
                  right: 0,
                  top: '100%',
                  marginTop: '6px',
                  backgroundColor: '#0f172a',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)',
                  padding: '5px',
                  minWidth: '190px',
                  zIndex: 2000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px'
                }}>
                  {/* Submenu: Toko Marketplace */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeTab('marketplace');
                      setIsMarketplaceOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '8px',
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: activeTab === 'marketplace' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                      color: activeTab === 'marketplace' ? '#38bdf8' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: activeTab === 'marketplace' ? '800' : '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (activeTab !== 'marketplace') e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (activeTab !== 'marketplace') e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <Store size={14} color={activeTab === 'marketplace' ? '#38bdf8' : '#94a3b8'} style={{ flexShrink: 0 }} />
                    <span style={{ textAlign: 'left', flex: 1 }}>Toko Marketplace</span>
                  </button>
                </div>
              )}
            </div>

          </nav>

          {/* RIGHT SIDE ACTIONS (DARK MODE) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            
            {/* Realtime Clock Badge (DI-HIDDEN SEMENTARA ATAS PERMINTAAN USER) */}
            <div style={{
              display: 'none',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 8px',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '6px',
              fontSize: '11px',
              color: '#cbd5e1',
              fontWeight: '500'
            }} className="header-clock">
              <Clock size={12} color="#38bdf8" />
              <span>{currentTime}</span>
            </div>

            {/* Fullscreen Button */}
            <button
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Keluar Fullscreen' : 'Layar Penuh'}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                color: '#cbd5e1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.12)';
                e.currentTarget.style.color = '#ffffff';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                e.currentTarget.style.color = '#cbd5e1';
              }}
            >
              {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>

            {/* Switch to Mobile Mode */}
            {onSwitchToMobile && (
              <button
                type="button"
                onClick={onSwitchToMobile}
                title="Buka Tampilan ERP Mobile (Mode HP)"
                style={{
                  height: '28px',
                  padding: '0 8px',
                  borderRadius: '6px',
                  border: '1px solid rgba(56, 189, 248, 0.4)',
                  backgroundColor: 'rgba(56, 189, 248, 0.12)',
                  color: '#38bdf8',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '11px',
                  fontWeight: '700',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <span>📱 Mode Mobile</span>
              </button>
            )}

            {/* Profile Dropdown */}
            <div style={{ position: 'relative' }} ref={userDropdownRef}>
              <button
                onClick={() => setIsUserDropdownOpen(!isUserDropdownOpen)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '3px 8px 3px 4px',
                  borderRadius: '9999px',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => e.currentTarget.style.borderColor = '#38bdf8'}
                onMouseLeave={(e) => e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.12)'}
              >
                <div style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '10px',
                  fontWeight: '800',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.3)'
                }}>
                  AD
                </div>
                <div style={{ textAlign: 'left', lineHeight: 1 }}>
                  <div style={{ fontSize: '11px', fontWeight: '700', color: '#ffffff' }}>Super Admin</div>
                </div>
                <ChevronDown size={12} color="#94a3b8" />
              </button>

              {isUserDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  right: 0,
                  top: '100%',
                  marginTop: '8px',
                  backgroundColor: '#0f172a',
                  borderRadius: '10px',
                  border: '1px solid #334155',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)',
                  width: '210px',
                  padding: '6px',
                  zIndex: 2000
                }}>
                  <div style={{ padding: '8px 12px', borderBottom: '1px solid #1e293b' }}>
                    <div style={{ fontSize: '13px', fontWeight: '700', color: '#ffffff' }}>Administrator</div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>admin@template.local</div>
                    <div style={{ marginTop: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px', color: '#34d399', backgroundColor: 'rgba(16, 185, 129, 0.15)', padding: '2px 6px', borderRadius: '4px', fontWeight: '600' }}>
                      <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: '#10b981' }}></span>
                      Mode Mandiri Aktif
                    </div>
                  </div>

                  <button
                    onClick={handleLogout}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: '#f87171',
                      fontSize: '12px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      textAlign: 'left',
                      marginTop: '4px',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.15)'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                  >
                    <LogOut size={15} />
                    Keluar Sesi
                  </button>
                </div>
              )}
            </div>

            {/* Mobile Hamburger Button */}
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="mobile-hamburger-btn"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '6px',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                display: 'none',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              {isMobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
            </button>

          </div>

        </div>

        {/* MOBILE MENU ACCORDION / DRAWER (DARK MODE) */}
        {isMobileMenuOpen && (
          <div style={{
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            background: '#090d16',
            padding: '12px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px'
          }}>
            {/* 1. Dashboard Utama */}
            <button
              onClick={() => changeTab('dashboard')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '9px 12px',
                borderRadius: '6px',
                border: activeTab === 'dashboard' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'dashboard' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'dashboard' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <LayoutDashboard size={16} color={activeTab === 'dashboard' ? '#ffffff' : '#38bdf8'} />
                <span>Home</span>
              </div>
            </button>

            {/* 2. Data Master Section Header */}
            <div style={{
              fontSize: '10px',
              fontWeight: '700',
              color: '#94a3b8',
              padding: '6px 12px 2px 12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Data Master
            </div>

            {/* 2a. Data Produk (Submenu) */}
            <button
              onClick={() => changeTab('produk')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: activeTab === 'produk' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'produk' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'produk' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Package size={15} color={activeTab === 'produk' ? '#ffffff' : '#38bdf8'} />
              <span>Data Produk</span>
            </button>

            {/* 2b. Kategori Produk (Submenu) */}
            <button
              onClick={() => changeTab('kategori')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: activeTab === 'kategori' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'kategori' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'kategori' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Tag size={15} color={activeTab === 'kategori' ? '#ffffff' : '#38bdf8'} />
              <span>Kategori Produk</span>
            </button>

            {/* 2c. Data Kain (Submenu) */}
            <button
              onClick={() => changeTab('kain')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: activeTab === 'kain' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'kain' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'kain' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Layers size={15} color={activeTab === 'kain' ? '#ffffff' : '#38bdf8'} />
              <span>Data Kain</span>
            </button>

            {/* 2c. Data Karyawan (Submenu) */}
            <button
              onClick={() => changeTab('karyawan')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: activeTab === 'karyawan' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'karyawan' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'karyawan' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Users size={15} color={activeTab === 'karyawan' ? '#ffffff' : '#38bdf8'} />
              <span>Data Karyawan</span>
            </button>

            {/* 2d. Data Pelanggan (Submenu) */}
            <button
              onClick={() => changeTab('pelanggan')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: activeTab === 'pelanggan' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'pelanggan' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'pelanggan' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <UserCheck size={15} color={activeTab === 'pelanggan' ? '#ffffff' : '#38bdf8'} />
              <span>Data Pelanggan</span>
            </button>

            {/* 2e. Master Tahapan SPK (Submenu) */}
            <button
              onClick={() => changeTab('tahapan_spk')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: activeTab === 'tahapan_spk' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'tahapan_spk' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'tahapan_spk' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Layers size={15} color={activeTab === 'tahapan_spk' ? '#ffffff' : '#38bdf8'} />
              <span>Tahapan SPK</span>
            </button>

            {/* 2f. Master HPP Produk (Submenu) */}
            <button
              onClick={() => changeTab('hpp_produk')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: activeTab === 'hpp_produk' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: activeTab === 'hpp_produk' ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: activeTab === 'hpp_produk' ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Calculator size={15} color={activeTab === 'hpp_produk' ? '#ffffff' : '#38bdf8'} />
              <span>Master HPP Produk</span>
            </button>

            {/* 3. Produksi Section Header */}
            <div style={{
              fontSize: '10px',
              fontWeight: '700',
              color: '#94a3b8',
              padding: '8px 12px 2px 12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Produksi
            </div>

            {/* 3a. SPK Produksi */}
            <button
              onClick={() => changeTab('spk')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: (activeTab === 'spk' || activeTab === 'produksi') ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: (activeTab === 'spk' || activeTab === 'produksi') ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: (activeTab === 'spk' || activeTab === 'produksi') ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Factory size={15} color={(activeTab === 'spk' || activeTab === 'produksi') ? '#ffffff' : '#38bdf8'} />
              <span>SPK Produksi</span>
            </button>
            {/* 3b. Marketing Section Mobile */}
            <div style={{
              fontSize: '10px',
              fontWeight: '700',
              color: '#94a3b8',
              padding: '8px 12px 2px 12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Marketing
            </div>
            <button
              onClick={() => changeTab('pesanan_masuk')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: (activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <ShoppingBag size={15} color={(activeTab === 'pesanan_masuk' || activeTab === 'pesanan') ? '#ffffff' : '#38bdf8'} />
              <span>Pesanan Masuk</span>
            </button>
            <button
              onClick={() => changeTab('retur_barang')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: (activeTab === 'retur_barang' || activeTab === 'retur') ? '1px solid #f87171' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: (activeTab === 'retur_barang' || activeTab === 'retur') ? '#ef4444' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: (activeTab === 'retur_barang' || activeTab === 'retur') ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <RotateCcw size={15} color={(activeTab === 'retur_barang' || activeTab === 'retur') ? '#ffffff' : '#f87171'} />
              <span>Retur Masuk</span>
            </button>
            <button
              onClick={() => changeTab('penjualan_offline')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: (activeTab === 'penjualan_offline' || activeTab === 'offline') ? '1px solid #25d366' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: (activeTab === 'penjualan_offline' || activeTab === 'offline') ? '#16a34a' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: (activeTab === 'penjualan_offline' || activeTab === 'offline') ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Send size={15} color={(activeTab === 'penjualan_offline' || activeTab === 'offline') ? '#ffffff' : '#25d366'} />
              <span>Penjualan Offline</span>
            </button>

            {/* 4. Marketplace Section Mobile */}
            <div style={{
              fontSize: '10px',
              fontWeight: '700',
              color: '#94a3b8',
              padding: '8px 12px 2px 12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Settings
            </div>
            <button
              onClick={() => changeTab('marketplace')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: (activeTab === 'marketplace' || activeTab === 'toko') ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: (activeTab === 'marketplace' || activeTab === 'toko') ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: (activeTab === 'marketplace' || activeTab === 'toko') ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Store size={15} color={(activeTab === 'marketplace' || activeTab === 'toko') ? '#ffffff' : '#38bdf8'} />
              <span>Toko Marketplace</span>
            </button>

            {/* 5. Keuangan Section Mobile */}
            <div style={{
              fontSize: '10px',
              fontWeight: '700',
              color: '#94a3b8',
              padding: '8px 12px 2px 12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Keuangan
            </div>
            <button
              onClick={() => changeTab('keuangan')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px 8px 20px',
                borderRadius: '6px',
                border: (activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.08)',
                backgroundColor: (activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: (activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? '800' : '600',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <DollarSign size={15} color={(activeTab === 'keuangan' || activeTab === 'mutasi_kas') ? '#ffffff' : '#38bdf8'} />
              <span>Mutasi Kas Masuk & Keluar</span>
            </button>
          </div>
        )}
      </header>

      {/* MAIN BODY CONTENT */}
      <main style={{ flex: 1, width: '100%', paddingTop: '42px', backgroundColor: 'var(--bg-body)' }}>
        {renderContent()}
      </main>

      {/* FOOTER */}
      <footer style={{
        borderTop: '1px solid #cbd5e1',
        backgroundColor: '#ffffff',
        color: '#64748b',
        fontSize: '12px',
        padding: '10px 16px',
        marginTop: 'auto'
      }}>
        <div style={{
          width: '100%',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px'
        }}>
          <div>
            © {new Date().getFullYear()} Ruang Market. Sistem Manajemen Produk & Toko.
          </div>
          <div>
            Dibuat untuk Jazmanudin27
          </div>
        </div>
      </footer>

    </div>
  );
}
