import { getGlobalDateRange } from '@/features/app-shell/navigation';

/**
 * Tab Hóa Đơn Đầu Vào (MISA Chứng từ mua hàng / Sổ chi tiết mua hàng)
 * Đầy đủ: Site/Kho, NCC, Số HĐ, Số CT, Ngày, Mã & Tên hàng chuẩn A.Kitchen, Loại/Nhóm hàng, SL, Đơn giá, Thành tiền, VAT.
 * Ăn theo bộ lọc Site ở thanh Header, hỗ trợ 2 chế độ xem (Chi tiết hàng hóa / Tổng hợp theo Hóa đơn), popup chi tiết & xuất Excel.
 */

export interface InputInvoiceLine {
  purchase_ledger_id: string;
  refid: string;
  refno: string;
  reftype?: number | null;
  posted_date?: string | null;
  refdate?: string | null;
  inv_date?: string | null;
  inv_no?: string | null;
  inv_series?: string | null;
  inv_template_no?: string | null;
  stock_code?: string | null;
  stock_name?: string | null;
  account_object_code?: string | null;
  account_object_name?: string | null;
  identification_number?: string | null;
  inventory_item_code?: string | null;
  inventory_item_name?: string | null;
  inventory_item_category_code?: string | null;
  inventory_item_category_name?: string | null;
  description?: string | null;
  journal_memo?: string | null;
  unit_name?: string | null;
  main_unit_name?: string | null;
  purchase_quantity: number;
  main_quantity?: number;
  unit_price: number;
  main_unit_price?: number;
  purchase_amount: number;
  discount_amount?: number;
  vat_amount: number;
  inward_amount?: number;
  debit_account?: string | null;
  credit_account?: string | null;
  vat_account?: string | null;
  updated_at?: string | null;
  po_matched?: boolean;
  po_number?: string | null;
  po_doc_date?: string | null;
  po_order_qty?: number | null;
  po_unit_price?: number | null;
  qty_diff?: number | null;
  price_diff?: number | null;
}

interface GroupedVoucher {
  key: string;
  refno: string;
  inv_no: string;
  inv_series: string;
  doc_date: string;
  stock_codes: string[];
  stock_names: string[];
  supplier_code: string;
  supplier_name: string;
  tax_code: string;
  journal_memo: string;
  lines: InputInvoiceLine[];
  total_qty: number;
  total_purchase: number;
  total_vat: number;
  total_discount: number;
  total_grand: number;
}

export interface MisaEinvoiceHeader {
  invoice_id: string;
  inv_bot_id?: string | null;
  misa_url?: string | null;
  pdf_path?: string | null;
  invoice_date?: string | null;
  template_no_series?: string | null;
  series?: string | null;
  invoice_no?: string | null;
  seller_tax_code?: string | null;
  seller_name?: string | null;
  currency_id?: string | null;
  total_amount_without_vat: number;
  total_vat_amount: number;
  total_discount_amount?: number;
  total_amount: number;
  status?: number | null;
  status_invoice?: number | null;
  status_posted_invoice?: number | null;
  item_count: number;
  is_posted: number;
  matched_refnos?: string | null;
  matched_refid?: string | null;
  matched_stocks?: string | null;
  hint_refno?: string | null;
  hint_stocks?: string | null;
}

const DEFAULT_MISA_INVOICE_LIST_URL = 'https://actapp.misa.vn/app/PU/PUVoucher/InvoiceBot/InvoiceBotList';

function getEinvoiceMisaUrl(e: MisaEinvoiceHeader): string {
  const custom = (e.misa_url || '').trim();
  if (custom && /^https?:\/\//i.test(custom)) return custom;
  if (e.invoice_id) return `https://app.meinvoice.vn/inbot/invoice/${encodeURIComponent(e.invoice_id)}?callfrom=3&taxcode=0319494667`;
  return DEFAULT_MISA_INVOICE_LIST_URL;
}

function getEinvoicePdfUrl(e: MisaEinvoiceHeader): string {
  if (!e.pdf_path || !e.invoice_id) return '';
  return `/api/fnb/input-invoices/einvoice-pdf?invoice_id=${encodeURIComponent(e.invoice_id)}`;
}

interface MisaEinvoiceItem {
  id: string;
  invoice_id?: string | null;
  line_number?: number | null;
  item_code?: string | null;
  item_name?: string | null;
  unit_name?: string | null;
  quantity: number;
  unit_price: number;
  amount_without_vat: number;
  vat_rate?: number;
  vat_amount: number;
  discount_amount?: number;
  amount: number;
  nature_text?: string | null;
  invoice_no?: string | null;
  invoice_date?: string | null;
  template_no_series?: string | null;
  seller_tax_code?: string | null;
  seller_name?: string | null;
}

let gInputInvRaw: InputInvoiceLine[] = [];
let gInputInvFiltered: InputInvoiceLine[] = [];
let gInputInvGrouped: GroupedVoucher[] = [];
let gEinvoicesRaw: MisaEinvoiceHeader[] = [];
let gEinvoicesFiltered: MisaEinvoiceHeader[] = [];
let gEinvoicesSummary = { total_einvoices: 0, posted_count: 0, unposted_count: 0, hint_count: 0, unposted_amount: 0, total_amount: 0 };
let gInputInvView: 'items' | 'vouchers' | 'einvoices' = 'items';
let gInputInvPage = 1;
let gInputInvPageSize = 50;
let gInputInvLoadedOnce = false;
let gInputInvLoadedKey = '';

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(n: unknown): string {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return '0 ₫';
  return Math.round(num).toLocaleString('vi-VN') + ' ₫';
}

function fmtNum(n: unknown, maxDec = 3): string {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('vi-VN', { maximumFractionDigits: maxDec });
}

function fmtDateVi(d?: string | null): string {
  if (!d) return '—';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d).slice(0, 10);
}

function getEffectiveDate(r: InputInvoiceLine): string {
  return String(r.inv_date || r.refdate || r.posted_date || '').slice(0, 10);
}

function getActiveHeaderSite(): string {
  const w = window as any;
  const globalSel = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value;
  const globalSaved = localStorage.getItem('orbit_user_site');
  const appBranch = w.App?.currentBranch ? String(w.App.currentBranch) : '';
  const raw = String(globalSel || globalSaved || appBranch || 'ALL').trim();
  if (!raw || raw.toUpperCase() === 'ALL' || raw.toLowerCase().includes('tất cả')) return 'ALL';
  const m = raw.match(/\b([KDR]\d{3})\b/i);
  if (m) return m[1].toUpperCase();
  return raw.split('-')[0].trim().toUpperCase() || 'ALL';
}

function getCatBadge(code?: string | null, name?: string | null): string {
  const c = (code || '').trim().toUpperCase();
  if (!c) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">Chưa phân nhóm</span>`;
  }
  let cls = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  if (c.includes('NVL')) cls = 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60';
  else if (c.includes('CCDC')) cls = 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60';
  else if (c.includes('VTTH')) cls = 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60';
  else if (c.includes('DV')) cls = 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200/70 dark:border-purple-800/60';
  else if (c.includes('TS')) cls = 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60';
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${cls}" title="${esc(name || c)}">${esc(c)}</span>`;
}

function isPoLineDiff(r: InputInvoiceLine): boolean {
  if (!r.po_matched) return false;
  return Math.abs(Number(r.qty_diff || 0)) > 0.001 || Math.abs(Number(r.price_diff || 0)) > 10;
}

function getPoReconBadge(r: InputInvoiceLine): string {
  if (!r.po_matched) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">Không qua PO</span>`;
  }
  const qd = Number(r.qty_diff || 0);
  const pd = Number(r.price_diff || 0);
  const hasQDiff = Math.abs(qd) > 0.001;
  const hasPDiff = Math.abs(pd) > 10;
  const poLabel = r.po_number ? `PO ${r.po_number}${r.po_doc_date ? ' (' + fmtDateVi(r.po_doc_date) + ')' : ''}` : 'PO';
  const tooltip = `${poLabel}: SL ${fmtNum(r.po_order_qty)} × ${fmtMoney(r.po_unit_price)} | Thực tế: SL ${fmtNum(r.purchase_quantity)} × ${fmtMoney(r.unit_price)}`;

  if (!hasQDiff && !hasPDiff) {
    return `<div class="inline-flex flex-col items-center gap-0.5" title="${esc(tooltip)}">
      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">✓ Khớp PO</span>
      ${r.po_number ? `<span class="text-[10px] font-mono text-gray-400">${esc(r.po_number)}</span>` : ''}
    </div>`;
  }
  const parts: string[] = [];
  if (hasQDiff) parts.push(`SL ${qd > 0 ? '+' : ''}${fmtNum(qd)}`);
  if (hasPDiff) parts.push(`Giá ${pd > 0 ? '+' : ''}${Math.round(pd).toLocaleString('vi-VN')}₫`);
  return `<div class="inline-flex flex-col items-center gap-0.5" title="${esc(tooltip)}">
    <span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60 whitespace-nowrap">${esc(parts.join(' • '))}</span>
    ${r.po_number ? `<span class="text-[10px] font-mono text-gray-400">${esc(r.po_number)}</span>` : ''}
  </div>`;
}

function getSiteBadge(code?: string | null, name?: string | null): string {
  const c = (code || '').trim().toUpperCase();
  if (!c) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">Dịch vụ / Chung</span>`;
  }
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 border border-brand-200/70 dark:border-brand-800/60" title="${esc(name || c)}">${esc(c)}</span>`;
}

export function switchInputInvoicesView(view: 'items' | 'vouchers' | 'einvoices'): void {
  gInputInvView = view;
  gInputInvPage = 1;
  const btnMap: Record<'items' | 'vouchers' | 'einvoices', HTMLElement | null> = {
    items: document.getElementById('inInvBtnViewItems'),
    vouchers: document.getElementById('inInvBtnViewVouchers'),
    einvoices: document.getElementById('inInvBtnViewEinvoices'),
  };
  const wrapItems = document.getElementById('inInvItemsTableWrap');
  const wrapVouchers = document.getElementById('inInvVouchersTableWrap');
  const wrapEinvoices = document.getElementById('inInvEinvoicesTableWrap');
  const einvNotice = document.getElementById('inInvEinvoicesNotice');
  const puFiltersRow = document.getElementById('inInvPuFiltersRow');
  const einvFiltersRow = document.getElementById('inInvEinvFiltersRow');

  const activeCls = ['bg-brand-500', 'text-white', 'shadow-theme-xs'];
  const inactiveCls = ['text-gray-600', 'dark:text-gray-300', 'hover:bg-gray-100', 'dark:hover:bg-white/5'];

  (['items', 'vouchers', 'einvoices'] as const).forEach(k => {
    const b = btnMap[k];
    if (!b) return;
    if (k === view) {
      b.classList.add(...activeCls);
      b.classList.remove(...inactiveCls);
    } else {
      b.classList.remove(...activeCls);
      b.classList.add(...inactiveCls);
    }
  });

  if (wrapItems) {
    wrapItems.classList.toggle('lg:block', view === 'items');
    wrapItems.classList.toggle('lg:hidden', view !== 'items');
  }
  if (wrapVouchers) {
    wrapVouchers.classList.toggle('lg:block', view === 'vouchers');
    wrapVouchers.classList.toggle('lg:hidden', view !== 'vouchers');
  }
  if (wrapEinvoices) {
    wrapEinvoices.classList.toggle('lg:block', view === 'einvoices');
    wrapEinvoices.classList.toggle('lg:hidden', view !== 'einvoices');
  }
  if (einvNotice) {
    einvNotice.classList.toggle('hidden', view !== 'einvoices');
    einvNotice.classList.toggle('flex', view === 'einvoices');
  }
  if (puFiltersRow) {
    puFiltersRow.classList.toggle('hidden', view === 'einvoices');
    puFiltersRow.classList.toggle('grid', view !== 'einvoices');
  }
  if (einvFiltersRow) {
    einvFiltersRow.classList.toggle('hidden', view !== 'einvoices');
    einvFiltersRow.classList.toggle('grid', view === 'einvoices');
  }

  if (view === 'einvoices' && gEinvoicesRaw.length === 0) {
    void loadInputInvoices(true);
    return;
  }

  updateKpis();
  renderInputInvoicesPage();
}

function renderEinvoiceQuickStatsPills(): void {
  const quickStats = document.getElementById('inInvEinvQuickStats');
  if (!quickStats) return;
  const s = gEinvoicesSummary;
  const cur = ((document.getElementById('inInvEinvStatusSelect') as HTMLSelectElement | null)?.value || 'UNPOSTED').trim();

  const pillCls = (key: string, base: string, activeRing: string) =>
    `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-medium transition-all cursor-pointer select-none ${base} ${cur === key ? activeRing + ' ring-2 ring-offset-1 dark:ring-offset-gray-900 shadow-xs' : 'opacity-80 hover:opacity-100'}`;

  quickStats.innerHTML = `
    <button type="button" onclick="selectEinvoiceStatusFilter('ALL')" class="${pillCls('ALL', 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-200/80 dark:border-gray-700', 'ring-gray-400 dark:ring-gray-500')}">
      Tổng HĐĐT: <strong class="num">${Number(s.total_einvoices || 0).toLocaleString('vi-VN')}</strong>
    </button>
    <button type="button" onclick="selectEinvoiceStatusFilter('POSTED')" class="${pillCls('POSTED', 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60', 'ring-emerald-500')}">
      Đã hạch toán: <strong class="num">${Number(s.posted_count || 0).toLocaleString('vi-VN')}</strong>
    </button>
    <button type="button" onclick="selectEinvoiceStatusFilter('UNPOSTED')" class="${pillCls('UNPOSTED', 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60', 'ring-amber-500')}">
      Chưa hạch toán: <strong class="num">${Number(s.unposted_count || 0).toLocaleString('vi-VN')}</strong>
    </button>
    ${Number(s.hint_count || 0) > 0 ? `<button type="button" onclick="selectEinvoiceStatusFilter('HINT')" class="${pillCls('HINT', 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60', 'ring-sky-500')}">Gợi ý khớp CT: <strong class="num">${Number(s.hint_count).toLocaleString('vi-VN')}</strong></button>` : ''}
  `;
}

export function selectEinvoiceStatusFilter(status: 'ALL' | 'POSTED' | 'UNPOSTED' | 'HINT'): void {
  const el = document.getElementById('inInvEinvStatusSelect') as HTMLSelectElement | null;
  if (el) el.value = status;
  applyInputInvoiceFilters();
}

export async function loadInputInvoices(forceReload = false): Promise<void> {
  const site = getActiveHeaderSite();
  const range = typeof getGlobalDateRange === 'function' ? getGlobalDateRange() : { startDate: '', endDate: '' };
  const fromDate = String(range?.startDate || '').trim().slice(0, 10);
  const toDate = String(range?.endDate || '').trim().slice(0, 10);
  const loadKey = `${site}|${fromDate}|${toDate}`;

  if (gInputInvLoadedOnce && !forceReload && gInputInvLoadedKey === loadKey && gInputInvRaw.length > 0) {
    applyInputInvoiceFilters();
    return;
  }

  const tbody = document.getElementById('inInvItemsTbody');
  const vtbody = document.getElementById('inInvVouchersTbody');
  const etbody = document.getElementById('inInvEinvoicesTbody');
  const mob = document.getElementById('inInvMobileCards');
  if (tbody) tbody.innerHTML = `<tr><td colspan="13" class="p-8 text-center text-gray-400">Đang tải dữ liệu hóa đơn đầu vào (${site === 'ALL' ? 'Toàn chuỗi' : 'Site ' + site})...</td></tr>`;
  if (vtbody) vtbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-gray-400">Đang tải dữ liệu...</td></tr>`;
  if (etbody) etbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-gray-400">Đang tải danh sách HĐĐT (Tổng cục Thuế)...</td></tr>`;
  if (mob) mob.innerHTML = `<div class="p-6 text-center text-gray-400 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">Đang tải dữ liệu hóa đơn đầu vào...</div>`;

  const params = new URLSearchParams();
  params.set('site', site);
  if (fromDate) params.set('from', fromDate);
  if (toDate) params.set('to', toDate);

  const einvParams = new URLSearchParams();
  if (fromDate) einvParams.set('from', fromDate);
  if (toDate) einvParams.set('to', toDate);

  try {
    const [resp, einvResp] = await Promise.all([
      fetch(`/api/fnb/input-invoices?${params.toString()}`, { cache: 'no-store' }),
      fetch(`/api/fnb/input-invoices/einvoices?${einvParams.toString()}`, { cache: 'no-store' }).catch(() => null),
    ]);
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      throw new Error(json.error || `HTTP ${resp.status}`);
    }

    gInputInvRaw = Array.isArray(json.data) ? json.data : [];
    gInputInvLoadedOnce = true;
    gInputInvLoadedKey = loadKey;

    if (einvResp && einvResp.ok) {
      const einvJson = await einvResp.json();
      if (einvJson && einvJson.success) {
        gEinvoicesRaw = Array.isArray(einvJson.data) ? einvJson.data : [];
        gEinvoicesSummary = einvJson.summary || gEinvoicesSummary;
      } else {
        gEinvoicesRaw = [];
        if (etbody) etbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-rose-500">Lỗi tải HĐĐT: ${esc(einvJson?.error || 'Không xác định')}</td></tr>`;
      }
    } else if (einvResp) {
      gEinvoicesRaw = [];
      if (etbody) etbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-rose-500">Không thể tải danh sách HĐĐT (HTTP ${einvResp.status}). Vui lòng bấm Tải lại.</td></tr>`;
    }

    renderEinvoiceQuickStatsPills();

    // Update unposted badge on button
    const badge = document.getElementById('inInvUnpostedBadge');
    if (badge) {
      const cnt = Number(gEinvoicesSummary.unposted_count || 0);
      badge.textContent = cnt.toLocaleString('vi-VN');
      badge.classList.toggle('hidden', cnt <= 0);
      badge.title = `${cnt} hóa đơn điện tử từ TCT chưa hạch toán thành Chứng từ mua hàng`;
    }

    // Populate category & supplier filter selects
    populateFacets(json.facets || { categories: [], suppliers: [] });

    // Update sync hint
    const hint = document.getElementById('inInvSyncHint');
    if (hint) {
      const latest = json.summary?.latest_updated_at;
      const siteBadge = site === 'ALL' ? 'Toàn chuỗi (MISA)' : `Site ${site}`;
      const rangeBadge = fromDate && toDate ? `Kỳ: ${fmtDateVi(fromDate)} – ${fmtDateVi(toDate)}` : 'Toàn bộ thời gian';
      const einvNote = gEinvoicesSummary.total_einvoices > 0
        ? ` • TCT: ${gEinvoicesSummary.total_einvoices} HĐĐT (${gEinvoicesSummary.unposted_count} chưa hạch toán)`
        : '';
      hint.textContent = latest
        ? `${siteBadge} • ${rangeBadge}${einvNote} • Đồng bộ: ${String(latest).slice(0, 16).replace('T', ' ')}`
        : `${siteBadge} • ${rangeBadge}${einvNote}`;
    }

    applyInputInvoiceFilters();
  } catch (err: any) {
    const msg = `Lỗi tải hóa đơn đầu vào: ${err?.message || 'Không xác định'}`;
    if (tbody) tbody.innerHTML = `<tr><td colspan="13" class="p-8 text-center text-rose-500">${esc(msg)}</td></tr>`;
    if (vtbody) vtbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-rose-500">${esc(msg)}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-rose-500 bg-white dark:bg-white/3 rounded-2xl border border-rose-200">${esc(msg)}</div>`;
    if (typeof (window as any).showToast === 'function') (window as any).showToast(msg, 'error');
  }
}

function populateFacets(facets: { categories?: Array<{ code: string; name: string }>; suppliers?: Array<{ code: string; name: string }> }): void {
  const catSel = document.getElementById('inInvCategorySelect') as HTMLSelectElement | null;
  if (catSel) {
    const prev = catSel.value;
    const cats = facets.categories || [];
    catSel.innerHTML =
      `<option value="">Tất cả loại hàng</option>` +
      cats.map(c => `<option value="${esc(c.code)}">${esc(c.code)}${c.name && c.name !== c.code ? ' - ' + esc(c.name) : ''}</option>`).join('') +
      `<option value="UNCAT">Chưa phân nhóm</option>`;
    if (prev && Array.from(catSel.options).some(o => o.value === prev)) catSel.value = prev;
  }

  const supSel = document.getElementById('inInvSupplierSelect') as HTMLSelectElement | null;
  if (supSel) {
    const prev = supSel.value;
    const sups = facets.suppliers || [];
    supSel.innerHTML =
      `<option value="">Tất cả nhà cung cấp (${sups.length})</option>` +
      sups.map(s => `<option value="${esc(s.code)}">${esc(s.name)} (${esc(s.code)})</option>`).join('');
    if (prev && Array.from(supSel.options).some(o => o.value === prev)) supSel.value = prev;
  }
}

export function applyInputInvoiceFilters(): void {
  const q = ((document.getElementById('inInvSearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  const cat = ((document.getElementById('inInvCategorySelect') as HTMLSelectElement | null)?.value || '').trim();
  const sup = ((document.getElementById('inInvSupplierSelect') as HTMLSelectElement | null)?.value || '').trim().toUpperCase();
  const invStatus = ((document.getElementById('inInvStatusSelect') as HTMLSelectElement | null)?.value || 'ALL').trim();
  const poRecon = ((document.getElementById('inInvPoReconSelect') as HTMLSelectElement | null)?.value || 'ALL').trim();

  gInputInvFiltered = gInputInvRaw.filter(r => {
    const hasInv = Boolean((r.inv_no || '').trim());
    if (invStatus === 'HAS_INV' && !hasInv) return false;
    if (invStatus === 'NO_INV' && hasInv) return false;

    if (poRecon === 'DIFF' && !isPoLineDiff(r)) return false;
    if (poRecon === 'MATCHED_OK' && (!r.po_matched || isPoLineDiff(r))) return false;
    if (poRecon === 'NO_PO' && r.po_matched) return false;

    if (cat === 'UNCAT') {
      if ((r.inventory_item_category_code || '').trim() !== '') return false;
    } else if (cat) {
      if ((r.inventory_item_category_code || '').trim().toUpperCase() !== cat.toUpperCase()) return false;
    }
    if (sup && (r.account_object_code || '').trim().toUpperCase() !== sup) return false;
    if (q) {
      const hay = [
        r.inv_no, r.refno, r.stock_code, r.stock_name,
        r.account_object_code, r.account_object_name,
        r.inventory_item_code, r.inventory_item_name,
        r.inventory_item_category_code, r.inventory_item_category_name,
        r.description, r.journal_memo
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Build grouped vouchers view
  const map = new Map<string, GroupedVoucher>();
  for (const r of gInputInvFiltered) {
    const key = r.refid || r.refno || r.purchase_ledger_id;
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        refno: r.refno || '—',
        inv_no: r.inv_no || '',
        inv_series: r.inv_series || '',
        doc_date: getEffectiveDate(r),
        stock_codes: [],
        stock_names: [],
        supplier_code: r.account_object_code || '',
        supplier_name: r.account_object_name || '—',
        tax_code: r.identification_number || '',
        journal_memo: r.journal_memo || '',
        lines: [],
        total_qty: 0,
        total_purchase: 0,
        total_vat: 0,
        total_discount: 0,
        total_grand: 0,
      };
      map.set(key, g);
    }
    g.lines.push(r);
    const sc = (r.stock_code || '').trim().toUpperCase();
    if (sc && !g.stock_codes.includes(sc)) {
      g.stock_codes.push(sc);
      g.stock_names.push(r.stock_name || sc);
    }
    const pa = Number(r.purchase_amount || 0);
    const va = Number(r.vat_amount || 0);
    const da = Number(r.discount_amount || 0);
    g.total_qty += Number(r.purchase_quantity || 0);
    g.total_purchase += pa;
    g.total_vat += va;
    g.total_discount += da;
    g.total_grand += pa + va - da;
  }
  gInputInvGrouped = Array.from(map.values()).sort((a, b) => (b.doc_date || '').localeCompare(a.doc_date || '') || b.refno.localeCompare(a.refno));

  // Filter e-invoices (TCT / MISA meInvoice)
  const einvStatus = ((document.getElementById('inInvEinvStatusSelect') as HTMLSelectElement | null)?.value || 'UNPOSTED').trim();
  gEinvoicesFiltered = gEinvoicesRaw.filter(e => {
    const isPosted = Number(e.is_posted) === 1;
    if (einvStatus === 'UNPOSTED' && isPosted) return false;
    if (einvStatus === 'POSTED' && !isPosted) return false;
    if (einvStatus === 'HINT' && (isPosted || !e.hint_refno)) return false;
    if (q) {
      const hay = [
        e.invoice_no, e.template_no_series, e.series,
        e.seller_name, e.seller_tax_code,
        e.matched_refnos, e.matched_stocks, e.hint_refno, e.hint_stocks
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  renderEinvoiceQuickStatsPills();
  updateKpis();
  gInputInvPage = 1;
  renderInputInvoicesPage();
}

function updateKpis(): void {
  const setTxt = (id: string, val: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  if (gInputInvView === 'einvoices') {
    const list = gEinvoicesFiltered;
    let sumNoVat = 0;
    let sumVat = 0;
    let sumGrand = 0;
    let sumItems = 0;
    let unposted = 0;
    let hintCnt = 0;
    for (const e of list) {
      sumNoVat += Number(e.total_amount_without_vat || 0);
      sumVat += Number(e.total_vat_amount || 0);
      sumGrand += Number(e.total_amount || 0);
      sumItems += Number(e.item_count || 0);
      if (Number(e.is_posted) !== 1) {
        unposted++;
        if (e.hint_refno) hintCnt++;
      }
    }
    setTxt('inInvKpiVouchers', list.length.toLocaleString('vi-VN'));
    setTxt('inInvKpiVouchersSub', `${unposted} chưa hạch toán${hintCnt > 0 ? ` • ${hintCnt} gợi ý khớp CT` : ''} / ${gEinvoicesSummary.total_einvoices} tổng HĐĐT`);
    setTxt('inInvKpiItems', sumItems.toLocaleString('vi-VN'));
    setTxt('inInvKpiItemsSub', `Tổng dòng hàng trên ${list.length} HĐĐT`);
    setTxt('inInvKpiPurchase', fmtMoney(sumNoVat));
    setTxt('inInvKpiGrand', fmtMoney(sumGrand));
    setTxt('inInvKpiVatSub', `Gồm VAT: ${fmtMoney(sumVat)}`);
    setTxt('inInvRowCount', list.length.toLocaleString('vi-VN'));
    return;
  }

  const rows = gInputInvFiltered;
  const voucherCount = gInputInvGrouped.length;
  const invSet = new Set(rows.map(r => r.inv_no).filter(Boolean));
  const itemSet = new Set(rows.map(r => r.inventory_item_code).filter(Boolean));
  let sumPurchase = 0;
  let sumVat = 0;
  let sumDiscount = 0;
  for (const r of rows) {
    sumPurchase += Number(r.purchase_amount || 0);
    sumVat += Number(r.vat_amount || 0);
    sumDiscount += Number(r.discount_amount || 0);
  }
  const sumGrand = sumPurchase + sumVat - sumDiscount;

  const missingInvVouchers = gInputInvGrouped.filter(g => !g.inv_no).length;
  const poDiffLines = rows.filter(isPoLineDiff).length;

  setTxt('inInvKpiVouchers', voucherCount.toLocaleString('vi-VN'));
  setTxt('inInvKpiVouchersSub', `${invSet.size.toLocaleString('vi-VN')} có HĐ • ${missingInvVouchers.toLocaleString('vi-VN')} chưa có số HĐ`);
  setTxt('inInvKpiItems', rows.length.toLocaleString('vi-VN'));
  setTxt('inInvKpiItemsSub', `${itemSet.size.toLocaleString('vi-VN')} mã hàng${poDiffLines > 0 ? ` • ${poDiffLines} dòng lệch PO` : ''}`);
  setTxt('inInvKpiPurchase', fmtMoney(sumPurchase));
  setTxt('inInvKpiGrand', fmtMoney(sumGrand));
  setTxt('inInvKpiVatSub', `Gồm VAT: ${fmtMoney(sumVat)}`);
  setTxt('inInvRowCount', gInputInvView === 'items' ? rows.length.toLocaleString('vi-VN') : voucherCount.toLocaleString('vi-VN'));
}

export function renderInputInvoicesPage(): void {
  const totalCount = gInputInvView === 'items'
    ? gInputInvFiltered.length
    : gInputInvView === 'vouchers'
      ? gInputInvGrouped.length
      : gEinvoicesFiltered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / gInputInvPageSize));
  if (gInputInvPage > totalPages) gInputInvPage = totalPages;
  const startIdx = (gInputInvPage - 1) * gInputInvPageSize;
  const endIdx = Math.min(startIdx + gInputInvPageSize, totalCount);

  const countEl = document.getElementById('inInvRowCount');
  if (countEl) countEl.textContent = totalCount.toLocaleString('vi-VN');

  const pageInfo = document.getElementById('inInvPageInfo');
  if (pageInfo) {
    pageInfo.textContent = totalCount > 0
      ? `Hiển thị ${startIdx + 1}–${endIdx} / ${totalCount.toLocaleString('vi-VN')} (Trang ${gInputInvPage}/${totalPages})`
      : 'Không có dữ liệu';
  }
  const prevBtn = document.getElementById('inInvPrevBtn') as HTMLButtonElement | null;
  const nextBtn = document.getElementById('inInvNextBtn') as HTMLButtonElement | null;
  if (prevBtn) prevBtn.disabled = gInputInvPage <= 1;
  if (nextBtn) nextBtn.disabled = gInputInvPage >= totalPages;

  if (gInputInvView === 'items') {
    renderItemsView(gInputInvFiltered.slice(startIdx, endIdx), startIdx);
  } else if (gInputInvView === 'vouchers') {
    renderVouchersView(gInputInvGrouped.slice(startIdx, endIdx), startIdx);
  } else {
    renderEinvoicesView(gEinvoicesFiltered.slice(startIdx, endIdx), startIdx);
  }

  if (typeof (window as any).lucide !== 'undefined' && (window as any).lucide.createIcons) {
    (window as any).lucide.createIcons();
  }
}

function renderItemsView(slice: InputInvoiceLine[], startIdx: number): void {
  const tbody = document.getElementById('inInvItemsTbody');
  const mob = document.getElementById('inInvMobileCards');

  if (!slice.length) {
    const emptyMsg = 'Không có dòng hàng hóa đơn đầu vào nào khớp bộ lọc hiện tại.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="13" class="p-8 text-center text-gray-400">${emptyMsg}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-gray-400 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">${emptyMsg}</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = slice.map((r, i) => {
      const pa = Number(r.purchase_amount || 0);
      const va = Number(r.vat_amount || 0);
      const da = Number(r.discount_amount || 0);
      const grand = pa + va - da;
      const docDate = getEffectiveDate(r);
      return `
        <tr class="hover:bg-gray-50/80 dark:hover:bg-white/[0.03] transition-colors">
          <td class="text-center text-xs text-gray-400 num">${startIdx + i + 1}</td>
          <td class="text-center text-xs font-medium whitespace-nowrap num">${fmtDateVi(docDate)}</td>
          <td class="whitespace-nowrap">
            <button type="button" onclick="openInputInvoiceDetailModal('${esc(r.refid || r.refno)}')" class="text-left group">
              <div class="font-mono text-xs font-bold text-brand-600 dark:text-brand-400 group-hover:underline">${esc(r.inv_no ? 'HĐ ' + r.inv_no : r.refno)}</div>
              <div class="text-[11px] text-gray-400 font-mono">${esc(r.refno || '')}${r.inv_series ? ' • ' + esc(r.inv_series) : ''}</div>
            </button>
          </td>
          <td class="whitespace-nowrap">${getSiteBadge(r.stock_code, r.stock_name)}</td>
          <td class="max-w-[200px]">
            <div class="text-xs font-medium text-gray-800 dark:text-gray-200 truncate" title="${esc(r.account_object_name)}">${esc(r.account_object_name || '—')}</div>
            <div class="text-[11px] text-gray-400 font-mono">${esc(r.account_object_code || '')}</div>
          </td>
          <td class="max-w-[240px]">
            <div class="text-xs font-semibold text-gray-900 dark:text-white line-clamp-2" title="${esc(r.inventory_item_name || r.description)}">${esc(r.inventory_item_name || r.description || '—')}</div>
            <div class="text-[11px] text-gray-400 font-mono">${esc(r.inventory_item_code || '')}</div>
          </td>
          <td class="whitespace-nowrap">${getCatBadge(r.inventory_item_category_code, r.inventory_item_category_name)}</td>
          <td class="text-center text-xs text-gray-600 dark:text-gray-300">${esc(r.unit_name || '—')}</td>
          <td class="text-right font-semibold text-xs num">${fmtNum(r.purchase_quantity)}</td>
          <td class="text-right text-xs text-gray-600 dark:text-gray-300 num price-col">${fmtMoney(r.unit_price)}</td>
          <td class="text-right text-xs font-medium text-gray-800 dark:text-gray-200 num price-col">${fmtMoney(pa)}</td>
          <td class="text-right text-xs font-bold text-emerald-700 dark:text-emerald-400 num price-col" title="VAT: ${fmtMoney(va)}">${fmtMoney(grand)}</td>
          <td class="text-center whitespace-nowrap">${getPoReconBadge(r)}</td>
        </tr>
      `;
    }).join('');
  }

  if (mob) {
    mob.innerHTML = slice.map(r => {
      const pa = Number(r.purchase_amount || 0);
      const va = Number(r.vat_amount || 0);
      const grand = pa + va - Number(r.discount_amount || 0);
      return `
        <div class="bg-white dark:bg-white/[0.03] rounded-2xl border border-gray-200 dark:border-gray-800 p-3.5 space-y-2 shadow-theme-xs">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs font-bold text-gray-900 dark:text-white leading-snug">${esc(r.inventory_item_name || r.description || '—')}</div>
              <div class="text-[11px] text-gray-400 font-mono mt-0.5">${esc(r.inventory_item_code || '')} • ${fmtDateVi(getEffectiveDate(r))}</div>
            </div>
            <div class="shrink-0 flex flex-col items-end gap-1">
              ${getSiteBadge(r.stock_code, r.stock_name)}
              ${getCatBadge(r.inventory_item_category_code, r.inventory_item_category_name)}
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
            <span class="truncate">NCC: <span class="font-medium text-gray-700 dark:text-gray-300">${esc(r.account_object_name || '—')}</span></span>
            <span class="shrink-0">${getPoReconBadge(r)}</span>
          </div>
          <div class="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-800 text-xs">
            <button type="button" onclick="openInputInvoiceDetailModal('${esc(r.refid || r.refno)}')" class="font-mono font-semibold text-brand-600 dark:text-brand-400">
              ${esc(r.inv_no ? 'HĐ ' + r.inv_no : r.refno)}
            </button>
            <div class="text-right num">
              <span class="text-gray-500">${fmtNum(r.purchase_quantity)} ${esc(r.unit_name || '')} × ${fmtMoney(r.unit_price)} = </span>
              <span class="font-bold text-emerald-700 dark:text-emerald-400">${fmtMoney(grand)}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }
}

function renderVouchersView(slice: GroupedVoucher[], startIdx: number): void {
  const tbody = document.getElementById('inInvVouchersTbody');
  const mob = document.getElementById('inInvMobileCards');

  if (!slice.length) {
    const emptyMsg = 'Không có hóa đơn / chứng từ nào khớp bộ lọc hiện tại.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-gray-400">${emptyMsg}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-gray-400 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">${emptyMsg}</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = slice.map((g, i) => `
      <tr class="hover:bg-gray-50/80 dark:hover:bg-white/[0.03] transition-colors">
        <td class="text-center text-xs text-gray-400 num">${startIdx + i + 1}</td>
        <td class="text-center text-xs font-medium whitespace-nowrap num">${fmtDateVi(g.doc_date)}</td>
        <td class="whitespace-nowrap">
          <div class="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">${esc(g.inv_no ? 'HĐ ' + g.inv_no : 'Chưa có số HĐ')}</div>
          <div class="text-[11px] text-gray-400 font-mono">${esc(g.refno)}${g.inv_series ? ' • ' + esc(g.inv_series) : ''}</div>
        </td>
        <td>
          <div class="flex flex-wrap gap-1">
            ${g.stock_codes.length ? g.stock_codes.map((sc, idx) => getSiteBadge(sc, g.stock_names[idx])).join('') : getSiteBadge('', '')}
          </div>
        </td>
        <td class="max-w-[240px]">
          <div class="text-xs font-semibold text-gray-900 dark:text-white truncate" title="${esc(g.supplier_name)}">${esc(g.supplier_name)}</div>
          <div class="text-[11px] text-gray-400 font-mono">${esc(g.supplier_code)}${g.tax_code ? ' • MST: ' + esc(g.tax_code) : ''}</div>
        </td>
        <td class="text-center text-xs font-semibold num">${g.lines.length} dòng</td>
        <td class="text-right text-xs font-medium num price-col">${fmtMoney(g.total_purchase)}</td>
        <td class="text-right text-xs text-gray-600 dark:text-gray-300 num price-col">${fmtMoney(g.total_vat)}</td>
        <td class="text-right whitespace-nowrap">
          <div class="flex items-center justify-end gap-2">
            <span class="text-xs font-bold text-emerald-700 dark:text-emerald-400 num price-col">${fmtMoney(g.total_grand)}</span>
            <button type="button" onclick="openInputInvoiceDetailModal('${esc(g.key)}')" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 dark:hover:bg-brand-900/60 text-brand-700 dark:text-brand-300 text-xs font-semibold transition-colors">
              <i data-lucide="eye" class="w-3.5 h-3.5"></i> Chi tiết
            </button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  if (mob) {
    mob.innerHTML = slice.map(g => `
      <div class="bg-white dark:bg-white/[0.03] rounded-2xl border border-gray-200 dark:border-gray-800 p-3.5 space-y-2 shadow-theme-xs">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">${esc(g.inv_no ? 'HĐ ' + g.inv_no : g.refno)} • ${fmtDateVi(g.doc_date)}</div>
            <div class="text-xs font-semibold text-gray-900 dark:text-white mt-0.5">${esc(g.supplier_name)}</div>
          </div>
          <div class="flex flex-wrap gap-1 justify-end">${g.stock_codes.length ? g.stock_codes.map(sc => getSiteBadge(sc, sc)).join('') : getSiteBadge('', '')}</div>
        </div>
        <div class="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-800 text-xs">
          <span class="text-gray-500">${g.lines.length} mặt hàng • VAT ${fmtMoney(g.total_vat)}</span>
          <button type="button" onclick="openInputInvoiceDetailModal('${esc(g.key)}')" class="font-bold text-emerald-700 dark:text-emerald-400 underline">
            ${fmtMoney(g.total_grand)} →
          </button>
        </div>
      </div>
    `).join('');
  }
}

export function openInputInvoiceDetailModal(voucherKey: string): void {
  const g = gInputInvGrouped.find(v => v.key === voucherKey || v.refno === voucherKey);
  if (!g) return;

  const modal = document.getElementById('modalInputInvoiceDetail');
  const titleEl = document.getElementById('inInvModalTitle');
  const subEl = document.getElementById('inInvModalSub');
  const bodyEl = document.getElementById('inInvModalBody');
  if (!modal || !bodyEl) return;

  if (titleEl) {
    titleEl.textContent = `${g.inv_no ? 'Hóa đơn số ' + g.inv_no : 'Chứng từ ' + g.refno} (${g.refno})`;
  }
  if (subEl) {
    subEl.textContent = `Ngày: ${fmtDateVi(g.doc_date)} • NCC: ${g.supplier_name}${g.tax_code ? ' (MST ' + g.tax_code + ')' : ''} • Kho: ${g.stock_codes.join(', ') || 'Dịch vụ/Chung'}`;
  }

  bodyEl.innerHTML = `
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
      <div class="p-3 rounded-xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200/70 dark:border-gray-800">
        <div class="text-[11px] text-gray-500">Số mặt hàng</div>
        <div class="text-base font-bold text-gray-900 dark:text-white num">${g.lines.length} dòng</div>
      </div>
      <div class="p-3 rounded-xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200/70 dark:border-gray-800">
        <div class="text-[11px] text-gray-500">Tiền hàng chưa VAT</div>
        <div class="text-base font-bold text-gray-900 dark:text-white num">${fmtMoney(g.total_purchase)}</div>
      </div>
      <div class="p-3 rounded-xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200/70 dark:border-gray-800">
        <div class="text-[11px] text-gray-500">Thuế GTGT (VAT)</div>
        <div class="text-base font-bold text-amber-600 dark:text-amber-400 num">${fmtMoney(g.total_vat)}</div>
      </div>
      <div class="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
        <div class="text-[11px] text-emerald-700 dark:text-emerald-300">Tổng thanh toán</div>
        <div class="text-base font-bold text-emerald-700 dark:text-emerald-400 num">${fmtMoney(g.total_grand)}</div>
      </div>
    </div>
    ${g.journal_memo ? `<div class="mb-3 px-3 py-2 rounded-lg bg-blue-50/60 dark:bg-blue-950/30 text-xs text-blue-800 dark:text-blue-200 border border-blue-200/60 dark:border-blue-800/50"><strong>Diễn giải:</strong> ${esc(g.journal_memo)}</div>` : ''}
    <div class="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
      <table class="data-table w-full text-xs">
        <thead>
          <tr>
            <th class="text-center w-10">STT</th>
            <th class="w-24">Kho/Site</th>
            <th class="w-28">Mã hàng</th>
            <th class="min-w-[180px]">Tên hàng hóa</th>
            <th class="w-24">Loại</th>
            <th class="text-center w-16">ĐVT</th>
            <th class="text-right w-20">SL</th>
            <th class="text-right w-28">Đơn giá</th>
            <th class="text-right w-28">Tiền hàng</th>
            <th class="text-right w-24">VAT</th>
            <th class="text-right w-28">Tổng cộng</th>
            <th class="text-center w-36">Đối chiếu PO</th>
          </tr>
        </thead>
        <tbody>
          ${g.lines.map((l, idx) => {
            const pa = Number(l.purchase_amount || 0);
            const va = Number(l.vat_amount || 0);
            const grand = pa + va - Number(l.discount_amount || 0);
            return `
              <tr>
                <td class="text-center text-gray-400 num">${idx + 1}</td>
                <td>${getSiteBadge(l.stock_code, l.stock_name)}</td>
                <td class="font-mono text-gray-700 dark:text-gray-300">${esc(l.inventory_item_code || '—')}</td>
                <td class="font-medium text-gray-900 dark:text-white">${esc(l.inventory_item_name || l.description || '—')}</td>
                <td>${getCatBadge(l.inventory_item_category_code, l.inventory_item_category_name)}</td>
                <td class="text-center">${esc(l.unit_name || '—')}</td>
                <td class="text-right font-semibold num">${fmtNum(l.purchase_quantity)}</td>
                <td class="text-right num">${fmtMoney(l.unit_price)}</td>
                <td class="text-right font-medium num">${fmtMoney(pa)}</td>
                <td class="text-right text-gray-500 num">${fmtMoney(va)}</td>
                <td class="text-right font-bold text-emerald-700 dark:text-emerald-400 num">${fmtMoney(grand)}</td>
                <td class="text-center whitespace-nowrap">${getPoReconBadge(l)}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

export function closeInputInvoiceDetailModal(): void {
  const modal = document.getElementById('modalInputInvoiceDetail');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function getEinvoiceStatusBadge(e: MisaEinvoiceHeader): string {
  if (Number(e.is_posted) === 1) {
    const refInfo = [e.matched_refnos, e.matched_stocks ? `(${e.matched_stocks})` : ''].filter(Boolean).join(' ');
    return `<div class="space-y-0.5">
      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">✓ Đã hạch toán</span>
      ${refInfo ? `<div class="text-[11px] text-gray-500 font-mono truncate max-w-[200px]" title="${esc(refInfo)}">${esc(refInfo)}</div>` : ''}
    </div>`;
  }
  if (e.hint_refno) {
    const hintInfo = `${e.hint_refno}${e.hint_stocks ? ' (' + e.hint_stocks + ')' : ''}`;
    return `<div class="space-y-0.5">
      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60">Gợi ý khớp CT</span>
      <div class="text-[11px] text-sky-700 dark:text-sky-300 font-mono truncate max-w-[200px]" title="Khớp số tiền với chứng từ chưa gắn số HĐ: ${esc(hintInfo)}">${esc(hintInfo)}</div>
    </div>`;
  }
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">Chưa hạch toán</span>`;
}

function renderEinvoicesView(slice: MisaEinvoiceHeader[], startIdx: number): void {
  const tbody = document.getElementById('inInvEinvoicesTbody');
  const mob = document.getElementById('inInvMobileCards');

  if (!slice.length) {
    const emptyMsg = 'Không có hóa đơn điện tử nào khớp bộ lọc hiện tại.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="p-8 text-center text-gray-400">${emptyMsg}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-gray-400 bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">${emptyMsg}</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = slice.map((e, i) => {
      const misaHref = getEinvoiceMisaUrl(e);
      const pdfHref = getEinvoicePdfUrl(e);
      return `
      <tr class="hover:bg-gray-50/80 dark:hover:bg-white/[0.03] transition-colors">
        <td class="text-center text-xs text-gray-400 num">${startIdx + i + 1}</td>
        <td class="text-center text-xs font-medium whitespace-nowrap num">${fmtDateVi(e.invoice_date)}</td>
        <td class="whitespace-nowrap">
          <button type="button" onclick="openEinvoiceDetailModal('${esc(e.invoice_id)}')" class="text-left group">
            <div class="font-mono text-xs font-bold text-brand-600 dark:text-brand-400 group-hover:underline">HĐ ${esc(e.invoice_no || '—')}</div>
            <div class="text-[11px] text-gray-400 font-mono">${esc(e.template_no_series || e.series || '')}</div>
          </button>
        </td>
        <td class="max-w-[260px]">
          <div class="text-xs font-semibold text-gray-900 dark:text-white truncate" title="${esc(e.seller_name)}">${esc(e.seller_name || '—')}</div>
          <div class="text-[11px] text-gray-400 font-mono">MST: ${esc(e.seller_tax_code || '—')}</div>
        </td>
        <td class="text-center">
          <button type="button" onclick="openEinvoiceDetailModal('${esc(e.invoice_id)}')" class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 hover:bg-brand-50 hover:text-brand-700 dark:bg-gray-800 dark:text-gray-200 transition-colors num">${Number(e.item_count || 0)} dòng</button>
        </td>
        <td class="text-right text-xs font-medium text-gray-800 dark:text-gray-200 num price-col">${fmtMoney(e.total_amount_without_vat)}</td>
        <td class="text-right text-xs text-gray-500 dark:text-gray-400 num price-col">${fmtMoney(e.total_vat_amount)}</td>
        <td class="text-right text-xs font-bold text-emerald-700 dark:text-emerald-400 num price-col">${fmtMoney(e.total_amount)}</td>
        <td>${getEinvoiceStatusBadge(e)}</td>
        <td class="text-center whitespace-nowrap">
          <div class="inline-flex items-center gap-1">
            <button type="button" onclick="openEinvoiceDetailModal('${esc(e.invoice_id)}')" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-950/60 dark:text-brand-300 border border-brand-200/70 dark:border-brand-800/60 transition-colors" title="Xem chi tiết hóa đơn">
              <i data-lucide="eye" class="w-3.5 h-3.5"></i> Xem
            </button>
            ${pdfHref ? `<a href="${esc(pdfHref)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60 transition-colors" title="Xem tờ hóa đơn PDF gốc (không cần đăng nhập MISA)"><i data-lucide="file-text" class="w-3.5 h-3.5"></i> PDF</a>` : ''}
            <a href="${esc(misaHref)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 transition-colors" title="Mở trực tiếp hóa đơn này trên MISA meInvoice">
              <i data-lucide="external-link" class="w-3.5 h-3.5"></i> MISA
            </a>
          </div>
        </td>
      </tr>
    `;
    }).join('');
  }

  if (mob) {
    mob.innerHTML = slice.map(e => {
      const misaHref = getEinvoiceMisaUrl(e);
      const pdfHref = getEinvoicePdfUrl(e);
      return `
      <div onclick="openEinvoiceDetailModal('${esc(e.invoice_id)}')" class="cursor-pointer bg-white dark:bg-white/[0.03] rounded-2xl border border-gray-200/80 dark:border-gray-800 p-3.5 shadow-theme-xs space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">HĐ ${esc(e.invoice_no || '—')} <span class="text-gray-400 font-normal">${esc(e.template_no_series || '')}</span></div>
            <div class="text-[11px] text-gray-400">${fmtDateVi(e.invoice_date)} • ${Number(e.item_count || 0)} dòng hàng</div>
          </div>
          ${getEinvoiceStatusBadge(e)}
        </div>
        <div class="text-xs font-semibold text-gray-900 dark:text-white">${esc(e.seller_name || '—')}</div>
        <div class="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-800 text-xs">
          <span class="text-gray-500 font-mono">MST: ${esc(e.seller_tax_code || '—')}</span>
          <span class="font-bold text-emerald-700 dark:text-emerald-400 num price-col">${fmtMoney(e.total_amount)}</span>
        </div>
        <div class="flex items-center justify-end gap-1.5 pt-1">
          <button type="button" onclick="event.stopPropagation(); openEinvoiceDetailModal('${esc(e.invoice_id)}')" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 border border-brand-200/70">
            <i data-lucide="eye" class="w-3.5 h-3.5"></i> Xem
          </button>
          ${pdfHref ? `<a href="${esc(pdfHref)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200/80"><i data-lucide="file-text" class="w-3.5 h-3.5"></i> Xem PDF</a>` : ''}
          <a href="${esc(misaHref)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80">
            <i data-lucide="external-link" class="w-3.5 h-3.5"></i> MISA
          </a>
        </div>
      </div>
    `;
    }).join('');
  }
}

export async function saveEinvoiceMisaLink(invoiceId: string): Promise<void> {
  const w = window as any;
  const input = document.getElementById('inInvMisaLinkInput') as HTMLInputElement | null;
  const btn = document.getElementById('inInvMisaLinkSaveBtn') as HTMLButtonElement | null;
  if (!input) return;

  const url = input.value.trim();
  if (url && !/^https?:\/\/\S+$/i.test(url)) {
    if (typeof w.showToast === 'function') w.showToast('Đường link phải bắt đầu bằng http:// hoặc https://', 'warning');
    return;
  }

  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = 'Đang lưu...';
  }

  try {
    const resp = await fetch('/api/fnb/input-invoices/einvoice-link', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: invoiceId, misa_url: url }),
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      throw new Error(json.error || `HTTP ${resp.status}`);
    }

    const target = gEinvoicesRaw.find(x => x.invoice_id === invoiceId);
    if (target) target.misa_url = url;

    const openLink = document.getElementById('inInvMisaOpenAnchor') as HTMLAnchorElement | null;
    if (openLink) {
      openLink.href = url || DEFAULT_MISA_INVOICE_LIST_URL;
      openLink.textContent = url ? 'Mở hóa đơn trên MISA ↗' : 'Mở DS Hóa đơn MISA ↗';
    }

    renderInputInvoicesPage();
    if (typeof w.showToast === 'function') {
      w.showToast(url ? 'Đã lưu đường link hóa đơn trên MISA!' : 'Đã gỡ đường link riêng của hóa đơn.', 'success');
    }
  } catch (err: any) {
    if (typeof w.showToast === 'function') w.showToast('Lỗi lưu link MISA: ' + (err?.message || 'Không xác định'), 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

export async function openEinvoiceDetailModal(invoiceId: string): Promise<void> {
  const e = gEinvoicesRaw.find(x => x.invoice_id === invoiceId);
  if (!e) return;
  const modal = document.getElementById('modalInputInvoiceDetail');
  const title = document.getElementById('inInvModalTitle');
  const sub = document.getElementById('inInvModalSub');
  const body = document.getElementById('inInvModalBody');
  if (!modal || !title || !sub || !body) return;

  title.textContent = `HĐĐT số ${e.invoice_no || '—'}${e.template_no_series ? ' • ' + e.template_no_series : ''}`;
  sub.textContent = `Ngày HĐ: ${fmtDateVi(e.invoice_date)} • ${e.seller_name || '—'} (MST: ${e.seller_tax_code || '—'})`;

  const misaHref = getEinvoiceMisaUrl(e);
  const pdfHref = getEinvoicePdfUrl(e);
  const voucherHref = e.matched_refid ? `https://actapp.misa.vn/app/PU/PUVoucher/${encodeURIComponent(e.matched_refid)}` : '';

  const headerHtml = `
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
      <div class="p-3 rounded-xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200/70 dark:border-gray-800">
        <div class="text-[11px] uppercase tracking-wider text-gray-400 font-semibold">Nhà cung cấp (trên HĐĐT)</div>
        <div class="text-sm font-bold text-gray-900 dark:text-white mt-0.5">${esc(e.seller_name || '—')}</div>
        <div class="text-xs text-gray-500 font-mono mt-0.5">MST: ${esc(e.seller_tax_code || '—')}</div>
      </div>
      <div class="p-3 rounded-xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200/70 dark:border-gray-800">
        <div class="text-[11px] uppercase tracking-wider text-gray-400 font-semibold">Trạng thái hạch toán MISA</div>
        <div class="mt-1">${getEinvoiceStatusBadge(e)}</div>
      </div>
      <div class="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
        <div class="text-[11px] uppercase tracking-wider text-emerald-700 dark:text-emerald-400 font-semibold">Tổng thanh toán HĐĐT</div>
        <div class="text-lg font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 num">${fmtMoney(e.total_amount)}</div>
        <div class="text-xs text-gray-600 dark:text-gray-400 mt-0.5 num">Tiền hàng: ${fmtMoney(e.total_amount_without_vat)} • VAT: ${fmtMoney(e.total_vat_amount)}</div>
      </div>
    </div>

    <div class="p-3.5 rounded-xl bg-brand-50/50 dark:bg-brand-950/20 border border-brand-200/70 dark:border-brand-800/50 mb-4 space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
          <i data-lucide="link-2" class="w-4 h-4 text-brand-600 dark:text-brand-400"></i>
          <span>Bản thể hiện PDF &amp; Đường link trên MISA</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${pdfHref ? `<a href="${esc(pdfHref)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors"><i data-lucide="file-text" class="w-3.5 h-3.5"></i> Xem PDF hóa đơn gốc ↗</a>` : ''}
          <a id="inInvMisaOpenAnchor" href="${esc(misaHref)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700 transition-colors">
            Mở hóa đơn trên MISA ↗
          </a>
          ${voucherHref ? `<a href="${esc(voucherHref)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors">Mở CT ${esc(e.matched_refnos || '')} trên MISA ↗</a>` : ''}
        </div>
      </div>
      <div class="flex flex-col sm:flex-row gap-2">
        <input type="url" id="inInvMisaLinkInput" value="${esc(misaHref)}" placeholder="Đường link hóa đơn trên MISA (tự động gắn từ meInvoice)" class="input flex-1 text-xs h-9 min-h-[36px] max-h-[36px]">
        <button type="button" id="inInvMisaLinkSaveBtn" onclick="saveEinvoiceMisaLink('${esc(e.invoice_id)}')" class="btn btn-secondary h-9 px-3.5 text-xs shrink-0">
          Lưu link
        </button>
      </div>
    </div>

    <div id="inInvEinvModalItems" class="p-6 text-center text-xs text-gray-400">Đang tải chi tiết dòng hàng trên hóa đơn điện tử...</div>
  `;
  body.innerHTML = headerHtml;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  if (typeof (window as any).lucide !== 'undefined' && (window as any).lucide.createIcons) {
    (window as any).lucide.createIcons();
  }

  try {
    const resp = await fetch(`/api/fnb/input-invoices/einvoice-items?invoice_id=${encodeURIComponent(invoiceId)}`, { cache: 'no-store' });
    const json = await resp.json();
    const items: MisaEinvoiceItem[] = (resp.ok && json.success && Array.isArray(json.data)) ? json.data : [];
    const wrap = document.getElementById('inInvEinvModalItems');
    if (!wrap) return;
    if (!items.length) {
      wrap.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">Hóa đơn này chưa có dữ liệu chi tiết dòng hàng.</div>`;
      return;
    }
    wrap.className = 'overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800';
    wrap.innerHTML = `
      <table class="data-table text-xs">
        <thead>
          <tr>
            <th class="text-center w-10">#</th>
            <th class="min-w-[240px]">Tên hàng hóa / dịch vụ (theo HĐĐT)</th>
            <th class="text-center w-16">ĐVT</th>
            <th class="text-right w-20">SL</th>
            <th class="text-right w-28">Đơn giá</th>
            <th class="text-right w-28">Tiền hàng</th>
            <th class="text-right w-24">VAT</th>
            <th class="text-right w-32">Tổng cộng</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it, idx) => `
            <tr>
              <td class="text-center text-gray-400 num">${it.line_number || idx + 1}</td>
              <td class="font-medium text-gray-900 dark:text-white">${esc(it.item_name || '—')}</td>
              <td class="text-center">${esc(it.unit_name || '—')}</td>
              <td class="text-right font-semibold num">${fmtNum(it.quantity)}</td>
              <td class="text-right num">${fmtMoney(it.unit_price)}</td>
              <td class="text-right font-medium num">${fmtMoney(it.amount_without_vat)}</td>
              <td class="text-right text-gray-500 num">${fmtMoney(it.vat_amount)}</td>
              <td class="text-right font-bold text-emerald-700 dark:text-emerald-400 num">${fmtMoney(it.amount)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (err: any) {
    const wrap = document.getElementById('inInvEinvModalItems');
    if (wrap) wrap.innerHTML = `<div class="p-6 text-center text-xs text-rose-500">Lỗi tải chi tiết HĐĐT: ${esc(err?.message || 'Không xác định')}</div>`;
  }
}

export function changeInputInvoicesPage(delta: number): void {
  gInputInvPage = Math.max(1, gInputInvPage + delta);
  renderInputInvoicesPage();
}

export function changeInputInvoicesPageSize(size: number): void {
  gInputInvPageSize = Math.max(10, Number(size) || 50);
  gInputInvPage = 1;
  renderInputInvoicesPage();
}

export function resetInputInvoiceFilters(): void {
  const ids = ['inInvSearchInput', 'inInvCategorySelect', 'inInvSupplierSelect'];
  ids.forEach(id => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    if (el) el.value = '';
  });
  const stEl = document.getElementById('inInvStatusSelect') as HTMLSelectElement | null;
  if (stEl) stEl.value = 'ALL';
  const poEl = document.getElementById('inInvPoReconSelect') as HTMLSelectElement | null;
  if (poEl) poEl.value = 'ALL';
  const einvEl = document.getElementById('inInvEinvStatusSelect') as HTMLSelectElement | null;
  if (einvEl) einvEl.value = 'UNPOSTED';
  applyInputInvoiceFilters();
}

interface InvoiceSummaryExportRow {
  doc_date: string;
  refno: string;
  inv_no: string;
  inv_series: string;
  stock_codes: string;
  supplier_code: string;
  supplier_name: string;
  tax_code: string;
  item_count: number;
  amount_without_vat: number;
  vat_amount: number;
  grand_amount: number;
  note: string;
}

function getPoReconPlainText(r: InputInvoiceLine): string {
  if (!r.po_matched) return 'Không qua PO';
  const qd = Number(r.qty_diff || 0);
  const pd = Number(r.price_diff || 0);
  const hasQDiff = Math.abs(qd) > 0.001;
  const hasPDiff = Math.abs(pd) > 10;
  if (!hasQDiff && !hasPDiff) return 'Khớp PO';
  const parts: string[] = [];
  if (hasQDiff) parts.push(`SL ${qd > 0 ? '+' : ''}${fmtNum(qd)}`);
  if (hasPDiff) parts.push(`Giá ${pd > 0 ? '+' : ''}${Math.round(pd).toLocaleString('vi-VN')}₫`);
  return parts.join(' • ');
}

function buildInvoiceSummaryExcelJsSheet(
  wb: any,
  sheetName: string,
  title: string,
  subtitle: string,
  summaryRows: InvoiceSummaryExportRow[]
): void {
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 4 }] });

  ws.mergeCells('A1:N1');
  ws.getCell('A1').value = title;
  ws.getCell('A1').font = { name: 'Aptos', size: 14, bold: true, color: { argb: 'FF1F4E79' } };
  ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 26;

  ws.mergeCells('A2:N2');
  ws.getCell('A2').value = subtitle;
  ws.getCell('A2').font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF555555' } };
  ws.getCell('A2').alignment = { horizontal: 'center' };

  const headers = [
    'STT', 'Ngày HĐ/CT', 'Số CT', 'Số Hóa Đơn', 'Ký Hiệu', 'Kho / Site',
    'Mã NCC', 'Tên Nhà Cung Cấp', 'MST NCC', 'Số Mặt Hàng',
    'Tiền Hàng', 'Thuế VAT', 'Tổng Thanh Toán', 'Trạng Thái / Ghi Chú'
  ];

  const headerRow = ws.getRow(4);
  headerRow.values = headers;
  headerRow.height = 24;
  headerRow.eachCell((cell: any) => {
    cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
  });

  let sumItems = 0;
  let sumNoVat = 0;
  let sumVat = 0;
  let sumGrand = 0;

  summaryRows.forEach((r, idx) => {
    sumItems += Number(r.item_count || 0);
    sumNoVat += Number(r.amount_without_vat || 0);
    sumVat += Number(r.vat_amount || 0);
    sumGrand += Number(r.grand_amount || 0);

    const row = ws.addRow([
      idx + 1,
      fmtDateVi(r.doc_date),
      r.refno,
      r.inv_no,
      r.inv_series,
      r.stock_codes,
      r.supplier_code,
      r.supplier_name,
      r.tax_code,
      Number(r.item_count || 0),
      Number(r.amount_without_vat || 0),
      Number(r.vat_amount || 0),
      Number(r.grand_amount || 0),
      r.note,
    ]);
    row.eachCell((cell: any, col: number) => {
      cell.font = { name: 'Aptos', size: 10 };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      };
      if (col >= 10 && col <= 13) {
        cell.alignment = { horizontal: 'right' };
        cell.numFmt = '#,##0';
      } else if ([1, 2, 3, 4, 5, 6, 7, 9].includes(col)) {
        cell.alignment = { horizontal: 'center' };
      }
    });
  });

  const totRow = ws.addRow(['', 'TỔNG CỘNG', '', '', '', '', '', '', '', sumItems, sumNoVat, sumVat, sumGrand, '']);
  totRow.eachCell((cell: any, col: number) => {
    cell.font = { name: 'Aptos', size: 11, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
    if (col >= 10 && col <= 13) {
      cell.alignment = { horizontal: 'right' };
      cell.numFmt = '#,##0';
    }
  });

  ws.columns = [
    { width: 6 }, { width: 13 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 14 },
    { width: 12 }, { width: 34 }, { width: 15 }, { width: 12 },
    { width: 16 }, { width: 15 }, { width: 17 }, { width: 30 },
  ];
  ws.autoFilter = { from: 'A4', to: `N${summaryRows.length + 4}` };
}

function buildInvoiceSummaryXlsxRows(summaryRows: InvoiceSummaryExportRow[]): Record<string, any>[] {
  return summaryRows.map((r, i) => ({
    STT: i + 1,
    'Ngày HĐ/CT': fmtDateVi(r.doc_date),
    'Số CT': r.refno,
    'Số Hóa Đơn': r.inv_no,
    'Ký Hiệu': r.inv_series,
    'Kho / Site': r.stock_codes,
    'Mã NCC': r.supplier_code,
    'Tên Nhà Cung Cấp': r.supplier_name,
    'MST NCC': r.tax_code,
    'Số Mặt Hàng': Number(r.item_count || 0),
    'Tiền Hàng': Number(r.amount_without_vat || 0),
    'Thuế VAT': Number(r.vat_amount || 0),
    'Tổng Thanh Toán': Number(r.grand_amount || 0),
    'Trạng Thái / Ghi Chú': r.note,
  }));
}

async function downloadExcelJsWorkbook(wb: any, fileName: string): Promise<void> {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportInputInvoicesToExcel(): Promise<void> {
  const w = window as any;
  const today = new Date().toISOString().slice(0, 10);

  // 1. Chế độ HĐĐT (TCT): xuất 2 sheet (Theo_HoaDon_TCT giống template Theo_HoaDon + ChiTiet_HangHoa_TCT)
  if (gInputInvView === 'einvoices') {
    const list = gEinvoicesFiltered;
    if (!list.length) {
      if (typeof w.showToast === 'function') w.showToast('Không có dữ liệu HĐĐT để xuất Excel!', 'warning');
      return;
    }
    const fileName = `A.Kitchen_HDDT_TCT_${today}.xlsx`;
    const invMap = new Map<string, MisaEinvoiceHeader>();
    list.forEach(e => invMap.set(e.invoice_id, e));

    const summaryRows: InvoiceSummaryExportRow[] = list.map(e => {
      const isPosted = Number(e.is_posted) === 1;
      return {
        doc_date: e.invoice_date || '',
        refno: isPosted ? (e.matched_refnos || '') : (e.hint_refno || ''),
        inv_no: e.invoice_no || '',
        inv_series: e.template_no_series || e.series || '',
        stock_codes: isPosted ? (e.matched_stocks || 'Dịch vụ/Chung') : (e.hint_stocks || ''),
        supplier_code: '',
        supplier_name: e.seller_name || '',
        tax_code: e.seller_tax_code || '',
        item_count: Number(e.item_count || 0),
        amount_without_vat: Number(e.total_amount_without_vat || 0),
        vat_amount: Number(e.total_vat_amount || 0),
        grand_amount: Number(e.total_amount || 0),
        note: isPosted
          ? `Đã hạch toán (${e.matched_refnos || ''})`
          : e.hint_refno
            ? `Gợi ý khớp CT chưa gắn số HĐ (${e.hint_refno})`
            : 'Chưa hạch toán',
      };
    });

    try {
      // Tải chi tiết dòng hàng cho các HĐĐT trong kỳ đang chọn
      const range = typeof getGlobalDateRange === 'function' ? getGlobalDateRange() : { startDate: '', endDate: '' };
      const fromDate = String(range?.startDate || '').trim().slice(0, 10);
      const toDate = String(range?.endDate || '').trim().slice(0, 10);
      const qParams = new URLSearchParams();
      if (fromDate) qParams.set('from', fromDate);
      if (toDate) qParams.set('to', toDate);

      let einvItems: MisaEinvoiceItem[] = [];
      try {
        const dResp = await fetch(`/api/fnb/input-invoices/einvoice-items?${qParams.toString()}`, { cache: 'no-store' });
        if (dResp.ok) {
          const dJson = await dResp.json();
          if (dJson?.success && Array.isArray(dJson.data)) {
            einvItems = (dJson.data as MisaEinvoiceItem[]).filter(it => it.invoice_id && invMap.has(it.invoice_id));
          }
        }
      } catch {
        // Fallback: vẫn xuất được sheet tổng hợp nếu không tải được chi tiết
      }

      if (typeof w.ExcelJS !== 'undefined') {
        const wb = new w.ExcelJS.Workbook();
        // Sheet 1: Tổng hợp theo hóa đơn (cùng template 14 cột với Theo_HoaDon)
        buildInvoiceSummaryExcelJsSheet(
          wb,
          'Theo_HoaDon_TCT',
          'BÁO CÁO HÓA ĐƠN ĐIỆN TỬ ĐẦU VÀO (TỔNG CỤC THUẾ / MISA)',
          `Ngày xuất: ${fmtDateVi(today)} • Tổng số hóa đơn: ${summaryRows.length.toLocaleString('vi-VN')} • Tổng dòng hàng: ${einvItems.length.toLocaleString('vi-VN')}`,
          summaryRows
        );

        // Sheet 2: Chi tiết từng dòng hàng hóa trên HĐĐT
        const ws = wb.addWorksheet('ChiTiet_HangHoa_TCT', { views: [{ state: 'frozen', ySplit: 4 }] });
        ws.mergeCells('A1:P1');
        ws.getCell('A1').value = 'CHI TIẾT HÀNG HÓA / DỊCH VỤ TRÊN HÓA ĐƠN ĐIỆN TỬ (TCT / MISA)';
        ws.getCell('A1').font = { name: 'Aptos', size: 14, bold: true, color: { argb: 'FF1F4E79' } };
        ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
        ws.getRow(1).height = 26;

        ws.mergeCells('A2:P2');
        ws.getCell('A2').value = `Ngày xuất: ${fmtDateVi(today)} • Tổng dòng hàng: ${einvItems.length.toLocaleString('vi-VN')} • Thuộc ${summaryRows.length.toLocaleString('vi-VN')} hóa đơn`;
        ws.getCell('A2').font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF555555' } };
        ws.getCell('A2').alignment = { horizontal: 'center' };

        const dHeaders = [
          'STT', 'Ngày HĐ', 'Số Hóa Đơn', 'Ký Hiệu', 'MST NCC', 'Tên Nhà Cung Cấp',
          'Dòng', 'Mã Hàng (HĐĐT)', 'Tên Hàng Hóa / Dịch Vụ', 'ĐVT',
          'Số Lượng', 'Đơn Giá', 'Tiền Hàng', 'Thuế Suất (%)', 'Thuế VAT', 'Tổng Thanh Toán'
        ];
        const hdrRow = ws.getRow(4);
        hdrRow.values = dHeaders;
        hdrRow.height = 24;
        hdrRow.eachCell((cell: any) => {
          cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
        });

        let sumP = 0, sumV = 0, sumG = 0;
        einvItems.forEach((it, idx) => {
          const hdr = it.invoice_id ? invMap.get(it.invoice_id) : undefined;
          const pa = Number(it.amount_without_vat || 0);
          const va = Number(it.vat_amount || 0);
          const grand = Number(it.amount || 0);
          sumP += pa; sumV += va; sumG += grand;
          const row = ws.addRow([
            idx + 1,
            fmtDateVi(it.invoice_date || hdr?.invoice_date),
            it.invoice_no || hdr?.invoice_no || '',
            it.template_no_series || hdr?.template_no_series || hdr?.series || '',
            it.seller_tax_code || hdr?.seller_tax_code || '',
            it.seller_name || hdr?.seller_name || '',
            Number(it.line_number || idx + 1),
            it.item_code || '',
            it.item_name || '',
            it.unit_name || '',
            Number(it.quantity || 0),
            Number(it.unit_price || 0),
            pa,
            Number(it.vat_rate || 0),
            va,
            grand,
          ]);
          row.eachCell((cell: any, col: number) => {
            cell.font = { name: 'Aptos', size: 10 };
            cell.border = { top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } }, left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } } };
            if (col >= 11 && col <= 16) {
              cell.alignment = { horizontal: 'right' };
              cell.numFmt = col === 11 ? '#,##0.###' : '#,##0';
            } else if ([1, 2, 3, 4, 5, 7, 8, 10].includes(col)) {
              cell.alignment = { horizontal: 'center' };
            }
          });
        });

        const totRow = ws.addRow(['', 'TỔNG CỘNG', '', '', '', '', '', '', '', '', '', '', sumP, '', sumV, sumG]);
        totRow.eachCell((cell: any, col: number) => {
          cell.font = { name: 'Aptos', size: 11, bold: true };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
          if (col === 13 || col === 15 || col === 16) {
            cell.alignment = { horizontal: 'right' };
            cell.numFmt = '#,##0';
          }
        });

        ws.columns = [
          { width: 6 }, { width: 12 }, { width: 13 }, { width: 12 }, { width: 15 }, { width: 32 },
          { width: 7 }, { width: 14 }, { width: 36 }, { width: 9 },
          { width: 11 }, { width: 14 }, { width: 15 }, { width: 12 }, { width: 14 }, { width: 16 },
        ];
        ws.autoFilter = { from: 'A4', to: `P${einvItems.length + 4}` };

        await downloadExcelJsWorkbook(wb, fileName);
        if (typeof w.showToast === 'function') w.showToast(`Đã xuất file Excel HĐĐT 2 sheet (Theo hóa đơn & Chi tiết): ${fileName}`, 'success');
        return;
      }
      if (typeof w.XLSX !== 'undefined') {
        const wb = w.XLSX.utils.book_new();
        const ws1 = w.XLSX.utils.json_to_sheet(buildInvoiceSummaryXlsxRows(summaryRows));
        w.XLSX.utils.book_append_sheet(wb, ws1, 'Theo_HoaDon_TCT');
        const detailRows = einvItems.map((it, idx) => {
          const hdr = it.invoice_id ? invMap.get(it.invoice_id) : undefined;
          return {
            STT: idx + 1,
            'Ngày HĐ': fmtDateVi(it.invoice_date || hdr?.invoice_date),
            'Số Hóa Đơn': it.invoice_no || hdr?.invoice_no || '',
            'Ký Hiệu': it.template_no_series || hdr?.template_no_series || '',
            'MST NCC': it.seller_tax_code || hdr?.seller_tax_code || '',
            'Tên Nhà Cung Cấp': it.seller_name || hdr?.seller_name || '',
            'Dòng': Number(it.line_number || idx + 1),
            'Mã Hàng (HĐĐT)': it.item_code || '',
            'Tên Hàng Hóa / Dịch Vụ': it.item_name || '',
            'ĐVT': it.unit_name || '',
            'Số Lượng': Number(it.quantity || 0),
            'Đơn Giá': Number(it.unit_price || 0),
            'Tiền Hàng': Number(it.amount_without_vat || 0),
            'Thuế Suất (%)': Number(it.vat_rate || 0),
            'Thuế VAT': Number(it.vat_amount || 0),
            'Tổng Thanh Toán': Number(it.amount || 0),
          };
        });
        const ws2 = w.XLSX.utils.json_to_sheet(detailRows);
        w.XLSX.utils.book_append_sheet(wb, ws2, 'ChiTiet_HangHoa_TCT');
        w.XLSX.writeFile(wb, fileName);
        if (typeof w.showToast === 'function') w.showToast(`Đã xuất file Excel HĐĐT 2 sheet (Theo hóa đơn & Chi tiết): ${fileName}`, 'success');
      }
    } catch (err: any) {
      if (typeof w.showToast === 'function') w.showToast('Lỗi xuất Excel: ' + (err?.message || 'Không xác định'), 'error');
    }
    return;
  }

  // 2. Chế độ Chứng từ mua hàng / Hóa đơn đầu vào: xuất 2 sheet (Theo_HoaDon + ChiTiet_HangHoa)
  const rows = gInputInvFiltered;
  const vouchers = gInputInvGrouped;
  if (!rows.length) {
    if (typeof w.showToast === 'function') w.showToast('Không có dữ liệu hóa đơn đầu vào để xuất Excel!', 'warning');
    return;
  }

  const site = getActiveHeaderSite();
  const siteLabel = site === 'ALL' ? 'TOÀN CHUỖI' : 'SITE ' + site;
  const fileName = `A.Kitchen_HoaDonDauVao_${site}_${today}.xlsx`;

  const voucherSummaryRows: InvoiceSummaryExportRow[] = vouchers.map(g => ({
    doc_date: g.doc_date,
    refno: g.refno === '—' ? '' : g.refno,
    inv_no: g.inv_no || '',
    inv_series: g.inv_series || '',
    stock_codes: g.stock_codes.length ? g.stock_codes.join(', ') : 'Dịch vụ/Chung',
    supplier_code: g.supplier_code || '',
    supplier_name: g.supplier_name === '—' ? '' : g.supplier_name,
    tax_code: g.tax_code || '',
    item_count: g.lines.length,
    amount_without_vat: g.total_purchase,
    vat_amount: g.total_vat,
    grand_amount: g.total_grand,
    note: g.inv_no ? (g.journal_memo || 'Đã có số HĐ') : (g.journal_memo ? `Chưa có số HĐ • ${g.journal_memo}` : 'Chưa có số HĐ'),
  }));

  try {
    if (typeof w.ExcelJS !== 'undefined') {
      const wb = new w.ExcelJS.Workbook();

      // Sheet 1: Tổng hợp theo hóa đơn / chứng từ
      buildInvoiceSummaryExcelJsSheet(
        wb,
        'Theo_HoaDon',
        `BÁO CÁO TỔNG HỢP HÓA ĐƠN ĐẦU VÀO (${siteLabel})`,
        `Ngày xuất: ${fmtDateVi(today)} • Tổng chứng từ/HĐ: ${vouchers.length.toLocaleString('vi-VN')} • Tổng dòng hàng: ${rows.length.toLocaleString('vi-VN')}`,
        voucherSummaryRows
      );

      // Sheet 2: Chi tiết từng mã hàng hóa
      const ws = wb.addWorksheet('ChiTiet_HangHoa', { views: [{ state: 'frozen', ySplit: 4 }] });

      ws.mergeCells('A1:S1');
      ws.getCell('A1').value = `CHI TIẾT HÀNG HÓA THEO HÓA ĐƠN ĐẦU VÀO (${siteLabel})`;
      ws.getCell('A1').font = { name: 'Aptos', size: 14, bold: true, color: { argb: 'FF1F4E79' } };
      ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 26;

      ws.mergeCells('A2:S2');
      ws.getCell('A2').value = `Ngày xuất: ${fmtDateVi(today)} • Tổng số dòng: ${rows.length.toLocaleString('vi-VN')} • Tổng chứng từ: ${vouchers.length.toLocaleString('vi-VN')}`;
      ws.getCell('A2').font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF555555' } };
      ws.getCell('A2').alignment = { horizontal: 'center' };

      const headers = [
        'STT', 'Ngày HĐ/CT', 'Số CT', 'Số Hóa Đơn', 'Ký Hiệu', 'Kho / Site',
        'Mã NCC', 'Tên Nhà Cung Cấp', 'Mã Hàng', 'Tên Hàng Hóa', 'Loại Hàng',
        'ĐVT', 'Số Lượng', 'Đơn Giá', 'Tiền Hàng', 'Thuế VAT', 'Tổng Thanh Toán',
        'Số PO', 'Đối Chiếu PO'
      ];

      const headerRow = ws.getRow(4);
      headerRow.values = headers;
      headerRow.height = 24;
      headerRow.eachCell((cell: any) => {
        cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
      });

      let sumP = 0, sumV = 0, sumG = 0;
      rows.forEach((r, idx) => {
        const pa = Number(r.purchase_amount || 0);
        const va = Number(r.vat_amount || 0);
        const grand = pa + va - Number(r.discount_amount || 0);
        sumP += pa; sumV += va; sumG += grand;
        const row = ws.addRow([
          idx + 1,
          fmtDateVi(getEffectiveDate(r)),
          r.refno || '',
          r.inv_no || '',
          r.inv_series || '',
          r.stock_code || 'Dịch vụ/Chung',
          r.account_object_code || '',
          r.account_object_name || '',
          r.inventory_item_code || '',
          r.inventory_item_name || r.description || '',
          r.inventory_item_category_code || '',
          r.unit_name || '',
          Number(r.purchase_quantity || 0),
          Number(r.unit_price || 0),
          pa,
          va,
          grand,
          r.po_number || '',
          getPoReconPlainText(r),
        ]);
        row.eachCell((cell: any, col: number) => {
          cell.font = { name: 'Aptos', size: 10 };
          cell.border = { top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } }, left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } } };
          if (col >= 13 && col <= 17) {
            cell.alignment = { horizontal: 'right' };
            cell.numFmt = col === 13 ? '#,##0.###' : '#,##0';
          } else if ([1, 2, 3, 4, 5, 6, 7, 9, 11, 12, 18, 19].includes(col)) {
            cell.alignment = { horizontal: 'center' };
          }
        });
      });

      const totRow = ws.addRow(['', 'TỔNG CỘNG', '', '', '', '', '', '', '', '', '', '', '', '', sumP, sumV, sumG, '', '']);
      totRow.eachCell((cell: any, col: number) => {
        cell.font = { name: 'Aptos', size: 11, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
        if (col >= 15 && col <= 17) {
          cell.alignment = { horizontal: 'right' };
          cell.numFmt = '#,##0';
        }
      });

      ws.columns = [
        { width: 6 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 10 }, { width: 12 },
        { width: 12 }, { width: 32 }, { width: 14 }, { width: 34 }, { width: 11 },
        { width: 9 }, { width: 11 }, { width: 14 }, { width: 15 }, { width: 14 }, { width: 16 },
        { width: 12 }, { width: 18 },
      ];
      ws.autoFilter = { from: 'A4', to: `S${rows.length + 4}` };

      await downloadExcelJsWorkbook(wb, fileName);
      if (typeof w.showToast === 'function') w.showToast(`Đã xuất file Excel 2 sheet (Theo hóa đơn & Chi tiết): ${fileName}`, 'success');
      return;
    }

    if (typeof w.XLSX !== 'undefined') {
      const wb = w.XLSX.utils.book_new();
      const wsSummary = w.XLSX.utils.json_to_sheet(buildInvoiceSummaryXlsxRows(voucherSummaryRows));
      w.XLSX.utils.book_append_sheet(wb, wsSummary, 'Theo_HoaDon');

      const detailData = rows.map((r, i) => ({
        STT: i + 1,
        'Ngày HĐ/CT': fmtDateVi(getEffectiveDate(r)),
        'Số CT': r.refno || '',
        'Số Hóa Đơn': r.inv_no || '',
        'Ký Hiệu': r.inv_series || '',
        'Kho / Site': r.stock_code || 'Dịch vụ/Chung',
        'Mã NCC': r.account_object_code || '',
        'Tên Nhà Cung Cấp': r.account_object_name || '',
        'Mã Hàng': r.inventory_item_code || '',
        'Tên Hàng Hóa': r.inventory_item_name || r.description || '',
        'Loại Hàng': r.inventory_item_category_code || '',
        'ĐVT': r.unit_name || '',
        'Số Lượng': Number(r.purchase_quantity || 0),
        'Đơn Giá': Number(r.unit_price || 0),
        'Tiền Hàng': Number(r.purchase_amount || 0),
        'Thuế VAT': Number(r.vat_amount || 0),
        'Tổng Thanh Toán': Number(r.purchase_amount || 0) + Number(r.vat_amount || 0) - Number(r.discount_amount || 0),
        'Số PO': r.po_number || '',
        'Đối Chiếu PO': getPoReconPlainText(r),
      }));
      const wsDetail = w.XLSX.utils.json_to_sheet(detailData);
      w.XLSX.utils.book_append_sheet(wb, wsDetail, 'ChiTiet_HangHoa');

      w.XLSX.writeFile(wb, fileName);
      if (typeof w.showToast === 'function') w.showToast(`Đã xuất file Excel 2 sheet (Theo hóa đơn & Chi tiết): ${fileName}`, 'success');
    }
  } catch (err: any) {
    if (typeof w.showToast === 'function') w.showToast('Lỗi xuất Excel: ' + (err?.message || 'Không xác định'), 'error');
  }
}

export function initInputInvoicesGlobals(): void {
  const w = window as any;
  w.loadInputInvoices = loadInputInvoices;
  w.applyInputInvoiceFilters = applyInputInvoiceFilters;
  w.selectEinvoiceStatusFilter = selectEinvoiceStatusFilter;
  w.switchInputInvoicesView = switchInputInvoicesView;
  w.openInputInvoiceDetailModal = openInputInvoiceDetailModal;
  w.openEinvoiceDetailModal = openEinvoiceDetailModal;
  w.saveEinvoiceMisaLink = saveEinvoiceMisaLink;
  w.closeInputInvoiceDetailModal = closeInputInvoiceDetailModal;
  w.changeInputInvoicesPage = changeInputInvoicesPage;
  w.changeInputInvoicesPageSize = changeInputInvoicesPageSize;
  w.resetInputInvoiceFilters = resetInputInvoiceFilters;
  w.exportInputInvoicesToExcel = exportInputInvoicesToExcel;
}

if (typeof window !== 'undefined') {
  initInputInvoicesGlobals();
}
