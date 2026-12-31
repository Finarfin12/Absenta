# 02 — Arsitektur: Persistensi Sesi & Cache Profil Lokal (Absenta)

## 1. Ringkasan Perubahan File
| File | Status | Perubahan |
| --- | --- | --- |
| `src/lib/sessionCache.ts` | Baru | Utilitas baca/tulis/validasi/hapus cache profil lokal (`absenta.account-cache.v1`) dengan TTL 30 hari. |
| `src/lib/account.ts` | Ubah | Eksplisitkan `persistSession: true` dan `autoRefreshToken: true` pada `createClient`. |
| `src/app/App.tsx` | Ubah | Hidrasi awal `account` dari cache, pertahankan `account` saat `INITIAL_SESSION` cocok, `refreshSession()` sebelum `signOut()`, auto-redirect dari `#/masuk`, pemulihan penuh saat `account === null`, dan pembersihan cache saat logout / mismatch. |
| `src/lib/sessionCache.test.ts` | Baru | Unit test penuh untuk validasi cache, TTL 30 hari, JSON korup, pembaruan preferensi, dan penghapusan. |
| `src/app/App.session.test.tsx` | Baru | Unit/integration test perilaku sesi `App` (cold start instan dari cache, auto-redirect `#/masuk`, `refreshSession` sebelum `signOut`, tahan error jaringan, pemulihan saat koneksi kembali, dan pembersihan cache saat logout). |

## 2. Kontrak Data Cache (`src/lib/sessionCache.ts`)
- **Storage key:** `absenta.account-cache.v1`
- **TTL:** `ACCOUNT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000` (30 hari)
- **Struktur tersimpan:**
  ```ts
  export type CachedAccount = {
    authId: string
    profile: Profile
    device: string
    cachedAt: number
  }
  ```
- **API ekspor:**
  - `readAccountCache(now?: number): CachedAccount | null`
    - Membaca `localStorage.getItem(ACCOUNT_CACHE_KEY)` dalam `try/catch`.
    - Memvalidasi bentuk objek (`authId` string non-kosong, `device` string non-kosong, `cachedAt` angka finite, `profile.id`, `profile.full_name`, `profile.employee_code`, `profile.role` valid).
    - Jika kedaluwarsa (`now - cachedAt > ACCOUNT_CACHE_TTL_MS` atau `cachedAt > now + 60_000`) atau korup: memanggil `clearAccountCache()` dan mengembalikan `null`.
  - `writeAccountCache(entry: Omit<CachedAccount, 'cachedAt'>, now?: number): void`
    - Menyimpan `{ ...entry, cachedAt: now ?? Date.now() }` dalam `try/catch` (aman terhadap quota/private mode).
  - `clearAccountCache(): void`
    - Menghapus `ACCOUNT_CACHE_KEY` dalam `try/catch`.

## 3. Alur Hidup Sesi di `src/app/App.tsx`

### 3.1 Inisialisasi Awal (Cold Start)
1. Saat `App` pertama kali dirender, panggil `readAccountCache()` sekali secara sinkron (`useState` initializer):
   - Simpan `cached` ke ref `cachedRef` dan inisialisasi `account` dengan `cached ? { profile: cached.profile, device: cached.device } : null`.
   - Inisialisasi `checking` dengan `!!supabase && !cached` (kalau cache ada, UI tidak diblokir oleh spinner `Memuat profil…`).
2. Efek redirect:
   ```ts
   useEffect(() => {
     if (account && (page === 'home' || page === 'login')) {
       window.location.hash = pendingRoute.current ?? '#/beranda'
       pendingRoute.current = null
     }
   }, [account, page])
   ```
   - Dengan ini, pengguna yang membuka ulang aplikasi langsung mendarat di `#/beranda` tanpa sempat melihat tombol **Masuk**, dan jika sempat berada di `#/masuk`, otomatis dialihkan ke `#/beranda`.

### 3.2 Listener `onAuthStateChange`
- Simpan `authIdRef` dan `accountRef` (sinkron dengan state `account`) agar `validate()` dan listener selalu mengetahui kondisi terkini tanpa closure basi.
- Saat `onAuthStateChange(event, session)` dipanggil:
  - `const next = session?.user.id ?? null`
  - Jika `next === null`:
    - `generation++`, `running = false`, `authId = null`
    - `clearAccountCache()`
    - `setAccount(null)`, `setChecking(false)`
    - Hentikan timer `initialCheck`.
  - Jika `next !== null` dan (`event === 'INITIAL_SESSION'` atau `authId !== next`):
    - `generation++`, `running = false`, `authId = next`
    - Cek apakah `cachedRef.current?.authId === next`:
      - **Cocok:** pertahankan `account` dari cache (JANGAN `setAccount(null)`), set `setChecking(false)`, lalu jalankan `validate({ background: true })` di latar belakang untuk menyegarkan profil & memastikan `device` tetap valid.
      - **Tidak cocok:** panggil `clearAccountCache()`, `cachedRef.current = null`, `setAccount(null)`, `setChecking(true)`, lalu jalankan `validate({ background: false })`.

### 3.3 Fungsi `validate({ background })`
1. Muat profil: `let profile = await loadProfile(authId)`
2. **Penanganan `profile === null` (kasus *access token* kedaluwarsa >1 jam vs akun nonaktif):**
   - Panggil `const refreshed = await client.auth.refreshSession()`
   - Jika `!refreshed.error && refreshed.data.session?.user.id`:
     - Perbarui `authId = refreshed.data.session.user.id`
     - Coba ulang `profile = await loadProfile(authId)` sekali lagi.
   - Jika setelah percobaan refresh `profile` masih `null`:
     - `clearAccountCache()`, `cachedRef.current = null`
     - `setAccountError('Sesi telah berakhir atau akun Anda nonaktif. Silakan masuk kembali.')`
     - `setAccount(null)`
     - `await client.auth.signOut({ scope: 'local' })`
     - `return`
3. **Jika `profile` ditemukan:**
   - Jika sudah memiliki `accountRef.current?.device` (dari cache atau sesi berjalan) dan `background === true`:
     - Perbarui `profile` pada state `account`, perbarui cache via `writeAccountCache({ authId, profile, device: accountRef.current.device })`, dan panggil `registerDevice()` secara best-effort (tanpa menggagalkan sesi jika hanya gagal menyegarkan `last_active_at`). Jika `registerDevice()` mengembalikan ID baru, perbarui state & cache.
   - Jika belum memiliki `accountRef.current`:
     - Panggil `const device = await registerDevice()`
     - Set `setAccount({ profile, device })`, `setAccountError('')`, dan simpan ke cache via `writeAccountCache({ authId, profile, device })`.
4. **Penanganan error jaringan (`catch`):**
   - Jika sudah punya `accountRef.current` (termasuk dari cache): **jangan** hapus `account` dan **jangan** panggil `signOut()`; biarkan pengguna tetap memakai aplikasi dan tunggu pengecekan ulang berikutnya.
   - Jika belum punya `accountRef.current`: set `accountError((error as Error).message)`.
5. **Pengecekan ulang otomatis (`visibilitychange` & interval 30 detik):**
   - Jika `accountRef.current` ada → jalankan `validate({ background: true })`.
   - Jika `accountRef.current` masih `null` (mis. gagal jaringan saat baru buka) → jalankan `validate({ background: false })` agar sesi otomatis pulih begitu jaringan kembali!

### 3.4 Pembaruan Preferensi & Logout Eksplisit
- `updatePreferences(next)`: selain memperbarui state `account`, ikut memanggil `writeAccountCache` bila `authIdRef.current` dan `account` tersedia.
- `signOut()`: setelah `fn_revoke_device` dan `client.auth.signOut({ scope: 'local' })` sukses, panggil `clearAccountCache()`, kosongkan `cachedRef.current`, set `account(null)`, lalu arahkan ke `#/`.

## 4. Kasus Khusus & Keamanan
- **Multi-akun di satu perangkat:** karena `cached.authId` selalu dicocokkan dengan `session.user.id` saat `INITIAL_SESSION`, cache milik akun A tidak akan pernah dipakai oleh akun B.
- **Perangkat dikeluarkan dari perangkat lain / akun dinonaktifkan oleh HR:** verifikasi latar belakang saat membuka aplikasi tetap berjalan; jika akun dinonaktifkan (`loadProfile` tetap `null` setelah `refreshSession`), aplikasi otomatis memutus sesi dan membersihkan cache dalam ~1 detik.
- **WebView Android & Windows:** `localStorage` persisten pada origin Tauri (`https://tauri.localhost` di Android & `http://tauri.localhost` di Windows); semua akses `localStorage` dibungkus `try/catch`.
- **Tidak ada perubahan MCP/API:** seluruh endpoint Supabase, Edge Functions, dan tool MCP tetap sama.
