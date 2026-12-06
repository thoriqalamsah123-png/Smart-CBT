# SMART CBT — Platform Computer Based Test & Try Out Online

Platform evaluasi akademik berbasis web menggunakan React, TypeScript, Tailwind CSS, Express, dan Firebase (Authentication, Cloud Firestore, Storage).

## Fitur Utama
- **Identitas & Branding Dinamis**: Super Admin dapat mengubah nama aplikasi, lembaga, logo, warna utama, tahun ajaran, dan semester secara realtime.
- **Multi-Role RBAC**: Super Admin, Administrator, Guru / Pembuat Soal, Pengawas Ujian, dan Peserta / Siswa.
- **Bank Soal 14 Format**: Pilihan Ganda, Pilihan Ganda Kompleks (exact/partial/penalty), Benar/Salah, Menjodohkan, Isian Singkat, Jawaban Pendek, Uraian/Essay, Gambar, Tabel, Audio, Video, Stimulus Bacaan, Rumus Matematika (KaTeX), dan Kombinasi Media.
- **Import Soal Microsoft Word (.DOCX)**: Unduh template resmi, unggah file `.docx`, tinjau laporan parsing, koreksi inline, dan simpan ke bank soal.
- **Ruang Ujian Aman**: Timer mengacu waktu server, autosave debounced dengan cadangan lokal saat offline, deteksi perpindahan tab/refresh, dan isolasi kunci jawaban (`exam_secrets` & `questions` hanya dapat diakses Guru/Admin).
- **Penilaian & Pelaporan**: Penilaian otomatis objektif, koreksi manual uraian dengan audit log revisi nilai, analisis butir soal, sertifikat PDF, serta export Excel/CSV/PDF & backup JSON.

## Instalasi Lokal
1. Pasang dependensi: `npm install`
2. Pastikan konfigurasi Firebase tersedia di `firebase-applet-config.json` atau salin `.env.example` menjadi `.env` dan isi `VITE_FIREBASE_*`.
3. Jalankan server pengembangan: `npm run dev`

## Konfigurasi Firebase
1. Aktifkan **Google Sign-In** dan **Email/Password** di Firebase Console (`Authentication > Sign-in method`).
2. Deploy Security Rules dan Indexes:
   - `firebase deploy --only firestore:rules`
   - `firebase deploy --only firestore:indexes`
3. Login pertama kali menggunakan akun email pemilik proyek untuk mendapatkan akses **Super Admin**.

## Deployment ke Vercel
1. Hubungkan repositori ke Vercel.
2. Build Command: `npm run build` | Output Directory: `dist`.
3. Pastikan file `vercel.json` tersedia agar seluruh rute React Router tetap berfungsi saat halaman di-refresh.
4. Tambahkan environment variables `VITE_FIREBASE_*` pada Vercel Project Settings.
