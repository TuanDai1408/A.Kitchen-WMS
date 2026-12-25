import { AuditItem, AuditMeta } from './types';
import { cellCode } from './helpers';
import { escapeHtml, adjustListHeightForSubTable } from '@/ts/utils/formatters';
import { gCurrentUser, repairAtobMojibake } from '@/features/auth';
import { exportStockCountSlipExcel } from '@/features/counts/export-slip';

export let auditRawItems: AuditItem[] = [];
export let auditItems: AuditItem[] = [];

const auditSelectedKeys = new Set<string>();
const auditNotesMap = new Map<string, string>();
let auditHistoryCache: any[] = [];
let auditHistorySiteCode = 'ALL';
let currentAuditMeta: AuditMeta | null = null;

declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const showToast: (msg: string, type?: string) => void;
declare const updateAuditKpisAndChart: (items: any[]) => void;
declare const extractSiteCode: (site: string) => string;
declare const lucide: any;
declare const App: any;
declare const XLSX: any;
declare const ExcelJS: any;

function getLoggedInAuditUser(): { fullName: string; email: string } {
  let u: any = (typeof window !== 'undefined' ? (window as any).gCurrentUser : null) || gCurrentUser;
  if (!u || (!u.email && !u.fullName && !u.full_name)) {
    try {
      const raw = localStorage.getItem('orbit_user');
      if (raw) u = JSON.parse(raw);
    } catch {}
  }
  if (!u || (!u.email && !u.fullName && !u.full_name)) {
    try {
      const savedRaw = localStorage.getItem('orbit_saved_accounts');
      if (savedRaw) {
        const arr = JSON.parse(savedRaw);
        if (Array.isArray(arr) && arr.length) u = arr[0];
      }
    } catch {}
  }
  const rawName = String(u?.fullName || u?.full_name || u?.name || '').trim();
  const fullName = rawName ? repairAtobMojibake(rawName) : '';
  const email = String(u?.email || '').trim();
  return { fullName, email };
}

function getCurrentAuditAccountLabel(): string {
  const { fullName, email } = getLoggedInAuditUser();
  if (fullName && email && fullName.toLowerCase() !== email.toLowerCase()) {
    return `${fullName} (${email})`;
  }
  return fullName || email || 'Nhân sự kho';
}

function getAuditItemKey(it: AuditItem): string {
  const code = String(it?.item_code || '').trim();
  const site = String(it?.site_code || '').trim();
  if (code && site) return `${site}::${code}`;
  return code || String(it?.id ?? '');
}

function formatAuditQty(val: number): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number(n.toFixed(3)).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
}

function formatSignedAuditQty(val: number): string {
  const n = Number(val);
  if (!Number.isFinite(n) || Math.abs(n) < 0.001) return '0';
  const absStr = formatAuditQty(Math.abs(n));
  return n > 0 ? `+${absStr}` : `-${absStr}`;
}

function formatSignedAuditMoney(val: number): string {
  const rounded = Math.round(Number(val) || 0);
  if (rounded === 0) return '0 ₫';
  return `${rounded > 0 ? '+' : ''}${rounded.toLocaleString('vi-VN')} ₫`;
}

function getDiffColorClass(val: number): string {
  if (val < -0.0005) return 'text-rose-600 dark:text-rose-400 font-semibold';
  if (val > 0.0005) return 'text-emerald-600 dark:text-emerald-400 font-semibold';
  return 'text-gray-400 dark:text-gray-500';
}

function formatAuditDateVi(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const clean = String(isoDate).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getOpeningQty(it: AuditItem): number {
  const c10 = Number(it?.closing_t10);
  const c9 = Number(it?.closing_t9);
  if (Number.isFinite(c10) && c10 !== 0) return c10;
  if (Number.isFinite(c9) && c9 !== 0) return c9;
  return Number.isFinite(c10) ? c10 : 0;
}

function getReceiptQty(it: AuditItem): number {
  const n = Number(it?.receipt_qty);
  return Number.isFinite(n) ? n : 0;
}

function getUsageQty(it: AuditItem): number {
  if (it?.usage_t11 === null || it?.usage_t11 === undefined || String(it.usage_t11) === '') return 0;
  const n = Number(it.usage_t11);
  return Number.isFinite(n) ? n : 0;
}

function getBookClosingQty(it: AuditItem): number {
  return getOpeningQty(it) + getReceiptQty(it) - getUsageQty(it);
}

function getActualClosingQty(it: AuditItem): number {
  if (it?.actual_closing !== null && it?.actual_closing !== undefined && String(it.actual_closing) !== '') {
    const n = Number(it.actual_closing);
    if (Number.isFinite(n)) return n;
  }
  return getBookClosingQty(it);
}

function getDiffQty(it: AuditItem): number {
  return getActualClosingQty(it) - getBookClosingQty(it);
}

function getPriceVal(it: AuditItem): number {
  const p = parseFloat(String(it?.price || 0));
  return Number.isFinite(p) ? p : 0;
}

function formatInputNum(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return String(Number(val.toFixed(3)));
}

function findAuditItemByKey(key: string): AuditItem | undefined {
  return auditRawItems.find((it) => getAuditItemKey(it) === key || String(it.item_code || '').trim() === key);
}

function syncAppAudit(): void {
  if (typeof App !== 'undefined') {
    App.auditRawItems = auditRawItems;
    App.auditItems = auditItems;
  }
  if (typeof window !== 'undefined') {
    (window as any).auditRawItems = auditRawItems;
    (window as any).auditItems = auditItems;
  }
}

export function switchKkSubView(view: 'create' | 'history'): void {
  const createView = document.getElementById('kkCreateView');
  const historyView = document.getElementById('kkHistoryView');
  const btnCreate = document.getElementById('btnSubTabKkCreate');
  const btnHistory = document.getElementById('btnSubTabKkHistory');

  const activeCls = ['border-brand-500', 'text-brand-600', 'dark:text-brand-400', 'font-bold'];
  const inactiveCls = ['border-transparent', 'text-gray-500', 'hover:text-gray-800', 'dark:text-gray-400', 'dark:hover:text-gray-200', 'font-medium'];

  if (view === 'history') {
    createView?.classList.add('hidden');
    historyView?.classList.remove('hidden');
    btnHistory?.classList.add(...activeCls);
    btnHistory?.classList.remove(...inactiveCls);
    btnCreate?.classList.remove(...activeCls);
    btnCreate?.classList.add(...inactiveCls);
    loadPortalAuditHistory();
  } else {
    historyView?.classList.add('hidden');
    createView?.classList.remove('hidden');
    btnCreate?.classList.add(...activeCls);
    btnCreate?.classList.remove(...inactiveCls);
    btnHistory?.classList.remove(...activeCls);
    btnHistory?.classList.add(...inactiveCls);
  }

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

export function onAuditSapDateChange(dateVal: string): void {
  loadAudit(dateVal);
}

export async function loadAudit(dateOverride?: string): Promise<void> {
  const rawKkSite = (document.getElementById('kkSite') as HTMLSelectElement | null)?.value || '';
  const globalVal = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '';
  const rawSite = rawKkSite || globalVal || localStorage.getItem('orbit_user_site') || '';
  const isAll = !rawSite || rawSite.toUpperCase() === 'ALL' || rawSite.toLowerCase().includes('tất cả');
  const site = isAll ? 'ALL' : rawSite;
  const sapDateSel = document.getElementById('kkSapDateSelect') as HTMLSelectElement | null;
  const monthVal = (document.getElementById('kkMonth') as HTMLInputElement | null)?.value || '';
  const requestedDate = dateOverride !== undefined ? dateOverride : (sapDateSel?.value || '');
  if (typeof showLoading === 'function') showLoading('Tải tồn kho hệ thống SAP (MB52) cho kiểm kê...');

  auditSelectedKeys.clear();
  auditNotesMap.clear();
  const slipNoteEl = document.getElementById('kkSlipNote') as HTMLInputElement | null;
  if (slipNoteEl) slipNoteEl.value = '';
  document.getElementById('kkImportSummaryBanner')?.classList.add('hidden');

  try {
    const params = new URLSearchParams({ site, 'no-cache': '1' });
    if (monthVal && /^\d{4}-\d{2}$/.test(monthVal)) {
      params.set('month', monthVal);
    }
    if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
      params.set('date', requestedDate);
    }

    const res = await fetch(`/api/inventory-audit?${params.toString()}`);
    const json = await res.json();
    const tbody = document.getElementById('kkBody');
    const mob = document.getElementById('kkMobileCards');
    const meta: AuditMeta = json.meta || {};
    currentAuditMeta = meta;

    const monthEl = document.getElementById('kkMonth') as HTMLInputElement | null;
    if (monthEl && !monthEl.value && meta.period_month && /^\d{4}-\d{2}$/.test(meta.period_month)) {
      monthEl.value = meta.period_month;
    }

    if (sapDateSel) {
      const dates = meta.available_dates || [];
      const activeOpeningDate = meta.opening_date || meta.active_date || '';
      if (dates.length > 0) {
        sapDateSel.innerHTML = dates.map((d) => {
          const ds = String(d.stock_date).slice(0, 10);
          const tags: string[] = [];
          if (meta.prev_month_end_date && ds === meta.prev_month_end_date) {
            tags.push('Cuối tháng trước');
          }
          if (meta.latest_date && ds === meta.latest_date) {
            tags.push('Mới nhất');
          }
          const tagStr = tags.length ? ` (${tags.join(' • ')})` : '';
          return `<option value="${escapeHtml(ds)}">${escapeHtml(formatAuditDateVi(ds))}${tagStr} — ${Number(d.total_rows || 0).toLocaleString('vi-VN')} mã</option>`;
        }).join('');
        if (activeOpeningDate) {
          sapDateSel.value = activeOpeningDate;
        }
      } else {
        sapDateSel.innerHTML = '<option value="">Không có ngày SAP</option>';
      }
    }

    const hintEl = document.getElementById('kkFormulaHint');
    if (hintEl) {
      const openDateStr = meta.opening_date ? formatAuditDateVi(meta.opening_date) : '—';
      const periodStr = meta.period_month
        ? `${meta.period_month.slice(5, 7)}/${meta.period_month.slice(0, 4)}`
        : '—';
      hintEl.textContent = `Kiểm kê kỳ ${periodStr} • Tồn đầu kỳ (${openDateStr}) • Nhập trong kỳ • Sử dụng trong kỳ • Tồn thực tế`;
    }
    const openColHint = document.getElementById('kkOpeningDateColHint');
    if (openColHint) {
      openColHint.textContent = meta.opening_date ? ` (${formatAuditDateVi(meta.opening_date)})` : '';
    }

    if (json.success && json.data && json.data.length) {
      auditRawItems = json.data.map((row: AuditItem) => {
        const hasSavedActual =
          row.actual_closing !== null &&
          row.actual_closing !== undefined &&
          String(row.actual_closing) !== '' &&
          Number.isFinite(Number(row.actual_closing));
        const mapped: AuditItem = {
          ...row,
          actual_closing: hasSavedActual ? Number(row.actual_closing) : null,
          _actualTouched: hasSavedActual
        };
        if (row.saved_note) {
          auditNotesMap.set(getAuditItemKey(mapped), String(row.saved_note));
        }
        return mapped;
      });
      auditItems = auditRawItems;
      syncAppAudit();

      populateAuditFilters(meta);
      filterAuditItems();
    } else {
      auditRawItems = [];
      auditItems = [];
      syncAppAudit();

      if (tbody) tbody.innerHTML = '<tr><td colspan="9" class="p-8 text-center text-gray-400 dark:text-gray-500 text-xs">Điểm bán này chưa có dữ liệu tồn kho trong bảng SAP (wms.mb52_stock_daily).</td></tr>';
      if (mob) mob.innerHTML = '<div class="p-6 text-center text-gray-400 dark:text-gray-500 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800 text-xs">Điểm bán này chưa có mặt hàng nào.</div>';
      updateAuditCounts(0, 0);
      renderAuditSelectedSlip();
      if (typeof updateAuditKpisAndChart === 'function') updateAuditKpisAndChart([]);
    }
  } catch (e: any) {
    console.error('loadAudit error:', e);
    if (typeof showToast === 'function') showToast('Lỗi tải bảng kiểm kê: ' + e.message, 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
    if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
      lucide.createIcons();
    }
  }
  loadPortalAuditHistory(site);
}

export async function loadPortalAuditHistory(siteArg?: string): Promise<void> {
  const rawSite = siteArg !== undefined
    ? siteArg
    : ((document.getElementById('kkSite') as HTMLSelectElement | null)?.value
      || (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value
      || localStorage.getItem('orbit_user_site')
      || 'ALL');
  const trimmed = String(rawSite || '').trim();
  const isAll = !trimmed || trimmed.toUpperCase() === 'ALL' || trimmed.toLowerCase().includes('tất cả');
  const siteCode = isAll ? 'ALL' : ((typeof extractSiteCode === 'function' ? extractSiteCode(trimmed) : trimmed) || 'ALL');
  auditHistorySiteCode = siteCode;

  try {
    const res = await fetch(`/api/fnb/counts?site_code=${encodeURIComponent(siteCode)}&no-cache=1`);
    const json = await res.json();
    if (json.success) {
      auditHistoryCache = json.data?.counts || [];
      const badge = document.getElementById('kkHistoryTabBadge');
      if (badge) {
        badge.textContent = String(auditHistoryCache.length);
        badge.classList.toggle('hidden', auditHistoryCache.length === 0);
      }
      filterPortalAuditHistory();
    }
  } catch (e) {
    console.error('loadPortalAuditHistory error:', e);
  }
}

export function filterPortalAuditHistory(): void {
  const searchEl = document.getElementById('kkHistorySearch') as HTMLInputElement | null;
  const q = (searchEl?.value || '').trim().toLowerCase();
  const filtered = q
    ? auditHistoryCache.filter((c: any) =>
        String(c.count_code || '').toLowerCase().includes(q)
        || String(c.site_code || '').toLowerCase().includes(q)
        || String(c.notes || '').toLowerCase().includes(q)
        || String(c.count_date || '').toLowerCase().includes(q)
        || String(c.created_by || '').toLowerCase().includes(q)
      )
    : auditHistoryCache;

  if (typeof (window as any).renderCountsHistoryInto === 'function') {
    (window as any).renderCountsHistoryInto(filtered, auditHistorySiteCode, 'kkCountsHistoryBody', 'kkCountsHistoryMobileCards');
  }
}

export function populateAuditFilters(meta?: AuditMeta): void {
  const nganhSel = document.getElementById('kkNganhSelect') as HTMLSelectElement | null;
  const nhomSel = document.getElementById('kkNhomSelect') as HTMLSelectElement | null;
  if (!nganhSel || !nhomSel) return;

  const currentNganh = nganhSel.value;

  const nganhs = (meta && meta.nganh_hang && meta.nganh_hang.length) ? meta.nganh_hang :
    Array.from(new Set(auditRawItems.map((i) => i.nganh_hang).filter(Boolean) as string[])).sort();

  nganhSel.innerHTML = '<option value="">-- Tất cả ngành hàng --</option>' +
    nganhs.map((ng) => `<option value="${escapeHtml(ng)}">${escapeHtml(ng)}</option>`).join('');
  if (nganhs.includes(currentNganh)) nganhSel.value = currentNganh;

  onAuditNganhChange();
}

export function onAuditNganhChange(): void {
  const nganhSel = document.getElementById('kkNganhSelect') as HTMLSelectElement | null;
  const nhomSel = document.getElementById('kkNhomSelect') as HTMLSelectElement | null;
  if (!nhomSel) return;

  const selectedNganh = nganhSel ? nganhSel.value : '';
  let nhoms: string[] = [];
  if (selectedNganh) {
    nhoms = Array.from(new Set(auditRawItems.filter((i) => i.nganh_hang === selectedNganh).map((i) => i.nhom_hang).filter(Boolean) as string[])).sort();
  } else {
    nhoms = Array.from(new Set(auditRawItems.map((i) => i.nhom_hang).filter(Boolean) as string[])).sort();
  }

  nhomSel.innerHTML = '<option value="">-- Tất cả nhóm hàng --</option>' +
    nhoms.map((nh) => `<option value="${escapeHtml(nh)}">${escapeHtml(nh)}</option>`).join('');

  filterAuditItems();
}

export function filterAuditItems(): void {
  const searchInput = document.getElementById('kkSearchInput') as HTMLInputElement | null;
  const search = (searchInput?.value || '').trim().toLowerCase();
  const nganhSel = document.getElementById('kkNganhSelect') as HTMLSelectElement | null;
  const nganh = nganhSel?.value || '';
  const nhomSel = document.getElementById('kkNhomSelect') as HTMLSelectElement | null;
  const nhom = nhomSel?.value || '';
  const priceSel = document.getElementById('kkPriceSelect') as HTMLSelectElement | null;
  const priceStatus = priceSel?.value || 'ALL';
  const statusSel = document.getElementById('kkStatusSelect') as HTMLSelectElement | null;
  const status = statusSel?.value || 'ALL';

  const isFiltering = !!(search || nganh || nhom || priceStatus !== 'ALL' || status !== 'ALL');
  const badge = document.getElementById('kkActiveFilterBadge');
  if (badge) badge.classList.toggle('hidden', !isFiltering);

  const filtered = auditRawItems.filter((it) => {
    if (search) {
      const matchCode = (it.item_code || '').toLowerCase().includes(search);
      const matchName = (it.item_name || '').toLowerCase().includes(search);
      const matchNganh = (it.nganh_hang || '').toLowerCase().includes(search);
      const matchNhom = (it.nhom_hang || '').toLowerCase().includes(search);
      if (!matchCode && !matchName && !matchNganh && !matchNhom) return false;
    }

    if (nganh && it.nganh_hang !== nganh) return false;
    if (nhom && it.nhom_hang !== nhom) return false;

    const price = getPriceVal(it);
    if (priceStatus === 'WITH_PRICE' && price <= 0) return false;
    if (priceStatus === 'NO_PRICE' && price > 0) return false;

    const hasUsage = it.usage_t11 !== null && it.usage_t11 !== undefined && String(it.usage_t11) !== '';
    const isCounted = hasUsage || Boolean(it._actualTouched) || auditSelectedKeys.has(getAuditItemKey(it));
    const diffQty = getDiffQty(it);

    if (status === 'COUNTED' && !isCounted) return false;
    if (status === 'UNCOUNTED' && isCounted) return false;
    if (status === 'DIFF' && Math.abs(diffQty) < 0.001) return false;

    return true;
  });

  auditItems = filtered;
  syncAppAudit();
  renderAuditList(filtered);
  updateAuditCounts(filtered.length, auditRawItems.length);
  if (typeof updateAuditKpisAndChart === 'function') updateAuditKpisAndChart(filtered);
}

export function onKkDiscrepancyFilterChange(val: string): void {
  const statusSel = document.getElementById('kkStatusSelect') as HTMLSelectElement | null;
  if (statusSel) {
    statusSel.value = val;
  }
  filterAuditItems();
}

export function resetAuditFilters(): void {
  const searchInput = document.getElementById('kkSearchInput') as HTMLInputElement | null;
  const nganhSel = document.getElementById('kkNganhSelect') as HTMLSelectElement | null;
  const nhomSel = document.getElementById('kkNhomSelect') as HTMLSelectElement | null;
  const priceSel = document.getElementById('kkPriceSelect') as HTMLSelectElement | null;
  const statusSel = document.getElementById('kkStatusSelect') as HTMLSelectElement | null;
  const topFocusSel = document.getElementById('kkDiscrepancyFilter') as HTMLSelectElement | null;

  if (searchInput) searchInput.value = '';
  if (nganhSel) nganhSel.value = '';
  if (nhomSel) nhomSel.value = '';
  if (priceSel) priceSel.value = 'ALL';
  if (statusSel) statusSel.value = 'ALL';
  if (topFocusSel) topFocusSel.value = 'ALL';

  onAuditNganhChange();
}

export function updateAuditCounts(filteredCount: number, totalCount: number): void {
  const fEl = document.getElementById('kkFilteredCount');
  const tEl = document.getElementById('kkTotalCount');
  if (fEl) fEl.textContent = Math.round(filteredCount).toLocaleString('vi-VN');
  if (tEl) tEl.textContent = Math.round(totalCount).toLocaleString('vi-VN');
}

function updateRowSelectionVisual(item: AuditItem, isSelected: boolean): void {
  const rowEl = document.getElementById(`aud-row-${item.id}`);
  if (rowEl) {
    rowEl.classList.toggle('bg-emerald-50/40', isSelected);
    rowEl.classList.toggle('dark:bg-emerald-950/20', isSelected);
  }
  const cbDesk = document.getElementById(`aud-cb-${item.id}`) as HTMLInputElement | null;
  if (cbDesk) cbDesk.checked = isSelected;

  const cardEl = document.getElementById(`aud-mob-card-${item.id}`);
  if (cardEl) {
    cardEl.classList.toggle('ring-1', isSelected);
    cardEl.classList.toggle('ring-emerald-400', isSelected);
  }
  const cbMob = document.getElementById(`aud-mob-cb-${item.id}`) as HTMLInputElement | null;
  if (cbMob) cbMob.checked = isSelected;
}

export function toggleAuditItemSelection(itemKey: string, isChecked: boolean): void {
  const item = findAuditItemByKey(itemKey);
  if (!item) return;
  const key = getAuditItemKey(item);
  if (isChecked) {
    auditSelectedKeys.add(key);
  } else {
    auditSelectedKeys.delete(key);
  }
  updateRowSelectionVisual(item, isChecked);
  renderAuditSelectedSlip();
}

export function removeAuditSelectedItem(itemKey: string): void {
  toggleAuditItemSelection(itemKey, false);
}

export function clearAuditSelection(): void {
  auditSelectedKeys.clear();
  auditNotesMap.clear();
  const slipNoteEl = document.getElementById('kkSlipNote') as HTMLInputElement | null;
  if (slipNoteEl) slipNoteEl.value = '';
  renderAuditList(auditItems);
}

export function onAuditNoteChange(itemKey: string, val: string): void {
  auditNotesMap.set(itemKey, val);
}

function updateAuditSlipTotals(): void {
  const selectedItems = auditRawItems.filter((it) => auditSelectedKeys.has(getAuditItemKey(it)));
  let totalUsage = 0;
  let totalValue = 0;
  let totalDiffVal = 0;
  let positiveDiff = 0;
  let negativeDiff = 0;
  let diffItemCount = 0;

  for (const it of selectedItems) {
    const suDung = getUsageQty(it);
    const tonThucTe = getActualClosingQty(it);
    const diffQty = getDiffQty(it);
    const price = getPriceVal(it);
    const diffVal = diffQty * price;

    totalUsage += suDung;
    totalValue += tonThucTe * price;
    totalDiffVal += diffVal;
    if (Math.abs(diffQty) >= 0.001) diffItemCount++;
    if (diffVal > 0) positiveDiff += diffVal;
    else if (diffVal < 0) negativeDiff += diffVal;
  }

  const count = selectedItems.length;
  const slipCountEl = document.getElementById('kkSlipCount');
  const totalItemsEl = document.getElementById('kkSelectedTotalItems');
  const totalUsageEl = document.getElementById('kkSelectedTotalUsage');
  const totalValEl = document.getElementById('kkSelectedTotalValue');
  const totalDiffValEl = document.getElementById('kkSelectedTotalDiffVal');
  const totalDiffWrap = document.getElementById('kkSelectedTotalDiffValWrap');
  const btnSave = document.getElementById('btnSaveAuditBottom') as HTMLButtonElement | null;

  if (slipCountEl) slipCountEl.textContent = String(count);
  if (totalItemsEl) totalItemsEl.textContent = String(count);
  if (totalUsageEl) totalUsageEl.textContent = formatAuditQty(totalUsage);
  if (totalValEl) totalValEl.textContent = Math.round(totalValue).toLocaleString('vi-VN') + ' ₫';

  if (totalDiffValEl) {
    const rounded = Math.round(totalDiffVal);
    totalDiffValEl.textContent = formatSignedAuditMoney(rounded);
    if (diffItemCount > 0 && rounded === 0) {
      totalDiffValEl.title = `Có ${diffItemCount} mã lệch tự bù trừ (Thừa: +${Math.round(positiveDiff).toLocaleString('vi-VN')} ₫ | Thiếu: ${Math.round(negativeDiff).toLocaleString('vi-VN')} ₫)`;
    } else if (diffItemCount > 0) {
      totalDiffValEl.title = `${diffItemCount} mã lệch (Thừa: +${Math.round(positiveDiff).toLocaleString('vi-VN')} ₫ | Thiếu: ${Math.round(negativeDiff).toLocaleString('vi-VN')} ₫)`;
    } else {
      totalDiffValEl.title = 'Khớp sổ sách (0 ₫)';
    }
  }
  if (totalDiffWrap) {
    const rounded = Math.round(totalDiffVal);
    totalDiffWrap.classList.remove('text-rose-600', 'dark:text-rose-400', 'text-emerald-600', 'dark:text-emerald-400', 'text-amber-600', 'dark:text-amber-400', 'text-gray-700', 'dark:text-gray-200');
    if (rounded < 0) {
      totalDiffWrap.classList.add('text-rose-600', 'dark:text-rose-400');
    } else if (rounded > 0) {
      totalDiffWrap.classList.add('text-emerald-600', 'dark:text-emerald-400');
    } else if (diffItemCount > 0) {
      totalDiffWrap.classList.add('text-amber-600', 'dark:text-amber-400');
    } else {
      totalDiffWrap.classList.add('text-gray-700', 'dark:text-gray-200');
    }
  }

  if (btnSave) {
    btnSave.disabled = count === 0;
    btnSave.classList.toggle('opacity-50', count === 0);
    btnSave.classList.toggle('cursor-not-allowed', count === 0);
  }
}

export function renderAuditSelectedSlip(): void {
  const slipBox = document.getElementById('kkSelectedSlip');
  const slipList = document.getElementById('kkSelectedSlipList');
  const slipMobileWrap = document.getElementById('kkSelectedSlipMobileWrap');
  const slipMobileList = document.getElementById('kkSelectedSlipMobileList');
  const slipToggleText = document.getElementById('kkSlipToggleText');
  const slipChevron = document.getElementById('kkSlipChevron');
  const selectedItems = auditRawItems.filter((it) => auditSelectedKeys.has(getAuditItemKey(it)));
  const count = selectedItems.length;

  updateAuditSlipTotals();

  adjustListHeightForSubTable(
    count > 0,
    'kkTableScrollWrap',
    'kkMobileCards',
    '62vh',
    '60vh',
    '42vh',
    '38vh'
  );

  if (!slipBox || !slipList) return;
  if (count === 0) {
    slipBox.classList.add('hidden');
    if (slipMobileWrap) slipMobileWrap.classList.add('hidden');
    if (slipToggleText) slipToggleText.textContent = 'Xem danh sách';
    if (slipChevron) slipChevron.style.transform = '';
    slipList.innerHTML = '';
    if (slipMobileList) slipMobileList.innerHTML = '';
    return;
  }

  slipBox.classList.remove('hidden');
  slipList.innerHTML = selectedItems.map((it, idx) => {
    const key = getAuditItemKey(it);
    const keySafe = escapeHtml(key).replace(/'/g, '&#39;');
    const tonDau = getOpeningQty(it);
    const nhapKy = getReceiptQty(it);
    const suDung = getUsageQty(it);
    const tonThucTe = getActualClosingQty(it);
    const price = getPriceVal(it);
    const noteVal = auditNotesMap.get(key) || '';

    return `
      <tr class="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
        <td class="py-1.5 px-2 text-center font-mono text-[11px] text-gray-400">${idx + 1}</td>
        <td class="py-1.5 px-2 font-mono text-[11px] font-semibold text-gray-700 dark:text-gray-300">${escapeHtml(it.item_code)}</td>
        <td class="py-1.5 px-2 font-medium text-gray-900 dark:text-white text-xs truncate max-w-[200px]" title="${escapeHtml(it.item_name)}">${escapeHtml(it.item_name)}</td>
        <td class="py-1.5 px-1.5 text-center text-[11px] text-gray-500">${escapeHtml(it.unit || '')}</td>
        <td class="py-1.5 px-2 text-right font-mono text-xs text-gray-700 dark:text-gray-300">${formatAuditQty(tonDau)}</td>
        <td class="py-1.5 px-2 text-right font-mono text-xs ${nhapKy > 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}">${nhapKy > 0 ? '+' + formatAuditQty(nhapKy) : formatAuditQty(nhapKy)}</td>
        <td class="py-1.5 px-2 text-right">
          <input type="number" id="aud-slip-input-${it.id}" min="0" step="any" value="${formatInputNum(suDung)}"
            class="input num text-right h-7 py-0.5 w-20 text-xs font-mono"
            oninput="onAuditChange(${it.id}, this.value, ${tonDau}, ${price}, 'slip')">
        </td>
        <td class="py-1.5 px-2 text-right">
          <input type="number" id="aud-slip-actual-${it.id}" min="0" step="any" value="${formatInputNum(tonThucTe)}"
            class="input num text-right h-7 py-0.5 w-20 text-xs font-mono border-blue-200 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-950/20"
            oninput="onAuditActualChange(${it.id}, this.value, 'slip')">
        </td>
        <td class="py-1.5 px-2">
          <input type="text" value="${escapeHtml(noteVal)}" placeholder="Ghi chú..."
            class="input h-7 py-0.5 px-2 text-[11px] w-full"
            oninput="onAuditNoteChange('${keySafe}', this.value)">
        </td>
        <td class="py-1.5 px-1.5 text-center">
          <button type="button" onclick="removeAuditSelectedItem('${keySafe}')" title="Bỏ chọn mặt hàng này"
            class="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors">
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');

  if (slipMobileList) {
    slipMobileList.innerHTML = selectedItems.map((it, idx) => {
      const key = getAuditItemKey(it);
      const keySafe = escapeHtml(key).replace(/'/g, '&#39;');
      const tonDau = getOpeningQty(it);
      const nhapKy = getReceiptQty(it);
      const suDung = getUsageQty(it);
      const tonThucTe = getActualClosingQty(it);
      const price = getPriceVal(it);
      const noteVal = auditNotesMap.get(key) || '';
      return `
        <div class="rounded-xl border border-emerald-200/70 dark:border-emerald-800/60 bg-white dark:bg-gray-900 p-2.5 space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs font-bold text-gray-900 dark:text-white leading-snug truncate">${idx + 1}. ${escapeHtml(it.item_name)}</div>
              <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                <span class="font-mono font-semibold text-gray-700 dark:text-gray-300">${escapeHtml(it.item_code)}</span>
                <span>${escapeHtml(it.unit || '')}</span>
                <span>· Đầu kỳ: <b class="font-mono">${formatAuditQty(tonDau)}</b></span>
                ${nhapKy > 0 ? `<span class="text-emerald-600 dark:text-emerald-400">· Nhập: <b class="font-mono">+${formatAuditQty(nhapKy)}</b></span>` : ''}
              </div>
            </div>
            <button type="button" onclick="removeAuditSelectedItem('${keySafe}')" title="Bỏ chọn mặt hàng này" class="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0">
              <i data-lucide="x" class="w-4 h-4"></i>
            </button>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <div>
              <label class="block text-[10px] text-gray-400 mb-0.5">Sử dụng trong kỳ</label>
              <input type="number" min="0" step="any" value="${formatInputNum(suDung)}"
                class="input num text-right h-8 py-0.5 w-full text-xs font-mono"
                oninput="onAuditChange(${it.id}, this.value, ${tonDau}, ${price}, 'slip')">
            </div>
            <div>
              <label class="block text-[10px] text-blue-600 dark:text-blue-400 font-semibold mb-0.5">Tồn thực tế</label>
              <input type="number" min="0" step="any" value="${formatInputNum(tonThucTe)}"
                class="input num text-right h-8 py-0.5 w-full text-xs font-mono border-blue-200 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-950/20"
                oninput="onAuditActualChange(${it.id}, this.value, 'slip')">
            </div>
          </div>
          <input type="text" value="${escapeHtml(noteVal)}" placeholder="Ghi chú kiểm kê..."
            class="input h-8 py-0.5 px-2 text-xs w-full"
            oninput="onAuditNoteChange('${keySafe}', this.value)">
        </div>
      `;
    }).join('');
  }

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

export function renderAuditList(items?: AuditItem[]): void {
  const tbody = document.getElementById('kkBody');
  const mob = document.getElementById('kkMobileCards');
  const list = items || auditItems;

  if (!list || !list.length) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="9" class="p-8 text-center text-gray-400 dark:text-gray-500 text-xs">Không tìm thấy sản phẩm nào khớp với bộ lọc / từ khóa.</td></tr>';
    if (mob) mob.innerHTML = '<div class="p-6 text-center text-gray-400 dark:text-gray-500 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800 text-xs">Không tìm thấy sản phẩm nào khớp với bộ lọc.</div>';
    renderAuditSelectedSlip();
    return;
  }

  // Desktop Table
  if (tbody) {
    tbody.innerHTML = list.map((it) => {
      const key = getAuditItemKey(it);
      const keySafe = escapeHtml(key).replace(/'/g, '&#39;');
      const isSelected = auditSelectedKeys.has(key);
      const tonDau = getOpeningQty(it);
      const nhapKy = getReceiptQty(it);
      const suDung = getUsageQty(it);
      const tonThucTe = getActualClosingQty(it);
      const price = getPriceVal(it);
      const catLabel = (it.nhom_hang && it.nhom_hang !== 'Chưa phân loại') ? it.nhom_hang : (it.nganh_hang || 'Vật tư');

      return `
        <tr id="aud-row-${it.id}" class="${isSelected ? 'bg-emerald-50/40 dark:bg-emerald-950/20 ' : ''}hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors">
          <td class="p-3 text-center">
            <input type="checkbox" id="aud-cb-${it.id}" ${isSelected ? 'checked' : ''}
              onchange="toggleAuditItemSelection('${keySafe}', this.checked)"
              class="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500 cursor-pointer">
          </td>
          <td class="col-code">${cellCode(it.item_code)}</td>
          <td>
            <div class="font-medium text-gray-900 dark:text-white text-xs">${escapeHtml(it.item_name)}</div>
            <div class="flex items-center gap-1.5 text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">
              <span class="truncate max-w-[160px]" title="${escapeHtml(catLabel)}">${escapeHtml(catLabel)}</span>
              <span>•</span>
              <span class="font-mono">${escapeHtml(it.warehouse_code || 'Kho')}</span>
            </div>
          </td>
          <td class="text-center text-gray-600 dark:text-gray-300 font-medium text-xs">${escapeHtml(it.unit || '')}</td>
          <td class="col-num text-right num font-mono text-xs price-col">${price > 0 ? Math.round(price).toLocaleString('vi-VN') + ' ₫' : '<span class="text-gray-400">0 ₫</span>'}</td>
          <td class="col-num text-right num font-medium text-gray-900 dark:text-white font-mono text-xs">${formatAuditQty(tonDau)}</td>
          <td class="col-num text-right num font-mono text-xs ${nhapKy > 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-gray-400 dark:text-gray-500'}">${nhapKy > 0 ? '+' + formatAuditQty(nhapKy) : formatAuditQty(nhapKy)}</td>
          <td class="text-right">
            <input type="number" id="aud-input-${it.id}" min="0" step="any" value="${formatInputNum(suDung)}"
              class="input num text-right h-8 py-1 w-24 text-xs font-mono"
              oninput="onAuditChange(${it.id}, this.value, ${tonDau}, ${price}, 'table')">
          </td>
          <td class="text-right">
            <input type="number" id="aud-actual-${it.id}" min="0" step="any" value="${formatInputNum(tonThucTe)}"
              class="input num text-right h-8 py-1 w-24 text-xs font-mono border-blue-200 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-950/20 focus:ring-blue-500"
              oninput="onAuditActualChange(${it.id}, this.value, 'table')">
          </td>
        </tr>
      `;
    }).join('');
  }

  // Mobile Cards
  if (mob) {
    mob.innerHTML = list.map((it) => {
      const key = getAuditItemKey(it);
      const keySafe = escapeHtml(key).replace(/'/g, '&#39;');
      const isSelected = auditSelectedKeys.has(key);
      const tonDau = getOpeningQty(it);
      const nhapKy = getReceiptQty(it);
      const suDung = getUsageQty(it);
      const tonThucTe = getActualClosingQty(it);
      const price = getPriceVal(it);
      const catLabel = (it.nhom_hang && it.nhom_hang !== 'Chưa phân loại') ? it.nhom_hang : (it.nganh_hang || 'Vật tư');

      return `
        <div id="aud-mob-card-${it.id}" class="data-card space-y-2.5 ${isSelected ? 'ring-1 ring-emerald-400' : ''}">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-start gap-2.5 min-w-0">
              <input type="checkbox" id="aud-mob-cb-${it.id}" ${isSelected ? 'checked' : ''}
                onchange="toggleAuditItemSelection('${keySafe}', this.checked)"
                class="mt-0.5 w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500 cursor-pointer shrink-0">
              <div class="min-w-0">
                <div class="font-medium text-sm text-gray-900 dark:text-white">${escapeHtml(it.item_name)}</div>
                <div class="code text-gray-400 mt-0.5 text-xs font-mono">Mã: ${escapeHtml(it.item_code)} • ĐVT: ${escapeHtml(it.unit || '')} • Giá: <span class="num">${Math.round(price).toLocaleString('vi-VN')} ₫</span></div>
              </div>
            </div>
            <span class="badge badge-neutral shrink-0 max-w-[120px] truncate text-xs">${escapeHtml(catLabel)}</span>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs p-2.5 rounded-lg bg-gray-50 dark:bg-gray-800/50">
            <div class="text-center">
              <div class="text-[10px] text-gray-500 dark:text-gray-400">Tồn đầu kỳ</div>
              <div class="num font-semibold text-gray-900 dark:text-white font-mono">${formatAuditQty(tonDau)}</div>
            </div>
            <div class="text-center">
              <div class="text-[10px] text-gray-500 dark:text-gray-400">Nhập trong kỳ</div>
              <div class="num font-semibold font-mono ${nhapKy > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}">${nhapKy > 0 ? '+' + formatAuditQty(nhapKy) : formatAuditQty(nhapKy)}</div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label class="block text-[10px] text-gray-500 dark:text-gray-400 mb-0.5">Sử dụng trong kỳ</label>
              <input type="number" id="aud-mob-input-${it.id}" min="0" step="any" value="${formatInputNum(suDung)}"
                class="input num text-center h-8 py-1 w-full text-xs font-mono"
                oninput="onAuditChange(${it.id}, this.value, ${tonDau}, ${price}, 'mobile')">
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-blue-600 dark:text-blue-400 mb-0.5">Tồn thực tế</label>
              <input type="number" id="aud-mob-actual-${it.id}" min="0" step="any" value="${formatInputNum(tonThucTe)}"
                class="input num text-center h-8 py-1 w-full text-xs font-mono border-blue-200 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-950/20"
                oninput="onAuditActualChange(${it.id}, this.value, 'mobile')">
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  renderAuditSelectedSlip();
}

function applyDiffColor(el: HTMLElement | null, val: number): void {
  if (!el) return;
  el.classList.remove('text-rose-600', 'dark:text-rose-400', 'text-emerald-600', 'dark:text-emerald-400', 'text-gray-400', 'dark:text-gray-500', 'font-semibold');
  if (val < -0.0005) {
    el.classList.add('text-rose-600', 'dark:text-rose-400', 'font-semibold');
  } else if (val > 0.0005) {
    el.classList.add('text-emerald-600', 'dark:text-emerald-400', 'font-semibold');
  } else {
    el.classList.add('text-gray-400', 'dark:text-gray-500');
  }
}

function syncAuditRowDom(it: AuditItem, source: 'table' | 'mobile' | 'slip', syncUsage: boolean, syncActual: boolean): void {
  const id = it.id;
  const suDung = getUsageQty(it);
  const tonSoSach = getBookClosingQty(it);
  const tonThucTe = getActualClosingQty(it);
  const diffQty = tonThucTe - tonSoSach;
  const price = getPriceVal(it);
  const diffVal = diffQty * price;
  const isNegBook = tonSoSach < -0.0001;

  const formattedBook = formatAuditQty(tonSoSach);
  const formattedDiff = formatSignedAuditQty(diffQty);
  const formattedDiffVal = formatSignedAuditMoney(diffVal);

  for (const cid of [`aud-book-${id}`, `aud-mob-book-${id}`, `aud-slip-book-${id}`]) {
    const el = document.getElementById(cid);
    if (el) {
      el.textContent = formattedBook;
      el.classList.toggle('text-rose-600', isNegBook);
      el.classList.toggle('dark:text-rose-400', isNegBook);
    }
  }

  for (const did of [`aud-diff-${id}`, `aud-mob-diff-${id}`, `aud-slip-diff-${id}`]) {
    const el = document.getElementById(did);
    if (el) {
      el.textContent = formattedDiff;
      applyDiffColor(el, diffQty);
    }
  }

  for (const vid of [`aud-diffval-${id}`, `aud-mob-diffval-${id}`, `aud-slip-diffval-${id}`]) {
    const el = document.getElementById(vid);
    if (el) {
      el.textContent = formattedDiffVal;
      applyDiffColor(el, diffVal);
    }
  }

  if (syncUsage) {
    const usageStr = formatInputNum(suDung);
    if (source !== 'table') {
      const deskIn = document.getElementById(`aud-input-${id}`) as HTMLInputElement | null;
      if (deskIn) deskIn.value = usageStr;
    }
    if (source !== 'mobile') {
      const mobIn = document.getElementById(`aud-mob-input-${id}`) as HTMLInputElement | null;
      if (mobIn) mobIn.value = usageStr;
    }
    if (source !== 'slip') {
      const slipIn = document.getElementById(`aud-slip-input-${id}`) as HTMLInputElement | null;
      if (slipIn) slipIn.value = usageStr;
    }
  }

  if (syncActual) {
    const actualStr = formatInputNum(tonThucTe);
    if (source !== 'table') {
      const deskAct = document.getElementById(`aud-actual-${id}`) as HTMLInputElement | null;
      if (deskAct) deskAct.value = actualStr;
    }
    if (source !== 'mobile') {
      const mobAct = document.getElementById(`aud-mob-actual-${id}`) as HTMLInputElement | null;
      if (mobAct) mobAct.value = actualStr;
    }
    if (source !== 'slip') {
      const slipAct = document.getElementById(`aud-slip-actual-${id}`) as HTMLInputElement | null;
      if (slipAct) slipAct.value = actualStr;
    }
  }
}

export function onAuditChange(
  id: any,
  val: any,
  _tonTruoc: number = 0,
  _price: number = 0,
  source: 'table' | 'mobile' | 'slip' = 'table'
): void {
  const it = auditRawItems.find((i) => i.id == id);
  if (!it) return;

  const parsedVal = val === '' ? null : (parseFloat(val) || 0);
  it.usage_t11 = parsedVal;

  // Nếu người dùng chưa tự gõ Tồn thực tế, tự động đồng bộ Tồn thực tế theo Tồn sổ sách (lệch = 0)
  const syncActualInputs = !it._actualTouched;
  if (!it._actualTouched) {
    it.actual_closing = null;
  }

  syncAuditRowDom(it, source, true, syncActualInputs);
  if (syncActualInputs) {
    const tonSoSachStr = formatInputNum(getBookClosingQty(it));
    const sameAct = document.getElementById(
      source === 'table' ? `aud-actual-${id}` : (source === 'mobile' ? `aud-mob-actual-${id}` : `aud-slip-actual-${id}`)
    ) as HTMLInputElement | null;
    if (sameAct) sameAct.value = tonSoSachStr;
  }

  const key = getAuditItemKey(it);
  const wasSelected = auditSelectedKeys.has(key);
  if (!wasSelected) {
    auditSelectedKeys.add(key);
    updateRowSelectionVisual(it, true);
    renderAuditSelectedSlip();
  } else {
    updateAuditSlipTotals();
  }
  if (typeof updateAuditKpisAndChart === 'function') updateAuditKpisAndChart(auditItems);
}

export function onAuditActualChange(
  id: any,
  val: any,
  source: 'table' | 'mobile' | 'slip' = 'table'
): void {
  const it = auditRawItems.find((i) => i.id == id);
  if (!it) return;

  if (val === '' || val === null || val === undefined) {
    it.actual_closing = null;
    it._actualTouched = false;
  } else {
    const parsed = parseFloat(val);
    it.actual_closing = Number.isFinite(parsed) ? parsed : 0;
    it._actualTouched = true;
  }

  syncAuditRowDom(it, source, false, true);

  const key = getAuditItemKey(it);
  const wasSelected = auditSelectedKeys.has(key);
  if (!wasSelected) {
    auditSelectedKeys.add(key);
    updateRowSelectionVisual(it, true);
    renderAuditSelectedSlip();
  } else {
    updateAuditSlipTotals();
  }
  if (typeof updateAuditKpisAndChart === 'function') updateAuditKpisAndChart(auditItems);
}

// ============================================================================
// EXCEL IMPORT & TEMPLATE DOWNLOAD FOR PERIODIC AUDIT
// ============================================================================
function normalizeAuditHeader(raw: any): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeSkuCode(raw: any): string {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s.toUpperCase();
}

function parseExcelNumber(raw: any): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim();
  if (!s) return null;
  let cleaned = s.replace(/\s+/g, '').replace(/[₫đ]/gi, '');
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 3) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export async function downloadAuditImportTemplate(): Promise<void> {
  const sourceItems = auditItems.length > 0 ? auditItems : auditRawItems;
  if (!sourceItems.length) {
    if (typeof showToast === 'function') showToast('Chưa có danh mục mặt hàng của site. Vui lòng chọn Điểm bán và Tải dữ liệu trước!', 'warning');
    return;
  }

  const rawSite = (document.getElementById('kkSite') as HTMLSelectElement | null)?.value
    || (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value
    || localStorage.getItem('orbit_user_site')
    || 'ALL';
  const isAll = !rawSite || rawSite.toUpperCase() === 'ALL' || rawSite.toLowerCase().includes('tất cả');
  const siteCode = isAll ? 'ALL' : ((typeof extractSiteCode === 'function' ? extractSiteCode(rawSite) : rawSite) || 'ALL');
  const monthVal = (document.getElementById('kkMonth') as HTMLInputElement | null)?.value || currentAuditMeta?.period_month || new Date().toISOString().slice(0, 7);
  const fileName = `Mau_Import_KiemKe_${siteCode}_${monthVal.replace(/[^0-9-]/g, '')}.xlsx`;

  try {
    if (typeof ExcelJS !== 'undefined') {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'A.KITCHEN WMS';
      const ws = wb.addWorksheet('Import_Kiem_Ke', {
        views: [{ state: 'frozen', ySplit: 2 }]
      });

      ws.mergeCells('A1:J1');
      const noteCell = ws.getCell('A1');
      noteCell.value = 'HƯỚNG DẪN: Tự nhập số lượng vào 2 cột để trống [Sử dụng kỳ] và [Tồn thực tế] (cột tô màu). Dòng để trống cả 2 cột sẽ được bỏ qua khi Import. Giữ nguyên cột [Mã hàng], sau đó bấm "Import Excel" trên web.';
      noteCell.font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF1F4E79' } };
      noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
      noteCell.alignment = { vertical: 'middle', horizontal: 'left' };
      ws.getRow(1).height = 24;

      const headerRow = ws.getRow(2);
      headerRow.height = 24;
      headerRow.values = [
        'Mã hàng',
        'Tên hàng hóa',
        'ĐVT',
        'Đơn giá',
        'Tồn đầu kỳ',
        'Nhập kho kỳ',
        'Sử dụng kỳ',
        'Tồn sổ sách',
        'Tồn thực tế',
        'Ghi chú'
      ];
      headerRow.eachCell((cell: any, colNumber: number) => {
        const isEditable = colNumber === 7 || colNumber === 9 || colNumber === 10;
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isEditable ? 'FF1D4ED8' : 'FF1F4E79' }
        };
        cell.font = { name: 'Aptos', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      });

      sourceItems.forEach((it, idx) => {
        const rIdx = idx + 3;
        const tonDau = getOpeningQty(it);
        const nhapKy = getReceiptQty(it);
        const tonSoSachBase = tonDau + nhapKy;
        const price = getPriceVal(it);

        const row = ws.getRow(rIdx);
        row.values = [
          String(it.item_code || ''),
          it.item_name || '',
          it.unit || '',
          price,
          tonDau,
          nhapKy,
          null,
          { formula: `E${rIdx}+F${rIdx}-G${rIdx}`, result: tonSoSachBase },
          null,
          ''
        ];
        row.getCell(1).numFmt = '@';
        row.getCell(4).numFmt = '#,##0';
        row.getCell(5).numFmt = '#,##0.###';
        row.getCell(6).numFmt = '#,##0.###';
        row.getCell(7).numFmt = '#,##0.###';
        row.getCell(8).numFmt = '#,##0.###';
        row.getCell(9).numFmt = '#,##0.###';
        row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEFCE8' } };
        row.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
      });

      ws.columns = [
        { width: 16 },
        { width: 34 },
        { width: 10 },
        { width: 14 },
        { width: 13 },
        { width: 13 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 24 }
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
      if (typeof showToast === 'function') showToast(`Đã tải file mẫu kiểm kê (${sourceItems.length} mã — để trống 2 cột Sử dụng & Tồn thực tế)!`, 'success');
      return;
    }

    if (typeof XLSX !== 'undefined') {
      const wb = XLSX.utils.book_new();
      const rows: any[][] = [
        ['Mã hàng', 'Tên hàng hóa', 'ĐVT', 'Đơn giá', 'Tồn đầu kỳ', 'Nhập kho kỳ', 'Sử dụng kỳ', 'Tồn sổ sách', 'Tồn thực tế', 'Ghi chú'],
        ...sourceItems.map((it) => {
          const tonDau = getOpeningQty(it);
          const nhapKy = getReceiptQty(it);
          return [
            String(it.item_code || ''),
            it.item_name || '',
            it.unit || '',
            getPriceVal(it),
            tonDau,
            nhapKy,
            '',
            tonDau + nhapKy,
            '',
            ''
          ];
        })
      ];
      const ws = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, 'Import_Kiem_Ke');
      XLSX.writeFile(wb, fileName);
      if (typeof showToast === 'function') showToast(`Đã tải file mẫu kiểm kê (${sourceItems.length} mã — để trống 2 cột Sử dụng & Tồn thực tế)!`, 'success');
      return;
    }

    if (typeof showToast === 'function') showToast('Thư viện Excel chưa sẵn sàng!', 'error');
  } catch (err: any) {
    console.error('downloadAuditImportTemplate error:', err);
    if (typeof showToast === 'function') showToast('Lỗi tải file mẫu: ' + err.message, 'error');
  }
}

export async function importAuditExcel(inputEl: HTMLInputElement): Promise<void> {
  const file = inputEl?.files?.[0];
  if (!file) return;

  try {
    if (!auditRawItems || !auditRawItems.length) {
      if (typeof showToast === 'function') {
        showToast('Chưa có danh mục mặt hàng của site. Vui lòng chọn Điểm bán và tải dữ liệu trước khi Import!', 'warning');
      }
      return;
    }
    if (typeof XLSX === 'undefined') {
      if (typeof showToast === 'function') showToast('Thư viện đọc Excel (SheetJS) chưa sẵn sàng!', 'error');
      return;
    }

    if (typeof showLoading === 'function') showLoading('Đang đọc & đối chiếu dữ liệu từ file Excel...');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('File Excel không có sheet dữ liệu nào');
    }
    const ws = wb.Sheets[firstSheetName];
    const matrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!matrix.length) {
      throw new Error('File Excel trống, không có dòng dữ liệu nào');
    }

    // Quét tối đa 25 dòng đầu để tìm dòng header chứa cột Mã hàng
    let headerRowIdx = -1;
    let codeCol = -1;
    let usageCol = -1;
    let actualCol = -1;
    let noteCol = -1;

    const scanLimit = Math.min(matrix.length, 25);
    for (let r = 0; r < scanLimit; r++) {
      const row = matrix[r] || [];
      let foundCode = -1;
      let foundUsage = -1;
      let foundActualStrong = -1;
      let foundActualFallback = -1;
      let foundNote = -1;

      for (let c = 0; c < row.length; c++) {
        const h = normalizeAuditHeader(row[c]);
        if (!h) continue;

        if (
          foundCode === -1 &&
          (h === 'ma hang' || h.startsWith('ma hang ') || h.includes('sku') || h === 'material' || h === 'article' || h === 'item code' || h === 'ma vat tu' || h === 'ma sp')
        ) {
          foundCode = c;
        }
        if (
          foundUsage === -1 &&
          (h.includes('su dung') || h === 'usage' || h.includes('xuat dung') || h.includes('tieu hao') || h.includes('xuat bep'))
        ) {
          foundUsage = c;
        }
        if (
          foundActualStrong === -1 &&
          !h.includes('so sach') &&
          !h.includes('book') &&
          !h.includes('thanh tien') &&
          !h.includes('gia tri') &&
          (h.includes('thuc te') || h === 'actual' || h.includes('actual closing') || h === 'count qty' || h === 'kiem dem')
        ) {
          foundActualStrong = c;
        } else if (
          foundActualFallback === -1 &&
          !h.includes('so sach') &&
          !h.includes('book') &&
          !h.includes('thanh tien') &&
          !h.includes('gia tri') &&
          !h.includes('dau ky') &&
          (h === 'ton cuoi' || h === 'ton cuoi ky' || h === 'ton kho')
        ) {
          foundActualFallback = c;
        }
        if (
          foundNote === -1 &&
          (h.includes('ghi chu') || h === 'note' || h === 'notes' || h.includes('ly do') || h.includes('giai trinh'))
        ) {
          foundNote = c;
        }
      }

      const candidateActual = foundActualStrong !== -1 ? foundActualStrong : foundActualFallback;
      if (foundCode !== -1 && (foundUsage !== -1 || candidateActual !== -1)) {
        headerRowIdx = r;
        codeCol = foundCode;
        usageCol = foundUsage;
        actualCol = candidateActual;
        noteCol = foundNote;
        break;
      }
    }

    if (headerRowIdx === -1 || codeCol === -1) {
      throw new Error('Không tìm thấy cột [Mã hàng] cùng cột [Sử dụng kỳ] hoặc [Tồn thực tế]. Vui lòng bấm "File mẫu" để xem đúng cấu trúc cột.');
    }

    // Tạo bảng tra cứu nhanh theo Mã hàng (khớp chính xác & khớp bỏ số 0 đầu SAP)
    const exactLookup = new Map<string, AuditItem>();
    const trimmedZeroLookup = new Map<string, AuditItem>();
    for (const item of auditRawItems) {
      const norm = normalizeSkuCode(item.item_code);
      if (!norm) continue;
      if (!exactLookup.has(norm)) exactLookup.set(norm, item);
      const noZero = norm.replace(/^0+/, '');
      if (noZero && !trimmedZeroLookup.has(noZero)) trimmedZeroLookup.set(noZero, item);
    }

    let matchedCount = 0;
    let diffItemsCount = 0;
    let importedTotalDiffVal = 0;
    const unmatchedCodes: string[] = [];
    const importedKeys = new Set<string>();

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const rawCode = row[codeCol];
      const normCode = normalizeSkuCode(rawCode);
      if (!normCode) continue;
      const lowerCode = normalizeAuditHeader(rawCode);
      if (lowerCode.startsWith('tong cong') || lowerCode === 'total' || lowerCode === 'stt') continue;

      const rawUsage = usageCol !== -1 ? row[usageCol] : '';
      const rawActual = actualCol !== -1 ? row[actualCol] : '';
      const rawNote = noteCol !== -1 ? String(row[noteCol] ?? '').trim() : '';

      const parsedUsage = usageCol !== -1 ? parseExcelNumber(rawUsage) : null;
      const parsedActual = actualCol !== -1 ? parseExcelNumber(rawActual) : null;

      // Bỏ qua dòng không nhập cả Sử dụng lẫn Tồn thực tế và Ghi chú
      if (parsedUsage === null && parsedActual === null && !rawNote) continue;

      const matchedItem = exactLookup.get(normCode) || trimmedZeroLookup.get(normCode.replace(/^0+/, ''));
      if (!matchedItem) {
        if (!unmatchedCodes.includes(String(rawCode).trim())) {
          unmatchedCodes.push(String(rawCode).trim());
        }
        continue;
      }

      if (parsedUsage !== null) {
        matchedItem.usage_t11 = parsedUsage;
      }
      if (parsedActual !== null) {
        matchedItem.actual_closing = parsedActual;
        matchedItem._actualTouched = true;
      } else if (!matchedItem._actualTouched) {
        matchedItem.actual_closing = null;
      }

      const key = getAuditItemKey(matchedItem);
      if (rawNote) {
        auditNotesMap.set(key, rawNote);
      }
      importedKeys.add(key);
      matchedCount++;

      const diffQty = getDiffQty(matchedItem);
      if (Math.abs(diffQty) >= 0.001) {
        diffItemsCount++;
        importedTotalDiffVal += diffQty * getPriceVal(matchedItem);
      }
    }

    if (matchedCount === 0) {
      throw new Error(
        unmatchedCodes.length > 0
          ? `Không khớp mã hàng nào với điểm bán hiện tại (${unmatchedCodes.length} mã lạ trong file). Kiểm tra lại đúng Site đang chọn!`
          : 'Không có dòng nào có số lượng hợp lệ để nhập (2 cột Sử dụng kỳ và Tồn thực tế đang để trống).'
      );
    }

    // Đặt danh sách đang chọn theo đúng các mã vừa import & reset bộ lọc để hiển thị đầy đủ trên mục Lập phiếu kiểm kê
    auditSelectedKeys.clear();
    importedKeys.forEach((k) => auditSelectedKeys.add(k));

    const searchInput = document.getElementById('kkSearchInput') as HTMLInputElement | null;
    const nganhSel = document.getElementById('kkNganhSelect') as HTMLSelectElement | null;
    const nhomSel = document.getElementById('kkNhomSelect') as HTMLSelectElement | null;
    const priceSel = document.getElementById('kkPriceSelect') as HTMLSelectElement | null;
    const statusSel = document.getElementById('kkStatusSelect') as HTMLSelectElement | null;
    const topFocusSel = document.getElementById('kkDiscrepancyFilter') as HTMLSelectElement | null;
    if (searchInput) searchInput.value = '';
    if (nganhSel) nganhSel.value = '';
    if (nhomSel) nhomSel.value = '';
    if (priceSel) priceSel.value = 'ALL';
    if (statusSel) statusSel.value = 'ALL';
    if (topFocusSel) topFocusSel.value = 'ALL';

    const slipNoteEl = document.getElementById('kkSlipNote') as HTMLInputElement | null;
    if (slipNoteEl && !slipNoteEl.value.trim()) {
      slipNoteEl.value = `Import Excel: ${file.name}`;
    }

    // Re-render bảng Lập phiếu kiểm kê, danh sách đã chọn & KPI ngay lập tức
    filterAuditItems();

    // Kiểm tra site hiện tại: nếu đã chọn site cụ thể -> tự động lưu DB & đồng bộ sang Lịch sử các phiếu kiểm kê
    const rawKkSite = (document.getElementById('kkSite') as HTMLSelectElement | null)?.value || '';
    const globalVal = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '';
    const rawSite = (rawKkSite && rawKkSite.toUpperCase() !== 'ALL' ? rawKkSite : '')
      || globalVal
      || localStorage.getItem('orbit_user_site')
      || currentAuditMeta?.site_code
      || '';
    const isAllSelected = !rawSite || rawSite.toUpperCase() === 'ALL' || rawSite.toLowerCase().includes('tất cả');
    const allRowsAreAll = auditRawItems.every((it) => !it.site_code || String(it.site_code).toUpperCase() === 'ALL');

    let savedSlip: { count_code?: string; count_id?: number | string } | null = null;
    let autoSaveError = '';
    if (!isAllSelected && !allRowsAreAll) {
      const saveRes = await saveAudit({ fromImport: true, importFileName: file.name });
      if (saveRes?.success) {
        savedSlip = saveRes.data || null;
      } else {
        autoSaveError = saveRes?.error || 'Không thể tự động lưu phiếu kiểm kê';
      }
    }

    const banner = document.getElementById('kkImportSummaryBanner');
    const summaryText = document.getElementById('kkImportSummaryText');
    const unmatchedEl = document.getElementById('kkImportUnmatchedList');
    if (banner && summaryText) {
      const diffMoneyStr = formatSignedAuditMoney(importedTotalDiffVal);
      if (savedSlip?.count_code) {
        const viewDetailBtn = savedSlip.count_id
          ? `<button type="button" onclick="viewCountDetail(${Number(savedSlip.count_id)})" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-semibold text-[11px] transition-colors">Xem chi tiết phiếu</button>`
          : '';
        summaryText.innerHTML = `
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span>
              Đã import file <b>${escapeHtml(file.name)}</b> và tự động lưu phiếu <b class="font-mono text-brand-700 dark:text-brand-300">${escapeHtml(savedSlip.count_code)}</b>:
              đồng bộ <b class="text-brand-700 dark:text-brand-300 font-mono">${matchedCount}</b> mã vào <b>Lập phiếu kiểm kê</b> &amp; <b>Lịch sử kiểm kê</b>
              • Có <b class="font-mono ${diffItemsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}">${diffItemsCount}</b> mã chênh lệch
              • Tổng tiền lệch: <b class="font-mono ${getDiffColorClass(importedTotalDiffVal)}">${escapeHtml(diffMoneyStr)}</b>.
            </span>
            <span class="inline-flex items-center gap-1.5">
              ${viewDetailBtn}
              <button type="button" onclick="switchKkSubView('history')" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold text-[11px] transition-colors">Mở Lịch sử phiếu kiểm kê →</button>
            </span>
          </div>
        `;
      } else if (isAllSelected || allRowsAreAll) {
        summaryText.innerHTML = `
          Đã nạp <b class="text-brand-700 dark:text-brand-300 font-mono">${matchedCount}</b> mã từ file <b>${escapeHtml(file.name)}</b> (lệch <b class="font-mono">${diffItemsCount}</b> mã • <b class="font-mono ${getDiffColorClass(importedTotalDiffVal)}">${escapeHtml(diffMoneyStr)}</b>),
          nhưng <b>chưa thể tự động lưu vào Lịch sử</b> vì đang ở chế độ <b>Tất cả điểm bán</b>. Vui lòng chọn 1 Điểm bán (Site) cụ thể rồi bấm <b>Import Excel</b> hoặc <b>Lưu kiểm kê</b>.
        `;
      } else {
        summaryText.innerHTML = `
          Đã nạp <b class="text-brand-700 dark:text-brand-300 font-mono">${matchedCount}</b> mã từ file <b>${escapeHtml(file.name)}</b> lên bảng <b>Lập phiếu kiểm kê</b>
          • Có <b class="font-mono ${diffItemsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}">${diffItemsCount}</b> mã chênh lệch
          • Tổng tiền lệch: <b class="font-mono ${getDiffColorClass(importedTotalDiffVal)}">${escapeHtml(diffMoneyStr)}</b>.
          ${autoSaveError ? `<span class="text-rose-600 dark:text-rose-400 font-semibold">Lưu tự động chưa thành công (${escapeHtml(autoSaveError)}) — vui lòng bấm "Lưu phiếu kiểm kê" bên dưới để lưu lại.</span>` : ''}
        `;
      }

      if (unmatchedEl) {
        if (unmatchedCodes.length > 0) {
          const preview = unmatchedCodes.slice(0, 15).join(', ');
          const extra = unmatchedCodes.length > 15 ? ` ... (+${unmatchedCodes.length - 15} mã khác)` : '';
          unmatchedEl.textContent = `Bỏ qua ${unmatchedCodes.length} mã không có trong danh mục site hiện tại: ${preview}${extra}`;
          unmatchedEl.classList.remove('hidden');
        } else {
          unmatchedEl.classList.add('hidden');
          unmatchedEl.textContent = '';
        }
      }
      banner.classList.remove('hidden');
      if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
        lucide.createIcons({ root: banner });
      }
    }

    if (typeof showToast === 'function') {
      const extraMsg = unmatchedCodes.length > 0 ? ` (${unmatchedCodes.length} mã không khớp bỏ qua)` : '';
      if (savedSlip?.count_code) {
        showToast(`Đã import & lưu phiếu ${savedSlip.count_code} (${matchedCount} mã)${extraMsg}!`, unmatchedCodes.length > 0 ? 'warning' : 'success');
      } else if (isAllSelected || allRowsAreAll) {
        showToast(`Đã nạp ${matchedCount} mã — hãy chọn Điểm bán cụ thể để lưu vào Lịch sử!`, 'warning');
      } else if (autoSaveError) {
        showToast(`Đã nạp ${matchedCount} mã nhưng lưu tự động lỗi: ${autoSaveError}`, 'error');
      }
    }
  } catch (err: any) {
    console.error('importAuditExcel error:', err);
    if (typeof showToast === 'function') showToast('Lỗi Import Excel: ' + err.message, 'error');
  } finally {
    if (inputEl) inputEl.value = '';
    if (typeof hideLoading === 'function') hideLoading();
  }
}

function getLocalIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function saveAudit(options?: {
  fromImport?: boolean;
  importFileName?: string;
}): Promise<{ success: boolean; data?: any; error?: string }> {
  const fromImport = Boolean(options?.fromImport);
  if (!auditRawItems || !auditRawItems.length) {
    if (!fromImport && typeof showToast === 'function') showToast('Không có dữ liệu mặt hàng để lưu!', 'warning');
    return { success: false, error: 'Không có dữ liệu mặt hàng để lưu' };
  }

  const rawKkSite = (document.getElementById('kkSite') as HTMLSelectElement | null)?.value || '';
  const globalVal = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '';
  const rawSite = (rawKkSite && rawKkSite.toUpperCase() !== 'ALL' ? rawKkSite : '')
    || globalVal
    || localStorage.getItem('orbit_user_site')
    || currentAuditMeta?.site_code
    || '';
  const isAllSelected = !rawSite || rawSite.toUpperCase() === 'ALL' || rawSite.toLowerCase().includes('tất cả');
  const allRowsAreAll = auditRawItems.every((it) => !it.site_code || String(it.site_code).toUpperCase() === 'ALL');
  if (isAllSelected || allRowsAreAll) {
    if (!fromImport && typeof showToast === 'function') showToast('Vui lòng chọn một Điểm bán (Site) cụ thể trước khi lưu kiểm kê!', 'warning');
    return { success: false, error: 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi lưu kiểm kê!' };
  }

  const selectedItems = auditRawItems.filter((it) => auditSelectedKeys.has(getAuditItemKey(it)));
  if (!selectedItems.length) {
    if (!fromImport && typeof showToast === 'function') showToast('Vui lòng tích chọn hoặc nhập số lượng ít nhất 1 mặt hàng cần lưu kiểm kê!', 'warning');
    return { success: false, error: 'Chưa có mặt hàng nào được chọn để lưu' };
  }

  if (typeof showLoading === 'function') {
    showLoading(fromImport ? 'Đang lưu phiếu kiểm kê từ file Excel & đồng bộ lịch sử...' : 'Đang lưu phiếu kiểm kê...');
  }

  try {
    const monthVal = (document.getElementById('kkMonth') as HTMLInputElement | null)?.value || '';
    const slipNote = (document.getElementById('kkSlipNote') as HTMLInputElement | null)?.value?.trim()
      || (options?.importFileName ? `Import Excel: ${options.importFileName}` : '');
    const todayIso = getLocalIsoDate();
    const currentUserName = getCurrentAuditAccountLabel();
    const siteCodeResolved = (typeof extractSiteCode === 'function' ? extractSiteCode(rawSite) : rawSite) || rawSite;

    const payload = {
      count_date: todayIso,
      month_period: monthVal || currentAuditMeta?.period_month || '',
      opening_date: currentAuditMeta?.opening_date || '',
      notes: slipNote,
      created_by: currentUserName,
      items: selectedItems.map((it) => {
        const key = getAuditItemKey(it);
        const tonDau = getOpeningQty(it);
        const nhapKy = getReceiptQty(it);
        const suDung = getUsageQty(it);
        const tonSoSach = tonDau + nhapKy - suDung;
        const tonThucTe = getActualClosingQty(it);
        const price = getPriceVal(it);
        return {
          id: it.id,
          site_code: it.site_code || siteCodeResolved,
          item_code: it.item_code,
          item_name: it.item_name,
          unit: it.unit,
          price,
          opening: tonDau,
          receipt_qty: nhapKy,
          usage: suDung,
          book_closing: tonSoSach,
          actual_closing: tonThucTe,
          closing: tonThucTe,
          note: auditNotesMap.get(key) || ''
        };
      })
    };

    const { email: callerEmail } = getLoggedInAuditUser();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (callerEmail) headers['X-User-Email'] = callerEmail;

    const res = await fetch('/api/inventory-audit', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json.success) {
      const codeStr = json.data?.count_code ? ` (${json.data.count_code})` : '';
      if (!fromImport && typeof showToast === 'function') {
        showToast(`Lưu phiếu kiểm kê${codeStr} thành công (${selectedItems.length} mã)!`, 'success');
      }
      // Giữ nguyên số đã lưu trên các dòng Lập phiếu kiểm kê (usage_t11, actual_closing) nhưng chốt bỏ danh sách chọn tạm
      auditSelectedKeys.clear();
      const slipNoteEl = document.getElementById('kkSlipNote') as HTMLInputElement | null;
      if (slipNoteEl) slipNoteEl.value = '';
      if (!fromImport) {
        document.getElementById('kkImportSummaryBanner')?.classList.add('hidden');
      }
      renderAuditList(auditItems);
      if (typeof updateAuditKpisAndChart === 'function') updateAuditKpisAndChart(auditItems);

      // Đồng bộ ngay Lịch sử các phiếu kiểm kê (tab Kiểm kê kỳ & tab Kiểm kê hằng ngày)
      await loadPortalAuditHistory(siteCodeResolved);
      if (typeof (window as any).loadFnbCountsHistory === 'function') {
        try {
          await (window as any).loadFnbCountsHistory(siteCodeResolved);
        } catch {}
      }
      return { success: true, data: json.data };
    } else {
      const errMsg = json.error || 'Thất bại';
      if (!fromImport && typeof showToast === 'function') showToast('Lỗi lưu kiểm kê: ' + errMsg, 'error');
      return { success: false, error: errMsg };
    }
  } catch (e: any) {
    const errMsg = e?.message || 'Lỗi kết nối';
    if (!fromImport && typeof showToast === 'function') showToast('Lỗi: ' + errMsg, 'error');
    return { success: false, error: errMsg };
  } finally {
    if (!fromImport && typeof hideLoading === 'function') hideLoading();
  }
}

export async function exportAuditExcel(): Promise<void> {
  const selectedItems = auditRawItems.filter((it) => auditSelectedKeys.has(getAuditItemKey(it)));
  const sourceItems = selectedItems.length > 0 ? selectedItems : auditItems;

  if (!sourceItems || !sourceItems.length) {
    if (typeof showToast === 'function') showToast('Không có dữ liệu để xuất Excel!', 'warning');
    return;
  }

  const site = (document.getElementById('kkSite') as HTMLSelectElement | null)?.value
    || (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value
    || localStorage.getItem('orbit_user_site')
    || 'ALL';
  const isAll = !site || site.toUpperCase() === 'ALL' || site.toLowerCase().includes('tất cả');
  const siteCode = isAll ? 'ALL' : ((typeof extractSiteCode === 'function' ? extractSiteCode(site) : site) || 'ALL');
  const todayIso = new Date().toISOString().slice(0, 10);
  const monthVal = (document.getElementById('kkMonth') as HTMLInputElement | null)?.value || currentAuditMeta?.period_month || '';
  const slipNote = (document.getElementById('kkSlipNote') as HTMLInputElement | null)?.value?.trim() || '';
  const creatorLabel = getCurrentAuditAccountLabel();

  await exportStockCountSlipExcel({
    count_code: `KK-${todayIso.replace(/-/g, '')}-${siteCode}`,
    site_code: siteCode,
    count_date: todayIso,
    count_type: 'PERIODIC',
    month_period: monthVal,
    opening_date: currentAuditMeta?.opening_date || undefined,
    created_by: creatorLabel,
    status_label: selectedItems.length > 0 ? 'PHIẾU KIỂM KÊ CÁC MÃ ĐÃ CHỌN' : 'BẢNG KIỂM KÊ TỒN KHO KỲ',
    notes: slipNote || (monthVal ? `Kiểm kê tồn kho kỳ ${monthVal}` : 'Kiểm kê tồn kho kỳ tại điểm bán'),
    lines: sourceItems.map((it) => {
      const key = getAuditItemKey(it);
      const tonDau = getOpeningQty(it);
      const nhapKy = getReceiptQty(it);
      const suDung = getUsageQty(it);
      const tonSoSach = tonDau + nhapKy - suDung;
      const tonThucTe = getActualClosingQty(it);
      const diffQty = tonThucTe - tonSoSach;
      const price = getPriceVal(it);
      return {
        item_code: it.item_code,
        item_name: it.item_name,
        unit: it.unit || '',
        opening_qty: tonDau,
        receipt_qty: nhapKy,
        usage_qty: suDung,
        book_qty: tonSoSach,
        count_qty: tonThucTe,
        diff_qty: diffQty,
        unit_price: price,
        diff_val: diffQty * price,
        note: auditNotesMap.get(key) || ''
      };
    })
  });
}
