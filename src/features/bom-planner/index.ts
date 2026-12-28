/**
 * A.Kitchen BOM Planner Module
 * 4 Minimalist Sub-tabs:
 *  1) order : Đặt hàng theo BOM (Nhập số phần từng ngày/món → Xuất file đặt hàng theo chuyến)
 *  2) daily : KHSX & Xuất kho ngày (Sáng / Trưa / Tối → Lượng hàng cần lấy trong kho)
 *  3) bom   : Cấu hình BOM & Import tuần mới (Template sẵn cho Chuyên viên dinh dưỡng)
 *  4) rules : Cấu hình Rule giao hàng (Tùy biến cao: 1-7 chuyến/tuần, chọn ngày & nhóm NVL)
 */

import {
  DAYS_OF_WEEK,
  SHIFTS_OF_DAY,
  type BomWeekData,
  type DeliveryRuleProfile,
  type DeliveryTrip,
  type AggregatedOrderRow,
  type TripOrderExport,
  type DailyPickRow,
  getIaChiaSampleWeek,
  downloadBomImportTemplate,
  parseBomExcelMultiWeek,
  exportBomPurchaseOrderExcel,
  exportDailyWarehousePickExcel
} from './excel';

declare const showToast: (msg: string, type?: string) => void;
declare const lucide: any;

interface SavedPlanRecord {
  site_code: string;
  week_code: string;
  start_date: string;
  buffer_pct: number;
  rule_id: string;
  portions: Record<string, number>; // key: "day|shift" or "day|shift|dishName"
}

let gBomSiteCode = '';
let gBomWeeks: BomWeekData[] = [];
let gBomPlans: SavedPlanRecord[] = [];
let gBomRules: DeliveryRuleProfile[] = [];
let gActiveWeekCode = '';
let gActiveRuleId = '';
let gActiveSubTab: 'order' | 'daily' | 'menu' | 'history' = 'order';
let gMenuShowIngredients = true;

interface BomOrderHistoryDishDetail {
  day: string;
  shift: string;
  category: string;
  dishName: string;
  portions: number;
}

interface BomOrderHistoryRecord {
  id: number;
  order_code: string;
  site_code: string;
  week_code: string;
  week_label: string;
  start_date: string;
  buffer_pct: number;
  rule_name: string;
  total_portions: number;
  total_items: number;
  total_amount: number;
  dish_details: BomOrderHistoryDishDetail[];
  items: AggregatedOrderRow[];
  trips: TripOrderExport[];
  created_by: string;
  created_at: string;
}

let gBomOrderHistoryCache: BomOrderHistoryRecord[] = [];
let gViewingBomHistoryRecord: BomOrderHistoryRecord | null = null;
let gLastSavedHistoryHash = '';

const SPINNER_SVG = `<svg class="w-3.5 h-3.5 animate-spin shrink-0" viewBox="0 0 24 24" fill="none"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3.5"></circle><path class="opacity-85" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"></path></svg>`;

async function withButtonLoading<T>(btnId: string, loadingText: string, fn: () => Promise<T>): Promise<T | undefined> {
  const el = document.getElementById(btnId) as (HTMLButtonElement | HTMLLabelElement | null);
  if (!el) return await fn();
  if ((el as any)._isBusy) return undefined;
  (el as any)._isBusy = true;
  const origHtml = el.innerHTML;
  const isBtn = el instanceof HTMLButtonElement;
  if (isBtn) el.disabled = true;
  el.classList.add('opacity-75', 'pointer-events-none');
  if (el instanceof HTMLLabelElement) {
    const span = el.querySelector('span');
    if (span) span.innerHTML = `<span class="inline-flex items-center gap-1.5">${SPINNER_SVG}<span>${esc(loadingText)}</span></span>`;
  } else {
    el.innerHTML = `<span class="inline-flex items-center gap-1.5">${SPINNER_SVG}<span>${esc(loadingText)}</span></span>`;
  }
  try {
    return await fn();
  } finally {
    (el as any)._isBusy = false;
    if (isBtn) el.disabled = false;
    el.classList.remove('opacity-75', 'pointer-events-none');
    el.innerHTML = origHtml;
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: el });
  }
}

function buildCurrentBomHistorySnapshot(week: BomWeekData) {
  const rule = getActiveRule();
  const summaryRows = computeAggregatedRows(week, { bufferPct: gBufferPct });
  const tripExports = computeTripExports(week, rule);
  const totalAmount = summaryRows.reduce((s, r) => s + r.amount, 0);
  const dishDetails: BomOrderHistoryDishDetail[] = [];
  const shiftMealTotals = new Map<string, number>();
  for (const m of week.menu) {
    const p = getPortionForEntry(m.day, m.shift, m.dishName);
    if (p <= 0) continue;
    dishDetails.push({
      day: m.day,
      shift: m.shift,
      category: m.category || 'Món',
      dishName: m.dishName,
      portions: p
    });
    const sk = `${m.day}|${m.shift}`;
    shiftMealTotals.set(sk, Math.max(shiftMealTotals.get(sk) || 0, p));
  }
  const totalPortions = Array.from(shiftMealTotals.values()).reduce((a, b) => a + b, 0);
  const hash = JSON.stringify({ site: gBomSiteCode, week: week.week_code, start: gStartDate, buf: gBufferPct, dishDetails });
  return { rule, summaryRows, tripExports, totalAmount, dishDetails, totalPortions, hash };
}
let gActiveOrderTripFilter = 'ALL'; // 'ALL' or trip.id
let gActiveOrderGroupFilter = '';
let gOrderExpandPerDish = false;
let gPortions: Record<string, number> = {}; // "Thứ 2|Trưa" -> 987, or "Thứ 2|Trưa|Món X" -> 100
let gBufferPct = 0;
let gStartDate = '';

// Daily picking state
let gDailySelectedDay = 'Thứ 2';
let gDailyShiftFilter: 'ALL' | 'Sáng' | 'Trưa' | 'Tối' = 'ALL';
let gDailyOverridePortions: Record<string, number> = {}; // "Sáng|dishName" or "Sáng"

// Rule editor draft state
let gEditingRuleId: string | null = null;
let gEditingRuleName = '';
let gEditingRuleDefault = true;
let gEditingTrips: DeliveryTrip[] = [];

// Bulk delete & confirm modal state
const gSelectedBomWeekCodes = new Set<string>();
let gPendingBomDeleteAction:
  | null
  | { type: 'weeks'; codes: string[]; labels: string[] }
  | { type: 'rule'; id: string; label: string }
  | { type: 'history'; id: number; label: string }
  | { type: 'group'; id: number; label: string } = null;
let gQuickFillTargetShift = '';
let gRenamingBomWeekCode = '';

// Master Data Nhóm danh mục NVL state
interface BomItemGroupMaster {
  id: number;
  site_code: string;
  group_name: string;
  source_type: 'BTT' | 'MUA_NGOAI' | 'SITE_TU_MUA' | 'KHO_TONG' | 'KHAC' | string;
  color_tag: string;
  sort_order: number;
  is_active: boolean;
  notes: string;
  updated_by?: string;
  updated_at?: string;
}
let gBomItemGroups: BomItemGroupMaster[] = [];
let gMasterGroupSourceFilter: string = 'ALL';
let gEditingMasterGroupId: number | null = null;
let gEditingMasterGroupColor: string = 'indigo';
let gSelectedMasterGroupName: string = '';
const gSelectedGroupItemKeys = new Set<string>();
const gExpandedTripGroupPicker = new Set<number>();

const MASTER_GROUP_SOURCES: Record<string, { label: string; short: string; cls: string }> = {
  BTT: { label: '🏭 Bếp Trung Tâm (BTT)', short: 'BTT', cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' },
  MUA_NGOAI: { label: '🛒 Mua ngoài NCC', short: 'Mua ngoài', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  SITE_TU_MUA: { label: '🥬 Site tự mua', short: 'Site tự mua', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' },
  KHO_TONG: { label: '📦 Kho tổng / Đồ khô', short: 'Kho tổng', cls: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700' },
  KHAC: { label: '🏷️ Khác', short: 'Khác', cls: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 border-gray-200 dark:border-gray-700' }
};

const MASTER_GROUP_COLORS: Record<string, { dot: string; label: string }> = {
  indigo: { dot: 'bg-indigo-500', label: 'Chàm' },
  emerald: { dot: 'bg-emerald-500', label: 'Xanh lá' },
  amber: { dot: 'bg-amber-500', label: 'Vàng cam' },
  blue: { dot: 'bg-blue-500', label: 'Xanh dương' },
  violet: { dot: 'bg-violet-500', label: 'Tím' },
  rose: { dot: 'bg-rose-500', label: 'Đỏ hồng' },
  teal: { dot: 'bg-teal-500', label: 'Xanh ngọc' },
  orange: { dot: 'bg-orange-500', label: 'Cam' },
  sky: { dot: 'bg-sky-500', label: 'Xanh trời' },
  cyan: { dot: 'bg-cyan-500', label: 'Xanh lơ' },
  yellow: { dot: 'bg-yellow-500', label: 'Vàng' },
  slate: { dot: 'bg-slate-500', label: 'Xám đậm' }
};

const TRIP_ACCENTS = [
  { border: 'border-emerald-300 dark:border-emerald-800', bg: 'bg-emerald-50/40 dark:bg-emerald-950/20', badge: 'bg-emerald-600 text-white', pill: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300' },
  { border: 'border-blue-300 dark:border-blue-800', bg: 'bg-blue-50/40 dark:bg-blue-950/20', badge: 'bg-blue-600 text-white', pill: 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300' },
  { border: 'border-violet-300 dark:border-violet-800', bg: 'bg-violet-50/40 dark:bg-violet-950/20', badge: 'bg-violet-600 text-white', pill: 'bg-violet-100 text-violet-800 dark:bg-violet-950/80 dark:text-violet-300' },
  { border: 'border-amber-300 dark:border-amber-800', bg: 'bg-amber-50/40 dark:bg-amber-950/20', badge: 'bg-amber-600 text-white', pill: 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300' },
  { border: 'border-rose-300 dark:border-rose-800', bg: 'bg-rose-50/40 dark:bg-rose-950/20', badge: 'bg-rose-600 text-white', pill: 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300' }
];

function esc(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n: number, dec = 2): string {
  if (!Number.isFinite(n) || Math.abs(n) < 0.0001) return '0';
  return n.toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: dec });
}

function fmtMoney(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('vi-VN');
}

let gSysBomSelectedSite = '';

function getLockedUserSite(): string {
  try {
    const w = window as any;
    const user = typeof w.getCurrentAppUser === 'function' ? w.getCurrentAppUser() : w.currentUser;
    if (!user) return '';
    const isMaster = typeof w.isMasterAccount === 'function' ? w.isMasterAccount(user) : false;
    const role = String(user.role_code || user.role || '').toUpperCase();
    const canAll = Boolean(
      isMaster ||
      role === 'ADMIN' ||
      user.permissions?.['all_sites']?.canView ||
      user.permissions?.['switch_site']?.canView ||
      user.permissions?.['chuyen_site']?.canView
    );
    if (canAll) return '';
    const assigned = String(user.assigned_site || '').trim();
    const m = assigned.match(/^([A-Z]\d{3}|[A-Z0-9_-]+)/i);
    const code = (m ? m[1] : assigned).toUpperCase();
    return code && code !== 'ALL' ? code : '';
  } catch {
    return '';
  }
}

function populateSysBomSiteSelector(activeSiteCode: string): void {
  const sel = document.getElementById('sysBomSiteSelect') as HTMLSelectElement | null;
  if (!sel) return;
  const globalSel = document.getElementById('globalBranchSelect') as HTMLSelectElement | null;
  const opts: Array<{ code: string; label: string }> = [];
  const w = window as any;
  if (w.App && Array.isArray(w.App.siteObjs) && w.App.siteObjs.length > 0) {
    w.App.siteObjs.forEach((s: any) => {
      const c = String(s.code || '').toUpperCase().trim();
      if (c && c !== 'ALL' && !opts.some(x => x.code === c)) {
        opts.push({ code: c, label: s.ten || s.name || c });
      }
    });
  } else if (globalSel) {
    Array.from(globalSel.options).forEach(o => {
      const m = String(o.value || '').match(/^([A-Z]\d{3}|[A-Z0-9_-]+)/i);
      const c = (m ? m[1] : String(o.value || '')).toUpperCase();
      if (c && c !== 'ALL' && !opts.some(x => x.code === c)) {
        opts.push({ code: c, label: o.textContent?.trim() || c });
      }
    });
  }
  for (const s of [
    { code: 'K101', label: 'K101 - MN A.Kitchen - IaChia' },
    { code: 'K102', label: 'K102 - MN A.Kitchen - IaDom' },
    { code: 'K103', label: 'K103 - MN A.Kitchen - IaO' },
    { code: 'K104', label: 'K104 - MN A.Kitchen - IaPnôn' }
  ]) {
    if (!opts.some(x => x.code === s.code)) {
      opts.push(s);
    }
  }
  if (activeSiteCode && !opts.some(x => x.code === activeSiteCode)) {
    opts.unshift({ code: activeSiteCode, label: activeSiteCode });
  }
  sel.innerHTML = opts.map(o => `<option value="${esc(o.code)}" ${o.code === activeSiteCode ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
}

function getSelectedSiteCode(): string {
  const locked = getLockedUserSite();
  if (locked) return locked;

  // Khi đang thao tác trong Cấu hình hệ thống -> BOM & Rule giao hàng, ưu tiên Site được chọn tại dropdown đó
  const sysBomBox = document.getElementById('sysConfigBomContainer');
  if (sysBomBox && !sysBomBox.classList.contains('hidden') && gSysBomSelectedSite) {
    return gSysBomSelectedSite;
  }

  const sel = document.getElementById('globalBranchSelect') as HTMLSelectElement | null;
  const raw = sel?.value || (window as any).App?.currentBranch || (window as any).gCurrentSite || '';
  const match = String(raw).match(/^([A-Z]\d{3}|[A-Z0-9_-]+)/i);
  const code = (match ? match[1] : String(raw)).toUpperCase().trim();
  if (!code || code === 'ALL') return gSysBomSelectedSite || 'K101';
  return code;
}

export function onSysBomSiteChange(siteCode: string): void {
  gSysBomSelectedSite = String(siteCode || '').toUpperCase().trim();
  gEditingTrips = [];
  loadBomPlannerState(true);
}

function getActiveWeek(): BomWeekData | null {
  return gBomWeeks.find(w => w.week_code === gActiveWeekCode) || gBomWeeks[0] || null;
}

function getActiveRule(): DeliveryRuleProfile | null {
  return gBomRules.find(r => r.is_default) || gBomRules.find(r => r.id === gActiveRuleId) || gBomRules[0] || null;
}

function getAllIngredientGroups(): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (g: string) => {
    const clean = String(g || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(clean);
  };
  // Ưu tiên danh sách Master Data đang bật (giữ đúng thứ tự sort_order)
  gBomItemGroups.filter(g => g.is_active !== false).forEach(g => add(g.group_name));
  // Bổ sung thêm các nhóm có trong tuần BOM đang chọn (nếu chưa có trong Master Data)
  const week = getActiveWeek();
  if (week) {
    week.ingredients.forEach(i => { if (i.group) add(i.group); });
    week.dishes.forEach(d => d.items.forEach(it => { if (it.group) add(it.group); }));
  }
  return ordered;
}

function getPortionForEntry(day: string, shift: string, dishName: string): number {
  const dishKey = `${day}|${shift}|${dishName}`;
  if (gPortions[dishKey] !== undefined && gPortions[dishKey] !== null) {
    return Math.max(0, Number(gPortions[dishKey]) || 0);
  }
  const shiftKey = `${day}|${shift}`;
  return Math.max(0, Number(gPortions[shiftKey]) || 0);
}

function computeAggregatedRows(
  week: BomWeekData,
  opts: { filterDays?: string[]; filterShifts?: string[]; filterGroups?: string[]; bufferPct?: number }
): AggregatedOrderRow[] {
  const mult = 1 + (Math.max(0, Number(opts.bufferPct) || 0) / 100);
  const dishMap = new Map(week.dishes.map(d => [d.name.toLowerCase().trim(), d]));
  const map = new Map<string, AggregatedOrderRow>();

  for (const m of week.menu) {
    if (opts.filterDays && opts.filterDays.length && !opts.filterDays.includes(m.day)) continue;
    if (opts.filterShifts && opts.filterShifts.length && !opts.filterShifts.includes(m.shift)) continue;

    const portions = getPortionForEntry(m.day, m.shift, m.dishName);
    if (portions <= 0) continue;

    const dish = dishMap.get(m.dishName.toLowerCase().trim());
    if (!dish) continue;

    for (const it of dish.items) {
      if (opts.filterGroups && opts.filterGroups.length && !opts.filterGroups.includes(it.group)) continue;
      const qty = it.qtyPerPortion * portions * mult;
      if (qty <= 0) continue;

      const key = `${it.ingName.toLowerCase().trim()}|${it.unit.toLowerCase().trim()}`;
      if (!map.has(key)) {
        map.set(key, {
          ingCode: it.ingCode || '',
          ingName: it.ingName,
          group: it.group || 'Chưa phân nhóm',
          unit: it.unit || 'KG',
          byDay: {},
          totalQty: 0,
          price: Number(it.price) || 0,
          amount: 0,
          dishesUsed: []
        });
      }
      const row = map.get(key)!;
      row.byDay[m.day] = (row.byDay[m.day] || 0) + qty;
      row.totalQty += qty;
      row.amount = row.totalQty * row.price;
      if (!row.dishesUsed.includes(dish.name)) row.dishesUsed.push(dish.name);
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.group.localeCompare(b.group, 'vi') || a.ingName.localeCompare(b.ingName, 'vi')
  );
}

function computeTripExports(week: BomWeekData, rule: DeliveryRuleProfile | null): TripOrderExport[] {
  if (!rule || !rule.trips.length) return [];
  return rule.trips.map(trip => {
    const rows = computeAggregatedRows(week, {
      filterDays: trip.coverDays,
      filterShifts: trip.coverShifts && trip.coverShifts.length ? trip.coverShifts : [...SHIFTS_OF_DAY],
      filterGroups: trip.itemGroups && trip.itemGroups.length ? trip.itemGroups : undefined,
      bufferPct: gBufferPct
    });
    const totalAmount = rows.reduce((s, r) => s + r.amount, 0);
    return { trip, rows, totalAmount };
  });
}

// ============================================================================
// LOAD STATE FROM BACKEND
// ============================================================================
export async function loadBomPlannerState(force = false): Promise<void> {
  const siteCode = getSelectedSiteCode();
  if (!force && gBomSiteCode === siteCode && gBomRules.length > 0) {
    renderActiveSubTab();
    return;
  }
  gBomSiteCode = siteCode;

  const badge = document.getElementById('bomPlannerSiteBadge');
  if (badge) badge.textContent = `Site: ${siteCode}`;
  populateSysBomSiteSelector(siteCode);

  try {
    const resp = await fetch(`/api/bom-planner/state?site_code=${encodeURIComponent(siteCode)}`, { cache: 'no-store' });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Không tải được dữ liệu BOM');

    gBomWeeks = Array.isArray(json.data?.weeks) ? json.data.weeks : [];
    gBomPlans = Array.isArray(json.data?.plans) ? json.data.plans : [];
    gBomRules = Array.isArray(json.data?.rules) ? json.data.rules : [];
    gBomItemGroups = Array.isArray(json.data?.itemGroups) ? json.data.itemGroups : [];

    if (!gBomWeeks.some(w => w.week_code === gActiveWeekCode)) {
      gActiveWeekCode = gBomWeeks[0]?.week_code || '';
    }
    syncPlanForActiveWeek();
    renderAllSelectors();
    renderActiveSubTab();
    renderBomConfigSubTab();
    renderRulesSubTab();
    renderBomMasterGroupsSubTab();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi tải BOM Planner: ' + (err?.message || err), 'error');
  }
}

function syncPlanForActiveWeek(): void {
  const plan = gBomPlans.find(p => p.week_code === gActiveWeekCode);
  const week = getActiveWeek();
  if (plan) {
    gPortions = { ...(plan.portions || {}) };
    gBufferPct = Number(plan.buffer_pct) || 0;
    gStartDate = plan.start_date || week?.start_date || '';
    gActiveRuleId = plan.rule_id || gBomRules.find(r => r.is_default)?.id || gBomRules[0]?.id || '';
  } else {
    gPortions = {};
    gBufferPct = 0;
    gStartDate = week?.start_date || new Date().toISOString().slice(0, 10);
    gActiveRuleId = gBomRules.find(r => r.is_default)?.id || gBomRules[0]?.id || '';
  }
  gDailyOverridePortions = {};
}

function renderAllSelectors(): void {
  const weekSel = document.getElementById('bomOrderWeekSelect') as HTMLSelectElement | null;
  const dailyWeekSel = document.getElementById('bomDailyWeekSelect') as HTMLSelectElement | null;
  const menuWeekSel = document.getElementById('bomMenuWeekSelect') as HTMLSelectElement | null;
  const optsHtml = gBomWeeks.length
    ? gBomWeeks.map(w => `<option value="${esc(w.week_code)}" ${w.week_code === gActiveWeekCode ? 'selected' : ''}>${esc(w.week_label || w.week_code)} (${w.dishes.length} món)</option>`).join('')
    : `<option value="">— Chưa có tuần BOM (vào Cấu hình hệ thống → BOM để import) —</option>`;
  if (weekSel) weekSel.innerHTML = optsHtml;
  if (dailyWeekSel) dailyWeekSel.innerHTML = optsHtml;
  if (menuWeekSel) menuWeekSel.innerHTML = optsHtml;

  const activeRule = getActiveRule();
  const ruleLbl = document.getElementById('bomOrderActiveRuleLabel');
  if (ruleLbl) {
    ruleLbl.textContent = activeRule ? activeRule.rule_name : 'Chưa cấu hình Rule';
  }

  const bufEl = document.getElementById('bomOrderBufferInput') as HTMLInputElement | null;
  if (bufEl) bufEl.value = String(gBufferPct);
  const dateEl = document.getElementById('bomOrderStartDate') as HTMLInputElement | null;
  if (dateEl) dateEl.value = gStartDate;
}

// ============================================================================
// SUB-TAB SWITCHING (BOM PLANNER: 4 TAB TỐI GIẢN)
// ============================================================================
export function switchBomPlannerSubTab(tab: 'order' | 'daily' | 'menu' | 'history'): void {
  gActiveSubTab = tab;
  document.getElementById('bomSubViewOrder')?.classList.toggle('hidden', tab !== 'order');
  document.getElementById('bomSubViewDaily')?.classList.toggle('hidden', tab !== 'daily');
  document.getElementById('bomSubViewMenu')?.classList.toggle('hidden', tab !== 'menu');
  document.getElementById('bomSubViewHistory')?.classList.toggle('hidden', tab !== 'history');

  const activeCls = 'pb-2.5 pt-1 border-b-2 border-brand-500 text-brand-600 dark:text-brand-400 font-bold text-xs flex items-center gap-2 shrink-0 transition-all';
  const inactiveCls = 'pb-2.5 pt-1 border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 font-medium text-xs flex items-center gap-2 shrink-0 transition-all';

  const bOrder = document.getElementById('btnBomSubOrder');
  const bDaily = document.getElementById('btnBomSubDaily');
  const bMenu = document.getElementById('btnBomSubMenu');
  const bHist = document.getElementById('btnBomSubHistory');
  if (bOrder) bOrder.className = tab === 'order' ? activeCls : inactiveCls;
  if (bDaily) bDaily.className = tab === 'daily' ? activeCls : inactiveCls;
  if (bMenu) bMenu.className = tab === 'menu' ? activeCls : inactiveCls;
  if (bHist) bHist.className = tab === 'history' ? activeCls : inactiveCls;

  renderActiveSubTab();
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('bom-planner');
    if (root) lucide.createIcons({ root });
  }
}

export function switchSysBomInnerPanel(panel: 'bom' | 'rules' | 'groups'): void {
  document.getElementById('bomSubViewConfig')?.classList.toggle('hidden', panel !== 'bom');
  document.getElementById('bomSubViewRules')?.classList.toggle('hidden', panel !== 'rules');
  document.getElementById('bomSubViewGroups')?.classList.toggle('hidden', panel !== 'groups');
  const btnBom = document.getElementById('btnSysBomInnerBom');
  const btnRules = document.getElementById('btnSysBomInnerRules');
  const btnGroups = document.getElementById('btnSysBomInnerGroups');
  const onCls = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-brand-500 text-white shadow-xs transition-all';
  const offCls = 'px-3.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-all';
  if (btnBom) btnBom.className = panel === 'bom' ? onCls : offCls;
  if (btnRules) btnRules.className = panel === 'rules' ? onCls : offCls;
  if (btnGroups) btnGroups.className = panel === 'groups' ? onCls : offCls;
  if (panel === 'bom') renderBomConfigSubTab();
  else if (panel === 'rules') renderRulesSubTab();
  else renderBomMasterGroupsSubTab();
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('sysConfigBomContainer');
    if (root) lucide.createIcons({ root });
  }
}

export function openSysConfigBomSetup(panel: 'bom' | 'rules' | 'groups' = 'bom'): void {
  const w = window as any;
  if (typeof w.switchTab === 'function') w.switchTab('sys-config');
  setTimeout(() => {
    if (typeof w.switchSysConfigSubView === 'function') w.switchSysConfigSubView('bom');
    switchSysBomInnerPanel(panel);
  }, 50);
}

function renderActiveSubTab(): void {
  if (gActiveSubTab === 'order') renderOrderSubTab();
  else if (gActiveSubTab === 'daily') renderDailySubTab();
  else if (gActiveSubTab === 'menu') renderMenuSubTab();
  else loadBomOrderHistory();
}

// ============================================================================
// SUB-TAB 4: LỊCH SỬ ĐƠN HÀNG ĐÃ ĐẶT THEO BOM + CHI TIẾT TỪNG MÓN TỪNG NGÀY
// ============================================================================
function fmtHistoryTimeVn(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function renderBomOrderHistoryTable(rows: BomOrderHistoryRecord[]): void {
  const tbody = document.getElementById('bomHistoryTableBody');
  const mobileWrap = document.getElementById('bomHistoryMobileCards');
  if (!tbody && !mobileWrap) return;
  if (!rows.length) {
    const emptyMsg = `Chưa có đơn hàng BOM nào được lưu cho site ${esc(gBomSiteCode)}. Khi bấm <b>Xuất File Đặt Hàng (.xlsx)</b>, đơn sẽ tự động lưu tại đây.`;
    if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-gray-400 text-xs">${emptyMsg}</td></tr>`;
    if (mobileWrap) mobileWrap.innerHTML = `<div class="p-6 text-center text-gray-400 text-xs rounded-xl border border-gray-200 dark:border-gray-800">${emptyMsg}</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = rows.map(r => `
    <tr class="hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors">
      <td class="font-mono font-bold text-brand-600 dark:text-brand-400 whitespace-nowrap">${esc(r.order_code)}</td>
      <td class="whitespace-nowrap font-mono text-[11px] text-gray-500 dark:text-gray-400">${esc(fmtHistoryTimeVn(r.created_at))}</td>
      <td class="font-semibold text-gray-900 dark:text-white">${esc(r.week_label || r.week_code)}</td>
      <td class="text-center font-mono text-[11px] text-gray-600 dark:text-gray-300 whitespace-nowrap">${esc(r.start_date || '—')}</td>
      <td class="text-right font-mono font-bold text-gray-900 dark:text-white">${fmtMoney(r.total_portions)}</td>
      <td class="text-center font-mono text-[11px]">${r.total_items}</td>
      <td class="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">${fmtMoney(r.total_amount)} đ</td>
      <td class="text-[11px] text-gray-600 dark:text-gray-300 truncate max-w-[160px]" title="${esc(r.created_by)}">${esc(r.created_by || '—')}</td>
      <td class="text-right whitespace-nowrap">
        <div class="inline-flex items-center gap-1.5">
          <button type="button" onclick="openBomHistoryDetailModal(${Number(r.id)})" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 hover:bg-brand-100 cursor-pointer">Xem chi tiết</button>
          <button type="button" onclick="deleteBomOrderHistory(${Number(r.id)})" class="px-2 py-1 rounded-lg text-[11px] font-semibold border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer">Xóa</button>
        </div>
      </td>
    </tr>
  `).join('');
  }

  if (mobileWrap) {
    mobileWrap.innerHTML = rows.map(r => `
      <div class="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/40 p-3 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="font-mono font-bold text-xs text-brand-600 dark:text-brand-400 truncate">${esc(r.order_code)}</div>
            <div class="text-xs font-semibold text-gray-900 dark:text-white mt-0.5">${esc(r.week_label || r.week_code)}</div>
          </div>
          <span class="font-mono text-[10px] text-gray-500 dark:text-gray-400 shrink-0">${esc(fmtHistoryTimeVn(r.created_at))}</span>
        </div>
        <div class="grid grid-cols-3 gap-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 p-2 text-center">
          <div>
            <div class="text-[10px] text-gray-400 uppercase font-semibold">Tổng suất</div>
            <div class="font-mono font-bold text-xs text-gray-900 dark:text-white mt-0.5">${fmtMoney(r.total_portions)}</div>
          </div>
          <div>
            <div class="text-[10px] text-gray-400 uppercase font-semibold">Mã NVL</div>
            <div class="font-mono font-bold text-xs text-gray-900 dark:text-white mt-0.5">${r.total_items}</div>
          </div>
          <div>
            <div class="text-[10px] text-gray-400 uppercase font-semibold">Tổng tiền</div>
            <div class="font-mono font-bold text-xs text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">${fmtMoney(r.total_amount)} đ</div>
          </div>
        </div>
        <div class="flex items-center justify-between gap-2 pt-0.5">
          <div class="text-[11px] text-gray-500 dark:text-gray-400 truncate min-w-0">
            <span>T2: <b class="font-mono text-gray-700 dark:text-gray-300">${esc(r.start_date || '—')}</b></span>
            <span class="mx-1">·</span>
            <span>${esc(r.created_by || '—')}</span>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="openBomHistoryDetailModal(${Number(r.id)})" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 active:scale-95 transition-transform">Chi tiết</button>
            <button type="button" onclick="deleteBomOrderHistory(${Number(r.id)})" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-rose-200 dark:border-rose-800 text-rose-600 active:scale-95 transition-transform">Xóa</button>
          </div>
        </div>
      </div>
    `).join('');
  }
}

export function filterBomOrderHistory(): void {
  const q = ((document.getElementById('bomHistorySearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  if (!q) {
    renderBomOrderHistoryTable(gBomOrderHistoryCache);
    return;
  }
  const filtered = gBomOrderHistoryCache.filter(r =>
    String(r.order_code || '').toLowerCase().includes(q) ||
    String(r.week_label || '').toLowerCase().includes(q) ||
    String(r.created_by || '').toLowerCase().includes(q) ||
    String(r.start_date || '').toLowerCase().includes(q)
  );
  renderBomOrderHistoryTable(filtered);
}

export async function loadBomOrderHistory(): Promise<void> {
  await withButtonLoading('btnBomHistRefresh', 'Đang tải...', async () => {
    const siteCode = gBomSiteCode || getSelectedSiteCode();
    const tbody = document.getElementById('bomHistoryTableBody');
    const mobileWrap = document.getElementById('bomHistoryMobileCards');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-gray-400 text-xs">Đang tải lịch sử đặt hàng BOM...</td></tr>`;
    }
    if (mobileWrap) {
      mobileWrap.innerHTML = `<div class="p-6 text-center text-gray-400 text-xs rounded-xl border border-gray-200 dark:border-gray-800">Đang tải lịch sử đặt hàng BOM...</div>`;
    }
    try {
      const resp = await fetch(`/api/bom-planner/history?site_code=${encodeURIComponent(siteCode)}`, { cache: 'no-store' });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || 'Không tải được lịch sử');
      gBomOrderHistoryCache = Array.isArray(json.data) ? json.data : [];
      filterBomOrderHistory();
    } catch (err: any) {
      const errMsg = esc(err?.message || 'Lỗi tải lịch sử');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-rose-500 text-xs">${errMsg}</td></tr>`;
      }
      if (mobileWrap) {
        mobileWrap.innerHTML = `<div class="p-6 text-center text-rose-500 text-xs rounded-xl border border-rose-200 dark:border-rose-800">${errMsg}</div>`;
      }
    }
  });
}

export function openBomHistoryDetailModal(id: number): void {
  const rec = gBomOrderHistoryCache.find(r => Number(r.id) === Number(id));
  if (!rec) return;
  gViewingBomHistoryRecord = rec;

  const titleEl = document.getElementById('bomHistDetailTitle');
  const codeEl = document.getElementById('bomHistDetailCode');
  const metaEl = document.getElementById('bomHistDetailMeta');
  if (titleEl) titleEl.textContent = `${rec.week_label || rec.week_code} — Site ${rec.site_code}`;
  if (codeEl) codeEl.textContent = rec.order_code;
  if (metaEl) {
    metaEl.textContent = `Đặt lúc: ${fmtHistoryTimeVn(rec.created_at)} · Người đặt: ${rec.created_by || '—'} · Ngày Thứ 2: ${rec.start_date || '—'} · Dự phòng: ${rec.buffer_pct}%`;
  }

  const kpiEl = document.getElementById('bomHistDetailKpis');
  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 px-3.5 py-2.5">
        <div class="text-[11px] text-gray-500 dark:text-gray-400">Tổng số suất trong tuần</div>
        <div class="text-lg font-extrabold font-mono text-amber-700 dark:text-amber-300 mt-0.5">${fmtMoney(rec.total_portions)} suất</div>
      </div>
      <div class="rounded-xl border border-brand-200/80 dark:border-brand-900/50 bg-brand-50/50 dark:bg-brand-950/20 px-3.5 py-2.5">
        <div class="text-[11px] text-gray-500 dark:text-gray-400">Số mã NVL cần đặt</div>
        <div class="text-lg font-extrabold font-mono text-brand-700 dark:text-brand-300 mt-0.5">${rec.total_items} mã</div>
      </div>
      <div class="rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 px-3.5 py-2.5">
        <div class="text-[11px] text-gray-500 dark:text-gray-400">Tổng tiền dự kiến (-VAT)</div>
        <div class="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">${fmtMoney(rec.total_amount)} đ</div>
      </div>
      <div class="rounded-xl border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/20 px-3.5 py-2.5">
        <div class="text-[11px] text-gray-500 dark:text-gray-400">Lịch giao hàng áp dụng</div>
        <div class="text-xs font-bold text-indigo-700 dark:text-indigo-300 mt-1 line-clamp-2" title="${esc(rec.rule_name || 'Mặc định')}">${esc(rec.rule_name || 'Mặc định')}</div>
      </div>
    `;
  }

  // Pane 1: Chi tiết số lượng từng món theo từng ngày (thiết kế rộng rãi, dễ đọc)
  const dishesPane = document.getElementById('bomHistDetailDishesPane');
  if (dishesPane) {
    const details = Array.isArray(rec.dish_details) ? rec.dish_details : [];
    if (!details.length) {
      dishesPane.innerHTML = `<div class="p-8 text-center text-sm text-gray-400">Không có chi tiết món ăn cho đơn này.</div>`;
    } else {
      const days = DAYS_OF_WEEK.filter(d => details.some(x => x.day === d));
      dishesPane.innerHTML = days.map(day => {
        const dayItems = details.filter(x => x.day === day);
        const shiftBlocks = SHIFTS_OF_DAY.map(shift => {
          const sItems = dayItems.filter(x => x.shift === shift);
          if (!sItems.length) return '';
          const shiftIcon = shift === 'Sáng' ? '🌅' : (shift === 'Trưa' ? '☀️' : '🌙');
          const shiftTone = shift === 'Sáng'
            ? 'border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20'
            : shift === 'Trưa'
              ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
              : 'border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20';
          return `
            <div class="rounded-xl border ${shiftTone} p-3 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold text-gray-800 dark:text-gray-100">${shiftIcon} Bữa ${esc(shift)}</span>
                <span class="text-[11px] text-gray-500 font-medium">${sItems.length} món</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                ${sItems.map(it => `
                  <div class="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-2xs">
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-gray-900 dark:text-white leading-snug" title="${esc(it.dishName)}">${esc(it.dishName)}</div>
                      <div class="text-[11px] text-gray-400 mt-0.5">${esc(it.category || 'Món')}</div>
                    </div>
                    <span class="px-2.5 py-1 rounded-lg font-mono font-extrabold text-xs bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 shrink-0">${fmtMoney(it.portions)} phần</span>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }).filter(Boolean).join('');

        return `
          <div class="rounded-2xl border border-gray-200 dark:border-gray-800 p-4 space-y-3 bg-white dark:bg-gray-900 shadow-2xs">
            <div class="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
              <span class="text-sm font-extrabold text-brand-700 dark:text-brand-300">📅 ${esc(day)}</span>
              <span class="text-xs text-gray-400">${dayItems.length} lượt món</span>
            </div>
            <div class="space-y-2.5">${shiftBlocks}</div>
          </div>
        `;
      }).join('');
    }
  }

  // Pane 2: Danh sách NVL đã đặt
  const itemsPane = document.getElementById('bomHistDetailItemsPane');
  if (itemsPane) {
    const items = Array.isArray(rec.items) ? rec.items : [];
    const sumAmount = items.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    itemsPane.innerHTML = `
      <div class="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-2xs">
        <table class="data-table w-full text-xs">
          <thead>
            <tr>
              <th class="w-12 text-center">STT</th>
              <th>Mã NVL</th>
              <th>Tên nguyên vật liệu</th>
              <th>Nhóm NVL</th>
              <th class="text-center">ĐVT</th>
              <th class="text-right">SL đặt</th>
              <th class="text-right">Đơn giá (-VAT)</th>
              <th class="text-right">Thành tiền (đ)</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((r, i) => `
              <tr class="hover:bg-gray-50/80 dark:hover:bg-gray-800/40">
                <td class="text-center text-gray-400 font-mono text-[11px]">${i + 1}</td>
                <td class="font-mono text-[11px] text-gray-500 whitespace-nowrap">${esc(r.ingCode || '—')}</td>
                <td class="font-bold text-gray-900 dark:text-white">${esc(r.ingName)}</td>
                <td class="text-[11px] text-gray-500 whitespace-nowrap">${esc(r.group)}</td>
                <td class="text-center font-semibold">${esc(r.unit)}</td>
                <td class="text-right font-mono font-extrabold text-brand-600 dark:text-brand-400">${fmtNum(r.totalQty, 2)}</td>
                <td class="text-right font-mono">${fmtMoney(r.price)}</td>
                <td class="text-right font-mono font-bold text-gray-900 dark:text-white">${fmtMoney(r.amount)}</td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr class="bg-emerald-50/70 dark:bg-emerald-950/30 font-extrabold">
              <td colspan="7" class="text-right text-xs text-gray-700 dark:text-gray-200 py-2.5 px-3">TỔNG CỘNG ĐƠN HÀNG (-VAT):</td>
              <td class="text-right font-mono text-sm text-emerald-700 dark:text-emerald-300 py-2.5 px-3 whitespace-nowrap">${fmtMoney(sumAmount)} đ</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;
  }

  switchBomHistDetailTab('dishes');
  const modal = document.getElementById('bomHistoryDetailModal');
  modal?.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons && modal) lucide.createIcons({ root: modal });
}

export function switchBomHistDetailTab(tab: 'dishes' | 'items'): void {
  document.getElementById('bomHistDetailDishesPane')?.classList.toggle('hidden', tab !== 'dishes');
  document.getElementById('bomHistDetailItemsPane')?.classList.toggle('hidden', tab !== 'items');
  const bD = document.getElementById('btnBomHistTabDishes');
  const bI = document.getElementById('btnBomHistTabItems');
  const on = 'px-3 py-1.5 rounded-t-lg text-xs font-bold border-b-2 border-brand-500 text-brand-600 dark:text-brand-400 cursor-pointer';
  const off = 'px-3 py-1.5 rounded-t-lg text-xs font-medium border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 cursor-pointer';
  if (bD) bD.className = tab === 'dishes' ? on : off;
  if (bI) bI.className = tab === 'items' ? on : off;
}

export function closeBomHistoryDetailModal(): void {
  gViewingBomHistoryRecord = null;
  document.getElementById('bomHistoryDetailModal')?.classList.add('hidden');
}

export async function redownloadBomHistoryExcel(): Promise<void> {
  const rec = gViewingBomHistoryRecord;
  if (!rec) return;
  await withButtonLoading('btnBomHistRedownload', 'Đang tạo Excel...', async () => {
    try {
      await exportBomPurchaseOrderExcel({
        siteCode: rec.site_code,
        weekLabel: rec.week_label || rec.week_code,
        startDate: rec.start_date,
        bufferPct: rec.buffer_pct,
        ruleName: rec.rule_name || 'Mặc định',
        summaryRows: rec.items || [],
        tripExports: rec.trips || []
      });
      if (typeof showToast === 'function') showToast(`Đã tải lại file Excel đơn ${rec.order_code}!`, 'success');
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi xuất lại Excel: ' + (err?.message || err), 'error');
    }
  });
}

export function deleteBomOrderHistory(id: number): void {
  const rec = gBomOrderHistoryCache.find(r => Number(r.id) === Number(id));
  const label = rec
    ? `${rec.order_code} — ${rec.week_label || rec.week_code} (${fmtMoney(rec.total_portions)} suất · ${fmtMoney(rec.total_amount)} đ)`
    : `Đơn #${id}`;
  gPendingBomDeleteAction = { type: 'history', id, label };
  openBomDeleteModal(
    'Xác nhận xóa đơn hàng BOM',
    'Bạn có chắc chắn muốn xóa đơn đặt hàng này khỏi lịch sử? Thao tác này không thể hoàn tác.',
    [label]
  );
}

// ============================================================================
// SUB-TAB 3: MENU THEO TUẦN (MA TRẬN: CỘT = CÁC THỨ · HÀNG = LOẠI MÓN)
// ============================================================================
const CATEGORY_SORT_ORDER = ['món sáng', 'mặn', 'món chính', 'món phụ', 'rau', 'canh', 'cơm', 'tráng miệng', 'gia vị'];

function getCategoryOrder(cat: string): number {
  const c = (cat || '').toLowerCase();
  const idx = CATEGORY_SORT_ORDER.findIndex(k => c.includes(k));
  return idx >= 0 ? idx : 99;
}

function renderMenuSubTab(): void {
  const week = getActiveWeek();
  const emptyBox = document.getElementById('bomMenuEmptyState');
  const mainBox = document.getElementById('bomMenuMainWorkspace');
  const container = document.getElementById('bomMenuWeeklyCards');
  if (!week) {
    emptyBox?.classList.remove('hidden');
    mainBox?.classList.add('hidden');
    return;
  }
  emptyBox?.classList.add('hidden');
  mainBox?.classList.remove('hidden');
  if (!container) return;

  const dayFilter = (document.getElementById('bomMenuDayFilter') as HTMLSelectElement | null)?.value || 'ALL';
  const shiftFilter = (document.getElementById('bomMenuShiftFilter') as HTMLSelectElement | null)?.value || 'ALL';
  const q = ((document.getElementById('bomMenuSearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();

  const dishMap = new Map(week.dishes.map(d => [d.name.toLowerCase().trim(), d]));
  const activeDays = DAYS_OF_WEEK.filter(d => (dayFilter === 'ALL' || d === dayFilter) && week.menu.some(m => m.day === d));
  const displayDays = activeDays.length ? activeDays : (dayFilter === 'ALL' ? ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6'] : [dayFilter]);

  const catBadgeCls = (cat: string) => {
    const c = cat.toLowerCase();
    if (c.includes('mặn') || c.includes('chính')) return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
    if (c.includes('phụ')) return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800';
    if (c.includes('rau')) return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    if (c.includes('canh')) return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
    if (c.includes('sáng')) return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    if (c.includes('tráng')) return 'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/50 dark:text-pink-300 dark:border-pink-800';
    return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  };

  const shiftTablesHtml: string[] = [];

  for (const shift of SHIFTS_OF_DAY) {
    if (shiftFilter !== 'ALL' && shift !== shiftFilter) continue;
    let shiftEntries = week.menu.filter(m => m.shift === shift && displayDays.includes(m.day));
    if (q) {
      shiftEntries = shiftEntries.filter(m => {
        const dObj = dishMap.get(m.dishName.toLowerCase().trim());
        const matchDish = m.dishName.toLowerCase().includes(q) || (m.category || '').toLowerCase().includes(q);
        const matchIng = Boolean(dObj?.items.some(it => it.ingName.toLowerCase().includes(q) || (it.ingCode || '').toLowerCase().includes(q)));
        return matchDish || matchIng;
      });
    }
    if (!shiftEntries.length) continue;

    // Collect distinct categories in this shift, sorted cleanly (Món chính / Mặn -> Phụ -> Rau -> Canh -> Cơm -> Tráng miệng)
    const categories = Array.from(new Set(shiftEntries.map(m => (m.category || dishMap.get(m.dishName.toLowerCase().trim())?.category || 'Món chính').trim())))
      .sort((a, b) => getCategoryOrder(a) - getCategoryOrder(b) || a.localeCompare(b, 'vi'));

    const shiftHeaderCls = shift === 'Sáng'
      ? 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200/80 dark:border-amber-900/50'
      : shift === 'Trưa'
        ? 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-900/50'
        : 'bg-indigo-50/80 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-900/50';

    const bodyRows = categories.map(cat => {
      const cells = displayDays.map(day => {
        const cellEntries = shiftEntries.filter(m =>
          m.day === day && ((m.category || dishMap.get(m.dishName.toLowerCase().trim())?.category || 'Món chính').trim() === cat)
        );
        if (!cellEntries.length) {
          return `<td class="p-2.5 text-center text-gray-300 dark:text-gray-700 align-top border-l border-gray-100 dark:border-gray-800/70">—</td>`;
        }
        const dishesHtml = cellEntries.map(m => {
          const dObj = dishMap.get(m.dishName.toLowerCase().trim());
          const items = dObj?.items || [];
          const cost = items.reduce((s, it) => s + (it.qtyPerPortion * it.price), 0);
          const ingListHtml = gMenuShowIngredients && items.length
            ? `<ul class="mt-1.5 space-y-0.5 text-[11px] text-gray-600 dark:text-gray-400">
                ${items.map(it => `<li class="flex items-baseline justify-between gap-1.5 leading-snug"><span class="truncate" title="${esc(it.ingName)}">• ${esc(it.ingName)}</span><span class="font-mono text-[10px] text-gray-400 shrink-0">${it.cookedGram > 0 ? `${fmtNum(it.cookedGram, 0)}g` : `${fmtNum(it.qtyPerPortion, 3)} ${esc(it.unit)}`}</span></li>`).join('')}
              </ul>`
            : '';
          return `
            <div class="pb-2 last:pb-0 border-b last:border-b-0 border-dashed border-gray-200/70 dark:border-gray-800">
              <div class="flex items-start justify-between gap-1.5">
                <span class="text-xs font-bold text-gray-900 dark:text-white leading-snug">${esc(m.dishName)}</span>
                ${cost > 0 ? `<span class="text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">${fmtMoney(cost)}đ</span>` : ''}
              </div>
              ${ingListHtml}
            </div>
          `;
        }).join('');

        return `<td class="p-2.5 align-top border-l border-gray-100 dark:border-gray-800/70 min-w-[185px]">${dishesHtml}</td>`;
      }).join('');

      return `
        <tr class="hover:bg-gray-50/50 dark:hover:bg-gray-800/20">
          <td class="p-2.5 align-top sticky left-0 z-10 bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 w-32 min-w-[120px]">
            <span class="inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold border ${catBadgeCls(cat)}">${esc(cat)}</span>
          </td>
          ${cells}
        </tr>
      `;
    }).join('');

    shiftTablesHtml.push(`
      <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden shadow-theme-xs">
        <div class="px-4 py-2.5 border-b ${shiftHeaderCls} flex items-center justify-between">
          <span class="text-xs font-extrabold uppercase tracking-wide">Bữa ${esc(shift)}</span>
          <span class="text-[11px] font-medium opacity-80">${esc(week.week_label || week.week_code)} · ${categories.length} nhóm món</span>
        </div>
        <div class="overflow-x-auto custom-scrollbar">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-gray-50/90 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-800 text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                <th class="p-2.5 sticky left-0 z-20 bg-gray-50 dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 w-32">Loại món</th>
                ${displayDays.map(d => `<th class="p-2.5 text-center border-l border-gray-200/70 dark:border-gray-800 min-w-[185px]">${esc(d)}</th>`).join('')}
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              ${bodyRows}
            </tbody>
          </table>
        </div>
      </div>
    `);
  }

  container.innerHTML = shiftTablesHtml.length
    ? shiftTablesHtml.join('')
    : `<div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center text-xs text-gray-400">Không tìm thấy món ăn hoặc nguyên vật liệu khớp bộ lọc.</div>`;
}

export function toggleBomMenuIngredients(): void {
  gMenuShowIngredients = !gMenuShowIngredients;
  const btn = document.getElementById('btnBomMenuToggleIngs');
  if (btn) btn.textContent = gMenuShowIngredients ? 'Ẩn chi tiết NVL' : 'Hiện chi tiết NVL';
  renderMenuSubTab();
}

export function onBomMenuFilterChange(): void {
  renderMenuSubTab();
}

// ============================================================================
// SUB-TAB 1: ĐẶT HÀNG THEO BOM (TỐI GIẢN)
// ============================================================================
function renderOrderSubTab(): void {
  const week = getActiveWeek();
  const emptyBox = document.getElementById('bomOrderEmptyState');
  const mainBox = document.getElementById('bomOrderMainWorkspace');

  if (!week) {
    emptyBox?.classList.remove('hidden');
    mainBox?.classList.add('hidden');
    return;
  }
  emptyBox?.classList.add('hidden');
  mainBox?.classList.remove('hidden');

  const activeDays = DAYS_OF_WEEK.filter(d => week.menu.some(m => m.day === d));
  const displayDays = activeDays.length ? activeDays : ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6'];

  // 1) Render compact portion entry matrix
  const gridHead = document.getElementById('bomPortionGridHead');
  const gridBody = document.getElementById('bomPortionGridBody');
  if (gridHead) {
    gridHead.innerHTML = `
      <tr>
        <th class="text-left w-28">Bữa / Món</th>
        ${displayDays.map(d => `<th class="text-center min-w-[100px]">${esc(d)}</th>`).join('')}
        <th class="text-center w-24">Áp nhanh</th>
      </tr>
    `;
  }

  if (gridBody) {
    const rowsHtml: string[] = [];
    for (const shift of SHIFTS_OF_DAY) {
      const hasAnyDishInShift = week.menu.some(m => m.shift === shift);
      if (!hasAnyDishInShift) continue;

      rowsHtml.push(`
        <tr class="bg-gray-50/70 dark:bg-gray-900/40">
          <td class="font-bold text-gray-900 dark:text-white whitespace-nowrap">
            Bữa ${esc(shift)}
          </td>
          ${displayDays.map(day => {
            const dishesInCell = week.menu.filter(m => m.day === day && m.shift === shift);
            if (!dishesInCell.length) {
              return `<td class="text-center text-gray-300 dark:text-gray-700 text-[11px]">Nghỉ</td>`;
            }
            const shiftKey = `${day}|${shift}`;
            const val = gPortions[shiftKey] ?? '';
            return `
              <td class="p-1.5 text-center">
                <input type="number" min="0" step="1" value="${esc(val)}" placeholder="0"
                  oninput="onBomShiftPortionInput('${esc(day)}','${esc(shift)}',this.value)"
                  class="w-full h-10 text-center font-mono font-extrabold text-sm px-2 rounded-xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-gray-900 dark:text-white focus:outline-none focus:border-brand-500">
                <div class="text-[10px] text-gray-400 mt-0.5 truncate" title="${esc(dishesInCell.map(x => x.dishName).join(', '))}">${dishesInCell.length} món</div>
              </td>
            `;
          }).join('')}
          <td class="p-1.5 text-center">
            <button type="button" onclick="quickFillBomShift('${esc(shift)}')" class="px-2.5 py-2 rounded-xl text-[11px] font-bold bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer whitespace-nowrap transition-colors" title="Mở hộp thoại điền nhanh số phần cho cả tuần">Điền cả tuần</button>
          </td>
        </tr>
      `);

      // Optional per-dish expansion
      if (gOrderExpandPerDish) {
        const uniqueDishes = Array.from(new Set(week.menu.filter(m => m.shift === shift).map(m => m.dishName)));
        for (const dishName of uniqueDishes) {
          rowsHtml.push(`
            <tr class="text-[11px]">
              <td class="pl-5 text-gray-600 dark:text-gray-400 truncate max-w-[180px]" title="${esc(dishName)}">↳ ${esc(dishName)}</td>
              ${displayDays.map(day => {
                const exists = week.menu.some(m => m.day === day && m.shift === shift && m.dishName === dishName);
                if (!exists) return `<td class="text-center text-gray-200 dark:text-gray-800">·</td>`;
                const dishKey = `${day}|${shift}|${dishName}`;
                const val = gPortions[dishKey] !== undefined ? gPortions[dishKey] : (gPortions[`${day}|${shift}`] ?? '');
                return `
                  <td class="p-1 text-center">
                    <input type="number" min="0" step="1" value="${esc(val)}" placeholder="0"
                      oninput="onBomDishPortionInput('${esc(day)}','${esc(shift)}','${esc(dishName)}',this.value)"
                      class="w-full text-center font-mono text-[11px] py-1 px-1.5 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
                  </td>
                `;
              }).join('')}
              <td></td>
            </tr>
          `);
        }
      }
    }
    gridBody.innerHTML = rowsHtml.join('') || `<tr><td colspan="${displayDays.length + 2}" class="p-6 text-center text-gray-400 text-xs">Tuần menu chưa có món ăn.</td></tr>`;
  }

  // 1b) Render mobile-native card layout (< md) — 0 cuộn ngang, ô nhập lớn dễ bấm
  const mobileWrap = document.getElementById('bomPortionMobileCards');
  if (mobileWrap) {
    const shiftCardsHtml: string[] = [];
    for (const shift of SHIFTS_OF_DAY) {
      const hasAnyDishInShift = week.menu.some(m => m.shift === shift);
      if (!hasAnyDishInShift) continue;

      const dayTilesHtml = displayDays.map(day => {
        const dishesInCell = week.menu.filter(m => m.day === day && m.shift === shift);
        if (!dishesInCell.length) {
          return `
            <div class="p-2.5 rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/30 flex flex-col justify-between opacity-60">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-gray-500">${esc(day)}</span>
                <span class="text-[10px] text-gray-400">Nghỉ</span>
              </div>
              <div class="h-10 flex items-center justify-center text-xs text-gray-300 dark:text-gray-700">—</div>
            </div>
          `;
        }
        const shiftKey = `${day}|${shift}`;
        const val = gPortions[shiftKey] ?? '';
        return `
          <div class="p-2.5 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/30 dark:bg-amber-950/15 space-y-1.5">
            <div class="flex items-center justify-between gap-1 text-xs">
              <span class="font-bold text-gray-900 dark:text-white">${esc(day)}</span>
              <span class="text-[10px] text-gray-500 dark:text-gray-400">${dishesInCell.length} món</span>
            </div>
            <input type="number" inputmode="numeric" min="0" step="1" value="${esc(val)}" placeholder="0"
              oninput="onBomShiftPortionInput('${esc(day)}','${esc(shift)}',this.value)"
              class="w-full h-10 text-center font-mono font-extrabold px-2 rounded-lg border-2 border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:border-brand-500">
          </div>
        `;
      }).join('');

      let perDishMobileHtml = '';
      if (gOrderExpandPerDish) {
        const perDayBlocks = displayDays.map(day => {
          const dishesInCell = week.menu.filter(m => m.day === day && m.shift === shift);
          if (!dishesInCell.length) return '';
          return `
            <div class="space-y-1.5">
              <div class="text-[11px] font-bold text-gray-600 dark:text-gray-300">${esc(day)}</div>
              ${dishesInCell.map(m => {
                const dishKey = `${day}|${shift}|${m.dishName}`;
                const val = gPortions[dishKey] !== undefined ? gPortions[dishKey] : (gPortions[`${day}|${shift}`] ?? '');
                return `
                  <div class="flex items-center justify-between gap-2 py-1 border-b border-gray-100 dark:border-gray-800 last:border-0">
                    <span class="text-xs text-gray-700 dark:text-gray-300 truncate flex-1">${esc(m.dishName)}</span>
                    <input type="number" inputmode="numeric" min="0" step="1" value="${esc(val)}" placeholder="0"
                      oninput="onBomDishPortionInput('${esc(day)}','${esc(shift)}','${esc(m.dishName)}',this.value)"
                      class="w-24 h-9 text-center font-mono font-bold px-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white shrink-0">
                  </div>
                `;
              }).join('')}
            </div>
          `;
        }).filter(Boolean).join('');

        if (perDayBlocks) {
          perDishMobileHtml = `
            <div class="pt-3 mt-2 border-t border-gray-100 dark:border-gray-800 space-y-3">
              <div class="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Chỉnh lẻ từng món</div>
              ${perDayBlocks}
            </div>
          `;
        }
      }

      shiftCardsHtml.push(`
        <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/70 p-3.5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-bold text-gray-900 dark:text-white">Bữa ${esc(shift)}</div>
            <button type="button" onclick="quickFillBomShift('${esc(shift)}')" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 active:scale-[0.98] cursor-pointer">Điền cả tuần</button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            ${dayTilesHtml}
          </div>
          ${perDishMobileHtml}
        </div>
      `);
    }
    mobileWrap.innerHTML = shiftCardsHtml.join('') || `<div class="p-6 text-center text-gray-400 text-xs rounded-xl border border-dashed border-gray-200 dark:border-gray-800">Tuần menu chưa có món ăn.</div>`;
  }

  renderOrderOutputTable();
}

function renderOrderOutputTable(): void {
  const week = getActiveWeek();
  if (!week) return;
  const rule = getActiveRule();
  const summaryRows = computeAggregatedRows(week, { bufferPct: gBufferPct });
  const tripExports = computeTripExports(week, rule);

  // KPI cards
  const totalAmount = summaryRows.reduce((s, r) => s + r.amount, 0);
  const setTxt = (id: string, v: string) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('bomKpiDishes', `${week.dishes.length} món`);
  setTxt('bomKpiIngs', `${summaryRows.length} mã NVL`);
  setTxt('bomKpiTrips', `${tripExports.length} chuyến`);
  setTxt('bomKpiAmount', `${fmtMoney(totalAmount)} đ`);

  // Trip filter pills
  const tripPills = document.getElementById('bomOrderTripPills');
  if (tripPills) {
    const validTripIds = new Set(tripExports.map(t => t.trip.id));
    if (gActiveOrderTripFilter !== 'ALL' && !validTripIds.has(gActiveOrderTripFilter)) {
      gActiveOrderTripFilter = 'ALL';
    }
    const pillCls = (active: boolean) => active
      ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-500 text-white shadow-xs transition-all'
      : 'px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-all';

    tripPills.innerHTML = [
      `<button type="button" onclick="selectBomOrderTripFilter('ALL')" class="${pillCls(gActiveOrderTripFilter === 'ALL')}">Tổng cả tuần (${summaryRows.length})</button>`,
      ...tripExports.map(te =>
        `<button type="button" onclick="selectBomOrderTripFilter('${esc(te.trip.id)}')" class="${pillCls(gActiveOrderTripFilter === te.trip.id)}">${esc(te.trip.name)} · Giao ${esc(te.trip.deliveryDay)} (${te.rows.length})</button>`
      )
    ].join('');
  }

  // Group filter dropdown
  const grpSel = document.getElementById('bomOrderGroupFilter') as HTMLSelectElement | null;
  if (grpSel) {
    const groups = getAllIngredientGroups();
    const cur = gActiveOrderGroupFilter;
    grpSel.innerHTML = `<option value="">Tất cả nhóm NVL</option>` +
      groups.map(g => `<option value="${esc(g)}" ${g === cur ? 'selected' : ''}>${esc(g)}</option>`).join('');
  }

  // Rows to render
  let rowsToDisplay = gActiveOrderTripFilter === 'ALL'
    ? summaryRows
    : (tripExports.find(te => te.trip.id === gActiveOrderTripFilter)?.rows || []);
  if (gActiveOrderGroupFilter) {
    rowsToDisplay = rowsToDisplay.filter(r => r.group === gActiveOrderGroupFilter);
  }

  const tbody = document.getElementById('bomOrderResultBody');
  if (!tbody) return;
  if (!rowsToDisplay.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="p-8 text-center text-gray-400 text-xs">Nhập số phần ăn ở bảng trên để hệ thống tự động tính lượng hàng cần đặt.</td></tr>`;
    return;
  }

  tbody.innerHTML = rowsToDisplay.map((r, i) => `
    <tr class="hover:bg-gray-50/80 dark:hover:bg-gray-800/40">
      <td class="text-center text-gray-400 font-mono text-[11px]">${i + 1}</td>
      <td class="font-mono text-[11px] text-gray-600 dark:text-gray-400 whitespace-nowrap">${esc(r.ingCode || '—')}</td>
      <td class="font-semibold text-gray-900 dark:text-gray-100">${esc(r.ingName)}</td>
      <td class="text-[11px] text-gray-500 dark:text-gray-400 whitespace-nowrap">${esc(r.group)}</td>
      <td class="text-center whitespace-nowrap font-medium">${esc(r.unit)}</td>
      <td class="text-right font-mono font-bold text-brand-600 dark:text-brand-400">${fmtNum(r.totalQty, 2)}</td>
      <td class="text-right font-mono text-gray-600 dark:text-gray-300">${fmtMoney(r.price)}</td>
      <td class="text-right font-mono font-bold text-gray-900 dark:text-white">${fmtMoney(r.amount)}</td>
    </tr>
  `).join('');
}

// ============================================================================
// SUB-TAB 2: KHSX & XUẤT KHO NGÀY (SÁNG / TRƯA / TỐI)
// ============================================================================
function getDailyShiftPortion(day: string, shift: string): number {
  const k = `${day}|${shift}`;
  if (gDailyOverridePortions[k] !== undefined) return Math.max(0, Number(gDailyOverridePortions[k]) || 0);
  return Math.max(0, Number(gPortions[k]) || 0);
}

function computeDailyPickRows(week: BomWeekData, day: string): DailyPickRow[] {
  const dishMap = new Map(week.dishes.map(d => [d.name.toLowerCase().trim(), d]));
  const map = new Map<string, DailyPickRow>();

  for (const m of week.menu) {
    if (m.day !== day) continue;
    if (gDailyShiftFilter !== 'ALL' && m.shift !== gDailyShiftFilter) continue;
    const p = getDailyShiftPortion(day, m.shift);
    if (p <= 0) continue;

    const dish = dishMap.get(m.dishName.toLowerCase().trim());
    if (!dish) continue;

    for (const it of dish.items) {
      const qty = it.qtyPerPortion * p;
      if (qty <= 0) continue;
      const key = `${it.ingName.toLowerCase().trim()}|${it.unit.toLowerCase().trim()}`;
      if (!map.has(key)) {
        map.set(key, {
          ingCode: it.ingCode || '',
          ingName: it.ingName,
          group: it.group || 'Chưa phân nhóm',
          unit: it.unit || 'KG',
          sang: 0,
          trua: 0,
          toi: 0,
          total: 0,
          dishesUsed: []
        });
      }
      const row = map.get(key)!;
      if (m.shift === 'Sáng') row.sang += qty;
      else if (m.shift === 'Trưa') row.trua += qty;
      else row.toi += qty;
      row.total = row.sang + row.trua + row.toi;
      if (!row.dishesUsed.includes(dish.name)) row.dishesUsed.push(dish.name);
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.group.localeCompare(b.group, 'vi') || a.ingName.localeCompare(b.ingName, 'vi')
  );
}

function renderDailySubTab(): void {
  const week = getActiveWeek();
  const emptyBox = document.getElementById('bomDailyEmptyState');
  const mainBox = document.getElementById('bomDailyMainWorkspace');
  if (!week) {
    emptyBox?.classList.remove('hidden');
    mainBox?.classList.add('hidden');
    return;
  }
  emptyBox?.classList.add('hidden');
  mainBox?.classList.remove('hidden');

  const daySel = document.getElementById('bomDailyDaySelect') as HTMLSelectElement | null;
  if (daySel) {
    const days = DAYS_OF_WEEK.filter(d => week.menu.some(m => m.day === d));
    const list = days.length ? days : [...DAYS_OF_WEEK.slice(0, 5)];
    if (!list.includes(gDailySelectedDay as any)) gDailySelectedDay = list[0];
    daySel.innerHTML = list.map(d => `<option value="${esc(d)}" ${d === gDailySelectedDay ? 'selected' : ''}>${esc(d)}</option>`).join('');
  }

  // Render 3 shift cards (Sáng / Trưa / Tối)
  const cardsEl = document.getElementById('bomDailyShiftCards');
  if (cardsEl) {
    cardsEl.innerHTML = SHIFTS_OF_DAY.map(shift => {
      const dishes = week.menu.filter(m => m.day === gDailySelectedDay && m.shift === shift);
      const val = getDailyShiftPortion(gDailySelectedDay, shift);
      const tone = shift === 'Sáng' ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20'
        : shift === 'Trưa' ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
        : 'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20';

      return `
        <div class="rounded-xl border ${tone} p-3.5 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-gray-900 dark:text-white">Ca ${esc(shift)}</span>
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] text-gray-500">Số suất:</span>
              <input type="number" min="0" step="1" value="${val || ''}" placeholder="0"
                oninput="onBomDailyShiftInput('${esc(shift)}', this.value)"
                class="w-24 text-right font-mono font-bold text-xs py-1 px-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900">
            </div>
          </div>
          <div class="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
            ${dishes.length ? dishes.map(d => `<span class="inline-block mr-1.5 mb-1 px-2 py-0.5 rounded bg-white/80 dark:bg-gray-900/70 border border-gray-200/70 dark:border-gray-700">${esc(d.dishName)}</span>`).join('') : '<span class="text-gray-400 italic">Không có món trong thực đơn ca này</span>'}
          </div>
        </div>
      `;
    }).join('');
  }

  // Render daily pick table
  const rows = computeDailyPickRows(week, gDailySelectedDay);
  const tbody = document.getElementById('bomDailyPickBody');
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-gray-400 text-xs">Nhập số suất ăn Sáng / Trưa / Tối ở trên để xem lượng hàng cần lấy trong kho.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r, i) => `
    <tr class="hover:bg-gray-50/80 dark:hover:bg-gray-800/40">
      <td class="text-center text-gray-400 font-mono text-[11px]">${i + 1}</td>
      <td class="font-mono text-[11px] text-gray-600 dark:text-gray-400">${esc(r.ingCode || '—')}</td>
      <td class="font-semibold text-gray-900 dark:text-gray-100">${esc(r.ingName)}</td>
      <td class="text-[11px] text-gray-500 dark:text-gray-400">${esc(r.group)}</td>
      <td class="text-center font-medium">${esc(r.unit)}</td>
      <td class="text-right font-mono text-amber-700 dark:text-amber-400">${r.sang > 0 ? fmtNum(r.sang, 2) : '—'}</td>
      <td class="text-right font-mono text-emerald-700 dark:text-emerald-400">${r.trua > 0 ? fmtNum(r.trua, 2) : '—'}</td>
      <td class="text-right font-mono text-indigo-700 dark:text-indigo-400">${r.toi > 0 ? fmtNum(r.toi, 2) : '—'}</td>
      <td class="text-right font-mono font-extrabold text-gray-900 dark:text-white">${fmtNum(r.total, 2)}</td>
    </tr>
  `).join('');
}

// ============================================================================
// SUB-TAB 3: CẤU HÌNH BOM & IMPORT TUẦN MỚI
// ============================================================================
function updateBomWeeksBulkBar(): void {
  const validCodes = new Set(gBomWeeks.map(w => w.week_code));
  Array.from(gSelectedBomWeekCodes).forEach(c => { if (!validCodes.has(c)) gSelectedBomWeekCodes.delete(c); });
  const count = gSelectedBomWeekCodes.size;
  const btn = document.getElementById('btnBomDeleteSelectedWeeks');
  const lbl = document.getElementById('bomDeleteSelectedWeeksLabel');
  const allChk = document.getElementById('bomWeeksSelectAllChk') as HTMLInputElement | null;
  if (btn) {
    btn.classList.toggle('hidden', count === 0);
    btn.classList.toggle('inline-flex', count > 0);
  }
  if (lbl) lbl.textContent = `Xóa đã chọn (${count})`;
  if (allChk) {
    allChk.checked = gBomWeeks.length > 0 && count === gBomWeeks.length;
    allChk.indeterminate = count > 0 && count < gBomWeeks.length;
  }
}

export function toggleBomWeekSelect(weekCode: string, checked: boolean): void {
  if (checked) gSelectedBomWeekCodes.add(weekCode);
  else gSelectedBomWeekCodes.delete(weekCode);
  updateBomWeeksBulkBar();
}

export function toggleSelectAllBomWeeks(checked: boolean): void {
  gSelectedBomWeekCodes.clear();
  if (checked) gBomWeeks.forEach(w => gSelectedBomWeekCodes.add(w.week_code));
  renderBomConfigSubTab();
}

function renderBomConfigSubTab(): void {
  const listEl = document.getElementById('bomConfigWeeksList');
  if (listEl) {
    if (!gBomWeeks.length) {
      listEl.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">Chưa có tuần menu BOM nào cho site ${esc(gBomSiteCode)}. Hãy tải <b>File Mẫu 1 Sheet</b> và import để bắt đầu.</div>`;
    } else {
      listEl.innerHTML = gBomWeeks.map(w => {
        const isActive = w.week_code === gActiveWeekCode;
        const isChecked = gSelectedBomWeekCodes.has(w.week_code);
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border ${isActive ? 'border-brand-500 bg-brand-50/40 dark:bg-brand-950/20' : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/40'}">
            <div class="flex items-center gap-2.5 min-w-0">
              <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleBomWeekSelect('${esc(w.week_code)}', this.checked)" class="w-4 h-4 rounded border-gray-300 text-brand-500 shrink-0 cursor-pointer">
              <div class="min-w-0">
                <div class="text-xs font-bold text-gray-900 dark:text-white truncate">${esc(w.week_label || w.week_code)}</div>
                <div class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">${w.dishes.length} món · ${w.ingredients.length} NVL · ${w.menu.length} lượt bữa trong tuần</div>
              </div>
            </div>
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="selectBomWeek('${esc(w.week_code)}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${isActive ? 'bg-brand-500 text-white' : 'border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'}">${isActive ? 'Đang chọn' : 'Xem tuần này'}</button>
              <button type="button" onclick="renameBomWeek('${esc(w.week_code)}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40">Đổi tên</button>
              <button type="button" onclick="deleteBomWeek('${esc(w.week_code)}')" class="px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40">Xóa</button>
            </div>
          </div>
        `;
      }).join('');
    }
  }
  updateBomWeeksBulkBar();

  // Dish preview list for active week
  renderBomConfigDishesList();
}

let gBomDishSearch = '';
let gBomDishCategory = 'ALL';
let gBomDishSort: 'default' | 'cost_desc' | 'cost_asc' | 'name_asc' = 'default';
const gBomExpandedDishKeys = new Set<string>();

function getBomDishCategoryStyle(cat: string): string {
  const c = String(cat || '').toLowerCase();
  if (c.includes('chính') || c.includes('mặn')) {
    return 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200/80 dark:border-blue-800/70';
  }
  if (c.includes('canh') || c.includes('súp')) {
    return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70';
  }
  if (c.includes('xào') || c.includes('rau') || c.includes('phụ')) {
    return 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70';
  }
  if (c.includes('sáng') || c.includes('bún') || c.includes('phở')) {
    return 'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border-violet-200/80 dark:border-violet-800/70';
  }
  if (c.includes('tráng miệng') || c.includes('trái cây') || c.includes('chè')) {
    return 'bg-pink-50 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300 border-pink-200/80 dark:border-pink-800/70';
  }
  return 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700';
}

function formatSmartPortionQty(qty: number, unit: string): { primary: string; sub?: string } {
  const n = Number(qty) || 0;
  const u = String(unit || '').trim();
  const uUp = u.toUpperCase();
  const cleanQty = Number(n.toFixed(4)).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  if (uUp === 'KG' && n > 0 && n < 1) {
    const grams = Math.round(n * 1000 * 10) / 10;
    return {
      primary: `${grams.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} g`,
      sub: `${cleanQty} KG`
    };
  }
  if ((uUp === 'L' || uUp === 'LÍT' || uUp === 'LIT') && n > 0 && n < 1) {
    const ml = Math.round(n * 1000 * 10) / 10;
    return {
      primary: `${ml.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ml`,
      sub: `${cleanQty} ${u}`
    };
  }
  return { primary: `${cleanQty} ${u}`.trim() };
}

function getDishKey(weekCode: string, dishCode: string, dishName: string, idx: number): string {
  return `${weekCode}::${dishCode || dishName || idx}`;
}

export function onBomDishSearchInput(val: string): void {
  gBomDishSearch = String(val || '').trim().toLowerCase();
  renderBomConfigDishesList();
}

export function selectBomDishCategory(cat: string): void {
  gBomDishCategory = cat || 'ALL';
  renderBomConfigDishesList();
}

export function onBomDishSortChange(val: string): void {
  const allowed = ['default', 'cost_desc', 'cost_asc', 'name_asc'] as const;
  gBomDishSort = (allowed as readonly string[]).includes(val) ? (val as typeof gBomDishSort) : 'default';
  renderBomConfigDishesList();
}

export function toggleBomDishCard(dishKey: string): void {
  if (gBomExpandedDishKeys.has(dishKey)) {
    gBomExpandedDishKeys.delete(dishKey);
  } else {
    gBomExpandedDishKeys.add(dishKey);
  }
  renderBomConfigDishesList();
}

export function toggleAllBomDishCards(): void {
  const week = getActiveWeek();
  if (!week || !week.dishes.length) return;
  const visibleKeys = getFilteredBomDishes(week).map(x => x.key);
  const allExpanded = visibleKeys.length > 0 && visibleKeys.every(k => gBomExpandedDishKeys.has(k));
  if (allExpanded) {
    visibleKeys.forEach(k => gBomExpandedDishKeys.delete(k));
  } else {
    visibleKeys.forEach(k => gBomExpandedDishKeys.add(k));
  }
  renderBomConfigDishesList();
}

function getFilteredBomDishes(week: BomWeekData) {
  const enriched = week.dishes.map((d, idx) => {
    const costPerPortion = d.items.reduce((s, it) => s + ((Number(it.qtyPerPortion) || 0) * (Number(it.price) || 0)), 0);
    return {
      dish: d,
      idx,
      key: getDishKey(week.week_code, d.code, d.name, idx),
      costPerPortion
    };
  });

  const filtered = enriched.filter(({ dish }) => {
    if (gBomDishCategory !== 'ALL' && (dish.category || 'Khác') !== gBomDishCategory) return false;
    if (!gBomDishSearch) return true;
    const inName = String(dish.name || '').toLowerCase().includes(gBomDishSearch);
    const inCode = String(dish.code || '').toLowerCase().includes(gBomDishSearch);
    const inCat = String(dish.category || '').toLowerCase().includes(gBomDishSearch);
    const inIng = dish.items.some(it =>
      String(it.ingName || '').toLowerCase().includes(gBomDishSearch) ||
      String(it.ingCode || '').toLowerCase().includes(gBomDishSearch)
    );
    return inName || inCode || inCat || inIng;
  });

  if (gBomDishSort === 'cost_desc') filtered.sort((a, b) => b.costPerPortion - a.costPerPortion);
  else if (gBomDishSort === 'cost_asc') filtered.sort((a, b) => a.costPerPortion - b.costPerPortion);
  else if (gBomDishSort === 'name_asc') filtered.sort((a, b) => String(a.dish.name || '').localeCompare(String(b.dish.name || ''), 'vi'));

  return filtered;
}

function renderBomConfigDishesList(): void {
  const container = document.getElementById('bomConfigDishesBody');
  const weekBadge = document.getElementById('bomDishActiveWeekBadge');
  const statsEl = document.getElementById('bomDishSummaryStats');
  const pillsEl = document.getElementById('bomDishCategoryPills');
  const toggleAllBtn = document.getElementById('btnBomDishToggleAll');
  if (!container) return;

  const week = getActiveWeek();
  if (!week || !week.dishes.length) {
    if (weekBadge) weekBadge.textContent = week ? (week.week_label || week.week_code) : 'Chưa chọn tuần';
    if (statsEl) statsEl.innerHTML = '';
    if (pillsEl) pillsEl.innerHTML = '';
    if (toggleAllBtn) toggleAllBtn.classList.add('hidden');
    container.innerHTML = `<div class="p-8 text-center text-gray-400 text-xs rounded-xl border border-dashed border-gray-200 dark:border-gray-800">Chưa có dữ liệu món ăn trong tuần này.</div>`;
    return;
  }

  if (weekBadge) weekBadge.textContent = week.week_label || week.week_code;
  if (toggleAllBtn) toggleAllBtn.classList.remove('hidden');

  // All-week stats & categories
  const allCosts = week.dishes.map(d => d.items.reduce((s, it) => s + ((Number(it.qtyPerPortion) || 0) * (Number(it.price) || 0)), 0));
  const maxCost = Math.max(...allCosts, 1);
  const avgCost = allCosts.length ? allCosts.reduce((a, b) => a + b, 0) / allCosts.length : 0;

  if (statsEl) {
    statsEl.innerHTML = `
      <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-semibold">
        <span class="text-gray-400 font-normal">Tổng:</span>
        <b class="font-mono text-gray-900 dark:text-white">${week.dishes.length}</b> món
      </span>
      <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 font-semibold">
        <span class="font-normal opacity-80">Cost TB:</span>
        <b class="font-mono">${fmtMoney(avgCost)} đ</b>
      </span>
      <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60 font-semibold">
        <span class="font-normal opacity-80">Cao nhất:</span>
        <b class="font-mono">${fmtMoney(maxCost)} đ</b>
      </span>
    `;
  }

  // Category counts & pills
  const catCounts = new Map<string, number>();
  week.dishes.forEach(d => {
    const c = d.category || 'Khác';
    catCounts.set(c, (catCounts.get(c) || 0) + 1);
  });
  if (gBomDishCategory !== 'ALL' && !catCounts.has(gBomDishCategory)) {
    gBomDishCategory = 'ALL';
  }
  if (pillsEl) {
    const pills: string[] = [];
    const mkPill = (cat: string, label: string, count: number) => {
      const active = gBomDishCategory === cat;
      return `<button type="button" onclick="selectBomDishCategory('${esc(cat)}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border ${active ? 'bg-brand-500 text-white border-brand-500 shadow-xs' : 'bg-gray-50 dark:bg-gray-800/70 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-brand-400'}">${esc(label)} <span class="opacity-75 font-mono">(${count})</span></button>`;
    };
    pills.push(mkPill('ALL', 'Tất cả', week.dishes.length));
    Array.from(catCounts.entries()).forEach(([c, cnt]) => pills.push(mkPill(c, c, cnt)));
    pillsEl.innerHTML = pills.join('');
  }

  const list = getFilteredBomDishes(week);
  if (toggleAllBtn) {
    const allExpanded = list.length > 0 && list.every(x => gBomExpandedDishKeys.has(x.key));
    toggleAllBtn.textContent = allExpanded ? 'Thu gọn tất cả' : 'Mở rộng tất cả';
  }

  if (!list.length) {
    container.innerHTML = `<div class="p-8 text-center text-gray-400 text-xs rounded-xl border border-dashed border-gray-200 dark:border-gray-800">Không tìm thấy món ăn nào khớp bộ lọc hiện tại.</div>`;
    return;
  }

  container.innerHTML = list.map(({ dish, key, costPerPortion }) => {
    const isOpen = gBomExpandedDishKeys.has(key);
    const barPct = Math.max(4, Math.min(100, Math.round((costPerPortion / maxCost) * 100)));
    const catStyle = getBomDishCategoryStyle(dish.category);
    const sortedItems = [...dish.items]
      .map(it => ({
        ...it,
        lineCost: (Number(it.qtyPerPortion) || 0) * (Number(it.price) || 0)
      }))
      .sort((a, b) => b.lineCost - a.lineCost);

    const previewTags = sortedItems.slice(0, 4).map(it => {
      const q = formatSmartPortionQty(it.qtyPerPortion, it.unit);
      return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-100/90 dark:bg-gray-800 text-[11px] text-gray-600 dark:text-gray-300"><span class="truncate max-w-[140px]">${esc(it.ingName)}</span><span class="font-mono text-[10px] text-gray-400">${esc(q.primary)}</span></span>`;
    }).join('');
    const extraCount = sortedItems.length > 4 ? `<span class="text-[11px] text-gray-400 font-medium">+${sortedItems.length - 4} NVL</span>` : '';

    return `
      <div class="rounded-xl border transition-all overflow-hidden ${isOpen ? 'border-brand-300 dark:border-brand-700 bg-white dark:bg-gray-900 shadow-xs' : 'border-gray-200 dark:border-gray-800 bg-gray-50/40 dark:bg-gray-900/40 hover:border-gray-300 dark:hover:border-gray-700'}">
        <button type="button" onclick="toggleBomDishCard('${esc(key)}')" class="w-full text-left px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer">
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <svg class="w-4 h-4 text-gray-400 shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-90 text-brand-500' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
              <span class="text-xs sm:text-[13px] font-bold text-gray-900 dark:text-white">${esc(dish.name)}</span>
              ${dish.category ? `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${catStyle}">${esc(dish.category)}</span>` : ''}
              ${dish.code ? `<span class="font-mono text-[10px] text-gray-400">${esc(dish.code)}</span>` : ''}
              <span class="text-[11px] text-gray-400">· ${sortedItems.length} NVL</span>
            </div>
            ${!isOpen ? `<div class="pl-6 flex flex-wrap items-center gap-1.5">${previewTags}${extraCount}</div>` : ''}
          </div>
          <div class="pl-6 sm:pl-0 flex items-center sm:flex-col sm:items-end justify-between gap-1.5 shrink-0 sm:min-w-[130px]">
            <div class="font-mono text-sm font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">${fmtMoney(costPerPortion)} đ<span class="text-[10px] font-normal text-gray-400">/phần</span></div>
            <div class="w-24 sm:w-28 h-1.5 rounded-full bg-gray-200 dark:bg-gray-800 overflow-hidden" title="Tỷ lệ so với món có cost cao nhất (${barPct}%)">
              <div class="h-full rounded-full bg-emerald-500 dark:bg-emerald-400" style="width:${barPct}%"></div>
            </div>
          </div>
        </button>

        ${isOpen ? `
          <div class="border-t border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-950/30 px-3.5 py-3">
            <div class="overflow-x-auto rounded-lg border border-gray-200/80 dark:border-gray-800">
              <table class="w-full text-xs">
                <thead>
                  <tr class="bg-gray-50 dark:bg-gray-900/80 text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 border-b border-gray-200/80 dark:border-gray-800">
                    <th class="text-left py-2 px-3 font-bold">Nguyên vật liệu</th>
                    <th class="text-right py-2 px-3 font-bold whitespace-nowrap">Định lượng / phần</th>
                    <th class="text-right py-2 px-3 font-bold whitespace-nowrap">Đơn giá</th>
                    <th class="text-right py-2 px-3 font-bold whitespace-nowrap">Thành tiền</th>
                    <th class="text-right py-2 px-3 font-bold whitespace-nowrap w-28">Tỷ trọng</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800/80">
                  ${sortedItems.map(it => {
                    const q = formatSmartPortionQty(it.qtyPerPortion, it.unit);
                    const sharePct = costPerPortion > 0 ? Math.round((it.lineCost / costPerPortion) * 1000) / 10 : 0;
                    const barW = Math.max(2, Math.min(100, Math.round(sharePct)));
                    return `
                      <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-900/40">
                        <td class="py-2 px-3">
                          <div class="font-semibold text-gray-900 dark:text-gray-100">${esc(it.ingName)}</div>
                          <div class="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-gray-400">
                            ${it.ingCode ? `<span class="font-mono">${esc(it.ingCode)}</span>` : ''}
                            ${it.group ? `<span class="px-1.5 py-0 rounded bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400">${esc(it.group)}</span>` : ''}
                          </div>
                        </td>
                        <td class="py-2 px-3 text-right whitespace-nowrap">
                          <div class="font-mono font-bold text-gray-900 dark:text-white">${esc(q.primary)}</div>
                          ${q.sub ? `<div class="font-mono text-[10px] text-gray-400">${esc(q.sub)}</div>` : ''}
                        </td>
                        <td class="py-2 px-3 text-right font-mono text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          ${fmtMoney(it.price)} đ<span class="text-[10px] text-gray-400">/${esc(it.unit)}</span>
                        </td>
                        <td class="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          ${fmtMoney(it.lineCost)} đ
                        </td>
                        <td class="py-2 px-3 text-right whitespace-nowrap">
                          <div class="flex items-center justify-end gap-1.5">
                            <div class="w-12 h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                              <div class="h-full rounded-full bg-brand-500" style="width:${barW}%"></div>
                            </div>
                            <span class="font-mono text-[10px] font-semibold text-gray-500 dark:text-gray-400 w-9 text-right">${sharePct}%</span>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
                <tfoot>
                  <tr class="bg-emerald-50/60 dark:bg-emerald-950/25 border-t border-emerald-200/70 dark:border-emerald-800/60 font-bold">
                    <td colspan="3" class="py-2 px-3 text-right text-xs text-gray-700 dark:text-gray-300">Tổng Foodcost / 1 phần</td>
                    <td class="py-2 px-3 text-right font-mono text-xs text-emerald-700 dark:text-emerald-400 whitespace-nowrap">${fmtMoney(costPerPortion)} đ</td>
                    <td class="py-2 px-3 text-right font-mono text-[10px] text-emerald-700 dark:text-emerald-400">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

// ============================================================================
// SUB-TAB 4: CẤU HÌNH RULE GIAO HÀNG (TÙY BIẾN CAO)
// ============================================================================
function startEditingRule(rule: DeliveryRuleProfile | null): void {
  if (rule) {
    gEditingRuleId = rule.is_preset ? null : rule.id;
    gEditingRuleName = rule.is_preset ? `${rule.rule_name} (Tùy chỉnh)` : rule.rule_name;
    gEditingRuleDefault = Boolean(rule.is_default);
    gEditingTrips = JSON.parse(JSON.stringify(rule.trips || []));
  } else {
    gEditingRuleId = null;
    gEditingRuleName = 'Rule giao hàng mới';
    gEditingRuleDefault = true;
    gEditingTrips = [
      { id: 'trip_' + Date.now(), name: 'Chuyến 1', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3', 'Thứ 4'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] }
    ];
  }
  renderRuleEditorForm();
}

function renderRulesSubTab(): void {
  const listEl = document.getElementById('bomRulesSavedList');
  if (listEl) {
    if (!gBomRules.length) {
      listEl.innerHTML = `<span class="text-xs text-gray-400">Chưa có bộ Rule nào.</span>`;
    } else {
      listEl.innerHTML = gBomRules.map(r => {
        const isEditing = (gEditingRuleId && gEditingRuleId === r.id) || (!gEditingRuleId && r.id === gActiveRuleId);
        return `
        <div class="inline-flex items-center gap-1 rounded-xl border transition-all ${isEditing ? 'border-brand-500 bg-brand-500 text-white shadow-xs' : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 text-gray-700 dark:text-gray-200 hover:border-brand-400'}">
          <button type="button" onclick="editBomDeliveryRule('${esc(r.id)}')" class="px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
            <span>${esc(r.rule_name)}</span>
            ${r.is_default ? `<span class="text-[10px] ${isEditing ? 'text-amber-200' : 'text-emerald-600 dark:text-emerald-400'}">★</span>` : ''}
            <span class="text-[10px] opacity-75">(${r.trips.length} chuyến)</span>
          </button>
          ${!r.is_preset ? `<button type="button" onclick="deleteBomDeliveryRule('${esc(r.id)}')" title="Xóa Rule này" class="pr-2.5 pl-1 py-1.5 text-xs opacity-70 hover:opacity-100 cursor-pointer">×</button>` : ''}
        </div>
      `;
      }).join('');
    }
  }

  if (!gEditingTrips.length) {
    startEditingRule(getActiveRule());
  } else {
    renderRuleEditorForm();
  }
}

function renderRuleTimelinePreview(): void {
  const el = document.getElementById('bomRuleTimelinePreview');
  if (!el) return;
  const shortDayMap: Record<string, string> = {
    'Thứ 2': 'T2', 'Thứ 3': 'T3', 'Thứ 4': 'T4', 'Thứ 5': 'T5', 'Thứ 6': 'T6', 'Thứ 7': 'T7', 'Chủ nhật': 'CN'
  };
  el.innerHTML = DAYS_OF_WEEK.map(day => {
    const delivering = gEditingTrips.map((t, i) => ({ t, i })).filter(({ t }) => t.deliveryDay === day);
    const covering = gEditingTrips.map((t, i) => ({ t, i })).filter(({ t }) => (t.coverDays || []).includes(day));
    const isWeekday = !['Thứ 7', 'Chủ nhật'].includes(day);
    const missing = isWeekday && covering.length === 0;

    return `
      <div class="rounded-lg border px-2 py-1.5 text-center space-y-1 ${missing ? 'border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20' : 'border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50'}">
        <div class="text-[11px] font-bold text-gray-800 dark:text-gray-200 flex items-center justify-center gap-1">
          <span>${shortDayMap[day] || day}</span>
          ${delivering.length ? `<span class="text-[10px] text-brand-600 dark:text-brand-400" title="Có xe giao hàng">🚚</span>` : ''}
        </div>
        <div class="flex flex-wrap items-center justify-center gap-0.5 min-h-[18px]">
          ${covering.length ? covering.map(({ i }) => {
            const acc = TRIP_ACCENTS[i % TRIP_ACCENTS.length];
            return `<span class="px-1.5 py-0.2 rounded text-[10px] font-bold ${acc.pill}">C${i + 1}</span>`;
          }).join('') : `<span class="text-[10px] ${missing ? 'text-amber-600 font-bold' : 'text-gray-400'}">${missing ? 'Thiếu' : '—'}</span>`}
        </div>
      </div>
    `;
  }).join('');
}

function renderRuleEditorForm(): void {
  const nameEl = document.getElementById('bomRuleNameInput') as HTMLInputElement | null;
  const defEl = document.getElementById('bomRuleDefaultCheck') as HTMLInputElement | null;
  if (nameEl && document.activeElement !== nameEl) nameEl.value = gEditingRuleName;
  if (defEl) defEl.checked = gEditingRuleDefault;

  renderRuleTimelinePreview();

  const allGroups = getAllIngredientGroups();
  const groupMetaMap = new Map(gBomItemGroups.map(g => [g.group_name.toLowerCase(), g]));
  const container = document.getElementById('bomRuleTripsEditor');
  if (!container) return;

  // Bind delegated click handler once
  if (!(container as any)._bomDelegatedBound) {
    (container as any)._bomDelegatedBound = true;
    container.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest('button[data-bom-action]') as HTMLButtonElement | null;
      if (!btn) return;
      ev.preventDefault();
      const action = btn.dataset.bomAction || '';
      const idx = Number(btn.dataset.tripIdx);
      const val = btn.dataset.val || '';
      if (!Number.isFinite(idx)) return;
      if (action === 'toggle-day') toggleBomTripDay(idx, val);
      else if (action === 'quick-days') setBomTripQuickDays(idx, val);
      else if (action === 'toggle-shift') toggleBomTripShift(idx, val);
      else if (action === 'toggle-group') toggleBomTripGroup(idx, val);
      else if (action === 'toggle-group-picker') {
        if (gExpandedTripGroupPicker.has(idx)) gExpandedTripGroupPicker.delete(idx);
        else gExpandedTripGroupPicker.add(idx);
        renderRuleEditorForm();
      }
      else if (action === 'select-source') selectBomTripGroupsBySource(idx, val);
      else if (action === 'clear-groups') {
        gExpandedTripGroupPicker.delete(idx);
        clearBomTripGroups(idx);
      }
      else if (action === 'duplicate-trip') duplicateBomTripRow(idx);
      else if (action === 'remove-trip') removeBomTripRow(idx);
    });
  }

  const leftBorders = ['border-l-emerald-500', 'border-l-blue-500', 'border-l-violet-500', 'border-l-amber-500', 'border-l-rose-500'];
  const shortDayMap: Record<string, string> = {
    'Thứ 2': 'T2', 'Thứ 3': 'T3', 'Thứ 4': 'T4', 'Thứ 5': 'T5', 'Thứ 6': 'T6', 'Thứ 7': 'T7', 'Chủ nhật': 'CN'
  };

  container.innerHTML = gEditingTrips.map((trip, idx) => {
    const acc = TRIP_ACCENTS[idx % TRIP_ACCENTS.length];
    const leftCls = leftBorders[idx % leftBorders.length];
    const coverDays = Array.isArray(trip.coverDays) ? trip.coverDays : [];
    const coverShifts = Array.isArray(trip.coverShifts) ? trip.coverShifts : [];
    const itemGroups = Array.isArray(trip.itemGroups) ? trip.itemGroups : [];
    const isAllGroups = itemGroups.length === 0;
    const showGroupPicker = !isAllGroups || gExpandedTripGroupPicker.has(idx);

    return `
    <div class="rounded-xl border border-gray-200 dark:border-gray-800 border-l-4 ${leftCls} bg-white dark:bg-gray-900/60 p-3.5 space-y-2.5">
      <!-- Hàng 1: Tên chuyến + Ngày xe giao + Nhân bản / Xóa -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold ${acc.pill} shrink-0">C${idx + 1}</span>
          <input type="text" value="${esc(trip.name)}" oninput="updateBomTripField(${idx}, 'name', this.value)"
            placeholder="Tên chuyến..."
            class="input-field py-1 text-xs font-bold flex-1 min-w-[160px]">
          <div class="flex items-center gap-1.5 text-xs">
            <span class="text-gray-500 whitespace-nowrap">Giao:</span>
            <select onchange="updateBomTripField(${idx}, 'deliveryDay', this.value)" class="input-field py-1 text-xs font-bold">
              ${DAYS_OF_WEEK.map(d => `<option value="${esc(d)}" ${trip.deliveryDay === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-bom-action="duplicate-trip" data-trip-idx="${idx}" class="px-2 py-1 rounded-lg text-[11px] text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer" title="Nhân bản chuyến">Nhân bản</button>
          ${gEditingTrips.length > 1 ? `<button type="button" data-bom-action="remove-trip" data-trip-idx="${idx}" class="px-2 py-1 rounded-lg text-[11px] text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer">Xóa</button>` : ''}
        </div>
      </div>

      <!-- Hàng 2: Ngày nấu + Bữa áp dụng (cùng 1 hàng gọn gàng) -->
      <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-semibold text-gray-500 mr-0.5">Dùng cho:</span>
          ${DAYS_OF_WEEK.map(d => {
            const on = coverDays.includes(d);
            return `<button type="button" data-bom-action="toggle-day" data-trip-idx="${idx}" data-val="${esc(d)}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${on ? 'bg-brand-500 text-white border-brand-500' : 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-brand-400'}">${shortDayMap[d] || d}</button>`;
          }).join('')}
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-semibold text-gray-500 mr-0.5">Bữa:</span>
          ${SHIFTS_OF_DAY.map(s => {
            const on = !coverShifts.length || coverShifts.includes(s);
            return `<button type="button" data-bom-action="toggle-shift" data-trip-idx="${idx}" data-val="${esc(s)}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-all ${on ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-gray-50 dark:bg-gray-800 text-gray-500 border-gray-200 dark:border-gray-700 hover:border-emerald-400'}">${esc(s)}</button>`;
          }).join('')}
        </div>
      </div>

      <!-- Hàng 3: Nhóm NVL áp dụng (mặc định thu gọn 1 dòng nếu là Tất cả nhóm) -->
      ${allGroups.length ? `
      <div class="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-[11px]">
            <span class="font-semibold text-gray-500">Nhóm NVL:</span>
            ${isAllGroups
              ? `<span class="font-bold text-emerald-700 dark:text-emerald-400">Tất cả nhóm</span>`
              : `<span class="font-bold text-indigo-700 dark:text-indigo-300">${itemGroups.length} nhóm đã chọn</span>`}
          </div>
          <div class="flex items-center gap-1.5 text-[11px]">
            ${showGroupPicker ? `
              <button type="button" data-bom-action="select-source" data-trip-idx="${idx}" data-val="BTT" class="px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 hover:bg-indigo-50 text-indigo-700 dark:text-indigo-300 font-semibold cursor-pointer">+ BTT</button>
              <button type="button" data-bom-action="select-source" data-trip-idx="${idx}" data-val="MUA_NGOAI" class="px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 hover:bg-amber-50 text-amber-700 dark:text-amber-300 font-semibold cursor-pointer">+ Mua ngoài</button>
              <button type="button" data-bom-action="select-source" data-trip-idx="${idx}" data-val="SITE_TU_MUA" class="px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 hover:bg-emerald-50 text-emerald-700 dark:text-emerald-300 font-semibold cursor-pointer">+ Site tự mua</button>
              <button type="button" data-bom-action="clear-groups" data-trip-idx="${idx}" class="px-2 py-0.5 rounded text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold cursor-pointer">Dùng tất cả</button>
            ` : `
              <button type="button" data-bom-action="toggle-group-picker" data-trip-idx="${idx}" class="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline cursor-pointer">Lọc theo nhóm NVL ▾</button>
            `}
          </div>
        </div>
        ${showGroupPicker ? `
        <div class="flex flex-wrap gap-1.5">
          ${allGroups.map(g => {
            const on = itemGroups.includes(g);
            const meta = groupMetaMap.get(g.toLowerCase());
            const dotCls = MASTER_GROUP_COLORS[meta?.color_tag || 'indigo']?.dot || 'bg-indigo-500';
            return `<button type="button" data-bom-action="toggle-group" data-trip-idx="${idx}" data-val="${esc(g)}" class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border cursor-pointer transition-all ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-indigo-400'}">
              <span class="w-1.5 h-1.5 rounded-full ${on ? 'bg-white' : dotCls} shrink-0"></span>
              <span>${esc(g)}</span>
            </button>`;
          }).join('')}
        </div>` : ''}
      </div>` : ''}
    </div>
  `;
  }).join('');

  // Coverage validation banner
  const covEl = document.getElementById('bomRuleCoverageInfo');
  if (covEl) {
    const covered = new Set<string>();
    gEditingTrips.forEach(t => (t.coverDays || []).forEach(d => covered.add(d)));
    const missing = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6'].filter(d => !covered.has(d));
    if (missing.length) {
      covEl.innerHTML = `<span class="text-amber-700 dark:text-amber-300 font-semibold">⚠️ Thiếu: ${missing.map(d => shortDayMap[d] || d).join(', ')}</span>`;
    } else {
      covEl.innerHTML = `<span class="text-emerald-700 dark:text-emerald-400 font-semibold">✓ Đủ T2 → T6 (${gEditingTrips.length} chuyến)</span>`;
    }
  }
}

// ============================================================================
// MASTER DATA NHÓM DANH MỤC NGUYÊN VẬT LIỆU
// ============================================================================
function renderMasterGroupColorSwatches(): void {
  const wrap = document.getElementById('bomGroupColorSwatches');
  if (!wrap) return;
  wrap.innerHTML = Object.entries(MASTER_GROUP_COLORS).map(([key, info]) => {
    const active = gEditingMasterGroupColor === key;
    return `<button type="button" onclick="selectBomMasterGroupColor('${key}')" title="${info.label}" class="w-6 h-6 rounded-full ${info.dot} cursor-pointer transition-all flex items-center justify-center ${active ? 'ring-2 ring-offset-2 ring-gray-900 dark:ring-white scale-110' : 'opacity-75 hover:opacity-100'}">${active ? '<span class="text-[10px] text-white font-bold">✓</span>' : ''}</button>`;
  }).join('');
}

export function selectBomMasterGroupColor(colorKey: string): void {
  gEditingMasterGroupColor = colorKey;
  renderMasterGroupColorSwatches();
}

export function filterBomMasterGroupSource(src: string): void {
  gMasterGroupSourceFilter = src || 'ALL';
  const wrap = document.getElementById('bomMasterGroupSourceFilters');
  if (wrap) {
    wrap.querySelectorAll('button[data-src]').forEach(btn => {
      const b = btn as HTMLButtonElement;
      const isActive = b.dataset.src === gMasterGroupSourceFilter;
      b.className = isActive
        ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-500 text-white shadow-xs cursor-pointer'
        : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 cursor-pointer';
    });
  }
  renderBomMasterGroupsSubTab();
}

export function openBomMasterGroupForm(groupId?: number): void {
  const card = document.getElementById('bomGroupFormCard');
  const titleEl = document.getElementById('bomGroupFormTitle');
  const nameEl = document.getElementById('bomGroupNameInput') as HTMLInputElement | null;
  const srcEl = document.getElementById('bomGroupSourceSelect') as HTMLSelectElement | null;
  const orderEl = document.getElementById('bomGroupOrderInput') as HTMLInputElement | null;
  const notesEl = document.getElementById('bomGroupNotesInput') as HTMLInputElement | null;
  const activeEl = document.getElementById('bomGroupActiveCheck') as HTMLInputElement | null;

  const existing = groupId ? gBomItemGroups.find(g => g.id === groupId) : null;
  if (existing) {
    gEditingMasterGroupId = existing.id;
    gEditingMasterGroupColor = existing.color_tag || 'indigo';
    if (titleEl) titleEl.textContent = `✏️ Chỉnh sửa nhóm NVL: ${existing.group_name}`;
    if (nameEl) nameEl.value = existing.group_name;
    if (srcEl) srcEl.value = existing.source_type || 'BTT';
    if (orderEl) orderEl.value = String(existing.sort_order || 10);
    if (notesEl) notesEl.value = existing.notes || '';
    if (activeEl) activeEl.checked = existing.is_active !== false;
  } else {
    gEditingMasterGroupId = null;
    gEditingMasterGroupColor = 'indigo';
    if (titleEl) titleEl.textContent = '➕ Thêm nhóm nguyên vật liệu mới';
    if (nameEl) nameEl.value = '';
    if (srcEl) srcEl.value = 'BTT';
    if (orderEl) orderEl.value = String(gBomItemGroups.length + 1);
    if (notesEl) notesEl.value = '';
    if (activeEl) activeEl.checked = true;
  }
  renderMasterGroupColorSwatches();
  card?.classList.remove('hidden');
  setTimeout(() => nameEl?.focus(), 40);
}

export function closeBomMasterGroupForm(): void {
  gEditingMasterGroupId = null;
  document.getElementById('bomGroupFormCard')?.classList.add('hidden');
}

interface BomGroupNvlItem {
  key: string;
  code: string;
  name: string;
  unit: string;
  unitPrice: number;
  weekCount: number;
}

function getBomItemsGroupedMap(): Map<string, BomGroupNvlItem[]> {
  const perGroup = new Map<string, Map<string, { code: string; name: string; unit: string; unitPrice: number; weeks: Set<string> }>>();
  const register = (groupRaw: string, codeRaw: string, nameRaw: string, unitRaw: string, priceRaw: number, weekCode: string) => {
    const gName = String(groupRaw || '').trim();
    const name = String(nameRaw || '').trim();
    const code = String(codeRaw || '').trim();
    if (!gName || (!name && !code)) return;
    const gKey = gName.toLowerCase();
    if (!perGroup.has(gKey)) perGroup.set(gKey, new Map());
    const map = perGroup.get(gKey)!;
    const itemKey = (code || name).toLowerCase();
    const cur = map.get(itemKey);
    if (cur) {
      if (!cur.code && code) cur.code = code;
      if (!cur.unit && unitRaw) cur.unit = unitRaw;
      if (!cur.unitPrice && priceRaw) cur.unitPrice = priceRaw;
      cur.weeks.add(weekCode);
    } else {
      map.set(itemKey, {
        code,
        name: name || code,
        unit: unitRaw || '',
        unitPrice: Number(priceRaw) || 0,
        weeks: new Set([weekCode])
      });
    }
  };

  for (const wk of gBomWeeks) {
    (wk.ingredients || []).forEach(i => register(i.group, i.code, i.name, i.unit, i.price, wk.week_code));
    (wk.dishes || []).forEach(d => {
      (d.items || []).forEach(it => register(it.group, it.ingCode, it.ingName, it.unit, it.price, wk.week_code));
    });
  }

  const out = new Map<string, BomGroupNvlItem[]>();
  perGroup.forEach((m, gKey) => {
    const list: BomGroupNvlItem[] = [];
    m.forEach((v, k) => {
      list.push({
        key: k,
        code: v.code,
        name: v.name,
        unit: v.unit,
        unitPrice: v.unitPrice,
        weekCount: v.weeks.size
      });
    });
    list.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    out.set(gKey, list);
  });
  return out;
}

export function selectBomMasterGroup(groupName: string): void {
  gSelectedMasterGroupName = groupName;
  gSelectedGroupItemKeys.clear();
  const searchEl = document.getElementById('bomGroupItemsSearchInput') as HTMLInputElement | null;
  if (searchEl) searchEl.value = '';
  renderBomMasterGroupsSubTab();
  renderBomGroupItemsPanel();
  setTimeout(() => {
    document.getElementById('bomGroupItemsPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, 40);
}

export function closeBomGroupItemsPanel(): void {
  gSelectedMasterGroupName = '';
  gSelectedGroupItemKeys.clear();
  document.getElementById('bomGroupItemsPanel')?.classList.add('hidden');
  renderBomMasterGroupsSubTab();
}

export function renderBomGroupItemsPanel(): void {
  const panel = document.getElementById('bomGroupItemsPanel');
  if (!panel) return;
  if (!gSelectedMasterGroupName) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');

  const groupedMap = getBomItemsGroupedMap();
  const allItems = groupedMap.get(gSelectedMasterGroupName.toLowerCase()) || [];
  const q = ((document.getElementById('bomGroupItemsSearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  const visibleItems = q
    ? allItems.filter(it => it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q))
    : allItems;

  const titleEl = document.getElementById('bomGroupItemsTitle');
  const countBadge = document.getElementById('bomGroupItemsCountBadge');
  if (titleEl) titleEl.textContent = `Danh sách NVL thuộc nhóm: ${gSelectedMasterGroupName}`;
  if (countBadge) countBadge.textContent = `${allItems.length} NVL`;

  const otherGroups = gBomItemGroups
    .map(g => g.group_name)
    .filter(n => n.toLowerCase() !== gSelectedMasterGroupName.toLowerCase());

  const bulkSel = document.getElementById('bomGroupBulkTargetSelect') as HTMLSelectElement | null;
  if (bulkSel) {
    const prevVal = bulkSel.value;
    bulkSel.innerHTML = otherGroups.length
      ? otherGroups.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')
      : `<option value="">— Chưa có nhóm khác —</option>`;
    if (prevVal && otherGroups.includes(prevVal)) bulkSel.value = prevVal;
  }

  const selCount = visibleItems.filter(it => gSelectedGroupItemKeys.has(it.key)).length;
  const selLabel = document.getElementById('bomGroupSelectedItemsLabel');
  if (selLabel) selLabel.textContent = `Chọn tất cả (${selCount} đã chọn)`;
  const selAllChk = document.getElementById('bomGroupItemsSelectAllChk') as HTMLInputElement | null;
  if (selAllChk) selAllChk.checked = visibleItems.length > 0 && selCount === visibleItems.length;

  const tbody = document.getElementById('bomGroupItemsBody');
  if (!tbody) return;

  if (!visibleItems.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-6 text-gray-400">${allItems.length === 0 ? 'Chưa có nguyên vật liệu nào thuộc nhóm này trong các tuần BOM đã import.' : 'Không tìm thấy NVL phù hợp với từ khóa.'}</td></tr>`;
    return;
  }

  const targetOptsHtml = otherGroups.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');

  tbody.innerHTML = visibleItems.map((it, idx) => {
    const checked = gSelectedGroupItemKeys.has(it.key);
    return `
      <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/40 ${checked ? 'bg-brand-50/40 dark:bg-brand-950/20' : ''}">
        <td class="text-center">
          <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleBomGroupItemSelect('${esc(it.key)}', this.checked)" class="w-4 h-4 rounded border-gray-300 text-brand-500 cursor-pointer">
        </td>
        <td class="font-mono text-[11px] text-gray-500">${esc(it.code || '—')}</td>
        <td class="font-semibold text-gray-900 dark:text-white">${esc(it.name)}</td>
        <td class="text-center text-gray-600 dark:text-gray-300">${esc(it.unit || '—')}</td>
        <td class="text-right font-mono text-gray-700 dark:text-gray-200">${it.unitPrice ? fmtMoney(it.unitPrice) + ' đ' : '—'}</td>
        <td class="text-center text-[11px] text-gray-500">${it.weekCount}/${gBomWeeks.length} tuần</td>
        <td class="text-center">
          ${otherGroups.length ? `
          <div class="inline-flex items-center gap-1">
            <select id="bomSingleMoveSel_${idx}" class="input-field py-0.5 text-[11px] max-w-[140px]">${targetOptsHtml}</select>
            <button type="button" onclick="moveSingleBomGroupItem('${esc(it.code)}', '${esc(it.name)}', ${idx})" class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 cursor-pointer shrink-0">Chuyển</button>
          </div>` : `<span class="text-gray-400">—</span>`}
        </td>
      </tr>
    `;
  }).join('');

  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: panel });
}

export function toggleBomGroupItemSelect(itemKey: string, checked: boolean): void {
  if (checked) gSelectedGroupItemKeys.add(itemKey);
  else gSelectedGroupItemKeys.delete(itemKey);
  renderBomGroupItemsPanel();
}

export function toggleSelectAllBomGroupItems(checked: boolean): void {
  if (!gSelectedMasterGroupName) return;
  const groupedMap = getBomItemsGroupedMap();
  const allItems = groupedMap.get(gSelectedMasterGroupName.toLowerCase()) || [];
  const q = ((document.getElementById('bomGroupItemsSearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  const visibleItems = q
    ? allItems.filter(it => it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q))
    : allItems;
  visibleItems.forEach(it => {
    if (checked) gSelectedGroupItemKeys.add(it.key);
    else gSelectedGroupItemKeys.delete(it.key);
  });
  renderBomGroupItemsPanel();
}

async function performMoveBomItems(items: Array<{ code: string; name: string }>, targetGroup: string, btnId?: string): Promise<void> {
  if (!targetGroup) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn nhóm NVL đích!', 'warning');
    return;
  }
  if (!items.length) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn ít nhất 1 NVL để chuyển!', 'warning');
    return;
  }
  const run = async () => {
    try {
      const resp = await fetch('/api/bom-planner/groups/move-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site_code: gBomSiteCode || getSelectedSiteCode(),
          target_group: targetGroup,
          items
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || 'Chuyển nhóm NVL thất bại');
      gSelectedGroupItemKeys.clear();
      if (typeof showToast === 'function') showToast(json.message || 'Đã chuyển nhóm NVL thành công!', 'success');
      await loadBomPlannerState(true);
      renderBomGroupItemsPanel();
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi chuyển nhóm: ' + (err?.message || err), 'error');
    }
  };
  if (btnId) await withButtonLoading(btnId, 'Đang chuyển...', run);
  else await run();
}

export async function moveSingleBomGroupItem(code: string, name: string, rowIdx: number): Promise<void> {
  const sel = document.getElementById(`bomSingleMoveSel_${rowIdx}`) as HTMLSelectElement | null;
  const targetGroup = sel?.value || '';
  await performMoveBomItems([{ code, name }], targetGroup);
}

export async function executeBulkMoveBomGroupItems(): Promise<void> {
  if (!gSelectedMasterGroupName) return;
  const groupedMap = getBomItemsGroupedMap();
  const allItems = groupedMap.get(gSelectedMasterGroupName.toLowerCase()) || [];
  const selected = allItems
    .filter(it => gSelectedGroupItemKeys.has(it.key))
    .map(it => ({ code: it.code, name: it.name }));
  const targetGroup = (document.getElementById('bomGroupBulkTargetSelect') as HTMLSelectElement | null)?.value || '';
  await performMoveBomItems(selected, targetGroup, 'btnBomBulkMoveItems');
}

export function renderBomMasterGroupsSubTab(): void {
  const tbody = document.getElementById('bomMasterGroupsBody');
  if (!tbody) return;
  const q = ((document.getElementById('bomMasterGroupSearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  const groupedMap = getBomItemsGroupedMap();

  const rows = gBomItemGroups.filter(g => {
    if (gMasterGroupSourceFilter !== 'ALL' && g.source_type !== gMasterGroupSourceFilter) return false;
    if (q && !g.group_name.toLowerCase().includes(q) && !(g.notes || '').toLowerCase().includes(q)) return false;
    return true;
  });

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-gray-400">Không tìm thấy nhóm NVL nào phù hợp. Bấm <b>+ Thêm nhóm NVL mới</b> hoặc <b>Đồng bộ từ BOM</b>.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((g, idx) => {
    const srcMeta = MASTER_GROUP_SOURCES[g.source_type] || MASTER_GROUP_SOURCES.KHAC;
    const dotCls = MASTER_GROUP_COLORS[g.color_tag || 'indigo']?.dot || 'bg-indigo-500';
    const itemCount = (groupedMap.get(g.group_name.toLowerCase()) || []).length;
    const isSelected = gSelectedMasterGroupName.toLowerCase() === g.group_name.toLowerCase();
    return `
      <tr onclick="selectBomMasterGroup('${esc(g.group_name)}')" class="cursor-pointer transition-colors ${isSelected ? 'bg-brand-50/70 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-300 dark:ring-brand-800' : 'hover:bg-gray-50/80 dark:hover:bg-gray-800/30'} ${g.is_active === false ? 'opacity-55' : ''}">
        <td class="text-center font-mono text-gray-400">${idx + 1}</td>
        <td>
          <div class="flex items-center gap-2">
            <span class="w-3 h-3 rounded-full ${dotCls} shrink-0 shadow-xs"></span>
            <span class="font-bold ${isSelected ? 'text-brand-700 dark:text-brand-300' : 'text-gray-900 dark:text-white'}">${esc(g.group_name)}</span>
            ${isSelected ? '<span class="text-[10px] font-bold text-brand-600 dark:text-brand-400">● Đang xem</span>' : ''}
          </div>
        </td>
        <td class="text-center">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${itemCount > 0 ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'bg-gray-100 text-gray-400 dark:bg-gray-800'}">${itemCount} NVL</span>
        </td>
        <td>
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${srcMeta.cls}">${srcMeta.label}</span>
        </td>
        <td class="text-gray-600 dark:text-gray-400">${esc(g.notes || '—')}</td>
        <td class="text-center" onclick="event.stopPropagation()">
          <button type="button" onclick="toggleBomMasterGroupActive(${g.id})" class="px-2.5 py-0.5 rounded-full text-[11px] font-bold cursor-pointer transition-all ${g.is_active !== false ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 hover:bg-emerald-200' : 'bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400 hover:bg-gray-300'}">
            ${g.is_active !== false ? '● Đang dùng' : '○ Tạm ẩn'}
          </button>
        </td>
        <td class="text-center" onclick="event.stopPropagation()">
          <div class="inline-flex items-center gap-1">
            <button type="button" onclick="openBomMasterGroupForm(${g.id})" class="px-2 py-1 rounded-lg text-[11px] font-semibold border border-gray-200 dark:border-gray-700 hover:border-brand-500 hover:text-brand-600 cursor-pointer">Sửa</button>
            <button type="button" onclick="deleteBomMasterGroup(${g.id})" class="px-2 py-1 rounded-lg text-[11px] font-semibold border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer">Xóa</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (gSelectedMasterGroupName) {
    renderBomGroupItemsPanel();
  }
}

export async function saveBomMasterGroup(): Promise<void> {
  const name = ((document.getElementById('bomGroupNameInput') as HTMLInputElement | null)?.value || '').trim();
  const sourceType = ((document.getElementById('bomGroupSourceSelect') as HTMLSelectElement | null)?.value || 'BTT').trim();
  const sortOrder = Number((document.getElementById('bomGroupOrderInput') as HTMLInputElement | null)?.value) || 10;
  const notes = ((document.getElementById('bomGroupNotesInput') as HTMLInputElement | null)?.value || '').trim();
  const isActive = Boolean((document.getElementById('bomGroupActiveCheck') as HTMLInputElement | null)?.checked);

  if (!name) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập tên nhóm nguyên vật liệu!', 'warning');
    return;
  }

  await withButtonLoading('btnBomSaveMasterGroup', 'Đang lưu...', async () => {
    try {
      const resp = await fetch('/api/bom-planner/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: gEditingMasterGroupId,
          site_code: gBomSiteCode || getSelectedSiteCode(),
          group_name: name,
          source_type: sourceType,
          color_tag: gEditingMasterGroupColor,
          sort_order: sortOrder,
          is_active: isActive,
          notes
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || 'Lưu nhóm NVL thất bại');
      closeBomMasterGroupForm();
      if (typeof showToast === 'function') showToast(json.message || 'Đã lưu nhóm NVL!', 'success');
      await loadBomPlannerState(true);
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi lưu nhóm NVL: ' + (err?.message || err), 'error');
    }
  });
}

export async function toggleBomMasterGroupActive(groupId: number): Promise<void> {
  const g = gBomItemGroups.find(x => x.id === groupId);
  if (!g) return;
  try {
    const resp = await fetch('/api/bom-planner/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: g.id,
        site_code: gBomSiteCode || getSelectedSiteCode(),
        group_name: g.group_name,
        source_type: g.source_type,
        color_tag: g.color_tag,
        sort_order: g.sort_order,
        is_active: !g.is_active,
        notes: g.notes
      })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Cập nhật thất bại');
    g.is_active = !g.is_active;
    renderBomMasterGroupsSubTab();
    renderRuleEditorForm();
    if (typeof showToast === 'function') showToast(`Đã ${g.is_active ? 'bật' : 'tạm ẩn'} nhóm "${g.group_name}"!`, 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi cập nhật: ' + (err?.message || err), 'error');
  }
}

export function deleteBomMasterGroup(groupId: number): void {
  const g = gBomItemGroups.find(x => x.id === groupId);
  const label = g?.group_name || `#${groupId}`;
  gPendingBomDeleteAction = { type: 'group', id: groupId, label };
  openBomDeleteModal(
    'Xác nhận xóa nhóm NVL',
    `Bạn có chắc chắn muốn xóa nhóm nguyên vật liệu này khỏi Master Data của site ${gBomSiteCode}?`,
    [label]
  );
}

export async function syncBomMasterGroupsFromBom(): Promise<void> {
  await withButtonLoading('btnBomSyncGroupsFromBom', 'Đang đồng bộ...', async () => {
    try {
      const resp = await fetch('/api/bom-planner/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync_from_bom',
          site_code: gBomSiteCode || getSelectedSiteCode()
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || 'Đồng bộ thất bại');
      if (typeof showToast === 'function') showToast(json.message || 'Đã đồng bộ nhóm NVL từ BOM!', 'success');
      await loadBomPlannerState(true);
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi đồng bộ: ' + (err?.message || err), 'error');
    }
  });
}

// ============================================================================
// USER ACTIONS (BOUND TO WINDOW)
// ============================================================================
export function onBomWeekChange(weekCode: string): void {
  gActiveWeekCode = weekCode;
  syncPlanForActiveWeek();
  renderAllSelectors();
  renderActiveSubTab();
  renderBomConfigSubTab();
}

export function onBomRuleChange(ruleId: string): void {
  gActiveRuleId = ruleId;
  gActiveOrderTripFilter = 'ALL';
  renderOrderOutputTable();
}

export function onBomBufferChange(val: string): void {
  gBufferPct = Math.max(0, Math.min(100, Number(val) || 0));
  renderOrderOutputTable();
}

export function onBomStartDateChange(val: string): void {
  gStartDate = val;
}

export function onBomShiftPortionInput(day: string, shift: string, val: string): void {
  const n = Math.max(0, Number(val) || 0);
  gPortions[`${day}|${shift}`] = n;
  // Clear per-dish overrides for this cell so shift-level input applies cleanly
  const prefix = `${day}|${shift}|`;
  Object.keys(gPortions).forEach(k => { if (k.startsWith(prefix)) delete gPortions[k]; });
  renderOrderOutputTable();
}

export function onBomDishPortionInput(day: string, shift: string, dishName: string, val: string): void {
  gPortions[`${day}|${shift}|${dishName}`] = Math.max(0, Number(val) || 0);
  renderOrderOutputTable();
}

export function quickFillBomShift(shift: string): void {
  gQuickFillTargetShift = shift;
  const modal = document.getElementById('bomQuickFillModal');
  const titleEl = document.getElementById('bomQuickFillTitle');
  const descEl = document.getElementById('bomQuickFillDesc');
  const inputEl = document.getElementById('bomQuickFillInput') as HTMLInputElement | null;
  if (titleEl) titleEl.textContent = `Điền nhanh số phần — Bữa ${shift}`;
  if (descEl) descEl.textContent = `Nhập số suất ăn để tự động điền cho tất cả các ngày có phục vụ bữa ${shift} trong tuần này.`;
  if (inputEl) {
    const week = getActiveWeek();
    const existingVal = week
      ? DAYS_OF_WEEK.map(d => gPortions[`${d}|${shift}`]).find(v => Number(v) > 0)
      : undefined;
    inputEl.value = existingVal ? String(existingVal) : '';
  }
  modal?.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons && modal) lucide.createIcons({ root: modal });
  setTimeout(() => { inputEl?.focus(); inputEl?.select(); }, 40);
}

export function setBomQuickFillValue(val: number): void {
  const inputEl = document.getElementById('bomQuickFillInput') as HTMLInputElement | null;
  if (inputEl) {
    inputEl.value = String(val);
    inputEl.focus();
  }
}

export function closeBomQuickFillModal(): void {
  gQuickFillTargetShift = '';
  document.getElementById('bomQuickFillModal')?.classList.add('hidden');
}

export function applyBomQuickFillModal(): void {
  const shift = gQuickFillTargetShift;
  const inputEl = document.getElementById('bomQuickFillInput') as HTMLInputElement | null;
  const week = getActiveWeek();
  if (!shift || !week) {
    closeBomQuickFillModal();
    return;
  }
  const n = Math.max(0, Number(inputEl?.value) || 0);
  DAYS_OF_WEEK.forEach(d => {
    if (week.menu.some(m => m.day === d && m.shift === shift)) {
      gPortions[`${d}|${shift}`] = n;
      const prefix = `${d}|${shift}|`;
      Object.keys(gPortions).forEach(k => { if (k.startsWith(prefix)) delete gPortions[k]; });
    }
  });
  closeBomQuickFillModal();
  renderOrderSubTab();
  if (typeof showToast === 'function') showToast(`Đã điền ${n.toLocaleString('vi-VN')} phần cho cả tuần bữa ${shift}!`, 'success');
}

export function toggleBomExpandPerDish(): void {
  gOrderExpandPerDish = !gOrderExpandPerDish;
  const btn = document.getElementById('btnBomToggleExpandDish');
  if (btn) btn.textContent = gOrderExpandPerDish ? 'Thu gọn theo Bữa' : 'Chỉnh lẻ từng món';
  renderOrderSubTab();
}

export function selectBomOrderTripFilter(tripId: string): void {
  gActiveOrderTripFilter = tripId;
  renderOrderOutputTable();
}

export function onBomOrderGroupFilterChange(val: string): void {
  gActiveOrderGroupFilter = val;
  renderOrderOutputTable();
}

export async function saveBomPortionPlan(): Promise<void> {
  const week = getActiveWeek();
  if (!week) return;
  await withButtonLoading('btnBomSavePlan', 'Đang lưu...', async () => {
    try {
      const resp = await fetch('/api/bom-planner/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site_code: gBomSiteCode,
          week_code: week.week_code,
          start_date: gStartDate,
          buffer_pct: gBufferPct,
          rule_id: gActiveRuleId,
          portions: gPortions
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || 'Lưu thất bại');
      const idx = gBomPlans.findIndex(p => p.week_code === week.week_code);
      const rec: SavedPlanRecord = { site_code: gBomSiteCode, week_code: week.week_code, start_date: gStartDate, buffer_pct: gBufferPct, rule_id: gActiveRuleId, portions: { ...gPortions } };
      if (idx >= 0) gBomPlans[idx] = rec; else gBomPlans.push(rec);

      // Đồng thời lưu bản ghi vào Lịch sử đặt hàng (kèm chi tiết số lượng từng món từng ngày)
      const snap = buildCurrentBomHistorySnapshot(week);
      if (snap.summaryRows.length > 0) {
        const histResp = await fetch('/api/bom-planner/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            site_code: gBomSiteCode,
            week_code: week.week_code,
            week_label: week.week_label || week.week_code,
            start_date: gStartDate,
            buffer_pct: gBufferPct,
            rule_name: snap.rule?.rule_name || 'Mặc định',
            total_portions: snap.totalPortions,
            total_items: snap.summaryRows.length,
            total_amount: snap.totalAmount,
            dish_details: snap.dishDetails,
            items: snap.summaryRows,
            trips: snap.tripExports
          })
        });
        const histJson = await histResp.json().catch(() => ({}));
        if (histResp.ok && histJson.success) {
          gLastSavedHistoryHash = snap.hash;
          // Reset số phần ăn các ngày về 0 sau khi đã lưu xong vào lịch sử
          gPortions = {};
          const pIdx = gBomPlans.findIndex(p => p.week_code === week.week_code);
          if (pIdx >= 0) gBomPlans[pIdx].portions = {};
          renderOrderSubTab();
          if (typeof showToast === 'function') showToast(`Đã lưu đơn ${histJson.order_code || ''} vào Lịch sử đặt hàng và reset số phần về 0!`, 'success');
          return;
        }
      }
      // Reset số phần ăn các ngày về 0
      gPortions = {};
      renderOrderSubTab();
      if (typeof showToast === 'function') showToast('Đã lưu kế hoạch số phần ăn!', 'success');
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi lưu kế hoạch: ' + (err?.message || err), 'error');
    }
  });
}

export async function exportBomOrderFile(): Promise<void> {
  const week = getActiveWeek();
  if (!week) return;
  const snap = buildCurrentBomHistorySnapshot(week);
  if (!snap.summaryRows.length) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập số phần ăn (> 0) trước khi xuất file đặt hàng!', 'warning');
    return;
  }

  await withButtonLoading('btnBomExportOrder', 'Đang xuất Excel...', async () => {
    try {
      await exportBomPurchaseOrderExcel({
        siteCode: gBomSiteCode,
        weekLabel: week.week_label || week.week_code,
        startDate: gStartDate,
        bufferPct: gBufferPct,
        ruleName: snap.rule?.rule_name || 'Mặc định',
        summaryRows: snap.summaryRows,
        tripExports: snap.tripExports
      });

      // Nếu người dùng chưa bấm Lưu số phần ăn cho trạng thái hiện tại, tự động lưu lịch sử 1 lần
      if (gLastSavedHistoryHash !== snap.hash) {
        fetch('/api/bom-planner/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            site_code: gBomSiteCode,
            week_code: week.week_code,
            week_label: week.week_label || week.week_code,
            start_date: gStartDate,
            buffer_pct: gBufferPct,
            rule_name: snap.rule?.rule_name || 'Mặc định',
            total_portions: snap.totalPortions,
            total_items: snap.summaryRows.length,
            total_amount: snap.totalAmount,
            dish_details: snap.dishDetails,
            items: snap.summaryRows,
            trips: snap.tripExports
          })
        }).then(() => { gLastSavedHistoryHash = snap.hash; }).catch(() => {});
      }

      if (typeof showToast === 'function') showToast('Đã xuất file Excel Đặt hàng thành công!', 'success');
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi xuất Excel: ' + (err?.message || err), 'error');
    }
  });
}

// Daily actions
export function onBomDailyDayChange(day: string): void {
  gDailySelectedDay = day;
  renderDailySubTab();
}

export function onBomDailyShiftFilterChange(val: string): void {
  gDailyShiftFilter = (val as any) || 'ALL';
  renderDailySubTab();
}

export function onBomDailyShiftInput(shift: string, val: string): void {
  gDailyOverridePortions[`${gDailySelectedDay}|${shift}`] = Math.max(0, Number(val) || 0);
  renderDailySubTab();
}

export async function exportBomDailyPickFile(): Promise<void> {
  const week = getActiveWeek();
  if (!week) return;
  const rows = computeDailyPickRows(week, gDailySelectedDay);
  if (!rows.length) {
    if (typeof showToast === 'function') showToast('Chưa có số suất ăn cho ngày này để xuất phiếu kho!', 'warning');
    return;
  }
  await withButtonLoading('btnBomExportDaily', 'Đang xuất phiếu...', async () => {
    try {
      await exportDailyWarehousePickExcel({
        siteCode: gBomSiteCode,
        weekLabel: week.week_label || week.week_code,
        day: gDailySelectedDay,
        shiftPortions: {
          sang: getDailyShiftPortion(gDailySelectedDay, 'Sáng'),
          trua: getDailyShiftPortion(gDailySelectedDay, 'Trưa'),
          toi: getDailyShiftPortion(gDailySelectedDay, 'Tối')
        },
        rows
      });
      if (typeof showToast === 'function') showToast('Đã xuất Phiếu xuất kho KHSX thành công!', 'success');
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi xuất phiếu kho: ' + (err?.message || err), 'error');
    }
  });
}

// BOM Config actions
export async function triggerDownloadBomTemplate(): Promise<void> {
  await withButtonLoading('btnBomDownloadTpl', 'Đang tạo file mẫu...', async () => {
    try {
      await downloadBomImportTemplate(gBomSiteCode || getSelectedSiteCode());
      if (typeof showToast === 'function') showToast('Đã tải File Mẫu BOMCOST (.xlsx) cho Chuyên viên dinh dưỡng!', 'success');
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi tạo file mẫu: ' + (err?.message || err), 'error');
    }
  });
}

export async function handleBomExcelImport(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;
  await withButtonLoading('btnBomImportLabel', 'Đang import BOM...', async () => {
    try {
      const labelInput = document.getElementById('bomImportWeekLabel') as HTMLInputElement | null;
      const fallbackLabel = (labelInput?.value || '').trim() || file.name.replace(/\.(xlsx|xls)$/i, '').slice(0, 40);
      const siteCode = gBomSiteCode || getSelectedSiteCode();
      const weeksList = await parseBomExcelMultiWeek(file, siteCode, fallbackLabel);

      let okCount = 0;
      const savedNames: string[] = [];
      for (const wk of weeksList) {
        const resp = await fetch('/api/bom-planner/weeks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(wk)
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.error || `Import ${wk.week_label} thất bại`);
        okCount++;
        savedNames.push(wk.week_label);
        gActiveWeekCode = wk.week_code;
      }

      if (typeof showToast === 'function') {
        showToast(
          okCount > 1
            ? `Đã import thành công ${okCount} tuần BOM (${savedNames.join(', ')}) cho site ${siteCode}!`
            : `Đã import thành công BOM "${savedNames[0]}" cho site ${siteCode}!`,
          'success'
        );
      }
      if (labelInput) labelInput.value = '';
      await loadBomPlannerState(true);
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi import BOM: ' + (err?.message || err), 'error');
    } finally {
      input.value = '';
    }
  });
}

export async function loadIaChiaSampleBom(): Promise<void> {
  const siteCode = gBomSiteCode || getSelectedSiteCode();
  const sample = getIaChiaSampleWeek(siteCode);
  try {
    const resp = await fetch('/api/bom-planner/weeks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sample)
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Nạp mẫu thất bại');
    gActiveWeekCode = sample.week_code;
    if (typeof showToast === 'function') showToast('Đã nạp dữ liệu BOMCOST mẫu Ia Chia thành công!', 'success');
    await loadBomPlannerState(true);
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi nạp mẫu: ' + (err?.message || err), 'error');
  }
}

export function selectBomWeek(weekCode: string): void {
  gActiveWeekCode = weekCode;
  syncPlanForActiveWeek();
  renderAllSelectors();
  renderActiveSubTab();
  renderBomConfigSubTab();
}

export function renameBomWeek(weekCode: string): void {
  const wk = gBomWeeks.find(w => w.week_code === weekCode);
  if (!wk) return;
  gRenamingBomWeekCode = weekCode;
  const modal = document.getElementById('bomRenameWeekModal');
  const codeEl = document.getElementById('bomRenameWeekCodeLabel');
  const inputEl = document.getElementById('bomRenameWeekInput') as HTMLInputElement | null;
  if (codeEl) codeEl.textContent = weekCode;
  if (inputEl) inputEl.value = wk.week_label || wk.week_code;
  modal?.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons && modal) lucide.createIcons({ root: modal });
  setTimeout(() => { inputEl?.focus(); inputEl?.select(); }, 40);
}

export function closeBomRenameWeekModal(): void {
  gRenamingBomWeekCode = '';
  document.getElementById('bomRenameWeekModal')?.classList.add('hidden');
}

export async function confirmRenameBomWeek(): Promise<void> {
  const weekCode = gRenamingBomWeekCode;
  const wk = gBomWeeks.find(w => w.week_code === weekCode);
  if (!weekCode || !wk) {
    closeBomRenameWeekModal();
    return;
  }
  const inputEl = document.getElementById('bomRenameWeekInput') as HTMLInputElement | null;
  const trimmed = (inputEl?.value || '').trim();
  if (!trimmed) {
    if (typeof showToast === 'function') showToast('Tên tuần không được để trống!', 'warning');
    inputEl?.focus();
    return;
  }
  await withButtonLoading('btnBomConfirmRenameWeek', 'Đang lưu...', async () => {
    try {
      const resp = await fetch('/api/bom-planner/weeks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site_code: gBomSiteCode || getSelectedSiteCode(),
          week_code: weekCode,
          week_label: trimmed
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || 'Đổi tên tuần thất bại');
      wk.week_label = trimmed;
      closeBomRenameWeekModal();
      renderAllSelectors();
      renderActiveSubTab();
      renderBomConfigSubTab();
      if (typeof showToast === 'function') showToast(`Đã đổi tên tuần thành "${trimmed}"!`, 'success');
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi đổi tên tuần: ' + (err?.message || err), 'error');
    }
  });
}

function openBomDeleteModal(title: string, desc: string, items: string[]): void {
  const modal = document.getElementById('bomDeleteConfirmModal');
  const titleEl = document.getElementById('bomDeleteModalTitle');
  const descEl = document.getElementById('bomDeleteModalDesc');
  const listEl = document.getElementById('bomDeleteModalList');
  if (titleEl) titleEl.textContent = title;
  if (descEl) descEl.textContent = desc;
  if (listEl) {
    if (items.length > 0) {
      listEl.innerHTML = items.map(it => `<div>• ${esc(it)}</div>`).join('');
      listEl.classList.remove('hidden');
    } else {
      listEl.classList.add('hidden');
    }
  }
  modal?.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons && modal) lucide.createIcons({ root: modal });
}

export function closeBomDeleteModal(): void {
  gPendingBomDeleteAction = null;
  document.getElementById('bomDeleteConfirmModal')?.classList.add('hidden');
}

export async function executeBomDeleteConfirmed(): Promise<void> {
  if (!gPendingBomDeleteAction) return;
  const action = gPendingBomDeleteAction;
  await withButtonLoading('btnBomConfirmDeleteExecute', 'Đang xóa...', async () => {
    try {
      if (action.type === 'weeks') {
        for (const code of action.codes) {
          const resp = await fetch(`/api/bom-planner/weeks?site_code=${encodeURIComponent(gBomSiteCode)}&week_code=${encodeURIComponent(code)}`, {
            method: 'DELETE'
          });
          const json = await resp.json();
          if (!resp.ok || !json.success) throw new Error(json.error || `Xóa ${code} thất bại`);
          gSelectedBomWeekCodes.delete(code);
        }
        if (typeof showToast === 'function') {
          showToast(action.codes.length > 1 ? `Đã xóa ${action.codes.length} tuần BOM thành công!` : `Đã xóa tuần BOM "${action.labels[0]}"!`, 'success');
        }
      } else if (action.type === 'history') {
        const resp = await fetch(`/api/bom-planner/history?id=${encodeURIComponent(String(action.id))}&site_code=${encodeURIComponent(gBomSiteCode || getSelectedSiteCode())}`, {
          method: 'DELETE'
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.error || 'Xóa lịch sử thất bại');
        if (typeof showToast === 'function') showToast('Đã xóa đơn đặt hàng khỏi lịch sử!', 'success');
        closeBomDeleteModal();
        await loadBomOrderHistory();
        return;
      } else if (action.type === 'group') {
        const resp = await fetch(`/api/bom-planner/groups?id=${encodeURIComponent(String(action.id))}&site_code=${encodeURIComponent(gBomSiteCode || getSelectedSiteCode())}`, {
          method: 'DELETE'
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.error || 'Xóa nhóm NVL thất bại');
        if (typeof showToast === 'function') showToast(`Đã xóa nhóm NVL "${action.label}"!`, 'success');
      } else {
        const resp = await fetch(`/api/bom-planner/rules?id=${encodeURIComponent(action.id)}`, { method: 'DELETE' });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.error || 'Xóa Rule thất bại');
        if (typeof showToast === 'function') showToast(`Đã xóa Rule "${action.label}"!`, 'success');
      }
      closeBomDeleteModal();
      await loadBomPlannerState(true);
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi xóa: ' + (err?.message || err), 'error');
    }
  });
}

export function deleteBomWeek(weekCode: string): void {
  const wk = gBomWeeks.find(w => w.week_code === weekCode);
  const label = wk?.week_label || weekCode;
  gPendingBomDeleteAction = { type: 'weeks', codes: [weekCode], labels: [label] };
  openBomDeleteModal(
    'Xác nhận xóa tuần BOM',
    `Bạn có chắc chắn muốn xóa tuần thực đơn BOM này khỏi site ${gBomSiteCode}? Thao tác này cũng xóa kế hoạch số phần đã lưu của tuần đó.`,
    [label]
  );
}

export function confirmDeleteSelectedBomWeeks(): void {
  const codes = Array.from(gSelectedBomWeekCodes);
  if (!codes.length) return;
  const labels = codes.map(c => gBomWeeks.find(w => w.week_code === c)?.week_label || c);
  gPendingBomDeleteAction = { type: 'weeks', codes, labels };
  openBomDeleteModal(
    `Xác nhận xóa ${codes.length} tuần BOM đã chọn`,
    `Toàn bộ thực đơn BOM và kế hoạch số phần của ${codes.length} tuần dưới đây tại site ${gBomSiteCode} sẽ bị xóa vĩnh viễn:`,
    labels
  );
}

// Delivery Rules actions
export function onBomRuleNameInput(val: string): void {
  gEditingRuleName = val;
}

export function onBomRuleDefaultChange(checked: boolean): void {
  gEditingRuleDefault = checked;
}

export function editBomDeliveryRule(ruleId: string): void {
  const found = gBomRules.find(r => r.id === ruleId) || null;
  startEditingRule(found);
}

export function createNewBomDeliveryRule(): void {
  startEditingRule(null);
}

export function applyBomRuleQuickPreset(preset: '1trip' | '2trips' | '3trips' | 'split_fresh'): void {
  if (preset === '1trip') {
    gEditingRuleName = 'Giao 1 chuyến / tuần (Thứ 2 gom cả tuần)';
    gEditingTrips = [
      { id: 't1', name: 'Chuyến duy nhất — Cả tuần', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] }
    ];
  } else if (preset === '2trips') {
    gEditingRuleName = 'Giao 2 chuyến / tuần (T2 dùng T2-T4 · T5 dùng T5-T7)';
    gEditingTrips = [
      { id: 't1', name: 'Chuyến 1 — Đầu tuần', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3', 'Thứ 4'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] },
      { id: 't2', name: 'Chuyến 2 — Cuối tuần', deliveryDay: 'Thứ 5', coverDays: ['Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] }
    ];
  } else if (preset === '3trips') {
    gEditingRuleName = 'Giao 3 chuyến / tuần (T2 · T4 · T6)';
    gEditingTrips = [
      { id: 't1', name: 'Chuyến 1 (T2-T3)', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] },
      { id: 't2', name: 'Chuyến 2 (T4-T5)', deliveryDay: 'Thứ 4', coverDays: ['Thứ 4', 'Thứ 5'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] },
      { id: 't3', name: 'Chuyến 3 (T6-CN)', deliveryDay: 'Thứ 6', coverDays: ['Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] }
    ];
  } else {
    const groups = getAllIngredientGroups();
    const freshGroups = groups.filter(g => /rau|củ|tươi|quả/i.test(g));
    const btpGroups = groups.filter(g => !freshGroups.includes(g));
    gEditingRuleName = 'Tách nhóm: BTP giao 2 chuyến · Rau củ giao 3 chuyến';
    gEditingTrips = [
      { id: 't1', name: 'BTP Chuyến 1 (T2-T4)', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3', 'Thứ 4'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: btpGroups },
      { id: 't2', name: 'BTP Chuyến 2 (T5-CN)', deliveryDay: 'Thứ 5', coverDays: ['Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: btpGroups },
      { id: 't3', name: 'Rau củ T2-T3', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: freshGroups },
      { id: 't4', name: 'Rau củ T4-T5', deliveryDay: 'Thứ 4', coverDays: ['Thứ 4', 'Thứ 5'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: freshGroups },
      { id: 't5', name: 'Rau củ T6-CN', deliveryDay: 'Thứ 6', coverDays: ['Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: freshGroups }
    ];
  }
  gEditingRuleId = null;
  renderRuleEditorForm();
}

export function addBomTripRow(): void {
  gEditingTrips.push({
    id: 'trip_' + Date.now() + '_' + gEditingTrips.length,
    name: `Chuyến ${gEditingTrips.length + 1}`,
    deliveryDay: 'Thứ 4',
    coverDays: ['Thứ 4', 'Thứ 5'],
    coverShifts: ['Sáng', 'Trưa', 'Tối'],
    itemGroups: []
  });
  renderRuleEditorForm();
}

export function removeBomTripRow(idx: number): void {
  gEditingTrips.splice(idx, 1);
  renderRuleEditorForm();
}

export function updateBomTripField(idx: number, field: 'name' | 'deliveryDay', val: string): void {
  if (!gEditingTrips[idx]) return;
  gEditingTrips[idx][field] = val;
  renderRuleTimelinePreview();
}

export function setBomTripQuickDays(idx: number, preset: string): void {
  const t = gEditingTrips[idx];
  if (!t) return;
  if (preset === 't2_t4') t.coverDays = ['Thứ 2', 'Thứ 3', 'Thứ 4'];
  else if (preset === 't5_cn') t.coverDays = ['Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
  else if (preset === 't2_t6') t.coverDays = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6'];
  else t.coverDays = [...DAYS_OF_WEEK];
  renderRuleEditorForm();
}

export function selectBomTripGroupsBySource(idx: number, sourceType: string): void {
  const t = gEditingTrips[idx];
  if (!t) return;
  const matched = gBomItemGroups
    .filter(g => g.is_active !== false && g.source_type === sourceType)
    .map(g => g.group_name);
  if (!matched.length) {
    if (typeof showToast === 'function') showToast('Chưa có nhóm NVL nào thuộc nguồn này trong Master Data.', 'warning');
    return;
  }
  const set = new Set(t.itemGroups || []);
  matched.forEach(m => set.add(m));
  t.itemGroups = Array.from(set);
  renderRuleEditorForm();
}

export function clearBomTripGroups(idx: number): void {
  const t = gEditingTrips[idx];
  if (!t) return;
  t.itemGroups = [];
  renderRuleEditorForm();
}

export function duplicateBomTripRow(idx: number): void {
  const src = gEditingTrips[idx];
  if (!src) return;
  gEditingTrips.splice(idx + 1, 0, {
    id: 'trip_' + Date.now() + '_' + gEditingTrips.length,
    name: `${src.name} (Bản sao)`,
    deliveryDay: src.deliveryDay,
    coverDays: [...(src.coverDays || [])],
    coverShifts: [...(src.coverShifts || [])],
    itemGroups: [...(src.itemGroups || [])]
  });
  renderRuleEditorForm();
}

export function toggleBomTripDay(idx: number, day: string): void {
  const t = gEditingTrips[idx];
  if (!t) return;
  if (t.coverDays.includes(day)) t.coverDays = t.coverDays.filter(d => d !== day);
  else t.coverDays.push(day);
  renderRuleEditorForm();
}

export function toggleBomTripShift(idx: number, shift: string): void {
  const t = gEditingTrips[idx];
  if (!t) return;
  if (!t.coverShifts.length) t.coverShifts = [...SHIFTS_OF_DAY];
  if (t.coverShifts.includes(shift)) {
    if (t.coverShifts.length > 1) t.coverShifts = t.coverShifts.filter(s => s !== shift);
  } else {
    t.coverShifts.push(shift);
  }
  renderRuleEditorForm();
}

export function toggleBomTripGroup(idx: number, group: string): void {
  const t = gEditingTrips[idx];
  if (!t) return;
  if (t.itemGroups.includes(group)) t.itemGroups = t.itemGroups.filter(g => g !== group);
  else t.itemGroups.push(group);
  renderRuleEditorForm();
}

export async function saveBomDeliveryRule(): Promise<void> {
  const name = ((document.getElementById('bomRuleNameInput') as HTMLInputElement | null)?.value || '').trim();
  const isDefault = Boolean((document.getElementById('bomRuleDefaultCheck') as HTMLInputElement | null)?.checked);
  if (!name) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập tên Rule giao hàng!', 'warning');
    return;
  }
  if (!gEditingTrips.length) {
    if (typeof showToast === 'function') showToast('Cần ít nhất 1 chuyến giao hàng!', 'warning');
    return;
  }
  await withButtonLoading('btnBomSaveRule', 'Đang lưu Rule...', async () => {
    try {
      const resp = await fetch('/api/bom-planner/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: gEditingRuleId,
          site_code: gBomSiteCode || getSelectedSiteCode(),
          rule_name: name,
          is_default: isDefault,
          trips: gEditingTrips
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || 'Lưu Rule thất bại');
      if (json.id) gActiveRuleId = String(json.id);
      if (typeof showToast === 'function') showToast(json.message || 'Đã lưu Rule giao hàng!', 'success');
      await loadBomPlannerState(true);
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi lưu Rule: ' + (err?.message || err), 'error');
    }
  });
}

export function deleteBomDeliveryRule(ruleId: string): void {
  const rule = gBomRules.find(r => r.id === ruleId);
  const label = rule?.rule_name || `#${ruleId}`;
  gPendingBomDeleteAction = { type: 'rule', id: ruleId, label };
  openBomDeleteModal(
    'Xác nhận xóa Rule giao hàng',
    `Bạn có chắc chắn muốn xóa bộ Rule giao hàng này của site ${gBomSiteCode}?`,
    [label]
  );
}

if (typeof window !== 'undefined') {
  const w = window as any;
  w.loadBomPlannerState = loadBomPlannerState;
  w.switchBomPlannerSubTab = switchBomPlannerSubTab;
  w.switchSysBomInnerPanel = switchSysBomInnerPanel;
  w.openSysConfigBomSetup = openSysConfigBomSetup;
  w.onBomRuleNameInput = onBomRuleNameInput;
  w.onBomRuleDefaultChange = onBomRuleDefaultChange;
  w.onBomWeekChange = onBomWeekChange;
  w.onBomRuleChange = onBomRuleChange;
  w.onBomBufferChange = onBomBufferChange;
  w.onBomStartDateChange = onBomStartDateChange;
  w.onBomShiftPortionInput = onBomShiftPortionInput;
  w.onBomDishPortionInput = onBomDishPortionInput;
  w.quickFillBomShift = quickFillBomShift;
  w.setBomQuickFillValue = setBomQuickFillValue;
  w.closeBomQuickFillModal = closeBomQuickFillModal;
  w.applyBomQuickFillModal = applyBomQuickFillModal;
  w.toggleBomExpandPerDish = toggleBomExpandPerDish;
  w.selectBomOrderTripFilter = selectBomOrderTripFilter;
  w.onBomOrderGroupFilterChange = onBomOrderGroupFilterChange;
  w.saveBomPortionPlan = saveBomPortionPlan;
  w.exportBomOrderFile = exportBomOrderFile;
  w.onBomDailyDayChange = onBomDailyDayChange;
  w.onBomDailyShiftFilterChange = onBomDailyShiftFilterChange;
  w.onBomDailyShiftInput = onBomDailyShiftInput;
  w.exportBomDailyPickFile = exportBomDailyPickFile;
  w.onBomMenuFilterChange = onBomMenuFilterChange;
  w.toggleBomMenuIngredients = toggleBomMenuIngredients;
  w.onSysBomSiteChange = onSysBomSiteChange;
  w.triggerDownloadBomTemplate = triggerDownloadBomTemplate;
  w.handleBomExcelImport = handleBomExcelImport;
  w.loadIaChiaSampleBom = loadIaChiaSampleBom;
  w.selectBomWeek = selectBomWeek;
  w.onBomDishSearchInput = onBomDishSearchInput;
  w.selectBomDishCategory = selectBomDishCategory;
  w.onBomDishSortChange = onBomDishSortChange;
  w.toggleBomDishCard = toggleBomDishCard;
  w.toggleAllBomDishCards = toggleAllBomDishCards;
  w.renameBomWeek = renameBomWeek;
  w.closeBomRenameWeekModal = closeBomRenameWeekModal;
  w.confirmRenameBomWeek = confirmRenameBomWeek;
  w.deleteBomWeek = deleteBomWeek;
  w.toggleBomWeekSelect = toggleBomWeekSelect;
  w.toggleSelectAllBomWeeks = toggleSelectAllBomWeeks;
  w.confirmDeleteSelectedBomWeeks = confirmDeleteSelectedBomWeeks;
  w.closeBomDeleteModal = closeBomDeleteModal;
  w.executeBomDeleteConfirmed = executeBomDeleteConfirmed;
  w.loadBomOrderHistory = loadBomOrderHistory;
  w.filterBomOrderHistory = filterBomOrderHistory;
  w.openBomHistoryDetailModal = openBomHistoryDetailModal;
  w.switchBomHistDetailTab = switchBomHistDetailTab;
  w.closeBomHistoryDetailModal = closeBomHistoryDetailModal;
  w.redownloadBomHistoryExcel = redownloadBomHistoryExcel;
  w.deleteBomOrderHistory = deleteBomOrderHistory;
  w.editBomDeliveryRule = editBomDeliveryRule;
  w.createNewBomDeliveryRule = createNewBomDeliveryRule;
  w.applyBomRuleQuickPreset = applyBomRuleQuickPreset;
  w.addBomTripRow = addBomTripRow;
  w.removeBomTripRow = removeBomTripRow;
  w.updateBomTripField = updateBomTripField;
  w.setBomTripQuickDays = setBomTripQuickDays;
  w.selectBomTripGroupsBySource = selectBomTripGroupsBySource;
  w.clearBomTripGroups = clearBomTripGroups;
  w.duplicateBomTripRow = duplicateBomTripRow;
  w.toggleBomTripDay = toggleBomTripDay;
  w.toggleBomTripShift = toggleBomTripShift;
  w.toggleBomTripGroup = toggleBomTripGroup;
  w.saveBomDeliveryRule = saveBomDeliveryRule;
  w.deleteBomDeliveryRule = deleteBomDeliveryRule;
  w.renderBomMasterGroupsSubTab = renderBomMasterGroupsSubTab;
  w.filterBomMasterGroupSource = filterBomMasterGroupSource;
  w.openBomMasterGroupForm = openBomMasterGroupForm;
  w.closeBomMasterGroupForm = closeBomMasterGroupForm;
  w.selectBomMasterGroupColor = selectBomMasterGroupColor;
  w.saveBomMasterGroup = saveBomMasterGroup;
  w.toggleBomMasterGroupActive = toggleBomMasterGroupActive;
  w.deleteBomMasterGroup = deleteBomMasterGroup;
  w.syncBomMasterGroupsFromBom = syncBomMasterGroupsFromBom;
  w.selectBomMasterGroup = selectBomMasterGroup;
  w.closeBomGroupItemsPanel = closeBomGroupItemsPanel;
  w.renderBomGroupItemsPanel = renderBomGroupItemsPanel;
  w.toggleBomGroupItemSelect = toggleBomGroupItemSelect;
  w.toggleSelectAllBomGroupItems = toggleSelectAllBomGroupItems;
  w.moveSingleBomGroupItem = moveSingleBomGroupItem;
  w.executeBulkMoveBomGroupItems = executeBulkMoveBomGroupItems;
}
