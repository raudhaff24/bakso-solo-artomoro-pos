import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  type AuthenticatedRequest,
  hashPassword,
  requireAuth,
  requirePemilik,
  revokeAuthToken,
  signAuthToken,
  verifyPassword,
} from './src/server/auth.ts';
import {
  createServerBackupFile,
  exportDatabaseSnapshot,
  listServerBackups,
  resolveSafeBackupPath,
  restoreDatabaseSnapshot,
  startDailyBackupScheduler,
} from './src/server/backup.ts';
import { db, seedDefaultKedaiCatalog } from './src/server/db.ts';
import {
  DomainError,
  KasirService,
  LaporanService,
  MenuRepository,
  PesananRepository,
  PesananService,
  StokRepository,
  StokService,
  UserRepository,
} from './src/server/services.ts';
import type { AccountStatus, KitchenStatus, MenuAvailability, OrderStatus, OrderType, UserRole } from './src/types/pos.ts';

const app = express();
const PORT = 3000;

const json1mb = express.json({ limit: '1mb' });
const json10mb = express.json({ limit: '10mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/backup/restore') {
    return json10mb(req, res, next);
  }
  return json1mb(req, res, next);
});

// Avoid wildcard CORS on authenticated endpoints; same-origin only by default
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

function handleError(res: Response, err: unknown): void {
  if (err instanceof DomainError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Terjadi kesalahan pada server';
  if (msg.includes('UNIQUE constraint failed')) {
    res.status(409).json({ error: 'Data dengan nama atau username tersebut sudah terdaftar.' });
    return;
  }
  console.error('[Server Error]', err);
  res.status(500).json({ error: 'Terjadi kesalahan internal server.' });
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function timingSafeMatch(input: string, secret: string): boolean {
  const a = Buffer.from(input, 'utf8');
  const b = Buffer.from(secret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// ============================================================================
// UC-01: Auth, Setup & Session Endpoints
// ============================================================================
app.get('/api/auth/status', (_req: Request, res: Response) => {
  const userCount = UserRepository.countAll();
  const envAdminConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim());
  res.json({
    needsSetup: userCount === 0 && !envAdminConfigured,
    hasEnvAdmin: envAdminConfigured,
  });
});

app.post('/api/auth/setup', async (req: Request, res: Response) => {
  try {
    const envAdminConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim());
    if (UserRepository.countAll() > 0 || envAdminConfigured) {
      res.status(403).json({ error: 'Konfigurasi awal Pemilik Usaha sudah dikunci.' });
      return;
    }

    const nama = String(req.body?.nama ?? '').trim();
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const seedCatalog = Boolean(req.body?.seedCatalog ?? true);

    if (!nama || !username || password.length < 6) {
      res.status(400).json({ error: 'Nama, username, dan kata sandi (minimal 6 karakter) wajib diisi.' });
      return;
    }

    const password_hash = await hashPassword(password);
    const user = UserRepository.create({
      nama,
      username,
      password_hash,
      role: 'Pemilik',
    });

    if (seedCatalog) {
      seedDefaultKedaiCatalog(user.id_user);
    }

    const token = signAuthToken(user);
    res.status(201).json({ token, user });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');

    if (!username || !password) {
      res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode && (username.toLowerCase() === 'pemilik' || username.toLowerCase() === 'admin')) {
      if (timingSafeMatch(password, envPasscode)) {
        let owner = UserRepository.findAuthByUsername(username);
        if (!owner) {
          const password_hash = await hashPassword(password);
          const created = UserRepository.create({
            nama: 'Pemilik Usaha',
            username,
            password_hash,
            role: 'Pemilik',
          });
          seedDefaultKedaiCatalog(created.id_user);
          owner = { ...created, password_hash };
        }
        const token = signAuthToken(owner);
        res.json({
          token,
          user: {
            id_user: owner.id_user,
            nama: owner.nama,
            username: owner.username,
            role: owner.role,
            status_akun: owner.status_akun,
            created_at: owner.created_at,
          },
        });
        return;
      }
    }

    const found = UserRepository.findAuthByUsername(username);
    if (!found) {
      res.status(401).json({ error: 'Username atau kata sandi tidak sesuai' });
      return;
    }

    const valid = await verifyPassword(password, found.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Username atau kata sandi tidak sesuai' });
      return;
    }

    if (found.status_akun !== 'Aktif') {
      res.status(403).json({ error: 'Akun Anda dinonaktifkan, hubungi Pemilik Usaha' });
      return;
    }

    const token = signAuthToken(found);
    res.json({
      token,
      user: {
        id_user: found.id_user,
        nama: found.nama,
        username: found.username,
        role: found.role,
        status_akun: found.status_akun,
        created_at: found.created_at,
      },
    });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.token) revokeAuthToken(req.token);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

// ============================================================================
// UC-02: Kelola Akun Pengguna (Pemilik Only)
// ============================================================================
app.get('/api/users', requireAuth, requirePemilik, (_req: Request, res: Response) => {
  res.json({ users: UserRepository.findAll() });
});

app.post('/api/users', requireAuth, requirePemilik, async (req: Request, res: Response) => {
  try {
    const nama = String(req.body?.nama ?? '').trim();
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const role = (req.body?.role === 'Pemilik' ? 'Pemilik' : 'Karyawan') as UserRole;

    if (!nama || !username || password.length < 6) {
      res.status(400).json({ error: 'Nama, username, dan kata sandi (minimal 6 karakter) wajib diisi.' });
      return;
    }
    const password_hash = await hashPassword(password);
    const created = UserRepository.create({ nama, username, password_hash, role });
    res.status(201).json({ user: created });
  } catch (err) {
    handleError(res, err);
  }
});

app.put('/api/users/:id', requireAuth, requirePemilik, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const existing = UserRepository.findById(id);
    if (!existing) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }
    const nama = String(req.body?.nama ?? existing.nama).trim();
    const role = (req.body?.role === 'Pemilik' ? 'Pemilik' : 'Karyawan') as UserRole;
    const status_akun = (req.body?.status_akun === 'Nonaktif' ? 'Nonaktif' : 'Aktif') as AccountStatus;

    if (req.user?.id_user === id && status_akun === 'Nonaktif') {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
      return;
    }
    if (!nama) {
      res.status(400).json({ error: 'Nama pengguna wajib diisi.' });
      return;
    }

    const updated = UserRepository.updateInfo(id, { nama, role, status_akun });
    if (req.body?.new_password && String(req.body.new_password).length > 0) {
      const newPass = String(req.body.new_password);
      if (newPass.length < 6) {
        res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
        return;
      }
      const hash = await hashPassword(newPass);
      UserRepository.updatePassword(id, hash);
    }

    res.json({ user: updated });
  } catch (err) {
    handleError(res, err);
  }
});

// ============================================================================
// UC-03 & UC-04: Kategori Menu & Daftar Menu
// ============================================================================
app.get('/api/kategori', requireAuth, (_req: Request, res: Response) => {
  res.json({ categories: MenuRepository.listCategories() });
});

app.post('/api/kategori', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    const nama_kategori = String(req.body?.nama_kategori ?? '').trim();
    if (!nama_kategori) {
      res.status(400).json({ error: 'Nama kategori wajib diisi.' });
      return;
    }
    const created = MenuRepository.createCategory(nama_kategori);
    res.status(201).json({ category: created });
  } catch (err) {
    handleError(res, err);
  }
});

app.put('/api/kategori/:id', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    const nama_kategori = String(req.body?.nama_kategori ?? '').trim();
    if (!nama_kategori) {
      res.status(400).json({ error: 'Nama kategori wajib diisi.' });
      return;
    }
    const updated = MenuRepository.updateCategory(Number(req.params.id), nama_kategori);
    res.json({ category: updated });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/kategori/:id', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    MenuRepository.deleteCategory(Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/menu', requireAuth, (_req: Request, res: Response) => {
  res.json({ menus: MenuRepository.listMenus() });
});

app.post('/api/menu', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    const id_kategori = Number(req.body?.id_kategori);
    const nama_menu = String(req.body?.nama_menu ?? '').trim();
    const harga = Number(req.body?.harga);
    const status_tersedia = (req.body?.status_tersedia === 'Habis' ? 'Habis' : 'Tersedia') as MenuAvailability;

    if (!nama_menu || !Number.isFinite(id_kategori) || !Number.isFinite(harga) || harga <= 0) {
      res.status(400).json({ error: 'Nama menu, kategori, dan harga lebih dari 0 wajib diisi.' });
      return;
    }
    const created = MenuRepository.createMenu({ id_kategori, nama_menu, harga, status_tersedia });
    res.status(201).json({ menu: created });
  } catch (err) {
    handleError(res, err);
  }
});

app.put('/api/menu/:id', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    const id_kategori = Number(req.body?.id_kategori);
    const nama_menu = String(req.body?.nama_menu ?? '').trim();
    const harga = Number(req.body?.harga);
    const status_tersedia = (req.body?.status_tersedia === 'Habis' ? 'Habis' : 'Tersedia') as MenuAvailability;

    if (!nama_menu || !Number.isFinite(id_kategori) || !Number.isFinite(harga) || harga <= 0) {
      res.status(400).json({ error: 'Nama menu, kategori, dan harga lebih dari 0 wajib diisi.' });
      return;
    }
    const updated = MenuRepository.updateMenu(Number(req.params.id), {
      id_kategori,
      nama_menu,
      harga,
      status_tersedia,
    });
    res.json({ menu: updated });
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/menu/:id/status', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    const status_tersedia = (req.body?.status_tersedia === 'Habis' ? 'Habis' : 'Tersedia') as MenuAvailability;
    const updated = MenuRepository.updateMenuStatus(Number(req.params.id), status_tersedia);
    res.json({ menu: updated });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/menu/:id', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    MenuRepository.deleteMenu(Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

// ============================================================================
// UC-05 & UC-06: Master Bahan Baku & Mutasi Stok
// ============================================================================
app.get('/api/bahan-baku', requireAuth, (_req: Request, res: Response) => {
  const items = StokRepository.listBahanBaku();
  const logs = StokRepository.listLogStok(100);
  const lowStockCount = items.filter((b) => b.stok_sisa <= b.stok_minimum).length;
  res.json({ items, logs, lowStockCount });
});

app.post('/api/bahan-baku', requireAuth, (req: Request, res: Response) => {
  try {
    const created = StokService.createBahanBaku(req.body ?? {});
    res.status(201).json({ item: created });
  } catch (err) {
    handleError(res, err);
  }
});

app.put('/api/bahan-baku/:id', requireAuth, (req: Request, res: Response) => {
  try {
    const updated = StokService.updateBahanBaku(Number(req.params.id), req.body ?? {});
    res.json({ item: updated });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/bahan-baku/:id', requireAuth, (req: Request, res: Response) => {
  try {
    StokService.deleteBahanBaku(Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/stok/mutasi', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = StokService.recordMutation(req.user!.id_user, req.body ?? {});
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err);
  }
});

// ============================================================================
// UC-07, UC-08, UC-09, UC-10, UC-11: Pesanan, Dapur, Kasir POS & Riwayat
// ============================================================================
app.get('/api/pesanan/aktif', requireAuth, (_req: Request, res: Response) => {
  res.json({ orders: PesananRepository.listActive() });
});

app.post('/api/pesanan', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const order = PesananService.createOrder(req.user!.id_user, req.body ?? {});
    res.status(201).json({ order });
  } catch (err) {
    handleError(res, err);
  }
});

app.put('/api/pesanan/:id', requireAuth, (req: Request, res: Response) => {
  try {
    const order = PesananService.updateOrder(Number(req.params.id), req.body ?? {});
    res.json({ order });
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/pesanan/:id/dapur', requireAuth, (req: Request, res: Response) => {
  try {
    const status_dapur = (req.body?.status_dapur === 'Disajikan' ? 'Disajikan' : 'Menunggu') as KitchenStatus;
    const order = PesananService.updateKitchenStatus(Number(req.params.id), status_dapur);
    res.json({ order });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/pesanan/:id/batal', requireAuth, (req: Request, res: Response) => {
  try {
    const order = PesananService.cancelOrder(Number(req.params.id));
    res.json({ order });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/pesanan/:id/bayar', requireAuth, (req: Request, res: Response) => {
  try {
    const order = KasirService.processPayment(
      Number(req.params.id),
      req.body?.metode_bayar,
      Number(req.body?.uang_diterima ?? 0)
    );
    res.json({ order });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/riwayat', requireAuth, (req: Request, res: Response) => {
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
  const jenis = typeof req.query.jenis === 'string' ? (req.query.jenis as OrderType | '') : '';
  const status = typeof req.query.status === 'string' ? (req.query.status as OrderStatus | '') : '';
  const search = typeof req.query.search === 'string' ? req.query.search : '';

  res.json({
    orders: PesananRepository.listHistory({ startDate, endDate, jenis, status, search }),
  });
});

// ============================================================================
// UC-12: Laporan Pendapatan & Stok (STRICTLY Pemilik Only - HTTP 403 for Karyawan)
// ============================================================================
app.get('/api/laporan', requireAuth, requirePemilik, (req: Request, res: Response) => {
  const today = todayIso();
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : today;
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : today;
  res.json({ summary: LaporanService.getSummary(startDate, endDate) });
});

app.get('/api/laporan/export', requireAuth, requirePemilik, (req: Request, res: Response) => {
  const today = todayIso();
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : today;
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : today;
  const summary = LaporanService.getSummary(startDate, endDate);

  const lines: string[] = [
    'Laporan Kedai Bakso Solo Artomoro',
    `Periode,${summary.periode}`,
    `Total Omzet,Rp ${summary.total_omzet}`,
    `Transaksi Lunas,${summary.jumlah_transaksi_lunas}`,
    `Transaksi Batal,${summary.jumlah_transaksi_batal}`,
    '',
    'Rekapitulasi Menu Terjual',
    'Menu,Porsi Terjual,Total Pendapatan',
    ...summary.rekap_menu_terjual.map((m) => `"${m.nama_menu.replace(/"/g, '""')}",${m.total_porsi},${m.total_pendapatan}`),
    '',
    'Ringkasan Mutasi Stok Bahan Baku',
    'Bahan Baku,Satuan,Masuk,Keluar,Sisa Stok,Batas Minimum',
    ...summary.ringkasan_mutasi_stok.map(
      (s) =>
        `"${s.nama_bahan.replace(/"/g, '""')}",${s.satuan},${s.total_masuk},${s.total_keluar},${s.stok_sisa},${s.stok_minimum}`
    ),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="laporan-artomoro-${startDate}-${endDate}.csv"`);
  res.send(lines.join('\n'));
});

// Helper to seed sample catalog for Pemilik if requested later
app.post('/api/master/seed-sample', requireAuth, requirePemilik, (req: AuthenticatedRequest, res: Response) => {
  try {
    seedDefaultKedaiCatalog(req.user!.id_user);
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

// ============================================================================
// KNF-05: Cadangan & Pemulihan Data (STRICTLY Pemilik Only)
// ============================================================================
app.get('/api/backup', requireAuth, requirePemilik, (_req: Request, res: Response) => {
  try {
    res.json({
      backups: listServerBackups(),
      schedule: 'Otomatis setiap hari pukul 22:00 WIB',
    });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/backup/create', requireAuth, requirePemilik, (_req: Request, res: Response) => {
  try {
    const backup = createServerBackupFile('manual');
    res.status(201).json({ backup });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/backup/export', requireAuth, requirePemilik, (_req: Request, res: Response) => {
  try {
    const snapshot = exportDatabaseSnapshot();
    const filename = `backup-artomoro-${todayIso()}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(snapshot, null, 2));
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/backup/files/:filename', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    const filename = String(req.params.filename ?? '');
    const safePath = resolveSafeBackupPath(filename);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Berkas cadangan tidak ditemukan.' });
      return;
    }
    res.download(safePath, path.basename(safePath));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/backup/restore', requireAuth, requirePemilik, (req: Request, res: Response) => {
  try {
    const payload = req.body && typeof req.body === 'object' && 'snapshot' in req.body ? req.body.snapshot : req.body;
    const restored = restoreDatabaseSnapshot(payload);
    res.json({ restored });
  } catch (err) {
    handleError(res, err);
  }
});

// ============================================================================
// Vite Dev Middleware & Production Static Asset Serving
// ============================================================================
async function startServer() {
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Verify database connectivity on boot and start 22:00 WIB daily backup scheduler
  db.prepare('SELECT 1').get();
  startDailyBackupScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kedai Bakso Solo Artomoro POS running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
