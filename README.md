# Statika

Kalkulator statika berbasis web yang **menunjukkan langkah perhitungannya**, bukan hanya hasil akhir: reaksi dengan ΣH, ΣM, ΣV (plus kontrol), tabel interval Mx, Dx, Nx, garis pengaruh, dan beban berjalan.

Satu halaman, dua mode:

- **Balok**: sendi, rol, jepit; sendi Gerber; beban terpusat (boleh miring), merata (seragam/segitiga/trapesium), momen; muatan tak langsung; lendutan; garis pengaruh & beban berjalan; cek nilai di titik mana saja.
- **Portal & rangka 2D**: portal (termasuk tiga sendi), batang miring, rangka batang (titik buhul, Ritter, garis pengaruh gaya batang). Struktur statis tak tentu diselesaikan dengan metode kekakuan.

Tampilan bergaya *liquid glass* dengan tema terang/gelap. Semua diagram digambar di bidang kartesius solid: sumbu x/y berpanah, origin, tick bernomor, grid mayor/minor; nilai negatif diarsir.

## Struktur kode

```
index.html          kerangka halaman
src/main.js         ganti mode, tema, bagikan tautan, cetak, tab HP
src/styles.css      gaya liquid glass + warna grafik
src/core/           logika hitung (solver balok, portal/rangka, garis pengaruh, langkah)
src/draw/           gambar SVG (svg.js = sumbu & primitif, beam.js, frame.js)
src/ui/             form & hasil tiap mode (beam.js, frame.js), shared.js, share.js
test/               node --test
```

## Menjalankan

```bash
npm install
npm run dev      # server lokal
npm test         # tes hitungan & gambar
npm run build    # hasil statis di dist/
```

## Deploy ke Vercel

Impor repo ini di Vercel. Framework terdeteksi otomatis sebagai **Vite** (build `npm run build`, output `dist`); tidak perlu konfigurasi tambahan.

## Batasan

- Belum ada metode grafis (Cremona, lukisan kutub).
- Lendutan hanya untuk balok (EI konstan).
- Belum ada tumpuan pegas dan penurunan tumpuan.
