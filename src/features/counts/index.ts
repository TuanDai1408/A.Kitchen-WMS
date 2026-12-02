import { getActiveFnbCountSite } from './helpers';
import {
  populateFnbCountFilters,
  populateFnbCountNhomHangDropdown,
  onFnbCountNganhHangChange,
  onFnbCountFilterChange,
  onFnbCountSearch,
  onFnbCountDateChange,
  onFnbCountSiteChange,
  toggleBlindCount,
  onCountInputChange,
  onCountNoteChange,
  renderFnbCountsTable,
  saveFnbCountAudit
} from './count-table';
import {
  loadFnbCountsHistory,
  renderCountsHistoryInto,
  viewCountDetail,
  exportCountById,
  exportCurrentCountDetail,
  closeInvDetailModal,
  openEditCountModal,
  onEditCountLineQtyChange,
  onEditCountLineNoteChange,
  closeEditCountModal,
  saveEditCount,
  confirmDeleteCount,
  closeDeleteCountModal,
  executeDeleteCount
} from './history';
import { exportCountSheetExcel } from './export';
import { exportStockCountSlipExcel } from './export-slip';

export * from './types';
export * from './helpers';
export * from './count-table';
export * from './history';
export * from './export';
export * from './export-slip';

declare const window: any;

export async function loadFnbCounts(): Promise<void> {
  const siteCode = getActiveFnbCountSite();
  const isAll = siteCode === 'ALL';
  const siteSel = document.getElementById('fnbCountSiteSelect') as HTMLSelectElement | null;
  if (siteSel) {
    if (!Array.from(siteSel.options).some(o => o.value.toUpperCase() === siteCode)) {
      siteSel.add(new Option(isAll ? 'Tất cả điểm bán (Toàn chuỗi)' : siteCode, siteCode), isAll ? 0 : undefined);
    }
    siteSel.value = siteCode;
  }

  // Sync site badge in UI
  const sites = (typeof window.getAppSitesList === 'function' ? window.getAppSitesList() : []);
  const siteObj = sites.find((s: any) => s.code.toUpperCase() === siteCode.toUpperCase());
  const siteName = isAll ? 'Tất cả điểm bán (Toàn chuỗi)' : (siteObj ? (siteObj.ten || siteObj.name) : siteCode);
  const badgeEl = document.getElementById('fnbCountCurrentSiteBadge');
  if (badgeEl) badgeEl.textContent = siteName;

  // Sync default date
  const dp = document.getElementById('fnbCountDatePicker') as HTMLInputElement | null;
  if (dp && !dp.value) dp.value = new Date().toISOString().slice(0, 10);

  // Apply blind_count_default from System Config on first open
  try {
    if (typeof window.preloadSystemConfig === 'function') {
      const sysCfg = await window.preloadSystemConfig();
      if (!window.__fnbBlindCountInitialized && sysCfg && typeof sysCfg.blind_count_default === 'boolean') {
        window.__fnbBlindCountInitialized = true;
        window.gFnbBlindCount = sysCfg.blind_count_default;
        const chk = document.getElementById('fnbBlindCountToggle') as HTMLInputElement | null;
        if (chk) chk.checked = Boolean(sysCfg.blind_count_default);
      }
    }
  } catch {}

  try {
    if (typeof window.showLoading === 'function') window.showLoading('Tải danh mục kiểm kê của ' + siteCode + '...');
    const res = await fetch(`/api/fnb/stock/items-for-site?site_code=${encodeURIComponent(siteCode)}&no-cache=1`);
    const json = await res.json();
    if (json.success && json.data) {
      window.gFnbAllItems = json.data.items || [];
      populateFnbCountFilters();
      renderFnbCountsTable();
    } else {
      window.gFnbAllItems = [];
      populateFnbCountFilters();
      renderFnbCountsTable();
    }

    loadFnbCountsHistory(siteCode);
  } catch (err: any) {
    console.error('loadFnbCounts error:', err);
    if (typeof window.showToast === 'function') window.showToast('Lỗi tải dữ liệu kiểm kê: ' + err.message);
  } finally {
    if (typeof window.hideLoading === 'function') window.hideLoading();
  }
}

// Attach all functions & globals to window for complete backwards compatibility
const win = window as any;

win.gFnbAllItems = win.gFnbAllItems || [];
win.gCurrentCountItems = win.gCurrentCountItems || [];
win.gFnbBlindCount = win.gFnbBlindCount || false;
win.gFnbNganhMap = win.gFnbNganhMap || null;

// Helpers
win.getActiveFnbCountSite = getActiveFnbCountSite;

// Main Orchestrator
win.loadFnbCounts = loadFnbCounts;

// Table & Filters
win.populateFnbCountFilters = populateFnbCountFilters;
win.populateFnbCountNhomHangDropdown = populateFnbCountNhomHangDropdown;
win.onFnbCountNganhHangChange = onFnbCountNganhHangChange;
win.onFnbCountFilterChange = onFnbCountFilterChange;
win.onFnbCountSearch = onFnbCountSearch;
win.onFnbCountDateChange = onFnbCountDateChange;
win.onFnbCountSiteChange = onFnbCountSiteChange;
win.toggleBlindCount = toggleBlindCount;
win.onCountInputChange = onCountInputChange;
win.onCountNoteChange = onCountNoteChange;
win.renderFnbCountsTable = renderFnbCountsTable;
win.saveFnbCountAudit = saveFnbCountAudit;

// History & Detail Modal
win.loadFnbCountsHistory = loadFnbCountsHistory;
win.renderCountsHistoryInto = renderCountsHistoryInto;
win.viewCountDetail = viewCountDetail;
win.closeInvDetailModal = closeInvDetailModal;
win.openEditCountModal = openEditCountModal;
win.onEditCountLineQtyChange = onEditCountLineQtyChange;
win.onEditCountLineNoteChange = onEditCountLineNoteChange;
win.closeEditCountModal = closeEditCountModal;
win.saveEditCount = saveEditCount;
win.confirmDeleteCount = confirmDeleteCount;
win.closeDeleteCountModal = closeDeleteCountModal;
win.executeDeleteCount = executeDeleteCount;

// Excel Export
win.exportCountSheetExcel = exportCountSheetExcel;
win.exportStockCountSlipExcel = exportStockCountSlipExcel;
win.exportCountById = exportCountById;
win.exportCurrentCountDetail = exportCurrentCountDetail;
