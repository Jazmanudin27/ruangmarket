import React, { useState, useEffect } from "react";
import {
  Store,
  RefreshCw,
  Plus,
  Download,
  ShoppingCart,
  Trash2,
  CheckCircle2,
  Clock,
  ShoppingBag,
} from "lucide-react";
import { toastSuccess, toastError, showConfirm } from "../../utils/alert.util";
import { getActiveCompany } from "../../utils/tenant.util";

const STORAGE_KEY_TOKO = "ruangmarket_connected_stores_v1";

export default function MarketplaceMobileView({ onNavigate }) {
  const [activeCompany, setActiveCompany] = useState(getActiveCompany);
  const [isLoadingStores, setIsLoadingStores] = useState(true);
  const [connectedStores, setConnectedStores] = useState([]);

  // Load stores directly from MySQL database
  const loadStoresFromDb = async () => {
    setIsLoadingStores(true);
    try {
      const res = await fetch("/api/marketplace/stores");
      const json = await res.json();
      if (json.status === "success" && Array.isArray(json.data)) {
        const formatted = json.data.map((d) => ({
          id: d.id,
          company_code: d.company_code || "RSG",
          channel: d.channel,
          channelName:
            d.channelName ||
            (d.channel === "tiktok" ? "TikTok Shop" : "Shopee Marketplace"),
          shopName: d.shopName,
          shopId: d.shopId,
          logo: d.logo,
          cipher: d.cipher,
          accessToken: d.accessToken,
          refreshToken: d.refreshToken,
          expiresAt: d.expiresAt,
          connectedAt: d.connectedAt || "28 Okt 2026",
          lastSyncAt: d.lastSyncAt || "28 Okt 2026",
          status: d.status || "Active (Connected)",
          deliveryType: "DROP_OFF",
          autoSyncStok: Boolean(d.autoSyncStok),
        }));
        setConnectedStores(formatted);
        try {
          localStorage.setItem(STORAGE_KEY_TOKO, JSON.stringify(formatted));
        } catch (_) {}
      }
    } catch (err) {
      console.warn("Gagal memuat daftar toko dari database:", err);
      // Fallback cache
      try {
        const saved = localStorage.getItem(STORAGE_KEY_TOKO);
        if (saved) setConnectedStores(JSON.parse(saved));
      } catch (_) {}
    } finally {
      setIsLoadingStores(false);
    }
  };

  useEffect(() => {
    loadStoresFromDb();
    const handleCompanyChange = () => {
      setActiveCompany(getActiveCompany());
      loadStoresFromDb();
    };
    window.addEventListener("companyChange", handleCompanyChange);
    return () =>
      window.removeEventListener("companyChange", handleCompanyChange);
  }, []);

  const handleDisconnect = async (id, name) => {
    const confirmed = await showConfirm(
      "Putuskan Koneksi Toko",
      `Yakin ingin memutuskan koneksi toko "${name}"?`,
      "Ya, Putuskan",
      "Batal",
    );
    if (confirmed) {
      try {
        const res = await fetch(
          `/api/marketplace/stores/${encodeURIComponent(id)}`,
          {
            method: "DELETE",
          },
        );
        if (res.ok) {
          toastSuccess(`Koneksi toko ${name} diputuskan dari database`);
        }
      } catch (err) {
        console.error("Error disconnecting store:", err);
      }
      await loadStoresFromDb();
    }
  };

  return (
    <div
      style={{
        padding: "12px",
        width: "100%",
        boxSizing: "border-box",
        backgroundColor: "var(--bg-body)",
        minHeight: "100vh",
      }}
    >
      {/* HEADER CARD */}
      <div
        style={{
          background: "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)",
          borderRadius: "12px",
          padding: "14px 16px",
          color: "#ffffff",
          marginBottom: "12px",
          boxShadow: "0 4px 12px rgba(2, 132, 199, 0.25)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "6px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Store size={20} />
            <span style={{ fontSize: "14px", fontWeight: "800" }}>
              Toko Marketplace
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <button
              type="button"
              onClick={loadStoresFromDb}
              disabled={isLoadingStores}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "2px 7px",
                borderRadius: "6px",
                border: "1px solid rgba(255, 255, 255, 0.3)",
                backgroundColor: "rgba(255, 255, 255, 0.15)",
                color: "#ffffff",
                fontSize: "10.5px",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              <RefreshCw
                size={11}
                className={isLoadingStores ? "spin-animate" : ""}
              />
              <span>{isLoadingStores ? "Memuat..." : "Refresh"}</span>
            </button>
            <span
              style={{
                padding: "2px 8px",
                borderRadius: "6px",
                backgroundColor: "rgba(255, 255, 255, 0.25)",
                fontSize: "10px",
                fontWeight: "800",
              }}
            >
              {activeCompany.code}
            </span>
          </div>
        </div>
        <p
          style={{
            margin: "0 0 12px 0",
            fontSize: "11px",
            color: "rgba(255, 255, 255, 0.9)",
          }}
        >
          Koneksi toko aktif dari database MySQL ({connectedStores.length}{" "}
          toko).
        </p>

        <button
          onClick={() => onNavigate && onNavigate("produk_marketplace")}
          style={{
            width: "100%",
            height: "34px",
            borderRadius: "8px",
            border: "none",
            backgroundColor: "#ffffff",
            color: "#0284c7",
            fontSize: "11.5px",
            fontWeight: "800",
            cursor: "pointer",
          }}
        >
          Lihat Katalog Produk Staging →
        </button>
      </div>

      {/* STORE CARDS */}
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {connectedStores.length === 0 ? (
          <div
            style={{
              padding: "40px 16px",
              textAlign: "center",
              backgroundColor: "var(--card-bg)",
              borderRadius: "var(--card-radius)",
              border: "var(--card-border)",
              boxShadow: "var(--card-shadow)",
              color: "#94a3b8",
            }}
          >
            <Store size={36} style={{ margin: "0 auto 8px", opacity: 0.5 }} />
            <div
              style={{ fontWeight: "700", color: "#64748b", fontSize: "13px" }}
            >
              {isLoadingStores
                ? "Memuat data toko dari database..."
                : "Belum ada toko terhubung"}
            </div>
          </div>
        ) : (
          connectedStores.map((item) => (
            <div
              key={item.id}
              style={{
                backgroundColor: "var(--card-bg)",
                borderRadius: "var(--card-radius)",
                border: "var(--card-border)",
                padding: "12px",
                boxShadow: "var(--card-shadow)",
              }}
            >
              {/* Channel badge + status */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "8px",
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "2px 8px",
                    borderRadius: "4px",
                    fontSize: "10.5px",
                    fontWeight: "800",
                    backgroundColor:
                      item.channel === "shopee" ? "#fee2e2" : "#f1f5f9",
                    color: item.channel === "shopee" ? "#dc2626" : "#0f172a",
                  }}
                >
                  <ShoppingBag size={11} />
                  <span>{item.channelName}</span>
                </span>

                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: "12px",
                    fontSize: "10px",
                    fontWeight: "700",
                    backgroundColor: "#dcfce7",
                    color: "#15803d",
                  }}
                >
                  ● {item.status || "Active"}
                </span>
              </div>

              {/* Store Name & ID */}
              <div
                style={{
                  fontWeight: "800",
                  fontSize: "13px",
                  color: "#0f172a",
                  marginBottom: "2px",
                }}
              >
                {item.shopName}
              </div>
              <div
                style={{
                  fontSize: "11px",
                  color: "#64748b",
                  marginBottom: "10px",
                }}
              >
                Shop ID: <code>{item.shopId}</code>
              </div>

              {/* Action buttons */}
              <div
                style={{
                  display: "flex",
                  gap: "6px",
                  borderTop: "1px solid #f1f5f9",
                  paddingTop: "10px",
                }}
              >
                <button
                  onClick={() => onNavigate && onNavigate("produk_marketplace")}
                  style={{
                    flex: 1,
                    height: "32px",
                    borderRadius: "6px",
                    border: "1px solid #bfdbfe",
                    backgroundColor: "#eff6ff",
                    color: "#1d4ed8",
                    fontSize: "11px",
                    fontWeight: "700",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px",
                    cursor: "pointer",
                  }}
                >
                  <Download size={12} />
                  <span>Tarik Produk</span>
                </button>

                <button
                  onClick={() => handleDisconnect(item.id, item.shopName)}
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "6px",
                    border: "1px solid #fecaca",
                    backgroundColor: "#fff5f5",
                    color: "#dc2626",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
