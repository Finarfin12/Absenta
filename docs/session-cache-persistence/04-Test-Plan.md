# 04 — Test Plan: Persistensi Sesi & Cache Profil Lokal (Absenta)

Seluruh pengujian di bawah ini dijalankan oleh **agen pelaksana (Sonnettia)** secara otomatis lewat Vitest (tanpa menyentuh database Supabase produksi dan tanpa membuat akun uji di Supabase).

## 1. Matriks Skenario Uji (`SC-01` s.d. `SC-08`)

| ID | Kriteria PRD | Skenario Uji | Ekspektasi Lulus |
| --- | --- | --- | --- |
| **SC-01** | AC-1.1, AC-3.3 | **Utilitas `sessionCache` (tulis, baca, TTL, korup):** simpan cache valid, baca ulang; uji cache berumur >30 hari; uji JSON rusak / field tidak lengkap. | Cache valid terbaca utuh; cache >30 hari atau korup mengembalikan `null` dan otomatis menghapus key dari `localStorage`. |
| **SC-02** | AC-1.2, AC-1.3 | **Cold start instan dari cache:** buka `App` di `#/` dengan `localStorage` berisi cache valid (`authId = 'u1'`) dan sesi Supabase aktif `u1`. | Render pertama langsung memiliki state `account` (tombol **Profil** muncul, tombol **Masuk** tidak muncul), hash otomatis berpindah ke `#/beranda`, lalu profil disegarkan di latar belakang tanpa mengosongkan layar. |
| **SC-03** | AC-1.3 | **Auto-redirect dari `#/masuk`:** buka `App` di `#/masuk` ketika sesi aktif terdeteksi. | Aplikasi otomatis mengarahkan hash dari `#/masuk` ke `#/beranda` (atau `pendingRoute` jika ada). |
| **SC-04** | AC-2.1 | **Token kedaluwarsa (>1 jam) berhasil di-refresh:** `loadProfile()` mengembalikan `null` pada panggilan pertama, `refreshSession()` sukses mengembalikan sesi, lalu `loadProfile()` panggilan kedua mengembalikan profil valid. | `refreshSession()` dipanggil 1×, `signOut()` **tidak** dipanggil, `account` tetap aktif dan cache diperbarui. |
| **SC-05** | AC-2.2 | **Akun benar-benar nonaktif / refresh gagal:** (a) `loadProfile()` tetap `null` setelah `refreshSession()` sukses; (b) `refreshSession()` gagal error. | `signOut({ scope: 'local' })` dipanggil, cache lokal dihapus (`localStorage.getItem('absenta.account-cache.v1') === null`), `account` menjadi `null`, pesan error tampil. |
| **SC-06** | AC-2.3, AC-2.4 | **Tahan error jaringan & pulih otomatis:** (a) dengan cache valid, `loadProfile()` melempar error jaringan saat verifikasi latar belakang → `account` tetap dipertahankan & `signOut()` tidak dipanggil; (b) tanpa cache, `loadProfile()` gagal pertama kali lalu sukses saat event `visibilitychange` (visible) → `account` pulih otomatis. | Kedua kasus lulus sesuai ekspektasi tanpa memaksa login ulang. |
| **SC-07** | AC-3.1, AC-3.2 | **Logout eksplisit & mismatch `authId`:** (a) jalankan `signOut` → cache lokal terhapus; (b) cache berisi `authId = 'u1'` tetapi `INITIAL_SESSION` mengembalikan `null` atau `u2` → cache lama langsung terhapus dan tidak dipakai. | Tidak ada sisa cache akun lama di `localStorage`. |
| **SC-08** | AC-3.4 | **Sinkronisasi preferensi ke cache:** saat `updatePreferences` dipanggil pada sesi aktif, nilai `notification_preferences` terbaru ikut tersimpan di `absenta.account-cache.v1`. | Membaca ulang `readAccountCache()` mengembalikan preferensi terbaru. |

## 2. Invarian
- **Zero false sign-out:** `signOut` tidak boleh pernah dipanggil saat `loadProfile` melempar exception jaringan atau sebelum `refreshSession()` dicoba minimal 1×.
- **Zero cross-account leak:** cache dengan `authId` berbeda dari `session.user.id` tidak boleh pernah dirender sebagai `account` aktif setelah `INITIAL_SESSION`.

## 3. Regresi & Build
- Jalankan `npm test` — seluruh file tes lama (12 file / 62 tes) + file tes baru harus 100% lulus.
- Jalankan `npm run build` (`tsc --noEmit && vite build`) — harus lulus tanpa error TypeScript maupun Vite.

## 4. Data Uji & Pembersihan
- Seluruh tes menggunakan mock lokal (`localStorage` jsdom/happy-dom & mock modul `supabase`/`account`) — **0 panggilan ke Supabase produksi** dan **0 data uji di database**.
- Setiap tes membersihkan `localStorage` di `beforeEach` / `afterEach`.
