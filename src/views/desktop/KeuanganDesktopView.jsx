import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Minus,
  Search,
  Filter,
  Edit3,
  Trash2,
  X,
  Save,
  RotateCw,
  Download,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Wallet,
  Activity,
  Landmark,
  FileText,
  Settings,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Hash,
  Tag,
  AlignLeft,
  CheckCircle2
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { showConfirm, toastSuccess, toastError } from '../../utils/alert.util';
import { getActiveCompany } from '../../utils/tenant.util';
import { KATEGORI_MUTASI_DEFAULT, BANK_DEFAULT } from '../../data/initialKeuangan';

const KATEGORI_STORAGE_KEY = 'ruangmarket_kategori_keuangan_v1';

function formatRupiah(val) {
  const num = Number(val || 0);
  if (num < 0) return '-Rp ' + Math.abs(num).toLocaleString('id-ID');
  return 'Rp ' + num.toLocaleString('id-ID');
}

function formatNominalPlain(val) {
  return Number(val || 0).toLocaleString('id-ID');
}

function parseInputRibuan(val) {
  const digits = String(val || '').replace(/\D/g, '');
  if (!digits) return '';
  const num = parseInt(digits, 10);
  return num > 0 ? String(num) : '';
}

function formatInputRibuan(val) {
  const clean = parseInputRibuan(val);
  if (!clean) return '';
  return Number(clean).toLocaleString('id-ID');
}

function formatDateSlash(isoDate) {
  if (!isoDate) return '-';
  const clean = String(isoDate).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatDateMedium(isoDate) {
  if (!isoDate) return '-';
  const d = new Date(String(isoDate).slice(0, 10) + 'T00:00:00');
  if (isNaN(d.getTime())) return String(isoDate);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getDefaultMonthStart() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function KeuanganDesktopView() {
  const [activeCompany, setActiveCompany] = useState(getActiveCompany);

  useEffect(() => {
    const handleCompanyChange = () => setActiveCompany(getActiveCompany());
    window.addEventListener('company_changed', handleCompanyChange);
    return () => window.removeEventListener('company_changed', handleCompanyChange);
  }, []);

  const [mutasiList, setMutasiList] = useState([]);
  const [bankList, setBankList] = useState(BANK_DEFAULT);
  const [kategoriList, setKategoriList] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // Filters
  const [filterTglAwal, setFilterTglAwal] = useState(getDefaultMonthStart);
  const [filterTglAkhir, setFilterTglAkhir] = useState(getTodayIso);
  const [filterBank, setFilterBank] = useState('Semua');
  const [filterKategori, setFilterKategori] = useState('Semua');
  const [activeFilterTab, setActiveFilterTab] = useState('semua'); // 'semua' | 'masuk' | 'keluar' | 'transfer'
  const [search, setSearch] = useState('');

  // Pagination & Summary
  const [currentPage, setCurrentPage] = useState(1);
  const [entriesPerPage, setEntriesPerPage] = useState(25);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summaryCounts, setSummaryCounts] = useState({
    total_transaksi: 0,
    saldo_awal: 0,
    total_masuk: 0,
    count_masuk: 0,
    total_keluar: 0,
    count_keluar: 0,
    arus_kas_bersih: 0,
    saldo_akhir: 0
  });

  // Modals
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isKategoriModalOpen, setIsKategoriModalOpen] = useState(false);
  const [editingKategoriId, setEditingKategoriId] = useState(null);
  const [kategoriForm, setKategoriForm] = useState({ nama_kategori: '', jenis_mutasi: 'semua' });

  const initialForm = {
    tanggal: getTodayIso(),
    no_bukti: '',
    kode_bank: 'KAS TUNAI',
    jumlah: '',
    keterangan: '',
    jenis_mutasi: 'masuk',
    kategori: 'Penjualan Offline'
  };
  const [formData, setFormData] = useState(initialForm);

  const [transferForm, setTransferForm] = useState({
    tanggal: getTodayIso(),
    no_bukti: '',
    dari_akun: '',
    ke_akun: '',
    jumlah: '',
    keterangan: ''
  });

  const loadKategori = useCallback(async () => {
    try {
      const res = await fetch(`/api/keuangan/kategori?kode_perusahaan=${activeCompany?.code || 'RSG'}`);
      if (res.ok) {
        const json = await res.json();
        if (json.status === 'success' && Array.isArray(json.data) && json.data.length > 0) {
          setKategoriList(json.data);
          try { localStorage.setItem(KATEGORI_STORAGE_KEY, JSON.stringify(json.data)); } catch (_) {}
          return;
        }
      }
    } catch (_) {}

    try {
      const saved = localStorage.getItem(KATEGORI_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setKategoriList(parsed);
          return;
        }
      }
    } catch (_) {}

    setKategoriList(KATEGORI_MUTASI_DEFAULT.map((name, i) => ({
      id: i + 1,
      nama_kategori: name,
      jenis_mutasi: 'semua'
    })));
  }, [activeCompany?.code]);

  const loadMutasi = useCallback(async (targetPage = currentPage, targetLimit = entriesPerPage, overrides = {}) => {
    setIsLoading(true);
    try {
      const pTglAwal = overrides.tgl_awal !== undefined ? overrides.tgl_awal : filterTglAwal;
      const pTglAkhir = overrides.tgl_akhir !== undefined ? overrides.tgl_akhir : filterTglAkhir;
      const pBank = overrides.kode_bank !== undefined ? overrides.kode_bank : filterBank;
      const pKat = overrides.kategori !== undefined ? overrides.kategori : filterKategori;
      const pJenis = overrides.jenis_mutasi !== undefined ? overrides.jenis_mutasi : activeFilterTab;
      const pSearch = overrides.search !== undefined ? overrides.search : search;

      const params = new URLSearchParams();
      if (activeCompany?.code) params.set('kode_perusahaan', activeCompany.code);
      if (pJenis && pJenis !== 'semua') params.set('jenis_mutasi', pJenis);
      if (pBank && pBank !== 'Semua') params.set('kode_bank', pBank);
      if (pKat && pKat !== 'Semua') params.set('kategori', pKat);
      if (pTglAwal) params.set('tgl_awal', pTglAwal);
      if (pTglAkhir) params.set('tgl_akhir', pTglAkhir);
      if (pSearch && pSearch.trim()) params.set('search', pSearch.trim());
      params.set('page', String(targetPage));
      params.set('limit', String(targetLimit));

      const res = await fetch(`/api/keuangan/mutasi?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        if (json.status === 'success' && Array.isArray(json.data)) {
          setMutasiList(json.data);
          if (Array.isArray(json.accounts) && json.accounts.length > 0) {
            setBankList(prev => Array.from(new Set([...json.accounts, ...prev])));
          }
          if (json.pagination) {
            setTotalRows(json.pagination.total || 0);
            setTotalPages(json.pagination.total_pages || 1);
            setCurrentPage(json.pagination.page || targetPage);
          }
          if (json.summary) {
            setSummaryCounts(json.summary);
          }
          setIsLoading(false);
          return;
        }
      }
      setMutasiList([]);
    } catch (err) {
      console.warn('Gagal memuat mutasi kas:', err.message);
      setMutasiList([]);
    } finally {
      setIsLoading(false);
    }
  }, [activeCompany?.code, currentPage, entriesPerPage, filterTglAwal, filterTglAkhir, filterBank, filterKategori, activeFilterTab, search]);

  useEffect(() => {
    loadKategori();
  }, [loadKategori]);

  useEffect(() => {
    loadMutasi(currentPage, entriesPerPage);
  }, [activeCompany?.code, currentPage, entriesPerPage, activeFilterTab, filterBank, filterKategori, filterTglAwal, filterTglAkhir]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadMutasi(1, entriesPerPage);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const generateNoBukti = (jenis, tgl) => {
    const prefix = jenis === 'transfer' ? 'TRF' : (jenis === 'keluar' ? 'EXP' : 'INC');
    const dateStr = (tgl || getTodayIso()).replace(/-/g, '');
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `${prefix}-${dateStr}-${rand}`;
  };

  const handleResetFilters = () => {
    const start = getDefaultMonthStart();
    const end = getTodayIso();
    setFilterTglAwal(start);
    setFilterTglAkhir(end);
    setFilterBank('Semua');
    setFilterKategori('Semua');
    setActiveFilterTab('semua');
    setSearch('');
    setCurrentPage(1);
    loadMutasi(1, entriesPerPage, {
      tgl_awal: start,
      tgl_akhir: end,
      kode_bank: 'Semua',
      kategori: 'Semua',
      jenis_mutasi: 'semua',
      search: ''
    });
  };

  const handleOpenAdd = (defaultJenis = 'masuk') => {
    setEditingId(null);
    const today = getTodayIso();
    const matchingCat = kategoriList.find(k =>
      k.jenis_mutasi === defaultJenis || k.jenis_mutasi === 'semua'
    );
    setFormData({
      ...initialForm,
      tanggal: today,
      jenis_mutasi: defaultJenis,
      kode_bank: bankList[0] || 'KAS TUNAI',
      no_bukti: generateNoBukti(defaultJenis, today),
      kategori: matchingCat?.nama_kategori || (defaultJenis === 'masuk' ? 'Penjualan Offline' : 'Biaya Produksi')
    });
    setIsFormModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    const cleanNominal = item.jumlah ? String(Math.round(Number(item.jumlah))) : '';
    if (String(item.jenis_mutasi || '').toLowerCase() === 'transfer') {
      setTransferForm({
        tanggal: item.tanggal ? String(item.tanggal).slice(0, 10) : getTodayIso(),
        no_bukti: item.no_bukti || '',
        dari_akun: item.kode_bank || '',
        ke_akun: item.tujuan_bank || '',
        jumlah: cleanNominal,
        keterangan: item.keterangan || ''
      });
      setEditingId(item.id);
      setIsTransferModalOpen(true);
      return;
    }
    setEditingId(item.id);
    setFormData({
      tanggal: item.tanggal ? String(item.tanggal).slice(0, 10) : getTodayIso(),
      no_bukti: item.no_bukti || '',
      kode_bank: item.kode_bank || 'KAS TUNAI',
      jumlah: cleanNominal,
      keterangan: item.keterangan || '',
      jenis_mutasi: (item.jenis_mutasi || 'masuk').toLowerCase(),
      kategori: item.kategori || 'Umum'
    });
    setIsFormModalOpen(true);
  };

  const handleOpenTransferModal = () => {
    setEditingId(null);
    const firstAcc = bankList[0] || 'KAS TUNAI';
    const secondAcc = bankList.find(b => b !== firstAcc) || '';
    setTransferForm({
      tanggal: getTodayIso(),
      no_bukti: '',
      dari_akun: firstAcc,
      ke_akun: secondAcc,
      jumlah: '',
      keterangan: ''
    });
    setIsTransferModalOpen(true);
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    if (!formData.tanggal) {
      toastError('Tanggal transaksi wajib diisi!');
      return;
    }
    if (!formData.jumlah || Number(formData.jumlah) <= 0) {
      toastError('Nominal transaksi harus lebih besar dari 0!');
      return;
    }

    const payload = {
      id: editingId || null,
      kode_perusahaan: activeCompany?.code || 'RSG',
      tanggal: formData.tanggal,
      no_bukti: (formData.no_bukti || '').trim() || generateNoBukti(formData.jenis_mutasi, formData.tanggal),
      kode_bank: (formData.kode_bank || 'KAS TUNAI').trim(),
      jumlah: Math.abs(Number(formData.jumlah)),
      keterangan: (formData.keterangan || '').trim(),
      jenis_mutasi: formData.jenis_mutasi,
      kategori: (formData.kategori || 'Umum').trim()
    };

    try {
      const res = await fetch('/api/keuangan/mutasi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal menyimpan mutasi');
      }
      toastSuccess(editingId ? 'Mutasi keuangan berhasil diperbarui!' : 'Mutasi keuangan berhasil dicatat!');
      setIsFormModalOpen(false);
      await loadMutasi(currentPage, entriesPerPage);
    } catch (err) {
      toastError('Gagal menyimpan: ' + err.message);
    }
  };

  const handleSubmitTransfer = async (e) => {
    e.preventDefault();
    if (!transferForm.dari_akun || !transferForm.ke_akun) {
      toastError('Akun asal dan akun tujuan wajib dipilih!');
      return;
    }
    if (transferForm.dari_akun === transferForm.ke_akun) {
      toastError('Akun asal dan akun tujuan tidak boleh sama!');
      return;
    }
    if (!transferForm.jumlah || Number(transferForm.jumlah) <= 0) {
      toastError('Nominal transfer harus lebih besar dari 0!');
      return;
    }

    try {
      const url = editingId ? '/api/keuangan/mutasi' : '/api/keuangan/transfer';
      const payload = editingId
        ? {
            id: editingId,
            kode_perusahaan: activeCompany?.code || 'RSG',
            tanggal: transferForm.tanggal,
            no_bukti: transferForm.no_bukti,
            kode_bank: transferForm.dari_akun,
            tujuan_bank: transferForm.ke_akun,
            jumlah: Math.abs(Number(transferForm.jumlah)),
            keterangan: transferForm.keterangan || `Pindah dana dari ${transferForm.dari_akun} ke ${transferForm.ke_akun}`,
            jenis_mutasi: 'transfer',
            kategori: 'Transfer Internal'
          }
        : {
            kode_perusahaan: activeCompany?.code || 'RSG',
            tanggal: transferForm.tanggal,
            no_bukti: transferForm.no_bukti,
            dari_akun: transferForm.dari_akun,
            ke_akun: transferForm.ke_akun,
            jumlah: Math.abs(Number(transferForm.jumlah)),
            keterangan: transferForm.keterangan
          };

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || 'Gagal mencatat transfer dana');
      }
      toastSuccess(editingId ? 'Transfer dana diperbarui!' : 'Transfer dana internal berhasil dicatat!');
      setIsTransferModalOpen(false);
      setEditingId(null);
      await loadMutasi(currentPage, entriesPerPage);
    } catch (err) {
      toastError('Gagal transfer dana: ' + err.message);
    }
  };

  const handleDelete = async (item) => {
    const confirmed = await showConfirm(
      'Hapus Mutasi Keuangan?',
      `Hapus transaksi ${item.no_bukti} (${formatRupiah(item.jumlah)})? Tindakan ini tidak dapat dibatalkan.`,
      'Ya, Hapus',
      'Batal'
    );
    if (!confirmed) return;

    try {
      const res = await fetch(`/api/keuangan/mutasi?id=${item.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Gagal menghapus di database');
      toastSuccess(`Mutasi ${item.no_bukti} berhasil dihapus.`);
      await loadMutasi(currentPage, entriesPerPage);
    } catch (err) {
      toastError(err.message);
    }
  };

  const handleSaveKategori = async (e) => {
    e.preventDefault();
    const nama = (kategoriForm.nama_kategori || '').trim();
    if (!nama) {
      toastError('Nama kategori wajib diisi!');
      return;
    }
    try {
      const res = await fetch('/api/keuangan/kategori', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingKategoriId || null,
          kode_perusahaan: activeCompany?.code || 'RSG',
          nama_kategori: nama,
          jenis_mutasi: kategoriForm.jenis_mutasi || 'semua'
        })
      });
      if (!res.ok) throw new Error('Gagal menyimpan kategori');
      toastSuccess(editingKategoriId ? 'Kategori diperbarui!' : 'Kategori baru ditambahkan!');
      setEditingKategoriId(null);
      setKategoriForm({ nama_kategori: '', jenis_mutasi: 'semua' });
      await loadKategori();
    } catch (err) {
      toastError(err.message);
    }
  };

  const handleDeleteKategori = async (kat) => {
    const confirmed = await showConfirm(
      'Hapus Kategori?',
      `Yakin ingin menghapus kategori "${kat.nama_kategori}"?`,
      'Ya, Hapus',
      'Batal'
    );
    if (!confirmed) return;
    try {
      await fetch(`/api/keuangan/kategori?id=${kat.id}`, { method: 'DELETE' });
      toastSuccess(`Kategori "${kat.nama_kategori}" dihapus.`);
      await loadKategori();
    } catch (_) {}
  };

  const handleExportExcel = () => {
    if (mutasiList.length === 0) {
      toastError('Tidak ada data mutasi untuk diekspor!');
      return;
    }
    const exportRows = mutasiList.map((m, idx) => {
      const dir = m.display_direction || m.jenis_mutasi;
      return {
        No: (currentPage - 1) * entriesPerPage + idx + 1,
        'No Bukti': m.no_bukti,
        Tanggal: formatDateSlash(m.tanggal),
        Akun: m.kode_bank,
        Kategori: m.kategori,
        Keterangan: m.keterangan || '-',
        'Masuk (Rp)': dir === 'masuk' ? Number(m.jumlah) : 0,
        'Keluar (Rp)': dir === 'keluar' ? Number(m.jumlah) : 0,
        'Saldo Berjalan (Rp)': Number(m.saldo_berjalan || 0)
      };
    });
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Mutasi Keuangan');
    XLSX.writeFile(wb, `Mutasi_Keuangan_${activeCompany?.code || 'RSG'}_${getTodayIso()}.xlsx`);
    toastSuccess('Data mutasi berhasil diekspor!');
  };

  const handlePrintLaporan = () => {
    const win = window.open('', '_blank', 'width=1000,height=720');
    if (!win) {
      toastError('Pop-up diblokir browser. Izinkan pop-up untuk mencetak laporan.');
      return;
    }
    const rowsHtml = mutasiList.map((m, idx) => {
      const dir = m.display_direction || m.jenis_mutasi;
      const masukTxt = dir === 'masuk' ? `+ ${formatNominalPlain(m.jumlah)}` : '-';
      const keluarTxt = dir === 'keluar' ? `- ${formatNominalPlain(m.jumlah)}` : '-';
      return `
        <tr>
          <td style="text-align:center">${(currentPage - 1) * entriesPerPage + idx + 1}</td>
          <td><b>${m.no_bukti || '-'}</b><br/><small>${formatDateSlash(m.tanggal)} • ${m.kode_bank || '-'}</small></td>
          <td>${m.kategori || '-'}</td>
          <td>${m.keterangan || '-'}</td>
          <td style="text-align:right;color:#15803d;font-weight:bold">${masukTxt}</td>
          <td style="text-align:right;color:#dc2626;font-weight:bold">${keluarTxt}</td>
          <td style="text-align:right;font-weight:bold">${formatRupiah(m.saldo_berjalan)}</td>
        </tr>
      `;
    }).join('');

    win.document.write(`
      <html>
        <head>
          <title>Laporan Mutasi Keuangan</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 20px; color: #0f172a; font-size: 12px; }
            h2 { margin: 0 0 4px 0; }
            .meta { color: #64748b; margin-bottom: 14px; }
            .kpi { display: flex; gap: 10px; margin-bottom: 16px; }
            .kpi-box { flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; }
            .kpi-lbl { font-size: 10px; font-weight: bold; color: #64748b; }
            .kpi-val { font-size: 14px; font-weight: bold; margin-top: 2px; }
            table { width: 100%; border-collapse: collapse; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
            th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; }
          </style>
        </head>
        <body>
          <h2>Buku Mutasi Kas &amp; Keuangan (${activeCompany?.code || 'RSG'})</h2>
          <div class="meta">Periode: ${formatDateMedium(filterTglAwal)} s/d ${formatDateMedium(filterTglAkhir)} • Akun: ${filterBank} • Kategori: ${filterKategori}</div>
          <div class="kpi">
            <div class="kpi-box"><div class="kpi-lbl">SALDO AWAL</div><div class="kpi-val">${formatRupiah(summaryCounts.saldo_awal)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">TOTAL MASUK</div><div class="kpi-val" style="color:#16a34a">+ ${formatRupiah(summaryCounts.total_masuk)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">TOTAL KELUAR</div><div class="kpi-val" style="color:#dc2626">- ${formatRupiah(summaryCounts.total_keluar)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">ARUS KAS BERSIH</div><div class="kpi-val">${formatRupiah(summaryCounts.arus_kas_bersih)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">SALDO AKHIR</div><div class="kpi-val" style="color:#2563eb">${formatRupiah(summaryCounts.saldo_akhir)}</div></div>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:35px">NO</th>
                <th>TRANSAKSI &amp; AKUN</th>
                <th>KATEGORI</th>
                <th>KETERANGAN</th>
                <th style="text-align:right">MASUK</th>
                <th style="text-align:right">KELUAR</th>
                <th style="text-align:right">SALDO BERJALAN</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="7" style="text-align:center">Tidak ada transaksi</td></tr>'}</tbody>
          </table>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const arusKas = Number(summaryCounts.arus_kas_bersih || 0);
  const startEntry = totalRows === 0 ? 0 : (currentPage - 1) * entriesPerPage + 1;
  const endEntry = Math.min(currentPage * entriesPerPage, totalRows);

  return (
    <div style={{ width: '100%', maxWidth: '100%', padding: '14px 20px 28px 20px', boxSizing: 'border-box', backgroundColor: 'var(--bg-body)', minHeight: 'calc(100vh - 54px)' }}>
      {/* 1. HEADER RINGAN + 5 TOMBOL AKSI */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px',
        marginBottom: '14px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
          <FileText size={20} color="#2563eb" />
          <h1 style={{ margin: 0, fontSize: '18.5px', fontWeight: '800', color: '#0f172a', letterSpacing: '-0.02em' }}>
            Mutasi Keuangan
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => loadMutasi(currentPage, entriesPerPage)}
            style={{
              height: '34px',
              padding: '0 13px',
              borderRadius: '7px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '12px',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <RotateCw size={13} className={isLoading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handlePrintLaporan}
            style={{
              height: '34px',
              padding: '0 13px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: '#1e293b',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Printer size={13} />
            <span>Cetak Laporan</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenAdd('masuk')}
            style={{
              height: '34px',
              padding: '0 13px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: '#16a34a',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer'
            }}
          >
            <Plus size={14} />
            <span>Input Pemasukan</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenAdd('keluar')}
            style={{
              height: '34px',
              padding: '0 13px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: '#dc2626',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer'
            }}
          >
            <Minus size={14} />
            <span>Input Pengeluaran</span>
          </button>

          <button
            type="button"
            onClick={handleOpenTransferModal}
            style={{
              height: '34px',
              padding: '0 13px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: '#d97706',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <ArrowLeftRight size={13} />
            <span>Transfer Dana</span>
          </button>
        </div>
      </div>

      {/* 2. 5 KARTU KPI BERBINGKAI WARNA */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        gap: '12px',
        marginBottom: '12px'
      }}>
        {/* 1. SALDO AWAL */}
        <div style={{
          backgroundColor: 'var(--card-bg)',
          border: '1.5px solid #94a3b8',
          borderRadius: 'var(--card-radius)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          boxShadow: 'var(--card-shadow)'
        }}>
          <div>
            <div style={{ fontSize: '10px', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>
              SALDO AWAL
            </div>
            <div style={{ fontSize: '19px', fontWeight: '900', color: '#0f172a', margin: '3px 0 2px 0', letterSpacing: '-0.02em' }}>
              {formatRupiah(summaryCounts.saldo_awal)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>
              Per {filterTglAwal ? formatDateSlash(filterTglAwal) : 'Awal'}
            </div>
          </div>
          <Wallet size={28} color="#e2e8f0" strokeWidth={1.6} style={{ flexShrink: 0 }} />
        </div>

        {/* 2. TOTAL UANG MASUK */}
        <div style={{
          backgroundColor: 'var(--card-bg)',
          border: '1.5px solid #16a34a',
          borderRadius: 'var(--card-radius)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          boxShadow: 'var(--card-shadow)'
        }}>
          <div>
            <div style={{ fontSize: '10px', fontWeight: '800', color: '#15803d', textTransform: 'uppercase' }}>
              TOTAL UANG MASUK
            </div>
            <div style={{ fontSize: '19px', fontWeight: '900', color: '#16a34a', margin: '3px 0 2px 0', letterSpacing: '-0.02em' }}>
              + {formatRupiah(summaryCounts.total_masuk)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>
              {summaryCounts.count_masuk || 0} Transaksi Masuk
            </div>
          </div>
          <ArrowDownLeft size={28} color="#dcfce7" strokeWidth={1.8} style={{ flexShrink: 0 }} />
        </div>

        {/* 3. TOTAL UANG KELUAR */}
        <div style={{
          backgroundColor: 'var(--card-bg)',
          border: '1.5px solid #dc2626',
          borderRadius: 'var(--card-radius)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          boxShadow: 'var(--card-shadow)'
        }}>
          <div>
            <div style={{ fontSize: '10px', fontWeight: '800', color: '#b91c1c', textTransform: 'uppercase' }}>
              TOTAL UANG KELUAR
            </div>
            <div style={{ fontSize: '19px', fontWeight: '900', color: '#dc2626', margin: '3px 0 2px 0', letterSpacing: '-0.02em' }}>
              - {formatRupiah(summaryCounts.total_keluar)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>
              {summaryCounts.count_keluar || 0} Transaksi Keluar
            </div>
          </div>
          <ArrowUpRight size={28} color="#fee2e2" strokeWidth={1.8} style={{ flexShrink: 0 }} />
        </div>

        {/* 4. ARUS KAS BERSIH */}
        <div style={{
          backgroundColor: 'var(--card-bg)',
          border: `1.5px solid ${arusKas >= 0 ? '#16a34a' : '#dc2626'}`,
          borderRadius: 'var(--card-radius)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          boxShadow: 'var(--card-shadow)'
        }}>
          <div>
            <div style={{ fontSize: '10px', fontWeight: '800', color: arusKas >= 0 ? '#15803d' : '#b91c1c', textTransform: 'uppercase' }}>
              ARUS KAS BERSIH
            </div>
            <div style={{ fontSize: '19px', fontWeight: '900', color: arusKas >= 0 ? '#16a34a' : '#dc2626', margin: '3px 0 2px 0', letterSpacing: '-0.02em' }}>
              {arusKas >= 0 ? `+${formatRupiah(arusKas)}` : formatRupiah(arusKas)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>
              Masuk dikurangi Keluar
            </div>
          </div>
          <Activity size={28} color="#e2e8f0" strokeWidth={1.6} style={{ flexShrink: 0 }} />
        </div>

        {/* 5. SALDO AKHIR PERIODE */}
        <div style={{
          backgroundColor: 'var(--card-bg)',
          border: '1.5px solid #2563eb',
          borderRadius: 'var(--card-radius)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          boxShadow: 'var(--card-shadow)'
        }}>
          <div>
            <div style={{ fontSize: '10px', fontWeight: '800', color: '#1d4ed8', textTransform: 'uppercase' }}>
              SALDO AKHIR PERIODE
            </div>
            <div style={{ fontSize: '19px', fontWeight: '900', color: '#2563eb', margin: '3px 0 2px 0', letterSpacing: '-0.02em' }}>
              {formatRupiah(summaryCounts.saldo_akhir)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>
              Per {filterTglAkhir ? formatDateSlash(filterTglAkhir) : 'Sekarang'}
            </div>
          </div>
          <Landmark size={28} color="#e2e8f0" strokeWidth={1.6} style={{ flexShrink: 0 }} />
        </div>
      </div>

      {/* 3. BAR FILTER 1 BARIS BERLABEL */}
      <div style={{
        backgroundColor: 'var(--card-bg)',
        border: 'var(--card-border)',
        borderRadius: 'var(--card-radius)',
        padding: '12px 14px',
        marginBottom: '12px',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
        gap: '10px',
        alignItems: 'end',
        boxShadow: 'var(--card-shadow)'
      }}>
        <div>
          <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>
            Dari Tanggal
          </label>
          <input
            type="date"
            value={filterTglAwal}
            onChange={(e) => { setFilterTglAwal(e.target.value); setCurrentPage(1); }}
            style={{ width: '100%', height: '34px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', boxSizing: 'border-box', backgroundColor: '#ffffff' }}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>
            Sampai Tanggal
          </label>
          <input
            type="date"
            value={filterTglAkhir}
            onChange={(e) => { setFilterTglAkhir(e.target.value); setCurrentPage(1); }}
            style={{ width: '100%', height: '34px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', boxSizing: 'border-box', backgroundColor: '#ffffff' }}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>
            Akun Kas / Bank
          </label>
          <select
            value={filterBank}
            onChange={(e) => { setFilterBank(e.target.value); setCurrentPage(1); }}
            style={{ width: '100%', height: '34px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', backgroundColor: '#ffffff' }}
          >
            <option value="Semua">Semua Akun Kas/Bank</option>
            {bankList.map((b, i) => (
              <option key={i} value={b}>{b}</option>
            ))}
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>
            Kategori Keuangan
          </label>
          <select
            value={filterKategori}
            onChange={(e) => { setFilterKategori(e.target.value); setCurrentPage(1); }}
            style={{ width: '100%', height: '34px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', backgroundColor: '#ffffff' }}
          >
            <option value="Semua">Semua Kategori</option>
            {kategoriList.map((k, i) => (
              <option key={k.id || i} value={k.nama_kategori}>{k.nama_kategori}</option>
            ))}
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>
            Arah Mutasi
          </label>
          <select
            value={activeFilterTab}
            onChange={(e) => { setActiveFilterTab(e.target.value); setCurrentPage(1); }}
            style={{ width: '100%', height: '34px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', backgroundColor: '#ffffff' }}
          >
            <option value="semua">Semua (Masuk/Keluar)</option>
            <option value="masuk">Uang Masuk</option>
            <option value="keluar">Uang Keluar</option>
            <option value="transfer">Transfer Internal</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            onClick={() => loadMutasi(1, entriesPerPage)}
            style={{
              flex: 1,
              height: '34px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#1e293b',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              cursor: 'pointer'
            }}
          >
            <Filter size={13} />
            <span>Filter</span>
          </button>
          <button
            type="button"
            onClick={handleResetFilters}
            title="Reset Filter Periode & Akun"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0
            }}
          >
            <RotateCw size={14} />
          </button>
        </div>
      </div>

      {/* 4. TABEL BUKU MUTASI KAS & KEUANGAN */}
      <div style={{
        backgroundColor: 'var(--card-bg)',
        border: 'var(--card-border)',
        borderRadius: 'var(--card-radius)',
        overflow: 'hidden',
        boxShadow: 'var(--card-shadow)'
      }}>
        {/* Table Card Header */}
        <div style={{
          padding: '10px 14px',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          backgroundColor: '#ffffff'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={15} color="#475569" />
            <span style={{ fontSize: '13px', fontWeight: '800', color: '#0f172a' }}>
              Buku Mutasi Kas &amp; Keuangan: {formatDateMedium(filterTglAwal)} s/d {formatDateMedium(filterTglAkhir)}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', width: '210px' }}>
              <Search size={12} color="#94a3b8" style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no bukti / ket..."
                style={{ width: '100%', height: '27px', paddingLeft: '25px', paddingRight: '8px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11.5px', boxSizing: 'border-box', backgroundColor: '#f8fafc' }}
              />
            </div>

            <button
              type="button"
              onClick={() => setIsKategoriModalOpen(true)}
              style={{
                height: '27px',
                padding: '0 9px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#f8fafc',
                color: '#334155',
                fontSize: '11px',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
            >
              <Settings size={12} />
              <span>Kategori</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              style={{
                height: '27px',
                padding: '0 9px',
                borderRadius: '5px',
                border: '1px solid #a7f3d0',
                backgroundColor: '#ecfdf5',
                color: '#047857',
                fontSize: '11px',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
            >
              <Download size={12} />
              <span>Excel</span>
            </button>

            <span style={{
              padding: '3px 10px',
              borderRadius: '999px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#f8fafc',
              fontSize: '11px',
              fontWeight: '700',
              color: '#475569'
            }}>
              Total {totalRows} Transaksi
            </span>
          </div>
        </div>

        {/* Table Content */}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
            <thead>
              <tr style={{
                backgroundColor: '#f8fafc',
                borderBottom: '1px solid #cbd5e1',
                color: '#475569',
                fontSize: '11px',
                fontWeight: '800',
                letterSpacing: '0.03em',
                textTransform: 'uppercase'
              }}>
                <th style={{ padding: '9px 10px', width: '42px', textAlign: 'center' }}>NO</th>
                <th style={{ padding: '9px 10px', minWidth: '210px' }}>TRANSAKSI &amp; AKUN</th>
                <th style={{ padding: '9px 10px', width: '155px' }}>KATEGORI</th>
                <th style={{ padding: '9px 10px' }}>KETERANGAN</th>
                <th style={{ padding: '9px 10px', width: '125px', textAlign: 'right' }}>MASUK (RP)</th>
                <th style={{ padding: '9px 10px', width: '125px', textAlign: 'right' }}>KELUAR (RP)</th>
                <th style={{ padding: '9px 10px', width: '145px', textAlign: 'right' }}>SALDO BERJALAN</th>
                <th style={{ padding: '9px 10px', width: '85px', textAlign: 'center' }}>AKSI</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={8} style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
                    <RotateCw size={22} className="animate-spin" style={{ margin: '0 auto 8px' }} />
                    <div>Memuat buku mutasi keuangan...</div>
                  </td>
                </tr>
              ) : mutasiList.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
                    Tidak ada transaksi mutasi kas untuk periode dan filter ini.
                  </td>
                </tr>
              ) : (
                mutasiList.map((item, idx) => {
                  const rowNum = (currentPage - 1) * entriesPerPage + idx + 1;
                  const dir = item.display_direction || String(item.jenis_mutasi || '').toLowerCase();
                  const isMasuk = dir === 'masuk';
                  const isKeluar = dir === 'keluar';

                  return (
                    <tr
                      key={item.id || idx}
                      style={{ borderBottom: '1px solid #f1f5f9', transition: 'background-color 0.12s ease' }}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#f8fafc'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                    >
                      <td style={{ padding: '10px 10px', textAlign: 'center', color: '#64748b', fontWeight: '600' }}>
                        {rowNum}
                      </td>

                      <td style={{ padding: '10px 10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '3px' }}>
                          <span style={{
                            padding: '2px 7px',
                            borderRadius: '4px',
                            fontSize: '10.5px',
                            fontWeight: '800',
                            fontFamily: 'monospace',
                            backgroundColor: '#eff6ff',
                            color: '#1d4ed8',
                            border: '1px solid #bfdbfe'
                          }}>
                            {item.no_bukti || '-'}
                          </span>
                          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '600' }}>
                            {formatDateSlash(item.tanggal)}
                          </span>
                        </div>
                        <div
                          title={item.tujuan_bank ? `${item.kode_bank} → ${item.tujuan_bank}` : item.kode_bank}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontSize: '11px',
                            fontWeight: '700',
                            color: '#334155',
                            maxWidth: '230px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          <Wallet size={11} color="#64748b" style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.kode_bank || '-'}
                          </span>
                        </div>
                      </td>

                      <td style={{ padding: '10px 10px' }}>
                        <span style={{
                          display: 'inline-block',
                          padding: '3px 9px',
                          borderRadius: '5px',
                          fontSize: '11px',
                          fontWeight: '700',
                          backgroundColor: '#f1f5f9',
                          color: '#334155',
                          border: '1px solid #e2e8f0'
                        }}>
                          {item.kategori || 'Umum'}
                        </span>
                      </td>

                      <td style={{ padding: '10px 10px', color: '#1e293b', fontSize: '12px', lineHeight: 1.35 }}>
                        {item.keterangan || '-'}
                      </td>

                      <td style={{ padding: '10px 10px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: '800', fontSize: '12px', color: isMasuk ? '#16a34a' : '#94a3b8' }}>
                        {isMasuk ? `+ ${formatNominalPlain(item.jumlah)}` : '-'}
                      </td>

                      <td style={{ padding: '10px 10px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: '800', fontSize: '12px', color: isKeluar ? '#dc2626' : '#94a3b8' }}>
                        {isKeluar ? `- ${formatNominalPlain(item.jumlah)}` : '-'}
                      </td>

                      <td style={{ padding: '10px 10px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: '800', fontSize: '12px', color: '#0f172a' }}>
                        {formatRupiah(item.saldo_berjalan)}
                      </td>

                      <td style={{ padding: '10px 10px', textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            title="Edit Transaksi"
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '5px',
                              border: '1px solid #93c5fd',
                              backgroundColor: '#ffffff',
                              color: '#2563eb',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer'
                            }}
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            title="Hapus Transaksi"
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '5px',
                              border: 'none',
                              backgroundColor: '#ef4444',
                              color: '#ffffff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer'
                            }}
                          >
                            <Trash2 size={12} />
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

        {/* Footer Pagination */}
        <div style={{
          padding: '9px 14px',
          backgroundColor: '#f8fafc',
          borderTop: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          fontSize: '11.5px',
          color: '#64748b'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span>
              Menampilkan <b>{startEntry}</b> - <b>{endEntry}</b> dari <b>{totalRows}</b> transaksi
            </span>
            <select
              value={entriesPerPage}
              onChange={(e) => { setEntriesPerPage(Number(e.target.value)); setCurrentPage(1); }}
              style={{ height: '26px', padding: '0 6px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11px', backgroundColor: '#ffffff' }}
            >
              <option value={25}>25 Baris</option>
              <option value={50}>50 Baris</option>
              <option value={100}>100 Baris</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              style={{ height: '27px', padding: '0 10px', borderRadius: '5px', border: '1px solid #cbd5e1', backgroundColor: currentPage <= 1 ? '#f1f5f9' : '#ffffff', color: '#334155', fontWeight: '700', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: currentPage <= 1 ? 'not-allowed' : 'pointer' }}
            >
              <ChevronLeft size={13} />
              <span>Sebelumnya</span>
            </button>
            <span style={{ fontWeight: '800', color: '#0f172a', padding: '0 6px' }}>
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              style={{ height: '27px', padding: '0 10px', borderRadius: '5px', border: '1px solid #cbd5e1', backgroundColor: currentPage >= totalPages ? '#f1f5f9' : '#ffffff', color: '#334155', fontWeight: '700', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer' }}
            >
              <span>Selanjutnya</span>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* ============================================================
          MODAL 1: INPUT / EDIT PEMASUKAN & PENGELUARAN
          ============================================================ */}
      {isFormModalOpen && (() => {
        const isKeluar = formData.jenis_mutasi === 'keluar';
        const accentColor = isKeluar ? '#dc2626' : '#16a34a';
        const accentSoftBg = isKeluar ? '#fef2f2' : '#f0fdf4';
        const accentSoftBorder = isKeluar ? '#fecaca' : '#bbf7d0';
        const accentTextDark = isKeluar ? '#991b1b' : '#166534';
        const headerGradient = isKeluar
          ? 'linear-gradient(135deg, #b91c1c 0%, #dc2626 55%, #ef4444 100%)'
          : 'linear-gradient(135deg, #15803d 0%, #16a34a 55%, #10b981 100%)';

        const switchJenis = (nextJenis) => {
          const matchingCat = kategoriList.find(k => k.jenis_mutasi === nextJenis || k.jenis_mutasi === 'semua');
          setFormData(prev => ({
            ...prev,
            jenis_mutasi: nextJenis,
            no_bukti: editingId ? prev.no_bukti : generateNoBukti(nextJenis, prev.tanggal),
            kategori: matchingCat?.nama_kategori || prev.kategori
          }));
        };

        const addPresetNominal = (delta) => {
          const current = Number(parseInputRibuan(formData.jumlah) || 0);
          setFormData(prev => ({ ...prev, jumlah: String(current + delta) }));
        };

        return (
          <div
            onClick={() => setIsFormModalOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.68)',
              backdropFilter: 'blur(5px)',
              zIndex: 2500,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: '#ffffff',
                borderRadius: '16px',
                width: '100%',
                maxWidth: '580px',
                maxHeight: '92vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 25px 60px -12px rgba(15, 23, 42, 0.35)',
                border: '1px solid rgba(226, 232, 240, 0.9)'
              }}
            >
              {/* Header Gradient Modern */}
              <div style={{
                padding: '15px 20px',
                background: headerGradient,
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexShrink: 0
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '11px',
                    backgroundColor: 'rgba(255,255,255,0.2)',
                    border: '1px solid rgba(255,255,255,0.28)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    {isKeluar ? <ArrowUpRight size={20} /> : <ArrowDownLeft size={20} />}
                  </div>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: '800', letterSpacing: '-0.01em' }}>
                      {editingId
                        ? 'Edit Transaksi Keuangan'
                        : (isKeluar ? 'Input Pengeluaran Kas' : 'Input Pemasukan Kas')}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.88)', marginTop: '1px' }}>
                      {isKeluar
                        ? 'Catat beban operasional, pembelian bahan, atau biaya lainnya'
                        : 'Catat pemasukan kas, penjualan, atau tambahan modal usaha'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  style={{
                    background: 'rgba(255,255,255,0.18)',
                    border: '1px solid rgba(255,255,255,0.25)',
                    borderRadius: '9px',
                    color: '#ffffff',
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSubmitForm} style={{ padding: '18px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Segmented Toggle Jenis Mutasi */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '8px',
                  padding: '4px',
                  backgroundColor: '#f1f5f9',
                  borderRadius: '11px',
                  border: '1px solid #e2e8f0'
                }}>
                  <button
                    type="button"
                    onClick={() => switchJenis('masuk')}
                    style={{
                      height: '38px',
                      borderRadius: '8px',
                      border: !isKeluar ? '1px solid #bbf7d0' : '1px solid transparent',
                      backgroundColor: !isKeluar ? '#ffffff' : 'transparent',
                      color: !isKeluar ? '#15803d' : '#64748b',
                      fontSize: '12.5px',
                      fontWeight: '800',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '7px',
                      cursor: 'pointer',
                      boxShadow: !isKeluar ? '0 2px 6px rgba(22, 163, 74, 0.12)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <ArrowDownLeft size={15} />
                    <span>Pemasukan (+)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchJenis('keluar')}
                    style={{
                      height: '38px',
                      borderRadius: '8px',
                      border: isKeluar ? '1px solid #fecaca' : '1px solid transparent',
                      backgroundColor: isKeluar ? '#ffffff' : 'transparent',
                      color: isKeluar ? '#dc2626' : '#64748b',
                      fontSize: '12.5px',
                      fontWeight: '800',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '7px',
                      cursor: 'pointer',
                      boxShadow: isKeluar ? '0 2px 6px rgba(220, 38, 38, 0.12)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <ArrowUpRight size={15} />
                    <span>Pengeluaran (-)</span>
                  </button>
                </div>

                {/* Hero Nominal Card + Quick Presets */}
                <div style={{
                  backgroundColor: accentSoftBg,
                  border: `1.5px solid ${accentSoftBorder}`,
                  borderRadius: '12px',
                  padding: '12px 14px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span style={{ fontSize: '11px', fontWeight: '800', color: accentTextDark, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Nominal Transaksi
                    </span>
                    <span style={{ fontSize: '11px', fontWeight: '700', color: accentTextDark, opacity: 0.85 }}>
                      {isKeluar ? 'Mengurangi Saldo Kas' : 'Menambah Saldo Kas'}
                    </span>
                  </div>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#ffffff',
                    borderRadius: '10px',
                    border: `1px solid ${accentSoftBorder}`,
                    padding: '6px 12px',
                    boxShadow: 'inset 0 1px 2px rgba(15, 23, 42, 0.04)'
                  }}>
                    <span style={{ fontSize: '18px', fontWeight: '900', color: accentColor }}>Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={formatInputRibuan(formData.jumlah)}
                      onChange={(e) => setFormData({ ...formData, jumlah: parseInputRibuan(e.target.value) })}
                      placeholder="0"
                      style={{
                        flex: 1,
                        border: 'none',
                        outline: 'none',
                        fontSize: '25px',
                        fontWeight: '900',
                        color: accentTextDark,
                        backgroundColor: 'transparent',
                        letterSpacing: '-0.02em',
                        width: '100%'
                      }}
                    />
                  </div>
                  {/* Quick Nominal Chips */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                    {[
                      { label: '+50rb', val: 50000 },
                      { label: '+100rb', val: 100000 },
                      { label: '+500rb', val: 500000 },
                      { label: '+1jt', val: 1000000 }
                    ].map((chip) => (
                      <button
                        key={chip.val}
                        type="button"
                        onClick={() => addPresetNominal(chip.val)}
                        style={{
                          padding: '3px 9px',
                          borderRadius: '999px',
                          border: `1px solid ${accentSoftBorder}`,
                          backgroundColor: '#ffffff',
                          color: accentTextDark,
                          fontSize: '11px',
                          fontWeight: '700',
                          cursor: 'pointer'
                        }}
                      >
                        {chip.label}
                      </button>
                    ))}
                    {formData.jumlah && (
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, jumlah: '' })}
                        style={{
                          marginLeft: 'auto',
                          padding: '3px 9px',
                          borderRadius: '999px',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                          color: '#64748b',
                          fontSize: '11px',
                          fontWeight: '700',
                          cursor: 'pointer'
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Grid Tanggal & No Bukti */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '5px' }}>
                      <Calendar size={12} color="#64748b" />
                      <span>Tanggal Transaksi</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.tanggal}
                      onChange={(e) => setFormData({ ...formData, tanggal: e.target.value })}
                      style={{
                        width: '100%',
                        height: '38px',
                        padding: '0 10px',
                        borderRadius: '9px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#f8fafc',
                        fontSize: '12.5px',
                        fontWeight: '600',
                        color: '#0f172a',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '5px' }}>
                      <Hash size={12} color="#64748b" />
                      <span>No. Bukti</span>
                    </label>
                    <input
                      type="text"
                      value={formData.no_bukti}
                      onChange={(e) => setFormData({ ...formData, no_bukti: e.target.value })}
                      placeholder="Otomatis jika kosong"
                      style={{
                        width: '100%',
                        height: '38px',
                        padding: '0 10px',
                        borderRadius: '9px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#f8fafc',
                        fontSize: '12px',
                        fontWeight: '700',
                        fontFamily: 'monospace',
                        color: '#1e293b',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                </div>

                {/* Grid Akun Kas/Bank & Kategori */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '5px' }}>
                      <Landmark size={12} color="#64748b" />
                      <span>Akun Kas / Bank</span>
                    </label>
                    <select
                      value={formData.kode_bank}
                      onChange={(e) => setFormData({ ...formData, kode_bank: e.target.value })}
                      style={{
                        width: '100%',
                        height: '38px',
                        padding: '0 10px',
                        borderRadius: '9px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#f8fafc',
                        fontSize: '12.5px',
                        fontWeight: '600',
                        color: '#0f172a'
                      }}
                    >
                      {bankList.map((b, i) => (
                        <option key={i} value={b}>{b}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569' }}>
                        <Tag size={12} color="#64748b" />
                        <span>Kategori</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsKategoriModalOpen(true)}
                        style={{
                          fontSize: '10.5px',
                          fontWeight: '700',
                          color: '#0284c7',
                          backgroundColor: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          borderRadius: '999px',
                          cursor: 'pointer',
                          padding: '1px 8px'
                        }}
                      >
                        + Kelola
                      </button>
                    </div>
                    <select
                      value={formData.kategori}
                      onChange={(e) => setFormData({ ...formData, kategori: e.target.value })}
                      style={{
                        width: '100%',
                        height: '38px',
                        padding: '0 10px',
                        borderRadius: '9px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#f8fafc',
                        fontSize: '12.5px',
                        fontWeight: '600',
                        color: '#0f172a'
                      }}
                    >
                      {kategoriList.map((k, i) => (
                        <option key={k.id || i} value={k.nama_kategori}>{k.nama_kategori}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Keterangan */}
                <div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '5px' }}>
                    <AlignLeft size={12} color="#64748b" />
                    <span>Keterangan / Catatan</span>
                  </label>
                  <textarea
                    rows={2}
                    value={formData.keterangan}
                    onChange={(e) => setFormData({ ...formData, keterangan: e.target.value })}
                    placeholder="Contoh: Pembelian kain seragam / Tambahan modal kas..."
                    style={{
                      width: '100%',
                      padding: '9px 11px',
                      borderRadius: '9px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#f8fafc',
                      fontSize: '12.5px',
                      color: '#0f172a',
                      resize: 'vertical',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>

                {/* Live Summary Bar */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  padding: '9px 12px',
                  borderRadius: '10px',
                  backgroundColor: '#f8fafc',
                  border: '1px dashed #cbd5e1',
                  fontSize: '11.5px',
                  color: '#475569'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CheckCircle2 size={14} color={accentColor} />
                    <span>
                      <b>{formData.kode_bank || '-'}</b> • {formData.kategori || 'Umum'}
                    </span>
                  </div>
                  <span style={{ fontWeight: '900', color: accentColor, fontSize: '13px' }}>
                    {isKeluar ? '-' : '+'}{formatRupiah(parseInputRibuan(formData.jumlah) || 0)}
                  </span>
                </div>

                {/* Footer Buttons */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '9px', paddingTop: '8px', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setIsFormModalOpen(false)}
                    style={{
                      height: '38px',
                      padding: '0 16px',
                      borderRadius: '9px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      color: '#475569',
                      fontWeight: '700',
                      fontSize: '12.5px',
                      cursor: 'pointer'
                    }}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    style={{
                      height: '38px',
                      padding: '0 20px',
                      borderRadius: '9px',
                      border: 'none',
                      background: headerGradient,
                      color: '#ffffff',
                      fontWeight: '800',
                      fontSize: '12.5px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: 'pointer',
                      boxShadow: isKeluar ? '0 4px 12px rgba(220, 38, 38, 0.28)' : '0 4px 12px rgba(22, 163, 74, 0.28)'
                    }}
                  >
                    <Save size={14} />
                    <span>{editingId ? 'Simpan Perubahan' : (isKeluar ? 'Simpan Pengeluaran' : 'Simpan Pemasukan')}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ============================================================
          MODAL 2: TRANSFER DANA ANTAR AKUN
          ============================================================ */}
      {isTransferModalOpen && (
        <div
          onClick={() => setIsTransferModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.68)',
            backdropFilter: 'blur(5px)',
            zIndex: 2500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '560px',
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 25px 60px -12px rgba(15, 23, 42, 0.35)',
              border: '1px solid rgba(226, 232, 240, 0.9)'
            }}
          >
            <div style={{
              padding: '15px 20px',
              background: 'linear-gradient(135deg, #b45309 0%, #d97706 55%, #f59e0b 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '11px',
                  backgroundColor: 'rgba(255,255,255,0.2)',
                  border: '1px solid rgba(255,255,255,0.28)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}>
                  <ArrowLeftRight size={19} />
                </div>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: '800' }}>
                    {editingId ? 'Edit Transfer Dana Internal' : 'Transfer Dana Antar Akun'}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.88)', marginTop: '1px' }}>
                    Pindah saldo antar kas tunai &amp; rekening bank internal perusahaan
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(false)}
                style={{
                  background: 'rgba(255,255,255,0.18)',
                  border: '1px solid rgba(255,255,255,0.25)',
                  borderRadius: '9px',
                  color: '#ffffff',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitTransfer} style={{ padding: '18px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '13px' }}>
              {/* Visual Alur Transfer Dari -> Ke Akun */}
              <div style={{
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '12px',
                display: 'grid',
                gridTemplateColumns: '1fr auto 1fr',
                gap: '8px',
                alignItems: 'end'
              }}>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '800', color: '#b45309', textTransform: 'uppercase', marginBottom: '4px' }}>
                    Dari Akun Asal
                  </label>
                  <select
                    required
                    value={transferForm.dari_akun}
                    onChange={(e) => setTransferForm({ ...transferForm, dari_akun: e.target.value })}
                    style={{ width: '100%', height: '38px', padding: '0 8px', borderRadius: '9px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', fontSize: '12px', fontWeight: '600' }}
                  >
                    <option value="">-- Pilih Asal --</option>
                    {bankList.map((b, i) => (
                      <option key={i} value={b}>{b}</option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  title="Tukar Akun Asal & Tujuan"
                  onClick={() => setTransferForm(prev => ({ ...prev, dari_akun: prev.ke_akun, ke_akun: prev.dari_akun }))}
                  style={{
                    width: '34px',
                    height: '38px',
                    borderRadius: '9px',
                    border: '1px solid #fde68a',
                    backgroundColor: '#fffbeb',
                    color: '#d97706',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <ArrowLeftRight size={15} />
                </button>

                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', fontWeight: '800', color: '#047857', textTransform: 'uppercase', marginBottom: '4px' }}>
                    Ke Akun Tujuan
                  </label>
                  <select
                    required
                    value={transferForm.ke_akun}
                    onChange={(e) => setTransferForm({ ...transferForm, ke_akun: e.target.value })}
                    style={{ width: '100%', height: '38px', padding: '0 8px', borderRadius: '9px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', fontSize: '12px', fontWeight: '600' }}
                  >
                    <option value="">-- Pilih Tujuan --</option>
                    {bankList.map((b, i) => (
                      <option key={i} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Hero Nominal Transfer */}
              <div style={{
                backgroundColor: '#fffbeb',
                border: '1.5px solid #fde68a',
                borderRadius: '12px',
                padding: '12px 14px'
              }}>
                <div style={{ fontSize: '11px', fontWeight: '800', color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px' }}>
                  Nominal Transfer
                </div>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: '#ffffff',
                  borderRadius: '10px',
                  border: '1px solid #fde68a',
                  padding: '6px 12px'
                }}>
                  <span style={{ fontSize: '18px', fontWeight: '900', color: '#d97706' }}>Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={formatInputRibuan(transferForm.jumlah)}
                    onChange={(e) => setTransferForm({ ...transferForm, jumlah: parseInputRibuan(e.target.value) })}
                    placeholder="0"
                    style={{
                      flex: 1,
                      border: 'none',
                      outline: 'none',
                      fontSize: '25px',
                      fontWeight: '900',
                      color: '#78350f',
                      backgroundColor: 'transparent',
                      letterSpacing: '-0.02em',
                      width: '100%'
                    }}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                  {[
                    { label: '+100rb', val: 100000 },
                    { label: '+500rb', val: 500000 },
                    { label: '+1jt', val: 1000000 },
                    { label: '+5jt', val: 5000000 }
                  ].map((chip) => (
                    <button
                      key={chip.val}
                      type="button"
                      onClick={() => setTransferForm(prev => ({ ...prev, jumlah: String(Number(parseInputRibuan(prev.jumlah) || 0) + chip.val) }))}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '999px',
                        border: '1px solid #fde68a',
                        backgroundColor: '#ffffff',
                        color: '#92400e',
                        fontSize: '11px',
                        fontWeight: '700',
                        cursor: 'pointer'
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                  {transferForm.jumlah && (
                    <button
                      type="button"
                      onClick={() => setTransferForm({ ...transferForm, jumlah: '' })}
                      style={{
                        marginLeft: 'auto',
                        padding: '3px 9px',
                        borderRadius: '999px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                        color: '#64748b',
                        fontSize: '11px',
                        fontWeight: '700',
                        cursor: 'pointer'
                      }}
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '5px' }}>
                    <Calendar size={12} color="#64748b" />
                    <span>Tanggal Transfer</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={transferForm.tanggal}
                    onChange={(e) => setTransferForm({ ...transferForm, tanggal: e.target.value })}
                    style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '9px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', fontSize: '12.5px', fontWeight: '600', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '5px' }}>
                    <Hash size={12} color="#64748b" />
                    <span>No. Bukti Transfer</span>
                  </label>
                  <input
                    type="text"
                    value={transferForm.no_bukti}
                    onChange={(e) => setTransferForm({ ...transferForm, no_bukti: e.target.value })}
                    placeholder="Auto: TRF-000xx"
                    style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '9px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', fontSize: '12px', fontWeight: '700', fontFamily: 'monospace', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '5px' }}>
                  <AlignLeft size={12} color="#64748b" />
                  <span>Keterangan</span>
                </label>
                <textarea
                  rows={2}
                  value={transferForm.keterangan}
                  onChange={(e) => setTransferForm({ ...transferForm, keterangan: e.target.value })}
                  placeholder="Otomatis: Pindah dana dari [Asal] ke [Tujuan]"
                  style={{ width: '100%', padding: '9px 11px', borderRadius: '9px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', fontSize: '12.5px', resize: 'vertical', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '9px', paddingTop: '8px', borderTop: '1px solid #e2e8f0' }}>
                <button
                  type="button"
                  onClick={() => setIsTransferModalOpen(false)}
                  style={{ height: '38px', padding: '0 16px', borderRadius: '9px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#475569', fontWeight: '700', fontSize: '12.5px', cursor: 'pointer' }}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  style={{
                    height: '38px',
                    padding: '0 20px',
                    borderRadius: '9px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #b45309 0%, #d97706 55%, #f59e0b 100%)',
                    color: '#ffffff',
                    fontWeight: '800',
                    fontSize: '12.5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                    boxShadow: '0 4px 12px rgba(217, 119, 6, 0.28)'
                  }}
                >
                  <Save size={14} />
                  <span>Simpan Transfer</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================
          MODAL 3: KELOLA KATEGORI KEUANGAN
          ============================================================ */}
      {isKategoriModalOpen && (
        <div
          onClick={() => setIsKategoriModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.68)',
            backdropFilter: 'blur(5px)',
            zIndex: 2700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '520px',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 25px 60px -12px rgba(15, 23, 42, 0.35)',
              border: '1px solid rgba(226, 232, 240, 0.9)'
            }}
          >
            <div style={{ padding: '14px 18px', background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Tag size={16} color="#38bdf8" />
                <span style={{ fontSize: '14px', fontWeight: '800' }}>Kelola Kategori Keuangan</span>
              </div>
              <button
                type="button"
                onClick={() => setIsKategoriModalOpen(false)}
                style={{ background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '8px', color: '#ffffff', width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveKategori} style={{ padding: '12px 16px', backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                required
                value={kategoriForm.nama_kategori}
                onChange={(e) => setKategoriForm({ ...kategoriForm, nama_kategori: e.target.value })}
                placeholder="Nama kategori baru..."
                style={{ flex: 1, height: '35px', padding: '0 10px', borderRadius: '8px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', fontSize: '12px' }}
              />
              <select
                value={kategoriForm.jenis_mutasi}
                onChange={(e) => setKategoriForm({ ...kategoriForm, jenis_mutasi: e.target.value })}
                style={{ height: '35px', padding: '0 8px', borderRadius: '8px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', fontSize: '11.5px', fontWeight: '600' }}
              >
                <option value="semua">Semua</option>
                <option value="masuk">Masuk</option>
                <option value="keluar">Keluar</option>
              </select>
              <button
                type="submit"
                style={{ height: '35px', padding: '0 14px', borderRadius: '8px', border: 'none', backgroundColor: '#0284c7', color: '#ffffff', fontWeight: '700', fontSize: '12px', cursor: 'pointer' }}
              >
                {editingKategoriId ? 'Update' : 'Tambah'}
              </button>
              {editingKategoriId && (
                <button
                  type="button"
                  onClick={() => { setEditingKategoriId(null); setKategoriForm({ nama_kategori: '', jenis_mutasi: 'semua' }); }}
                  style={{ height: '35px', padding: '0 10px', borderRadius: '8px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', fontSize: '11.5px', cursor: 'pointer' }}
                >
                  Batal
                </button>
              )}
            </form>

            <div style={{ flex: 1, overflowY: 'auto', padding: '10px 16px' }}>
              {kategoriList.map((kat, idx) => {
                const katType = String(kat.jenis_mutasi || 'semua').toLowerCase();
                const badgeStyle = katType === 'masuk'
                  ? { bg: '#ecfdf5', color: '#15803d', border: '#bbf7d0' }
                  : (katType === 'keluar'
                    ? { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' }
                    : { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' });
                return (
                  <div
                    key={kat.id || idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderBottom: '1px solid #f1f5f9',
                      fontSize: '12.5px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: '700', color: '#0f172a' }}>{kat.nama_kategori}</span>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: '700',
                        padding: '2px 7px',
                        borderRadius: '999px',
                        backgroundColor: badgeStyle.bg,
                        color: badgeStyle.color,
                        border: `1px solid ${badgeStyle.border}`
                      }}>
                        {kat.jenis_mutasi || 'semua'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => { setEditingKategoriId(kat.id); setKategoriForm({ nama_kategori: kat.nama_kategori, jenis_mutasi: kat.jenis_mutasi || 'semua' }); }}
                        style={{ width: '26px', height: '26px', borderRadius: '6px', border: '1px solid #93c5fd', backgroundColor: '#ffffff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteKategori(kat)}
                        style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', backgroundColor: '#ef4444', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
