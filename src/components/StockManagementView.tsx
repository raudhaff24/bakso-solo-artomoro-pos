import React, { useState } from 'react';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Package, Plus, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatDateTimeID } from '../lib/api.ts';
import {
  createBahanBakuFirestore,
  recordStockMutationFirestore,
} from '../lib/firestorePos.ts';
import type { BahanBakuDTO, LogStokDTO, StockMutationType, UserDTO } from '../types/pos.ts';

interface StockManagementViewProps {
  currentUser: UserDTO;
  items: BahanBakuDTO[];
  logs: LogStokDTO[];
  onRefresh: () => Promise<void>;
}

export function StockManagementView({ currentUser, items, logs, onRefresh }: StockManagementViewProps) {
  const [selectedBahanId, setSelectedBahanId] = useState<number>(items[0]?.id_bahan ?? 0);
  const [jenisMutasi, setJenisMutasi] = useState<StockMutationType>('Masuk');
  const [jumlah, setJumlah] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [showAddBahan, setShowAddBahan] = useState(false);
  const [newNama, setNewNama] = useState('');
  const [newSatuan, setNewSatuan] = useState('');
  const [newStokAwal, setNewStokAwal] = useState('');
  const [newStokMin, setNewStokMin] = useState('');
  const [addError, setAddError] = useState('');

  React.useEffect(() => {
    if (items.length > 0 && !items.some((b) => b.id_bahan === selectedBahanId)) {
      setSelectedBahanId(items[0].id_bahan);
    }
  }, [items, selectedBahanId]);

  const lowStockItems = items.filter((b) => b.stok_sisa <= b.stok_minimum);

  async function handleSaveMutation(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const targetBahan = items.find((b) => b.id_bahan === selectedBahanId);
    if (!targetBahan) {
      setError('Pilih bahan baku terlebih dahulu');
      return;
    }

    setSubmitting(true);
    try {
      const res = await recordStockMutationFirestore(currentUser, targetBahan, {
        jenis_mutasi: jenisMutasi,
        jumlah_perubahan: Number(jumlah),
        keterangan,
      });
      setJumlah('');
      setKeterangan('');
      setSuccessMsg(
        res.lowStockAlert
          ? `Mutasi tersimpan. Peringatan: stok ${targetBahan.nama_bahan} kini ${res.nextStock} ${targetBahan.satuan} (mencapai batas minimum).`
          : `Mutasi stok ${targetBahan.nama_bahan} berhasil dicatat.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencatat mutasi stok.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddBahan(e: React.FormEvent) {
    e.preventDefault();
    setAddError('');
    try {
      await createBahanBakuFirestore({
        nama_bahan: newNama,
        satuan: newSatuan,
        stok_sisa: Number(newStokAwal || 0),
        stok_minimum: Number(newStokMin || 0),
      });
      setNewNama('');
      setNewSatuan('');
      setNewStokAwal('');
      setNewStokMin('');
      setShowAddBahan(false);
      await onRefresh();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Gagal menambah bahan baku.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Low Stock Alert Banner (KF-06) */}
      {lowStockItems.length > 0 && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-amber-950">
              Peringatan Stok Menipis ({lowStockItems.length} bahan baku perlu belanja ulang)
            </h3>
            <p className="text-xs text-amber-800 mt-1 leading-relaxed">
              {lowStockItems
                .map((b) => `${b.nama_bahan} (${b.stok_sisa} ${b.satuan} / min ${b.stok_minimum})`)
                .join(' · ')}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Bahan Baku Inventory List (7 cols) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Master Persediaan Bahan Baku</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pantau sisa stok dapur dan ambang batas pengadaan ulang.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddBahan(true)}
              className="min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Bahan</span>
            </button>
          </div>

          {items.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <Package className="w-7 h-7 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-800">Belum ada data bahan baku</p>
              <p className="text-xs text-slate-500 mt-1">
                Tambahkan bahan utama seperti daging sapi, mie kuning, bihun, dan bumbu dapur.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-medium">Nama Bahan</th>
                    <th className="py-2.5 px-3 text-right font-medium">Sisa Stok</th>
                    <th className="py-2.5 px-3 text-right font-medium">Batas Min</th>
                    <th className="py-2.5 px-4 text-right font-medium">Kondisi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((b) => {
                    const isLow = b.stok_sisa <= b.stok_minimum;
                    return (
                      <tr
                        key={b.id_bahan}
                        onClick={() => setSelectedBahanId(b.id_bahan)}
                        className={`cursor-pointer transition-colors ${
                          selectedBahanId === b.id_bahan ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {b.nama_bahan}
                          <span className="text-xs text-slate-500 ml-1.5 font-normal">({b.satuan})</span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                          {b.stok_sisa}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500">
                          {b.stok_minimum}
                        </td>
                        <td className="py-3 px-4 text-right text-xs font-semibold whitespace-nowrap">
                          {isLow ? (
                            <span className="text-amber-700">Stok Menipis</span>
                          ) : (
                            <span className="text-green-700">Aman</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Mutasi Stok Form (5 cols) */}
        <form
          onSubmit={handleSaveMutation}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">Catat Mutasi Stok Harian</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih Masuk untuk pembelian bahan, atau Keluar untuk pemakaian dapur.
            </p>
          </div>

          {error && (
            <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {successMsg && (
            <div role="status" className="px-3.5 py-2.5 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800">
              {successMsg}
            </div>
          )}

          <div>
            <label htmlFor="mutasi-bahan" className="block text-xs font-medium text-slate-700 mb-1.5">
              Bahan Baku
            </label>
            <select
              id="mutasi-bahan"
              value={selectedBahanId}
              onChange={(e) => setSelectedBahanId(Number(e.target.value))}
              className="w-full min-h-[44px] px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            >
              {items.map((b) => (
                <option key={b.id_bahan} value={b.id_bahan}>
                  {b.nama_bahan} (Sisa: {b.stok_sisa} {b.satuan})
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Jenis Mutasi</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setJenisMutasi('Masuk')}
                className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  jenisMutasi === 'Masuk'
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>Stok Masuk</span>
              </button>
              <button
                type="button"
                onClick={() => setJenisMutasi('Keluar')}
                className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  jenisMutasi === 'Keluar'
                    ? 'border-amber-600 bg-amber-50 text-amber-800'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Stok Keluar</span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="mutasi-jumlah" className="block text-xs font-medium text-slate-700 mb-1.5">
              Jumlah Perubahan
            </label>
            <input
              id="mutasi-jumlah"
              type="number"
              step="0.1"
              min="0.1"
              required
              value={jumlah}
              onChange={(e) => setJumlah(e.target.value)}
              placeholder="Contoh: 2.5"
              className="w-full min-h-[44px] px-3.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div>
            <label htmlFor="mutasi-ket" className="block text-xs font-medium text-slate-700 mb-1.5">
              Keterangan
            </label>
            <input
              id="mutasi-ket"
              type="text"
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder={jenisMutasi === 'Masuk' ? 'Contoh: Belanja daging pagi pasar baru' : 'Contoh: Pemakaian dapur shift siang'}
              className="w-full min-h-[44px] px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || items.length === 0}
            className="w-full min-h-[46px] px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Mutasi Stok'}
          </button>
        </form>
      </div>

      {/* Audit Trail Log Stok */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Riwayat Audit Mutasi Stok Terbaru</h2>
        </div>
        {logs.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">Belum ada catatan mutasi stok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 text-left font-medium">Waktu</th>
                  <th className="py-2.5 px-3 text-left font-medium">Bahan Baku</th>
                  <th className="py-2.5 px-3 text-left font-medium">Mutasi</th>
                  <th className="py-2.5 px-3 text-right font-medium">Jumlah</th>
                  <th className="py-2.5 px-3 text-left font-medium">Keterangan</th>
                  <th className="py-2.5 px-4 text-left font-medium">Pencatat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id_log} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateTimeID(l.tanggal_log)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{l.nama_bahan}</td>
                    <td className="py-2.5 px-3 text-xs font-semibold">
                      <span className={l.jenis_mutasi === 'Masuk' ? 'text-green-700' : 'text-amber-700'}>
                        {l.jenis_mutasi}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {l.jenis_mutasi === 'Masuk' ? '+' : '-'}{l.jumlah_perubahan} {l.satuan}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{l.keterangan || '-'}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">{l.nama_pencatat}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tambah Bahan Baku */}
      <AnimatePresence>
        {showAddBahan && (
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
                <h3 className="text-base font-semibold text-slate-900">Tambah Bahan Baku Baru</h3>
                <button
                  type="button"
                  onClick={() => setShowAddBahan(false)}
                  aria-label="Tutup"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {addError && (
                <div role="alert" className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {addError}
                </div>
              )}

              <form onSubmit={handleAddBahan} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Bahan Baku</label>
                  <input
                    type="text"
                    required
                    value={newNama}
                    onChange={(e) => setNewNama(e.target.value)}
                    placeholder="Contoh: Bakso Urat Beku"
                    className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Satuan Ukur</label>
                  <input
                    type="text"
                    required
                    value={newSatuan}
                    onChange={(e) => setNewSatuan(e.target.value)}
                    placeholder="Contoh: kg, ikat, bungkus, potong"
                    className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Stok Awal</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      required
                      value={newStokAwal}
                      onChange={(e) => setNewStokAwal(e.target.value)}
                      className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Batas Minimum</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      required
                      value={newStokMin}
                      onChange={(e) => setNewStokMin(e.target.value)}
                      className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>
                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddBahan(false)}
                    className="flex-1 min-h-[44px] border border-slate-300 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white rounded-lg cursor-pointer"
                  >
                    Simpan Bahan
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
