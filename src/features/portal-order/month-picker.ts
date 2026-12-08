/**
 * Visual Vietnamese Month Picker Popover (4x3 grid + ‹/› quick step + presets)
 * Designed for clarity, aesthetics, and ease of use on both Desktop and Mobile.
 */

export interface MonthPickerConfig {
  id: 'order' | 'hs';
  inputId: string;
  labelId: string;
  popoverId: string;
  allowAll?: boolean;
  onChange: (newVal: string) => void;
}

const gPickerViewYear: Record<string, number> = {};
const gPickerConfigs: Record<string, MonthPickerConfig> = {};
let gOutsideListenerBound = false;

function fmtYM(year: number, monthIndex0: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
}

export function registerMonthPicker(cfg: MonthPickerConfig): void {
  gPickerConfigs[cfg.id] = cfg;
  if (!gOutsideListenerBound && typeof document !== 'undefined') {
    gOutsideListenerBound = true;
    const closeAllPopovers = () => {
      Object.values(gPickerConfigs).forEach(c => {
        document.getElementById(c.popoverId)?.classList.add('hidden');
      });
    };
    document.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      Object.values(gPickerConfigs).forEach(c => {
        const pop = document.getElementById(c.popoverId);
        if (!pop || pop.classList.contains('hidden')) return;
        const wrap = document.querySelector(`[data-month-picker-wrap="${c.id}"]`);
        if (!pop.contains(target) && (!wrap || !wrap.contains(target))) {
          pop.classList.add('hidden');
        }
      });
    });
    window.addEventListener('resize', closeAllPopovers);
    window.addEventListener('scroll', closeAllPopovers, true);
  }
}

export function syncVisualMonthPicker(id: 'order' | 'hs', valueOverride?: string): void {
  const cfg = gPickerConfigs[id];
  if (!cfg) return;
  const input = document.getElementById(cfg.inputId) as HTMLInputElement | null;
  const labelEl = document.getElementById(cfg.labelId);
  const val = (valueOverride !== undefined ? valueOverride : (input?.value || '')).trim();

  if (input && input.value !== val) input.value = val;

  if (labelEl) {
    if (!val && cfg.allowAll) {
      labelEl.textContent = 'Tất cả các tháng';
    } else if (val && val.includes('-')) {
      const [yr, mo] = val.split('-');
      labelEl.textContent = `Tháng ${mo} / ${yr}`;
    } else {
      const now = new Date();
      labelEl.textContent = `Tháng ${String(now.getMonth() + 1).padStart(2, '0')} / ${now.getFullYear()}`;
    }
  }

  if (val && val.includes('-')) {
    const yr = Number(val.split('-')[0]);
    if (Number.isFinite(yr) && yr > 2000) {
      gPickerViewYear[id] = yr;
    }
  } else if (!gPickerViewYear[id]) {
    gPickerViewYear[id] = new Date().getFullYear();
  }

  const pop = document.getElementById(cfg.popoverId);
  if (pop && !pop.classList.contains('hidden')) {
    renderMonthPickerPopover(id);
  }
}

export function toggleMonthPickerPopover(id: 'order' | 'hs', ev?: Event): void {
  if (ev) ev.stopPropagation();
  const cfg = gPickerConfigs[id];
  if (!cfg) return;

  // Close other popovers first
  Object.values(gPickerConfigs).forEach(c => {
    if (c.id !== id) {
      document.getElementById(c.popoverId)?.classList.add('hidden');
    }
  });

  const pop = document.getElementById(cfg.popoverId);
  if (!pop) return;

  const isHidden = pop.classList.contains('hidden');
  if (isHidden) {
    const input = document.getElementById(cfg.inputId) as HTMLInputElement | null;
    const val = (input?.value || '').trim();
    gPickerViewYear[id] = val && val.includes('-') ? (Number(val.split('-')[0]) || new Date().getFullYear()) : new Date().getFullYear();
    renderMonthPickerPopover(id);

    // Move popover to document.body & position via fixed coordinates so it is NEVER clipped by parent overflow or sticky headers
    if (pop.parentElement !== document.body) {
      document.body.appendChild(pop);
    }
    const triggerWrap = document.querySelector(`[data-month-picker-wrap="${id}"] .relative`) as HTMLElement | null
      || document.querySelector(`[data-month-picker-wrap="${id}"]`) as HTMLElement | null;
    pop.classList.remove('hidden');
    pop.style.position = 'fixed';
    pop.style.zIndex = '100050';
    if (triggerWrap) {
      const rect = triggerWrap.getBoundingClientRect();
      const popWidth = 288;
      const popHeight = pop.offsetHeight || 310;
      let left = rect.left;
      if (left + popWidth > window.innerWidth - 12) {
        left = Math.max(12, window.innerWidth - popWidth - 12);
      }
      let top = rect.bottom + 6;
      if (top + popHeight > window.innerHeight - 12 && rect.top - popHeight - 6 > 12) {
        top = rect.top - popHeight - 6;
      }
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
      pop.style.marginTop = '0px';
    }
  } else {
    pop.classList.add('hidden');
  }
}

export function changeMonthPickerYear(id: 'order' | 'hs', delta: number, ev?: Event): void {
  if (ev) ev.stopPropagation();
  gPickerViewYear[id] = (gPickerViewYear[id] || new Date().getFullYear()) + delta;
  renderMonthPickerPopover(id);
}

export function pickMonthFromPopover(id: 'order' | 'hs', value: string, ev?: Event): void {
  if (ev) ev.stopPropagation();
  const cfg = gPickerConfigs[id];
  if (!cfg) return;
  const input = document.getElementById(cfg.inputId) as HTMLInputElement | null;
  if (input) input.value = value;
  document.getElementById(cfg.popoverId)?.classList.add('hidden');
  syncVisualMonthPicker(id, value);
  cfg.onChange(value);
}

export function stepVisualMonthPicker(id: 'order' | 'hs', delta: number): void {
  const cfg = gPickerConfigs[id];
  if (!cfg) return;
  const input = document.getElementById(cfg.inputId) as HTMLInputElement | null;
  const curVal = (input?.value || '').trim();
  const now = new Date();
  let nextDate: Date;
  if (curVal && curVal.includes('-')) {
    const [y, m] = curVal.split('-');
    nextDate = new Date(Number(y) || now.getFullYear(), (Number(m) || 1) - 1 + delta, 1);
  } else {
    nextDate = new Date(now.getFullYear(), now.getMonth() + delta, 1);
  }
  const nextVal = fmtYM(nextDate.getFullYear(), nextDate.getMonth());
  if (input) input.value = nextVal;
  syncVisualMonthPicker(id, nextVal);
  cfg.onChange(nextVal);
}

function renderMonthPickerPopover(id: 'order' | 'hs'): void {
  const cfg = gPickerConfigs[id];
  if (!cfg) return;
  const pop = document.getElementById(cfg.popoverId);
  if (!pop) return;

  const input = document.getElementById(cfg.inputId) as HTMLInputElement | null;
  const selectedVal = (input?.value || '').trim();
  const viewYear = gPickerViewYear[id] || new Date().getFullYear();

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonthIdx = now.getMonth();
  const thisMonthVal = fmtYM(curYear, curMonthIdx);
  const nextMonthDate = new Date(curYear, curMonthIdx + 1, 1);
  const nextMonthVal = fmtYM(nextMonthDate.getFullYear(), nextMonthDate.getMonth());

  const monthsHtml = Array.from({ length: 12 }, (_, idx) => {
    const val = fmtYM(viewYear, idx);
    const isSelected = selectedVal === val;
    const isCurrent = curYear === viewYear && curMonthIdx === idx;
    const cls = isSelected
      ? 'bg-brand-600 text-white font-bold shadow-sm'
      : isCurrent
        ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300 font-bold ring-1 ring-brand-300 dark:ring-brand-700 hover:bg-brand-100'
        : 'text-gray-700 dark:text-gray-200 font-semibold hover:bg-gray-100 dark:hover:bg-gray-800';
    return `
      <button type="button" onclick="pickMonthFromPopover('${id}', '${val}', event)" class="h-10 rounded-xl text-sm transition-all cursor-pointer ${cls}">
        Thg ${idx + 1}
      </button>
    `;
  }).join('');

  pop.innerHTML = `
    <div class="flex items-center justify-between pb-3 mb-3 border-b border-gray-100 dark:border-gray-800">
      <button type="button" onclick="changeMonthPickerYear('${id}', -1, event)" title="Năm trước" class="w-9 h-9 rounded-xl flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>
      </button>
      <span class="text-sm font-bold text-gray-900 dark:text-white tracking-wide">Năm ${viewYear}</span>
      <button type="button" onclick="changeMonthPickerYear('${id}', 1, event)" title="Năm sau" class="w-9 h-9 rounded-xl flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
      </button>
    </div>

    <div class="grid grid-cols-3 gap-1.5">
      ${monthsHtml}
    </div>

    <div class="space-y-1.5 pt-3 mt-3 border-t border-gray-100 dark:border-gray-800">
      <div class="flex items-center gap-1.5">
        <button type="button" onclick="pickMonthFromPopover('${id}', '${thisMonthVal}', event)" class="flex-1 h-9 rounded-xl text-xs font-bold transition-colors cursor-pointer ${selectedVal === thisMonthVal ? 'bg-brand-600 text-white shadow-xs' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700'}">
          Tháng này
        </button>
        <button type="button" onclick="pickMonthFromPopover('${id}', '${nextMonthVal}', event)" class="flex-1 h-9 rounded-xl text-xs font-bold transition-colors cursor-pointer ${selectedVal === nextMonthVal ? 'bg-brand-600 text-white shadow-xs' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700'}">
          Tháng sau
        </button>
      </div>
      ${cfg.allowAll ? `
        <button type="button" onclick="pickMonthFromPopover('${id}', '', event)" class="w-full h-9 rounded-xl text-xs font-bold transition-colors cursor-pointer ${!selectedVal ? 'bg-brand-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-gray-800 text-slate-700 dark:text-gray-200 hover:bg-slate-200 dark:hover:bg-gray-700'}">
          Tất cả các tháng
        </button>
      ` : ''}
    </div>
  `;
}
