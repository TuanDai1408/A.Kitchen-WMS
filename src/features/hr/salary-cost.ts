import { escapeHtml } from '@/ts/utils/formatters';
import { getCurrentAppUser, isMasterAccount } from '@/features/auth';

declare const window: any;
declare const XLSX: any;
declare const ExcelJS: any;
declare const lucide: any;
declare const showToast: (msg: string, type?: string) => void;
declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;

export interface HrSalaryRow {
  id: number;
  emp_code: string;
  full_name: string;
  job_title?: string;
  work_location?: string;
  emp_type?: string;
  status?: string;
  base_monthly_salary: number;
  standard_work_days: number;
  daily_rate: number;
  ot_hourly_rate: number;
  allowance_daily: number;
  salary_notes?: string;
  updated_by?: string | null;
  updated_at?: string | null;
  _dirty?: boolean;
}

export interface HrDailyLaborSummaryRow {
  report_date: string;
  site_code: string;
  staff_present: number;
  total_work_days: number;
  total_ot_hours: number;
  regular_cost: number;
  ot_cost: number;
  total_cost: number;
}

export interface HrDailyLaborDetailRow {
  id: number;
  report_id: string;
  site_code: string;
  report_date: string;
  shift_code: string;
  emp_code: string;
  full_name: string;
  job_title?: string;
  work_days: number;
  ot_hours: number;
  daily_rate: number;
  allowance_daily: number;
  ot_hourly_rate: number;
  regular_cost: number;
  ot_cost: number;
  total_cost: number;
}

export interface HrDailyLaborResponse {
  startDate: string;
  endDate: string;
  dailySummary: HrDailyLaborSummaryRow[];
  details: HrDailyLaborDetailRow[];
  totals: {
    total_work_days: number;
    total_ot_hours: number;
    total_regular_cost: number;
    total_ot_cost: number;
    total_labor_cost: number;
    missing_salary_count: number;
  };
}

let gHrSalaryRows: HrSalaryRow[] = [];
let gHrSalaryFiltered: HrSalaryRow[] = [];
let gHrLaborCostData: HrDailyLaborResponse | null = null;
let gCurrentHrSubTab: 'list' | 'salary' | 'cost' = 'list';

function getHrSalaryAuthHeaders(): Record<string, string> {
  const user = getCurrentAppUser() || (typeof window !== 'undefined' ? window.gCurrentUser : null);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (user?.email) headers['X-User-Email'] = user.email;
  if (user?.role) headers['X-User-Role'] = user.role;
  return headers;
}

function fmtMoney(val: number): string {
  const n = Math.round(Number(val) || 0);
  return n.toLocaleString('vi-VN');
}

function fmtDateDisplay(val?: string | null): string {
  if (!val) return '—';
  const s = String(val).slice(0, 10);
  if (s.length < 10 || !s.includes('-')) return s;
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

function getShiftLabel(code?: string): string {
  const c = String(code || '').toUpperCase();
  if (c === 'CA_SANG') return 'Ca sáng';
  if (c === 'CA_CHIEU') return 'Ca chiều';
  if (c === 'CA_TOI') return 'Ca tối';
  if (c === 'CA_HC') return 'Hành chính';
  return code || 'Hành chính';
}

export function canViewHrSalary(): boolean {
  const user = getCurrentAppUser() || (typeof window !== 'undefined' ? window.gCurrentUser : null);
  if (!user || user.status === 'LOCKED') return false;
  if (isMasterAccount(user)) return true;
  const explicit = user.permissions?.['hr-salary'];
  if (explicit && typeof explicit === 'object') {
    return Boolean(explicit.canView && !explicit.isRevoked);
  }
  const role = String(user.role || '').toUpperCase();
  return role === 'ADMIN' || role === 'KE_TOAN';
}

export function canViewHrLaborCost(): boolean {
  const user = getCurrentAppUser() || (typeof window !== 'undefined' ? window.gCurrentUser : null);
  if (!user || user.status === 'LOCKED') return false;
  if (isMasterAccount(user)) return true;
  const explicit = user.permissions?.['hr-labor-cost'];
  if (explicit && typeof explicit === 'object') {
    return Boolean(explicit.canView && !explicit.isRevoked);
  }
  const role = String(user.role || '').toUpperCase();
  return role === 'ADMIN' || role === 'KE_TOAN';
}

export function canManageHrSalaries(): boolean {
  return canViewHrSalary() || canViewHrLaborCost();
}

function populateHrSiteSelectors(): void {
  const sitesList = typeof window !== 'undefined' && typeof window.getAppSitesList === 'function'
    ? window.getAppSitesList()
    : [];

  const validSites = (Array.isArray(sitesList) ? sitesList : []).filter(
    (s: any) => s && s.code && String(s.code).toUpperCase() !== 'ALL'
  );

  const fillSelect = (id: string, defaultLabel: string, defaultVal: string) => {
    const sel = document.getElementById(id) as HTMLSelectElement | null;
    if (!sel) return;
    const prevVal = sel.value;
    const opts = [`<option value="${escapeHtml(defaultVal)}">${escapeHtml(defaultLabel)}</option>`];
    validSites.forEach((s: any) => {
      const code = String(s.code).toUpperCase();
      const label = s.ten || s.name || code;
      opts.push(`<option value="${escapeHtml(code)}">${escapeHtml(label)}</option>`);
    });
    sel.innerHTML = opts.join('');
    if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
      sel.value = prevVal;
    } else {
      const globalVal = ((document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '').toUpperCase();
      if (globalVal && globalVal !== 'ALL' && Array.from(sel.options).some(o => o.value === globalVal)) {
        sel.value = globalVal;
      } else {
        sel.value = defaultVal;
      }
    }
  };

  fillSelect('hrSalarySiteFilter', 'Tất cả điểm làm việc', '');
  fillSelect('hrCostSiteFilter', 'Tất cả điểm bán', 'ALL');
}

function ensureDefaultCostDateRange(): void {
  const startEl = document.getElementById('hrCostStartDate') as HTMLInputElement | null;
  const endEl = document.getElementById('hrCostEndDate') as HTMLInputElement | null;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const startD = new Date(now.getTime() - 29 * 86400000).toISOString().slice(0, 10);
  if (endEl && !endEl.value) endEl.value = today;
  if (startEl && !startEl.value) startEl.value = startD;
}

export function syncHrSalarySubTabVisibility(): void {
  const allowSalary = canViewHrSalary();
  const allowCost = canViewHrLaborCost();
  const allowAny = allowSalary || allowCost;
  const bar = document.getElementById('hrSubTabsBar');
  const btnSalary = document.getElementById('hrSubTabBtnSalary');
  const btnCost = document.getElementById('hrSubTabBtnLaborCost');
  const listPanel = document.getElementById('hrEmployeesPanel');
  const salaryPanel = document.getElementById('hrSalaryPanel');
  const costPanel = document.getElementById('hrLaborCostPanel');

  if (bar) bar.classList.toggle('hidden', !allowAny);
  if (btnSalary) btnSalary.classList.toggle('hidden', !allowSalary);
  if (btnCost) btnCost.classList.toggle('hidden', !allowCost);

  if (!allowSalary) {
    gHrSalaryRows = [];
    gHrSalaryFiltered = [];
    if (gCurrentHrSubTab === 'salary') {
      gCurrentHrSubTab = 'list';
      listPanel?.classList.remove('hidden');
    }
    salaryPanel?.classList.add('hidden');
    const sBody = document.getElementById('hrSalaryTableBody');
    if (sBody) sBody.innerHTML = '';
  }

  if (!allowCost) {
    gHrLaborCostData = null;
    if (gCurrentHrSubTab === 'cost') {
      gCurrentHrSubTab = 'list';
      listPanel?.classList.remove('hidden');
    }
    costPanel?.classList.add('hidden');
    const dBody = document.getElementById('hrCostDailySummaryBody');
    if (dBody) dBody.innerHTML = '';
    const detBody = document.getElementById('hrCostDetailBody');
    if (detBody) detBody.innerHTML = '';
  }
}

export function switchHrSubTab(tab: 'list' | 'salary' | 'cost'): void {
  const allowSalary = canViewHrSalary();
  const allowCost = canViewHrLaborCost();
  const blocked = (tab === 'salary' && !allowSalary) || (tab === 'cost' && !allowCost);
  const target: 'list' | 'salary' | 'cost' = blocked ? 'list' : tab;
  if (blocked) {
    if (typeof showToast === 'function') {
      showToast('Vai trò của bạn chưa được cấp quyền xem Bảng lương / Chi phí nhân sự.', 'warning');
    }
  }
  gCurrentHrSubTab = target;

  const listPanel = document.getElementById('hrEmployeesPanel');
  const salaryPanel = document.getElementById('hrSalaryPanel');
  const costPanel = document.getElementById('hrLaborCostPanel');
  listPanel?.classList.toggle('hidden', target !== 'list');
  salaryPanel?.classList.toggle('hidden', target !== 'salary');
  costPanel?.classList.toggle('hidden', target !== 'cost');

  const activeCls = 'px-4 py-2 rounded-xl text-xs font-bold bg-brand-600 text-white shadow-xs transition-all flex items-center gap-1.5';
  const idleCls = 'px-4 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 transition-all flex items-center gap-1.5';

  const btnList = document.getElementById('hrSubTabBtnList');
  const btnSalary = document.getElementById('hrSubTabBtnSalary');
  const btnCost = document.getElementById('hrSubTabBtnLaborCost');

  if (btnList) btnList.className = target === 'list' ? activeCls : idleCls;
  if (btnSalary) btnSalary.className = `${allowSalary ? '' : 'hidden '}${target === 'salary' ? activeCls : idleCls}`;
  if (btnCost) btnCost.className = `${allowCost ? '' : 'hidden '}${target === 'cost' ? activeCls : idleCls}`;

  if (target === 'salary') {
    populateHrSiteSelectors();
    loadHrSalaries();
  } else if (target === 'cost') {
    populateHrSiteSelectors();
    ensureDefaultCostDateRange();
    loadHrDailyLaborCost();
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
}

function matchSiteCodeToEmployeeLocation(workLocation: string, siteCode: string): boolean {
  if (!siteCode || siteCode === 'ALL') return true;
  const loc = (workLocation || '').toLowerCase().trim();
  if (!loc) return false;
  if (loc.includes(siteCode.toLowerCase())) return true;

  const sitesList = typeof window !== 'undefined' && typeof window.getAppSitesList === 'function'
    ? window.getAppSitesList()
    : [];
  const siteObj = sitesList.find((s: any) => s?.code && String(s.code).toUpperCase() === siteCode.toUpperCase());
  if (!siteObj) return false;

  const fullName = String(siteObj.ten || siteObj.name || '').toLowerCase();
  const stripped = fullName
    .replace(/^[a-z]\d{3}\s*-\s*/i, '')
    .replace(/^(mn|mb)\s+a\.?kitchen\s*-\s*/i, '')
    .trim();
  return Boolean(stripped && (loc.includes(stripped) || stripped.includes(loc)));
}

export function renderHrSalaryTable(): void {
  const tbody = document.getElementById('hrSalaryTableBody');
  if (!tbody) return;

  if (!gHrSalaryFiltered.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="p-8 text-center text-xs text-gray-400">Không tìm thấy nhân sự nào phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = gHrSalaryFiltered.map((row, displayIdx) => {
    const masterIdx = gHrSalaryRows.indexOf(row);
    const isResigned = row.status === 'Đã nghỉ';
    const dirtyRing = row._dirty ? 'ring-1 ring-amber-400 bg-amber-50/30 dark:bg-amber-950/10' : '';
    return `
      <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors ${isResigned ? 'opacity-65' : ''}">
        <td class="p-2.5 text-center font-mono text-xs text-gray-400">${displayIdx + 1}</td>
        <td class="p-2.5 font-mono font-bold text-xs text-brand-600 dark:text-brand-400 whitespace-nowrap">${escapeHtml(row.emp_code)}</td>
        <td class="p-2.5">
          <div class="text-xs font-semibold text-gray-900 dark:text-white">${escapeHtml(row.full_name)}</div>
          <div class="text-[11px] text-gray-400">${escapeHtml(row.emp_type || 'Fulltime')}${isResigned ? ' • Đã nghỉ' : ''}</div>
        </td>
        <td class="p-2.5 text-xs text-gray-700 dark:text-gray-300">${escapeHtml(row.job_title || '—')}</td>
        <td class="p-2.5 text-xs text-gray-600 dark:text-gray-400">${escapeHtml(row.work_location || '—')}</td>
        <td class="p-2">
          <input
            type="number"
            min="0"
            step="100000"
            value="${row.base_monthly_salary}"
            data-sal-idx="${masterIdx}"
            data-sal-field="base_monthly_salary"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'base_monthly_salary', this.value)"
            class="input num text-right text-xs w-32 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2">
          <input
            type="number"
            min="1"
            max="31"
            step="0.5"
            value="${row.standard_work_days}"
            data-sal-idx="${masterIdx}"
            data-sal-field="standard_work_days"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'standard_work_days', this.value)"
            class="input num text-right text-xs w-20 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2">
          <input
            type="number"
            min="0"
            step="1000"
            value="${row.daily_rate}"
            data-sal-idx="${masterIdx}"
            data-sal-field="daily_rate"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'daily_rate', this.value)"
            class="input num text-right text-xs font-semibold text-emerald-700 dark:text-emerald-400 w-28 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2">
          <input
            type="number"
            min="0"
            step="1000"
            value="${row.ot_hourly_rate}"
            data-sal-idx="${masterIdx}"
            data-sal-field="ot_hourly_rate"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'ot_hourly_rate', this.value)"
            class="input num text-right text-xs text-amber-700 dark:text-amber-400 w-28 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2">
          <input
            type="number"
            min="0"
            step="1000"
            value="${row.allowance_daily}"
            data-sal-idx="${masterIdx}"
            data-sal-field="allowance_daily"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'allowance_daily', this.value)"
            class="input num text-right text-xs w-24 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2 text-center">
          <button
            type="button"
            onclick="saveHrSalaryRow('${escapeHtml(row.emp_code)}')"
            class="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-xs font-bold transition-colors"
            title="Lưu dòng lương này"
          >
            Lưu
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

export function onHrSalaryFieldInput(idx: number, field: keyof HrSalaryRow, rawValue: string): void {
  const row = gHrSalaryRows[idx];
  if (!row) return;
  const num = Math.max(0, Number(rawValue) || 0);

  if (field === 'base_monthly_salary') {
    row.base_monthly_salary = num;
    const stdDays = Math.max(1, Number(row.standard_work_days) || 26);
    row.daily_rate = num > 0 ? Math.round(num / stdDays) : 0;
    row.ot_hourly_rate = row.daily_rate > 0 ? Math.round((row.daily_rate / 8) * 1.5) : 0;
    const dEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="daily_rate"]`);
    const otEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="ot_hourly_rate"]`);
    if (dEl) dEl.value = String(row.daily_rate);
    if (otEl) otEl.value = String(row.ot_hourly_rate);
  } else if (field === 'standard_work_days') {
    row.standard_work_days = Math.max(1, num || 26);
    if (row.base_monthly_salary > 0) {
      row.daily_rate = Math.round(row.base_monthly_salary / row.standard_work_days);
      row.ot_hourly_rate = row.daily_rate > 0 ? Math.round((row.daily_rate / 8) * 1.5) : 0;
      const dEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="daily_rate"]`);
      const otEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="ot_hourly_rate"]`);
      if (dEl) dEl.value = String(row.daily_rate);
      if (otEl) otEl.value = String(row.ot_hourly_rate);
    }
  } else if (field === 'daily_rate') {
    row.daily_rate = num;
  } else if (field === 'ot_hourly_rate') {
    row.ot_hourly_rate = num;
  } else if (field === 'allowance_daily') {
    row.allowance_daily = num;
  }

  row._dirty = true;
}

export function filterHrSalaries(): void {
  const q = ((document.getElementById('hrSalarySearchInput') as HTMLInputElement | null)?.value || '').toLowerCase().trim();
  const siteCode = ((document.getElementById('hrSalarySiteFilter') as HTMLSelectElement | null)?.value || '').trim();

  gHrSalaryFiltered = gHrSalaryRows.filter(r => {
    if (siteCode && !matchSiteCodeToEmployeeLocation(r.work_location || '', siteCode)) {
      return false;
    }
    if (q) {
      const m =
        (r.emp_code || '').toLowerCase().includes(q) ||
        (r.full_name || '').toLowerCase().includes(q) ||
        (r.job_title || '').toLowerCase().includes(q) ||
        (r.work_location || '').toLowerCase().includes(q);
      if (!m) return false;
    }
    return true;
  });

  renderHrSalaryTable();
}

export async function loadHrSalaries(): Promise<void> {
  if (!canManageHrSalaries()) {
    syncHrSalarySubTabVisibility();
    return;
  }

  const tbody = document.getElementById('hrSalaryTableBody');
  if (tbody) {
    tbody.innerHTML = '<tr><td colspan="11" class="p-8 text-center text-xs text-gray-400">Đang tải bảng lương nhân sự...</td></tr>';
  }

  try {
    const res = await fetch('/api/hr/salaries?no-cache=1', { headers: getHrSalaryAuthHeaders() });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Không tải được bảng lương nhân sự');
    }

    gHrSalaryRows = (json.data || []).map((r: any) => ({
      id: r.id,
      emp_code: String(r.emp_code || ''),
      full_name: String(r.full_name || ''),
      job_title: String(r.job_title || ''),
      work_location: String(r.work_location || ''),
      emp_type: String(r.emp_type || 'Fulltime'),
      status: String(r.status || 'Đang làm việc'),
      base_monthly_salary: Number(r.base_monthly_salary) || 0,
      standard_work_days: Number(r.standard_work_days) || 26,
      daily_rate: Number(r.daily_rate) || 0,
      ot_hourly_rate: Number(r.ot_hourly_rate) || 0,
      allowance_daily: Number(r.allowance_daily) || 0,
      salary_notes: String(r.salary_notes || ''),
      updated_by: r.updated_by || null,
      updated_at: r.updated_at || null,
      _dirty: false
    }));

    filterHrSalaries();
  } catch (err: any) {
    console.error('loadHrSalaries error:', err);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="11" class="p-8 text-center text-xs text-rose-500">Lỗi tải bảng lương: ${escapeHtml(err.message)}</td></tr>`;
    }
    if (typeof showToast === 'function') showToast('Lỗi tải bảng lương: ' + err.message, 'error');
  }
}

export async function saveHrSalaryRow(empCode: string): Promise<void> {
  if (!canManageHrSalaries()) {
    if (typeof showToast === 'function') showToast('Không có quyền cập nhật bảng lương!', 'error');
    return;
  }
  const row = gHrSalaryRows.find(r => r.emp_code === empCode);
  if (!row) return;

  try {
    if (typeof showLoading === 'function') showLoading(`Đang lưu lương NV ${row.full_name}...`);
    const res = await fetch('/api/hr/salaries', {
      method: 'POST',
      headers: getHrSalaryAuthHeaders(),
      body: JSON.stringify({
        emp_code: row.emp_code,
        base_monthly_salary: row.base_monthly_salary,
        standard_work_days: row.standard_work_days,
        daily_rate: row.daily_rate,
        ot_hourly_rate: row.ot_hourly_rate,
        allowance_daily: row.allowance_daily,
        notes: row.salary_notes || ''
      })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Lỗi lưu mức lương');
    }
    row._dirty = false;
    renderHrSalaryTable();
    if (typeof showToast === 'function') showToast(`Đã lưu mức lương của ${row.full_name}!`, 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi lưu lương: ' + err.message, 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

export async function saveAllHrSalaries(): Promise<void> {
  if (!canManageHrSalaries()) {
    if (typeof showToast === 'function') showToast('Không có quyền cập nhật bảng lương!', 'error');
    return;
  }

  const dirtyRows = gHrSalaryRows.filter(r => r._dirty);
  const targetRows = dirtyRows.length > 0
    ? dirtyRows
    : gHrSalaryFiltered.filter(r => r.base_monthly_salary > 0 || r.daily_rate > 0 || r.ot_hourly_rate > 0 || r.allowance_daily > 0);

  if (!targetRows.length) {
    if (typeof showToast === 'function') showToast('Chưa có thay đổi mức lương nào để lưu.', 'info');
    return;
  }

  try {
    if (typeof showLoading === 'function') showLoading(`Đang lưu ${targetRows.length} dòng bảng lương...`);
    const res = await fetch('/api/hr/salaries', {
      method: 'POST',
      headers: getHrSalaryAuthHeaders(),
      body: JSON.stringify({
        salaries: targetRows.map(r => ({
          emp_code: r.emp_code,
          base_monthly_salary: r.base_monthly_salary,
          standard_work_days: r.standard_work_days,
          daily_rate: r.daily_rate,
          ot_hourly_rate: r.ot_hourly_rate,
          allowance_daily: r.allowance_daily,
          notes: r.salary_notes || ''
        }))
      })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Lỗi lưu toàn bộ bảng lương');
    }
    targetRows.forEach(r => { r._dirty = false; });
    renderHrSalaryTable();
    if (typeof showToast === 'function') showToast(`Đã lưu thành công ${json.saved ?? targetRows.length} dòng lương nhân sự!`, 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi lưu bảng lương: ' + err.message, 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

function renderHrLaborCostTables(data: HrDailyLaborResponse): void {
  const setTxt = (id: string, txt: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setTxt('hrCostKpiTotal', `${fmtMoney(data.totals.total_labor_cost)} ₫`);
  setTxt('hrCostKpiWorkDays', String(data.totals.total_work_days || 0));
  setTxt('hrCostKpiOtHours', String(data.totals.total_ot_hours || 0));
  setTxt('hrCostKpiMissing', String(data.totals.missing_salary_count || 0));

  const sumBody = document.getElementById('hrCostDailySummaryBody');
  if (sumBody) {
    if (!data.dailySummary.length) {
      sumBody.innerHTML = '<tr><td colspan="9" class="p-6 text-center text-xs text-gray-400">Chưa có dữ liệu chấm công trong khoảng thời gian đã chọn.</td></tr>';
    } else {
      sumBody.innerHTML = data.dailySummary.map((r, idx) => `
        <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors">
          <td class="p-2.5 text-center font-mono text-xs text-gray-400">${idx + 1}</td>
          <td class="p-2.5 font-mono text-xs font-medium text-gray-800 dark:text-gray-200 whitespace-nowrap">${fmtDateDisplay(r.report_date)}</td>
          <td class="p-2.5 font-mono font-bold text-xs text-brand-600 dark:text-brand-400">${escapeHtml(r.site_code)}</td>
          <td class="p-2.5 text-right font-mono text-xs">${r.staff_present}</td>
          <td class="p-2.5 text-right font-mono text-xs font-semibold">${Math.round(r.total_work_days * 100) / 100}</td>
          <td class="p-2.5 text-right font-mono text-xs text-amber-600 dark:text-amber-400">${Math.round(r.total_ot_hours * 100) / 100}</td>
          <td class="p-2.5 text-right font-mono text-xs">${fmtMoney(r.regular_cost)} ₫</td>
          <td class="p-2.5 text-right font-mono text-xs text-amber-700 dark:text-amber-400">${fmtMoney(r.ot_cost)} ₫</td>
          <td class="p-2.5 text-right font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">${fmtMoney(r.total_cost)} ₫</td>
        </tr>
      `).join('');
    }
  }

  const detBody = document.getElementById('hrCostDetailBody');
  if (detBody) {
    if (!data.details.length) {
      detBody.innerHTML = '<tr><td colspan="12" class="p-6 text-center text-xs text-gray-400">Chưa có dữ liệu chi tiết theo nhân sự.</td></tr>';
    } else {
      detBody.innerHTML = data.details.map((r, idx) => {
        const missingRate = (r.work_days > 0 || r.ot_hours > 0) && r.daily_rate <= 0;
        const unitDayTotal = (Number(r.daily_rate) || 0) + (Number(r.allowance_daily) || 0);
        return `
          <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors ${missingRate ? 'bg-rose-50/40 dark:bg-rose-950/15' : ''}">
            <td class="p-2.5 text-center font-mono text-xs text-gray-400">${idx + 1}</td>
            <td class="p-2.5 font-mono text-xs whitespace-nowrap">${fmtDateDisplay(r.report_date)}</td>
            <td class="p-2.5 font-mono font-bold text-xs text-brand-600 dark:text-brand-400">${escapeHtml(r.site_code)}</td>
            <td class="p-2.5 text-xs text-gray-600 dark:text-gray-300 whitespace-nowrap">${escapeHtml(getShiftLabel(r.shift_code))}</td>
            <td class="p-2.5 font-mono font-bold text-xs text-gray-800 dark:text-gray-200 whitespace-nowrap">${escapeHtml(r.emp_code)}</td>
            <td class="p-2.5 text-xs font-semibold text-gray-900 dark:text-white">${escapeHtml(r.full_name)}</td>
            <td class="p-2.5 text-xs text-gray-600 dark:text-gray-300">${escapeHtml(r.job_title || '—')}</td>
            <td class="p-2.5 text-right font-mono text-xs font-semibold">${r.work_days}</td>
            <td class="p-2.5 text-right font-mono text-xs text-amber-600 dark:text-amber-400">${r.ot_hours}</td>
            <td class="p-2.5 text-right font-mono text-xs price-col ${missingRate ? 'text-rose-600 font-bold' : ''}">
              ${missingRate ? 'Chưa cài lương' : `${fmtMoney(unitDayTotal)} ₫`}
            </td>
            <td class="p-2.5 text-right font-mono text-xs price-col">${fmtMoney(r.ot_hourly_rate)} ₫</td>
            <td class="p-2.5 text-right font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 price-col">${fmtMoney(r.total_cost)} ₫</td>
          </tr>
        `;
      }).join('');
    }
  }
}

export async function loadHrDailyLaborCost(): Promise<void> {
  if (!canManageHrSalaries()) {
    syncHrSalarySubTabVisibility();
    return;
  }

  ensureDefaultCostDateRange();
  const startDate = (document.getElementById('hrCostStartDate') as HTMLInputElement | null)?.value || '';
  const endDate = (document.getElementById('hrCostEndDate') as HTMLInputElement | null)?.value || '';
  const site = (document.getElementById('hrCostSiteFilter') as HTMLSelectElement | null)?.value || 'ALL';

  const sumBody = document.getElementById('hrCostDailySummaryBody');
  const detBody = document.getElementById('hrCostDetailBody');
  if (sumBody) sumBody.innerHTML = '<tr><td colspan="9" class="p-6 text-center text-xs text-gray-400">Đang tính chi phí nhân sự theo ngày...</td></tr>';
  if (detBody) detBody.innerHTML = '<tr><td colspan="12" class="p-6 text-center text-xs text-gray-400">Đang tải chi tiết chấm công...</td></tr>';

  try {
    const qs = new URLSearchParams({
      site,
      start_date: startDate,
      end_date: endDate,
      'no-cache': '1'
    });
    const res = await fetch(`/api/hr/daily-labor-cost?${qs.toString()}`, { headers: getHrSalaryAuthHeaders() });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Không tính được chi phí nhân sự');
    }
    gHrLaborCostData = json.data as HrDailyLaborResponse;
    renderHrLaborCostTables(gHrLaborCostData);
  } catch (err: any) {
    console.error('loadHrDailyLaborCost error:', err);
    if (sumBody) sumBody.innerHTML = `<tr><td colspan="9" class="p-6 text-center text-xs text-rose-500">Lỗi: ${escapeHtml(err.message)}</td></tr>`;
    if (detBody) detBody.innerHTML = '<tr><td colspan="12" class="p-6 text-center text-xs text-gray-400">—</td></tr>';
    if (typeof showToast === 'function') showToast('Lỗi tính chi phí nhân sự: ' + err.message, 'error');
  }
}

export async function exportHrLaborCostExcel(): Promise<void> {
  if (!canManageHrSalaries()) return;
  if (!gHrLaborCostData || (!gHrLaborCostData.dailySummary.length && !gHrLaborCostData.details.length)) {
    if (typeof showToast === 'function') showToast('Chưa có dữ liệu chi phí nhân sự để xuất Excel!', 'warning');
    return;
  }

  const fileName = `A.Kitchen_ChiPhiNhanSu_${gHrLaborCostData.startDate}_${gHrLaborCostData.endDate}.xlsx`;

  if (typeof ExcelJS !== 'undefined') {
    const wb = new ExcelJS.Workbook();

    const ws1 = wb.addWorksheet('Tong_hop_theo_ngay', {
      views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }]
    });
    const h1 = ['STT', 'Ngày báo cáo', 'Site', 'NV đi làm', 'Tổng ngày công', 'Tổng giờ OT', 'Tiền công chuẩn (đ)', 'Tiền OT (đ)', 'Tổng chi phí ngày (đ)'];
    const r1 = ws1.addRow(h1);
    r1.height = 24;
    r1.eachCell((cell: any) => {
      cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });
    gHrLaborCostData.dailySummary.forEach((d, idx) => {
      const r = ws1.addRow([
        idx + 1,
        fmtDateDisplay(d.report_date),
        d.site_code,
        d.staff_present,
        d.total_work_days,
        d.total_ot_hours,
        d.regular_cost,
        d.ot_cost,
        d.total_cost
      ]);
      r.eachCell((c: any, col: number) => {
        c.font = { name: 'Aptos', size: 11 };
        if (col >= 7) c.numFmt = '#,##0';
      });
    });
    ws1.columns = [
      { width: 7 }, { width: 15 }, { width: 10 }, { width: 12 },
      { width: 15 }, { width: 14 }, { width: 20 }, { width: 16 }, { width: 22 }
    ];

    const ws2 = wb.addWorksheet('Chi_tiet_nhan_su', {
      views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }]
    });
    const h2 = ['STT', 'Ngày', 'Site', 'Ca', 'Mã NV', 'Họ tên', 'Chức danh', 'Ngày công', 'Giờ OT', 'Đơn giá ngày + PC (đ)', 'Đơn giá OT (đ)', 'Thành tiền (đ)'];
    const r2 = ws2.addRow(h2);
    r2.height = 24;
    r2.eachCell((cell: any) => {
      cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });
    gHrLaborCostData.details.forEach((d, idx) => {
      const r = ws2.addRow([
        idx + 1,
        fmtDateDisplay(d.report_date),
        d.site_code,
        getShiftLabel(d.shift_code),
        d.emp_code,
        d.full_name,
        d.job_title || '',
        d.work_days,
        d.ot_hours,
        (Number(d.daily_rate) || 0) + (Number(d.allowance_daily) || 0),
        d.ot_hourly_rate,
        d.total_cost
      ]);
      r.eachCell((c: any, col: number) => {
        c.font = { name: 'Aptos', size: 11 };
        if (col >= 10) c.numFmt = '#,##0';
      });
    });
    ws2.columns = [
      { width: 7 }, { width: 14 }, { width: 10 }, { width: 14 }, { width: 13 }, { width: 24 },
      { width: 24 }, { width: 12 }, { width: 10 }, { width: 22 }, { width: 16 }, { width: 18 }
    ];

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (typeof showToast === 'function') showToast(`Đã xuất file Excel: ${fileName}`, 'success');
    return;
  }

  if (typeof XLSX !== 'undefined') {
    const wb = XLSX.utils.book_new();
    const aoa1 = [
      ['STT', 'Ngày báo cáo', 'Site', 'NV đi làm', 'Tổng ngày công', 'Tổng giờ OT', 'Tiền công chuẩn', 'Tiền OT', 'Tổng chi phí'],
      ...gHrLaborCostData.dailySummary.map((d, i) => [
        i + 1, fmtDateDisplay(d.report_date), d.site_code, d.staff_present, d.total_work_days, d.total_ot_hours, d.regular_cost, d.ot_cost, d.total_cost
      ])
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa1), 'Tong_hop');
    XLSX.writeFile(wb, fileName);
  }
}
