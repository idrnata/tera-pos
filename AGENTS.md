# AGENTS.md — Tera

Panduan wajib untuk setiap perubahan kode, UI, maupun fitur oleh AI agent di repositori ini.

## 1. Prinsip UI & UX (Wajib pada Setiap Perubahan)
Setiap penambahan, pengurangan, atau perubahan UI **harus** memegang 4 prinsip berikut:

1. **Concentric Border Radius**: Radius luar harus seimbang dengan radius dalam (`outer = inner + padding`). Contoh: modal `rounded-3xl` -> container `rounded-2xl` / `rounded-xl` -> tombol/input `rounded-xl` / `rounded-lg`.
2. **4-point Spacing**: Gunakan kelipatan 4px saja (`1/4px`, `2/8px`, `3/12px`, `4/16px`, `6/24px`, `8/32px`). **Dilarang** memakai half-step (`0.5`, `1.5`, `2.5`, `3.5`).
   - Tinggi kontrol terkunci: `h-[36px]` / `min-h-[36px]` (tab/segmented kecil dan `compactInputCls`), `h-[44px]` (semua `inputCls`, `selectCls`, segmented/toggle bar sejajar input, dan `PriceMarkupInput`), `min-h-[44px]` (tombol sentuh), `min-h-[48px]` (CTA utama/checkout/keypad). Untuk `<textarea>` multi-baris selalu gunakan `textareaCls` (`min-h-[88px]`).
3. **Three-layer Depth & Surface Elevation**:
   - Layer 0: canvas netral (`#f2f6f5`).
   - Layer 1: kartu konten `.solid-card`.
   - Layer 2: chrome mengambang, bar, dan modal (`.glass-bar`, `.glass-surface`, `Modal`).
   - Sub-kontainer di dalam kartu/modal memakai `.inset-surface` datar, lalu sub-kartu putih bersih (`bg-white border border-[#102120]/10 rounded-xl`) untuk pengelompokan item berulang (seperti varian, komponen, atau biaya tambahan).
4. **60:30:10 Color Rule**:
   - 60% canvas netral (`#f2f6f5`).
   - 30% kartu putih + teks utama (`#102120`) / teks sekunder (`#556b68`).
   - 10% aksen `#0F766E` khusus untuk CTA utama, nav/tab aktif, dan highlight angka penting.
   - Warna `rose` / `amber` hanya untuk error, hapus/void, stok menipis, belum lunas/titipan.

### Aturan Layout & Responsif Tambahan
- **Tanpa Emoji**: Jangan gunakan emoji di UI maupun teks respons; gunakan ikon dari `lucide-react` (`strokeWidth={1.75}`).
- **Safe-area CSS**: Utility `.pt-safe`, `.pb-safe`, `.px-safe` wajib berada di dalam `@layer utilities` agar tidak menimpa padding Tailwind v4. Pada area utama, modal, dan halaman penuh di HP, gunakan `max(..., env(safe-area-inset-*))`.
- **Anti-zoom iOS Safari & Tipografi Field**: Pertahankan `maximum-scale=1.0` pada `<meta name="viewport">` di `index.html` serta aturan CSS unlayered `font-size: 16px !important` pada `input, select, textarea` dan placeholder-nya (hanya turun ke `14px` pada layar desktop `>= 1024px` non-sentuh `(hover: hover) and (pointer: fine)`). Semua field teks, angka, dan picklist wajib memakai font `Plus Jakarta Sans` (`font-normal`, `tracking-normal`, `text-left`, `#102120`, antialiased) serta picklist (`selectCls`) memakai `appearance-none` + `.select-control` (ikon chevron seragam seperti picklist toko di header) tanpa mengubah border/background standar (`bg-white border border-[#102120]/12 rounded-xl`).
- **Hindari baris input sempit di HP**: Sub-item dengan beberapa input (komponen, biaya tambahan, tingkat grosir, varian) harus tersusun rapi sebagai sub-kartu responsif sehingga tombol hapus (`min-h-[44px] min-w-[44px]`) dan tombol kalkulator selalu lega.

## 2. Input Angka Indonesia & Mode Kalkulator
- **Jangan gunakan `<input type="number">`**. Semua input angka, harga, HPP, stok, qty, diskon, tarif, dan nominal pembayaran wajib memakai komponen `src/components/NumericInput.tsx`.
- **Format tampilan Indonesia**: titik (`.`) untuk pemisah ribuan dan koma (`,`) untuk desimal (dikelola di `src/lib/numberInput.ts`).
- **Mode kalkulator wajib tersedia** di setiap `<NumericInput>`:
  - Pengguna bisa mengetik rumus langsung (contoh: `19.000+2.500`, `1,5*20.000`, `1.000.000/4`, `(10+5)*2`) dengan pratinjau hasil langsung dan evaluasi saat `Enter` atau blur.
  - Ikon kalkulator di kanan field membuka keypad modal (ramah HP) dengan dukungan `000`, `,`, `(`, `)`, `÷`, `×`, `-`, `+`, `=`, dan `Pakai Hasil`.
  - Gunakan `hideCalcButton` hanya untuk kotak qty yang sangat sempit (mis. `w-16` di panel keranjang).
- **Parser aman**: Evaluasi ekspresi aritmatika memakai recursive-descent parser di `src/lib/numberInput.ts` — **dilarang** memakai `eval()` atau `new Function()`.
- Gunakan `allowEmpty` untuk field opsional (seperti harga kanal online/ojol dan harga member) agar nilai kosong tetap tersimpan sebagai `undefined`, bukan `0`.
- **Harga Jual via Rupiah atau Markup % dari Modal**: Gunakan `src/components/PriceMarkupInput.tsx` pada field harga jual (item utama maupun per varian, termasuk harga online/ojol, member, dan grosir). Rumus yang dipakai adalah **Markup dari Modal** (`Harga Jual = HPP × (1 + % / 100)`), dengan pratinjau hasil `Rp` dan `% Margin` aktual. Nilai akhir yang disimpan ke database tetap selalu nominal **`Rp`**.

## 3. Terminologi & Kelompok Jenis Item
- Label UI untuk kelompok jenis item di seluruh aplikasi (filter, dropdown, kartu, teks bantuan) **hanya boleh**:
  - **Barang** (key internal: `'direct'`)
  - **Komponen** (key internal: `'recipe'`)
  - **Jasa** (key internal: `'service'`)
- **Jangan** gunakan istilah `Resep`, `Barang Jadi`, atau `Jasa Murni` di UI.
- Pertahankan key internal `'direct' | 'recipe' | 'service'` untuk kompatibilitas data Firestore.

## 4. Arsitektur Varian Item
- Jika item memiliki varian (`variants.length > 0`), data berikut diatur **per varian** di dalam sub-kartu varian:
  - `barcode` (pencarian di Katalog/Kasir ikut mencocokkan barcode varian; scan + `Enter` di Kasir langsung memasukkan varian tersebut ke keranjang tanpa membuka modal pemilih varian)
  - `price` (Harga Jual) & `hpp` (HPP / Modal)
  - `stock` & `minStock` (khusus jenis **Barang**)
  - `supplierId` & `supplierName` opsional (khusus jenis **Barang**; otomatis terpilih saat Stok Masuk / Restock)
  - `channelPrices` (Harga Online/Ojol, Member, dll.)
  - `priceTiers` (Harga Bertingkat / Grosir)
- Untuk item **Barang** tanpa varian, `supplierId`/`supplierName` opsional disimpan di induk dan otomatis terpilih saat Stok Masuk; jangan tampilkan field supplier tunggal di induk **Komponen** (tiap bahan bisa beda supplier) maupun **Jasa** (tidak memerlukan supplier).
- Saat `variants.length > 0`, kartu induk (**HPP & Stok**, **Multi-Harga**, dan field **Kode Barcode** induk) harus menampilkan keterangan ringkas/total gabungan dan tidak membingungkan pengguna dengan input ganda.
- Pertahankan sinkronisasi legacy `priceDelta` / `hppDelta` saat menyimpan varian demi kompatibilitas ke belakang.
- Perhitungan harga (`resolveEffectiveUnitPrice` di `src/lib/calculator.ts`) tidak boleh mencampur aturan `channelPrices`/`priceTiers` induk ke varian yang sudah memakai `price` absolut.
- Di Kasir, perubahan kanal jual atau pelanggan wajib menghitung ulang `unitPrice` semua baris di keranjang.
- Operasi **Stok / Opname**, pemotongan stok saat transaksi, dan pengembalian stok saat void wajib memperbarui stok **per varian** lalu menghitung ulang total `stock` induk.

## 5. Katalog, Kasir & Manajemen Usaha
- **Mode Tampilan Grid / List**: Pertahankan toggle Grid/List di **Katalog** (`localStorage`: `tera_catalog_view_mode`) dan **Kasir** (`localStorage`: `tera_pos_view_mode`).
- **Template Usaha**: Pengguna dapat mengubah nama dan kategori usaha saat membuat dari template maupun setelah dibuat di menu Pengaturan Usaha.
- **Hapus Usaha**: Gunakan `deleteBusiness` di `src/lib/store.ts` untuk menghapus subkoleksi terkait secara bertahap sebelum menghapus dokumen usaha.

## 6. Bahasa, Keamanan & Lingkungan Runtime
- **Bahasa UI & Komunikasi**: Bahasa Indonesia santai-profesional, ringkas, dan jelas.
- **Dialog Native**: Dilarang memakai `window.alert`, `window.confirm`, atau `window.open`; gunakan komponen `Modal` dan `Toast`.
- **Firebase Client**: Pertahankan konfigurasi `initializeFirestore` dengan `experimentalForceLongPolling: true` dan `ignoreUndefinedProperties: true` di `src/lib/firebase.ts`.
- **Keamanan**: Jangan hardcode kredensial rahasia di kode. Jangan menambahkan `firebase-admin` atau deploy layanan backend tanpa permintaan eksplisit pengguna.

## 7. Checklist Verifikasi Sebelum Selesai
1. Pastikan tidak ada half-step spacing:
   `grep -rnE '(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|space-[xy])-(0\.5|1\.5|2\.5|3\.5)\b' src/`
2. Pastikan tidak ada `<input type="number">`:
   `grep -rn 'type="number"' src/`
3. Pastikan tidak ada label terlarang:
   `grep -rniE 'Barang Jadi|Jasa Murni|Resep' src/`
4. Pastikan build dan pengecekan TypeScript lulus tanpa error (`npm run build` dan `tsc --noEmit`).
