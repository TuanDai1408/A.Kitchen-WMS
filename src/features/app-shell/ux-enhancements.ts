/**
 * Global UX Enhancements for PC & Mobile:
 * 1. Esc key closes the topmost open modal / lightbox.
 * 2. Enter key inside table/card numeric inputs jumps to the next numeric input.
 * 3. Auto-applies inputmode="decimal" to all <input type="number"> for Mobile numeric keyboards.
 * 4. Unsaved changes guard (beforeunload) when editing counts / kitchen-issue / audit / vouchers.
 */

const DIRTY_TAB_SELECTORS = ['#fnb-counts', '#fnb-kitchen-issue', '#portal-kiemke', '#ctUploadSubView', '#portal-baocao', '#bom-planner'];
const RECENT_TABS_KEY = 'ak_recent_tabs';
const COLLAPSED_CATS_KEY = 'ak_collapsed_sidebar_cats';
const BC_DRAFT_KEY = 'ak_draft_bcForm';
const TODAY_QUICK_COLLAPSED_KEY = 'ak_today_quick_collapsed';
const TABLE_DENSITY_KEY = 'ak_table_density';
const BC_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let _hasUnsavedFormChanges = false;
let _bcDraftTimer: number | null = null;
let _cmdPaletteItems: Array<{ id: string; group: string; label: string; hint?: string; run: () => void }> = [];
let _cmdPaletteIndex = 0;
let _networkReconnectTimer: number | null = null;

function escUxHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function markUnsavedChanges(dirty: boolean = true): void {
  _hasUnsavedFormChanges = dirty;
}

export function hasUnsavedChanges(): boolean {
  return _hasUnsavedFormChanges;
}

export function focusInvalidField(elOrId: HTMLElement | string | null, message?: string): void {
  const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
  if (el) {
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (_) {}
    try {
      el.focus({ preventScroll: true });
    } catch (_) {}
    el.classList.remove('ak-field-error-flash');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('ak-field-error-flash');
    setTimeout(() => el.classList.remove('ak-field-error-flash'), 2600);
  }
  const w = window as any;
  if (message && typeof w.showToast === 'function') {
    w.showToast(message, 'warning');
  }
}

export function recordRecentTab(tabId: string): void {
  if (!tabId || tabId === 'tab-403' || tabId === 'tab-404' || tabId === 'tab-account-locked') return;
  try {
    const raw = localStorage.getItem(RECENT_TABS_KEY);
    const arr: string[] = raw ? JSON.parse(raw) : [];
    const next = [tabId, ...arr.filter((x) => x && x !== tabId)].slice(0, 4);
    localStorage.setItem(RECENT_TABS_KEY, JSON.stringify(next));
  } catch (_) {}
  renderSidebarRecentTabs(tabId);
}

export function renderSidebarRecentTabs(activeTabId?: string): void {
  const box = document.getElementById('sidebarRecentBox');
  const list = document.getElementById('sidebarRecentList');
  if (!box || !list) return;

  let recent: string[] = [];
  try {
    const raw = localStorage.getItem(RECENT_TABS_KEY);
    recent = raw ? JSON.parse(raw) : [];
  } catch (_) {
    recent = [];
  }

  const w = window as any;
  const curTab = activeTabId || localStorage.getItem('orbit_active_tab') || '';
  const items: Array<{ tabId: string; label: string }> = [];

  for (const tabId of recent) {
    if (typeof w.canAccessTab === 'function' && !w.canAccessTab(tabId)) continue;
    const btn = document.querySelector<HTMLElement>(`#sidebar .nav-btn[data-tab="${tabId}"]`);
    if (!btn || btn.classList.contains('hidden') || btn.style.display === 'none') continue;
    const labelEl = btn.querySelector('span.truncate');
    const label = (labelEl?.textContent || btn.textContent || '').trim();
    if (!label) continue;
    items.push({ tabId, label });
    if (items.length >= 4) break;
  }

  if (items.length < 2) {
    box.classList.add('hidden');
    return;
  }

  box.classList.remove('hidden');
  list.innerHTML = items.map(({ tabId, label }) => {
    const isAct = tabId === curTab;
    return `<button type="button" onclick="switchTab('${escUxHtml(tabId)}')" class="w-full px-2.5 py-1.5 rounded-lg text-xs leading-snug break-words text-left transition-colors cursor-pointer border flex items-center justify-between gap-2 ${
      isAct
        ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800 font-semibold'
        : 'bg-gray-50 dark:bg-gray-900/70 text-gray-700 dark:text-gray-300 border-gray-200/80 dark:border-gray-800 hover:border-brand-400 hover:text-brand-700 dark:hover:text-brand-300 font-medium'
    }" title="${escUxHtml(label)}"><span>${escUxHtml(label)}</span>${isAct ? '<span class="w-1.5 h-1.5 rounded-full bg-brand-500 shrink-0"></span>' : ''}</button>`;
  }).join('');
}

function initSidebarCategoryCollapse(): void {
  let collapsed = new Set<string>();
  try {
    const raw = localStorage.getItem(COLLAPSED_CATS_KEY);
    if (raw) collapsed = new Set(JSON.parse(raw));
  } catch (_) {}

  document.querySelectorAll<HTMLElement>('#sidebar .sidebar-category').forEach((cat) => {
    const catKey = cat.getAttribute('data-cat');
    const header = cat.firstElementChild as HTMLElement | null;
    const ul = cat.querySelector('ul');
    if (!catKey || !header || !ul || header.dataset.collapseBound === '1') return;
    header.dataset.collapseBound = '1';

    header.classList.add('cursor-pointer', 'select-none', 'rounded-lg', 'py-1', 'hover:bg-gray-100/70', 'dark:hover:bg-white/5', 'transition-colors');
    const chevron = document.createElement('span');
    chevron.className = 'sidebar-cat-chevron text-gray-400 transition-transform duration-150 inline-flex items-center';
    chevron.innerHTML = `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg>`;
    header.appendChild(chevron);

    const hasActive = Boolean(ul.querySelector('.nav-btn.active'));
    if (collapsed.has(catKey) && !hasActive) {
      ul.classList.add('hidden');
      chevron.style.transform = 'rotate(-90deg)';
    }

    header.addEventListener('click', () => {
      const isNowHidden = ul.classList.toggle('hidden');
      chevron.style.transform = isNowHidden ? 'rotate(-90deg)' : '';
      try {
        const curRaw = localStorage.getItem(COLLAPSED_CATS_KEY);
        const curSet = new Set<string>(curRaw ? JSON.parse(curRaw) : []);
        if (isNowHidden) curSet.add(catKey);
        else curSet.delete(catKey);
        localStorage.setItem(COLLAPSED_CATS_KEY, JSON.stringify(Array.from(curSet)));
      } catch (_) {}
    });
  });
}

function saveBcFormDraft(): void {
  const form = document.getElementById('bcForm');
  if (!form) return;
  const fields: Record<string, string> = {};
  let nonEmptyCount = 0;

  form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select').forEach((el) => {
    const key = el.id || el.name;
    if (!key) return;
    if (el instanceof HTMLInputElement) {
      if (['file', 'hidden', 'button', 'submit', 'reset', 'checkbox', 'radio'].includes(el.type)) return;
    }
    const val = String(el.value || '').trim();
    if (val !== '') {
      fields[key] = el.value;
      nonEmptyCount++;
    }
  });

  if (nonEmptyCount < 2) return;
  try {
    localStorage.setItem(BC_DRAFT_KEY, JSON.stringify({
      savedAt: Date.now(),
      fields
    }));
  } catch (_) {}
}

export function clearBcFormDraft(silent: boolean = true): void {
  try {
    localStorage.removeItem(BC_DRAFT_KEY);
  } catch (_) {}
  const banner = document.getElementById('bcDraftBanner');
  if (banner) banner.classList.add('hidden');
  const w = window as any;
  if (!silent && typeof w.showToast === 'function') {
    w.showToast('Đã xóa bản nháp báo cáo suất ăn', 'info');
  }
}

export function restoreBcFormDraft(): void {
  const form = document.getElementById('bcForm');
  if (!form) return;
  try {
    const raw = localStorage.getItem(BC_DRAFT_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const fields: Record<string, string> = parsed?.fields || {};
    let restored = 0;

    Object.entries(fields).forEach(([key, val]) => {
      const el = (document.getElementById(key) || form.querySelector(`[name="${CSS.escape(key)}"]`)) as
        | HTMLInputElement
        | HTMLTextAreaElement
        | HTMLSelectElement
        | null;
      if (!el) return;
      if (el instanceof HTMLInputElement && ['file', 'hidden', 'checkbox', 'radio'].includes(el.type)) return;
      el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      restored++;
    });

    const banner = document.getElementById('bcDraftBanner');
    if (banner) banner.classList.add('hidden');
    const w = window as any;
    if (typeof w.showToast === 'function') {
      w.showToast(`Đã khôi phục bản nháp (${restored} mục đã nhập)`, 'success');
    }
  } catch (_) {}
}

export function checkBcFormDraftBanner(): void {
  const banner = document.getElementById('bcDraftBanner');
  const timeEl = document.getElementById('bcDraftBannerTime');
  if (!banner) return;
  try {
    const raw = localStorage.getItem(BC_DRAFT_KEY);
    if (!raw) {
      banner.classList.add('hidden');
      return;
    }
    const parsed = JSON.parse(raw);
    const savedAt = Number(parsed?.savedAt || 0);
    if (!savedAt || Date.now() - savedAt > BC_DRAFT_MAX_AGE_MS || !parsed?.fields || Object.keys(parsed.fields).length < 2) {
      localStorage.removeItem(BC_DRAFT_KEY);
      banner.classList.add('hidden');
      return;
    }
    if (timeEl) {
      const d = new Date(savedAt);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      timeEl.textContent = `${hh}:${mm}`;
    }
    banner.classList.remove('hidden');
  } catch (_) {
    banner.classList.add('hidden');
  }
}

function applyDecimalInputMode(root: ParentNode = document): void {
  const inputs = root.querySelectorAll('input[type="number"]:not([inputmode])');
  inputs.forEach((el) => {
    el.setAttribute('inputmode', 'decimal');
  });
}

function closeTopmostOpenModal(): boolean {
  const lb = document.getElementById('imageLightbox');
  if (lb && !lb.classList.contains('hidden')) {
    if (typeof (window as any).closeImageLightbox === 'function') {
      (window as any).closeImageLightbox();
      return true;
    }
  }

  const modals = Array.from(
    document.querySelectorAll<HTMLElement>('[id$="Modal"]:not(.hidden), [id^="modal"]:not(.hidden)')
  );
  if (!modals.length) return false;

  // Pick modal with highest z-index (or last in DOM)
  modals.sort((a, b) => {
    const za = parseInt(getComputedStyle(a).zIndex || '0', 10) || 0;
    const zb = parseInt(getComputedStyle(b).zIndex || '0', 10) || 0;
    return za - zb;
  });
  const topModal = modals[modals.length - 1];
  const closeBtn = topModal.querySelector<HTMLElement>(
    'button[onclick*="close"], button[onclick*="Close"]'
  );
  if (closeBtn) {
    closeBtn.click();
    return true;
  }
  topModal.classList.add('hidden');
  return true;
}

export function toggleMobileSelectedSlip(wrapId: string, textId: string, chevronId: string): void {
  if (typeof window !== 'undefined' && window.innerWidth >= 1024) return;
  const wrap = document.getElementById(wrapId);
  const textEl = document.getElementById(textId);
  const chev = document.getElementById(chevronId);
  if (!wrap) return;
  const isNowHidden = wrap.classList.toggle('hidden');
  if (textEl) textEl.textContent = isNowHidden ? 'Xem danh sách' : 'Thu gọn';
  if (chev) chev.style.transform = isNowHidden ? '' : 'rotate(180deg)';
}

function normalizeCmdText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

export function toggleTableDensity(): void {
  if (typeof document === 'undefined') return;
  const nextCompact = !document.documentElement.classList.contains('ak-table-compact');
  document.documentElement.classList.toggle('ak-table-compact', nextCompact);
  try {
    localStorage.setItem(TABLE_DENSITY_KEY, nextCompact ? 'compact' : 'comfortable');
  } catch (_) {}
  const w = window as any;
  if (typeof w.showToast === 'function') {
    w.showToast(
      nextCompact ? 'Đã chuyển bảng sang chế độ Gọn (xem được nhiều dòng hơn)' : 'Đã chuyển bảng sang chế độ Thoáng mặc định',
      'info'
    );
  }
}

export function initTableDensity(): void {
  if (typeof document === 'undefined' || typeof localStorage === 'undefined') return;
  const isCompact = localStorage.getItem(TABLE_DENSITY_KEY) === 'compact';
  document.documentElement.classList.toggle('ak-table-compact', isCompact);
}

export function renderTableSkeleton(tbodyId: string, cols: number = 6, rows: number = 5): void {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  const widths = ['w-20', 'w-40', 'w-24', 'w-16', 'w-28', 'w-14'];
  let html = '';
  for (let r = 0; r < rows; r++) {
    html += '<tr>';
    for (let c = 0; c < cols; c++) {
      const wCls = widths[(r + c) % widths.length];
      html += `<td class="py-3 px-3"><div class="ak-skeleton h-3.5 ${wCls}"></div></td>`;
    }
    html += '</tr>';
  }
  tbody.innerHTML = html;
}

function initNetworkStatusBanner(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const banner = document.getElementById('akNetworkBanner');
  const dot = document.getElementById('akNetworkBannerDot');
  const msg = document.getElementById('akNetworkBannerMsg');
  if (!banner || !msg) return;

  const showOffline = () => {
    if (_networkReconnectTimer !== null) {
      window.clearTimeout(_networkReconnectTimer);
      _networkReconnectTimer = null;
    }
    banner.classList.remove('hidden', 'bg-emerald-600', 'text-white');
    banner.classList.add('bg-amber-500', 'text-white');
    if (dot) {
      dot.className = 'w-2 h-2 rounded-full bg-white animate-pulse shrink-0';
    }
    msg.textContent = 'Đang mất kết nối mạng — dữ liệu bạn nhập vẫn được giữ trên máy, hãy bấm Gửi khi có mạng trở lại.';
  };

  const showOnline = () => {
    if (banner.classList.contains('hidden')) return;
    banner.classList.remove('bg-amber-500');
    banner.classList.add('bg-emerald-600', 'text-white');
    if (dot) {
      dot.className = 'w-2 h-2 rounded-full bg-emerald-200 shrink-0';
    }
    msg.textContent = 'Đã kết nối mạng trở lại!';
    if (_networkReconnectTimer !== null) window.clearTimeout(_networkReconnectTimer);
    _networkReconnectTimer = window.setTimeout(() => {
      banner.classList.add('hidden');
      _networkReconnectTimer = null;
    }, 3500);
  };

  window.addEventListener('offline', showOffline);
  window.addEventListener('online', showOnline);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    showOffline();
  }
}

function buildCommandPaletteCatalog(): Array<{ id: string; group: string; label: string; hint?: string; run: () => void }> {
  const w = window as any;
  const catalog: Array<{ id: string; group: string; label: string; hint?: string; run: () => void }> = [];

  // 1. All RBAC-allowed navigation tabs (live labels from sidebar)
  document.querySelectorAll<HTMLElement>('#sidebar .nav-btn[data-tab]').forEach((btn) => {
    const tabId = btn.getAttribute('data-tab') || '';
    if (!tabId) return;
    if (typeof w.canAccessTab === 'function' && !w.canAccessTab(tabId)) return;
    if (btn.classList.contains('hidden') || btn.style.display === 'none') return;
    const label = (btn.querySelector('span.truncate')?.textContent || btn.textContent || '').trim();
    if (!label) return;
    const catTitle = (btn.closest('.sidebar-category')?.querySelector('h3')?.textContent || 'Chức năng').trim();
    catalog.push({
      id: `tab:${tabId}`,
      group: catTitle,
      label,
      hint: btn.getAttribute('title') || '',
      run: () => {
        if (typeof w.switchTab === 'function') w.switchTab(tabId);
      }
    });
  });

  // 2. Quick System Actions
  const isLarge = document.documentElement.classList.contains('ak-font-large');
  const isCompact = document.documentElement.classList.contains('ak-table-compact');
  catalog.push(
    {
      id: 'act:site',
      group: 'Thao tác nhanh',
      label: 'Đổi Điểm bán / Site phụ trách',
      hint: 'Mở bộ chọn điểm bán trên thanh điều hướng',
      run: () => { if (typeof w.openSiteSelectorModal === 'function') w.openSiteSelectorModal(); }
    },
    {
      id: 'act:refresh',
      group: 'Thao tác nhanh',
      label: 'Làm mới dữ liệu trang hiện tại',
      hint: 'Tải lại số liệu mới nhất',
      run: () => { if (typeof w.refreshCurrentTab === 'function') w.refreshCurrentTab(); }
    },
    {
      id: 'act:font',
      group: 'Giao diện',
      label: isLarge ? 'Tắt chế độ Chữ lớn (về mặc định)' : 'Bật chế độ Chữ lớn (A+) dễ đọc hơn',
      hint: 'Tăng cỡ chữ toàn ứng dụng',
      run: () => { if (typeof w.toggleFontScale === 'function') w.toggleFontScale(); }
    },
    {
      id: 'act:density',
      group: 'Giao diện',
      label: isCompact ? 'Chuyển bảng sang chế độ Thoáng' : 'Chuyển bảng sang chế độ Gọn (Compact)',
      hint: 'Xem được nhiều dòng dữ liệu hơn trên 1 màn hình',
      run: () => toggleTableDensity()
    },
    {
      id: 'act:theme',
      group: 'Giao diện',
      label: 'Chuyển chế độ Sáng / Tối',
      hint: 'Đổi giao diện nền sáng hoặc nền tối',
      run: () => { if (typeof w.toggleTheme === 'function') w.toggleTheme(); }
    },
    {
      id: 'act:help',
      group: 'Hỗ trợ',
      label: 'Mở Hướng dẫn sử dụng nhanh',
      hint: 'Xem hướng dẫn thao tác theo màn hình',
      run: () => { if (typeof w.openHelpGuideModal === 'function') w.openHelpGuideModal(); }
    }
  );

  return catalog;
}

function renderCommandPaletteList(): void {
  const listEl = document.getElementById('akCommandPaletteList');
  if (!listEl) return;
  if (!_cmdPaletteItems.length) {
    listEl.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">Không tìm thấy chức năng hoặc thao tác phù hợp.</div>`;
    return;
  }
  listEl.innerHTML = _cmdPaletteItems.map((item, idx) => {
    const active = idx === _cmdPaletteIndex;
    return `
      <button type="button" data-cmd-idx="${idx}" onclick="executeCommandPaletteItem(${idx})"
        class="w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
          active
            ? 'bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300'
            : 'text-gray-800 dark:text-gray-200 hover:bg-gray-100/80 dark:hover:bg-gray-800/70'
        }">
        <div class="min-w-0">
          <div class="text-xs font-semibold truncate">${escUxHtml(item.label)}</div>
          ${item.hint ? `<div class="text-[11px] text-gray-400 truncate mt-0.5">${escUxHtml(item.hint)}</div>` : ''}
        </div>
        <span class="px-2 py-0.5 rounded-md text-[10px] font-medium bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 shrink-0">${escUxHtml(item.group)}</span>
      </button>
    `;
  }).join('');
  const activeBtn = listEl.querySelector<HTMLElement>(`[data-cmd-idx="${_cmdPaletteIndex}"]`);
  if (activeBtn) activeBtn.scrollIntoView({ block: 'nearest' });
}

export function openCommandPalette(): void {
  const modal = document.getElementById('akCommandPaletteModal');
  const input = document.getElementById('akCommandPaletteInput') as HTMLInputElement | null;
  if (!modal) return;
  modal.classList.remove('hidden');
  if (input) input.value = '';
  filterCommandPalette('');
  setTimeout(() => input?.focus(), 30);
}

export function closeCommandPalette(): void {
  const modal = document.getElementById('akCommandPaletteModal');
  if (modal) modal.classList.add('hidden');
}

export function filterCommandPalette(query: string): void {
  const q = normalizeCmdText(query);
  const all = buildCommandPaletteCatalog();
  _cmdPaletteItems = q
    ? all.filter((it) => normalizeCmdText(`${it.label} ${it.group} ${it.hint || ''} ${it.id}`).includes(q))
    : all;
  _cmdPaletteIndex = 0;
  renderCommandPaletteList();
}

export function executeCommandPaletteItem(idx: number): void {
  const item = _cmdPaletteItems[idx];
  closeCommandPalette();
  if (item && typeof item.run === 'function') {
    item.run();
  }
}

export function toggleTodayQuickActions(): void {
  const grid = document.getElementById('todayQuickActionsGrid');
  const btn = document.getElementById('btnToggleTodayQuick');
  if (!grid) return;
  const nextHidden = !grid.classList.contains('hidden');
  grid.classList.toggle('hidden', nextHidden);
  if (btn) btn.textContent = nextHidden ? 'Mở rộng' : 'Thu gọn';
  try {
    localStorage.setItem(TODAY_QUICK_COLLAPSED_KEY, nextHidden ? '1' : '0');
  } catch (_) {}
}

export function renderTodayQuickActions(): void {
  const card = document.getElementById('todayQuickActionsCard');
  const grid = document.getElementById('todayQuickActionsGrid');
  const greetEl = document.getElementById('todayQuickGreeting');
  const dateEl = document.getElementById('todayQuickDateText');
  const toggleBtn = document.getElementById('btnToggleTodayQuick');
  if (!card || !grid) return;

  const w = window as any;
  const userName = String(w.gCurrentUser?.fullName || w.gCurrentUser?.full_name || '').trim();
  const now = new Date();
  const dayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const dateStr = `${dayNames[now.getDay()]}, ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  if (greetEl) {
    greetEl.textContent = userName ? `Chào ${userName} — Việc cần làm hôm nay` : 'Việc cần làm hôm nay';
  }
  if (dateEl) {
    dateEl.textContent = `${dateStr} · Chọn nhanh 1 chạm để bắt đầu`;
  }

  const pendingNotifs = parseInt(document.getElementById('headerTaskBellCount')?.textContent || '0', 10) || 0;
  const actions = [
    {
      tab: 'portal-baocao',
      title: 'Báo cáo suất ăn hôm nay',
      desc: 'Nhập số suất Sáng / Trưa / Chiều & gửi Teams',
      badge: 'Hằng ngày',
      accent: 'border-brand-200/90 dark:border-brand-800/70 bg-brand-50/40 dark:bg-brand-950/20 hover:border-brand-500',
      badgeCls: 'bg-brand-100 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300'
    },
    {
      tab: 'bom-planner',
      title: 'Đặt hàng theo thực đơn',
      desc: 'Nhập số phần ăn tuần & xuất file đặt hàng',
      badge: 'Thực đơn BOM',
      accent: 'border-amber-200/90 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/20 hover:border-amber-500',
      badgeCls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
    },
    {
      tab: 'portal-voucher',
      title: 'Tải lên chứng từ',
      desc: 'Chụp ảnh hóa đơn, phiếu giao nhận nhanh',
      badge: 'Chụp / Tải',
      accent: 'border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 hover:border-emerald-500',
      badgeCls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
    },
    {
      tab: 'ops-tasks',
      title: 'Công việc được giao',
      desc: 'Xem, cập nhật tiến độ & nộp duyệt công việc',
      badge: pendingNotifs > 0 ? `${pendingNotifs} thông báo mới` : 'Điều phối',
      accent: 'border-indigo-200/90 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-indigo-950/20 hover:border-indigo-500',
      badgeCls: pendingNotifs > 0
        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
        : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
    }
  ].filter(a => typeof w.canAccessTab !== 'function' || w.canAccessTab(a.tab));

  if (!actions.length) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  grid.innerHTML = actions.map(a => `
    <button type="button" onclick="switchTab('${escUxHtml(a.tab)}')" class="text-left rounded-xl border p-3.5 transition-all active:scale-[0.99] cursor-pointer flex flex-col justify-between gap-2 ${a.accent}">
      <div class="flex items-start justify-between gap-2">
        <span class="text-xs sm:text-[13px] font-bold text-gray-900 dark:text-white leading-snug">${escUxHtml(a.title)}</span>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${a.badgeCls}">${escUxHtml(a.badge)}</span>
      </div>
      <div class="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">${escUxHtml(a.desc)}</div>
    </button>
  `).join('');

  try {
    const isCollapsed = localStorage.getItem(TODAY_QUICK_COLLAPSED_KEY) === '1';
    grid.classList.toggle('hidden', isCollapsed);
    if (toggleBtn) toggleBtn.textContent = isCollapsed ? 'Mở rộng' : 'Thu gọn';
  } catch (_) {}
}

export function initGlobalUxEnhancements(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as any;
  if (w._uxEnhancementsInitialized) return;
  w._uxEnhancementsInitialized = true;

  // 1. Apply inputmode="decimal" initially and on dynamic DOM updates
  applyDecimalInputMode();
  let rafScheduled = false;
  const observer = new MutationObserver(() => {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      applyDecimalInputMode();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // 2. Global keyboard shortcuts (Ctrl+K/Cmd+K Command Palette, Esc to close modal, Enter to advance number inputs)
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const palette = document.getElementById('akCommandPaletteModal');
      if (palette && !palette.classList.contains('hidden')) closeCommandPalette();
      else openCommandPalette();
      return;
    }

    const palette = document.getElementById('akCommandPaletteModal');
    if (palette && !palette.classList.contains('hidden')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCommandPalette();
        return;
      }
      if (e.key === 'ArrowDown' && _cmdPaletteItems.length) {
        e.preventDefault();
        _cmdPaletteIndex = (_cmdPaletteIndex + 1) % _cmdPaletteItems.length;
        renderCommandPaletteList();
        return;
      }
      if (e.key === 'ArrowUp' && _cmdPaletteItems.length) {
        e.preventDefault();
        _cmdPaletteIndex = (_cmdPaletteIndex - 1 + _cmdPaletteItems.length) % _cmdPaletteItems.length;
        renderCommandPaletteList();
        return;
      }
      if (e.key === 'Enter' && _cmdPaletteItems.length) {
        e.preventDefault();
        executeCommandPaletteItem(_cmdPaletteIndex);
        return;
      }
    }

    if (e.key === 'Escape') {
      if (closeTopmostOpenModal()) {
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'Enter') {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.tagName === 'INPUT' &&
        (target as HTMLInputElement).type === 'number' &&
        target.closest('.data-table, .data-card, #editCountLinesBody, #kitchenIssueItemsBody')
      ) {
        e.preventDefault();
        const container = target.closest('section, [id$="Modal"], [id^="modal"]') || document;
        const allNumInputs = Array.from(
          container.querySelectorAll<HTMLInputElement>('input[type="number"]:not(:disabled):not([readonly])')
        ).filter(el => el.offsetParent !== null);
        const idx = allNumInputs.indexOf(target as HTMLInputElement);
        if (idx >= 0 && idx + 1 < allNumInputs.length) {
          allNumInputs[idx + 1].focus();
          allNumInputs[idx + 1].select();
        }
      }
    }
  });

  // 3. Track unsaved edits in entry tabs, auto-save #bcForm draft & clear on submit/reset
  document.addEventListener('input', (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (DIRTY_TAB_SELECTORS.some(sel => target.closest(sel))) {
      const id = target.id || '';
      if (!id.toLowerCase().includes('search') && !id.toLowerCase().includes('filter')) {
        _hasUnsavedFormChanges = true;
      }
    }
    if (target.closest('#bcForm')) {
      if (_bcDraftTimer !== null) window.clearTimeout(_bcDraftTimer);
      _bcDraftTimer = window.setTimeout(() => {
        _bcDraftTimer = null;
        saveBcFormDraft();
      }, 1200);
    }
  });

  document.addEventListener('click', (e: Event) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest('button');
    if (!btn) return;
    const onclickAttr = btn.getAttribute('onclick') || '';
    if (/(save|submit|reset|luu|xuat)/i.test(onclickAttr) || /(save|submit|luu|btnLuu)/i.test(btn.id || '')) {
      _hasUnsavedFormChanges = false;
    }
    if (/(resetBaoCao|submitBaoCao|confirmSendBaoCao)/i.test(onclickAttr)) {
      clearBcFormDraft(true);
    }
  });

  // 4. Sidebar usability, table density, network status banner & today's quick actions
  initTableDensity();
  initNetworkStatusBanner();
  initSidebarCategoryCollapse();
  setTimeout(() => {
    renderSidebarRecentTabs();
    renderTodayQuickActions();
  }, 450);

  window.addEventListener('beforeunload', (e: BeforeUnloadEvent) => {
    if (_hasUnsavedFormChanges) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  w.markUnsavedChanges = markUnsavedChanges;
  w.hasUnsavedChanges = hasUnsavedChanges;
  w.focusInvalidField = focusInvalidField;
  w.recordRecentTab = recordRecentTab;
  w.renderSidebarRecentTabs = renderSidebarRecentTabs;
  w.checkBcFormDraftBanner = checkBcFormDraftBanner;
  w.restoreBcFormDraft = restoreBcFormDraft;
  w.clearBcFormDraft = clearBcFormDraft;
  w.renderTodayQuickActions = renderTodayQuickActions;
  w.toggleTodayQuickActions = toggleTodayQuickActions;
  w.toggleMobileSelectedSlip = toggleMobileSelectedSlip;
  w.toggleTableDensity = toggleTableDensity;
  w.renderTableSkeleton = renderTableSkeleton;
  w.openCommandPalette = openCommandPalette;
  w.closeCommandPalette = closeCommandPalette;
  w.filterCommandPalette = filterCommandPalette;
  w.executeCommandPaletteItem = executeCommandPaletteItem;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGlobalUxEnhancements);
  } else {
    initGlobalUxEnhancements();
  }
}
