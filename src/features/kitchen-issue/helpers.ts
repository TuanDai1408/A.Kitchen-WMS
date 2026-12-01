import { gFnbSitesList } from '../app-shell/navigation';
import { DEFAULT_SITES_LIST } from '../auth/constants';
export { formatVND, formatNumber } from '../../ts/utils/formatters';

export function getSiteFullLabel(siteCode?: string): string {
  if (!siteCode) return 'K001 - MN Bếp Ăn Đại Học Hùng Vương';
  const cleanCode = siteCode.trim().toUpperCase();
  if (cleanCode === 'ALL') return 'Tất cả điểm bán (Toàn chuỗi)';

  const matchDef = (DEFAULT_SITES_LIST as any[]).find((s: any) => s.code && s.code.toUpperCase() === cleanCode);
  if (matchDef) {
    const rawName = (matchDef.name || matchDef.ten || '').trim();
    if (rawName.toUpperCase().startsWith(cleanCode)) {
      return rawName;
    }
    return `${cleanCode} - ${rawName}`;
  }

  const sites = (gFnbSitesList && gFnbSitesList.length > 0 ? gFnbSitesList : DEFAULT_SITES_LIST) as any[];
  const match = sites.find((s: any) => s.code && s.code.toUpperCase() === cleanCode);
  if (match) {
    const rawName = (match.name || match.ten || '').trim();
    if (rawName.toUpperCase().startsWith(cleanCode)) {
      return rawName;
    }
    return `${cleanCode} - ${rawName}`;
  }
  return cleanCode;
}

export function getActiveKitchenIssueSite(): string {
  const globalSel = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value;
  if (globalSel && globalSel.trim()) return globalSel.trim().toUpperCase();

  try {
    const saved = localStorage.getItem('orbit_user_site');
    if (saved && saved.trim()) return saved.trim().toUpperCase();
  } catch (e) {}

  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (w.gCurrentUser && w.gCurrentUser.assignedSite) {
    return w.gCurrentUser.assignedSite.trim().toUpperCase();
  }

  const sel = document.getElementById('kitchenIssueSiteSelect') as HTMLSelectElement | null;
  if (sel && sel.value) return sel.value.trim().toUpperCase();

  return 'ALL';
}

export function updateKitchenIssueSiteDisplay(siteCode?: string): void {
  const code = (siteCode || getActiveKitchenIssueSite()).toUpperCase();
  const label = getSiteFullLabel(code);
  const badgeEl = document.getElementById('kitchenIssueCurrentSiteBadge');
  if (badgeEl) {
    badgeEl.textContent = label;
  }
  const sel = document.getElementById('kitchenIssueSiteSelect') as HTMLSelectElement | null;
  if (sel) {
    sel.innerHTML = `<option value="${code}" selected>${label}</option>`;
    sel.value = code;
  }
}

export function populateKitchenIssueSiteDropdown(): void {
  updateKitchenIssueSiteDisplay();
  const sel = document.getElementById('kitchenIssueSiteSelect') as HTMLSelectElement | null;
  if (!sel) return;

  const currentVal = getActiveKitchenIssueSite();
  const sites = gFnbSitesList || [];

  let html = `<option value="ALL" ${currentVal === 'ALL' ? 'selected' : ''}>Tất cả điểm bán (Toàn chuỗi)</option>`;
  sites.forEach((s: any) => {
    if (!s.code || s.code.toUpperCase() === 'ALL') return;
    const isSel = s.code.toUpperCase() === currentVal.toUpperCase() ? 'selected' : '';
    html += `<option value="${s.code}" ${isSel}>${s.code} - ${s.name || s.ten} (${s.region || 'Miền Nam'})</option>`;
  });

  sel.innerHTML = html;
}

export type IssuePurposeKey =
  | 'Ngoài định mức (đã có duyệt)'
  | 'Điều chuyển sang site khác'
  | 'Vật tư tiêu hao (VTTH)'
  | 'Khác';

export function composeIssuePurpose(purpose: string, detail?: string): string {
  const cleanDetail = (detail || '').trim();
  if (purpose === 'Điều chuyển sang site khác') {
    return cleanDetail
      ? `Điều chuyển sang site khác. Site nhận: ${cleanDetail}`
      : 'Điều chuyển sang site khác';
  }
  if (purpose === 'Khác') {
    return cleanDetail ? `Khác: ${cleanDetail}` : 'Khác';
  }
  return purpose || 'Ngoài định mức (đã có duyệt)';
}

export function parseIssuePurpose(raw?: string): {
  purpose: IssuePurposeKey;
  detail: string;
} {
  const s = (raw || '').trim();
  if (!s || s === 'Ngoài định mức (đã có duyệt)') {
    return { purpose: 'Ngoài định mức (đã có duyệt)', detail: '' };
  }
  if (s.startsWith('Điều chuyển sang site khác')) {
    const m = s.match(/Site nhận:\s*(.+)$/i);
    return {
      purpose: 'Điều chuyển sang site khác',
      detail: m ? m[1].trim() : ''
    };
  }
  if (s === 'Vật tư tiêu hao (VTTH)') {
    return { purpose: 'Vật tư tiêu hao (VTTH)', detail: '' };
  }
  if (s === 'Khác') {
    return { purpose: 'Khác', detail: '' };
  }
  if (s.startsWith('Khác:')) {
    return { purpose: 'Khác', detail: s.slice(5).trim() };
  }
  return { purpose: 'Khác', detail: s };
}

