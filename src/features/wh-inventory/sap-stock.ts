import type { WhSapStockItem, WhSapStockMeta, WhSapStockFilterStatus } from './types';
import { formatNumber, formatVND, escapeHtml, paginateList } from '@/ts/utils/formatters';
import { registerPaginatedTableSort, applyPaginatedSort } from '@/features/app-shell/table-sort';
import { getSiteFullLabel } from '@/features/kitchen-issue/helpers';

declare const App: { currentBranch?: string; [key: string]: any };
declare const lucide: any;
declare const ExcelJS: any;
declare const XLSX: any;
declare function showToast(msg: string, type?: string): void;

export let gWhSapStockData: WhSapStockItem[] = [];
export let gWhSapFilteredData: WhSapStockItem[] = [];
export let gWhSapMeta: WhSapStockMeta | null = null;

let whSapCurrentPage = 1;
let whSapPageSize = 25;

const WH_SAP_PAGINATION_IDS = {
  startId: 'whSapPageStart',
  endId: 'whSapPageEnd',
  totalId: 'whSapTotalCount',
  badgeId: 'whSapCurrentPageBadge',
  prevId: 'whSapPrevBtn',
  nextId: 'whSapNextBtn'
};

function getActiveSapSite(): string {
  const globalSel = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value;
  const globalSaved = localStorage.getItem('orbit_user_site');
  const appBranch = (typeof App !== 'undefined' && App.currentBranch) ? App.currentBranch.toUpperCase() : null;
  const invSiteSel = (document.getElementById('whInvSiteSelect') as HTMLSelectElement | null)?.value;
  const raw = (globalSel || globalSaved || appBranch || invSiteSel || 'ALL').trim();
  if (!raw || raw.toUpperCase() === 'ALL' || raw.toLowerCase().includes('tất cả')) return 'ALL';
  return raw.split('-')[0].trim().toUpperCase() || 'ALL';
}

function formatDateVi(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const clean = String(isoDate).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatSyncTimeVi(ts?: string | null): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  } catch {
    return '';
  }
}

export function changeWhSapPage(delta: number): void {
  whSapCurrentPage += delta;
  renderWhSapStockPage();
}

export function changeWhSapPageSize(size: string | number): void {
  whSapPageSize = Math.max(1, parseInt(String(size), 10) || 25);
  whSapCurrentPage = 1;
  renderWhSapStockPage();
}

export function onWhSapDateChange(dateVal: string): void {
  loadWhSapStock(dateVal);
}

export function resetWhSapFilters(): void {
  const searchEl = document.getElementById('whSapSearchInput') as HTMLInputElement | null;
  const slinhEl = document.getElementById('whSapSlinhSelect') as HTMLSelectElement | null;
  const statusEl = document.getElementById('whSapStatusSelect') as HTMLSelectElement | null;
  if (searchEl) searchEl.value = '';
  if (slinhEl) slinhEl.value = '';
  if (statusEl) statusEl.value = 'ALL';
  filterWhSapStockTable();
}

export async function loadWhSapStock(dateOverride?: string): Promise<void> {
  const site = getActiveSapSite();
  const dateSelect = document.getElementById('whSapDateSelect') as HTMLSelectElement | null;
  const selectedDate = dateOverride !== undefined ? dateOverride : (dateSelect?.value || '');

  const tbody = document.getElementById('whSapTableBody');
  const mob = document.getElementById('whSapMobileCards');
  if (tbody) {
    tbody.innerHTML = '<tr><td colspan="10" class="p-8 text-center text-gray-400 dark:text-gray-500">Đang tải dữ liệu tồn kho hệ thống SAP / MISA (trong 30 ngày gần nhất)...</td></tr>';
  }
  if (mob) {
    mob.innerHTML = '<div class="p-8 text-center text-gray-400 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">Đang tải dữ liệu tồn kho hệ thống...</div>';
  }

  try {
    const params = new URLSearchParams({ site, 'no-cache': '1' });
    if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      params.set('date', selectedDate);
    }

    const res = await fetch(`/api/wh/sap-stock?${params.toString()}`);
    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || 'Không tải được dữ liệu tồn kho hệ thống');
    }

    gWhSapStockData = json.data || [];
    gWhSapMeta = json.meta || null;

    if (typeof window !== 'undefined') {
      (window as any).gWhSapStockData = gWhSapStockData;
      (window as any).gWhSapMeta = gWhSapMeta;
    }

    // 1. Populate date dropdown (chỉ các thời điểm trong 1 tháng gần nhất)
    if (dateSelect && gWhSapMeta) {
      const dates = gWhSapMeta.available_dates || [];
      if (dates.length > 0) {
        dateSelect.innerHTML = dates.map((d, idx) => {
          const dateStr = String(d.stock_date).slice(0, 10);
          const labelVi = formatDateVi(dateStr);
          const tag = idx === 0 ? ' (Mới nhất)' : '';
          return `<option value="${escapeHtml(dateStr)}">${escapeHtml(labelVi)}${tag} — ${formatNumber(d.in_stock_rows || 0, 0)}/${formatNumber(d.total_rows || 0, 0)} mã</option>`;
        }).join('');
        if (gWhSapMeta.active_date) {
          dateSelect.value = gWhSapMeta.active_date;
        }
      } else {
        dateSelect.innerHTML = '<option value="">Chưa có dữ liệu</option>';
      }
    }

    // Update badge trên tab con
    const tabBadge = document.getElementById('whInvBadgeSapDate');
    if (tabBadge) {
      if (gWhSapMeta?.active_date) {
        const parts = gWhSapMeta.active_date.split('-');
        tabBadge.textContent = parts.length === 3 ? `${parts[2]}/${parts[1]}` : gWhSapMeta.active_date;
        tabBadge.classList.remove('hidden');
      } else {
        tabBadge.classList.add('hidden');
      }
    }

    // 2. Populate Storage Location (slinh) dropdown
    const slinhSelect = document.getElementById('whSapSlinhSelect') as HTMLSelectElement | null;
    if (slinhSelect) {
      const prevSlinh = slinhSelect.value;
      const slinhMap = new Map<string, string>();
      gWhSapStockData.forEach((r) => {
        const code = String(r.slinh || '').trim();
        if (code && !slinhMap.has(code)) {
          slinhMap.set(code, String(r.slinh_desc || '').trim());
        }
      });
      const sortedSlinh = Array.from(slinhMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      slinhSelect.innerHTML = '<option value="">Tất cả kho lưu trữ</option>' +
        sortedSlinh.map(([code, desc]) =>
          `<option value="${escapeHtml(code)}">${escapeHtml(desc ? `${code} - ${desc}` : code)}</option>`
        ).join('');
      if (prevSlinh && slinhMap.has(prevSlinh)) {
        slinhSelect.value = prevSlinh;
      }
    }

    // Update sync hint
    const syncHintEl = document.getElementById('whSapSyncHint');
    if (syncHintEl && gWhSapMeta) {
      const activeInfo = (gWhSapMeta.available_dates || []).find(
        (d) => String(d.stock_date).slice(0, 10) === gWhSapMeta?.active_date
      );
      const syncTime = formatSyncTimeVi(activeInfo?.last_synced_at);
      const countDays = (gWhSapMeta.available_dates || []).length;
      syncHintEl.textContent = syncTime
        ? `Đồng bộ SAP / MISA lúc ${syncTime} • Phạm vi tối ưu: ${countDays} ngày gần nhất (≤ 30 ngày)`
        : `Phạm vi tối ưu: ${countDays} ngày gần nhất (≤ 30 ngày)`;
    }

    filterWhSapStockTable();
  } catch (e: any) {
    console.error('loadWhSapStock error:', e);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-rose-500">Lỗi tải dữ liệu tồn kho hệ thống: ${escapeHtml(e.message || 'Không xác định')}</td></tr>`;
    }
    if (mob) {
      mob.innerHTML = `<div class="p-6 text-center text-rose-500 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">Lỗi tải dữ liệu: ${escapeHtml(e.message || 'Không xác định')}</div>`;
    }
  }
}

export function filterWhSapStockTable(): void {
  const search = ((document.getElementById('whSapSearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  const slinh = (document.getElementById('whSapSlinhSelect') as HTMLSelectElement | null)?.value || '';
  const status = ((document.getElementById('whSapStatusSelect') as HTMLSelectElement | null)?.value || 'ALL') as WhSapStockFilterStatus;

  let list = [...gWhSapStockData];

  if (search) {
    list = list.filter((r) =>
      String(r.article || '').toLowerCase().includes(search) ||
      String(r.article_desc || '').toLowerCase().includes(search) ||
      String(r.site || '').toLowerCase().includes(search) ||
      String(r.site_name || '').toLowerCase().includes(search) ||
      String(r.slinh || '').toLowerCase().includes(search) ||
      String(r.material_group || '').toLowerCase().includes(search) ||
      String(r.merch_category_desc || '').toLowerCase().includes(search)
    );
  }

  if (slinh) {
    list = list.filter((r) => String(r.slinh || '').trim() === slinh);
  }

  if (status === 'IN_STOCK') {
    list = list.filter((r) => Number(r.qty_unrestricted || 0) > 0);
  } else if (status === 'ZERO') {
    list = list.filter((r) => Math.abs(Number(r.qty_unrestricted || 0)) < 0.0001);
  } else if (status === 'NEGATIVE') {
    list = list.filter((r) => Number(r.qty_unrestricted || 0) < 0);
  }

  gWhSapFilteredData = list;
  if (typeof window !== 'undefined') {
    (window as any).gWhSapFilteredData = list;
  }

  // Tính toán 4 KPI cards
  let inStockCount = 0;
  let totalQty = 0;
  let totalValue = 0;
  for (const r of list) {
    const qty = Number(r.qty_unrestricted || 0);
    const val = Number(r.value_unrestricted || 0);
    if (qty > 0) inStockCount++;
    totalQty += qty;
    totalValue += val;
  }

  const kpiSkus = document.getElementById('whSapKpiTotalSkus');
  if (kpiSkus) kpiSkus.textContent = formatNumber(list.length, 0);

  const kpiInStockSub = document.getElementById('whSapKpiInStockSub');
  if (kpiInStockSub) kpiInStockSub.textContent = `${formatNumber(inStockCount, 0)} mã còn tồn (> 0)`;

  const kpiQty = document.getElementById('whSapKpiTotalQty');
  if (kpiQty) kpiQty.textContent = formatNumber(totalQty, 1);

  const kpiVal = document.getElementById('whSapKpiTotalValue');
  if (kpiVal) kpiVal.textContent = formatVND(totalValue);

  const kpiDate = document.getElementById('whSapKpiActiveDate');
  if (kpiDate) kpiDate.textContent = formatDateVi(gWhSapMeta?.active_date);

  const kpiDateSub = document.getElementById('whSapKpiDateSub');
  if (kpiDateSub) {
    const daysCount = gWhSapMeta?.available_dates?.length || 0;
    const isLatest = gWhSapMeta?.active_date && gWhSapMeta?.active_date === gWhSapMeta?.latest_date;
    kpiDateSub.textContent = isLatest
      ? `Dữ liệu mới nhất • ${daysCount} ngày gần đây`
      : `Lịch sử trong ${daysCount} ngày gần đây`;
  }

  const rowCountEl = document.getElementById('whSapRowCount');
  if (rowCountEl) rowCountEl.textContent = formatNumber(list.length, 0);

  whSapCurrentPage = 1;
  renderWhSapStockPage();
}

function renderWhSapStockPage(): void {
  const list = gWhSapFilteredData;
  const tbody = document.getElementById('whSapTableBody');
  const mob = document.getElementById('whSapMobileCards');

  if (!list.length) {
    paginateList([], 1, whSapPageSize, WH_SAP_PAGINATION_IDS);
    const msg = 'Không có dữ liệu tồn kho hệ thống khớp bộ lọc tại thời điểm đã chọn.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-gray-400 dark:text-gray-500">${msg}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-8 text-center text-gray-400 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">${msg}</div>`;
    return;
  }

  const sortedList = applyPaginatedSort('whSapTableBody', list);
  const { pagedItems, page, startIdx } = paginateList(sortedList, whSapCurrentPage, whSapPageSize, WH_SAP_PAGINATION_IDS);
  whSapCurrentPage = page;

  if (tbody) {
    tbody.innerHTML = pagedItems.map((r, i) => {
      const idx = startIdx + i + 1;
      const qty = Number(r.qty_unrestricted || 0);
      const val = Number(r.value_unrestricted || 0);
      const avgPrice = Math.abs(qty) > 0.0001 ? val / qty : 0;
      const qtyCls = qty < 0
        ? 'text-rose-600 dark:text-rose-400 font-bold'
        : (qty > 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-gray-400 dark:text-gray-500');
      const catLabel = r.merch_category_desc || r.description_2 || r.material_group || '—';

      return `
        <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors">
          <td class="text-center text-gray-400 num text-xs">${idx}</td>
          <td class="font-mono text-xs text-center text-gray-600 dark:text-gray-300">${escapeHtml(formatDateVi(r.stock_date))}</td>
          <td>
            <div class="font-mono font-bold text-xs text-gray-900 dark:text-white">${escapeHtml(r.site)}</div>
            <div class="text-[10px] text-gray-400 truncate max-w-[140px]" title="${escapeHtml(r.site_name || '')}">${escapeHtml(r.site_name || '')}</div>
          </td>
          <td>
            <span class="badge badge-neutral font-mono text-[11px]" title="${escapeHtml(r.slinh_desc || '')}">${escapeHtml(r.slinh || '—')}</span>
            ${r.slinh_desc ? `<div class="text-[10px] text-gray-400 truncate max-w-[120px] mt-0.5">${escapeHtml(r.slinh_desc)}</div>` : ''}
          </td>
          <td class="col-code"><span class="code text-brand-600 dark:text-brand-400 font-semibold">${escapeHtml(r.article)}</span></td>
          <td>
            <div class="font-medium text-gray-900 dark:text-white text-xs">${escapeHtml(r.article_desc || r.article)}</div>
            <div class="text-[10px] text-gray-400 truncate max-w-[200px]" title="${escapeHtml(catLabel)}">Nhóm: ${escapeHtml(catLabel)}</div>
          </td>
          <td class="text-center text-gray-600 dark:text-gray-300 text-xs font-medium">${escapeHtml(r.base_uom || '')}</td>
          <td class="col-num text-right num font-mono text-xs ${qtyCls}">${formatNumber(qty, 2)}</td>
          <td class="col-num text-right num font-mono text-xs text-gray-600 dark:text-gray-300 price-col">${avgPrice > 0 ? formatVND(avgPrice) : '—'}</td>
          <td class="col-num text-right num font-mono text-xs font-semibold text-gray-900 dark:text-white price-col">${formatVND(val)}</td>
        </tr>
      `;
    }).join('');
  }

  if (mob) {
    mob.innerHTML = pagedItems.map((r) => {
      const qty = Number(r.qty_unrestricted || 0);
      const val = Number(r.value_unrestricted || 0);
      const qtyCls = qty < 0 ? 'text-rose-600' : (qty > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400');

      return `
        <div class="data-card p-4 space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="code font-semibold text-brand-600 dark:text-brand-400 text-xs">${escapeHtml(r.article)}</span>
                <span class="badge badge-neutral text-[10px] font-mono">${escapeHtml(r.site)}</span>
                ${r.slinh ? `<span class="badge badge-neutral text-[10px] font-mono">${escapeHtml(r.slinh)}</span>` : ''}
              </div>
              <div class="font-semibold text-sm text-gray-900 dark:text-white mt-1">${escapeHtml(r.article_desc || r.article)}</div>
            </div>
            <span class="text-[11px] font-mono text-gray-400 shrink-0">${escapeHtml(formatDateVi(r.stock_date))}</span>
          </div>
          <div class="grid grid-cols-3 gap-2 pt-2 border-t border-gray-100 dark:border-gray-800 text-xs">
            <div>
              <span class="text-[10px] text-gray-400 block">ĐVT</span>
              <span class="font-medium text-gray-700 dark:text-gray-300">${escapeHtml(r.base_uom || '—')}</span>
            </div>
            <div class="text-right">
              <span class="text-[10px] text-gray-400 block">Tồn hệ thống</span>
              <span class="num font-mono ${qtyCls}">${formatNumber(qty, 2)}</span>
            </div>
            <div class="text-right">
              <span class="text-[10px] text-gray-400 block">Giá trị tồn</span>
              <span class="num font-mono font-semibold text-gray-900 dark:text-white">${formatVND(val)}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons();
  }
}

/**
 * Xuất Excel Tồn kho hệ thống SAP (chuẩn A.Kitchen: Font Aptos, Logo, Navy Header, AutoFilter, Freeze Panes)
 */
export async function exportWhSapStockToExcel(): Promise<void> {
  const list = gWhSapFilteredData.length ? gWhSapFilteredData : gWhSapStockData;
  if (!list || !list.length) {
    if (typeof showToast === 'function') showToast('Không có dữ liệu tồn kho hệ thống để xuất Excel!', 'warning');
    return;
  }

  const siteCode = gWhSapMeta?.site || getActiveSapSite();
  const activeDate = gWhSapMeta?.active_date || (list[0]?.stock_date ? String(list[0].stock_date).slice(0, 10) : new Date().toISOString().slice(0, 10));
  const safeDate = activeDate.replace(/-/g, '');
  const fileName = `A.Kitchen_TonKho_HeThong_${siteCode}_${safeDate}.xlsx`;
  const siteFullLabel = siteCode === 'ALL' ? 'Tất cả điểm bán (Toàn chuỗi)' : getSiteFullLabel(siteCode);

  try {
    if (typeof ExcelJS !== 'undefined') {
      await exportSapWithExcelJS(list, fileName, siteFullLabel, activeDate);
      return;
    }
    if (typeof XLSX !== 'undefined') {
      exportSapWithXlsxFallback(list, fileName, siteFullLabel, activeDate);
      return;
    }
    if (typeof showToast === 'function') showToast('Thư viện xuất Excel chưa sẵn sàng!', 'error');
  } catch (err: any) {
    console.error('exportWhSapStockToExcel error:', err);
    if (typeof showToast === 'function') showToast('Lỗi xuất Excel tồn kho hệ thống: ' + err.message, 'error');
  }
}

async function exportSapWithExcelJS(
  list: WhSapStockItem[],
  fileName: string,
  siteFullLabel: string,
  activeDate: string
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'A.KITCHEN WMS';
  wb.lastModifiedBy = 'A.KITCHEN WMS';
  wb.created = new Date();
  wb.modified = new Date();

  const ws = wb.addWorksheet('TonKho_HeThong', {
    views: [{ showGridLines: false, state: 'frozen', xSplit: 0, ySplit: 10 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });

  // Logo công ty
  let logoBuffer: ArrayBuffer | null = null;
  try {
    const res = await fetch('/assets/brand/logo-horizontal.png');
    if (res.ok) logoBuffer = await res.arrayBuffer();
  } catch {}
  if (logoBuffer) {
    const imageId = wb.addImage({ buffer: logoBuffer, extension: 'png' });
    ws.addImage(imageId, { tl: { col: 0.1, row: 0.2 }, ext: { width: 176, height: 40 } });
  }

  ws.mergeCells('C1:M1');
  ws.getCell('C1').value = 'CÔNG TY CỔ PHẦN SUẤT ĂN CÔNG NGHIỆP A.KITCHEN';
  ws.getCell('C1').font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1F4E79' } };
  ws.getCell('C1').alignment = { vertical: 'middle', horizontal: 'left' };

  ws.mergeCells('C2:M2');
  ws.getCell('C2').value = 'Bộ phận: Quản Trị Kho Vận & Vận Hành WMS';
  ws.getCell('C2').font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF374151' } };
  ws.getCell('C2').alignment = { vertical: 'middle', horizontal: 'left' };

  ws.mergeCells('C3:M3');
  ws.getCell('C3').value = 'Nguồn dữ liệu: Tồn kho hệ thống (SAP MB52 & MISA Daily Snapshot)';
  ws.getCell('C3').font = { name: 'Aptos', size: 9.5, italic: true, color: { argb: 'FF6B7280' } };
  ws.getCell('C3').alignment = { vertical: 'middle', horizontal: 'left' };

  ws.getRow(1).height = 20;
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 18;
  ws.getRow(4).height = 10;

  ws.mergeCells('A5:M5');
  ws.getCell('A5').value = 'BÁO CÁO TỒN KHO HỆ THỐNG (SAP / MISA)';
  ws.getCell('A5').font = { name: 'Aptos', size: 15, bold: true, color: { argb: 'FF1F4E79' } };
  ws.getCell('A5').alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(5).height = 26;

  ws.mergeCells('A6:M6');
  ws.getCell('A6').value = `Ngày chốt tồn kho: ${formatDateVi(activeDate)}   •   Điểm bán: ${siteFullLabel}   •   Tổng số dòng: ${list.length.toLocaleString('vi-VN')}`;
  ws.getCell('A6').font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF4B5563' } };
  ws.getCell('A6').alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(6).height = 18;
  ws.getRow(7).height = 8;

  // Tổng hợp nhanh dòng 8
  let totalQty = 0;
  let totalVal = 0;
  let inStockSkus = 0;
  for (const r of list) {
    const q = Number(r.qty_unrestricted || 0);
    const v = Number(r.value_unrestricted || 0);
    totalQty += q;
    totalVal += v;
    if (q > 0) inStockSkus++;
  }

  ws.mergeCells('A8:D8');
  ws.getCell('A8').value = `Tổng mã hàng: ${list.length.toLocaleString('vi-VN')} (${inStockSkus.toLocaleString('vi-VN')} mã còn tồn > 0)`;
  ws.getCell('A8').font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF1F4E79' } };

  ws.mergeCells('E8:H8');
  ws.getCell('E8').value = `Tổng SL tồn: ${Number(totalQty.toFixed(2)).toLocaleString('vi-VN')}`;
  ws.getCell('E8').font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF047857' } };

  ws.mergeCells('I8:M8');
  ws.getCell('I8').value = `Tổng giá trị tồn hệ thống: ${Math.round(totalVal).toLocaleString('vi-VN')} ₫`;
  ws.getCell('I8').font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF1F4E79' } };
  ws.getCell('I8').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getRow(8).height = 20;
  ws.getRow(9).height = 8;

  // Header bảng (Dòng 10)
  const headerRow = ws.getRow(10);
  headerRow.height = 26;
  headerRow.values = [
    'STT',
    'Ngày Tồn Kho',
    'Mã Site',
    'Tên Điểm Bán',
    'Mã Kho / Nguồn',
    'Tên Kho Lưu Trữ',
    'Mã Hàng',
    'Tên Hàng Hóa / Nguyên Liệu',
    'Nhóm Hàng',
    'ĐVT',
    'SL Tồn Hệ Thống',
    'Đơn Giá BQ (VNĐ)',
    'Giá Trị Tồn (VNĐ)'
  ];

  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
  const headerFont = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  const headerBorder = {
    top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    bottom: { style: 'medium', color: { argb: 'FF1F4E79' } },
    right: { style: 'thin', color: { argb: 'FFD1D5DB' } }
  };
  headerRow.eachCell((cell: any) => {
    cell.fill = headerFill as any;
    cell.font = headerFont;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = headerBorder as any;
  });

  const dataBorder = {
    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
  };

  let curRow = 11;
  list.forEach((r, idx) => {
    const qty = Number(r.qty_unrestricted || 0);
    const val = Number(r.value_unrestricted || 0);
    const avgPrice = Math.abs(qty) > 0.0001 ? val / qty : 0;
    const row = ws.getRow(curRow);
    row.height = 21;
    row.values = [
      idx + 1,
      formatDateVi(r.stock_date),
      r.site || '',
      r.site_name || '',
      r.slinh || '',
      r.slinh_desc || '',
      r.article || '',
      r.article_desc || '',
      r.merch_category_desc || r.description_2 || r.material_group || '',
      r.base_uom || '',
      qty,
      avgPrice,
      val
    ];

    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(6).alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell(10).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(11).alignment = { vertical: 'middle', horizontal: 'right' };
    row.getCell(12).alignment = { vertical: 'middle', horizontal: 'right' };
    row.getCell(13).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(11).numFmt = '#,##0.###';
    row.getCell(12).numFmt = '#,##0';
    row.getCell(13).numFmt = '#,##0';

    for (let c = 1; c <= 13; c++) {
      const cell = row.getCell(c);
      if (c === 11 && qty < 0) {
        cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFDC2626' } };
      } else if (c === 13) {
        cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1F4E79' } };
      } else {
        cell.font = { name: 'Aptos', size: 11 };
      }
      cell.border = dataBorder as any;
    }
    curRow++;
  });

  // Dòng tổng cộng
  const totalRow = ws.getRow(curRow);
  totalRow.height = 24;
  totalRow.values = [
    'TỔNG CỘNG',
    '',
    '',
    `Tổng cộng ${list.length.toLocaleString('vi-VN')} dòng tồn kho hệ thống`,
    '',
    '',
    '',
    '',
    '',
    '',
    totalQty,
    '',
    totalVal
  ];
  ws.mergeCells(`A${curRow}:C${curRow}`);
  ws.mergeCells(`D${curRow}:J${curRow}`);
  totalRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
  totalRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'left' };
  totalRow.getCell(11).alignment = { vertical: 'middle', horizontal: 'right' };
  totalRow.getCell(13).alignment = { vertical: 'middle', horizontal: 'right' };
  totalRow.getCell(11).numFmt = '#,##0.###';
  totalRow.getCell(13).numFmt = '#,##0" ₫"';

  const totalFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
  const totalBorder = {
    top: { style: 'medium', color: { argb: 'FF1F4E79' } },
    bottom: { style: 'double', color: { argb: 'FF1F4E79' } },
    left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    right: { style: 'thin', color: { argb: 'FFD1D5DB' } }
  };
  for (let c = 1; c <= 13; c++) {
    const cell = totalRow.getCell(c);
    cell.fill = totalFill as any;
    cell.border = totalBorder as any;
    cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1F4E79' } };
  }

  ws.autoFilter = {
    from: { row: 10, column: 1 },
    to: { row: curRow - 1, column: 13 }
  };

  ws.columns = [
    { width: 7 },  // A: STT
    { width: 14 }, // B: Ngày
    { width: 10 }, // C: Site
    { width: 28 }, // D: Tên Site
    { width: 13 }, // E: SLoc
    { width: 20 }, // F: Tên SLoc
    { width: 16 }, // G: Mã hàng
    { width: 34 }, // H: Tên hàng
    { width: 18 }, // I: Nhóm hàng
    { width: 9 },  // J: ĐVT
    { width: 14 }, // K: SL tồn
    { width: 16 }, // L: Đơn giá BQ
    { width: 20 }  // M: Giá trị tồn
  ];

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  if (typeof showToast === 'function') {
    showToast(`Đã xuất file Excel tồn kho hệ thống: ${fileName}`, 'success');
  }
}

function exportSapWithXlsxFallback(
  list: WhSapStockItem[],
  fileName: string,
  siteFullLabel: string,
  activeDate: string
): void {
  const wb = XLSX.utils.book_new();
  const rows: any[][] = [
    ['CÔNG TY CỔ PHẦN SUẤT ĂN CÔNG NGHIỆP A.KITCHEN'],
    [`BÁO CÁO TỒN KHO HỆ THỐNG (SAP / MISA) - Ngày: ${formatDateVi(activeDate)} - ${siteFullLabel}`],
    [],
    ['STT', 'Ngày Tồn Kho', 'Mã Site', 'Tên Điểm Bán', 'Mã Kho / Nguồn', 'Tên Kho', 'Mã Hàng', 'Tên Hàng Hóa', 'Nhóm Hàng', 'ĐVT', 'SL Tồn Hệ Thống', 'Đơn Giá BQ', 'Giá Trị Tồn']
  ];
  let sumQty = 0;
  let sumVal = 0;
  list.forEach((r, idx) => {
    const qty = Number(r.qty_unrestricted || 0);
    const val = Number(r.value_unrestricted || 0);
    const avgPrice = Math.abs(qty) > 0.0001 ? val / qty : 0;
    sumQty += qty;
    sumVal += val;
    rows.push([
      idx + 1,
      formatDateVi(r.stock_date),
      r.site || '',
      r.site_name || '',
      r.slinh || '',
      r.slinh_desc || '',
      r.article || '',
      r.article_desc || '',
      r.merch_category_desc || r.description_2 || r.material_group || '',
      r.base_uom || '',
      qty,
      avgPrice,
      val
    ]);
  });
  rows.push(['TỔNG CỘNG', '', '', `${list.length} dòng`, '', '', '', '', '', '', sumQty, '', sumVal]);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'TonKho_HeThong');
  XLSX.writeFile(wb, fileName);
  if (typeof showToast === 'function') {
    showToast(`Đã xuất file Excel tồn kho hệ thống: ${fileName}`, 'success');
  }
}

registerPaginatedTableSort<WhSapStockItem>({
  tbodyId: 'whSapTableBody',
  isNumericCol: (colIdx) => colIdx >= 7 && colIdx <= 9,
  isCodeCol: (colIdx) => colIdx === 3 || colIdx === 4,
  getValue: (r, colIdx) => {
    switch (colIdx) {
      case 1: return r.stock_date ? String(r.stock_date).slice(0, 10) : '';
      case 2: return `${r.site || ''} ${r.site_name || ''}`.trim();
      case 3: return r.slinh || '';
      case 4: return r.article || '';
      case 5: return r.article_desc || r.article || '';
      case 6: return r.base_uom || '';
      case 7: return Number(r.qty_unrestricted || 0);
      case 8: {
        const qty = Number(r.qty_unrestricted || 0);
        const val = Number(r.value_unrestricted || 0);
        return Math.abs(qty) > 0.0001 ? val / qty : 0;
      }
      case 9: return Number(r.value_unrestricted || 0);
      default: return '';
    }
  },
  onSortChange: () => {
    whSapCurrentPage = 1;
    renderWhSapStockPage();
  }
});
