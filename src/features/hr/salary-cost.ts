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
  salary_month?: string;
  effective_month?: string;
  salary_source?: string;
  updated_by?: string | null;
  updated_at?: string | null;
  _dirty?: boolean;
}

function getSelectedHrSalaryMonth(): string {
  const el = document.getElementById('hrSalaryMonthFilter') as HTMLInputElement | null;
  const currentVnMonth = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);
  if (el) {
    if (!el.value || !/^\d{4}-\d{2}$/.test(el.value)) {
      el.value = currentVnMonth;
    }
    return el.value;
  }
  return currentVnMonth;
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

function parseMoneyInputVal(rawValue: string): number {
  const digits = String(rawValue || '').replace(/[^\d]/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function fmtMoneyInput(val: number): string {
  const n = Math.round(Number(val) || 0);
  return n > 0 ? n.toLocaleString('vi-VN') : '0';
}

export function renderHrSalaryTable(): void {
  const tbody = document.getElementById('hrSalaryTableBody');
  if (!tbody) return;

  if (!gHrSalaryFiltered.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="p-8 text-center text-xs text-gray-400">Không tìm thấy nhân sự nào phù hợp.</td></tr>';
    return;
  }

  let totalBaseMonthly = 0;
  let totalDailyRate = 0;
  let totalAllowance = 0;

  const rowsHtml = gHrSalaryFiltered.map((row, displayIdx) => {
    const masterIdx = gHrSalaryRows.indexOf(row);
    const isResigned = row.status === 'Đã nghỉ';
    const dirtyRing = row._dirty ? 'ring-1 ring-amber-400 bg-amber-50/30 dark:bg-amber-950/10' : '';
    totalBaseMonthly += Number(row.base_monthly_salary) || 0;
    totalDailyRate += Number(row.daily_rate) || 0;
    totalAllowance += Number(row.allowance_daily) || 0;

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
            type="text"
            inputmode="numeric"
            value="${fmtMoneyInput(row.base_monthly_salary)}"
            data-sal-idx="${masterIdx}"
            data-sal-field="base_monthly_salary"
            onfocus="this.value=String(this.value).replace(/[^\\d]/g,''); this.select();"
            onblur="this.value=(Number(String(this.value).replace(/[^\\d]/g,''))||0).toLocaleString('vi-VN');"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'base_monthly_salary', this.value)"
            class="input font-mono tabular-nums text-right text-xs font-semibold text-gray-900 dark:text-white w-36 ml-auto py-1 ${dirtyRing}"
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
            onfocus="this.select()"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'standard_work_days', this.value)"
            class="input font-mono tabular-nums text-center text-xs w-18 mx-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2">
          <input
            type="text"
            inputmode="numeric"
            value="${fmtMoneyInput(row.daily_rate)}"
            data-sal-idx="${masterIdx}"
            data-sal-field="daily_rate"
            onfocus="this.value=String(this.value).replace(/[^\\d]/g,''); this.select();"
            onblur="this.value=(Number(String(this.value).replace(/[^\\d]/g,''))||0).toLocaleString('vi-VN');"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'daily_rate', this.value)"
            class="input font-mono tabular-nums text-right text-xs font-semibold text-emerald-700 dark:text-emerald-400 w-32 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2">
          <input
            type="text"
            inputmode="numeric"
            value="${fmtMoneyInput(row.ot_hourly_rate)}"
            data-sal-idx="${masterIdx}"
            data-sal-field="ot_hourly_rate"
            onfocus="this.value=String(this.value).replace(/[^\\d]/g,''); this.select();"
            onblur="this.value=(Number(String(this.value).replace(/[^\\d]/g,''))||0).toLocaleString('vi-VN');"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'ot_hourly_rate', this.value)"
            class="input font-mono tabular-nums text-right text-xs font-medium text-amber-700 dark:text-amber-400 w-28 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2">
          <input
            type="text"
            inputmode="numeric"
            value="${fmtMoneyInput(row.allowance_daily)}"
            data-sal-idx="${masterIdx}"
            data-sal-field="allowance_daily"
            onfocus="this.value=String(this.value).replace(/[^\\d]/g,''); this.select();"
            onblur="this.value=(Number(String(this.value).replace(/[^\\d]/g,''))||0).toLocaleString('vi-VN');"
            oninput="onHrSalaryFieldInput(${masterIdx}, 'allowance_daily', this.value)"
            class="input font-mono tabular-nums text-right text-xs text-gray-700 dark:text-gray-300 w-28 ml-auto py-1 ${dirtyRing}"
          >
        </td>
        <td class="p-2 text-center whitespace-nowrap">
          <div class="inline-flex items-center gap-1">
            <button
              type="button"
              onclick="saveHrSalaryRow('${escapeHtml(row.emp_code)}')"
              class="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-xs font-bold transition-colors"
              title="Lưu dòng lương này cho tháng đang chọn"
            >
              Lưu
            </button>
            <button
              type="button"
              onclick="openHrSalaryHistoryModal('${escapeHtml(row.emp_code)}', '${escapeHtml(row.full_name)}')"
              class="p-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 transition-colors"
              title="Xem lịch sử thay đổi lương của nhân sự này"
            >
              <i data-lucide="history" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const summaryRowHtml = `
    <tr class="bg-slate-50/90 dark:bg-gray-800/70 border-t-2 border-gray-200 dark:border-gray-700 font-bold text-xs">
      <td colspan="5" class="p-3 text-right text-gray-700 dark:text-gray-200">
        Tổng cộng (${gHrSalaryFiltered.length} nhân sự đang hiển thị):
      </td>
      <td class="p-3 text-right font-mono tabular-nums text-brand-700 dark:text-brand-300 whitespace-nowrap">
        ${fmtMoney(totalBaseMonthly)} đ
      </td>
      <td class="p-3 text-center text-gray-400">—</td>
      <td class="p-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        ${fmtMoney(totalDailyRate)} đ
      </td>
      <td class="p-3 text-center text-gray-400">—</td>
      <td class="p-3 text-right font-mono tabular-nums text-gray-700 dark:text-gray-300 whitespace-nowrap">
        ${fmtMoney(totalAllowance)} đ
      </td>
      <td class="p-3"></td>
    </tr>
  `;

  tbody.innerHTML = rowsHtml + summaryRowHtml;
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('hrSalaryPanel');
    lucide.createIcons(root ? { root } : undefined);
  }
}

export function onHrSalaryFieldInput(idx: number, field: keyof HrSalaryRow, rawValue: string): void {
  const row = gHrSalaryRows[idx];
  if (!row) return;
  const num = field === 'standard_work_days'
    ? Math.max(0, Number(rawValue) || 0)
    : parseMoneyInputVal(rawValue);

  if (field === 'base_monthly_salary') {
    row.base_monthly_salary = num;
    const stdDays = Math.max(1, Number(row.standard_work_days) || 26);
    row.daily_rate = num > 0 ? Math.round(num / stdDays) : 0;
    row.ot_hourly_rate = row.daily_rate > 0 ? Math.round((row.daily_rate / 8) * 1.5) : 0;
    const dEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="daily_rate"]`);
    const otEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="ot_hourly_rate"]`);
    if (dEl) dEl.value = fmtMoneyInput(row.daily_rate);
    if (otEl) otEl.value = fmtMoneyInput(row.ot_hourly_rate);
  } else if (field === 'standard_work_days') {
    row.standard_work_days = Math.max(1, num || 26);
    if (row.base_monthly_salary > 0) {
      row.daily_rate = Math.round(row.base_monthly_salary / row.standard_work_days);
      row.ot_hourly_rate = row.daily_rate > 0 ? Math.round((row.daily_rate / 8) * 1.5) : 0;
      const dEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="daily_rate"]`);
      const otEl = document.querySelector<HTMLInputElement>(`input[data-sal-idx="${idx}"][data-sal-field="ot_hourly_rate"]`);
      if (dEl) dEl.value = fmtMoneyInput(row.daily_rate);
      if (otEl) otEl.value = fmtMoneyInput(row.ot_hourly_rate);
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
    const selectedMonth = getSelectedHrSalaryMonth();
    const res = await fetch(`/api/hr/salaries?month=${encodeURIComponent(selectedMonth)}&no-cache=1`, { headers: getHrSalaryAuthHeaders() });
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
      salary_month: String(r.salary_month || selectedMonth),
      effective_month: String(r.effective_month || selectedMonth),
      salary_source: String(r.salary_source || 'base'),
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
    const selectedMonth = getSelectedHrSalaryMonth();
    if (typeof showLoading === 'function') showLoading(`Đang lưu lương tháng ${selectedMonth} cho ${row.full_name}...`);
    const res = await fetch('/api/hr/salaries', {
      method: 'POST',
      headers: getHrSalaryAuthHeaders(),
      body: JSON.stringify({
        salary_month: selectedMonth,
        change_source: 'MANUAL',
        emp_code: row.emp_code,
        full_name: row.full_name,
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
    const selectedMonth = getSelectedHrSalaryMonth();
    if (typeof showLoading === 'function') showLoading(`Đang lưu ${targetRows.length} dòng bảng lương tháng ${selectedMonth}...`);
    const res = await fetch('/api/hr/salaries', {
      method: 'POST',
      headers: getHrSalaryAuthHeaders(),
      body: JSON.stringify({
        salary_month: selectedMonth,
        change_source: 'MANUAL',
        salaries: targetRows.map(r => ({
          emp_code: r.emp_code,
          full_name: r.full_name,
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
      detBody.innerHTML = '<tr><td colspan="13" class="p-6 text-center text-xs text-gray-400">Chưa có dữ liệu chi tiết theo nhân sự.</td></tr>';
    } else {
      detBody.innerHTML = data.details.map((r, idx) => {
        const missingRate = (r.work_days > 0 || r.ot_hours > 0) && r.daily_rate <= 0;
        const unitDayTotal = (Number(r.daily_rate) || 0) + (Number(r.allowance_daily) || 0);
        const otCostVal = Number(r.ot_cost) || Math.round((Number(r.ot_hours) || 0) * (Number(r.ot_hourly_rate) || 0));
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
            <td class="p-2.5 text-right font-mono text-xs font-semibold text-amber-700 dark:text-amber-400 price-col">${fmtMoney(otCostVal)} ₫</td>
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
  if (detBody) detBody.innerHTML = '<tr><td colspan="13" class="p-6 text-center text-xs text-gray-400">Đang tải chi tiết chấm công...</td></tr>';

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
    if (detBody) detBody.innerHTML = '<tr><td colspan="13" class="p-6 text-center text-xs text-gray-400">—</td></tr>';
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
    const h2 = ['STT', 'Ngày', 'Site', 'Ca', 'Mã NV', 'Họ tên', 'Chức danh', 'Ngày công', 'Giờ OT', 'Đơn giá ngày + PC (đ)', 'Đơn giá OT (đ)', 'Thành tiền OT (đ)', 'Thành tiền (đ)'];
    const r2 = ws2.addRow(h2);
    r2.height = 24;
    r2.eachCell((cell: any) => {
      cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });
    gHrLaborCostData.details.forEach((d, idx) => {
      const otCostVal = Number(d.ot_cost) || Math.round((Number(d.ot_hours) || 0) * (Number(d.ot_hourly_rate) || 0));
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
        otCostVal,
        d.total_cost
      ]);
      r.eachCell((c: any, col: number) => {
        c.font = { name: 'Aptos', size: 11 };
        if (col >= 10) c.numFmt = '#,##0';
      });
    });
    ws2.columns = [
      { width: 7 }, { width: 14 }, { width: 10 }, { width: 14 }, { width: 13 }, { width: 24 },
      { width: 24 }, { width: 12 }, { width: 10 }, { width: 22 }, { width: 16 }, { width: 18 }, { width: 18 }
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

/**
 * Tải danh sách nhân sự kèm cột Lương tháng (theo Tháng áp dụng) để điền & Import lại
 */
export async function downloadHrSalaryTemplateExcel(): Promise<void> {
  if (!canViewHrSalary()) {
    if (typeof showToast === 'function') showToast('Bạn không có quyền tải bảng lương nhân sự!', 'error');
    return;
  }
  if (!gHrSalaryRows.length) {
    await loadHrSalaries();
  }
  const sourceList = gHrSalaryFiltered.length > 0 ? gHrSalaryFiltered : gHrSalaryRows;
  if (!sourceList.length) {
    if (typeof showToast === 'function') showToast('Chưa có danh sách nhân sự để tải xuống!', 'warning');
    return;
  }

  const selectedMonth = getSelectedHrSalaryMonth(); // YYYY-MM
  const [yr, mo] = selectedMonth.split('-');
  const fileName = `A.Kitchen_BangLuong_Thang_${mo}_${yr}.xlsx`;
  const headers = [
    'STT', 'MÃ NV', 'HỌ VÀ TÊN', 'CHỨC DANH', 'NƠI LÀM VIỆC',
    'THÁNG ÁP DỤNG', 'LƯƠNG THÁNG (VNĐ)', 'CÔNG CHUẨN',
    'ĐƠN GIÁ NGÀY (Tự tính)', 'PHỤ CẤP/NGÀY (VNĐ)', 'ĐƠN GIÁ OT/GIỜ (Tự tính)', 'GHI CHÚ'
  ];

  if (typeof ExcelJS !== 'undefined') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Bang_Luong_Thang', {
      views: [{ state: 'frozen', xSplit: 0, ySplit: 2 }]
    });

    const titleRow = ws.addRow([`BẢNG LƯƠNG NHÂN SỰ A.KITCHEN — THÁNG ${mo}/${yr} (Chỉ cần nhập cột LƯƠNG THÁNG, các cột đơn giá tự tính)`]);
    ws.mergeCells('A1:L1');
    titleRow.height = 24;
    titleRow.getCell(1).font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1F4E79' } };
    titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

    const hRow = ws.addRow(headers);
    hRow.height = 24;
    hRow.eachCell((cell: any) => {
      cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    sourceList.forEach((emp, idx) => {
      const rowNum = 3 + idx;
      const baseSal = Number(emp.base_monthly_salary) || 0;
      const stdDays = Number(emp.standard_work_days) || 26;
      const calcDaily = baseSal > 0 ? Math.round(baseSal / stdDays) : (Number(emp.daily_rate) || 0);
      const calcOt = calcDaily > 0 ? Math.round((calcDaily / 8) * 1.5) : (Number(emp.ot_hourly_rate) || 0);

      const r = ws.addRow([
        idx + 1,
        emp.emp_code,
        emp.full_name,
        emp.job_title || '',
        emp.work_location || '',
        selectedMonth,
        baseSal,
        stdDays,
        { formula: `IF(H${rowNum}>0,ROUND(G${rowNum}/H${rowNum},0),0)`, result: calcDaily },
        Number(emp.allowance_daily) || 0,
        { formula: `IF(I${rowNum}>0,ROUND((I${rowNum}/8)*1.5,0),0)`, result: calcOt },
        emp.salary_notes || ''
      ]);
      r.height = 21;
      r.eachCell({ includeEmpty: true }, (cell: any, col: number) => {
        if (col > headers.length) return;
        cell.font = { name: 'Aptos', size: 11 };
        if ([1, 2, 6, 8].includes(col)) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if ([7, 9, 10, 11].includes(col)) {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
          cell.numFmt = '#,##0';
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        }
        if (col === 7) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } };
          cell.font = { name: 'Aptos', size: 11, bold: true };
        }
        if (col === 9 || col === 11) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        }
      });
    });

    ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: sourceList.length + 2, column: headers.length } };
    ws.columns = [
      { width: 6 }, { width: 14 }, { width: 24 }, { width: 24 }, { width: 26 },
      { width: 14 }, { width: 18 }, { width: 12 }, { width: 18 }, { width: 16 }, { width: 18 }, { width: 24 }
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
    if (typeof showToast === 'function') {
      showToast(`Đã tải danh sách bảng lương (${sourceList.length} NV · Tháng ${mo}/${yr}): ${fileName}`, 'success');
    }
    return;
  }
}

function normalizeSalaryMonthCell(raw: any, fallbackMonth: string): string {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  const mSlash = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (mSlash) return `${mSlash[2]}-${mSlash[1].padStart(2, '0')}`;
  if (raw instanceof Date && !isNaN(raw.getTime())) return raw.toISOString().slice(0, 7);
  return fallbackMonth;
}

/**
 * Import file Excel bảng lương theo tháng & tự động ghi lịch sử điều chỉnh lương
 */
export async function importHrSalaryExcel(input: HTMLInputElement): Promise<void> {
  if (!canViewHrSalary()) {
    if (typeof showToast === 'function') showToast('Bạn không có quyền import bảng lương!', 'error');
    if (input) input.value = '';
    return;
  }
  const file = input?.files?.[0];
  if (!file || typeof XLSX === 'undefined') return;

  const selectedMonth = getSelectedHrSalaryMonth();
  try {
    if (typeof showLoading === 'function') showLoading('Đang đọc & import bảng lương từ Excel...');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rawRows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });

    const headerIdx = rawRows.findIndex(r =>
      r.some(c => {
        const up = String(c || '').toUpperCase();
        return up.includes('MÃ NV') || up.includes('MÃ NHÂN VIÊN');
      })
    );
    if (headerIdx < 0) {
      throw new Error('Không tìm thấy dòng tiêu đề "MÃ NV" trong file Excel. Vui lòng dùng nút "Tải DS mẫu lương" để lấy đúng biểu mẫu.');
    }

    const headerCells = rawRows[headerIdx].map(c => String(c || '').toUpperCase().trim());
    const findCol = (preds: string[], fallback: number) => {
      const idx = headerCells.findIndex(h => preds.some(p => h.includes(p)));
      return idx >= 0 ? idx : fallback;
    };

    const colEmpCode = findCol(['MÃ NV', 'MÃ NHÂN VIÊN'], 1);
    const colFullName = findCol(['HỌ VÀ TÊN', 'HỌ TÊN'], 2);
    const colMonth = findCol(['THÁNG ÁP DỤNG', 'THÁNG'], 5);
    const colBaseSal = findCol(['LƯƠNG THÁNG', 'LƯƠNG CƠ BẢN'], 6);
    const colStdDays = findCol(['CÔNG CHUẨN'], 7);
    const colDaily = findCol(['ĐƠN GIÁ NGÀY'], 8);
    const colAllow = findCol(['PHỤ CẤP'], 9);
    const colOt = findCol(['ĐƠN GIÁ OT', 'OT/GIỜ'], 10);
    const colNote = findCol(['GHI CHÚ'], 11);

    const parseMoney = (v: any): number => {
      if (v === null || v === undefined || v === '') return 0;
      if (typeof v === 'number') return Number.isFinite(v) ? Math.max(0, v) : 0;
      const cleaned = String(v).replace(/[^\d.-]/g, '');
      const n = Number(cleaned);
      return Number.isFinite(n) ? Math.max(0, n) : 0;
    };

    const salaries: any[] = [];
    for (let i = headerIdx + 1; i < rawRows.length; i++) {
      const r = rawRows[i];
      if (!r) continue;
      const empCode = String(r[colEmpCode] || '').trim();
      if (!empCode) continue;
      const baseSal = parseMoney(r[colBaseSal]);
      const stdDays = parseMoney(r[colStdDays]) || 26;
      const dailyRate = parseMoney(r[colDaily]);
      const allowance = parseMoney(r[colAllow]);
      const otRate = parseMoney(r[colOt]);
      if (baseSal <= 0 && dailyRate <= 0 && allowance <= 0 && otRate <= 0) continue;

      salaries.push({
        emp_code: empCode,
        full_name: String(r[colFullName] || '').trim(),
        salary_month: normalizeSalaryMonthCell(r[colMonth], selectedMonth),
        base_monthly_salary: baseSal,
        standard_work_days: stdDays,
        daily_rate: dailyRate,
        allowance_daily: allowance,
        ot_hourly_rate: otRate,
        notes: String(r[colNote] || '').trim()
      });
    }

    if (!salaries.length) {
      throw new Error('Không tìm thấy dòng lương hợp lệ nào (cột Lương tháng phải > 0).');
    }

    const res = await fetch('/api/hr/salaries', {
      method: 'POST',
      headers: getHrSalaryAuthHeaders(),
      body: JSON.stringify({
        salary_month: selectedMonth,
        change_source: 'EXCEL_IMPORT',
        salaries
      })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Lỗi import bảng lương');
    }

    await loadHrSalaries();
    if (typeof showToast === 'function') {
      showToast(`Đã import bảng lương tháng ${selectedMonth} cho ${json.saved || salaries.length} nhân sự (ghi ${json.historyLogged || 0} bản ghi lịch sử)!`, 'success');
    }
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi import bảng lương: ' + (err?.message || 'Không xác định'), 'error');
  } finally {
    if (input) input.value = '';
    if (typeof hideLoading === 'function') hideLoading();
  }
}

/**
 * Mở popup Lịch sử thay đổi bảng lương (toàn hệ thống hoặc riêng 1 nhân sự)
 */
export async function openHrSalaryHistoryModal(empCode?: string, empName?: string): Promise<void> {
  if (!canViewHrSalary()) {
    if (typeof showToast === 'function') showToast('Bạn không có quyền xem lịch sử bảng lương!', 'error');
    return;
  }

  const openModalFn = window.openGeneralModal;
  if (typeof openModalFn !== 'function') return;

  const title = empCode
    ? `Lịch Sử Điều Chỉnh Lương · ${empName || empCode} (${empCode})`
    : 'Lịch Sử Điều Chỉnh Bảng Lương Theo Tháng';

  openModalFn(title, '<div class="p-8 text-center text-xs text-gray-400">Đang tải lịch sử thay đổi bảng lương...</div>');

  try {
    const qs = new URLSearchParams();
    if (empCode) qs.set('emp_code', empCode);
    qs.set('_t', String(Date.now()));
    const res = await fetch(`/api/hr/salaries/history?${qs.toString()}`, {
      headers: getHrSalaryAuthHeaders(),
      cache: 'no-store'
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Không tải được lịch sử bảng lương');
    }
    const rows: any[] = Array.isArray(json.data) ? json.data : [];

    if (!rows.length) {
      openModalFn(title, '<div class="p-8 text-center text-xs text-gray-400">Chưa có lịch sử điều chỉnh lương nào được ghi nhận.</div>');
      return;
    }

    const bodyHtml = `
      <div class="space-y-3">
        <div class="text-xs text-gray-500 dark:text-gray-400">
          Hiển thị <b>${rows.length}</b> lần thay đổi mức lương gần nhất (bao gồm cập nhật trực tiếp và Import Excel).
        </div>
        <div class="overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-xl max-h-[60vh]">
          <table class="w-full text-left border-collapse text-xs">
            <thead class="bg-gray-50 dark:bg-gray-800/80 text-[11px] text-gray-500 uppercase sticky top-0">
              <tr>
                <th class="p-2.5 whitespace-nowrap">Thời gian</th>
                <th class="p-2.5 whitespace-nowrap">Tháng áp dụng</th>
                <th class="p-2.5">Nhân sự</th>
                <th class="p-2.5 text-right whitespace-nowrap">Lương tháng (Cũ → Mới)</th>
                <th class="p-2.5 text-right whitespace-nowrap">Đơn giá ngày</th>
                <th class="p-2.5 text-center">Nguồn</th>
                <th class="p-2.5">Người cập nhật</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              ${rows.map(r => {
                const oldB = Number(r.old_base_salary) || 0;
                const newB = Number(r.new_base_salary) || 0;
                const delta = newB - oldB;
                const deltaHtml = delta === 0
                  ? ''
                  : delta > 0
                    ? `<span class="ml-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">(+${fmtMoney(delta)})</span>`
                    : `<span class="ml-1 text-[10px] font-bold text-rose-600 dark:text-rose-400">(${fmtMoney(delta)})</span>`;
                const dt = String(r.changed_at || '').replace('T', ' ').slice(0, 16);
                const moLabel = /^\d{4}-\d{2}$/.test(String(r.salary_month || ''))
                  ? `${String(r.salary_month).slice(5, 7)}/${String(r.salary_month).slice(0, 4)}`
                  : String(r.salary_month || '—');
                const isExcel = String(r.change_source || '').toUpperCase() === 'EXCEL_IMPORT';
                return `
                  <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
                    <td class="p-2.5 font-mono text-[11px] text-gray-500 whitespace-nowrap">${escapeHtml(dt)}</td>
                    <td class="p-2.5 font-mono font-bold text-brand-600 dark:text-brand-400 whitespace-nowrap">T${escapeHtml(moLabel)}</td>
                    <td class="p-2.5">
                      <div class="font-semibold text-gray-900 dark:text-white">${escapeHtml(r.emp_full_name || r.emp_code)}</div>
                      <div class="text-[10px] font-mono text-gray-400">${escapeHtml(r.emp_code)}${r.work_location ? ` · ${escapeHtml(r.work_location)}` : ''}</div>
                    </td>
                    <td class="p-2.5 text-right font-mono whitespace-nowrap">
                      <span class="text-gray-400">${fmtMoney(oldB)}</span>
                      <span class="mx-1 text-gray-400">→</span>
                      <b class="text-gray-900 dark:text-white">${fmtMoney(newB)}</b>${deltaHtml}
                    </td>
                    <td class="p-2.5 text-right font-mono text-gray-700 dark:text-gray-300 whitespace-nowrap">${fmtMoney(Number(r.new_daily_rate) || 0)}</td>
                    <td class="p-2.5 text-center whitespace-nowrap">
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        isExcel
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      }">${isExcel ? 'Import Excel' : 'Nhập tay'}</span>
                    </td>
                    <td class="p-2.5 text-[11px] text-gray-600 dark:text-gray-300">${escapeHtml(r.changed_by || '—')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    openModalFn(title, bodyHtml);
  } catch (err: any) {
    openModalFn(title, `<div class="p-6 text-center text-xs text-rose-500">Lỗi tải lịch sử: ${escapeHtml(err?.message || 'Không xác định')}</div>`);
  }
}
