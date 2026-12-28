import { SiteMasterItem } from './types';
import { showAppConfirmModal } from '../app-shell/ui-feedback';
import { App, gFnbSitesList, initFnbSiteSelectors } from '../app-shell/navigation';

declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const showToast: (msg: string, type?: string) => void;
declare const getAppSitesList: () => any[];
declare const lucide: any;

let gAllSitesMaster: SiteMasterItem[] = [];
let gActiveSiteGroupFilter: 'ALL' | 'SITE' | 'HUB' | 'CANTEEN' = 'ALL';
let gSiteSearchQuery = '';

function escHtml(s: any): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const w = window as any;
  const email = w.gCurrentUser?.email || localStorage.getItem('orbit_user_email') || '';
  if (email) headers['X-User-Email'] = email;
  return headers;
}

export function resolveSiteGroup(s: SiteMasterItem): 'SITE' | 'HUB' | 'CANTEEN' {
  const raw = String(s.site_type || '').toUpperCase().trim();
  if (raw === 'CANTEEN' || raw === 'HUB' || raw === 'SITE') return raw;
  const code = String(s.code || '').toUpperCase().trim();
  if (code === 'K001' || code === 'R515') return 'CANTEEN';
  if (code === 'K005' || code === 'K504' || code === 'K505') return 'HUB';
  return 'SITE';
}

export function filterFnbSitesByGroup(group: 'ALL' | 'SITE' | 'HUB' | 'CANTEEN'): void {
  gActiveSiteGroupFilter = group || 'ALL';
  renderFnbSites(gAllSitesMaster);
}

export function onFnbSiteSearch(val: string): void {
  gSiteSearchQuery = String(val || '').trim().toLowerCase();
  renderFnbSites(gAllSitesMaster);
}

/**
 * Đồng bộ danh sách Site toàn hệ thống sau khi Thêm / Sửa / Xóa:
 * - Làm mới App.siteObjs, App.sites, gFnbSitesList
 * - Cập nhật #globalBranchSelect, #taskbarSiteName, các dropdown chọn site của tất cả phân hệ
 */
async function syncGlobalSitesAfterCrud(oldCode?: string, newCode?: string, newFullName?: string): Promise<void> {
  try {
    const [initResp, brResp] = await Promise.all([
      fetch('/api/init?nocache=1', { cache: 'no-store' }),
      fetch('/api/branches?nocache=1&include_inactive=1', { cache: 'no-store' })
    ]);
    const [initJson, brJson] = await Promise.all([
      initResp.json().catch(() => null),
      brResp.json().catch(() => null)
    ]);

    if (initJson?.success && initJson.data) {
      App.siteObjs = initJson.data.siteObjs || [];
      App.sites = initJson.data.sites || [];
    }

    if (brJson?.success && Array.isArray(brJson.data)) {
      gAllSitesMaster = brJson.data;
      const activeOnly = brJson.data.filter((s: any) => Number(s.is_active ?? 1) !== 0);
      gFnbSitesList.splice(
        0,
        gFnbSitesList.length,
        ...activeOnly.map((s: any) => ({
          id: s.code,
          code: s.code,
          name: s.name,
          region: s.region || 'Miền Nam',
          address: s.address || '',
          phone: s.phone || '',
          budget: s.budget || 0,
          site_type: s.site_type || 'SITE'
        }))
      );
    }

    // Cập nhật lại toàn bộ dropdown chọn site trên các tab
    if (typeof initFnbSiteSelectors === 'function') {
      initFnbSiteSelectors();
    }

    const w = window as any;
    const globalSel = document.getElementById('globalBranchSelect') as HTMLSelectElement | null;
    if (globalSel) {
      const prevVal = String(globalSel.value || '').toUpperCase();
      let targetVal = prevVal;
      if (oldCode && newCode && prevVal === oldCode.toUpperCase()) {
        targetVal = newCode.toUpperCase();
        try {
          localStorage.setItem('orbit_user_site', targetVal);
        } catch (_) {}
      }
      const opts = ['<option value="ALL">Tất Cả Điểm Bán (Toàn Chuỗi)</option>'];
      gFnbSitesList.forEach((s: any) => {
        if (!s.code || s.code === 'ALL') return;
        opts.push(`<option value="${escHtml(s.code)}">${escHtml(s.name)}</option>`);
      });
      globalSel.innerHTML = opts.join('');
      if (targetVal) globalSel.value = targetVal;

      // Cập nhật tên hiển thị trên thanh Header nếu đang chọn đúng site vừa sửa
      if (newCode && targetVal === newCode.toUpperCase() && newFullName) {
        const nameEl = document.getElementById('taskbarSiteName');
        if (nameEl) nameEl.textContent = newFullName;
      }
    }

    // Nếu user đang mở tab khác dùng site list (VD: BOM, Tasks) cũng tự cập nhật lại khi cần
    if (typeof w.populateKitchenIssueSiteDropdown === 'function') {
      w.populateKitchenIssueSiteDropdown();
    }
    if (typeof w.populateSitesFor === 'function') {
      ['order', 'ct', 'bc', 'sc', 'hs', 'kk'].forEach((prefix) => {
        try { w.populateSitesFor(prefix, ''); } catch (_) {}
      });
    }

    renderFnbSites(gAllSitesMaster);
  } catch (err) {
    console.warn('syncGlobalSitesAfterCrud warning:', err);
  }
}

export async function loadFnbSites(): Promise<void> {
  try {
    if (typeof showLoading === 'function') showLoading();
    const resp = await fetch('/api/branches?nocache=1&include_inactive=1', { cache: 'no-store' });
    const res = await resp.json();
    if (res.success && Array.isArray(res.data) && res.data.length > 0) {
      gAllSitesMaster = res.data;
      renderFnbSites(gAllSitesMaster);
    } else {
      gAllSitesMaster = (typeof getAppSitesList === 'function' ? getAppSitesList() : []).filter((s) => s.code !== 'ALL');
      renderFnbSites(gAllSitesMaster);
    }
  } catch (err: any) {
    console.error('Error loadFnbSites:', err);
    gAllSitesMaster = (typeof getAppSitesList === 'function' ? getAppSitesList() : []).filter((s) => s.code !== 'ALL');
    renderFnbSites(gAllSitesMaster);
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
    if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
      lucide.createIcons();
    }
  }
}

export function openFnbSiteModal(code?: string): void {
  const modal = document.getElementById('fnbSiteFormModal');
  if (!modal) return;

  const titleEl = document.getElementById('fnbSiteModalTitle');
  const origEl = document.getElementById('fnbSiteOriginalCode') as HTMLInputElement | null;
  const codeEl = document.getElementById('fnbSiteCodeInput') as HTMLInputElement | null;
  const nameEl = document.getElementById('fnbSiteNameInput') as HTMLInputElement | null;
  const typeEl = document.getElementById('fnbSiteTypeInput') as HTMLSelectElement | null;
  const regionEl = document.getElementById('fnbSiteRegionInput') as HTMLSelectElement | null;
  const statusEl = document.getElementById('fnbSiteStatusInput') as HTMLSelectElement | null;
  const addrEl = document.getElementById('fnbSiteAddressInput') as HTMLTextAreaElement | null;
  const phoneEl = document.getElementById('fnbSitePhoneInput') as HTMLInputElement | null;
  const budgetEl = document.getElementById('fnbSiteBudgetInput') as HTMLInputElement | null;

  const existing = code
    ? gAllSitesMaster.find((s) => String(s.code || '').toUpperCase() === String(code).toUpperCase())
    : null;

  if (existing) {
    if (titleEl) titleEl.textContent = `Chỉnh sửa Site ${existing.code}`;
    if (origEl) origEl.value = existing.code;
    if (codeEl) codeEl.value = existing.code;
    const rawName = String(existing.name || '');
    const strippedName = rawName.toUpperCase().startsWith(existing.code.toUpperCase() + ' - ')
      ? rawName.slice(existing.code.length + 3).trim()
      : rawName;
    if (nameEl) nameEl.value = strippedName;
    if (typeEl) typeEl.value = resolveSiteGroup(existing);
    if (regionEl) regionEl.value = existing.region || 'Miền Nam';
    if (statusEl) statusEl.value = Number((existing as any).is_active ?? 1) === 0 ? '0' : '1';
    if (addrEl) addrEl.value = existing.address || '';
    if (phoneEl) phoneEl.value = existing.phone || '';
    if (budgetEl) budgetEl.value = String(Math.round(Number(existing.budget || 1000000)));
  } else {
    if (titleEl) titleEl.textContent = 'Thêm Site SACN mới';
    if (origEl) origEl.value = '';
    if (codeEl) codeEl.value = '';
    if (nameEl) nameEl.value = '';
    if (typeEl) typeEl.value = 'SITE';
    if (regionEl) regionEl.value = 'Miền Nam';
    if (statusEl) statusEl.value = '1';
    if (addrEl) addrEl.value = '';
    if (phoneEl) phoneEl.value = '0900000000';
    if (budgetEl) budgetEl.value = '1000000';
  }

  modal.classList.remove('hidden');
  setTimeout(() => (existing ? nameEl?.focus() : codeEl?.focus()), 30);
  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons({ root: modal });
  }
}

export function closeFnbSiteModal(): void {
  const modal = document.getElementById('fnbSiteFormModal');
  if (modal) modal.classList.add('hidden');
}

export async function saveFnbSiteForm(): Promise<void> {
  const origCode = ((document.getElementById('fnbSiteOriginalCode') as HTMLInputElement | null)?.value || '').trim().toUpperCase();
  const code = ((document.getElementById('fnbSiteCodeInput') as HTMLInputElement | null)?.value || '').trim().toUpperCase().replace(/\s+/g, '');
  const name = ((document.getElementById('fnbSiteNameInput') as HTMLInputElement | null)?.value || '').trim();
  const site_type = ((document.getElementById('fnbSiteTypeInput') as HTMLSelectElement | null)?.value || 'SITE').trim();
  const region = ((document.getElementById('fnbSiteRegionInput') as HTMLSelectElement | null)?.value || 'Miền Nam').trim();
  const is_active = Number((document.getElementById('fnbSiteStatusInput') as HTMLSelectElement | null)?.value ?? '1');
  const address = ((document.getElementById('fnbSiteAddressInput') as HTMLTextAreaElement | null)?.value || '').trim();
  const phone = ((document.getElementById('fnbSitePhoneInput') as HTMLInputElement | null)?.value || '').trim();
  const budget = Math.max(0, Number((document.getElementById('fnbSiteBudgetInput') as HTMLInputElement | null)?.value || 0));

  if (!code || !/^[A-Z0-9_-]{2,20}$/.test(code)) {
    if (typeof showToast === 'function') showToast('Mã Site phải gồm 2–20 ký tự chữ/số (VD: K105)', 'warning');
    document.getElementById('fnbSiteCodeInput')?.focus();
    return;
  }
  if (!name) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập Tên Site SACN', 'warning');
    document.getElementById('fnbSiteNameInput')?.focus();
    return;
  }

  const btn = document.getElementById('btnSaveFnbSite') as HTMLButtonElement | null;
  const origBtnHtml = btn?.innerHTML || '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = 'Đang lưu...';
  }

  try {
    const isEdit = Boolean(origCode);
    const resp = await fetch('/api/branches', {
      method: isEdit ? 'PUT' : 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        original_code: origCode || undefined,
        code,
        name,
        site_type,
        region,
        address,
        phone,
        budget,
        is_active
      })
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      throw new Error(json.error || 'Không thể lưu thông tin Site');
    }

    closeFnbSiteModal();
    await syncGlobalSitesAfterCrud(origCode || undefined, code, json.data?.name || `${code} - ${name}`);
    if (typeof showToast === 'function') {
      showToast(json.message || (isEdit ? 'Đã cập nhật Site và đồng bộ toàn hệ thống!' : 'Đã thêm Site mới và đồng bộ toàn hệ thống!'), 'success');
    }
  } catch (err: any) {
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi lưu thông tin Site', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origBtnHtml;
    }
  }
}

export async function confirmDeleteFnbSite(code: string): Promise<void> {
  const site = gAllSitesMaster.find((s) => String(s.code || '').toUpperCase() === String(code).toUpperCase());
  const label = site ? `${site.code} — ${site.name}` : code;
  const ok = await showAppConfirmModal(
    `Bạn có chắc muốn xóa Site "${label}" khỏi danh mục hệ thống? Các dữ liệu lịch sử cũ không bị xóa nhưng Site sẽ biến mất khỏi bộ lọc chọn điểm bán.`,
    {
      title: 'Xác nhận xóa Site SACN',
      confirmText: 'Xóa Site',
      cancelText: 'Hủy',
      danger: true
    }
  );
  if (!ok) return;

  try {
    if (typeof showLoading === 'function') showLoading('Đang xóa Site và đồng bộ hệ thống...');
    const resp = await fetch(`/api/branches?code=${encodeURIComponent(code)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    const json = await resp.json();
    if (!resp.ok || !json.success) {
      throw new Error(json.error || 'Không thể xóa Site');
    }
    await syncGlobalSitesAfterCrud(code, 'ALL');
    if (typeof showToast === 'function') showToast(json.message || `Đã xóa Site ${code}`, 'success');
  } catch (err: any) {
    if (typeof showToast === 'function') showToast(err?.message || 'Lỗi xóa Site', 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

export function renderFnbSites(sites: SiteMasterItem[]): void {
  if (sites && sites !== gAllSitesMaster) gAllSitesMaster = sites;
  const all = gAllSitesMaster || [];

  const siteCnt = all.filter(s => resolveSiteGroup(s) === 'SITE').length;
  const hubCnt = all.filter(s => resolveSiteGroup(s) === 'HUB').length;
  const canteenCnt = all.filter(s => resolveSiteGroup(s) === 'CANTEEN').length;
  const setTxt = (id: string, val: number) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setTxt('siteCountAll', all.length);
  setTxt('siteCountSite', siteCnt);
  setTxt('siteCountHub', hubCnt);
  setTxt('siteCountCanteen', canteenCnt);

  document.querySelectorAll<HTMLButtonElement>('[data-site-group]').forEach(btn => {
    const key = btn.dataset.siteGroup || 'ALL';
    const isActive = key === gActiveSiteGroupFilter;
    btn.classList.toggle('ring-2', isActive);
    btn.classList.toggle('ring-brand-500/40', isActive);
  });

  const filtered = all.filter((s) => {
    if (gActiveSiteGroupFilter !== 'ALL' && resolveSiteGroup(s) !== gActiveSiteGroupFilter) return false;
    if (!gSiteSearchQuery) return true;
    const hay = `${s.code || ''} ${s.name || ''} ${s.address || ''} ${s.region || ''} ${s.phone || ''}`.toLowerCase();
    return hay.includes(gSiteSearchQuery);
  });

  const tbody = document.getElementById('fnbSitesMasterTableBody');
  const mob = document.getElementById('fnbSitesMobileCards');

  const countBadge = document.getElementById('fnbSitesCountBadge');
  if (countBadge) {
    countBadge.textContent = `${filtered.length} Site`;
  }

  const getGroupBadge = (grp: 'SITE' | 'HUB' | 'CANTEEN') => {
    const cls = grp === 'CANTEEN'
      ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
      : (grp === 'HUB'
          ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800/60'
          : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60');
    return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${cls}">${grp}</span>`;
  };

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="9" class="p-8 text-center text-xs text-gray-400">Không tìm thấy Site SACN nào phù hợp.</td></tr>`;
    } else {
      tbody.innerHTML = filtered.map((s) => {
        const grp = resolveSiteGroup(s);
        const isActive = Number((s as any).is_active ?? 1) !== 0;
        let regionBadge = 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300';
        if (s.region === 'Miền Bắc') {
          regionBadge = 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300';
        } else if (s.region === 'Miền Trung') {
          regionBadge = 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300';
        }
        const statusHtml = isActive
          ? `<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 whitespace-nowrap">ĐANG SỬ DỤNG</span>`
          : `<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400 border border-gray-200 dark:border-gray-700 whitespace-nowrap">TẠM NGƯNG</span>`;

        return `
          <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/40 transition-colors">
            <td class="py-3 px-4 font-mono font-bold text-brand-500 dark:text-brand-400 text-xs whitespace-nowrap">${escHtml(s.code)}</td>
            <td class="py-3 px-4 font-bold text-gray-900 dark:text-white">${escHtml(s.name)}</td>
            <td class="py-3 px-3 text-center">${getGroupBadge(grp)}</td>
            <td class="py-3 px-3 text-center">
              <span class="px-2 py-0.5 rounded text-xs font-bold border whitespace-nowrap ${regionBadge}">${escHtml(s.region || 'Miền Nam')}</span>
            </td>
            <td class="py-3 px-4 text-gray-500 dark:text-gray-400">${escHtml(s.address || 'Hệ thống căn tin Tân Long Group')}</td>
            <td class="py-3 px-3 font-mono tabular-nums text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">${escHtml(s.phone || '0900000000')}</td>
            <td class="py-3 px-3 text-right font-mono tabular-nums font-bold text-gray-900 dark:text-white whitespace-nowrap">${Number(s.budget || 1000000).toLocaleString('vi-VN')} ₫</td>
            <td class="py-3 px-3 text-center">${statusHtml}</td>
            <td class="py-3 px-3 text-right whitespace-nowrap">
              <div class="inline-flex items-center gap-1.5">
                <button type="button" onclick="openFnbSiteModal('${escHtml(s.code)}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer">Sửa</button>
                <button type="button" onclick="confirmDeleteFnbSite('${escHtml(s.code)}')" class="px-2 py-1 rounded-lg text-[11px] font-semibold border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer">Xóa</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  if (mob) {
    if (!filtered.length) {
      mob.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">Không tìm thấy Site SACN nào phù hợp.</div>`;
    } else {
      mob.innerHTML = filtered.map((s) => {
        const grp = resolveSiteGroup(s);
        const isActive = Number((s as any).is_active ?? 1) !== 0;
        let regionBadge = 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300';
        if (s.region === 'Miền Bắc') {
          regionBadge = 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300';
        } else if (s.region === 'Miền Trung') {
          regionBadge = 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300';
        }
        const statusHtml = isActive
          ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 shrink-0">ĐANG SỬ DỤNG</span>`
          : `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400 border border-gray-200 shrink-0">TẠM NGƯNG</span>`;

        return `
          <div class="bg-white dark:bg-white/3 p-4 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-theme-xs space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-mono font-bold text-xs text-brand-500 dark:text-brand-400">${escHtml(s.code)}</span>
                ${getGroupBadge(grp)}
                <span class="px-2 py-0.5 rounded text-xs font-bold border ${regionBadge}">${escHtml(s.region || 'Miền Nam')}</span>
              </div>
              ${statusHtml}
            </div>
            <div class="font-bold text-xs text-gray-900 dark:text-white">${escHtml(s.name)}</div>
            <div class="text-xs text-gray-500 dark:text-gray-400 flex items-start gap-1">
              <i data-lucide="map-pin" class="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5"></i>
              <span>${escHtml(s.address || 'Hệ thống căn tin Tân Long Group')}</span>
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-800 text-xs gap-2">
              <div>
                <span class="text-gray-400">Ngân sách:</span>
                <span class="font-bold text-gray-900 dark:text-white font-mono tabular-nums ml-1">${Number(s.budget || 1000000).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="openFnbSiteModal('${escHtml(s.code)}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">Sửa</button>
                <button type="button" onclick="confirmDeleteFnbSite('${escHtml(s.code)}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-800 text-rose-600">Xóa</button>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}
