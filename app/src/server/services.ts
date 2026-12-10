import { db } from './db.ts';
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
  StockMutationType,
  UserDTO,
  UserRole,
} from '../types/pos.ts';

export class DomainError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// ============================================================================
// Strategy Pattern for Cashier Payments (UC-10, Bab 4.3)
// ============================================================================
export interface PembayaranStrategyInterface {
  calculate(totalBayar: number, uangDiterima: number): { uang_diterima: number; kembalian: number };
}

export class TunaiPaymentStrategy implements PembayaranStrategyInterface {
  calculate(totalBayar: number, uangDiterima: number) {
    if (!Number.isFinite(uangDiterima) || uangDiterima < totalBayar) {
      throw new DomainError('Nominal pembayaran kurang dari total tagihan', 400);
    }
    return {
      uang_diterima: uangDiterima,
      kembalian: Math.round((uangDiterima - totalBayar) * 100) / 100,
    };
  }
}

export class QrisPaymentStrategy implements PembayaranStrategyInterface {
  calculate(totalBayar: number) {
    return {
      uang_diterima: totalBayar,
      kembalian: 0,
    };
  }
}

export class TransferPaymentStrategy implements PembayaranStrategyInterface {
  calculate(totalBayar: number) {
    return {
      uang_diterima: totalBayar,
      kembalian: 0,
    };
  }
}

export function resolvePaymentStrategy(metode: PaymentMethod): PembayaranStrategyInterface {
  switch (metode) {
    case 'Tunai':
      return new TunaiPaymentStrategy();
    case 'QRIS':
      return new QrisPaymentStrategy();
    case 'Transfer':
      return new TransferPaymentStrategy();
    default:
      throw new DomainError('Metode pembayaran tidak valid', 400);
  }
}

// ============================================================================
// Repository Pattern (Bab 4.3)
// ============================================================================
export const UserRepository = {
  findAll(): UserDTO[] {
    return db
      .prepare('SELECT id_user, nama, username, role, status_akun, created_at FROM users ORDER BY role ASC, nama ASC')
      .all() as unknown as UserDTO[];
  },

  findById(id: number): UserDTO | undefined {
    return db
      .prepare('SELECT id_user, nama, username, role, status_akun, created_at FROM users WHERE id_user = ?')
      .get(id) as UserDTO | undefined;
  },

  findAuthByUsername(username: string): (UserDTO & { password_hash: string }) | undefined {
    return db
      .prepare('SELECT id_user, nama, username, password_hash, role, status_akun, created_at FROM users WHERE username = ?')
      .get(username) as (UserDTO & { password_hash: string }) | undefined;
  },

  countAll(): number {
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
    return row.cnt;
  },

  create(data: { nama: string; username: string; password_hash: string; role: UserRole }): UserDTO {
    const res = db
      .prepare('INSERT INTO users (nama, username, password_hash, role, status_akun) VALUES (?, ?, ?, ?, ?)')
      .run(data.nama, data.username, data.password_hash, data.role, 'Aktif');
    return this.findById(Number(res.lastInsertRowid))!;
  },

  updateInfo(id: number, data: { nama: string; role: UserRole; status_akun: AccountStatus }): UserDTO {
    db.prepare('UPDATE users SET nama = ?, role = ?, status_akun = ? WHERE id_user = ?').run(
      data.nama,
      data.role,
      data.status_akun,
      id
    );
    return this.findById(id)!;
  },

  updatePassword(id: number, passwordHash: string): void {
    db.prepare('UPDATE users SET password_hash = ? WHERE id_user = ?').run(passwordHash, id);
  },
};

export const MenuRepository = {
  listCategories(): KategoriMenuDTO[] {
    return db
      .prepare(
        `SELECT k.id_kategori, k.nama_kategori, COUNT(m.id_menu) AS jumlah_menu
         FROM kategori_menu k
         LEFT JOIN menu m ON m.id_kategori = k.id_kategori
         GROUP BY k.id_kategori
         ORDER BY k.id_kategori ASC`
      )
      .all() as unknown as KategoriMenuDTO[];
  },

  createCategory(nama_kategori: string): KategoriMenuDTO {
    const res = db.prepare('INSERT INTO kategori_menu (nama_kategori) VALUES (?)').run(nama_kategori);
    return db
      .prepare('SELECT id_kategori, nama_kategori FROM kategori_menu WHERE id_kategori = ?')
      .get(Number(res.lastInsertRowid)) as unknown as KategoriMenuDTO;
  },

  updateCategory(id: number, nama_kategori: string): KategoriMenuDTO {
    db.prepare('UPDATE kategori_menu SET nama_kategori = ? WHERE id_kategori = ?').run(nama_kategori, id);
    const updated = db
      .prepare('SELECT id_kategori, nama_kategori FROM kategori_menu WHERE id_kategori = ?')
      .get(id) as unknown as KategoriMenuDTO | undefined;
    if (!updated) throw new DomainError('Kategori tidak ditemukan', 404);
    return updated;
  },

  deleteCategory(id: number): void {
    const used = db.prepare('SELECT COUNT(*) AS cnt FROM menu WHERE id_kategori = ?').get(id) as { cnt: number };
    if (used.cnt > 0) {
      throw new DomainError('Kategori tidak dapat dihapus karena masih terikat pada daftar menu aktif', 409);
    }
    const res = db.prepare('DELETE FROM kategori_menu WHERE id_kategori = ?').run(id);
    if (res.changes === 0) throw new DomainError('Kategori tidak ditemukan', 404);
  },

  listMenus(): MenuDTO[] {
    return db
      .prepare(
        `SELECT m.id_menu, m.id_kategori, k.nama_kategori, m.nama_menu, m.harga, m.status_tersedia
         FROM menu m
         JOIN kategori_menu k ON k.id_kategori = m.id_kategori
         ORDER BY k.id_kategori ASC, m.nama_menu ASC`
      )
      .all() as unknown as MenuDTO[];
  },

  findMenuById(id: number): MenuDTO | undefined {
    return db
      .prepare(
        `SELECT m.id_menu, m.id_kategori, k.nama_kategori, m.nama_menu, m.harga, m.status_tersedia
         FROM menu m
         JOIN kategori_menu k ON k.id_kategori = m.id_kategori
         WHERE m.id_menu = ?`
      )
      .get(id) as MenuDTO | undefined;
  },

  createMenu(data: { id_kategori: number; nama_menu: string; harga: number; status_tersedia: MenuAvailability }): MenuDTO {
    const res = db
      .prepare('INSERT INTO menu (id_kategori, nama_menu, harga, status_tersedia) VALUES (?, ?, ?, ?)')
      .run(data.id_kategori, data.nama_menu, data.harga, data.status_tersedia);
    return this.findMenuById(Number(res.lastInsertRowid))!;
  },

  updateMenu(
    id: number,
    data: { id_kategori: number; nama_menu: string; harga: number; status_tersedia: MenuAvailability }
  ): MenuDTO {
    const res = db
      .prepare('UPDATE menu SET id_kategori = ?, nama_menu = ?, harga = ?, status_tersedia = ? WHERE id_menu = ?')
      .run(data.id_kategori, data.nama_menu, data.harga, data.status_tersedia, id);
    if (res.changes === 0) throw new DomainError('Item menu tidak ditemukan', 404);
    return this.findMenuById(id)!;
  },

  updateMenuStatus(id: number, status: MenuAvailability): MenuDTO {
    const res = db.prepare('UPDATE menu SET status_tersedia = ? WHERE id_menu = ?').run(status, id);
    if (res.changes === 0) throw new DomainError('Item menu tidak ditemukan', 404);
    return this.findMenuById(id)!;
  },

  deleteMenu(id: number): void {
    const used = db
      .prepare('SELECT COUNT(*) AS cnt FROM detail_pesanan WHERE id_menu = ?')
      .get(id) as { cnt: number };
    if (used.cnt > 0) {
      throw new DomainError(
        'Menu sudah tercatat pada riwayat transaksi. Ubah status menjadi Habis jika tidak dijual lagi.',
        409
      );
    }
    const res = db.prepare('DELETE FROM menu WHERE id_menu = ?').run(id);
    if (res.changes === 0) throw new DomainError('Item menu tidak ditemukan', 404);
  },
};

export const PesananRepository = {
  attachDetails(orders: Array<Omit<PesananDTO, 'items'>>): PesananDTO[] {
    if (orders.length === 0) return [];
    const ids = orders.map((o) => o.id_pesanan);
    const placeholders = ids.map(() => '?').join(',');
    const details = db
      .prepare(
        `SELECT d.id_detail, d.id_pesanan, d.id_menu, m.nama_menu, d.jumlah, d.harga_satuan, d.subtotal
         FROM detail_pesanan d
         JOIN menu m ON m.id_menu = d.id_menu
         WHERE d.id_pesanan IN (${placeholders})
         ORDER BY d.id_detail ASC`
      )
      .all(...ids) as unknown as DetailPesananDTO[];

    const byOrder = new Map<number, DetailPesananDTO[]>();
    for (const d of details) {
      const list = byOrder.get(d.id_pesanan) ?? [];
      list.push(d);
      byOrder.set(d.id_pesanan, list);
    }
    return orders.map((o) => ({
      ...o,
      items: byOrder.get(o.id_pesanan) ?? [],
    }));
  },

  listActive(): PesananDTO[] {
    const rows = db
      .prepare(
        `SELECT p.*, u.nama AS nama_pencatat
         FROM pesanan p
         JOIN users u ON u.id_user = p.id_user
         WHERE p.status_pesanan = 'Diproses'
         ORDER BY p.tanggal_pesanan ASC, p.id_pesanan ASC`
      )
      .all() as unknown as Array<Omit<PesananDTO, 'items'>>;
    return this.attachDetails(rows);
  },

  findById(id: number): PesananDTO | undefined {
    const row = db
      .prepare(
        `SELECT p.*, u.nama AS nama_pencatat
         FROM pesanan p
         JOIN users u ON u.id_user = p.id_user
         WHERE p.id_pesanan = ?`
      )
      .get(id) as Omit<PesananDTO, 'items'> | undefined;
    if (!row) return undefined;
    return this.attachDetails([row])[0];
  },

  listHistory(filters: {
    startDate?: string;
    endDate?: string;
    jenis?: OrderType | '';
    status?: OrderStatus | '';
    search?: string;
  }): PesananDTO[] {
    const where: string[] = ["p.status_pesanan IN ('Lunas', 'Batal')"];
    const params: Array<string | number> = [];

    if (filters.startDate) {
      where.push("date(p.tanggal_pesanan) >= date(?)");
      params.push(filters.startDate);
    }
    if (filters.endDate) {
      where.push("date(p.tanggal_pesanan) <= date(?)");
      params.push(filters.endDate);
    }
    if (filters.jenis) {
      where.push('p.jenis_pesanan = ?');
      params.push(filters.jenis);
    }
    if (filters.status) {
      where.push('p.status_pesanan = ?');
      params.push(filters.status);
    }
    if (filters.search && filters.search.trim()) {
      where.push('(p.nama_pelanggan LIKE ? OR CAST(p.id_pesanan AS TEXT) LIKE ?)');
      const q = `%${filters.search.trim()}%`;
      params.push(q, q);
    }

    const rows = db
      .prepare(
        `SELECT p.*, u.nama AS nama_pencatat
         FROM pesanan p
         JOIN users u ON u.id_user = p.id_user
         WHERE ${where.join(' AND ')}
         ORDER BY p.tanggal_pesanan DESC, p.id_pesanan DESC
         LIMIT 200`
      )
      .all(...params) as unknown as Array<Omit<PesananDTO, 'items'>>;
    return this.attachDetails(rows);
  },
};

export const StokRepository = {
  listBahanBaku(): BahanBakuDTO[] {
    return db
      .prepare('SELECT id_bahan, nama_bahan, satuan, stok_sisa, stok_minimum FROM bahan_baku ORDER BY nama_bahan ASC')
      .all() as unknown as BahanBakuDTO[];
  },

  findBahanById(id: number): BahanBakuDTO | undefined {
    return db
      .prepare('SELECT id_bahan, nama_bahan, satuan, stok_sisa, stok_minimum FROM bahan_baku WHERE id_bahan = ?')
      .get(id) as BahanBakuDTO | undefined;
  },

  listLogStok(limit = 100): LogStokDTO[] {
    return db
      .prepare(
        `SELECT l.id_log, l.id_bahan, b.nama_bahan, b.satuan, l.id_user, u.nama AS nama_pencatat,
                l.tanggal_log, l.jenis_mutasi, l.jumlah_perubahan, l.keterangan
         FROM log_stok l
         JOIN bahan_baku b ON b.id_bahan = l.id_bahan
         JOIN users u ON u.id_user = l.id_user
         ORDER BY l.tanggal_log DESC, l.id_log DESC
         LIMIT ?`
      )
      .all(limit) as unknown as LogStokDTO[];
  },
};

// ============================================================================
// Business Service Layer (PesananService, KasirService, StokService, LaporanService)
// ============================================================================
export const PesananService = {
  createOrder(
    userId: number,
    input: {
      nama_pelanggan: string;
      jenis_pesanan: OrderType;
      catatan?: string;
      items: Array<{ id_menu: number; jumlah: number }>;
    }
  ): PesananDTO {
    const namaPelanggan = (input.nama_pelanggan || '').trim();
    if (!namaPelanggan) {
      throw new DomainError('Nama pelanggan atau nomor meja wajib diisi', 400);
    }
    if (!['Dine-In', 'Take-Away', 'Acara'].includes(input.jenis_pesanan)) {
      throw new DomainError('Jenis pesanan tidak valid', 400);
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new DomainError('Pilih minimal satu item menu untuk membuat pesanan', 400);
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      let totalBayar = 0;
      const resolvedItems: Array<{ id_menu: number; jumlah: number; harga_satuan: number; subtotal: number }> = [];

      for (const item of input.items) {
        const qty = Math.floor(Number(item.jumlah));
        if (!Number.isFinite(qty) || qty < 1) {
          throw new DomainError('Jumlah porsi tiap menu minimal 1', 400);
        }
        const menu = MenuRepository.findMenuById(Number(item.id_menu));
        if (!menu) {
          throw new DomainError('Menu yang dipilih tidak ditemukan', 404);
        }
        if (menu.status_tersedia !== 'Tersedia') {
          throw new DomainError(`Menu "${menu.nama_menu}" sedang Habis dan tidak dapat dipesan`, 400);
        }
        const subtotal = menu.harga * qty;
        totalBayar += subtotal;
        resolvedItems.push({
          id_menu: menu.id_menu,
          jumlah: qty,
          harga_satuan: menu.harga,
          subtotal,
        });
      }

      const headerRes = db
        .prepare(
          `INSERT INTO pesanan (id_user, nama_pelanggan, jenis_pesanan, catatan, total_bayar, status_pesanan, status_dapur)
           VALUES (?, ?, ?, ?, ?, 'Diproses', 'Menunggu')`
        )
        .run(userId, namaPelanggan, input.jenis_pesanan, (input.catatan || '').trim(), totalBayar);

      const orderId = Number(headerRes.lastInsertRowid);
      const insertDetail = db.prepare(
        'INSERT INTO detail_pesanan (id_pesanan, id_menu, jumlah, harga_satuan, subtotal) VALUES (?, ?, ?, ?, ?)'
      );
      for (const line of resolvedItems) {
        insertDetail.run(orderId, line.id_menu, line.jumlah, line.harga_satuan, line.subtotal);
      }

      db.exec('COMMIT');
      return PesananRepository.findById(orderId)!;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },

  updateOrder(
    orderId: number,
    input: {
      nama_pelanggan?: string;
      jenis_pesanan?: OrderType;
      catatan?: string;
      items: Array<{ id_menu: number; jumlah: number }>;
    }
  ): PesananDTO {
    const existing = PesananRepository.findById(orderId);
    if (!existing) throw new DomainError('Pesanan tidak ditemukan', 404);
    if (existing.status_pesanan !== 'Diproses') {
      throw new DomainError('Pesanan yang sudah Lunas atau Batal tidak dapat diubah', 409);
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new DomainError('Pilih minimal satu item menu. Gunakan fitur Batalkan Pesanan untuk membatalkan.', 400);
    }

    const namaPelanggan = (input.nama_pelanggan ?? existing.nama_pelanggan).trim();
    if (!namaPelanggan) {
      throw new DomainError('Nama pelanggan atau nomor meja wajib diisi', 400);
    }
    const jenisPesanan = input.jenis_pesanan ?? existing.jenis_pesanan;
    const catatan = input.catatan !== undefined ? input.catatan.trim() : existing.catatan;

    db.exec('BEGIN IMMEDIATE');
    try {
      let totalBayar = 0;
      const resolvedItems: Array<{ id_menu: number; jumlah: number; harga_satuan: number; subtotal: number }> = [];

      for (const item of input.items) {
        const qty = Math.floor(Number(item.jumlah));
        if (!Number.isFinite(qty) || qty < 1) {
          throw new DomainError('Jumlah porsi tiap menu minimal 1', 400);
        }
        const menu = MenuRepository.findMenuById(Number(item.id_menu));
        if (!menu) throw new DomainError('Menu yang dipilih tidak ditemukan', 404);
        // Allow keeping an existing item even if later marked Habis, but reject newly added Habis items
        const wasAlreadyInOrder = existing.items.some((prev) => prev.id_menu === menu.id_menu);
        if (!wasAlreadyInOrder && menu.status_tersedia !== 'Tersedia') {
          throw new DomainError(`Menu "${menu.nama_menu}" sedang Habis`, 400);
        }
        const subtotal = menu.harga * qty;
        totalBayar += subtotal;
        resolvedItems.push({
          id_menu: menu.id_menu,
          jumlah: qty,
          harga_satuan: menu.harga,
          subtotal,
        });
      }

      db.prepare(
        `UPDATE pesanan
         SET nama_pelanggan = ?, jenis_pesanan = ?, catatan = ?, total_bayar = ?,
             is_updated = 1, updated_at = datetime('now', 'localtime')
         WHERE id_pesanan = ?`
      ).run(namaPelanggan, jenisPesanan, catatan, totalBayar, orderId);

      db.prepare('DELETE FROM detail_pesanan WHERE id_pesanan = ?').run(orderId);
      const insertDetail = db.prepare(
        'INSERT INTO detail_pesanan (id_pesanan, id_menu, jumlah, harga_satuan, subtotal) VALUES (?, ?, ?, ?, ?)'
      );
      for (const line of resolvedItems) {
        insertDetail.run(orderId, line.id_menu, line.jumlah, line.harga_satuan, line.subtotal);
      }

      db.exec('COMMIT');
      return PesananRepository.findById(orderId)!;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },

  updateKitchenStatus(orderId: number, statusDapur: KitchenStatus): PesananDTO {
    const existing = PesananRepository.findById(orderId);
    if (!existing) throw new DomainError('Pesanan tidak ditemukan', 404);
    if (existing.status_pesanan !== 'Diproses') {
      throw new DomainError('Status dapur hanya dapat diperbarui untuk pesanan aktif', 409);
    }
    db.prepare(
      "UPDATE pesanan SET status_dapur = ?, is_updated = 0, updated_at = datetime('now', 'localtime') WHERE id_pesanan = ?"
    ).run(statusDapur, orderId);
    return PesananRepository.findById(orderId)!;
  },

  cancelOrder(orderId: number): PesananDTO {
    const existing = PesananRepository.findById(orderId);
    if (!existing) throw new DomainError('Pesanan tidak ditemukan', 404);
    if (existing.status_pesanan !== 'Diproses') {
      throw new DomainError('Pesanan yang sudah Lunas atau Batal tidak dapat dibatalkan', 409);
    }
    db.prepare(
      "UPDATE pesanan SET status_pesanan = 'Batal', updated_at = datetime('now', 'localtime') WHERE id_pesanan = ?"
    ).run(orderId);
    return PesananRepository.findById(orderId)!;
  },
};

export const KasirService = {
  processPayment(orderId: number, metodeBayar: PaymentMethod, uangDiterima: number): PesananDTO {
    const existing = PesananRepository.findById(orderId);
    if (!existing) throw new DomainError('Pesanan tidak ditemukan', 404);
    if (existing.status_pesanan !== 'Diproses') {
      throw new DomainError('Pesanan ini sudah diselesaikan atau dibatalkan', 409);
    }
    if (existing.items.length === 0 || existing.total_bayar <= 0) {
      throw new DomainError('Tidak dapat memproses pembayaran untuk pesanan kosong', 400);
    }

    const strategy = resolvePaymentStrategy(metodeBayar);
    const { uang_diterima, kembalian } = strategy.calculate(existing.total_bayar, Number(uangDiterima));

    db.prepare(
      `UPDATE pesanan
       SET metode_bayar = ?, uang_diterima = ?, kembalian = ?, status_pesanan = 'Lunas',
           updated_at = datetime('now', 'localtime')
       WHERE id_pesanan = ?`
    ).run(metodeBayar, uang_diterima, kembalian, orderId);

    return PesananRepository.findById(orderId)!;
  },
};

export const StokService = {
  createBahanBaku(input: {
    nama_bahan: string;
    satuan: string;
    stok_sisa: number;
    stok_minimum: number;
  }): BahanBakuDTO {
    const nama = (input.nama_bahan || '').trim();
    const satuan = (input.satuan || '').trim();
    const stokSisa = Number(input.stok_sisa);
    const stokMin = Number(input.stok_minimum);

    if (!nama || !satuan) {
      throw new DomainError('Nama bahan baku dan satuan wajib diisi', 400);
    }
    if (!Number.isFinite(stokSisa) || stokSisa < 0 || !Number.isFinite(stokMin) || stokMin < 0) {
      throw new DomainError('Stok awal dan stok minimum harus bernilai 0 atau lebih', 400);
    }

    const res = db
      .prepare('INSERT INTO bahan_baku (nama_bahan, satuan, stok_sisa, stok_minimum) VALUES (?, ?, ?, ?)')
      .run(nama, satuan, stokSisa, stokMin);
    return StokRepository.findBahanById(Number(res.lastInsertRowid))!;
  },

  updateBahanBaku(
    id: number,
    input: { nama_bahan: string; satuan: string; stok_minimum: number }
  ): BahanBakuDTO {
    const nama = (input.nama_bahan || '').trim();
    const satuan = (input.satuan || '').trim();
    const stokMin = Number(input.stok_minimum);

    if (!nama || !satuan) {
      throw new DomainError('Nama bahan baku dan satuan wajib diisi', 400);
    }
    if (!Number.isFinite(stokMin) || stokMin < 0) {
      throw new DomainError('Stok minimum harus bernilai 0 atau lebih', 400);
    }

    const res = db
      .prepare('UPDATE bahan_baku SET nama_bahan = ?, satuan = ?, stok_minimum = ? WHERE id_bahan = ?')
      .run(nama, satuan, stokMin, id);
    if (res.changes === 0) throw new DomainError('Bahan baku tidak ditemukan', 404);
    return StokRepository.findBahanById(id)!;
  },

  deleteBahanBaku(id: number): void {
    const used = db.prepare('SELECT COUNT(*) AS cnt FROM log_stok WHERE id_bahan = ?').get(id) as { cnt: number };
    if (used.cnt > 0) {
      throw new DomainError('Bahan baku memiliki riwayat mutasi stok dan tidak dapat dihapus', 409);
    }
    const res = db.prepare('DELETE FROM bahan_baku WHERE id_bahan = ?').run(id);
    if (res.changes === 0) throw new DomainError('Bahan baku tidak ditemukan', 404);
  },

  recordMutation(
    userId: number,
    input: {
      id_bahan: number;
      jenis_mutasi: StockMutationType;
      jumlah_perubahan: number;
      keterangan?: string;
    }
  ): { bahan: BahanBakuDTO; lowStockAlert: boolean } {
    const qty = Number(input.jumlah_perubahan);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new DomainError('Jumlah perubahan stok harus lebih dari 0', 400);
    }
    if (!['Masuk', 'Keluar'].includes(input.jenis_mutasi)) {
      throw new DomainError('Jenis mutasi stok harus Masuk atau Keluar', 400);
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const bahan = StokRepository.findBahanById(Number(input.id_bahan));
      if (!bahan) throw new DomainError('Bahan baku tidak ditemukan', 404);

      if (input.jenis_mutasi === 'Keluar' && qty > bahan.stok_sisa) {
        throw new DomainError('Jumlah pengeluaran melebihi sisa stok yang tersedia', 400);
      }

      const nextStock =
        input.jenis_mutasi === 'Masuk'
          ? Math.round((bahan.stok_sisa + qty) * 100) / 100
          : Math.round((bahan.stok_sisa - qty) * 100) / 100;

      db.prepare('UPDATE bahan_baku SET stok_sisa = ? WHERE id_bahan = ?').run(nextStock, bahan.id_bahan);
      db.prepare(
        'INSERT INTO log_stok (id_bahan, id_user, jenis_mutasi, jumlah_perubahan, keterangan) VALUES (?, ?, ?, ?, ?)'
      ).run(bahan.id_bahan, userId, input.jenis_mutasi, qty, (input.keterangan || '').trim());

      db.exec('COMMIT');
      const updated = StokRepository.findBahanById(bahan.id_bahan)!;
      return {
        bahan: updated,
        lowStockAlert: updated.stok_sisa <= updated.stok_minimum,
      };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },
};

export const LaporanService = {
  getSummary(startDate: string, endDate: string): LaporanSummaryDTO {
    const totals = db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status_pesanan = 'Lunas' THEN total_bayar ELSE 0 END), 0) AS total_omzet,
           SUM(CASE WHEN status_pesanan = 'Lunas' THEN 1 ELSE 0 END) AS jumlah_transaksi_lunas,
           SUM(CASE WHEN status_pesanan = 'Batal' THEN 1 ELSE 0 END) AS jumlah_transaksi_batal
         FROM pesanan
         WHERE date(tanggal_pesanan) BETWEEN date(?) AND date(?)`
      )
      .get(startDate, endDate) as {
      total_omzet: number;
      jumlah_transaksi_lunas: number;
      jumlah_transaksi_batal: number;
    };

    const perMetode = db
      .prepare(
        `SELECT COALESCE(metode_bayar, 'Lainnya') AS metode_bayar, COUNT(*) AS jumlah, COALESCE(SUM(total_bayar), 0) AS total
         FROM pesanan
         WHERE status_pesanan = 'Lunas' AND date(tanggal_pesanan) BETWEEN date(?) AND date(?)
         GROUP BY metode_bayar
         ORDER BY total DESC`
      )
      .all(startDate, endDate) as Array<{ metode_bayar: string; jumlah: number; total: number }>;

    const perJenis = db
      .prepare(
        `SELECT jenis_pesanan, COUNT(*) AS jumlah, COALESCE(SUM(total_bayar), 0) AS total
         FROM pesanan
         WHERE status_pesanan = 'Lunas' AND date(tanggal_pesanan) BETWEEN date(?) AND date(?)
         GROUP BY jenis_pesanan
         ORDER BY total DESC`
      )
      .all(startDate, endDate) as Array<{ jenis_pesanan: string; jumlah: number; total: number }>;

    const rekapMenu = db
      .prepare(
        `SELECT d.id_menu, m.nama_menu, SUM(d.jumlah) AS total_porsi, SUM(d.subtotal) AS total_pendapatan
         FROM detail_pesanan d
         JOIN pesanan p ON p.id_pesanan = d.id_pesanan
         JOIN menu m ON m.id_menu = d.id_menu
         WHERE p.status_pesanan = 'Lunas' AND date(p.tanggal_pesanan) BETWEEN date(?) AND date(?)
         GROUP BY d.id_menu, m.nama_menu
         ORDER BY total_porsi DESC, total_pendapatan DESC`
      )
      .all(startDate, endDate) as Array<{
      id_menu: number;
      nama_menu: string;
      total_porsi: number;
      total_pendapatan: number;
    }>;

    const ringkasanStok = db
      .prepare(
        `SELECT b.id_bahan, b.nama_bahan, b.satuan, b.stok_sisa, b.stok_minimum,
                COALESCE(SUM(CASE WHEN l.jenis_mutasi = 'Masuk' AND date(l.tanggal_log) BETWEEN date(?) AND date(?) THEN l.jumlah_perubahan ELSE 0 END), 0) AS total_masuk,
                COALESCE(SUM(CASE WHEN l.jenis_mutasi = 'Keluar' AND date(l.tanggal_log) BETWEEN date(?) AND date(?) THEN l.jumlah_perubahan ELSE 0 END), 0) AS total_keluar
         FROM bahan_baku b
         LEFT JOIN log_stok l ON l.id_bahan = b.id_bahan
         GROUP BY b.id_bahan
         ORDER BY b.nama_bahan ASC`
      )
      .all(startDate, endDate, startDate, endDate) as Array<{
      id_bahan: number;
      nama_bahan: string;
      satuan: string;
      stok_sisa: number;
      stok_minimum: number;
      total_masuk: number;
      total_keluar: number;
    }>;

    const harian = db
      .prepare(
        `SELECT date(tanggal_pesanan) AS tanggal, COUNT(*) AS jumlah_transaksi, COALESCE(SUM(total_bayar), 0) AS omzet
         FROM pesanan
         WHERE status_pesanan = 'Lunas' AND date(tanggal_pesanan) BETWEEN date(?) AND date(?)
         GROUP BY date(tanggal_pesanan)
         ORDER BY tanggal ASC`
      )
      .all(startDate, endDate) as Array<{ tanggal: string; jumlah_transaksi: number; omzet: number }>;

    const lunasCount = totals.jumlah_transaksi_lunas || 0;
    const totalOmzet = totals.total_omzet || 0;

    return {
      periode: startDate === endDate ? startDate : `${startDate} s.d. ${endDate}`,
      total_omzet: totalOmzet,
      jumlah_transaksi_lunas: lunasCount,
      jumlah_transaksi_batal: totals.jumlah_transaksi_batal || 0,
      rata_rata_transaksi: lunasCount > 0 ? Math.round(totalOmzet / lunasCount) : 0,
      per_metode: perMetode,
      per_jenis: perJenis,
      rekap_menu_terjual: rekapMenu,
      ringkasan_mutasi_stok: ringkasanStok,
      harian,
    };
  },
};
