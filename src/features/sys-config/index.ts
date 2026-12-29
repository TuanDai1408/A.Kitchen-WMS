import { isMasterAccount, ALL_TAB_GROUPS, TAB_SUB_VIEWS } from '@/features/auth/constants';
import { getCurrentAppUser } from '@/features/auth/action-guards';
import { getDefaultTabLabels, gCustomTabLabels, setCustomTabLabels } from '@/features/auth/rbac-session';
import { showAppConfirmModal } from '@/features/app-shell/ui-feedback';
import {
  loadSysNvlItems,
  onSysNvlFilterChange,
  goSysNvlPage,
  toggleSysNvlRowSelect,
  toggleSysNvlSelectPage,
  openSysNvlModal,
  closeSysNvlModal,
  onSysNvlTypeNameChange,
  saveSysNvlItem,
  deleteSysNvlItem,
  bulkDeleteSysNvlItems,
  exportSysNvlExcel,
  openSysNvlImportModal,
  closeSysNvlImportModal,
  onSysNvlImportModeChange,
  handleSysNvlImportFileSelect,
  executeSysNvlImport
} from './nvl-catalog';

declare const showToast: (msg: string, type?: string) => void;
declare const lucide: any;

export interface CategoryRule {
  category: string;
  rop_safety_stock: number;
  rop_daily_usage: number;
  rop_threshold: number;
  rop_target_stock: number;
  leadtime_days: number;
  sla_target_hours: number;
  fefo_red_days: number;
  fefo_yellow_days: number;
}

export interface SystemConfigData {
  rop_safety_stock: number;
  rop_daily_usage: number;
  rop_threshold_default: number;
  rop_target_stock_default: number;
  rop_calc_mode: 'fixed' | 'auto_history';
  rop_history_days: number;
  rop_peak_multiplier: number;
  leadtime_default_days: number;
  leadtime_fresh_days: number;
  leadtime_sla_target_hours: number;
  fefo_red_days: number;
  fefo_yellow_days: number;
  fefo_default_expiry_days: number;
  fefo_enforce_strict: boolean;
  count_variance_alert_pct: number;
  blind_count_default: boolean;
  daily_count_cutoff_time: string;
  allow_negative_stock: boolean;
  waste_require_image: boolean;
  waste_approval_amount_threshold: number;
  waste_approval_pct_threshold: number;
  default_page_size: number;
  history_src_receipts: boolean;
  history_src_wastes: boolean;
  history_src_kitchen_issues: boolean;
  history_src_sap_mb51: boolean;
  voucher_forward_teams_default: boolean;
  category_rules_json: string;
  custom_tab_labels_json: string;
}

export const DEFAULT_CATEGORY_RULES_UI: CategoryRule[] = [
  { category: 'Rau củ', rop_safety_stock: 5, rop_daily_usage: 15, rop_threshold: 20, rop_target_stock: 35, leadtime_days: 1, sla_target_hours: 24, fefo_red_days: 2, fefo_yellow_days: 5 },
  { category: 'Thịt cá & Hải sản', rop_safety_stock: 5, rop_daily_usage: 12, rop_threshold: 17, rop_target_stock: 30, leadtime_days: 1, sla_target_hours: 24, fefo_red_days: 2, fefo_yellow_days: 7 },
  { category: 'Gia vị & Đồ khô', rop_safety_stock: 8, rop_daily_usage: 5, rop_threshold: 18, rop_target_stock: 30, leadtime_days: 2, sla_target_hours: 48, fefo_red_days: 14, fefo_yellow_days: 45 },
  { category: 'Bao bì & Vật tư', rop_safety_stock: 10, rop_daily_usage: 8, rop_threshold: 34, rop_target_stock: 50, leadtime_days: 3, sla_target_hours: 72, fefo_red_days: 30, fefo_yellow_days: 90 }
];

export const DEFAULT_SYSTEM_CONFIG_UI: SystemConfigData = {
  rop_safety_stock: 5,
  rop_daily_usage: 10,
  rop_threshold_default: 25,
  rop_target_stock_default: 35,
  rop_calc_mode: 'fixed',
  rop_history_days: 14,
  rop_peak_multiplier: 1.0,
  leadtime_default_days: 2,
  leadtime_fresh_days: 1,
  leadtime_sla_target_hours: 24,
  fefo_red_days: 7,
  fefo_yellow_days: 30,
  fefo_default_expiry_days: 45,
  fefo_enforce_strict: true,
  count_variance_alert_pct: 5,
  blind_count_default: false,
  daily_count_cutoff_time: '22:00',
  allow_negative_stock: false,
  waste_require_image: false,
  waste_approval_amount_threshold: 500000,
  waste_approval_pct_threshold: 3,
  default_page_size: 25,
  history_src_receipts: true,
  history_src_wastes: true,
  history_src_kitchen_issues: true,
  history_src_sap_mb51: true,
  voucher_forward_teams_default: true,
  category_rules_json: JSON.stringify(DEFAULT_CATEGORY_RULES_UI),
  custom_tab_labels_json: '{}'
};

let gSystemConfigCache: SystemConfigData = { ...DEFAULT_SYSTEM_CONFIG_UI };
let gSystemConfigLoaded = false;
let gEditableCategoryRules: CategoryRule[] = [...DEFAULT_CATEGORY_RULES_UI];
let gAvailableDbCategories: string[] = [];

function normalizeCategoryRule(raw: Partial<CategoryRule>): CategoryRule {
  const leadtime = Math.max(1, Number(raw.leadtime_days) || 2);
  const safety = Number(raw.rop_safety_stock);
  const daily = Number(raw.rop_daily_usage);
  const rop = Number(raw.rop_threshold);
  const target = Number(raw.rop_target_stock);
  const sla = Number(raw.sla_target_hours);
  const effSafety = Number.isFinite(safety) && safety >= 0 ? safety : 5;
  const effDaily = Number.isFinite(daily) && daily > 0 ? daily : 10;
  const effRop = Number.isFinite(rop) && rop > 0 ? rop : Math.round((effDaily * leadtime + effSafety) * 10) / 10;
  const effTarget = Number.isFinite(target) && target > 0 ? target : Math.round((effRop + effDaily * leadtime) * 10) / 10;
  return {
    category: String(raw.category || ''),
    rop_safety_stock: effSafety,
    rop_daily_usage: effDaily,
    rop_threshold: effRop,
    rop_target_stock: effTarget,
    leadtime_days: leadtime,
    sla_target_hours: Number.isFinite(sla) && sla > 0 ? sla : leadtime * 24,
    fefo_red_days: Math.max(1, Number(raw.fefo_red_days) || 7),
    fefo_yellow_days: Math.max(1, Number(raw.fefo_yellow_days) || 30)
  };
}

export function getCachedSystemConfig(): SystemConfigData {
  return gSystemConfigCache;
}

export async function preloadSystemConfig(force = false): Promise<SystemConfigData> {
  if (gSystemConfigLoaded && !force) return gSystemConfigCache;
  try {
    const resp = await fetch('/api/system/config');
    if (resp.ok) {
      const json = await resp.json();
      if (json.success && json.data) {
        gSystemConfigCache = { ...DEFAULT_SYSTEM_CONFIG_UI, ...json.data };
        gSystemConfigLoaded = true;
        if (typeof window !== 'undefined') {
          (window as any).gSystemConfig = gSystemConfigCache;
          if (typeof (window as any).applyTeamsDefaultToggle === 'function') {
            (window as any).applyTeamsDefaultToggle(false);
          }
        }
        try {
          const parsedLbl = JSON.parse(gSystemConfigCache.custom_tab_labels_json || '{}');
          if (parsedLbl && typeof parsedLbl === 'object') {
            setCustomTabLabels(parsedLbl);
          }
        } catch (_) {}
      }
    }
  } catch (err) {
    console.warn('preloadSystemConfig failed:', err);
  }
  return gSystemConfigCache;
}

function setInputVal(id: string, val: number | boolean | string): void {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  if (!el) return;
  if (el instanceof HTMLInputElement && el.type === 'checkbox') {
    el.checked = Boolean(val);
  } else {
    el.value = String(val);
  }
}

function getNumberInputVal(id: string, fallback: number): number {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  if (!el) return fallback;
  const n = Number(el.value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function getStringInputVal(id: string, fallback: string): string {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  return el && el.value ? String(el.value).trim() : fallback;
}

function getCheckboxVal(id: string, fallback: boolean): boolean {
  const el = document.getElementById(id) as HTMLInputElement | null;
  return el ? Boolean(el.checked) : fallback;
}

function escapeAttr(val: string): string {
  return String(val || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function onRopCalcModeChange(): void {
  const mode = getStringInputVal('cfg_rop_calc_mode', 'fixed');
  const autoBox = document.getElementById('cfgRopAutoHistoryBox');
  if (autoBox) {
    autoBox.classList.toggle('hidden', mode !== 'auto_history');
  }
}

export function renderCategoryRulesTable(): void {
  const tbody = document.getElementById('cfgCategoryRulesBody');
  if (!tbody) return;
  if (!gEditableCategoryRules.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="p-4 text-center text-xs text-gray-400">Chưa có quy tắc nhóm hàng nào. Nhấn "+ Thêm nhóm hàng" hoặc "Nạp ngành hàng từ DB" để tạo.</td></tr>`;
    return;
  }
  tbody.innerHTML = gEditableCategoryRules.map((raw, idx) => {
    const r = normalizeCategoryRule(raw);
    return `
      <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
        <td class="p-2">
          <input type="text" list="cfgCategoryDatalist" value="${escapeAttr(r.category)}" oninput="updateCategoryRuleField(${idx}, 'category', this.value)" placeholder="Chọn hoặc nhập nhóm hàng..." class="input w-full text-xs py-1.5 px-2.5 font-sans">
        </td>
        <td class="p-2">
          <input type="number" min="0" step="0.5" value="${r.rop_safety_stock}" oninput="updateCategoryRuleField(${idx}, 'rop_safety_stock', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2">
          <input type="number" min="0" step="0.5" value="${r.rop_daily_usage}" oninput="updateCategoryRuleField(${idx}, 'rop_daily_usage', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2">
          <input type="number" min="0" step="0.5" value="${r.rop_threshold}" oninput="updateCategoryRuleField(${idx}, 'rop_threshold', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2">
          <input type="number" min="0" step="0.5" value="${r.rop_target_stock}" oninput="updateCategoryRuleField(${idx}, 'rop_target_stock', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2">
          <input type="number" min="1" step="1" value="${r.leadtime_days}" oninput="updateCategoryRuleField(${idx}, 'leadtime_days', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2">
          <input type="number" min="1" step="1" value="${r.sla_target_hours}" oninput="updateCategoryRuleField(${idx}, 'sla_target_hours', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2">
          <input type="number" min="1" step="1" value="${r.fefo_red_days}" oninput="updateCategoryRuleField(${idx}, 'fefo_red_days', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2">
          <input type="number" min="1" step="1" value="${r.fefo_yellow_days}" oninput="updateCategoryRuleField(${idx}, 'fefo_yellow_days', this.value)" class="input w-full text-xs py-1.5 px-2 font-mono text-right">
        </td>
        <td class="p-2 text-center">
          <button type="button" onclick="removeCategoryRuleRow(${idx})" class="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors" title="Xóa dòng">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: tbody });
  }
}

export function addCategoryRuleRow(): void {
  gEditableCategoryRules.push(normalizeCategoryRule({ category: '' }));
  renderCategoryRulesTable();
}

export function importDbCategoriesToRules(): void {
  if (!gAvailableDbCategories.length) {
    if (typeof showToast === 'function') showToast('Không có danh sách ngành hàng bổ sung từ DB', 'info');
    return;
  }
  const existing = new Set(gEditableCategoryRules.map(r => (r.category || '').toLowerCase().trim()));
  let added = 0;
  gAvailableDbCategories.forEach(cat => {
    const key = cat.toLowerCase().trim();
    if (key && !existing.has(key)) {
      gEditableCategoryRules.push(normalizeCategoryRule({ category: cat }));
      existing.add(key);
      added++;
    }
  });
  renderCategoryRulesTable();
  if (typeof showToast === 'function') {
    showToast(added > 0 ? `Đã nạp thêm ${added} ngành hàng từ CSDL` : 'Tất cả ngành hàng từ CSDL đã có trong bảng', added > 0 ? 'success' : 'info');
  }
}

export function removeCategoryRuleRow(idx: number): void {
  gEditableCategoryRules.splice(idx, 1);
  renderCategoryRulesTable();
}

export function updateCategoryRuleField(idx: number, field: keyof CategoryRule, val: string): void {
  const row = gEditableCategoryRules[idx];
  if (!row) return;
  if (field === 'category') {
    row.category = val;
  } else {
    const n = Number(val);
    const minZero = field === 'rop_safety_stock' || field === 'rop_daily_usage' || field === 'rop_threshold' || field === 'rop_target_stock';
    row[field] = Number.isFinite(n) && (minZero ? n >= 0 : n > 0) ? n : (minZero ? 0 : 1);
  }
}

export async function loadSystemConfig(): Promise<void> {
  const user = getCurrentAppUser();
  const lockBanner = document.getElementById('sysConfigLockBanner');
  const formWrap = document.getElementById('sysConfigFormContainer');
  const labelsWrap = document.getElementById('sysConfigLabelsContainer');
  const teamsWrap = document.getElementById('sysConfigTeamsContainer');
  const onedriveWrap = document.getElementById('sysConfigOneDriveContainer');
  const restoreWrap = document.getElementById('sysConfigRestoreContainer');
  const trackingWrap = document.getElementById('sysConfigTrackingContainer');
  const bomWrap = document.getElementById('sysConfigBomContainer');

  if (!user || !isMasterAccount(user)) {
    if (lockBanner) lockBanner.classList.remove('hidden');
    if (formWrap) formWrap.classList.add('hidden');
    if (labelsWrap) labelsWrap.classList.add('hidden');
    if (teamsWrap) teamsWrap.classList.add('hidden');
    if (onedriveWrap) onedriveWrap.classList.add('hidden');
    if (restoreWrap) restoreWrap.classList.add('hidden');
    if (trackingWrap) trackingWrap.classList.add('hidden');
    if (bomWrap) bomWrap.classList.add('hidden');
    return;
  }

  if (lockBanner) lockBanner.classList.add('hidden');
  const labelsVisible = labelsWrap && !labelsWrap.classList.contains('hidden');
  const teamsVisible = teamsWrap && !teamsWrap.classList.contains('hidden');
  const onedriveVisible = onedriveWrap && !onedriveWrap.classList.contains('hidden');
  const restoreVisible = restoreWrap && !restoreWrap.classList.contains('hidden');
  const trackingVisible = trackingWrap && !trackingWrap.classList.contains('hidden');
  const bomVisible = bomWrap && !bomWrap.classList.contains('hidden');
  if (formWrap && !labelsVisible && !teamsVisible && !onedriveVisible && !restoreVisible && !trackingVisible && !bomVisible) formWrap.classList.remove('hidden');

  try {
    const resp = await fetch('/api/system/config');
    const json = await resp.json();
    if (json.success && json.data) {
      const cfg: SystemConfigData = { ...DEFAULT_SYSTEM_CONFIG_UI, ...json.data };
      gSystemConfigCache = cfg;
      gSystemConfigLoaded = true;
      if (typeof window !== 'undefined') {
        (window as any).gSystemConfig = cfg;
      }

      setInputVal('cfg_rop_safety_stock', cfg.rop_safety_stock);
      setInputVal('cfg_rop_daily_usage', cfg.rop_daily_usage);
      setInputVal('cfg_rop_threshold_default', cfg.rop_threshold_default);
      setInputVal('cfg_rop_target_stock_default', cfg.rop_target_stock_default);
      setInputVal('cfg_rop_calc_mode', cfg.rop_calc_mode || 'fixed');
      setInputVal('cfg_rop_history_days', cfg.rop_history_days || 14);
      setInputVal('cfg_rop_peak_multiplier', cfg.rop_peak_multiplier || 1.0);
      onRopCalcModeChange();

      setInputVal('cfg_leadtime_default_days', cfg.leadtime_default_days);
      setInputVal('cfg_leadtime_fresh_days', cfg.leadtime_fresh_days);
      setInputVal('cfg_leadtime_sla_target_hours', cfg.leadtime_sla_target_hours);

      setInputVal('cfg_fefo_red_days', cfg.fefo_red_days);
      setInputVal('cfg_fefo_yellow_days', cfg.fefo_yellow_days);
      setInputVal('cfg_fefo_default_expiry_days', cfg.fefo_default_expiry_days);
      setInputVal('cfg_fefo_enforce_strict', cfg.fefo_enforce_strict);

      setInputVal('cfg_count_variance_alert_pct', cfg.count_variance_alert_pct);
      setInputVal('cfg_blind_count_default', cfg.blind_count_default);
      setInputVal('cfg_daily_count_cutoff_time', cfg.daily_count_cutoff_time || '22:00');
      setInputVal('cfg_allow_negative_stock', cfg.allow_negative_stock);
      setInputVal('cfg_waste_require_image', cfg.waste_require_image);
      setInputVal('cfg_waste_approval_amount_threshold', cfg.waste_approval_amount_threshold ?? 500000);
      setInputVal('cfg_waste_approval_pct_threshold', cfg.waste_approval_pct_threshold ?? 3);
      setInputVal('cfg_default_page_size', cfg.default_page_size);
      setInputVal('cfg_history_src_receipts', cfg.history_src_receipts !== false);
      setInputVal('cfg_history_src_wastes', cfg.history_src_wastes !== false);
      setInputVal('cfg_history_src_kitchen_issues', cfg.history_src_kitchen_issues !== false);
      setInputVal('cfg_history_src_sap_mb51', cfg.history_src_sap_mb51 !== false);
      setInputVal('cfg_voucher_forward_teams_default', cfg.voucher_forward_teams_default !== false);

      if (Array.isArray(json.available_categories)) {
        gAvailableDbCategories = json.available_categories;
        const dl = document.getElementById('cfgCategoryDatalist');
        if (dl) {
          dl.innerHTML = gAvailableDbCategories.map(c => `<option value="${escapeAttr(c)}"></option>`).join('');
        }
      }

      try {
        const parsedRules = JSON.parse(cfg.category_rules_json || '[]');
        gEditableCategoryRules = Array.isArray(parsedRules)
          ? parsedRules.map((r: any) => normalizeCategoryRule(r))
          : [...DEFAULT_CATEGORY_RULES_UI];
      } catch {
        gEditableCategoryRules = [...DEFAULT_CATEGORY_RULES_UI];
      }
      renderCategoryRulesTable();

      try {
        const parsedLabels = JSON.parse(cfg.custom_tab_labels_json || '{}');
        if (parsedLabels && typeof parsedLabels === 'object') {
          setCustomTabLabels(parsedLabels);
        }
      } catch {}
      if (labelsVisible) {
        renderTabLabelsEditor(true);
      }

      const metaEl = document.getElementById('sysConfigLastUpdated');
      if (metaEl && json.meta && typeof json.meta === 'object') {
        const entries = Object.values(json.meta) as { updated_by?: string; updated_at?: string }[];
        if (entries.length > 0) {
          const latest = entries.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0];
          if (latest?.updated_at) {
            metaEl.textContent = `Cập nhật gần nhất: ${latest.updated_at} (${latest.updated_by || 'Master'})`;
          }
        } else {
          metaEl.textContent = 'Đang sử dụng bộ tham số mặc định hệ thống';
        }
      }
    }
  } catch (err) {
    console.error('loadSystemConfig error:', err);
    if (typeof showToast === 'function') showToast('Không thể tải cấu hình hệ thống!', 'error');
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('sys-config');
    if (root) lucide.createIcons({ root });
  }
}

export async function saveSystemConfig(): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) {
    if (typeof showToast === 'function') showToast('Chỉ tài khoản Quản trị tối cao (trantuandai2508) mới có quyền lưu cấu hình!', 'error');
    return;
  }

  const fefoRed = getNumberInputVal('cfg_fefo_red_days', 7);
  const fefoYellow = getNumberInputVal('cfg_fefo_yellow_days', 30);
  if (fefoYellow < fefoRed) {
    if (typeof showToast === 'function') showToast('Ngưỡng cảnh báo Vàng FEFO phải lớn hơn hoặc bằng ngưỡng Đỏ!', 'error');
    return;
  }

  const ropThresh = getNumberInputVal('cfg_rop_threshold_default', 25);
  const ropTarget = getNumberInputVal('cfg_rop_target_stock_default', 35);
  if (ropTarget < ropThresh) {
    if (typeof showToast === 'function') showToast('Mức tồn mục tiêu (Target) phải lớn hơn hoặc bằng Điểm đặt hàng (ROP)!', 'error');
    return;
  }

  const cleanRules = gEditableCategoryRules
    .filter(r => String(r.category || '').trim().length > 0)
    .map(r => ({
      category: String(r.category).trim(),
      fefo_red_days: Math.max(1, Number(r.fefo_red_days) || 7),
      fefo_yellow_days: Math.max(1, Number(r.fefo_yellow_days) || 30),
      leadtime_days: Math.max(1, Number(r.leadtime_days) || 2)
    }));

  const payload: SystemConfigData = {
    rop_safety_stock: getNumberInputVal('cfg_rop_safety_stock', 5),
    rop_daily_usage: getNumberInputVal('cfg_rop_daily_usage', 10),
    rop_threshold_default: ropThresh,
    rop_target_stock_default: ropTarget,
    rop_calc_mode: getStringInputVal('cfg_rop_calc_mode', 'fixed') === 'auto_history' ? 'auto_history' : 'fixed',
    rop_history_days: Math.max(1, getNumberInputVal('cfg_rop_history_days', 14)),
    rop_peak_multiplier: Math.max(0.5, getNumberInputVal('cfg_rop_peak_multiplier', 1.0)),
    leadtime_default_days: getNumberInputVal('cfg_leadtime_default_days', 2),
    leadtime_fresh_days: getNumberInputVal('cfg_leadtime_fresh_days', 1),
    leadtime_sla_target_hours: getNumberInputVal('cfg_leadtime_sla_target_hours', 24),
    fefo_red_days: fefoRed,
    fefo_yellow_days: fefoYellow,
    fefo_default_expiry_days: getNumberInputVal('cfg_fefo_default_expiry_days', 45),
    fefo_enforce_strict: getCheckboxVal('cfg_fefo_enforce_strict', true),
    count_variance_alert_pct: getNumberInputVal('cfg_count_variance_alert_pct', 5),
    blind_count_default: getCheckboxVal('cfg_blind_count_default', false),
    daily_count_cutoff_time: getStringInputVal('cfg_daily_count_cutoff_time', '22:00'),
    allow_negative_stock: getCheckboxVal('cfg_allow_negative_stock', false),
    waste_require_image: getCheckboxVal('cfg_waste_require_image', false),
    waste_approval_amount_threshold: getNumberInputVal('cfg_waste_approval_amount_threshold', 500000),
    waste_approval_pct_threshold: getNumberInputVal('cfg_waste_approval_pct_threshold', 3),
    default_page_size: getNumberInputVal('cfg_default_page_size', 25),
    history_src_receipts: getCheckboxVal('cfg_history_src_receipts', true),
    history_src_wastes: getCheckboxVal('cfg_history_src_wastes', true),
    history_src_kitchen_issues: getCheckboxVal('cfg_history_src_kitchen_issues', true),
    history_src_sap_mb51: getCheckboxVal('cfg_history_src_sap_mb51', true),
    voucher_forward_teams_default: getCheckboxVal('cfg_voucher_forward_teams_default', true),
    category_rules_json: JSON.stringify(cleanRules),
    custom_tab_labels_json: gSystemConfigCache.custom_tab_labels_json || '{}'
  };

  const btn = document.getElementById('btnSaveSystemConfig') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;

  try {
    const resp = await fetch('/api/system/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Email': user.email || ''
      },
      body: JSON.stringify({
        requestorEmail: user.email || '',
        settings: payload
      })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Lỗi lưu cấu hình hệ thống!', 'error');
      return;
    }

    gSystemConfigCache = { ...DEFAULT_SYSTEM_CONFIG_UI, ...(json.data || payload) };
    gSystemConfigLoaded = true;
    if (typeof window !== 'undefined') {
      (window as any).gSystemConfig = gSystemConfigCache;
      if (typeof (window as any).applyTeamsDefaultToggle === 'function') {
        (window as any).applyTeamsDefaultToggle(true);
      }
    }

    if (typeof showToast === 'function') {
      showToast(json.message || 'Đã lưu cấu hình hệ thống và áp dụng toàn chuỗi!', 'success');
    }
    await loadSystemConfig();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối khi lưu cấu hình: ' + (err?.message || err), 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

export async function resetSystemConfigToDefault(): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) {
    if (typeof showToast === 'function') showToast('Chỉ tài khoản trantuandai2508 mới được phép khôi phục mặc định!', 'error');
    return;
  }

  try {
    const resp = await fetch('/api/system/config/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Email': user.email || ''
      },
      body: JSON.stringify({ requestorEmail: user.email || '' })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Không thể khôi phục mặc định!', 'error');
      return;
    }
    gSystemConfigCache = { ...DEFAULT_SYSTEM_CONFIG_UI };
    gSystemConfigLoaded = true;
    if (typeof showToast === 'function') showToast('Đã khôi phục toàn bộ tham số về mặc định!', 'success');
    await loadSystemConfig();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối: ' + (err?.message || err), 'error');
  }
}

export interface DeletedAuditRecord {
  id: number;
  user_email: string;
  action: string;
  entity_type: string;
  entity_id: string;
  doc_code: string;
  site_code: string;
  summary: string;
  old_data: string;
  created_at: string;
  is_restored?: boolean;
  restored_at?: string | null;
}

let gDeletedRecordsList: DeletedAuditRecord[] = [];

const ENTITY_LABELS: Record<string, { label: string; badge: string }> = {
  BATCH: { label: 'Lô hàng (FEFO)', badge: 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border-purple-200 dark:border-purple-800' },
  KITCHEN_ISSUE: { label: 'Xuất kho sử dụng', badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  WASTE: { label: 'Hủy hàng & hao hụt', badge: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border-rose-200 dark:border-rose-800' },
  COUNT: { label: 'Kiểm kê hằng ngày', badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border-blue-200 dark:border-blue-800' },
  RECEIPT: { label: 'Nhập kho tại site', badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' },
  ORDER: { label: 'Đặt hàng vật tư', badge: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' },
  VOUCHER: { label: 'Chứng từ kế toán', badge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700' }
};

export function switchSysConfigSubView(mode: 'params' | 'labels' | 'teams' | 'onedrive' | 'restore' | 'tracking' | 'bom' | 'nvl'): void {
  const paramsBox = document.getElementById('sysConfigFormContainer');
  const labelsBox = document.getElementById('sysConfigLabelsContainer');
  const teamsBox = document.getElementById('sysConfigTeamsContainer');
  const onedriveBox = document.getElementById('sysConfigOneDriveContainer');
  const restoreBox = document.getElementById('sysConfigRestoreContainer');
  const trackingBox = document.getElementById('sysConfigTrackingContainer');
  const bomBox = document.getElementById('sysConfigBomContainer');
  const nvlBox = document.getElementById('sysConfigNvlContainer');
  const headerActions = document.getElementById('sysConfigHeaderActions');
  const btnParams = document.getElementById('btnSubTabSysCfgParams');
  const btnLabels = document.getElementById('btnSubTabSysCfgLabels');
  const btnTeams = document.getElementById('btnSubTabSysCfgTeams');
  const btnOneDrive = document.getElementById('btnSubTabSysCfgOneDrive');
  const btnRestore = document.getElementById('btnSubTabSysCfgRestore');
  const btnTracking = document.getElementById('btnSubTabSysCfgTracking');
  const btnBom = document.getElementById('btnSubTabSysCfgBom');
  const btnNvl = document.getElementById('btnSubTabSysCfgNvl');

  const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-500 text-white shadow-xs flex items-center gap-1.5 transition-all cursor-pointer';
  const inactiveCls = 'px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100/80 dark:bg-gray-800/80 text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 flex items-center gap-1.5 transition-all cursor-pointer';

  paramsBox?.classList.toggle('hidden', mode !== 'params');
  labelsBox?.classList.toggle('hidden', mode !== 'labels');
  teamsBox?.classList.toggle('hidden', mode !== 'teams');
  onedriveBox?.classList.toggle('hidden', mode !== 'onedrive');
  restoreBox?.classList.toggle('hidden', mode !== 'restore');
  trackingBox?.classList.toggle('hidden', mode !== 'tracking');
  bomBox?.classList.toggle('hidden', mode !== 'bom');
  nvlBox?.classList.toggle('hidden', mode !== 'nvl');
  headerActions?.classList.toggle('hidden', mode !== 'params');

  if (btnParams) btnParams.className = mode === 'params' ? activeCls : inactiveCls;
  if (btnLabels) btnLabels.className = mode === 'labels' ? activeCls : inactiveCls;
  if (btnTeams) btnTeams.className = mode === 'teams' ? activeCls : inactiveCls;
  if (btnOneDrive) btnOneDrive.className = mode === 'onedrive' ? activeCls : inactiveCls;
  if (btnRestore) btnRestore.className = mode === 'restore' ? activeCls : inactiveCls;
  if (btnTracking) btnTracking.className = mode === 'tracking' ? activeCls : inactiveCls;
  if (btnBom) btnBom.className = mode === 'bom' ? activeCls : inactiveCls;
  if (btnNvl) btnNvl.className = mode === 'nvl' ? activeCls : inactiveCls;

  if (mode === 'labels') {
    renderTabLabelsEditor(true);
  } else if (mode === 'restore') {
    loadDeletedRecords();
  } else if (mode === 'teams') {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (typeof w.loadSiteTeamsChannels === 'function') w.loadSiteTeamsChannels();
    loadSysTeamsMessages();
  } else if (mode === 'tracking') {
    loadSysActivityLogs();
  } else if (mode === 'bom') {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (typeof w.loadBomPlannerState === 'function') w.loadBomPlannerState(true);
  } else if (mode === 'nvl') {
    loadSysNvlItems();
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('sys-config');
    if (root) lucide.createIcons({ root });
  }
}

// ============================================================================
// TÙY CHỈNH TÊN TAB & MỤC CON (ĐỒNG BỘ TOÀN HỆ THỐNG)
// ============================================================================
let gDraftTabLabels: Record<string, string> = {};
let gTabLabelsSearchQuery = '';

function updateTabLabelsModifiedCounter(): void {
  const defaults = getDefaultTabLabels();
  const modifiedCount = Object.entries(gDraftTabLabels).filter(([k, v]) => {
    const trimmed = (v || '').trim();
    return trimmed.length > 0 && trimmed !== (defaults[k] || '').trim();
  }).length;
  const badge = document.getElementById('sysTabLabelsModifiedBadge');
  if (badge) {
    if (modifiedCount > 0) {
      badge.textContent = `${modifiedCount} mục đã tùy chỉnh`;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
}

export function renderTabLabelsEditor(syncFromCurrent = false): void {
  const container = document.getElementById('sysTabLabelsEditorList');
  if (!container) return;

  const defaults = getDefaultTabLabels();
  if (syncFromCurrent) {
    let source: Record<string, string> = { ...gCustomTabLabels };
    try {
      const fromCfg = JSON.parse(gSystemConfigCache.custom_tab_labels_json || '{}');
      if (fromCfg && typeof fromCfg === 'object') {
        source = { ...source, ...fromCfg };
      }
    } catch (_) {}
    gDraftTabLabels = { ...source };
  }

  const q = gTabLabelsSearchQuery.trim().toLowerCase();
  let html = '';

  ALL_TAB_GROUPS.forEach(group => {
    const matchedTabs = group.tabs.filter(tab => {
      if (!q) return true;
      const defName = (defaults[tab.id] || tab.name || '').toLowerCase();
      const curName = (gDraftTabLabels[tab.id] || '').toLowerCase();
      const subViews = TAB_SUB_VIEWS[tab.id] || [];
      const subMatch = subViews.some(sv => {
        const sDef = (defaults[sv.id] || sv.label || '').toLowerCase();
        const sCur = (gDraftTabLabels[sv.id] || '').toLowerCase();
        return sDef.includes(q) || sCur.includes(q) || sv.id.toLowerCase().includes(q);
      });
      return tab.id.toLowerCase().includes(q) || defName.includes(q) || curName.includes(q) || subMatch;
    });

    if (!matchedTabs.length) return;

    html += `
      <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-white/3 shadow-theme-xs overflow-hidden">
        <div class="px-4 py-2.5 bg-gray-50/80 dark:bg-gray-900/60 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
          <span class="text-xs font-bold text-gray-700 dark:text-gray-200">${escapeAttr(group.groupName)}</span>
          <span class="text-[11px] font-medium text-gray-400">${matchedTabs.length} tab</span>
        </div>
        <div class="divide-y divide-gray-100 dark:divide-gray-800/70">
          ${matchedTabs.map(tab => {
            const defName = defaults[tab.id] || tab.name;
            const val = (gDraftTabLabels[tab.id] && gDraftTabLabels[tab.id].trim()) ? gDraftTabLabels[tab.id] : defName;
            const isModified = val.trim() !== defName.trim();
            const subViews = TAB_SUB_VIEWS[tab.id] || [];

            const subHtml = subViews.length > 0 ? `
              <div class="mt-2.5 pl-4 border-l-2 border-gray-200 dark:border-gray-700 space-y-2">
                <div class="text-[11px] font-semibold text-gray-400 dark:text-gray-500">Mục con trong tab:</div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                  ${subViews.map(sv => {
                    const sDef = defaults[sv.id] || sv.label;
                    const sVal = (gDraftTabLabels[sv.id] && gDraftTabLabels[sv.id].trim()) ? gDraftTabLabels[sv.id] : sDef;
                    const sMod = sVal.trim() !== sDef.trim();
                    return `
                      <div class="flex items-center gap-2 bg-gray-50/70 dark:bg-gray-900/40 rounded-xl px-2.5 py-1.5 border ${sMod ? 'border-brand-300 dark:border-brand-700' : 'border-gray-200/70 dark:border-gray-800'}">
                        <div class="min-w-0 flex-1">
                          <input
                            type="text"
                            value="${escapeAttr(sVal)}"
                            data-label-key="${escapeAttr(sv.id)}"
                            oninput="onTabLabelDraftInput('${escapeAttr(sv.id)}', this.value)"
                            placeholder="${escapeAttr(sDef)}"
                            class="w-full bg-transparent text-xs font-medium text-gray-800 dark:text-gray-200 focus:outline-none"
                          />
                          <div class="text-[10px] text-gray-400 truncate">Mặc định: ${escapeAttr(sDef)}</div>
                        </div>
                        <button type="button" onclick="resetSingleTabLabel('${escapeAttr(sv.id)}')" title="Khôi phục tên mặc định" class="p-1 rounded-lg text-gray-400 hover:text-brand-600 hover:bg-white dark:hover:bg-gray-800 transition-colors ${sMod ? '' : 'opacity-30 pointer-events-none'}">
                          <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                        </button>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : '';

            return `
              <div class="p-3.5 sm:px-4">
                <div class="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div class="sm:w-64 shrink-0 min-w-0">
                    <div class="flex items-center gap-2">
                      <span class="text-xs font-semibold text-gray-700 dark:text-gray-300 truncate">${escapeAttr(defName)}</span>
                      ${isModified ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">Đã sửa</span>' : ''}
                    </div>
                    <div class="text-[10px] font-mono text-gray-400 mt-0.5">${escapeAttr(tab.id)}</div>
                  </div>
                  <div class="flex-1 flex items-center gap-2">
                    <input
                      type="text"
                      value="${escapeAttr(val)}"
                      data-label-key="${escapeAttr(tab.id)}"
                      oninput="onTabLabelDraftInput('${escapeAttr(tab.id)}', this.value)"
                      placeholder="${escapeAttr(defName)}"
                      class="input w-full text-xs font-semibold ${isModified ? 'border-brand-400 dark:border-brand-600' : ''}"
                    />
                    <button type="button" onclick="resetSingleTabLabel('${escapeAttr(tab.id)}')" title="Khôi phục tên mặc định" class="px-2.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-brand-600 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors shrink-0 ${isModified ? '' : 'opacity-35 pointer-events-none'}">
                      <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                    </button>
                  </div>
                </div>
                ${subHtml}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  });

  if (!html) {
    html = `<div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-white/3 p-8 text-center text-xs text-gray-400">Không tìm thấy tab hoặc mục con phù hợp từ khóa "${escapeAttr(gTabLabelsSearchQuery)}".</div>`;
  }

  container.innerHTML = html;
  updateTabLabelsModifiedCounter();

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: container });
  }
}

export function filterTabLabelsEditor(): void {
  const input = document.getElementById('sysTabLabelsSearchInput') as HTMLInputElement | null;
  gTabLabelsSearchQuery = input ? input.value : '';
  renderTabLabelsEditor(false);
}

export function onTabLabelDraftInput(key: string, val: string): void {
  const defaults = getDefaultTabLabels();
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed === (defaults[key] || '').trim()) {
    delete gDraftTabLabels[key];
  } else {
    gDraftTabLabels[key] = trimmed;
  }
  updateTabLabelsModifiedCounter();
}

export function resetSingleTabLabel(key: string): void {
  delete gDraftTabLabels[key];
  renderTabLabelsEditor(false);
}

export async function saveCustomTabLabels(): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) {
    if (typeof showToast === 'function') showToast('Chỉ tài khoản trantuandai2508 được phép đổi tên Tab!', 'error');
    return;
  }

  const defaults = getDefaultTabLabels();
  const cleanMap: Record<string, string> = {};
  Object.entries(gDraftTabLabels).forEach(([k, v]) => {
    const trimmed = (v || '').trim();
    if (trimmed && trimmed !== (defaults[k] || '').trim()) {
      cleanMap[k] = trimmed;
    }
  });

  const btn = document.getElementById('btnSaveCustomTabLabels') as HTMLButtonElement | null;
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Đang lưu...</span>`;
  }

  try {
    const jsonStr = JSON.stringify(cleanMap);
    const resp = await fetch('/api/system/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Email': user.email || ''
      },
      body: JSON.stringify({
        requestorEmail: user.email || '',
        settings: { custom_tab_labels_json: jsonStr }
      })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Lưu tên Tab thất bại!', 'error');
      return;
    }
    gSystemConfigCache.custom_tab_labels_json = jsonStr;
    gDraftTabLabels = { ...cleanMap };
    setCustomTabLabels(cleanMap);
    renderTabLabelsEditor(false);
    if (typeof showToast === 'function') showToast('Đã lưu tên Tab và đồng bộ toàn hệ thống thành công!', 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối khi lưu tên Tab: ' + (err?.message || err), 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
      if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: btn });
    }
  }
}

export async function resetAllCustomTabLabels(): Promise<void> {
  const ok = await showAppConfirmModal('Khôi phục toàn bộ tên Tab & Mục con về mặc định ban đầu?', {
    title: 'Khôi phục tên Tab mặc định',
    confirmText: 'Khôi phục',
    danger: false
  });
  if (!ok) return;
  gDraftTabLabels = {};
  await saveCustomTabLabels();
}

export async function loadDeletedRecords(): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) return;

  const entityType = (document.getElementById('sysRestoreEntityFilter') as HTMLSelectElement | null)?.value || 'ALL';
  const tbody = document.getElementById('sysRestoreTableBody');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-gray-400 text-xs">Đang tải lịch sử dữ liệu đã xóa...</td></tr>`;
  }

  try {
    const resp = await fetch(`/api/system/deleted-records?entity_type=${encodeURIComponent(entityType)}`, {
      headers: { 'X-User-Email': user.email || '' }
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      throw new Error(json.error || 'Không thể tải danh sách');
    }
    gDeletedRecordsList = json.data || [];
    filterDeletedRecords();
  } catch (err: any) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-rose-500 text-xs">${escapeAttr(err?.message || 'Lỗi tải dữ liệu')}</td></tr>`;
    }
  }
}

export function filterDeletedRecords(): void {
  const q = ((document.getElementById('sysRestoreSearchInput') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  const filtered = gDeletedRecordsList.filter(r => {
    if (!q) return true;
    return (
      String(r.doc_code || '').toLowerCase().includes(q) ||
      String(r.summary || '').toLowerCase().includes(q) ||
      String(r.site_code || '').toLowerCase().includes(q) ||
      String(r.user_email || '').toLowerCase().includes(q) ||
      String(r.old_data || '').toLowerCase().includes(q)
    );
  });

  const tbody = document.getElementById('sysRestoreTableBody');
  const mob = document.getElementById('sysRestoreMobileCards');

  if (!filtered.length) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-gray-400 text-xs">Chưa có bản ghi đã xóa nào phù hợp bộ lọc.</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-gray-400 text-xs bg-white dark:bg-white/3 rounded-2xl border border-gray-200 dark:border-gray-800">Chưa có bản ghi đã xóa nào.</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = filtered.map(r => {
      const meta = ENTITY_LABELS[String(r.entity_type || '').toUpperCase()] || { label: r.entity_type, badge: 'bg-gray-100 text-gray-700 border-gray-200' };
      const timeStr = r.created_at ? String(r.created_at).replace('T', ' ').slice(0, 19) : '—';
      const actionHtml = r.is_restored
        ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold"><i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> Đã khôi phục</span>`
        : `<button type="button" onclick="restoreDeletedRecord(${r.id})" class="px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-2xs"><i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i> Khôi phục</button>`;

      return `
        <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors">
          <td class="p-3 font-mono text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">${escapeAttr(timeStr)}</td>
          <td class="p-3 whitespace-nowrap">
            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold border ${meta.badge}">${escapeAttr(meta.label)}</span>
          </td>
          <td class="p-3 font-mono text-xs font-bold text-gray-900 dark:text-white whitespace-nowrap">${escapeAttr(r.doc_code || r.entity_id || '—')}</td>
          <td class="p-3 text-center font-mono text-xs font-semibold text-gray-700 dark:text-gray-300 whitespace-nowrap">${escapeAttr(r.site_code || 'ALL')}</td>
          <td class="p-3 text-xs text-gray-600 dark:text-gray-400 whitespace-nowrap">${escapeAttr(r.user_email || '—')}</td>
          <td class="p-3 text-xs text-gray-800 dark:text-gray-200 min-w-[220px]">${escapeAttr(r.summary || '—')}</td>
          <td class="p-3 text-right whitespace-nowrap">${actionHtml}</td>
        </tr>
      `;
    }).join('');
  }

  if (mob) {
    mob.innerHTML = filtered.map(r => {
      const meta = ENTITY_LABELS[String(r.entity_type || '').toUpperCase()] || { label: r.entity_type, badge: 'bg-gray-100 text-gray-700 border-gray-200' };
      const timeStr = r.created_at ? String(r.created_at).replace('T', ' ').slice(0, 19) : '—';
      const actionHtml = r.is_restored
        ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold">Đã khôi phục</span>`
        : `<button type="button" onclick="restoreDeletedRecord(${r.id})" class="px-3 py-1.5 rounded-lg bg-brand-500 text-white text-xs font-bold inline-flex items-center gap-1"><i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i> Khôi phục</button>`;

      return `
        <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-white/3 p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold border ${meta.badge}">${escapeAttr(meta.label)}</span>
            <span class="font-mono text-[11px] text-gray-400">${escapeAttr(timeStr)}</span>
          </div>
          <div class="font-mono text-xs font-bold text-gray-900 dark:text-white">${escapeAttr(r.doc_code || r.entity_id || '—')} • ${escapeAttr(r.site_code || 'ALL')}</div>
          <div class="text-xs text-gray-600 dark:text-gray-300">${escapeAttr(r.summary || '—')}</div>
          <div class="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-800">
            <span class="text-[11px] text-gray-400">${escapeAttr(r.user_email || '—')}</span>
            ${actionHtml}
          </div>
        </div>
      `;
    }).join('');
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('sysConfigRestoreContainer');
    if (root) lucide.createIcons({ root });
  }
}

export async function restoreDeletedRecord(auditLogId: number): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) {
    if (typeof showToast === 'function') showToast('Chỉ tài khoản trantuandai2508 được phép khôi phục dữ liệu!', 'error');
    return;
  }

  try {
    const resp = await fetch('/api/system/restore', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Email': user.email || ''
      },
      body: JSON.stringify({ requestorEmail: user.email || '', auditLogId })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Khôi phục thất bại!', 'error');
      return;
    }
    if (typeof showToast === 'function') showToast(json.message || 'Khôi phục dữ liệu thành công!', 'success');
    await loadDeletedRecords();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối khi khôi phục: ' + (err?.message || err), 'error');
  }
}

// ============================================================================
// NHẬT KÝ THAO TÁC USER (CHỈ GHI NHẬN THAO TÁC CHÍNH - TỐI ƯU BỘ NHỚ)
// ============================================================================
interface SysActivityLogRow {
  id: number;
  user_email: string;
  user_role: string;
  site_code: string;
  module_name: string;
  action_type: string;
  summary: string;
  method: string;
  endpoint: string;
  created_at: string;
}

let gSysActivityLogsCache: SysActivityLogRow[] = [];

const ACTION_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  LOGIN: { label: 'Đăng nhập', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  CREATE: { label: 'Tạo mới', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  UPDATE: { label: 'Cập nhật', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  DELETE: { label: 'Xóa', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' },
  SEND: { label: 'Gửi', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' }
};

function formatActivityTimeVn(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function renderSysActivityLogs(rows: SysActivityLogRow[]): void {
  const tbody = document.getElementById('sysTrackTableBody');
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-gray-400 text-xs">Chưa có nhật ký thao tác nào khớp bộ lọc.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const act = ACTION_BADGE_MAP[String(r.action_type || '').toUpperCase()] || {
      label: r.action_type || 'Thao tác',
      cls: 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700'
    };
    const siteBadge = r.site_code
      ? `<span class="inline-flex px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">${escapeAttr(r.site_code)}</span>`
      : `<span class="text-gray-400">—</span>`;
    const roleBadge = r.user_role
      ? `<span class="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">${escapeAttr(r.user_role)}</span>`
      : `<span class="text-gray-400">—</span>`;

    return `
      <tr class="hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors">
        <td class="whitespace-nowrap font-mono text-[11px] text-gray-600 dark:text-gray-400">${escapeAttr(formatActivityTimeVn(r.created_at))}</td>
        <td class="font-medium text-gray-900 dark:text-gray-100 break-all">${escapeAttr(r.user_email)}</td>
        <td class="text-center whitespace-nowrap">${roleBadge}</td>
        <td class="text-center whitespace-nowrap">${siteBadge}</td>
        <td class="whitespace-nowrap font-semibold text-gray-700 dark:text-gray-300">${escapeAttr(r.module_name)}</td>
        <td class="text-center whitespace-nowrap">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${act.cls}">${escapeAttr(act.label)}</span>
        </td>
        <td class="text-gray-700 dark:text-gray-300">${escapeAttr(r.summary)}</td>
      </tr>
    `;
  }).join('');
}

export function filterSysActivityLogs(): void {
  const q = ((document.getElementById('sysTrackSearch') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  if (!q) {
    renderSysActivityLogs(gSysActivityLogsCache);
    return;
  }
  const filtered = gSysActivityLogsCache.filter(r =>
    String(r.user_email || '').toLowerCase().includes(q) ||
    String(r.site_code || '').toLowerCase().includes(q) ||
    String(r.module_name || '').toLowerCase().includes(q) ||
    String(r.summary || '').toLowerCase().includes(q) ||
    String(r.user_role || '').toLowerCase().includes(q)
  );
  renderSysActivityLogs(filtered);
}

export async function loadSysActivityLogs(): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) return;

  const tbody = document.getElementById('sysTrackTableBody');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-gray-400 text-xs">Đang tải nhật ký thao tác...</td></tr>`;
  }

  const modVal = (document.getElementById('sysTrackModule') as HTMLSelectElement | null)?.value || '';
  const actVal = (document.getElementById('sysTrackAction') as HTMLSelectElement | null)?.value || '';
  const qs = new URLSearchParams({ limit: '200' });
  if (modVal) qs.set('module', modVal);
  if (actVal) qs.set('action', actVal);

  try {
    const resp = await fetch(`/api/system/activity-logs?${qs.toString()}`, {
      cache: 'no-store',
      headers: {
        'X-User-Email': user.email || '',
        'X-User-Role': (user as any).role_code || ''
      }
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      throw new Error(json.error || 'Không thể tải nhật ký thao tác');
    }

    gSysActivityLogsCache = Array.isArray(json.data) ? json.data : [];
    const stats = json.stats || {};
    const setTxt = (id: string, txt: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('sysTrackKpiTotal', `${Number(stats.totalLogs || 0).toLocaleString('vi-VN')} / ${Number(stats.maxRetained || 3000).toLocaleString('vi-VN')}`);
    setTxt('sysTrackKpiToday', Number(stats.todayLogs || 0).toLocaleString('vi-VN'));
    setTxt('sysTrackKpiUsers', Number(stats.activeUsersToday || 0).toLocaleString('vi-VN'));
    setTxt('sysTrackKpiTopModule', String(stats.topModule || '—'));

    filterSysActivityLogs();
  } catch (err: any) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-rose-500 text-xs">${escapeAttr(err?.message || 'Lỗi tải dữ liệu')}</td></tr>`;
    }
  }
}

export async function pruneSysActivityLogs(keepDays = 30): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) {
    if (typeof showToast === 'function') showToast('Chỉ Master Owner được dọn nhật ký!', 'error');
    return;
  }
  const ok = await showAppConfirmModal(`Xóa toàn bộ nhật ký thao tác cũ hơn ${keepDays} ngày để giải phóng bộ nhớ DB?`, {
    title: 'Dọn nhật ký thao tác cũ',
    confirmText: 'Xác nhận xóa',
    danger: true
  });
  if (!ok) return;

  try {
    const resp = await fetch('/api/system/activity-logs/prune', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Email': user.email || ''
      },
      body: JSON.stringify({ keepDays })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Dọn nhật ký thất bại!', 'error');
      return;
    }
    if (typeof showToast === 'function') {
      showToast(`Đã dọn ${Number(json.deletedCount || 0).toLocaleString('vi-VN')} dòng log cũ hơn ${keepDays} ngày (còn lại ${Number(json.remainingCount || 0).toLocaleString('vi-VN')} dòng).`, 'success');
    }
    await loadSysActivityLogs();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối khi dọn nhật ký: ' + (err?.message || err), 'error');
  }
}

// ============================================================================
// QUẢN LÝ, THU HỒI & XÓA LỊCH SỬ TIN NHẮN ĐÃ GỬI LÊN GROUP TEAMS (MASTER ONLY)
// ============================================================================
interface SysTeamsMessageRow {
  id: number;
  site_code: string;
  site_label: string;
  channel_name: string;
  doc_type: string;
  doc_code: string;
  title: string;
  sender_email: string;
  sender_name: string;
  file_name: string;
  status: string;
  recalled_at: string;
  recalled_by: string;
  recall_reason: string;
  created_at: string;
}

let gSysTeamsMessagesCache: SysTeamsMessageRow[] = [];

const TEAMS_DOC_TYPE_LABELS: Record<string, { label: string; cls: string }> = {
  catering_report: { label: 'Báo cáo suất ăn', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  meal_acceptance: { label: 'Nghiệm thu', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' },
  voucher: { label: 'Chứng từ', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' }
};

function renderSysTeamsMessages(rows: SysTeamsMessageRow[]): void {
  const tbody = document.getElementById('sysTeamsMsgTableBody');
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-gray-400 text-xs">Chưa có tin nhắn Teams nào được ghi nhận (các tin gửi mới từ lúc này trở đi sẽ tự động hiển thị tại đây).</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const isRecalled = String(r.status || '').toUpperCase() === 'RECALLED';
    const dt = TEAMS_DOC_TYPE_LABELS[r.doc_type] || {
      label: r.doc_type || 'Thông báo',
      cls: 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700'
    };
    const statusBadge = isRecalled
      ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">Đã thu hồi</span>`
      : `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">Đã gửi</span>`;

    const fileMeta = r.file_name
      ? `<div class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate max-w-[320px]" title="${escapeAttr(r.file_name)}">📎 ${escapeAttr(r.file_name)}</div>`
      : '';
    const recallMeta = isRecalled && r.recall_reason
      ? `<div class="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5">Lý do thu hồi: ${escapeAttr(r.recall_reason)}</div>`
      : '';

    const recallBtn = isRecalled
      ? `<button type="button" onclick="recallSysTeamsMessage(${Number(r.id)})" class="px-2 py-1 rounded-lg text-[11px] font-semibold border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40" title="Gửi lại thông báo thu hồi lên Group Teams">Gửi lại thu hồi</button>`
      : `<button type="button" onclick="recallSysTeamsMessage(${Number(r.id)})" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-500 hover:bg-rose-600 text-white shadow-xs" title="Gửi thông báo thu hồi / hủy hiệu lực lên Group Teams">Thu hồi Teams</button>`;

    return `
      <tr class="hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors ${isRecalled ? 'opacity-75' : ''}">
        <td class="whitespace-nowrap font-mono text-[11px] text-gray-600 dark:text-gray-400">${escapeAttr(formatActivityTimeVn(r.created_at))}</td>
        <td class="text-center whitespace-nowrap">
          <span class="inline-flex px-2 py-0.5 rounded-md font-mono text-[11px] font-bold bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200">${escapeAttr(r.site_code)}</span>
        </td>
        <td class="whitespace-nowrap">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${dt.cls}">${escapeAttr(dt.label)}</span>
        </td>
        <td>
          <div class="font-semibold text-gray-900 dark:text-gray-100 leading-snug">${escapeAttr(r.title)}</div>
          ${fileMeta}
          ${recallMeta}
        </td>
        <td class="text-[11px] text-gray-600 dark:text-gray-300 break-all">${escapeAttr(r.sender_email || r.sender_name || '—')}</td>
        <td class="text-center whitespace-nowrap">${statusBadge}</td>
        <td class="text-right whitespace-nowrap">
          <div class="inline-flex items-center gap-1.5">
            ${recallBtn}
            <button type="button" onclick="deleteSysTeamsMessage(${Number(r.id)})" class="px-2 py-1 rounded-lg text-[11px] font-semibold border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40" title="Xóa bản ghi khỏi lịch sử WebApp">Xóa</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

export function filterSysTeamsMessages(): void {
  const q = ((document.getElementById('sysTeamsMsgSearch') as HTMLInputElement | null)?.value || '').trim().toLowerCase();
  if (!q) {
    renderSysTeamsMessages(gSysTeamsMessagesCache);
    return;
  }
  const filtered = gSysTeamsMessagesCache.filter(r =>
    String(r.title || '').toLowerCase().includes(q) ||
    String(r.doc_code || '').toLowerCase().includes(q) ||
    String(r.file_name || '').toLowerCase().includes(q) ||
    String(r.sender_email || '').toLowerCase().includes(q) ||
    String(r.site_code || '').toLowerCase().includes(q)
  );
  renderSysTeamsMessages(filtered);
}

export async function loadSysTeamsMessages(): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) return;

  const tbody = document.getElementById('sysTeamsMsgTableBody');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-gray-400 text-xs">Đang tải lịch sử tin nhắn đã gửi Teams...</td></tr>`;
  }

  const statusVal = (document.getElementById('sysTeamsMsgStatus') as HTMLSelectElement | null)?.value || '';
  const qs = new URLSearchParams({ limit: '150' });
  if (statusVal) qs.set('status', statusVal);

  try {
    const resp = await fetch(`/api/system/teams-messages?${qs.toString()}`, {
      cache: 'no-store',
      headers: { 'X-User-Email': user.email || '' }
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      throw new Error(json.error || 'Không thể tải danh sách tin nhắn Teams');
    }
    gSysTeamsMessagesCache = Array.isArray(json.data) ? json.data : [];
    const st = json.stats || { total: gSysTeamsMessagesCache.length, sentCount: 0, recalledCount: 0 };
    const badge = document.getElementById('sysTeamsMsgSummaryBadge');
    if (badge) {
      badge.textContent = `Tổng ${st.total} | Hiệu lực ${st.sentCount} | Thu hồi ${st.recalledCount}`;
    }
    filterSysTeamsMessages();
  } catch (err: any) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-rose-500 text-xs">${escapeAttr(err?.message || 'Lỗi tải dữ liệu')}</td></tr>`;
    }
  }
}

export async function recallSysTeamsMessage(id: number): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) {
    if (typeof showToast === 'function') showToast('Chỉ Master Owner được thu hồi tin nhắn Teams!', 'error');
    return;
  }
  const item = gSysTeamsMessagesCache.find(r => Number(r.id) === Number(id));
  const label = item ? `${item.site_code} — ${item.title}` : `#${id}`;
  const reason = prompt(
    `Gửi thông báo THU HỒI / HỦY HIỆU LỰC lên Group Teams cho tin:\n"${label}"\n\nNhập lý do thu hồi (để trống nếu dùng mặc định):`,
    'Gửi nhầm / cập nhật lại số liệu mới'
  );
  if (reason === null) return;

  try {
    const resp = await fetch('/api/system/teams-messages/recall', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Email': user.email || ''
      },
      body: JSON.stringify({ id, reason: reason.trim() })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Thu hồi tin nhắn Teams thất bại!', 'error');
      return;
    }
    if (typeof showToast === 'function') showToast(json.message || 'Đã gửi thông báo thu hồi lên Group Teams!', 'success');
    await loadSysTeamsMessages();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối khi thu hồi tin nhắn: ' + (err?.message || err), 'error');
  }
}

export async function deleteSysTeamsMessage(id: number): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) return;
  const ok = await showAppConfirmModal('Xóa bản ghi tin nhắn này khỏi danh sách lịch sử trên WebApp?', {
    title: 'Xóa lịch sử tin nhắn Teams',
    confirmText: 'Xóa bản ghi',
    danger: true
  });
  if (!ok) return;

  try {
    const resp = await fetch(`/api/system/teams-messages?id=${encodeURIComponent(String(id))}`, {
      method: 'DELETE',
      headers: { 'X-User-Email': user.email || '' }
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Xóa bản ghi thất bại!', 'error');
      return;
    }
    if (typeof showToast === 'function') showToast(json.message || 'Đã xóa bản ghi!', 'success');
    await loadSysTeamsMessages();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối: ' + (err?.message || err), 'error');
  }
}

export async function deleteSysTeamsMessagesBulk(mode: 'recalled' | 'all'): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isMasterAccount(user)) return;
  const msg = mode === 'all'
    ? 'Xóa TOÀN BỘ lịch sử tin nhắn đã gửi Teams khỏi WebApp?'
    : 'Dọn toàn bộ các bản ghi tin nhắn đã thu hồi khỏi WebApp?';
  const ok = await showAppConfirmModal(msg, {
    title: 'Dọn lịch sử tin nhắn Teams',
    confirmText: 'Xác nhận xóa',
    danger: true
  });
  if (!ok) return;

  try {
    const resp = await fetch(`/api/system/teams-messages?mode=${encodeURIComponent(mode)}`, {
      method: 'DELETE',
      headers: { 'X-User-Email': user.email || '' }
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      if (typeof showToast === 'function') showToast(json.error || 'Dọn lịch sử thất bại!', 'error');
      return;
    }
    if (typeof showToast === 'function') showToast(json.message || 'Đã dọn lịch sử thành công!', 'success');
    await loadSysTeamsMessages();
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối: ' + (err?.message || err), 'error');
  }
}

if (typeof window !== 'undefined') {
  const w = window as any;
  w.loadSystemConfig = loadSystemConfig;
  w.saveSystemConfig = saveSystemConfig;
  w.resetSystemConfigToDefault = resetSystemConfigToDefault;
  w.preloadSystemConfig = preloadSystemConfig;
  w.getCachedSystemConfig = getCachedSystemConfig;
  w.onRopCalcModeChange = onRopCalcModeChange;
  w.addCategoryRuleRow = addCategoryRuleRow;
  w.importDbCategoriesToRules = importDbCategoriesToRules;
  w.removeCategoryRuleRow = removeCategoryRuleRow;
  w.updateCategoryRuleField = updateCategoryRuleField;
  w.switchSysConfigSubView = switchSysConfigSubView;
  w.renderTabLabelsEditor = renderTabLabelsEditor;
  w.filterTabLabelsEditor = filterTabLabelsEditor;
  w.onTabLabelDraftInput = onTabLabelDraftInput;
  w.resetSingleTabLabel = resetSingleTabLabel;
  w.saveCustomTabLabels = saveCustomTabLabels;
  w.resetAllCustomTabLabels = resetAllCustomTabLabels;
  w.loadDeletedRecords = loadDeletedRecords;
  w.filterDeletedRecords = filterDeletedRecords;
  w.restoreDeletedRecord = restoreDeletedRecord;
  w.loadSysActivityLogs = loadSysActivityLogs;
  w.filterSysActivityLogs = filterSysActivityLogs;
  w.pruneSysActivityLogs = pruneSysActivityLogs;
  w.loadSysTeamsMessages = loadSysTeamsMessages;
  w.filterSysTeamsMessages = filterSysTeamsMessages;
  w.recallSysTeamsMessage = recallSysTeamsMessage;
  w.deleteSysTeamsMessage = deleteSysTeamsMessage;
  w.deleteSysTeamsMessagesBulk = deleteSysTeamsMessagesBulk;
  w.loadSysNvlItems = loadSysNvlItems;
  w.onSysNvlFilterChange = onSysNvlFilterChange;
  w.goSysNvlPage = goSysNvlPage;
  w.toggleSysNvlRowSelect = toggleSysNvlRowSelect;
  w.toggleSysNvlSelectPage = toggleSysNvlSelectPage;
  w.openSysNvlModal = openSysNvlModal;
  w.closeSysNvlModal = closeSysNvlModal;
  w.onSysNvlTypeNameChange = onSysNvlTypeNameChange;
  w.saveSysNvlItem = saveSysNvlItem;
  w.deleteSysNvlItem = deleteSysNvlItem;
  w.bulkDeleteSysNvlItems = bulkDeleteSysNvlItems;
  w.exportSysNvlExcel = exportSysNvlExcel;
  w.openSysNvlImportModal = openSysNvlImportModal;
  w.closeSysNvlImportModal = closeSysNvlImportModal;
  w.onSysNvlImportModeChange = onSysNvlImportModeChange;
  w.handleSysNvlImportFileSelect = handleSysNvlImportFileSelect;
  w.executeSysNvlImport = executeSysNvlImport;
}
