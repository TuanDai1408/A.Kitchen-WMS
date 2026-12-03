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
declare const exportStyledExcel: (fileName: string, sheetName: string, headers: string[], dataRows: any[][], numCols?: number[], codeCols?: number[]) => void;
declare const updateAuditKpisAndChart: (items: any[]) => void;
declare const extractSiteCode: (site: string) => string;
declare const lucide: any;
declare const App: any;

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

function getPriceVal(it: AuditItem): number {
  const p = parseFloat(String(it?.price || 0));
  return Number.isFinite(p) ? p : 0;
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

    // Đồng bộ kỳ kiểm kê (Tháng) nếu người dùng chưa chọn tay
    const monthEl = document.getElementById('kkMonth') as HTMLInputElement | null;
    if (monthEl && !monthEl.value && meta.period_month && /^\d{4}-\d{2}$/.test(meta.period_month)) {
      monthEl.value = meta.period_month;
    }

    // Populate SAP snapshot date dropdown (ưu tiên mốc cuối tháng trước làm Tồn đầu kỳ)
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

    // Hiển thị ghi chú công thức & mốc ngày chốt đầu kỳ / kỳ nhập kho
    const hintEl = document.getElementById('kkFormulaHint');
    if (hintEl) {
      const openDateStr = meta.opening_date ? formatAuditDateVi(meta.opening_date) : '—';
      const periodStr = meta.period_month
        ? `${meta.period_month.slice(5, 7)}/${meta.period_month.slice(0, 4)}`
        : '—';
      const isPrevEnd = !!(meta.opening_date && meta.prev_month_end_date && meta.opening_date === meta.prev_month_end_date);
      const openBadge = isPrevEnd ? 'cuối tháng trước' : 'mốc SAP chọn';
      hintEl.textContent = `Tồn cuối kỳ = Tồn đầu kỳ (${openDateStr} – ${openBadge}) + Nhập kho kỳ (${periodStr}) − Sử dụng kỳ`;
    }
    const openColHint = document.getElementById('kkOpeningDateColHint');
    if (openColHint) {
      openColHint.textContent = meta.opening_date ? ` (${formatAuditDateVi(meta.opening_date)})` : '';
    }

    if (json.success && json.data && json.data.length) {
      auditRawItems = json.data;
      auditItems = json.data;
      syncAppAudit();

      populateAuditFilters(meta);
      filterAuditItems();
    } else {
      auditRawItems = [];
      auditItems = [];
      syncAppAudit();

      if (tbody) tbody.innerHTML = '<tr><td colspan="11" class="p-8 text-center text-gray-400 dark:text-gray-500 text-xs">Điểm bán này chưa có dữ liệu tồn kho trong bảng SAP (wms.mb52_stock_daily).</td></tr>';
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

    const tonDau = getOpeningQty(it);
    const nhapKy = getReceiptQty(it);
    const suDung = it.usage_t11;
    const isCounted = suDung !== null && suDung !== undefined;
    if (status === 'COUNTED' && !isCounted) return false;
    if (status === 'UNCOUNTED' && isCounted) return false;
    if (status === 'DIFF') {
      const tonKhaDung = tonDau + nhapKy;
      const tonCuoi = tonKhaDung - getUsageQty(it);
      if (Math.abs(tonCuoi - tonKhaDung) < 0.0001 && (!suDung || Number(suDung) === 0)) return false;
    }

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
  let totalReceipt = 0;
  let totalUsage = 0;
  let totalValue = 0;
  for (const it of selectedItems) {
    const tonDau = getOpeningQty(it);
    const nhapKy = getReceiptQty(it);
    const suDung = getUsageQty(it);
    const tonCuoi = tonDau + nhapKy - suDung;
    const price = getPriceVal(it);
    totalReceipt += nhapKy;
    totalUsage += suDung;
    totalValue += tonCuoi * price;
  }

  const count = selectedItems.length;
  const slipCountEl = document.getElementById('kkSlipCount');
  const totalItemsEl = document.getElementById('kkSelectedTotalItems');
  const totalReceiptEl = document.getElementById('kkSelectedTotalReceipt');
  const totalUsageEl = document.getElementById('kkSelectedTotalUsage');
  const totalValEl = document.getElementById('kkSelectedTotalValue');
  const btnSave = document.getElementById('btnSaveAuditBottom') as HTMLButtonElement | null;

  if (slipCountEl) slipCountEl.textContent = String(count);
  if (totalItemsEl) totalItemsEl.textContent = String(count);
  if (totalReceiptEl) totalReceiptEl.textContent = formatAuditQty(totalReceipt);
  if (totalUsageEl) totalUsageEl.textContent = formatAuditQty(totalUsage);
  if (totalValEl) totalValEl.textContent = Math.round(totalValue).toLocaleString('vi-VN') + ' ₫';

  if (btnSave) {
    btnSave.disabled = count === 0;
    btnSave.classList.toggle('opacity-50', count === 0);
    btnSave.classList.toggle('cursor-not-allowed', count === 0);
  }
}

export function renderAuditSelectedSlip(): void {
  const slipBox = document.getElementById('kkSelectedSlip');
  const slipList = document.getElementById('kkSelectedSlipList');
  const selectedItems = auditRawItems.filter((it) => auditSelectedKeys.has(getAuditItemKey(it)));
  const count = selectedItems.length;

  updateAuditSlipTotals();

  adjustListHeightForSubTable(
    count > 0,
    'kkTableScrollWrap',
    'kkMobileCards',
    '420px',
    '400px',
    '280px',
    '260px'
  );

  if (!slipBox || !slipList) return;
  if (count === 0) {
    slipBox.classList.add('hidden');
    slipList.innerHTML = '';
    return;
  }

  slipBox.classList.remove('hidden');
  slipList.innerHTML = selectedItems.map((it, idx) => {
    const key = getAuditItemKey(it);
    const keySafe = escapeHtml(key).replace(/'/g, '&#39;');
    const tonDau = getOpeningQty(it);
    const nhapKy = getReceiptQty(it);
    const suDung = getUsageQty(it);
    const tonCuoi = tonDau + nhapKy - suDung;
    const price = getPriceVal(it);
    const thanhTien = tonCuoi * price;
    const noteVal = auditNotesMap.get(key) || '';
    const closeColorCls = tonCuoi < -0.0001
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-brand-600 dark:text-brand-400';

    return `
      <tr class="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
        <td class="py-1.5 px-2.5 text-center font-mono text-[11px] text-gray-400">${idx + 1}</td>
        <td class="py-1.5 px-2.5 font-mono text-[11px] font-semibold text-gray-700 dark:text-gray-300">${escapeHtml(it.item_code)}</td>
        <td class="py-1.5 px-2.5 font-medium text-gray-900 dark:text-white text-xs truncate max-w-[200px]" title="${escapeHtml(it.item_name)}">${escapeHtml(it.item_name)}</td>
        <td class="py-1.5 px-2 text-center text-[11px] text-gray-500">${escapeHtml(it.unit || '')}</td>
        <td class="py-1.5 px-2.5 text-right font-mono text-xs text-gray-700 dark:text-gray-300">${formatAuditQty(tonDau)}</td>
        <td class="py-1.5 px-2.5 text-right font-mono text-xs ${nhapKy > 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}">${nhapKy > 0 ? '+' + formatAuditQty(nhapKy) : formatAuditQty(nhapKy)}</td>
        <td class="py-1.5 px-2.5 text-right">
          <input type="number" id="aud-slip-input-${it.id}" min="0" step="any" value="${suDung}"
            class="input num text-right h-7 py-0.5 w-24 text-xs font-mono"
            oninput="onAuditChange(${it.id}, this.value, ${tonDau}, ${price}, 'slip')">
        </td>
        <td class="py-1.5 px-2.5 text-right font-mono font-semibold text-xs ${closeColorCls}" id="aud-slip-close-${it.id}">${formatAuditQty(tonCuoi)}</td>
        <td class="py-1.5 px-2.5 text-right font-mono font-semibold text-xs text-gray-900 dark:text-white price-col" id="aud-slip-value-${it.id}">${Math.round(thanhTien).toLocaleString('vi-VN')} ₫</td>
        <td class="py-1.5 px-2.5">
          <input type="text" value="${escapeHtml(noteVal)}" placeholder="Ghi chú..."
            class="input h-7 py-0.5 px-2 text-[11px] w-full"
            oninput="onAuditNoteChange('${keySafe}', this.value)">
        </td>
        <td class="py-1.5 px-2 text-center">
          <button type="button" onclick="removeAuditSelectedItem('${keySafe}')" title="Bỏ chọn mặt hàng này"
            class="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors">
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

export function renderAuditList(items?: AuditItem[]): void {
  const tbody = document.getElementById('kkBody');
  const mob = document.getElementById('kkMobileCards');
  const list = items || auditItems;

  if (!list || !list.length) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="11" class="p-8 text-center text-gray-400 dark:text-gray-500 text-xs">Không tìm thấy sản phẩm nào khớp với bộ lọc / từ khóa.</td></tr>';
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
      const tonCuoi = tonDau + nhapKy - suDung;
      const price = getPriceVal(it);
      const thanhTien = tonCuoi * price;
      const catLabel = (it.nhom_hang && it.nhom_hang !== 'Chưa phân loại') ? it.nhom_hang : (it.nganh_hang || 'Vật tư');
      const closeColorCls = tonCuoi < -0.0001
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-brand-600 dark:text-brand-400';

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
            <div class="code text-gray-400 dark:text-gray-500 text-[10px] font-mono">${escapeHtml(it.warehouse_code || 'Kho')}</div>
          </td>
          <td>
            <span class="badge badge-neutral max-w-[160px] truncate text-xs" title="${escapeHtml(catLabel)}">
              ${escapeHtml(catLabel)}
            </span>
          </td>
          <td class="text-center text-gray-600 dark:text-gray-300 font-medium text-xs">${escapeHtml(it.unit || '')}</td>
          <td class="col-num text-right num font-mono text-xs price-col">${price > 0 ? Math.round(price).toLocaleString('vi-VN') + ' ₫' : '<span class="text-gray-400">0 ₫</span>'}</td>
          <td class="col-num text-right num font-medium text-gray-900 dark:text-white font-mono text-xs">${formatAuditQty(tonDau)}</td>
          <td class="col-num text-right num font-mono text-xs ${nhapKy > 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-gray-400 dark:text-gray-500'}">${nhapKy > 0 ? '+' + formatAuditQty(nhapKy) : formatAuditQty(nhapKy)}</td>
          <td class="text-right">
            <input type="number" id="aud-input-${it.id}" min="0" step="any" value="${suDung}"
              class="input num text-right h-8 py-1 w-24 text-xs font-mono"
              oninput="onAuditChange(${it.id}, this.value, ${tonDau}, ${price}, 'table')">
          </td>
          <td class="col-num text-right num font-semibold ${closeColorCls} font-mono text-xs" id="aud-close-${it.id}">${formatAuditQty(tonCuoi)}</td>
          <td class="col-num text-right num font-semibold text-gray-900 dark:text-white font-mono text-xs price-col" id="aud-value-${it.id}">${Math.round(thanhTien).toLocaleString('vi-VN')} ₫</td>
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
      const tonCuoi = tonDau + nhapKy - suDung;
      const price = getPriceVal(it);
      const thanhTien = tonCuoi * price;
      const catLabel = (it.nhom_hang && it.nhom_hang !== 'Chưa phân loại') ? it.nhom_hang : (it.nganh_hang || 'Vật tư');
      const closeColorCls = tonCuoi < -0.0001
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-brand-600 dark:text-brand-400';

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
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs p-2.5 rounded-lg bg-gray-50 dark:bg-gray-800/50">
            <div class="text-center">
              <div class="text-[10px] text-gray-500 dark:text-gray-400">Tồn đầu kỳ</div>
              <div class="num font-semibold text-gray-900 dark:text-white font-mono">${formatAuditQty(tonDau)}</div>
            </div>
            <div class="text-center">
              <div class="text-[10px] text-gray-500 dark:text-gray-400">Nhập kho kỳ</div>
              <div class="num font-semibold font-mono ${nhapKy > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}">${nhapKy > 0 ? '+' + formatAuditQty(nhapKy) : formatAuditQty(nhapKy)}</div>
            </div>
            <div class="text-center">
              <div class="text-[10px] text-gray-500 dark:text-gray-400">Sử dụng kỳ</div>
              <input type="number" id="aud-mob-input-${it.id}" min="0" step="any" value="${suDung}"
                class="input num text-center h-8 py-1 w-full text-xs font-mono"
                oninput="onAuditChange(${it.id}, this.value, ${tonDau}, ${price}, 'mobile')">
            </div>
            <div class="text-center">
              <div class="text-[10px] text-gray-500 dark:text-gray-400">Tồn cuối kỳ</div>
              <div class="num font-semibold ${closeColorCls} font-mono" id="aud-mob-close-${it.id}">${formatAuditQty(tonCuoi)}</div>
            </div>
          </div>
          <div class="flex items-center justify-between text-xs pt-1 px-1">
            <span class="text-gray-500 dark:text-gray-400">Thành tiền tồn:</span>
            <span class="num font-semibold text-gray-900 dark:text-white font-mono" id="aud-mob-value-${it.id}">${Math.round(thanhTien).toLocaleString('vi-VN')} ₫</span>
          </div>
        </div>
      `;
    }).join('');
  }

  renderAuditSelectedSlip();
}

export function onAuditChange(
  id: any,
  val: any,
  tonTruoc: number,
  price: number = 0,
  source: 'table' | 'mobile' | 'slip' = 'table'
): void {
  const it = auditRawItems.find((i) => i.id == id);
  if (!it) return;

  const parsedVal = val === '' ? null : (parseFloat(val) || 0);
  it.usage_t11 = parsedVal;
  const tonDau = Number.isFinite(getOpeningQty(it)) ? getOpeningQty(it) : tonTruoc;
  const nhapKy = getReceiptQty(it);
  const suDung = parsedVal || 0;
  const tonCuoi = tonDau + nhapKy - suDung;
  const effectivePrice = getPriceVal(it) || price || 0;
  const formattedClose = formatAuditQty(tonCuoi);
  const formattedValue = Math.round(tonCuoi * effectivePrice).toLocaleString('vi-VN') + ' ₫';
  const isNeg = tonCuoi < -0.0001;

  const closeIds = [`aud-close-${id}`, `aud-mob-close-${id}`, `aud-slip-close-${id}`];
  for (const cid of closeIds) {
    const el = document.getElementById(cid);
    if (el) {
      el.textContent = formattedClose;
      el.classList.toggle('text-rose-600', isNeg);
      el.classList.toggle('dark:text-rose-400', isNeg);
      el.classList.toggle('text-brand-600', !isNeg);
      el.classList.toggle('dark:text-brand-400', !isNeg);
    }
  }

  const valIds = [`aud-value-${id}`, `aud-mob-value-${id}`, `aud-slip-value-${id}`];
  for (const vid of valIds) {
    const el = document.getElementById(vid);
    if (el) el.textContent = formattedValue;
  }

  const inputValueStr = val === '' ? '' : String(suDung);
  if (source !== 'table') {
    const deskIn = document.getElementById(`aud-input-${id}`) as HTMLInputElement | null;
    if (deskIn) deskIn.value = inputValueStr;
  }
  if (source !== 'mobile') {
    const mobIn = document.getElementById(`aud-mob-input-${id}`) as HTMLInputElement | null;
    if (mobIn) mobIn.value = inputValueStr;
  }
  if (source !== 'slip') {
    const slipIn = document.getElementById(`aud-slip-input-${id}`) as HTMLInputElement | null;
    if (slipIn) slipIn.value = inputValueStr;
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
}

export async function saveAudit(): Promise<void> {
  if (!auditRawItems || !auditRawItems.length) {
    if (typeof showToast === 'function') showToast('Không có dữ liệu mặt hàng để lưu!', 'warning');
    return;
  }

  const rawSite = (document.getElementById('kkSite') as HTMLSelectElement | null)?.value
    || (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value
    || localStorage.getItem('orbit_user_site')
    || '';
  const isAllSelected = !rawSite || rawSite.toUpperCase() === 'ALL' || rawSite.toLowerCase().includes('tất cả');
  const allRowsAreAll = auditRawItems.every((it) => !it.site_code || String(it.site_code).toUpperCase() === 'ALL');
  if (isAllSelected || allRowsAreAll) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn một Điểm bán (Site) cụ thể trước khi lưu kiểm kê!', 'warning');
    return;
  }

  const selectedItems = auditRawItems.filter((it) => auditSelectedKeys.has(getAuditItemKey(it)));
  if (!selectedItems.length) {
    if (typeof showToast === 'function') showToast('Vui lòng tích chọn hoặc nhập số lượng ít nhất 1 mặt hàng cần lưu kiểm kê!', 'warning');
    return;
  }

  if (typeof showLoading === 'function') showLoading('Đang lưu phiếu kiểm kê...');

  try {
    const monthVal = (document.getElementById('kkMonth') as HTMLInputElement | null)?.value || '';
    const slipNote = (document.getElementById('kkSlipNote') as HTMLInputElement | null)?.value?.trim() || '';
    const todayIso = new Date().toISOString().split('T')[0];
    const currentUserName = getCurrentAuditAccountLabel();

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
        const price = getPriceVal(it);
        return {
          id: it.id,
          site_code: it.site_code,
          item_code: it.item_code,
          item_name: it.item_name,
          unit: it.unit,
          price,
          opening: tonDau,
          receipt_qty: nhapKy,
          usage: suDung,
          closing: tonDau + nhapKy - suDung,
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
      if (typeof showToast === 'function') {
        showToast(`Lưu phiếu kiểm kê${codeStr} thành công (${selectedItems.length} mã)!`, 'success');
      }
      auditSelectedKeys.clear();
      auditNotesMap.clear();
      const slipNoteEl = document.getElementById('kkSlipNote') as HTMLInputElement | null;
      if (slipNoteEl) slipNoteEl.value = '';
      renderAuditList(auditItems);
      if (typeof updateAuditKpisAndChart === 'function') updateAuditKpisAndChart(auditItems);
      await loadPortalAuditHistory();
    } else {
      if (typeof showToast === 'function') showToast('Lỗi lưu kiểm kê: ' + (json.error || 'Thất bại'), 'error');
    }
  } catch (e: any) {
    if (typeof showToast === 'function') showToast('Lỗi: ' + e.message, 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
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
      const tonCuoi = tonDau + nhapKy - suDung;
      const price = getPriceVal(it);
      return {
        item_code: it.item_code,
        item_name: it.item_name,
        unit: it.unit || '',
        book_qty: tonDau,
        receipt_qty: nhapKy,
        usage_qty: suDung,
        count_qty: tonCuoi,
        diff_qty: tonCuoi - (tonDau + nhapKy),
        unit_price: price,
        note: auditNotesMap.get(key) || ''
      };
    })
  });
}
