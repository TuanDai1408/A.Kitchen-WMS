/**
 * Universal Click-to-Sort Column Engine for All Data Tables
 * - Automatically attaches sort behavior to all data table <th> headers across tabs & modals.
 * - Supports full-dataset sorting across ALL pages for paginated tables via PaginatedSortAdapter.
 * - Respects custom onclick handlers, action columns, STT/# counter columns, checkbox columns, and print tables.
 * - Supports Vietnamese text collation, VN & ISO dates, VN/EN currency/numbers/percentages, and <input>/<select> cells.
 * - Uses a zero-text CSS indicator (<span class="ak-sort-ind">) so th.textContent remains untouched.
 */

export type SortDirection = 'none' | 'asc' | 'desc';

interface ParsedSortValue {
  kind: 'empty' | 'number' | 'date' | 'text';
  num: number;
  text: string;
}

export interface PaginatedSortAdapter<T = any> {
  tbodyId: string;
  getValue: (item: T, colIdx: number) => string | number | null | undefined;
  isNumericCol?: (colIdx: number) => boolean;
  isCodeCol?: (colIdx: number) => boolean;
  onSortChange: () => void;
}

interface ActiveSortState {
  colIdx: number;
  dir: SortDirection;
}

interface SortCacheEntry<T = any> {
  source: T[];
  sourceLength: number;
  colIdx: number;
  dir: SortDirection;
  sorted: T[];
}

const _selfSortingBodies = new WeakSet<HTMLTableSectionElement>();
const _observedBodies = new WeakSet<HTMLTableSectionElement>();

const _paginatedAdapters = new Map<string, PaginatedSortAdapter<any>>();
const _paginatedSortState = new Map<string, ActiveSortState | null>();
const _paginatedCache = new Map<string, SortCacheEntry<any>>();

const ACTION_HEADER_RE = /^(thao\s*tác|hành\s*động|tùy\s*chọn|chọn|action|actions|stt|#)$/i;
const SUMMARY_ROW_RE = /^(tổng(\s+cộng|\s+số|\s+hợp|\s+tiền)?|total)\b/i;

function syncPaginatedHeadersDom(tbodyId: string): void {
  const tbody = document.getElementById(tbodyId);
  const table = tbody?.closest('table') as HTMLTableElement | null;
  const headerRow = table?.tHead?.rows[0];
  if (!headerRow) return;

  const active = _paginatedSortState.get(tbodyId) || null;
  Array.from(headerRow.cells).forEach((cell, idx) => {
    if (cell.dataset.sortableCol !== '1') return;
    if (active && active.dir !== 'none' && active.colIdx === idx) {
      cell.dataset.sortDir = active.dir;
      cell.setAttribute('aria-sort', active.dir === 'asc' ? 'ascending' : 'descending');
    } else {
      cell.dataset.sortDir = 'none';
      cell.setAttribute('aria-sort', 'none');
    }
  });
}

export function registerPaginatedTableSort<T>(adapter: PaginatedSortAdapter<T>): void {
  _paginatedAdapters.set(adapter.tbodyId, adapter);
  if (typeof document !== 'undefined') {
    const tbody = document.getElementById(adapter.tbodyId) as HTMLTableSectionElement | null;
    const table = tbody?.closest('table') as HTMLTableElement | null;
    if (table) enhanceTableHeaders(table);
  }
}

export function resetPaginatedTableSort(tbodyId: string): void {
  _paginatedSortState.delete(tbodyId);
  _paginatedCache.delete(tbodyId);
  if (typeof document !== 'undefined') {
    const tbody = document.getElementById(tbodyId);
    const table = tbody?.closest('table') as HTMLTableElement | null;
    if (table) resetTableSortHeaders(table);
  }
}

export function getPaginatedTableSortState(tbodyId: string): ActiveSortState | null {
  return _paginatedSortState.get(tbodyId) || null;
}

export function setPaginatedTableSort(tbodyId: string, colIdx: number, dir: SortDirection): void {
  if (dir === 'none' || colIdx < 0) {
    _paginatedSortState.delete(tbodyId);
  } else {
    _paginatedSortState.set(tbodyId, { colIdx, dir });
  }
  _paginatedCache.delete(tbodyId);
  if (typeof document !== 'undefined') {
    syncPaginatedHeadersDom(tbodyId);
  }
}

export function applyPaginatedSort<T>(tbodyId: string, items: T[]): T[] {
  if (!items || items.length <= 1) return items;
  const adapter = _paginatedAdapters.get(tbodyId);
  const state = _paginatedSortState.get(tbodyId);
  if (!adapter || !state || state.dir === 'none' || state.colIdx < 0) {
    return items;
  }

  const cached = _paginatedCache.get(tbodyId);
  if (
    cached &&
    cached.source === items &&
    cached.sourceLength === items.length &&
    cached.colIdx === state.colIdx &&
    cached.dir === state.dir
  ) {
    return cached.sorted;
  }

  const colIdx = state.colIdx;
  const dir = state.dir === 'desc' ? 'desc' : 'asc';
  const headerCell = (typeof document !== 'undefined')
    ? (document.getElementById(tbodyId)?.closest('table') as HTMLTableElement | null)?.tHead?.rows[0]?.cells[colIdx]
    : undefined;

  const isNumericCol = adapter.isNumericCol
    ? adapter.isNumericCol(colIdx)
    : Boolean(headerCell?.classList.contains('col-num'));
  const isCodeCol = adapter.isCodeCol
    ? adapter.isCodeCol(colIdx)
    : Boolean(headerCell?.classList.contains('col-code'));

  const keyed = items.map((item, idx) => {
    const rawVal = adapter.getValue(item, colIdx);
    return {
      item,
      origIdx: idx,
      parsed: parseUnknownSortValue(rawVal, isNumericCol, isCodeCol)
    };
  });

  keyed.sort((a, b) => {
    const cmp = compareParsedValues(a.parsed, b.parsed, dir);
    return cmp !== 0 ? cmp : a.origIdx - b.origIdx;
  });

  const sorted = keyed.map(k => k.item);
  _paginatedCache.set(tbodyId, {
    source: items,
    sourceLength: items.length,
    colIdx,
    dir,
    sorted
  });
  return sorted;
}

function isTableEligible(table: HTMLTableElement): boolean {
  if (
    table.dataset.noSort === 'true' ||
    table.classList.contains('no-sort') ||
    table.classList.contains('meal-table') ||
    table.classList.contains('sig-table')
  ) {
    return false;
  }
  const thead = table.tHead;
  if (!thead || thead.rows.length !== 1) return false;
  const headerCells = Array.from(thead.rows[0].cells);
  if (headerCells.length < 2) return false;
  if (headerCells.some(c => c.colSpan > 1 || c.rowSpan > 1)) return false;
  if (!table.tBodies || table.tBodies.length === 0) return false;
  return true;
}

function isHeaderCellSortable(th: HTMLTableCellElement): boolean {
  if (th.tagName !== 'TH') return false;
  if (th.dataset.noSort === 'true' || th.classList.contains('no-sort')) return false;
  if (th.hasAttribute('onclick')) return false;
  if (th.classList.contains('col-actions')) return false;
  if (th.querySelector('input[type="checkbox"], input[type="radio"]')) return false;
  const label = (th.textContent || '').replace(/\s+/g, ' ').trim();
  if (!label || ACTION_HEADER_RE.test(label)) return false;
  return true;
}

function ensureSortIndicator(th: HTMLTableCellElement): void {
  if (th.querySelector(':scope > .ak-sort-ind')) return;
  const ind = document.createElement('span');
  ind.className = 'ak-sort-ind';
  ind.setAttribute('aria-hidden', 'true');
  th.appendChild(ind);
}

function resetTableSortHeaders(table: HTMLTableElement): void {
  const headerRow = table.tHead?.rows[0];
  if (!headerRow) return;
  Array.from(headerRow.cells).forEach((cell) => {
    if (cell.dataset.sortableCol === '1') {
      cell.dataset.sortDir = 'none';
      cell.setAttribute('aria-sort', 'none');
    }
  });
}

function observeBodyMutations(tbody: HTMLTableSectionElement, table: HTMLTableElement): void {
  if (_observedBodies.has(tbody)) return;
  _observedBodies.add(tbody);
  const bodyObserver = new MutationObserver(() => {
    if (_selfSortingBodies.has(tbody)) return;
    // Paginated tables manage full-dataset sort across page navigation/filtering explicitly
    if (tbody.id && _paginatedAdapters.has(tbody.id)) {
      syncPaginatedHeadersDom(tbody.id);
      return;
    }
    // External script re-rendered non-paginated tbody: clear old original-order stamps & reset sort indicator
    Array.from(tbody.rows).forEach((tr) => {
      delete tr.dataset.akOrigIdx;
    });
    resetTableSortHeaders(table);
  });
  bodyObserver.observe(tbody, { childList: true });
}

function enhanceTableHeaders(table: HTMLTableElement): void {
  if (!isTableEligible(table)) return;
  const headerRow = table.tHead?.rows[0];
  if (!headerRow) return;

  Array.from(headerRow.cells).forEach((th) => {
    if (!isHeaderCellSortable(th)) return;
    if (th.dataset.sortableCol !== '1') {
      th.dataset.sortableCol = '1';
      if (!th.dataset.sortDir) th.dataset.sortDir = 'none';
      if (!th.hasAttribute('aria-sort')) th.setAttribute('aria-sort', 'none');
      if (!th.getAttribute('title')) th.setAttribute('title', 'Bấm để sắp xếp cột này');
    }
    ensureSortIndicator(th);
  });

  const tbody = table.tBodies[0];
  if (tbody) {
    observeBodyMutations(tbody, table);
    if (tbody.id && _paginatedAdapters.has(tbody.id)) {
      syncPaginatedHeadersDom(tbody.id);
    }
  }
}

export function enhanceAllTables(root: ParentNode = document): void {
  const tables = root.querySelectorAll<HTMLTableElement>('table');
  tables.forEach((table) => {
    enhanceTableHeaders(table);
  });
}

function extractCellRawText(cell: HTMLTableCellElement): string {
  if (cell.dataset.sortValue !== undefined) {
    return cell.dataset.sortValue.trim();
  }
  const input = cell.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea'
  );
  if (input) {
    if (input.tagName === 'SELECT') {
      const sel = input as HTMLSelectElement;
      const opt = sel.options[sel.selectedIndex];
      const txt = opt ? opt.text : sel.value;
      if (txt && txt.trim()) return txt.trim();
    } else if (input.value !== undefined) {
      const val = String(input.value).trim();
      if (val) return val;
    }
  }
  return (cell.textContent || '').replace(/\s+/g, ' ').trim();
}

function parseDateValue(raw: string): number | null {
  // DD/MM/YYYY [HH:mm[:ss]] or DD-MM-YYYY
  let m = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const hh = parseInt(m[4] || '0', 10);
      const mm = parseInt(m[5] || '0', 10);
      const ss = parseInt(m[6] || '0', 10);
      return Date.UTC(year, month - 1, day, hh, mm, ss);
    }
  }

  // YYYY-MM-DD [THH:mm[:ss]] or YYYY/MM/DD
  m = raw.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m && raw.length <= 25) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const hh = parseInt(m[4] || '0', 10);
      const mm = parseInt(m[5] || '0', 10);
      const ss = parseInt(m[6] || '0', 10);
      return Date.UTC(year, month - 1, day, hh, mm, ss);
    }
  }
  return null;
}

function parseNumericValue(raw: string, preferNumeric: boolean): number | null {
  // Strip common VN/WMS units & currency markers at edges
  let cleaned = raw
    .replace(/\((?:cận date|hết hạn|quá hạn)[^)]*\)/gi, '')
    .replace(/(?:vnđ|vnd|đ|₫|%|kg|gr|gam|g|lít|lit|ml|l|cái|hộp|gói|thùng|chai|lon|suất|phần|ngày|giờ|h)\b/gi, '')
    .replace(/[đ₫%]/g, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned) return null;

  // Keep leading-zero SKU/postal codes (e.g. "00123") as text unless explicitly numeric column
  if (!preferNumeric && /^0\d+$/.test(cleaned)) {
    return null;
  }

  // Vietnamese thousand-dot format: 1.250.000 or -1.250.000,50
  if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    const num = Number(cleaned.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(num) ? num : null;
  }

  // Comma-thousand format: 1,250,000 or 1,250,000.50
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned.replace(/,/g, ''));
    return Number.isFinite(num) ? num : null;
  }

  // Vietnamese decimal comma: 12,5
  if (/^[+-]?\d+,\d{1,4}$/.test(cleaned)) {
    const num = Number(cleaned.replace(',', '.'));
    return Number.isFinite(num) ? num : null;
  }

  // Plain integer or decimal
  if (/^[+-]?\d+(\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  return null;
}

function parseUnknownSortValue(
  rawVal: string | number | null | undefined,
  isNumericCol: boolean,
  isCodeCol: boolean
): ParsedSortValue {
  if (rawVal === null || rawVal === undefined) {
    return { kind: 'empty', num: 0, text: '' };
  }
  if (typeof rawVal === 'number') {
    if (!Number.isFinite(rawVal)) return { kind: 'empty', num: 0, text: '' };
    return { kind: 'number', num: rawVal, text: String(rawVal) };
  }
  return parseSortValue(String(rawVal).trim(), isNumericCol, isCodeCol);
}

function parseSortValue(raw: string, isNumericCol: boolean, isCodeCol: boolean): ParsedSortValue {
  if (!raw || raw === '—' || raw === '-' || raw === '--' || raw === '---' || /^n\/a$/i.test(raw)) {
    return { kind: 'empty', num: 0, text: '' };
  }

  const dateTs = parseDateValue(raw);
  if (dateTs !== null) {
    return { kind: 'date', num: dateTs, text: raw };
  }

  if (!isCodeCol || isNumericCol) {
    const numVal = parseNumericValue(raw, isNumericCol);
    if (numVal !== null) {
      return { kind: 'number', num: numVal, text: raw };
    }
  }

  return { kind: 'text', num: 0, text: raw.toLowerCase() };
}

function isPinnedSummaryRow(row: HTMLTableRowElement): boolean {
  if (row.classList.contains('total-row') || row.dataset.sortPin === 'bottom') return true;
  const cells = Array.from(row.cells);
  if (cells.some(c => c.colSpan > 1)) return true;
  const firstText = (cells[0]?.textContent || '').replace(/\s+/g, ' ').trim();
  const secondText = (cells[1]?.textContent || '').replace(/\s+/g, ' ').trim();
  if (SUMMARY_ROW_RE.test(firstText) || SUMMARY_ROW_RE.test(secondText)) return true;
  return false;
}

function compareParsedValues(a: ParsedSortValue, b: ParsedSortValue, dir: 'asc' | 'desc'): number {
  if (a.kind === 'empty' && b.kind === 'empty') return 0;
  if (a.kind === 'empty') return 1; // Always push empty values to bottom
  if (b.kind === 'empty') return -1;

  const mult = dir === 'asc' ? 1 : -1;

  if ((a.kind === 'number' || a.kind === 'date') && (b.kind === 'number' || b.kind === 'date')) {
    if (a.num !== b.num) return (a.num - b.num) * mult;
  }

  return a.text.localeCompare(b.text, 'vi', { numeric: true, sensitivity: 'base' }) * mult;
}

function sortTableByHeader(th: HTMLTableCellElement): void {
  const headerRow = th.parentElement as HTMLTableRowElement | null;
  const thead = headerRow?.parentElement as HTMLTableSectionElement | null;
  const table = thead?.parentElement as HTMLTableElement | null;
  if (!table || !headerRow || !isTableEligible(table)) return;

  const tbody = table.tBodies[0];
  if (!tbody) return;

  const colIdx = Array.from(headerRow.cells).indexOf(th);
  if (colIdx < 0) return;

  // Paginated tables sort their full dataset across all pages
  const paginatedAdapter = tbody.id ? _paginatedAdapters.get(tbody.id) : undefined;
  if (paginatedAdapter) {
    const allRows = Array.from(tbody.rows);
    if (allRows.length === 0) return;
    if (allRows.length === 1 && allRows[0].cells.length === 1 && allRows[0].cells[0].colSpan > 1) {
      return;
    }

    const activeState = _paginatedSortState.get(tbody.id);
    const curDir: SortDirection =
      activeState && activeState.colIdx === colIdx
        ? activeState.dir
        : ((th.dataset.sortDir as SortDirection) || 'none');
    const nextDir: SortDirection = curDir === 'none' ? 'asc' : curDir === 'asc' ? 'desc' : 'none';

    setPaginatedTableSort(tbody.id, nextDir === 'none' ? -1 : colIdx, nextDir);
    paginatedAdapter.onSortChange();
    return;
  }

  // Non-paginated tables: sort DOM rows directly
  const allRows = Array.from(tbody.rows);
  if (allRows.length <= 1) return;
  if (allRows.length === 1 && allRows[0].cells.length === 1 && allRows[0].cells[0].colSpan > 1) {
    return;
  }

  const curDir = (th.dataset.sortDir as SortDirection) || 'none';
  const nextDir: SortDirection = curDir === 'none' ? 'asc' : curDir === 'asc' ? 'desc' : 'none';

  // Reset sibling headers
  Array.from(headerRow.cells).forEach((cell) => {
    if (cell !== th && cell.dataset.sortableCol === '1') {
      cell.dataset.sortDir = 'none';
      cell.setAttribute('aria-sort', 'none');
    }
  });

  th.dataset.sortDir = nextDir;
  th.setAttribute(
    'aria-sort',
    nextDir === 'asc' ? 'ascending' : nextDir === 'desc' ? 'descending' : 'none'
  );

  const dataRows: HTMLTableRowElement[] = [];
  const pinnedRows: HTMLTableRowElement[] = [];

  allRows.forEach((row, idx) => {
    if (row.dataset.akOrigIdx === undefined) {
      row.dataset.akOrigIdx = String(idx);
    }
    if (isPinnedSummaryRow(row)) {
      pinnedRows.push(row);
    } else {
      dataRows.push(row);
    }
  });

  if (dataRows.length <= 1) return;

  if (nextDir === 'none') {
    dataRows.sort((r1, r2) => Number(r1.dataset.akOrigIdx || 0) - Number(r2.dataset.akOrigIdx || 0));
  } else {
    const isNumericCol = th.classList.contains('col-num');
    const isCodeCol = th.classList.contains('col-code');
    const keyed = dataRows.map((row) => {
      const cell = row.cells[colIdx] as HTMLTableCellElement | undefined;
      const raw = cell ? extractCellRawText(cell) : '';
      return {
        row,
        parsed: parseSortValue(raw, isNumericCol, isCodeCol),
        origIdx: Number(row.dataset.akOrigIdx || 0)
      };
    });

    keyed.sort((a, b) => {
      const cmp = compareParsedValues(a.parsed, b.parsed, nextDir);
      return cmp !== 0 ? cmp : a.origIdx - b.origIdx;
    });

    for (let i = 0; i < keyed.length; i++) {
      dataRows[i] = keyed[i].row;
    }
  }

  _selfSortingBodies.add(tbody);
  try {
    const frag = document.createDocumentFragment();
    dataRows.forEach((r) => frag.appendChild(r));
    pinnedRows.forEach((r) => frag.appendChild(r));
    tbody.appendChild(frag);
  } finally {
    queueMicrotask(() => _selfSortingBodies.delete(tbody));
  }
}

export function initGlobalTableSort(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as any;
  if (w._akTableSortInitialized) return;
  w._akTableSortInitialized = true;

  enhanceAllTables();

  let rafPending = false;
  const observer = new MutationObserver((mutations) => {
    // Ignore our own sort indicator insertions
    const hasRelevantAddedNodes = mutations.some((m) =>
      Array.from(m.addedNodes).some(
        (n) => n instanceof HTMLElement && !n.classList.contains('ak-sort-ind')
      )
    );
    if (!hasRelevantAddedNodes || rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      enhanceAllTables();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  document.addEventListener('click', (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('input, select, textarea, button, a')) return;
    const th = target.closest('th[data-sortable-col="1"]') as HTMLTableCellElement | null;
    if (!th) return;
    sortTableByHeader(th);
  });

  w.enhanceAllTables = enhanceAllTables;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGlobalTableSort);
  } else {
    initGlobalTableSort();
  }
}
