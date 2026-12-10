import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AccountStatus,
  BahanBakuDTO,
  DetailPesananDTO,
  KategoriMenuDTO,
  KitchenStatus,
  LaporanSummaryDTO,
  LogStokDTO,
  MenuAvailability,
  MenuDTO,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PesananDTO,
  StaffAccessDTO,
  StockMutationType,
  UserDTO,
  UserRole,
} from '../types/pos.ts';
import { OperationType, db, handleFirestoreError } from './firebase.ts';

const BOOTSTRAPPED_ADMIN_EMAIL = 'nursyamsialverazt@gmail.com';

class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function clampStr(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function toLocalDateKey(isoStr: string): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function uidToNumeric(uid: string): number {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) % 100000000;
  }
  return Math.abs(hash) || 1;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input.trim().toLowerCase());
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isOfflineLikeError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('offline')
  );
}

const SESSION_CACHE_PREFIX = 'artomoro_user_cache_v1_';

function cacheUserSession(user: UserDTO): void {
  if (!user.uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${SESSION_CACHE_PREFIX}${user.uid}`, JSON.stringify(user));
  } catch {
    // Ignore storage quota issues
  }
}

function getCachedUserSession(uid: string): UserDTO | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${SESSION_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserDTO;
    return parsed && parsed.uid === uid && parsed.status_akun === 'Aktif' ? parsed : null;
  } catch {
    return null;
  }
}

export function clearCachedUserSession(uid?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid) {
      window.localStorage.removeItem(`${SESSION_CACHE_PREFIX}${uid}`);
    } else {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(SESSION_CACHE_PREFIX)) {
          window.localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // Ignore
  }
}

async function commitWriteOfflineAware(
  writeFn: () => Promise<unknown>,
  operationType: OperationType,
  path: string
): Promise<void> {
  const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
  const writePromise = writeFn();

  if (isOfflineNow) {
    // Firestore persistentLocalCache has already recorded the mutation in IndexedDB
    // and fired local onSnapshot listeners; server ACK resolves once online.
    writePromise.catch((err) => {
      console.error(`Background offline sync error on ${path}:`, err);
    });
    return;
  }

  let settled = false;
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('offline', onGoOffline);
      }
      window.clearTimeout(timer);
    };

    const onGoOffline = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      // Network is stalled/captive; leave write queued in Firestore IndexedDB cache
      resolve();
    }, 4500);

    if (typeof window !== 'undefined') {
      window.addEventListener('offline', onGoOffline, { once: true });
    }

    writePromise.then(
      () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      },
      (err) => {
        if (settled) {
          console.error(`Deferred Firestore sync error on ${path}:`, err);
          return;
        }
        settled = true;
        cleanup();
        try {
          handleFirestoreError(err, operationType, path);
        } catch (wrapped) {
          reject(wrapped);
        }
      }
    );
  });
}

// ============================================================================
// Auth & Session Resolution (Google Sign-In + Staff Allowlist RBAC)
// ============================================================================
export type SessionResolution =
  | { status: 'authenticated'; user: UserDTO }
  | { status: 'needs_owner_setup' }
  | { status: 'uninvited'; email: string }
  | { status: 'disabled'; email: string };

export async function resolveFirebaseSession(fbUser: User): Promise<SessionResolution> {
  const uid = fbUser.uid;
  const email = (fbUser.email ?? '').trim().toLowerCase();

  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (err) {
    if (isOfflineLikeError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const cached = getCachedUserSession(uid);
      if (cached) {
        return { status: 'authenticated', user: cached };
      }
    }
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  if (userSnap.exists()) {
    const data = userSnap.data();
    let resolvedEmail = email;
    try {
      const pvt = await getDoc(doc(db, 'users', uid, 'private', 'info'));
      if (pvt.exists() && typeof pvt.data().email === 'string') {
        resolvedEmail = pvt.data().email;
      }
    } catch {
      // Optional private email read fallback to fbUser.email
    }

    if (data.status_akun !== 'Aktif') {
      clearCachedUserSession(uid);
      return { status: 'disabled', email: resolvedEmail };
    }

    const resolvedUser: UserDTO = {
      id_user: uidToNumeric(uid),
      uid,
      email: resolvedEmail,
      accessId: typeof data.accessId === 'string' ? data.accessId : undefined,
      nama: String(data.nama || fbUser.displayName || 'Staf Kedai'),
      username: resolvedEmail || uid.slice(0, 10),
      role: (data.role === 'Pemilik' ? 'Pemilik' : 'Karyawan') as UserRole,
      status_akun: (data.status_akun === 'Nonaktif' ? 'Nonaktif' : 'Aktif') as AccountStatus,
      created_at: toIso(data.createdAt),
    };
    cacheUserSession(resolvedUser);

    return {
      status: 'authenticated',
      user: resolvedUser,
    };
  }

  // User document does not exist yet — check kedai initialization
  let configSnap;
  try {
    configSnap = await getDoc(doc(db, 'kedai_meta', 'config'));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'kedai_meta/config');
  }

  if (!configSnap.exists()) {
    return { status: 'needs_owner_setup' };
  }

  // Bootstrapped owner email auto-onboarding if config was already initialized
  if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
    const nama = clampStr(fbUser.displayName || 'Pemilik Usaha', 80);
    const batch = writeBatch(db);
    batch.set(doc(db, 'admins', uid), {
      uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', uid), {
      uid,
      nama,
      role: 'Pemilik',
      status_akun: 'Aktif',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', uid, 'private', 'info'), {
      email,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
    return {
      status: 'authenticated',
      user: {
        id_user: uidToNumeric(uid),
        uid,
        email,
        nama,
        username: email,
        role: 'Pemilik',
        status_akun: 'Aktif',
        created_at: new Date().toISOString(),
      },
    };
  }

  // Check invite allowlist in staff_access
  if (!email) {
    return { status: 'uninvited', email: '' };
  }

  const accessId = await sha256Hex(email);
  let inviteSnap;
  try {
    inviteSnap = await getDoc(doc(db, 'staff_access', accessId));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `staff_access/${accessId}`);
  }

  if (!inviteSnap.exists()) {
    return { status: 'uninvited', email };
  }

  const invite = inviteSnap.data();
  if (invite.status_akun !== 'Aktif') {
    return { status: 'disabled', email };
  }

  const assignedRole = (invite.role === 'Pemilik' ? 'Pemilik' : 'Karyawan') as UserRole;
  const nama = clampStr(String(invite.nama || fbUser.displayName || email.split('@')[0]), 80);

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), {
    uid,
    nama,
    role: assignedRole,
    status_akun: 'Aktif',
    accessId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', uid, 'private', 'info'), {
    email,
    updatedAt: serverTimestamp(),
  });
  if (assignedRole === 'Pemilik') {
    batch.set(doc(db, 'admins', uid), {
      uid,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  return {
    status: 'authenticated',
    user: {
      id_user: uidToNumeric(uid),
      uid,
      email,
      accessId,
      nama,
      username: email,
      role: assignedRole,
      status_akun: 'Aktif',
      created_at: new Date().toISOString(),
    },
  };
}

export async function completeFirstOwnerSetup(
  fbUser: User,
  namaInput: string,
  seedCatalog: boolean
): Promise<UserDTO> {
  const uid = fbUser.uid;
  const email = (fbUser.email ?? '').trim().toLowerCase();
  const nama = clampStr(namaInput || fbUser.displayName || 'Pemilik Usaha', 80);
  if (nama.length < 2) {
    throw new ValidationError('Nama lengkap pemilik minimal 2 karakter.');
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'kedai_meta', 'config'), {
    ownerUid: uid,
    namaKedai: 'Kedai Bakso Solo Artomoro',
    seededCatalog: Boolean(seedCatalog),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'admins', uid), {
    uid,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', uid), {
    uid,
    nama,
    role: 'Pemilik',
    status_akun: 'Aktif',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (email) {
    batch.set(doc(db, 'users', uid, 'private', 'info'), {
      email,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'kedai_meta/config');
  }

  if (seedCatalog) {
    await seedDefaultKedaiCatalogFirestore();
  }

  const ownerUser: UserDTO = {
    id_user: uidToNumeric(uid),
    uid,
    email,
    nama,
    username: email || uid.slice(0, 10),
    role: 'Pemilik',
    status_akun: 'Aktif',
    created_at: new Date().toISOString(),
  };
  cacheUserSession(ownerUser);
  return ownerUser;
}

export async function seedDefaultKedaiCatalogFirestore(): Promise<void> {
  const categories = [
    { docId: 'cat_1', id_kategori: 1, nama_kategori: 'Bakso' },
    { docId: 'cat_2', id_kategori: 2, nama_kategori: 'Mie Ayam' },
    { docId: 'cat_3', id_kategori: 3, nama_kategori: 'Minuman' },
    { docId: 'cat_4', id_kategori: 4, nama_kategori: 'Paket Acara' },
  ];

  const menus = [
    { docId: 'menu_1', id_menu: 1, kategoriId: 'cat_1', id_kategori: 1, nama_kategori: 'Bakso', nama_menu: 'Bakso Urat', harga: 13000 },
    { docId: 'menu_2', id_menu: 2, kategoriId: 'cat_1', id_kategori: 1, nama_kategori: 'Bakso', nama_menu: 'Bakso Halus', harga: 13000 },
    { docId: 'menu_3', id_menu: 3, kategoriId: 'cat_1', id_kategori: 1, nama_kategori: 'Bakso', nama_menu: 'Bakso Urat Jumbo + Tetelan', harga: 20000 },
    { docId: 'menu_4', id_menu: 4, kategoriId: 'cat_2', id_kategori: 2, nama_kategori: 'Mie Ayam', nama_menu: 'Mie Ayam Tanpa Bakso', harga: 10000 },
    { docId: 'menu_5', id_menu: 5, kategoriId: 'cat_2', id_kategori: 2, nama_kategori: 'Mie Ayam', nama_menu: 'Mie Ayam + 2 Bakso Kecil (Urat)', harga: 14000 },
    { docId: 'menu_6', id_menu: 6, kategoriId: 'cat_2', id_kategori: 2, nama_kategori: 'Mie Ayam', nama_menu: 'Mie Ayam + 2 Bakso Kecil (Halus)', harga: 14000 },
    { docId: 'menu_7', id_menu: 7, kategoriId: 'cat_2', id_kategori: 2, nama_kategori: 'Mie Ayam', nama_menu: 'Mie Ayam + Bakso Besar (Urat)', harga: 16000 },
    { docId: 'menu_8', id_menu: 8, kategoriId: 'cat_2', id_kategori: 2, nama_kategori: 'Mie Ayam', nama_menu: 'Mie Ayam + Bakso Besar (Halus)', harga: 16000 },
    { docId: 'menu_9', id_menu: 9, kategoriId: 'cat_3', id_kategori: 3, nama_kategori: 'Minuman', nama_menu: 'Es Teh Manis', harga: 4000 },
    { docId: 'menu_10', id_menu: 10, kategoriId: 'cat_3', id_kategori: 3, nama_kategori: 'Minuman', nama_menu: 'Es Jeruk Peras', harga: 6000 },
    { docId: 'menu_11', id_menu: 11, kategoriId: 'cat_3', id_kategori: 3, nama_kategori: 'Minuman', nama_menu: 'Teh Hangat Tawar', harga: 3000 },
    { docId: 'menu_12', id_menu: 12, kategoriId: 'cat_3', id_kategori: 3, nama_kategori: 'Minuman', nama_menu: 'Air Mineral Botol', harga: 4000 },
    { docId: 'menu_13', id_menu: 13, kategoriId: 'cat_4', id_kategori: 4, nama_kategori: 'Paket Acara', nama_menu: 'Paket Bakso Acara (Per Porsi)', harga: 13000 },
  ];

  const bahanList = [
    { docId: 'bahan_1', id_bahan: 1, nama_bahan: 'Daging Sapi Giling (Adonan Bakso)', satuan: 'kg', stok_sisa: 18, stok_minimum: 5 },
    { docId: 'bahan_2', id_bahan: 2, nama_bahan: 'Tetelan & Iga Kuah Kaldu', satuan: 'kg', stok_sisa: 8, stok_minimum: 3 },
    { docId: 'bahan_3', id_bahan: 3, nama_bahan: 'Mie Kuning Basah', satuan: 'kg', stok_sisa: 12, stok_minimum: 4 },
    { docId: 'bahan_4', id_bahan: 4, nama_bahan: 'Bihun Jagung', satuan: 'bungkus', stok_sisa: 20, stok_minimum: 6 },
    { docId: 'bahan_5', id_bahan: 5, nama_bahan: 'Sawi Hijau & Tauge', satuan: 'ikat', stok_sisa: 15, stok_minimum: 5 },
    { docId: 'bahan_6', id_bahan: 6, nama_bahan: 'Bawang Goreng & Seledri', satuan: 'kg', stok_sisa: 3, stok_minimum: 1 },
    { docId: 'bahan_7', id_bahan: 7, nama_bahan: 'Tepung Tapioka Aren', satuan: 'kg', stok_sisa: 10, stok_minimum: 3 },
    { docId: 'bahan_8', id_bahan: 8, nama_bahan: 'Teh & Gula Pasir', satuan: 'kg', stok_sisa: 7, stok_minimum: 2 },
  ];

  const catBatch = writeBatch(db);
  for (const c of categories) {
    catBatch.set(doc(db, 'kategori_menu', c.docId), {
      id_kategori: c.id_kategori,
      nama_kategori: c.nama_kategori,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await catBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'kategori_menu');
  }

  const batch = writeBatch(db);
  for (const m of menus) {
    batch.set(doc(db, 'menu', m.docId), {
      id_menu: m.id_menu,
      id_kategori: m.id_kategori,
      kategoriId: m.kategoriId,
      nama_menu: m.nama_menu,
      nama_kategori: m.nama_kategori,
      harga: m.harga,
      status_tersedia: 'Tersedia',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const b of bahanList) {
    batch.set(doc(db, 'bahan_baku', b.docId), {
      id_bahan: b.id_bahan,
      nama_bahan: b.nama_bahan,
      satuan: b.satuan,
      stok_sisa: b.stok_sisa,
      stok_minimum: b.stok_minimum,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'menu');
  }
}

// ============================================================================
// Real-time Subscriptions (Bounded, Auth-Gated)
// ============================================================================
export function subscribeCategories(
  onData: (items: KategoriMenuDTO[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'kategori_menu'), orderBy('id_kategori', 'asc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const data = d.data();
        return {
          docId: d.id,
          id_kategori: Number(data.id_kategori),
          nama_kategori: String(data.nama_kategori),
        } satisfies KategoriMenuDTO;
      });
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'kategori_menu');
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeMenus(
  onData: (items: MenuDTO[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'menu'), orderBy('id_menu', 'asc'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const data = d.data();
        return {
          docId: d.id,
          kategoriId: String(data.kategoriId),
          id_menu: Number(data.id_menu),
          id_kategori: Number(data.id_kategori),
          nama_kategori: String(data.nama_kategori || ''),
          nama_menu: String(data.nama_menu),
          harga: Number(data.harga),
          status_tersedia: (data.status_tersedia === 'Habis' ? 'Habis' : 'Tersedia') as MenuAvailability,
        } satisfies MenuDTO;
      });
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'menu');
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

function mapPesananDoc(docId: string, data: Record<string, unknown>): PesananDTO {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: DetailPesananDTO[] = rawItems.map((it, idx) => {
    const rec = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    return {
      id_detail: Number(rec.id_detail ?? idx + 1),
      id_pesanan: Number(data.id_pesanan),
      id_menu: Number(rec.id_menu ?? 0),
      nama_menu: String(rec.nama_menu ?? ''),
      jumlah: Number(rec.jumlah ?? 0),
      harga_satuan: Number(rec.harga_satuan ?? 0),
      subtotal: Number(rec.subtotal ?? 0),
    };
  });

  return {
    docId,
    uid: String(data.uid ?? ''),
    id_pesanan: Number(data.id_pesanan),
    id_user: uidToNumeric(String(data.uid ?? '')),
    nama_pencatat: String(data.nama_pencatat ?? 'Staf'),
    tanggal_pesanan: toIso(data.tanggal_pesanan),
    updated_at: toIso(data.updated_at),
    nama_pelanggan: String(data.nama_pelanggan ?? ''),
    jenis_pesanan: (data.jenis_pesanan as OrderType) ?? 'Dine-In',
    catatan: String(data.catatan ?? ''),
    total_bayar: Number(data.total_bayar ?? 0),
    uang_diterima: Number(data.uang_diterima ?? 0),
    kembalian: Number(data.kembalian ?? 0),
    metode_bayar: (data.metode_bayar as PaymentMethod | null) ?? null,
    status_pesanan: (data.status_pesanan as OrderStatus) ?? 'Diproses',
    status_dapur: (data.status_dapur as KitchenStatus) ?? 'Menunggu',
    is_updated: data.is_updated ? 1 : 0,
    items,
  };
}

export function subscribeActiveOrders(
  onData: (orders: PesananDTO[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'pesanan'), where('status_pesanan', '==', 'Diproses'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => mapPesananDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.id_pesanan - b.id_pesanan);
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'pesanan');
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeIngredients(
  onData: (items: BahanBakuDTO[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'bahan_baku'), orderBy('id_bahan', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const data = d.data();
        return {
          docId: d.id,
          id_bahan: Number(data.id_bahan),
          nama_bahan: String(data.nama_bahan),
          satuan: String(data.satuan),
          stok_sisa: Number(data.stok_sisa),
          stok_minimum: Number(data.stok_minimum),
        } satisfies BahanBakuDTO;
      });
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'bahan_baku');
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeRecentStockLogs(
  onData: (logs: LogStokDTO[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'log_stok'), orderBy('tanggal_log', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const data = d.data();
        return {
          docId: d.id,
          bahanId: String(data.bahanId ?? ''),
          uid: String(data.uid ?? ''),
          id_log: Number(data.id_log),
          id_bahan: Number(data.id_bahan),
          nama_bahan: String(data.nama_bahan ?? ''),
          satuan: String(data.satuan ?? ''),
          id_user: uidToNumeric(String(data.uid ?? '')),
          nama_pencatat: String(data.nama_pencatat ?? 'Staf'),
          tanggal_log: toIso(data.tanggal_log),
          jenis_mutasi: (data.jenis_mutasi === 'Keluar' ? 'Keluar' : 'Masuk') as StockMutationType,
          jumlah_perubahan: Number(data.jumlah_perubahan),
          keterangan: String(data.keterangan ?? ''),
        } satisfies LogStokDTO;
      });
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'log_stok');
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

// ============================================================================
// UC-07..10: Orders, Kitchen Queue & Cashier POS Mutations
// ============================================================================
async function getNextNumericId(collectionName: string, fieldName: string): Promise<number> {
  try {
    const q = query(collection(db, collectionName), orderBy(fieldName, 'desc'), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return 1;
    const val = Number(snap.docs[0].data()[fieldName] ?? 0);
    return Number.isFinite(val) ? val + 1 : Math.floor(Date.now() / 1000);
  } catch {
    return Math.floor(Date.now() / 1000);
  }
}

export async function createOrderFirestore(
  user: UserDTO,
  menus: MenuDTO[],
  input: {
    nama_pelanggan: string;
    jenis_pesanan: OrderType;
    catatan: string;
    items: Array<{ id_menu: number; jumlah: number }>;
  }
): Promise<PesananDTO> {
  const nama_pelanggan = clampStr(input.nama_pelanggan, 100);
  const catatan = clampStr(input.catatan, 240);
  if (!nama_pelanggan) {
    throw new ValidationError('Nama pelanggan atau nomor meja wajib diisi');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new ValidationError('Pilih minimal satu item menu untuk membuat pesanan');
  }
  if (input.items.length > 30) {
    throw new ValidationError('Maksimal 30 baris item per pesanan.');
  }

  const builtItems: Array<{
    id_detail: number;
    id_menu: number;
    nama_menu: string;
    jumlah: number;
    harga_satuan: number;
    subtotal: number;
  }> = [];

  let total_bayar = 0;
  let idx = 1;
  for (const row of input.items) {
    const qty = Math.floor(Number(row.jumlah));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new ValidationError('Jumlah porsi tiap menu harus minimal 1.');
    }
    const found = menus.find((m) => m.id_menu === row.id_menu);
    if (!found) {
      throw new ValidationError('Salah satu menu tidak ditemukan.');
    }
    if (found.status_tersedia !== 'Tersedia') {
      throw new ValidationError(`Menu "${found.nama_menu}" sedang Habis.`);
    }
    const subtotal = found.harga * qty;
    total_bayar += subtotal;
    builtItems.push({
      id_detail: idx++,
      id_menu: found.id_menu,
      nama_menu: found.nama_menu,
      jumlah: qty,
      harga_satuan: found.harga,
      subtotal,
    });
  }

  const uid = user.uid ?? '';
  const nama_pencatat = clampStr(user.nama, 80);

  let nextId = 1;
  try {
    nextId = await getNextNumericId('pesanan', 'id_pesanan');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pesanan');
  }

  const docId = `ord_${nextId}_${Date.now().toString(36)}`;
  const payload = {
    id_pesanan: nextId,
    uid,
    nama_pencatat,
    tanggal_pesanan: serverTimestamp(),
    updated_at: serverTimestamp(),
    nama_pelanggan,
    jenis_pesanan: input.jenis_pesanan,
    catatan,
    total_bayar,
    uang_diterima: 0,
    kembalian: 0,
    metode_bayar: null,
    status_pesanan: 'Diproses',
    status_dapur: 'Menunggu',
    is_updated: false,
    items: builtItems,
  };

  await commitWriteOfflineAware(
    () => setDoc(doc(db, 'pesanan', docId), payload),
    OperationType.CREATE,
    `pesanan/${docId}`
  );

  const nowIso = new Date().toISOString();
  return {
    docId,
    uid,
    id_pesanan: nextId,
    id_user: user.id_user,
    nama_pencatat,
    tanggal_pesanan: nowIso,
    updated_at: nowIso,
    nama_pelanggan,
    jenis_pesanan: input.jenis_pesanan,
    catatan,
    total_bayar,
    uang_diterima: 0,
    kembalian: 0,
    metode_bayar: null,
    status_pesanan: 'Diproses',
    status_dapur: 'Menunggu',
    is_updated: 0,
    items: builtItems.map((it) => ({ ...it, id_pesanan: nextId })),
  };
}

export async function updateOrderFirestore(
  existingOrder: PesananDTO,
  menus: MenuDTO[],
  input: {
    nama_pelanggan: string;
    jenis_pesanan: OrderType;
    catatan: string;
    items: Array<{ id_menu: number; jumlah: number }>;
  }
): Promise<PesananDTO> {
  if (!existingOrder.docId) {
    throw new ValidationError('Referensi dokumen pesanan tidak valid.');
  }
  if (existingOrder.status_pesanan !== 'Diproses') {
    throw new ValidationError('Hanya pesanan berstatus Diproses yang dapat diubah.');
  }
  const nama_pelanggan = clampStr(input.nama_pelanggan, 100);
  const catatan = clampStr(input.catatan, 240);
  if (!nama_pelanggan) {
    throw new ValidationError('Nama pelanggan atau nomor meja wajib diisi');
  }
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 30) {
    throw new ValidationError('Pesanan harus memiliki 1 hingga 30 baris item menu.');
  }

  const builtItems: Array<{
    id_detail: number;
    id_menu: number;
    nama_menu: string;
    jumlah: number;
    harga_satuan: number;
    subtotal: number;
  }> = [];

  let total_bayar = 0;
  let idx = 1;
  for (const row of input.items) {
    const qty = Math.floor(Number(row.jumlah));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new ValidationError('Jumlah porsi tiap menu harus minimal 1.');
    }
    const found = menus.find((m) => m.id_menu === row.id_menu);
    if (!found) {
      throw new ValidationError('Salah satu menu tidak ditemukan.');
    }
    const prevLine = existingOrder.items.find((i) => i.id_menu === row.id_menu);
    if (found.status_tersedia !== 'Tersedia' && (!prevLine || qty > prevLine.jumlah)) {
      throw new ValidationError(`Menu "${found.nama_menu}" sedang Habis.`);
    }
    const unitPrice = prevLine && found.status_tersedia === 'Habis' ? prevLine.harga_satuan : found.harga;
    const subtotal = unitPrice * qty;
    total_bayar += subtotal;
    builtItems.push({
      id_detail: idx++,
      id_menu: found.id_menu,
      nama_menu: found.nama_menu,
      jumlah: qty,
      harga_satuan: unitPrice,
      subtotal,
    });
  }

  await commitWriteOfflineAware(
    () =>
      updateDoc(doc(db, 'pesanan', existingOrder.docId!), {
        nama_pelanggan,
        jenis_pesanan: input.jenis_pesanan,
        catatan,
        items: builtItems,
        total_bayar,
        is_updated: true,
        updated_at: serverTimestamp(),
      }),
    OperationType.UPDATE,
    `pesanan/${existingOrder.docId}`
  );

  return {
    ...existingOrder,
    nama_pelanggan,
    jenis_pesanan: input.jenis_pesanan,
    catatan,
    total_bayar,
    is_updated: 1,
    updated_at: new Date().toISOString(),
    items: builtItems.map((it) => ({ ...it, id_pesanan: existingOrder.id_pesanan })),
  };
}

export async function updateKitchenStatusFirestore(
  order: PesananDTO,
  status_dapur: KitchenStatus
): Promise<PesananDTO> {
  if (!order.docId) throw new ValidationError('Dokumen pesanan tidak valid.');
  await commitWriteOfflineAware(
    () =>
      updateDoc(doc(db, 'pesanan', order.docId!), {
        status_dapur,
        is_updated: false,
        updated_at: serverTimestamp(),
      }),
    OperationType.UPDATE,
    `pesanan/${order.docId}`
  );
  return { ...order, status_dapur, is_updated: 0, updated_at: new Date().toISOString() };
}

export async function cancelOrderFirestore(order: PesananDTO): Promise<PesananDTO> {
  if (!order.docId) throw new ValidationError('Dokumen pesanan tidak valid.');
  await commitWriteOfflineAware(
    () =>
      updateDoc(doc(db, 'pesanan', order.docId!), {
        status_pesanan: 'Batal',
        updated_at: serverTimestamp(),
      }),
    OperationType.UPDATE,
    `pesanan/${order.docId}`
  );
  return { ...order, status_pesanan: 'Batal', updated_at: new Date().toISOString() };
}

export async function payOrderFirestore(
  order: PesananDTO,
  metode_bayar: PaymentMethod,
  uang_diterima_input: number
): Promise<PesananDTO> {
  if (!order.docId) throw new ValidationError('Dokumen pesanan tidak valid.');
  if (order.status_pesanan !== 'Diproses') {
    throw new ValidationError('Pesanan ini sudah diselesaikan atau dibatalkan.');
  }

  const uang_diterima = metode_bayar === 'Tunai' ? Number(uang_diterima_input) : order.total_bayar;
  if (!Number.isFinite(uang_diterima) || uang_diterima < order.total_bayar) {
    throw new ValidationError('Nominal pembayaran kurang dari total tagihan');
  }
  const kembalian = metode_bayar === 'Tunai' ? uang_diterima - order.total_bayar : 0;

  await commitWriteOfflineAware(
    () =>
      updateDoc(doc(db, 'pesanan', order.docId!), {
        status_pesanan: 'Lunas',
        metode_bayar,
        uang_diterima,
        kembalian,
        updated_at: serverTimestamp(),
      }),
    OperationType.UPDATE,
    `pesanan/${order.docId}`
  );

  return {
    ...order,
    status_pesanan: 'Lunas',
    metode_bayar,
    uang_diterima,
    kembalian,
    updated_at: new Date().toISOString(),
  };
}

// ============================================================================
// UC-03 & UC-04: Kategori & Menu CRUD (Pemilik Only)
// ============================================================================
export async function createCategoryFirestore(namaInput: string): Promise<void> {
  const nama_kategori = clampStr(namaInput, 60);
  if (!nama_kategori) throw new ValidationError('Nama kategori wajib diisi.');

  const nextId = await getNextNumericId('kategori_menu', 'id_kategori');
  const docId = `cat_${nextId}_${Date.now().toString(36)}`;
  await commitWriteOfflineAware(
    () =>
      setDoc(doc(db, 'kategori_menu', docId), {
        id_kategori: nextId,
        nama_kategori,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    OperationType.CREATE,
    'kategori_menu'
  );
}

export async function deleteCategoryFirestore(category: KategoriMenuDTO, menus: MenuDTO[]): Promise<void> {
  if (!category.docId) throw new ValidationError('Kategori tidak ditemukan.');
  const inUse = menus.some((m) => m.id_kategori === category.id_kategori || m.kategoriId === category.docId);
  if (inUse) {
    throw new ValidationError('Kategori masih digunakan oleh menu aktif dan tidak dapat dihapus.');
  }
  await commitWriteOfflineAware(
    () => deleteDoc(doc(db, 'kategori_menu', category.docId!)),
    OperationType.DELETE,
    `kategori_menu/${category.docId}`
  );
}

export async function createMenuFirestore(
  categories: KategoriMenuDTO[],
  input: {
    id_kategori: number;
    nama_menu: string;
    harga: number;
    status_tersedia: MenuAvailability;
  }
): Promise<void> {
  const nama_menu = clampStr(input.nama_menu, 100);
  const harga = Number(input.harga);
  const cat = categories.find((c) => c.id_kategori === input.id_kategori);
  if (!nama_menu || !cat || !cat.docId || !Number.isFinite(harga) || harga <= 0) {
    throw new ValidationError('Nama menu, kategori, dan harga lebih dari 0 wajib diisi.');
  }

  const nextId = await getNextNumericId('menu', 'id_menu');
  const docId = `menu_${nextId}_${Date.now().toString(36)}`;
  await commitWriteOfflineAware(
    () =>
      setDoc(doc(db, 'menu', docId), {
        id_menu: nextId,
        id_kategori: cat.id_kategori,
        kategoriId: cat.docId!,
        nama_menu,
        nama_kategori: clampStr(cat.nama_kategori, 60),
        harga,
        status_tersedia: input.status_tersedia === 'Habis' ? 'Habis' : 'Tersedia',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    OperationType.CREATE,
    'menu'
  );
}

export async function updateMenuFirestore(
  menu: MenuDTO,
  categories: KategoriMenuDTO[],
  input: {
    id_kategori: number;
    nama_menu: string;
    harga: number;
    status_tersedia: MenuAvailability;
  }
): Promise<void> {
  if (!menu.docId) throw new ValidationError('Menu tidak ditemukan.');
  const nama_menu = clampStr(input.nama_menu, 100);
  const harga = Number(input.harga);
  const cat = categories.find((c) => c.id_kategori === input.id_kategori);
  if (!nama_menu || !cat || !cat.docId || !Number.isFinite(harga) || harga <= 0) {
    throw new ValidationError('Nama menu, kategori, dan harga lebih dari 0 wajib diisi.');
  }

  await commitWriteOfflineAware(
    () =>
      updateDoc(doc(db, 'menu', menu.docId!), {
        id_kategori: cat.id_kategori,
        kategoriId: cat.docId!,
        nama_menu,
        nama_kategori: clampStr(cat.nama_kategori, 60),
        harga,
        status_tersedia: input.status_tersedia === 'Habis' ? 'Habis' : 'Tersedia',
        updatedAt: serverTimestamp(),
      }),
    OperationType.UPDATE,
    `menu/${menu.docId}`
  );
}

export async function deleteMenuFirestore(menu: MenuDTO): Promise<void> {
  if (!menu.docId) throw new ValidationError('Menu tidak ditemukan.');
  await commitWriteOfflineAware(
    () => deleteDoc(doc(db, 'menu', menu.docId!)),
    OperationType.DELETE,
    `menu/${menu.docId}`
  );
}

// ============================================================================
// UC-05 & UC-06: Bahan Baku & Mutasi Stok
// ============================================================================
export async function createBahanBakuFirestore(input: {
  nama_bahan: string;
  satuan: string;
  stok_sisa: number;
  stok_minimum: number;
}): Promise<void> {
  const nama_bahan = clampStr(input.nama_bahan, 100);
  const satuan = clampStr(input.satuan, 30);
  const stok_sisa = Number(input.stok_sisa);
  const stok_minimum = Number(input.stok_minimum);

  if (!nama_bahan || !satuan) {
    throw new ValidationError('Nama bahan dan satuan wajib diisi.');
  }
  if (!Number.isFinite(stok_sisa) || stok_sisa < 0 || !Number.isFinite(stok_minimum) || stok_minimum < 0) {
    throw new ValidationError('Stok awal dan batas minimum tidak boleh bernilai negatif.');
  }

  const nextId = await getNextNumericId('bahan_baku', 'id_bahan');
  const docId = `bahan_${nextId}_${Date.now().toString(36)}`;
  await commitWriteOfflineAware(
    () =>
      setDoc(doc(db, 'bahan_baku', docId), {
        id_bahan: nextId,
        nama_bahan,
        satuan,
        stok_sisa,
        stok_minimum,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    OperationType.CREATE,
    'bahan_baku'
  );
}

export async function recordStockMutationFirestore(
  user: UserDTO,
  bahan: BahanBakuDTO,
  input: {
    jenis_mutasi: StockMutationType;
    jumlah_perubahan: number;
    keterangan: string;
  }
): Promise<{ nextStock: number; lowStockAlert: boolean }> {
  if (!bahan.docId) throw new ValidationError('Bahan baku tidak ditemukan.');
  const qty = Number(input.jumlah_perubahan);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new ValidationError('Jumlah mutasi harus lebih dari 0.');
  }
  const keterangan = clampStr(input.keterangan, 240);
  const bahanRef = doc(db, 'bahan_baku', bahan.docId);
  const logIdNum = Date.now();
  const logDocId = `log_${logIdNum}_${Math.random().toString(36).slice(2, 7)}`;

  const runOfflineBatchFallback = async () => {
    const current = Number(bahan.stok_sisa ?? 0);
    const stokMinimum = Number(bahan.stok_minimum ?? 0);
    if (input.jenis_mutasi === 'Keluar' && qty > current) {
      throw new ValidationError(
        `Stok ${bahan.nama_bahan} tidak mencukupi (tersisa ${current} ${bahan.satuan}).`
      );
    }
    const nextStock = input.jenis_mutasi === 'Masuk' ? current + qty : current - qty;
    const batch = writeBatch(db);
    batch.update(bahanRef, {
      stok_sisa: nextStock,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'log_stok', logDocId), {
      id_log: logIdNum,
      bahanId: bahan.docId!,
      id_bahan: bahan.id_bahan,
      nama_bahan: clampStr(bahan.nama_bahan, 100),
      satuan: clampStr(bahan.satuan, 30),
      uid: user.uid ?? '',
      nama_pencatat: clampStr(user.nama, 80),
      tanggal_log: serverTimestamp(),
      jenis_mutasi: input.jenis_mutasi,
      jumlah_perubahan: qty,
      keterangan,
    });
    await commitWriteOfflineAware(
      () => batch.commit(),
      OperationType.WRITE,
      `bahan_baku/${bahan.docId}`
    );
    return {
      nextStock,
      lowStockAlert: nextStock <= stokMinimum,
    };
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return runOfflineBatchFallback();
  }

  let nextStock = 0;
  let stokMinimum = 0;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bahanRef);
      if (!snap.exists()) {
        throw new ValidationError('Bahan baku tidak ditemukan.');
      }
      const current = Number(snap.data().stok_sisa ?? 0);
      stokMinimum = Number(snap.data().stok_minimum ?? 0);

      if (input.jenis_mutasi === 'Keluar' && qty > current) {
        throw new ValidationError(
          `Stok ${snap.data().nama_bahan} tidak mencukupi (tersisa ${current} ${snap.data().satuan}).`
        );
      }

      nextStock = input.jenis_mutasi === 'Masuk' ? current + qty : current - qty;
      tx.update(bahanRef, {
        stok_sisa: nextStock,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'log_stok', logDocId), {
        id_log: logIdNum,
        bahanId: bahan.docId,
        id_bahan: bahan.id_bahan,
        nama_bahan: clampStr(bahan.nama_bahan, 100),
        satuan: clampStr(bahan.satuan, 30),
        uid: user.uid ?? '',
        nama_pencatat: clampStr(user.nama, 80),
        tanggal_log: serverTimestamp(),
        jenis_mutasi: input.jenis_mutasi,
        jumlah_perubahan: qty,
        keterangan,
      });
    });
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    if (isOfflineLikeError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return runOfflineBatchFallback();
    }
    handleFirestoreError(err, OperationType.WRITE, `bahan_baku/${bahan.docId}`);
  }

  return {
    nextStock,
    lowStockAlert: nextStock <= stokMinimum,
  };
}

// ============================================================================
// UC-11 & UC-12: Riwayat & Laporan (One-Time Bounded Queries)
// ============================================================================
export async function fetchOrderHistoryFirestore(filters: {
  startDate?: string;
  endDate?: string;
  jenis?: OrderType | '';
  status?: OrderStatus | '';
  search?: string;
}): Promise<PesananDTO[]> {
  let snap;
  try {
    const q = query(collection(db, 'pesanan'), orderBy('tanggal_pesanan', 'desc'), limit(300));
    snap = await getDocs(q);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pesanan');
  }

  const qSearch = (filters.search ?? '').trim().toLowerCase();
  return snap.docs
    .map((d) => mapPesananDoc(d.id, d.data() as Record<string, unknown>))
    .filter((o) => {
      if (o.status_pesanan !== 'Lunas' && o.status_pesanan !== 'Batal') return false;
      const dateKey = toLocalDateKey(o.tanggal_pesanan);
      if (filters.startDate && dateKey < filters.startDate) return false;
      if (filters.endDate && dateKey > filters.endDate) return false;
      if (filters.jenis && o.jenis_pesanan !== filters.jenis) return false;
      if (filters.status && o.status_pesanan !== filters.status) return false;
      if (qSearch) {
        const matchesCustomer = o.nama_pelanggan.toLowerCase().includes(qSearch);
        const matchesId = String(o.id_pesanan).includes(qSearch);
        if (!matchesCustomer && !matchesId) return false;
      }
      return true;
    });
}

export async function fetchReportSummaryFirestore(
  startDate: string,
  endDate: string
): Promise<LaporanSummaryDTO> {
  let orderSnap;
  let bahanSnap;
  let logSnap;

  try {
    [orderSnap, bahanSnap, logSnap] = await Promise.all([
      getDocs(query(collection(db, 'pesanan'), orderBy('tanggal_pesanan', 'desc'), limit(500))),
      getDocs(query(collection(db, 'bahan_baku'), orderBy('id_bahan', 'asc'), limit(100))),
      getDocs(query(collection(db, 'log_stok'), orderBy('tanggal_log', 'desc'), limit(300))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pesanan');
  }

  const orders = orderSnap.docs
    .map((d) => mapPesananDoc(d.id, d.data() as Record<string, unknown>))
    .filter((o) => {
      const dateKey = toLocalDateKey(o.tanggal_pesanan);
      return dateKey >= startDate && dateKey <= endDate;
    });

  const paidOrders = orders.filter((o) => o.status_pesanan === 'Lunas');
  const cancelledOrders = orders.filter((o) => o.status_pesanan === 'Batal');

  const total_omzet = paidOrders.reduce((s, o) => s + o.total_bayar, 0);
  const jumlah_transaksi_lunas = paidOrders.length;
  const jumlah_transaksi_batal = cancelledOrders.length;
  const rata_rata_transaksi =
    jumlah_transaksi_lunas > 0 ? Math.round(total_omzet / jumlah_transaksi_lunas) : 0;

  const metodeMap = new Map<string, { jumlah: number; total: number }>();
  const jenisMap = new Map<string, { jumlah: number; total: number }>();
  const menuMap = new Map<number, { id_menu: number; nama_menu: string; total_porsi: number; total_pendapatan: number }>();
  const dailyMap = new Map<string, { jumlah_transaksi: number; omzet: number }>();

  for (const o of paidOrders) {
    const mKey = o.metode_bayar || 'Tunai';
    const prevM = metodeMap.get(mKey) ?? { jumlah: 0, total: 0 };
    metodeMap.set(mKey, { jumlah: prevM.jumlah + 1, total: prevM.total + o.total_bayar });

    const prevJ = jenisMap.get(o.jenis_pesanan) ?? { jumlah: 0, total: 0 };
    jenisMap.set(o.jenis_pesanan, { jumlah: prevJ.jumlah + 1, total: prevJ.total + o.total_bayar });

    const dayKey = toLocalDateKey(o.tanggal_pesanan);
    const prevD = dailyMap.get(dayKey) ?? { jumlah_transaksi: 0, omzet: 0 };
    dailyMap.set(dayKey, {
      jumlah_transaksi: prevD.jumlah_transaksi + 1,
      omzet: prevD.omzet + o.total_bayar,
    });

    for (const it of o.items) {
      const prevMenu = menuMap.get(it.id_menu) ?? {
        id_menu: it.id_menu,
        nama_menu: it.nama_menu,
        total_porsi: 0,
        total_pendapatan: 0,
      };
      prevMenu.total_porsi += it.jumlah;
      prevMenu.total_pendapatan += it.subtotal;
      menuMap.set(it.id_menu, prevMenu);
    }
  }

  const logsInRange = logSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id_bahan: Number(data.id_bahan),
        jenis_mutasi: data.jenis_mutasi as StockMutationType,
        jumlah_perubahan: Number(data.jumlah_perubahan ?? 0),
        tanggal_log: toIso(data.tanggal_log),
      };
    })
    .filter((l) => {
      const dk = toLocalDateKey(l.tanggal_log);
      return dk >= startDate && dk <= endDate;
    });

  const ringkasan_mutasi_stok = bahanSnap.docs.map((d) => {
    const b = d.data();
    const id_bahan = Number(b.id_bahan);
    let total_masuk = 0;
    let total_keluar = 0;
    for (const l of logsInRange) {
      if (l.id_bahan === id_bahan) {
        if (l.jenis_mutasi === 'Masuk') total_masuk += l.jumlah_perubahan;
        else total_keluar += l.jumlah_perubahan;
      }
    }
    return {
      id_bahan,
      nama_bahan: String(b.nama_bahan),
      satuan: String(b.satuan),
      stok_sisa: Number(b.stok_sisa),
      stok_minimum: Number(b.stok_minimum),
      total_masuk,
      total_keluar,
    };
  });

  return {
    periode: startDate === endDate ? startDate : `${startDate} s/d ${endDate}`,
    total_omzet,
    jumlah_transaksi_lunas,
    jumlah_transaksi_batal,
    rata_rata_transaksi,
    per_metode: Array.from(metodeMap.entries()).map(([metode_bayar, v]) => ({
      metode_bayar,
      jumlah: v.jumlah,
      total: v.total,
    })),
    per_jenis: Array.from(jenisMap.entries()).map(([jenis_pesanan, v]) => ({
      jenis_pesanan,
      jumlah: v.jumlah,
      total: v.total,
    })),
    rekap_menu_terjual: Array.from(menuMap.values()).sort(
      (a, b) => b.total_pendapatan - a.total_pendapatan
    ),
    ringkasan_mutasi_stok,
    harian: Array.from(dailyMap.entries())
      .map(([tanggal, v]) => ({ tanggal, jumlah_transaksi: v.jumlah_transaksi, omzet: v.omzet }))
      .sort((a, b) => a.tanggal.localeCompare(b.tanggal)),
  };
}

export function buildLaporanCsv(summary: LaporanSummaryDTO): string {
  const lines: string[] = [
    'Laporan Kedai Bakso Solo Artomoro',
    `Periode,${summary.periode}`,
    `Total Omzet,Rp ${summary.total_omzet}`,
    `Transaksi Lunas,${summary.jumlah_transaksi_lunas}`,
    `Transaksi Batal,${summary.jumlah_transaksi_batal}`,
    '',
    'Rekapitulasi Menu Terjual',
    'Menu,Porsi Terjual,Total Pendapatan',
    ...summary.rekap_menu_terjual.map(
      (m) => `"${m.nama_menu.replace(/"/g, '""')}",${m.total_porsi},${m.total_pendapatan}`
    ),
    '',
    'Ringkasan Mutasi Stok Bahan Baku',
    'Bahan Baku,Satuan,Masuk,Keluar,Sisa Stok,Batas Minimum',
    ...summary.ringkasan_mutasi_stok.map(
      (s) =>
        `"${s.nama_bahan.replace(/"/g, '""')}",${s.satuan},${s.total_masuk},${s.total_keluar},${s.stok_sisa},${s.stok_minimum}`
    ),
  ];
  return lines.join('\n');
}

// ============================================================================
// UC-02: Kelola Akun Pengguna & Akses Email Google (Pemilik Only)
// ============================================================================
export async function listStaffDirectoryFirestore(): Promise<{
  users: UserDTO[];
  invites: StaffAccessDTO[];
}> {
  let usersSnap;
  let invitesSnap;
  try {
    [usersSnap, invitesSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'staff_access'), limit(100))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }

  const invites: StaffAccessDTO[] = invitesSnap.docs.map((d) => {
    const data = d.data();
    return {
      accessId: d.id,
      email: String(data.email),
      nama: String(data.nama),
      role: (data.role === 'Pemilik' ? 'Pemilik' : 'Karyawan') as UserRole,
      status_akun: (data.status_akun === 'Nonaktif' ? 'Nonaktif' : 'Aktif') as AccountStatus,
      created_at: toIso(data.createdAt),
    };
  });

  const users: UserDTO[] = await Promise.all(
    usersSnap.docs.map(async (d) => {
      const data = d.data();
      let email = '';
      try {
        const pvt = await getDoc(doc(db, 'users', d.id, 'private', 'info'));
        if (pvt.exists()) email = String(pvt.data().email ?? '');
      } catch {
        // Ignore if private info missing
      }
      return {
        id_user: uidToNumeric(d.id),
        uid: d.id,
        email,
        accessId: typeof data.accessId === 'string' ? data.accessId : undefined,
        nama: String(data.nama),
        username: email || d.id.slice(0, 10),
        role: (data.role === 'Pemilik' ? 'Pemilik' : 'Karyawan') as UserRole,
        status_akun: (data.status_akun === 'Nonaktif' ? 'Nonaktif' : 'Aktif') as AccountStatus,
        created_at: toIso(data.createdAt),
      } satisfies UserDTO;
    })
  );

  // Annotate invites with registered UID if user has already signed in
  const byAccessId = new Map<string, string>();
  for (const u of users) {
    if (u.accessId && u.uid) byAccessId.set(u.accessId, u.uid);
  }
  for (const inv of invites) {
    inv.registeredUid = byAccessId.get(inv.accessId);
  }

  return { users, invites };
}

export async function createStaffInviteFirestore(
  creatorUid: string,
  input: { email: string; nama: string; role: UserRole }
): Promise<void> {
  const email = clampStr(input.email, 150).toLowerCase();
  const nama = clampStr(input.nama, 80);
  if (!email.includes('@') || nama.length < 2) {
    throw new ValidationError('Alamat email Google yang valid dan nama lengkap (min. 2 huruf) wajib diisi.');
  }

  const accessId = await sha256Hex(email);
  try {
    await setDoc(doc(db, 'staff_access', accessId), {
      accessId,
      email,
      nama,
      role: input.role === 'Pemilik' ? 'Pemilik' : 'Karyawan',
      status_akun: 'Aktif',
      createdBy: creatorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `staff_access/${accessId}`);
  }
}

export async function updateStaffAccountFirestore(input: {
  targetUid?: string;
  accessId?: string;
  email?: string;
  nama: string;
  role: UserRole;
  status_akun: AccountStatus;
}): Promise<void> {
  const nama = clampStr(input.nama, 80);
  if (nama.length < 2) {
    throw new ValidationError('Nama lengkap minimal 2 karakter.');
  }
  const role: UserRole = input.role === 'Pemilik' ? 'Pemilik' : 'Karyawan';
  const status_akun: AccountStatus = input.status_akun === 'Nonaktif' ? 'Nonaktif' : 'Aktif';

  const batch = writeBatch(db);
  if (input.targetUid) {
    batch.update(doc(db, 'users', input.targetUid), {
      nama,
      role,
      status_akun,
      updatedAt: serverTimestamp(),
    });
    if (role === 'Pemilik' && status_akun === 'Aktif') {
      batch.set(doc(db, 'admins', input.targetUid), {
        uid: input.targetUid,
        createdAt: serverTimestamp(),
      });
    } else {
      batch.delete(doc(db, 'admins', input.targetUid));
    }
  }
  if (input.accessId) {
    batch.update(doc(db, 'staff_access', input.accessId), {
      nama,
      role,
      status_akun,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, input.targetUid ? `users/${input.targetUid}` : `staff_access/${input.accessId}`);
  }
}

export async function deleteStaffAccountFirestore(
  currentUser: UserDTO,
  input: {
    targetUid?: string;
    accessId?: string;
    email?: string;
  }
): Promise<void> {
  if (input.targetUid && input.targetUid === currentUser.uid) {
    throw new ValidationError('Anda tidak dapat menghapus akun yang sedang aktif digunakan.');
  }
  const normalizedEmail = (input.email ?? '').trim().toLowerCase();
  if (normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
    throw new ValidationError('Akun pemilik utama sistem tidak dapat dihapus.');
  }

  const resolvedAccessId =
    input.accessId ||
    (normalizedEmail.includes('@') ? await sha256Hex(normalizedEmail) : undefined);

  if (!input.targetUid && !resolvedAccessId) {
    throw new ValidationError('Referensi akun tidak ditemukan.');
  }

  const batch = writeBatch(db);
  if (input.targetUid) {
    batch.delete(doc(db, 'users', input.targetUid, 'private', 'info'));
    batch.delete(doc(db, 'users', input.targetUid));
    batch.delete(doc(db, 'admins', input.targetUid));
  }
  if (resolvedAccessId) {
    batch.delete(doc(db, 'staff_access', resolvedAccessId));
  }

  await commitWriteOfflineAware(
    () => batch.commit(),
    OperationType.DELETE,
    input.targetUid ? `users/${input.targetUid}` : `staff_access/${resolvedAccessId}`
  );
}

// ============================================================================
// Portable JSON Export & Restore (On top of Automatic Cloud Storage)
// ============================================================================
export interface CloudBackupPayload {
  format: 'bakso-artomoro-cloud-v1';
  created_at: string;
  tables: {
    kategori_menu: Array<Record<string, unknown>>;
    menu: Array<Record<string, unknown>>;
    bahan_baku: Array<Record<string, unknown>>;
    pesanan: Array<Record<string, unknown>>;
  };
}

export async function exportCloudSnapshotFirestore(): Promise<CloudBackupPayload> {
  try {
    const [catSnap, menuSnap, bahanSnap, ordSnap] = await Promise.all([
      getDocs(query(collection(db, 'kategori_menu'), limit(100))),
      getDocs(query(collection(db, 'menu'), limit(300))),
      getDocs(query(collection(db, 'bahan_baku'), limit(200))),
      getDocs(query(collection(db, 'pesanan'), orderBy('tanggal_pesanan', 'desc'), limit(500))),
    ]);

    return {
      format: 'bakso-artomoro-cloud-v1',
      created_at: new Date().toISOString(),
      tables: {
        kategori_menu: catSnap.docs.map((d) => ({
          docId: d.id,
          id_kategori: d.data().id_kategori,
          nama_kategori: d.data().nama_kategori,
        })),
        menu: menuSnap.docs.map((d) => ({
          docId: d.id,
          id_menu: d.data().id_menu,
          id_kategori: d.data().id_kategori,
          kategoriId: d.data().kategoriId,
          nama_menu: d.data().nama_menu,
          nama_kategori: d.data().nama_kategori,
          harga: d.data().harga,
          status_tersedia: d.data().status_tersedia,
        })),
        bahan_baku: bahanSnap.docs.map((d) => ({
          docId: d.id,
          id_bahan: d.data().id_bahan,
          nama_bahan: d.data().nama_bahan,
          satuan: d.data().satuan,
          stok_sisa: d.data().stok_sisa,
          stok_minimum: d.data().stok_minimum,
        })),
        pesanan: ordSnap.docs.map((d) => {
          const data = d.data();
          return {
            docId: d.id,
            id_pesanan: data.id_pesanan,
            uid: data.uid,
            nama_pencatat: data.nama_pencatat,
            nama_pelanggan: data.nama_pelanggan,
            jenis_pesanan: data.jenis_pesanan,
            catatan: data.catatan,
            total_bayar: data.total_bayar,
            uang_diterima: data.uang_diterima,
            kembalian: data.kembalian,
            metode_bayar: data.metode_bayar,
            status_pesanan: data.status_pesanan,
            status_dapur: data.status_dapur,
            is_updated: Boolean(data.is_updated),
            items: Array.isArray(data.items) ? data.items : [],
          };
        }),
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pesanan');
  }
}

export async function restoreCloudSnapshotFirestore(
  raw: unknown,
  currentUser: UserDTO
): Promise<{ kategori: number; menu: number; bahan: number; pesanan: number }> {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Berkas cadangan tidak valid.');
  }
  const parsed = raw as Partial<CloudBackupPayload>;
  if (parsed.format !== 'bakso-artomoro-cloud-v1' || !parsed.tables) {
    throw new ValidationError('Format berkas bukan cadangan cloud Kedai Bakso Solo Artomoro.');
  }
  const t = parsed.tables;
  if (
    !Array.isArray(t.kategori_menu) ||
    !Array.isArray(t.menu) ||
    !Array.isArray(t.bahan_baku) ||
    !Array.isArray(t.pesanan)
  ) {
    throw new ValidationError('Struktur tabel pada berkas cadangan tidak lengkap.');
  }

  const catBatch = writeBatch(db);
  for (const c of t.kategori_menu) {
    const id = String(c.docId || `cat_${c.id_kategori}`);
    catBatch.set(doc(db, 'kategori_menu', id), {
      id_kategori: Number(c.id_kategori),
      nama_kategori: clampStr(String(c.nama_kategori), 60),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await catBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'kategori_menu');
  }

  const batch = writeBatch(db);
  for (const m of t.menu) {
    const id = String(m.docId || `menu_${m.id_menu}`);
    batch.set(doc(db, 'menu', id), {
      id_menu: Number(m.id_menu),
      id_kategori: Number(m.id_kategori),
      kategoriId: String(m.kategoriId || `cat_${m.id_kategori}`),
      nama_menu: clampStr(String(m.nama_menu), 100),
      nama_kategori: clampStr(String(m.nama_kategori || 'Umum'), 60),
      harga: Number(m.harga),
      status_tersedia: m.status_tersedia === 'Habis' ? 'Habis' : 'Tersedia',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const b of t.bahan_baku) {
    const id = String(b.docId || `bahan_${b.id_bahan}`);
    batch.set(doc(db, 'bahan_baku', id), {
      id_bahan: Number(b.id_bahan),
      nama_bahan: clampStr(String(b.nama_bahan), 100),
      satuan: clampStr(String(b.satuan), 30),
      stok_sisa: Number(b.stok_sisa),
      stok_minimum: Number(b.stok_minimum),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const p of t.pesanan) {
    const id = String(p.docId || `ord_${p.id_pesanan}`);
    const items = Array.isArray(p.items) ? p.items.slice(0, 30) : [];
    if (items.length === 0) continue;
    batch.set(doc(db, 'pesanan', id), {
      id_pesanan: Number(p.id_pesanan),
      uid: String(p.uid || currentUser.uid || ''),
      nama_pencatat: clampStr(String(p.nama_pencatat || currentUser.nama), 80),
      tanggal_pesanan: serverTimestamp(),
      updated_at: serverTimestamp(),
      nama_pelanggan: clampStr(String(p.nama_pelanggan), 100),
      jenis_pesanan: (p.jenis_pesanan as OrderType) ?? 'Dine-In',
      catatan: clampStr(String(p.catatan ?? ''), 240),
      total_bayar: Number(p.total_bayar),
      uang_diterima: Number(p.uang_diterima ?? 0),
      kembalian: Number(p.kembalian ?? 0),
      metode_bayar: p.metode_bayar ? String(p.metode_bayar) : null,
      status_pesanan: (p.status_pesanan as OrderStatus) ?? 'Lunas',
      status_dapur: (p.status_dapur as KitchenStatus) ?? 'Disajikan',
      is_updated: Boolean(p.is_updated),
      items,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'pesanan');
  }

  return {
    kategori: t.kategori_menu.length,
    menu: t.menu.length,
    bahan: t.bahan_baku.length,
    pesanan: t.pesanan.length,
  };
}
