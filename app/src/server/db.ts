import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'db_bakso_artomoro.sqlite');

export const db = new DatabaseSync(DB_PATH);

// Enable strict referential integrity (foreign keys) and WAL concurrency
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
`);

// Create 7 normalized 3NF tables matching Gambar 2.2 ERD Konseptual
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id_user INTEGER PRIMARY KEY AUTOINCREMENT,
    nama TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('Pemilik', 'Karyawan')),
    status_akun TEXT NOT NULL DEFAULT 'Aktif' CHECK (status_akun IN ('Aktif', 'Nonaktif')),
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS kategori_menu (
    id_kategori INTEGER PRIMARY KEY AUTOINCREMENT,
    nama_kategori TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS menu (
    id_menu INTEGER PRIMARY KEY AUTOINCREMENT,
    id_kategori INTEGER NOT NULL,
    nama_menu TEXT NOT NULL,
    harga REAL NOT NULL CHECK (harga > 0),
    status_tersedia TEXT NOT NULL DEFAULT 'Tersedia' CHECK (status_tersedia IN ('Tersedia', 'Habis')),
    FOREIGN KEY (id_kategori) REFERENCES kategori_menu(id_kategori) ON UPDATE CASCADE ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS pesanan (
    id_pesanan INTEGER PRIMARY KEY AUTOINCREMENT,
    id_user INTEGER NOT NULL,
    tanggal_pesanan TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    nama_pelanggan TEXT NOT NULL,
    jenis_pesanan TEXT NOT NULL CHECK (jenis_pesanan IN ('Dine-In', 'Take-Away', 'Acara')),
    catatan TEXT NOT NULL DEFAULT '',
    total_bayar REAL NOT NULL DEFAULT 0,
    uang_diterima REAL NOT NULL DEFAULT 0,
    kembalian REAL NOT NULL DEFAULT 0,
    metode_bayar TEXT CHECK (metode_bayar IN ('Tunai', 'QRIS', 'Transfer') OR metode_bayar IS NULL),
    status_pesanan TEXT NOT NULL DEFAULT 'Diproses' CHECK (status_pesanan IN ('Diproses', 'Lunas', 'Batal')),
    status_dapur TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status_dapur IN ('Menunggu', 'Disajikan')),
    is_updated INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (id_user) REFERENCES users(id_user) ON UPDATE CASCADE ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS detail_pesanan (
    id_detail INTEGER PRIMARY KEY AUTOINCREMENT,
    id_pesanan INTEGER NOT NULL,
    id_menu INTEGER NOT NULL,
    jumlah INTEGER NOT NULL CHECK (jumlah >= 1),
    harga_satuan REAL NOT NULL CHECK (harga_satuan > 0),
    subtotal REAL NOT NULL CHECK (subtotal > 0),
    FOREIGN KEY (id_pesanan) REFERENCES pesanan(id_pesanan) ON UPDATE CASCADE ON DELETE CASCADE,
    FOREIGN KEY (id_menu) REFERENCES menu(id_menu) ON UPDATE CASCADE ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS bahan_baku (
    id_bahan INTEGER PRIMARY KEY AUTOINCREMENT,
    nama_bahan TEXT NOT NULL UNIQUE,
    satuan TEXT NOT NULL,
    stok_sisa REAL NOT NULL DEFAULT 0 CHECK (stok_sisa >= 0),
    stok_minimum REAL NOT NULL DEFAULT 0 CHECK (stok_minimum >= 0)
  );

  CREATE TABLE IF NOT EXISTS log_stok (
    id_log INTEGER PRIMARY KEY AUTOINCREMENT,
    id_bahan INTEGER NOT NULL,
    id_user INTEGER NOT NULL,
    tanggal_log TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    jenis_mutasi TEXT NOT NULL CHECK (jenis_mutasi IN ('Masuk', 'Keluar')),
    jumlah_perubahan REAL NOT NULL CHECK (jumlah_perubahan > 0),
    keterangan TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (id_bahan) REFERENCES bahan_baku(id_bahan) ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (id_user) REFERENCES users(id_user) ON UPDATE CASCADE ON DELETE RESTRICT
  );
`);

export function seedDefaultKedaiCatalog(ownerId: number): void {
  const catCount = db.prepare('SELECT COUNT(*) AS cnt FROM kategori_menu').get() as { cnt: number };
  if (catCount.cnt > 0) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertCat = db.prepare('INSERT INTO kategori_menu (nama_kategori) VALUES (?)');
    const categories = ['Bakso', 'Mie Ayam', 'Minuman', 'Paket Acara'];
    const catIds: Record<string, number> = {};
    for (const name of categories) {
      const res = insertCat.run(name);
      catIds[name] = Number(res.lastInsertRowid);
    }

    const insertMenu = db.prepare(
      'INSERT INTO menu (id_kategori, nama_menu, harga, status_tersedia) VALUES (?, ?, ?, ?)'
    );
    const menus: Array<[string, string, number, 'Tersedia' | 'Habis']> = [
      ['Bakso', 'Bakso Urat', 13000, 'Tersedia'],
      ['Bakso', 'Bakso Halus', 13000, 'Tersedia'],
      ['Mie Ayam', 'Mie Ayam Tanpa Bakso', 10000, 'Tersedia'],
      ['Mie Ayam', 'Mie Ayam + 2 Bakso Kecil (Urat)', 14000, 'Tersedia'],
      ['Mie Ayam', 'Mie Ayam + 2 Bakso Kecil (Halus)', 14000, 'Tersedia'],
      ['Mie Ayam', 'Mie Ayam + Bakso Besar (Urat)', 16000, 'Tersedia'],
      ['Mie Ayam', 'Mie Ayam + Bakso Besar (Halus)', 16000, 'Tersedia'],
      ['Minuman', 'Es Teh Manis', 4000, 'Tersedia'],
      ['Minuman', 'Es Jeruk Peras', 6000, 'Tersedia'],
      ['Minuman', 'Teh Hangat Tawar', 3000, 'Tersedia'],
      ['Minuman', 'Air Mineral Botol', 4000, 'Tersedia'],
      ['Paket Acara', 'Paket Prasmanan 50 Porsi', 650000, 'Tersedia'],
      ['Paket Acara', 'Paket Acara Mie Ayam Bakso 25 Porsi', 350000, 'Tersedia'],
    ];
    for (const [catName, nama, harga, status] of menus) {
      insertMenu.run(catIds[catName], nama, harga, status);
    }

    const insertBahan = db.prepare(
      'INSERT INTO bahan_baku (nama_bahan, satuan, stok_sisa, stok_minimum) VALUES (?, ?, ?, ?)'
    );
    const insertLog = db.prepare(
      "INSERT INTO log_stok (id_bahan, id_user, jenis_mutasi, jumlah_perubahan, keterangan) VALUES (?, ?, 'Masuk', ?, 'Stok awal operasional kedai')"
    );
    const ingredients: Array<[string, string, number, number]> = [
      ['Daging Sapi Giling', 'kg', 18, 5],
      ['Mie Kuning Basah', 'kg', 12, 4],
      ['Bihun Jagung', 'bungkus', 25, 8],
      ['Tepung Tapioka', 'kg', 10, 3],
      ['Tahu Putih', 'potong', 80, 30],
      ['Sawi Hijau (Caisim)', 'ikat', 14, 5],
      ['Daun Seledri & Bawang Goreng', 'kg', 3.5, 1.5],
      ['Gula Pasir & Teh Celup', 'paket', 6, 2],
    ];
    for (const [nama, satuan, sisa, min] of ingredients) {
      const res = insertBahan.run(nama, satuan, sisa, min);
      insertLog.run(Number(res.lastInsertRowid), ownerId, sisa);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
