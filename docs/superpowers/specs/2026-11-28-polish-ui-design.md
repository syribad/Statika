# Statika — polesan UI & grafik (rancangan)

Disetujui oleh Abid, 2026-11-28.

## Maksud
Fitur sama dengan versi zip (balok + portal/rangka 2D, langkah perhitungan lengkap), tetapi kode
lebih ringkas, tampilan bergaya liquid glass, grafik lebih kontras dengan sumbu kartesius jelas,
dan siap di-deploy ke Vercel.

## Tujuan
- Satu halaman, dua mode (Balok, Portal & rangka) dengan tombol pengganti mode.
- Liquid glass: panel kaca buram (backdrop-filter blur + saturate, kilap tepi) di atas latar gradien,
  kontrol berbentuk pil, terang/gelap mengikuti sistem.
- Grafik: bidang plot solid (bukan kaca), sumbu x/y dengan panah dan origin, tick bernomor,
  grid mayor/minor, garis lebih tebal, isian positif/negatif berbeda warna, label bernilai dengan halo.
- Input ringkas: kartu bisa dilipat, baris sebaris; di HP tab Input/Hasil.
- Build Vite tanpa framework; output statis `dist/` (Vercel auto-detect).

## Bukan tujuan
- Mengubah logika hitungan (solver.js, frame.js, influence.js, steps.js, frame-steps.js, format.js).
- Fitur baru (Cremona, pegas, dsb.).

## Anti-tujuan
- Hasil angka berubah dari versi lama. Semua tes lama harus tetap lulus.
- Grafik di atas kaca transparan yang mengurangi keterbacaan.

## Pendekatan yang dipertimbangkan
1. **Vite + vanilla JS (dipilih):** ringan, modul, minify, Vercel auto-detect, logika lama dipakai ulang.
2. React/Next: lebih berat, perlu menulis ulang state & risiko merusak hitungan, tanpa untung nyata.
3. File statis polos: jalan di Vercel, tetapi tanpa bundling/minify dan masih dua halaman duplikat.

## Diserahkan ke pembangun
Palet warna persis, ikon, susunan kartu, cara menyimpan state di URL (tetap kompatibel bila mudah).
