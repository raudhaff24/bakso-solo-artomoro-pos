import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.ts';
import { DomainError } from './services.ts';

export const BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backups');
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

const BACKUP_FILENAME_RE = /^backup-(manual|auto)-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/;

export interface BackupSnapshot {
  format: 'bakso-artomoro-backup-v1';
  created_at: string;
  tables: {
    users: Array<Record<string, unknown>>;
    kategori_menu: Array<Record<string, unknown>>;
    menu: Array<Record<string, unknown>>;
    pesanan: Array<Record<string, unknown>>;
    detail_pesanan: Array<Record<string, unknown>>;
    bahan_baku: Array<Record<string, unknown>>;
    log_stok: Array<Record<string, unknown>>;
  };
}

export interface BackupFileMeta {
  filename: string;
  type: 'manual' | 'auto';
  sizeBytes: number;
  createdAt: string;
}

function wibParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

export function exportDatabaseSnapshot(): BackupSnapshot {
  const users = db.prepare('SELECT * FROM users ORDER BY id_user ASC').all() as Array<Record<string, unknown>>;
  const kategori_menu = db
    .prepare('SELECT * FROM kategori_menu ORDER BY id_kategori ASC')
    .all() as Array<Record<string, unknown>>;
  const menu = db.prepare('SELECT * FROM menu ORDER BY id_menu ASC').all() as Array<Record<string, unknown>>;
  const pesanan = db
    .prepare('SELECT * FROM pesanan ORDER BY id_pesanan ASC')
    .all() as Array<Record<string, unknown>>;
  const detail_pesanan = db
    .prepare('SELECT * FROM detail_pesanan ORDER BY id_detail ASC')
    .all() as Array<Record<string, unknown>>;
  const bahan_baku = db
    .prepare('SELECT * FROM bahan_baku ORDER BY id_bahan ASC')
    .all() as Array<Record<string, unknown>>;
  const log_stok = db
    .prepare('SELECT * FROM log_stok ORDER BY id_log ASC')
    .all() as Array<Record<string, unknown>>;

  return {
    format: 'bakso-artomoro-backup-v1',
    created_at: new Date().toISOString(),
    tables: {
      users,
      kategori_menu,
      menu,
      pesanan,
      detail_pesanan,
      bahan_baku,
      log_stok,
    },
  };
}

export function createServerBackupFile(type: 'manual' | 'auto' = 'manual'): BackupFileMeta {
  const p = wibParts();
  const stamp = `${p.year}-${p.month}-${p.day}_${p.hour}-${p.minute}-${p.second}`;
  const filename = `backup-${type}-${stamp}.json`;
  const targetPath = resolveSafeBackupPath(filename);

  const snapshot = exportDatabaseSnapshot();
  fs.writeFileSync(targetPath, JSON.stringify(snapshot, null, 2), 'utf8');

  // Keep latest 30 backups to bound disk usage
  const all = listServerBackups();
  if (all.length > 30) {
    for (const old of all.slice(30)) {
      const oldPath = resolveSafeBackupPath(old.filename);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
  }

  const stat = fs.statSync(targetPath);
  return {
    filename,
    type,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
}

export function listServerBackups(): BackupFileMeta[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  const entries = fs.readdirSync(BACKUP_DIR);
  const metas: BackupFileMeta[] = [];
  for (const name of entries) {
    if (!BACKUP_FILENAME_RE.test(name)) continue;
    const full = resolveSafeBackupPath(name);
    const stat = fs.statSync(full);
    if (!stat.isFile()) continue;
    metas.push({
      filename: name,
      type: name.startsWith('backup-auto-') ? 'auto' : 'manual',
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
    });
  }
  metas.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return metas;
}

export function resolveSafeBackupPath(filename: string): string {
  if (!BACKUP_FILENAME_RE.test(filename)) {
    throw new DomainError('Nama berkas cadangan tidak valid.', 400);
  }
  const resolved = path.resolve(BACKUP_DIR, filename);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) {
    throw new DomainError('Akses jalur berkas ditolak.', 403);
  }
  return resolved;
}

export function restoreDatabaseSnapshot(raw: unknown): {
  users: number;
  menu: number;
  pesanan: number;
  bahan_baku: number;
} {
  if (!raw || typeof raw !== 'object') {
    throw new DomainError('Format berkas cadangan tidak valid.', 400);
  }
  const snap = raw as Partial<BackupSnapshot>;
  if (snap.format !== 'bakso-artomoro-backup-v1' || !snap.tables || typeof snap.tables !== 'object') {
    throw new DomainError('Berkas cadangan bukan format resmi Kedai Bakso Solo Artomoro.', 400);
  }

  const t = snap.tables;
  const requiredKeys = [
    'users',
    'kategori_menu',
    'menu',
    'pesanan',
    'detail_pesanan',
    'bahan_baku',
    'log_stok',
  ] as const;

  for (const key of requiredKeys) {
    if (!Array.isArray(t[key])) {
      throw new DomainError(`Tabel cadangan "${key}" tidak ditemukan atau rusak.`, 400);
    }
  }
  if (t.users.length === 0) {
    throw new DomainError('Berkas cadangan harus memiliki minimal 1 akun pengguna.', 400);
  }

  // Save a safety pre-restore snapshot first
  createServerBackupFile('manual');

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      DELETE FROM log_stok;
      DELETE FROM detail_pesanan;
      DELETE FROM pesanan;
      DELETE FROM menu;
      DELETE FROM kategori_menu;
      DELETE FROM bahan_baku;
      DELETE FROM users;
    `);

    const insUser = db.prepare(
      'INSERT INTO users (id_user, nama, username, password_hash, role, status_akun, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const u of t.users) {
      insUser.run(
        Number(u.id_user),
        String(u.nama),
        String(u.username),
        String(u.password_hash),
        String(u.role),
        String(u.status_akun),
        String(u.created_at)
      );
    }

    const insCat = db.prepare('INSERT INTO kategori_menu (id_kategori, nama_kategori) VALUES (?, ?)');
    for (const c of t.kategori_menu) {
      insCat.run(Number(c.id_kategori), String(c.nama_kategori));
    }

    const insMenu = db.prepare(
      'INSERT INTO menu (id_menu, id_kategori, nama_menu, harga, status_tersedia) VALUES (?, ?, ?, ?, ?)'
    );
    for (const m of t.menu) {
      insMenu.run(
        Number(m.id_menu),
        Number(m.id_kategori),
        String(m.nama_menu),
        Number(m.harga),
        String(m.status_tersedia)
      );
    }

    const insOrder = db.prepare(
      `INSERT INTO pesanan (
        id_pesanan, id_user, tanggal_pesanan, updated_at, nama_pelanggan, jenis_pesanan,
        catatan, total_bayar, uang_diterima, kembalian, metode_bayar, status_pesanan, status_dapur, is_updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const p of t.pesanan) {
      insOrder.run(
        Number(p.id_pesanan),
        Number(p.id_user),
        String(p.tanggal_pesanan),
        String(p.updated_at),
        String(p.nama_pelanggan),
        String(p.jenis_pesanan),
        String(p.catatan ?? ''),
        Number(p.total_bayar),
        Number(p.uang_diterima ?? 0),
        Number(p.kembalian ?? 0),
        p.metode_bayar ? String(p.metode_bayar) : null,
        String(p.status_pesanan),
        String(p.status_dapur ?? 'Menunggu'),
        Number(p.is_updated ?? 0)
      );
    }

    const insDetail = db.prepare(
      'INSERT INTO detail_pesanan (id_detail, id_pesanan, id_menu, jumlah, harga_satuan, subtotal) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const d of t.detail_pesanan) {
      insDetail.run(
        Number(d.id_detail),
        Number(d.id_pesanan),
        Number(d.id_menu),
        Number(d.jumlah),
        Number(d.harga_satuan),
        Number(d.subtotal)
      );
    }

    const insBahan = db.prepare(
      'INSERT INTO bahan_baku (id_bahan, nama_bahan, satuan, stok_sisa, stok_minimum) VALUES (?, ?, ?, ?, ?)'
    );
    for (const b of t.bahan_baku) {
      insBahan.run(
        Number(b.id_bahan),
        String(b.nama_bahan),
        String(b.satuan),
        Number(b.stok_sisa),
        Number(b.stok_minimum)
      );
    }

    const insLog = db.prepare(
      'INSERT INTO log_stok (id_log, id_bahan, id_user, tanggal_log, jenis_mutasi, jumlah_perubahan, keterangan) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const l of t.log_stok) {
      insLog.run(
        Number(l.id_log),
        Number(l.id_bahan),
        Number(l.id_user),
        String(l.tanggal_log),
        String(l.jenis_mutasi),
        Number(l.jumlah_perubahan),
        String(l.keterangan ?? '')
      );
    }

    db.exec('COMMIT');
    return {
      users: t.users.length,
      menu: t.menu.length,
      pesanan: t.pesanan.length,
      bahan_baku: t.bahan_baku.length,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

let lastAutoBackupDate = '';

export function startDailyBackupScheduler(): void {
  const check = () => {
    const p = wibParts();
    const todayKey = `${p.year}-${p.month}-${p.day}`;
    if (p.hour === '22' && lastAutoBackupDate !== todayKey) {
      const existingToday = listServerBackups().some(
        (b) => b.type === 'auto' && b.filename.includes(todayKey)
      );
      if (!existingToday) {
        try {
          createServerBackupFile('auto');
          lastAutoBackupDate = todayKey;
        } catch (err) {
          console.error('[Scheduled Backup Error]', err);
        }
      } else {
        lastAutoBackupDate = todayKey;
      }
    }
  };
  check();
  setInterval(check, 60_000).unref();
}
