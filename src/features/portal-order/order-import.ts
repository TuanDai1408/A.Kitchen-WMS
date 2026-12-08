import type { PortalOrderItem } from './types';
import { getAppItems, renderOrderTable, calcBudget } from './order-table';
import { loadQuota } from './order-actions';
import { fmtVND, fmtNum, safeEscapeHtml } from './helpers';

declare const XLSX: any;
declare const lucide: any;
declare function showToast(msg: string, type?: string): void;
declare function openGeneralModal(title: string, html: string): void;
declare function closeGeneralModal(): void;

interface MatchedImportRow {
  item: PortalOrderItem;
  qty: number;
  prevQty: number;
  rowCount: number;
}

interface UnmatchedImportRow {
  rowNum: number;
  rawCode: string;
  rawName: string;
  qty: number;
}

interface PendingOrderImportState {
  fileName: string;
  matched: MatchedImportRow[];
  unmatched: UnmatchedImportRow[];
}

let gPendingOrderImport: PendingOrderImportState | null = null;

function normalizeHeaderText(val: any): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
}

function parseImportQty(val: any): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const raw = String(val ?? '').trim();
  if (!raw) return 0;
  // Remove spaces and currency/unit noise if any
  let cleaned = raw.replace(/\s+/g, '');
  // If both comma and dot exist, assume comma is thousand separator (e.g. 1,200.5)
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      // European style: 1.200,5
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    // Single comma: if 3 digits after comma and looks like thousand sep (e.g. 1,000), treat as thousand; otherwise decimal
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = parts[0] + '.' + parts[1];
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function detectImportColumns(matrix: any[][]): {
  headerRowIdx: number;
  codeCol: number;
  qtyCol: number;
  nameCol: number;
} | null {
  const maxScan = Math.min(matrix.length, 12);

  const isCodeHeader = (h: string): boolean =>
    h === 'ma hang' ||
    h === 'ma vat tu' ||
    h === 'ma sp' ||
    h === 'ma san pham' ||
    h === 'ma nvl' ||
    h === 'ma' ||
    h === 'sku' ||
    h === 'code' ||
    h === 'material' ||
    h === 'article' ||
    h.includes('ma hang') ||
    h.includes('ma vat tu') ||
    h.includes('ma sp') ||
    h.includes('material code') ||
    h.includes('item code');

  const isQtyHeader = (h: string): boolean =>
    h === 'sl dat' ||
    h === 'so luong dat' ||
    h === 'so luong' ||
    h === 'sl' ||
    h === 'qty' ||
    h === 'quantity' ||
    h === 'order qty' ||
    h.includes('sl dat') ||
    h.includes('so luong dat') ||
    h.includes('so luong') ||
    h.includes('order qty');

  const isNameHeader = (h: string): boolean =>
    h.includes('ten san pham') ||
    h.includes('ten hang') ||
    h.includes('ten vat tu') ||
    h.includes('ten sp') ||
    h === 'ten' ||
    h === 'name';

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    let codeCol = -1;
    let qtyCol = -1;
    let nameCol = -1;

    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeaderText(row[c]);
      if (!h) continue;
      if (codeCol === -1 && isCodeHeader(h)) {
        codeCol = c;
      } else if (qtyCol === -1 && isQtyHeader(h)) {
        qtyCol = c;
      } else if (nameCol === -1 && isNameHeader(h)) {
        nameCol = c;
      }
    }

    if (codeCol !== -1 && qtyCol !== -1) {
      return { headerRowIdx: r, codeCol, qtyCol, nameCol };
    }
  }

  // Fallback for headerless 2-column files (Col A = Mã hàng, Col B = SL đặt)
  if (matrix.length > 0 && Array.isArray(matrix[0]) && matrix[0].length >= 2) {
    let numericCount = 0;
    const sampleLimit = Math.min(matrix.length, 5);
    for (let r = 0; r < sampleLimit; r++) {
      if (parseImportQty(matrix[r]?.[1]) > 0) numericCount++;
    }
    if (numericCount > 0) {
      return { headerRowIdx: -1, codeCol: 0, qtyCol: 1, nameCol: -1 };
    }
  }

  return null;
}

/**
 * Tải file Excel mẫu chứa danh mục vật tư của Site hiện tại để điền nhanh SL đặt
 */
export async function downloadOrderImportTemplate(): Promise<void> {
  if (typeof XLSX === 'undefined') {
    showToast('Thư viện đọc/xuất Excel (XLSX) chưa sẵn sàng. Vui lòng tải lại trang.', 'error');
    return;
  }

  let items = getAppItems();
  if (!items.length) {
    await loadQuota();
    items = getAppItems();
  }
  if (!items.length) {
    showToast('Chưa có danh mục vật tư của Site hiện tại. Vui lòng bấm "Tải định mức" trước.', 'warning');
    return;
  }

  const fLoai = (document.getElementById('fLoai') as HTMLSelectElement | null)?.value || '';
  const exportItems = fLoai ? items.filter(it => it.tenLoai === fLoai) : items;

  const rows: any[][] = [
    ['Mã hàng', 'Tên sản phẩm', 'Loại', 'ĐVT', 'Đơn giá', 'Đã đặt lũy kế', 'SL đặt']
  ];

  exportItems.forEach(it => {
    rows.push([
      it.maHang,
      it.tenSP || '',
      it.tenLoai || '',
      it.dvt || '',
      Number(it.donGia || 0),
      Number(it.daDat || 0),
      it.soLuongDat && it.soLuongDat > 0 ? it.soLuongDat : ''
    ]);
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 42 },
    { wch: 20 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Dat_Hang_Vat_Tu');

  const siteCode = (
    (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value ||
    localStorage.getItem('orbit_user_site') ||
    'SITE'
  ).replace(/[^a-zA-Z0-9_-]/g, '');
  const monthVal = ((document.getElementById('orderMonth') as HTMLInputElement | null)?.value || '').replace(/[^0-9-]/g, '') || 'template';
  const fileName = `Mau_Dat_Hang_${siteCode}_${monthVal}.xlsx`;

  XLSX.writeFile(wb, fileName);
  showToast(`Đã tải file mẫu (${exportItems.length} mã hàng). Điền cột "SL đặt" rồi bấm Import File!`, 'success');
}

export async function triggerOrderFileImport(): Promise<void> {
  if (!getAppItems().length) {
    await loadQuota();
  }
  const input = document.getElementById('orderImportFileInput') as HTMLInputElement | null;
  if (!input) return;
  input.value = '';
  input.click();
}

export async function handleOrderFileImport(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;

  try {
    if (typeof XLSX === 'undefined') {
      showToast('Thư viện đọc Excel (XLSX) chưa sẵn sàng. Vui lòng tải lại trang.', 'error');
      return;
    }

    let items = getAppItems();
    if (!items.length) {
      await loadQuota();
      items = getAppItems();
    }
    if (!items.length) {
      showToast('Chưa có danh mục định mức vật tư để đối chiếu. Vui lòng bấm "Tải định mức" trước.', 'warning');
      return;
    }

    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      showToast('File không có dữ liệu sheet hợp lệ.', 'error');
      return;
    }

    const ws = wb.Sheets[firstSheetName];
    const matrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!matrix.length) {
      showToast('File rỗng, không có dòng dữ liệu nào.', 'warning');
      return;
    }

    const cols = detectImportColumns(matrix);
    if (!cols) {
      showToast('Không nhận diện được cột "Mã hàng" và "SL đặt" trong file. Hãy tải File mẫu để xem đúng định dạng.', 'error');
      return;
    }

    // Build lookup maps (exact uppercase + stripped leading zeros fallback)
    const exactMap = new Map<string, PortalOrderItem>();
    const noZeroMap = new Map<string, PortalOrderItem>();
    items.forEach(it => {
      const key = String(it.maHang || '').trim().toUpperCase();
      if (!key) return;
      exactMap.set(key, it);
      const stripped = key.replace(/^0+/, '');
      if (stripped && !noZeroMap.has(stripped)) {
        noZeroMap.set(stripped, it);
      }
    });

    const matchedMap = new Map<string, MatchedImportRow>();
    const unmatched: UnmatchedImportRow[] = [];

    for (let r = cols.headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;

      const rawCode = String(row[cols.codeCol] ?? '').trim();
      const qty = parseImportQty(row[cols.qtyCol]);
      const rawName = cols.nameCol !== -1 ? String(row[cols.nameCol] ?? '').trim() : '';

      if (!rawCode || qty <= 0) continue;

      const key = rawCode.toUpperCase();
      const found = exactMap.get(key) || noZeroMap.get(key.replace(/^0+/, ''));

      if (found) {
        const existing = matchedMap.get(found.maHang);
        if (existing) {
          existing.qty = Math.round((existing.qty + qty) * 1000) / 1000;
          existing.rowCount += 1;
        } else {
          matchedMap.set(found.maHang, {
            item: found,
            qty: Math.round(qty * 1000) / 1000,
            prevQty: Number(found.soLuongDat || 0),
            rowCount: 1
          });
        }
      } else {
        unmatched.push({
          rowNum: r + 1,
          rawCode,
          rawName,
          qty
        });
      }
    }

    const matched = Array.from(matchedMap.values());

    if (!matched.length && !unmatched.length) {
      showToast('Không tìm thấy dòng nào có Mã hàng và SL đặt > 0 trong file.', 'warning');
      return;
    }

    gPendingOrderImport = {
      fileName: file.name,
      matched,
      unmatched
    };

    renderOrderImportPreviewModal();
  } catch (err: any) {
    console.error('handleOrderFileImport error:', err);
    showToast('Lỗi đọc file import: ' + (err?.message || err), 'error');
  } finally {
    input.value = '';
  }
}

function renderOrderImportPreviewModal(): void {
  if (!gPendingOrderImport) return;
  const { fileName, matched, unmatched } = gPendingOrderImport;

  const totalQty = matched.reduce((s, m) => s + m.qty, 0);
  const totalAmount = matched.reduce((s, m) => s + m.qty * (m.item.donGia || 0), 0);
  const hasExistingCart = getAppItems().some(it => (it.soLuongDat || 0) > 0);

  const matchedRowsHtml = matched.length
    ? matched.map((m, idx) => `
        <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
          <td class="py-2 px-2.5 text-center text-gray-400 font-mono">${idx + 1}</td>
          <td class="py-2 px-2.5 font-mono font-semibold text-gray-900 dark:text-white whitespace-nowrap">${safeEscapeHtml(m.item.maHang)}</td>
          <td class="py-2 px-2.5 text-gray-800 dark:text-gray-200">
            <div class="font-medium">${safeEscapeHtml(m.item.tenSP)}</div>
            ${m.rowCount > 1 ? `<span class="text-[10px] text-amber-600 dark:text-amber-400">Gộp từ ${m.rowCount} dòng trùng mã trong file</span>` : ''}
          </td>
          <td class="py-2 px-2 text-center text-gray-500">${safeEscapeHtml(m.item.dvt || '')}</td>
          <td class="py-2 px-2.5 text-right font-mono font-bold text-brand-600 dark:text-brand-400">${fmtNum(m.qty)}</td>
          <td class="py-2 px-2.5 text-right font-mono text-gray-600 dark:text-gray-300 price-col">${fmtVND(m.item.donGia)}</td>
          <td class="py-2 px-2.5 text-right font-mono font-semibold text-gray-900 dark:text-white price-col">${fmtVND(m.qty * (m.item.donGia || 0))}</td>
        </tr>
      `).join('')
    : `<tr><td colspan="7" class="p-6 text-center text-xs text-rose-500">Không có mã hàng nào khớp với danh mục vật tư của Site hiện tại.</td></tr>`;

  const unmatchedHtml = unmatched.length
    ? `
      <div class="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
        <div class="flex items-center justify-between gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
          <span>⚠️ ${unmatched.length} mã hàng trong file không có trong danh mục Site (sẽ bỏ qua):</span>
        </div>
        <div class="max-h-28 overflow-y-auto custom-scrollbar text-xs space-y-1">
          ${unmatched.map(u => `
            <div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white/80 dark:bg-gray-900/60">
              <span class="font-mono font-semibold text-amber-900 dark:text-amber-200">Dòng ${u.rowNum}: ${safeEscapeHtml(u.rawCode)}${u.rawName ? ` — ${safeEscapeHtml(u.rawName)}` : ''}</span>
              <span class="font-mono text-gray-500 shrink-0">SL: ${fmtNum(u.qty)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `
    : '';

  const modeSelectorHtml = hasExistingCart
    ? `
      <div class="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-200/80 dark:border-gray-700/60 text-xs">
        <span class="font-semibold text-gray-700 dark:text-gray-300">Cách áp dụng:</span>
        <label class="inline-flex items-center gap-1.5 cursor-pointer text-gray-700 dark:text-gray-200">
          <input type="radio" name="orderImportMode" value="replace" checked class="text-brand-600">
          <span>Ghi đè SL đang nhập</span>
        </label>
        <label class="inline-flex items-center gap-1.5 cursor-pointer text-gray-700 dark:text-gray-200">
          <input type="radio" name="orderImportMode" value="add" class="text-brand-600">
          <span>Cộng dồn vào SL đang nhập</span>
        </label>
      </div>
    `
    : '';

  const html = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
        <span>File: <b class="text-gray-800 dark:text-gray-200">${safeEscapeHtml(fileName)}</b></span>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div class="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
          <div class="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Khớp danh mục</div>
          <div class="text-lg font-bold font-mono text-emerald-800 dark:text-emerald-200 mt-0.5">${matched.length} mã</div>
        </div>
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/40 p-3">
          <div class="text-[11px] font-semibold text-gray-500">Tổng SL đặt</div>
          <div class="text-lg font-bold font-mono text-gray-900 dark:text-white mt-0.5">${fmtNum(totalQty)}</div>
        </div>
        <div class="rounded-xl border border-brand-200 dark:border-brand-800/60 bg-brand-50/60 dark:bg-brand-950/30 p-3 price-col">
          <div class="text-[11px] font-semibold text-brand-700 dark:text-brand-300">Giá trị dự kiến</div>
          <div class="text-base font-bold font-mono text-brand-700 dark:text-brand-300 mt-0.5 truncate" title="${fmtVND(totalAmount)}">${fmtVND(totalAmount)}</div>
        </div>
        <div class="rounded-xl border ${unmatched.length ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30' : 'border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/40'} p-3">
          <div class="text-[11px] font-semibold ${unmatched.length ? 'text-amber-700 dark:text-amber-300' : 'text-gray-500'}">Không khớp</div>
          <div class="text-lg font-bold font-mono ${unmatched.length ? 'text-amber-800 dark:text-amber-200' : 'text-gray-700 dark:text-gray-300'} mt-0.5">${unmatched.length} mã</div>
        </div>
      </div>

      ${modeSelectorHtml}
      ${unmatchedHtml}

      <div class="max-h-64 overflow-y-auto overflow-x-auto custom-scrollbar rounded-xl border border-gray-200 dark:border-gray-800">
        <table class="w-full text-xs text-left">
          <thead class="bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-bold uppercase text-[10px] sticky top-0 z-10 border-b border-gray-200 dark:border-gray-700">
            <tr>
              <th class="py-2 px-2.5 text-center w-9">#</th>
              <th class="py-2 px-2.5">Mã hàng</th>
              <th class="py-2 px-2.5">Tên sản phẩm</th>
              <th class="py-2 px-2 text-center">ĐVT</th>
              <th class="py-2 px-2.5 text-right">SL import</th>
              <th class="py-2 px-2.5 text-right price-col">Đơn giá</th>
              <th class="py-2 px-2.5 text-right price-col">Thành tiền</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            ${matchedRowsHtml}
          </tbody>
        </table>
      </div>

      <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100 dark:border-gray-800">
        <button type="button" onclick="closeGeneralModal()" class="btn btn-secondary text-xs">Hủy bỏ</button>
        ${matched.length > 0 ? `
          <button type="button" onclick="applyOrderImportPreview()" class="btn btn-primary text-xs">
            <i data-lucide="check" class="w-4 h-4"></i>
            <span>Áp dụng vào đơn hàng (${matched.length} mã)</span>
          </button>
        ` : ''}
      </div>
    </div>
  `;

  openGeneralModal('Xác nhận Import File Đặt Hàng', html);
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons();
  }
}

export function applyOrderImportPreview(): void {
  if (!gPendingOrderImport || !gPendingOrderImport.matched.length) {
    closeGeneralModal();
    return;
  }

  const modeEl = document.querySelector('input[name="orderImportMode"]:checked') as HTMLInputElement | null;
  const mode = modeEl?.value === 'add' ? 'add' : 'replace';

  const items = getAppItems();
  if (mode === 'replace') {
    items.forEach(it => {
      it.soLuongDat = 0;
    });
  }

  let appliedCount = 0;
  let totalQty = 0;
  gPendingOrderImport.matched.forEach(m => {
    const cur = mode === 'add' ? Number(m.item.soLuongDat || 0) : 0;
    m.item.soLuongDat = Math.round((cur + m.qty) * 1000) / 1000;
    appliedCount += 1;
    totalQty += m.qty;
  });

  // Reset search/category filters & check "Chỉ hiện dòng đang nhập" so user immediately sees all imported lines
  const searchEl = document.getElementById('orderSearch') as HTMLInputElement | null;
  const fLoaiEl = document.getElementById('fLoai') as HTMLSelectElement | null;
  const fChiNhapEl = document.getElementById('fChiNhap') as HTMLInputElement | null;
  if (searchEl) searchEl.value = '';
  if (fLoaiEl) fLoaiEl.value = '';
  if (fChiNhapEl) fChiNhapEl.checked = true;

  renderOrderTable();
  calcBudget();
  closeGeneralModal();

  const unmatchedCount = gPendingOrderImport.unmatched.length;
  gPendingOrderImport = null;

  showToast(
    unmatchedCount > 0
      ? `Đã import ${appliedCount} mã hàng (Tổng SL: ${fmtNum(totalQty)}). Bỏ qua ${unmatchedCount} mã không khớp.`
      : `Đã import thành công ${appliedCount} mã hàng (Tổng SL: ${fmtNum(totalQty)})!`,
    'success'
  );
}
