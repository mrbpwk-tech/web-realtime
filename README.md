# Dashboard Monitoring Sales & Stok Realtime (Per AM, Per AS, & Per Toko)

Aplikasi web statis untuk memantau penjualan dan stok realtime seluruh cabang berdasarkan `struktur_update.csv`, `MRB QTY xxxxx.csv` (kolom **Order** = Stok H-1), serta hingga 6 file laporan realtime per cabang. Seluruh pemrosesan CSV/TXT dan *render* gambar dilakukan langsung di *browser* pengguna tanpa perlu server database terpisah.

## Fitur Utama
1. **3 Tampilan Laporan (Tab)**:
   - **1. Rekap Per AM**: Agregasi per Area Manager lengkap dengan $\Sigma$AS, $\Sigma$TOKO, $\Sigma$TOKO SALES, STOK H-1, SALES QTY, STOK, SALES RPH, SPD, dan $\Sigma$TOKO ADA STOK NO SALES.
   - **2. Rekap Per AS**: Agregasi per Area Supervisor lengkap dengan kolom `CAB | AS | AM` dan metrik performa.
   - **3. Detail Per Toko**: Daftar lengkap per toko (`KDTK`, `TOKO`, `AS`, `AM`, `DCI/IGR`), kolom `ADA STOK NO SALES`, dan `%SOLD` (`SALES QTY / STOK H-1`).
2. **Reset Per Bagian Data (Independen)**:
   - Masing-masing kartu upload (**1. Master Struktur**, **2. Data Stok H-1**, **3. Data Realtime Cabang**) dilengkapi tombol **`↻ Reset`** tersendiri sehingga pembaruan salah satu sumber data tidak mengharuskan upload ulang seluruh file.
3. **Export Gambar (JPG) Bersih & Fitur Analisa Terpisah**:
   - Saat **Bagikan Gambar** atau **Unduh Gambar (JPG)**, gambar yang dihasilkan hanya berisi tabel laporan bersih tanpa teks "KATA" maupun blok analisa yang ikut tertempel secara default.
   - Menu **📊 Analisa** tetap tersedia untuk menyalin teks analisa secara terpisah.

## Cara Publikasi ke Akses Publik (Gratis & Statis)

Karena aplikasi ini murni terdiri dari `index.html`, `style.css`, dan `app.js` yang berjalan di sisi *client* (*browser*), Anda dapat memublikasikannya dengan cepat melalui salah satu opsi berikut:

### Opsi 1: GitHub Pages (Sudah Disertakan Workflow `.github/workflows/deploy.yml`)
1. Ekstrak file ZIP ini ke sebuah folder lokal.
2. Buat repositori baru di **GitHub** (misalnya `dashboard-realtime`), lalu *push* seluruh isi folder ke *branch* `main`.
3. Di repositori GitHub, buka **Settings → Pages**, lalu pada bagian **Build and deployment → Source**, pilih **GitHub Actions**.
4. Setiap *push* ke *branch* `main` akan otomatis memublikasikan situs ke URL `https://<username>.github.io/<nama-repo>/`.

### Opsi 2: Netlify Drop / CLI (Sudah Disertakan `netlify.toml`)
1. Buka **app.netlify.com/drop** (atau *login* ke akun Netlify).
2. *Drag & drop* folder hasil ekstrak ke area *upload* di halaman tersebut.
3. Netlify langsung memberikan URL publik (`https://xxxx.netlify.app`) dalam hitungan detik.

### Opsi 3: Vercel (Sudah Disertakan `vercel.json`)
1. Masuk ke **vercel.com**, impor repositori GitHub Anda (atau jalankan `npx vercel` di folder proyek).
2. Vercel akan mendeteksi proyek statis secara otomatis dan menerbitkan URL publik.

> **Catatan Keamanan Data:** Seluruh file CSV/TXT yang diunggah diproses secara lokal di memori *browser* pengunjung dan tidak dikirim ke *server* eksternal mana pun.
