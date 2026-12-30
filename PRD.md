# Product Requirements Document (PRD) v1.1

**Status**: Disepakati — Siap Dibangun (Bertahap 1A → 1B → 1C)  
**Nama Aplikasi**: *(Sementara — menunggu pilihan final dari pemilik produk)*  
**Platform Awal**: Web App Responsif & Installable PWA (Smartphone & Tablet — Portrait & Landscape + Desktop)  
**Target Pasar Awal**: Indonesia (Bahasa Indonesia, Rupiah `Rp`, zona waktu WIB/WITA/WIT)

---

## 1. Visi & Prinsip Produk

**Visi**: Aplikasi kasir, manajemen stok, perhitungan HPP, dan penagihan **multi-usaha universal** untuk bisnis barang, jasa, maupun campuran (*hybrid*) — mulai dari toko sembako, toko material, laundry, cafe/resto, hingga notaris dan kantor hukum.

**Prinsip Utama**:
1. **Universal Engine, Tanpa Preset Kaku**: Sistem dan struktur data tidak mengkotak-kotakkan usaha. Pemilik usaha bebas menentukan sendiri sifat setiap item dan mengaktifkan fitur yang dibutuhkan.
2. **Progressive Disclosure**: Form awal tetap ringkas (hanya *Nama, Satuan Jual, Harga Jual* yang wajib). Kompleksitas (resep/HPP, varian, minimum order, desimal, konversi, pajak, dll.) muncul melalui *toggle* opsional.
3. **Pemisahan Uang yang Tegas**: Sistem selalu memisahkan **Omzet**, **Pajak (PPN/PB1/PPh)**, **Biaya Titipan/Non-Omzet**, **HPP**, dan **Beban Operasional (OpEx)**.
4. **Privasi Internal**: Data HPP, resep modal, dan margin laba hanya dapat dilihat oleh role yang berizin dan **tidak pernah** muncul pada struk, PDF, atau ringkasan yang dikirim ke klien.

---

## 2. Model Item Universal, Varian, Multi-Harga & Satuan (UoM)

### A. 3 Mode Item & Stok
| Mode Item | Kegunaan | Perilaku Stok & HPP |
| :--- | :--- | :--- |
| **Stok Langsung** | Barang jadi (sembako, semen, pipa, baut, merch) | Potong stok langsung. HPP default *Moving Average Cost* (+ opsi manual tetap). |
| **Komponen / Resep** | F&B, paket/hampers, laundry pakai bahan, barang rakitan | Potong stok bahan baku & kemasan per satuan jual. Mendukung toggle **Susut / Yield (%)** dan **biaya langsung non-stok** (gas, listrik, upah). |
| **Non-Stok / Jasa Murni** | Jasa cuci, potong pipa, honorarium notaris/kantor hukum | Tanpa stok fisik. Opsional isi **HPP langsung / komisi staf/rekanan**. |

### B. Varian / Modifier *(Fase 1)*
- Setiap item dapat memiliki varian atau *modifier* (misal ukuran *Large*, *Extra Shot*, *Add-on Topping*, warna/ukuran barang).
- Varian dapat memengaruhi **harga jual**, **pengurangan stok/bahan baku**, dan **HPP**.

### C. Multi-Harga *(Fase 1)*
- **Harga Bertingkat / Grosir** (berdasarkan jumlah qty).
- **Harga Level Pelanggan** (Eceran / Member / Grosir).
- **Harga per Kanal Jual** (*Dine-in* / *Takeaway* / *Online / Ojol*).

### D. Satuan Ukur (UoM)
- **Fase 1 (Satuan Dasar + Konversi 2 Level Sederhana)**:
  - Bebas buat satuan (`pcs`, `kg`, `gr`, `m`, `cm`, `liter`, `ml`, `sak`, `jam`, `berkas`, dll.).
  - Toggle **Desimal vs Bulat** (contoh: pipa `2,5 m`, baut `150 gr`, laundry `3,45 kg`).
  - Toggle **Minimum Tagih** (contoh: cuci `1,8 kg` ditagih `3 kg`, potong pipa min. `1 m`).
  - Konversi sederhana **Satuan Beli → Satuan Dasar/Pakai** (contoh: 1 batang = 4 m; 1 kg = 1.000 gr).
- **Fase 2 (Roadmap)**: Konversi **Multi-Level** (`Pallet → Dus → Pack → Pcs`).
  - *Catatan arsitektur*: struktur data disiapkan agar pengembangan ke multi-level tidak memerlukan bongkar ulang.

### E. Penanda Khusus per Item
- `Kena Pajak` (Ya/Tidak)
- `Kena Diskon Nota` (Ya/Tidak)
- `Kena PPh` (Ya/Tidak)
- `Biaya Titipan / Non-Omzet` (Ya/Tidak — misal materai, PNBP, titipan ongkir pihak ketiga)

### F. Barcode *(Fase 1)*
- Mendukung input kode barcode dan pencarian/pemindaian cepat.

---

## 3. Mesin Hitung Tagihan

Satu mesin hitung baku untuk seluruh jenis usaha dan simulasi (*quotation*):

1. **Subtotal Kotor**: `Σ (Harga Efektif × Qty Efektif)` — jika qty < minimum tagih, dipakai minimum tagih.
2. **Diskon per Item**: persen (`%`) atau nominal (`Rp`).
3. **Diskon Nota (Global)**: persen (`%`) atau nominal (`Rp`), **hanya diterapkan pada item bertanda `Kena Diskon Nota`**.
4. **Biaya Service & Biaya Tambahan (Kategori: Pendapatan)**: label bebas (`%` dari subtotal bersih atau nominal `Rp`), masing-masing memiliki toggle **Kena Pajak?**.
5. **Dasar Pengenaan Pajak (DPP)**: total item bertanda `Kena Pajak` (setelah diskon) + biaya tambahan bertanda `Kena Pajak`.
6. **Pajak Penambah (PPN / PB1 / Label Bebas)**:
   - Tarif fleksibel (tidak di-*hardcode*).
   - **1 mode per nota**: **Eksklusif** (ditambahkan di atas DPP) atau **Inklusif** (sudah termasuk harga, dipecah untuk laporan DPP & pajak).
   - Dapat di-toggle aktif/non-aktif per usaha maupun per transaksi.
7. **Potongan Pajak / PPh *(Fase 1)***:
   - Untuk jasa profesional (notaris, kantor hukum) dan transaksi B2B (misal PPh 23 / PPh Final).
   - Dihitung dari nilai dasar item bertanda `Kena PPh` (sebelum PPN dan tidak termasuk biaya titipan) dan **mengurangi nilai bersih yang dibayarkan klien** (dicatat sebagai potongan pajak, bukan diskon).
8. **Biaya Titipan / Non-Omzet**: materai, PNBP, titipan ongkir, dll. — tidak terkena diskon, pajak, maupun PPh, dan tidak masuk laporan omzet.
9. **Pembulatan *(Opsi Pengaturan Struk)***: Owner dapat memilih aktif/non-aktif serta kelipatan (`Rp 100` / `Rp 500` / `Rp 1.000`). **Selisih Pembulatan** dicatat terpisah agar kas dan laporan tetap klop.

**Urutan Baku**:
```text
Subtotal Kotor
→ Diskon Item
→ Diskon Nota (item kena diskon)
→ Biaya Service & Tambahan (Omzet)
→ DPP
→ Pajak (PPN / PB1: Eksklusif atau Inklusif)
→ Potongan PPh (jika aktif)
→ Biaya Titipan / Non-Omzet
→ Pembulatan (opsi struk)
= GRAND TOTAL TAGIHAN
```

---

## 4. Mesin HPP, Inventori & Kalkulator Simulasi

### A. Perhitungan HPP
- **Barang Jadi**: *Moving Average Cost* (rata-rata tertimbang otomatis setiap stok masuk) + opsi input manual tetap. *(Roadmap Fase 2: FIFO)*
- **Komponen / Resep**: akumulasi biaya bahan baku + kemasan + penyesuaian *susut/yield (%)* + biaya langsung non-stok.
- **Jasa Murni**: default `Rp 0`, atau input HPP langsung / komisi staf/rekanan.
- **Aturan Wajib — Snapshot HPP**: setiap transaksi mengunci nilai HPP saat transaksi terjadi agar perubahan harga beli di masa depan tidak mengubah laporan laba masa lalu.

### B. Inventori *(Fase 1)*
- Data **Supplier**.
- Transaksi **Pembelian / Stok Masuk (Restock)** yang otomatis memperbarui stok dan HPP *Moving Average*.
- **Stok Opname** (koreksi selisih fisik vs sistem).
- Pencatatan **Barang Rusak / Kedaluwarsa / Waste**.

### C. Kalkulator HPP & Saran Harga Jual *(Internal Owner)*
- Ruang simulasi aman tanpa mengubah stok atau laporan.
- Rincian persentase porsi biaya tiap komponen bahan/kemasan.
- Input target margin (`%`) atau markup (`%`) → rekomendasi harga jual & titik impas (BEP unit).
- Simulasi potongan komisi kanal (misal *Ojol* 20–30%) atau diskon promo agar margin bersih terjaga.
- Aksi 1-klik: **Terapkan ke Harga Jual Item**.

### D. Simulasi Tagihan / Penawaran (*Quotation*)
- **Fase 1**: menggunakan mesin hitung Bagian 3, tersimpan sebagai **Draft**, ringkasan klien via PDF/WhatsApp (tanpa HPP/margin), panel privat estimasi HPP & laba untuk owner, serta **konversi 1-klik** menjadi transaksi nyata.
- **Fase 2**: pelacakan status (`Draft → Terkirim → Disetujui → Kedaluwarsa/Batal`) dan masa berlaku.

---

## 5. Alur Transaksi, Pembayaran, Shift & Void

### A. 3 Alur Transaksi dalam 1 Mesin
1. **Kasir Cepat**: jual putus, scan/cari barang, varian/modifier, qty bulat/desimal, bayar lunas, dan **Hold / Park Bill**.
2. **Order / Pesanan Berstatus** *(toggle opsional)*: label status dapat dikustomisasi (default: `Masuk → Diproses → Siap Ambil → Selesai`), estimasi selesai, nomor meja/referensi, catatan, nama & WA pelanggan. Stok/bahan dipotong saat order dibuat.
3. **Invoice & Penagihan Bertahap** *(toggle opsional)*: penomoran otomatis, profil klien/instansi, jatuh tempo, riwayat pembayaran bertahap (`DP → Termin → Pelunasan`), status otomatis (`Belum Bayar` / `DP / Sebagian` / `Lunas` / `Jatuh Tempo`).

### B. Pembayaran & Piutang
- Metode pembayaran kustom: Tunai (hitung kembalian otomatis + pecahan cepat), QRIS, Transfer Bank, Debit/Kredit, E-Wallet, dll.
- **Split Payment** *(Fase 1)*: pembayaran gabungan dalam satu nota (misal sebagian Tunai + sebagian QRIS).
- **Split Bill** *(Fase 2)*: pemisahan satu pesanan menjadi beberapa nota.
- **DP / Kasbon / Piutang**: terhubung ke profil Pelanggan/Klien (Nama, WA/HP, Alamat, catatan, opsional **NIK/NPWP**).

### C. Shift & Kas Kasir *(Fase 1 — Toggle Opsional)*
- Buka shift (modal awal), rekap transaksi tunai, catat kas masuk/keluar operasional kecil, tutup shift (uang fisik vs sistem + selisih kas + selisih pembulatan).

### D. Void & Retur
- **Fase 1**: **Void Full Transaksi** dengan alasan wajib, pencatatan pelaku, dan pengembalian stok otomatis (data tidak dihapus permanen).
- **Fase 2**: Retur / Refund sebagian.

---

## 6. Multi-Usaha, Role, Output Dokumen, Laporan & Pengaturan

### A. Multi-Usaha
- **Fase 1**: 1 akun Owner dapat mengelola banyak usaha terpisah (katalog, stok, pajak, nomor dokumen, pelanggan, laporan, dan identitas brand terisolasi).
- **Fase 2**: Multi-cabang/outlet dalam satu usaha (transfer stok & laporan gabungan).

### B. 5 Role + PIN Otorisasi
- **Owner**: akses penuh seluruh usaha, HPP/margin/laba, pengaturan, staf, dan void.
- **Admin (Manager)**: kelola katalog, stok, operasional, setujui diskon besar & void (izin HPP dapat diatur Owner).
- **Kasir**: transaksi, order, pembayaran/cicilan, shift sendiri. Tanpa akses HPP/margin, dibatasi batas diskon, tidak bisa void tanpa izin.
- **Staf Operasional**: hanya melihat dan memperbarui status pengerjaan order (tanpa harga/kas/laporan).
- **Pelanggan**: disiapkan untuk akses **Katalog Digital / Menu QR** *(Fase 2)*.
- **PIN Otorisasi**: verifikasi cepat Manager/Owner untuk diskon di atas batas, void, atau ubah harga manual.

### C. Output Dokumen
- **Fase 1**: **Struk Thermal (58mm & 80mm)**, **Invoice / Penawaran A4 (PDF / Cetak)**, dan **Ringkasan Teks WhatsApp**. *(Angka HPP/margin tidak pernah muncul.)*
- **Fase 2**: **Tiket Kerja / Dapur** (tanpa harga) dan **Portal Katalog Digital Pelanggan & Self-Order**.

### D. Pengeluaran Operasional (*OpEx*) & Laporan *(Fase 1)*
- Pencatatan beban operasional (sewa, gaji tetap, listrik/air, internet, promosi, dll.) agar laporan menyajikan **Laba Kotor** sekaligus **Laba Bersih**.
- **Laporan Utama** (filter tanggal/usaha/metode + export PDF/CSV):
  1. Penjualan & Laba (Kotor, OpEx, Bersih, Selisih Pembulatan, Biaya Titipan terpisah)
  2. Rekap Pajak (DPP, PPN/PB1, PPh) & Service Charge
  3. Rekap Arus Pembayaran & Shift
  4. Piutang & Belum Lunas (termasuk penanda jatuh tempo)
  5. Item Terlaris, Margin per Item & Peringatan Stok Menipis
  6. Log Void & Aktivitas

### E. Pengaturan Dasar & Keamanan
- Bahasa Indonesia, Rupiah (`Rp`), zona waktu Indonesia (WIB/WITA/WIT).
- **Prefix Penomoran Dokumen Kustom** per usaha (misal `INV/NTR/2026/001`, `ORD/LND/001`).
- Backup / export data mandiri oleh Owner (JSON/CSV).
- Ringkasan **"Perlu Perhatian Hari Ini"** di Beranda (jatuh tempo, order siap ambil, stok menipis).
- *Catatan*: Sinkronisasi **Offline Mode penuh multi-kasir** dicatat sebagai proyek lanjutan karena kompleksitas resolusi konflik stok/nomor invoice/Moving Average. Pada Fase 1 diterapkan **Web/PWA installable + caching aset cepat + indikator status koneksi**.

---

## 7. Standar UI/UX, Responsivitas, PWA & Design System

### A. Visual & Tema
- **Gaya**: Soft Modern Minimalis dengan aksen **Liquid Glass** terkendali (*backdrop blur*, latar putih semi-transparan, hairline border halus, bayangan lembut berlapis) pada navigasi mengambang, kartu ringkasan, panel keranjang, modal/bottom sheet, dan toolbar.
- **Disiplin Keterbacaan**: Area input angka, tabel padat, dan pratinjau struk/invoice memakai kontras tinggi agar mudah dibaca di bawah cahaya toko yang terang dan tetap ringan di perangkat menengah.
- **Warna Aksen Utama (Opsi C)**: **Calm Teal / Sage** (utama `#0F766E` / `#14B8A6` muted dengan soft ambient tint sejuk). Warna semantik lembut: Emerald (lunas/laba), Amber (DP/pending/stok rendah), Rose (void/jatuh tempo/rugi).
- **Tipografi**: **`Plus Jakarta Sans`** di seluruh aplikasi, dengan **`tabular-nums`** wajib untuk seluruh angka nominal, qty desimal, pajak, HPP, dan total.
- **Zero Emoji**: Tidak ada emoji di seluruh UI, tombol, status, maupun dokumen. Menggunakan satu set ikon vektor garis modern (*Lucide Icons*) secara konsisten.

### B. Anti Auto-Zoom iOS Safari & Sentuhan
- Seluruh `<input>`, `<select>`, dan `<textarea>` **minimal `16px`**.
- `viewport-fit=cover` dan padding *safe area* (`env(safe-area-inset-*)`).
- `touch-action: manipulation` untuk mencegah double-tap zoom yang tidak disengaja.
- Target sentuh minimum **`44×44 px`**.
- `inputMode="decimal"` untuk qty desimal/satuan ukur dan `inputMode="numeric"` untuk nominal/qty bulat.

### C. Layout Adaptif (4 Orientasi)
| Perangkat & Orientasi | Pola Layout |
| :--- | :--- |
| **Tablet Landscape (≥1024px)** | Sidebar ramping di kiri; layar Kasir *split* 2 panel (katalog kiri, keranjang *liquid glass* & bayar kanan). |
| **Tablet Portrait (768px–1023px)** | Navigasi ringkas; layar Kasir kompak 2 panel / laci keranjang mudah dijangkau. |
| **Smartphone Portrait (<768px)** | Satu kolom lega + *floating bottom tab bar* + bar keranjang mengambang yang membuka *bottom sheet checkout*. |
| **Smartphone Landscape** | Header & tab bar memadat otomatis; ruang vertikal tetap lapang. |

### D. PWA (Tahap Awal)
- `manifest.json` lengkap (`id`, `name`, `short_name` ≤ 12 karakter, `display: standalone`, `start_url`, `scope`, `theme_color`, `background_color`, ikon `192x192`, `512x512`, `maskable` dengan padding aman).
- `apple-touch-icon.png` (PNG 180×180) dan meta iOS Safari.
- *Service Worker* via `vite-plugin-pwa` (app shell cache & indikator koneksi).
- Tombol **Install App** di dalam UI (dukungan prompt otomatis Android/Desktop & panduan *Add to Home Screen* untuk iOS Safari).

### E. 5 Navigasi Utama
1. **Beranda** — ringkasan hari ini & daftar perhatian.
2. **Kasir** — kasir cepat, *hold bill*, order berstatus, & invoice.
3. **Katalog** — item universal, varian/modifier, resep/HPP, multi-harga, UoM, & stok.
4. **Simulasi** — draft quotation & kalkulator HPP/margin.
5. **Bisnis** — pelanggan, supplier/restock, opname/waste, pengeluaran (OpEx), laporan, pengaturan usaha, role & PIN.

---

## 8. Pembagian Tahap Build

| Tahap | Cakupan |
| :--- | :--- |
| **1A (Fondasi Inti)** | Setup Firebase (Auth + Firestore), PWA & Design System *Liquid Glass + Calm Teal + Plus Jakarta Sans*, Multi-usaha terpisah, Model Item Universal (Varian, UoM, Multi-Harga, Resep/HPP, Barcode), Mesin Hitung Lengkap (Diskon, Service, PPN/PB1, PPh, Titipan, Pembulatan), & Draft Quotation / Simulasi + Kalkulator HPP/Margin. |
| **1B (Operasional & Stok)** | Supplier & Restock (*Moving Average*), Opname & Waste, Kasir Cepat + Hold Bill, Order Berstatus, Invoice/DP/Termin, Split Payment, Shift & Kas Kasir, Void Full + Log. |
| **1C (Bisnis Lengkap)** | Pengeluaran Operasional (*OpEx*), Role & PIN Otorisasi lengkap, Output Struk Thermal 58/80mm + Invoice A4 PDF + Ringkasan WA, Laporan Lengkap + Export CSV/PDF, Prefix Nomor Kustom, Backup Data. |
| **Fase 2 (Roadmap)** | UoM Multi-Level, Metode HPP FIFO, Status Quotation & Masa Berlaku, Split Bill, Retur Sebagian, Multi-Cabang/Outlet, Tiket Kerja/Dapur, Portal Katalog Digital Role `Pelanggan` & Self-Order, Full Offline Sync Multi-Kasir. |
