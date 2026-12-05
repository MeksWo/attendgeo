<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/header-light.svg" />
  <img src="assets/header-dark.svg" alt="AttendGeo" width="100%" />
</picture>

<p align="center">
  <a href="#preview">Preview</a> &nbsp;·&nbsp;
  <a href="#alur-presensi--persetujuan">Arsitektur</a> &nbsp;·&nbsp;
  <a href="#konfigurasi-script-properties">Konfigurasi</a> &nbsp;·&nbsp;
  <a href="#cara-deploy">Deploy</a>
</p>

Aplikasi web presensi berbasis **Google Apps Script**, **Google Sheets**, dan **Google Drive** dengan pengecekan jarak GPS (Haversine), verifikasi foto kamera langsung dari browser, dan panel persetujuan supervisor. Antarmuka web menggunakan Bahasa Indonesia untuk pemakaian harian tim lapangan.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Geofencing GPS (Haversine)</strong><br />
      Menghitung jarak dari koordinat kantor (<code>OFFICE_LAT</code>, <code>OFFICE_LON</code>) untuk mengelompokkan otomatis ke <strong>WFO</strong> (<code>&lt;= MAX_RADIUS_METER</code>) atau <strong>WFH</strong> lengkap dengan tautan Google Maps.
    </td>
    <td width="50%" valign="top">
      <strong>Foto Kamera Live</strong><br />
      Mengambil snapshot langsung dari kamera browser, dikompresi via HTML5 <code>&lt;canvas&gt;</code>, lalu disimpan sebagai JPEG di Google Drive.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Validasi Admin di Server</strong><br />
      <code>ADMIN_TOKENS</code> &amp; <code>SUPER_ADMIN_TOKENS</code> kosong secara default (fail-closed) dan diverifikasi ulang di backend pada <code>accLembur</code>, <code>ubahTipeLokasi</code>, <code>simpanDispensasi</code>, dan <code>updateDataLama</code>.
    </td>
    <td width="50%" valign="top">
      <strong>Jam Kerja, Lembur &amp; Ekspor</strong><br />
      Aturan durasi Senin–Kamis vs Jumat, penanda lembur WFO (<code>&gt; 60 menit</code>), pengajuan koreksi/batal checkout, serta ekspor riwayat ke PDF (<code>jsPDF</code>) &amp; CSV.
    </td>
  </tr>
</table>

## Preview

<p align="center">
  <img src="assets/preview.png" alt="AttendGeo Admin History Preview" width="100%" />
</p>

## Alur Presensi & Persetujuan

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/flow-light.svg" />
  <img src="assets/flow-dark.svg" alt="AttendGeo Check-in and Approval Flow" width="100%" />
</picture>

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

<details>
<summary><strong>Struktur File &amp; Data Contoh (Dummy)</strong></summary>

```text
attendgeo/
├── assets/
├── sample-data/
│   ├── Data_User.csv           # Contoh daftar token user (data dummy)
│   └── Presensi_Sample.csv     # Contoh 14 kolom log presensi (data dummy)
├── src/
│   ├── Kode.gs                 # Logika Haversine, validasi RBAC, akses Sheets & Drive
│   └── Index.html              # Antarmuka Tailwind, kamera live, ekspor PDF/CSV
└── appsscript.json
```

</details>

## Cara Deploy

**Lewat Apps Script Editor:**
1. Buat Google Spreadsheet kosong dan catat Spreadsheet ID-nya.
2. Buka [script.google.com](https://script.google.com/), buat project baru, lalu salin `src/Kode.gs`, `src/Index.html`, dan `appsscript.json`.
3. Isi key di **Project Settings → Script Properties**, jalankan satu fungsi sekali untuk menyetujui izin Google Workspace.
4. Klik **Deploy → New deployment → Web app** (*Execute as: Me*).

**Atau via `clasp`:**
```bash
npm install -g @google/clasp
clasp login
clasp create --type webapp --title "AttendGeo" --rootDir src
clasp push && clasp deploy
```

---

<p align="center">
  <sub><a href="LICENSE">MIT License</a> · <a href="https://github.com/MeksWo">github.com/MeksWo</a></sub>
</p>
