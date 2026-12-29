import { escapeHtml } from '@/ts/utils/formatters';

declare const showToast: (msg: string, type?: string) => void;
declare const openGeneralModal: (title: string, bodyHtml: string) => void;
declare const closeGeneralModal: () => void;
declare const lucide: any;

export interface SiteDocItem {
  id: string;
  site_code: string;
  folder_path: string;
  file_name: string;
  is_folder: number;
  file_ext: string;
  file_size: number;
  onedrive_url: string;
  source?: string;
  modified_by?: string;
  modified_at?: string;
  synced_at?: string;
}

export interface SiteDocFolderConfig {
  site_code: string;
  folder_name: string;
  onedrive_url: string;
  note?: string;
  updated_by?: string;
  updated_at?: string;
}

const ONEDRIVE_MASTER_ROOT_URL = 'https://tanlonggroup365-my.sharepoint.com/:f:/g/personal/daitt_sibafood_vn/cgoqm_oLc7_1Tall4FucwmYvEgUCFhYyseqS-eqiURrwhXg-LA';

let sdItems: SiteDocItem[] = [];
let sdRootFolder: SiteDocFolderConfig | null = null;
let sdAllFolders: SiteDocFolderConfig[] = [];
let sdCurrentSite = 'ALL';
let sdCurrentPath = '';
let sdSearchQuery = '';
let sdTypeFilter: 'all' | 'folder' | 'pdf' | 'excel' | 'word' | 'image' = 'all';
let sdLastSyncedAt = '';

function normalizeVi(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function getActiveDocsSite(): string {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const globalSel = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '';
  const assigned = w.gCurrentUser?.assignedSite || '';
  const canSwitch = typeof w.canUserSwitchSite === 'function' ? w.canUserSwitchSite(w.gCurrentUser) : (w.gCurrentUser?.role === 'ADMIN');

  const pickCode = (raw: string): string => {
    const s = String(raw || '').trim();
    if (!s || s.toUpperCase() === 'ALL' || s.toLowerCase().includes('tất cả')) return 'ALL';
    const m = s.match(/\b([KD][0-9]{3}|R[0-9]{3})\b/i);
    return (m ? m[1] : s).toUpperCase();
  };

  if (!canSwitch && assigned && assigned.toUpperCase() !== 'ALL') {
    return pickCode(assigned);
  }
  return pickCode(globalSel);
}

function canViewAllSitesDocs(): boolean {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const user = w.gCurrentUser;
  if (!user) return false;
  if (typeof w.canUserSwitchSite === 'function') {
    return Boolean(w.canUserSwitchSite(user));
  }
  const role = String(user.role || user.role_code || '').toUpperCase();
  return role === 'ADMIN' || role === 'MANAGER';
}

function getSiteRootFolderDisplayName(siteCode: string): string {
  const sc = String(siteCode || '').trim().toUpperCase();
  if (!sc || sc === 'ALL') return '';
  const match = sdAllFolders.find(f => String(f.site_code || '').toUpperCase() === sc);
  if (match?.folder_name && match.folder_name.trim()) return match.folder_name.trim();
  return `Site ${sc}`;
}

function canManageSiteDocs(): boolean {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (w.gCurrentUser?.role === 'ADMIN' || w.gCurrentUser?.role === 'MANAGER') return true;
  if (typeof w.canUserPerformAction === 'function') {
    return Boolean(w.canUserPerformAction('portal-docs', 'edit') || w.canUserPerformAction('portal-docs', 'create'));
  }
  return false;
}

function getAuthHeaders(): Record<string, string> {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const email = w.gCurrentUser?.email || '';
  const h: Record<string, string> = {};
  if (email) h['X-User-Email'] = email;
  return h;
}

function fmtFileSize(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtSyncTime(raw: string): string {
  if (!raw) return 'Chưa đồng bộ';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 16);
  return d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function classifyExt(ext: string): 'pdf' | 'excel' | 'word' | 'image' | 'other' {
  const e = String(ext || '').toLowerCase().replace(/^\./, '');
  if (e === 'pdf') return 'pdf';
  if (['xls', 'xlsx', 'csv', 'xlsm'].includes(e)) return 'excel';
  if (['doc', 'docx', 'rtf', 'txt'].includes(e)) return 'word';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic'].includes(e)) return 'image';
  return 'other';
}

function getFileVisual(ext: string, isFolder: boolean): { icon: string; badgeClass: string; label: string } {
  if (isFolder) {
    return {
      icon: 'folder',
      badgeClass: 'bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60',
      label: 'Thư mục'
    };
  }
  const kind = classifyExt(ext);
  if (kind === 'pdf') {
    return {
      icon: 'file-text',
      badgeClass: 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/60',
      label: 'PDF'
    };
  }
  if (kind === 'excel') {
    return {
      icon: 'file-spreadsheet',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60',
      label: ext.toUpperCase() || 'EXCEL'
    };
  }
  if (kind === 'word') {
    return {
      icon: 'file-type',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800/60',
      label: ext.toUpperCase() || 'WORD'
    };
  }
  if (kind === 'image') {
    return {
      icon: 'image',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400 dark:border-purple-800/60',
      label: ext.toUpperCase() || 'ẢNH'
    };
  }
  return {
    icon: 'file',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    label: ext ? ext.toUpperCase() : 'TỆP'
  };
}

export async function loadSiteDocuments(resetPath = false, forceNoCache = false): Promise<void> {
  const siteCode = getActiveDocsSite();
  if (resetPath || sdCurrentSite !== siteCode) {
    sdCurrentPath = '';
  }
  sdCurrentSite = siteCode;

  const listEl = document.getElementById('siteDocsListContainer');
  if (listEl) {
    listEl.innerHTML = `<div class="p-8 text-center text-xs text-slate-400">Đang tải danh mục tài liệu từ hệ thống...</div>`;
  }

  // Toggle admin config button
  const cfgBtn = document.getElementById('btnSiteDocsConfig');
  if (cfgBtn) {
    if (canManageSiteDocs()) cfgBtn.classList.remove('hidden');
    else cfgBtn.classList.add('hidden');
  }

  try {
    const qs = forceNoCache ? '&no-cache=1' : '';
    const res = await fetch(`/api/site-docs?site=${encodeURIComponent(siteCode)}${qs}`, {
      headers: getAuthHeaders()
    });
    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || 'Không tải được danh mục tài liệu');
    }
    sdCurrentSite = json.siteCode || siteCode;
    sdRootFolder = json.rootFolder || null;
    sdAllFolders = Array.isArray(json.allFolders) ? json.allFolders : [];
    sdItems = Array.isArray(json.items) ? json.items : [];
    sdLastSyncedAt = json.stats?.lastSyncedAt || '';
    renderSiteDocumentsView();
  } catch (err: any) {
    console.error('loadSiteDocuments error:', err);
    if (listEl) {
      listEl.innerHTML = `<div class="p-8 text-center text-xs text-rose-500">Lỗi tải dữ liệu: ${escapeHtml(err.message || String(err))}</div>`;
    }
  }
}

export function onSiteDocsSearchInput(val: string): void {
  sdSearchQuery = String(val || '');
  renderSiteDocumentsView();
}

export function setSiteDocsTypeFilter(type: 'all' | 'folder' | 'pdf' | 'excel' | 'word' | 'image'): void {
  sdTypeFilter = type;
  document.querySelectorAll<HTMLButtonElement>('.sd-type-chip').forEach(btn => {
    const active = btn.dataset.sdType === type;
    btn.className = active
      ? 'sd-type-chip px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white shadow-2xs transition-all whitespace-nowrap'
      : 'sd-type-chip px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-brand-400 transition-all whitespace-nowrap';
  });
  renderSiteDocumentsView();
}

export function navigateSiteDocsPath(newPath: string): void {
  sdCurrentPath = String(newPath || '').replace(/^\/+|\/+$/g, '');
  renderSiteDocumentsView();
}

function getEffectiveItemUrl(item: SiteDocItem): string {
  if (item.onedrive_url && /^https?:\/\//i.test(item.onedrive_url)) {
    return item.onedrive_url;
  }
  if (item.source === 'pending_onedrive' && Number(item.is_folder) !== 1) {
    return `/api/site-docs/pending-file?site=${encodeURIComponent(item.site_code)}&folder=${encodeURIComponent(item.folder_path || '')}&name=${encodeURIComponent(item.file_name)}`;
  }
  const siteFolder = sdAllFolders.find(f => f.site_code.toUpperCase() === item.site_code.toUpperCase());
  if (siteFolder?.onedrive_url && /^https?:\/\//i.test(siteFolder.onedrive_url)) {
    return siteFolder.onedrive_url;
  }
  if (sdRootFolder?.onedrive_url && /^https?:\/\//i.test(sdRootFolder.onedrive_url)) {
    return sdRootFolder.onedrive_url;
  }
  return '';
}

export function renderSiteDocumentsView(): void {
  // Update KPI strip
  const totalFiles = sdItems.filter(i => Number(i.is_folder) !== 1).length;
  const folderSet = new Set<string>();
  sdItems.forEach(i => {
    if (Number(i.is_folder) === 1) {
      folderSet.add(`${i.site_code}/${i.folder_path ? i.folder_path + '/' : ''}${i.file_name}`);
    } else if (i.folder_path) {
      folderSet.add(`${i.site_code}/${i.folder_path}`);
    }
  });
  const elFiles = document.getElementById('sdKpiTotalFiles');
  const elFolders = document.getElementById('sdKpiTotalFolders');
  const elSync = document.getElementById('sdKpiLastSync');
  const elOpenRootBtn = document.getElementById('btnOpenSiteOneDriveRoot') as HTMLAnchorElement | null;

  if (elFiles) elFiles.textContent = totalFiles.toLocaleString('vi-VN');
  if (elFolders) elFolders.textContent = folderSet.size.toLocaleString('vi-VN');
  if (elSync) elSync.textContent = fmtSyncTime(sdLastSyncedAt);

  if (elOpenRootBtn) {
    let rootUrl = (sdRootFolder?.onedrive_url || '').trim();
    if ((!rootUrl || !/^https?:\/\//i.test(rootUrl)) && sdCurrentSite && sdCurrentSite !== 'ALL') {
      const folderRec = sdAllFolders.find(f => String(f.site_code || '').toUpperCase() === sdCurrentSite.toUpperCase() && /^https?:\/\//i.test(f.onedrive_url || ''));
      if (folderRec?.onedrive_url) {
        rootUrl = folderRec.onedrive_url.trim();
      }
    }
    if (sdCurrentSite && sdCurrentSite !== 'ALL' && rootUrl && /^https?:\/\//i.test(rootUrl)) {
      elOpenRootBtn.href = rootUrl;
      elOpenRootBtn.style.display = '';
      elOpenRootBtn.classList.remove('hidden');
    } else {
      elOpenRootBtn.removeAttribute('href');
      elOpenRootBtn.style.display = 'none';
      elOpenRootBtn.classList.add('hidden');
    }
  }

  const allowAllSites = canViewAllSitesDocs();
  const masterRootBtn = document.getElementById('btnOpenOneDriveMasterRoot') as HTMLAnchorElement | null;
  if (masterRootBtn) {
    if (allowAllSites) {
      const dbAllRoot = sdAllFolders.find(f => String(f.site_code || '').toUpperCase() === 'ALL' && /^https?:\/\//i.test(f.onedrive_url || ''));
      masterRootBtn.href = (dbAllRoot?.onedrive_url || ONEDRIVE_MASTER_ROOT_URL).trim();
      masterRootBtn.style.display = '';
      masterRootBtn.classList.remove('hidden');
    } else {
      masterRootBtn.removeAttribute('href');
      masterRootBtn.style.display = 'none';
      masterRootBtn.classList.add('hidden');
    }
  }

  // Render Breadcrumb
  const bcEl = document.getElementById('siteDocsBreadcrumb');
  if (bcEl) {
    const rootLabel = sdCurrentSite === 'ALL' ? 'Tất cả Điểm bán' : `Site ${sdCurrentSite}`;
    const parts = sdCurrentPath ? sdCurrentPath.split('/').filter(Boolean) : [];
    const crumbs: string[] = [
      `<button type="button" onclick="navigateSiteDocsPath('')" class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-semibold ${parts.length === 0 ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'} transition-colors">
        <i data-lucide="home" class="w-3.5 h-3.5"></i> ${escapeHtml(rootLabel)}
      </button>`
    ];
    let acc = '';
    parts.forEach((seg, idx) => {
      acc = acc ? `${acc}/${seg}` : seg;
      const isLast = idx === parts.length - 1;
      const target = acc.replace(/'/g, "\\'");
      crumbs.push(`<i data-lucide="chevron-right" class="w-3.5 h-3.5 text-slate-400 shrink-0"></i>`);
      crumbs.push(
        `<button type="button" onclick="navigateSiteDocsPath('${target}')" class="px-2 py-1 rounded-md text-xs ${isLast ? 'font-semibold bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300' : 'font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'} transition-colors truncate max-w-[180px]">${escapeHtml(seg)}</button>`
      );
    });
    bcEl.innerHTML = crumbs.join('');
  }

  const listEl = document.getElementById('siteDocsListContainer');
  if (!listEl) return;

  const q = normalizeVi(sdSearchQuery);
  const isSearchMode = Boolean(q) || sdTypeFilter !== 'all';

  // If no documents synced yet, show friendly onboarding empty state
  if (sdItems.length === 0) {
    const hasRootUrl = Boolean(sdRootFolder?.onedrive_url);
    listEl.innerHTML = `
      <div class="p-8 sm:p-10 text-center space-y-3">
        <div class="w-14 h-14 rounded-2xl bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-400 flex items-center justify-center mx-auto">
          <i data-lucide="folder-open" class="w-7 h-7"></i>
        </div>
        <div class="text-sm font-semibold text-slate-900 dark:text-white">
          ${sdCurrentSite === 'ALL' ? 'Chưa có tài liệu nào được đồng bộ từ OneDrive' : `Site ${escapeHtml(sdCurrentSite)} chưa có mục lục tài liệu`}
        </div>
        <p class="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          File gốc nằm an toàn trên <b>OneDrive công ty</b>. Khi bạn kết nối <b>Power Automate</b> hoặc thêm link tài liệu, toàn bộ cây thư mục &amp; file sẽ hiển thị tại đây để nhân viên tra cứu nhanh.
        </p>
        <div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          ${hasRootUrl ? `
            <a href="${escapeHtml(sdRootFolder!.onedrive_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">
              <i data-lucide="external-link" class="w-4 h-4"></i> Mở thư mục OneDrive của ${escapeHtml(sdCurrentSite)}
            </a>
          ` : ''}
          <button type="button" onclick="openCreateSiteDocFolderModal()" class="btn btn-secondary">
            <i data-lucide="folder-plus" class="w-4 h-4"></i> Tạo thư mục mới
          </button>
          <button type="button" onclick="openUploadSiteDocModal()" class="btn btn-primary">
            <i data-lucide="upload" class="w-4 h-4"></i> Tải tài liệu lên
          </button>
        </div>
      </div>
    `;
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
    return;
  }

  // Build visible entries
  interface DisplayEntry {
    kind: 'folder' | 'file';
    name: string;
    path: string;
    siteCode: string;
    item?: SiteDocItem;
    childCount?: number;
  }

  const entries: DisplayEntry[] = [];

  if (isSearchMode) {
    // Flat search across all subfolders
    for (const item of sdItems) {
      const isFolder = Number(item.is_folder) === 1;
      if (sdTypeFilter === 'folder' && !isFolder) continue;
      if (sdTypeFilter !== 'all' && sdTypeFilter !== 'folder') {
        if (isFolder) continue;
        if (classifyExt(item.file_ext) !== sdTypeFilter) continue;
      }
      if (q) {
        const hay = normalizeVi(`${item.file_name} ${item.folder_path} ${item.site_code} ${item.file_ext}`);
        if (!hay.includes(q)) continue;
      }
      entries.push({
        kind: isFolder ? 'folder' : 'file',
        name: item.file_name,
        path: item.folder_path || '',
        siteCode: item.site_code,
        item
      });
    }
  } else {
    // Hierarchical folder browsing at sdCurrentPath
    // Chỉ khi user có quyền xem tất cả điểm bán & đang ở chế độ ALL mới gom theo folder gốc từng site
    const groupBySiteRoot = allowAllSites && sdCurrentSite === 'ALL';
    const subFoldersMap = new Map<string, { fullPath: string; siteCode: string; count: number; item?: SiteDocItem }>();
    const currentNorm = sdCurrentPath.replace(/^\/+|\/+$/g, '');

    for (const item of sdItems) {
      const rawItemFolder = String(item.folder_path || '').replace(/^\/+|\/+$/g, '');
      const siteRootPrefix = groupBySiteRoot ? getSiteRootFolderDisplayName(item.site_code) : '';
      const itemFolder = siteRootPrefix
        ? (rawItemFolder ? `${siteRootPrefix}/${rawItemFolder}` : siteRootPrefix)
        : rawItemFolder;
      const isFolder = Number(item.is_folder) === 1;

      if (currentNorm === '') {
        if (!itemFolder) {
          if (isFolder) {
            const key = item.file_name;
            const existing = subFoldersMap.get(key);
            subFoldersMap.set(key, { fullPath: key, siteCode: item.site_code, count: (existing?.count || 0), item });
          } else {
            entries.push({ kind: 'file', name: item.file_name, path: '', siteCode: item.site_code, item });
          }
        } else {
          const topSeg = itemFolder.split('/')[0];
          const existing = subFoldersMap.get(topSeg);
          subFoldersMap.set(topSeg, {
            fullPath: topSeg,
            siteCode: item.site_code,
            count: (existing?.count || 0) + (isFolder ? 0 : 1),
            item: existing?.item
          });
        }
      } else {
        if (itemFolder === currentNorm) {
          if (isFolder) {
            const fullPath = `${currentNorm}/${item.file_name}`;
            const existing = subFoldersMap.get(item.file_name);
            subFoldersMap.set(item.file_name, { fullPath, siteCode: item.site_code, count: existing?.count || 0, item });
          } else {
            entries.push({ kind: 'file', name: item.file_name, path: itemFolder, siteCode: item.site_code, item });
          }
        } else if (itemFolder.startsWith(currentNorm + '/')) {
          const rest = itemFolder.slice(currentNorm.length + 1);
          const nextSeg = rest.split('/')[0];
          const fullPath = `${currentNorm}/${nextSeg}`;
          const existing = subFoldersMap.get(nextSeg);
          subFoldersMap.set(nextSeg, {
            fullPath,
            siteCode: item.site_code,
            count: (existing?.count || 0) + (isFolder ? 0 : 1),
            item: existing?.item
          });
        }
      }
    }

    // Put folders first, then files
    const folderEntries: DisplayEntry[] = Array.from(subFoldersMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'vi'))
      .map(([name, info]) => ({
        kind: 'folder',
        name,
        path: info.fullPath,
        siteCode: info.siteCode,
        childCount: info.count,
        item: info.item
      }));
    entries.unshift(...folderEntries);
  }

  if (entries.length === 0) {
    listEl.innerHTML = `
      <div class="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
        Không tìm thấy tài liệu hoặc thư mục nào khớp điều kiện lọc.
      </div>
    `;
    return;
  }

  // Render clean table on desktop + touch-friendly cards on mobile
  const rowsHtml = entries.map((e, idx) => {
    const vis = getFileVisual(e.item?.file_ext || '', e.kind === 'folder');
    if (e.kind === 'folder') {
      const targetPath = (isSearchMode ? (e.path ? `${e.path}/${e.name}` : e.name) : e.path).replace(/'/g, "\\'");
      return `
        <tr onclick="navigateSiteDocsPath('${targetPath}')" class="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-slate-800/60 transition-colors">
          <td class="p-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-9 h-9 rounded-xl border ${vis.badgeClass} flex items-center justify-center shrink-0">
                <i data-lucide="folder" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <div class="font-semibold text-sm text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                  <span class="truncate">${escapeHtml(e.name)}</span>
                  ${e.item?.source === 'pending_onedrive' ? '<span class="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 font-semibold">Chờ đẩy OneDrive</span>' : ''}
                </div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400">
                  ${e.childCount !== undefined ? `${e.childCount} tệp bên trong` : (e.path || 'Thư mục')}
                </div>
              </div>
            </div>
          </td>
          <td class="p-3 hidden sm:table-cell">
            <span class="badge-brand text-[11px] px-2 py-0.5 rounded-md border font-mono font-semibold">${escapeHtml(e.siteCode)}</span>
          </td>
          <td class="p-3 hidden md:table-cell text-xs text-slate-500">Thư mục</td>
          <td class="p-3 hidden lg:table-cell text-xs text-slate-500">${e.item?.modified_at ? escapeHtml(fmtSyncTime(e.item.modified_at)) : '—'}</td>
          <td class="p-3 text-right">
            <span class="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400">
              Mở <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
            </span>
          </td>
        </tr>
      `;
    }

    const item = e.item!;
    const url = getEffectiveItemUrl(item);
    return `
      <tr onclick="openSiteDocPreview(${idx}, '${encodeURIComponent(item.id)}')" class="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-slate-800/60 transition-colors">
        <td class="p-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-xl border ${vis.badgeClass} flex items-center justify-center shrink-0">
              <i data-lucide="${vis.icon}" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <div class="font-medium text-sm text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                <span class="truncate">${escapeHtml(item.file_name)}</span>
                ${item.source === 'pending_onedrive' ? '<span class="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 font-semibold">Chờ đẩy OneDrive</span>' : ''}
              </div>
              ${item.folder_path ? `<div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${escapeHtml(item.folder_path)}</div>` : ''}
            </div>
          </div>
        </td>
        <td class="p-3 hidden sm:table-cell">
          <span class="badge-brand text-[11px] px-2 py-0.5 rounded-md border font-mono font-semibold">${escapeHtml(item.site_code)}</span>
        </td>
        <td class="p-3 hidden md:table-cell">
          <span class="text-[11px] px-2 py-0.5 rounded-md border font-mono font-semibold ${vis.badgeClass}">${escapeHtml(vis.label)}</span>
          <span class="text-[11px] text-slate-400 ml-1.5 num">${escapeHtml(fmtFileSize(item.file_size))}</span>
        </td>
        <td class="p-3 hidden lg:table-cell text-xs text-slate-500 num">${escapeHtml(fmtSyncTime(item.modified_at || item.synced_at || ''))}</td>
        <td class="p-3 text-right" onclick="event.stopPropagation()">
          ${url ? `
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300 text-xs font-semibold transition-colors">
              <i data-lucide="external-link" class="w-3.5 h-3.5"></i> Mở file
            </a>
          ` : `<span class="text-[11px] text-slate-400">Chưa có link</span>`}
        </td>
      </tr>
    `;
  }).join('');

  listEl.innerHTML = `
    <div class="table-scroll border-0 rounded-none">
      <table class="data-table">
        <thead>
          <tr>
            <th>Tên tài liệu / Thư mục</th>
            <th class="hidden sm:table-cell w-24">Site</th>
            <th class="hidden md:table-cell w-40">Định dạng</th>
            <th class="hidden lg:table-cell w-40">Cập nhật</th>
            <th class="text-right w-28">Thao tác</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;

  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
}

export function openSiteDocPreview(_idx: number, encodedId: string): void {
  const id = decodeURIComponent(encodedId);
  const item = sdItems.find(d => d.id === id);
  if (!item) return;
  const vis = getFileVisual(item.file_ext, Number(item.is_folder) === 1);
  const url = getEffectiveItemUrl(item);
  const isAdmin = canManageSiteDocs();

  if (typeof openGeneralModal === 'function') {
    openGeneralModal('Chi tiết tài liệu OneDrive', `
      <div class="space-y-4">
        <div class="flex items-start gap-3.5 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <div class="w-11 h-11 rounded-xl border ${vis.badgeClass} flex items-center justify-center shrink-0">
            <i data-lucide="${vis.icon}" class="w-5 h-5"></i>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-bold text-sm text-slate-900 dark:text-white break-words">${escapeHtml(item.file_name)}</div>
            <div class="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Site: <b>${escapeHtml(item.site_code)}</b> · Thư mục: <b>${escapeHtml(item.folder_path || 'Thư mục gốc')}</b>
            </div>
            <div class="text-[11px] text-slate-400 mt-1">
              Định dạng: ${escapeHtml(vis.label)} · Dung lượng: ${escapeHtml(fmtFileSize(item.file_size))} · Cập nhật: ${escapeHtml(fmtSyncTime(item.modified_at || item.synced_at || ''))}
            </div>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div>
            ${isAdmin ? `
              <button type="button" onclick="deleteSiteDocItem('${encodeURIComponent(item.id)}')" class="btn btn-ghost text-rose-600 hover:bg-rose-50 text-xs">
                <i data-lucide="trash-2" class="w-4 h-4"></i> Xóa khỏi mục lục
              </button>
            ` : ''}
          </div>
          <div class="flex items-center gap-2">
            ${url ? `
              ${item.source === 'pending_onedrive' ? `
                <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
                  <i data-lucide="eye" class="w-4 h-4"></i> Xem / Tải bản tạm ngay
                </a>
              ` : `
                <button type="button" onclick="navigator.clipboard.writeText('${url.replace(/'/g, "\\'")}'); showToast('Đã copy link OneDrive!', 'success');" class="btn btn-secondary">
                  <i data-lucide="copy" class="w-4 h-4"></i> Copy link
                </button>
                <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
                  <i data-lucide="external-link" class="w-4 h-4"></i> Mở trên OneDrive
                </a>
              `}
            ` : `<span class="text-xs text-amber-600">Chưa có link OneDrive cho tài liệu này</span>`}
          </div>
        </div>
      </div>
    `);
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
  }
}

export async function deleteSiteDocItem(encodedId: string): Promise<void> {
  const id = decodeURIComponent(encodedId);
  try {
    const res = await fetch(`/api/site-docs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Không xóa được mục lục');
    if (typeof closeGeneralModal === 'function') closeGeneralModal();
    if (typeof showToast === 'function') showToast('Đã xóa tài liệu khỏi mục lục (file gốc trên OneDrive vẫn nguyên vẹn).', 'success');
    await loadSiteDocuments(false, true);
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi: ' + err.message, 'error');
  }
}

export function openSiteDocsConfigModal(initialTab: 'folders' | 'powerautomate' | 'manual' = 'powerautomate'): void {
  const webhookUrl = `${window.location.origin.includes('localhost') ? 'https://ops.akitchen.site' : window.location.origin}/api/site-docs/sync`;
  const paBodyTemplate = JSON.stringify({
    path: '@{triggerOutputs()?[\'headers\']?[\'x-ms-file-path-decoded\']}',
    file_name: '@{triggerOutputs()?[\'headers\']?[\'x-ms-file-name-decoded\']}',
    file_size: 0,
    onedrive_url: '@{outputs(\'Create_share_link\')?[\'body/WebUrl\']}',
    modified_by: '@{triggerOutputs()?[\'headers\']?[\'x-ms-file-last-modified-by\']}',
    modified_at: '@{utcNow()}'
  }, null, 2);

  const siteDefault = sdCurrentSite !== 'ALL' ? sdCurrentSite : 'K001';
  const existingFolder = sdAllFolders.find(f => f.site_code.toUpperCase() === siteDefault.toUpperCase());

  if (typeof openGeneralModal === 'function') {
    openGeneralModal('Cấu hình OneDrive & Power Automate', `
      <div class="space-y-4 text-xs">
        <div class="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700 pb-2.5 overflow-x-auto">
          <button type="button" onclick="switchSdConfigTab('powerautomate')" id="sdCfgTabBtn-powerautomate" class="px-3 py-1.5 rounded-lg font-semibold ${initialTab === 'powerautomate' ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">1. Nối Power Automate</button>
          <button type="button" onclick="switchSdConfigTab('folders')" id="sdCfgTabBtn-folders" class="px-3 py-1.5 rounded-lg font-semibold ${initialTab === 'folders' ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">2. Link gốc từng Site</button>
          <button type="button" onclick="switchSdConfigTab('manual')" id="sdCfgTabBtn-manual" class="px-3 py-1.5 rounded-lg font-semibold ${initialTab === 'manual' ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">3. Thêm nhanh 1 file</button>
        </div>

        <!-- TAB 1: POWER AUTOMATE GUIDE -->
        <div id="sdCfgPane-powerautomate" class="${initialTab === 'powerautomate' ? '' : 'hidden'} space-y-3">
          <div class="p-3 rounded-xl bg-brand-50/70 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-800 text-slate-700 dark:text-slate-200 leading-relaxed">
            <b>Chỉ cần tạo 1 Flow duy nhất</b> trên thư mục tổng OneDrive. Hệ thống tự động nhận diện mã Site (<code>K001</code>, <code>K501</code>, <code>R515</code>...) và cây thư mục con từ đường dẫn OneDrive!
          </div>
          <ol class="list-decimal pl-5 space-y-2 text-slate-700 dark:text-slate-300 leading-relaxed">
            <li>Vào <b>make.powerautomate.com</b> → <b>Create</b> → <b>Automated cloud flow</b>.</li>
            <li>Chọn Trigger: <b>OneDrive for Business → When a file is created or modified (properties only)</b>, chọn thư mục tổng chứa 14 Site, bật <i>Include subfolders = Yes</i>.</li>
            <li>Thêm bước: <b>OneDrive for Business → Create share link</b> (<i>Link type: View</i>, <i>Link scope: Organization</i>) để lấy link mở file nội bộ.</li>
            <li>Thêm bước: <b>HTTP (POST)</b> với thông số bên dưới:</li>
          </ol>
          <div class="space-y-2">
            <div>
              <div class="flex items-center justify-between mb-1">
                <span class="font-semibold text-slate-600 dark:text-slate-300">Webhook URL (POST):</span>
                <button type="button" onclick="navigator.clipboard.writeText('${webhookUrl}'); showToast('Đã copy Webhook URL!', 'success');" class="text-brand-600 font-semibold hover:underline">Copy URL</button>
              </div>
              <input type="text" readonly value="${escapeHtml(webhookUrl)}" class="input font-mono text-[11px] bg-slate-50 dark:bg-slate-900">
            </div>
            <div>
              <span class="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Headers:</span>
              <pre class="p-2.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">Content-Type: application/json
X-Admin-Key: &lt;ADMIN_KEY trong Cloudflare/env của bạn&gt;</pre>
            </div>
            <div>
              <div class="flex items-center justify-between mb-1">
                <span class="font-semibold text-slate-600 dark:text-slate-300">JSON Body mẫu:</span>
                <button type="button" onclick="navigator.clipboard.writeText(document.getElementById('sdPaJsonTemplate')?.textContent || ''); showToast('Đã copy JSON mẫu!', 'success');" class="text-brand-600 font-semibold hover:underline">Copy JSON</button>
              </div>
              <pre id="sdPaJsonTemplate" class="p-2.5 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] overflow-x-auto">${escapeHtml(paBodyTemplate)}</pre>
            </div>
          </div>
        </div>

        <!-- TAB 2: SITE ROOT FOLDER LINK -->
        <div id="sdCfgPane-folders" class="${initialTab === 'folders' ? '' : 'hidden'} space-y-3">
          <p class="text-slate-500 dark:text-slate-400">Gắn link thư mục gốc OneDrive cho từng Site để hiển thị nút <b>"Mở thư mục Site trên OneDrive"</b>.</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="field">
              <label class="field-label">Mã Site (VD: K001, K501, R515)</label>
              <input type="text" id="sdCfgSiteCode" value="${escapeHtml(siteDefault)}" class="input font-mono uppercase">
            </div>
            <div class="field">
              <label class="field-label">Tên thư mục (tùy chọn)</label>
              <input type="text" id="sdCfgFolderName" value="${escapeHtml(existingFolder?.folder_name || '')}" placeholder="VD: Hồ sơ Site K001" class="input">
            </div>
          </div>
          <div class="field">
            <label class="field-label">Link chia sẻ OneDrive của Site <span class="text-rose-500">*</span></label>
            <input type="url" id="sdCfgFolderUrl" value="${escapeHtml(existingFolder?.onedrive_url || '')}" placeholder="https://...-my.sharepoint.com/:f:/g/personal/..." class="input">
          </div>
          <div class="flex justify-end">
            <button type="button" onclick="saveSiteDocFolderLink()" class="btn btn-primary">Lưu link thư mục Site</button>
          </div>
        </div>

        <!-- TAB 3: MANUAL ADD / QUICK TEST -->
        <div id="sdCfgPane-manual" class="${initialTab === 'manual' ? '' : 'hidden'} space-y-3">
          <p class="text-slate-500 dark:text-slate-400">Thêm nhanh 1 tài liệu vào mục lục (không upload file lên Supabase, chỉ lưu tên &amp; link OneDrive).</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="field">
              <label class="field-label">Mã Site <span class="text-rose-500">*</span></label>
              <input type="text" id="sdManSiteCode" value="${escapeHtml(siteDefault)}" class="input font-mono uppercase">
            </div>
            <div class="field">
              <label class="field-label">Thư mục con (VD: Hồ sơ ATTP/2026)</label>
              <input type="text" id="sdManFolderPath" value="${escapeHtml(sdCurrentPath)}" placeholder="Để trống nếu ở thư mục gốc" class="input">
            </div>
          </div>
          <div class="field">
            <label class="field-label">Tên file (kèm đuôi .pdf, .xlsx, .docx...) <span class="text-rose-500">*</span></label>
            <input type="text" id="sdManFileName" placeholder="VD: Giay_chung_nhan_ATTP_2026.pdf" class="input">
          </div>
          <div class="field">
            <label class="field-label">Link mở file trên OneDrive <span class="text-rose-500">*</span></label>
            <input type="url" id="sdManFileUrl" placeholder="https://...-my.sharepoint.com/..." class="input">
          </div>
          <div class="flex justify-end">
            <button type="button" onclick="saveManualSiteDoc()" class="btn btn-primary">Thêm vào mục lục</button>
          </div>
        </div>
      </div>
    `);
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
  }
}

export function switchSdConfigTab(tab: 'powerautomate' | 'folders' | 'manual'): void {
  (['powerautomate', 'folders', 'manual'] as const).forEach(t => {
    const pane = document.getElementById(`sdCfgPane-${t}`);
    const btn = document.getElementById(`sdCfgTabBtn-${t}`);
    if (pane) pane.classList.toggle('hidden', t !== tab);
    if (btn) {
      btn.className = t === tab
        ? 'px-3 py-1.5 rounded-lg font-semibold bg-brand-600 text-white'
        : 'px-3 py-1.5 rounded-lg font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
    }
  });
}

export async function saveSiteDocFolderLink(): Promise<void> {
  const siteCode = (document.getElementById('sdCfgSiteCode') as HTMLInputElement | null)?.value.trim().toUpperCase() || '';
  const folderName = (document.getElementById('sdCfgFolderName') as HTMLInputElement | null)?.value.trim() || '';
  const onedriveUrl = (document.getElementById('sdCfgFolderUrl') as HTMLInputElement | null)?.value.trim() || '';
  if (!siteCode || !onedriveUrl) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập đầy đủ Mã Site và Link OneDrive!', 'warning');
    return;
  }
  try {
    const res = await fetch('/api/site-docs/folder-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ site_code: siteCode, folder_name: folderName, onedrive_url: onedriveUrl })
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Không lưu được link thư mục');
    if (typeof showToast === 'function') showToast(`Đã lưu link OneDrive cho Site ${siteCode}!`, 'success');
    if (typeof closeGeneralModal === 'function') closeGeneralModal();
    await loadSiteDocuments(false, true);
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi: ' + err.message, 'error');
  }
}

export async function saveManualSiteDoc(): Promise<void> {
  const siteCode = (document.getElementById('sdManSiteCode') as HTMLInputElement | null)?.value.trim().toUpperCase() || '';
  const folderPath = (document.getElementById('sdManFolderPath') as HTMLInputElement | null)?.value.trim() || '';
  const fileName = (document.getElementById('sdManFileName') as HTMLInputElement | null)?.value.trim() || '';
  const onedriveUrl = (document.getElementById('sdManFileUrl') as HTMLInputElement | null)?.value.trim() || '';
  if (!siteCode || !fileName || !onedriveUrl) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập Mã Site, Tên file và Link OneDrive!', 'warning');
    return;
  }
  try {
    const res = await fetch('/api/site-docs/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({
        site_code: siteCode,
        folder_path: folderPath,
        file_name: fileName,
        onedrive_url: onedriveUrl,
        source: 'manual'
      })
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Không thêm được tài liệu');
    if (typeof showToast === 'function') showToast(`Đã thêm "${fileName}" vào mục lục Site ${siteCode}!`, 'success');
    if (typeof closeGeneralModal === 'function') closeGeneralModal();
    await loadSiteDocuments(false, true);
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi: ' + err.message, 'error');
  }
}

export function openCreateSiteDocFolderModal(): void {
  const siteCode = sdCurrentSite !== 'ALL' ? sdCurrentSite : '';
  if (!siteCode) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn 1 Điểm bán (Site) cụ thể ở thanh trên cùng trước khi tạo thư mục!', 'warning');
    return;
  }
  const locationLabel = sdCurrentPath ? `Site ${siteCode} / ${sdCurrentPath}` : `Thư mục gốc Site ${siteCode}`;
  if (typeof openGeneralModal === 'function') {
    openGeneralModal('Tạo thư mục mới (Đồng bộ OneDrive)', `
      <div class="space-y-4 text-xs">
        <div class="p-3 rounded-xl bg-brand-50/70 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-800 text-slate-700 dark:text-slate-200">
          Vị trí tạo: <b>${escapeHtml(locationLabel)}</b>
        </div>
        <div class="field">
          <label class="field-label">Tên thư mục mới <span class="text-rose-500">*</span></label>
          <input type="text" id="sdNewFolderNameInput" placeholder="VD: 01. Hồ sơ ATTP 2026" class="input" onkeydown="if(event.key==='Enter'){submitCreateSiteDocFolder();}">
          <span class="text-[11px] text-slate-400">Không dùng các ký tự đặc biệt: / \\ : * ? " &lt; &gt; |</span>
        </div>
        <div class="flex justify-end gap-2 pt-1">
          <button type="button" onclick="closeGeneralModal()" class="btn btn-secondary">Hủy</button>
          <button type="button" id="btnSubmitCreateSdFolder" onclick="submitCreateSiteDocFolder()" class="btn btn-primary">
            <i data-lucide="folder-plus" class="w-4 h-4"></i> Tạo thư mục
          </button>
        </div>
      </div>
    `);
    setTimeout(() => document.getElementById('sdNewFolderNameInput')?.focus(), 50);
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
  }
}

export async function submitCreateSiteDocFolder(): Promise<void> {
  const input = document.getElementById('sdNewFolderNameInput') as HTMLInputElement | null;
  const folderName = input?.value.trim() || '';
  if (!folderName) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập tên thư mục!', 'warning');
    input?.focus();
    return;
  }
  const btn = document.getElementById('btnSubmitCreateSdFolder') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/site-docs/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({
        site_code: sdCurrentSite,
        folder_path: sdCurrentPath,
        folder_name: folderName
      })
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Không tạo được thư mục');
    if (typeof closeGeneralModal === 'function') closeGeneralModal();
    if (typeof showToast === 'function') showToast(`Đã tạo thư mục "${folderName}" — sẽ tự đồng bộ lên OneDrive ở chu kỳ kế tiếp!`, 'success');
    await loadSiteDocuments(false, true);
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi: ' + err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function openUploadSiteDocModal(): void {
  const siteCode = sdCurrentSite !== 'ALL' ? sdCurrentSite : '';
  if (!siteCode) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn 1 Điểm bán (Site) cụ thể ở thanh trên cùng trước khi tải tài liệu lên!', 'warning');
    return;
  }
  const locationLabel = sdCurrentPath ? `Site ${siteCode} / ${sdCurrentPath}` : `Thư mục gốc Site ${siteCode}`;
  if (typeof openGeneralModal === 'function') {
    openGeneralModal('Tải tài liệu lên OneDrive', `
      <div class="space-y-4 text-xs">
        <div class="p-3 rounded-xl bg-brand-50/70 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-800 text-slate-700 dark:text-slate-200 leading-relaxed">
          <div>Nơi lưu: <b>${escapeHtml(locationLabel)}</b></div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Tệp sẽ được đẩy tự động vào OneDrive công ty (tối đa <b>10MB/tệp</b>) và tự dọn bộ nhớ tạm sau khi đồng bộ xong.</div>
        </div>
        <div class="field">
          <label class="field-label">Chọn tệp tài liệu (PDF, Excel, Word, Ảnh...) <span class="text-rose-500">*</span></label>
          <input type="file" id="sdUploadFileInput" multiple class="input py-2 h-auto">
        </div>
        <div id="sdUploadProgressMsg" class="hidden text-xs font-medium text-brand-700 dark:text-brand-300"></div>
        <div class="flex justify-end gap-2 pt-1">
          <button type="button" onclick="closeGeneralModal()" class="btn btn-secondary">Hủy</button>
          <button type="button" id="btnSubmitUploadSdFile" onclick="submitUploadSiteDoc()" class="btn btn-primary">
            <i data-lucide="upload" class="w-4 h-4"></i> Tải lên &amp; Đồng bộ OneDrive
          </button>
        </div>
      </div>
    `);
    if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
  }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được tệp ' + file.name));
    reader.readAsDataURL(file);
  });
}

export async function submitUploadSiteDoc(): Promise<void> {
  const input = document.getElementById('sdUploadFileInput') as HTMLInputElement | null;
  const files = Array.from(input?.files || []);
  if (files.length === 0) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn ít nhất 1 tệp để tải lên!', 'warning');
    return;
  }
  const maxBytes = 10 * 1024 * 1024;
  for (const f of files) {
    if (f.size > maxBytes) {
      if (typeof showToast === 'function') showToast(`Tệp "${f.name}" vượt quá 10MB. Vui lòng nén nhỏ hơn hoặc bỏ trực tiếp vào OneDrive.`, 'warning');
      return;
    }
  }

  const btn = document.getElementById('btnSubmitUploadSdFile') as HTMLButtonElement | null;
  const prog = document.getElementById('sdUploadProgressMsg');
  if (btn) btn.disabled = true;

  let uploadedCount = 0;
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (prog) {
        prog.classList.remove('hidden');
        prog.textContent = `Đang tải tệp ${i + 1}/${files.length}: ${f.name}...`;
      }
      const b64 = await readFileAsBase64(f);
      const res = await fetch('/api/site-docs/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          site_code: sdCurrentSite,
          folder_path: sdCurrentPath,
          file_name: f.name,
          file_size: f.size,
          file_base64: b64
        })
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || `Lỗi tải lên ${f.name}`);
      uploadedCount++;
    }
    if (typeof closeGeneralModal === 'function') closeGeneralModal();
    if (typeof showToast === 'function') showToast(`Đã tải lên ${uploadedCount} tệp — hệ thống sẽ tự đẩy vào OneDrive công ty!`, 'success');
    await loadSiteDocuments(false, true);
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi tải lên: ' + err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
