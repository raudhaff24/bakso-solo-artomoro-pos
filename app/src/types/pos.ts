export type UserRole = 'Pemilik' | 'Karyawan';
export type AccountStatus = 'Aktif' | 'Nonaktif';
export type MenuAvailability = 'Tersedia' | 'Habis';
export type OrderType = 'Dine-In' | 'Take-Away' | 'Acara';
export type PaymentMethod = 'Tunai' | 'QRIS' | 'Transfer';
export type OrderStatus = 'Diproses' | 'Lunas' | 'Batal';
export type KitchenStatus = 'Menunggu' | 'Disajikan';
export type StockMutationType = 'Masuk' | 'Keluar';

export interface UserDTO {
  id_user: number;
  uid?: string;
  email?: string;
  accessId?: string;
  nama: string;
  username: string;
  role: UserRole;
  status_akun: AccountStatus;
  created_at: string;
}

export interface StaffAccessDTO {
  accessId: string;
  email: string;
  nama: string;
  role: UserRole;
  status_akun: AccountStatus;
  created_at: string;
  registeredUid?: string;
}

export interface KategoriMenuDTO {
  docId?: string;
  id_kategori: number;
  nama_kategori: string;
  jumlah_menu?: number;
}

export interface MenuDTO {
  docId?: string;
  kategoriId?: string;
  id_menu: number;
  id_kategori: number;
  nama_kategori?: string;
  nama_menu: string;
  harga: number;
  status_tersedia: MenuAvailability;
}

export interface DetailPesananDTO {
  id_detail: number;
  id_pesanan: number;
  id_menu: number;
  nama_menu: string;
  jumlah: number;
  harga_satuan: number;
  subtotal: number;
}

export interface PesananDTO {
  docId?: string;
  uid?: string;
  id_pesanan: number;
  id_user: number;
  nama_pencatat?: string;
  tanggal_pesanan: string;
  updated_at: string;
  nama_pelanggan: string;
  jenis_pesanan: OrderType;
  catatan: string;
  total_bayar: number;
  uang_diterima: number;
  kembalian: number;
  metode_bayar: PaymentMethod | null;
  status_pesanan: OrderStatus;
  status_dapur: KitchenStatus;
  is_updated: number;
  items: DetailPesananDTO[];
}

export interface BahanBakuDTO {
  docId?: string;
  id_bahan: number;
  nama_bahan: string;
  satuan: string;
  stok_sisa: number;
  stok_minimum: number;
}

export interface LogStokDTO {
  docId?: string;
  bahanId?: string;
  uid?: string;
  id_log: number;
  id_bahan: number;
  nama_bahan?: string;
  satuan?: string;
  id_user: number;
  nama_pencatat?: string;
  tanggal_log: string;
  jenis_mutasi: StockMutationType;
  jumlah_perubahan: number;
  keterangan: string;
}

export interface LaporanSummaryDTO {
  periode: string;
  total_omzet: number;
  jumlah_transaksi_lunas: number;
  jumlah_transaksi_batal: number;
  rata_rata_transaksi: number;
  per_metode: Array<{
    metode_bayar: string;
    jumlah: number;
    total: number;
  }>;
  per_jenis: Array<{
    jenis_pesanan: string;
    jumlah: number;
    total: number;
  }>;
  rekap_menu_terjual: Array<{
    id_menu: number;
    nama_menu: string;
    total_porsi: number;
    total_pendapatan: number;
  }>;
  ringkasan_mutasi_stok: Array<{
    id_bahan: number;
    nama_bahan: string;
    satuan: string;
    stok_sisa: number;
    stok_minimum: number;
    total_masuk: number;
    total_keluar: number;
  }>;
  harian: Array<{
    tanggal: string;
    jumlah_transaksi: number;
    omzet: number;
  }>;
}
