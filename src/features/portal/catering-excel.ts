import { getCurrentAppUser } from '@/features/auth/action-guards';

declare const ExcelJS: any;
declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const showToast: (msg: string, type?: string) => void;

interface DailyMealBucket {
  dateStr: string; // YYYY-MM-DD
  sang: number;
  trua: number;
  chieu: number;
  giaoVien: number;
  bgh: number;
  nhanVien: number;
  luuMau: number;
  huy: number;
  ghiChu: string;
  staff: Array<{
    full_name: string;
    job_title: string;
    work_days: number;
    shift_code?: string;
    meal_code?: string;
    has_meal_flags?: boolean;
  }>;
}

export interface CateringExcelOptions {
  siteCode?: string;
  siteName?: string;
  reportDate?: string;
  reporterName?: string;
  customerName?: string;
  customerTitle?: string;
  preferSaved?: boolean;
}

export interface CateringExcelBuildResult {
  blob: Blob;
  fileName: string;
  siteCode: string;
  siteName: string;
  reportDate: string;
  monthLabel: string;
  reporterName: string;
  dayCount: number;
  todayBucket: DailyMealBucket;
  monthTotals: {
    hsTotal: number;
    gvTotal: number;
    nvTotal: number;
    luuMauTotal: number;
    huyTotal: number;
  };
}

function resolveBcSiteInfo(opts?: CateringExcelOptions): { siteCode: string; siteName: string } {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const globalSel = document.getElementById('globalBranchSelect') as HTMLSelectElement | null;
  const bcSiteSel = document.getElementById('bcSite') as HTMLSelectElement | null;
  const rawCode = (
    opts?.siteCode ||
    globalSel?.value ||
    bcSiteSel?.value ||
    w.gCurrentUser?.assignedSite ||
    localStorage.getItem('orbit_user_site') ||
    ''
  ).trim();

  const match = rawCode.match(/\b([KD][0-9]{3}|R[0-9]{3})\b/i);
  const siteCode = match ? match[1].toUpperCase() : rawCode.toUpperCase();

  let siteName = (opts?.siteName || '').trim();
  if (!siteName && globalSel && globalSel.selectedOptions?.[0]?.textContent) {
    siteName = globalSel.selectedOptions[0].textContent.trim();
  }
  if ((!siteName || siteName.toLowerCase().includes('tất cả')) && bcSiteSel?.value) {
    siteName = bcSiteSel.value.trim();
  }
  if (!siteName) siteName = siteCode || 'A.Kitchen Site';

  // Friendly official site title for K004 Trường Thuận An
  if (siteCode === 'K004') {
    siteName = 'Trường Phổ Thông Nội Trú Liên cấp Tiểu Học và Trung Học Cơ Sở Thuận An';
  }

  return { siteCode, siteName };
}

function getNumVal(id: string): number {
  const el = document.getElementById(id) as HTMLInputElement | null;
  const n = parseFloat(el?.value || '0');
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function getAuthHeaders(): Record<string, string> {
  const user = getCurrentAppUser();
  const headers: Record<string, string> = {};
  if (user?.email) headers['X-User-Email'] = user.email;
  if (user?.role) headers['X-User-Role'] = user.role;
  return headers;
}

function parseDateToExcelDate(yyyyMmDd: string): Date {
  const parts = yyyyMmDd.split('-').map(Number);
  return new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
}

function formatDateVn(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function parseReportDataJson(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw)) || {};
  } catch {
    return {};
  }
}

function shiftCodeToMealMark(shiftCode?: string): string {
  const s = String(shiftCode || '').toUpperCase();
  if (s.includes('SANG') || s === 'CA_S') return 'S';
  if (s.includes('CHIEU') || s === 'CA_C') return 'C';
  return 'T';
}

function mergeMealMark(prev: string, add: string): string {
  const set = new Set<string>();
  (prev || '').toUpperCase().split('').forEach(ch => { if ('STC'.includes(ch)) set.add(ch); });
  (add || '').toUpperCase().split('').forEach(ch => { if ('STC'.includes(ch)) set.add(ch); });
  return ['S', 'T', 'C'].filter(ch => set.has(ch)).join('');
}

function extractMealCode(a: any): { mealCode: string; hasMealFlags: boolean } {
  if (!a || typeof a !== 'object') return { mealCode: '', hasMealFlags: false };
  const hasMealFlags =
    typeof a.meal_code === 'string' ||
    typeof a.meal_s === 'boolean' ||
    typeof a.meal_t === 'boolean' ||
    typeof a.meal_c === 'boolean';
  if (!hasMealFlags) return { mealCode: '', hasMealFlags: false };
  if (typeof a.meal_code === 'string') {
    return { mealCode: mergeMealMark('', a.meal_code), hasMealFlags: true };
  }
  const code = `${a.meal_s ? 'S' : ''}${a.meal_t ? 'T' : ''}${a.meal_c ? 'C' : ''}`;
  return { mealCode: code, hasMealFlags: true };
}

function collectCurrentFormBucket(reportDate: string): DailyMealBucket {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const sang = getNumVal('bcSang');
  const trua = getNumVal('bcTrua');
  const chieu = getNumVal('bcChieu');
  const giaoVien = getNumVal('bcGiaoVien');
  const nvMeals3 = getNumVal('bcNvSang') + getNumVal('bcNvTrua') + getNumVal('bcNvChieu');
  const nhanVien = nvMeals3 > 0 ? nvMeals3 : getNumVal('bcNhanVien');
  const luuMau = getNumVal('bcLuuMau') || getNumVal('bcLuuMauHub');
  const huy = getNumVal('bcHuy');
  const noteParts = [
    (document.getElementById('bcTinhTrangNVL') as HTMLTextAreaElement | null)?.value?.trim() || '',
    (document.getElementById('bcNguyenNhanDu') as HTMLInputElement | null)?.value?.trim() || ''
  ].filter(Boolean);
  const shiftCode = (document.getElementById('bcShiftSelect') as HTMLSelectElement | null)?.value || 'CA_HC';

  const staffRows: DailyMealBucket['staff'] = [];
  const tbody = document.getElementById('bcStaffTableBody');
  if (tbody) {
    tbody.querySelectorAll('tr').forEach(tr => {
      const tds = tr.querySelectorAll('td');
      const wdInput = tr.querySelector('input[data-staff-field="work_days"]') as HTMLInputElement | null;
      if (tds.length >= 4 && wdInput) {
        const fullName = (tds[2].textContent || '').trim();
        const jobTitle = (tds[3].textContent || '').trim();
        const workDays = Number(wdInput.value) || 0;
        const cbS = tr.querySelector('input[data-staff-meal="meal_s"]') as HTMLInputElement | null;
        const cbT = tr.querySelector('input[data-staff-meal="meal_t"]') as HTMLInputElement | null;
        const cbC = tr.querySelector('input[data-staff-meal="meal_c"]') as HTMLInputElement | null;
        const hasMealFlags = !!(cbS || cbT || cbC);
        const mealCode = hasMealFlags ? `${cbS?.checked ? 'S' : ''}${cbT?.checked ? 'T' : ''}${cbC?.checked ? 'C' : ''}` : '';
        if (fullName) {
          staffRows.push({
            full_name: fullName,
            job_title: jobTitle === '—' ? '' : jobTitle,
            work_days: workDays,
            shift_code: shiftCode,
            meal_code: mealCode,
            has_meal_flags: hasMealFlags
          });
        }
      }
    });
  } else if (Array.isArray(w.bcStaffRows)) {
    w.bcStaffRows.forEach((r: any) => {
      if (r?.full_name) {
        const { mealCode, hasMealFlags } = extractMealCode(r);
        staffRows.push({
          full_name: String(r.full_name),
          job_title: String(r.job_title || ''),
          work_days: Number(r.work_days) || 0,
          shift_code: shiftCode,
          meal_code: mealCode,
          has_meal_flags: hasMealFlags
        });
      }
    });
  }

  return {
    dateStr: reportDate,
    sang,
    trua,
    chieu,
    giaoVien,
    bgh: 0,
    nhanVien,
    luuMau,
    huy,
    ghiChu: noteParts.join(' | '),
    staff: staffRows
  };
}

function getReporterName(): string {
  const sel = (document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null)?.value || '';
  const other = (document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null)?.value?.trim() || '';
  const picked = sel === 'Khác' ? other : sel;
  if (picked) return picked;
  const user = getCurrentAppUser();
  return user?.fullName || user?.email || 'Quản lý Site';
}

export async function buildCateringSummaryExcel(opts?: CateringExcelOptions): Promise<CateringExcelBuildResult> {
  if (typeof ExcelJS === 'undefined' || !ExcelJS?.Workbook) {
    throw new Error('Thư viện ExcelJS chưa sẵn sàng. Vui lòng F5 tải lại trang.');
  }

  const { siteCode, siteName } = resolveBcSiteInfo(opts);
  if (!siteCode || siteCode === 'ALL') {
    throw new Error('Vui lòng chọn 1 Điểm bán (Site) cụ thể ở thanh trên cùng trước khi xuất file!');
  }

  const ngayInput = (opts?.reportDate || (document.getElementById('bcNgay') as HTMLInputElement | null)?.value || '').trim();
  const reportDate = /^\d{4}-\d{2}-\d{2}$/.test(ngayInput) ? ngayInput : new Date().toISOString().slice(0, 10);
  const activeMonth = reportDate.slice(0, 7); // YYYY-MM
  const [yrStr, moStr, ddStr] = reportDate.split('-');
  const monthLabel = `${moStr}/${yrStr}`;
  const reporterName = (opts?.reporterName || '').trim() || getReporterName();

  // 1. Fetch official template + saved reports + per-site customer/reporter defaults in parallel
  const [tplResp, rptResp, defResp] = await Promise.all([
    fetch('/templates/TH_suat_an_template.xlsx'),
    fetch(`/api/report?site=${encodeURIComponent(siteCode)}`, { headers: getAuthHeaders() }).catch(() => null),
    fetch(`/api/report/site-defaults?site=${encodeURIComponent(siteCode)}`, { headers: getAuthHeaders() }).catch(() => null)
  ]);

  let savedDefaults: { customerName?: string; customerTitle?: string; reporterName?: string } = {};
  if (defResp && defResp.ok) {
    const defJson = await defResp.json().catch(() => ({}));
    if (defJson?.data && typeof defJson.data === 'object') {
      savedDefaults = defJson.data;
    }
  }
  const formCustomerName = (document.getElementById('bcKhachHangTen') as HTMLInputElement | null)?.value?.trim() || '';
  const formCustomerTitle = (document.getElementById('bcKhachHangChucVu') as HTMLInputElement | null)?.value?.trim() || '';
  const finalCustomerName = (opts?.customerName || '').trim() || (!opts?.preferSaved ? formCustomerName : '') || (savedDefaults.customerName || '').trim() || formCustomerName;
  const finalCustomerTitle = (opts?.customerTitle || '').trim() || (!opts?.preferSaved ? formCustomerTitle : '') || (savedDefaults.customerTitle || '').trim() || formCustomerTitle;
  const finalReporterName = (opts?.reporterName || '').trim() || (!opts?.preferSaved ? reporterName : '') || (savedDefaults.reporterName || '').trim() || reporterName;

  if (!tplResp.ok) {
    throw new Error(`Không tải được file mẫu chuẩn (/templates/TH_suat_an_template.xlsx, HTTP ${tplResp.status}).`);
  }
  const tplBuf = await tplResp.arrayBuffer();

  // 2. Build per-day buckets for the active month
  const dayMap = new Map<string, DailyMealBucket>();

  if (rptResp && rptResp.ok) {
    const rptJson = await rptResp.json().catch(() => ({}));
    const rows = Array.isArray(rptJson?.data) ? rptJson.data : [];
    for (const r of rows) {
      const dStr = String(r.report_date || '').slice(0, 10);
      if (!dStr || !dStr.startsWith(activeMonth)) continue;

      const rd = parseReportDataJson(r.report_data);
      const sang = Number(rd['Số suất ăn khách hàng - Sáng'] ?? 0) || 0;
      const trua = Number(rd['Số suất ăn khách hàng - Trưa'] ?? 0) || 0;
      const chieu = Number(rd['Số suất ăn khách hàng - Chiều'] ?? 0) || 0;
      const giaoVien = Number(rd['Số suất ăn giáo viên (Cả ngày)'] ?? 0) || 0;
      const nv3 = (Number(rd['Số suất ăn nhân viên - Sáng'] ?? 0) || 0)
        + (Number(rd['Số suất ăn nhân viên - Trưa'] ?? 0) || 0)
        + (Number(rd['Số suất ăn nhân viên - Chiều'] ?? 0) || 0);
      const nhanVien = nv3 > 0 ? nv3 : (Number(rd['Số suất ăn nhân viên'] ?? 0) || 0);
      const luuMau = Number(rd['Số suất ăn lưu mẫu'] ?? r.hub_sample_meals ?? rd['Suất lưu mẫu tại HUB'] ?? 0) || 0;
      const huy = Number(r.wasted_meals ?? rd['Số suất ăn hủy'] ?? 0) || 0;
      const ghiChu = String(r.food_quality_note || rd['Tình trạng nguyên vật liệu (thiếu hụt/đổi trả nếu có)'] || '').trim();
      const shiftCode = String(r.shift_code || rd['Ca báo cáo'] || 'CA_HC');
      const att = Array.isArray(rd['Chấm công nhân sự']) ? rd['Chấm công nhân sự'] : [];

      const existing = dayMap.get(dStr);
      if (!existing) {
        dayMap.set(dStr, {
          dateStr: dStr,
          sang,
          trua,
          chieu,
          giaoVien,
          bgh: 0,
          nhanVien,
          luuMau,
          huy,
          ghiChu,
          staff: att.map((a: any) => {
            const { mealCode, hasMealFlags } = extractMealCode(a);
            return {
              full_name: String(a.full_name || ''),
              job_title: String(a.job_title || ''),
              work_days: Number(a.work_days) || 0,
              shift_code: shiftCode,
              meal_code: mealCode,
              has_meal_flags: hasMealFlags
            };
          })
        });
      } else {
        // Keep latest / sum multiple shifts on the same day if needed
        existing.sang = Math.max(existing.sang, sang);
        existing.trua = Math.max(existing.trua, trua);
        existing.chieu = Math.max(existing.chieu, chieu);
        existing.giaoVien = Math.max(existing.giaoVien, giaoVien);
        existing.nhanVien = Math.max(existing.nhanVien, nhanVien);
        existing.luuMau = Math.max(existing.luuMau, luuMau);
        existing.huy = Math.max(existing.huy, huy);
        if (ghiChu && !existing.ghiChu.includes(ghiChu)) {
          existing.ghiChu = existing.ghiChu ? `${existing.ghiChu}; ${ghiChu}` : ghiChu;
        }
        if (att.length) {
          const mappedAtt = att.map((a: any) => {
            const { mealCode, hasMealFlags } = extractMealCode(a);
            return {
              full_name: String(a.full_name || ''),
              job_title: String(a.job_title || ''),
              work_days: Number(a.work_days) || 0,
              shift_code: shiftCode,
              meal_code: mealCode,
              has_meal_flags: hasMealFlags
            };
          });
          if (!existing.staff.length) {
            existing.staff = mappedAtt;
          } else {
            existing.staff = existing.staff.concat(mappedAtt);
          }
        }
      }
    }
  }

  // Merge current form inputs on screen for reportDate (unless preferSaved is set and DB already has it)
  const formBucket = collectCurrentFormBucket(reportDate);
  const formHasMeals =
    formBucket.sang + formBucket.trua + formBucket.chieu + formBucket.giaoVien + formBucket.nhanVien + formBucket.luuMau + formBucket.huy > 0;
  if (!opts?.preferSaved && (formHasMeals || !dayMap.has(reportDate))) {
    const prev = dayMap.get(reportDate);
    dayMap.set(reportDate, {
      dateStr: reportDate,
      sang: formHasMeals ? formBucket.sang : (prev?.sang || 0),
      trua: formHasMeals ? formBucket.trua : (prev?.trua || 0),
      chieu: formHasMeals ? formBucket.chieu : (prev?.chieu || 0),
      giaoVien: formHasMeals ? formBucket.giaoVien : (prev?.giaoVien || 0),
      bgh: prev?.bgh || 0,
      nhanVien: formHasMeals ? formBucket.nhanVien : (prev?.nhanVien || 0),
      luuMau: formHasMeals ? formBucket.luuMau : (prev?.luuMau || 0),
      huy: formHasMeals ? formBucket.huy : (prev?.huy || 0),
      ghiChu: formBucket.ghiChu || prev?.ghiChu || '',
      staff: formBucket.staff.length ? formBucket.staff : (prev?.staff || [])
    });
  }

  const sortedDays = Array.from(dayMap.values()).sort((a, b) => a.dateStr.localeCompare(b.dateStr));
  const todayBucket = dayMap.get(reportDate) || formBucket;

  // 3. Load official 4-sheet workbook into ExcelJS & fill data preserving all logos/styles
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tplBuf);

  // ---------------- SHEET 1: Suất ăn học sinh ----------------
  const ws1 = wb.getWorksheet('Suất ăn học sinh') || wb.worksheets[0];
  if (ws1) {
    ws1.getCell('A1').value = `PHIẾU GIAO NHẬN / NGHIỆM THU SUẤT ĂN TỔNG HỢP THÁNG ${monthLabel}`;
    ws1.getCell('B4').value = siteName;
    ws1.getCell('A5').value = `Ngày lập biên bản:\n${formatDateVn(reportDate)}`;
    ws1.getCell('B5').value = `Đại diện A.Kitchen\n(Bếp Chính / QL Site)\nHọ tên: ${finalReporterName}\nChức vụ: Quản lý Site`;
    ws1.getCell('D5').value = `Đại diện Khách Hàng \n(Ký biên bản nghiệm thu)\nHọ tên: ${finalCustomerName || '........................'}\nChức vụ: ${finalCustomerTitle || '........................'}`;

    const maxRows1 = 23; // Rows 10..32
    for (let i = 0; i < maxRows1; i++) {
      const r = 10 + i;
      const d = sortedDays[i];
      if (d) {
        ws1.getCell(`A${r}`).value = parseDateToExcelDate(d.dateStr);
        ws1.getCell(`A${r}`).numFmt = 'dd/mm/yyyy';
        ws1.getCell(`B${r}`).value = d.sang;
        ws1.getCell(`C${r}`).value = d.trua;
        ws1.getCell(`D${r}`).value = d.chieu;
        ws1.getCell(`E${r}`).value = { formula: `SUM(B${r}:D${r})`, result: d.sang + d.trua + d.chieu };
      } else {
        ws1.getCell(`A${r}`).value = null;
        ws1.getCell(`B${r}`).value = null;
        ws1.getCell(`C${r}`).value = null;
        ws1.getCell(`D${r}`).value = null;
        ws1.getCell(`E${r}`).value = { formula: `SUM(B${r}:D${r})`, result: 0 };
      }
    }
    const totS = sortedDays.slice(0, maxRows1).reduce((s, d) => s + d.sang, 0);
    const totT = sortedDays.slice(0, maxRows1).reduce((s, d) => s + d.trua, 0);
    const totC = sortedDays.slice(0, maxRows1).reduce((s, d) => s + d.chieu, 0);
    ws1.getCell('B33').value = { formula: 'SUM(B10:B32)', result: totS };
    ws1.getCell('C33').value = { formula: 'SUM(C10:C32)', result: totT };
    ws1.getCell('D33').value = { formula: 'SUM(D10:D32)', result: totC };
    ws1.getCell('E33').value = { formula: 'SUM(E10:E32)', result: totS + totT + totC };
  }

  // ---------------- SHEET 2: Suất ăn giáo viên, BGH ----------------
  const ws2 = wb.getWorksheet('Suất ăn giáo viên, BGH') || wb.worksheets[1];
  if (ws2) {
    ws2.getCell('A1').value = `PHIẾU GIAO NHẬN / NGHIỆM THU SUẤT ĂN TỔNG HỢP THÁNG ${monthLabel}`;
    ws2.getCell('B4').value = siteName;
    ws2.getCell('A5').value = `Ngày lập biên bản:\n${formatDateVn(reportDate)}`;
    ws2.getCell('B5').value = `Đại diện A.Kitchen (Bếp Chính / QL Site)\nHọ tên: ${finalReporterName}\nChức vụ: Quản lý Site`;
    ws2.getCell('D5').value = `Đại diện Khách Hàng (ký biên bản nghiệm thu)\nHọ tên: ${finalCustomerName || '........................'}\nChức vụ: ${finalCustomerTitle || '........................'}`;

    const maxRows2 = 23; // Rows 10..32
    for (let i = 0; i < maxRows2; i++) {
      const r = 10 + i;
      const d = sortedDays[i];
      if (d) {
        ws2.getCell(`A${r}`).value = parseDateToExcelDate(d.dateStr);
        ws2.getCell(`A${r}`).numFmt = 'dd/mm/yyyy';
        ws2.getCell(`B${r}`).value = d.giaoVien;
        ws2.getCell(`C${r}`).value = d.bgh;
        ws2.getCell(`E${r}`).value = { formula: `SUM(B${r}:D${r})`, result: d.giaoVien + d.bgh };
      } else {
        ws2.getCell(`A${r}`).value = null;
        ws2.getCell(`B${r}`).value = null;
        ws2.getCell(`C${r}`).value = null;
        ws2.getCell(`E${r}`).value = { formula: `SUM(B${r}:D${r})`, result: 0 };
      }
    }
    const totGv = sortedDays.slice(0, maxRows2).reduce((s, d) => s + d.giaoVien, 0);
    const totBgh = sortedDays.slice(0, maxRows2).reduce((s, d) => s + d.bgh, 0);
    ws2.getCell('B33').value = { formula: 'SUM(B10:B32)', result: totGv };
    ws2.getCell('C33').value = { formula: 'SUM(C10:C32)', result: totBgh };
    ws2.getCell('D33').value = { formula: 'SUM(D10:D32)', result: 0 };
    ws2.getCell('E33').value = { formula: 'SUM(E10:E32)', result: totGv + totBgh };
  }

  // ---------------- SHEET 3: Nhân viên, lưu mẫu, hỏng hủy ----------------
  const ws3 = wb.getWorksheet('Nhân viên, lưu mẫu, hỏng hủy') || wb.worksheets[2];
  if (ws3) {
    ws3.getCell('A1').value = `BẢNG THEO DÕI SUẤT ĂN NỘI BỘ THÁNG ${monthLabel}`;
    ws3.getCell('B3').value = siteName;

    const maxRows3 = 23; // Rows 8..30
    for (let i = 0; i < maxRows3; i++) {
      const r = 8 + i;
      const d = sortedDays[i];
      if (d) {
        ws3.getCell(`A${r}`).value = parseDateToExcelDate(d.dateStr);
        ws3.getCell(`A${r}`).numFmt = 'dd/mm/yyyy';
        ws3.getCell(`B${r}`).value = d.nhanVien;
        ws3.getCell(`C${r}`).value = d.luuMau;
        ws3.getCell(`D${r}`).value = d.huy;
        ws3.getCell(`E${r}`).value = { formula: `SUM(B${r}:D${r})`, result: d.nhanVien + d.luuMau + d.huy };
        ws3.getCell(`F${r}`).value = d.ghiChu || null;
      } else {
        ws3.getCell(`A${r}`).value = null;
        ws3.getCell(`B${r}`).value = null;
        ws3.getCell(`C${r}`).value = null;
        ws3.getCell(`D${r}`).value = null;
        ws3.getCell(`E${r}`).value = { formula: `SUM(B${r}:D${r})`, result: 0 };
        ws3.getCell(`F${r}`).value = null;
      }
    }
    const totNv = sortedDays.slice(0, maxRows3).reduce((s, d) => s + d.nhanVien, 0);
    const totLm = sortedDays.slice(0, maxRows3).reduce((s, d) => s + d.luuMau, 0);
    const totHuy = sortedDays.slice(0, maxRows3).reduce((s, d) => s + d.huy, 0);
    ws3.getCell('B31').value = { formula: 'SUM(B8:B30)', result: totNv };
    ws3.getCell('C31').value = { formula: 'SUM(C8:C30)', result: totLm };
    ws3.getCell('D31').value = { formula: 'SUM(D8:D30)', result: totHuy };
    ws3.getCell('E31').value = { formula: 'SUM(E8:E30)', result: totNv + totLm + totHuy };
  }

  // ---------------- SHEET 4: NV (Suất ăn nhân viên theo ngày 1..31) ----------------
  const ws4 = wb.getWorksheet('NV') || wb.worksheets[3];
  if (ws4) {
    ws4.getCell('A1').value = `BẢNG THEO DÕI SUẤT ĂN NHÂN VIÊN THÁNG ${monthLabel}`;
    ws4.getCell('C3').value = siteName;

    // Collect unique staff across the month
    const staffMap = new Map<string, { full_name: string; job_title: string; days: Record<number, string> }>();
    sortedDays.forEach(d => {
      const dayOfMonth = Number(d.dateStr.slice(8, 10));
      if (!dayOfMonth || dayOfMonth < 1 || dayOfMonth > 31) return;
      d.staff.forEach(st => {
        const key = st.full_name.trim().toLowerCase();
        if (!key) return;
        let rec = staffMap.get(key);
        if (!rec) {
          rec = { full_name: st.full_name.trim(), job_title: st.job_title || '', days: {} };
          staffMap.set(key, rec);
        }
        if (st.has_meal_flags) {
          if (st.meal_code) {
            rec.days[dayOfMonth] = mergeMealMark(rec.days[dayOfMonth] || '', st.meal_code);
          }
        } else if (st.work_days > 0) {
          const mark = shiftCodeToMealMark(st.shift_code);
          rec.days[dayOfMonth] = mergeMealMark(rec.days[dayOfMonth] || '', mark);
        }
      });
    });

    const staffList = Array.from(staffMap.values());
    if (staffList.length > 0) {
      const maxStaffRows = 31; // Rows 8..38
      for (let i = 0; i < maxStaffRows; i++) {
        const r = 8 + i;
        const st = staffList[i];
        ws4.getCell(`A${r}`).value = st ? st.full_name : null;
        ws4.getCell(`B${r}`).value = st ? st.job_title : null;
        for (let day = 1; day <= 31; day++) {
          const colIdx = 2 + day; // C=3 .. AG=33
          ws4.getRow(r).getCell(colIdx).value = st && st.days[day] ? st.days[day] : null;
        }
        ws4.getCell(`AH${r}`).value = { formula: `COUNTIF(C${r}:AG${r},"S")*1+COUNTIF(C${r}:AG${r},"ST")*1+COUNTIF(C${r}:AG${r},"STC")*1+COUNTIF(C${r}:AG${r},"SC")*1` };
        ws4.getCell(`AI${r}`).value = { formula: `COUNTIF(C${r}:AG${r},"T")*1+COUNTIF(C${r}:AG${r},"ST")*1+COUNTIF(C${r}:AG${r},"STC")*1+COUNTIF(C${r}:AG${r},"TC")*1` };
        ws4.getCell(`AJ${r}`).value = { formula: `COUNTIF(C${r}:AG${r},"C")*1+COUNTIF(C${r}:AG${r},"STC")*1+COUNTIF(C${r}:AG${r},"SC")*1+COUNTIF(C${r}:AG${r},"TC")*1` };
        ws4.getCell(`AK${r}`).value = { formula: `SUM(AH${r}:AJ${r})` };
      }
    }
  }

  const outBuf = await wb.xlsx.writeBuffer();
  const blob = new Blob([outBuf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const fileName = `TH_suat_an_${siteCode}_${ddStr}.${moStr}.xlsx`;
  const monthTotals = {
    hsTotal: sortedDays.reduce((s, d) => s + d.sang + d.trua + d.chieu, 0),
    gvTotal: sortedDays.reduce((s, d) => s + d.giaoVien + d.bgh, 0),
    nvTotal: sortedDays.reduce((s, d) => s + d.nhanVien, 0),
    luuMauTotal: sortedDays.reduce((s, d) => s + d.luuMau, 0),
    huyTotal: sortedDays.reduce((s, d) => s + d.huy, 0)
  };

  return {
    blob,
    fileName,
    siteCode,
    siteName,
    reportDate,
    monthLabel,
    reporterName,
    dayCount: sortedDays.length,
    todayBucket,
    monthTotals
  };
}

/**
 * Tải trực tiếp file Excel Tổng hợp suất ăn (đã fill tự động theo ngày từ mẫu chuẩn 4 sheet)
 */
export async function exportCateringTemplateExcel(opts?: CateringExcelOptions): Promise<void> {
  if (typeof showLoading === 'function') showLoading('Đang điền dữ liệu vào mẫu TH suất ăn...');
  try {
    const res = await buildCateringSummaryExcel(opts);
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    if (typeof showToast === 'function') {
      showToast(`Đã xuất file ${res.fileName} (${res.dayCount} ngày trong tháng ${res.monthLabel})!`, 'success');
    }
  } catch (err: any) {
    console.error('exportCateringTemplateExcel error:', err);
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi xuất file Excel suất ăn', 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

/**
 * Tạo file Excel TH suất ăn -> Lưu lên Kho Tài Liệu Site (lấy link tải + đồng bộ OneDrive)
 * -> Gửi trực tiếp thẻ báo cáo + link file lên Group Microsoft Teams của Site
 */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không đọc được dữ liệu file Excel'));
    reader.readAsDataURL(blob);
  });
}

export async function sendCateringExcelToTeams(opts?: CateringExcelOptions): Promise<void> {
  if (typeof showLoading === 'function') showLoading('Đang tạo file TH suất ăn và gửi lên Group Teams...');
  try {
    const res = await buildCateringSummaryExcel(opts);

    // 1. Upload file (JSON + base64) vào Kho Tài Liệu Site (thư mục "Suất ăn") để có URL HTTPS tải trực tiếp + đồng bộ OneDrive
    let fileDownloadUrl = '';
    const fileBase64 = await blobToBase64(res.blob);
    try {
      const upResp = await fetch('/api/site-docs/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({
          site_code: res.siteCode,
          folder_path: 'Suất ăn',
          file_name: res.fileName,
          file_size: res.blob.size,
          file_base64: fileBase64
        })
      });
      const upJson = await upResp.json().catch(() => ({}));
      const rawOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://ops.akitchen.site';
      const publicOrigin = rawOrigin.startsWith('https://') ? rawOrigin : 'https://ops.akitchen.site';
      if (upResp.ok && upJson?.success) {
        const sc = String(upJson.siteCode || res.siteCode);
        const fp = String(upJson.folderPath || 'Suất ăn');
        const fn = String(upJson.fileName || res.fileName);
        fileDownloadUrl = `${publicOrigin}/api/site-docs/pending-file?site=${encodeURIComponent(sc)}&folder=${encodeURIComponent(fp)}&name=${encodeURIComponent(fn)}`;
      } else {
        throw new Error(upJson?.error || `Không lưu được file lên hệ thống để tạo link đính kèm (HTTP ${upResp.status})`);
      }
    } catch (uploadErr: any) {
      throw new Error('Không thể đính kèm file Excel lên Teams: ' + (uploadErr?.message || 'Lỗi tải file lên server'));
    }

    // 2. Gửi thẻ báo cáo + file đính kèm trực tiếp lên Group Teams của Site
    const tb = res.todayBucket;
    const todayHs = tb.sang + tb.trua + tb.chieu;
    const forwardPayload = {
      siteCode: res.siteCode,
      siteName: res.siteName,
      docType: 'catering_report',
      loaiHoaDon: `Tổng hợp Suất ăn tháng ${res.monthLabel}`,
      nguoiNhap: res.reporterName,
      ghiChu: tb.ghiChu || `File tổng hợp ${res.dayCount} ngày trong tháng ${res.monthLabel}`,
      fileAttachment: {
        fileName: res.fileName,
        fileBase64,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      },
      customFacts: [
        { title: 'Điểm bán (Site)', value: `${res.siteCode} - ${res.siteName}` },
        { title: 'Ngày báo cáo', value: formatDateVn(res.reportDate) },
        { title: 'Suất học sinh / khách ngày này', value: `${todayHs.toLocaleString('vi-VN')} suất (Sáng: ${tb.sang} • Trưa: ${tb.trua} • Chiều: ${tb.chieu})` },
        { title: 'Giáo viên / Nội bộ ngày này', value: `GV: ${tb.giaoVien} • NV: ${tb.nhanVien} • Lưu mẫu: ${tb.luuMau} • Hủy: ${tb.huy}` },
        { title: `Lũy kế tháng ${res.monthLabel} (${res.dayCount} ngày)`, value: `HS: ${res.monthTotals.hsTotal.toLocaleString('vi-VN')} • GV: ${res.monthTotals.gvTotal.toLocaleString('vi-VN')} • NV: ${res.monthTotals.nvTotal.toLocaleString('vi-VN')}` },
        { title: 'Người báo cáo', value: res.reporterName },
        { title: 'File Excel tổng hợp', value: res.fileName }
      ],
      files: fileDownloadUrl
        ? [{ name: `Tải ${res.fileName}`, url: fileDownloadUrl, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }]
        : []
    };

    const fwResp = await fetch('/api/teams-channels/forward', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders()
      },
      body: JSON.stringify(forwardPayload)
    });
    const fwJson = await fwResp.json().catch(() => ({}));

    if (fwResp.ok && fwJson?.success) {
      if (typeof showToast === 'function') {
        showToast(`Đã gửi báo cáo & file ${res.fileName} lên Group Teams (${fwJson.channelName || res.siteCode}) thành công!`, 'success');
      }
      return;
    }

    // Fallback nếu site chưa cấu hình Webhook: tự tải file về máy và thông báo rõ
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    if (typeof showToast === 'function') {
      showToast(
        (fwJson?.error || 'Site chưa gắn Webhook Teams tự động') + ` — Đã tự động tải file ${res.fileName} về máy!`,
        'warning'
      );
    }
  } catch (err: any) {
    console.error('sendCateringExcelToTeams error:', err);
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi gửi file lên Teams', 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}
