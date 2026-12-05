import { escapeHtml } from '@/ts/utils/formatters';
import { showLoading, hideLoading, showToast } from '@/features/app-shell/ui-feedback';

declare const lucide: any;

export interface SiteTeamsChannel {
  site_code: string;
  site_label: string;
  channel_name: string;
  channel_url: string;
  has_webhook: boolean;
  webhook_url?: string;
  sort_order?: number;
}

export interface VoucherTeamsForwardInput {
  targetSiteCode: string;
  maCT: string;
  siteName: string;
  loaiHoaDon: string;
  ngayXuat: string;
  ngayNhan: string;
  nhaCungCap?: string;
  nguoiGiao?: string;
  nguoiNhan?: string;
  ghiChu?: string;
  nguoiNhap?: string;
  docType?: 'voucher' | 'meal_acceptance';
  customFacts?: Array<{ label: string; value: string }>;
  files: Array<{ name: string; url: string; type?: string }>;
}

export interface VoucherTeamsForwardResult {
  status: 'sent' | 'copied_manual' | 'webhook_error' | 'no_channel';
  channel?: SiteTeamsChannel;
  messageText: string;
  error?: string;
}

const FALLBACK_TEAMS_CHANNELS: SiteTeamsChannel[] = [
  {
    site_code: 'K505',
    site_label: 'Đa Phúc',
    channel_name: '1.SACN - ĐA PHÚC',
    channel_url: 'https://teams.microsoft.com/l/channel/19%3A99fc57ae2f6a4903882192d1ed7fa80f%40thread.tacv2/1.SACN%20-%20%C4%90A%20PH%C3%9AC?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
    has_webhook: false,
    sort_order: 1
  },
  {
    site_code: 'K501',
    site_label: 'Sandlau',
    channel_name: '2.SACN - SANLDAU',
    channel_url: 'https://teams.microsoft.com/l/channel/19%3A346a0f7037414aa48129020be46729c2%40thread.tacv2/2.SACN%20-%20SANLDAU?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
    has_webhook: false,
    sort_order: 2
  },
  {
    site_code: 'K500',
    site_label: 'Benk (Hòa Bình)',
    channel_name: '3.SACN - BENK',
    channel_url: 'https://teams.microsoft.com/l/channel/19%3Ac7ffdf03d6034abf8afae260231e89e3%40thread.tacv2/3.SACN%20-%20BENK?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
    has_webhook: false,
    sort_order: 3
  },
  {
    site_code: 'K001',
    site_label: 'Hùng Vương',
    channel_name: '4.SACN - ĐH HÙNG VƯƠNG',
    channel_url: 'https://teams.microsoft.com/l/channel/19%3Afcd4ecf2d0de4327922494814e0a8d3a%40thread.tacv2/4.SACN%20-%20%C4%90H%20H%C3%99NG%20V%C6%AF%C6%A0NG?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
    has_webhook: false,
    sort_order: 4
  },
  {
    site_code: 'K005',
    site_label: 'Hub Thuận An',
    channel_name: '5.SACN - HUB THUẬN AN',
    channel_url: 'https://teams.microsoft.com/l/channel/19%3A314ce21499294ca380aebbaa76a2468b%40thread.tacv2/5.SACN%20-%20HUB%20THU%E1%BA%ACN%20AN?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
    has_webhook: false,
    sort_order: 5
  },
  {
    site_code: 'K004',
    site_label: 'Trường Thuận An',
    channel_name: '6.SACN - TRƯỜNG LIÊN CẤP THUẬN AN',
    channel_url: 'https://teams.microsoft.com/l/channel/19%3Af02b2214a24d4d33a1ed484510206064%40thread.tacv2/6.SACN%20-%20TR%C6%AF%E1%BB%9CNG%20LI%C3%8AN%20C%E1%BA%A4P%20THU%E1%BA%ACN%20AN?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
    has_webhook: false,
    sort_order: 6
  }
];

let _teamsChannels: SiteTeamsChannel[] = [...FALLBACK_TEAMS_CHANNELS];
let _lastCopiedTeamsText = '';
let _userTouchedForwardToggle = false;
let _userTouchedMaForwardToggle = false;

function extractCode(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.toUpperCase() === 'ALL') return 'ALL';
  const codeMatch = s.match(/\b([KD]\d{3}|R\d{3})\b/i) || s.match(/^([A-Za-z]\d{2,4})\b/);
  if (codeMatch) return codeMatch[1].toUpperCase();
  return s.split(' - ')[0].trim().toUpperCase();
}

function getCurrentActiveSiteRaw(): string {
  const w = window as any;
  const globalBranch = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '';
  const appBranch = String(w.App?.currentBranch || '').trim();
  const assignedSite = String(w.gCurrentUser?.assignedSite || '').trim();
  const storedSite = typeof localStorage !== 'undefined' ? String(localStorage.getItem('orbit_user_site') || '').trim() : '';
  const ctSite = (document.getElementById('ctSite') as HTMLSelectElement | null)?.value || '';
  const taskbarText = document.getElementById('taskbarSiteName')?.textContent?.trim() || '';

  if (globalBranch.trim().toUpperCase() === 'ALL' || appBranch.toLowerCase() === 'all') {
    return 'ALL';
  }
  return globalBranch || appBranch || assignedSite || storedSite || ctSite || taskbarText || '';
}

function getCurrentActiveSiteCode(): string {
  return extractCode(getCurrentActiveSiteRaw());
}

function isAdminAllSitesTeamsMode(): boolean {
  const w = window as any;
  const curUser = w.gCurrentUser;
  const canSwitch = typeof w.canUserSwitchSite === 'function'
    ? w.canUserSwitchSite(curUser)
    : (curUser?.role === 'ADMIN');
  const activeCode = getCurrentActiveSiteCode();
  return Boolean(canSwitch && activeCode === 'ALL');
}

const SITE_KEYWORD_FALLBACKS: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /h[oò]a\s*b[iì]nh|hoa\s*binh|\bbenk\b/i, code: 'K500' },
  { pattern: /[đd]a\s*ph[uú]c|da\s*phuc/i, code: 'K505' },
  { pattern: /sandlau|sanldau/i, code: 'K501' },
  { pattern: /h[uù]ng\s*v[uươ]+ng|hung\s*vuong/i, code: 'K001' },
  { pattern: /hub\s*thu[aậ]n\s*an/i, code: 'K005' },
  { pattern: /thu[aậ]n\s*an/i, code: 'K004' }
];

function findTeamsChannelForSite(rawSite: string): SiteTeamsChannel | undefined {
  const code = extractCode(rawSite);
  const byCode = _teamsChannels.find(c => c.site_code.toUpperCase() === code);
  if (byCode) return byCode;

  const lower = String(rawSite || '').trim().toLowerCase();
  if (!lower) return undefined;

  for (const rule of SITE_KEYWORD_FALLBACKS) {
    if (rule.pattern.test(lower)) {
      const kwMatch = _teamsChannels.find(c => c.site_code.toUpperCase() === rule.code);
      if (kwMatch) return kwMatch;
    }
  }

  return _teamsChannels.find(c => {
    const lbl = c.site_label.toLowerCase();
    const chName = c.channel_name.toLowerCase();
    return lower.includes(lbl) || chName.includes(lower);
  });
}

function isSafeTeamsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(String(rawUrl || '').trim());
    return u.protocol === 'https:' && (u.hostname.toLowerCase() === 'teams.microsoft.com' || u.hostname.toLowerCase() === 'teams.live.com');
  } catch {
    return false;
  }
}

export function getSiteTeamsChannels(): SiteTeamsChannel[] {
  return _teamsChannels;
}

export function getTeamsForwardDefaultEnabled(): boolean {
  const w = window as any;
  if (w.gSystemConfig && typeof w.gSystemConfig.voucher_forward_teams_default === 'boolean') {
    return w.gSystemConfig.voucher_forward_teams_default;
  }
  return true;
}

export function applyTeamsDefaultToggle(force: boolean = false): void {
  const toggle = document.getElementById('ctForwardTeamsToggle') as HTMLInputElement | null;
  if (toggle) {
    if (force || !_userTouchedForwardToggle) {
      toggle.checked = getTeamsForwardDefaultEnabled();
      if (force) _userTouchedForwardToggle = false;
    }
    onVoucherTeamsTargetChange();
  }
  applyMaTeamsDefaultToggle(force);
}

export function onVoucherForwardToggleChange(): void {
  _userTouchedForwardToggle = true;
  onVoucherTeamsTargetChange();
}

export function applyMaTeamsDefaultToggle(force: boolean = false): void {
  const toggle = document.getElementById('maForwardTeamsToggle') as HTMLInputElement | null;
  if (!toggle) return;
  if (force || !_userTouchedMaForwardToggle) {
    toggle.checked = getTeamsForwardDefaultEnabled();
    if (force) _userTouchedMaForwardToggle = false;
  }
  onMealAcceptanceTeamsTargetChange();
}

export function onMaTeamsForwardToggleChange(): void {
  _userTouchedMaForwardToggle = true;
  onMealAcceptanceTeamsTargetChange();
}

export function resolveTeamsChannelForSite(rawSite?: string): SiteTeamsChannel | undefined {
  return findTeamsChannelForSite(rawSite || getCurrentActiveSiteRaw());
}

export async function loadSiteTeamsChannels(): Promise<void> {
  const w = window as any;
  if (typeof w.preloadSystemConfig === 'function') {
    w.preloadSystemConfig().then(() => applyTeamsDefaultToggle(false)).catch(() => {});
  }
  applyTeamsDefaultToggle(false);
  renderSiteTeamsChannelsPanel();
  syncVoucherTeamsSelector();
  syncMealAcceptanceTeamsSelector();
  renderSysConfigTeamsPanel();

  try {
    const res = await fetch('/api/teams-channels');
    if (!res.ok) return;
    const json = await res.json();
    if (json.success && Array.isArray(json.data) && json.data.length > 0) {
      _teamsChannels = json.data;
      renderSiteTeamsChannelsPanel();
      syncVoucherTeamsSelector();
      syncMealAcceptanceTeamsSelector();
      renderSysConfigTeamsPanel();
    }
  } catch {
    // Keep fallback channels silently
  }
}

export function renderSiteTeamsChannelsPanel(): void {
  const card = document.getElementById('ctTeamsDirectoryCard');
  const grid = document.getElementById('ctTeamsChannelsGrid');
  const canShowDirectory = isAdminAllSitesTeamsMode();
  if (card) {
    card.classList.toggle('hidden', !canShowDirectory);
  }
  if (!grid || !canShowDirectory) return;

  const activeCode = getCurrentActiveSiteCode();

  grid.innerHTML = _teamsChannels.map(ch => {
    const isCurrent = activeCode && activeCode === ch.site_code.toUpperCase();
    const safeUrl = isSafeTeamsUrl(ch.channel_url) ? ch.channel_url : '#';
    return `
      <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer"
         class="group flex items-center justify-between gap-2.5 p-3 rounded-xl border transition-all ${
           isCurrent
             ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-950/30 ring-1 ring-brand-500/20'
             : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/40 hover:border-brand-400 dark:hover:border-brand-600'
         }">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="text-xs font-semibold text-gray-900 dark:text-white truncate">${escapeHtml(ch.site_label)}</span>
            ${isCurrent ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-brand-600 text-white shrink-0">Site đang chọn</span>' : ''}
          </div>
          <div class="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">${escapeHtml(ch.channel_name)}</div>
          <div class="flex items-center gap-1.5 mt-1 text-[10px] font-medium ${ch.has_webhook ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400 dark:text-gray-500'}">
            <span class="w-1.5 h-1.5 rounded-full ${ch.has_webhook ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}"></span>
            <span>${ch.has_webhook ? 'Gửi tự động (Webhook)' : 'Mở kênh / Copy nhanh'}</span>
          </div>
        </div>
        <div class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
        </div>
      </a>
    `;
  }).join('');

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: grid });
  }
}

function populateTeamsTargetSelect(select: HTMLSelectElement | null): void {
  if (!select) return;

  const allowSelectAll = isAdminAllSitesTeamsMode();
  const rawSite = getCurrentActiveSiteRaw();
  const activeCode = getCurrentActiveSiteCode();
  const prevVal = select.value;

  if (allowSelectAll) {
    select.innerHTML = _teamsChannels.map(ch => {
      const modeTag = ch.has_webhook ? ' (Tự động)' : '';
      return `<option value="${escapeHtml(ch.site_code)}">${escapeHtml(ch.site_label)} — ${escapeHtml(ch.channel_name)}${modeTag}</option>`;
    }).join('');

    if (prevVal && _teamsChannels.some(c => c.site_code === prevVal)) {
      select.value = prevVal;
    }
  } else {
    const matched = findTeamsChannelForSite(rawSite);
    if (matched) {
      const modeTag = matched.has_webhook ? ' (Tự động)' : '';
      select.innerHTML = `<option value="${escapeHtml(matched.site_code)}" selected>${escapeHtml(matched.site_label)} — ${escapeHtml(matched.channel_name)}${modeTag}</option>`;
      select.value = matched.site_code;
    } else {
      const fallbackLabel = activeCode && activeCode !== 'ALL' ? activeCode : 'Site hiện tại';
      select.innerHTML = `<option value="" selected>${escapeHtml(fallbackLabel)} — Chưa gắn kênh Teams</option>`;
      select.value = '';
    }
  }
}

function updateTeamsTargetDomState(ids: {
  toggleId: string;
  selectId: string;
  hintId: string;
  openLinkId: string;
  disabledText: string;
  autoHint: (ch: SiteTeamsChannel) => string;
  manualHint: (ch: SiteTeamsChannel) => string;
}): void {
  const toggle = document.getElementById(ids.toggleId) as HTMLInputElement | null;
  const select = document.getElementById(ids.selectId) as HTMLSelectElement | null;
  const hint = document.getElementById(ids.hintId);
  const openLink = document.getElementById(ids.openLinkId) as HTMLAnchorElement | null;
  if (!select) return;

  const allowSelectAll = isAdminAllSitesTeamsMode();
  const enabled = toggle ? toggle.checked : true;
  select.disabled = !enabled || !allowSelectAll;
  select.classList.toggle('opacity-80', !allowSelectAll);
  select.classList.toggle('cursor-not-allowed', !allowSelectAll);

  const ch = _teamsChannels.find(c => c.site_code === select.value);
  if (openLink) {
    if (ch && isSafeTeamsUrl(ch.channel_url)) {
      openLink.href = ch.channel_url;
      openLink.classList.remove('hidden');
    } else {
      openLink.classList.add('hidden');
    }
  }

  if (hint) {
    if (!enabled) {
      hint.textContent = ids.disabledText;
    } else if (!ch) {
      hint.textContent = 'Site hiện tại chưa được cấu hình kênh Microsoft Teams riêng.';
    } else if (ch.has_webhook) {
      hint.textContent = ids.autoHint(ch);
    } else {
      hint.textContent = ids.manualHint(ch);
    }
  }
}

export function syncVoucherTeamsSelector(): void {
  const select = document.getElementById('ctForwardTeamsSite') as HTMLSelectElement | null;
  populateTeamsTargetSelect(select);
  onVoucherTeamsTargetChange();
  syncMealAcceptanceTeamsSelector();
}

export function syncMealAcceptanceTeamsSelector(): void {
  const select = document.getElementById('maForwardTeamsSite') as HTMLSelectElement | null;
  populateTeamsTargetSelect(select);
  onMealAcceptanceTeamsTargetChange();
}

export function onVoucherTeamsTargetChange(): void {
  updateTeamsTargetDomState({
    toggleId: 'ctForwardTeamsToggle',
    selectId: 'ctForwardTeamsSite',
    hintId: 'ctForwardTeamsHint',
    openLinkId: 'ctForwardTeamsOpenLink',
    disabledText: 'Chỉ lưu chứng từ trên hệ thống, không chuyển tiếp lên Microsoft Teams.',
    autoHint: (ch) => `Khi bấm Lưu chứng từ, hệ thống tự động đăng thông tin + ảnh lên kênh "${ch.channel_name}".`,
    manualHint: (ch) => `Khi bấm Lưu chứng từ, hệ thống tự động copy nội dung & link ảnh kèm nút mở nhanh kênh "${ch.channel_name}".`
  });
}

export function onMealAcceptanceTeamsTargetChange(): void {
  updateTeamsTargetDomState({
    toggleId: 'maForwardTeamsToggle',
    selectId: 'maForwardTeamsSite',
    hintId: 'maForwardTeamsHint',
    openLinkId: 'maForwardTeamsOpenLink',
    disabledText: 'Chỉ lưu bản ký biên bản trên hệ thống, không chuyển tiếp lên Microsoft Teams.',
    autoHint: (ch) => `Khi bấm Upload bản ký hoặc Gửi Teams, hệ thống tự động đăng thông tin + bản đã ký lên kênh "${ch.channel_name}".`,
    manualHint: (ch) => `Khi bấm Upload bản ký hoặc Gửi Teams, hệ thống tự động copy nội dung & link bản ký kèm nút mở nhanh kênh "${ch.channel_name}".`
  });
}

export function buildVoucherTeamsMessage(info: VoucherTeamsForwardInput): string {
  const maCT = String(info.maCT || '').trim();
  const loai = String(info.loaiHoaDon || '').trim();
  const isMealAcceptance = info.docType === 'meal_acceptance';
  const headerParts = [maCT, loai].filter(Boolean).join(' — ');
  const lines: string[] = [
    isMealAcceptance
      ? (headerParts ? `[BIÊN BẢN NGHIỆM THU ĐÃ KÝ] ${headerParts}` : `[BIÊN BẢN NGHIỆM THU ĐÃ KÝ]`)
      : (headerParts ? `[CHỨNG TỪ MỚI] ${headerParts}` : `[CHỨNG TỪ MỚI]`)
  ];

  if (Array.isArray(info.customFacts) && info.customFacts.length > 0) {
    info.customFacts.forEach(f => {
      if (f?.label && f?.value) {
        lines.push(`• ${f.label}: ${f.value}`);
      }
    });
  } else {
    const siteName = String(info.siteName || '').trim();
    const ncc = String(info.nhaCungCap || '').trim();
    const ngayXuat = String(info.ngayXuat || '').trim();
    const ngayNhan = String(info.ngayNhan || '').trim();
    const nguoiGiao = String(info.nguoiGiao || '').trim();
    const nguoiNhan = String(info.nguoiNhan || '').trim();
    const ghiChu = String(info.ghiChu || '').trim();
    const nguoiNhap = String(info.nguoiNhap || '').trim();

    if (siteName) lines.push(`• Site: ${siteName}`);
    if (ncc) lines.push(`• Nhà cung cấp: ${ncc}`);
    if (ngayXuat && ngayNhan) {
      lines.push(`• Ngày xuất / nhận: ${ngayXuat} / ${ngayNhan}`);
    } else if (ngayXuat) {
      lines.push(`• Ngày xuất: ${ngayXuat}`);
    } else if (ngayNhan) {
      lines.push(`• Ngày nhận: ${ngayNhan}`);
    }
    if (nguoiGiao && nguoiNhan) {
      lines.push(`• Giao / Nhận: ${nguoiGiao} → ${nguoiNhan}`);
    } else if (nguoiGiao) {
      lines.push(`• Người giao: ${nguoiGiao}`);
    } else if (nguoiNhan) {
      lines.push(`• Người nhận: ${nguoiNhan}`);
    }
    if (ghiChu) lines.push(`• Ghi chú: ${ghiChu}`);
    if (nguoiNhap) lines.push(`• Người lập: ${nguoiNhap}`);
  }

  if (info.files && info.files.length > 0) {
    lines.push(`• ${isMealAcceptance ? 'Bản đã ký đính kèm' : 'Tệp chứng từ'} (${info.files.length}):`);
    info.files.forEach((f, idx) => {
      lines.push(`  ${idx + 1}. ${f.name}: ${f.url}`);
    });
  }
  return lines.join('\n');
}

export async function copyLastVoucherTeamsMessage(): Promise<void> {
  if (!_lastCopiedTeamsText) {
    showToast('Chưa có nội dung chứng từ để sao chép.');
    return;
  }
  try {
    await navigator.clipboard.writeText(_lastCopiedTeamsText);
    showToast('Đã sao chép nội dung chứng từ + link tệp! Dán (Ctrl+V) vào Group Teams để gửi.');
  } catch {
    showToast('Trình duyệt chặn tự động sao chép, vui lòng chọn và copy thủ công.');
  }
}

export async function forwardVoucherToTeams(info: VoucherTeamsForwardInput): Promise<VoucherTeamsForwardResult> {
  const targetCode = extractCode(info.targetSiteCode || info.siteName);
  const channel = _teamsChannels.find(c => c.site_code.toUpperCase() === targetCode);
  const messageText = buildVoucherTeamsMessage(info);
  _lastCopiedTeamsText = messageText;

  if (!channel) {
    return { status: 'no_channel', messageText, error: 'Chưa có kênh Microsoft Teams cho site này.' };
  }

  if (channel.has_webhook) {
    try {
      const resp = await fetch('/api/teams-channels/forward', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docType: info.docType || 'voucher',
          siteCode: channel.site_code,
          maCT: info.maCT,
          siteName: info.siteName,
          loaiHoaDon: info.loaiHoaDon,
          ngayXuat: info.ngayXuat,
          ngayNhan: info.ngayNhan,
          nhaCungCap: info.nhaCungCap,
          nguoiGiao: info.nguoiGiao,
          nguoiNhan: info.nguoiNhan,
          ghiChu: info.ghiChu,
          nguoiNhap: info.nguoiNhap,
          customFacts: info.customFacts,
          files: info.files
        })
      });
      const json = await resp.json();
      if (json.success && json.mode === 'webhook') {
        return { status: 'sent', channel, messageText };
      }
      // Fallback: copy to clipboard if webhook failed or not configured on server
      try { await navigator.clipboard.writeText(messageText); } catch {}
      return {
        status: json.mode === 'manual_required' ? 'copied_manual' : 'webhook_error',
        channel,
        messageText,
        error: json.error
      };
    } catch (err: any) {
      try { await navigator.clipboard.writeText(messageText); } catch {}
      return { status: 'webhook_error', channel, messageText, error: err?.message || 'Lỗi kết nối Teams' };
    }
  }

  // Channel has no webhook configured yet -> copy formatted text & links to clipboard
  try { await navigator.clipboard.writeText(messageText); } catch {}
  return { status: 'copied_manual', channel, messageText };
}

export function renderSysConfigTeamsPanel(): void {
  const defaultToggleEl = document.getElementById('cfg_voucher_forward_teams_default') as HTMLInputElement | null;
  if (defaultToggleEl) {
    defaultToggleEl.checked = getTeamsForwardDefaultEnabled();
  }

  const listEl = document.getElementById('sysConfigTeamsRows');
  if (!listEl) return;

  listEl.innerHTML = _teamsChannels.map((ch, idx) => `
    <div class="rounded-xl border border-gray-200 dark:border-gray-800 p-4 space-y-3 bg-white dark:bg-white/3" data-teams-idx="${idx}">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">${escapeHtml(ch.site_code)}</span>
          <span class="text-sm font-bold text-gray-900 dark:text-white">${escapeHtml(ch.site_label)}</span>
          <span class="text-xs text-gray-400">· ${escapeHtml(ch.channel_name)}</span>
        </div>
        <span class="inline-flex items-center gap-1.5 text-xs font-semibold ${ch.has_webhook ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}">
          <span class="w-1.5 h-1.5 rounded-full ${ch.has_webhook ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}"></span>
          ${ch.has_webhook ? 'Đã bật gửi tự động' : 'Chưa gắn Webhook'}
        </span>
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div>
          <label for="ctTeamsUrl_${escapeHtml(ch.site_code)}" class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Link kênh Microsoft Teams</label>
          <input type="url" id="ctTeamsUrl_${escapeHtml(ch.site_code)}" value="${escapeHtml(ch.channel_url)}" placeholder="https://teams.microsoft.com/l/channel/..." class="input text-xs py-2 w-full">
        </div>
        <div>
          <label for="ctTeamsWebhook_${escapeHtml(ch.site_code)}" class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Teams Workflow Webhook URL (gửi tự động)</label>
          <input type="url" id="ctTeamsWebhook_${escapeHtml(ch.site_code)}" value="${escapeHtml(ch.webhook_url || '')}" placeholder="https://prod-xx...logic.azure.com:443/workflows/..." class="input text-xs py-2 w-full font-mono">
        </div>
      </div>
    </div>
  `).join('');

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: listEl });
  }
}

export function openTeamsWebhookConfigModal(): void {
  renderSysConfigTeamsPanel();
}

export function closeTeamsWebhookConfigModal(): void {
  // No-op: configuration moved inline into System Config tab
}

export async function saveTeamsWebhookConfig(): Promise<void> {
  const payload = _teamsChannels.map(ch => {
    const urlInput = document.getElementById(`ctTeamsUrl_${ch.site_code}`) as HTMLInputElement | null;
    const whInput = document.getElementById(`ctTeamsWebhook_${ch.site_code}`) as HTMLInputElement | null;
    return {
      site_code: ch.site_code,
      site_label: ch.site_label,
      channel_name: ch.channel_name,
      channel_url: urlInput?.value.trim() || ch.channel_url,
      webhook_url: whInput?.value.trim() || '',
      sort_order: ch.sort_order || 99
    };
  });

  const defaultToggleEl = document.getElementById('cfg_voucher_forward_teams_default') as HTMLInputElement | null;
  const w = window as any;

  showLoading('Đang lưu cấu hình kênh Microsoft Teams...');
  try {
    const res = await fetch('/api/teams-channels', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channels: payload })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast('Lỗi: ' + (json.error || 'Không thể lưu cấu hình'));
      return;
    }

    if (defaultToggleEl) {
      const userEmail = String(w.gCurrentUser?.email || '');
      const cfgResp = await fetch('/api/system/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Email': userEmail
        },
        body: JSON.stringify({
          requestorEmail: userEmail,
          settings: { voucher_forward_teams_default: defaultToggleEl.checked }
        })
      });
      const cfgJson = await cfgResp.json().catch(() => ({}));
      if (!cfgResp.ok || !cfgJson.success) {
        showToast(cfgJson.error || 'Đã lưu kênh Teams, nhưng không thể lưu tùy chọn mặc định.');
      } else {
        w.gSystemConfig = { ...(w.gSystemConfig || {}), ...(cfgJson.data || { voucher_forward_teams_default: defaultToggleEl.checked }) };
        if (typeof w.preloadSystemConfig === 'function') {
          await w.preloadSystemConfig(true);
        }
        applyTeamsDefaultToggle(true);
      }
    }

    showToast('Đã lưu cấu hình kênh Microsoft Teams thành công!');
    await loadSiteTeamsChannels();
  } catch (err: any) {
    showToast('Lỗi kết nối: ' + (err?.message || String(err)));
  } finally {
    hideLoading();
  }
}
