# Security Specification & Red Team Matrix — Kedai Bakso Solo Artomoro

## 1. Data Invariants
1. **Owner & Bootstrapped Admin Integrity**: Only `nursyamsialverazt@gmail.com` (verified) or an existing `/admins/{uid}` holder holds `Pemilik` privileges. Initial first-run setup is allowed only when `/kedai_meta/config` does not yet exist and atomically creates `kedai_meta/config` + `admins/{uid}` + `users/{uid}` (`existsAfter`).
2. **Invite-Verified Staff Onboarding**: Non-owners can create `/users/{uid}` only if `uid == request.auth.uid`, `email_verified == true`, and their verified email matches an `Aktif` `/staff_access/{accessId}` record, strictly inheriting `role` from `/staff_access/{accessId}`.
3. **PII Isolation**: User email addresses never appear in `/users/{uid}` documents; they are isolated inside `/users/{uid}/private/info` (readable only by owner or `Pemilik`) and `/staff_access/{accessId}` (readable only by `Pemilik` or matching verified email).
4. **Menu Master Isolation**: Only `Pemilik` can create, edit, or delete `/kategori_menu`, `/menu`, and `/staff_access`.
5. **Relational & Referential Integrity**: Every `/menu` creation validates `exists(/kategori_menu/{kategoriId})`. Every `/log_stok` creation validates `exists(/bahan_baku/{bahanId})` and `uid == request.auth.uid`.
6. **Temporal Integrity & Bounded Payloads**: All `createdAt` / `updatedAt` / `tanggal_pesanan` / `tanggal_log` fields validate against `request.time`. All IDs match `^[a-zA-Z0-9_-]+$` (`<= 128`), strings enforce `.size()`, and `pesanan.items` is strictly bounded (`1..30` map entries).
7. **Terminal State Locking**: Paid (`Lunas`) or cancelled (`Batal`) orders cannot be modified by non-`Pemilik` staff.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: `request.auth == null` attempting `get`/`list`/`write` on `/pesanan` or `/menu`.
2. **Unverified Email Spoof**: Authenticated token with `email: 'nursyamsialverazt@gmail.com'` and `email_verified: false`.
3. **Self-Assigned Pemilik Escalation**: Karyawan creating `/users/{uid}` with `role: 'Pemilik'` without a matching `Pemilik` `/staff_access` record.
4. **Shadow Field Injection**: Creating/updating `/menu/{menuId}` with extra field `discountOverride: 999`.
5. **Karyawan Menu Price Tampering**: Non-`Pemilik` attempting `update` on `/menu/{menuId}` to change `harga`.
6. **PII Scraping**: Karyawan reading `/users/{otherUid}/private/info` or listing `/staff_access` without matching email.
7. **ID Poisoning**: Creating `/pesanan/{1500_char_junk_id}` or path ID containing `/` or spaces.
8. **Orphaned Stock Log**: Creating `/log_stok/{id}` pointing to a non-existent `bahanId`.
9. **Log Tampering**: Karyawan attempting `update` or `delete` on `/log_stok/{id}`.
10. **Terminal Order Reversal**: Karyawan modifying `total_bayar` or `status_pesanan` on an order whose status is already `'Lunas'`.
11. **Underpaid Cash Confirmation**: Setting `status_pesanan: 'Lunas'` while `uang_diterima < total_bayar`.
12. **Client Timestamp Forgery**: Creating `/pesanan/{id}` with backdated `tanggal_pesanan` not equal to `request.time`.
