import React, { useState } from "react";
import AdminLayout from "./components/AdminLayout";
import MobileApp from "./views/mobile/MobileApp";
import GlobalSearchableSelect from "./components/GlobalSearchableSelect";
import { useDeviceType } from "./hooks/useDeviceType";

export default function App() {
  const { isMobile } = useDeviceType(768);
  const [viewMode, setViewMode] = useState(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const urlMode = urlParams.get('mode'); // 'mobile' | 'desktop'
      if (urlMode) return urlMode;
      const saved = localStorage.getItem('ruangmarket_view_mode');
      if (saved) return saved;
    } catch (_) {}
    return 'auto';
  });

  const isEffectiveMobile = viewMode === 'mobile' || (viewMode === 'auto' && isMobile);

  const switchToDesktop = () => {
    setViewMode('desktop');
    try { localStorage.setItem('ruangmarket_view_mode', 'desktop'); } catch (_) {}
  };

  const switchToMobile = () => {
    setViewMode('mobile');
    try { localStorage.setItem('ruangmarket_view_mode', 'mobile'); } catch (_) {}
  };

  return (
    <>
      {isEffectiveMobile ? (
        <MobileApp onSwitchToDesktop={switchToDesktop} />
      ) : (
        <AdminLayout onSwitchToMobile={switchToMobile} />
      )}
      <GlobalSearchableSelect />
    </>
  );
}
