# Design system Absenta

Acuan visual Desain 1 Terpusat memakai panel tunggal untuk cek saldo, header yang konsisten, dan margin 20 px pada ponsel. Pengaturan memakai panel berkelompok yang berubah menjadi satu kolom pada layar sempit.

| Token | Terang | Gelap |
|---|---|---|
| Latar `--canvas` | `#F6F8FC` | `#0B1120` |
| Kartu `--surface` | `#FFFFFF` | `#111827` |
| Teks `--ink` | `#172033` | `#F1F5F9` |
| Aksen `--accent` | `#4338CA` | `#6366F1` |
| Teks aksen `--accent-ink` | `#4338CA` | `#B9B7FF` |
| Tombol utama `--action` | `#4338CA` | `#5347E1` |
| Border kartu `--border` | `#E2E8F0` | `#1F2937` |

Inter Variable dimuat dari aset lokal. Satuan dasar jarak 8 px, radius kartu 12 px, dan target kontrol utama 48 px. Gunakan token aksi untuk bidang tombol yang menampung teks putih, serta token teks aksen pada tautan dan status pilihan. Tema tersimpan di perangkat dan `Ikuti sistem` merespons perubahan preferensi OS.

## Komponen

| Komponen | Kegunaan dan props | Contoh |
|---|---|---|
| `Button` | Aksi dengan dukungan atribut tombol HTML. Varian `primary`, `secondary`, dan `icon`. Beri nama aksesibel pada tombol ikon. | `<Button variant="secondary">Ubah email</Button>` |
| `Card` | Permukaan untuk satu kelompok konten. Gunakan `aria-labelledby` untuk menamai section. | `<Card aria-labelledby="appearance">…</Card>` |
| `InputField` | Label, input HTML, ikon, tanda bintang untuk `required`, dan pesan `error` yang dikaitkan lewat ARIA. | `<InputField label="Nama lengkap" required error={error} />` |
| `Modal` | Dialog native dengan `title`, `onClose`, dan `children`. Escape menutup dialog dan fokus kembali ke pemicu. | `<Modal title="Masuk" onClose={close}>…</Modal>` |
| `Badge` | Status singkat dengan varian `accent`, `success`, dan `warning`. | `<Badge tone="success">Saat ini</Badge>` |
| `Toast` | Umpan balik singkat untuk perubahan lokal. Prop `message` diumumkan sebagai status. `onDismiss` menutup pemberitahuan. | `<Toast message="Preferensi disimpan." onDismiss={close} />` |
| `ThemeToggle` | Grup radio dengan nilai `light`, `dark`, atau `system`. Prop `onChange` menerima nilai pilihan. | `<ThemeToggle value={theme} onChange={setTheme} />` |

