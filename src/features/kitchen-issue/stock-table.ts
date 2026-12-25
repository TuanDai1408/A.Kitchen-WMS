import { KitchenStockItem, KitchenIssueLine } from './types';
import { formatVND, formatNumber, getActiveKitchenIssueSite, composeIssuePurpose } from './helpers';
import { loadKitchenIssueHistory } from './history';
import { exportKitchenIssueExcel } from './export-excel';
import { assertPermission } from '@/features/auth';
import { adjustListHeightForSubTable, escapeHtml } from '@/ts/utils/formatters';

declare const showToast: (msg: string, type?: string) => void;
declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const lucide: any;

export let gKitchenStockItems: KitchenStockItem[] = [];
export let gKitchenSelectedLines: Map<string, KitchenIssueLine> = new Map();

/**
 * Hiển thị / ẩn ô chi tiết mục đích xuất khi chọn Điều chuyển sang site khác hoặc Khác
 */
export function onKitchenIssuePurposeChange(): void {
  const sel = document.getElementById('kitchenIssueMealShift') as HTMLSelectElement | null;
  const wrap = document.getElementById('kitchenIssuePurposeDetailWrap');
  const label = document.getElementById('kitchenIssuePurposeDetailLabel');
  const input = document.getElementById('kitchenIssuePurposeDetail') as HTMLInputElement | null;
  if (!sel || !wrap) return;

  const val = sel.value;
  if (val === 'Điều chuyển sang site khác') {
    wrap.classList.remove('hidden');
    if (label) label.innerHTML = 'Site nhận điều chuyển <span class="text-rose-500">*</span>';
    if (input) input.placeholder = 'Nhập mã hoặc tên site nhận (VD: K002 - Bếp...)';
  } else if (val === 'Khác') {
    wrap.classList.remove('hidden');
    if (label) label.innerHTML = 'Lý do xuất khác <span class="text-rose-500">*</span>';
    if (input) input.placeholder = 'Nhập chi tiết lý do xuất kho...';
  } else {
    wrap.classList.add('hidden');
    if (input) input.value = '';
  }
}

/**
 * Tải danh sách mặt hàng có tồn kho khả dụng của site đang chọn
 */
export async function loadKitchenStockForIssue(siteCode?: string): Promise<void> {
  const site = (siteCode || getActiveKitchenIssueSite()).toUpperCase();
  const summaryEl = document.getElementById('kitchenIssueStockSummary');
  if (summaryEl) summaryEl.textContent = `Đang tải tồn kho của ${site}...`;

  try {
    const res = await fetch(`/api/fnb/stock/items-for-site?site_code=${encodeURIComponent(site)}&in_stock_only=1&no-cache=1`);
    const json = await res.json();
    if (json.success && json.data) {
      gKitchenStockItems = (json.data.items || []).map((i: any) => ({
        id: i.id || i.code,
        code: i.code,
        name: i.name,
        item_group: i.item_group || 'Chưa phân loại',
        nganh_hang: i.nganh_hang || 'Chưa phân loại',
        nhom_hang: i.nhom_hang || 'Chưa phân loại',
        unit: i.unit || 'Phần',
        unit_price: Number(i.unit_price) || 0,
        book_qty: Number(i.book_qty) || 0,
        selected: false,
        issueQty: 0,
        issueBatchHsd: '',
        issueNote: ''
      }));
    } else {
      gKitchenStockItems = [];
    }

    populateKitchenGroupFilter();
    renderKitchenStockTable();

    if (summaryEl) {
      summaryEl.textContent = `Có ${gKitchenStockItems.length} mặt hàng đang có tồn kho khả dụng tại bếp ${site}`;
    }
  } catch (err: any) {
    console.error('loadKitchenStockForIssue error:', err);
    if (typeof showToast === 'function') {
      showToast('Lỗi tải danh mục tồn kho: ' + err.message, 'error');
    }
    if (summaryEl) summaryEl.textContent = 'Lỗi kết nối CSDL tồn kho!';
  }
}

/**
 * Nạp dropdown ngành hàng / nhóm hàng
 */
export function populateKitchenGroupFilter(): void {
  const sel = document.getElementById('kitchenIssueFilterGroup') as HTMLSelectElement | null;
  if (!sel) return;

  const groups = Array.from(new Set(gKitchenStockItems.map(i => i.item_group || i.nhom_hang || 'Chưa phân loại'))).filter(Boolean);
  let opts = '<option value="all">-- Tất cả nhóm hàng (' + groups.length + ') --</option>';
  groups.forEach(g => {
    opts += `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`;
  });
  sel.innerHTML = opts;
}

/**
 * Lọc và hiển thị bảng mặt hàng để nhập định lượng xuất
 */
export function renderKitchenStockTable(): void {
  const tbody = document.getElementById('kitchenIssueItemsBody');
  const mobileContainer = document.getElementById('kitchenIssueItemsMobile');
  if (!tbody && !mobileContainer) return;

  const searchInput = (document.getElementById('kitchenIssueSearch') as HTMLInputElement | null)?.value?.toLowerCase().trim() || '';
  const groupFilter = (document.getElementById('kitchenIssueFilterGroup') as HTMLSelectElement | null)?.value || 'all';

  const filtered = gKitchenStockItems.filter(item => {
    const matchSearch = !searchInput ||
      item.code.toLowerCase().includes(searchInput) ||
      item.name.toLowerCase().includes(searchInput);
    const matchGroup = groupFilter === 'all' || (item.item_group === groupFilter || item.nhom_hang === groupFilter);
    return matchSearch && matchGroup;
  });

  if (tbody) {
    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-gray-400 text-xs">Không tìm thấy mặt hàng nào phù hợp với bộ lọc</td></tr>`;
    } else {
      tbody.innerHTML = filtered.map((item, idx) => {
        const isSelected = gKitchenSelectedLines.has(item.code);
        const line = gKitchenSelectedLines.get(item.code);
        const qty = line ? line.qty : (item.issueQty || 0);
        const amount = qty * item.unit_price;
        const isOverStock = qty > item.book_qty;

        return `
          <tr class="hover:bg-gray-50/80 dark:hover:bg-white/3 transition-colors ${isSelected ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''}">
            <td class="p-3 text-center">
              <input type="checkbox" onchange="toggleKitchenItemSelection('${item.code}', this.checked)" ${isSelected ? 'checked' : ''} class="w-4 h-4 rounded text-brand-600 focus:ring-brand-500 border-gray-300 dark:border-gray-700">
            </td>
            <td class="p-3 text-center text-xs font-mono font-medium text-gray-500 dark:text-gray-400">${idx + 1}</td>
            <td class="p-3 font-mono font-bold text-xs text-brand-600 dark:text-brand-400">${escapeHtml(item.code)}</td>
            <td class="p-3 min-w-[200px]">
              <div class="font-bold text-xs text-gray-900 dark:text-white leading-snug">${escapeHtml(item.name)}</div>
              <span class="inline-block mt-0.5 text-[10px] px-2 py-0.2 rounded-full font-semibold bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">${escapeHtml(item.item_group || 'Chưa phân loại')}</span>
            </td>
            <td class="p-3 text-center text-xs font-semibold text-gray-600 dark:text-gray-300">${escapeHtml(item.unit)}</td>
            <td class="p-3 text-right">
              <span class="inline-flex items-center gap-1 font-mono font-bold text-xs px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                ${formatNumber(item.book_qty)} ${escapeHtml(item.unit)}
              </span>
            </td>
            <td class="p-3 text-right">
              <div class="inline-flex items-center gap-1">
                <input type="number" step="any" min="0" max="${item.book_qty}" value="${qty > 0 ? qty : ''}" placeholder="0"
                  oninput="onKitchenLineQtyInput('${item.code}', this.value)"
                  class="w-24 px-2.5 py-1.5 text-right font-mono font-bold text-xs rounded-xl border ${isOverStock ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50 dark:bg-rose-950/30' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800'} focus:outline-none focus:ring-2 focus:ring-brand-500 text-gray-900 dark:text-white">
              </div>
              ${isOverStock ? '<div class="text-[10px] text-rose-500 font-bold mt-0.5 text-right">Vượt tồn kho!</div>' : ''}
            </td>
            <td class="p-3 text-right font-mono text-xs text-gray-500 dark:text-gray-400 price-col">${formatVND(item.unit_price)}</td>
            <td class="p-3 text-right font-mono font-bold text-xs text-gray-900 dark:text-white price-col">${formatVND(amount)}</td>
          </tr>
        `;
      }).join('');
    }
  }

  if (mobileContainer) {
    if (filtered.length === 0) {
      mobileContainer.innerHTML = `<div class="p-6 text-center text-gray-400 text-xs">Không tìm thấy mặt hàng nào</div>`;
    } else {
      mobileContainer.innerHTML = filtered.map(item => {
        const isSelected = gKitchenSelectedLines.has(item.code);
        const line = gKitchenSelectedLines.get(item.code);
        const qty = line ? line.qty : (item.issueQty || 0);
        const amount = qty * item.unit_price;
        const isOverStock = qty > item.book_qty;

        return `
          <div class="p-3.5 rounded-2xl border ${isSelected ? 'border-brand-500 bg-brand-50/30 dark:bg-brand-950/20' : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900'} space-y-2.5 transition-all">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-start gap-2.5 min-w-0">
                <input type="checkbox" onchange="toggleKitchenItemSelection('${item.code}', this.checked)" ${isSelected ? 'checked' : ''} class="mt-0.5 w-4 h-4 rounded text-brand-600 border-gray-300">
                <div>
                  <div class="font-bold text-xs text-gray-900 dark:text-white leading-tight">${escapeHtml(item.name)}</div>
                  <div class="flex items-center gap-2 mt-1">
                    <span class="font-mono text-[10px] text-brand-600 dark:text-brand-400 font-bold">${escapeHtml(item.code)}</span>
                    <span class="text-[10px] text-gray-400">• ${escapeHtml(item.unit)}</span>
                  </div>
                </div>
              </div>
              <span class="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                Tồn: ${formatNumber(item.book_qty)}
              </span>
            </div>

            <div class="grid grid-cols-2 gap-2 pt-1 border-t border-gray-100 dark:border-gray-800/80 items-center">
              <div>
                <label class="block text-[10px] text-gray-400 mb-0.5">Định lượng xuất:</label>
                <input type="number" step="any" min="0" max="${item.book_qty}" value="${qty > 0 ? qty : ''}" placeholder="Nhập SL"
                  oninput="onKitchenLineQtyInput('${item.code}', this.value)"
                  class="w-full px-2.5 py-1.5 text-right font-mono font-bold text-xs rounded-xl border ${isOverStock ? 'border-rose-500 bg-rose-50' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800'}">
              </div>
              <div class="text-right">
                <div class="text-[10px] text-gray-400">Thành tiền:</div>
                <div class="font-mono font-bold text-xs text-gray-900 dark:text-white">${formatVND(amount)}</div>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  updateKitchenIssueKPIs();
  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
}

/**
 * Toggle chọn 1 mặt hàng vào danh sách xuất
 */
export function toggleKitchenItemSelection(code: string, isChecked: boolean): void {
  const item = gKitchenStockItems.find(i => i.code === code);
  if (!item) return;

  if (isChecked) {
    if (!gKitchenSelectedLines.has(code)) {
      const defaultQty: number = (item.issueQty && item.issueQty > 0) ? item.issueQty : 1;
      gKitchenSelectedLines.set(code, {
        item_code: item.code,
        item_name: item.name,
        unit: item.unit,
        stock_before: item.book_qty,
        qty: defaultQty,
        unit_price: item.unit_price,
        amount: defaultQty * item.unit_price,
        batch_hsd: item.issueBatchHsd || '',
        notes: item.issueNote || ''
      });
      item.issueQty = defaultQty;
    }
  } else {
    gKitchenSelectedLines.delete(code);
    item.issueQty = 0;
  }

  renderKitchenStockTable();
}

/**
 * Khi người dùng gõ số lượng định lượng xuất
 */
export function onKitchenLineQtyInput(code: string, rawVal: string): void {
  const val = parseFloat(rawVal) || 0;
  const item = gKitchenStockItems.find(i => i.code === code);
  if (!item) return;

  item.issueQty = val;
  const existing = gKitchenSelectedLines.get(code);

  if (val > 0) {
    gKitchenSelectedLines.set(code, {
      item_code: item.code,
      item_name: item.name,
      unit: item.unit,
      stock_before: item.book_qty,
      qty: val,
      unit_price: item.unit_price,
      amount: val * item.unit_price,
      batch_hsd: existing?.batch_hsd ?? item.issueBatchHsd ?? '',
      notes: existing?.notes ?? item.issueNote ?? ''
    });
  } else {
    gKitchenSelectedLines.delete(code);
  }

  updateKitchenIssueKPIs();
}

export function onKitchenLineBatchInput(code: string, val: string): void {
  const item = gKitchenStockItems.find(i => i.code === code);
  if (item) item.issueBatchHsd = val;
  const line = gKitchenSelectedLines.get(code);
  if (line) line.batch_hsd = val;
}

export function onKitchenLineNoteInput(code: string, val: string): void {
  const item = gKitchenStockItems.find(i => i.code === code);
  if (item) item.issueNote = val;
  const line = gKitchenSelectedLines.get(code);
  if (line) line.notes = val;
}

/**
 * Cập nhật thanh KPI tổng kết phiếu xuất
 */
export function updateKitchenIssueKPIs(): void {
  let countItems = 0;
  let totalQty = 0;
  let totalAmount = 0;

  const selectedList: KitchenIssueLine[] = [];
  gKitchenSelectedLines.forEach(line => {
    if (line.qty > 0) {
      countItems++;
      totalQty += line.qty;
      totalAmount += line.amount;
      selectedList.push(line);
    }
  });

  const countEl = document.getElementById('kitchenIssueTotalItems');
  if (countEl) countEl.textContent = String(countItems);

  const qtyEl = document.getElementById('kitchenIssueTotalQty');
  if (qtyEl) qtyEl.textContent = formatNumber(totalQty);

  const amountEl = document.getElementById('kitchenIssueTotalAmount');
  if (amountEl) amountEl.textContent = formatVND(totalAmount);

  const slipWrap = document.getElementById('kitchenIssueSelectedSlip');
  const slipCount = document.getElementById('kitchenIssueSlipCount');
  const slipList = document.getElementById('kitchenIssueSelectedSlipList');
  const slipMobileWrap = document.getElementById('kitchenIssueSelectedSlipMobileWrap');
  const slipMobileList = document.getElementById('kitchenIssueSelectedSlipMobileList');
  const slipToggleText = document.getElementById('kitchenIssueSlipToggleText');
  const slipChevron = document.getElementById('kitchenIssueSlipChevron');

  if (slipWrap) slipWrap.classList.toggle('hidden', countItems === 0);
  if (countItems === 0 && slipMobileWrap) {
    slipMobileWrap.classList.add('hidden');
    if (slipToggleText) slipToggleText.textContent = 'Xem danh sách';
    if (slipChevron) slipChevron.style.transform = '';
  }
  adjustListHeightForSubTable(countItems > 0, 'kitchenIssueItemsScroll', 'kitchenIssueItemsMobile');
  if (slipCount) slipCount.textContent = String(countItems);
  if (slipList) {
    slipList.innerHTML = selectedList.map((l, idx) => `
      <tr class="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors">
        <td class="py-1.5 px-2.5 text-center font-mono text-gray-400">${idx + 1}</td>
        <td class="py-1.5 px-2.5 font-mono font-semibold text-brand-600 dark:text-brand-400 whitespace-nowrap">${escapeHtml(l.item_code)}</td>
        <td class="py-1.5 px-2.5 font-semibold text-gray-900 dark:text-white max-w-[200px] truncate">${escapeHtml(l.item_name)}</td>
        <td class="py-1.5 px-2 text-center text-gray-500">${escapeHtml(l.unit)}</td>
        <td class="py-1.5 px-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">${formatNumber(l.qty)}</td>
        <td class="py-1.5 px-2">
          <input type="text" value="${escapeHtml(l.batch_hsd || '')}" placeholder="Số lô / HSD"
            oninput="onKitchenLineBatchInput('${l.item_code}', this.value)"
            class="w-full min-w-[110px] px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-[11px] text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500">
        </td>
        <td class="py-1.5 px-2">
          <input type="text" value="${escapeHtml(l.notes || '')}" placeholder="Ghi chú..."
            oninput="onKitchenLineNoteInput('${l.item_code}', this.value)"
            class="w-full min-w-[120px] px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-[11px] text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500">
        </td>
        <td class="py-1.5 px-2.5 text-right font-mono text-gray-500 price-col">${formatVND(l.unit_price)}</td>
        <td class="py-1.5 px-2.5 text-right font-mono font-bold text-gray-900 dark:text-white price-col">${formatVND(l.amount)}</td>
        <td class="py-1.5 px-2 text-center">
          <button type="button" onclick="removeKitchenSelectedLine('${l.item_code}')" class="p-1 rounded-md text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40" title="Bỏ mặt hàng này">
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
          </button>
        </td>
      </tr>
    `).join('');
  }
  if (slipMobileList) {
    slipMobileList.innerHTML = selectedList.map((l, idx) => `
      <div class="rounded-xl border border-emerald-200/70 dark:border-emerald-800/60 bg-white dark:bg-gray-900 p-2.5 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-bold text-gray-900 dark:text-white leading-snug truncate">${idx + 1}. ${escapeHtml(l.item_name)}</div>
            <div class="flex items-center gap-2 mt-0.5 text-[11px]">
              <span class="font-mono text-brand-600 dark:text-brand-400 font-semibold">${escapeHtml(l.item_code)}</span>
              <span class="font-mono font-bold text-emerald-700 dark:text-emerald-400">${formatNumber(l.qty)} ${escapeHtml(l.unit)}</span>
              <span class="font-mono text-gray-500 dark:text-gray-400 price-col">· ${formatVND(l.amount)}</span>
            </div>
          </div>
          <button type="button" onclick="removeKitchenSelectedLine('${l.item_code}')" class="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0" title="Bỏ mặt hàng này">
            <i data-lucide="x" class="w-4 h-4"></i>
          </button>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <input type="text" value="${escapeHtml(l.batch_hsd || '')}" placeholder="Số lô / HSD"
            oninput="onKitchenLineBatchInput('${l.item_code}', this.value)"
            class="w-full px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500">
          <input type="text" value="${escapeHtml(l.notes || '')}" placeholder="Ghi chú..."
            oninput="onKitchenLineNoteInput('${l.item_code}', this.value)"
            class="w-full px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500">
        </div>
      </div>
    `).join('');
  }
  if ((slipList || slipMobileList) && typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons();
  }

  const submitBtn = document.getElementById('btnSubmitKitchenIssue') as HTMLButtonElement | null;
  if (submitBtn) {
    submitBtn.disabled = countItems === 0;
    if (countItems === 0) {
      submitBtn.classList.add('opacity-50', 'cursor-not-allowed');
    } else {
      submitBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    }
  }
}

export function toggleKitchenIssueSlipMobile(): void {
  if (typeof window !== 'undefined' && window.innerWidth >= 1024) return;
  const wrap = document.getElementById('kitchenIssueSelectedSlipMobileWrap');
  const textEl = document.getElementById('kitchenIssueSlipToggleText');
  const chev = document.getElementById('kitchenIssueSlipChevron');
  if (!wrap) return;
  const isNowHidden = wrap.classList.toggle('hidden');
  if (textEl) textEl.textContent = isNowHidden ? 'Xem danh sách' : 'Thu gọn';
  if (chev) chev.style.transform = isNowHidden ? '' : 'rotate(180deg)';
}

export function removeKitchenSelectedLine(itemCode: string): void {
  gKitchenSelectedLines.delete(itemCode);
  const item = gKitchenStockItems.find(i => i.code === itemCode);
  if (item) {
    item.issueQty = 0;
    item.selected = false;
  }
  renderKitchenStockTable();
}

/**
 * Xóa form làm lại từ đầu
 */
export function resetKitchenIssueForm(): void {
  gKitchenSelectedLines.clear();
  gKitchenStockItems.forEach(i => {
    i.issueQty = 0;
    i.issueBatchHsd = '';
    i.issueNote = '';
    i.selected = false;
  });
  const purposeSel = document.getElementById('kitchenIssueMealShift') as HTMLSelectElement | null;
  if (purposeSel) purposeSel.value = 'Ngoài định mức (đã có duyệt)';
  onKitchenIssuePurposeChange();
  const noteInput = document.getElementById('kitchenIssueNotes') as HTMLInputElement | null;
  if (noteInput) noteInput.value = '';
  renderKitchenStockTable();
  if (typeof showToast === 'function') showToast('Đã làm mới form xuất kho', 'info');
}

/**
 * Xác nhận và gửi dữ liệu tạo phiếu xuất kho lên backend, đồng thời tự động xuất file Excel theo mẫu
 */
export async function submitCreateKitchenIssue(): Promise<void> {
  if (!assertPermission('fnb-kitchen-issue', 'create', 'tạo phiếu xuất kho sử dụng')) return;
  const siteCode = getActiveKitchenIssueSite();
  if (!siteCode || siteCode === 'ALL') {
    if (typeof showToast === 'function') {
      showToast('Vui lòng chọn một Điểm bán (Site) cụ thể trước khi tạo phiếu xuất kho!', 'warning');
    }
    return;
  }
  const dateInput = (document.getElementById('kitchenIssueDate') as HTMLInputElement | null)?.value || new Date().toISOString().split('T')[0];
  const rawPurpose = (document.getElementById('kitchenIssueMealShift') as HTMLSelectElement | null)?.value || 'Ngoài định mức (đã có duyệt)';
  const purposeDetail = (document.getElementById('kitchenIssuePurposeDetail') as HTMLInputElement | null)?.value?.trim() || '';

  if ((rawPurpose === 'Điều chuyển sang site khác' || rawPurpose === 'Khác') && !purposeDetail) {
    if (typeof showToast === 'function') {
      showToast(
        rawPurpose === 'Điều chuyển sang site khác'
          ? 'Vui lòng nhập Site nhận điều chuyển!'
          : 'Vui lòng nhập chi tiết lý do xuất khác!',
        'warning'
      );
    }
    return;
  }

  const mealShift = composeIssuePurpose(rawPurpose, purposeDetail);
  const issuerName = (document.getElementById('kitchenIssueIssuer') as HTMLInputElement | null)?.value?.trim() || 'Bếp trưởng';
  const receiverName = (document.getElementById('kitchenIssueReceiver') as HTMLInputElement | null)?.value?.trim() || 'Ca trưởng bếp';
  const notes = (document.getElementById('kitchenIssueNotes') as HTMLInputElement | null)?.value?.trim() || '';

  const lines: KitchenIssueLine[] = Array.from(gKitchenSelectedLines.values()).filter(l => l.qty > 0);

  if (!lines.length) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn ít nhất 1 mặt hàng và nhập số lượng xuất', 'warning');
    return;
  }

  for (const line of lines) {
    if (line.qty > line.stock_before) {
      if (typeof showToast === 'function') {
        showToast(`Mặt hàng "${line.item_name}" xuất ${line.qty} vượt quá tồn kho khả dụng (${line.stock_before})!`, 'error');
      }
      return;
    }
  }

  if (typeof showLoading === 'function') showLoading('Đang lưu phiếu xuất kho & trừ tồn kho...');
  try {
    const payload = {
      site_code: siteCode,
      issue_date: dateInput,
      meal_shift: mealShift,
      issuer_name: issuerName,
      receiver_name: receiverName,
      notes,
      lines
    };

    const res = await fetch('/api/fnb/kitchen-issues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || 'Thao tác xuất kho thất bại');
    }

    if (typeof showToast === 'function') {
      showToast(`Xuất kho thành công! Mã phiếu: ${json.data.issue_code}`, 'success');
    }

    await loadKitchenStockForIssue(siteCode);
    loadKitchenIssueHistory(siteCode);
    const winSync = typeof window !== 'undefined' ? (window as any) : {};
    if (typeof winSync.loadStockFEFO === 'function') winSync.loadStockFEFO();
    if (typeof winSync.loadWhInventory === 'function') winSync.loadWhInventory();

    const completedIssue: any = {
      id: json.data.issue_id,
      issue_code: json.data.issue_code,
      site_code: siteCode,
      issue_date: dateInput,
      meal_shift: mealShift,
      issuer_name: issuerName,
      receiver_name: receiverName,
      total_items: json.data.total_items,
      total_qty: json.data.total_qty,
      total_amount: json.data.total_amount,
      notes,
      lines
    };

    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (typeof w.openKitchenIssueDetailModal === 'function') {
      w.openKitchenIssueDetailModal(completedIssue);
    }

    // Tự động xuất file Excel theo mẫu ngay khi tạo phiếu
    await exportKitchenIssueExcel(completedIssue);

    gKitchenSelectedLines.clear();
    const detailInput = document.getElementById('kitchenIssuePurposeDetail') as HTMLInputElement | null;
    if (detailInput) detailInput.value = '';
    const noteEl = document.getElementById('kitchenIssueNotes') as HTMLInputElement | null;
    if (noteEl) noteEl.value = '';
    renderKitchenStockTable();

  } catch (err: any) {
    console.error('submitCreateKitchenIssue error:', err);
    if (typeof showToast === 'function') showToast('Lỗi xuất kho: ' + err.message, 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}
