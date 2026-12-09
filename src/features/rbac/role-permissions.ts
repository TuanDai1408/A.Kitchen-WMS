import { APP_SYSTEM_ROLES, ALL_TAB_GROUPS } from '@/features/auth/constants';
import { assertPermission, getCurrentAppUser } from '@/features/auth/action-guards';
import { escapeHtml } from '@/ts/utils/formatters';

declare const window: any;
declare const lucide: any;
declare const showToast: (msg: string, type?: string) => void;
declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;

export interface RolePermFlags {
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface RoleFeatureItem {
  id: string;
  name: string;
  desc: string;
  icon: string;
  sensitive?: boolean;
}

export interface RoleFeatureGroup {
  groupId: string;
  groupName: string;
  color: string;
  features: RoleFeatureItem[];
}

const SENSITIVE_HR_GROUP: RoleFeatureGroup = {
  groupId: 'hr-sensitive',
  groupName: 'Dữ liệu Nhạy cảm & Bảng lương Nhân sự',
  color: 'rose',
  features: [
    {
      id: 'hr-salary',
      name: 'Bảng lương nhân sự',
      desc: 'Xem & cấu hình mức lương cơ bản, đơn giá ngày công, phụ cấp, đơn giá tăng ca (OT)',
      icon: 'banknote',
      sensitive: true
    },
    {
      id: 'hr-labor-cost',
      name: 'Chi phí nhân sự theo ngày',
      desc: 'Xem & xuất báo cáo tổng hợp chi phí nhân công phát sinh theo ngày từ chấm công ca bếp',
      icon: 'calculator',
      sensitive: true
    }
  ]
};

function getAllRoleFeatureGroups(): RoleFeatureGroup[] {
  return [
    SENSITIVE_HR_GROUP,
    ...ALL_TAB_GROUPS.map(g => ({
      groupId: g.groupId,
      groupName: g.groupName,
      color: g.color,
      features: g.tabs.map(t => ({
        id: t.id,
        name: t.name,
        desc: t.desc,
        icon: t.icon
      }))
    }))
  ];
}

let gRolePermsServerMap: Record<string, Record<string, RolePermFlags>> = {};
let gRolePermsDraftMap: Record<string, Record<string, RolePermFlags>> = {};
let gActiveRbacRole = 'NHAN_VIEN';
let gRoleFeatureSearch = '';
let gRolePermsDirty = false;
let gRolePermsLoaded = false;

function getRbacAuthHeaders(): Record<string, string> {
  const user = getCurrentAppUser() || (typeof window !== 'undefined' ? window.gCurrentUser : null);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (user?.email) headers['X-User-Email'] = user.email;
  if (user?.role) headers['X-User-Role'] = user.role;
  return headers;
}

function getDefaultFlagsForRoleFeature(roleCode: string, featureId: string): RolePermFlags {
  const rc = roleCode.toUpperCase();
  if (rc === 'ADMIN') {
    return { can_view: true, can_create: true, can_edit: true, can_delete: true };
  }
  if (featureId === 'hr-salary' || featureId === 'hr-labor-cost') {
    if (rc === 'KE_TOAN') {
      return { can_view: true, can_create: true, can_edit: true, can_delete: false };
    }
    return { can_view: false, can_create: false, can_edit: false, can_delete: false };
  }
  return { can_view: false, can_create: false, can_edit: false, can_delete: false };
}

function getEffectiveRoleFlags(roleCode: string, featureId: string): RolePermFlags {
  const rc = roleCode.toUpperCase();
  const draft = gRolePermsDraftMap[rc]?.[featureId];
  if (draft) return draft;
  const server = gRolePermsServerMap[rc]?.[featureId];
  if (server) return { ...server };
  return getDefaultFlagsForRoleFeature(rc, featureId);
}

function cloneServerToDraft(): void {
  gRolePermsDraftMap = {};
  const allGroups = getAllRoleFeatureGroups();
  APP_SYSTEM_ROLES.forEach(role => {
    const rc = role.code.toUpperCase();
    gRolePermsDraftMap[rc] = {};
    allGroups.forEach(g => {
      g.features.forEach(f => {
        const srv = gRolePermsServerMap[rc]?.[f.id];
        gRolePermsDraftMap[rc][f.id] = srv
          ? { ...srv }
          : getDefaultFlagsForRoleFeature(rc, f.id);
      });
    });
  });
  gRolePermsDirty = false;
}

export function switchRbacSubView(view: 'users' | 'roles'): void {
  const usersView = document.getElementById('rbacUsersView');
  const rolesView = document.getElementById('rbacRolesView');
  const btnUsers = document.getElementById('btnSubTabRbacUsers');
  const btnRoles = document.getElementById('btnSubTabRbacRoles');

  const activeCls = 'pb-2.5 pt-1 border-b-2 border-brand-500 text-brand-600 dark:text-brand-400 font-bold text-xs flex items-center gap-2 shrink-0 transition-all';
  const inactiveCls = 'pb-2.5 pt-1 border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 font-medium text-xs flex items-center gap-2 shrink-0 transition-all';

  if (usersView) usersView.classList.toggle('hidden', view !== 'users');
  if (rolesView) rolesView.classList.toggle('hidden', view !== 'roles');
  if (btnUsers) btnUsers.className = view === 'users' ? activeCls : inactiveCls;
  if (btnRoles) btnRoles.className = view === 'roles' ? activeCls : inactiveCls;

  if (view === 'roles') {
    void loadRolePermissionsMatrix(!gRolePermsLoaded);
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('user-matrix');
    lucide.createIcons(root ? { root } : undefined);
  }
}

export async function loadRolePermissionsMatrix(forceReload = true): Promise<void> {
  if (!forceReload && gRolePermsLoaded) {
    renderRolePermissionsMatrix();
    return;
  }

  const tbody = document.getElementById('rbacRolePermTableBody');
  if (tbody) {
    tbody.innerHTML = '<tr><td colspan="5" class="p-8 text-center text-xs text-gray-400">Đang tải cấu hình phân quyền theo vai trò...</td></tr>';
  }

  try {
    const res = await fetch(`/api/auth/role-permissions?_t=${Date.now()}`, {
      headers: getRbacAuthHeaders(),
      cache: 'no-store'
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || `Không tải được phân quyền vai trò (HTTP ${res.status})`);
    }
    gRolePermsServerMap = (json.data && typeof json.data === 'object') ? json.data : {};
    cloneServerToDraft();
    gRolePermsLoaded = true;
    renderRolePermissionsMatrix();
  } catch (err: any) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="p-8 text-center text-xs text-rose-500">Lỗi tải dữ liệu: ${escapeHtml(err?.message || 'Không xác định')}</td></tr>`;
    }
  }
}

export function selectRbacRole(roleCode: string): void {
  gActiveRbacRole = String(roleCode || 'NHAN_VIEN').toUpperCase();
  renderRolePermissionsMatrix();
}

export function filterRbacRoleFeatures(query: string): void {
  gRoleFeatureSearch = String(query || '');
  renderRolePermissionsMatrix();
}

export function toggleRbacRolePerm(
  featureId: string,
  field: 'can_view' | 'can_create' | 'can_edit' | 'can_delete',
  checked: boolean
): void {
  const rc = gActiveRbacRole.toUpperCase();
  if (!gRolePermsDraftMap[rc]) gRolePermsDraftMap[rc] = {};
  const cur = { ...getEffectiveRoleFlags(rc, featureId) };

  if (field === 'can_view') {
    cur.can_view = checked;
    if (!checked) {
      cur.can_create = false;
      cur.can_edit = false;
      cur.can_delete = false;
    }
  } else {
    cur[field] = checked;
    if (checked) {
      cur.can_view = true;
    }
  }

  gRolePermsDraftMap[rc][featureId] = cur;
  gRolePermsDirty = true;
  renderRolePermissionsMatrix();
}

export function bulkSetRbacRolePerms(mode: 'view_all' | 'full_all' | 'clear_all'): void {
  const rc = gActiveRbacRole.toUpperCase();
  if (!gRolePermsDraftMap[rc]) gRolePermsDraftMap[rc] = {};
  const allGroups = getAllRoleFeatureGroups();
  allGroups.forEach(g => {
    g.features.forEach(f => {
      if (mode === 'clear_all') {
        gRolePermsDraftMap[rc][f.id] = { can_view: false, can_create: false, can_edit: false, can_delete: false };
      } else if (mode === 'view_all') {
        const cur = getEffectiveRoleFlags(rc, f.id);
        gRolePermsDraftMap[rc][f.id] = { ...cur, can_view: true };
      } else {
        gRolePermsDraftMap[rc][f.id] = { can_view: true, can_create: true, can_edit: true, can_delete: true };
      }
    });
  });
  gRolePermsDirty = true;
  renderRolePermissionsMatrix();
}

export async function saveActiveRolePermissions(): Promise<void> {
  if (!assertPermission('user-matrix', 'edit', 'lưu cấu hình phân quyền theo vai trò')) return;
  const rc = gActiveRbacRole.toUpperCase();
  const permsToSave = gRolePermsDraftMap[rc] || {};

  if (typeof showLoading === 'function') showLoading(`Đang lưu phân quyền cho vai trò ${rc}...`);
  try {
    const res = await fetch('/api/auth/role-permissions', {
      method: 'POST',
      headers: getRbacAuthHeaders(),
      body: JSON.stringify({ roleCode: rc, permissions: permsToSave })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || `Lỗi lưu phân quyền vai trò (HTTP ${res.status})`);
    }
    gRolePermsServerMap[rc] = JSON.parse(JSON.stringify(permsToSave));
    gRolePermsDirty = false;
    renderRolePermissionsMatrix();
    if (typeof showToast === 'function') {
      showToast(json.message || `Đã lưu phân quyền cho vai trò ${rc}!`, 'success');
    }
    // Sync user matrix & HR salary tab visibility if applicable
    if (typeof window.loadUserMatrix === 'function') {
      void window.loadUserMatrix();
    }
    if (typeof window.syncHrSalarySubTabVisibility === 'function') {
      window.syncHrSalarySubTabVisibility();
    }
  } catch (err: any) {
    if (typeof showToast === 'function') {
      showToast('Lỗi lưu phân quyền: ' + (err?.message || 'Không xác định'), 'error');
    }
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

export function renderRolePermissionsMatrix(): void {
  const cardsEl = document.getElementById('rbacRoleSelectorCards');
  const tbody = document.getElementById('rbacRolePermTableBody');
  const activeRoleTitleEl = document.getElementById('rbacActiveRoleTitle');
  const saveBtn = document.getElementById('btnSaveRbacRolePerms') as HTMLButtonElement | null;

  const allGroups = getAllRoleFeatureGroups();
  const totalFeaturesCount = allGroups.reduce((s, g) => s + g.features.length, 0);

  if (cardsEl) {
    cardsEl.innerHTML = APP_SYSTEM_ROLES.map(role => {
      const rc = role.code.toUpperCase();
      const isSelected = rc === gActiveRbacRole;
      let grantedCount = 0;
      allGroups.forEach(g => {
        g.features.forEach(f => {
          if (getEffectiveRoleFlags(rc, f.id).can_view) grantedCount++;
        });
      });
      const hrSalaryAllowed = getEffectiveRoleFlags(rc, 'hr-salary').can_view;
      const hrCostAllowed = getEffectiveRoleFlags(rc, 'hr-labor-cost').can_view;

      return `
        <button type="button" onclick="selectRbacRole('${rc}')" class="text-left p-3.5 rounded-2xl border transition-all ${
          isSelected
            ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-950/40 ring-2 ring-brand-500/20 shadow-xs'
            : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60 hover:border-gray-300 dark:hover:border-gray-700'
        }">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md ${
              isSelected
                ? 'bg-brand-600 text-white'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
            }">${escapeHtml(rc)}</span>
            <span class="text-[11px] font-mono font-semibold text-gray-500 dark:text-gray-400">${grantedCount}/${totalFeaturesCount}</span>
          </div>
          <div class="text-xs font-bold text-gray-900 dark:text-white mt-2 leading-snug">${escapeHtml(role.name)}</div>
          <div class="text-[11px] text-gray-500 dark:text-gray-400 mt-1 line-clamp-2">${escapeHtml(role.desc)}</div>
          <div class="flex flex-wrap items-center gap-1 mt-2">
            <span class="text-[10px] px-1.5 py-0.5 rounded font-semibold ${
              hrSalaryAllowed
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300'
            }">${hrSalaryAllowed ? '✓ Bảng lương' : '✕ Ẩn lương'}</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded font-semibold ${
              hrCostAllowed
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300'
            }">${hrCostAllowed ? '✓ Chi phí NS' : '✕ Ẩn CP NS'}</span>
          </div>
        </button>
      `;
    }).join('');
  }

  const activeRoleObj = APP_SYSTEM_ROLES.find(r => r.code.toUpperCase() === gActiveRbacRole);
  if (activeRoleTitleEl) {
    activeRoleTitleEl.innerHTML = `Cấu hình quyền cho vai trò: <span class="text-brand-600 dark:text-brand-400 font-bold">${escapeHtml(activeRoleObj?.name || gActiveRbacRole)}</span>${
      gRolePermsDirty ? ' <span class="ml-2 px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold">Chưa lưu</span>' : ''
    }`;
  }
  if (saveBtn) {
    saveBtn.classList.toggle('ring-2', gRolePermsDirty);
    saveBtn.classList.toggle('ring-amber-400', gRolePermsDirty);
  }

  if (!tbody) return;
  const q = gRoleFeatureSearch.trim().toLowerCase();
  const rowsHtml: string[] = [];

  allGroups.forEach(group => {
    const matched = group.features.filter(f =>
      !q ||
      f.name.toLowerCase().includes(q) ||
      f.desc.toLowerCase().includes(q) ||
      f.id.toLowerCase().includes(q) ||
      group.groupName.toLowerCase().includes(q)
    );
    if (!matched.length) return;

    const isSensitiveGroup = group.groupId === 'hr-sensitive';
    rowsHtml.push(`
      <tr class="${isSensitiveGroup ? 'bg-rose-50/70 dark:bg-rose-950/30' : 'bg-gray-50/90 dark:bg-gray-800/60'}">
        <td colspan="5" class="px-4 py-2 text-[11px] font-bold uppercase tracking-wider ${
          isSensitiveGroup ? 'text-rose-700 dark:text-rose-300' : 'text-gray-600 dark:text-gray-300'
        }">
          ${isSensitiveGroup ? '🔒 ' : ''}${escapeHtml(group.groupName)}
        </td>
      </tr>
    `);

    matched.forEach(f => {
      const flags = getEffectiveRoleFlags(gActiveRbacRole, f.id);
      const chk = (field: 'can_view' | 'can_create' | 'can_edit' | 'can_delete', val: boolean) => `
        <td class="p-2.5 text-center">
          <input
            type="checkbox"
            ${val ? 'checked' : ''}
            onchange="toggleRbacRolePerm('${escapeHtml(f.id)}', '${field}', this.checked)"
            class="w-4 h-4 rounded accent-brand-600 cursor-pointer"
          >
        </td>
      `;
      rowsHtml.push(`
        <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors border-t border-gray-100 dark:border-gray-800/80">
          <td class="p-3">
            <div class="flex items-start gap-2.5">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="text-xs font-bold text-gray-900 dark:text-white">${escapeHtml(f.name)}</span>
                  <span class="font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-500">${escapeHtml(f.id)}</span>
                  ${f.sensitive ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-semibold">Nhạy cảm</span>' : ''}
                </div>
                <div class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">${escapeHtml(f.desc)}</div>
              </div>
            </div>
          </td>
          ${chk('can_view', flags.can_view)}
          ${chk('can_create', flags.can_create)}
          ${chk('can_edit', flags.can_edit)}
          ${chk('can_delete', flags.can_delete)}
        </tr>
      `);
    });
  });

  tbody.innerHTML = rowsHtml.length
    ? rowsHtml.join('')
    : '<tr><td colspan="5" class="p-8 text-center text-xs text-gray-400">Không tìm thấy chức năng nào khớp từ khóa lọc.</td></tr>';

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('rbacRolesView');
    lucide.createIcons(root ? { root } : undefined);
  }
}
