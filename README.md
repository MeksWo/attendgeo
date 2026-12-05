# AttendGeo

Aplikasi web presensi berbasis **Google Apps Script**, **Google Sheets**, dan **Google Drive** dengan pengecekan jarak GPS (Haversine), verifikasi foto kamera langsung dari browser, dan panel persetujuan supervisor.

UI aplikasi menggunakan Bahasa Indonesia untuk pemakaian harian tim lapangan.

![AttendGeo](assets/preview.png)

## Fitur Utama

- **Geofencing GPS (Haversine):** menghitung jarak check-in/out dari koordinat kantor (`OFFICE_LAT`, `OFFICE_LON`) untuk mengelompokkan otomatis ke **WFO** (`<= MAX_RADIUS_METER`) atau **WFH**, lengkap dengan tautan koordinat Google Maps.
- **Foto kamera live:** mengambil snapshot langsung dari kamera browser, dikompresi via HTML5 `<canvas>`, lalu disimpan sebagai JPEG di Google Drive.
- **Aturan jam kerja, lembur & koreksi:** menghitung durasi kerja harian (Senin–Kamis vs Jumat), menandai lembur WFO (`> 60 menit`) untuk persetujuan supervisor, serta menangani pengajuan koreksi dan batal checkout.
- **Kontrol akses admin di server:** `ADMIN_TOKENS` dan `SUPER_ADMIN_TOKENS` bernilai kosong (`[]`) secara default. Endpoint perubahan data (`accLembur`, `ubahTipeLokasi`, `simpanDispensasi`, `hapusDispensasi`, `updateDataLama`) memverifikasi token ulang di sisi server.
- **Ekspor laporan:** unduh riwayat presensi ke PDF (`jsPDF`) maupun CSV.

## Konfigurasi (`Script Properties`)

Simpan key berikut di **Project Settings → Script Properties** pada Google Apps Script:

| Key | Wajib | Contoh / Default | Keterangan |
| :--- | :---: | :--- | :--- |
| `SPREADSHEET_ID` | Ya | `1AbC...xyz` | ID Google Sheets target (4 tab dibuat otomatis bila belum ada) |
| `ADMIN_TOKENS` | Ya | `ADM-01,ADM-02` | Daftar token supervisor dipisah koma (default kosong / fail-closed) |
| `SUPER_ADMIN_TOKENS` | Tidak | `SUP-ADM-01` | Token admin utama untuk akses `updateDataLama` |
| `OFFICE_LAT` | Tidak | `-6.175392` | Latitude pusat kantor |
| `OFFICE_LON` | Tidak | `106.827153` | Longitude pusat kantor |
| `MAX_RADIUS_METER` | Tidak | `150` | Radius maksimum (meter) untuk status WFO |
| `ADMIN_NAME` / `SUPER_ADMIN_NAME` | Tidak | `Supervisor Admin` | Nama yang dicatat pada log persetujuan |
| `PHOTO_FOLDER_NAME` | Tidak | `Attendance_Photos` | Nama folder Drive untuk menyimpan foto presensi |

## Struktur & Data Contoh

```text
attendgeo/
├── assets/preview.png
├── sample-data/
│   ├── Data_User.csv           # Contoh daftar token user (data dummy)
│   └── Presensi_Sample.csv     # Contoh 14 kolom log presensi (data dummy)
├── src/
│   ├── Kode.gs                 # Logika Haversine, validasi RBAC, akses Sheets & Drive
│   └── Index.html              # Antarmuka Tailwind, kamera live, ekspor PDF/CSV
└── appsscript.json
```

## Cara Deploy

**Lewat Apps Script Editor:**
1. Buat Google Spreadsheet kosong dan catat Spreadsheet ID-nya.
2. Buka [script.google.com](https://script.google.com/), buat project baru, lalu salin isi `src/Kode.gs`, `src/Index.html`, dan `appsscript.json`.
3. Isi key di **Project Settings → Script Properties**, jalankan satu fungsi sekali untuk menyetujui izin Google Workspace.
4. Klik **Deploy → New deployment → Web app** (*Execute as: Me*).

**Atau via `clasp`:**
```bash
npm install -g @google/clasp
clasp login
clasp create --type webapp --title "AttendGeo" --rootDir src
clasp push && clasp deploy
```

## License

[MIT](LICENSE)
