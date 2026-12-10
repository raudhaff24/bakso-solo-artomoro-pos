import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CreditCard, PenLine, Printer, QrCode, Receipt, Wallet } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatDateTimeID, formatRupiah, formatTimeShort } from '../lib/api.ts';
import { payOrderFirestore } from '../lib/firestorePos.ts';
import type { PaymentMethod, PesananDTO } from '../types/pos.ts';

interface CashierPosViewProps {
  activeOrders: PesananDTO[];
  initialOrderId: number | null;
  onPaymentCompleted: (paidOrder: PesananDTO) => void;
  onEditOrderItems: (order: PesananDTO) => void;
}

export function CashierPosView({
  activeOrders,
  initialOrderId,
  onPaymentCompleted,
  onEditOrderItems,
}: CashierPosViewProps) {
  const [selectedId, setSelectedId] = useState<number | null>(initialOrderId);
  const [metodeBayar, setMetodeBayar] = useState<PaymentMethod>('Tunai');
  const [uangInput, setUangInput] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [receiptOrder, setReceiptOrder] = useState<PesananDTO | null>(null);

  useEffect(() => {
    if (initialOrderId) {
      setSelectedId(initialOrderId);
    } else if (activeOrders.length > 0 && (!selectedId || !activeOrders.some((o) => o.id_pesanan === selectedId))) {
      setSelectedId(activeOrders[0].id_pesanan);
    }
  }, [initialOrderId, activeOrders, selectedId]);

  const selectedOrder = useMemo(
    () => activeOrders.find((o) => o.id_pesanan === selectedId) ?? null,
    [activeOrders, selectedId]
  );

  useEffect(() => {
    setError('');
    setUangInput('');
  }, [selectedId, metodeBayar]);

  const nominalTunai = Number(uangInput || 0);
  const kembalian =
    selectedOrder && metodeBayar === 'Tunai' ? nominalTunai - selectedOrder.total_bayar : 0;
  const isCashInsufficient =
    Boolean(selectedOrder) && metodeBayar === 'Tunai' && nominalTunai < (selectedOrder?.total_bayar ?? 0);

  async function handleConfirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder) return;
    if (metodeBayar === 'Tunai' && nominalTunai < selectedOrder.total_bayar) {
      setError('Nominal pembayaran kurang dari total tagihan');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const paid = await payOrderFirestore(
        selectedOrder,
        metodeBayar,
        metodeBayar === 'Tunai' ? nominalTunai : selectedOrder.total_bayar
      );
      setReceiptOrder(paid);
      onPaymentCompleted(paid);
      setUangInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses pembayaran.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {activeOrders.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl py-16 px-6 text-center">
          <Receipt className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">Belum ada tagihan aktif di kasir</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Pesanan yang masih berstatus Diproses akan tampil di sini untuk penyelesaian pembayaran Tunai, QRIS, atau Transfer.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Unpaid active orders list */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Tagihan Belum Lunas ({activeOrders.length})
              </h2>
              <span className="text-xs text-slate-500">Pilih untuk bayar</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {activeOrders.map((ord) => {
                const isSelected = ord.id_pesanan === selectedOrder?.id_pesanan;
                return (
                  <button
                    key={ord.id_pesanan}
                    type="button"
                    onClick={() => setSelectedId(ord.id_pesanan)}
                    className={`w-full min-h-[68px] px-4 py-3.5 text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                      isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        <span className="font-mono text-slate-500 mr-2">#{ord.id_pesanan}</span>
                        {ord.nama_pelanggan}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
                        <span>{ord.jenis_pesanan}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatTimeShort(ord.tanggal_pesanan)}</span>
                        <span aria-hidden="true">·</span>
                        <span className={ord.status_dapur === 'Disajikan' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {ord.status_dapur === 'Disajikan' ? 'Siap Bayar' : 'Diproses Dapur'}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-slate-900 tabular-nums shrink-0">
                      {formatRupiah(ord.total_bayar)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Cashier Payment Panel */}
          {selectedOrder && (
            <motion.form
              key={selectedOrder.id_pesanan}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleConfirmPayment}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <p className="text-xs text-slate-500">
                    Pesanan <span className="font-mono font-semibold text-slate-700">#{selectedOrder.id_pesanan}</span> ·{' '}
                    {selectedOrder.jenis_pesanan} · Dicatat oleh {selectedOrder.nama_pencatat || 'Karyawan'}
                  </p>
                  <h2 className="text-xl font-bold text-slate-900 mt-0.5">{selectedOrder.nama_pelanggan}</h2>
                </div>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => onEditOrderItems(selectedOrder)}
                  className="min-h-[44px] px-3.5 border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 rounded-lg flex items-center gap-1.5 whitespace-nowrap self-start cursor-pointer"
                >
                  <PenLine className="w-3.5 h-3.5" />
                  <span>Ubah Item Pesanan</span>
                </motion.button>
              </div>

              {/* Itemized Bill */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3.5 text-left font-medium">Menu</th>
                      <th className="py-2.5 px-3 text-right font-medium">Porsi</th>
                      <th className="py-2.5 px-3 text-right font-medium">Harga</th>
                      <th className="py-2.5 px-3.5 text-right font-medium">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedOrder.items.map((item) => (
                      <tr key={item.id_detail}>
                        <td className="py-2.5 px-3.5 font-medium text-slate-900">{item.nama_menu}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {item.jumlah}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {formatRupiah(item.harga_satuan)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                          {formatRupiah(item.subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="bg-emerald-50/70 px-3.5 py-3 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-800">Total Tagihan</span>
                  <span className="text-2xl font-mono font-bold text-emerald-800 tabular-nums">
                    {formatRupiah(selectedOrder.total_bayar)}
                  </span>
                </div>
              </div>

              {/* Payment Method */}
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-2">Metode Pembayaran</span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'Tunai',
                        label: 'Tunai',
                        icon: Wallet,
                        activeClass: 'border-emerald-700 bg-emerald-50 text-emerald-900',
                      },
                      {
                        id: 'QRIS',
                        label: 'QRIS Statis',
                        icon: QrCode,
                        activeClass: 'border-indigo-700 bg-indigo-50 text-indigo-900',
                      },
                      {
                        id: 'Transfer',
                        label: 'Transfer Bank',
                        icon: CreditCard,
                        activeClass: 'border-sky-700 bg-sky-50 text-sky-900',
                      },
                    ] as const
                  ).map(({ id, label, icon: Icon, activeClass }) => (
                    <motion.button
                      key={id}
                      whileTap={{ scale: 0.97 }}
                      transition={{ duration: 0.08 }}
                      type="button"
                      onClick={() => setMetodeBayar(id)}
                      className={`min-h-[48px] px-3 rounded-lg border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                        metodeBayar === id
                          ? activeClass
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="whitespace-nowrap">{label}</span>
                    </motion.button>
                  ))}
                </div>
              </div>

              {metodeBayar === 'Tunai' ? (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="cash-received" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Nominal Uang Diterima (Rp)
                    </label>
                    <input
                      id="cash-received"
                      type="number"
                      min={0}
                      step={500}
                      required
                      value={uangInput}
                      onChange={(e) => {
                        setError('');
                        setUangInput(e.target.value);
                      }}
                      placeholder="Masukkan nominal uang tunai"
                      className="w-full min-h-[48px] px-4 text-lg font-mono font-semibold tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 transition-colors"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => setUangInput(String(selectedOrder.total_bayar))}
                      className="min-h-[40px] px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-mono font-semibold text-emerald-800 cursor-pointer"
                    >
                      Uang Pas ({formatRupiah(selectedOrder.total_bayar)})
                    </motion.button>
                    {[20000, 50000, 100000].map((preset) => (
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        key={preset}
                        type="button"
                        onClick={() => setUangInput(String(preset))}
                        className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-mono font-medium text-slate-800 cursor-pointer"
                      >
                        {formatRupiah(preset)}
                      </motion.button>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-700">Uang Kembalian</span>
                    <span
                      className={`text-lg font-mono font-bold tabular-nums ${
                        isCashInsufficient && uangInput !== '' ? 'text-red-700' : 'text-emerald-800'
                      }`}
                    >
                      {uangInput === ''
                        ? 'Rp 0'
                        : isCashInsufficient
                          ? 'Kurang'
                          : formatRupiah(kembalian)}
                    </span>
                  </div>

                  {isCashInsufficient && uangInput !== '' && (
                    <p role="alert" className="text-xs font-medium text-red-700">
                      Nominal pembayaran kurang dari total tagihan
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-indigo-50/60 border border-indigo-200 text-sm text-slate-700 space-y-1">
                  <p className="font-semibold text-indigo-950">
                    Verifikasi Manual Pembayaran {metodeBayar}
                  </p>
                  <p className="text-xs text-slate-700">
                    Pastikan notifikasi mutasi masuk sebesar{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {formatRupiah(selectedOrder.total_bayar)}
                    </span>{' '}
                    telah diterima di perangkat kasir sebelum menekan Konfirmasi Pembayaran.
                  </p>
                </div>
              )}

              {error && (
                <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <motion.button
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.08 }}
                type="submit"
                disabled={submitting || (metodeBayar === 'Tunai' && (uangInput === '' || isCashInsufficient))}
                className="w-full min-h-[48px] px-5 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {submitting ? 'Memproses Pembayaran...' : 'Konfirmasi Pembayaran Lunas'}
              </motion.button>
            </motion.form>
          )}
        </div>
      )}

      {/* Payment Receipt Modal */}
      <AnimatePresence>
        {receiptOrder && (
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
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">Pembayaran Lunas</h3>
                  <p className="text-xs text-slate-500">
                    Transaksi #{receiptOrder.id_pesanan} · {formatDateTimeID(receiptOrder.updated_at)}
                  </p>
                </div>
              </div>

              <div className="text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-900">Kedai Bakso Solo Artomoro</p>
                <p>Jl. Cut Nyak Dhien No. 28, Windusengkahan, Kuningan</p>
                <p className="pt-1">
                  Pelanggan: <span className="font-medium text-slate-900">{receiptOrder.nama_pelanggan}</span> ({receiptOrder.jenis_pesanan})
                </p>
              </div>

              <div className="border-t border-b border-dashed border-slate-200 py-3 space-y-1.5 text-xs">
                {receiptOrder.items.map((item) => (
                  <div key={item.id_detail} className="flex justify-between gap-2">
                    <span className="text-slate-800">
                      {item.nama_menu} <span className="font-mono text-slate-500">x{item.jumlah}</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-900">{formatRupiah(item.subtotal)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Total Bayar ({receiptOrder.metode_bayar})</span>
                  <span className="font-mono tabular-nums">{formatRupiah(receiptOrder.total_bayar)}</span>
                </div>
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Uang Diterima</span>
                  <span className="font-mono tabular-nums">{formatRupiah(receiptOrder.uang_diterima)}</span>
                </div>
                <div className="flex justify-between text-xs font-semibold text-emerald-800">
                  <span>Kembalian</span>
                  <span className="font-mono tabular-nums">{formatRupiah(receiptOrder.kembalian)}</span>
                </div>
              </div>

              <div className="pt-2 flex gap-2 no-print">
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 min-h-[44px] px-4 border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-800 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Struk</span>
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => setReceiptOrder(null)}
                  className="flex-1 min-h-[44px] px-4 bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white rounded-lg cursor-pointer"
                >
                  Selesai
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
