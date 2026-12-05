<div align="center">
  <img src="assets/banner.svg" alt="AttendGeo Banner" width="100%" />
  <br /><br />
  <p>
    <img src="https://img.shields.io/badge/Google%20Apps%20Script-4f46e5?style=for-the-badge&logo=google&logoColor=white" alt="Apps Script"/>
    <img src="https://img.shields.io/badge/Tailwind%20CSS-0ea5e9?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS"/>
    <img src="https://img.shields.io/badge/Geo-Haversine%20Geofence-10b981?style=for-the-badge" alt="Geofence"/>
    <img src="https://img.shields.io/github/v/release/MeksWo/attendgeo?style=for-the-badge&color=34d399&label=Release" alt="Release"/>
    <img src="https://img.shields.io/github/license/MeksWo/attendgeo?style=for-the-badge&color=475569&label=License" alt="License"/>
  </p>
  <p><strong>Geofenced Workforce Attendance Web App with Live Camera Verification &amp; Fail-Closed Supervisor RBAC</strong></p>
</div>

<p align="center">
  [Overview](#overview) &nbsp;&bull;&nbsp;
  [Features](#key-features) &nbsp;&bull;&nbsp;
  [Preview](#visual-preview) &nbsp;&bull;&nbsp;
  [Architecture](#architecture) &nbsp;&bull;&nbsp;
  [Configuration](#configuration) &nbsp;&bull;&nbsp;
  [Deployment](#deployment-guide) &nbsp;&bull;&nbsp;
  [More Projects](#more-projects)
</p>

---

## Overview

**AttendGeo** is a zero-infrastructure attendance web application built on **Google Apps Script**, **Google Sheets**, and **Google Drive**. It calculates real-time distance via the **Haversine formula**, captures browser camera snapshots with canvas compression, applies weekday duration and overtime rules, and ships a supervisor admin console with server-validated approvals, special schedule dispensations, and PDF/CSV exports.

> [!IMPORTANT]
> **Fail-Closed Security Model:** `ADMIN_TOKENS` and `SUPER_ADMIN_TOKENS` default to `[]` when unconfigured, and every state-mutating admin endpoint re-verifies token authorization on the backend rather than trusting UI visibility alone.

> [!TIP]
> **Localization Note:** Documentation and `README.md` are written in English, while the end-user web UI uses Bahasa Indonesia for intuitive field team workflows.

## Key Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>📍 GPS Geofencing (Haversine)</h4>
      <p>Automatically computes distance against configured office coordinates (`OFFICE_LAT`, `OFFICE_LON`) to classify every check-in/out as **WFO** (`<= MAX_RADIUS_METER`) or **WFH** with Google Maps trace links.</p>
    </td>
    <td width="50%" valign="top">
      <h4>📸 Anti-Spoof Live Camera</h4>
      <p>Captures real-time browser camera snapshots compressed via HTML5 `<canvas>` and stores JPEG archives directly in Google Drive without third-party media servers.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🔒 Fail-Closed Server RBAC</h4>
      <p>Admin and Super-Admin tokens are strictly configured via `Script Properties` (`[]` default when unset) and enforced server-side on `accLembur`, `ubahTipeLokasi`, `simpanDispensasi`, `hapusDispensasi`, and `updateDataLama`.</p>
    </td>
    <td width="50%" valign="top">
      <h4>⏱️ Overtime & Corrections</h4>
      <p>Tracks 8-hour weekday baselines (Mon–Thu vs Fri thresholds), flags WFO overtime (`> 60 min`) for supervisor sign-off, and handles correction or checkout cancellation requests.</p>
    </td>
  </tr>
</table>

## Visual Preview

<div align="center">
  <img src="assets/preview.png" alt="AttendGeo Studio UI Preview" width="96%" />
  <br />
  <sub><em>Admin History view rendered in Playwright using synthetic team profiles, SVG avatars, and mocked Apps Script responses.</em></sub>
</div>

## Architecture

```mermaid
flowchart LR
    classDef client fill:#1e1b4b,stroke:#818cf8,color:#f8fafc,stroke-width:1.5px;
    classDef server fill:#0f172a,stroke:#38bdf8,color:#f8fafc,stroke-width:1.5px;
    classDef store fill:#064e3b,stroke:#34d399,color:#ecfdf5,stroke-width:1.5px;

    U["Browser Client (HTML5 GPS + Camera)"]:::client -->|"checkIn / checkOut / koreksi"| GAS["Apps Script Controller (Kode.gs)"]:::server
    ADM["Supervisor Portal (Token-Gated)"]:::client -->|"accLembur / ubahLokasi / dispensasi"| GAS
    GAS -->|"Haversine <= MAX_RADIUS_METER"| GEO["WFO vs WFH Classifier"]:::server
    GAS -->|"Upload JPEG Snapshot"| DRV["Google Drive Folder"]:::store
    GAS -->|"Read / Append / Update"| GS["Google Sheets (4 Tabs)"]:::store
```

## Configuration

Configure the following keys under **Project Settings → Script Properties** in Google Apps Script (zero secrets or credentials are committed to this repository):

| Property Key | Required | Example Value | Description |
| :--- | :---: | :--- | :--- |
| `SPREADSHEET_ID` | Yes | `1AbC...xyz` | Target Google Sheets database ID (auto-initializes 4 tabs) |
| `OFFICE_LAT` | No | `-6.175392` | Office geofence center latitude (demo coordinates) |
| `OFFICE_LON` | No | `106.827153` | Office geofence center longitude |
| `MAX_RADIUS_METER` | No | `150` | Maximum radius in meters classified as **WFO** vs **WFH** |
| `ADMIN_TOKENS` | Yes | `ADM-01,ADM-02` | Comma-separated supervisor tokens (**empty/fail-closed by default**) |
| `SUPER_ADMIN_TOKENS` | No | `SUP-ADM-01` | Lead admin tokens authorized for bulk `updateDataLama` sync |
| `ADMIN_NAME` / `SUPER_ADMIN_NAME` | No | `Supervisor Admin` | Display label recorded in approval audit trails |
| `PHOTO_FOLDER_NAME` | No | `Attendance_Photos` | Google Drive folder for captured camera snapshots |

## Project Files & Sample Data

<details>
<summary><strong>Project Directory Structure</strong></summary>

```text
attendgeo/
├── assets/
│   ├── banner.svg          # Animated dark-glassmorphism hero banner
│   └── preview.png         # Studio browser mockup (synthetic team history)
├── sample-data/
│   ├── Data_User.csv       # Synthetic user token registry
│   └── Presensi_Sample.csv # Sample 14-column attendance records
├── src/
│   ├── Kode.gs             # Server-side RBAC, Haversine & Drive/Sheets DAO
│   └── Index.html          # Responsive Tailwind SPA, camera & jsPDF/CSV export
├── appsscript.json
├── .gitignore
├── LICENSE
└── README.md
```

</details>

<details>
<summary><strong>Sample Data Preview (100% Synthetic)</strong></summary>

- [`sample-data/Data_User.csv`](sample-data/Data_User.csv) — Synthetic user access tokens & display names
- [`sample-data/Presensi_Sample.csv`](sample-data/Presensi_Sample.csv) — Synthetic attendance logs across WFO, WFH, overtime approval & leave

| Waktu Masuk | Token | Nama | Status Masuk | Durasi Kerja | Lokasi |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `04/12/2026 07:22:10` | `USR-1001` | Nadia Pratama | `Tepat Waktu` | `8 Jam 46 Menit` | `WFO` |
| `04/12/2026 07:38:05` | `USR-1002` | Raka Saputra | `Telat (8m)` | `10 Jam 4 Menit [MENUNGGU_ACC]` | `WFH` |
| `04/12/2026 08:15:00` | `USR-1003` | Dimas Wijaya | `Izin` | `Izin (0 Jam)` | `WFH` |

</details>

## Deployment Guide

<details>
<summary><strong>Option A — Google Apps Script Editor (No CLI Required)</strong></summary>

1. Create a new Google Spreadsheet (optional for purely client-side apps) and copy its Sheet ID / URL.
2. Open [script.google.com](https://script.google.com/) and create a **New Project**.
3. Copy the source files from `src/` into matching files (`Kode.gs` / `.html`), and replace `appsscript.json` if needed (*Project Settings → Show "appsscript.json" manifest file*).
4. Add required runtime configuration keys under **Project Settings → Script Properties**.
5. Run an initialization check function once to grant Google Workspace permissions.
6. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone* or organization users).

</details>

<details>
<summary><strong>Option B — Deploying via <code>clasp</code> CLI</strong></summary>

```bash
git clone https://github.com/MeksWo/attendgeo.git
cd attendgeo
npm install -g @google/clasp
clasp login
clasp create --type webapp --title "AttendGeo" --rootDir src
clasp push
clasp deploy
```

</details>

> [!NOTE]
> **Security & Privacy Guarantee:** Every repository in this portfolio is a sanitized, white-labeled open-source template containing **zero** internal company names, production Spreadsheet IDs, private tokens, employee records, or PII. All `sample-data/` datasets are 100% synthetic.

## More Projects

Part of the **Operations & Automation Portfolio** engineered by **[Apmaus](https://github.com/MeksWo)**:

| Repository | Overview | Core Stack |
| :--- | :--- | :--- |
| **AttendGeo** *(Current)* | Geofenced attendance portal with live selfie capture & fail-closed RBAC | `Apps Script · Haversine · Tailwind` |
| [**OpsGuard Monitor**](https://github.com/MeksWo/opsguard-monitor) | 19-column operational incident logbook, downtime analytics & GIS map | `Apps Script · Chart.js · Leaflet` |
| [**InspectDoc BA**](https://github.com/MeksWo/inspectdoc-ba) | Facility inspection checklists, 3x canvas signatures & 2-page A4 PDF engine | `Apps Script · Drive · A4 PDF` |
| [**SheetPulse Analytics**](https://github.com/MeksWo/sheetpulse-analytics) | 100% browser-side Excel/CSV classification & automatic kit BOM calculator | `SheetJS · Chart.js · Vanilla JS` |
| [**WA Ops Bot Suite**](https://github.com/MeksWo/wa-ops-bot-suite) | Modular WhatsApp webhook router (Order lookup, Incident recap & Shift roster) | `Apps Script · Fonnte · NLP` |

---

<div align="center">
  <sub>Released under the <a href="LICENSE">MIT License</a> &middot; Engineered by <a href="https://github.com/MeksWo"><strong>Apmaus</strong></a></sub>
</div>
