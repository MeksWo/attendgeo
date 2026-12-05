function getAppConfig() {
  const props = PropertiesService.getScriptProperties();
  const parseList = (raw, fallback) => {
    const src = (raw || '').toString().trim();
    if (!src) return fallback;
    return src.split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
  };
  return {
    sheetId        : (props.getProperty('SPREADSHEET_ID') || 'YOUR_SPREADSHEET_ID_HERE').trim(),
    officeLat      : parseFloat(props.getProperty('OFFICE_LAT') || '-6.175392'),
    officeLon      : parseFloat(props.getProperty('OFFICE_LON') || '106.827153'),
    maxRadiusMeter : parseFloat(props.getProperty('MAX_RADIUS_METER') || '150'),
    adminTokens    : parseList(props.getProperty('ADMIN_TOKENS'), []),
    superTokens    : parseList(props.getProperty('SUPER_ADMIN_TOKENS'), []),
    adminName      : (props.getProperty('ADMIN_NAME') || 'Supervisor Admin').trim(),
    superAdminName : (props.getProperty('SUPER_ADMIN_NAME') || 'Lead Administrator').trim(),
    photoFolderName: (props.getProperty('PHOTO_FOLDER_NAME') || 'Attendance_Photos').trim()
  };
}

function getSpreadsheetSafe() {
  const cfg = getAppConfig();
  if (!cfg.sheetId || cfg.sheetId === 'YOUR_SPREADSHEET_ID_HERE') {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
    throw new Error('SPREADSHEET_ID belum dikonfigurasi di Script Properties.');
  }
  return SpreadsheetApp.openById(cfg.sheetId);
}

function isSuperAdminToken(token) {
  if (!token) return false;
  return getAppConfig().superTokens.includes(token.toString().trim().toUpperCase());
}

function isAdminToken(token) {
  if (!token) return false;
  const clean = token.toString().trim().toUpperCase();
  const cfg = getAppConfig();
  return cfg.adminTokens.includes(clean) || cfg.superTokens.includes(clean);
}

function resolveAdminName(token) {
  const cfg = getAppConfig();
  return isSuperAdminToken(token) ? cfg.superAdminName : cfg.adminName;
}

/**
* Menu Spreadsheet
*/
function onOpen() {
  SpreadsheetApp.getUi()
  .createMenu('AttendGeo Menu')
  .addItem('Sinkronisasi Data Sekarang', 'updateDataLamaMenu')
  .addToUi();
}

function updateDataLamaMenu() {
  const res = runUpdateDataLamaInternal();
  SpreadsheetApp.getUi().alert('Hasil Sinkronisasi:\n' + res.message);
}

function hitungJarak(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const p1 = lat1 * Math.PI/180;
  const p2 = lat2 * Math.PI/180;
  const dp = (lat2-lat1) * Math.PI/180;
  const dl = (lon2-lon1) * Math.PI/180;
  const a = Math.sin(dp/2) * Math.sin(dp/2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl/2) * Math.sin(dl/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

function calculateDurationRule(waktuMasukObj, waktuPulangObj, tipeLokasi, batasJamCustom) {
  const dayOfWeek = waktuMasukObj.getDay();
  let startLimitHour = 7;
  let startLimitMin = (dayOfWeek === 5) ? 0 : 30;
  if (batasJamCustom) {
    const parts = batasJamCustom.split(':');
    if (parts.length >= 2) {
      startLimitHour = parseInt(parts[0], 10);
      startLimitMin = parseInt(parts[1], 10);
    }
  }
  let startTarget = new Date(waktuMasukObj.getTime());
  startTarget.setHours(startLimitHour, startLimitMin, 0, 0);
  let endTarget = new Date(waktuMasukObj.getTime());
  endTarget.setHours(16, 0, 0, 0);
  let lateMins = 0;
  if (waktuMasukObj > startTarget) {
    lateMins = Math.floor((waktuMasukObj.getTime() - startTarget.getTime()) / 60000);
  }
  let earlyMins = 0;
  if (waktuPulangObj < endTarget) {
    earlyMins = Math.floor((endTarget.getTime() - waktuPulangObj.getTime()) / 60000);
  }
  let standardMins = (8 * 60) - lateMins - earlyMins;
  if (standardMins < 0) standardMins = 0;
  let isBedaHari = waktuPulangObj.getDate() !== waktuMasukObj.getDate();
  let overtimeMins = 0;
  if (waktuPulangObj > endTarget && tipeLokasi && tipeLokasi.includes('WFO') && !isBedaHari) {
    overtimeMins = Math.floor((waktuPulangObj.getTime() - endTarget.getTime()) / 60000);
  }
  let totalMins = standardMins + overtimeMins;
  let trueOvertime = totalMins - (8 * 60);
  let totalH = Math.floor(totalMins / 60);
  let totalM = totalMins % 60;
  let totalStr = `${totalH} Jam ${totalM} Menit`;
  if (trueOvertime > 0) {
    let otH = Math.floor(trueOvertime / 60);
    let otM = trueOvertime % 60;
    let otStr = otH > 0 ? (otM > 0 ? `${otH} Jam ${otM} Mnt` : `${otH} Jam`) : `${otM} Mnt`;
    // > 60 menit butuh persetujuan supervisor / admin
    if (trueOvertime > 60) {
      totalStr += ` (+Lembur ${otStr} [MENUNGGU_ACC])`;
    } else {
      totalStr += ` (+Lembur ${otStr})`;
    }
  }
  return totalStr;
}

/**
* Pembaruan Otomatis & Manual Data Sheets
*/
function updateDataLama(adminToken) {
  if (!isSuperAdminToken(adminToken)) return { success: false, message: 'Akses ditolak. Khusus Super Admin.' };
  return runUpdateDataLamaInternal();
}

function runUpdateDataLamaInternal() {
  try {
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    if (!sheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };
    const startRow = 2;
    const numRows = sheet.getLastRow() - 1;
    if (numRows < 1) return { success: true, message: 'Data presensi sudah up-to-date.' };
    const data = sheet.getRange(startRow, 1, numRows, sheet.getLastColumn()).getValues();
    let durasiBaruArray = [];
    let updatedCount = 0;
    for (let i = 0; i < data.length; i++) {
      let waktuMasuk = data[i][0];
      let waktuPulang = data[i][6];
      let durasiLama = data[i][9] ? data[i][9].toString() : '';
      let tipeLokasi = data[i][10] ? data[i][10].toString().trim() : (data[i][11] ? data[i][11].toString().trim() : 'WFO');
      if (waktuMasuk && waktuPulang && waktuPulang.toString().trim() !== "") {
        let dMasuk = waktuMasuk instanceof Date ? waktuMasuk : new Date(waktuMasuk);
        let dPulang = waktuPulang instanceof Date ? waktuPulang : new Date(waktuPulang);
        if (!isNaN(dMasuk.getTime()) && !isNaN(dPulang.getTime())) {
          let newDurasi = calculateDurationRule(dMasuk, dPulang, tipeLokasi);
          // Jika sebelumnya sudah disetujui atau ditolak, pertahankan!
          if (!durasiLama.includes('[MENUNGGU_ACC]') && durasiLama.includes('(+Lembur')) {
            newDurasi = newDurasi.replace(' [MENUNGGU_ACC]', '').replace('[MENUNGGU_ACC]', '').trim();
          } else if (durasiLama.includes('[LEMBUR_DITOLAK]')) {
            newDurasi = newDurasi.replace('[MENUNGGU_ACC]', '[LEMBUR_DITOLAK]');
          }
          durasiBaruArray.push([newDurasi]);
          updatedCount++;
        } else {
          durasiBaruArray.push([durasiLama]);
        }
      } else {
        durasiBaruArray.push([durasiLama]);
      }
    }
    if (durasiBaruArray.length > 0) {
      sheet.getRange(startRow, 10, durasiBaruArray.length, 1).setValues(durasiBaruArray);
    }
    return { success: true, message: `${updatedCount} baris data presensi berhasil disinkronkan.` };
  } catch (e) {
    return { success: false, message: e.message };
  }
}

function doGet(e) {
  setupSystem();
  let template = HtmlService.createTemplateFromFile('Index');
  template.scriptUrl = ScriptApp.getService().getUrl();
  template.initToken = (e && e.parameter) ? (e.parameter.token || '') : '';
  return template.evaluate()
  .setTitle('AttendGeo • Sistem Presensi GPS')
  .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
  .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function setupSystem() {
  const ss = getSpreadsheetSafe();
  let userSheet = ss.getSheetByName('Data_User');
  if (!userSheet) {
    userSheet = ss.insertSheet('Data_User');
    userSheet.appendRow(['Token', 'Nama']);
  }
  let presensiSheet = ss.getSheetByName('Presensi');
  if (!presensiSheet) {
    presensiSheet = ss.insertSheet('Presensi');
    presensiSheet.appendRow([
      'Waktu Masuk', 'Token', 'Nama', 'Link Foto Masuk', 'Preview Foto Masuk',
      'Status Masuk', 'Waktu Pulang', 'Link Foto Pulang', 'Preview Foto Pulang',
      'Durasi Kerja', 'Lokasi Masuk', 'Lokasi Pulang', 'Link Maps Masuk', 'Link Maps Pulang'
    ]);
  } else {
    const lastCol = presensiSheet.getLastColumn();
    if (lastCol < 14) {
      presensiSheet.getRange(1, 11).setValue('Lokasi Masuk');
      presensiSheet.getRange(1, 12).setValue('Lokasi Pulang');
      presensiSheet.getRange(1, 13).setValue('Link Maps Masuk');
      presensiSheet.getRange(1, 14).setValue('Link Maps Pulang');
    }
  }
  let jadwalSheet = ss.getSheetByName('Jadwal_Khusus');
  if (!jadwalSheet) {
    jadwalSheet = ss.insertSheet('Jadwal_Khusus');
    jadwalSheet.appendRow(['Tanggal', 'Token', 'Nama', 'BatasJam', 'PaksaWFO', 'Keterangan', 'DibuatOleh']);
  }
  let koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
  if (!koreksiSheet) {
    koreksiSheet = ss.insertSheet('Koreksi_Presensi');
    koreksiSheet.appendRow([
      'Timestamp', 'Token', 'Nama', 'Tanggal', 'RowIndexPresensi',
      'JamMasukLama', 'JamMasukBaru', 'JamPulangLama', 'JamPulangBaru',
      'Alasan', 'Status', 'DitinjauOleh'
    ]);
  }
}

function validateToken(token) {
  try {
    const inputToken = token.toString().trim().toUpperCase();
    if (isSuperAdminToken(inputToken)) return { valid: true, nama: resolveAdminName(inputToken), isAdmin: true, isSuperAdmin: true };
    if (isAdminToken(inputToken)) return { valid: true, nama: resolveAdminName(inputToken), isAdmin: true, isSuperAdmin: false };
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Data_User');
    if (!sheet) return { valid: false, message: 'Sheet Data_User tidak ditemukan.' };
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] && data[i][0].toString().trim().toUpperCase() === inputToken) {
        return { valid: true, nama: data[i][1], isAdmin: false, isSuperAdmin: false };
      }
    }
    return { valid: false, message: 'ID Pengguna / Token tidak terdaftar di sistem presensi.' };
  } catch (e) {
    return { valid: false, message: 'Terjadi kesalahan: ' + e.message };
  }
}

function checkPendingBatalCheckout(ss, token, todayStr) {
  try {
    const koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
    if (!koreksiSheet) return false;
    const lastRow = koreksiSheet.getLastRow();
    if (lastRow < 2) return false;
    const startRow = Math.max(2, lastRow - 30);
    const data = koreksiSheet.getRange(startRow, 1, lastRow - startRow + 1, 11).getValues();
    const cleanToken = token.toString().trim().toUpperCase();
    for (let i = data.length - 1; i >= 0; i--) {
      let rowToken = data[i][1] ? data[i][1].toString().trim().toUpperCase() : '';
      let rowTgl = formatDateToDDMMYYYY(data[i][3]);
      let rowStatus = data[i][10] ? data[i][10].toString() : '';
      let rowJamPulangBaru = data[i][8] ? data[i][8].toString() : '';
      let rowAlasan = data[i][9] ? data[i][9].toString() : '';
      if (rowToken === cleanToken && rowTgl === todayStr && rowStatus === 'Menunggu Persetujuan') {
        if (rowJamPulangBaru === '[BATAL CHECKOUT]' || rowAlasan.includes('[PERMOHONAN BATAL CHECKOUT]')) {
          return true;
        }
      }
    }
    return false;
  } catch (e) {
    return false;
  }
}

function getTodayStatus(token) {
  try {
    const inputToken = token.toString().trim().toUpperCase();
    if (isAdminToken(inputToken)) return { status: 'admin' };
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    if (!sheet) return { status: 'belum_masuk' };
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return { status: 'belum_masuk' };
    const startRow = Math.max(2, lastRow - 100);
    const numRows = lastRow - startRow + 1;
    const data = sheet.getRange(startRow, 1, numRows, 7).getValues();
    const now = new Date();
    const todayStr = Utilities.formatDate(now, "Asia/Jakarta", "dd-MM-yyyy");
    const dayOfWeek = parseInt(Utilities.formatDate(now, "Asia/Jakarta", "u"), 10);
    const jamMenitSekarang = Utilities.formatDate(now, "Asia/Jakarta", "HH:mm");

    let batasJam = (dayOfWeek === 5) ? "07:00" : "07:30";
    const aturanKhusus = getDispensasiRule(inputToken, todayStr);
    if (aturanKhusus && aturanKhusus.batasJam) {
      batasJam = aturanKhusus.batasJam;
    }
    const canSelfCancel = (jamMenitSekarang <= batasJam);

    for (let i = numRows - 1; i >= 0; i--) {
      let valWaktu = data[i][0];
      if (!valWaktu) continue;
      let rowDateObj = valWaktu instanceof Date ? valWaktu : new Date(valWaktu.toString());
      if (isNaN(rowDateObj.getTime())) continue;
      const rowWaktuStr = Utilities.formatDate(rowDateObj, "Asia/Jakarta", "dd-MM-yyyy");
      const rowToken = data[i][1].toString().trim().toUpperCase();
      if (rowToken === inputToken && rowWaktuStr === todayStr) {
        let statusMasuk = data[i][5] ? data[i][5].toString().trim() : '';
        if (statusMasuk === 'Sakit' || statusMasuk === 'Izin') {
          let isPendingBatal = checkPendingBatalCheckout(ss, inputToken, todayStr);
          return {
            status: 'sudah_pulang',
            isSakitIzin: true,
            statusIzin: statusMasuk,
            canSelfCancel: canSelfCancel,
            batasJam: batasJam,
            waktuPulang: statusMasuk,
            rowIndex: startRow + i,
            isPendingBatal: isPendingBatal
          };
        }
        if (data[i][6] && data[i][6].toString().trim() !== "") {
          let waktuPulangStr = formatTimeToHHMM(data[i][6]);
          let isPendingBatal = checkPendingBatalCheckout(ss, inputToken, todayStr);
          return {
            status: 'sudah_pulang',
            canSelfCancel: canSelfCancel,
            batasJam: batasJam,
            waktuPulang: waktuPulangStr,
            rowIndex: startRow + i,
            isPendingBatal: isPendingBatal
          };
        } else {
          let lokasiMasuk = (sheet.getRange(startRow + i, 11).getValue() || "WFO").toString().trim();
          return {
            status: 'sudah_masuk',
            lokasi: lokasiMasuk,
            rowIndex: startRow + i
          };
        }
      }
    }
    return { status: 'belum_masuk' };
  } catch (e) {
    return { status: 'belum_masuk' };
  }
}

/**
* Mengambil Daftar Anggota Tim Real-Time
*/
function getUserList() {
  try {
    CacheService.getScriptCache().remove('USER_LIST');
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Data_User');
    if (!sheet) return [];
    const data = sheet.getDataRange().getValues();
    let users = [];
    for (let i = 1; i < data.length; i++) {
      let token = data[i][0] ? data[i][0].toString().trim() : '';
      let nama = data[i][1] ? data[i][1].toString().trim() : '';
      if (token !== '' && nama !== '') {
        users.push({ token: token, nama: nama });
      }
    }
    return users;
  } catch(e) {
    return [];
  }
}

function getDispensasiRule(token, todayDateStr) {
  try {
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Jadwal_Khusus');
    if (!sheet) return null;
    const data = sheet.getDataRange().getValues();
    const cleanToken = token.toString().trim().toUpperCase();
    for (let i = 1; i < data.length; i++) {
      let rowTgl = data[i][0] instanceof Date ? Utilities.formatDate(data[i][0], "Asia/Jakarta", "dd-MM-yyyy") : data[i][0].toString().trim();
      let rowToken = data[i][1].toString().trim().toUpperCase();
      if (rowTgl === todayDateStr && rowToken === cleanToken) {
        return {
          batasJam: data[i][3] ? data[i][3].toString().trim() : null,
          paksaWfo: data[i][4] === true || data[i][4].toString().toUpperCase() === 'TRUE',
          keterangan: data[i][5] ? data[i][5].toString() : ''
        };
      }
    }
    return null;
  } catch (e) { return null; }
}

function getHistoryData(token, timeFilter, extraParam, accountFilter) {
  try {
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    if (!sheet) return [];
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];

    let startRow = 2;
    if (timeFilter === 'today') {
      startRow = Math.max(2, lastRow - 120);
    } else if (timeFilter === 'week') {
      startRow = Math.max(2, lastRow - 400);
    } else if (timeFilter === 'month') {
      startRow = Math.max(2, lastRow - 1200);
    }
    const numRows = lastRow - startRow + 1;
    const data = sheet.getRange(startRow, 1, numRows, 14).getValues();
    let historyList = [];
    const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const now = new Date();
    
    // Fast native date numbers for comparison
    const todayD = now.getDate();
    const todayM = now.getMonth();
    const todayY = now.getFullYear();

    let startOfWeek = new Date(todayY, todayM, todayD);
    startOfWeek.setDate(todayD - (now.getDay() === 0 ? 6 : now.getDay() - 1));
    startOfWeek.setHours(0, 0, 0, 0);
    let endOfWeek = new Date(todayY, todayM, todayD, 23, 59, 59, 999);

    let specD = null, specM = null, specY = null;
    if (timeFilter === 'specific-date' && extraParam) {
      let p = extraParam.split('-');
      if (p.length === 3) {
        specY = parseInt(p[0], 10);
        specM = parseInt(p[1], 10) - 1;
        specD = parseInt(p[2], 10);
      }
    } else if (timeFilter === 'specific-month' && extraParam) {
      let p = extraParam.split('-');
      if (p.length === 2) {
        specY = parseInt(p[0], 10);
        specM = parseInt(p[1], 10) - 1;
      }
    }

    let targetToken = isAdminToken(token) ? (accountFilter || 'all') : token;
    let targetTokenUpper = (targetToken !== 'all') ? targetToken.toString().trim().toUpperCase() : '';

    for (let i = numRows - 1; i >= 0; i--) {
      let valWaktuMasuk = data[i][0];
      if (!valWaktuMasuk) continue;

      // Fast Token Check first
      const rowToken = data[i][1] ? data[i][1].toString().trim().toUpperCase() : "";
      if (targetTokenUpper && rowToken !== targetTokenUpper) continue;

      let rowDateObj = valWaktuMasuk instanceof Date ? valWaktuMasuk : new Date(valWaktuMasuk.toString());
      if (isNaN(rowDateObj.getTime())) continue;

      // Fast native date comparison
      const rY = rowDateObj.getFullYear();
      const rM = rowDateObj.getMonth();
      const rD = rowDateObj.getDate();

      let keep = false;
      if (timeFilter === 'all') {
        keep = true;
      } else if (timeFilter === 'today') {
        keep = (rD === todayD && rM === todayM && rY === todayY);
      } else if (timeFilter === 'week') {
        let compDate = new Date(rY, rM, rD);
        keep = (compDate >= startOfWeek && compDate <= endOfWeek);
      } else if (timeFilter === 'month') {
        keep = (rM === todayM && rY === todayY);
      } else if (timeFilter === 'specific-date' && specD !== null) {
        keep = (rD === specD && rM === specM && rY === specY);
      } else if (timeFilter === 'specific-month' && specM !== null) {
        keep = (rM === specM && rY === specY);
      }

      if (!keep) continue;

      // Only format strings for matched rows
      const rowWaktuMasuk = Utilities.formatDate(rowDateObj, "Asia/Jakarta", "dd-MM-yyyy HH:mm:ss");
      const rowNama = data[i][2] ? data[i][2].toString() : "";
      const rowLink = data[i][3] ? data[i][3].toString() : "";
      const rawStatus = data[i][5] ? data[i][5].toString() : 'Tepat Waktu';
      const rowStatus = rawStatus === 'Telat' ? 'Terlambat' : rawStatus;

      let valWaktuPulang = data[i][6];
      let rowWaktuPulang = "-";
      let pulangDateObj = null;
      if (valWaktuPulang) {
        pulangDateObj = valWaktuPulang instanceof Date ? valWaktuPulang : new Date(valWaktuPulang.toString());
        if (!isNaN(pulangDateObj.getTime())) {
          rowWaktuPulang = Utilities.formatDate(pulangDateObj, "Asia/Jakarta", "dd-MM-yyyy HH:mm:ss");
        }
      }

      const rowLokasiMasuk = (data[i].length > 10 && data[i][10]) ? data[i][10].toString() : '-';
      const rowLokasiPulang = (data[i].length > 11 && data[i][11]) ? data[i][11].toString() : '-';
      const rowMapsMasuk = (data[i].length > 12 && data[i][12]) ? data[i][12].toString() : '#';
      const rowMapsPulang = (data[i].length > 13 && data[i][13]) ? data[i][13].toString() : '#';

      let rowDurasi = data[i][9] ? data[i][9].toString() : '-';
      if (rowStatus === 'Sakit' || rowStatus === 'Izin') {
        rowDurasi = '-';
      } else if (pulangDateObj && (!rowDurasi || rowDurasi === '-' || rowDurasi.includes('NaN'))) {
        rowDurasi = calculateDurationRule(rowDateObj, pulangDateObj, rowLokasiMasuk);
      }

      let hariStr = dayNames[rowDateObj.getDay()];
      let photoUrl = "";
      if (rowLink) {
        const match = rowLink.match(/[-\w]{25,}/);
        if (match) photoUrl = "https://drive.google.com/thumbnail?id=" + match[0] + "&sz=w200";
      }

      historyList.push({
        rowIndex: startRow + i,
        hari: hariStr,
        waktuMasuk: rowWaktuMasuk,
        waktuPulang: rowWaktuPulang,
        durasi: rowDurasi,
        nim: rowToken,
        nama: rowNama,
        status: rowStatus,
        lokasi: rowLokasiMasuk,
        maps: rowMapsMasuk,
        lokasiPulang: rowLokasiPulang,
        mapsPulang: rowMapsPulang,
        originalLink: rowLink,
        photo: photoUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(rowNama)}&background=005b94&color=fff&bold=true`
      });
    }
    return historyList;
  } catch (e) { return []; }
}

function getOrCreateFolder(name) {
  const folders = DriveApp.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(name);
}

function processAttendance(token, nama, imageBase64, lat, lon, kategoriPresensi, keterangan) {
  try {
    if (!imageBase64 || imageBase64.indexOf(',') === -1) return { success: false, message: 'Data foto tidak valid.' };
    const now = new Date();
    const dayOfWeek = parseInt(Utilities.formatDate(now, "Asia/Jakarta", "u"));
    if (dayOfWeek === 6 || dayOfWeek === 7) return { success: false, message: 'Hari Libur! Presensi hanya untuk Senin - Jumat.' };
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    const todayStr = Utilities.formatDate(now, "Asia/Jakarta", "dd-MM-yyyy");
    const waktuFormat = Utilities.formatDate(now, "Asia/Jakarta", "dd-MM-yyyy HH:mm:ss");
    const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const namaHari = dayNames[dayOfWeek === 7 ? 0 : dayOfWeek];
    const lastRow = sheet.getLastRow();
    let rowIndexToUpdate = -1;
    let waktuMasukDateObj = null;
    let kategori = (kategoriPresensi || 'Hadir').toString().trim();
    if (kategori !== 'Sakit' && kategori !== 'Izin') {
      kategori = 'Hadir';
    }

    if (lastRow >= 2) {
      const startRow = Math.max(2, lastRow - 100);
      const numRows = lastRow - startRow + 1;
      const dataPresensi = sheet.getRange(startRow, 1, numRows, 7).getValues();
      for (let i = numRows - 1; i >= 0; i--) {
        let valWaktu = dataPresensi[i][0];
        if (!valWaktu) continue;
        let rowDateObj = valWaktu instanceof Date ? valWaktu : new Date(valWaktu.toString());
        if (isNaN(rowDateObj.getTime())) continue;
        const rowWaktuStr = Utilities.formatDate(rowDateObj, "Asia/Jakarta", "dd-MM-yyyy");
        const rowToken = dataPresensi[i][1].toString().trim().toUpperCase();
        if (rowToken === token.toString().trim().toUpperCase() && rowWaktuStr === todayStr) {
          let statusMasukLama = dataPresensi[i][5] ? dataPresensi[i][5].toString().trim() : '';
          if (statusMasukLama === 'Sakit' || statusMasukLama === 'Izin') {
            return { success: false, message: 'Anda sudah melakukan presensi ' + statusMasukLama + ' hari ini!' };
          }
          if (dataPresensi[i][6] && dataPresensi[i][6].toString().trim() !== "") {
            return { success: false, message: 'Anda sudah menyelesaikan presensi masuk dan pulang hari ini!' };
          } else {
            rowIndexToUpdate = startRow + i;
            waktuMasukDateObj = rowDateObj;
            break;
          }
        }
      }
    }

    const folder = getOrCreateFolder("Foto_Presensi");
    const data = imageBase64.split(',')[1];
    const aturanKhusus = getDispensasiRule(token, todayStr);

    if (rowIndexToUpdate !== -1) {
      // PRESENSI PULANG
      if (kategori === 'Sakit' || kategori === 'Izin') {
        return { success: false, message: 'Anda sudah melakukan presensi Masuk hari ini. Pengubahan ke Sakit/Izin harus melalui persetujuan Supervisor.' };
      }
      const fileName = token + '_PULANG_' + now.getTime() + '.jpg';
      const blob = Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', fileName);
      const file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const fileId = file.getId();
      const imageFormula = `=IMAGE("https://drive.google.com/thumbnail?id=${fileId}&sz=w800")`;

      const targetRowData = sheet.getRange(rowIndexToUpdate, 11, 1, 3).getValues()[0];
      const lokasiMasuk = targetRowData[0] || "WFO";
      const mapsMasuk = targetRowData[2] || "";
      const tipeLokasiPulang = lokasiMasuk;
      const mapsLinkPulang = "-";
      const durasiStr = calculateDurationRule(waktuMasukDateObj, now, tipeLokasiPulang, aturanKhusus ? aturanKhusus.batasJam : null);
      sheet.getRange(rowIndexToUpdate, 7, 1, 8).setValues([[
          waktuFormat,
          file.getUrl(),
          imageFormula,
          durasiStr,
          lokasiMasuk,
          tipeLokasiPulang,
          mapsMasuk,
          mapsLinkPulang
        ]]);
      return {
        success: true,
        tipe: 'pulang',
        waktu: waktuFormat,
        hari: namaHari,
        nama: nama,
        nim: token,
        durasi: durasiStr
      };
    } else {
      // JIKA KATEGORI SAKIT ATAU IZIN (Bebas Jam Berapa Saja, Bebas GPS, Status Bukan Terlambat/Tepat Waktu)
      if (kategori === 'Sakit' || kategori === 'Izin') {
        const fileName = token + '_' + kategori.toUpperCase() + '_' + now.getTime() + '.jpg';
        const blob = Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', fileName);
        const file = folder.createFile(blob);
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        const fileId = file.getId();
        const imageFormula = `=IMAGE("https://drive.google.com/thumbnail?id=${fileId}&sz=w800")`;

        let statusPresensi = kategori;
        let ketBersih = keterangan ? keterangan.toString().trim() : '';
        let lokasiMasukStr = ketBersih ? (statusPresensi + ' (' + ketBersih + ')') : statusPresensi;
        let mapsLink = (lat && lon) ? `https://www.google.com/maps?q=${lat},${lon}` : '-';

        sheet.appendRow([
          waktuFormat, token, nama, file.getUrl(), imageFormula,
          statusPresensi, "-", "-", "-", "-",
          lokasiMasukStr, "-", mapsLink, "-"
        ]);
        sheet.setRowHeight(sheet.getLastRow(), 100);

        return {
          success: true,
          tipe: 'izin_sakit',
          kategori: statusPresensi,
          waktu: waktuFormat,
          hari: namaHari,
          nama: nama,
          nim: token,
          status: statusPresensi,
          lokasi: lokasiMasukStr,
          jarak: 0,
          mapsLink: mapsLink
        };
      }

      // PRESENSI MASUK NORMAL (HADIR)
      const fileName = token + '_MASUK_' + now.getTime() + '.jpg';
      const blob = Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', fileName);
      const file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const fileId = file.getId();
      const imageFormula = `=IMAGE("https://drive.google.com/thumbnail?id=${fileId}&sz=w800")`;

      let tipeLokasi = 'WFH';
      let jarakPembulatan = 99999;
      let mapsLink = '#';
      if (lat && lon) {
        const cfg = getAppConfig();
        const jarakAsli = hitungJarak(lat, lon, cfg.officeLat, cfg.officeLon);
        jarakPembulatan = Math.round(jarakAsli);
        tipeLokasi = jarakPembulatan <= cfg.maxRadiusMeter ? 'WFO' : 'WFH';
        mapsLink = `https://www.google.com/maps?q=${lat},${lon}`;
      }
      if (aturanKhusus && aturanKhusus.paksaWfo) {
        tipeLokasi = 'WFO';
      }
      const jamMenitStr = Utilities.formatDate(now, "Asia/Jakarta", "HH:mm");
      let batasJam = (dayOfWeek === 5) ? "07:00" : "07:30";
      if (aturanKhusus && aturanKhusus.batasJam) {
        batasJam = aturanKhusus.batasJam;
      }
      let statusPresensi = jamMenitStr > batasJam ? "Terlambat" : "Tepat Waktu";
      sheet.appendRow([waktuFormat, token, nama, file.getUrl(), imageFormula, statusPresensi, "", "", "", "", tipeLokasi, "", mapsLink, ""]);
      sheet.setRowHeight(sheet.getLastRow(), 100);
      return {
        success: true,
        tipe: 'masuk',
        waktu: waktuFormat,
        hari: namaHari,
        nama: nama,
        nim: token,
        status: statusPresensi,
        lokasi: tipeLokasi,
        jarak: jarakPembulatan,
        mapsLink: mapsLink
      };
    }
  } catch (e) {
    return { success: false, message: 'Gagal memproses: ' + e.message };
  }
}

function ubahKeWFO(rowIndex, adminToken) {
  return ubahTipeLokasi(rowIndex, 'WFO', adminToken);
}

function ubahKeWFH(rowIndex, adminToken) {
  return ubahTipeLokasi(rowIndex, 'WFH', adminToken);
}

function ubahTipeLokasi(rowIndex, targetLokasi, adminToken) {
  try {
    if (!isAdminToken(adminToken)) return { success: false, message: 'Akses ditolak. Khusus Admin.' };
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    if (!sheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };
    const lokasiClean = (targetLokasi === 'WFH') ? 'WFH' : 'WFO';
    sheet.getRange(rowIndex, 11).setValue(lokasiClean);
    sheet.getRange(rowIndex, 12).setValue(lokasiClean);
    const rowData = sheet.getRange(rowIndex, 1, 1, 10).getValues()[0];
    const waktuMasuk = rowData[0];
    const waktuPulang = rowData[6];
    let newDurasi = '-';
    if (waktuMasuk && waktuPulang && waktuPulang.toString().trim() !== "") {
      let dMasuk = waktuMasuk instanceof Date ? waktuMasuk : new Date(waktuMasuk);
      let dPulang = waktuPulang instanceof Date ? waktuPulang : new Date(waktuPulang);
      if (!isNaN(dMasuk.getTime()) && !isNaN(dPulang.getTime())) {
        newDurasi = calculateDurationRule(dMasuk, dPulang, lokasiClean);
        sheet.getRange(rowIndex, 10).setValue(newDurasi);
      }
    }
    return {
      success: true,
      message: 'Status lokasi berhasil diubah ke ' + lokasiClean + '.',
      newLokasi: lokasiClean,
      newDurasi: newDurasi
    };
  } catch (e) {
    return { success: false, message: e.message };
  }
}

function accLembur(rowIndex, aksi, adminToken) {
  try {
    if (!isAdminToken(adminToken)) return { success: false, message: 'Akses ditolak. Khusus Admin.' };
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    if (!sheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };
    let durasiLama = sheet.getRange(rowIndex, 10).getValue().toString();
    let durasiBaru = durasiLama;
    if (aksi === 'setujui') {
      durasiBaru = durasiLama.replace(' [MENUNGGU_ACC]', '').replace('[MENUNGGU_ACC]', '').trim();
    } else {
      durasiBaru = durasiLama.replace('[MENUNGGU_ACC]', '[LEMBUR_DITOLAK]').trim();
    }
    sheet.getRange(rowIndex, 10).setValue(durasiBaru);
    return { success: true, message: `Lembur berhasil ${aksi === 'setujui' ? 'disetujui' : 'ditolak'}.` };
  } catch (e) {
    return { success: false, message: e.message };
  }
}

function simpanDispensasi(token, tanggal, batasJam, paksaWfo, keterangan, mentorNama, adminToken) {
  try {
    if (!isAdminToken(adminToken)) return { success: false, message: 'Akses ditolak. Khusus Admin.' };
    const ss = getSpreadsheetSafe();
    let sheet = ss.getSheetByName('Jadwal_Khusus');
    if (!sheet) {
      sheet = ss.insertSheet('Jadwal_Khusus');
      sheet.appendRow(['Tanggal', 'Token', 'Nama', 'BatasJam', 'PaksaWFO', 'Keterangan', 'DibuatOleh']);
    }
    let p = tanggal.split('-');
    let formattedDate = `${p[2]}-${p[1]}-${p[0]}`;
    let userList = getUserList();
    let namaUser = token;
    for (let u of userList) {
      if (u.token.toUpperCase() === token.toString().trim().toUpperCase()) {
        namaUser = u.nama;
        break;
      }
    }
    sheet.appendRow([
      formattedDate,
      token.toString().trim().toUpperCase(),
      namaUser,
      batasJam || '07:30',
      paksaWfo === true,
      keterangan || '-',
      resolveAdminName(adminToken) || mentorNama || 'Admin'
    ]);
    return { success: true, message: 'Pengaturan jadwal khusus disimpan.' };
  } catch (e) {
    return { success: false, message: e.message };
  }
}

function getDaftarDispensasi() {
  try {
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Jadwal_Khusus');
    if (!sheet) return [];
    const data = sheet.getDataRange().getValues();
    let hasil = [];
    for (let i = data.length - 1; i >= 1; i--) {
      let tglStr = data[i][0] instanceof Date ? Utilities.formatDate(data[i][0], "Asia/Jakarta", "dd-MM-yyyy") : data[i][0].toString();
      hasil.push({
        rowIndex: i + 1,
        tanggal: tglStr,
        token: data[i][1].toString(),
        nama: data[i][2].toString(),
        batasJam: data[i][3].toString(),
        paksaWfo: data[i][4] === true || data[i][4].toString().toUpperCase() === 'TRUE',
        keterangan: data[i][5] ? data[i][5].toString() : '-',
        dibuatOleh: data[i][6] ? data[i][6].toString() : 'Admin'
      });
    }
    return hasil;
  } catch (e) { return []; }
}

function hapusDispensasi(rowIndex, adminToken) {
  try {
    if (!isAdminToken(adminToken)) return { success: false, message: 'Akses ditolak. Khusus Admin.' };
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Jadwal_Khusus');
    if (!sheet) return { success: false, message: 'Sheet tidak ditemukan.' };
    sheet.deleteRow(rowIndex);
    return { success: true, message: 'Dispensasi dihapus.' };
  } catch (e) {
    return { success: false, message: e.message };
  }
}


/**
 * SISTEM KOREKSI JAM PRESENSI (DUAL MODE: ANGGOTA TIM & ROLE ADMIN)
 */

function formatTimeToHHMM(val) {
  if (!val || val === '-' || val.toString().trim() === '') return '-';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '-';
    return Utilities.formatDate(val, 'Asia/Jakarta', 'HH:mm');
  }
  let s = val.toString().trim();
  let m = s.match(/(\d{1,2}):(\d{2})/);
  if (m) {
    let h = parseInt(m[1], 10);
    return (h < 10 ? '0' + h : '' + h) + ':' + m[2];
  }
  return '-';
}

function formatDateToDDMMYYYY(val) {
  if (!val || val === '-' || val.toString().trim() === '') return '-';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '-';
    return Utilities.formatDate(val, 'Asia/Jakarta', 'dd-MM-yyyy');
  }
  let s = val.toString().trim();
  let months = {'Jan': '01', 'Feb': '02', 'Mar': '03', 'Apr': '04', 'May': '05', 'Jun': '06',
                'Jul': '07', 'Aug': '08', 'Sep': '09', 'Oct': '10', 'Nov': '11', 'Dec': '12'};
  let mGmt = s.match(/([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})/);
  if (mGmt && months[mGmt[1]]) {
    let day = parseInt(mGmt[2], 10);
    return (day < 10 ? '0' + day : '' + day) + '-' + months[mGmt[1]] + '-' + mGmt[3];
  }
  let m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (m) {
    let d = parseInt(m[1], 10);
    let mo = parseInt(m[2], 10);
    return (d < 10 ? '0' + d : '' + d) + '-' + (mo < 10 ? '0' + mo : '' + mo) + '-' + m[3];
  }
  let dObj = new Date(s);
  if (!isNaN(dObj.getTime())) {
    return Utilities.formatDate(dObj, 'Asia/Jakarta', 'dd-MM-yyyy');
  }
  return s.split(' ')[0];
}

function safeParseDateString(val, fallbackTgl) {
  if (val) {
    if (val instanceof Date && !isNaN(val.getTime())) return new Date(val.getTime());
    let str = val.toString().trim();
    let m = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (m) {
      return new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10), m[4] ? parseInt(m[4], 10) : 0, m[5] ? parseInt(m[5], 10) : 0, m[6] ? parseInt(m[6], 10) : 0);
    }
    let mIso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (mIso) {
      return new Date(parseInt(mIso[1], 10), parseInt(mIso[2], 10) - 1, parseInt(mIso[3], 10), mIso[4] ? parseInt(mIso[4], 10) : 0, mIso[5] ? parseInt(mIso[5], 10) : 0, mIso[6] ? parseInt(mIso[6], 10) : 0);
    }
    let d = new Date(str);
    if (!isNaN(d.getTime())) return d;
  }
  if (fallbackTgl) {
    let tf = fallbackTgl.toString().trim();
    let m = tf.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
    if (m) {
      return new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10), 7, 30, 0);
    }
    let mIso = tf.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (mIso) {
      return new Date(parseInt(mIso[1], 10), parseInt(mIso[2], 10) - 1, parseInt(mIso[3], 10), 7, 30, 0);
    }
  }
  return new Date();
}

function applyCorrectionToPresensi(sheet, presensiRowIndex, tanggalStr, jamMasukFinal, jamPulangFinal) {
  const rowData = sheet.getRange(presensiRowIndex, 1, 1, 14).getValues()[0];
  let valMasuk = rowData[0];
  let token = rowData[1] ? rowData[1].toString().trim().toUpperCase() : '';
  let lokasiMasuk = (rowData[10] || 'WFO').toString().trim();
  
  let dMasuk = safeParseDateString(valMasuk, tanggalStr);
  let statusMasuk = rowData[5] ? rowData[5].toString() : 'Tepat Waktu';
  let waktuMasukFormatted = rowData[0] ? (rowData[0] instanceof Date ? Utilities.formatDate(rowData[0], 'Asia/Jakarta', 'dd-MM-yyyy HH:mm:ss') : rowData[0].toString()) : '';
  
  let cleanMasukFinal = formatTimeToHHMM(jamMasukFinal);
  if (cleanMasukFinal !== '-') {
    let parts = cleanMasukFinal.split(':');
    let h = parseInt(parts[0], 10);
    let m = parseInt(parts[1], 10);
    dMasuk.setHours(h, m, 0, 0);
    
    let tglStr = Utilities.formatDate(dMasuk, 'Asia/Jakarta', 'dd-MM-yyyy');
    let dayOfWeek = parseInt(Utilities.formatDate(dMasuk, 'Asia/Jakarta', 'u'), 10);
    let aturanKhusus = getDispensasiRule(token, tglStr);
    
    let batasJam = (dayOfWeek === 5) ? '07:00' : '07:30';
    if (aturanKhusus && aturanKhusus.batasJam) {
      batasJam = aturanKhusus.batasJam;
    }
    
    let jamMenit = (h < 10 ? '0' + h : '' + h) + ':' + (m < 10 ? '0' + m : '' + m);
    if (statusMasuk !== 'Sakit' && statusMasuk !== 'Izin') {
      statusMasuk = (jamMenit > batasJam) ? 'Terlambat' : 'Tepat Waktu';
    }
    waktuMasukFormatted = Utilities.formatDate(dMasuk, 'Asia/Jakarta', 'dd-MM-yyyy HH:mm:ss');
    
    sheet.getRange(presensiRowIndex, 1).setValue(waktuMasukFormatted);
    sheet.getRange(presensiRowIndex, 6).setValue(statusMasuk);
  }
  
  let waktuPulangFormatted = rowData[6] ? (rowData[6] instanceof Date ? Utilities.formatDate(rowData[6], 'Asia/Jakarta', 'dd-MM-yyyy HH:mm:ss') : rowData[6].toString()) : '-';
  let dPulang = null;
  if (rowData[6]) {
    dPulang = safeParseDateString(rowData[6], tanggalStr);
  }
  
  let cleanPulangFinal = formatTimeToHHMM(jamPulangFinal);
  if (cleanPulangFinal !== '-') {
    let parts = cleanPulangFinal.split(':');
    let h = parseInt(parts[0], 10);
    let m = parseInt(parts[1], 10);
    dPulang = new Date(dMasuk.getTime());
    dPulang.setHours(h, m, 0, 0);
    
    waktuPulangFormatted = Utilities.formatDate(dPulang, 'Asia/Jakarta', 'dd-MM-yyyy HH:mm:ss');
    sheet.getRange(presensiRowIndex, 7).setValue(waktuPulangFormatted);
    sheet.getRange(presensiRowIndex, 12).setValue(lokasiMasuk);
  }
  
  let durasiBaru = rowData[9] ? rowData[9].toString() : '-';
  if (dMasuk && dPulang && !isNaN(dPulang.getTime())) {
    let tglStr = Utilities.formatDate(dMasuk, 'Asia/Jakarta', 'dd-MM-yyyy');
    let aturanKhusus = getDispensasiRule(token, tglStr);
    durasiBaru = calculateDurationRule(dMasuk, dPulang, lokasiMasuk, aturanKhusus ? aturanKhusus.batasJam : null);
    sheet.getRange(presensiRowIndex, 10).setValue(durasiBaru);
  }
  
  return {
    waktuMasuk: waktuMasukFormatted,
    statusMasuk: statusMasuk,
    waktuPulang: waktuPulangFormatted,
    durasi: durasiBaru
  };
}

function ajukanKoreksi(token, presensiRowIndex, tanggalStr, jamMasukBaru, jamPulangBaru, alasan) {
  try {
    const ss = getSpreadsheetSafe();
    let koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
    if (!koreksiSheet) {
      setupSystem();
      koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
    }
    const presensiSheet = ss.getSheetByName('Presensi');
    if (!presensiSheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };
    
    const rowData = presensiSheet.getRange(presensiRowIndex, 1, 1, 10).getValues()[0];
    let valMasuk = rowData[0];
    let valPulang = rowData[6];
    let namaUser = rowData[2] ? rowData[2].toString() : token;
    
    let jamMasukLama = formatTimeToHHMM(valMasuk);
    let jamPulangLama = formatTimeToHHMM(valPulang);
    
    let cleanMasukBaru = formatTimeToHHMM(jamMasukBaru);
    let cleanPulangBaru = formatTimeToHHMM(jamPulangBaru);
    let cleanTanggal = formatDateToDDMMYYYY(tanggalStr);
    
    koreksiSheet.appendRow([
      Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd-MM-yyyy HH:mm:ss'),
      token.toString().trim().toUpperCase(),
      namaUser,
      "'" + cleanTanggal,
      presensiRowIndex,
      "'" + jamMasukLama,
      "'" + cleanMasukBaru,
      "'" + jamPulangLama,
      "'" + cleanPulangBaru,
      alasan || '-',
      'Menunggu Persetujuan',
      '-'
    ]);
    
    return { success: true, message: 'Pengajuan koreksi jam berhasil dikirim ke Admin.' };
  } catch(e) {
    return { success: false, message: 'Gagal mengajukan koreksi: ' + e.message };
  }
}

function getDaftarKoreksi(token) {
  try {
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Koreksi_Presensi');
    if (!sheet) return [];
    
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
    
    const data = sheet.getDataRange().getValues();
    let hasil = [];
    const isMentor = isAdminToken(token);
    const cleanToken = token ? token.toString().trim().toUpperCase() : '';
    
    for (let i = data.length - 1; i >= 1; i--) {
      let rowStatus = data[i][10] ? data[i][10].toString() : 'Menunggu Persetujuan';
      let rowToken = data[i][1] ? data[i][1].toString().trim().toUpperCase() : '';
      
      let tglClean = formatDateToDDMMYYYY(data[i][3]);
      let masukLamaClean = formatTimeToHHMM(data[i][5]);
      let rawPulangBaru = data[i][8] ? data[i][8].toString() : '';
      let rawAlasan = data[i][9] ? data[i][9].toString() : '';
      let isBatal = (rawPulangBaru === '[BATAL CHECKOUT]') || rawAlasan.includes('[PERMOHONAN BATAL CHECKOUT]');
      
      let masukBaruClean = isBatal ? '-' : formatTimeToHHMM(data[i][6]);
      let pulangLamaClean = formatTimeToHHMM(data[i][7]);
      let pulangBaruClean = isBatal ? '[BATAL CHECKOUT]' : formatTimeToHHMM(data[i][8]);
      
      if (isMentor) {
        if (rowStatus === 'Menunggu Persetujuan') {
          hasil.push({
            koreksiRowIndex: i + 1,
            timestamp: data[i][0] instanceof Date ? Utilities.formatDate(data[i][0], 'Asia/Jakarta', 'dd-MM-yyyy HH:mm') : data[i][0].toString(),
            token: rowToken,
            nama: data[i][2] ? data[i][2].toString() : '',
            tanggal: tglClean,
            presensiRowIndex: parseInt(data[i][4], 10),
            jamMasukLama: masukLamaClean,
            jamMasukBaru: masukBaruClean,
            jamPulangLama: pulangLamaClean,
            jamPulangBaru: pulangBaruClean,
            alasan: rawAlasan || '-',
            status: rowStatus,
            ditinjauOleh: data[i][11] ? data[i][11].toString() : '-',
            isBatalCheckout: isBatal
          });
        }
      } else {
        if (rowToken === cleanToken) {
          hasil.push({
            koreksiRowIndex: i + 1,
            tanggal: tglClean,
            presensiRowIndex: parseInt(data[i][4], 10),
            jamMasukBaru: masukBaruClean,
            jamPulangBaru: pulangBaruClean,
            status: rowStatus,
            isBatalCheckout: isBatal
          });
        }
      }
    }
    return hasil;
  } catch(e) {
    return [];
  }
}

function prosesKoreksi(koreksiRowIndex, presensiRowIndex, tanggalStr, jamMasukFinal, jamPulangFinal, aksi, mentorToken) {
  try {
    if (!isAdminToken(mentorToken)) return { success: false, message: 'Akses ditolak. Khusus Admin.' };
    
    const ss = getSpreadsheetSafe();
    const koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
    const presensiSheet = ss.getSheetByName('Presensi');
    if (!koreksiSheet || !presensiSheet) return { success: false, message: 'Sheet tidak ditemukan.' };
    
    let mentorNama = resolveAdminName(mentorToken);
    
    if (aksi === 'setujui') {
      let isBatalCheckout = (jamPulangFinal === '[BATAL CHECKOUT]');
      if (!isBatalCheckout) {
        let valAlasan = koreksiSheet.getRange(koreksiRowIndex, 10).getValue().toString();
        let valPulangBaru = koreksiSheet.getRange(koreksiRowIndex, 9).getValue().toString();
        if (valPulangBaru === '[BATAL CHECKOUT]' || valAlasan.includes('[PERMOHONAN BATAL')) {
          isBatalCheckout = true;
        }
      }

      if (isBatalCheckout) {
        let currentStatus = presensiSheet.getRange(presensiRowIndex, 6).getValue().toString().trim();
        if (currentStatus === 'Sakit' || currentStatus === 'Izin') {
          presensiSheet.deleteRow(presensiRowIndex);
          koreksiSheet.getRange(koreksiRowIndex, 11).setValue('Disetujui');
          koreksiSheet.getRange(koreksiRowIndex, 12).setValue(mentorNama);
          return {
            success: true,
            message: 'Permohonan batal status ' + currentStatus + ' disetujui. Pengguna dapat melakukan presensi ulang.',
            isDeleted: true
          };
        }

        presensiSheet.getRange(presensiRowIndex, 7).setValue('');
        presensiSheet.getRange(presensiRowIndex, 8).setValue('');
        presensiSheet.getRange(presensiRowIndex, 9).setValue('');
        presensiSheet.getRange(presensiRowIndex, 10).setValue('-');
        presensiSheet.getRange(presensiRowIndex, 12).setValue('');
        presensiSheet.getRange(presensiRowIndex, 14).setValue('');
        
        koreksiSheet.getRange(koreksiRowIndex, 11).setValue('Disetujui');
        koreksiSheet.getRange(koreksiRowIndex, 12).setValue(mentorNama);
        return {
          success: true,
          message: 'Permohonan batal check-out disetujui. Jam kerja anggota tim dilanjutkan.',
          updatedData: {
            waktuPulang: '-',
            durasi: '-'
          }
        };
      } else {
        const res = applyCorrectionToPresensi(presensiSheet, presensiRowIndex, tanggalStr, jamMasukFinal, jamPulangFinal);
        koreksiSheet.getRange(koreksiRowIndex, 11).setValue('Disetujui');
        koreksiSheet.getRange(koreksiRowIndex, 12).setValue(mentorNama);
        return {
          success: true,
          message: 'Koreksi jam berhasil disetujui & data presensi diperbarui.',
          updatedData: res
        };
      }
    } else {
      koreksiSheet.getRange(koreksiRowIndex, 11).setValue('Ditolak');
      koreksiSheet.getRange(koreksiRowIndex, 12).setValue(mentorNama);
      return { success: true, message: 'Pengajuan koreksi / pembatalan ditolak.' };
    }
  } catch(e) {
    return { success: false, message: 'Gagal memproses: ' + e.message };
  }
}

function editLangsungPresensi(presensiRowIndex, tanggalStr, jamMasukBaru, jamPulangBaru, mentorToken) {
  try {
    if (!isAdminToken(mentorToken)) return { success: false, message: 'Akses ditolak. Khusus Admin.' };
    const ss = getSpreadsheetSafe();
    const presensiSheet = ss.getSheetByName('Presensi');
    if (!presensiSheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };
    
    const res = applyCorrectionToPresensi(presensiSheet, presensiRowIndex, tanggalStr, jamMasukBaru, jamPulangBaru);
    return {
      success: true,
      message: 'Jam presensi berhasil diperbarui.',
      updatedData: res
    };
  } catch(e) {
    return { success: false, message: 'Gagal mengedit presensi: ' + e.message };
  }
}


/**
 * FITUR BATAL & ANULIR CHECK-OUT (MANDIRI & ROLE ADMIN)
 */

function batalCheckoutMandiri(token) {
  try {
    const inputToken = token.toString().trim().toUpperCase();
    const now = new Date();
    const dayOfWeek = parseInt(Utilities.formatDate(now, "Asia/Jakarta", "u"), 10);
    const jamMenitSekarang = Utilities.formatDate(now, "Asia/Jakarta", "HH:mm");
    const todayStr = Utilities.formatDate(now, "Asia/Jakarta", "dd-MM-yyyy");

    let batasJam = (dayOfWeek === 5) ? "07:00" : "07:30";
    const aturanKhusus = getDispensasiRule(inputToken, todayStr);
    if (aturanKhusus && aturanKhusus.batasJam) {
      batasJam = aturanKhusus.batasJam;
    }

    if (jamMenitSekarang > batasJam) {
      return {
        success: false,
        message: 'Waktu saat ini (' + jamMenitSekarang + ') telah melewati batas jam masuk (' + batasJam + '). Pembatalan check-out memerlukan persetujuan Admin.'
      };
    }

    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    if (!sheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };

    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return { success: false, message: 'Data presensi tidak ditemukan.' };

    const startRow = Math.max(2, lastRow - 100);
    const numRows = lastRow - startRow + 1;
    const data = sheet.getRange(startRow, 1, numRows, 7).getValues();

    let targetRow = -1;
    let statusMasukTarget = '';
    for (let i = numRows - 1; i >= 0; i--) {
      let valWaktu = data[i][0];
      if (!valWaktu) continue;
      let rowDateObj = valWaktu instanceof Date ? valWaktu : new Date(valWaktu.toString());
      if (isNaN(rowDateObj.getTime())) continue;
      const rowWaktuStr = Utilities.formatDate(rowDateObj, "Asia/Jakarta", "dd-MM-yyyy");
      const rowToken = data[i][1].toString().trim().toUpperCase();
      if (rowToken === inputToken && rowWaktuStr === todayStr) {
        targetRow = startRow + i;
        statusMasukTarget = data[i][5] ? data[i][5].toString().trim() : '';
        break;
      }
    }

    if (targetRow === -1) {
      return { success: false, message: 'Data presensi hari ini tidak ditemukan.' };
    }

    if (statusMasukTarget === 'Sakit' || statusMasukTarget === 'Izin') {
      sheet.deleteRow(targetRow);
      return {
        success: true,
        message: 'Status ' + statusMasukTarget + ' berhasil dibatalkan. Anda dapat melakukan presensi masuk sekarang.'
      };
    }

    // Kosongkan kolom pulang:
    // Kolom 7: Waktu Pulang, 8: Link Foto Pulang, 9: Preview Foto Pulang
    // Kolom 10: Durasi Kerja, 12: Lokasi Pulang, 14: Link Maps Pulang
    sheet.getRange(targetRow, 7).setValue('');
    sheet.getRange(targetRow, 8).setValue('');
    sheet.getRange(targetRow, 9).setValue('');
    sheet.getRange(targetRow, 10).setValue('-');
    sheet.getRange(targetRow, 12).setValue('');
    sheet.getRange(targetRow, 14).setValue('');

    return {
      success: true,
      message: 'Check-out berhasil dibatalkan. Status Anda kembali aktif masuk dan jam kerja berlanjut normal.'
    };
  } catch (e) {
    return { success: false, message: 'Gagal membatalkan check-out: ' + e.message };
  }
}

function ajukanBatalCheckout(token, alasan) {
  try {
    const inputToken = token.toString().trim().toUpperCase();
    const now = new Date();
    const todayStr = Utilities.formatDate(now, "Asia/Jakarta", "dd-MM-yyyy");

    const ss = getSpreadsheetSafe();
    let koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
    if (!koreksiSheet) {
      setupSystem();
      koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
    }
    const presensiSheet = ss.getSheetByName('Presensi');
    if (!presensiSheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };

    const lastRow = presensiSheet.getLastRow();
    if (lastRow < 2) return { success: false, message: 'Data presensi tidak ditemukan.' };

    const startRow = Math.max(2, lastRow - 100);
    const numRows = lastRow - startRow + 1;
    const data = presensiSheet.getRange(startRow, 1, numRows, 7).getValues();

    let targetRow = -1;
    let waktuMasukVal = null;
    let waktuPulangVal = null;
    let namaUser = token;
    let statusMasukTarget = '';

    for (let i = numRows - 1; i >= 0; i--) {
      let valWaktu = data[i][0];
      if (!valWaktu) continue;
      let rowDateObj = valWaktu instanceof Date ? valWaktu : new Date(valWaktu.toString());
      if (isNaN(rowDateObj.getTime())) continue;
      const rowWaktuStr = Utilities.formatDate(rowDateObj, "Asia/Jakarta", "dd-MM-yyyy");
      const rowToken = data[i][1].toString().trim().toUpperCase();
      if (rowToken === inputToken && rowWaktuStr === todayStr) {
        targetRow = startRow + i;
        waktuMasukVal = data[i][0];
        waktuPulangVal = data[i][6];
        statusMasukTarget = data[i][5] ? data[i][5].toString().trim() : '';
        namaUser = data[i][2] ? data[i][2].toString() : token;
        if (statusMasukTarget === 'Sakit' || statusMasukTarget === 'Izin') {
          waktuPulangVal = statusMasukTarget;
        }
        break;
      }
    }

    if (targetRow === -1 || !waktuPulangVal) {
      return { success: false, message: 'Anda belum tercatat presensi atau check-out hari ini.' };
    }

    let jamMasukLama = formatTimeToHHMM(waktuMasukVal);
    let jamPulangLama = (statusMasukTarget === 'Sakit' || statusMasukTarget === 'Izin') ? statusMasukTarget : formatTimeToHHMM(waktuPulangVal);
    let alasanPrefix = (statusMasukTarget === 'Sakit' || statusMasukTarget === 'Izin') ? ('[PERMOHONAN BATAL ' + statusMasukTarget.toUpperCase() + '] ') : '[PERMOHONAN BATAL CHECKOUT] ';

    koreksiSheet.appendRow([
      Utilities.formatDate(now, 'Asia/Jakarta', 'dd-MM-yyyy HH:mm:ss'),
      inputToken,
      namaUser,
      "'" + todayStr,
      targetRow,
      "'" + jamMasukLama,
      "'-",
      "'" + jamPulangLama,
      "'[BATAL CHECKOUT]",
      alasanPrefix + (alasan || 'Tidak sengaja presensi / check-out'),
      'Menunggu Persetujuan',
      '-'
    ]);

    return {
      success: true,
      message: 'Permohonan pembatalan berhasil dikirim ke Admin.'
    };
  } catch (e) {
    return { success: false, message: 'Gagal mengajukan permohonan: ' + e.message };
  }
}

function anulirCheckoutMentor(rowIndex, mentorToken) {
  try {
    if (!isAdminToken(mentorToken)) return { success: false, message: 'Akses ditolak. Khusus Admin.' };
    const ss = getSpreadsheetSafe();
    const sheet = ss.getSheetByName('Presensi');
    if (!sheet) return { success: false, message: 'Sheet Presensi tidak ditemukan.' };

    let statusRow = sheet.getRange(rowIndex, 6).getValue().toString().trim();
    let isSakitIzin = (statusRow === 'Sakit' || statusRow === 'Izin');

    if (isSakitIzin) {
      sheet.deleteRow(rowIndex);
    } else {
      sheet.getRange(rowIndex, 7).setValue('');
      sheet.getRange(rowIndex, 8).setValue('');
      sheet.getRange(rowIndex, 9).setValue('');
      sheet.getRange(rowIndex, 10).setValue('-');
      sheet.getRange(rowIndex, 12).setValue('');
      sheet.getRange(rowIndex, 14).setValue('');
    }

    let mentorNama = resolveAdminName(mentorToken);
    const koreksiSheet = ss.getSheetByName('Koreksi_Presensi');
    if (koreksiSheet) {
      const lastKoreksiRow = koreksiSheet.getLastRow();
      if (lastKoreksiRow >= 2) {
        const kData = koreksiSheet.getRange(2, 1, lastKoreksiRow - 1, 12).getValues();
        for (let k = 0; k < kData.length; k++) {
          let kPresensiRow = parseInt(kData[k][4], 10);
          let kStatus = kData[k][10] ? kData[k][10].toString() : '';
          let kJamPulangBaru = kData[k][8] ? kData[k][8].toString() : '';
          let kAlasan = kData[k][9] ? kData[k][9].toString() : '';
          if (kPresensiRow === rowIndex && kStatus === 'Menunggu Persetujuan' &&
              (kJamPulangBaru === '[BATAL CHECKOUT]' || kAlasan.includes('[PERMOHONAN BATAL'))) {
            koreksiSheet.getRange(k + 2, 11).setValue('Disetujui');
            koreksiSheet.getRange(k + 2, 12).setValue(mentorNama);
          }
        }
      }
    }

    return {
      success: true,
      message: isSakitIzin ? ('Presensi ' + statusRow + ' berhasil dibatalkan. Pengguna dapat melakukan presensi ulang.') : 'Check-out berhasil dianulir oleh mentor. Jam kerja anggota tim dilanjutkan.',
      isDeleted: isSakitIzin,
      updatedData: isSakitIzin ? null : {
        waktuPulang: '-',
        durasi: '-'
      }
    };
  } catch (e) {
    return { success: false, message: 'Gagal menganulir: ' + e.message };
  }
}