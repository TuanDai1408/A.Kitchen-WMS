import type { CreateOrderPayload } from './types';
import { getAppItems, setAppItems, renderOrderTable, calcBudget } from './order-table';
import { fmtVND, safeEscapeHtml } from './helpers';

declare function showLoading(msg?: string): void;
declare function hideLoading(): void;
declare function showToast(msg: string): void;
declare function openGeneralModal(title: string, html: string): void;
declare function closeGeneralModal(): void;
declare function getAppSitesList(): any[];
declare const lucide: any;

export function switchOrderSubView(view: 'create' | 'history'): void {
  const win = typeof window !== 'undefined' ? (window as any) : {};
  const createEl = document.getElementById('orderCreateSubView');
  const historyEl = document.getElementById('orderHistorySubView');
  const btnCreate = document.getElementById('btnSubTabOrderCreate');
  const btnHistory = document.getElementById('btnSubTabOrderHistory');

  const activeCls = 'pb-2.5 pt-1 border-b-2 border-brand-500 text-brand-600 dark:text-brand-400 font-bold text-xs flex items-center gap-2 shrink-0 transition-all';
  const inactiveCls = 'pb-2.5 pt-1 border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 font-medium text-xs flex items-center gap-2 shrink-0 transition-all';

  if (btnCreate && typeof win.canAccessRawTab === 'function' && !win.canAccessRawTab('portal-order')) {
    btnCreate.classList.add('hidden');
    if (view === 'create') view = 'history';
  } else if (btnCreate) {
    btnCreate.classList.remove('hidden');
  }

  if (view === 'history') {
    if (createEl) createEl.classList.add('hidden');
    if (historyEl) historyEl.classList.remove('hidden');
    if (btnCreate) btnCreate.className = inactiveCls;
    if (btnHistory) btnHistory.className = activeCls;
    if (typeof win.loadHistory === 'function') win.loadHistory();
  } else {
    if (createEl) createEl.classList.remove('hidden');
    if (historyEl) historyEl.classList.add('hidden');
    if (btnCreate) btnCreate.className = activeCls;
    if (btnHistory) btnHistory.className = inactiveCls;
    if (typeof win.loadQuota === 'function') win.loadQuota();
  }

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    const root = document.getElementById('portal-order');
    if (root) lucide.createIcons({ root });
  }
}

export interface LoadQuotaOptions {
  monthOverride?: string;
  typeFilterKeyword?: string;
}

function formatYearMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function syncOrderMonthPickerUI(monthValue?: string): void {
  const mEl = document.getElementById('orderMonth') as HTMLInputElement | null;
  const monthSel = document.getElementById('orderMonthNum') as HTMLSelectElement | null;
  const yearSel = document.getElementById('orderYearNum') as HTMLSelectElement | null;

  const val = (monthValue || mEl?.value || formatYearMonth(new Date())).trim();
  const parts = val.split('-');
  if (parts.length !== 2) return;
  const [yr, mo] = parts;

  if (mEl && mEl.value !== val) mEl.value = val;
  if (monthSel && monthSel.value !== mo) monthSel.value = mo;
  if (yearSel) {
    if (!Array.from(yearSel.options).some(o => o.value === yr)) {
      const opt = document.createElement('option');
      opt.value = yr;
      opt.textContent = `Năm ${yr}`;
      yearSel.appendChild(opt);
    }
    yearSel.value = yr;
  }

  // Highlight quick preset buttons (Tháng này / Tháng sau)
  const now = new Date();
  const thisMonthStr = formatYearMonth(now);
  const nextMonthStr = formatYearMonth(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const activeCls = 'h-10 px-3.5 rounded-xl border border-brand-600 bg-brand-600 text-white text-xs font-bold shadow-xs transition-colors whitespace-nowrap';
  const inactiveCls = 'h-10 px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:border-brand-400 hover:text-brand-700 text-xs font-bold transition-colors whitespace-nowrap';

  const btnThis = document.getElementById('btnOrderMonthThis');
  const btnNext = document.getElementById('btnOrderMonthNext');
  if (btnThis) btnThis.className = val === thisMonthStr ? activeCls : inactiveCls;
  if (btnNext) btnNext.className = val === nextMonthStr ? activeCls : inactiveCls;
}

export function onOrderMonthSelectChange(): void {
  const monthSel = document.getElementById('orderMonthNum') as HTMLSelectElement | null;
  const yearSel = document.getElementById('orderYearNum') as HTMLSelectElement | null;
  const mEl = document.getElementById('orderMonth') as HTMLInputElement | null;
  if (!monthSel || !yearSel || !mEl) return;
  const nextVal = `${yearSel.value}-${monthSel.value}`;
  mEl.value = nextVal;
  syncOrderMonthPickerUI(nextVal);
  loadQuota({ monthOverride: nextVal });
}

export function stepOrderMonth(delta: number): void {
  const mEl = document.getElementById('orderMonth') as HTMLInputElement | null;
  const curVal = (mEl?.value || formatYearMonth(new Date())).trim();
  const [yStr, mStr] = curVal.split('-');
  const baseDate = new Date(Number(yStr) || new Date().getFullYear(), (Number(mStr) || 1) - 1 + delta, 1);
  const nextVal = formatYearMonth(baseDate);
  if (mEl) mEl.value = nextVal;
  syncOrderMonthPickerUI(nextVal);
  loadQuota({ monthOverride: nextVal });
}

export function setOrderMonthPreset(offsetMonths: number): void {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const nextVal = formatYearMonth(target);
  const mEl = document.getElementById('orderMonth') as HTMLInputElement | null;
  if (mEl) mEl.value = nextVal;
  syncOrderMonthPickerUI(nextVal);
  loadQuota({ monthOverride: nextVal });
}

export async function loadQuota(opts?: LoadQuotaOptions): Promise<void> {
  const win = window as any;

  // 1. Resolve site name dynamically from user's current site
  const globalVal = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value;
  const savedCode = (globalVal || localStorage.getItem('orbit_user_site') || (win.gCurrentUser && win.gCurrentUser.assignedSite) || 'K001').trim();
  const isAll = savedCode.toUpperCase() === 'ALL' || savedCode.toLowerCase().includes('tất cả');
  const sites = (typeof getAppSitesList === 'function' ? getAppSitesList() : []) || (win.App && win.App.siteObjs) || [];
  const found = isAll ? null : sites.find((s: any) => (s.code || '').toLowerCase() === savedCode.toLowerCase());
  const site = isAll ? 'ALL' : (found ? (found.ten || found.name) : ((document.getElementById('orderSite') as HTMLSelectElement)?.value || savedCode));
  const sel = document.getElementById('orderSite') as HTMLSelectElement | null;
  if (sel) {
    if (isAll) {
      sel.innerHTML = '<option value="ALL">Tất cả điểm bán (Toàn chuỗi)</option>';
      sel.value = 'ALL';
    } else {
      sel.innerHTML = `<option value="${site}">${site}</option>`;
      sel.value = site;
    }
  }
  if (!site) return;

  // 2. Default Month to globalMonthPicker or current Month only when empty, respecting explicit M+1 / manual selection
  const globalMonth = (document.getElementById('globalMonthPicker') as HTMLInputElement)?.value;
  const mEl = document.getElementById('orderMonth') as HTMLInputElement | null;
  let monthInput = opts?.monthOverride || mEl?.value || '';
  if (!monthInput) {
    monthInput = globalMonth || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  }
  if (mEl && mEl.value !== monthInput) {
    mEl.value = monthInput;
  }
  syncOrderMonthPickerUI(monthInput);

  let thang = '';
  if (monthInput) {
    const parts = monthInput.split('-');
    thang = `${parts[1]}/${parts[0]}`;
  }

  const hasExistingItems = getAppItems().length > 0;
  const body = document.getElementById('dinhMucBody');
  if (!hasExistingItems && body) {
    body.innerHTML = '<tr><td colspan="8" class="p-6 text-center text-gray-400"><div class="inline-flex items-center gap-2"><div class="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin"></div><span>Đang tải định mức vật tư...</span></div></td></tr>';
  }

  try {
    const res = await fetch(`/api/quota?site=${encodeURIComponent(site)}&thang=${encodeURIComponent(thang)}&refresh=true`);
    const json = await res.json();
    if (json.success) {
      setAppItems(json.data.items || []);

      const kpiNs = document.getElementById('kpiNganSach') as HTMLElement | null;
      if (kpiNs) {
        kpiNs.dataset.raw = String(json.data.nganSach);
        kpiNs.textContent = fmtVND(json.data.nganSach);
        kpiNs.title = fmtVND(json.data.nganSach);
      }
      const subSiteEl = document.getElementById('kpiSubSite');
      if (subSiteEl) {
        subSiteEl.textContent = json.data.site || site;
        subSiteEl.title = json.data.site || site;
      }
      const kpiDd = document.getElementById('kpiDaDat') as HTMLElement | null;
      if (kpiDd) {
        kpiDd.dataset.raw = String(json.data.tienDaDat);
        kpiDd.textContent = fmtVND(json.data.tienDaDat);
        kpiDd.title = fmtVND(json.data.tienDaDat);
      }
      const budTotalEl = document.getElementById('budTotal');
      if (budTotalEl) {
        budTotalEl.textContent = fmtVND(json.data.nganSach);
      }

      const items = getAppItems();
      const types = Array.from(new Set(items.map(i => i.tenLoai).filter((t): t is string => Boolean(t))));
      const fLoaiEl = document.getElementById('fLoai') as HTMLSelectElement | null;
      if (fLoaiEl) {
        const prevType = fLoaiEl.value;
        fLoaiEl.innerHTML = '<option value="">Tất cả loại NVL</option>' +
          types.map(t => `<option value="${safeEscapeHtml(t)}">${safeEscapeHtml(t)}</option>`).join('');
        if (opts?.typeFilterKeyword) {
          const kw = opts.typeFilterKeyword.toLowerCase();
          const matchedType = types.find(t => t.toLowerCase().includes(kw));
          if (matchedType) fLoaiEl.value = matchedType;
        } else if (prevType && types.includes(prevType)) {
          fLoaiEl.value = prevType;
        }
      }

      renderOrderTable();
      calcBudget(json.data.nganSach, json.data.tienDaDat);
      if (win.lucide && win.lucide.createIcons) win.lucide.createIcons();
    } else {
      if (typeof showToast === 'function') showToast('Lỗi tải định mức: ' + (json.error || ''));
    }
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối: ' + (err?.message || err));
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

export function reviewOrder(): void {
  const items = getAppItems();
  const orderItems = items.filter(i => (i.soLuongDat || 0) > 0);
  if (!orderItems.length) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập số lượng cho ít nhất 1 mặt hàng.');
    return;
  }

  const site = (document.getElementById('orderSite') as HTMLSelectElement)?.value || '';
  if (!site || site.toUpperCase() === 'ALL' || site.toLowerCase().includes('tất cả')) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn một Điểm bán (Site) cụ thể trước khi đặt hàng!');
    return;
  }
  const thang = (document.getElementById('orderMonth') as HTMLInputElement)?.value || '';
  const thangDisplay = thang ? thang.split('-').reverse().join('/') : '—';
  const totalQty = orderItems.reduce((s, it) => s + (it.soLuongDat || 0), 0);
  const totalAmount = orderItems.reduce((s, it) => s + ((it.soLuongDat || 0) * (it.donGia || 0)), 0);

  const html = `
    <div class="space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="p-3.5 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-200 dark:border-gray-700/70">
          <div class="text-xs font-medium text-gray-500 dark:text-gray-400">Điểm bán (Site)</div>
          <div class="text-sm font-bold text-gray-900 dark:text-white mt-0.5 truncate" title="${safeEscapeHtml(site)}">${safeEscapeHtml(site)}</div>
        </div>
        <div class="p-3.5 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-200 dark:border-gray-700/70">
          <div class="text-xs font-medium text-gray-500 dark:text-gray-400">Tháng áp dụng</div>
          <div class="text-sm font-bold text-gray-900 dark:text-white mt-0.5 font-mono">Tháng ${safeEscapeHtml(thangDisplay)}</div>
        </div>
        <div class="p-3.5 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-200 dark:border-gray-700/70">
          <div class="text-xs font-medium text-gray-500 dark:text-gray-400">Số dòng / Tổng SL đặt</div>
          <div class="text-sm font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 font-mono">${orderItems.length} mã • ${totalQty}</div>
        </div>
        <div class="p-3.5 bg-brand-50/70 dark:bg-brand-950/30 rounded-xl border border-brand-200 dark:border-brand-800/60 price-col">
          <div class="text-xs font-medium text-brand-700 dark:text-brand-300">Tổng giá trị đơn</div>
          <div class="text-base font-bold text-brand-700 dark:text-brand-300 mt-0.5 font-mono tabular-nums">${fmtVND(totalAmount)}</div>
        </div>
      </div>

      <!-- Desktop Table -->
      <div class="hidden sm:block overflow-x-auto max-h-[48vh] overflow-y-auto custom-scrollbar rounded-xl border border-gray-200 dark:border-gray-800">
        <table class="data-table w-full text-sm">
          <thead class="sticky top-0 z-10 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
            <tr>
              <th class="py-2.5 px-3 text-center w-12">#</th>
              <th class="py-2.5 px-3 w-32">Mã hàng</th>
              <th class="py-2.5 px-3">Tên sản phẩm</th>
              <th class="py-2.5 px-3 text-center w-20">ĐVT</th>
              <th class="py-2.5 px-3 text-right w-24">SL đặt</th>
              <th class="py-2.5 px-3 text-right w-28 price-col">Đơn giá</th>
              <th class="py-2.5 px-3 text-right w-32 price-col">Thành tiền</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            ${orderItems.map((it, idx) => `
              <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
                <td class="py-2.5 px-3 text-center text-gray-400 font-mono">${idx + 1}</td>
                <td class="py-2.5 px-3 font-mono font-semibold text-gray-900 dark:text-white whitespace-nowrap">${safeEscapeHtml(it.maHang)}</td>
                <td class="py-2.5 px-3 font-medium text-gray-900 dark:text-white">${safeEscapeHtml(it.tenSP)}</td>
                <td class="py-2.5 px-3 text-center text-gray-600 dark:text-gray-300">${safeEscapeHtml(it.dvt || '')}</td>
                <td class="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-brand-700 dark:text-brand-400">${it.soLuongDat}</td>
                <td class="py-2.5 px-3 text-right font-mono tabular-nums text-gray-600 dark:text-gray-300 price-col">${fmtVND(it.donGia)}</td>
                <td class="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-gray-900 dark:text-white price-col">${fmtVND((it.soLuongDat || 0) * it.donGia)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <!-- Mobile Order Items Cards -->
      <div class="block sm:hidden space-y-2 max-h-[45vh] overflow-y-auto">
        ${orderItems.map((it, idx) => `
          <div class="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-sm flex justify-between items-center gap-2">
            <div class="min-w-0">
              <div class="font-bold text-gray-900 dark:text-white">${idx + 1}. ${safeEscapeHtml(it.tenSP)}</div>
              <div class="font-mono text-xs text-gray-500 mt-0.5">${safeEscapeHtml(it.maHang)} • ${safeEscapeHtml(it.dvt || '')}</div>
            </div>
            <div class="text-right shrink-0">
              <div class="num font-bold text-brand-600 dark:text-brand-400">SL: ${it.soLuongDat}</div>
              <div class="num text-xs text-gray-500 price-col">${fmtVND((it.soLuongDat || 0) * it.donGia)}</div>
            </div>
          </div>
        `).join('')}
      </div>

      <div>
        <label for="orderNote" class="font-bold text-sm text-gray-800 dark:text-gray-200 block mb-1.5">Ghi chú / Giải trình:</label>
        <textarea id="orderNote" rows="2" class="w-full p-3 text-sm border border-gray-300 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="Nhập ghi chú đơn hàng (nếu có)..."></textarea>
      </div>

      <div class="flex justify-end gap-2.5 pt-2 border-t border-gray-100 dark:border-gray-800">
        <button type="button" onclick="closeGeneralModal()" class="px-4 py-2.5 border border-gray-300 dark:border-gray-700 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 font-bold text-sm transition-colors">Quay lại chỉnh sửa</button>
        <button type="button" onclick="submitOrder()" class="px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm rounded-xl shadow-sm transition-colors">Gửi đơn đặt hàng</button>
      </div>
    </div>
  `;
  if (typeof openGeneralModal === 'function') openGeneralModal('Xác nhận đặt hàng vật tư', html);
}

export async function submitOrder(): Promise<void> {
  const win = window as any;
  const items = getAppItems();
  const orderItems = items.filter(i => (i.soLuongDat || 0) > 0);
  const site = (document.getElementById('orderSite') as HTMLSelectElement)?.value || '';
  if (!site || site.toUpperCase() === 'ALL' || site.toLowerCase().includes('tất cả')) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn một Điểm bán (Site) cụ thể trước khi gửi đơn đặt hàng!');
    return;
  }
  const thang = (document.getElementById('orderMonth') as HTMLInputElement)?.value || '';
  const orderNoteEl = document.getElementById('orderNote') as HTMLTextAreaElement | null;
  const ghiChu = orderNoteEl ? orderNoteEl.value : '';

  if (typeof showLoading === 'function') showLoading('Đang gửi đơn đặt hàng...');
  try {
    const payload: CreateOrderPayload = {
      site,
      thang,
      nguoiDat:
        (win.gCurrentUser && (win.gCurrentUser.fullName || win.gCurrentUser.email)) ||
        (win.App && win.App.user ? win.App.user.email : 'Bếp trưởng Site'),
      ghiChu,
      items: orderItems.map(it => ({
        maHang: it.maHang,
        tenSP: it.tenSP,
        dvt: it.dvt,
        donGia: it.donGia,
        soLuong: it.soLuongDat || 0,
        daDat: it.daDat
      }))
    };

    const res = await fetch('/api/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json.success) {
      if (typeof closeGeneralModal === 'function') closeGeneralModal();
      if (typeof showToast === 'function') showToast(`Đã tạo đơn hàng thành công! Mã: ${json.data.maDon}`);
      items.forEach(i => { i.soLuongDat = 0; });
      const fChiNhap = document.getElementById('fChiNhap') as HTMLInputElement | null;
      if (fChiNhap) fChiNhap.checked = false;
      await loadQuota();
      if (typeof win.checkVtthOrderReminder === 'function') {
        win.checkVtthOrderReminder({ silentPopup: true, force: true });
      }
    } else {
      if (typeof showToast === 'function') showToast('Lỗi: ' + json.error);
    }
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi: ' + (err?.message || err));
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}
