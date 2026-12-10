import React, { useMemo, useState } from 'react';
import { Minus, PenLine, Plus, Search, ShoppingBag, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatRupiah, formatTimeShort } from '../lib/api.ts';
import {
  cancelOrderFirestore,
  createOrderFirestore,
  updateOrderFirestore,
} from '../lib/firestorePos.ts';
import type { KategoriMenuDTO, MenuDTO, OrderType, PesananDTO, UserDTO } from '../types/pos.ts';

interface OrderBuilderViewProps {
  currentUser: UserDTO;
  categories: KategoriMenuDTO[];
  menus: MenuDTO[];
  activeOrders: PesananDTO[];
  editingOrder: PesananDTO | null;
  onSelectEditOrder: (order: PesananDTO | null) => void;
  onOrderSaved: (order: PesananDTO, isEdit: boolean) => void;
  onOpenCashier: (orderId: number) => void;
}

export function OrderBuilderView({
  currentUser,
  categories,
  menus,
  activeOrders,
  editingOrder,
  onSelectEditOrder,
  onOrderSaved,
  onOpenCashier,
}: OrderBuilderViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [jenisPesanan, setJenisPesanan] = useState<OrderType>(editingOrder?.jenis_pesanan ?? 'Dine-In');
  const [namaPelanggan, setNamaPelanggan] = useState(editingOrder?.nama_pelanggan ?? '');
  const [catatan, setCatatan] = useState(editingOrder?.catatan ?? '');
  const [cart, setCart] = useState<Record<number, number>>(() => {
    if (!editingOrder) return {};
    const map: Record<number, number> = {};
    for (const item of editingOrder.items) {
      map[item.id_menu] = item.jumlah;
    }
    return map;
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [mobilePanel, setMobilePanel] = useState<'buat' | 'aktif'>('buat');

  React.useEffect(() => {
    if (editingOrder) {
      setJenisPesanan(editingOrder.jenis_pesanan);
      setNamaPelanggan(editingOrder.nama_pelanggan);
      setCatatan(editingOrder.catatan);
      const map: Record<number, number> = {};
      for (const item of editingOrder.items) {
        map[item.id_menu] = item.jumlah;
      }
      setCart(map);
      setMobilePanel('buat');
      setError('');
    }
  }, [editingOrder]);

  const filteredMenus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menus.filter((m) => {
      if (selectedCategory !== 'all' && m.id_kategori !== selectedCategory) return false;
      if (q && !m.nama_menu.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menus, selectedCategory, searchQuery]);

  const cartLines = useMemo(() => {
    const lines: Array<{ menu: MenuDTO; jumlah: number; subtotal: number }> = [];
    for (const [idStr, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const menu = menus.find((m) => m.id_menu === Number(idStr));
      if (menu) {
        lines.push({ menu, jumlah: qty, subtotal: menu.harga * qty });
      }
    }
    return lines;
  }, [cart, menus]);

  const totalBayar = useMemo(
    () => cartLines.reduce((sum, item) => sum + item.subtotal, 0),
    [cartLines]
  );

  const totalItems = useMemo(
    () => cartLines.reduce((sum, item) => sum + item.jumlah, 0),
    [cartLines]
  );

  function adjustQty(menu: MenuDTO, delta: number) {
    setError('');
    setCart((prev) => {
      const current = prev[menu.id_menu] || 0;
      const next = Math.max(0, current + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[menu.id_menu];
        return copy;
      }
      return { ...prev, [menu.id_menu]: next };
    });
  }

  function resetDraft() {
    onSelectEditOrder(null);
    setNamaPelanggan('');
    setCatatan('');
    setJenisPesanan('Dine-In');
    setCart({});
    setError('');
  }

  async function handleSaveOrder(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (cartLines.length === 0) {
      setError('Pilih minimal satu item menu untuk membuat pesanan');
      return;
    }
    if (!namaPelanggan.trim()) {
      setError('Nama pelanggan atau nomor meja wajib diisi');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        nama_pelanggan: namaPelanggan.trim(),
        jenis_pesanan: jenisPesanan,
        catatan: catatan.trim(),
        items: cartLines.map((l) => ({ id_menu: l.menu.id_menu, jumlah: l.jumlah })),
      };

      if (editingOrder) {
        const updated = await updateOrderFirestore(editingOrder, menus, payload);
        resetDraft();
        onOrderSaved(updated, true);
      } else {
        const created = await createOrderFirestore(currentUser, menus, payload);
        resetDraft();
        onOrderSaved(created, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pesanan');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelOrder() {
    if (!editingOrder) return;
    setSubmitting(true);
    setError('');
    try {
      const cancelled = await cancelOrderFirestore(editingOrder);
      resetDraft();
      onOrderSaved(cancelled, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membatalkan pesanan');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex lg:hidden items-center gap-1 p-1 bg-slate-200/80 rounded-lg">
        <button
          type="button"
          onClick={() => setMobilePanel('buat')}
          className={`flex-1 min-h-[44px] px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
            mobilePanel === 'buat' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          {editingOrder ? `Ubah #${editingOrder.id_pesanan}` : 'Buat Pesanan'}
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('aktif')}
          className={`flex-1 min-h-[44px] px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
            mobilePanel === 'aktif' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Pesanan Aktif ({activeOrders.length})
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Menu Selection */}
        <div className={`lg:col-span-7 space-y-4 ${mobilePanel === 'aktif' ? 'hidden lg:block' : ''}`}>
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Pilih Menu Hidangan</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ketuk tombol tambah untuk memilih porsi hidangan yang tersedia.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari bakso, mie ayam..."
                  className="w-full min-h-[44px] pl-9 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white transition-colors"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`min-h-[44px] px-3.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Semua Menu
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id_kategori}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id_kategori)}
                  className={`min-h-[44px] px-3.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategory === cat.id_kategori
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cat.nama_kategori}
                </button>
              ))}
            </div>

            {filteredMenus.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-slate-200 rounded-lg">
                <p className="text-sm font-medium text-slate-700">Tidak ada menu yang sesuai</p>
                <p className="text-xs text-slate-500 mt-1">
                  Coba ubah kata kunci pencarian atau pilih kategori lain.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredMenus.map((menu) => {
                  const qty = cart[menu.id_menu] || 0;
                  const available = menu.status_tersedia === 'Tersedia';
                  const canAdjust = available || qty > 0;

                  return (
                    <motion.div
                      key={menu.id_menu}
                      whileHover={available ? { y: -1 } : undefined}
                      transition={{ duration: 0.12 }}
                      className={`border rounded-xl p-3.5 flex items-center justify-between gap-3 transition-colors ${
                        qty > 0
                          ? 'border-emerald-600 bg-emerald-50/50'
                          : available
                            ? 'border-slate-200 bg-white hover:border-emerald-300'
                            : 'border-slate-200 bg-slate-50 opacity-70'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 truncate">{menu.nama_menu}</p>
                        <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                          <span className="truncate">{menu.nama_kategori}</span>
                          <span aria-hidden="true">·</span>
                          <span className={available ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                            {menu.status_tersedia}
                          </span>
                        </div>
                        <p className="text-sm font-mono font-bold text-slate-900 tabular-nums mt-1.5">
                          {formatRupiah(menu.harga)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {qty > 0 ? (
                          <>
                            <motion.button
                              whileTap={{ scale: 0.92 }}
                              transition={{ duration: 0.08 }}
                              type="button"
                              onClick={() => adjustQty(menu, -1)}
                              aria-label={`Kurangi ${menu.nama_menu}`}
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 cursor-pointer"
                            >
                              <Minus className="w-4 h-4" />
                            </motion.button>
                            <span className="w-7 text-center font-mono text-sm font-bold tabular-nums text-emerald-900">
                              {qty}
                            </span>
                            <motion.button
                              whileTap={{ scale: 0.92 }}
                              transition={{ duration: 0.08 }}
                              type="button"
                              disabled={!available}
                              onClick={() => adjustQty(menu, 1)}
                              aria-label={`Tambah ${menu.nama_menu}`}
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </motion.button>
                          </>
                        ) : (
                          <motion.button
                            whileTap={{ scale: 0.95 }}
                            transition={{ duration: 0.08 }}
                            type="button"
                            disabled={!canAdjust}
                            onClick={() => adjustQty(menu, 1)}
                            className="min-h-[44px] px-4 rounded-lg bg-slate-900 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {available ? 'Tambah' : 'Habis'}
                          </motion.button>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Orders quick switcher on Desktop */}
          <div className="hidden lg:block bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Pesanan Sedang Diproses ({activeOrders.length})
              </h3>
              <span className="text-xs text-slate-500">Klik Ubah untuk edit item sebelum bayar</span>
            </div>
            {activeOrders.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Belum ada pesanan aktif saat ini.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeOrders.map((ord) => (
                  <div key={ord.id_pesanan} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        <span className="font-mono tabular-nums text-slate-500 mr-2">#{ord.id_pesanan}</span>
                        {ord.nama_pelanggan}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {ord.jenis_pesanan} · {ord.items.length} menu · {formatTimeShort(ord.tanggal_pesanan)} ·{' '}
                        <span className={ord.status_dapur === 'Disajikan' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          Dapur: {ord.status_dapur}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900 mr-1">
                        {formatRupiah(ord.total_bayar)}
                      </span>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={() => onSelectEditOrder(ord)}
                        className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                      >
                        <PenLine className="w-3.5 h-3.5" />
                        <span>Ubah</span>
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={() => onOpenCashier(ord.id_pesanan)}
                        className="min-h-[40px] px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white cursor-pointer"
                      >
                        Bayar
                      </motion.button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Active Orders View */}
        {mobilePanel === 'aktif' && (
          <div className="lg:hidden bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              Pesanan Aktif ({activeOrders.length})
            </h3>
            {activeOrders.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">Belum ada pesanan aktif.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeOrders.map((ord) => (
                  <div key={ord.id_pesanan} className="py-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          <span className="font-mono tabular-nums text-slate-500 mr-1.5">#{ord.id_pesanan}</span>
                          {ord.nama_pelanggan}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {ord.jenis_pesanan} · {formatTimeShort(ord.tanggal_pesanan)} · Dapur: {ord.status_dapur}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {formatRupiah(ord.total_bayar)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectEditOrder(ord)}
                        className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        Ubah Item
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCashier(ord.id_pesanan)}
                        className="flex-1 min-h-[44px] px-3 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        Proses Bayar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Right: Order Form & Summary */}
        <form
          onSubmit={handleSaveOrder}
          className={`lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 lg:sticky lg:top-6 ${
            mobilePanel === 'aktif' ? 'hidden lg:block' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editingOrder ? `Ubah Pesanan #${editingOrder.id_pesanan}` : 'Rincian Pesanan Baru'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {editingOrder
                  ? 'Perubahan langsung tersinkron ke antrean dapur.'
                  : 'Langkah 1–3: Layanan, identitas meja/pemesan, lalu simpan.'}
              </p>
            </div>
            {editingOrder && (
              <button
                type="button"
                onClick={resetDraft}
                aria-label="Batal mode edit"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              role="alert"
              className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {error}
            </motion.div>
          )}

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Jenis Layanan</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {(['Dine-In', 'Take-Away', 'Acara'] as OrderType[]).map((type) => {
                const selected = jenisPesanan === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setJenisPesanan(type)}
                    className={`relative min-h-[44px] px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      selected ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="order-type-active"
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 bg-white rounded-md shadow-xs"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{type}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="order-customer" className="block text-xs font-medium text-slate-700 mb-1.5">
              Nomor Meja / Nama Pemesan
            </label>
            <input
              id="order-customer"
              type="text"
              required
              value={namaPelanggan}
              onChange={(e) => setNamaPelanggan(e.target.value)}
              placeholder={
                jenisPesanan === 'Dine-In'
                  ? 'Contoh: Meja 04'
                  : jenisPesanan === 'Acara'
                    ? 'Contoh: Ibu Ratna (0812...)'
                    : 'Contoh: Pak Budi'
              }
              className="w-full min-h-[44px] px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 transition-colors"
            />
          </div>

          <div>
            <label htmlFor="order-note" className="block text-xs font-medium text-slate-700 mb-1.5">
              Catatan Dapur (Opsional)
            </label>
            <input
              id="order-note"
              type="text"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Contoh: Tanpa seledri, kuah dipisah, sambal banyak"
              className="w-full min-h-[44px] px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 transition-colors"
            />
          </div>

          <div className="pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-2">
              <span>Daftar Item Dipilih</span>
              <span className="font-mono font-semibold tabular-nums text-emerald-700">{totalItems} porsi</span>
            </div>

            {cartLines.length === 0 ? (
              <div className="py-6 text-center border border-dashed border-slate-200 rounded-lg">
                <ShoppingBag className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
                <p className="text-xs text-slate-500">Belum ada menu dipilih</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto pr-1">
                <AnimatePresence initial={false}>
                  {cartLines.map(({ menu, jumlah, subtotal }) => (
                    <motion.div
                      key={menu.id_menu}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.14 }}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">{menu.nama_menu}</p>
                        <p className="text-xs font-mono text-slate-500 tabular-nums">
                          {jumlah} x {formatRupiah(menu.harga)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                          {formatRupiah(subtotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(menu, -jumlah)}
                          aria-label={`Hapus ${menu.nama_menu}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Total Tagihan</span>
              <span className="text-xl font-mono font-bold text-emerald-800 tabular-nums">
                {formatRupiah(totalBayar)}
              </span>
            </div>

            <motion.button
              whileTap={{ scale: 0.985 }}
              transition={{ duration: 0.08 }}
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {submitting
                ? 'Menyimpan...'
                : editingOrder
                  ? 'Simpan Perubahan Pesanan'
                  : 'Simpan Pesanan & Kirim ke Dapur'}
            </motion.button>

            {editingOrder && (
              <motion.button
                whileTap={{ scale: 0.985 }}
                type="button"
                disabled={submitting}
                onClick={handleCancelOrder}
                className="w-full min-h-[44px] px-4 border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Batalkan Pesanan Ini
              </motion.button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
