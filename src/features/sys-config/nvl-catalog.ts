import { showAppConfirmModal } from '../app-shell/ui-feedback';

declare const showToast: (msg: string, type?: string) => void;
declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const lucide: any;

export interface SysNvlItem {
  id: number;
  item_code: string;
  name: string;
  type_code: string;
  type_name: string;
  unit: string;
  unit_price: number;
  region: string;
}

let gSysNvlItems: SysNvlItem[] = [];
let gSysNvlLoaded = false;
let gSysNvlSearch = '';
let gSysNvlRegionFilter = 'ALL';
let gSysNvlTypeFilter = 'ALL';
let gSysNvlPage = 1;
const SYS_NVL_PAGE_SIZE = 50;
const gSysNvlSelectedIds = new Set<number>();
let gPendingImportItems: Array<Omit<SysNvlItem, 'id'>> = [];

function esc(s: any): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const w = window as any;
  const email = w.gCurrentUser?.email || localStorage.getItem('orbit_user_email') || '';
  if (email) h['X-User-Email'] = email;
  return h;
}

function getFilteredNvlItems(): SysNvlItem[] {
  const q = gSysNvlSearch.trim().toLowerCase();
  return gSysNvlItems.filter((it) => {
    if (gSysNvlRegionFilter !== 'ALL' && it.region !== gSysNvlRegionFilter) return false;
    if (gSysNvlTypeFilter !== 'ALL' && it.type_name !== gSysNvlTypeFilter) return false;
    if (!q) return true;
    return (
      it.item_code.toLowerCase().includes(q) ||
      it.name.toLowerCase().includes(q) ||
      it.type_code.toLowerCase().includes(q) ||
      it.unit.toLowerCase().includes(q)
    );
  });
}

export async function loadSysNvlItems(force: boolean = false): Promise<void> {
  if (gSysNvlLoaded && !force) {
    renderSysNvlTable();
    return;
  }
  const tbody = document.getElementById('sysNvlTableBody');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="8" class="p-8 text-center text-xs text-gray-400">Đang tải danh mục hàng hóa đặt hàng vật tư...</td></tr>`;
  }
  try {
    const resp = await fetch('/api/system/nvl-items?nocache=1', {
      headers: getHeaders(),
      cache: 'no-store'
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Không tải được danh mục vật tư');
    gSysNvlItems = Array.isArray(json.data) ? json.data : [];
    gSysNvlLoaded = true;
    gSysNvlSelectedIds.clear();
    gSysNvlPage = 1;
    renderSysNvlTable();
  } catch (err: any) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="8" class="p-8 text-center text-xs text-rose-500">${esc(err?.message || 'Lỗi tải dữ liệu')}</td></tr>`;
    }
  }
}

export function onSysNvlFilterChange(): void {
  gSysNvlSearch = ((document.getElementById('sysNvlSearchInput') as HTMLInputElement | null)?.value || '').trim();
  gSysNvlRegionFilter = (document.getElementById('sysNvlRegionFilter') as HTMLSelectElement | null)?.value || 'ALL';
  gSysNvlTypeFilter = (document.getElementById('sysNvlTypeFilter') as HTMLSelectElement | null)?.value || 'ALL';
  gSysNvlPage = 1;
  renderSysNvlTable();
}

export function goSysNvlPage(page: number): void {
  const totalPages = Math.max(1, Math.ceil(getFilteredNvlItems().length / SYS_NVL_PAGE_SIZE));
  gSysNvlPage = Math.max(1, Math.min(totalPages, page));
  renderSysNvlTable();
}

export function toggleSysNvlRowSelect(id: number, checked: boolean): void {
  if (checked) gSysNvlSelectedIds.add(id);
  else gSysNvlSelectedIds.delete(id);
  updateSysNvlBulkBar();
}

export function toggleSysNvlSelectPage(checked: boolean): void {
  const filtered = getFilteredNvlItems();
  const start = (gSysNvlPage - 1) * SYS_NVL_PAGE_SIZE;
  const pageRows = filtered.slice(start, start + SYS_NVL_PAGE_SIZE);
  pageRows.forEach((r) => {
    if (checked) gSysNvlSelectedIds.add(r.id);
    else gSysNvlSelectedIds.delete(r.id);
  });
  renderSysNvlTable();
}

function updateSysNvlBulkBar(): void {
  const btn = document.getElementById('btnSysNvlBulkDelete');
  const lbl = document.getElementById('sysNvlBulkDeleteLabel');
  if (btn) {
    btn.classList.toggle('hidden', gSysNvlSelectedIds.size === 0);
    btn.classList.toggle('inline-flex', gSysNvlSelectedIds.size > 0);
  }
  if (lbl) lbl.textContent = `Xóa đã chọn (${gSysNvlSelectedIds.size})`;
}

export function renderSysNvlTable(): void {
  const filtered = getFilteredNvlItems();
  const totalPages = Math.max(1, Math.ceil(filtered.length / SYS_NVL_PAGE_SIZE));
  if (gSysNvlPage > totalPages) gSysNvlPage = totalPages;
  const start = (gSysNvlPage - 1) * SYS_NVL_PAGE_SIZE;
  const pageRows = filtered.slice(start, start + SYS_NVL_PAGE_SIZE);

  // KPIs
  const setTxt = (id: string, val: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  const ccdcCnt = gSysNvlItems.filter((x) => x.type_name.toLowerCase().includes('công cụ')).length;
  const vtthCnt = gSysNvlItems.filter((x) => x.type_name.toLowerCase().includes('tiêu hao')).length;
  const mnCnt = gSysNvlItems.filter((x) => x.region === 'Miền Nam').length;
  const mbCnt = gSysNvlItems.filter((x) => x.region === 'Miền Bắc').length;
  setTxt('sysNvlTotalCount', String(gSysNvlItems.length));
  setTxt('sysNvlCcdcCount', String(ccdcCnt));
  setTxt('sysNvlVtthCount', String(vtthCnt));
  setTxt('sysNvlRegionSummary', `MN: ${mnCnt} · MB: ${mbCnt}`);

  const selectAllChk = document.getElementById('sysNvlSelectPageChk') as HTMLInputElement | null;
  if (selectAllChk) {
    selectAllChk.checked = pageRows.length > 0 && pageRows.every((r) => gSysNvlSelectedIds.has(r.id));
  }
  updateSysNvlBulkBar();

  const tbody = document.getElementById('sysNvlTableBody');
  const mob = document.getElementById('sysNvlMobileCards');

  if (tbody) {
    if (!pageRows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="p-8 text-center text-xs text-gray-400">Không tìm thấy mã hàng hóa nào khớp bộ lọc.</td></tr>`;
    } else {
      tbody.innerHTML = pageRows.map((it) => {
        const checked = gSysNvlSelectedIds.has(it.id);
        const typeCls = it.type_name.toLowerCase().includes('tiêu hao')
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
          : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60';
        const regCls = it.region === 'Miền Bắc'
          ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300'
          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300';
        return `
          <tr class="hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors">
            <td class="text-center">
              <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleSysNvlRowSelect(${it.id}, this.checked)" class="w-4 h-4 rounded border-gray-300 text-brand-500 cursor-pointer">
            </td>
            <td class="font-mono font-bold text-brand-600 dark:text-brand-400 whitespace-nowrap">${esc(it.item_code)}</td>
            <td class="font-semibold text-gray-900 dark:text-white">${esc(it.name)}</td>
            <td class="whitespace-nowrap">
              <span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${typeCls}">${esc(it.type_name || it.type_code)}</span>
            </td>
            <td class="text-center text-gray-600 dark:text-gray-300 whitespace-nowrap">${esc(it.unit)}</td>
            <td class="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">${Math.round(it.unit_price).toLocaleString('vi-VN')} ₫</td>
            <td class="text-center whitespace-nowrap">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${regCls}">${esc(it.region)}</span>
            </td>
            <td class="text-right whitespace-nowrap">
              <div class="inline-flex items-center gap-1.5">
                <button type="button" onclick="openSysNvlModal(${it.id})" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer">Sửa</button>
                <button type="button" onclick="deleteSysNvlItem(${it.id})" class="px-2 py-1 rounded-lg text-[11px] font-semibold border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer">Xóa</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  if (mob) {
    if (!pageRows.length) {
      mob.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">Không tìm thấy mã hàng hóa nào.</div>`;
    } else {
      mob.innerHTML = pageRows.map((it) => `
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/40 p-3 space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="font-mono font-bold text-xs text-brand-600 dark:text-brand-400">${esc(it.item_code)} · <span class="text-gray-500 font-normal">${esc(it.region)}</span></div>
              <div class="text-xs font-bold text-gray-900 dark:text-white mt-0.5">${esc(it.name)}</div>
            </div>
            <span class="font-mono font-extrabold text-xs text-emerald-700 dark:text-emerald-400 shrink-0">${Math.round(it.unit_price).toLocaleString('vi-VN')} ₫</span>
          </div>
          <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-200/70 dark:border-gray-800 text-[11px]">
            <span class="text-gray-500">${esc(it.type_name)} · ĐVT: <b>${esc(it.unit)}</b></span>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="openSysNvlModal(${it.id})" class="px-2.5 py-1 rounded-lg font-semibold border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">Sửa</button>
              <button type="button" onclick="deleteSysNvlItem(${it.id})" class="px-2.5 py-1 rounded-lg font-semibold border border-rose-200 dark:border-rose-800 text-rose-600">Xóa</button>
            </div>
          </div>
        </div>
      `).join('');
    }
  }

  // Pagination footer
  const pageInfo = document.getElementById('sysNvlPageInfo');
  if (pageInfo) {
    pageInfo.textContent = filtered.length
      ? `Hiển thị ${start + 1}–${Math.min(start + SYS_NVL_PAGE_SIZE, filtered.length)} / ${filtered.length} mã (Trang ${gSysNvlPage}/${totalPages})`
      : '0 mã hàng';
  }
  const prevBtn = document.getElementById('btnSysNvlPrevPage') as HTMLButtonElement | null;
  const nextBtn = document.getElementById('btnSysNvlNextPage') as HTMLButtonElement | null;
  if (prevBtn) prevBtn.disabled = gSysNvlPage <= 1;
  if (nextBtn) nextBtn.disabled = gSysNvlPage >= totalPages;
}

export function openSysNvlModal(id?: number): void {
  const modal = document.getElementById('sysNvlItemModal');
  if (!modal) return;
  const item = id ? gSysNvlItems.find((x) => x.id === id) : null;
  const setVal = (elId: string, val: string) => {
    const el = document.getElementById(elId) as HTMLInputElement | HTMLSelectElement | null;
    if (el) el.value = val;
  };
  const titleEl = document.getElementById('sysNvlModalTitle');
  if (titleEl) titleEl.textContent = item ? `Sửa mã hàng ${item.item_code}` : 'Thêm mã hàng hóa mới';

  setVal('sysNvlEditId', item ? String(item.id) : '');
  setVal('sysNvlCodeInput', item ? item.item_code : '');
  setVal('sysNvlNameInput', item ? item.name : '');
  setVal('sysNvlTypeNameInput', item ? (item.type_name || 'Công cụ dụng cụ') : 'Công cụ dụng cụ');
  setVal('sysNvlTypeCodeInput', item ? (item.type_code || 'Z310') : 'Z310');
  setVal('sysNvlUnitInput', item ? item.unit : 'Cái');
  setVal('sysNvlPriceInput', item ? String(Math.round(item.unit_price)) : '0');
  setVal('sysNvlRegionInput', item ? (item.region || 'Miền Nam') : 'Miền Nam');

  modal.classList.remove('hidden');
  setTimeout(() => document.getElementById(item ? 'sysNvlNameInput' : 'sysNvlCodeInput')?.focus(), 30);
}

export function closeSysNvlModal(): void {
  document.getElementById('sysNvlItemModal')?.classList.add('hidden');
}

export function onSysNvlTypeNameChange(val: string): void {
  const codeEl = document.getElementById('sysNvlTypeCodeInput') as HTMLInputElement | null;
  if (!codeEl) return;
  if (val.toLowerCase().includes('tiêu hao')) codeEl.value = 'Z320';
  else if (val.toLowerCase().includes('công cụ')) codeEl.value = 'Z310';
}

export async function saveSysNvlItem(): Promise<void> {
  const id = Number((document.getElementById('sysNvlEditId') as HTMLInputElement | null)?.value || 0);
  const item_code = ((document.getElementById('sysNvlCodeInput') as HTMLInputElement | null)?.value || '').trim().toUpperCase();
  const name = ((document.getElementById('sysNvlNameInput') as HTMLInputElement | null)?.value || '').trim();
  const type_name = ((document.getElementById('sysNvlTypeNameInput') as HTMLSelectElement | null)?.value || 'Công cụ dụng cụ').trim();
  const type_code = ((document.getElementById('sysNvlTypeCodeInput') as HTMLInputElement | null)?.value || '').trim().toUpperCase();
  const unit = ((document.getElementById('sysNvlUnitInput') as HTMLInputElement | null)?.value || '').trim() || 'Cái';
  const unit_price = Math.max(0, Number((document.getElementById('sysNvlPriceInput') as HTMLInputElement | null)?.value || 0));
  const region = ((document.getElementById('sysNvlRegionInput') as HTMLSelectElement | null)?.value || 'Miền Nam').trim();

  if (!item_code || !name) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập đầy đủ Mã hàng và Tên hàng hóa!', 'warning');
    return;
  }

  const btn = document.getElementById('btnSaveSysNvlItem') as HTMLButtonElement | null;
  const orig = btn?.innerHTML || '';
  if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu...'; }

  try {
    const resp = await fetch('/api/system/nvl-items', {
      method: id ? 'PUT' : 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ id: id || undefined, item_code, name, type_code, type_name, unit, unit_price, region })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Lỗi lưu mã hàng');
    closeSysNvlModal();
    await loadSysNvlItems(true);
    if (typeof showToast === 'function') showToast(json.message || 'Đã lưu mã hàng hóa!', 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi lưu mã hàng', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}

export async function deleteSysNvlItem(id: number): Promise<void> {
  const it = gSysNvlItems.find((x) => x.id === id);
  const ok = await showAppConfirmModal(
    `Bạn có chắc muốn xóa mã hàng "${it ? `${it.item_code} - ${it.name}` : `#${id}`}" khỏi danh mục Đặt hàng vật tư?`,
    { title: 'Xác nhận xóa mã hàng', confirmText: 'Xóa', cancelText: 'Hủy', danger: true }
  );
  if (!ok) return;
  try {
    if (typeof showLoading === 'function') showLoading('Đang xóa mã hàng...');
    const resp = await fetch(`/api/system/nvl-items?id=${id}`, { method: 'DELETE', headers: getHeaders() });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Lỗi xóa mã hàng');
    await loadSysNvlItems(true);
    if (typeof showToast === 'function') showToast(json.message || 'Đã xóa mã hàng!', 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi xóa mã hàng', 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

export async function bulkDeleteSysNvlItems(): Promise<void> {
  const ids = Array.from(gSysNvlSelectedIds);
  if (!ids.length) return;
  const ok = await showAppConfirmModal(
    `Bạn có chắc muốn xóa hàng loạt ${ids.length} mã hàng đã chọn khỏi danh mục Đặt hàng vật tư?`,
    { title: 'Xác nhận xóa hàng loạt', confirmText: `Xóa ${ids.length} mã`, cancelText: 'Hủy', danger: true }
  );
  if (!ok) return;
  try {
    if (typeof showLoading === 'function') showLoading(`Đang xóa ${ids.length} mã hàng...`);
    const resp = await fetch('/api/system/nvl-items/bulk-delete', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ ids })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Lỗi xóa hàng loạt');
    await loadSysNvlItems(true);
    if (typeof showToast === 'function') showToast(json.message || `Đã xóa ${ids.length} mã hàng!`, 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi xóa hàng loạt', 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

export function exportSysNvlExcel(templateOnly: boolean = false): void {
  const w = window as any;
  const XLSX = w.XLSX;
  if (!XLSX) {
    if (typeof showToast === 'function') showToast('Thư viện Excel đang tải, vui lòng thử lại sau giây lát.', 'warning');
    return;
  }
  const header = ['Mã hàng', 'Tên hàng hóa', 'Mã nhóm', 'Nhóm hàng', 'ĐVT', 'Đơn giá', 'Vùng miền'];
  const source = templateOnly ? gSysNvlItems.slice(0, 5) : getFilteredNvlItems();
  const rows = source.map((it) => [it.item_code, it.name, it.type_code, it.type_name, it.unit, Math.round(it.unit_price), it.region]);
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = [{ wch: 15 }, { wch: 42 }, { wch: 10 }, { wch: 22 }, { wch: 10 }, { wch: 14 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DanhMuc_VatTu');
  XLSX.writeFile(wb, templateOnly ? 'Template_DanhMuc_VatTu_DatHang.xlsx' : 'DanhMuc_VatTu_DatHang_HienTai.xlsx');
  if (typeof showToast === 'function') showToast('Đã xuất file Excel danh mục vật tư!', 'success');
}

export function openSysNvlImportModal(): void {
  gPendingImportItems = [];
  const modal = document.getElementById('sysNvlImportModal');
  const preview = document.getElementById('sysNvlImportPreview');
  const fileEl = document.getElementById('sysNvlImportFileInput') as HTMLInputElement | null;
  const btn = document.getElementById('btnExecuteSysNvlImport') as HTMLButtonElement | null;
  if (fileEl) fileEl.value = '';
  if (preview) preview.innerHTML = `<div class="text-gray-400">Chưa chọn file. Hãy chọn file Excel (.xlsx/.csv) theo mẫu 7 cột: <b>Mã hàng, Tên hàng hóa, Mã nhóm, Nhóm hàng, ĐVT, Đơn giá, Vùng miền</b>.</div>`;
  if (btn) btn.disabled = true;
  onSysNvlImportModeChange();
  modal?.classList.remove('hidden');
}

export function closeSysNvlImportModal(): void {
  document.getElementById('sysNvlImportModal')?.classList.add('hidden');
}

export function onSysNvlImportModeChange(): void {
  const mode = (document.getElementById('sysNvlImportModeSelect') as HTMLSelectElement | null)?.value || 'upsert';
  const warnEl = document.getElementById('sysNvlImportReplaceWarn');
  const scopeWrap = document.getElementById('sysNvlImportScopeWrap');
  warnEl?.classList.toggle('hidden', mode !== 'replace');
  scopeWrap?.classList.toggle('hidden', mode !== 'replace');
}

export async function handleSysNvlImportFileSelect(input: HTMLInputElement): Promise<void> {
  const file = input?.files?.[0];
  const preview = document.getElementById('sysNvlImportPreview');
  const btn = document.getElementById('btnExecuteSysNvlImport') as HTMLButtonElement | null;
  gPendingImportItems = [];
  if (btn) btn.disabled = true;
  if (!file) return;

  const w = window as any;
  const XLSX = w.XLSX;
  if (!XLSX) {
    if (typeof showToast === 'function') showToast('Chưa nạp thư viện XLSX, vui lòng tải lại trang.', 'error');
    return;
  }

  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (rows.length < 2) throw new Error('File không có dữ liệu.');

    // Auto-detect columns by header row
    const header = (rows[0] || []).map((h) => String(h ?? '').trim().toLowerCase());
    const findCol = (keys: string[], fallback: number) => {
      const idx = header.findIndex((h) => keys.some((k) => h.includes(k)));
      return idx >= 0 ? idx : fallback;
    };
    const cCode = findCol(['mã hàng', 'ma hang', 'item_code', 'sku', 'mã sap'], 0);
    const cName = findCol(['tên hàng', 'ten hang', 'tên sp', 'name', 'diễn giải'], 1);
    const cTypeCode = findCol(['mã nhóm', 'ma nhom', 'type_code'], 2);
    const cTypeName = findCol(['nhóm hàng', 'nhom hang', 'loại', 'type_name'], 3);
    const cUnit = findCol(['đvt', 'dvt', 'đơn vị', 'unit'], 4);
    const cPrice = findCol(['đơn giá', 'don gia', 'giá', 'price'], 5);
    const cRegion = findCol(['vùng', 'vung', 'miền', 'region'], 6);

    const parsed: Array<Omit<SysNvlItem, 'id'>> = [];
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const item_code = String(row[cCode] ?? '').trim().toUpperCase();
      const name = String(row[cName] ?? '').trim();
      if (!item_code || !name) continue;
      const type_name = String(row[cTypeName] ?? '').trim() || 'Công cụ dụng cụ';
      const type_code = String(row[cTypeCode] ?? '').trim().toUpperCase() || (type_name.toLowerCase().includes('tiêu hao') ? 'Z320' : 'Z310');
      const unit = String(row[cUnit] ?? '').trim() || 'Cái';
      const rawPrice = row[cPrice];
      const unit_price = Math.max(0, typeof rawPrice === 'number' ? rawPrice : (Number(String(rawPrice ?? '').replace(/[^\d.-]/g, '')) || 0));
      const region = String(row[cRegion] ?? '').trim() || 'Miền Nam';
      parsed.push({ item_code, name, type_code, type_name, unit, unit_price, region });
    }

    if (!parsed.length) throw new Error('Không đọc được dòng hàng hóa hợp lệ nào từ file.');
    gPendingImportItems = parsed;
    if (btn) btn.disabled = false;
    if (preview) {
      const sampleHtml = parsed.slice(0, 4).map((x) =>
        `<div class="flex items-center justify-between gap-2 text-[11px] py-0.5"><span class="truncate"><b>${esc(x.item_code)}</b> — ${esc(x.name)} (${esc(x.region)})</span><span class="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">${Math.round(x.unit_price).toLocaleString('vi-VN')} ₫/${esc(x.unit)}</span></div>`
      ).join('');
      preview.innerHTML = `
        <div class="font-bold text-emerald-700 dark:text-emerald-400 mb-1">Đã đọc hợp lệ ${parsed.length} mã hàng hóa từ "${esc(file.name)}":</div>
        <div class="divide-y divide-gray-100 dark:divide-gray-800">${sampleHtml}</div>
        ${parsed.length > 4 ? `<div class="text-[10px] text-gray-400 mt-1">... và ${parsed.length - 4} mã khác</div>` : ''}
      `;
    }
  } catch (err: any) {
    if (preview) preview.innerHTML = `<div class="text-rose-600 font-semibold">${esc(err?.message || 'Lỗi đọc file Excel')}</div>`;
  }
}

export async function executeSysNvlImport(): Promise<void> {
  if (!gPendingImportItems.length) return;
  const mode = (document.getElementById('sysNvlImportModeSelect') as HTMLSelectElement | null)?.value || 'upsert';
  const scope_region = (document.getElementById('sysNvlImportScopeSelect') as HTMLSelectElement | null)?.value || 'ALL';

  if (mode === 'replace') {
    const scopeText = scope_region === 'ALL' ? 'TOÀN BỘ danh mục vật tư tất cả các vùng' : `toàn bộ danh mục vật tư vùng ${scope_region}`;
    const ok = await showAppConfirmModal(
      `Chế độ GHI ĐÈ sẽ xóa ${scopeText} và thay thế bằng ${gPendingImportItems.length} mã từ file Excel. Bạn chắc chắn muốn tiếp tục?`,
      { title: 'Xác nhận Ghi đè danh mục', confirmText: 'Ghi đè ngay', cancelText: 'Hủy', danger: true }
    );
    if (!ok) return;
  }

  const btn = document.getElementById('btnExecuteSysNvlImport') as HTMLButtonElement | null;
  const orig = btn?.innerHTML || '';
  if (btn) { btn.disabled = true; btn.textContent = 'Đang import...'; }

  try {
    const resp = await fetch('/api/system/nvl-items/import', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ mode, scope_region, items: gPendingImportItems })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) throw new Error(json.error || 'Import thất bại');
    closeSysNvlImportModal();
    await loadSysNvlItems(true);
    if (typeof showToast === 'function') showToast(json.message || 'Đã import danh mục vật tư thành công!', 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi import danh mục', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}
