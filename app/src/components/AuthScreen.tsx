import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { signInWithPopup, signOut } from 'firebase/auth';
import { LogOut, ShieldCheck, UserCheck, WifiOff } from 'lucide-react';
import { motion } from 'motion/react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { auth, googleProvider } from '../lib/firebase.ts';
import { completeFirstOwnerSetup } from '../lib/firestorePos.ts';
import type { UserDTO } from '../types/pos.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface AuthScreenProps {
  firebaseUser: User | null;
  pendingState: 'sign_in' | 'needs_owner_setup' | 'uninvited' | 'disabled';
  pendingEmail?: string;
  onOwnerSetupCompleted: (user: UserDTO) => void;
}

export function AuthScreen({
  firebaseUser,
  pendingState,
  pendingEmail,
  onOwnerSetupCompleted,
}: AuthScreenProps) {
  const { isOnline } = useOnlineStatus();
  const [nama, setNama] = useState(firebaseUser?.displayName || '');
  const [seedCatalog, setSeedCatalog] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  React.useEffect(() => {
    if (firebaseUser?.displayName && !nama) {
      setNama(firebaseUser.displayName);
    }
  }, [firebaseUser, nama]);

  async function handleGoogleLogin() {
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleOwnerSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    setError('');
    setLoading(true);
    try {
      const owner = await completeFirstOwnerSetup(firebaseUser, nama, seedCatalog);
      onOwnerSetupCompleted(owner);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktifkan akun pemilik.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitchAccount() {
    setError('');
    await signOut(auth);
  }

  const isSetup = pendingState === 'needs_owner_setup';

  return (
    <div className="min-h-screen bg-slate-100/80 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="mx-auto w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm"
      >
        <div className="lg:col-span-5 bg-gradient-to-br from-[#0B221E] via-[#0E2F29] to-[#071614] text-white p-8 flex flex-col justify-between relative overflow-hidden">
          <div className="relative z-10">
            <div className="flex items-center gap-3 mb-8">
              <svg
                width="38"
                height="38"
                viewBox="0 0 36 36"
                fill="none"
                aria-hidden="true"
                className="shrink-0"
              >
                <rect width="36" height="36" rx="9" fill="#059669" />
                <path
                  d="M9 19C9 23.9706 13.0294 28 18 28C22.9706 28 27 23.9706 27 19H9Z"
                  fill="#ECFDF5"
                />
                <circle cx="14.5" cy="14.5" r="2.2" fill="#ECFDF5" />
                <circle cx="20.5" cy="13.5" r="2.5" fill="#FDE68A" />
                <path d="M12 10L25 10" stroke="#A7F3D0" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
              <span className="font-display font-semibold text-base tracking-tight text-white">
                Kedai Bakso Solo Artomoro
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-white leading-snug">
              {isSetup
                ? 'Aktivasi Akun Pemilik Usaha'
                : 'Sistem Pemesanan, Kasir & Stok Cloud'}
            </h1>
            <p className="mt-3 text-sm text-emerald-100/80 leading-relaxed">
              {isSetup
                ? 'Lengkapi profil pemilik usaha untuk mengaktifkan basis data Firebase dan katalog awal kedai.'
                : 'Masuk dengan akun Google Anda. Seluruh data pesanan, antrean dapur, dan stok bahan tersinkron langsung di Firebase Cloud.'}
            </p>
          </div>

          <div className="relative z-10 mt-10 pt-6 border-t border-emerald-900/70 text-xs text-emerald-200/70 space-y-1.5">
            <p className="text-emerald-50 font-medium">Jl. Cut Nyak Dhien No. 28, Windusengkahan</p>
            <p>Kecamatan Kuningan, Kabupaten Kuningan, Jawa Barat</p>
          </div>
        </div>

        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
          <div className="mb-6">
            <p className="text-xs font-semibold text-emerald-700 mb-1">
              {isSetup ? 'Pengaturan Awal Firebase' : 'Autentikasi Akun Google'}
            </p>
            <h2 className="text-xl font-bold text-slate-900">
              {isSetup
                ? 'Aktifkan Kedai Pertama Kali'
                : pendingState === 'uninvited'
                  ? 'Email Belum Terdaftar'
                  : pendingState === 'disabled'
                    ? 'Akun Dinonaktifkan'
                    : 'Masuk ke Aplikasi'}
            </h2>
          </div>

          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.15 }}
              role="alert"
              className="mb-5 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
            >
              {error}
            </motion.div>
          )}

          {pendingState === 'sign_in' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600 leading-relaxed">
                Gunakan akun Google Pemilik Usaha atau email Google Karyawan yang telah didaftarkan oleh Pemilik. Data aman meski perangkat berganti atau rusak.
              </p>

              {!isOnline && (
                <div
                  role="status"
                  className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed"
                >
                  <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Perangkat sedang offline. Login akun Google pertama kali memerlukan koneksi internet; setelah masuk, aplikasi tetap dapat dipakai saat offline.
                  </span>
                </div>
              )}

              <motion.button
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.1 }}
                type="button"
                disabled={loading || !isOnline}
                onClick={handleGoogleLogin}
                className="w-full min-h-[48px] px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-3 cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                <span>{loading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
              </motion.button>

              <PWAInstallButton className="w-full" />
            </div>
          )}

          {isSetup && firebaseUser && (
            <form onSubmit={handleOwnerSetupSubmit} className="space-y-4">
              <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Masuk sebagai <span className="font-mono font-semibold text-slate-900">{firebaseUser.email}</span>
              </div>

              <div>
                <label htmlFor="setup-nama" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nama Lengkap Pemilik
                </label>
                <input
                  id="setup-nama"
                  type="text"
                  required
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Contoh: Bapak Nedi Syahrialdy"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
              </div>

              <label className="flex items-start gap-3 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={seedCatalog}
                  onChange={(e) => setSeedCatalog(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                />
                <span className="text-sm text-slate-600 leading-snug">
                  Tambahkan data awal kategori menu (Bakso, Mie Ayam, Minuman, Paket Acara), daftar menu khas Solo Artomoro, serta bahan baku dapur.
                </span>
              </label>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="min-h-[46px] px-4 border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Ganti Akun
                </button>
                <motion.button
                  whileTap={{ scale: 0.985 }}
                  transition={{ duration: 0.1 }}
                  type="submit"
                  disabled={loading}
                  className="flex-1 min-h-[46px] px-5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{loading ? 'Mengaktifkan...' : 'Aktifkan Akun Pemilik & Masuk'}</span>
                </motion.button>
              </div>
            </form>
          )}

          {(pendingState === 'uninvited' || pendingState === 'disabled') && (
            <div className="space-y-4">
              <div className="px-4 py-3.5 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-950 leading-relaxed">
                {pendingState === 'disabled'
                  ? `Akun Google ${pendingEmail || ''} sedang dinonaktifkan oleh Pemilik Usaha.`
                  : `Email Google ${pendingEmail || ''} belum terdaftar di Kedai Bakso Solo Artomoro. Minta Pemilik Usaha menambahkan email ini di menu Akun Karyawan.`}
              </div>

              <button
                type="button"
                onClick={handleSwitchAccount}
                className="w-full min-h-[46px] px-5 border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Masuk dengan Akun Google Lain</span>
              </button>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Tersinkronisasi otomatis ke Firebase Firestore dengan perlindungan aturan keamanan berbasis peran.
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
