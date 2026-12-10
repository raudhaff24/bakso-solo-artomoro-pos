import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  Download,
  HardDriveDownload,
  PenLine,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatDateTimeID, formatRupiah, todayIsoDate } from '../lib/api.ts';
import {
  buildLaporanCsv,
  createCategoryFirestore,
  createMenuFirestore,
  createStaffInviteFirestore,
  deleteCategoryFirestore,
  deleteMenuFirestore,
  deleteStaffAccountFirestore,
  exportCloudSnapshotFirestore,
  fetchReportSummaryFirestore,
  listStaffDirectoryFirestore,
  restoreCloudSnapshotFirestore,
  seedDefaultKedaiCatalogFirestore,
  updateMenuFirestore,
  updateStaffAccountFirestore,
} from '../lib/firestorePos.ts';
import type {
  AccountStatus,
  KategoriMenuDTO,
  LaporanSummaryDTO,
  MenuAvailability,
  MenuDTO,
  StaffAccessDTO,
  UserDTO,
  UserRole,
} from '../types/pos.ts';

interface MasterAndReportsViewProps {
  section: 'laporan' | 'master' | 'akun' | 'backup';
  categories: KategoriMenuDTO[];
  menus: MenuDTO[];
  currentUser: UserDTO;
  onCatalogUpdated: () => Promise<void>;
  onRestored?: () => Promise<void>;
}

export function MasterAndReportsView({
  section,
  categories,
  menus,
  currentUser,
  onCatalogUpdated,
  onRestored,
}: MasterAndReportsViewProps) {
  if (section === 'laporan') {
    return <ReportsPanel />;
  }
  if (section === 'master') {
    return <MenuMasterPanel categories={categories} menus={menus} onUpdated={onCatalogUpdated} />;
  }
  if (section === 'backup') {
    return <BackupRestorePanel currentUser={currentUser} onRestored={onRestored} />;
  }
  return <UserAccountsPanel currentUser={currentUser} />;
}

// ============================================================================
// UC-12: Laporan Pendapatan & Stok
// ============================================================================
function ReportsPanel() {
  const today = todayIsoDate();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [summary, setSummary] = useState<LaporanSummaryDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchReportSummaryFirestore(startDate, endDate);
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat laporan');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  function applyPreset(daysAgo: number) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - daysAgo);
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    setStartDate(fmt(start));
    setEndDate(fmt(end));
  }

  function applyThisMonth() {
    const now = new Date();
    const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    setStartDate(start);
    setEndDate(todayIsoDate());
  }

  function handleExportCsv() {
    if (!summary) return;
    const csv = buildLaporanCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-artomoro-${startDate}-${endDate}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Tanggal Awal</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Tanggal Akhir</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset(0)}
              className="min-h-[44px] px-3 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 rounded-lg cursor-pointer"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => applyPreset(6)}
              className="min-h-[44px] px-3 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 rounded-lg cursor-pointer"
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={applyThisMonth}
              className="min-h-[44px] px-3 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 rounded-lg cursor-pointer"
            >
              Bulan Ini
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={!summary}
          className="min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Ekspor Laporan CSV</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading || !summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-emerald-700 text-white border border-emerald-800 rounded-xl p-5">
              <p className="text-xs font-medium text-emerald-100">Total Pendapatan (Lunas)</p>
              <p className="text-2xl font-mono font-bold text-white tabular-nums mt-1.5">
                {formatRupiah(summary.total_omzet)}
              </p>
              <p className="text-xs text-emerald-100/80 mt-1">Periode {summary.periode}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Transaksi Lunas</p>
              <p className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1.5">
                {summary.jumlah_transaksi_lunas}
              </p>
              <p className="text-xs text-emerald-700 font-medium mt-1">Pembayaran terverifikasi</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Rata-Rata Tagihan</p>
              <p className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1.5">
                {formatRupiah(summary.rata_rata_transaksi)}
              </p>
              <p className="text-xs text-slate-500 mt-1">Per struk transaksi</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Transaksi Dibatalkan</p>
              <p className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1.5">
                {summary.jumlah_transaksi_batal}
              </p>
              <p className="text-xs text-slate-500 mt-1">Tidak dihitung dalam omzet</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">Pendapatan per Metode Pembayaran</h3>
                {summary.per_metode.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada transaksi lunas pada periode ini.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {summary.per_metode.map((m) => (
                      <div key={m.metode_bayar} className="py-2.5 flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-800">
                          {m.metode_bayar} <span className="text-xs text-slate-500 font-normal">({m.jumlah}x)</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {formatRupiah(m.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">Pendapatan per Jenis Layanan</h3>
                {summary.per_jenis.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada transaksi lunas pada periode ini.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {summary.per_jenis.map((j) => (
                      <div key={j.jenis_pesanan} className="py-2.5 flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-800">
                          {j.jenis_pesanan} <span className="text-xs text-slate-500 font-normal">({j.jumlah}x)</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {formatRupiah(j.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">Rekapitulasi Menu Terjual</h3>
              </div>
              {summary.rekap_menu_terjual.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">Belum ada menu terjual pada periode ini.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-2.5 px-4 text-left font-medium">Nama Menu</th>
                        <th className="py-2.5 px-3 text-right font-medium">Porsi</th>
                        <th className="py-2.5 px-4 text-right font-medium">Pendapatan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.rekap_menu_terjual.map((item) => (
                        <tr key={item.id_menu}>
                          <td className="py-2.5 px-4 font-medium text-slate-900">{item.nama_menu}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {item.total_porsi}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatRupiah(item.total_pendapatan)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900">Ringkasan Pergerakan Mutasi Stok Bahan Baku</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-medium">Bahan Baku</th>
                    <th className="py-2.5 px-3 text-right font-medium">Total Masuk</th>
                    <th className="py-2.5 px-3 text-right font-medium">Total Keluar</th>
                    <th className="py-2.5 px-3 text-right font-medium">Sisa Kini</th>
                    <th className="py-2.5 px-4 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.ringkasan_mutasi_stok.map((s) => (
                    <tr key={s.id_bahan}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {s.nama_bahan} <span className="text-xs text-slate-500">({s.satuan})</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-green-700">
                        +{s.total_masuk}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                        -{s.total_keluar}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {s.stok_sisa}
                      </td>
                      <td className="py-2.5 px-4 text-right text-xs font-semibold">
                        <span className={s.stok_sisa <= s.stok_minimum ? 'text-amber-700' : 'text-green-700'}>
                          {s.stok_sisa <= s.stok_minimum ? 'Perlu Belanja' : 'Aman'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ============================================================================
// UC-03 & UC-04: Data Master Kategori & Daftar Menu
// ============================================================================
function MenuMasterPanel({
  categories,
  menus,
  onUpdated,
}: {
  categories: KategoriMenuDTO[];
  menus: MenuDTO[];
  onUpdated: () => Promise<void>;
}) {
  const [newCategoryName, setNewCategoryName] = useState('');
  const [catError, setCatError] = useState('');

  const [editingMenu, setEditingMenu] = useState<MenuDTO | null>(null);
  const [showMenuForm, setShowMenuForm] = useState(false);
  const [namaMenu, setNamaMenu] = useState('');
  const [idKategori, setIdKategori] = useState<number>(categories[0]?.id_kategori ?? 0);
  const [harga, setHarga] = useState('');
  const [statusTersedia, setStatusTersedia] = useState<MenuAvailability>('Tersedia');
  const [menuError, setMenuError] = useState('');
  const [inlinePriceId, setInlinePriceId] = useState<number | null>(null);
  const [inlinePriceValue, setInlinePriceValue] = useState('');
  const [savingInlineId, setSavingInlineId] = useState<number | null>(null);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id_kategori === idKategori)) {
      setIdKategori(categories[0].id_kategori);
    }
  }, [categories, idKategori]);

  async function handleSeedStarter() {
    setSeeding(true);
    setMenuError('');
    try {
      await seedDefaultKedaiCatalogFirestore();
      await onUpdated();
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'Gagal mengisi katalog awal.');
    } finally {
      setSeeding(false);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    setCatError('');
    try {
      await createCategoryFirestore(newCategoryName);
      setNewCategoryName('');
      await onUpdated();
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Gagal menambah kategori.');
    }
  }

  async function handleDeleteCategory(cat: KategoriMenuDTO) {
    setCatError('');
    try {
      await deleteCategoryFirestore(cat, menus);
      await onUpdated();
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Kategori gagal dihapus.');
    }
  }

  function openCreateMenu() {
    setEditingMenu(null);
    setNamaMenu('');
    setIdKategori(categories[0]?.id_kategori ?? 0);
    setHarga('');
    setStatusTersedia('Tersedia');
    setMenuError('');
    setShowMenuForm(true);
  }

  function openEditMenu(m: MenuDTO) {
    setEditingMenu(m);
    setNamaMenu(m.nama_menu);
    setIdKategori(m.id_kategori);
    setHarga(String(m.harga));
    setStatusTersedia(m.status_tersedia);
    setMenuError('');
    setShowMenuForm(true);
  }

  async function handleSaveMenu(e: React.FormEvent) {
    e.preventDefault();
    setMenuError('');
    try {
      const payload = {
        id_kategori: idKategori,
        nama_menu: namaMenu,
        harga: Number(harga),
        status_tersedia: statusTersedia,
      };
      if (editingMenu) {
        await updateMenuFirestore(editingMenu, categories, payload);
      } else {
        await createMenuFirestore(categories, payload);
      }
      setShowMenuForm(false);
      await onUpdated();
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'Gagal menyimpan menu.');
    }
  }

  async function handleQuickStatusChange(menu: MenuDTO, nextStatus: MenuAvailability) {
    await updateMenuFirestore(menu, categories, {
      id_kategori: menu.id_kategori,
      nama_menu: menu.nama_menu,
      harga: menu.harga,
      status_tersedia: nextStatus,
    });
    await onUpdated();
  }

  function startInlinePriceEdit(menu: MenuDTO) {
    setMenuError('');
    setInlinePriceId(menu.id_menu);
    setInlinePriceValue(String(menu.harga));
  }

  async function saveInlinePrice(menu: MenuDTO) {
    const parsedHarga = Number(inlinePriceValue);
    if (!Number.isFinite(parsedHarga) || parsedHarga <= 0) {
      setMenuError('Harga jual harus lebih dari 0.');
      return;
    }
    setSavingInlineId(menu.id_menu);
    setMenuError('');
    try {
      await updateMenuFirestore(menu, categories, {
        id_kategori: menu.id_kategori,
        nama_menu: menu.nama_menu,
        harga: parsedHarga,
        status_tersedia: menu.status_tersedia,
      });
      setInlinePriceId(null);
      await onUpdated();
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'Gagal memperbarui harga.');
    } finally {
      setSavingInlineId(null);
    }
  }

  async function handleDeleteMenu(menu: MenuDTO) {
    setMenuError('');
    try {
      await deleteMenuFirestore(menu);
      await onUpdated();
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'Gagal menghapus menu.');
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Kategori Menu</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kategori yang masih memiliki menu aktif tidak dapat dihapus.
          </p>
        </div>

        {catError && (
          <div role="alert" className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {catError}
          </div>
        )}

        <form onSubmit={handleAddCategory} className="flex gap-2">
          <input
            type="text"
            required
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="Kategori baru..."
            className="flex-1 min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
          >
            Tambah
          </button>
        </form>

        <div className="divide-y divide-slate-100">
          {categories.map((c) => {
            const count = menus.filter((m) => m.id_kategori === c.id_kategori).length;
            return (
              <div key={c.id_kategori} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-slate-900">{c.nama_kategori}</p>
                  <p className="text-xs text-slate-500">{count} item menu</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteCategory(c)}
                  aria-label={`Hapus kategori ${c.nama_kategori}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Daftar Menu &amp; Harga Jual</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Klik nominal harga untuk ubah harga cepat, atau pilih Ubah untuk sunting detail menu.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {menus.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedStarter}
                className="min-h-[44px] px-3.5 border border-emerald-600 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{seeding ? 'Mengisi...' : 'Isi Menu Awal Artomoro'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={categories.length === 0}
              onClick={openCreateMenu}
              className="min-h-[44px] px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Menu</span>
            </button>
          </div>
        </div>

        {menuError && !showMenuForm && (
          <div role="alert" className="m-4 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {menuError}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-2.5 px-4 text-left font-medium">Nama Menu</th>
                <th className="py-2.5 px-3 text-left font-medium">Kategori</th>
                <th className="py-2.5 px-3 text-right font-medium">Harga</th>
                <th className="py-2.5 px-3 text-left font-medium">Ketersediaan</th>
                <th className="py-2.5 px-4 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {menus.map((m) => {
                const isEditingPrice = inlinePriceId === m.id_menu;
                return (
                  <tr key={m.id_menu} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{m.nama_menu}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{m.nama_kategori}</td>
                    <td className="py-2.5 px-3 text-right">
                      {isEditingPrice ? (
                        <div className="inline-flex items-center justify-end gap-1">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            autoFocus
                            aria-label={`Harga baru ${m.nama_menu}`}
                            value={inlinePriceValue}
                            onChange={(e) => setInlinePriceValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                saveInlinePrice(m);
                              } else if (e.key === 'Escape') {
                                setInlinePriceId(null);
                              }
                            }}
                            className="w-28 min-h-[38px] px-2.5 text-right font-mono text-sm font-semibold tabular-nums border border-emerald-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 bg-white"
                          />
                          <button
                            type="button"
                            disabled={savingInlineId === m.id_menu}
                            onClick={() => saveInlinePrice(m)}
                            aria-label="Simpan harga"
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setInlinePriceId(null)}
                            aria-label="Batal ubah harga"
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startInlinePriceEdit(m)}
                          title="Klik untuk ubah harga"
                          className="min-h-[38px] px-2.5 rounded-lg font-mono font-semibold tabular-nums text-slate-900 hover:bg-emerald-50 hover:text-emerald-800 transition-colors cursor-pointer underline decoration-dashed decoration-slate-300 underline-offset-4"
                        >
                          {formatRupiah(m.harga)}
                        </button>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        aria-label={`Status ${m.nama_menu}`}
                        value={m.status_tersedia}
                        onChange={(e) => handleQuickStatusChange(m, e.target.value as MenuAvailability)}
                        className={`min-h-[38px] px-2.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                          m.status_tersedia === 'Tersedia'
                            ? 'border-green-200 bg-green-50 text-green-800'
                            : 'border-red-200 bg-red-50 text-red-800'
                        }`}
                      >
                        <option value="Tersedia">Tersedia</option>
                        <option value="Habis">Habis</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditMenu(m)}
                          aria-label={`Edit ${m.nama_menu}`}
                          className="min-h-[40px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                        >
                          <PenLine className="w-3.5 h-3.5" />
                          <span>Ubah</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMenu(m)}
                          aria-label={`Hapus ${m.nama_menu}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <AnimatePresence>
        {showMenuForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-lg"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">
                  {editingMenu ? 'Ubah Data Menu' : 'Tambah Menu Baru'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowMenuForm(false)}
                  aria-label="Tutup"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {menuError && (
                <div role="alert" className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {menuError}
                </div>
              )}

              <form onSubmit={handleSaveMenu} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Menu</label>
                  <input
                    type="text"
                    required
                    value={namaMenu}
                    onChange={(e) => setNamaMenu(e.target.value)}
                    className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
                  <select
                    value={idKategori}
                    onChange={(e) => setIdKategori(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  >
                    {categories.map((c) => (
                      <option key={c.id_kategori} value={c.id_kategori}>
                        {c.nama_kategori}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Harga Jual (Rp)</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={harga}
                      onChange={(e) => setHarga(e.target.value)}
                      className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Status Awal</label>
                    <select
                      value={statusTersedia}
                      onChange={(e) => setStatusTersedia(e.target.value as MenuAvailability)}
                      className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    >
                      <option value="Tersedia">Tersedia</option>
                      <option value="Habis">Habis</option>
                    </select>
                  </div>
                </div>
                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMenuForm(false)}
                    className="flex-1 min-h-[44px] border border-slate-300 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white rounded-lg cursor-pointer"
                  >
                    Simpan Menu
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ============================================================================
// UC-02: Kelola Akun Karyawan & Pemilik (via Email Google)
// ============================================================================
function UserAccountsPanel({ currentUser }: { currentUser: UserDTO }) {
  const [users, setUsers] = useState<UserDTO[]>([]);
  const [invites, setInvites] = useState<StaffAccessDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);

  const [editingTarget, setEditingTarget] = useState<{
    targetUid?: string;
    accessId?: string;
    email?: string;
    nama: string;
    role: UserRole;
    status_akun: AccountStatus;
  } | null>(null);

  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('Karyawan');
  const [statusAkun, setStatusAkun] = useState<AccountStatus>('Aktif');
  const [error, setError] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<{
    targetUid?: string;
    accessId?: string;
    email?: string;
    nama: string;
    role: UserRole;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listStaffDirectoryFirestore();
      setUsers(data.users);
      setInvites(data.invites);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  function openCreateInvite() {
    setEditingTarget(null);
    setNama('');
    setEmail('');
    setRole('Karyawan');
    setStatusAkun('Aktif');
    setError('');
    setShowModal(true);
  }

  function openEditUser(u: UserDTO) {
    setEditingTarget({
      targetUid: u.uid,
      accessId: u.accessId,
      email: u.email,
      nama: u.nama,
      role: u.role,
      status_akun: u.status_akun,
    });
    setNama(u.nama);
    setEmail(u.email || u.username);
    setRole(u.role);
    setStatusAkun(u.status_akun);
    setError('');
    setShowModal(true);
  }

  function openEditInvite(inv: StaffAccessDTO) {
    setEditingTarget({
      targetUid: inv.registeredUid,
      accessId: inv.accessId,
      email: inv.email,
      nama: inv.nama,
      role: inv.role,
      status_akun: inv.status_akun,
    });
    setNama(inv.nama);
    setEmail(inv.email);
    setRole(inv.role);
    setStatusAkun(inv.status_akun);
    setError('');
    setShowModal(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (editingTarget) {
        if (editingTarget.targetUid && editingTarget.targetUid === currentUser.uid && statusAkun === 'Nonaktif') {
          setError('Anda tidak dapat menonaktifkan akun Anda sendiri.');
          return;
        }
        await updateStaffAccountFirestore({
          targetUid: editingTarget.targetUid,
          accessId: editingTarget.accessId,
          email: editingTarget.email,
          nama,
          role,
          status_akun: statusAkun,
        });
      } else {
        await createStaffInviteFirestore(currentUser.uid ?? '', {
          email,
          nama,
          role,
        });
      }
      setShowModal(false);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data akun.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteStaffAccountFirestore(currentUser, {
        targetUid: deleteTarget.targetUid,
        accessId: deleteTarget.accessId,
        email: deleteTarget.email,
      });
      setNoticeMsg(`Akun ${deleteTarget.nama} telah dihapus permanen dari penyimpanan Cloud.`);
      setDeleteTarget(null);
      await loadDirectory();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    } finally {
      setDeleting(false);
    }
  }

  const pendingInvites = invites.filter((inv) => !inv.registeredUid);

  return (
    <div className="space-y-6">
      {noticeMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center justify-between gap-3"
        >
          <span>{noticeMsg}</span>
          <button
            type="button"
            onClick={() => setNoticeMsg('')}
            aria-label="Tutup pemberitahuan"
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Akun Staf Aktif (Google Login)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Daftarkan alamat email Google karyawan agar dapat masuk dari HP/tablet mana pun, atau hapus akun lama untuk menghemat ruang cloud.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateInvite}
            className="min-h-[44px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Daftarkan Email Staf</span>
          </button>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">Nama Lengkap</th>
                  <th className="py-3 px-3 text-left font-medium">Email Google</th>
                  <th className="py-3 px-3 text-left font-medium">Peran</th>
                  <th className="py-3 px-3 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isSelf = u.uid === currentUser.uid;
                  return (
                    <tr key={u.uid ?? u.id_user} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {u.nama}
                        {isSelf && (
                          <span className="ml-2 text-xs text-emerald-700 font-normal">(Anda)</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700">{u.email || u.username}</td>
                      <td className="py-3 px-3 text-xs font-medium text-slate-800">{u.role}</td>
                      <td className="py-3 px-3 text-xs font-semibold">
                        <span className={u.status_akun === 'Aktif' ? 'text-green-700' : 'text-red-700'}>
                          {u.status_akun}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="min-h-[40px] px-3 border border-slate-300 hover:bg-slate-100 text-xs font-medium text-slate-800 rounded-lg cursor-pointer"
                          >
                            Ubah
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError('');
                                setDeleteTarget({
                                  targetUid: u.uid,
                                  accessId: u.accessId,
                                  email: u.email,
                                  nama: u.nama,
                                  role: u.role,
                                });
                              }}
                              aria-label={`Hapus akun ${u.nama}`}
                              className="min-h-[40px] min-w-[40px] px-2.5 border border-red-200 hover:bg-red-50 text-xs font-medium text-red-700 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Hapus</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pendingInvites.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">Undangan Email Menunggu Login Pertama</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Karyawan di bawah ini tinggal menekan &ldquo;Masuk dengan Google&rdquo; menggunakan email terdaftar.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 text-left font-medium">Nama</th>
                  <th className="py-2.5 px-3 text-left font-medium">Email Google</th>
                  <th className="py-2.5 px-3 text-left font-medium">Peran</th>
                  <th className="py-2.5 px-3 text-left font-medium">Status</th>
                  <th className="py-2.5 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingInvites.map((inv) => (
                  <tr key={inv.accessId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{inv.nama}</td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-700">{inv.email}</td>
                    <td className="py-2.5 px-3 text-xs font-medium text-slate-800">{inv.role}</td>
                    <td className="py-2.5 px-3 text-xs font-semibold">
                      <span className={inv.status_akun === 'Aktif' ? 'text-amber-700' : 'text-red-700'}>
                        {inv.status_akun === 'Aktif' ? 'Siap Masuk' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditInvite(inv)}
                          className="min-h-[38px] px-3 border border-slate-300 hover:bg-slate-100 text-xs font-medium text-slate-800 rounded-lg cursor-pointer"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError('');
                            setDeleteTarget({
                              accessId: inv.accessId,
                              email: inv.email,
                              nama: inv.nama,
                              role: inv.role,
                            });
                          }}
                          aria-label={`Hapus undangan ${inv.nama}`}
                          className="min-h-[38px] min-w-[38px] px-2.5 border border-red-200 hover:bg-red-50 text-xs font-medium text-red-700 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Hapus</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AnimatePresence>
        {showModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-lg"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">
                  {editingTarget ? 'Ubah Akses Staf' : 'Daftarkan Email Google Staf'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  aria-label="Tutup"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {error && (
                <div role="alert" className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={nama}
                    onChange={(e) => setNama(e.target.value)}
                    placeholder="Contoh: Budi Santoso (Kasir)"
                    className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Email Google</label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingTarget)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="kasir.artomoro@gmail.com"
                    className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Peran</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as UserRole)}
                      className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      <option value="Karyawan">Karyawan</option>
                      <option value="Pemilik">Pemilik</option>
                    </select>
                  </div>
                  {editingTarget && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Status Akun</label>
                      <select
                        value={statusAkun}
                        onChange={(e) => setStatusAkun(e.target.value as AccountStatus)}
                        disabled={editingTarget.targetUid === currentUser.uid}
                        className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-100"
                      >
                        <option value="Aktif">Aktif</option>
                        <option value="Nonaktif">Nonaktif</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="flex-1 min-h-[44px] border border-slate-300 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white rounded-lg cursor-pointer"
                  >
                    Simpan Akun
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-lg"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-red-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold text-slate-900">Hapus Akun Permanen</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Data profil dan izin login milik <strong className="text-slate-900">{deleteTarget.nama}</strong>{' '}
                    {deleteTarget.email ? `(${deleteTarget.email}) ` : ''}
                    akan dihapus dari Cloud Firestore untuk menghemat ruang penyimpanan. Riwayat pesanan lama yang pernah dicatat tetap aman.
                  </p>
                </div>
              </div>

              {deleteError && (
                <div role="alert" className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {deleteError}
                </div>
              )}

              <div className="pt-1 flex gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="flex-1 min-h-[44px] border border-slate-300 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="flex-1 min-h-[44px] bg-red-700 hover:bg-red-800 disabled:opacity-60 text-xs font-semibold text-white rounded-lg cursor-pointer"
                >
                  {deleting ? 'Menghapus...' : 'Hapus Permanen'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ============================================================================
// KNF-05: Cloud Sync Status + Ekspor & Pemulihan Cadangan (.json)
// ============================================================================
interface ParsedCloudPreview {
  raw: Record<string, unknown>;
  filename: string;
  createdAt: string;
  kategoriCount: number;
  menuCount: number;
  bahanCount: number;
  pesananCount: number;
}

function BackupRestorePanel({
  currentUser,
  onRestored,
}: {
  currentUser: UserDTO;
  onRestored?: () => Promise<void>;
}) {
  const [busyAction, setBusyAction] = useState<'export' | 'restore' | null>(null);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [pendingRestore, setPendingRestore] = useState<ParsedCloudPreview | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleExportCloud() {
    setBusyAction('export');
    setError('');
    setStatusMessage('');
    try {
      const snapshot = await exportCloudSnapshotFirestore();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-cloud-artomoro-${todayIsoDate()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMessage('Salinan data cloud berhasil diunduh ke perangkat Anda.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor data.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError('');
    setStatusMessage('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        format?: string;
        created_at?: string;
        tables?: {
          kategori_menu?: unknown[];
          menu?: unknown[];
          bahan_baku?: unknown[];
          pesanan?: unknown[];
        };
      };
      if (parsed?.format !== 'bakso-artomoro-cloud-v1' || !parsed.tables) {
        setError('Berkas tidak dikenali. Pilih berkas .json cadangan cloud Kedai Bakso Solo Artomoro.');
        return;
      }
      setPendingRestore({
        raw: parsed as unknown as Record<string, unknown>,
        filename: file.name,
        createdAt: parsed.created_at ?? '-',
        kategoriCount: Array.isArray(parsed.tables.kategori_menu) ? parsed.tables.kategori_menu.length : 0,
        menuCount: Array.isArray(parsed.tables.menu) ? parsed.tables.menu.length : 0,
        bahanCount: Array.isArray(parsed.tables.bahan_baku) ? parsed.tables.bahan_baku.length : 0,
        pesananCount: Array.isArray(parsed.tables.pesanan) ? parsed.tables.pesanan.length : 0,
      });
    } catch {
      setError('Gagal membaca berkas JSON. Pastikan berkas tidak rusak.');
    }
  }

  async function confirmRestore() {
    if (!pendingRestore) return;
    setBusyAction('restore');
    setError('');
    setStatusMessage('');
    try {
      const res = await restoreCloudSnapshotFirestore(pendingRestore.raw, currentUser);
      setPendingRestore(null);
      setStatusMessage(
        `Pemulihan selesai: ${res.menu} menu, ${res.pesanan} pesanan, dan ${res.bahan} bahan baku disinkronkan ke Firebase.`
      );
      if (onRestored) await onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulihkan data.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-emerald-700">
            <Cloud className="w-5 h-5 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900">Tersimpan Otomatis di Firebase Cloud</h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Setiap pesanan, pembayaran kasir, daftar menu, dan stok langsung tersimpan ke Google Cloud Firestore. Jika HP kasir atau laptop rusak/hilang, cukup buka aplikasi di perangkat baru lalu masuk dengan akun Google Anda—semua data langsung muncul kembali.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-slate-800">
            <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-700" />
            <h2 className="text-sm font-semibold text-slate-900">Arsip Eksternal Opsional (.json)</h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Sebagai lapisan pengaman tambahan, Pemilik Usaha dapat mengunduh seluruh koleksi ke berkas <span className="font-mono">.json</span> untuk arsip pribadi atau mengimpornya kembali kapan saja.
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Ekspor &amp; Pemulihan Arsip Cloud</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Unduh salinan menu, bahan baku, dan riwayat transaksi dari Firestore atau pulihkan dari arsip.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleExportCloud}
            className="min-h-[44px] px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex items-center gap-2 cursor-pointer"
          >
            <HardDriveDownload className="w-4 h-4" />
            <span>{busyAction === 'export' ? 'Mengunduh...' : 'Unduh Salinan Cloud (.json)'}</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleFileSelected}
          />
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] px-4 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Pulihkan dari File (.json)</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {statusMessage && (
        <div role="status" className="px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 font-medium">
          {statusMessage}
        </div>
      )}

      <AnimatePresence>
        {pendingRestore && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 text-amber-700">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <h3 className="text-base font-semibold text-slate-900">Konfirmasi Pemulihan Data</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  aria-label="Tutup"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Data kategori, menu, bahan baku, dan transaksi dari berkas ini akan disinkronkan ke basis data Firebase.
              </p>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Berkas</span>
                  <span className="font-mono font-medium text-slate-900 truncate">{pendingRestore.filename}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Dibuat</span>
                  <span className="font-mono text-slate-800">{formatDateTimeID(pendingRestore.createdAt)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Isi Data</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingRestore.kategoriCount} kategori · {pendingRestore.menuCount} menu · {pendingRestore.pesananCount} pesanan · {pendingRestore.bahanCount} bahan
                  </span>
                </div>
              </div>

              <div className="pt-1 flex gap-2">
                <button
                  type="button"
                  disabled={busyAction === 'restore'}
                  onClick={() => setPendingRestore(null)}
                  className="flex-1 min-h-[44px] border border-slate-300 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'restore'}
                  onClick={confirmRestore}
                  className="flex-1 min-h-[44px] bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-xs font-semibold text-white rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{busyAction === 'restore' ? 'Memulihkan...' : 'Ya, Pulihkan ke Cloud'}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
