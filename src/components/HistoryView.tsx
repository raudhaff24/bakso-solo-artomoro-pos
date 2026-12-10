import React, { useCallback, useEffect, useState } from 'react';
import { History, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatDateTimeID, formatRupiah, todayIsoDate } from '../lib/api.ts';
import { fetchOrderHistoryFirestore } from '../lib/firestorePos.ts';
import type { OrderStatus, OrderType, PesananDTO } from '../types/pos.ts';

export function HistoryView() {
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [endDate, setEndDate] = useState(todayIsoDate());
  const [jenis, setJenis] = useState<OrderType | ''>('');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [search, setSearch] = useState('');
  const [orders, setOrders] = useState<PesananDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<PesananDTO | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchOrderHistoryFirestore({
        startDate,
        endDate,
        jenis,
        status,
        search,
      });
      setOrders(list);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, jenis, status, search]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Dari Tanggal</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full min-h-[44px] px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Sampai Tanggal</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full min-h-[44px] px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Jenis Layanan</label>
          <select
            value={jenis}
            onChange={(e) => setJenis(e.target.value as OrderType | '')}
            className="w-full min-h-[44px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="">Semua Layanan</option>
            <option value="Dine-In">Dine-In</option>
            <option value="Take-Away">Take-Away</option>
            <option value="Acara">Acara</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Status Transaksi</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as OrderStatus | '')}
            className="w-full min-h-[44px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="">Semua Status</option>
            <option value="Lunas">Lunas</option>
            <option value="Batal">Batal</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Cari Pelanggan / ID</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nama, meja, nomor..."
              className="w-full min-h-[44px] pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <History className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
            <h3 className="text-base font-semibold text-slate-900">Belum ada riwayat transaksi</h3>
            <p className="text-sm text-slate-500 mt-1">
              Transaksi yang telah dibayar Lunas atau dibatalkan pada rentang tanggal tersebut akan muncul di sini.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">ID &amp; Waktu</th>
                  <th className="py-3 px-3 text-left font-medium">Pelanggan / Meja</th>
                  <th className="py-3 px-3 text-left font-medium">Layanan</th>
                  <th className="py-3 px-3 text-left font-medium">Metode</th>
                  <th className="py-3 px-3 text-right font-medium">Total</th>
                  <th className="py-3 px-4 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((ord) => (
                  <tr
                    key={ord.id_pesanan}
                    onClick={() => setSelectedOrder(ord)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono font-semibold text-slate-900">#{ord.id_pesanan}</span>
                      <span className="block text-xs font-mono text-slate-500 tabular-nums">
                        {formatDateTimeID(ord.tanggal_pesanan)}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-900">{ord.nama_pelanggan}</td>
                    <td className="py-3 px-3 text-slate-600">{ord.jenis_pesanan}</td>
                    <td className="py-3 px-3 text-slate-600">{ord.metode_bayar || '-'}</td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatRupiah(ord.total_bayar)}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-semibold">
                      <span className={ord.status_pesanan === 'Lunas' ? 'text-green-700' : 'text-red-700'}>
                        {ord.status_pesanan}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AnimatePresence>
        {selectedOrder && (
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
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Detail Transaksi #{selectedOrder.id_pesanan}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {formatDateTimeID(selectedOrder.tanggal_pesanan)} · {selectedOrder.jenis_pesanan}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  aria-label="Tutup detail"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs text-slate-600 space-y-1">
                <p>
                  Pelanggan: <span className="font-semibold text-slate-900">{selectedOrder.nama_pelanggan}</span>
                </p>
                <p>
                  Pencatat: <span className="font-medium text-slate-800">{selectedOrder.nama_pencatat}</span>
                </p>
                {selectedOrder.catatan && (
                  <p>
                    Catatan: <span className="font-medium text-slate-800">{selectedOrder.catatan}</span>
                  </p>
                )}
              </div>

              <div className="border-t border-b border-slate-200 py-3 space-y-2 text-sm">
                {selectedOrder.items.map((it) => (
                  <div key={it.id_detail} className="flex justify-between gap-2">
                    <span className="text-slate-800">
                      {it.nama_menu} <span className="font-mono text-xs text-slate-500">x{it.jumlah}</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-900">{formatRupiah(it.subtotal)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1 text-sm">
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Total ({selectedOrder.status_pesanan})</span>
                  <span className="font-mono tabular-nums">{formatRupiah(selectedOrder.total_bayar)}</span>
                </div>
                {selectedOrder.status_pesanan === 'Lunas' && (
                  <>
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Dibayar ({selectedOrder.metode_bayar})</span>
                      <span className="font-mono tabular-nums">{formatRupiah(selectedOrder.uang_diterima)}</span>
                    </div>
                    <div className="flex justify-between text-xs text-emerald-800 font-medium">
                      <span>Kembalian</span>
                      <span className="font-mono tabular-nums">{formatRupiah(selectedOrder.kembalian)}</span>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="w-full min-h-[44px] bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white rounded-lg cursor-pointer"
              >
                Tutup
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
