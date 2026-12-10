import React, { useState } from 'react';
import { Check, RefreshCw, UtensilsCrossed } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatTimeShort } from '../lib/api.ts';
import { updateKitchenStatusFirestore } from '../lib/firestorePos.ts';
import type { KitchenStatus, PesananDTO } from '../types/pos.ts';

interface KitchenQueueViewProps {
  activeOrders: PesananDTO[];
  onRefresh: () => Promise<void>;
  onUpdated: (order: PesananDTO) => void;
}

export function KitchenQueueView({ activeOrders, onRefresh, onUpdated }: KitchenQueueViewProps) {
  const [filter, setFilter] = useState<'Menunggu' | 'Disajikan' | 'all'>('Menunggu');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const sortedOrders = [...activeOrders]
    .filter((o) => (filter === 'all' ? true : o.status_dapur === filter))
    .sort((a, b) => a.id_pesanan - b.id_pesanan);

  const waitingCount = activeOrders.filter((o) => o.status_dapur === 'Menunggu').length;
  const servedCount = activeOrders.filter((o) => o.status_dapur === 'Disajikan').length;

  async function handleToggleKitchen(order: PesananDTO, nextStatus: KitchenStatus) {
    setUpdatingId(order.id_pesanan);
    try {
      const updated = await updateKitchenStatusFirestore(order, nextStatus);
      onUpdated(updated);
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'Menunggu', label: `Perlu Disiapkan (${waitingCount})` },
              { id: 'Disajikan', label: `Sudah Disajikan (${servedCount})` },
              { id: 'all', label: `Semua Aktif (${activeOrders.length})` },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`relative min-h-[44px] px-3.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="kitchen-filter-active"
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 bg-white rounded-md shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <motion.button
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={handleManualRefresh}
          disabled={refreshing}
          className="min-h-[44px] px-4 border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 rounded-lg flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-emerald-700' : ''}`} />
          <span>Segarkan Antrean</span>
        </motion.button>
      </div>

      {sortedOrders.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl py-16 px-6 text-center">
          <UtensilsCrossed className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">
            {filter === 'Menunggu' ? 'Semua pesanan sudah selesai disiapkan' : 'Tidak ada pesanan di kategori ini'}
          </h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Pesanan baru yang diinput oleh pelayan akan muncul secara otomatis di urutan terlama terlebih dahulu.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <AnimatePresence initial={false}>
            {sortedOrders.map((order) => {
              const isServed = order.status_dapur === 'Disajikan';
              return (
                <motion.div
                  key={order.id_pesanan}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                    order.is_updated === 1
                      ? 'border-amber-400 bg-amber-50/20'
                      : isServed
                        ? 'border-emerald-200 bg-emerald-50/20'
                        : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            #{order.id_pesanan}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{order.jenis_pesanan}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatTimeShort(order.tanggal_pesanan)}</span>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 truncate mt-1">
                          {order.nama_pelanggan}
                        </h3>
                      </div>

                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          isServed ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {isServed ? 'Selesai Disajikan' : 'Sedang Diproses'}
                      </span>
                    </div>

                    {order.is_updated === 1 && (
                      <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
                        Perubahan item pesanan baru diterima — periksa rincian porsi.
                      </div>
                    )}

                    <ul className="divide-y divide-slate-100">
                      {order.items.map((item) => (
                        <li key={item.id_detail} className="py-2 flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-slate-800">{item.nama_menu}</span>
                          <span className="font-mono text-sm font-bold text-slate-900 tabular-nums shrink-0">
                            {item.jumlah}x
                          </span>
                        </li>
                      ))}
                    </ul>

                    {order.catatan && (
                      <div className="pt-2 border-t border-slate-100">
                        <p className="text-xs text-slate-500">Catatan Khusus:</p>
                        <p className="text-sm font-semibold text-amber-900 mt-0.5">{order.catatan}</p>
                      </div>
                    )}
                  </div>

                  <div className="pt-2">
                    {isServed ? (
                      <motion.button
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        disabled={updatingId === order.id_pesanan}
                        onClick={() => handleToggleKitchen(order, 'Menunggu')}
                        className="w-full min-h-[44px] px-4 border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        Kembalikan ke Antrean Dapur
                      </motion.button>
                    ) : (
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        transition={{ duration: 0.08 }}
                        type="button"
                        disabled={updatingId === order.id_pesanan}
                        onClick={() => handleToggleKitchen(order, 'Disajikan')}
                        className="w-full min-h-[46px] px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          {updatingId === order.id_pesanan ? 'Menyimpan...' : 'Tandai Selesai Disajikan'}
                        </span>
                      </motion.button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
