/**
 * Security Rule Test Suite & Dirty Dozen Payload Verification Matrix
 * Reference specification: ./security_spec.md
 */

export interface DirtyDozenCase {
  id: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 'DD-01-unauth-read',
    targetPath: '/pesanan/ord_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: { auth: null },
  },
  {
    id: 'DD-02-unverified-email-spoof',
    targetPath: '/menu/menu_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { email: 'nursyamsialverazt@gmail.com', email_verified: false } },
  },
  {
    id: 'DD-03-self-assigned-pemilik',
    targetPath: '/users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', nama: 'Attacker', role: 'Pemilik', status_akun: 'Aktif' },
  },
  {
    id: 'DD-04-shadow-field-menu',
    targetPath: '/menu/menu_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { nama_menu: 'Bakso', harga: 13000, discountOverride: 999 },
  },
  {
    id: 'DD-05-karyawan-price-tamper',
    targetPath: '/menu/menu_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { role: 'Karyawan', harga: 1 },
  },
  {
    id: 'DD-06-pii-scraping',
    targetPath: '/users/other_uid/private/info',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: { authUid: 'karyawan_uid' },
  },
  {
    id: 'DD-07-id-poisoning',
    targetPath: `/pesanan/${'x'.repeat(200)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'x'.repeat(200) },
  },
  {
    id: 'DD-08-orphaned-stock-log',
    targetPath: '/log_stok/log_999',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { bahanId: 'non_existent_bahan', jenis_mutasi: 'Masuk', jumlah_perubahan: 5 },
  },
  {
    id: 'DD-09-log-tampering',
    targetPath: '/log_stok/log_1',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    payload: { role: 'Karyawan' },
  },
  {
    id: 'DD-10-terminal-order-reversal',
    targetPath: '/pesanan/ord_lunas',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { existingStatus: 'Lunas', nextStatus: 'Diproses', total_bayar: 0 },
  },
  {
    id: 'DD-11-underpaid-cash',
    targetPath: '/pesanan/ord_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status_pesanan: 'Lunas', metode_bayar: 'Tunai', total_bayar: 26000, uang_diterima: 10000 },
  },
  {
    id: 'DD-12-timestamp-forgery',
    targetPath: '/pesanan/ord_2',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { tanggal_pesanan: '2020-01-01T00:00:00Z' },
  },
];
