import { CateringReportImage, CateringReportPayload, CateringStaffRow } from './types';
import { escapeHtml } from '@/ts/utils/formatters';

export let bcAnhFiles: CateringReportImage[] = [];
let bcStaffRows: CateringStaffRow[] = [];
let bcStaffSearchQuery = '';
let bcLastLoadedSite = '';
let bcEditingReportId: string | null = null;

declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const showToast: (msg: string, type?: string) => void;
declare const openGeneralModal: (title: string, bodyHtml: string) => void;
declare const closeGeneralModal: () => void;
declare const lucide: any;

function getActiveBcSiteCode(): string {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const globalSel = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '';
  const bcSiteVal = (document.getElementById('bcSite') as HTMLSelectElement | null)?.value || '';
  const assigned = w.gCurrentUser?.assignedSite || '';
  const saved = typeof localStorage !== 'undefined' ? (localStorage.getItem('orbit_user_site') || '') : '';

  const pickCode = (raw: string): string => {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (s.toUpperCase() === 'ALL' || s.toLowerCase().includes('tất cả')) return 'ALL';
    const m = s.match(/\b([KD][0-9]{3}|R[0-9]{3})\b/i);
    if (m) return m[1].toUpperCase();
    return s.toUpperCase();
  };

  const canSwitch = typeof w.canUserSwitchSite === 'function' ? w.canUserSwitchSite(w.gCurrentUser) : (w.gCurrentUser?.role === 'ADMIN');
  if (!canSwitch && assigned && assigned.toUpperCase() !== 'ALL') {
    return pickCode(assigned);
  }
  const fromGlobal = pickCode(globalSel);
  if (fromGlobal === 'ALL') return 'ALL';
  if (fromGlobal) return fromGlobal;
  const fromBc = pickCode(bcSiteVal);
  if (fromBc) return fromBc;
  const fromSaved = pickCode(saved);
  if (fromSaved) return fromSaved;
  return 'ALL';
}

export function getStaffMealCode(r: Pick<CateringStaffRow, 'meal_s' | 'meal_t' | 'meal_c'>): string {
  return `${r.meal_s ? 'S' : ''}${r.meal_t ? 'T' : ''}${r.meal_c ? 'C' : ''}`;
}

export function bcUpdateStaffSummary(): void {
  const badge = document.getElementById('bcStaffSummaryBadge');
  if (!badge) return;
  const total = bcStaffRows.length;
  const present = bcStaffRows.filter(r => (Number(r.work_days) || 0) > 0).length;
  const totalDays = bcStaffRows.reduce((s, r) => s + (Number(r.work_days) || 0), 0);
  const totalOt = bcStaffRows.reduce((s, r) => s + (Number(r.ot_hours) || 0), 0);
  const cntS = bcStaffRows.filter(r => !!r.meal_s).length;
  const cntT = bcStaffRows.filter(r => !!r.meal_t).length;
  const cntC = bcStaffRows.filter(r => !!r.meal_c).length;
  const totalMeals = cntS + cntT + cntC;
  badge.textContent = `Có mặt: ${present}/${total} NV • Công: ${Math.round(totalDays * 100) / 100} • OT: ${Math.round(totalOt * 100) / 100}h • Ăn NV: ${totalMeals} (S:${cntS}/T:${cntT}/C:${cntC})`;
}

function renderMealPillCheckbox(idx: number, key: 'meal_s' | 'meal_t' | 'meal_c', label: string, checked: boolean, activeClass: string): string {
  const baseCls = checked
    ? activeClass
    : 'bg-white dark:bg-gray-900 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600';
  return `
    <label class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer select-none transition-colors ${baseCls}" data-staff-meal-pill="${idx}:${key}">
      <input
        type="checkbox"
        ${checked ? 'checked' : ''}
        data-staff-idx="${idx}"
        data-staff-meal="${key}"
        onchange="bcToggleStaffMeal(${idx}, '${key}', this.checked)"
        class="w-3.5 h-3.5 rounded accent-brand-600 cursor-pointer"
      >
      <span>${label}</span>
    </label>
  `;
}

export function bcRenderStaffList(): void {
  const tbody = document.getElementById('bcStaffTableBody');
  const mob = document.getElementById('bcStaffMobileList');
  const q = bcStaffSearchQuery.toLowerCase().trim();

  const indexed = bcStaffRows.map((row, idx) => ({ row, idx }));
  const filtered = q
    ? indexed.filter(({ row }) =>
        row.emp_code.toLowerCase().includes(q) ||
        row.full_name.toLowerCase().includes(q) ||
        (row.job_title || '').toLowerCase().includes(q)
      )
    : indexed;

  bcUpdateStaffSummary();

  const siteCode = getActiveBcSiteCode();
  if (!bcStaffRows.length) {
    const emptyMsg = siteCode === 'ALL'
      ? 'Vui lòng chọn một Điểm bán (Site) cụ thể trên thanh điều hướng phía trên để tải danh sách nhân viên ca bếp.'
      : `Chưa có nhân viên đang làm việc nào thuộc site ${escapeHtml(siteCode)} trong danh mục Quản lý nhân sự.`;
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-xs text-gray-500 dark:text-gray-400">${emptyMsg}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-4 text-center text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-900/40 rounded-xl border border-gray-200 dark:border-gray-800">${emptyMsg}</div>`;
    return;
  }

  if (!filtered.length) {
    const noMatch = 'Không tìm thấy nhân viên nào khớp từ khóa lọc.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-xs text-gray-400">${noMatch}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-4 text-center text-xs text-gray-400 bg-gray-50 dark:bg-gray-900/40 rounded-xl border border-gray-200 dark:border-gray-800">${noMatch}</div>`;
    return;
  }

  const sCls = 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700';
  const tCls = 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700';
  const cCls = 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700';

  if (tbody) {
    tbody.innerHTML = filtered.map(({ row, idx }, displayIdx) => `
      <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors">
        <td class="p-2.5 text-center font-mono text-xs text-gray-500">${displayIdx + 1}</td>
        <td class="p-2.5 font-mono font-bold text-xs text-brand-600 dark:text-brand-400 whitespace-nowrap">${escapeHtml(row.emp_code)}</td>
        <td class="p-2.5 text-xs font-semibold text-gray-900 dark:text-white">${escapeHtml(row.full_name)}</td>
        <td class="p-2.5 text-xs text-gray-600 dark:text-gray-300">${escapeHtml(row.job_title || '—')}</td>
        <td class="p-2.5 text-center">
          <input
            type="number"
            min="0"
            max="2"
            step="0.5"
            value="${row.work_days}"
            data-staff-idx="${idx}"
            data-staff-field="work_days"
            oninput="bcUpdateStaffField(${idx}, 'work_days', this.value)"
            class="input num text-center font-semibold w-20 mx-auto py-1 text-xs"
            title="Nếu đi làm thì để số 1, nghỉ để 0"
          >
        </td>
        <td class="p-2.5 text-center">
          <input
            type="number"
            min="0"
            max="24"
            step="0.5"
            value="${row.ot_hours}"
            data-staff-idx="${idx}"
            data-staff-field="ot_hours"
            oninput="bcUpdateStaffField(${idx}, 'ot_hours', this.value)"
            class="input num text-center font-medium w-20 mx-auto py-1 text-xs"
            title="Số giờ tăng ca (OT)"
          >
        </td>
        <td class="p-2 text-center">
          <div class="inline-flex items-center justify-center gap-1.5">
            ${renderMealPillCheckbox(idx, 'meal_s', 'Sáng', !!row.meal_s, sCls)}
            ${renderMealPillCheckbox(idx, 'meal_t', 'Trưa', !!row.meal_t, tCls)}
            ${renderMealPillCheckbox(idx, 'meal_c', 'Chiều', !!row.meal_c, cCls)}
          </div>
        </td>
      </tr>
    `).join('');
  }

  if (mob) {
    mob.innerHTML = filtered.map(({ row, idx }, displayIdx) => `
      <div class="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="text-[11px] font-mono text-gray-400">#${displayIdx + 1}</span>
              <span class="font-mono font-bold text-xs text-brand-600 dark:text-brand-400">${escapeHtml(row.emp_code)}</span>
            </div>
            <div class="font-semibold text-xs text-gray-900 dark:text-white mt-0.5">${escapeHtml(row.full_name)}</div>
            <div class="text-[11px] text-gray-500 dark:text-gray-400">${escapeHtml(row.job_title || '—')}</div>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">Ngày công (Đi làm = 1)</label>
            <input
              type="number"
              min="0"
              max="2"
              step="0.5"
              value="${row.work_days}"
              data-staff-idx="${idx}"
              data-staff-field="work_days"
              oninput="bcUpdateStaffField(${idx}, 'work_days', this.value)"
              class="input num text-center font-semibold w-full py-1.5 text-xs"
            >
          </div>
          <div>
            <label class="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">Số giờ OT</label>
            <input
              type="number"
              min="0"
              max="24"
              step="0.5"
              value="${row.ot_hours}"
              data-staff-idx="${idx}"
              data-staff-field="ot_hours"
              oninput="bcUpdateStaffField(${idx}, 'ot_hours', this.value)"
              class="input num text-center font-medium w-full py-1.5 text-xs"
            >
          </div>
        </div>
        <div>
          <div class="text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1.5">Có sử dụng suất ăn cả ngày (3 bữa):</div>
          <div class="flex flex-wrap items-center gap-2">
            ${renderMealPillCheckbox(idx, 'meal_s', 'Sáng', !!row.meal_s, sCls)}
            ${renderMealPillCheckbox(idx, 'meal_t', 'Trưa', !!row.meal_t, tCls)}
            ${renderMealPillCheckbox(idx, 'meal_c', 'Chiều', !!row.meal_c, cCls)}
          </div>
        </div>
      </div>
    `).join('');
  }
}

function syncStaffMealsToSection2(): void {
  const cntS = bcStaffRows.filter(r => !!r.meal_s).length;
  const cntT = bcStaffRows.filter(r => !!r.meal_t).length;
  const cntC = bcStaffRows.filter(r => !!r.meal_c).length;
  const elS = document.getElementById('bcNvSang') as HTMLInputElement | null;
  const elT = document.getElementById('bcNvTrua') as HTMLInputElement | null;
  const elC = document.getElementById('bcNvChieu') as HTMLInputElement | null;
  if (elS) elS.value = String(cntS);
  if (elT) elT.value = String(cntT);
  if (elC) elC.value = String(cntC);
  tinhTongSuat();
}

export function bcToggleStaffMeal(idx: number, mealKey: 'meal_s' | 'meal_t' | 'meal_c', checked: boolean): void {
  const row = bcStaffRows[idx];
  if (!row) return;
  row[mealKey] = !!checked;
  row.meal_code = getStaffMealCode(row);
  bcRenderStaffList();
  syncStaffMealsToSection2();
}

export function bcSetAllStaffMeal(mealKey: 'meal_s' | 'meal_t' | 'meal_c', checked?: boolean): void {
  const presentRows = bcStaffRows.filter(r => (Number(r.work_days) || 0) > 0);
  const nextVal = typeof checked === 'boolean'
    ? checked
    : !(presentRows.length > 0 && presentRows.every(r => !!r[mealKey]));
  bcStaffRows.forEach(r => {
    if (nextVal && (Number(r.work_days) || 0) <= 0) return;
    r[mealKey] = nextVal;
    r.meal_code = getStaffMealCode(r);
  });
  bcRenderStaffList();
  syncStaffMealsToSection2();
}

export function bcUpdateStaffField(idx: number, field: 'work_days' | 'ot_hours', rawValue: string): void {
  const row = bcStaffRows[idx];
  if (!row) return;
  const num = Math.max(0, parseFloat(rawValue) || 0);
  if (field === 'work_days') {
    row.work_days = Math.min(2, num);
  } else {
    row.ot_hours = Math.min(24, num);
  }
  // Sync mirrored desktop/mobile inputs without destroying focus
  document.querySelectorAll<HTMLInputElement>(`input[data-staff-idx="${idx}"][data-staff-field="${field}"]`).forEach(el => {
    if (document.activeElement !== el) {
      el.value = String(row[field]);
    }
  });
  bcUpdateStaffSummary();
}

export function bcSetAllWorkDays(val: number): void {
  const cleanVal = Math.max(0, Number(val) || 0);
  bcStaffRows.forEach(r => {
    r.work_days = cleanVal;
  });
  bcRenderStaffList();
}

export function bcFilterStaffList(query: string): void {
  bcStaffSearchQuery = String(query || '');
  bcRenderStaffList();
}

export async function loadBcStaffList(forceReload = false): Promise<void> {
  const siteCode = getActiveBcSiteCode();
  void loadBcSiteDefaults(siteCode);
  const siteBadge = document.getElementById('bcStaffSiteBadge');
  if (siteBadge) {
    siteBadge.textContent = siteCode === 'ALL' ? 'Chưa chọn Site cụ thể' : `Site: ${siteCode}`;
  }

  if (!forceReload && bcLastLoadedSite === siteCode && bcStaffRows.length > 0) {
    bcRenderStaffList();
    return;
  }

  const tbody = document.getElementById('bcStaffTableBody');
  if (tbody && siteCode !== 'ALL') {
    tbody.innerHTML = '<tr><td colspan="7" class="p-6 text-center text-xs text-gray-400">Đang tải danh sách nhân viên từ QLNS...</td></tr>';
  }

  if (!siteCode || siteCode === 'ALL') {
    bcStaffRows = [];
    bcLastLoadedSite = 'ALL';
    bcRenderStaffList();
    return;
  }

  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const curEmail = w.gCurrentUser?.email || '';
    const reqHeaders: Record<string, string> = {};
    if (curEmail) reqHeaders['X-User-Email'] = curEmail;
    const res = await fetch(`/api/report/staff?site=${encodeURIComponent(siteCode)}&no-cache=1`, { headers: reqHeaders });
    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || 'Không tải được danh sách nhân viên');
    }
    const list = Array.isArray(json.data) ? json.data : [];
    bcLastLoadedSite = siteCode;
    if (siteBadge && json.siteName) {
      siteBadge.textContent = json.siteName;
    }
    bcStaffRows = list.map((emp: any) => ({
      id: emp.id,
      emp_code: String(emp.emp_code || ''),
      full_name: String(emp.full_name || ''),
      job_title: String(emp.job_title || ''),
      work_location: String(emp.work_location || ''),
      emp_type: String(emp.emp_type || 'Fulltime'),
      work_days: 1,
      ot_hours: 0,
      meal_s: false,
      meal_t: false,
      meal_c: false,
      meal_code: ''
    }));
    bcRenderStaffList();
  } catch (err: any) {
    console.error('loadBcStaffList error:', err);
    bcStaffRows = [];
    bcRenderStaffList();
    if (typeof showToast === 'function') {
      showToast('Lỗi tải danh sách nhân sự ca bếp: ' + err.message, 'error');
    }
  }
}

const BC_DEFAULTS_LS_KEY = 'akitchen_bc_site_defaults_v1';
let bcDefaultsSaveTimer: any = null;
let bcLastDefaultsSite = '';

interface BcSiteDefaultsEntry {
  customerName?: string;
  customerTitle?: string;
  reporterSel?: string;
  reporterOther?: string;
  reporterName?: string;
  updatedBy?: string;
  updatedAt?: string;
}

function readLocalBcDefaultsMap(): Record<string, BcSiteDefaultsEntry> {
  try {
    const raw = localStorage.getItem(BC_DEFAULTS_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalBcDefaultsEntry(siteCode: string, entry: BcSiteDefaultsEntry): void {
  if (!siteCode || siteCode === 'ALL') return;
  try {
    const map = readLocalBcDefaultsMap();
    map[siteCode.toUpperCase()] = entry;
    localStorage.setItem(BC_DEFAULTS_LS_KEY, JSON.stringify(map));
  } catch {}
}

function applyBcSiteDefaultsToForm(entry: BcSiteDefaultsEntry | null, siteCode: string): void {
  const custNameEl = document.getElementById('bcKhachHangTen') as HTMLInputElement | null;
  const custTitleEl = document.getElementById('bcKhachHangChucVu') as HTMLInputElement | null;
  const repSelEl = document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null;
  const repKhacEl = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  const badge = document.getElementById('bcDefaultsStatusBadge');

  const cName = String(entry?.customerName || '').trim();
  const cTitle = String(entry?.customerTitle || '').trim();
  const repSel = String(entry?.reporterSel || '').trim();
  const repOther = String(entry?.reporterOther || '').trim();
  const repName = String(entry?.reporterName || '').trim();

  if (custNameEl) custNameEl.value = cName;
  if (custTitleEl) custTitleEl.value = cTitle;

  if (repSelEl && repKhacEl) {
    const knownOptions = Array.from(repSelEl.options).map(o => o.value).filter(Boolean);
    if (repSel && knownOptions.includes(repSel)) {
      repSelEl.value = repSel;
      if (repSel === 'Khác') {
        repKhacEl.classList.remove('hidden');
        repKhacEl.value = repOther || repName;
      } else {
        repKhacEl.classList.add('hidden');
        repKhacEl.value = '';
      }
    } else if (repName) {
      if (knownOptions.includes(repName) && repName !== 'Khác') {
        repSelEl.value = repName;
        repKhacEl.classList.add('hidden');
        repKhacEl.value = '';
      } else {
        repSelEl.value = 'Khác';
        repKhacEl.classList.remove('hidden');
        repKhacEl.value = repName;
      }
    } else {
      repSelEl.value = '';
      repKhacEl.classList.add('hidden');
      repKhacEl.value = '';
    }
  }

  if (badge) {
    if (cName || cTitle || repName) {
      badge.textContent = `Đã tự điền thông tin đã lưu (${siteCode})`;
      badge.classList.remove('hidden');
    } else {
      badge.textContent = '';
      badge.classList.add('hidden');
    }
  }
}

export async function loadBcSiteDefaults(siteCodeOverride?: string): Promise<void> {
  const siteCode = (siteCodeOverride || getActiveBcSiteCode()).toUpperCase();
  if (!siteCode || siteCode === 'ALL') {
    bcLastDefaultsSite = '';
    const badge = document.getElementById('bcDefaultsStatusBadge');
    if (badge) badge.classList.add('hidden');
    return;
  }

  const switchedSite = bcLastDefaultsSite !== siteCode;
  bcLastDefaultsSite = siteCode;

  // 1. Instant fill from localStorage cache when switching sites
  const localMap = readLocalBcDefaultsMap();
  if (switchedSite) {
    applyBcSiteDefaultsToForm(localMap[siteCode] || null, siteCode);
  }

  // 2. Fetch authoritative saved defaults from server DB (so Admin & other devices see latest saved info)
  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const curEmail = w.gCurrentUser?.email || '';
    const headers: Record<string, string> = {};
    if (curEmail) headers['X-User-Email'] = curEmail;
    const res = await fetch(`/api/report/site-defaults?site=${encodeURIComponent(siteCode)}&no-cache=1`, { headers });
    const json = await res.json().catch(() => ({}));
    if (bcLastDefaultsSite !== siteCode) return; // User switched site while request was in flight
    if (res.ok && json?.success && json.data && typeof json.data === 'object') {
      writeLocalBcDefaultsEntry(siteCode, json.data);
      applyBcSiteDefaultsToForm(json.data, siteCode);
    }
  } catch (err) {
    console.warn('loadBcSiteDefaults error:', err);
  }
}

export function bcScheduleSaveSiteDefaults(): void {
  if (bcDefaultsSaveTimer) clearTimeout(bcDefaultsSaveTimer);
  bcDefaultsSaveTimer = setTimeout(() => {
    void bcSaveSiteDefaultsNow();
  }, 700);
}

export async function bcSaveSiteDefaultsNow(): Promise<void> {
  if (bcDefaultsSaveTimer) {
    clearTimeout(bcDefaultsSaveTimer);
    bcDefaultsSaveTimer = null;
  }
  const siteCode = getActiveBcSiteCode();
  if (!siteCode || siteCode === 'ALL') return;

  const customerName = ((document.getElementById('bcKhachHangTen') as HTMLInputElement | null)?.value || '').trim();
  const customerTitle = ((document.getElementById('bcKhachHangChucVu') as HTMLInputElement | null)?.value || '').trim();
  const reporterSel = ((document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null)?.value || '').trim();
  const reporterOther = ((document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null)?.value || '').trim();
  const reporterName = reporterSel === 'Khác' ? reporterOther : reporterSel;

  if (!customerName && !customerTitle && !reporterName) return;

  const entry: BcSiteDefaultsEntry = {
    customerName,
    customerTitle,
    reporterSel,
    reporterOther,
    reporterName
  };
  writeLocalBcDefaultsEntry(siteCode, entry);

  const badge = document.getElementById('bcDefaultsStatusBadge');
  if (badge) {
    badge.textContent = `Đã lưu thông tin mặc định (${siteCode})`;
    badge.classList.remove('hidden');
  }

  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const curEmail = w.gCurrentUser?.email || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (curEmail) headers['X-User-Email'] = curEmail;
    await fetch('/api/report/site-defaults', {
      method: 'POST',
      headers,
      body: JSON.stringify({ siteCode, ...entry })
    });
  } catch (err) {
    console.warn('bcSaveSiteDefaultsNow error:', err);
  }
}

export function bcNguoiBaoCaoChange(): void {
  const sel = document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null;
  const khac = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  if (sel && khac) {
    if (sel.value === 'Khác') {
      khac.classList.remove('hidden');
      khac.focus();
    } else {
      khac.classList.add('hidden');
      khac.value = '';
    }
  }
  bcScheduleSaveSiteDefaults();
}

export function tinhTongSuat(): void {
  const keHoach = Math.max(0, parseFloat((document.getElementById('bcKeHoach') as HTMLInputElement | null)?.value || '0') || 0);
  const sang = Math.max(0, parseFloat((document.getElementById('bcSang') as HTMLInputElement | null)?.value || '0') || 0);
  const trua = Math.max(0, parseFloat((document.getElementById('bcTrua') as HTMLInputElement | null)?.value || '0') || 0);
  const chieu = Math.max(0, parseFloat((document.getElementById('bcChieu') as HTMLInputElement | null)?.value || '0') || 0);
  const nvSang = Math.max(0, parseFloat((document.getElementById('bcNvSang') as HTMLInputElement | null)?.value || '0') || 0);
  const nvTrua = Math.max(0, parseFloat((document.getElementById('bcNvTrua') as HTMLInputElement | null)?.value || '0') || 0);
  const nvChieu = Math.max(0, parseFloat((document.getElementById('bcNvChieu') as HTMLInputElement | null)?.value || '0') || 0);
  const nv = nvSang + nvTrua + nvChieu;
  const nvHiddenEl = document.getElementById('bcNhanVien') as HTMLInputElement | null;
  if (nvHiddenEl) nvHiddenEl.value = String(Math.round(nv));
  const huy = Math.max(0, parseFloat((document.getElementById('bcHuy') as HTMLInputElement | null)?.value || '0') || 0);
  const luuMau = Math.max(0, parseFloat((document.getElementById('bcLuuMau') as HTMLInputElement | null)?.value || '0') || 0);
  const luuMauHub = Math.max(0, parseFloat((document.getElementById('bcLuuMauHub') as HTMLInputElement | null)?.value || '0') || 0);
  const teamHoTro = Math.max(0, parseFloat((document.getElementById('bcTeamHoTro') as HTMLInputElement | null)?.value || '0') || 0);
  const giaoVien = Math.max(0, parseFloat((document.getElementById('bcGiaoVien') as HTMLInputElement | null)?.value || '0') || 0);
  const suatDu = Math.max(0, parseFloat((document.getElementById('bcSuatDu') as HTMLInputElement | null)?.value || '0') || 0);
  const tongKhRound = Math.round(sang + trua + chieu);
  const tong = sang + trua + chieu + nv + huy + luuMau + luuMauHub + teamHoTro + giaoVien + suatDu;
  const tongRound = Math.round(tong);
  const keHoachRound = Math.round(keHoach);
  const chenhLech = tongRound - keHoachRound;

  const tongEl = document.getElementById('bcTong') as HTMLInputElement | null;
  if (tongEl) tongEl.value = tongKhRound.toLocaleString('vi-VN');

  // Sync top KPI summary strip & sticky action bar
  const kpiPlanEl = document.getElementById('bcKpiPlan');
  const kpiActualEl = document.getElementById('bcKpiActual');
  const kpiDiffEl = document.getElementById('bcKpiDiff');
  const kpiDiffBox = document.getElementById('bcKpiDiffBox');
  const stickyEl = document.getElementById('bcStickySummary');

  const diffLabel =
    keHoachRound === 0 && tongRound === 0
      ? '0'
      : chenhLech === 0
        ? '0 (Khớp)'
        : chenhLech > 0
          ? `+${chenhLech.toLocaleString('vi-VN')}`
          : `${chenhLech.toLocaleString('vi-VN')}`;

  if (kpiPlanEl) kpiPlanEl.textContent = keHoachRound.toLocaleString('vi-VN');
  if (kpiActualEl) kpiActualEl.textContent = tongRound.toLocaleString('vi-VN');
  if (kpiDiffEl) {
    kpiDiffEl.textContent = diffLabel;
    kpiDiffEl.className =
      'text-lg font-bold num mt-0.5 ' +
      (keHoachRound === 0 && tongRound === 0
        ? 'text-slate-700 dark:text-slate-200'
        : chenhLech === 0
          ? 'text-emerald-700 dark:text-emerald-400'
          : chenhLech > 0
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-rose-700 dark:text-rose-400');
  }
  if (kpiDiffBox) {
    kpiDiffBox.className =
      'px-2.5 py-1.5 rounded-lg border ' +
      (keHoachRound === 0 && tongRound === 0
        ? 'bg-white dark:bg-slate-800/70 border-slate-200/60 dark:border-slate-700/60'
        : chenhLech === 0
          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
          : chenhLech > 0
            ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
            : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800');
  }
  if (stickyEl) {
    const diffPillClass =
      keHoachRound === 0 && tongRound === 0
        ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
        : chenhLech === 0
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
          : chenhLech > 0
            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300';
    stickyEl.innerHTML = `
      <span class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium">Kế hoạch: <b class="num text-slate-900 dark:text-white">${keHoachRound.toLocaleString('vi-VN')}</b></span>
      <span class="px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-medium">Đã xuất: <b class="num">${tongRound.toLocaleString('vi-VN')}</b></span>
      <span class="px-2.5 py-1 rounded-lg font-medium ${diffPillClass}">Chênh lệch: <b class="num">${diffLabel}</b></span>
    `;
  }

  const diffEl = document.getElementById('bcChenhLech') as HTMLInputElement | null;
  const alertBox = document.getElementById('bcChenhLechAlert');
  const alertText = document.getElementById('bcChenhLechAlertText');

  const baseDiffClass = 'input num text-right font-bold ';
  if (diffEl) {
    if (keHoachRound === 0 && tongRound === 0) {
      diffEl.value = '0';
      diffEl.className = baseDiffClass + 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700';
    } else if (chenhLech === 0) {
      diffEl.value = '0 (Khớp)';
      diffEl.className = baseDiffClass + 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800';
    } else if (chenhLech > 0) {
      diffEl.value = `+${chenhLech.toLocaleString('vi-VN')}`;
      diffEl.className = baseDiffClass + 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700';
    } else {
      diffEl.value = `${chenhLech.toLocaleString('vi-VN')}`;
      diffEl.className = baseDiffClass + 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-300 dark:border-rose-700';
    }
  }

  if (alertBox && alertText) {
    if (chenhLech === 0) {
      alertBox.classList.add('hidden');
      alertText.innerHTML = '';
    } else if (keHoachRound === 0 && tongRound > 0) {
      alertBox.className = 'mt-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300';
      alertText.innerHTML = `<b>Lưu ý kế hoạch:</b> Bạn chưa nhập <b>Suất ăn theo kế hoạch</b> (đang là 0) trong khi Tổng suất đã xuất là <b>${tongRound.toLocaleString('vi-VN')} suất</b> (chênh lệch <b>+${tongRound.toLocaleString('vi-VN')}</b>).`;
    } else {
      const pct = keHoachRound > 0 ? Math.round((Math.abs(chenhLech) / keHoachRound) * 1000) / 10 : 0;
      const isOver = chenhLech > 0;
      alertBox.className = isOver
        ? 'mt-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
        : 'mt-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200';
      const directionLabel = isOver ? 'VƯỢT' : 'THẤP HƠN';
      const sign = isOver ? '+' : '-';
      alertText.innerHTML = `<b>Cảnh báo chênh lệch (${sign}${Math.abs(chenhLech).toLocaleString('vi-VN')} suất · ${sign}${pct}%):</b> Tổng suất thực tế đã xuất (<b>${tongRound.toLocaleString('vi-VN')}</b>) đang <b>${directionLabel}</b> so với kế hoạch (<b>${keHoachRound.toLocaleString('vi-VN')}</b>). Vui lòng kiểm tra lại số liệu hoặc ghi rõ nguyên nhân.`;
    }
    if (!alertBox.classList.contains('hidden') && typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
      lucide.createIcons();
    }
  }
}

export function bcChonAnh(input: HTMLInputElement): void {
  const files = Array.from(input.files || []);
  const maxBytes = 20 * 1024 * 1024; // 20MB
  files.forEach((f) => {
    if (f.size > maxBytes) {
      if (typeof showToast === 'function') {
        showToast(`Ảnh "${f.name}" vượt quá 20MB, bỏ qua.`);
      }
      return;
    }
    const url = URL.createObjectURL(f);
    bcAnhFiles.push({ name: f.name, size: f.size, previewUrl: url });
  });
  bcRenderAnh();
  input.value = '';
}

export function bcRenderAnh(): void {
  const el = document.getElementById('bcAnhList');
  if (!el) return;
  const list = (typeof window !== 'undefined' && (window as any).bcAnhFiles) ? (window as any).bcAnhFiles : bcAnhFiles;
  if (!list.length) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = list.map((im: any, i: number) => `
    <div class="relative group rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-800/80 aspect-square">
      <img src="${im.previewUrl}" class="w-full h-full object-cover">
      <button type="button" onclick="bcXoaAnh(${i})" class="absolute top-1 right-1 bg-rose-600 text-white rounded-full p-1 opacity-90 hover:opacity-100 shadow-sm" title="Xóa ảnh">
        <i data-lucide="x" class="w-3 h-3"></i>
      </button>
      <div class="absolute bottom-0 inset-x-0 bg-slate-900/60 text-[10px] text-white px-1.5 py-0.5 truncate font-mono tabular-nums">${escapeHtml(im.name)}</div>
    </div>
  `).join('');
  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

export function bcXoaAnh(i: number): void {
  const list = (typeof window !== 'undefined' && (window as any).bcAnhFiles) ? (window as any).bcAnhFiles : bcAnhFiles;
  list.splice(i, 1);
  bcRenderAnh();
}

export function resetBaoCao(): void {
  // Giữ lại thông tin Khách hàng & Người báo cáo đã lưu của site khi làm mới form
  const savedCustName = (document.getElementById('bcKhachHangTen') as HTMLInputElement | null)?.value || '';
  const savedCustTitle = (document.getElementById('bcKhachHangChucVu') as HTMLInputElement | null)?.value || '';
  const savedRepSel = (document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null)?.value || '';
  const savedRepOther = (document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null)?.value || '';

  const f = document.getElementById('bcForm') as HTMLFormElement | null;
  if (f) f.reset();
  const d = new Date();
  const bcNgay = document.getElementById('bcNgay') as HTMLInputElement | null;
  if (bcNgay) bcNgay.value = d.toISOString().split('T')[0];

  const custNameEl = document.getElementById('bcKhachHangTen') as HTMLInputElement | null;
  const custTitleEl = document.getElementById('bcKhachHangChucVu') as HTMLInputElement | null;
  const repSelEl = document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null;
  const repKhacEl = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  if (custNameEl) custNameEl.value = savedCustName;
  if (custTitleEl) custTitleEl.value = savedCustTitle;
  if (repSelEl && savedRepSel) repSelEl.value = savedRepSel;
  if (repKhacEl) {
    if (savedRepSel === 'Khác') {
      repKhacEl.classList.remove('hidden');
      repKhacEl.value = savedRepOther;
    } else {
      repKhacEl.classList.add('hidden');
      repKhacEl.value = '';
    }
  }

  const tongEl = document.getElementById('bcTong') as HTMLInputElement | null;
  if (tongEl) tongEl.value = '0';
  tinhTongSuat();
  const searchEl = document.getElementById('bcStaffSearch') as HTMLInputElement | null;
  if (searchEl) searchEl.value = '';
  bcStaffSearchQuery = '';
  bcStaffRows.forEach(r => {
    r.work_days = 1;
    r.ot_hours = 0;
    r.meal_s = false;
    r.meal_t = false;
    r.meal_c = false;
    r.meal_code = '';
  });
  bcRenderStaffList();
  bcAnhFiles.length = 0;
  if (typeof window !== 'undefined') (window as any).bcAnhFiles = bcAnhFiles;
  bcRenderAnh();
  if (typeof showToast === 'function') {
    showToast('Đã làm mới form báo cáo ca bếp');
  }
}

function focusInvalidBcField(el: HTMLElement | null, msg: string, toastType: 'warning' | 'error' = 'warning'): void {
  if (typeof showToast === 'function') showToast(msg, toastType);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('ring-2', 'ring-rose-500', 'border-rose-500');
  if (typeof (el as HTMLInputElement).focus === 'function') {
    (el as HTMLInputElement).focus({ preventScroll: true });
  }
  const clearHighlight = () => {
    el.classList.remove('ring-2', 'ring-rose-500', 'border-rose-500');
  };
  el.addEventListener('input', clearHighlight, { once: true });
  el.addEventListener('change', clearHighlight, { once: true });
  setTimeout(clearHighlight, 4000);
}

export async function guiBaoCao(): Promise<void> {
  const siteSelVal = (document.getElementById('bcSite') as HTMLSelectElement | null)?.value || '';
  const activeCode = getActiveBcSiteCode();
  const site = (siteSelVal && siteSelVal.toUpperCase() !== 'ALL' && !siteSelVal.toLowerCase().includes('tất cả'))
    ? siteSelVal
    : (activeCode !== 'ALL' ? activeCode : '');
  if (!site || site.toUpperCase() === 'ALL') {
    focusInvalidBcField(
      document.getElementById('headerSiteSelectorBox'),
      'Vui lòng chọn 1 Điểm bán (Site) cụ thể ở thanh trên cùng trước khi gửi báo cáo!'
    );
    return;
  }

  const ngayEl = document.getElementById('bcNgay') as HTMLInputElement | null;
  const ngay = ngayEl?.value || '';
  if (!ngay) {
    focusInvalidBcField(ngayEl, 'Vui lòng chọn Ngày báo cáo!');
    return;
  }

  const nguoiSelEl = document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null;
  const nguoiKhacEl = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  const nguoiSel = nguoiSelEl?.value || '';
  const nguoiKhac = nguoiKhacEl?.value.trim() || '';
  const nguoiBC = (nguoiSel === 'Khác' ? nguoiKhac : nguoiSel);
  if (!nguoiBC) {
    focusInvalidBcField(
      nguoiSel === 'Khác' ? nguoiKhacEl : nguoiSelEl,
      'Vui lòng chọn hoặc nhập tên Người báo cáo!'
    );
    return;
  }

  const keHoach = Math.max(0, parseFloat((document.getElementById('bcKeHoach') as HTMLInputElement | null)?.value || '0') || 0);
  const sang = Math.max(0, parseFloat((document.getElementById('bcSang') as HTMLInputElement | null)?.value || '0') || 0);
  const trua = Math.max(0, parseFloat((document.getElementById('bcTrua') as HTMLInputElement | null)?.value || '0') || 0);
  const chieu = Math.max(0, parseFloat((document.getElementById('bcChieu') as HTMLInputElement | null)?.value || '0') || 0);
  const nvSang = Math.max(0, parseFloat((document.getElementById('bcNvSang') as HTMLInputElement | null)?.value || '0') || 0);
  const nvTrua = Math.max(0, parseFloat((document.getElementById('bcNvTrua') as HTMLInputElement | null)?.value || '0') || 0);
  const nvChieu = Math.max(0, parseFloat((document.getElementById('bcNvChieu') as HTMLInputElement | null)?.value || '0') || 0);
  const nv = nvSang + nvTrua + nvChieu;
  const huy = Math.max(0, parseFloat((document.getElementById('bcHuy') as HTMLInputElement | null)?.value || '0') || 0);
  const luuMau = Math.max(0, parseFloat((document.getElementById('bcLuuMau') as HTMLInputElement | null)?.value || '0') || 0);
  const hubSampleMeals = Math.max(0, parseFloat((document.getElementById('bcLuuMauHub') as HTMLInputElement | null)?.value || '0') || 0);
  const supportTeamMeals = Math.max(0, parseFloat((document.getElementById('bcTeamHoTro') as HTMLInputElement | null)?.value || '0') || 0);
  const giaoVien = Math.max(0, parseFloat((document.getElementById('bcGiaoVien') as HTMLInputElement | null)?.value || '0') || 0);
  const suatDu = Math.max(0, parseFloat((document.getElementById('bcSuatDu') as HTMLInputElement | null)?.value || '0') || 0);
  const tongKh = sang + trua + chieu;
  const tongXuat = tongKh + nv + huy + luuMau + hubSampleMeals + supportTeamMeals + giaoVien + suatDu;
  const chenhLechKeHoach = Math.round(tongXuat) - Math.round(keHoach);

  // Collect form fields
  const f = document.getElementById('bcForm') as HTMLFormElement | null;
  const formData: Record<string, any> = {};
  if (f) {
    f.querySelectorAll('[name]').forEach((el: any) => {
      formData[el.getAttribute('name')] = el.value;
    });
  }

  const shiftCode = (document.getElementById('bcShiftSelect') as HTMLSelectElement | null)?.value || 'CA_HC';
  const shiftLabelMap: Record<string, string> = {
    CA_HC: 'Cả ngày (Sáng - Trưa - Chiều)',
    CA_SANG: 'Ca Sáng',
    CA_CHIEU: 'Ca Chiều',
    CA_TOI: 'Ca Tối'
  };
  const shiftLabel = shiftLabelMap[shiftCode] || shiftCode;
  const staffAttendance = bcStaffRows.map(r => {
    const meal_s = !!r.meal_s;
    const meal_t = !!r.meal_t;
    const meal_c = !!r.meal_c;
    const meal_code = `${meal_s ? 'S' : ''}${meal_t ? 'T' : ''}${meal_c ? 'C' : ''}`;
    return {
      emp_code: r.emp_code,
      full_name: r.full_name,
      job_title: r.job_title,
      work_days: Math.max(0, Number(r.work_days) || 0),
      ot_hours: Math.max(0, Number(r.ot_hours) || 0),
      meal_s,
      meal_t,
      meal_c,
      meal_code
    };
  });
  const staffCoMat = staffAttendance.filter(r => r.work_days > 0).length;
  const staffStandard = staffAttendance.length;
  const totalWorkDays = Math.round(staffAttendance.reduce((s, r) => s + r.work_days, 0) * 100) / 100;
  const totalOtHours = Math.round(staffAttendance.reduce((s, r) => s + r.ot_hours, 0) * 100) / 100;
  const staffMealS = staffAttendance.filter(r => r.meal_s).length;
  const staffMealT = staffAttendance.filter(r => r.meal_t).length;
  const staffMealC = staffAttendance.filter(r => r.meal_c).length;
  const totalStaffMeals = staffMealS + staffMealT + staffMealC;

  if (typeof showLoading === 'function') showLoading('Đang gửi báo cáo vận hành ca bếp...');
  const btn = document.getElementById('btnGuiBaoCao') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;

  const customerName = ((document.getElementById('bcKhachHangTen') as HTMLInputElement | null)?.value || '').trim();
  const customerTitle = ((document.getElementById('bcKhachHangChucVu') as HTMLInputElement | null)?.value || '').trim();

  try {
    const payload: CateringReportPayload & Record<string, any> = {
      site,
      branchCode: activeCode !== 'ALL' ? activeCode : site,
      reportDate: ngay,
      reporterName: nguoiBC,
      reporterSel: nguoiSel,
      reporterOther: nguoiKhac,
      customerName,
      customerTitle,
      shiftCode,
      plannedMeals: keHoach,
      actualMeals: tongXuat - huy,
      wastedMeals: huy,
      hubSampleMeals,
      supportTeamMeals,
      staffActual: staffCoMat,
      staffStandard,
      foodQualityNote: (document.getElementById('bcTinhTrangNVL') as HTMLInputElement | null)?.value || '',
      feedback: '',
      extraCost: 0,
      images: bcAnhFiles.map((im) => ({ name: im.name })),
      staffAttendance,
      reportData: {
        ...formData,
        'Site': site,
        'Ca báo cáo': shiftCode,
        'Người báo cáo': nguoiBC,
        'Đại diện khách hàng - Họ tên': customerName,
        'Đại diện khách hàng - Chức vụ': customerTitle,
        'Suất ăn theo kế hoạch': Math.round(keHoach),
        'Tổng số suất ăn (Sáng, Trưa, Chiều)': Math.round(tongKh),
        'Số suất ăn nhân viên - Sáng': Math.round(nvSang),
        'Số suất ăn nhân viên - Trưa': Math.round(nvTrua),
        'Số suất ăn nhân viên - Chiều': Math.round(nvChieu),
        'Số suất ăn nhân viên': Math.round(nv),
        'Tổng suất ăn đã xuất': tongXuat,
        'Chênh lệch so với kế hoạch': chenhLechKeHoach,
        'Số nhân viên có mặt': staffCoMat,
        'Tổng ngày công': totalWorkDays,
        'Tổng giờ OT': totalOtHours,
        'Tổng suất ăn NV (chấm công)': totalStaffMeals,
        'Chấm công nhân sự': staffAttendance,
        'Ảnh đính kèm': bcAnhFiles.map((im) => im.name)
      }
    };

    const isEditing = Boolean(bcEditingReportId);
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const curEmail = w.gCurrentUser?.email || '';
    const curRole = w.gCurrentUser?.role || '';
    const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (curEmail) reqHeaders['X-User-Email'] = curEmail;
    if (curRole) reqHeaders['X-User-Role'] = curRole;

    const endpoint = isEditing ? `/api/report/${encodeURIComponent(bcEditingReportId!)}` : '/api/report';
    const res = await fetch(endpoint, {
      method: isEditing ? 'PUT' : 'POST',
      headers: reqHeaders,
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json.success) {
      if (isEditing) {
        bcEditingReportId = null;
        updateBcEditModeUI();
      }
      const submitSnapshot = {
        siteCode: activeCode !== 'ALL' ? activeCode : site,
        siteName: site,
        reportDate: ngay,
        reporterName: nguoiBC,
        customerName,
        customerTitle,
        preferSaved: true
      };
      if (activeCode && activeCode !== 'ALL') {
        writeLocalBcDefaultsEntry(activeCode, {
          customerName,
          customerTitle,
          reporterSel: nguoiSel,
          reporterOther: nguoiKhac,
          reporterName: nguoiBC
        });
      }
      if (typeof window !== 'undefined') {
        (window as any).__lastBcSubmitSnapshot = submitSnapshot;
      }

      const diffText =
        chenhLechKeHoach === 0
          ? '0 (Khớp)'
          : chenhLechKeHoach > 0
            ? `+${chenhLechKeHoach.toLocaleString('vi-VN')}`
            : chenhLechKeHoach.toLocaleString('vi-VN');
      const diffCls =
        chenhLechKeHoach === 0
          ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
          : chenhLechKeHoach > 0
            ? 'text-amber-700 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
            : 'text-rose-700 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800';

      const breakdownParts: string[] = [];
      if (sang > 0) breakdownParts.push(`Sáng: <b>${sang}</b>`);
      if (trua > 0) breakdownParts.push(`Trưa: <b>${trua}</b>`);
      if (chieu > 0) breakdownParts.push(`Chiều: <b>${chieu}</b>`);
      if (giaoVien > 0) breakdownParts.push(`GV: <b>${giaoVien}</b>`);
      if (nv > 0) breakdownParts.push(`NV: <b>${nv}</b>`);
      if (luuMau > 0) breakdownParts.push(`Lưu mẫu: <b>${luuMau}</b>`);
      if (hubSampleMeals > 0) breakdownParts.push(`HUB: <b>${hubSampleMeals}</b>`);
      if (supportTeamMeals > 0) breakdownParts.push(`Hỗ trợ: <b>${supportTeamMeals}</b>`);
      if (suatDu > 0) breakdownParts.push(`Dư: <b>${suatDu}</b>`);
      if (huy > 0) breakdownParts.push(`Hủy: <b class="text-rose-600">${huy}</b>`);

      const dateVn = formatBcDateVn(ngay);

      if (typeof openGeneralModal === 'function') {
        openGeneralModal('Gửi Báo Cáo Ca Bếp Thành Công', `
          <div class="space-y-4">
            <!-- Banner thành công -->
            <div class="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-gradient-to-br from-emerald-50 via-white to-teal-50/60 dark:from-emerald-950/40 dark:via-gray-900 dark:to-teal-950/20 p-4 flex flex-col sm:flex-row sm:items-center gap-3.5">
              <div class="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <i data-lucide="check-circle-2" class="w-6 h-6"></i>
              </div>
              <div class="min-w-0 flex-1">
                <div class="text-base font-bold text-gray-900 dark:text-white">Báo cáo suất ăn ca bếp đã được lưu thành công!</div>
                <div class="flex flex-wrap items-center gap-1.5 mt-1.5 text-xs">
                  <span class="px-2 py-0.5 rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-semibold text-gray-800 dark:text-gray-200">${escapeHtml(site)}</span>
                  <span class="px-2 py-0.5 rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-gray-700 dark:text-gray-300">${escapeHtml(dateVn)}</span>
                  <span class="px-2 py-0.5 rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300">${escapeHtml(shiftLabel)}</span>
                  <span class="px-2 py-0.5 rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300">NV: <b>${escapeHtml(nguoiBC)}</b></span>
                </div>
              </div>
            </div>

            <!-- 4 KPI Cards -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div class="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/50">
                <div class="text-[11px] font-medium text-gray-500 dark:text-gray-400">Kế hoạch</div>
                <div class="text-lg font-bold num text-gray-900 dark:text-white mt-0.5">${Math.round(keHoach).toLocaleString('vi-VN')}</div>
                <div class="text-[10px] text-gray-400">suất dự kiến</div>
              </div>
              <div class="p-3 rounded-xl border border-brand-200 dark:border-brand-800/70 bg-brand-50/60 dark:bg-brand-950/30">
                <div class="text-[11px] font-medium text-brand-700 dark:text-brand-300">Thực tế đã xuất</div>
                <div class="text-lg font-bold num text-brand-700 dark:text-brand-300 mt-0.5">${Math.round(tongXuat).toLocaleString('vi-VN')}</div>
                <div class="text-[10px] text-brand-600/80 dark:text-brand-400/80">tổng suất ca</div>
              </div>
              <div class="p-3 rounded-xl border ${diffCls}">
                <div class="text-[11px] font-medium opacity-80">Chênh lệch</div>
                <div class="text-lg font-bold num mt-0.5">${diffText}</div>
                <div class="text-[10px] opacity-75">so với kế hoạch</div>
              </div>
              <div class="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/30">
                <div class="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">Nhân sự &amp; Ăn NV</div>
                <div class="text-base font-bold num text-indigo-800 dark:text-indigo-200 mt-0.5">${staffCoMat}/${staffStandard} NV</div>
                <div class="text-[10px] text-indigo-600/90 dark:text-indigo-400">Công: ${totalWorkDays} • Ăn: ${totalStaffMeals} suất</div>
              </div>
            </div>

            ${breakdownParts.length ? `
              <div class="px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200/80 dark:border-gray-800 text-xs text-gray-600 dark:text-gray-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span class="font-semibold text-gray-800 dark:text-gray-100">Chi tiết suất:</span>
                ${breakdownParts.join('<span class="text-gray-300 dark:text-gray-700">•</span>')}
              </div>
            ` : ''}

            <!-- Khu vực Xuất Excel & Gửi Group Teams -->
            <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60 p-4 space-y-3">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <div class="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wide">Xuất file &amp; Gửi báo cáo</div>
                  <div class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">Tự động điền số liệu ngày ${escapeHtml(dateVn)} (và lũy kế tháng) vào biểu mẫu chuẩn 4 sheet TH suất ăn.</div>
                </div>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button type="button" onclick="exportCateringTemplateExcel(window.__lastBcSubmitSnapshot)" class="w-full px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-xs">
                  <i data-lucide="file-spreadsheet" class="w-4 h-4 text-emerald-600 dark:text-emerald-400"></i>
                  <span>Tải file Excel TH suất ăn</span>
                </button>
                <button type="button" onclick="sendCateringExcelToTeams(window.__lastBcSubmitSnapshot)" class="w-full px-4 py-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm">
                  <i data-lucide="share-2" class="w-4 h-4"></i>
                  <span>Gửi trực tiếp lên Group Teams</span>
                </button>
              </div>
            </div>

            <!-- Liên kết nhanh sang Lịch sử báo cáo -->
            <div class="flex items-center justify-start pt-1">
              <button type="button" onclick="closeGeneralModal(); switchBcSubView('history');" class="px-3.5 py-2 rounded-xl text-xs font-semibold text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 inline-flex items-center gap-1.5 transition-colors">
                <i data-lucide="history" class="w-3.5 h-3.5"></i>
                <span>Xem lịch sử báo cáo suất ăn</span>
              </button>
            </div>
          </div>
        `);
        if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
          lucide.createIcons();
        }
      }
      resetBaoCao();
      void loadBcHistory(true);
      // Tự động cập nhật file Excel tháng duy nhất (TH_suat_an_<Site>_T<MM>.<YYYY>.xlsx) vào thư mục "Suất ăn" của Site
      if (typeof window !== 'undefined' && typeof (window as any).autoSyncMonthlyCateringExcel === 'function') {
        void (window as any).autoSyncMonthlyCateringExcel(submitSnapshot);
      }
    } else {
      if (typeof showToast === 'function') showToast('Lỗi: ' + (json.error || 'Không thể lưu báo cáo'));
    }
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối: ' + err.message);
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
    if (btn) btn.disabled = false;
  }
}

function updateBcEditModeUI(reportDate?: string): void {
  const banner = document.getElementById('bcEditModeBanner');
  const bannerText = document.getElementById('bcEditModeText');
  const submitBtn = document.getElementById('btnGuiBaoCao');
  if (bcEditingReportId) {
    if (banner) banner.classList.remove('hidden');
    if (bannerText) {
      bannerText.textContent = `Đang chỉnh sửa báo cáo suất ăn${reportDate ? ` ngày ${formatBcDateVn(reportDate)}` : ''} (${bcEditingReportId})`;
    }
    if (submitBtn) {
      submitBtn.innerHTML = '<i data-lucide="save" class="w-4 h-4"></i> Cập nhật báo cáo';
    }
  } else {
    if (banner) banner.classList.add('hidden');
    if (submitBtn) {
      submitBtn.innerHTML = '<i data-lucide="send" class="w-4 h-4"></i> Gửi báo cáo ca bếp';
    }
  }
  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    const root = document.getElementById('portal-baocao');
    lucide.createIcons(root ? { root } : undefined);
  }
}

export function cancelBcEdit(): void {
  bcEditingReportId = null;
  updateBcEditModeUI();
  resetBaoCao();
}

// =========================================================================
// LỊCH SỬ BÁO CÁO SUẤT ĂN (SUB-TAB HISTORY)
// =========================================================================

interface BcHistoryRecord {
  id: string;
  report_date: string;
  shift_code: string;
  branch_code: string;
  branch_name: string;
  reporter_name: string;
  planned_meals: number;
  actual_meals: number;
  wasted_meals: number;
  hub_sample_meals: number;
  support_team_meals: number;
  staff_actual: number;
  staff_standard: number;
  food_quality_note: string;
  report_data: Record<string, any>;
  created_at?: string;
}

let bcHistoryRows: BcHistoryRecord[] = [];
let bcHistoryFiltered: BcHistoryRecord[] = [];

function formatBcDateVn(isoDate: string): string {
  const s = String(isoDate || '').slice(0, 10);
  const parts = s.split('-');
  if (parts.length !== 3) return s || '—';
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function parseBcReportJson(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw)) || {};
  } catch {
    return {};
  }
}

function formatShiftLabel(code: string): string {
  const map: Record<string, string> = {
    CA_HC: 'Cả ngày',
    CA_SANG: 'Ca Sáng',
    CA_CHIEU: 'Ca Chiều',
    CA_TOI: 'Ca Tối'
  };
  return map[String(code || '').toUpperCase()] || code || '—';
}

function computeRowActualTotal(r: BcHistoryRecord): number {
  const rd = r.report_data || {};
  const savedTotal = Number(rd['Tổng suất ăn đã xuất']);
  if (Number.isFinite(savedTotal) && savedTotal > 0) return Math.round(savedTotal);
  return Math.round((Number(r.actual_meals) || 0) + (Number(r.wasted_meals) || 0));
}

function computeRowStaffMealCount(r: BcHistoryRecord): number {
  const rd = r.report_data || {};
  const saved = Number(rd['Tổng suất ăn NV (chấm công)']);
  if (Number.isFinite(saved) && saved >= 0) return saved;
  const att = Array.isArray(rd['Chấm công nhân sự']) ? rd['Chấm công nhân sự'] : [];
  let cnt = 0;
  att.forEach((a: any) => {
    if (typeof a?.meal_code === 'string') {
      cnt += a.meal_code.length;
    } else {
      if (a?.meal_s) cnt++;
      if (a?.meal_t) cnt++;
      if (a?.meal_c) cnt++;
    }
  });
  return cnt;
}

export async function loadBcHistory(forceReload = false): Promise<void> {
  const tbody = document.getElementById('bcHistoryTableBody');
  const mob = document.getElementById('bcHistoryMobileList');
  const summaryEl = document.getElementById('bcHistorySummaryBadge');

  if (!forceReload && bcHistoryRows.length > 0) {
    filterBcHistory();
    return;
  }

  if (tbody) {
    tbody.innerHTML = '<tr><td colspan="10" class="p-8 text-center text-xs text-gray-400">Đang tải lịch sử báo cáo suất ăn...</td></tr>';
  }
  if (mob) {
    mob.innerHTML = '<div class="p-6 text-center text-xs text-gray-400">Đang tải lịch sử báo cáo suất ăn...</div>';
  }

  try {
    const siteCode = getActiveBcSiteCode();
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const curEmail = w.gCurrentUser?.email || '';
    const headers: Record<string, string> = {};
    if (curEmail) headers['X-User-Email'] = curEmail;

    const url = siteCode && siteCode !== 'ALL'
      ? `/api/report?site=${encodeURIComponent(siteCode)}&no-cache=1`
      : '/api/report?no-cache=1';

    const res = await fetch(url, { headers });
    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || 'Không tải được lịch sử báo cáo');
    }

    const list = Array.isArray(json.data) ? json.data : [];
    bcHistoryRows = list.map((r: any) => ({
      id: String(r.id || ''),
      report_date: String(r.report_date || '').slice(0, 10),
      shift_code: String(r.shift_code || 'CA_HC'),
      branch_code: String(r.branch_code || ''),
      branch_name: String(r.branch_name || r.branch_code || ''),
      reporter_name: String(r.reporter_name || ''),
      planned_meals: Number(r.planned_meals) || 0,
      actual_meals: Number(r.actual_meals) || 0,
      wasted_meals: Number(r.wasted_meals) || 0,
      hub_sample_meals: Number(r.hub_sample_meals) || 0,
      support_team_meals: Number(r.support_team_meals) || 0,
      staff_actual: Number(r.staff_actual) || 0,
      staff_standard: Number(r.staff_standard) || 0,
      food_quality_note: String(r.food_quality_note || ''),
      report_data: parseBcReportJson(r.report_data),
      created_at: r.created_at ? String(r.created_at) : ''
    }));

    // Populate month dropdown
    const monthSel = document.getElementById('bcHistoryMonth') as HTMLSelectElement | null;
    if (monthSel) {
      const prevVal = monthSel.value;
      const months = Array.from(new Set(bcHistoryRows.map(r => r.report_date.slice(0, 7)).filter(m => /^\d{4}-\d{2}$/.test(m)))).sort((a, b) => b.localeCompare(a));
      monthSel.innerHTML = `<option value="">Tất cả các tháng</option>` + months.map(m => {
        const [y, mo] = m.split('-');
        return `<option value="${m}">Tháng ${mo}/${y}</option>`;
      }).join('');
      if (prevVal && months.includes(prevVal)) {
        monthSel.value = prevVal;
      }
    }

    const tabBadge = document.getElementById('bcHistoryTabBadge');
    if (tabBadge) {
      tabBadge.textContent = String(bcHistoryRows.length);
      tabBadge.classList.toggle('hidden', bcHistoryRows.length === 0);
    }

    filterBcHistory();
  } catch (err: any) {
    console.error('loadBcHistory error:', err);
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-xs text-rose-500">Lỗi tải lịch sử: ${escapeHtml(err?.message || 'Không xác định')}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-xs text-rose-500">Lỗi tải lịch sử: ${escapeHtml(err?.message || 'Không xác định')}</div>`;
    if (summaryEl) summaryEl.textContent = 'Lỗi tải dữ liệu';
  }
}

export function filterBcHistory(): void {
  const q = ((document.getElementById('bcHistorySearch') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  const month = (document.getElementById('bcHistoryMonth') as HTMLSelectElement | null)?.value || '';

  bcHistoryFiltered = bcHistoryRows.filter(r => {
    if (month && !r.report_date.startsWith(month)) return false;
    if (!q) return true;
    const hay = [
      r.report_date,
      formatBcDateVn(r.report_date),
      r.branch_code,
      r.branch_name,
      r.reporter_name,
      formatShiftLabel(r.shift_code),
      r.food_quality_note
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });

  renderBcHistory();
}

export function renderBcHistory(): void {
  const tbody = document.getElementById('bcHistoryTableBody');
  const mob = document.getElementById('bcHistoryMobileList');
  const summaryEl = document.getElementById('bcHistorySummaryBadge');

  const totalActual = bcHistoryFiltered.reduce((s, r) => s + computeRowActualTotal(r), 0);
  if (summaryEl) {
    summaryEl.textContent = `${bcHistoryFiltered.length} báo cáo • Tổng suất thực tế: ${totalActual.toLocaleString('vi-VN')}`;
  }

  if (!bcHistoryFiltered.length) {
    const emptyMsg = 'Chưa có báo cáo suất ăn nào khớp điều kiện lọc.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-xs text-gray-400">${emptyMsg}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">${emptyMsg}</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = bcHistoryFiltered.map((r, idx) => {
      const actual = computeRowActualTotal(r);
      const plan = Math.round(r.planned_meals || 0);
      const diff = actual - plan;
      const diffLabel = diff === 0 ? '0' : diff > 0 ? `+${diff.toLocaleString('vi-VN')}` : diff.toLocaleString('vi-VN');
      const diffCls = diff === 0
        ? 'text-emerald-600 dark:text-emerald-400'
        : diff > 0
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-rose-600 dark:text-rose-400';
      const staffMeals = computeRowStaffMealCount(r);
      const siteLabel = r.branch_code ? `${r.branch_code} - ${r.branch_name}` : r.branch_name;

      return `
        <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors">
          <td class="p-2.5 font-mono text-xs font-semibold text-gray-900 dark:text-white whitespace-nowrap">${escapeHtml(formatBcDateVn(r.report_date))}</td>
          <td class="p-2.5 text-xs font-medium text-gray-800 dark:text-gray-200">${escapeHtml(siteLabel)}</td>
          <td class="p-2.5 text-xs text-gray-600 dark:text-gray-300 whitespace-nowrap">
            <span class="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 text-[11px] font-medium">${escapeHtml(formatShiftLabel(r.shift_code))}</span>
          </td>
          <td class="p-2.5 text-xs text-gray-700 dark:text-gray-300">${escapeHtml(r.reporter_name || '—')}</td>
          <td class="p-2.5 text-right font-mono text-xs text-gray-600 dark:text-gray-300">${plan.toLocaleString('vi-VN')}</td>
          <td class="p-2.5 text-right font-mono text-xs font-bold text-brand-600 dark:text-brand-400">${actual.toLocaleString('vi-VN')}</td>
          <td class="p-2.5 text-right font-mono text-xs font-bold ${diffCls}">${diffLabel}</td>
          <td class="p-2.5 text-center text-xs text-gray-600 dark:text-gray-300 whitespace-nowrap">
            <span class="font-semibold">${r.staff_actual}/${r.staff_standard}</span>
            <span class="text-gray-400 mx-1">•</span>
            <span class="text-indigo-600 dark:text-indigo-400 font-semibold">${staffMeals} ăn</span>
          </td>
          <td class="p-2.5 text-xs text-gray-500 dark:text-gray-400 max-w-[200px] truncate" title="${escapeHtml(r.food_quality_note || '')}">${escapeHtml(r.food_quality_note || '—')}</td>
          <td class="p-2.5 text-right whitespace-nowrap">
            <div class="inline-flex items-center gap-1">
              <button type="button" onclick="viewBcHistoryDetail(${idx})" class="px-2 py-1 rounded-lg text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 transition-colors" title="Xem chi tiết báo cáo">
                Xem
              </button>
              <button type="button" onclick="editBcHistoryRecord(${idx})" class="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 transition-colors" title="Chỉnh sửa báo cáo này">
                <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" onclick="exportBcHistoryExcel(${idx})" class="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 transition-colors" title="Tải file Excel TH suất ăn tháng này">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" onclick="sendBcHistoryTeams(${idx})" class="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 transition-colors" title="Gửi lên Group Teams">
                <i data-lucide="share-2" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" onclick="deleteBcHistoryRecord(${idx})" class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 transition-colors" title="Xóa báo cáo này">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  if (mob) {
    mob.innerHTML = bcHistoryFiltered.map((r, idx) => {
      const actual = computeRowActualTotal(r);
      const plan = Math.round(r.planned_meals || 0);
      const diff = actual - plan;
      const diffLabel = diff === 0 ? '0' : diff > 0 ? `+${diff.toLocaleString('vi-VN')}` : diff.toLocaleString('vi-VN');
      const staffMeals = computeRowStaffMealCount(r);
      const siteLabel = r.branch_code ? `${r.branch_code} - ${r.branch_name}` : r.branch_name;

      return `
        <div class="p-3.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/50 space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="font-mono text-xs font-bold text-gray-900 dark:text-white">${escapeHtml(formatBcDateVn(r.report_date))} · ${escapeHtml(formatShiftLabel(r.shift_code))}</div>
              <div class="text-xs text-gray-600 dark:text-gray-300 mt-0.5">${escapeHtml(siteLabel)}</div>
              <div class="text-[11px] text-gray-400">Người BC: ${escapeHtml(r.reporter_name || '—')}</div>
            </div>
            <span class="px-2 py-1 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-mono text-xs font-bold">${actual.toLocaleString('vi-VN')} suất</span>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center text-[11px] bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2">
            <div><span class="text-gray-400 block">Kế hoạch</span><b class="num text-gray-800 dark:text-gray-200">${plan.toLocaleString('vi-VN')}</b></div>
            <div><span class="text-gray-400 block">Chênh lệch</span><b class="num">${diffLabel}</b></div>
            <div><span class="text-gray-400 block">NS / Ăn NV</span><b>${r.staff_actual}/${r.staff_standard} · ${staffMeals}</b></div>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-1.5 pt-1">
            <button type="button" onclick="viewBcHistoryDetail(${idx})" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">Xem</button>
            <button type="button" onclick="editBcHistoryRecord(${idx})" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">Sửa</button>
            <button type="button" onclick="exportBcHistoryExcel(${idx})" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">Excel</button>
            <button type="button" onclick="sendBcHistoryTeams(${idx})" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300">Teams</button>
            <button type="button" onclick="deleteBcHistoryRecord(${idx})" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">Xóa</button>
          </div>
        </div>
      `;
    }).join('');
  }

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    const root = document.getElementById('bcHistoryView');
    lucide.createIcons(root ? { root } : undefined);
  }
}

function buildHistoryExcelOpts(r: BcHistoryRecord) {
  const rd = r.report_data || {};
  return {
    siteCode: r.branch_code || r.branch_name,
    siteName: r.branch_name || r.branch_code,
    reportDate: r.report_date,
    reporterName: r.reporter_name,
    customerName: String(rd['Đại diện khách hàng - Họ tên'] || '').trim() || undefined,
    customerTitle: String(rd['Đại diện khách hàng - Chức vụ'] || '').trim() || undefined,
    preferSaved: true
  };
}

export function exportBcHistoryExcel(idx: number): void {
  const r = bcHistoryFiltered[idx];
  if (!r) return;
  const w = window as any;
  if (typeof w.exportCateringTemplateExcel === 'function') {
    void w.exportCateringTemplateExcel(buildHistoryExcelOpts(r));
  }
}

export function sendBcHistoryTeams(idx: number): void {
  const r = bcHistoryFiltered[idx];
  if (!r) return;
  const w = window as any;
  if (typeof w.sendCateringExcelToTeams === 'function') {
    void w.sendCateringExcelToTeams(buildHistoryExcelOpts(r));
  }
}

export function viewBcHistoryDetail(idx: number): void {
  const r = bcHistoryFiltered[idx];
  if (!r || typeof openGeneralModal !== 'function') return;

  const rd = r.report_data || {};
  const actual = computeRowActualTotal(r);
  const plan = Math.round(r.planned_meals || 0);
  const diff = actual - plan;
  const att: any[] = Array.isArray(rd['Chấm công nhân sự']) ? rd['Chấm công nhân sự'] : [];
  const staffMeals = computeRowStaffMealCount(r);

  if (typeof window !== 'undefined') {
    (window as any).__lastBcHistorySnapshot = buildHistoryExcelOpts(r);
  }

  const mealItems = [
    ['Sáng (HS/KH)', rd['Số suất ăn khách hàng - Sáng']],
    ['Trưa (HS/KH)', rd['Số suất ăn khách hàng - Trưa']],
    ['Chiều (HS/KH)', rd['Số suất ăn khách hàng - Chiều']],
    ['Giáo viên', rd['Số suất ăn giáo viên (Cả ngày)']],
    ['Nhân viên', rd['Số suất ăn nhân viên']],
    ['Lưu mẫu', rd['Số suất ăn lưu mẫu']],
    ['Lưu mẫu HUB', r.hub_sample_meals || rd['Suất lưu mẫu tại HUB']],
    ['Team hỗ trợ', r.support_team_meals || rd['Suất team hỗ trợ']],
    ['Suất dư', rd['Số suất dư']],
    ['Suất hủy', r.wasted_meals || rd['Số suất ăn hủy']]
  ];

  const mealGridHtml = mealItems.map(([label, val]) => {
    const n = Number(val) || 0;
    return `
      <div class="p-2.5 rounded-lg border border-gray-200/80 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/50 flex items-center justify-between text-xs">
        <span class="text-gray-500 dark:text-gray-400">${label}</span>
        <span class="font-mono font-bold ${n > 0 ? 'text-gray-900 dark:text-white' : 'text-gray-400'}">${n.toLocaleString('vi-VN')}</span>
      </div>
    `;
  }).join('');

  const staffRowsHtml = att.length
    ? att.map((a, i) => {
        const mc = typeof a.meal_code === 'string'
          ? a.meal_code
          : `${a.meal_s ? 'S' : ''}${a.meal_t ? 'T' : ''}${a.meal_c ? 'C' : ''}`;
        return `
          <tr class="border-t border-gray-100 dark:border-gray-800">
            <td class="p-2 text-center font-mono text-xs text-gray-400">${i + 1}</td>
            <td class="p-2 font-mono text-xs font-semibold text-brand-600 dark:text-brand-400">${escapeHtml(String(a.emp_code || ''))}</td>
            <td class="p-2 text-xs font-medium text-gray-900 dark:text-white">${escapeHtml(String(a.full_name || ''))}</td>
            <td class="p-2 text-xs text-gray-500">${escapeHtml(String(a.job_title || '—'))}</td>
            <td class="p-2 text-center font-mono text-xs">${Number(a.work_days) || 0}</td>
            <td class="p-2 text-center font-mono text-xs">${Number(a.ot_hours) || 0}</td>
            <td class="p-2 text-center font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">${escapeHtml(mc || '—')}</td>
          </tr>
        `;
      }).join('')
    : '<tr><td colspan="7" class="p-4 text-center text-xs text-gray-400">Không có dữ liệu chấm công nhân sự trong báo cáo này.</td></tr>';

  openGeneralModal(`Chi Tiết Báo Cáo Suất Ăn · ${formatBcDateVn(r.report_date)}`, `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-800 text-xs">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-bold">${escapeHtml(r.branch_code ? `${r.branch_code} - ${r.branch_name}` : r.branch_name)}</span>
          <span class="px-2.5 py-1 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono font-semibold">${escapeHtml(formatBcDateVn(r.report_date))}</span>
          <span class="px-2.5 py-1 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">${escapeHtml(formatShiftLabel(r.shift_code))}</span>
          <span class="text-gray-600 dark:text-gray-300">Người BC: <b>${escapeHtml(r.reporter_name || '—')}</b></span>
        </div>
        <div class="font-mono text-xs">
          KH: <b>${plan.toLocaleString('vi-VN')}</b> · Thực tế: <b class="text-brand-600 dark:text-brand-400">${actual.toLocaleString('vi-VN')}</b> · CL: <b>${diff >= 0 ? '+' + diff.toLocaleString('vi-VN') : diff.toLocaleString('vi-VN')}</b>
        </div>
      </div>

      <div>
        <div class="text-xs font-bold text-gray-800 dark:text-gray-200 mb-2">1. Chi tiết sản lượng suất ăn</div>
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">${mealGridHtml}</div>
      </div>

      <div>
        <div class="text-xs font-bold text-gray-800 dark:text-gray-200 mb-2">2. Nhân sự ca bếp (${r.staff_actual}/${r.staff_standard} NV có mặt · ${staffMeals} suất ăn NV)</div>
        <div class="overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-xl max-h-64">
          <table class="w-full text-left border-collapse">
            <thead class="bg-gray-50 dark:bg-gray-800/70 text-[11px] text-gray-500 uppercase">
              <tr>
                <th class="p-2 text-center w-10">#</th>
                <th class="p-2">Mã NV</th>
                <th class="p-2">Họ tên</th>
                <th class="p-2">Chức danh</th>
                <th class="p-2 text-center">Công</th>
                <th class="p-2 text-center">OT</th>
                <th class="p-2 text-center">Ăn (S/T/C)</th>
              </tr>
            </thead>
            <tbody>${staffRowsHtml}</tbody>
          </table>
        </div>
      </div>

      ${r.food_quality_note ? `
        <div class="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
          <b>Ghi chú / Tình trạng NVL:</b> ${escapeHtml(r.food_quality_note)}
        </div>
      ` : ''}

      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
        <div class="flex items-center gap-2">
          <button type="button" onclick="closeGeneralModal(); editBcHistoryRecord(${idx});" class="px-3.5 py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
            <span>Sửa báo cáo</span>
          </button>
          <button type="button" onclick="closeGeneralModal(); deleteBcHistoryRecord(${idx});" class="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            <span>Xóa</span>
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="exportCateringTemplateExcel(window.__lastBcHistorySnapshot)" class="px-4 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
            <i data-lucide="file-spreadsheet" class="w-4 h-4"></i>
            <span>Tải Excel TH suất ăn</span>
          </button>
          <button type="button" onclick="sendCateringExcelToTeams(window.__lastBcHistorySnapshot)" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
            <i data-lucide="share-2" class="w-4 h-4"></i>
            <span>Gửi lên Group Teams</span>
          </button>
        </div>
      </div>
    </div>
  `);
  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

export function submitCateringReport(): Promise<void> {
  return guiBaoCao();
}

export async function editBcHistoryRecord(idx: number): Promise<void> {
  const r = bcHistoryFiltered[idx];
  if (!r || !r.id) return;

  const w = window as any;
  if (typeof w.switchBcSubView === 'function') {
    w.switchBcSubView('report');
  }

  bcEditingReportId = r.id;
  updateBcEditModeUI(r.report_date);

  const rd = r.report_data || {};
  const setVal = (id: string, val: any) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
    if (el) el.value = val === undefined || val === null ? '' : String(val);
  };

  setVal('bcNgay', r.report_date);
  setVal('bcShiftSelect', r.shift_code || rd['Ca báo cáo'] || 'CA_HC');

  // Người báo cáo
  const repSelEl = document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null;
  const repKhacEl = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  if (repSelEl && repKhacEl) {
    const repName = String(r.reporter_name || rd['Người báo cáo'] || '').trim();
    const known = Array.from(repSelEl.options).map(o => o.value).filter(Boolean);
    if (repName && known.includes(repName) && repName !== 'Khác') {
      repSelEl.value = repName;
      repKhacEl.classList.add('hidden');
      repKhacEl.value = '';
    } else if (repName) {
      repSelEl.value = 'Khác';
      repKhacEl.classList.remove('hidden');
      repKhacEl.value = repName;
    }
  }

  setVal('bcKhachHangTen', rd['Đại diện khách hàng - Họ tên'] || '');
  setVal('bcKhachHangChucVu', rd['Đại diện khách hàng - Chức vụ'] || '');

  setVal('bcKeHoach', Number(r.planned_meals ?? rd['Suất ăn theo kế hoạch'] ?? 0) || 0);
  setVal('bcSang', Number(rd['Số suất ăn khách hàng - Sáng'] ?? 0) || 0);
  setVal('bcTrua', Number(rd['Số suất ăn khách hàng - Trưa'] ?? 0) || 0);
  setVal('bcChieu', Number(rd['Số suất ăn khách hàng - Chiều'] ?? 0) || 0);

  const nvS = Number(rd['Số suất ăn nhân viên - Sáng'] ?? 0) || 0;
  const nvT = Number(rd['Số suất ăn nhân viên - Trưa'] ?? 0) || 0;
  const nvC = Number(rd['Số suất ăn nhân viên - Chiều'] ?? 0) || 0;
  const legacyNv = Number(rd['Số suất ăn nhân viên'] ?? 0) || 0;
  setVal('bcNvSang', nvS);
  setVal('bcNvTrua', nvS + nvT + nvC > 0 ? nvT : legacyNv);
  setVal('bcNvChieu', nvC);

  setVal('bcGiaoVien', Number(rd['Số suất ăn giáo viên (Cả ngày)'] ?? 0) || 0);
  setVal('bcLuuMau', Number(rd['Số suất ăn lưu mẫu'] ?? 0) || 0);
  setVal('bcLuuMauHub', Number(r.hub_sample_meals ?? rd['Suất lưu mẫu tại HUB'] ?? 0) || 0);
  setVal('bcTeamHoTro', Number(r.support_team_meals ?? rd['Suất ăn team hỗ trợ'] ?? 0) || 0);
  setVal('bcHuy', Number(r.wasted_meals ?? rd['Số suất ăn hủy'] ?? 0) || 0);
  setVal('bcSuatDu', Number(rd['Số suất ăn dư'] ?? 0) || 0);
  setVal('bcNguyenNhanDu', rd['Nguyên nhân suất ăn dư'] || '');

  setVal('bcGioGiao', rd['Giờ giao suất ăn so với kế hoạch'] || '');
  setVal('bcLyDoTre', rd['Lý do nếu giao trễ'] || '');
  setVal('bcTinhTrangNVL', r.food_quality_note || rd['Tình trạng nguyên vật liệu (thiếu hụt/đổi trả nếu có)'] || '');
  setVal('bcSuCoThietBi', rd['Sự cố thiết bị/máy móc (nếu có)'] || '');
  setVal('bcSuCoNhanSu', rd['Sự cố nhân sự (nếu có)'] || '');
  setVal('bcDeXuat', rd['Đề xuất / kiến nghị từ site (nếu có)'] || '');

  // Khôi phục bảng nhân sự chấm công & suất ăn NV (S/T/C)
  const att: any[] = Array.isArray(rd['Chấm công nhân sự']) ? rd['Chấm công nhân sự'] : [];
  if (att.length > 0) {
    bcStaffRows = att.map((a: any) => {
      const mc = String(a.meal_code || '').toUpperCase();
      const meal_s = typeof a.meal_s === 'boolean' ? a.meal_s : mc.includes('S');
      const meal_t = typeof a.meal_t === 'boolean' ? a.meal_t : mc.includes('T');
      const meal_c = typeof a.meal_c === 'boolean' ? a.meal_c : mc.includes('C');
      return {
        emp_code: String(a.emp_code || ''),
        full_name: String(a.full_name || ''),
        job_title: String(a.job_title || ''),
        work_days: Number(a.work_days) || 0,
        ot_hours: Number(a.ot_hours) || 0,
        meal_s,
        meal_t,
        meal_c,
        meal_code: `${meal_s ? 'S' : ''}${meal_t ? 'T' : ''}${meal_c ? 'C' : ''}`
      };
    });
    bcRenderStaffList();
  }

  tinhTongSuat();

  const banner = document.getElementById('bcEditModeBanner');
  if (banner) banner.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (typeof showToast === 'function') {
    showToast(`Đang mở báo cáo ngày ${formatBcDateVn(r.report_date)} để chỉnh sửa`, 'info');
  }
}

export function deleteBcHistoryRecord(idx: number): void {
  const r = bcHistoryFiltered[idx];
  if (!r || !r.id) return;

  const actual = computeRowActualTotal(r);
  const siteLabel = r.branch_code ? `${r.branch_code} - ${r.branch_name}` : r.branch_name;

  if (typeof openGeneralModal === 'function') {
    openGeneralModal('Xác Nhận Xóa Báo Cáo Suất Ăn', `
      <div class="space-y-4">
        <div class="rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/30 p-4 flex items-start gap-3.5">
          <div class="w-11 h-11 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <i data-lucide="trash-2" class="w-5 h-5"></i>
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-sm font-bold text-rose-900 dark:text-rose-200">Bạn có chắc chắn muốn xóa báo cáo suất ăn này?</div>
            <div class="text-xs text-rose-700/90 dark:text-rose-300/90 mt-1 leading-relaxed">
              Dữ liệu báo cáo này sẽ bị xóa vĩnh viễn khỏi hệ thống và không thể khôi phục.
            </div>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div><span class="text-gray-500 dark:text-gray-400">Điểm bán (Site):</span> <b class="text-gray-900 dark:text-white">${escapeHtml(siteLabel)}</b></div>
          <div><span class="text-gray-500 dark:text-gray-400">Ngày báo cáo:</span> <b class="font-mono text-gray-900 dark:text-white">${escapeHtml(formatBcDateVn(r.report_date))}</b></div>
          <div><span class="text-gray-500 dark:text-gray-400">Phạm vi / Ca:</span> <b class="text-gray-900 dark:text-white">${escapeHtml(formatShiftLabel(r.shift_code))}</b></div>
          <div><span class="text-gray-500 dark:text-gray-400">Người báo cáo:</span> <b class="text-gray-900 dark:text-white">${escapeHtml(r.reporter_name || '—')}</b></div>
          <div class="sm:col-span-2"><span class="text-gray-500 dark:text-gray-400">Tổng suất thực tế:</span> <b class="font-mono text-brand-600 dark:text-brand-400">${actual.toLocaleString('vi-VN')} suất</b></div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
          <button type="button" onclick="closeGeneralModal();" class="px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 text-xs font-bold hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
            Hủy bỏ
          </button>
          <button type="button" onclick="confirmDeleteBcHistoryRecord(${idx})" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
            <span>Xác nhận xóa</span>
          </button>
        </div>
      </div>
    `);
    if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
      lucide.createIcons();
    }
    return;
  }

  const ok = window.confirm(
    `Bạn có chắc chắn muốn XÓA báo cáo suất ăn ngày ${formatBcDateVn(r.report_date)} (${siteLabel})?\nHành động này không thể hoàn tác.`
  );
  if (ok) void confirmDeleteBcHistoryRecord(idx);
}

export async function confirmDeleteBcHistoryRecord(idx: number): Promise<void> {
  const r = bcHistoryFiltered[idx];
  if (!r || !r.id) return;

  if (typeof closeGeneralModal === 'function') closeGeneralModal();
  if (typeof showLoading === 'function') showLoading('Đang xóa báo cáo suất ăn...');
  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const curEmail = w.gCurrentUser?.email || '';
    const curRole = w.gCurrentUser?.role || '';
    const headers: Record<string, string> = {};
    if (curEmail) headers['X-User-Email'] = curEmail;
    if (curRole) headers['X-User-Role'] = curRole;

    const res = await fetch(`/api/report/${encodeURIComponent(r.id)}`, {
      method: 'DELETE',
      headers
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || `Không thể xóa báo cáo (HTTP ${res.status})`);
    }
    if (bcEditingReportId === r.id) {
      bcEditingReportId = null;
      updateBcEditModeUI();
    }
    if (typeof showToast === 'function') {
      showToast(`Đã xóa báo cáo suất ăn ngày ${formatBcDateVn(r.report_date)}!`, 'success');
    }
    await loadBcHistory(true);
  } catch (err: any) {
    if (typeof showToast === 'function') {
      showToast('Lỗi xóa báo cáo: ' + (err?.message || 'Không xác định'), 'error');
    }
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}
