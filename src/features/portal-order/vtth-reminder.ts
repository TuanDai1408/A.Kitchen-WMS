import { safeEscapeHtml } from './helpers';
import { loadQuota } from './order-actions';

declare function showToast(msg: string, type?: string): void;
declare const lucide: any;

export interface VtthOrderSummary {
  orderCode: string;
  orderDate: string;
  status: string;
  orderedBy: string;
  appliedMonth: string;
  itemCount: number;
  totalQty: number;
}

export interface VtthSiteSummary {
  code: string;
  name: string;
  region?: string;
  orderCount?: number;
  totalQty?: number;
  orders?: VtthOrderSummary[];
}

export interface VtthReminderData {
  inReminderWindow: boolean;
  isBeforeDeadline: boolean;
  isDeadlineDay: boolean;
  dayOfMonth: number;
  deadlineDay: number;
  daysRemaining: number;
  currentDateVi: string;
  currentMonthYm: string;
  currentMonthVi: string;
  targetMonthYm: string;
  targetMonthVi: string;
  canOrderVtth: boolean;
  canSwitchSite: boolean;
  isAllMode: boolean;
  siteCode: string;
  siteName: string;
  hasOrderedVtth: boolean;
  shouldShowPopup: boolean;
  existingOrders: VtthOrderSummary[];
  missingSites: VtthSiteSummary[];
  orderedSites: VtthSiteSummary[];
  totalSitesCount: number;
}

let gVtthReminderState: VtthReminderData | null = null;
let gLastVtthCheckAt = 0;
let gLastVtthCheckSite = '';
let gHasShownVtthPopupThisOpen = false;
let gPendingVtthPopupData: VtthReminderData | null = null;
let gSelectedReminderSite = '';

function getActiveSiteCodeForVtthCheck(): string {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const globalVal = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value;
  const userAssigned = w.gCurrentUser?.assignedSite;
  const saved = localStorage.getItem('orbit_user_site');
  return String(globalVal || saved || userAssigned || '').trim();
}

function hasBlockingModalOpen(): { blockedByAuthOrSite: boolean; blockedByTaskPopup: boolean } {
  const isVisible = (id: string): boolean => {
    const el = document.getElementById(id);
    return Boolean(el && !el.classList.contains('hidden'));
  };
  return {
    blockedByAuthOrSite: isVisible('googleAuthModal') || isVisible('siteSelectorModal'),
    blockedByTaskPopup: isVisible('taskArrivalPopupModal')
  };
}

export function getVtthReminderState(): VtthReminderData | null {
  return gVtthReminderState;
}

function getVtthBellReadKey(): string {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const email = String(w.gCurrentUser?.email || 'guest').toLowerCase().trim();
  const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  return `akitchen_vtth_bell_read_${email}_${today}`;
}

export function isVtthReminderMarkedRead(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(getVtthBellReadKey()) === '1';
  } catch {
    return false;
  }
}

export function markVtthReminderRead(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getVtthBellReadKey(), '1');
    }
  } catch {}
  syncHeaderBellTotalBadge();
}

export function getVtthReminderUnreadCount(): number {
  if (!gVtthReminderState) return 0;
  if (!gVtthReminderState.canOrderVtth || !gVtthReminderState.inReminderWindow) return 0;
  if (isVtthReminderMarkedRead()) return 0;
  if (gVtthReminderState.isAllMode) {
    return gVtthReminderState.missingSites.length > 0 ? 1 : 0;
  }
  return gVtthReminderState.siteCode && !gVtthReminderState.hasOrderedVtth ? 1 : 0;
}

export async function checkVtthOrderReminder(
  opts: { silentPopup?: boolean; force?: boolean; trigger?: 'app_open' | 'background' } = {}
): Promise<VtthReminderData | null> {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const curUser = w.gCurrentUser;
  if (!curUser || !curUser.email || curUser.status === 'LOCKED') return null;

  const siteParam = getActiveSiteCodeForVtthCheck();
  const now = Date.now();
  if (!opts.force && siteParam === gLastVtthCheckSite && now - gLastVtthCheckAt < 30000) {
    return gVtthReminderState;
  }
  gLastVtthCheckAt = now;
  gLastVtthCheckSite = siteParam;

  try {
    const qs = siteParam ? `?site=${encodeURIComponent(siteParam)}` : '';
    const res = await fetch(`/api/orders/vtth-reminder${qs}`);
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (!json || !json.success || !json.data) return null;

    const data: VtthReminderData = json.data;
    gVtthReminderState = data;

    renderVtthBellSlot(data);
    renderVtthPortalBanner(data);
    syncHeaderBellTotalBadge();

    if (!opts.silentPopup && data.shouldShowPopup && opts.trigger !== 'background' && !gHasShownVtthPopupThisOpen) {
      const { blockedByAuthOrSite, blockedByTaskPopup } = hasBlockingModalOpen();
      if (blockedByAuthOrSite) {
        return data;
      }
      if (blockedByTaskPopup) {
        gPendingVtthPopupData = data;
        return data;
      }
      gHasShownVtthPopupThisOpen = true;
      openVtthReminderPopup(data);
    }

    return data;
  } catch (e) {
    console.warn('checkVtthOrderReminder error:', e);
    return null;
  }
}

export function tryFlushQueuedVtthPopup(): void {
  if (!gPendingVtthPopupData || gHasShownVtthPopupThisOpen) {
    gPendingVtthPopupData = null;
    return;
  }
  const { blockedByAuthOrSite, blockedByTaskPopup } = hasBlockingModalOpen();
  if (blockedByAuthOrSite || blockedByTaskPopup) return;

  const data = gPendingVtthPopupData;
  gPendingVtthPopupData = null;
  gHasShownVtthPopupThisOpen = true;
  setTimeout(() => {
    openVtthReminderPopup(data);
  }, 180);
}

function syncHeaderBellTotalBadge(): void {
  const badge = document.getElementById('headerTaskBellCount');
  if (!badge) return;
  // Never fall back to badge.textContent (which already includes vtthUnread and would double-count)
  const rawTaskCount = badge.dataset.taskUnread !== undefined ? (Number(badge.dataset.taskUnread) || 0) : 0;
  const vtthUnread = getVtthReminderUnreadCount();
  const total = rawTaskCount + vtthUnread;
  badge.textContent = total > 99 ? '99+' : String(total);
  badge.classList.toggle('hidden', total <= 0);
}

export function renderVtthBellSlot(data: VtthReminderData | null): void {
  const slot = document.getElementById('headerVtthNotifSlot');
  if (!slot) return;

  const showAlert = Boolean(
    data &&
    data.canOrderVtth &&
    data.inReminderWindow &&
    (data.isAllMode ? data.missingSites.length > 0 : (Boolean(data.siteCode) && !data.hasOrderedVtth))
  );

  if (!showAlert || !data) {
    slot.classList.add('hidden');
    slot.innerHTML = '';
    return;
  }

  const deadlineText = data.isDeadlineDay
    ? `Hôm nay là hạn chót 10/${data.currentMonthVi}`
    : `Hạn trước 10/${data.currentMonthVi} (còn ${data.daysRemaining} ngày)`;

  const summaryText = data.isAllMode
    ? `${data.missingSites.length}/${data.totalSitesCount} site chưa có đơn VTTH dùng cho tháng ${data.targetMonthVi}.`
    : `Site ${data.siteCode} chưa đặt Vật tư tiêu hao dùng cho tháng ${data.targetMonthVi}.`;

  slot.classList.remove('hidden');
  slot.innerHTML = `
    <div onclick="openVtthOrderFromReminder('${safeEscapeHtml(data.isAllMode ? (data.missingSites[0]?.code || '') : data.siteCode)}')"
      class="p-3 bg-amber-50/85 dark:bg-amber-950/35 hover:bg-amber-100/80 dark:hover:bg-amber-950/55 cursor-pointer transition-colors">
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
          <i data-lucide="package-open" class="w-3.5 h-3.5 shrink-0"></i>
          <span>Nhắc đặt hàng VTTH tháng ${safeEscapeHtml(data.targetMonthVi)}</span>
        </div>
        <span class="w-2 h-2 rounded-full bg-amber-500 shrink-0 mt-1"></span>
      </div>
      <div class="text-[11px] text-gray-700 dark:text-gray-200 mt-1 leading-snug">${safeEscapeHtml(summaryText)}</div>
      <div class="flex items-center justify-between gap-2 mt-1.5">
        <span class="text-[10px] font-mono text-amber-700 dark:text-amber-400">${safeEscapeHtml(deadlineText)}</span>
        <span class="text-[11px] font-semibold text-brand-600 dark:text-brand-400">Đặt ngay ↗</span>
      </div>
    </div>
  `;
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: slot });
  }
}

export function renderVtthPortalBanner(data: VtthReminderData | null): void {
  const banner = document.getElementById('vtthOrderStatusBanner');
  if (!banner) return;

  if (!data || !data.inReminderWindow || !data.canOrderVtth || (!data.siteCode && !data.isAllMode)) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }

  if (data.isAllMode) {
    if (data.missingSites.length === 0) {
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <div class="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-start gap-3">
            <div class="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
              <i data-lucide="check-circle-2" class="w-4 h-4"></i>
            </div>
            <div class="text-xs space-y-0.5">
              <div class="font-bold text-emerald-900 dark:text-emerald-200">Toàn chuỗi đã đặt VTTH cho tháng ${safeEscapeHtml(data.targetMonthVi)}</div>
              <div class="text-emerald-700 dark:text-emerald-300">Tất cả ${data.totalSitesCount} site đã ghi nhận đơn Vật tư tiêu hao trước hạn 10/${safeEscapeHtml(data.currentMonthVi)}.</div>
            </div>
          </div>
        </div>
      `;
    } else {
      const missingChips = data.missingSites.slice(0, 8).map(s => `
        <button type="button" onclick="openVtthOrderFromReminder('${safeEscapeHtml(s.code)}')"
          class="px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-900 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-[11px] font-semibold text-amber-800 dark:text-amber-200 transition-colors">
          ${safeEscapeHtml(s.code)}
        </button>
      `).join('');
      const moreCount = data.missingSites.length > 8 ? `<span class="text-[11px] font-medium text-amber-700 dark:text-amber-300">+${data.missingSites.length - 8} site khác</span>` : '';
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <div class="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/25 p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <i data-lucide="bell-ring" class="w-4 h-4"></i>
            </div>
            <div class="text-xs space-y-1.5 min-w-0">
              <div class="font-bold text-amber-950 dark:text-amber-200">
                Nhắc đặt VTTH trước ngày 10/${safeEscapeHtml(data.currentMonthVi)} (hàng dùng tháng ${safeEscapeHtml(data.targetMonthVi)}): Còn ${data.missingSites.length}/${data.totalSitesCount} site chưa đặt
              </div>
              <div class="flex flex-wrap items-center gap-1.5">${missingChips}${moreCount}</div>
            </div>
          </div>
          <button type="button" onclick="openVtthReminderPopup()" class="btn btn-secondary btn-sm shrink-0 self-start lg:self-center">
            Xem danh sách chi tiết
          </button>
        </div>
      `;
    }
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: banner });
    return;
  }

  if (data.hasOrderedVtth) {
    const latestOrder = data.existingOrders[0];
    const codeStr = data.existingOrders.slice(0, 3).map(o => o.orderCode).join(', ');
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-start gap-3">
          <div class="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
            <i data-lucide="check-circle-2" class="w-4 h-4"></i>
          </div>
          <div class="text-xs space-y-0.5">
            <div class="font-bold text-emerald-900 dark:text-emerald-200">
              ${safeEscapeHtml(data.siteName || data.siteCode)} đã đặt Vật tư tiêu hao cho tháng ${safeEscapeHtml(data.targetMonthVi)}
            </div>
            <div class="text-emerald-700 dark:text-emerald-300 font-mono text-[11px]">
              Mã đơn: ${safeEscapeHtml(codeStr)}${latestOrder?.status ? ` • Trạng thái: ${safeEscapeHtml(latestOrder.status)}` : ''}
            </div>
          </div>
        </div>
      </div>
    `;
  } else {
    const deadlineText = data.isDeadlineDay
      ? `Hôm nay là hạn chót ngày 10/${data.currentMonthVi}`
      : `Hạn trước ngày 10/${data.currentMonthVi} (còn ${data.daysRemaining} ngày)`;
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/85 dark:bg-amber-950/30 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-start gap-3 min-w-0">
          <div class="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <i data-lucide="alert-triangle" class="w-4 h-4"></i>
          </div>
          <div class="text-xs space-y-0.5 min-w-0">
            <div class="font-bold text-amber-950 dark:text-amber-200">
              Chưa có đơn đặt Vật tư tiêu hao (VTTH) cho tháng ${safeEscapeHtml(data.targetMonthVi)}
            </div>
            <div class="text-amber-800 dark:text-amber-300">
              Site: <strong>${safeEscapeHtml(data.siteName || data.siteCode)}</strong> • ${safeEscapeHtml(deadlineText)}
            </div>
          </div>
        </div>
        <button type="button" onclick="openVtthOrderFromReminder('${safeEscapeHtml(data.siteCode)}')"
          class="btn btn-primary btn-sm shrink-0 self-start sm:self-center">
          <i data-lucide="shopping-cart" class="w-3.5 h-3.5"></i>
          <span>Đặt VTTH tháng ${safeEscapeHtml(data.targetMonthVi)}</span>
        </button>
      </div>
    `;
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: banner });
  }
}

export function openVtthReminderPopup(customData?: VtthReminderData): void {
  const data = customData || gVtthReminderState;
  const modal = document.getElementById('vtthOrderReminderModal');
  const bodyEl = document.getElementById('vtthReminderModalBody');
  const subEl = document.getElementById('vtthReminderModalSubtitle');
  const ctaBtn = document.getElementById('vtthReminderPrimaryBtn') as HTMLButtonElement | null;
  if (!modal || !bodyEl || !data) return;

  gSelectedReminderSite = data.isAllMode ? (data.missingSites[0]?.code || '') : data.siteCode;

  if (subEl) {
    subEl.textContent = `Nhắc nhở đặt Vật tư tiêu hao (VTTH) trước ngày ${data.deadlineDay}/${data.currentMonthVi} cho tháng ${data.targetMonthVi}`;
  }

  const deadlinePill = data.isDeadlineDay
    ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 text-xs font-bold border border-rose-200 dark:border-rose-800/60">Hôm nay là hạn chót 10/${safeEscapeHtml(data.currentMonthVi)}</span>`
    : `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200 text-xs font-bold border border-amber-200 dark:border-amber-800/60">Còn ${data.daysRemaining} ngày trước hạn 10/${safeEscapeHtml(data.currentMonthVi)}</span>`;

  if (data.isAllMode) {
    const missingHtml = data.missingSites.length > 0
      ? data.missingSites.map(s => `
          <button type="button" onclick="openVtthOrderFromReminder('${safeEscapeHtml(s.code)}')"
            class="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-left transition-colors">
            <div class="min-w-0">
              <div class="text-xs font-bold text-gray-900 dark:text-white truncate">${safeEscapeHtml(s.name)}</div>
              <div class="text-[11px] font-mono text-amber-700 dark:text-amber-300">Chưa đặt VTTH tháng ${safeEscapeHtml(data.targetMonthVi)}</div>
            </div>
            <span class="text-[11px] font-semibold text-brand-600 dark:text-brand-400 shrink-0">Đặt ngay ↗</span>
          </button>
        `).join('')
      : `<div class="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-700">Tất cả site đã đặt VTTH cho tháng ${safeEscapeHtml(data.targetMonthVi)}.</div>`;

    const orderedChips = data.orderedSites.length > 0
      ? `
        <div class="pt-2 border-t border-gray-100 dark:border-gray-800">
          <div class="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5">Site đã đặt VTTH tháng ${safeEscapeHtml(data.targetMonthVi)} (${data.orderedSites.length}/${data.totalSitesCount}):</div>
          <div class="flex flex-wrap gap-1.5">
            ${data.orderedSites.map(s => `
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                ${safeEscapeHtml(s.code)} (${s.orderCount || 1} đơn)
              </span>
            `).join('')}
          </div>
        </div>
      ` : '';

    bodyEl.innerHTML = `
      <div class="space-y-3.5">
        <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800">
          <div class="text-xs text-gray-600 dark:text-gray-300">
            Hôm nay: <strong class="font-mono text-gray-900 dark:text-white">${safeEscapeHtml(data.currentDateVi)}</strong> • Kỳ đặt: <strong class="font-mono text-brand-600 dark:text-brand-400">Tháng ${safeEscapeHtml(data.targetMonthVi)}</strong>
          </div>
          ${deadlinePill}
        </div>
        <div class="grid grid-cols-2 gap-2.5 text-center">
          <div class="p-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25">
            <div class="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">${data.missingSites.length}</div>
            <div class="text-[11px] font-medium text-amber-800 dark:text-amber-300">Site chưa đặt VTTH</div>
          </div>
          <div class="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25">
            <div class="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">${data.orderedSites.length}</div>
            <div class="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">Site đã đặt VTTH</div>
          </div>
        </div>
        <div class="space-y-1.5">
          <div class="text-xs font-semibold text-gray-800 dark:text-gray-200">Chọn một site chưa đặt để tạo đơn VTTH tháng ${safeEscapeHtml(data.targetMonthVi)}:</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto custom-scrollbar pr-1">
            ${missingHtml}
          </div>
        </div>
        ${orderedChips}
      </div>
    `;

    if (ctaBtn) {
      const targetCode = data.missingSites[0]?.code || '';
      ctaBtn.classList.toggle('hidden', data.missingSites.length === 0);
      ctaBtn.innerHTML = `<i data-lucide="shopping-cart" class="w-4 h-4"></i><span>Đặt VTTH cho ${safeEscapeHtml(targetCode || 'site')} (${safeEscapeHtml(data.targetMonthVi)}) ↗</span>`;
    }
  } else {
    bodyEl.innerHTML = `
      <div class="space-y-3.5">
        <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800">
          <div class="text-xs text-gray-600 dark:text-gray-300">
            Hôm nay: <strong class="font-mono text-gray-900 dark:text-white">${safeEscapeHtml(data.currentDateVi)}</strong>
          </div>
          ${deadlinePill}
        </div>
        <div class="p-4 rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">Điểm bán / Bếp phụ trách</span>
            <span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-[11px] font-bold">Chưa đặt VTTH</span>
          </div>
          <div class="text-sm font-bold text-gray-900 dark:text-white">${safeEscapeHtml(data.siteName || data.siteCode)}</div>
          <p class="text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
            Site phụ trách hiện chưa có đơn đặt <strong>Vật tư tiêu hao (VTTH)</strong> sử dụng cho tháng <strong class="font-mono">${safeEscapeHtml(data.targetMonthVi)}</strong>.
            Theo quy định, vui lòng hoàn tất đặt hàng trước ngày <strong>10/${safeEscapeHtml(data.currentMonthVi)}</strong> để Kho Tổng kịp chuẩn bị hàng cho tháng sau.
          </p>
        </div>
      </div>
    `;

    if (ctaBtn) {
      ctaBtn.classList.remove('hidden');
      ctaBtn.innerHTML = `<i data-lucide="shopping-cart" class="w-4 h-4"></i><span>Đặt VTTH tháng ${safeEscapeHtml(data.targetMonthVi)} ngay ↗</span>`;
    }
  }

  modal.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: modal });
  }
}

export function closeVtthReminderPopup(): void {
  document.getElementById('vtthOrderReminderModal')?.classList.add('hidden');
}

export async function openVtthOrderFromReminder(explicitSiteCode?: string): Promise<void> {
  const data = gVtthReminderState;
  const targetMonthYm = data?.targetMonthYm || (() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    return `${ny}-${String(nm).padStart(2, '0')}`;
  })();
  const targetMonthVi = data?.targetMonthVi || `${targetMonthYm.split('-')[1]}/${targetMonthYm.split('-')[0]}`;

  closeVtthReminderPopup();
  document.getElementById('headerTaskNotifDropdown')?.classList.add('hidden');

  const w = typeof window !== 'undefined' ? (window as any) : {};
  const targetSite = (explicitSiteCode || gSelectedReminderSite || (data?.isAllMode ? data.missingSites[0]?.code : data?.siteCode) || '').trim();
  const canSwitch = typeof w.canUserSwitchSite === 'function' ? w.canUserSwitchSite(w.gCurrentUser) : Boolean(data?.canSwitchSite);

  if (targetSite && targetSite.toUpperCase() !== 'ALL' && canSwitch) {
    const currentVal = getActiveSiteCodeForVtthCheck();
    if (currentVal.toUpperCase() !== targetSite.toUpperCase() && typeof w.onGlobalBranchChange === 'function') {
      w.onGlobalBranchChange(targetSite);
    }
  }

  // Ensure month input reflects M+1 before switching tab
  const mEl = document.getElementById('orderMonth') as HTMLInputElement | null;
  if (mEl) mEl.value = targetMonthYm;

  if (typeof w.switchTab === 'function') {
    w.switchTab('portal-order', undefined, true);
  }

  // Activate 'create' subview UI and load quota explicitly for M+1 filtered to VTTH
  const createEl = document.getElementById('orderCreateSubView');
  const historyEl = document.getElementById('orderHistorySubView');
  const btnCreate = document.getElementById('btnSubTabOrderCreate');
  const btnHistory = document.getElementById('btnSubTabOrderHistory');
  const activeCls = 'pb-2.5 pt-1 border-b-2 border-brand-500 text-brand-600 dark:text-brand-400 font-bold text-xs flex items-center gap-2 shrink-0 transition-all';
  const inactiveCls = 'pb-2.5 pt-1 border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 font-medium text-xs flex items-center gap-2 shrink-0 transition-all';
  if (createEl) createEl.classList.remove('hidden');
  if (historyEl) historyEl.classList.add('hidden');
  if (btnCreate) btnCreate.className = activeCls;
  if (btnHistory) btnHistory.className = inactiveCls;

  await loadQuota({ monthOverride: targetMonthYm, typeFilterKeyword: 'tiêu hao' });

  if (typeof showToast === 'function') {
    showToast(`Đã mở Đặt hàng Vật tư tiêu hao kỳ ${targetMonthVi}${targetSite ? ` (${targetSite})` : ''}`, 'info');
  }
}
