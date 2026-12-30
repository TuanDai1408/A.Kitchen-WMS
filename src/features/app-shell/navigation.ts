import { AppState } from './types';
import { shouldRefreshTab, markTabLoaded, invalidateTabCache } from './cache-utils';
import { closeSidebar } from './sidebar';
import { closeMobileMenuHub, updateMobileNavState } from './mobile-hub';
import { showLoading, hideLoading, showToast } from './ui-feedback';
import { initTailadminCharts } from './charts';

declare const lucide: any;

export const App: AppState = {
  currentBranch: (typeof localStorage !== 'undefined' ? (localStorage.getItem('orbit_user_site') || 'k001') : 'k001').toLowerCase(),
  sites: [],
  siteObjs: [],
  vungMien: [],
  loaiHoaDon: [],
  items: [],
  auditItems: [],
  fefoItems: [],
  ropItems: [],
  user: null
};

export const gFnbSitesList: any[] = [
  { id: 'K001', code: 'K001', name: 'K001 - MN Bếp Ăn Đại Học Hùng Vương', region: 'Miền Nam' },
  { id: 'K002', code: 'K002', name: 'K002 - Bệnh viện Đại Học Quốc Tế Hồng Bàng', region: 'Miền Nam' },
  { id: 'K003', code: 'K003', name: 'K003 - A.Kitchen - Miền Nam', region: 'Miền Nam' },
  { id: 'K004', code: 'K004', name: 'K004 - MN A.Kitchen - Thuận An', region: 'Miền Nam' },
  { id: 'K005', code: 'K005', name: 'K005 - MN A.Kitchen - Hub Thuận An', region: 'Miền Nam' },
  { id: 'K006', code: 'K006', name: 'K006 - MN A.Kitchen - PTNT Quảng Trực', region: 'Miền Nam' },
  { id: 'K101', code: 'K101', name: 'K101 - MN A.Kitchen - IaChia', region: 'Miền Nam' },
  { id: 'K102', code: 'K102', name: 'K102 - MN A.Kitchen - IaDom', region: 'Miền Nam' },
  { id: 'K103', code: 'K103', name: 'K103 - MN A.Kitchen - IaO', region: 'Miền Nam' },
  { id: 'K104', code: 'K104', name: 'K104 - MN A.Kitchen - IaPnôn', region: 'Miền Nam' },
  { id: 'R515', code: 'R515', name: 'R515 - MB Bếp ăn canteen G – Group', region: 'Miền Bắc' },
  { id: 'K800', code: 'K800', name: 'K800 - A.Kitchen - Miền Trung', region: 'Miền Trung' },
  { id: 'K500', code: 'K500', name: 'K500 - MB A Kitchen Hòa Bình', region: 'Miền Bắc' },
  { id: 'K501', code: 'K501', name: 'K501 - Site Julie Sandlau', region: 'Miền Bắc' },
  { id: 'K502', code: 'K502', name: 'K502 - A.Kitchen - Miền Bắc', region: 'Miền Bắc' },
  { id: 'K503', code: 'K503', name: 'K503 - MB A.Kitchen - TTH An Thượng', region: 'Miền Bắc' },
  { id: 'K504', code: 'K504', name: 'K504 - MB A.Kitchen - Hub An Khánh', region: 'Miền Bắc' },
  { id: 'K505', code: 'K505', name: 'K505 - MB A.Kitchen - Hub Đa Phúc', region: 'Miền Bắc' }
];

export let gFnbAllItems: any[] = [];
export let gCurrentCountItems: any[] = [];
export let gFnbBlindCount: boolean = false;

let _activeTabPanel: HTMLElement | null = null;
let _activeNavBtn: HTMLElement | null = null;

export function switchTab(tabId: string, btn?: HTMLElement, forceReload: boolean = false): void {
  if (tabId === 'fnb-stock') tabId = 'wh-dashboard';

  let requestedVoucherSubView: 'upload' | 'search' | null = null;
  let requestedOrderSubView: 'create' | 'history' | null = null;
  if (tabId === 'portal-search') {
    tabId = 'portal-voucher';
    requestedVoucherSubView = 'search';
  } else if (tabId === 'portal-history') {
    tabId = 'portal-order';
    requestedOrderSubView = 'history';
  }

  const w = typeof window !== 'undefined' ? (window as any) : {};
  let curUser = w.gCurrentUser;
  if (!curUser && typeof w.loadPersistedUser === 'function') {
    curUser = w.loadPersistedUser();
    w.gCurrentUser = curUser;
  }

  // 1. Kiểm tra tài khoản bị KHÓA hoàn toàn
  if (curUser && curUser.status === 'LOCKED') {
    tabId = 'tab-account-locked';
  } else if (tabId !== 'tab-403' && tabId !== 'tab-404' && tabId !== 'tab-account-locked') {
    if (typeof w.canAccessTab === 'function' && !w.canAccessTab(tabId)) {
      if (typeof w.showToast === 'function') {
        w.showToast('Bạn không có quyền truy cập chức năng này', 'warning');
      }
      const firstAllowedBtn = document.querySelector('#sidebar .nav-btn:not(.hidden)');
      const safeTabId = firstAllowedBtn ? firstAllowedBtn.getAttribute('data-tab') : 'tab-403';
      tabId = safeTabId || 'tab-403';
    }
  }

  // 1. Instant Synchronous Navigation Update (< 0.5ms latency, zero jank)
  if (!_activeTabPanel) {
    _activeTabPanel = document.querySelector('.tab-panel.active');
  }
  if (_activeTabPanel) {
    _activeTabPanel.classList.remove('active');
  } else {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  }

  const target = document.getElementById(tabId);
  if (target) {
    target.classList.add('active');
    _activeTabPanel = target;
  } else {
    const notFound = document.getElementById('tab-404');
    if (notFound) {
      notFound.classList.add('active');
      _activeTabPanel = notFound;
    }
  }

  // Active Nav Button Update
  if (_activeNavBtn) {
    _activeNavBtn.classList.remove('active', 'menu-item-active', 'bg-brand-500', 'bg-brand-600', 'bg-brand-50', 'text-brand-700', 'text-white', 'font-semibold', 'shadow-xs', 'dark:bg-brand-500', 'dark:bg-brand-500/15', 'dark:text-white', 'dark:text-brand-400');
    _activeNavBtn.classList.add('menu-item-inactive', 'text-gray-700', 'dark:text-gray-300');
    const ic = _activeNavBtn.querySelector('.menu-icon');
    if (ic) {
      ic.classList.remove('text-white', 'text-brand-500', 'dark:text-brand-400');
      ic.classList.add('text-gray-500', 'dark:text-gray-400');
    }
  } else {
    document.querySelectorAll('.nav-btn').forEach(b => {
      b.classList.remove('active', 'menu-item-active', 'bg-brand-500', 'bg-brand-600', 'bg-brand-50', 'text-brand-700', 'text-white', 'font-semibold', 'shadow-xs', 'dark:bg-brand-500', 'dark:bg-brand-500/15', 'dark:text-white', 'dark:text-brand-400');
      b.classList.add('menu-item-inactive', 'text-gray-700', 'dark:text-gray-300');
      const ic = b.querySelector('.menu-icon');
      if (ic) {
        ic.classList.remove('text-white', 'text-brand-500', 'dark:text-brand-400');
        ic.classList.add('text-gray-500', 'dark:text-gray-400');
      }
    });
  }

  if (!btn) {
    btn = document.querySelector(`.nav-btn[data-tab="${tabId}"]`) as HTMLElement;
  }
  if (btn) {
    btn.classList.add('active', 'menu-item-active', 'bg-brand-500', 'text-white', 'font-semibold', 'shadow-xs', 'dark:bg-brand-500', 'dark:text-white');
    btn.classList.remove('menu-item-inactive', 'text-gray-700', 'dark:text-gray-300', 'hover:bg-gray-100');
    const ic = btn.querySelector('.menu-icon');
    if (ic) {
      ic.classList.add('text-white');
      ic.classList.remove('text-gray-500', 'dark:text-gray-400', 'text-brand-500', 'dark:text-brand-400');
    }
    _activeNavBtn = btn;
  }

  // Không lưu các màn hình thông báo hệ thống (tab-403/404/locked) vào localStorage để tránh user bị kẹt mãi ở màn hình chờ phân quyền sau khi đã được cấp quyền
  if (tabId !== 'tab-403' && tabId !== 'tab-404' && tabId !== 'tab-account-locked') {
    try { localStorage.setItem('orbit_active_tab', tabId); } catch (e) {}
    if (typeof w.recordRecentTab === 'function') {
      w.recordRecentTab(tabId);
    }
    if (tabId === 'portal-baocao' && typeof w.checkBcFormDraftBanner === 'function') {
      setTimeout(() => w.checkBcFormDraftBanner(), 80);
    }
    if (tabId === 'wh-dashboard' && typeof w.renderTodayQuickActions === 'function') {
      setTimeout(() => w.renderTodayQuickActions(), 80);
    }
  }

  // Close mobile drawer on tab click (< 1280px)
  if (typeof window !== 'undefined' && window.innerWidth < 1280) {
    closeSidebar();
    closeMobileMenuHub();
  }
  updateMobileNavState(tabId);

  // Reset scroll position cleanly
  const scroller = document.getElementById('mainScrollContainer') || document.querySelector('.overflow-y-auto');
  if (scroller) scroller.scrollTop = 0;

  // 2. Decouple heavy tab data loading into next frame microtask
  const isSystemNoticeTab = tabId === 'tab-403' || tabId === 'tab-404' || tabId === 'tab-account-locked';
  const shouldFetch = !isSystemNoticeTab && (forceReload || shouldRefreshTab(tabId, 60000));
  if (shouldFetch) {
    markTabLoaded(tabId);
    requestAnimationFrame(() => {
      setTimeout(() => {
        const w = typeof window !== 'undefined' ? (window as any) : {};
        const dbAssigned = String((w.gCurrentUser && w.gCurrentUser.assignedSite) || '').trim();
        const savedSite = dbAssigned || localStorage.getItem('orbit_user_site') || '';
        const canSwitch = typeof w.canUserSwitchSite === 'function' ? w.canUserSwitchSite(w.gCurrentUser) : (w.gCurrentUser?.role === 'ADMIN');
        if (!canSwitch && dbAssigned && App.currentBranch !== dbAssigned.toLowerCase()) {
          onGlobalBranchChange(dbAssigned);
        } else if (canSwitch && savedSite && App.currentBranch !== savedSite.toLowerCase()) {
          onGlobalBranchChange(savedSite);
        }

        // Orbit Siba F&B Tab Hooks
        if (tabId === 'fnb-chain' && typeof w.loadFnbChain === 'function') w.loadFnbChain();
        if (tabId === 'fnb-pl' && typeof w.loadFnbPL === 'function') w.loadFnbPL();
        if (tabId === 'fnb-pos' && typeof w.loadFnbPOS === 'function') w.loadFnbPOS();
        if (tabId === 'fnb-stock' && typeof w.loadFnbStock === 'function') w.loadFnbStock();
        if (tabId === 'fnb-counts' && typeof w.loadFnbCounts === 'function') w.loadFnbCounts();
        if (tabId === 'fnb-receipts' && typeof w.loadFnbReceipts === 'function') w.loadFnbReceipts();
        if (tabId === 'fnb-kitchen-issue' && typeof w.loadFnbKitchenIssue === 'function') w.loadFnbKitchenIssue();
        if (tabId === 'fnb-waste' && typeof w.loadFnbWaste === 'function') w.loadFnbWaste();
        if (tabId === 'fnb-sites' && typeof w.loadFnbSites === 'function') w.loadFnbSites();
        if (tabId === 'hr-employees' && typeof w.loadHrEmployees === 'function') w.loadHrEmployees();
        if (tabId === 'user-matrix' && typeof w.loadUserMatrix === 'function') w.loadUserMatrix();
        if (tabId === 'sys-config' && typeof w.loadSystemConfig === 'function') w.loadSystemConfig();

        if (tabId === 'wh-dashboard') {
          initTailadminCharts();
          if (typeof w.loadDashboardSummary === 'function') w.loadDashboardSummary();
        }
        if (tabId === 'wh-stock' && typeof w.loadStockFEFO === 'function') w.loadStockFEFO();
        if (tabId === 'wh-reorder' && typeof w.loadReorderROP === 'function') w.loadReorderROP();
        if (tabId === 'wh-leadtime' && typeof w.loadLeadTime === 'function') w.loadLeadTime();
        if (tabId === 'wh-posap') {
          if (typeof w.loadWhInventory === 'function') w.loadWhInventory();
          else if (typeof w.loadPoSap === 'function') w.loadPoSap();
        }
        if (tabId === 'portal-order') {
          const histView = document.getElementById('orderHistorySubView');
          const isHistActive = requestedOrderSubView === 'history' || (histView && !histView.classList.contains('hidden'));
          if (isHistActive) {
            if (typeof w.loadHistory === 'function') w.loadHistory();
          } else if (typeof w.loadQuota === 'function') {
            w.loadQuota();
          }
        }
        if (tabId === 'portal-voucher') {
          if (typeof w.loadSiteTeamsChannels === 'function') w.loadSiteTeamsChannels();
          const searchView = document.getElementById('ctSearchSubView');
          if ((requestedVoucherSubView === 'search' || (searchView && !searchView.classList.contains('hidden'))) && typeof w.searchVouchers === 'function') {
            w.searchVouchers();
          }
        }
        if (tabId === 'portal-baocao') {
          if (typeof w.loadSiteTeamsChannels === 'function') w.loadSiteTeamsChannels();
          if (typeof w.loadBcStaffList === 'function') w.loadBcStaffList(true);
          if (typeof w.initMealAcceptanceDefaults === 'function') w.initMealAcceptanceDefaults(false);
          if (typeof w.loadMealAcceptanceList === 'function') w.loadMealAcceptanceList();
        }
        if (tabId === 'portal-kiemke' && typeof w.loadAudit === 'function') w.loadAudit();
        if (tabId === 'portal-docs' && typeof w.loadSiteDocuments === 'function') w.loadSiteDocuments(false);
        if (tabId === 'ops-tasks' && typeof w.loadOpsTasks === 'function') w.loadOpsTasks();
        if (tabId === 'bom-planner' && typeof w.loadBomPlannerState === 'function') w.loadBomPlannerState(false);
        if (tabId === 'fnb-input-invoices' && typeof w.loadInputInvoices === 'function') w.loadInputInvoices(Boolean(forceReload));
      }, 0);
    });
  }

  // Sync consolidated sub-view state & active site Teams mapping immediately when switching tabs
  if (tabId === 'portal-voucher') {
    if (typeof w.switchVoucherSubView === 'function') {
      if (requestedVoucherSubView) {
        w.switchVoucherSubView(requestedVoucherSubView);
      } else if (typeof w.canAccessRawTab === 'function' && !w.canAccessRawTab('portal-voucher')) {
        w.switchVoucherSubView('search');
      } else {
        const btnUp = document.getElementById('btnSubTabVoucherUpload');
        if (btnUp) btnUp.classList.remove('hidden');
      }
    }
    if (typeof w.renderSiteTeamsChannelsPanel === 'function') w.renderSiteTeamsChannelsPanel();
    if (typeof w.syncVoucherTeamsSelector === 'function') w.syncVoucherTeamsSelector();
  }
  if (tabId === 'portal-order' && typeof w.switchOrderSubView === 'function') {
    if (requestedOrderSubView) {
      w.switchOrderSubView(requestedOrderSubView);
    } else if (typeof w.canAccessRawTab === 'function' && !w.canAccessRawTab('portal-order')) {
      w.switchOrderSubView('history');
    } else {
      const btnCr = document.getElementById('btnSubTabOrderCreate');
      if (btnCr) btnCr.classList.remove('hidden');
    }
  }

  // Enforce sub-tab visibility (hide disabled sub-tabs & auto-switch away from hidden default)
  if (typeof w.applySubTabVisibilityToUI === 'function') {
    w.applySubTabVisibilityToUI(undefined, tabId);
  }

  // Scoped Lucide icon rendering on active tab only
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    requestAnimationFrame(() => {
      const activeEl = document.getElementById(tabId);
      if (activeEl) lucide.createIcons({ root: activeEl });
    });
  }
}

declare const flatpickr: any;

function formatIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDefaultTwoMonthRange(): { startDate: string; endDate: string } {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth() - 2, end.getDate());
  return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
}

let gGlobalDateRange = getDefaultTwoMonthRange();
let gDateFetchInterceptorInstalled = false;
let gGlobalFlatpickrInstance: any = null;
let gMobileFlatpickrInstance: any = null;
let gMobileSheetFlatpickrInstance: any = null;
let gActiveDatePreset: '7d' | '30d' | '2m' | 'this_month' | null = '2m';

function formatVnShort(iso: string): string {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function formatVnFull(iso: string): string {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function syncMobileDateIndicators(): void {
  const labelEl = document.getElementById('mobileHeaderDateLabel');
  const sheetRangeEl = document.getElementById('mobileDateSheetCurrentRange');
  const presetLabels: Record<'7d' | '30d' | '2m' | 'this_month', string> = {
    '7d': '7 ngày',
    '30d': '30 ngày',
    '2m': '2 tháng',
    'this_month': 'Tháng này'
  };
  if (labelEl) {
    labelEl.textContent = gActiveDatePreset
      ? presetLabels[gActiveDatePreset]
      : `${formatVnShort(gGlobalDateRange.startDate)}–${formatVnShort(gGlobalDateRange.endDate)}`;
  }
  if (sheetRangeEl) {
    sheetRangeEl.textContent = `${formatVnFull(gGlobalDateRange.startDate)} → ${formatVnFull(gGlobalDateRange.endDate)}`;
  }
}

export function openMobileDateSheet(): void {
  const sheet = document.getElementById('mobileDateSheet');
  if (!sheet) return;
  syncMobileDateIndicators();
  sheet.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    requestAnimationFrame(() => lucide.createIcons({ root: sheet }));
  }
}

export function closeMobileDateSheet(): void {
  const sheet = document.getElementById('mobileDateSheet');
  if (!sheet) return;
  sheet.classList.add('hidden');
  document.body.classList.remove('overflow-hidden');
}

export function getGlobalDateRange(): { startDate: string; endDate: string; month: string } {
  return {
    startDate: gGlobalDateRange.startDate,
    endDate: gGlobalDateRange.endDate,
    month: gGlobalDateRange.endDate.slice(0, 7)
  };
}

export function installGlobalDateRangeFetchInterceptor(): void {
  if (typeof window === 'undefined' || gDateFetchInterceptorInstalled || typeof window.fetch !== 'function') return;
  gDateFetchInterceptorInstalled = true;
  const origFetch = window.fetch.bind(window);
  const TARGET_PATHS = [
    '/api/fnb/counts',
    '/api/fnb/receipts',
    '/api/fnb/wastes',
    '/api/fnb/kitchen-issues',
    '/api/fnb/po-list',
    '/api/leadtime',
    '/api/orders',
    '/api/vouchers',
    '/api/audit-logs',
    '/api/system/deleted-records'
  ];

  const wrappedFetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    try {
      const method = (init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET') || 'GET').toUpperCase();
      if (method === 'GET' && typeof input === 'string' && input.startsWith('/api/')) {
        const urlObj = new URL(input, window.location.origin);
        if (TARGET_PATHS.includes(urlObj.pathname)) {
          if (!urlObj.searchParams.has('start_date') && !urlObj.searchParams.has('end_date')) {
            urlObj.searchParams.set('start_date', gGlobalDateRange.startDate);
            urlObj.searchParams.set('end_date', gGlobalDateRange.endDate);
          }
          return origFetch(urlObj.pathname + urlObj.search, init);
        }
      }
    } catch (_) {}
    return origFetch(input, init);
  };

  try {
    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!desc || desc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        writable: true,
        enumerable: desc ? desc.enumerable : true,
        configurable: true
      });
    } else if (desc.writable) {
      window.fetch = wrappedFetch;
    }
  } catch (e) {
    console.warn('[WMS] Could not install date range fetch interceptor:', e);
  }
}
installGlobalDateRangeFetchInterceptor();

export function initGlobalDateRangePicker(): void {
  installGlobalDateRangeFetchInterceptor();
  const el = document.getElementById('globalDateRangePicker') as HTMLInputElement | null;
  if (!el || typeof flatpickr === 'undefined') return;

  const [sy, sm, sd] = gGlobalDateRange.startDate.split('-').map(Number);
  const [ey, em, ed] = gGlobalDateRange.endDate.split('-').map(Number);
  const startDt = new Date(sy, (sm || 1) - 1, sd || 1);
  const endDt = new Date(ey, (em || 1) - 1, ed || 1);

  const hiddenMonth = document.getElementById('globalMonthPicker') as HTMLInputElement | null;
  if (hiddenMonth) hiddenMonth.value = gGlobalDateRange.endDate.slice(0, 7);

  const syncCustomRangeFromDates = (selectedDates: Date[], source: 'desktop' | 'hub' | 'sheet') => {
    if (!selectedDates || selectedDates.length !== 2) return;
    gActiveDatePreset = null;
    document.querySelectorAll('.global-date-preset').forEach(b => {
      b.classList.remove('active', 'bg-brand-500', 'text-white', 'font-bold', 'shadow-2xs', 'border-brand-500');
      b.classList.add('text-gray-600', 'dark:text-gray-300', 'font-medium');
    });
    const sIso = formatIsoDate(selectedDates[0]);
    const eIso = formatIsoDate(selectedDates[1]);
    if (source !== 'desktop' && gGlobalFlatpickrInstance && typeof gGlobalFlatpickrInstance.setDate === 'function') {
      gGlobalFlatpickrInstance.setDate(selectedDates, false);
    }
    if (source !== 'hub' && gMobileFlatpickrInstance && typeof gMobileFlatpickrInstance.setDate === 'function') {
      gMobileFlatpickrInstance.setDate(selectedDates, false);
    }
    if (source !== 'sheet' && gMobileSheetFlatpickrInstance && typeof gMobileSheetFlatpickrInstance.setDate === 'function') {
      gMobileSheetFlatpickrInstance.setDate(selectedDates, false);
    }
    if (source === 'sheet') {
      closeMobileDateSheet();
    }
    onGlobalDateRangeChange(sIso, eIso);
  };

  const localeObj = (flatpickr.l10ns && flatpickr.l10ns.vn) ? flatpickr.l10ns.vn : ((flatpickr.l1ons && flatpickr.l1ons.vn) ? flatpickr.l1ons.vn : 'default');
  gGlobalFlatpickrInstance = flatpickr(el, {
    mode: 'range',
    dateFormat: 'd/m/Y',
    defaultDate: [startDt, endDt],
    locale: localeObj,
    onChange: (selectedDates: Date[]) => syncCustomRangeFromDates(selectedDates, 'desktop')
  });

  const mobEl = document.getElementById('mobileDateRangePicker') as HTMLInputElement | null;
  if (mobEl) {
    gMobileFlatpickrInstance = flatpickr(mobEl, {
      mode: 'range',
      dateFormat: 'd/m/Y',
      defaultDate: [startDt, endDt],
      locale: localeObj,
      onChange: (selectedDates: Date[]) => syncCustomRangeFromDates(selectedDates, 'hub')
    });
  }

  const mobSheetEl = document.getElementById('mobileSheetDateRangePicker') as HTMLInputElement | null;
  if (mobSheetEl) {
    gMobileSheetFlatpickrInstance = flatpickr(mobSheetEl, {
      mode: 'range',
      dateFormat: 'd/m/Y',
      defaultDate: [startDt, endDt],
      locale: localeObj,
      onChange: (selectedDates: Date[]) => syncCustomRangeFromDates(selectedDates, 'sheet')
    });
  }

  syncMobileDateIndicators();
}

export function applyGlobalDatePreset(preset: '7d' | '30d' | '2m' | 'this_month', _btn?: HTMLElement): void {
  const end = new Date();
  let start = new Date();
  if (preset === '7d') {
    start = new Date(end.getTime() - 6 * 86400000);
  } else if (preset === '30d') {
    start = new Date(end.getTime() - 29 * 86400000);
  } else if (preset === 'this_month') {
    start = new Date(end.getFullYear(), end.getMonth(), 1);
  } else {
    start = new Date(end.getFullYear(), end.getMonth() - 2, end.getDate());
  }

  gActiveDatePreset = preset;

  document.querySelectorAll('.global-date-preset').forEach(b => {
    b.classList.remove('active', 'bg-brand-500', 'text-white', 'font-bold', 'shadow-2xs', 'border-brand-500');
    b.classList.add('text-gray-600', 'dark:text-gray-300', 'font-medium');
  });
  document.querySelectorAll(`.global-date-preset[data-preset="${preset}"]`).forEach(targetBtn => {
    targetBtn.classList.add('active', 'bg-brand-500', 'text-white', 'font-bold', 'shadow-2xs', 'border-brand-500');
    targetBtn.classList.remove('text-gray-600', 'dark:text-gray-300', 'font-medium');
  });

  if (gGlobalFlatpickrInstance && typeof gGlobalFlatpickrInstance.setDate === 'function') {
    gGlobalFlatpickrInstance.setDate([start, end], false);
  }
  if (gMobileFlatpickrInstance && typeof gMobileFlatpickrInstance.setDate === 'function') {
    gMobileFlatpickrInstance.setDate([start, end], false);
  }
  if (gMobileSheetFlatpickrInstance && typeof gMobileSheetFlatpickrInstance.setDate === 'function') {
    gMobileSheetFlatpickrInstance.setDate([start, end], false);
  }
  onGlobalDateRangeChange(formatIsoDate(start), formatIsoDate(end));
}

export function refreshCurrentTab(): void {
  ['headerSyncIcon', 'mobileHeaderSyncIcon'].forEach(id => {
    const icon = document.getElementById(id);
    if (icon) {
      icon.classList.add('animate-spin');
      setTimeout(() => icon.classList.remove('animate-spin'), 700);
    }
  });
  invalidateTabCache();
  const activeTab = localStorage.getItem('orbit_active_tab') || 'wh-dashboard';
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.switchTab === 'function') {
    w.switchTab(activeTab, undefined, true);
  }
  if (typeof w.loadDashboardSummary === 'function' && activeTab !== 'wh-dashboard') {
    w.loadDashboardSummary();
  }
  showToast('Đã làm mới dữ liệu trang hiện tại!');
}

export function updateHeaderQuickAlerts(ropCount: number, criticalCount: number): void {
  const total = (Number(ropCount) || 0) + (Number(criticalCount) || 0);
  const badge = document.getElementById('headerQuickAlertCount');
  const btn = document.getElementById('headerQuickAlertBtn');
  if (badge) badge.textContent = String(total);
  if (btn) {
    btn.setAttribute('title', `${ropCount || 0} mã dưới ROP • ${criticalCount || 0} mã cận date/tồn âm (Click để xem chi tiết)`);
  }
}

export function onGlobalDateRangeChange(startIso: string, endIso: string): void {
  if (!startIso || !endIso) return;
  gGlobalDateRange = { startDate: startIso, endDate: endIso };
  syncMobileDateIndicators();
  const monthVal = endIso.slice(0, 7);
  const hiddenMonth = document.getElementById('globalMonthPicker') as HTMLInputElement | null;
  if (hiddenMonth) hiddenMonth.value = monthVal;
  onGlobalMonthChange(monthVal);

  invalidateTabCache();
  const activeTab = localStorage.getItem('orbit_active_tab') || 'wh-dashboard';
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.switchTab === 'function') {
    w.switchTab(activeTab, undefined, true);
  }
}

export function onGlobalMonthChange(val: string): void {
  const orderMonthEl = document.getElementById('orderMonth') as HTMLInputElement | null;
  if (orderMonthEl) orderMonthEl.value = val;
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.loadQuota === 'function') w.loadQuota();
}

export function onGlobalBranchChange(code?: string): void {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const curUser = w.gCurrentUser;
  const dbAssignedSite = String((curUser && curUser.assignedSite) || '').trim();
  const userAssignedSite = dbAssignedSite || localStorage.getItem('orbit_user_site') || 'K001';

  // Kiểm tra quyền hạn chuyển đổi cơ sở
  const canSwitch = typeof w.canUserSwitchSite === 'function' ? w.canUserSwitchSite(curUser) : (curUser?.role === 'ADMIN');
  let targetCode = (!canSwitch || !code) ? userAssignedSite : code;
  targetCode = String(targetCode || 'K001').trim();
  if (!canSwitch && targetCode.toUpperCase() === 'ALL') {
    targetCode = (userAssignedSite && String(userAssignedSite).toUpperCase() !== 'ALL') ? userAssignedSite : 'K001';
  }
  if (targetCode.toUpperCase() === 'ALL') {
    targetCode = 'ALL';
  }

  const isAll = targetCode.toUpperCase() === 'ALL';

  // Chỉ lưu bền vững vào localStorage & curUser.assignedSite khi user có quyền đổi site
  // hoặc đã được gán site cố định từ DB (tuyệt đối KHÔNG tự gán K001 cho user mới đăng nhập lần đầu!)
  if (targetCode && (canSwitch || dbAssignedSite)) {
    try {
      localStorage.setItem('orbit_user_site', targetCode);
      if (curUser && canSwitch) curUser.assignedSite = targetCode;
    } catch (e) {}
  }

  App.currentBranch = targetCode.toLowerCase();
  invalidateTabCache();

  const sites = typeof w.getAppSitesList === 'function' ? w.getAppSitesList() : gFnbSitesList;
  const siteObj = sites.find((s: any) => s.code.toLowerCase() === targetCode.toLowerCase());
  const region = isAll ? 'Toàn Quốc' : (siteObj ? siteObj.region : 'Miền Nam');
  const siteName = isAll ? 'Tất Cả Điểm Bán (Toàn Chuỗi)' : (siteObj ? (siteObj.ten || siteObj.name) : targetCode);

  // 1. Update Taskbar Interactive Display Pill
  const taskbarRegion = document.getElementById('taskbarRegionBadge');
  const taskbarName = document.getElementById('taskbarSiteName');
  if (taskbarRegion) {
    taskbarRegion.textContent = region;
    taskbarRegion.className = `hidden 2xl:inline-block text-xs px-1.5 py-0.5 rounded font-semibold uppercase shrink-0 ${
      region === 'Miền Nam' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' :
      region === 'Miền Bắc' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' :
      'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
    }`;
  }
  if (taskbarName) {
    taskbarName.textContent = siteName;
  }

  // Update header control title based on permission
  const headerSiteControl = taskbarName?.closest('.header-control');
  if (headerSiteControl) {
    if (!canSwitch) {
      headerSiteControl.setAttribute('title', `Điểm bán phụ trách: ${siteName} (Cố định theo tài khoản - Click để xin đổi cơ sở)`);
    } else {
      headerSiteControl.setAttribute('title', 'Bấm để đổi Điểm bán & Vùng miền phụ trách');
    }
  }

  // 2. Sync hidden #globalBranchSelect
  const branchSel = document.getElementById('globalBranchSelect') as HTMLSelectElement | null;
  if (branchSel) {
    branchSel.innerHTML = `<option value="${targetCode}" selected>${targetCode}</option>`;
    branchSel.value = targetCode;
  }

  // 2b. Sync Site Selectors across Stock, Counts, Receipts, Waste, Wh-Inventory, Wh-ReceivedOrders, Kitchen-Issue, etc.
  const targetSite = isAll ? 'ALL' : targetCode;
  const filterSiteSelectIds = [
    'fnbStockFilterSite', 'fnbCountSiteSelect', 'fnbReceiptFilterSite',
    'fnbWasteFilterSite', 'whInvSiteSelect', 'whReceivedOrdersSiteFilter',
    'kitchenIssueSiteSelect', 'plSiteSelector', 'hrCostSiteFilter',
    'opsTaskFilterSite'
  ];
  filterSiteSelectIds.forEach(id => {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (el) {
      if (el.options && el.options.length > 0) {
        let matched = false;
        for (let i = 0; i < el.options.length; i++) {
          const opt = el.options[i];
          if (opt.value.toUpperCase() === targetSite.toUpperCase()) {
            el.value = opt.value;
            matched = true;
            break;
          }
        }
        if (!matched && targetSite) {
          const label = isAll ? 'Tất cả điểm bán (Toàn chuỗi)' : targetSite;
          const opt = new Option(label, targetSite);
          el.add(opt, isAll ? 0 : undefined);
          el.value = targetSite;
        }
      } else {
        const label = isAll ? 'Tất cả điểm bán (Toàn chuỗi)' : targetSite;
        el.innerHTML = `<option value="${targetSite}" selected>${label}</option>`;
        el.value = targetSite;
      }
    }
  });

  // Sync HR Salary filter (uses '' for all-sites)
  const hrSalSel = document.getElementById('hrSalarySiteFilter') as HTMLSelectElement | null;
  if (hrSalSel) {
    hrSalSel.value = isAll ? '' : targetSite.toUpperCase();
  }

  // Modal site selects only accept specific physical sites
  const fallbackSpecificSite = isAll ? 'K001' : targetSite;
  ['receiptModalSite', 'wasteModalSite'].forEach(id => {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (el) {
      if (el.options && el.options.length > 0) {
        const hasMatch = Array.from(el.options).some(o => o.value.toUpperCase() === fallbackSpecificSite.toUpperCase());
        if (hasMatch) el.value = fallbackSpecificSite.toUpperCase();
      } else {
        el.innerHTML = `<option value="${fallbackSpecificSite}" selected>${fallbackSpecificSite}</option>`;
        el.value = fallbackSpecificSite;
      }
    }
  });

  if (w.gFnbStockFilter) w.gFnbStockFilter.site = targetSite.toUpperCase();

  // Sync site badges in page headers
  const badgeLabel = isAll ? 'Tất cả điểm bán (Toàn chuỗi)' : (siteObj ? (siteObj.ten || siteObj.name) : targetSite);
  const fnbBadge = document.getElementById('fnbCountCurrentSiteBadge');
  if (fnbBadge) fnbBadge.textContent = badgeLabel;
  const whBadge = document.getElementById('whInvCurrentSiteBadge');
  if (whBadge) whBadge.textContent = badgeLabel;
  const ropBadge = document.getElementById('whRopCurrentSiteBadge');
  if (ropBadge) ropBadge.textContent = badgeLabel;
  const hsBadge = document.getElementById('hsCurrentSiteBadge');
  if (hsBadge) hsBadge.textContent = badgeLabel;
  const hrBadge = document.getElementById('hrCurrentSiteBadge');
  if (hrBadge) hrBadge.textContent = badgeLabel;

  // Sync tab Xuất kho sử dụng badge
  const kitchenBadge = document.getElementById('kitchenIssueCurrentSiteBadge');
  if (kitchenBadge) {
    kitchenBadge.textContent = isAll
      ? 'Tất cả điểm bán (Toàn chuỗi)'
      : (badgeLabel.startsWith(targetSite) ? badgeLabel : `${targetSite} - ${badgeLabel}`);
  }

  // 3. Update all tab badges
  document.querySelectorAll('.global-tab-region-badge').forEach(el => {
    el.textContent = region;
    el.className = `global-tab-region-badge px-1.5 py-0.5 rounded font-bold text-xs uppercase ${
      region === 'Miền Nam' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' :
      region === 'Miền Bắc' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' :
      'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
    }`;
  });
  document.querySelectorAll('.global-tab-site-label').forEach(el => {
    el.textContent = siteName;
  });

  // 4. Update hidden selects for data fetching in all tabs
  const fullTen = isAll ? '' : (siteObj ? (siteObj.ten || siteObj.name) : targetSite);
  ['order', 'ct', 'bc', 'sc', 'hs', 'kk'].forEach(prefix => {
    const sel = document.getElementById(prefix + 'Site') as HTMLSelectElement | null;
    if (sel) {
      if (isAll) {
        if (['sc', 'hs', 'kk'].includes(prefix)) {
          sel.innerHTML = '<option value="">-- Tất cả Site --</option>';
          sel.value = '';
        } else {
          sel.innerHTML = '<option value="ALL">Tất cả điểm bán (Toàn chuỗi)</option>';
          sel.value = 'ALL';
        }
      } else if (fullTen) {
        sel.innerHTML = `<option value="${fullTen}">${fullTen}</option>`;
        sel.value = fullTen;
      }
    }
  });

  // 5. Trigger data reload for active tab & header summary
  try {
    const activeTab = document.querySelector('.tab-panel.active')?.id || localStorage.getItem('orbit_active_tab') || 'wh-dashboard';
    if (typeof w.loadDashboardSummary === 'function') w.loadDashboardSummary();

    if (activeTab === 'fnb-chain' && typeof w.loadFnbChain === 'function') w.loadFnbChain();
    if (activeTab === 'fnb-pl' && typeof w.loadFnbPL === 'function') w.loadFnbPL();
    if (activeTab === 'fnb-pos' && typeof w.loadFnbPOS === 'function') w.loadFnbPOS();
    if (activeTab === 'fnb-stock' && typeof w.loadFnbStock === 'function') w.loadFnbStock();
    if (activeTab === 'fnb-counts' && typeof w.loadFnbCounts === 'function') w.loadFnbCounts();
    if (activeTab === 'fnb-receipts' && typeof w.loadFnbReceipts === 'function') w.loadFnbReceipts();
    if (activeTab === 'fnb-kitchen-issue' && typeof w.loadFnbKitchenIssue === 'function') w.loadFnbKitchenIssue();
    if (activeTab === 'fnb-waste' && typeof w.loadFnbWaste === 'function') w.loadFnbWaste();
    if (activeTab === 'wh-stock' && typeof w.loadStockFEFO === 'function') w.loadStockFEFO();
    if (activeTab === 'wh-reorder' && typeof w.loadReorderROP === 'function') w.loadReorderROP();
    if (activeTab === 'wh-leadtime' && typeof w.loadLeadTime === 'function') w.loadLeadTime();
    if (activeTab === 'wh-posap') {
      if (typeof w.loadWhInventory === 'function') w.loadWhInventory();
      if (typeof w.loadWhReceivedOrders === 'function') w.loadWhReceivedOrders();
    }
    if (typeof w.renderSiteTeamsChannelsPanel === 'function') w.renderSiteTeamsChannelsPanel();
    if (typeof w.syncVoucherTeamsSelector === 'function') w.syncVoucherTeamsSelector();
    if (activeTab === 'portal-order') {
      if (typeof w.loadQuota === 'function') w.loadQuota();
      const histView = document.getElementById('orderHistorySubView');
      if (histView && !histView.classList.contains('hidden') && typeof w.loadHistory === 'function') {
        w.loadHistory();
      }
    }
    if (activeTab === 'portal-voucher') {
      if (typeof w.loadSiteTeamsChannels === 'function') w.loadSiteTeamsChannels();
      const searchView = document.getElementById('ctSearchSubView');
      if (searchView && !searchView.classList.contains('hidden') && typeof w.searchVouchers === 'function') {
        w.searchVouchers();
      }
    }
    if (activeTab === 'portal-baocao') {
      if (typeof w.loadSiteTeamsChannels === 'function') w.loadSiteTeamsChannels();
      if (typeof w.loadBcStaffList === 'function') w.loadBcStaffList(true);
      if (typeof w.initMealAcceptanceDefaults === 'function') w.initMealAcceptanceDefaults(true);
      if (typeof w.loadMealAcceptanceList === 'function') w.loadMealAcceptanceList();
    }
    if (activeTab === 'portal-kiemke' && typeof w.loadAudit === 'function') w.loadAudit();
    if (activeTab === 'portal-docs' && typeof w.loadSiteDocuments === 'function') w.loadSiteDocuments(true);
    if (activeTab === 'ops-tasks' && typeof w.loadOpsTasks === 'function') w.loadOpsTasks();
    if (activeTab === 'bom-planner' && typeof w.loadBomPlannerState === 'function') w.loadBomPlannerState(true);
    if (activeTab === 'fnb-input-invoices' && typeof w.loadInputInvoices === 'function') w.loadInputInvoices(true);
    if (activeTab === 'sys-config') {
      const bomCfgEl = document.getElementById('sysConfigBomContainer');
      if (bomCfgEl && !bomCfgEl.classList.contains('hidden') && typeof w.loadBomPlannerState === 'function') {
        w.loadBomPlannerState(true);
      }
    }
    if (activeTab === 'hr-employees') {
      if (typeof w.filterHrEmployees === 'function') w.filterHrEmployees();
      if (typeof w.loadHrSalaries === 'function') w.loadHrSalaries();
      if (typeof w.loadHrDailyLaborCost === 'function') w.loadHrDailyLaborCost();
    }
    if (typeof w.checkVtthOrderReminder === 'function') {
      w.checkVtthOrderReminder({ silentPopup: true, force: true });
    }
  } catch (e) {
    console.warn('Reload notice:', e);
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
}

export function populateSitesFor(prefix: string, selectedRegion: string = ''): void {
  const siteSelect = document.getElementById(prefix + 'Site') as HTMLSelectElement | null;
  if (!siteSelect) return;

  const filtered = selectedRegion ? App.siteObjs.filter((s: any) => s.vungMien === selectedRegion) : App.siteObjs;

  let html = '';
  if (['sc', 'hs', 'kk'].includes(prefix)) {
    html += '<option value="">-- Tất cả Site --</option>';
  }
  html += filtered.map((s: any) => `<option value="${s.ten}">${s.ten}</option>`).join('');
  siteSelect.innerHTML = html;

  // Giữ đồng bộ với điểm bán toàn cục thay vì reset về phần tử đầu tiên (K001)
  const globalBranchEl = document.getElementById('globalBranchSelect') as HTMLSelectElement | null;
  const activeCode = String(globalBranchEl?.value || App.currentBranch || '').trim().toUpperCase();
  if (activeCode) {
    if (activeCode === 'ALL') {
      if (['sc', 'hs', 'kk'].includes(prefix)) {
        siteSelect.value = '';
      } else {
        siteSelect.innerHTML = '<option value="ALL">Tất cả điểm bán (Toàn chuỗi)</option>' + html;
        siteSelect.value = 'ALL';
      }
    } else {
      const matched = filtered.find((s: any) => String(s.code || '').toUpperCase() === activeCode);
      if (matched?.ten) {
        siteSelect.value = matched.ten;
      }
    }
  }
}

export function onSelectVung(prefix: string): void {
  const vungSelect = document.getElementById(prefix + 'Vung') as HTMLSelectElement | null;
  const selectedRegion = vungSelect ? vungSelect.value : '';
  populateSitesFor(prefix, selectedRegion);
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (prefix === 'order' && typeof w.loadQuota === 'function') w.loadQuota();
  if (prefix === 'sc' && typeof w.searchVouchers === 'function') w.searchVouchers();
  if (prefix === 'hs' && typeof w.loadHistory === 'function') w.loadHistory();
  if (prefix === 'kk' && typeof w.loadAudit === 'function') w.loadAudit();
}

export function initFnbSiteSelectors(): void {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const selectors = ['fnbStockFilterSite', 'fnbCountSiteSelect', 'fnbReceiptFilterSite', 'fnbWasteFilterSite', 'receiptModalSite', 'wasteModalSite'];
  selectors.forEach(sid => {
    const el = document.getElementById(sid) as HTMLSelectElement | null;
    if (!el || !el.options || el.options.length > 2) return;
    const isFilter = sid.includes('Filter') || sid === 'fnbCountSiteSelect';
    let opts = isFilter ? '<option value="ALL">Tất cả điểm bán (Toàn chuỗi)</option>' : '';
    const sites = (typeof w.getAppSitesList === 'function' ? w.getAppSitesList() : gFnbSitesList);
    sites.forEach((s: any) => {
      if (!s.code || s.code.toUpperCase() === 'ALL') return;
      opts += `<option value="${s.code}">${s.ten || s.name} (${s.region === 'Miền Nam' ? 'MN' : 'MB'})</option>`;
    });
    el.innerHTML = opts;
  });

  const today = new Date().toISOString().slice(0, 10);
  const dp = document.getElementById('fnbCountDatePicker') as HTMLInputElement | null;
  if (dp && !dp.value) dp.value = today;
  const rp = document.getElementById('receiptModalDate') as HTMLInputElement | null;
  if (rp && !rp.value) rp.value = today;
  const wp = document.getElementById('wasteModalDate') as HTMLInputElement | null;
  if (wp && !wp.value) wp.value = today;
}

export async function initSystem(): Promise<void> {
  showLoading('Khởi tạo dữ liệu hệ thống...');
  try {
    const d = new Date();
    const curDateEl = document.getElementById('currentDateDisplay');
    if (curDateEl) {
      curDateEl.textContent = d.toLocaleDateString('vi-VN', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
      });
    }

    const curMonthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    document.querySelectorAll('input[type="month"]').forEach(inp => {
      if (inp.id !== 'hsMonth' && inp.id !== 'kkMonth') (inp as HTMLInputElement).value = curMonthStr;
    });
    document.querySelectorAll('input[type="date"]').forEach(inp => {
      if (!(inp as HTMLInputElement).value) (inp as HTMLInputElement).value = d.toISOString().split('T')[0];
    });

    const res = await fetch('/api/init');
    const json = await res.json();
    if (json.success && json.data) {
      App.siteObjs = json.data.siteObjs || [];
      App.sites = json.data.sites || [];
      App.vungMien = json.data.vungMien || [];
      App.loaiHoaDon = json.data.loaiHoaDon || [];

      // Populate Vùng selects
      ['orderVung', 'ctVung', 'bcVung', 'scVung', 'hsVung', 'kkVung'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.innerHTML = '<option value="">-- Tất cả vùng --</option>' +
            App.vungMien.map((v: string) => `<option value="${v}">${v}</option>`).join('');
        }
      });

      // Populate Loại Hóa Đơn selects
      const loaiOpts = App.loaiHoaDon.map((l: string) => `<option value="${l}">${l}</option>`).join('');
      const ctLoaiEl = document.getElementById('ctLoai');
      if (ctLoaiEl) ctLoaiEl.innerHTML = loaiOpts;
      const scLoaiEl = document.getElementById('scLoai');
      if (scLoaiEl) scLoaiEl.innerHTML = '<option value="">Tất cả loại</option>' + loaiOpts;

      // Populate Sites for all modules
      populateSitesFor('order');
      populateSitesFor('ct');
      populateSitesFor('bc');
      populateSitesFor('kk');
      populateSitesFor('sc');
      populateSitesFor('hs');

      // Preload order quota for active site (do not overwrite active site back to K001)
      const orderMonthEl = document.getElementById('orderMonth') as HTMLInputElement | null;
      if (orderMonthEl && !orderMonthEl.value) {
        orderMonthEl.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      }
      if (App.siteObjs.length) {
        const orderSiteEl = document.getElementById('orderSite') as HTMLSelectElement | null;
        const activeCode = String(
          (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value ||
          App.currentBranch ||
          localStorage.getItem('orbit_user_site') ||
          ''
        ).trim().toUpperCase();
        const activeSiteObj = activeCode && activeCode !== 'ALL'
          ? App.siteObjs.find((s: any) => String(s.code || '').toUpperCase() === activeCode)
          : null;
        const targetOrderSiteTen = activeCode === 'ALL'
          ? 'ALL'
          : (activeSiteObj?.ten || App.siteObjs[0].ten);
        if (orderSiteEl) {
          orderSiteEl.innerHTML = `<option value="${targetOrderSiteTen}">${targetOrderSiteTen === 'ALL' ? 'Tất cả điểm bán (Toàn chuỗi)' : targetOrderSiteTen}</option>`;
          orderSiteEl.value = targetOrderSiteTen;
        }
        const w = typeof window !== 'undefined' ? (window as any) : {};
        if (typeof w.loadQuota === 'function') w.loadQuota();
        if (typeof w.renderSiteTeamsChannelsPanel === 'function') w.renderSiteTeamsChannelsPanel();
        if (typeof w.syncVoucherTeamsSelector === 'function') w.syncVoucherTeamsSelector();
      }

      // Populate branchSelector
      const branchSel = document.getElementById('branchSelector') as HTMLSelectElement | null;
      if (branchSel && App.siteObjs.length) {
        branchSel.innerHTML = App.siteObjs.map((s: any) => `<option value="${s.code.toLowerCase()}">${s.ten}</option>`).join('');
      }
    }

    initGlobalDateRangePicker();
    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (typeof w.loadDashboardSummary === 'function') {
      await w.loadDashboardSummary();
    }
  } catch (err: any) {
    showToast('Lỗi: ' + err.message);
  } finally {
    hideLoading();
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
  }
}
