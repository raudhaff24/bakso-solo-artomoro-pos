import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  HardDriveDownload,
  History,
  LogOut,
  Menu as MenuIcon,
  Package,
  Plus,
  Receipt,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { CashierPosView } from './components/CashierPosView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { KitchenQueueView } from './components/KitchenQueueView.tsx';
import { MasterAndReportsView } from './components/MasterAndReportsView.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { OrderBuilderView } from './components/OrderBuilderView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { StockManagementView } from './components/StockManagementView.tsx';
import { auth } from './lib/firebase.ts';
import {
  clearCachedUserSession,
  resolveFirebaseSession,
  subscribeActiveOrders,
  subscribeCategories,
  subscribeIngredients,
  subscribeMenus,
  subscribeRecentStockLogs,
} from './lib/firestorePos.ts';
import type {
  BahanBakuDTO,
  KategoriMenuDTO,
  LogStokDTO,
  MenuDTO,
  PesananDTO,
  UserDTO,
} from './types/pos.ts';

type ActiveTab =
  | 'pesanan'
  | 'dapur'
  | 'kasir'
  | 'stok'
  | 'riwayat'
  | 'laporan'
  | 'master'
  | 'akun'
  | 'backup';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [pendingState, setPendingState] = useState<'sign_in' | 'needs_owner_setup' | 'uninvited' | 'disabled'>('sign_in');
  const [pendingEmail, setPendingEmail] = useState<string>('');
  const [user, setUser] = useState<UserDTO | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('pesanan');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [categories, setCategories] = useState<KategoriMenuDTO[]>([]);
  const [menus, setMenus] = useState<MenuDTO[]>([]);
  const [activeOrders, setActiveOrders] = useState<PesananDTO[]>([]);
  const [bahanItems, setBahanItems] = useState<BahanBakuDTO[]>([]);
  const [stockLogs, setStockLogs] = useState<LogStokDTO[]>([]);

  const [editingOrder, setEditingOrder] = useState<PesananDTO | null>(null);
  const [cashierTargetOrderId, setCashierTargetOrderId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setUser(null);
        setPendingState('sign_in');
        setPendingEmail('');
        setAuthReady(true);
        return;
      }

      setAuthReady(false);
      try {
        const res = await resolveFirebaseSession(fbUser);
        if (res.status === 'authenticated') {
          setUser(res.user);
          setActiveTab((prev) => (prev === 'pesanan' && res.user.role === 'Pemilik' ? 'laporan' : prev));
        } else if (res.status === 'needs_owner_setup') {
          setUser(null);
          setPendingState('needs_owner_setup');
        } else if (res.status === 'disabled') {
          setUser(null);
          setPendingState('disabled');
          setPendingEmail(res.email);
        } else {
          setUser(null);
          setPendingState('uninvited');
          setPendingEmail(res.email);
        }
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  // Real-Time Firestore Subscriptions (Only when Auth is Ready and User Authenticated)
  const userUid = user?.uid ?? '';
  useEffect(() => {
    if (!authReady || !userUid) return;

    const onErr = (err: Error) => setFatalError(err);
    const unsubCat = subscribeCategories(setCategories, onErr);
    const unsubMenu = subscribeMenus(setMenus, onErr);
    const unsubOrders = subscribeActiveOrders(setActiveOrders, onErr);
    const unsubBahan = subscribeIngredients(setBahanItems, onErr);
    const unsubLogs = subscribeRecentStockLogs(setStockLogs, onErr);

    return () => {
      unsubCat();
      unsubMenu();
      unsubOrders();
      unsubBahan();
      unsubLogs();
    };
  }, [authReady, userUid]);

  async function handleLogout() {
    clearCachedUserSession(user?.uid);
    await signOut(auth).catch(() => {});
    setUser(null);
    setEditingOrder(null);
    setCashierTargetOrderId(null);
    setActiveTab('pesanan');
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm font-medium text-slate-600">Menghubungkan ke aplikasi...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthScreen
          firebaseUser={firebaseUser}
          pendingState={pendingState}
          pendingEmail={pendingEmail}
          onOwnerSetupCompleted={(loggedInUser) => {
            setUser(loggedInUser);
            setActiveTab(loggedInUser.role === 'Pemilik' ? 'laporan' : 'pesanan');
          }}
        />
        <OfflineIndicator />
      </MotionConfig>
    );
  }

  const waitingKitchenCount = activeOrders.filter((o) => o.status_dapur === 'Menunggu').length;
  const lowStockCount = bahanItems.filter((b) => b.stok_sisa <= b.stok_minimum).length;

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
    pemilikOnly?: boolean;
  }> = [
    { id: 'pesanan', label: 'Buat Pesanan', icon: ClipboardList },
    { id: 'dapur', label: 'Antrean Dapur', icon: ChefHat, badgeCount: waitingKitchenCount },
    { id: 'kasir', label: 'Kasir POS', icon: Receipt, badgeCount: activeOrders.length },
    { id: 'stok', label: 'Manajemen Stok', icon: Package, badgeCount: lowStockCount },
    { id: 'riwayat', label: 'Riwayat Transaksi', icon: History },
    { id: 'laporan', label: 'Laporan Keuangan', icon: BarChart3, pemilikOnly: true },
    { id: 'master', label: 'Menu & Kategori', icon: Utensils, pemilikOnly: true },
    { id: 'akun', label: 'Akun Karyawan', icon: Users, pemilikOnly: true },
    { id: 'backup', label: 'Cadangan Cloud', icon: HardDriveDownload, pemilikOnly: true },
  ];

  const visibleNavItems = navItems.filter((item) => !item.pemilikOnly || user.role === 'Pemilik');
  const currentTitle = visibleNavItems.find((i) => i.id === activeTab)?.label ?? 'Operasional';

  function navigateTo(tab: ActiveTab) {
    setActiveTab(tab);
    setMobileDrawerOpen(false);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#0B1F1C] text-slate-100 sticky top-0 h-screen border-r border-emerald-950">
          <div className="px-5 h-16 border-b border-white/10 flex items-center gap-3">
            <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true" className="shrink-0">
              <rect width="36" height="36" rx="8" fill="#059669" />
              <path d="M9 19C9 23.9706 13.0294 28 18 28C22.9706 28 27 23.9706 27 19H9Z" fill="#ECFDF5" />
              <circle cx="14.5" cy="14.5" r="2.2" fill="#ECFDF5" />
              <circle cx="20.5" cy="13.5" r="2.5" fill="#FDE68A" />
            </svg>
            <span className="font-display font-bold text-sm tracking-tight text-white whitespace-nowrap truncate">
              Bakso Solo Artomoro
            </span>
          </div>

          <nav aria-label="Navigasi Utama" className="flex-1 p-3 space-y-1 overflow-y-auto">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`relative w-full min-h-[44px] px-3 rounded-lg text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active ? 'text-white' : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-active"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 bg-emerald-700 rounded-lg"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                    <span
                      className={`relative z-10 font-mono text-xs font-semibold tabular-nums ${
                        active
                          ? 'text-emerald-100'
                          : item.id === 'stok' || item.id === 'dapur'
                            ? 'text-amber-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-white/10 space-y-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{user.nama}</p>
              <p className="text-xs text-emerald-200/75 truncate">
                {user.role} · {user.email || user.username}
              </p>
            </div>
            <motion.button
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.1 }}
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[44px] px-3 border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar</span>
            </motion.button>
          </div>
        </aside>

        <header className="lg:hidden sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between gap-4">
          <span className="font-display font-bold text-sm text-slate-900 truncate">
            {currentTitle}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Menu lainnya"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <MenuIcon className="w-5 h-5" />
            </button>
          </div>
        </header>

        <div className="flex-1 min-w-0 flex flex-col">
          <header className="hidden lg:flex h-16 bg-white border-b border-slate-200 px-8 items-center justify-between gap-8">
            <h1 className="text-lg font-bold text-slate-900 whitespace-nowrap">{currentTitle}</h1>
            <div className="flex items-center gap-3 shrink-0">
              <PWAInstallButton />
              {activeTab !== 'pesanan' && (
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  transition={{ duration: 0.1 }}
                  type="button"
                  onClick={() => {
                    setEditingOrder(null);
                    navigateTo('pesanan');
                  }}
                  className="min-h-[40px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Buat Pesanan Baru</span>
                </motion.button>
              )}
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
            <AnimatePresence>
              {notice && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  role="status"
                  className="mb-5 px-4 py-3 rounded-lg bg-emerald-900 text-white text-sm font-medium flex items-center justify-between gap-3"
                >
                  <span>{notice}</span>
                  <button
                    type="button"
                    onClick={() => setNotice(null)}
                    aria-label="Tutup pemberitahuan"
                    className="text-emerald-200 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === 'pesanan' && (
                  <OrderBuilderView
                    currentUser={user}
                    categories={categories}
                    menus={menus}
                    activeOrders={activeOrders}
                    editingOrder={editingOrder}
                    onSelectEditOrder={(order) => setEditingOrder(order)}
                    onOrderSaved={(order, isEdit) => {
                      if (order.status_pesanan === 'Batal') {
                        showNotice(`Pesanan #${order.id_pesanan} telah dibatalkan.`);
                      } else if (isEdit) {
                        showNotice(`Pesanan #${order.id_pesanan} diperbarui dan disinkronkan ke dapur.`);
                      } else {
                        showNotice(`Pesanan #${order.id_pesanan} (${order.nama_pelanggan}) dikirim ke antrean dapur.`);
                      }
                    }}
                    onOpenCashier={(orderId) => {
                      setCashierTargetOrderId(orderId);
                      navigateTo('kasir');
                    }}
                  />
                )}

                {activeTab === 'dapur' && (
                  <KitchenQueueView
                    activeOrders={activeOrders}
                    onRefresh={async () => {
                      showNotice('Antrean dapur disinkronkan secara real-time dengan Firebase.');
                    }}
                    onUpdated={(order) => {
                      showNotice(
                        order.status_dapur === 'Disajikan'
                          ? `Pesanan #${order.id_pesanan} ditandai selesai disajikan.`
                          : `Pesanan #${order.id_pesanan} dikembalikan ke antrean.`
                      );
                    }}
                  />
                )}

                {activeTab === 'kasir' && (
                  <CashierPosView
                    activeOrders={activeOrders}
                    initialOrderId={cashierTargetOrderId}
                    onPaymentCompleted={(paid) => {
                      setCashierTargetOrderId(null);
                      showNotice(`Pembayaran pesanan #${paid.id_pesanan} (${paid.metode_bayar}) Lunas.`);
                    }}
                    onEditOrderItems={(ord) => {
                      setEditingOrder(ord);
                      navigateTo('pesanan');
                    }}
                  />
                )}

                {activeTab === 'stok' && (
                  <StockManagementView
                    currentUser={user}
                    items={bahanItems}
                    logs={stockLogs}
                    onRefresh={async () => {}}
                  />
                )}

                {activeTab === 'riwayat' && <HistoryView />}

                {(activeTab === 'laporan' ||
                  activeTab === 'master' ||
                  activeTab === 'akun' ||
                  activeTab === 'backup') &&
                  user.role === 'Pemilik' && (
                    <MasterAndReportsView
                      section={activeTab}
                      categories={categories}
                      menus={menus}
                      currentUser={user}
                      onCatalogUpdated={async () => {}}
                      onRestored={async () => {
                        showNotice('Seluruh data berhasil disinkronkan ke Firebase.');
                      }}
                    />
                  )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <nav
          aria-label="Navigasi Cepat"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[60px] bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4"
        >
          {(
            [
              { id: 'pesanan', label: 'Pesanan', icon: ClipboardList },
              { id: 'dapur', label: 'Dapur', icon: ChefHat, count: waitingKitchenCount },
              { id: 'kasir', label: 'Kasir', icon: Receipt, count: activeOrders.length },
              { id: 'stok', label: 'Stok', icon: Package, count: lowStockCount },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigateTo(tab.id)}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-emerald-700 font-semibold' : 'text-slate-600'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="mobile-tab-indicator"
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute top-0 left-4 right-4 h-0.5 bg-emerald-700 rounded-b"
                    aria-hidden="true"
                  />
                )}
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {'count' in tab && typeof tab.count === 'number' && tab.count > 0 && (
                    <span className="absolute -top-1 -right-2.5 font-mono text-[10px] font-bold text-amber-600 tabular-nums">
                      {tab.count}
                    </span>
                  )}
                </div>
                <span className="whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <AnimatePresence>
          {mobileDrawerOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end"
              onClick={() => setMobileDrawerOpen(false)}
            >
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="w-72 bg-white h-full p-5 flex flex-col justify-between border-l border-slate-200"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{user.nama}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {user.role} · {user.email || user.username}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobileDrawerOpen(false)}
                      aria-label="Tutup menu"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="space-y-1">
                    {visibleNavItems.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigateTo(item.id)}
                          className={`w-full min-h-[44px] px-3 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors ${
                            active ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <PWAInstallButton className="w-full" />
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full min-h-[44px] px-4 border border-slate-300 text-xs font-semibold text-slate-800 rounded-lg flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keluar</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        <OfflineIndicator />
      </div>
    </MotionConfig>
  );
}
