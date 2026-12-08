import { showLoading, hideLoading, showToast, showAppConfirmModal } from '@/features/app-shell/ui-feedback';
import { openGeneralModal } from '@/features/app-shell/modals';
import { escapeHtml } from '@/ts/utils/formatters';
import { MealAcceptanceRecord, MealAcceptanceSignedFile } from './types';
import { uploadVoucherFileToSupabase } from './supabase-storage';
import {
  forwardVoucherToTeams,
  loadSiteTeamsChannels,
  resolveTeamsChannelForSite
} from './teams-channels';

declare const lucide: any;

function extractSiteCode(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.toUpperCase() === 'ALL') return 'ALL';
  const m = s.match(/^([A-Za-z]\d{2,4})\b/);
  if (m) return m[1].toUpperCase();
  return s.split(' - ')[0].trim().toUpperCase();
}

const ORIGINAL_PDF_URL = '/assets/siba-bien-ban-nghiem-thu-suat-an-mau-trong.pdf';
const ALLOWED_SIGNED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_SIGNED_FILES = 5;
const MAX_SIGNED_FILE_BYTES = 5 * 1024 * 1024; // 5MB

export let maRecordsList: MealAcceptanceRecord[] = [];
let _maEditingId: string | null = null;
let _maQuickUploadTargetId: string | null = null;
let _maActiveDetailRecord: MealAcceptanceRecord | null = null;
let _maActiveBlobUrls: string[] = [];

function getActiveSiteInfo(): { siteCode: string; siteDisplayName: string } {
  const w = window as any;
  const globalBranchEl = document.getElementById('globalBranchSelect') as HTMLSelectElement | null;
  const rawCode = String(globalBranchEl?.value || w.App?.currentBranch || localStorage.getItem('orbit_user_site') || 'K001').trim();
  const siteCode = rawCode.toUpperCase() === 'ALL' ? 'ALL' : extractSiteCode(rawCode).toUpperCase();

  let siteDisplayName = siteCode;
  const sites = typeof w.getAppSitesList === 'function' ? w.getAppSitesList() : (w.gFnbSitesList || []);
  const found = Array.isArray(sites)
    ? sites.find((s: any) => String(s.code || s.id || '').toUpperCase() === siteCode)
    : null;
  if (found) {
    const fullName = String(found.ten || found.name || siteCode);
    const parts = fullName.split(' - ');
    siteDisplayName = parts.length >= 2 ? parts[parts.length - 1].trim() : fullName;
  }
  return { siteCode, siteDisplayName };
}

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateVi(isoDate: string): string {
  const s = String(isoDate || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

function splitDateVi(isoDate: string): { day: string; month: string; year: string } {
  const s = String(isoDate || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { day: m[3], month: m[2], year: m[1] };
  return { day: '', month: '', year: '' };
}

function formatTimeParts(timeStr: string): { hour: string; minute: string } {
  const s = String(timeStr || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return { hour: m[1], minute: m[2] };
  return { hour: '', minute: '' };
}

function isSafePublicHttpsUrl(rawUrl?: string): boolean {
  try {
    const u = new URL(String(rawUrl || '').trim());
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeAllowedDataUrl(dataUrl: string, mimeType?: string): boolean {
  const url = String(dataUrl || '').trim();
  const mime = String(mimeType || '').trim().toLowerCase();
  if (mime && ALLOWED_SIGNED_MIMES.has(mime)) {
    return url.startsWith(`data:${mime};base64,`);
  }
  return (
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/webp;base64,') ||
    url.startsWith('data:application/pdf;base64,')
  );
}

function dataUrlToBlob(dataUrl: string, fallbackType: string = 'application/octet-stream'): Blob | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : fallbackType;
    const binary = atob(parts[1]);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch (_) {
    return null;
  }
}

function revokeActiveBlobUrls(): void {
  _maActiveBlobUrls.forEach(u => {
    try { URL.revokeObjectURL(u); } catch (_) {}
  });
  _maActiveBlobUrls = [];
}

function canEditAcceptance(): boolean {
  const w = window as any;
  if (typeof w.canUserPerformAction === 'function') {
    return w.canUserPerformAction('portal-baocao', 'edit') || w.canUserPerformAction('portal-baocao', 'create');
  }
  return true;
}

function canDeleteAcceptance(): boolean {
  const w = window as any;
  if (typeof w.canUserPerformAction === 'function') {
    return w.canUserPerformAction('portal-baocao', 'delete');
  }
  return true;
}

function getElVal(id: string): string {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  return el ? el.value.trim() : '';
}

function setElVal(id: string, val: string | number): void {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  if (el) el.value = String(val ?? '');
}

function getSelectedShift(): 'Sáng' | 'Trưa' | 'Chiều' | 'Tối' {
  const checked = document.querySelector('input[name="maMealShift"]:checked') as HTMLInputElement | null;
  const val = checked?.value || 'Trưa';
  if (val === 'Sáng' || val === 'Trưa' || val === 'Chiều' || val === 'Tối') return val;
  return 'Trưa';
}

function setSelectedShift(shift: string): void {
  const target = ['Sáng', 'Trưa', 'Chiều', 'Tối'].includes(shift) ? shift : 'Trưa';
  document.querySelectorAll('input[name="maMealShift"]').forEach(el => {
    const inp = el as HTMLInputElement;
    inp.checked = inp.value === target;
  });
}

function readFilesAsSignedAttachments(fileList: FileList | File[]): Promise<{ ok: boolean; files: MealAcceptanceSignedFile[]; error?: string }> {
  const arr = Array.from(fileList || []);
  const slots: Array<MealAcceptanceSignedFile | null> = new Array(arr.length).fill(null);

  return new Promise((resolve) => {
    if (arr.length === 0) {
      resolve({ ok: true, files: [] });
      return;
    }

    for (const f of arr) {
      const mime = String(f.type || '').toLowerCase();
      if (!ALLOWED_SIGNED_MIMES.has(mime)) {
        resolve({ ok: false, files: [], error: `Tệp "${f.name}" không hợp lệ. Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc file PDF.` });
        return;
      }
      if (f.size > MAX_SIGNED_FILE_BYTES) {
        resolve({ ok: false, files: [], error: `Tệp "${f.name}" vượt quá dung lượng tối đa 5MB.` });
        return;
      }
    }

    let processed = 0;
    arr.forEach((f, idx) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (isSafeAllowedDataUrl(dataUrl, f.type)) {
          slots[idx] = {
            id: 'FILE-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
            name: f.name,
            type: f.type.toLowerCase(),
            size: f.size,
            dataUrl,
            uploaded_at: new Date().toISOString()
          };
        }
        processed++;
        if (processed === arr.length) {
          resolve({ ok: true, files: slots.filter((item): item is MealAcceptanceSignedFile => item !== null) });
        }
      };
      reader.onerror = () => {
        processed++;
        if (processed === arr.length) {
          resolve({ ok: true, files: slots.filter((item): item is MealAcceptanceSignedFile => item !== null) });
        }
      };
      reader.readAsDataURL(f);
    });
  });
}

export function switchBcSubView(view: 'report' | 'history' | 'acceptance'): void {
  const reportView = document.getElementById('bcReportView');
  const historyView = document.getElementById('bcHistoryView');
  const accView = document.getElementById('bcAcceptanceView');
  const btnReport = document.getElementById('btnSubTabBcReport');
  const btnHistory = document.getElementById('btnSubTabBcHistory');
  const btnAcc = document.getElementById('btnSubTabBcAcceptance');

  const activeCls = 'pb-2.5 pt-1 border-b-2 border-brand-500 text-brand-600 dark:text-brand-400 font-bold text-xs flex items-center gap-2 shrink-0 transition-all';
  const inactiveCls = 'pb-2.5 pt-1 border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 font-medium text-xs flex items-center gap-2 shrink-0 transition-all';

  if (reportView) reportView.classList.toggle('hidden', view !== 'report');
  if (historyView) historyView.classList.toggle('hidden', view !== 'history');
  if (accView) accView.classList.toggle('hidden', view !== 'acceptance');

  if (btnReport) btnReport.className = view === 'report' ? activeCls : inactiveCls;
  if (btnHistory) btnHistory.className = view === 'history' ? activeCls : inactiveCls;
  if (btnAcc) btnAcc.className = view === 'acceptance' ? activeCls : inactiveCls;

  if (view === 'acceptance') {
    initMealAcceptanceDefaults();
    void loadSiteTeamsChannels();
    loadMealAcceptanceList();
  } else if (view === 'history') {
    const w = window as any;
    if (typeof w.loadBcHistory === 'function') {
      void w.loadBcHistory(true);
    }
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('portal-baocao');
    lucide.createIcons(root ? { root } : undefined);
  }
}

export function initMealAcceptanceDefaults(forceResetSite: boolean = false): void {
  const { siteCode, siteDisplayName } = getActiveSiteInfo();
  const siteNameEl = document.getElementById('maSiteName') as HTMLInputElement | null;
  if (siteNameEl && (forceResetSite || !siteNameEl.value.trim()) && siteCode !== 'ALL') {
    siteNameEl.value = siteDisplayName;
  }

  const docDateEl = document.getElementById('maDocDate') as HTMLInputElement | null;
  if (docDateEl && !docDateEl.value) {
    docDateEl.value = getTodayIso();
  }

  const cnsbDateEl = document.getElementById('maCnsbSignDate') as HTMLInputElement | null;
  if (cnsbDateEl && !cnsbDateEl.value) {
    cnsbDateEl.value = docDateEl?.value || getTodayIso();
  }

  const cnsbRepEl = document.getElementById('maCnsbRepName') as HTMLInputElement | null;
  if (cnsbRepEl && !cnsbRepEl.value.trim()) {
    const w = window as any;
    const curName = String(w.gCurrentUser?.full_name || w.gCurrentUser?.name || '').trim();
    if (curName) cnsbRepEl.value = curName.toUpperCase();
  }

  recalcMealAcceptanceTotals();
}

export function recalcMealAcceptanceTotals(): void {
  const student = Math.max(0, Math.round(Number(getElVal('maStudentMeals')) || 0));
  const teacher = Math.max(0, Math.round(Number(getElVal('maTeacherMeals')) || 0));
  const sample = Math.max(0, Math.round(Number(getElVal('maSampleMeals')) || 0));
  const total = student + teacher + sample;

  const totalDisplay = document.getElementById('maTotalMealsDisplay');
  if (totalDisplay) totalDisplay.textContent = String(total);

  const autoSumField = (rowIds: string[], totalId: string) => {
    const vals = rowIds.map(id => getElVal(id)).filter(v => v !== '');
    if (vals.length === 0) return;
    const allNumeric = vals.every(v => !isNaN(Number(v)));
    if (allNumeric) {
      const sum = vals.reduce((acc, v) => acc + (Number(v) || 0), 0);
      setElVal(totalId, sum);
    }
  };

  autoSumField(['maStudentTrays', 'maTeacherTrays', 'maSampleTrays'], 'maTotalTrays');
  autoSumField(['maStudentRed', 'maTeacherRed', 'maSampleRed'], 'maTotalRed');
  autoSumField(['maStudentInox', 'maTeacherInox', 'maSampleInox'], 'maTotalInox');
}

export function collectMealAcceptanceFormData(): MealAcceptanceRecord {
  const { siteCode, siteDisplayName } = getActiveSiteInfo();
  const studentMeals = Math.max(0, Math.round(Number(getElVal('maStudentMeals')) || 0));
  const teacherMeals = Math.max(0, Math.round(Number(getElVal('maTeacherMeals')) || 0));
  const sampleMeals = Math.max(0, Math.round(Number(getElVal('maSampleMeals')) || 0));
  const totalMeals = studentMeals + teacherMeals + sampleMeals;

  const qtyStatusRaw = getElVal('maQtyStatus') || 'UNSET';
  const qtyStatus: 'SUFFICIENT' | 'SHORTAGE' | 'UNSET' =
    qtyStatusRaw === 'SUFFICIENT' || qtyStatusRaw === 'SHORTAGE' ? qtyStatusRaw : 'UNSET';

  const docDate = getElVal('maDocDate') || getTodayIso();
  const siteName = getElVal('maSiteName') || (siteCode !== 'ALL' ? siteDisplayName : '');

  return {
    id: _maEditingId || undefined,
    doc_code: getElVal('maDocCode'),
    site_code: siteCode,
    site_name: siteName,
    doc_date: docDate,
    meal_shift: getSelectedShift(),
    student_meals: studentMeals,
    teacher_meals: teacherMeals,
    sample_meals: sampleMeals,
    total_meals: totalMeals,
    trays_count: getElVal('maTotalTrays'),
    red_boxes_count: getElVal('maTotalRed'),
    inox_pots_count: getElVal('maTotalInox'),
    milk_boxes_text: getElVal('maTotalMilk'),
    qty_status: qtyStatus,
    start_time: getElVal('maStartTime'),
    end_time: getElVal('maEndTime'),
    cnsb_rep_name: getElVal('maCnsbRepName'),
    cnsb_sign_date: getElVal('maCnsbSignDate'),
    customer_rep_name: getElVal('maCustomerRepName'),
    customer_sign_date: getElVal('maCustomerSignDate'),
    driver_name: getElVal('maDriverName'),
    driver_plate: getElVal('maDriverPlate'),
    driver_receive_time: getElVal('maDriverReceiveTime'),
    driver_sign_date: getElVal('maDriverSignDate'),
    rows_detail: {
      student: {
        trays: getElVal('maStudentTrays'),
        red_boxes: getElVal('maStudentRed'),
        inox_pots: getElVal('maStudentInox'),
        milk_boxes: getElVal('maStudentMilk'),
        note: getElVal('maStudentNote')
      },
      teacher: {
        trays: getElVal('maTeacherTrays'),
        red_boxes: getElVal('maTeacherRed'),
        inox_pots: getElVal('maTeacherInox'),
        milk_boxes: getElVal('maTeacherMilk'),
        note: getElVal('maTeacherNote')
      },
      sample: {
        trays: getElVal('maSampleTrays'),
        red_boxes: getElVal('maSampleRed'),
        inox_pots: getElVal('maSampleInox'),
        milk_boxes: getElVal('maSampleMilk'),
        note: getElVal('maSampleNote')
      }
    }
  };
}

export function resetMealAcceptanceForm(keepSite: boolean = true): void {
  _maEditingId = null;

  const editBanner = document.getElementById('maEditingBanner');
  if (editBanner) editBanner.classList.add('hidden');
  const saveBtnText = document.getElementById('maSaveBtnText');
  if (saveBtnText) saveBtnText.textContent = 'Lưu biên bản';

  const { siteCode, siteDisplayName } = getActiveSiteInfo();
  if (keepSite && siteCode !== 'ALL') {
    setElVal('maSiteName', siteDisplayName);
  } else {
    setElVal('maSiteName', '');
  }
  setElVal('maDocCode', '');
  setElVal('maDocDate', getTodayIso());
  setSelectedShift('Trưa');

  [
    'maStudentMeals', 'maTeacherMeals', 'maSampleMeals',
    'maStudentTrays', 'maStudentRed', 'maStudentInox', 'maStudentMilk', 'maStudentNote',
    'maTeacherTrays', 'maTeacherRed', 'maTeacherInox', 'maTeacherMilk', 'maTeacherNote',
    'maSampleTrays', 'maSampleRed', 'maSampleInox', 'maSampleMilk', 'maSampleNote',
    'maTotalTrays', 'maTotalRed', 'maTotalInox', 'maTotalMilk',
    'maStartTime', 'maEndTime',
    'maCustomerRepName', 'maCustomerSignDate',
    'maDriverName', 'maDriverPlate', 'maDriverReceiveTime', 'maDriverSignDate'
  ].forEach(id => setElVal(id, ''));

  setElVal('maQtyStatus', 'UNSET');
  setElVal('maCnsbSignDate', getTodayIso());
  const w = window as any;
  const curName = String(w.gCurrentUser?.full_name || w.gCurrentUser?.name || '').trim();
  setElVal('maCnsbRepName', curName ? curName.toUpperCase() : '');

  recalcMealAcceptanceTotals();
}

/**
 * Download or preview the original SIBA blank PDF template with MIME & magic-bytes verification
 */
export async function downloadOriginalAcceptancePdf(): Promise<void> {
  showLoading('Đang tải mẫu PDF gốc...');
  try {
    const res = await fetch(ORIGINAL_PDF_URL, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const buf = await res.arrayBuffer();
    const headerBytes = new Uint8Array(buf.slice(0, 5));
    const magic = String.fromCharCode(...headerBytes);
    if (magic !== '%PDF-') {
      throw new Error('Tệp trả về không phải định dạng PDF hợp lệ.');
    }

    const pdfBlob = new Blob([buf], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = 'Mau-Bien-Ban-Nghiem-Thu-Suat-An-SIBA.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    showToast('Đã tải mẫu PDF gốc thành công!');
  } catch (err: any) {
    showToast('Không thể tải mẫu PDF gốc (' + (err?.message || 'lỗi mạng') + '). Bạn có thể bấm "In bản cứng (A4)" hoặc "Tải Word (.doc)" để xuất mẫu chuẩn SIBA.');
  } finally {
    hideLoading();
  }
}

function fmtMealCell(n: number | undefined): string {
  const num = Number(n) || 0;
  if (num <= 0) return '';
  return num < 10 ? `0${num}` : String(num);
}

/**
 * Generates clean A4 HTML faithfully reproducing the SIBA PDF template:
 * "CÔNG TY CỔ PHẦN CƠM NGON SIBA — BIÊN BẢN NGHIỆM THU SUẤT ĂN"
 */
export function buildMealAcceptancePrintHtml(rec: MealAcceptanceRecord, forWordDoc: boolean = false): string {
  const siteName = escapeHtml(rec.site_name || rec.site_code || '');
  const docCode = escapeHtml(rec.doc_code || '');
  const docDateVi = escapeHtml(formatDateVi(rec.doc_date || ''));
  const shift = rec.meal_shift || 'Trưa';

  const cb = (checked: boolean) => (checked ? '&#9745;' : '&#9744;');
  const shiftHtml = `
    <span class="cb-item">${cb(shift === 'Sáng')} Sáng</span>
    <span class="cb-item">${cb(shift === 'Trưa')} Trưa</span>
    <span class="cb-item">${cb(shift === 'Chiều')} Chiều</span>
    <span class="cb-item">${cb(shift === 'Tối')} Tối</span>
  `;

  const dStudent = rec.rows_detail?.student || {};
  const dTeacher = rec.rows_detail?.teacher || {};
  const dSample = rec.rows_detail?.sample || {};

  const studentMealsStr = fmtMealCell(rec.student_meals);
  const teacherMealsStr = fmtMealCell(rec.teacher_meals);
  const sampleMealsStr = fmtMealCell(rec.sample_meals);
  const totalMealsStr = rec.total_meals > 0 ? String(rec.total_meals) : '';

  const qtyStatusHtml = `
    <span style="white-space:nowrap;font-weight:700;">${cb(rec.qty_status === 'SUFFICIENT')} Đủ số lượng</span>
    &nbsp;&nbsp;
    <span style="white-space:nowrap;font-weight:700;">${cb(rec.qty_status === 'SHORTAGE')} Thiếu số lượng</span>
  `;

  const cnsbDate = splitDateVi(rec.cnsb_sign_date || '');
  const custDate = splitDateVi(rec.customer_sign_date || '');
  const drvDate = splitDateVi(rec.driver_sign_date || '');
  const drvTime = formatTimeParts(rec.driver_receive_time || '');

  const rawCnsbName = String(rec.cnsb_rep_name || '').trim();
  const cnsbNameText = escapeHtml(rawCnsbName);
  const cnsbShortSign = rawCnsbName ? escapeHtml(rawCnsbName.split(/\s+/).pop() || '') : '';
  const custNameText = escapeHtml(rec.customer_rep_name || '');
  const drvNameText = escapeHtml(rec.driver_name || '');
  const drvPlateText = escapeHtml(rec.driver_plate || '');

  const wordNs = forWordDoc
    ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"'
    : '';

  return `<!DOCTYPE html>
<html lang="vi"${wordNs}>
<head>
<meta charset="UTF-8">
<title>Biên bản nghiệm thu suất ăn - ${docCode || siteName}</title>
<style>
  @page { size: A4 portrait; margin: 13mm 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Times New Roman", Times, serif;
    color: #000;
    background: #fff;
    margin: 0;
    padding: ${forWordDoc ? '0' : '8px 12px'};
    font-size: 13px;
    line-height: 1.42;
  }
  .header-title {
    text-align: center;
    font-weight: 700;
    font-size: 18px;
    letter-spacing: 0.3px;
    margin: 0 0 6px 0;
  }
  .header-subtitle {
    text-align: center;
    font-weight: 700;
    font-size: 17px;
    margin: 0 0 12px 0;
  }
  .red-divider {
    border: none;
    border-top: 2.5px solid #991b1b;
    margin: 0 0 12px 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 14px;
  }
  th, td {
    border: 1px solid #000;
    padding: 6px 7px;
    vertical-align: middle;
  }
  .section-bar {
    font-weight: 700;
    font-size: 13.5px;
    text-align: left;
    padding: 6px 8px;
    background: #fff;
  }
  .note-cell {
    font-size: 11.5px;
    border-top: none;
    padding: 5px 8px 8px 8px;
  }
  .info-label {
    font-weight: 700;
    width: 24%;
  }
  .info-val {
    width: 26%;
  }
  .cb-item {
    display: inline-block;
    margin-right: 10px;
    white-space: nowrap;
  }
  .meal-table th {
    text-align: center;
    font-weight: 700;
    font-size: 12.5px;
    padding: 8px 5px;
  }
  .meal-table td {
    text-align: center;
    height: 32px;
  }
  .meal-table td.col-left {
    text-align: left;
    padding-left: 10px;
  }
  .meal-table tr.total-row td {
    font-weight: 700;
    height: 36px;
  }
  .time-row td {
    text-align: left !important;
    font-weight: 700;
    padding: 7px 8px;
  }
  .sig-table td {
    width: 50%;
    vertical-align: top;
    padding: 10px 12px;
  }
  .sig-title {
    text-align: center;
    font-weight: 700;
    font-size: 13.5px;
    margin-bottom: 10px;
  }
  .sig-space {
    height: 76px;
    text-align: center;
    vertical-align: middle;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
  }
  .sig-line {
    border-top: 1px solid #000;
    padding-top: 8px;
    margin-top: 4px;
    line-height: 1.75;
  }
  .footer-note {
    font-size: 12px;
    margin: 4px 0 12px 0;
  }
  .driver-block {
    margin-top: 6px;
    line-height: 1.95;
  }
  .driver-title {
    font-weight: 700;
    font-size: 13.5px;
    margin-bottom: 4px;
  }
  .fill-line {
    display: inline-block;
    border-bottom: 1px solid #333;
    min-width: 140px;
    padding: 0 6px;
  }
  .fill-line-sm {
    display: inline-block;
    border-bottom: 1px solid #333;
    min-width: 36px;
    text-align: center;
    padding: 0 4px;
  }
  .fill-line-lg {
    display: inline-block;
    border-bottom: 1px solid #333;
    min-width: 260px;
    padding: 0 6px;
  }
</style>
</head>
<body>
  <div class="header-title">CÔNG TY CỔ PHẦN CƠM NGON SIBA</div>
  <div class="header-subtitle">BIÊN BẢN NGHIỆM THU SUẤT ĂN</div>
  <hr class="red-divider">

  <table>
    <tr>
      <td colspan="4" class="section-bar" style="border-bottom:none;">I. THÔNG TIN CHUNG</td>
    </tr>
    <tr>
      <td colspan="4" class="note-cell">
        <b>Ghi chú cách điền:</b> Mỗi ca/bữa ăn lập 01 biên bản. Sau khi ký, lưu 01 bản tại site, gửi 01 bản về Phòng Vận Hành.
      </td>
    </tr>
    <tr>
      <td class="info-label">Tên Site / Địa điểm vận hành:</td>
      <td class="info-val">${siteName}</td>
      <td class="info-label">Mã biên bản (số thứ tự):</td>
      <td class="info-val">${docCode}</td>
    </tr>
    <tr>
      <td class="info-label">Ngày lập biên bản:</td>
      <td class="info-val">${docDateVi}</td>
      <td class="info-label">Ca / Bữa ăn nghiệm thu:</td>
      <td class="info-val">${shiftHtml}</td>
    </tr>
  </table>

  <table class="meal-table">
    <tr>
      <td colspan="7" class="section-bar">II. SỐ LƯỢNG SUẤT ĂN</td>
    </tr>
    <tr>
      <th style="width:19%;">Danh mục</th>
      <th style="width:11%;">Đặt hàng<br>(suất)</th>
      <th style="width:9%;">Số sóng</th>
      <th style="width:13%;">Số thùng đỏ<br>đựng cơm</th>
      <th style="width:13%;">Số thùng inox<br>đựng canh</th>
      <th style="width:14%;">Số thùng sữa</th>
      <th style="width:21%;">Ghi chú</th>
    </tr>
    <tr>
      <td class="col-left">Số suất học sinh</td>
      <td>${studentMealsStr}</td>
      <td>${escapeHtml(dStudent.trays || '')}</td>
      <td>${escapeHtml(dStudent.red_boxes || '')}</td>
      <td>${escapeHtml(dStudent.inox_pots || '')}</td>
      <td>${escapeHtml(dStudent.milk_boxes || '')}</td>
      <td class="col-left">${escapeHtml(dStudent.note || '')}</td>
    </tr>
    <tr>
      <td class="col-left">Số suất giáo viên</td>
      <td>${teacherMealsStr}</td>
      <td>${escapeHtml(dTeacher.trays || '')}</td>
      <td>${escapeHtml(dTeacher.red_boxes || '')}</td>
      <td>${escapeHtml(dTeacher.inox_pots || '')}</td>
      <td>${escapeHtml(dTeacher.milk_boxes || '')}</td>
      <td class="col-left">${escapeHtml(dTeacher.note || '')}</td>
    </tr>
    <tr>
      <td class="col-left">Số suất lưu mẫu</td>
      <td>${sampleMealsStr}</td>
      <td>${escapeHtml(dSample.trays || '')}</td>
      <td>${escapeHtml(dSample.red_boxes || '')}</td>
      <td>${escapeHtml(dSample.inox_pots || '')}</td>
      <td>${escapeHtml(dSample.milk_boxes || '')}</td>
      <td class="col-left">${escapeHtml(dSample.note || '')}</td>
    </tr>
    <tr>
      <td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td>
    </tr>
    <tr class="total-row">
      <td>TỔNG CỘNG</td>
      <td>${totalMealsStr}</td>
      <td>${escapeHtml(rec.trays_count || '')}</td>
      <td>${escapeHtml(rec.red_boxes_count || '')}</td>
      <td>${escapeHtml(rec.inox_pots_count || '')}</td>
      <td style="font-weight:400;">${escapeHtml(rec.milk_boxes_text || '')}</td>
      <td style="font-size:11.5px;">${qtyStatusHtml}</td>
    </tr>
    <tr class="time-row">
      <td colspan="2">Giờ bắt đầu phát suất: <span style="font-weight:400;">${escapeHtml(rec.start_time || '')}</span></td>
      <td colspan="3">Giờ kết thúc: <span style="font-weight:400;">${escapeHtml(rec.end_time || '')}</span></td>
      <td colspan="2"></td>
    </tr>
  </table>

  <table class="sig-table">
    <tr>
      <td>
        <div class="sig-title">ĐẠI DIỆN CNSB</div>
        <div class="sig-space">${cnsbShortSign || '&nbsp;'}</div>
        <div class="sig-line">
          <div>Họ tên: <span class="fill-line" style="min-width:195px;">${cnsbNameText}</span></div>
          <div>Ngày ký: <span class="fill-line-sm">${escapeHtml(cnsbDate.day)}</span> / <span class="fill-line-sm">${escapeHtml(cnsbDate.month)}</span> / <span class="fill-line-sm" style="min-width:56px;">${escapeHtml(cnsbDate.year)}</span></div>
        </div>
      </td>
      <td>
        <div class="sig-title">ĐẠI DIỆN KHÁCH HÀNG</div>
        <div class="sig-space">&nbsp;</div>
        <div class="sig-line">
          <div>Họ tên: <span class="fill-line" style="min-width:195px;">${custNameText}</span></div>
          <div>Ngày ký: <span class="fill-line-sm">${escapeHtml(custDate.day)}</span> / <span class="fill-line-sm">${escapeHtml(custDate.month)}</span> / <span class="fill-line-sm" style="min-width:56px;">${escapeHtml(custDate.year)}</span></div>
        </div>
      </td>
    </tr>
  </table>

  <div class="footer-note">
    <b>Lưu ý:</b> Biên bản lập thành 02 bản có giá trị như nhau — 01 bản lưu tại site, 01 bản gửi về Phòng Vận Hành.
  </div>

  <div class="driver-block">
    <div class="driver-title">III. XÁC NHẬN CỦA LÁI XE</div>
    <div>Xác nhận lái xe đã nhận đủ suất ăn theo biên bản và thực hiện giao/nhận theo yêu cầu.</div>
    <div>Họ và tên lái xe: <span class="fill-line-lg">${drvNameText}</span></div>
    <div>Biển số xe: <span class="fill-line-lg">${drvPlateText}</span></div>
    <div>
      Thời gian nhận:
      <span class="fill-line-sm">${escapeHtml(drvTime.hour)}</span> giờ
      <span class="fill-line-sm">${escapeHtml(drvTime.minute)}</span> phút;
      Ngày ký:
      <span class="fill-line-sm">${escapeHtml(drvDate.day)}</span> /
      <span class="fill-line-sm">${escapeHtml(drvDate.month)}</span> /
      <span class="fill-line-sm" style="min-width:56px;">${escapeHtml(drvDate.year)}</span>
    </div>
    <div>Chữ ký / Xác nhận của lái xe: <span class="fill-line-lg"></span></div>
  </div>
</body>
</html>`;
}

function getRecordByIdOrForm(id?: string): MealAcceptanceRecord {
  if (id) {
    const found = maRecordsList.find(r => r.id === id);
    if (found) return found;
    if (_maActiveDetailRecord && _maActiveDetailRecord.id === id) return _maActiveDetailRecord;
  }
  return collectMealAcceptanceFormData();
}

export function printMealAcceptanceForm(id?: string): void {
  const rec = getRecordByIdOrForm(id);
  const html = buildMealAcceptancePrintHtml(rec, false);

  const existingFrame = document.getElementById('maHiddenPrintFrame');
  if (existingFrame) existingFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'maHiddenPrintFrame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    showToast('Không thể khởi tạo trình in trên trình duyệt này. Vui lòng dùng nút Tải Word (.doc).');
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (_) {
      showToast('Trình duyệt không hỗ trợ in trực tiếp. Vui lòng tải file Word (.doc) để in.');
    }
    setTimeout(() => {
      try { iframe.remove(); } catch (_) {}
    }, 3000);
  }, 250);
}

export function downloadMealAcceptanceDoc(id?: string): void {
  const rec = getRecordByIdOrForm(id);
  const html = buildMealAcceptancePrintHtml(rec, true);
  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeSlug = String(rec.doc_code || rec.site_code || 'SIBA')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40);
  const datePart = String(rec.doc_date || getTodayIso()).replace(/-/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `BienBanNghiemThu_${safeSlug}_${datePart}.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast('Đã tải xuống file Word biên bản nghiệm thu (.doc)!');
}

export async function saveMealAcceptanceRecord(): Promise<void> {
  const data = collectMealAcceptanceFormData();
  if (!data.site_code || data.site_code === 'ALL') {
    showToast('Vui lòng chọn Điểm bán (Site) cụ thể trên thanh điều hướng trước khi lưu biên bản.');
    return;
  }
  if (!data.site_name) {
    showToast('Vui lòng nhập Tên Site / Địa điểm vận hành.');
    return;
  }
  if (!data.doc_code) {
    showToast('Vui lòng nhập Điểm nhận / Mã biên bản (ví dụ: Lê Quý Đôn).');
    return;
  }
  if (!data.doc_date) {
    showToast('Vui lòng chọn Ngày lập biên bản.');
    return;
  }

  const isUpdate = Boolean(_maEditingId);
  showLoading(isUpdate ? 'Đang cập nhật biên bản...' : 'Đang lưu biên bản...');
  try {
    const res = await fetch('/api/meal-acceptance', {
      method: isUpdate ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isUpdate ? { ...data, id: _maEditingId, mode: 'full' } : data)
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast('Lỗi: ' + (json.error || 'Không thể lưu biên bản'));
      return;
    }

    showToast(
      isUpdate
        ? 'Đã cập nhật biên bản nghiệm thu!'
        : 'Đã lưu biên bản! Sau khi mang ký đóng dấu, hãy bấm "Upload bản ký" ở danh sách bên dưới.'
    );
    resetMealAcceptanceForm(true);
    await loadMealAcceptanceList();
  } catch (err: any) {
    showToast('Lỗi kết nối: ' + (err?.message || String(err)));
  } finally {
    hideLoading();
  }
}

export async function loadMealAcceptanceList(): Promise<void> {
  const { siteCode } = getActiveSiteInfo();
  const tbody = document.getElementById('maListTableBody');
  const mobList = document.getElementById('maListMobileCards');
  if (tbody && maRecordsList.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="p-6 text-center text-gray-400 text-xs">Đang tải danh sách biên bản...</td></tr>';
  }

  try {
    const qs = new URLSearchParams();
    qs.set('site', siteCode || 'ALL');
    const res = await fetch(`/api/meal-acceptance?${qs.toString()}`);
    const json = await res.json();
    if (!res.ok || !json.success) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-rose-500 text-xs">${escapeHtml(json.error || 'Không tải được dữ liệu')}</td></tr>`;
      return;
    }
    maRecordsList = Array.isArray(json.data) ? json.data : [];
    updateMealAcceptanceCounters();
    filterMealAcceptanceList();
  } catch (err: any) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-rose-500 text-xs">Lỗi kết nối: ${escapeHtml(err?.message || '')}</td></tr>`;
    if (mobList) mobList.innerHTML = '';
  }
}

function updateMealAcceptanceCounters(): void {
  const total = maRecordsList.length;
  const pending = maRecordsList.filter(r => r.status !== 'SIGNED_UPLOADED').length;
  const signed = maRecordsList.filter(r => r.status === 'SIGNED_UPLOADED').length;

  const badge = document.getElementById('bcAcceptanceTabBadge');
  if (badge) {
    if (total > 0) {
      badge.textContent = String(total);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
  const elTotal = document.getElementById('maKpiTotal');
  if (elTotal) elTotal.textContent = String(total);
  const elPending = document.getElementById('maKpiPending');
  if (elPending) elPending.textContent = String(pending);
  const elSigned = document.getElementById('maKpiSigned');
  if (elSigned) elSigned.textContent = String(signed);
}

export function filterMealAcceptanceList(): void {
  const kw = getElVal('maListSearch').toLowerCase();
  const statusFilter = getElVal('maListStatusFilter');
  const shiftFilter = getElVal('maListShiftFilter');

  const filtered = maRecordsList.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false;
    if (shiftFilter && r.meal_shift !== shiftFilter) return false;
    if (kw) {
      const hay = `${r.doc_code || ''} ${r.site_name || ''} ${r.site_code || ''} ${r.cnsb_rep_name || ''} ${r.customer_rep_name || ''} ${r.driver_name || ''} ${r.doc_date || ''}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  renderMealAcceptanceTable(filtered);
}

function renderMealAcceptanceTable(rows: MealAcceptanceRecord[]): void {
  const tbody = document.getElementById('maListTableBody');
  const mobContainer = document.getElementById('maListMobileCards');
  const allowEdit = canEditAcceptance();
  const allowDelete = canDeleteAcceptance();

  if (!rows.length) {
    const emptyHtml = `
      <div class="py-10 px-4 text-center">
        <div class="text-xs font-medium text-gray-500 dark:text-gray-400">Chưa có biên bản nghiệm thu nào được lưu.</div>
        <div class="text-[11px] text-gray-400 dark:text-gray-500 mt-1">Nhập số liệu ở biểu mẫu phía trên rồi bấm <b>Lưu biên bản</b> để theo dõi và upload bản ký sau.</div>
      </div>
    `;
    if (tbody) tbody.innerHTML = `<tr><td colspan="6">${emptyHtml}</td></tr>`;
    if (mobContainer) mobContainer.innerHTML = emptyHtml;
    return;
  }

  if (tbody) {
    tbody.innerHTML = rows.map(r => {
      const idEsc = escapeHtml(r.id || '');
      const isSigned = r.status === 'SIGNED_UPLOADED';
      const filesCount = Number(r.signed_files_count) || 0;
      const teamsBadge = r.teams_forwarded_at
        ? `<div class="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600 dark:text-indigo-400 mt-0.5" title="Đã gửi lên ${escapeHtml(r.teams_forwarded_channel || 'Microsoft Teams')}"><i data-lucide="send" class="w-3 h-3"></i><span>Đã gửi Teams</span></div>`
        : '';
      const statusBadge = isSigned
        ? `<div class="flex flex-col items-start"><span class="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400"><i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> Đã ký (${filesCount} tệp)</span>${teamsBadge}</div>`
        : `<span class="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400"><i data-lucide="clock" class="w-3.5 h-3.5"></i> Chờ upload bản ký</span>`;

      const gearParts = [
        r.trays_count ? `Sóng ${escapeHtml(r.trays_count)}` : '',
        r.red_boxes_count ? `Cơm ${escapeHtml(r.red_boxes_count)}` : '',
        r.inox_pots_count ? `Canh ${escapeHtml(r.inox_pots_count)}` : '',
        r.milk_boxes_text ? `Sữa: ${escapeHtml(r.milk_boxes_text)}` : ''
      ].filter(Boolean);

      return `
        <tr class="hover:bg-gray-50/70 dark:hover:bg-white/5 transition-colors">
          <td class="px-3 py-3">
            <div class="font-semibold text-xs text-gray-900 dark:text-white">${escapeHtml(r.doc_code || '')}</div>
            <div class="text-[11px] text-gray-500 dark:text-gray-400 truncate max-w-[180px]" title="${escapeHtml(r.site_name || '')}">${escapeHtml(r.site_name || r.site_code || '')}</div>
          </td>
          <td class="px-3 py-3 whitespace-nowrap">
            <div class="text-xs text-gray-800 dark:text-gray-200">${escapeHtml(formatDateVi(r.doc_date || ''))}</div>
            <div class="text-[11px] text-gray-500 dark:text-gray-400">Bữa ${escapeHtml(r.meal_shift || 'Trưa')}</div>
          </td>
          <td class="px-3 py-3 whitespace-nowrap text-right">
            <div class="text-xs font-bold text-gray-900 dark:text-white">${Number(r.total_meals || 0).toLocaleString('vi-VN')} suất</div>
            <div class="text-[11px] text-gray-500 dark:text-gray-400">HS ${r.student_meals || 0} · GV ${r.teacher_meals || 0} · LM ${r.sample_meals || 0}</div>
          </td>
          <td class="px-3 py-3 text-[11px] text-gray-600 dark:text-gray-300 max-w-[210px]">
            ${gearParts.length ? gearParts.join(' · ') : '<span class="text-gray-400">—</span>'}
          </td>
          <td class="px-3 py-3 whitespace-nowrap">${statusBadge}</td>
          <td class="px-3 py-3 text-right whitespace-nowrap">
            <div class="inline-flex items-center justify-end gap-1">
              ${allowEdit ? `
              <button type="button" onclick="triggerQuickUploadSignedAcceptance('${idEsc}')" title="Upload ảnh hoặc PDF bản cứng đã ký đóng dấu" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold ${isSigned ? 'bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-200' : 'bg-emerald-600 hover:bg-emerald-700 text-white'} inline-flex items-center gap-1 transition-colors">
                <i data-lucide="upload" class="w-3.5 h-3.5"></i><span>${isSigned ? 'Thêm bản ký' : 'Upload bản ký'}</span>
              </button>` : ''}
              ${isSigned && allowEdit ? `
              <button type="button" onclick="sendMealAcceptanceToTeams('${idEsc}')" title="Gửi bản đã ký lên Group Microsoft Teams" class="px-2 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 dark:text-indigo-300 inline-flex items-center gap-1 transition-colors">
                <i data-lucide="send" class="w-3 h-3"></i><span>Gửi Teams</span>
              </button>` : ''}
              <button type="button" onclick="printMealAcceptanceForm('${idEsc}')" title="In bản cứng (A4)" class="btn-action-excel p-1.5 rounded-lg">
                <i data-lucide="printer" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" onclick="viewMealAcceptanceDetail('${idEsc}')" title="Xem chi tiết & bản đã ký" class="btn-action-view p-1.5 rounded-lg">
                <i data-lucide="eye" class="w-3.5 h-3.5"></i>
              </button>
              ${allowEdit ? `
              <button type="button" onclick="editMealAcceptanceRecord('${idEsc}')" title="Sửa số liệu" class="btn-action-edit p-1.5 rounded-lg">
                <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
              </button>` : ''}
              ${allowDelete ? `
              <button type="button" onclick="deleteMealAcceptanceRecord('${idEsc}')" title="Xóa biên bản" class="btn-action-delete p-1.5 rounded-lg">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  if (mobContainer) {
    mobContainer.innerHTML = rows.map(r => {
      const idEsc = escapeHtml(r.id || '');
      const isSigned = r.status === 'SIGNED_UPLOADED';
      const filesCount = Number(r.signed_files_count) || 0;
      const mobTeamsBadge = r.teams_forwarded_at
        ? `<span class="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1"><i data-lucide="send" class="w-3 h-3"></i>Đã gửi Teams</span>`
        : '';
      return `
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/50 p-3.5 space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs font-bold text-gray-900 dark:text-white truncate">${escapeHtml(r.doc_code || '')}</div>
              <div class="text-[11px] text-gray-500 dark:text-gray-400">${escapeHtml(r.site_name || '')} · ${escapeHtml(formatDateVi(r.doc_date || ''))} · Bữa ${escapeHtml(r.meal_shift || 'Trưa')}</div>
            </div>
            <div class="shrink-0 flex flex-col items-end gap-0.5">
              ${isSigned
                ? `<span class="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">Đã ký (${filesCount})</span>`
                : `<span class="text-[11px] font-medium text-amber-600 dark:text-amber-400">Chờ upload</span>`
              }
              ${mobTeamsBadge}
            </div>
          </div>
          <div class="text-[11px] text-gray-600 dark:text-gray-300 flex flex-wrap gap-x-3 gap-y-1">
            <span>Tổng: <b class="text-gray-900 dark:text-white">${Number(r.total_meals || 0).toLocaleString('vi-VN')} suất</b> (HS ${r.student_meals || 0} / GV ${r.teacher_meals || 0} / LM ${r.sample_meals || 0})</span>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-gray-100 dark:border-gray-800">
            ${allowEdit ? `
            <button type="button" onclick="triggerQuickUploadSignedAcceptance('${idEsc}')" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${isSigned ? 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200' : 'bg-emerald-600 text-white'} inline-flex items-center gap-1">
              <i data-lucide="upload" class="w-3.5 h-3.5"></i> ${isSigned ? 'Thêm bản ký' : 'Upload bản ký'}
            </button>` : ''}
            ${isSigned && allowEdit ? `
            <button type="button" onclick="sendMealAcceptanceToTeams('${idEsc}')" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 inline-flex items-center gap-1">
              <i data-lucide="send" class="w-3.5 h-3.5"></i> Gửi Teams
            </button>` : ''}
            <button type="button" onclick="printMealAcceptanceForm('${idEsc}')" title="In bản cứng" class="btn-action-excel p-1.5 rounded-lg">
              <i data-lucide="printer" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" onclick="viewMealAcceptanceDetail('${idEsc}')" title="Xem chi tiết" class="btn-action-view p-1.5 rounded-lg">
              <i data-lucide="eye" class="w-3.5 h-3.5"></i>
            </button>
            ${allowEdit ? `
            <button type="button" onclick="editMealAcceptanceRecord('${idEsc}')" title="Sửa" class="btn-action-edit p-1.5 rounded-lg">
              <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
            </button>` : ''}
            ${allowDelete ? `
            <button type="button" onclick="deleteMealAcceptanceRecord('${idEsc}')" title="Xóa" class="btn-action-delete p-1.5 rounded-lg">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const sec = document.getElementById('bcAcceptanceView');
    if (sec) lucide.createIcons({ root: sec });
  }
}

export function triggerQuickUploadSignedAcceptance(id: string): void {
  _maQuickUploadTargetId = id;
  const input = document.getElementById('maQuickUploadFileInput') as HTMLInputElement | null;
  if (input) {
    input.value = '';
    input.click();
  }
}

export async function onMaQuickUploadFileSelected(input: HTMLInputElement): Promise<void> {
  const targetId = _maQuickUploadTargetId;
  _maQuickUploadTargetId = null;
  if (!targetId || !input.files || input.files.length === 0) return;

  const rawFiles = Array.from(input.files);
  const readRes = await readFilesAsSignedAttachments(rawFiles);
  input.value = '';
  if (!readRes.ok || readRes.files.length === 0) {
    showToast(readRes.error || 'Không đọc được tệp đã chọn.');
    return;
  }

  const targetRec = maRecordsList.find(r => r.id === targetId);
  const siteCode = extractSiteCode(targetRec?.site_code || getActiveSiteInfo().siteCode || 'SITE') || 'SITE';

  showLoading('Đang tải bản đã ký đóng dấu lên hệ thống...');
  let didForwardAuto = false;
  try {
    const filesToSave: MealAcceptanceSignedFile[] = [];
    let supabaseFailCount = 0;
    for (let i = 0; i < readRes.files.length; i++) {
      const fileMeta = readRes.files[i];
      const rawFile = rawFiles[i];
      let publicUrl = '';
      if (rawFile) {
        try {
          showLoading(`Đang tải bản ký (${i + 1}/${readRes.files.length}) lên lưu trữ đám mây...`);
          const uploaded = await uploadVoucherFileToSupabase(rawFile, `bien-ban-nghiem-thu/${siteCode}`);
          if (isSafePublicHttpsUrl(uploaded?.url)) {
            publicUrl = uploaded.url;
          }
        } catch (upErr) {
          supabaseFailCount++;
          console.warn('Supabase upload warning for meal acceptance:', upErr);
        }
      }
      filesToSave.push(publicUrl ? { ...fileMeta, publicUrl } : fileMeta);
    }

    showLoading('Đang lưu bản đã ký vào cơ sở dữ liệu...');
    const res = await fetch('/api/meal-acceptance', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: targetId,
        mode: 'append_files',
        signed_files: filesToSave
      })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast('Lỗi upload: ' + (json.error || 'Không thể lưu tệp'));
      return;
    }

    await loadMealAcceptanceList();
    if (_maActiveDetailRecord && _maActiveDetailRecord.id === targetId) {
      await viewMealAcceptanceDetail(targetId);
    }

    const forwardToggle = document.getElementById('maForwardTeamsToggle') as HTMLInputElement | null;
    if (forwardToggle && forwardToggle.checked) {
      didForwardAuto = true;
      await sendMealAcceptanceToTeams(targetId, { isAutoAfterUpload: true });
    } else {
      showToast(
        supabaseFailCount > 0
          ? 'Đã upload bản đã ký lên hệ thống (một số tệp chưa tạo được link đám mây để gửi Teams).'
          : 'Đã upload bản cứng đã ký đóng dấu thành công!'
      );
    }
  } catch (err: any) {
    showToast('Lỗi kết nối: ' + (err?.message || String(err)));
  } finally {
    if (!didForwardAuto) hideLoading();
  }
}

export async function sendMealAcceptanceToTeams(
  id: string,
  opts?: { isAutoAfterUpload?: boolean }
): Promise<void> {
  if (!id) return;
  showLoading(
    opts?.isAutoAfterUpload
      ? 'Đang chuyển tiếp bản đã ký lên Group Microsoft Teams...'
      : 'Đang chuẩn bị bản ký & gửi lên Group Teams...'
  );

  try {
    const res = await fetch(`/api/meal-acceptance?id=${encodeURIComponent(id)}`);
    const json = await res.json();
    if (!res.ok || !json.success || !json.data) {
      showToast('Lỗi: ' + (json.error || 'Không tìm thấy biên bản nghiệm thu'));
      return;
    }

    const rec: MealAcceptanceRecord = json.data;
    const files: MealAcceptanceSignedFile[] = Array.isArray(rec.signed_files) ? [...rec.signed_files] : [];
    if (files.length === 0) {
      showToast('Biên bản này chưa có bản cứng đã ký. Vui lòng Upload bản ký trước khi gửi Teams.');
      return;
    }

    const forwardSiteSel = document.getElementById('maForwardTeamsSite') as HTMLSelectElement | null;
    const resolvedFromRec = resolveTeamsChannelForSite(rec.site_code);
    const selectedCode = (forwardSiteSel?.value || '').trim();
    const targetSiteCode = selectedCode || resolvedFromRec?.site_code || '';
    if (!targetSiteCode || !resolveTeamsChannelForSite(targetSiteCode)) {
      showToast('Site này chưa được cấu hình kênh Microsoft Teams.');
      return;
    }

    let didBackfill = false;
    const publicFiles: Array<{ name: string; url: string; type?: string }> = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (isSafePublicHttpsUrl(f.publicUrl)) {
        publicFiles.push({ name: f.name, url: String(f.publicUrl), type: f.type });
        continue;
      }
      if (isSafeAllowedDataUrl(f.dataUrl, f.type)) {
        const blob = dataUrlToBlob(f.dataUrl, f.type);
        if (blob) {
          try {
            showLoading(`Đang tạo link ảnh/PDF (${i + 1}/${files.length}) để gửi Teams...`);
            const rawFile = new File([blob], f.name || `bien-ban-${i + 1}`, { type: f.type || blob.type });
            const uploaded = await uploadVoucherFileToSupabase(rawFile, `bien-ban-nghiem-thu/${rec.site_code || targetSiteCode}`);
            if (isSafePublicHttpsUrl(uploaded?.url)) {
              files[i] = { ...f, publicUrl: uploaded.url };
              didBackfill = true;
              publicFiles.push({ name: f.name, url: uploaded.url, type: f.type });
            }
          } catch (upErr) {
            console.warn('Backfill Supabase upload failed:', upErr);
          }
        }
      }
    }

    const gearSummary = [
      rec.trays_count ? `Sóng ${rec.trays_count}` : '',
      rec.red_boxes_count ? `Thùng đỏ ${rec.red_boxes_count}` : '',
      rec.inox_pots_count ? `Thùng inox ${rec.inox_pots_count}` : '',
      rec.milk_boxes_text ? `Sữa: ${rec.milk_boxes_text}` : ''
    ].filter(Boolean).join(' · ');

    const timeRange = (rec.start_time || rec.end_time)
      ? `${rec.start_time || '--:--'} → ${rec.end_time || '--:--'}`
      : '';

    const customFacts: Array<{ label: string; value: string }> = [
      { label: 'Điểm nhận / Mã biên bản', value: rec.doc_code || rec.id || '' },
      { label: 'Site', value: rec.site_name ? `${rec.site_code} — ${rec.site_name}` : (rec.site_code || '') },
      { label: 'Ngày & Bữa ăn', value: `${formatDateVi(rec.doc_date || '')} · Bữa ${rec.meal_shift || 'Trưa'}${timeRange ? ` (${timeRange})` : ''}` },
      { label: 'Tổng suất ăn', value: `${Number(rec.total_meals || 0).toLocaleString('vi-VN')} suất (HS ${rec.student_meals || 0} · GV ${rec.teacher_meals || 0} · LM ${rec.sample_meals || 0})` },
      ...(gearSummary ? [{ label: 'Dụng cụ giao nhận', value: gearSummary }] : []),
      ...(rec.cnsb_rep_name ? [{ label: 'Đại diện CNSB', value: rec.cnsb_rep_name }] : []),
      ...(rec.customer_rep_name ? [{ label: 'Đại diện Khách hàng', value: rec.customer_rep_name }] : []),
      ...(rec.driver_name ? [{ label: 'Lái xe', value: `${rec.driver_name}${rec.driver_plate ? ` (${rec.driver_plate})` : ''}` }] : [])
    ].filter(item => item.value);

    showLoading('Đang gửi biên bản đã ký lên Group Microsoft Teams...');
    const fwd = await forwardVoucherToTeams({
      docType: 'meal_acceptance',
      targetSiteCode,
      maCT: rec.doc_code || rec.id || '',
      siteName: rec.site_name ? `${rec.site_code} — ${rec.site_name}` : (rec.site_code || ''),
      loaiHoaDon: `Biên bản nghiệm thu (Bữa ${rec.meal_shift || 'Trưa'})`,
      ngayXuat: formatDateVi(rec.doc_date || ''),
      ngayNhan: formatDateVi(rec.doc_date || ''),
      nguoiGiao: rec.cnsb_rep_name || '',
      nguoiNhan: rec.customer_rep_name || '',
      nguoiNhap: rec.created_by || rec.cnsb_rep_name || '',
      customFacts,
      files: publicFiles
    });

    if (fwd.status === 'sent') {
      await fetch('/api/meal-acceptance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          mode: 'mark_teams_forwarded',
          teams_forwarded_channel: fwd.channel?.channel_name || targetSiteCode,
          ...(didBackfill ? { signed_files: files } : {})
        })
      });
    } else if (didBackfill) {
      await fetch('/api/meal-acceptance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          mode: 'replace_files',
          signed_files: files
        })
      });
    }

    await loadMealAcceptanceList();

    const detailModal = document.getElementById('maDetailModal');
    if (detailModal && !detailModal.classList.contains('hidden') && _maActiveDetailRecord?.id === id) {
      _maActiveDetailRecord = {
        ...rec,
        signed_files: files,
        signed_files_count: files.length,
        ...(fwd.status === 'sent' ? {
          teams_forwarded_at: new Date().toISOString(),
          teams_forwarded_channel: fwd.channel?.channel_name || targetSiteCode
        } : {})
      };
      renderMealAcceptanceDetailModal(_maActiveDetailRecord);
    }

    const rawChannelUrl = fwd.channel?.channel_url || '';
    const safeChannelUrl = /^https:\/\/(teams\.microsoft\.com|teams\.live\.com)\//i.test(rawChannelUrl) ? rawChannelUrl : '';
    const channelLabel = escapeHtml(fwd.channel?.site_label || targetSiteCode);
    const channelName = escapeHtml(fwd.channel?.channel_name || '');

    let teamsStatusHtml = '';
    if (fwd.status === 'sent') {
      teamsStatusHtml = `
        <div class="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/70 dark:bg-emerald-950/30 text-left text-xs text-emerald-800 dark:text-emerald-200 space-y-1.5">
          <div class="font-semibold">✓ Đã tự động chuyển tiếp lên Microsoft Teams (${channelLabel})</div>
          <div class="text-[11px] opacity-90">Thông tin biên bản kèm ${publicFiles.length} bản đã ký đã được đăng lên kênh <b>${channelName}</b>.</div>
          ${safeChannelUrl ? `<a href="${escapeHtml(safeChannelUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-semibold underline underline-offset-2 pt-0.5">Mở kênh Teams để xem</a>` : ''}
        </div>
      `;
    } else if (fwd.status === 'copied_manual' || fwd.status === 'webhook_error') {
      teamsStatusHtml = `
        <div class="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-left text-xs text-indigo-900 dark:text-indigo-200 space-y-2">
          <div class="font-semibold">${fwd.status === 'webhook_error' ? 'Không thể đẩy tự động qua Webhook' : 'Đã sao chép sẵn nội dung & link bản đã ký'}</div>
          <div class="text-[11px] opacity-90">
            ${fwd.status === 'webhook_error' && fwd.error ? escapeHtml(fwd.error) + ' — ' : ''}
            Bấm mở kênh <b>${channelName || channelLabel}</b> rồi dán (<b>Ctrl+V</b>) để gửi ngay mà không cần tải lại ảnh.
          </div>
          <div class="flex flex-wrap items-center gap-2 pt-0.5">
            ${safeChannelUrl ? `<a href="${escapeHtml(safeChannelUrl)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs inline-flex items-center gap-1">Mở Group Teams ${channelLabel}</a>` : ''}
            <button type="button" onclick="copyLastVoucherTeamsMessage()" class="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-900 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-semibold text-xs">Copy lại nội dung</button>
          </div>
        </div>
      `;
    } else {
      teamsStatusHtml = `
        <div class="p-3 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/30 text-left text-xs text-amber-800 dark:text-amber-200">
          ${escapeHtml(fwd.error || 'Chưa tìm thấy kênh Microsoft Teams cho site này.')}
        </div>
      `;
    }

    openGeneralModal(
      opts?.isAutoAfterUpload ? 'Upload Bản Ký & Gửi Teams' : 'Gửi Biên Bản Lên Microsoft Teams',
      `
        <div class="text-center py-3 space-y-3">
          <div class="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto text-lg font-bold">✓</div>
          <div class="text-base font-semibold text-gray-800 dark:text-gray-100">
            ${opts?.isAutoAfterUpload ? 'Đã lưu bản cứng đã ký đóng dấu!' : 'Đã chuẩn bị thông tin biên bản đã ký!'}
          </div>
          <div class="text-xs text-gray-500 dark:text-gray-400">
            Biên bản: <b class="text-brand-600 text-sm">${escapeHtml(rec.doc_code || rec.id || '')}</b> · ${files.length} tệp bản ký
          </div>
          ${teamsStatusHtml}
          <div class="flex items-center justify-center gap-2 pt-1">
            <button type="button" onclick="closeGeneralModal()" class="btn btn-primary text-xs">Đóng</button>
          </div>
        </div>
      `
    );
  } catch (err: any) {
    showToast('Lỗi gửi Teams: ' + (err?.message || String(err)));
  } finally {
    hideLoading();
  }
}

export async function viewMealAcceptanceDetail(id: string): Promise<void> {
  showLoading('Đang tải chi tiết biên bản...');
  try {
    const res = await fetch(`/api/meal-acceptance?id=${encodeURIComponent(id)}`);
    const json = await res.json();
    if (!res.ok || !json.success || !json.data) {
      showToast('Lỗi: ' + (json.error || 'Không tìm thấy biên bản'));
      return;
    }
    const rec: MealAcceptanceRecord = json.data;
    _maActiveDetailRecord = rec;
    renderMealAcceptanceDetailModal(rec);
  } catch (err: any) {
    showToast('Lỗi kết nối: ' + (err?.message || String(err)));
  } finally {
    hideLoading();
  }
}

function renderMealAcceptanceDetailModal(rec: MealAcceptanceRecord): void {
  revokeActiveBlobUrls();
  const modal = document.getElementById('maDetailModal');
  const titleEl = document.getElementById('maDetailModalTitle');
  const subEl = document.getElementById('maDetailModalSub');
  const bodyEl = document.getElementById('maDetailModalBody');
  const footerEl = document.getElementById('maDetailModalFooter');
  if (!modal || !bodyEl) return;

  const idEsc = escapeHtml(rec.id || '');
  const isSigned = rec.status === 'SIGNED_UPLOADED';
  const files: MealAcceptanceSignedFile[] = Array.isArray(rec.signed_files) ? rec.signed_files : [];
  const allowEdit = canEditAcceptance();

  if (titleEl) titleEl.textContent = `Biên bản nghiệm thu: ${rec.doc_code || ''}`;
  if (subEl) subEl.textContent = `${rec.site_name || rec.site_code} · Ngày ${formatDateVi(rec.doc_date)} · Bữa ${rec.meal_shift}`;

  const qtyStatusLabel =
    rec.qty_status === 'SUFFICIENT' ? 'Đủ số lượng'
      : (rec.qty_status === 'SHORTAGE' ? 'Thiếu số lượng' : 'Để trống (tích tay)');

  let filesHtml = '';
  if (files.length === 0) {
    filesHtml = `
      <div class="rounded-xl border border-dashed border-gray-300 dark:border-gray-700 bg-gray-50/70 dark:bg-white/2 p-6 text-center space-y-2">
        <div class="text-xs font-semibold text-gray-700 dark:text-gray-200">Chưa upload bản cứng đã ký tên &amp; đóng dấu</div>
        <div class="text-[11px] text-gray-500 dark:text-gray-400">Sau khi mang biên bản tới điểm nhận ký xác nhận, bấm nút bên dưới để tải ảnh chụp hoặc file PDF lên lưu trữ.</div>
        ${allowEdit ? `
        <button type="button" onclick="triggerQuickUploadSignedAcceptance('${idEsc}')" class="btn btn-primary text-xs mt-1">
          <i data-lucide="upload" class="w-4 h-4"></i> Upload bản đã ký
        </button>` : ''}
      </div>
    `;
  } else {
    filesHtml = `<div class="grid grid-cols-1 md:grid-cols-2 gap-3">` + files.map((f, idx) => {
      const safeData = isSafeAllowedDataUrl(f.dataUrl, f.type);
      const safeRemote = !safeData && isSafePublicHttpsUrl(f.publicUrl) ? String(f.publicUrl) : '';
      const isPdf = f.type === 'application/pdf' || /\.pdf(\?.*)?$/i.test(f.name || '');
      let previewBlock = '';
      let downloadHref = '#';
      let canDownload = false;
      if (safeData) {
        const blob = dataUrlToBlob(f.dataUrl, f.type);
        if (blob) {
          const blobUrl = URL.createObjectURL(blob);
          _maActiveBlobUrls.push(blobUrl);
          downloadHref = blobUrl;
          canDownload = true;
          if (isPdf) {
            previewBlock = `<iframe src="${blobUrl}" title="${escapeHtml(f.name)}" class="w-full h-72 rounded-lg border border-gray-200 dark:border-gray-700 bg-white"></iframe>`;
          } else {
            previewBlock = `<img src="${blobUrl}" alt="${escapeHtml(f.name)}" class="w-full max-h-72 object-contain rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">`;
          }
        }
      } else if (safeRemote) {
        downloadHref = safeRemote;
        canDownload = true;
        const safeRemoteEsc = escapeHtml(safeRemote);
        if (isPdf) {
          previewBlock = `<iframe src="${safeRemoteEsc}" title="${escapeHtml(f.name)}" class="w-full h-72 rounded-lg border border-gray-200 dark:border-gray-700 bg-white"></iframe>`;
        } else {
          previewBlock = `<img src="${safeRemoteEsc}" alt="${escapeHtml(f.name)}" class="w-full max-h-72 object-contain rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">`;
        }
      }
      return `
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/50 p-3 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div class="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</div>
            <div class="flex items-center gap-1 shrink-0">
              ${canDownload ? `<a href="${escapeHtml(downloadHref)}" ${safeData ? `download="${escapeHtml(f.name)}"` : 'target="_blank" rel="noopener noreferrer"'} title="Tải tệp về máy" class="btn-action-view p-1.5 rounded-lg inline-flex"><i data-lucide="download" class="w-3.5 h-3.5"></i></a>` : ''}
              ${allowEdit ? `<button type="button" onclick="deleteSignedFileFromAcceptance('${idEsc}', ${idx})" title="Xóa tệp này" class="btn-action-delete p-1.5 rounded-lg"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
            </div>
          </div>
          ${previewBlock || '<div class="p-4 text-center text-xs text-gray-400">Không thể xem trước tệp này</div>'}
        </div>
      `;
    }).join('') + `</div>`;
  }

  bodyEl.innerHTML = `
    <div class="space-y-4">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
          <div class="text-[11px] text-gray-500">Tổng suất ăn</div>
          <div class="text-lg font-bold text-gray-900 dark:text-white mt-0.5">${Number(rec.total_meals || 0).toLocaleString('vi-VN')}</div>
          <div class="text-[11px] text-gray-500">HS ${rec.student_meals || 0} · GV ${rec.teacher_meals || 0} · LM ${rec.sample_meals || 0}</div>
        </div>
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
          <div class="text-[11px] text-gray-500">Sóng &amp; Thùng</div>
          <div class="text-xs font-semibold text-gray-800 dark:text-gray-200 mt-1">Sóng: ${escapeHtml(rec.trays_count || '—')} · Cơm: ${escapeHtml(rec.red_boxes_count || '—')}</div>
          <div class="text-[11px] text-gray-500 mt-0.5">Canh: ${escapeHtml(rec.inox_pots_count || '—')} · Sữa: ${escapeHtml(rec.milk_boxes_text || '—')}</div>
        </div>
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
          <div class="text-[11px] text-gray-500">Giờ phát &amp; Nghiệm thu</div>
          <div class="text-xs font-semibold text-gray-800 dark:text-gray-200 mt-1">${escapeHtml(rec.start_time || '--:--')} → ${escapeHtml(rec.end_time || '--:--')}</div>
          <div class="text-[11px] text-gray-500 mt-0.5">${escapeHtml(qtyStatusLabel)}</div>
        </div>
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
          <div class="text-[11px] text-gray-500">Bản cứng đã ký</div>
          <div class="text-xs font-semibold mt-1 ${isSigned ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}">
            ${isSigned ? `Đã upload (${files.length} tệp)` : 'Chờ upload'}
          </div>
          ${rec.teams_forwarded_at
            ? `<div class="text-[11px] text-indigo-600 dark:text-indigo-400 mt-0.5 truncate" title="${escapeHtml(rec.teams_forwarded_channel || '')}">Đã gửi Teams: ${escapeHtml(rec.teams_forwarded_channel || 'Group Teams')}</div>`
            : `<div class="text-[11px] text-gray-500 mt-0.5 truncate">CNSB: ${escapeHtml(rec.cnsb_rep_name || '—')}</div>`
          }
        </div>
      </div>

      <div class="rounded-xl border border-gray-200 dark:border-gray-800 p-3.5 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div><span class="text-gray-400">Đại diện CNSB:</span> <b class="text-gray-800 dark:text-gray-200">${escapeHtml(rec.cnsb_rep_name || '—')}</b> ${rec.cnsb_sign_date ? `(${escapeHtml(formatDateVi(rec.cnsb_sign_date))})` : ''}</div>
        <div><span class="text-gray-400">Đại diện Khách hàng:</span> <b class="text-gray-800 dark:text-gray-200">${escapeHtml(rec.customer_rep_name || '—')}</b></div>
        <div><span class="text-gray-400">Lái xe:</span> <b class="text-gray-800 dark:text-gray-200">${escapeHtml(rec.driver_name || '—')}</b> ${rec.driver_plate ? `(${escapeHtml(rec.driver_plate)})` : ''}</div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-semibold text-gray-800 dark:text-gray-200">
            Bản cứng đã ký tên &amp; đóng dấu (${files.length}/${MAX_SIGNED_FILES})
          </h4>
          ${allowEdit && files.length > 0 && files.length < MAX_SIGNED_FILES ? `
          <button type="button" onclick="triggerQuickUploadSignedAcceptance('${idEsc}')" class="btn btn-secondary text-xs py-1">
            <i data-lucide="plus" class="w-3.5 h-3.5"></i> Thêm ảnh / PDF
          </button>` : ''}
        </div>
        ${filesHtml}
      </div>
    </div>
  `;

  if (footerEl) {
    footerEl.innerHTML = `
      ${files.length > 0 && allowEdit ? `
      <button type="button" onclick="sendMealAcceptanceToTeams('${idEsc}')" class="btn btn-secondary text-xs text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40">
        <i data-lucide="send" class="w-4 h-4"></i> Gửi lên Group Teams
      </button>` : ''}
      <button type="button" onclick="downloadMealAcceptanceDoc('${idEsc}')" class="btn btn-secondary text-xs">
        <i data-lucide="file-down" class="w-4 h-4"></i> Tải Word (.doc)
      </button>
      <button type="button" onclick="printMealAcceptanceForm('${idEsc}')" class="btn btn-secondary text-xs">
        <i data-lucide="printer" class="w-4 h-4"></i> In bản cứng (A4)
      </button>
      <button type="button" onclick="closeMealAcceptanceDetailModal()" class="btn btn-primary text-xs">Đóng</button>
    `;
  }

  modal.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: modal });
  }
}

export function closeMealAcceptanceDetailModal(): void {
  const modal = document.getElementById('maDetailModal');
  if (modal) modal.classList.add('hidden');
  revokeActiveBlobUrls();
}

export async function deleteSignedFileFromAcceptance(recordId: string, fileIdx: number): Promise<void> {
  if (!_maActiveDetailRecord || _maActiveDetailRecord.id !== recordId) return;
  const confirmed = await showAppConfirmModal('Bạn có chắc chắn muốn gỡ tệp đính kèm này khỏi biên bản?', {
    title: 'Xóa tệp đã upload',
    confirmText: 'Xóa tệp',
    danger: true
  });
  if (!confirmed) return;

  const nextFiles = (Array.isArray(_maActiveDetailRecord.signed_files) ? [..._maActiveDetailRecord.signed_files] : []).filter((_, idx) => idx !== fileIdx);
  showLoading('Đang cập nhật tệp đính kèm...');
  try {
    const res = await fetch('/api/meal-acceptance', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: recordId,
        mode: 'replace_files',
        signed_files: nextFiles
      })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast('Lỗi: ' + (json.error || 'Không thể xóa tệp'));
      return;
    }
    showToast('Đã gỡ tệp đính kèm.');
    await loadMealAcceptanceList();
    await viewMealAcceptanceDetail(recordId);
  } catch (err: any) {
    showToast('Lỗi kết nối: ' + (err?.message || String(err)));
  } finally {
    hideLoading();
  }
}

export async function editMealAcceptanceRecord(id: string): Promise<void> {
  showLoading('Đang nạp dữ liệu biên bản...');
  try {
    const res = await fetch(`/api/meal-acceptance?id=${encodeURIComponent(id)}`);
    const json = await res.json();
    if (!res.ok || !json.success || !json.data) {
      showToast('Lỗi: ' + (json.error || 'Không tìm thấy biên bản'));
      return;
    }
    const r: MealAcceptanceRecord = json.data;
    _maEditingId = r.id || id;

    setElVal('maSiteName', r.site_name || '');
    setElVal('maDocCode', r.doc_code || '');
    setElVal('maDocDate', r.doc_date || getTodayIso());
    setSelectedShift(r.meal_shift || 'Trưa');

    setElVal('maStudentMeals', r.student_meals || '');
    setElVal('maTeacherMeals', r.teacher_meals || '');
    setElVal('maSampleMeals', r.sample_meals || '');

    const dS = r.rows_detail?.student || {};
    const dT = r.rows_detail?.teacher || {};
    const dM = r.rows_detail?.sample || {};
    setElVal('maStudentTrays', dS.trays || '');
    setElVal('maStudentRed', dS.red_boxes || '');
    setElVal('maStudentInox', dS.inox_pots || '');
    setElVal('maStudentMilk', dS.milk_boxes || '');
    setElVal('maStudentNote', dS.note || '');

    setElVal('maTeacherTrays', dT.trays || '');
    setElVal('maTeacherRed', dT.red_boxes || '');
    setElVal('maTeacherInox', dT.inox_pots || '');
    setElVal('maTeacherMilk', dT.milk_boxes || '');
    setElVal('maTeacherNote', dT.note || '');

    setElVal('maSampleTrays', dM.trays || '');
    setElVal('maSampleRed', dM.red_boxes || '');
    setElVal('maSampleInox', dM.inox_pots || '');
    setElVal('maSampleMilk', dM.milk_boxes || '');
    setElVal('maSampleNote', dM.note || '');

    setElVal('maTotalTrays', r.trays_count || '');
    setElVal('maTotalRed', r.red_boxes_count || '');
    setElVal('maTotalInox', r.inox_pots_count || '');
    setElVal('maTotalMilk', r.milk_boxes_text || '');
    setElVal('maQtyStatus', r.qty_status || 'UNSET');
    setElVal('maStartTime', r.start_time || '');
    setElVal('maEndTime', r.end_time || '');

    setElVal('maCnsbRepName', r.cnsb_rep_name || '');
    setElVal('maCnsbSignDate', r.cnsb_sign_date || '');
    setElVal('maCustomerRepName', r.customer_rep_name || '');
    setElVal('maCustomerSignDate', r.customer_sign_date || '');

    setElVal('maDriverName', r.driver_name || '');
    setElVal('maDriverPlate', r.driver_plate || '');
    setElVal('maDriverReceiveTime', r.driver_receive_time || '');
    setElVal('maDriverSignDate', r.driver_sign_date || '');

    // Open optional details block if customer/driver info exists
    const extraDetails = document.getElementById('maOptionalExtraDetails') as HTMLDetailsElement | null;
    if (extraDetails && (r.customer_rep_name || r.driver_name || r.driver_plate)) {
      extraDetails.open = true;
    }

    recalcMealAcceptanceTotals();

    const editBanner = document.getElementById('maEditingBanner');
    const editCodeEl = document.getElementById('maEditingCodeLabel');
    if (editBanner) editBanner.classList.remove('hidden');
    if (editCodeEl) editCodeEl.textContent = r.doc_code || r.id || '';
    const saveBtnText = document.getElementById('maSaveBtnText');
    if (saveBtnText) saveBtnText.textContent = 'Cập nhật biên bản';

    const formCard = document.getElementById('maFormCard');
    if (formCard) formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`Đang chỉnh sửa biên bản "${r.doc_code || ''}".`);
  } catch (err: any) {
    showToast('Lỗi kết nối: ' + (err?.message || String(err)));
  } finally {
    hideLoading();
  }
}

export async function deleteMealAcceptanceRecord(id: string): Promise<void> {
  const rec = maRecordsList.find(r => r.id === id);
  const confirmed = await showAppConfirmModal(
    `Bạn có chắc chắn muốn xóa biên bản nghiệm thu "${rec?.doc_code || id}"? Thao tác này không thể hoàn tác.`,
    { title: 'Xóa biên bản nghiệm thu', confirmText: 'Xóa biên bản', danger: true }
  );
  if (!confirmed) return;

  showLoading('Đang xóa biên bản...');
  try {
    const res = await fetch(`/api/meal-acceptance?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast('Lỗi: ' + (json.error || 'Không thể xóa biên bản'));
      return;
    }
    if (_maEditingId === id) resetMealAcceptanceForm(true);
    showToast('Đã xóa biên bản nghiệm thu!');
    await loadMealAcceptanceList();
  } catch (err: any) {
    showToast('Lỗi kết nối: ' + (err?.message || String(err)));
  } finally {
    hideLoading();
  }
}
