<div align="center">
  <img src="assets/banner.svg" alt="AttendGeo Banner" width="100%" />
  <br /><br />
  <p>
    <img src="https://img.shields.io/badge/Platform-Google%20Apps%20Script-4f46e5?style=for-the-badge" alt="Platform"/>
    <img src="https://img.shields.io/badge/Frontend-Tailwind%20CSS%20%2B%20Vanilla%20JS-0ea5e9?style=for-the-badge" alt="Frontend"/>
    <img src="https://img.shields.io/badge/Geo-Haversine%20Geofencing-10b981?style=for-the-badge" alt="Geofence"/>
    <img src="https://img.shields.io/badge/License-MIT-slate?style=for-the-badge" alt="License"/>
  </p>
  <p><strong>Geofenced Workforce Attendance Web App with Live Camera Verification &amp; Supervisor Approvals</strong></p>
</div>

## Overview

**AttendGeo** is a zero-infrastructure workforce attendance web application built on **Google Apps Script**, **Google Sheets**, and **Google Drive**. It verifies real-time GPS distance using the **Haversine formula**, enforces live camera selfie capture with JPEG canvas compression, tracks 8-hour workdays + overtime rules, and provides an executive admin portal for schedule exceptions, time corrections, and PDF/CSV exports.

> **UI Localization Note:** README & technical documentation are written in English; the web UI intentionally uses Bahasa Indonesia for regional workforce usability.

## Key Features

- **GPS Geofencing (Haversine):** Automatically classifies check-ins/check-outs as **WFO** (within configured radius) or **WFH** (remote) with direct Google Maps links.
- **Anti-Spoof Live Camera Capture:** Captures real-time browser camera frames compressed on `<canvas>` directly into a managed Google Drive folder.
- **Presence Modes:** Supports regular attendance, Sick Leave (*Sakit*), and Permission (*Izin*) flows, plus workday (Monday–Friday) enforcement.
- **8-Hour Duration & Overtime Workflow:** Tracks weekday start thresholds (Mon–Thu vs Fri), computes net hours, flags WFO overtime (`> 60 min`) for supervisor sign-off, and handles correction requests.
- **Supervisor Admin Controls:** Role-gated approvals, special schedule dispensations (`Jadwal_Khusus`), direct inline edits, cancel/revocation workflows, and `jsPDF` + CSV reporting.

## Visual Preview

<div align="center">
  <img src="assets/preview.png" alt="AttendGeo UI Preview" width="95%" />
</div>

## Project Structure

```text
attendgeo/
├── assets/
│   ├── banner.svg          # Custom vector hero banner
│   └── preview.png         # UI screenshot rendered with synthetic demo data
├── sample-data/
│   ├── Data_User.csv       # Sample employee tokens
│   └── Presensi_Sample.csv # Sample attendance log schema
├── src/
│   ├── Kode.gs             # Backend controller, Haversine math & Drive/Sheets DAO
│   └── Index.html          # Responsive Tailwind UI + camera, GPS & PDF export
├── appsscript.json
├── .gitignore
├── LICENSE
└── README.md
```

## Configuration (`Script Properties`)

Configure the following keys under **Project Settings → Script Properties** in Google Apps Script (zero secrets are committed to this repository):

| Property Key | Required | Example Value | Description |
| :--- | :---: | :--- | :--- |
| `SPREADSHEET_ID` | Yes | `1AbC...xyz` | Target Google Sheets database ID (auto-initializes 4 tabs) |
| `OFFICE_LAT` | No | `-6.175392` | Office geofence center latitude (default demo coordinates) |
| `OFFICE_LON` | No | `106.827153` | Office geofence center longitude |
| `MAX_RADIUS_METER` | No | `150` | Maximum distance in meters classified as **WFO** vs **WFH** |
| `ADMIN_TOKENS` | Yes | `ADM-01,ADM-02` | Comma-separated supervisor tokens |
| `SUPER_ADMIN_TOKENS` | No | `SUP-ADM-01` | Comma-separated lead admin tokens with spreadsheet sync access |
| `ADMIN_NAME` | No | `Supervisor Admin` | Display label recorded in approval logs |
| `SUPER_ADMIN_NAME` | No | `Lead Administrator` | Display label for super admin actions |
| `PHOTO_FOLDER_NAME` | No | `Attendance_Photos` | Google Drive folder for live selfie uploads |

## Sample Data

- [`sample-data/Data_User.csv`](sample-data/Data_User.csv) — Synthetic user tokens & names
- [`sample-data/Presensi_Sample.csv`](sample-data/Presensi_Sample.csv) — Synthetic check-in/check-out records across WFO, WFH, overtime approval, and leave statuses

## Architecture

```mermaid
flowchart LR
    U["Browser Client (HTML5 GPS + Camera)"] -->|"validateToken / checkIn / checkOut"| GAS["Apps Script Backend (Kode.gs)"]
    GAS -->|"Haversine <= MAX_RADIUS_METER"| GEO["WFO / WFH Classification"]
    GAS -->|"Upload JPEG Snapshot"| DRV["Google Drive Folder"]
    GAS -->|"Read / Append / Approve"| GS["Google Sheets (4 Auto-Setup Tabs)"]
    ADM["Supervisor Dashboard"] -->|"Overtime / Dispensation / Corrections"| GAS
```

## Deployment Guide

### Option A — Google Apps Script Editor
1. Create a new Google Spreadsheet (optional for client-side tools) and note its ID/URL.
2. Open [script.google.com](https://script.google.com/) and create a **New Project**.
3. Copy the source files from `src/` into matching files (`Kode.gs` / `.html`) and replace `appsscript.json` if needed (View → Show manifest file).
4. Add required keys under **Project Settings → Script Properties**.
5. Run an initialization/check function once to authorize Google Workspace permissions.
6. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone* or organization users).

### Option B — Using `clasp` CLI
```bash
git clone https://github.com/MeksWo/attendgeo.git
cd attendgeo
npm install -g @google/clasp
clasp login
clasp create --type webapp --title "AttendGeo" --rootDir src
clasp push
clasp deploy
```

## Security & Privacy Notice

- This repository is a **clean, white-labeled portfolio template**.
- No real Spreadsheet IDs, API tokens, coordinates, staff records, or customer PII are stored in the codebase.
- All runtime secrets and environment settings live exclusively inside `PropertiesService.getScriptProperties()`.
- All datasets inside `sample-data/` are **100% synthetic** demo records.

## License

Released under the [MIT License](LICENSE) · Copyright © 2026 **Apmaus** ([github.com/MeksWo](https://github.com/MeksWo)).
