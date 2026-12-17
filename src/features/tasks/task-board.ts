import { escapeHtml } from '@/ts/utils/formatters';
import { showToast, hideLoading, showLoading } from '@/features/app-shell/ui-feedback';
import { canUserCreate, canUserEdit, canUserDelete, getCurrentAppUser } from '@/features/auth';
import { fetchTaskAssignees, fetchTaskEmailConfig, fetchTasksList, updateOpsTask } from './api';
import { exportOpsTasksExcel } from './export';
import {
  AssignableSite,
  AssignableUser,
  KANBAN_STAGES,
  KanbanStageKey,
  SiteTaskStat,
  TASK_CATEGORY_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  TASK_TEMPLATES,
  TaskCategory,
  TaskRecord,
  TaskStatus,
  TaskSummary
} from './types';

declare const lucide: any;

export let gOpsTasksState: {
  tasks: TaskRecord[];
  summary: TaskSummary;
  siteStats: SiteTaskStat[];
  users: AssignableUser[];
  sites: AssignableSite[];
  canManage: boolean;
  viewMode: 'kanban' | 'list' | 'analytics';
  scope: string;
  statusFilter: 'ALL' | 'TODO' | 'IN_PROGRESS' | 'PENDING_REVIEW' | 'COMPLETED' | 'OVERDUE';
  mailConfigured: boolean;
  mailEnabled: boolean;
} = {
  tasks: [],
  summary: { total: 0, newCount: 0, inProgressCount: 0, pendingReviewCount: 0, completedCount: 0, overdueCount: 0, onTimeRate: 0 },
  siteStats: [],
  users: [],
  sites: [],
  canManage: false,
  viewMode: 'kanban',
  scope: 'all',
  statusFilter: 'ALL',
  mailConfigured: false,
  mailEnabled: true
};

let gDraggingTaskId: number | null = null;
let gSearchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function fmtDueShort(val?: string): string {
  if (!val) return '';
  const clean = String(val).replace('T', ' ').slice(0, 16);
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}:\d{2}))?/);
  if (!m) return clean;
  return m[4] ? `${m[3]}/${m[2]} ${m[4]}` : `${m[3]}/${m[2]}`;
}

function getInitials(name: string): string {
  const clean = String(name || '').trim();
  if (!clean) return 'NV';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getTasksSharedContext() {
  return gOpsTasksState;
}

export function switchOpsTaskSubTab(tab: 'kanban' | 'list' | 'analytics' | 'board'): void {
  const normalized: 'kanban' | 'list' | 'analytics' = tab === 'board' ? 'kanban' : tab;
  gOpsTasksState.viewMode = normalized;

  const panels: Record<'kanban' | 'list' | 'analytics', string> = {
    kanban: 'opsTasksKanbanPanel',
    list: 'opsTasksListPanel',
    analytics: 'opsTasksAnalyticsPanel'
  };
  const buttons: Record<'kanban' | 'list' | 'analytics', string> = {
    kanban: 'opsTaskViewBtn-kanban',
    list: 'opsTaskViewBtn-list',
    analytics: 'opsTaskViewBtn-analytics'
  };

  (['kanban', 'list', 'analytics'] as const).forEach((mode) => {
    const panel = document.getElementById(panels[mode]);
    const btn = document.getElementById(buttons[mode]);
    const active = mode === normalized;
    if (panel) panel.classList.toggle('hidden', !active);
    if (btn) {
      if (active) {
        btn.classList.add('bg-white', 'dark:bg-gray-900', 'text-gray-900', 'dark:text-white', 'shadow-2xs', 'font-semibold');
        btn.classList.remove('text-gray-500', 'dark:text-gray-400', 'font-medium');
      } else {
        btn.classList.remove('bg-white', 'dark:bg-gray-900', 'text-gray-900', 'dark:text-white', 'shadow-2xs', 'font-semibold');
        btn.classList.add('text-gray-500', 'dark:text-gray-400', 'font-medium');
      }
    }
  });

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    const root = document.getElementById('ops-tasks');
    if (root) lucide.createIcons({ root });
  }
}

export function setOpsTaskScope(scope: 'assigned_to_me' | 'created_by_me' | 'all'): void {
  gOpsTasksState.scope = scope;
  (['all', 'assigned_to_me', 'created_by_me'] as const).forEach((s) => {
    const btn = document.getElementById(`opsScopeBtn-${s}`);
    if (!btn) return;
    if (s === scope) {
      btn.classList.add('bg-white', 'dark:bg-gray-900', 'text-gray-900', 'dark:text-white', 'shadow-2xs', 'font-semibold');
      btn.classList.remove('text-gray-500', 'dark:text-gray-400', 'font-medium');
    } else {
      btn.classList.remove('bg-white', 'dark:bg-gray-900', 'text-gray-900', 'dark:text-white', 'shadow-2xs', 'font-semibold');
      btn.classList.add('text-gray-500', 'dark:text-gray-400', 'font-medium');
    }
  });
  loadOpsTasks();
}

export function setOpsTaskStatusFilter(filter: 'ALL' | 'TODO' | 'IN_PROGRESS' | 'PENDING_REVIEW' | 'COMPLETED' | 'OVERDUE'): void {
  gOpsTasksState.statusFilter = filter;
  (['ALL', 'TODO', 'IN_PROGRESS', 'PENDING_REVIEW', 'COMPLETED', 'OVERDUE'] as const).forEach((key) => {
    const btn = document.getElementById(`opsStatusPill-${key}`);
    if (!btn) return;
    const isAct = key === filter;
    btn.classList.toggle('bg-gray-900', isAct);
    btn.classList.toggle('text-white', isAct);
    btn.classList.toggle('dark:bg-white', isAct);
    btn.classList.toggle('dark:text-gray-900', isAct);
    btn.classList.toggle('font-bold', isAct);
    btn.classList.toggle('shadow-2xs', isAct);
    btn.classList.toggle('text-gray-600', !isAct && key !== 'OVERDUE');
    btn.classList.toggle('dark:text-gray-300', !isAct && key !== 'OVERDUE');
    btn.classList.toggle('font-medium', !isAct);
  });
  const filtered = getStatusFilteredTasks(gOpsTasksState.tasks);
  renderOpsKanbanBoard(filtered);
  renderOpsTaskTable(filtered);
}

function getStatusFilteredTasks(tasks: TaskRecord[]): TaskRecord[] {
  const f = gOpsTasksState.statusFilter;
  if (!f || f === 'ALL') return tasks;
  if (f === 'TODO') return tasks.filter(t => ['NEW', 'ACKNOWLEDGED', 'REVISION_REQUESTED'].includes(t.status));
  if (f === 'IN_PROGRESS') return tasks.filter(t => t.status === 'IN_PROGRESS');
  if (f === 'PENDING_REVIEW') return tasks.filter(t => t.status === 'PENDING_REVIEW');
  if (f === 'COMPLETED') return tasks.filter(t => t.status === 'COMPLETED');
  if (f === 'OVERDUE') return tasks.filter(t => Boolean(t.is_overdue));
  return tasks;
}

export function onOpsTaskSearchInput(): void {
  if (gSearchDebounceTimer) clearTimeout(gSearchDebounceTimer);
  gSearchDebounceTimer = setTimeout(() => {
    loadOpsTasks();
  }, 220);
}

function populateOpsTasksFilters(): void {
  const siteSel = document.getElementById('opsTaskFilterSite') as HTMLSelectElement | null;
  if (siteSel && gOpsTasksState.sites.length > 0 && siteSel.dataset.populated !== '1') {
    const headerSite = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value
      || localStorage.getItem('orbit_user_site')
      || 'ALL';
    const currentVal = (siteSel.value && siteSel.value !== 'ALL') ? siteSel.value : headerSite;
    siteSel.innerHTML = `<option value="ALL">Tất cả site (${gOpsTasksState.sites.length})</option>` +
      gOpsTasksState.sites.map(s => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.code)} — ${escapeHtml(s.name.replace(/^[A-Z0-9]+\s*-\s*/i, ''))}</option>`).join('');
    const matchedOpt = Array.from(siteSel.options).find(o => o.value.toUpperCase() === String(currentVal || 'ALL').toUpperCase());
    siteSel.value = matchedOpt ? matchedOpt.value : 'ALL';
    siteSel.dataset.populated = '1';
  }

  const catSel = document.getElementById('opsTaskFilterCategory') as HTMLSelectElement | null;
  if (catSel && catSel.options.length <= 1) {
    const prev = catSel.value || 'ALL';
    catSel.innerHTML = `<option value="ALL">Tất cả loại việc</option>` +
      TASK_TEMPLATES.map(t => `<option value="${escapeHtml(t.key)}">${escapeHtml(t.shortLabel)}</option>`).join('');
    catSel.value = prev;
  }
}

export function updateMailConfigButtonIndicator(configured: boolean, enabled: boolean): void {
  gOpsTasksState.mailConfigured = configured;
  gOpsTasksState.mailEnabled = enabled;
  const btn = document.getElementById('opsTaskMailConfigBtn');
  const dot = document.getElementById('opsTaskMailStatusDot');
  let statusText = 'Cấu hình Email thông báo';
  if (configured && enabled) {
    statusText = 'Cấu hình Email · Đã bật';
  } else if (configured && !enabled) {
    statusText = 'Cấu hình Email · Đang tắt';
  }
  if (btn) {
    btn.setAttribute('title', statusText);
    btn.setAttribute('aria-label', statusText);
  }
  if (dot) {
    dot.classList.toggle('hidden', !configured);
    dot.classList.toggle('bg-emerald-500', configured && enabled);
    dot.classList.toggle('bg-amber-400', configured && !enabled);
  }
}

export async function loadOpsTasks(opts: { silent?: boolean } = {}): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !user.email) return;

  const canCreate = canUserCreate('ops-tasks');
  const canEdit = canUserEdit('ops-tasks');
  const canManager = canCreate || canEdit || user.role === 'ADMIN';
  gOpsTasksState.canManage = canManager;

  const btnCreate = document.getElementById('opsTaskBtnCreate');
  if (btnCreate) btnCreate.classList.toggle('hidden', !canCreate);
  const btnMailCfg = document.getElementById('opsTaskMailConfigBtn');
  if (btnMailCfg) btnMailCfg.classList.toggle('hidden', !canManager);
  const siteFilterEl = document.getElementById('opsTaskFilterSite');
  if (siteFilterEl) siteFilterEl.classList.toggle('hidden', !canManager);

  const scopeCreatedBtn = document.getElementById('opsScopeBtn-created_by_me');
  const scopeAllBtn = document.getElementById('opsScopeBtn-all');
  if (scopeCreatedBtn) scopeCreatedBtn.classList.toggle('hidden', !canManager);
  if (scopeAllBtn) scopeAllBtn.classList.toggle('hidden', !canManager);

  if (!canManager && gOpsTasksState.scope !== 'assigned_to_me') {
    gOpsTasksState.scope = 'assigned_to_me';
    (['all', 'assigned_to_me', 'created_by_me'] as const).forEach((s) => {
      const btn = document.getElementById(`opsScopeBtn-${s}`);
      if (!btn) return;
      const isAct = s === 'assigned_to_me';
      btn.classList.toggle('bg-white', isAct);
      btn.classList.toggle('dark:bg-gray-900', isAct);
      btn.classList.toggle('text-gray-900', isAct);
      btn.classList.toggle('dark:text-white', isAct);
      btn.classList.toggle('shadow-2xs', isAct);
      btn.classList.toggle('font-semibold', isAct);
      btn.classList.toggle('text-gray-500', !isAct);
      btn.classList.toggle('dark:text-gray-400', !isAct);
    });
  }

  const siteFilter = (document.getElementById('opsTaskFilterSite') as HTMLSelectElement | null)?.value || 'ALL';
  const categoryFilter = (document.getElementById('opsTaskFilterCategory') as HTMLSelectElement | null)?.value || 'ALL';
  const searchVal = (document.getElementById('opsTaskSearchInput') as HTMLInputElement | null)?.value?.trim() || '';

  try {
    if (gOpsTasksState.sites.length === 0) {
      const meta = await fetchTaskAssignees().catch(() => ({ users: [], sites: [] }));
      gOpsTasksState.users = meta.users || [];
      gOpsTasksState.sites = meta.sites || [];
    }
    populateOpsTasksFilters();

    const data = await fetchTasksList({
      scope: gOpsTasksState.scope,
      site_code: siteFilter,
      category: categoryFilter,
      q: searchVal
    });

    gOpsTasksState.tasks = data.tasks || [];
    gOpsTasksState.summary = data.summary || gOpsTasksState.summary;
    gOpsTasksState.siteStats = data.siteStats || [];
    gOpsTasksState.canManage = Boolean(data.canManage);

    renderOpsTaskSummaryStrip(gOpsTasksState.tasks, gOpsTasksState.summary);
    const filteredTasks = getStatusFilteredTasks(gOpsTasksState.tasks);
    renderOpsKanbanBoard(filteredTasks);
    renderOpsTaskTable(filteredTasks);
    renderOpsTaskAnalytics(gOpsTasksState.siteStats);

    // Sync mail status indicator quietly for managers
    if (canManager && !opts.silent) {
      fetchTaskEmailConfig()
        .then((res) => updateMailConfigButtonIndicator(Boolean(res.transport?.configured), Boolean(res.config?.enabled)))
        .catch(() => {});
    }

    if (typeof (window as any).checkTaskNotificationsAndPopup === 'function') {
      (window as any).checkTaskNotificationsAndPopup({ silentPopup: true });
    }
  } catch (err: any) {
    console.error('loadOpsTasks error:', err);
    if (!opts.silent) showToast(err?.message || 'Lỗi tải dữ liệu công việc');
  } finally {
    if (typeof lucide !== 'undefined' && lucide.createIcons) {
      const panel = document.getElementById('ops-tasks');
      if (panel) lucide.createIcons({ root: panel });
    }
  }
}

function renderOpsTaskSummaryStrip(tasks: TaskRecord[], s: TaskSummary): void {
  const activeTasks = tasks.filter(t => t.status !== 'CANCELLED');
  const todoCount = activeTasks.filter(t => ['NEW', 'ACKNOWLEDGED', 'REVISION_REQUESTED'].includes(t.status)).length;
  const doingCount = activeTasks.filter(t => t.status === 'IN_PROGRESS').length;
  const reviewCount = activeTasks.filter(t => t.status === 'PENDING_REVIEW').length;
  const doneCount = activeTasks.filter(t => t.status === 'COMPLETED').length;
  const overdueCount = activeTasks.filter(t => t.is_overdue).length;

  const setTxt = (id: string, val: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setTxt('opsStatTotal', String(activeTasks.length));
  setTxt('opsStatTodo', String(todoCount));
  setTxt('opsStatDoing', String(doingCount));
  setTxt('opsStatReview', String(reviewCount));
  setTxt('opsStatDone', String(doneCount));
  setTxt('opsStatOverdue', String(overdueCount));
  setTxt('opsStatOnTime', `${s.onTimeRate || 0}%`);

  const overdueWrap = document.getElementById('opsStatOverdueWrap');
  if (overdueWrap) {
    overdueWrap.classList.toggle('text-rose-600', overdueCount > 0);
    overdueWrap.classList.toggle('dark:text-rose-400', overdueCount > 0);
    overdueWrap.classList.toggle('font-semibold', overdueCount > 0);
    overdueWrap.classList.toggle('text-gray-400', overdueCount === 0);
  }
}

function renderKanbanCard(t: TaskRecord, stageKey: KanbanStageKey, canManage: boolean): string {
  const tpl = TASK_TEMPLATES.find(x => x.key === t.category);
  const shortCat = tpl?.shortLabel || t.category;
  const assigneeDisplay = t.assignee_name || t.assignee_email || `Site ${t.site_code}`;
  const shortName = assigneeDisplay.includes('@') ? assigneeDisplay.split('@')[0] : assigneeDisplay;
  const initials = getInitials(shortName);
  const dueStr = fmtDueShort(t.due_at);
  const checklistDone = Array.isArray(t.checklist) ? t.checklist.filter(x => x.done).length : 0;
  const checklistTotal = Array.isArray(t.checklist) ? t.checklist.length : 0;
  const checkPct = checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;

  let priorityText = '';
  if (t.priority === 'URGENT') {
    priorityText = `<span class="text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">Khẩn</span>`;
  } else if (t.priority === 'HIGH') {
    priorityText = `<span class="text-[11px] font-medium text-amber-600 dark:text-amber-400 shrink-0">Cao</span>`;
  }

  let subStatusLine = '';
  if (t.status === 'REVISION_REQUESTED') {
    subStatusLine = `<div class="text-[11px] text-rose-600 dark:text-rose-400 font-medium line-clamp-1">Cần làm lại${t.review_note ? `: ${escapeHtml(t.review_note)}` : ''}</div>`;
  } else if (t.status === 'NEW') {
    subStatusLine = `<div class="text-[11px] text-sky-600 dark:text-sky-400 font-medium">Mới giao · Chờ nhận</div>`;
  }

  // Clean, human-crafted 1-click next-stage button (zero emojis)
  let quickStepBtn = '';
  if (stageKey === 'TODO') {
    quickStepBtn = `<button type="button" draggable="false" onmousedown="event.stopPropagation()" onclick="event.stopPropagation(); moveTaskToStage(${t.id}, 'IN_PROGRESS')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-gray-900 text-white hover:bg-brand-600 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-brand-500 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors">Bắt đầu</button>`;
  } else if (stageKey === 'IN_PROGRESS') {
    quickStepBtn = `<button type="button" draggable="false" onmousedown="event.stopPropagation()" onclick="event.stopPropagation(); moveTaskToStage(${t.id}, 'PENDING_REVIEW')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-brand-600 text-white hover:bg-brand-700 whitespace-nowrap shrink-0 cursor-pointer transition-colors">Nộp duyệt</button>`;
  } else if (stageKey === 'PENDING_REVIEW' && canManage) {
    quickStepBtn = `<button type="button" draggable="false" onmousedown="event.stopPropagation()" onclick="event.stopPropagation(); moveTaskToStage(${t.id}, 'COMPLETED')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap shrink-0 cursor-pointer transition-colors">Duyệt</button>`;
  }

  return `
    <article
      draggable="true"
      data-task-id="${t.id}"
      ondragstart="onTaskCardDragStart(event, ${t.id})"
      ondragend="onTaskCardDragEnd(event)"
      onclick="openTaskDetailModal(${t.id})"
      class="group bg-white dark:bg-gray-900 rounded-xl border border-gray-200/90 dark:border-gray-800 p-3.5 shadow-2xs hover:border-brand-500/60 dark:hover:border-brand-500/50 transition-all cursor-grab active:cursor-grabbing select-none space-y-2"
    >
      <div class="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
        <div class="flex items-center gap-1.5 min-w-0 truncate">
          <span class="font-mono font-semibold text-gray-800 dark:text-gray-200">${escapeHtml(t.site_code)}</span>
          <span aria-hidden="true">·</span>
          <span class="truncate">${escapeHtml(shortCat)}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${priorityText}
          <i data-lucide="grip-vertical" class="w-3.5 h-3.5 text-gray-300 dark:text-gray-600 opacity-60 group-hover:opacity-100 transition-opacity"></i>
        </div>
      </div>

      <h4 class="text-[13px] font-semibold text-gray-900 dark:text-white leading-snug line-clamp-2">
        ${escapeHtml(t.title)}
      </h4>

      ${subStatusLine}

      ${checklistTotal > 0 ? `
        <div class="flex items-center gap-2 pt-0.5">
          <div class="flex-1 h-1 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
            <div class="h-full bg-brand-500 rounded-full transition-all" style="width: ${checkPct}%"></div>
          </div>
          <span class="text-[10px] font-mono tabular-nums text-gray-400">${checklistDone}/${checklistTotal}</span>
        </div>
      ` : ''}

      <div class="flex items-center justify-between gap-2 pt-2.5 border-t border-gray-100 dark:border-gray-800/80 text-[11px]">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="w-5 h-5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-semibold text-[10px] flex items-center justify-center shrink-0">
            ${escapeHtml(initials)}
          </span>
          <span class="text-gray-600 dark:text-gray-300 truncate max-w-[100px]" title="${escapeHtml(assigneeDisplay)}">${escapeHtml(shortName)}</span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${dueStr ? `<span class="font-mono tabular-nums ${t.is_overdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-gray-400 dark:text-gray-500'}">${escapeHtml(dueStr)}</span>` : ''}
          ${t.target_tab ? `<button type="button" onclick="event.stopPropagation(); openTaskTargetTab('${escapeHtml(t.target_tab)}', ${t.id})" class="text-gray-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors" title="Mở nhanh tab thực hiện"><i data-lucide="external-link" class="w-3.5 h-3.5"></i></button>` : ''}
          ${quickStepBtn}
        </div>
      </div>
    </article>
  `;
}

export function renderOpsKanbanBoard(tasks: TaskRecord[]): void {
  const board = document.getElementById('opsKanbanBoard');
  if (!board) return;

  const canManage = gOpsTasksState.canManage || canUserEdit('ops-tasks');
  const visibleTasks = (tasks || []).filter(t => t.status !== 'CANCELLED');

  const stageDotMap: Record<KanbanStageKey, string> = {
    TODO: 'bg-sky-500',
    IN_PROGRESS: 'bg-amber-500',
    PENDING_REVIEW: 'bg-violet-500',
    COMPLETED: 'bg-emerald-500'
  };

  board.innerHTML = KANBAN_STAGES.map((col) => {
    const colTasks = visibleTasks.filter(t => col.statuses.includes(t.status));
    const isLockedForStaff = Boolean(col.managerOnly && !canManage);

    return `
      <div
        id="opsKanbanCol-${col.key}"
        data-stage="${col.key}"
        ondragover="onTaskColDragOver(event, '${col.key}')"
        ondragleave="onTaskColDragLeave(event, '${col.key}')"
        ondrop="onTaskColDrop(event, '${col.key}')"
        class="ops-kanban-col flex flex-col rounded-xl bg-gray-50/90 dark:bg-white/[0.02] border border-gray-200/80 dark:border-gray-800/80 p-2.5 min-h-[120px] md:min-h-[420px] transition-all"
      >
        <div class="flex items-center justify-between gap-2 px-1.5 py-1.5 mb-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-2 h-2 rounded-full ${stageDotMap[col.key]} shrink-0"></span>
            <h3 class="text-xs font-semibold text-gray-800 dark:text-gray-100 truncate">${escapeHtml(col.title)}</h3>
            <span class="text-[11px] font-mono tabular-nums text-gray-400 dark:text-gray-500">${colTasks.length}</span>
          </div>
          ${isLockedForStaff ? `<span class="text-gray-400 shrink-0" title="Chỉ quản lý mới được duyệt hoàn thành"><i data-lucide="lock" class="w-3.5 h-3.5"></i></span>` : ''}
        </div>

        <div class="flex-1 space-y-2 overflow-y-auto max-h-[640px] pr-0.5 custom-scrollbar">
          ${colTasks.length > 0
            ? colTasks.map(t => renderKanbanCard(t, col.key, canManage)).join('')
            : `
              <div class="py-10 text-center text-[11px] text-gray-400 dark:text-gray-600">
                Chưa có công việc
              </div>
            `
          }
        </div>
      </div>
    `;
  }).join('');

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons({ root: board });
  }
}

export function onTaskCardDragStart(ev: DragEvent, taskId: number): void {
  gDraggingTaskId = taskId;
  if (ev.dataTransfer) {
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', String(taskId));
  }
  const el = ev.currentTarget as HTMLElement | null;
  if (el) {
    setTimeout(() => el.classList.add('opacity-45', 'scale-[0.98]'), 0);
  }
}

export function onTaskCardDragEnd(ev: DragEvent): void {
  gDraggingTaskId = null;
  const el = ev.currentTarget as HTMLElement | null;
  if (el) el.classList.remove('opacity-45', 'scale-[0.98]');
  document.querySelectorAll('.ops-kanban-col').forEach((col) => {
    col.classList.remove('ring-2', 'ring-brand-500/50', 'bg-brand-50/40', 'dark:bg-brand-950/20');
  });
}

export function onTaskColDragOver(ev: DragEvent, stageKey: KanbanStageKey): void {
  ev.preventDefault();
  if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
  const col = document.getElementById(`opsKanbanCol-${stageKey}`);
  if (col) {
    col.classList.add('ring-2', 'ring-brand-500/50', 'bg-brand-50/40', 'dark:bg-brand-950/20');
  }
}

export function onTaskColDragLeave(ev: DragEvent, stageKey: KanbanStageKey): void {
  const col = document.getElementById(`opsKanbanCol-${stageKey}`);
  if (!col) return;
  const related = ev.relatedTarget as Node | null;
  if (related && col.contains(related)) return;
  col.classList.remove('ring-2', 'ring-brand-500/50', 'bg-brand-50/40', 'dark:bg-brand-950/20');
}

export async function onTaskColDrop(ev: DragEvent, stageKey: KanbanStageKey): Promise<void> {
  ev.preventDefault();
  const col = document.getElementById(`opsKanbanCol-${stageKey}`);
  if (col) col.classList.remove('ring-2', 'ring-brand-500/50', 'bg-brand-50/40', 'dark:bg-brand-950/20');

  const rawId = ev.dataTransfer?.getData('text/plain');
  const taskId = Number(rawId || gDraggingTaskId);
  gDraggingTaskId = null;
  if (!taskId) return;

  await moveTaskToStage(taskId, stageKey);
}

export async function moveTaskToStage(taskId: number, stageKey: KanbanStageKey): Promise<void> {
  const stage = KANBAN_STAGES.find(s => s.key === stageKey);
  if (!stage) return;

  const task = gOpsTasksState.tasks.find(t => Number(t.id) === Number(taskId));
  if (!task) return;

  // Already in this column
  if (stage.statuses.includes(task.status)) return;

  const canManage = gOpsTasksState.canManage || canUserEdit('ops-tasks');
  if (stage.managerOnly && !canManage) {
    showToast('Chỉ Quản lý có quyền chuyển sang Hoàn thành. Hãy kéo sang cột Chờ duyệt.');
    return;
  }

  // If moving into PENDING_REVIEW and task requires evidence, guide user cleanly to detail modal
  if (stage.dropStatus === 'PENDING_REVIEW' && task.require_evidence) {
    const hasEvidence = Boolean(
      (task.linked_doc_code && task.linked_doc_code.trim()) ||
      (task.evidence_notes && task.evidence_notes.trim()) ||
      (Array.isArray(task.evidence_files) && task.evidence_files.length > 0)
    );
    if (!hasEvidence) {
      showToast('Công việc yêu cầu nhập mã phiếu hoặc đính kèm minh chứng trước khi nộp duyệt');
      const w = window as any;
      if (typeof w.openTaskDetailModal === 'function') {
        w.openTaskDetailModal(task.id);
      }
      return;
    }
  }

  const prevStatus: TaskStatus = task.status;
  const nextStatus: TaskStatus = stage.dropStatus;

  // Nếu đang bật bộ lọc trạng thái khác (VD: chỉ xem "Cần làm"), tự chuyển về "Tất cả" để thấy ngay thẻ vừa di chuyển sang cột mới
  if (gOpsTasksState.statusFilter !== 'ALL' && gOpsTasksState.statusFilter !== stageKey) {
    setOpsTaskStatusFilter('ALL');
  }

  // Optimistic UI update for instant feedback
  task.status = nextStatus;
  renderOpsTaskSummaryStrip(gOpsTasksState.tasks, gOpsTasksState.summary);
  const visibleNow = getStatusFilteredTasks(gOpsTasksState.tasks);
  renderOpsKanbanBoard(visibleNow);
  renderOpsTaskTable(visibleNow);

  try {
    await updateOpsTask({ id: Number(task.id), status: nextStatus });
    showToast(`Đã chuyển [${task.task_code}] sang "${stage.title}"`);
    await loadOpsTasks({ silent: true });
    // Highlight briefly the moved card so user clearly sees its new column
    const movedCard = document.querySelector(`article[data-task-id="${task.id}"]`) as HTMLElement | null;
    if (movedCard) {
      movedCard.classList.add('ring-2', 'ring-brand-500');
      setTimeout(() => movedCard.classList.remove('ring-2', 'ring-brand-500'), 1800);
    }
  } catch (err: any) {
    task.status = prevStatus;
    renderOpsTaskSummaryStrip(gOpsTasksState.tasks, gOpsTasksState.summary);
    const reverted = getStatusFilteredTasks(gOpsTasksState.tasks);
    renderOpsKanbanBoard(reverted);
    renderOpsTaskTable(reverted);
    showToast(err?.message || 'Không thể cập nhật trạng thái công việc');
  }
}

function renderOpsTaskTable(tasks: TaskRecord[]): void {
  const tbody = document.getElementById('opsTasksTableBody');
  const mobList = document.getElementById('opsTasksMobileList');

  if (!tasks || tasks.length === 0) {
    const emptyHtml = `
      <div class="py-12 px-4 text-center space-y-2">
        <div class="text-sm font-semibold text-gray-700 dark:text-gray-200">Chưa có công việc nào</div>
        <p class="text-xs text-gray-500 dark:text-gray-400">Nhấn "Giao việc mới" để phân công xuống điểm bán.</p>
      </div>
    `;
    if (tbody) tbody.innerHTML = `<tr><td colspan="6">${emptyHtml}</td></tr>`;
    if (mobList) mobList.innerHTML = emptyHtml;
    return;
  }

  const canManage = gOpsTasksState.canManage || canUserEdit('ops-tasks');
  const canDel = canUserDelete('ops-tasks');

  if (tbody) {
    tbody.innerHTML = tasks.map((t) => {
      const stMeta = TASK_STATUS_META[t.status] || TASK_STATUS_META.NEW;
      const prMeta = TASK_PRIORITY_META[t.priority] || TASK_PRIORITY_META.NORMAL;
      const catMeta = TASK_CATEGORY_META[t.category] || { label: t.category, icon: 'briefcase', tab: '' };
      const assigneeDisplay = t.assignee_name || t.assignee_email || `Site ${t.site_code}`;
      const dueStr = fmtDueShort(t.due_at) || '—';

      return `
        <tr class="hover:bg-gray-50/80 dark:hover:bg-white/[0.02] transition-colors cursor-pointer" onclick="openTaskDetailModal(${t.id})">
          <td class="px-4 py-3 align-middle">
            <div class="font-semibold text-xs text-gray-900 dark:text-white leading-snug line-clamp-1">${escapeHtml(t.title)}</div>
            <div class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 font-mono tabular-nums">
              ${escapeHtml(t.task_code)} · ${escapeHtml(catMeta.label)}
            </div>
          </td>
          <td class="px-3 py-3 align-middle whitespace-nowrap font-mono text-xs font-semibold text-gray-900 dark:text-white">${escapeHtml(t.site_code)}</td>
          <td class="px-3 py-3 align-middle text-xs text-gray-700 dark:text-gray-300 truncate max-w-[160px]">${escapeHtml(assigneeDisplay)}</td>
          <td class="px-3 py-3 align-middle whitespace-nowrap">
            <div class="font-mono tabular-nums text-xs ${t.is_overdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-gray-700 dark:text-gray-300'}">${escapeHtml(dueStr)}</div>
            <div class="text-[11px] ${prMeta.textClass}">${escapeHtml(prMeta.label)}</div>
          </td>
          <td class="px-3 py-3 align-middle whitespace-nowrap">
            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${stMeta.badgeClass}">
              <span class="w-1.5 h-1.5 rounded-full ${stMeta.dotClass}"></span>
              <span>${escapeHtml(stMeta.label)}</span>
            </span>
          </td>
          <td class="px-3 py-3 align-middle whitespace-nowrap text-right" onclick="event.stopPropagation()">
            <div class="inline-flex items-center justify-end gap-1.5">
              ${['NEW', 'ACKNOWLEDGED', 'REVISION_REQUESTED'].includes(t.status) ? `<button type="button" onclick="moveTaskToStage(${t.id}, 'IN_PROGRESS')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-gray-900 text-white hover:bg-brand-600 dark:bg-gray-100 dark:text-gray-900 cursor-pointer transition-colors">Bắt đầu</button>` : ''}
              ${t.status === 'IN_PROGRESS' ? `<button type="button" onclick="moveTaskToStage(${t.id}, 'PENDING_REVIEW')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-brand-600 text-white hover:bg-brand-700 cursor-pointer transition-colors">Nộp duyệt</button>` : ''}
              ${canManage && t.status === 'PENDING_REVIEW' ? `<button type="button" onclick="quickApproveTask(${t.id})" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer transition-colors">Duyệt</button>` : ''}
              ${t.target_tab ? `<button type="button" onclick="openTaskTargetTab('${escapeHtml(t.target_tab)}', ${t.id})" class="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer" title="Mở tab thực hiện"><i data-lucide="external-link" class="w-3.5 h-3.5"></i></button>` : ''}
              ${canDel ? `<button type="button" onclick="deleteTaskAction(${t.id}, '${escapeHtml(t.task_code)}')" class="btn-action-delete p-1.5" title="Xóa"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  if (mobList) {
    mobList.innerHTML = tasks.map((t) => {
      const stMeta = TASK_STATUS_META[t.status] || TASK_STATUS_META.NEW;
      const assigneeDisplay = t.assignee_name || t.assignee_email || `Site ${t.site_code}`;
      const nextActionBtn = ['NEW', 'ACKNOWLEDGED', 'REVISION_REQUESTED'].includes(t.status)
        ? `<button type="button" onclick="event.stopPropagation(); moveTaskToStage(${t.id}, 'IN_PROGRESS')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 cursor-pointer">Bắt đầu</button>`
        : t.status === 'IN_PROGRESS'
        ? `<button type="button" onclick="event.stopPropagation(); moveTaskToStage(${t.id}, 'PENDING_REVIEW')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-brand-600 text-white cursor-pointer">Nộp duyệt</button>`
        : (canManage && t.status === 'PENDING_REVIEW'
          ? `<button type="button" onclick="event.stopPropagation(); quickApproveTask(${t.id})" class="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 text-white cursor-pointer">Duyệt</button>`
          : '');
      return `
        <div onclick="openTaskDetailModal(${t.id})" class="p-3.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 space-y-2 cursor-pointer">
          <div class="flex items-center justify-between gap-2 text-[11px]">
            <span class="font-mono font-semibold text-gray-800 dark:text-gray-200">${escapeHtml(t.site_code)} · ${escapeHtml(t.task_code)}</span>
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${stMeta.badgeClass}">
              <span class="w-1.5 h-1.5 rounded-full ${stMeta.dotClass}"></span>
              <span>${escapeHtml(stMeta.label)}</span>
            </span>
          </div>
          <div class="font-semibold text-xs text-gray-900 dark:text-white leading-snug">${escapeHtml(t.title)}</div>
          <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100 dark:border-gray-800 text-[11px] text-gray-500">
            <div class="min-w-0 flex items-center gap-2 truncate">
              <span class="truncate">${escapeHtml(assigneeDisplay)}</span>
              <span class="font-mono tabular-nums shrink-0 ${t.is_overdue ? 'text-rose-600 font-semibold' : ''}">${escapeHtml(fmtDueShort(t.due_at) || '—')}</span>
            </div>
            ${nextActionBtn ? `<div class="shrink-0">${nextActionBtn}</div>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }
}

function renderOpsTaskAnalytics(siteStats: SiteTaskStat[]): void {
  const tbody = document.getElementById('opsSiteComplianceBody');
  const tplGrid = document.getElementById('opsTaskTemplatesGrid');
  const canCreate = canUserCreate('ops-tasks');

  if (tbody) {
    if (!siteStats || siteStats.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-xs text-gray-400">Chưa có dữ liệu thống kê theo site.</td></tr>`;
    } else {
      tbody.innerHTML = siteStats.map(s => {
        const barColor = s.completion_rate >= 80 ? 'bg-emerald-500' : (s.completion_rate >= 50 ? 'bg-amber-500' : 'bg-rose-500');
        return `
          <tr>
            <td class="px-4 py-2.5 font-mono font-bold text-xs text-gray-900 dark:text-white">${escapeHtml(s.site_code)}</td>
            <td class="px-3 py-2.5 text-right font-mono tabular-nums text-xs">${s.total}</td>
            <td class="px-3 py-2.5 text-right font-mono tabular-nums text-xs text-emerald-600 dark:text-emerald-400 font-semibold">${s.completed}</td>
            <td class="px-3 py-2.5 text-right font-mono tabular-nums text-xs text-purple-600 dark:text-purple-400">${s.pending_review}</td>
            <td class="px-3 py-2.5 text-right font-mono tabular-nums text-xs">${s.active}</td>
            <td class="px-3 py-2.5 text-right font-mono tabular-nums text-xs ${s.overdue > 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-gray-400'}">${s.overdue}</td>
            <td class="px-4 py-2.5">
              <div class="flex items-center gap-2 justify-end">
                <div class="w-24 h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                  <div class="h-full ${barColor}" style="width: ${s.completion_rate}%"></div>
                </div>
                <span class="font-mono tabular-nums text-xs font-semibold w-10 text-right">${s.completion_rate}%</span>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  if (tplGrid) {
    tplGrid.innerHTML = TASK_TEMPLATES.filter(t => t.key !== 'OTHER').map(t => `
      <div class="p-4 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 flex flex-col justify-between gap-3">
        <div>
          <div class="text-xs font-bold text-gray-900 dark:text-white">${escapeHtml(t.label)}</div>
          <div class="text-[11px] text-gray-400 mt-0.5">${escapeHtml(t.targetTabLabel || 'Checklist nội bộ')} · ${t.defaultRecurrence === 'DAILY' ? 'Hằng ngày' : (t.defaultRecurrence === 'WEEKLY' ? 'Hằng tuần' : 'Hằng tháng')}</div>
          <p class="text-xs text-gray-600 dark:text-gray-300 mt-2 line-clamp-2 leading-relaxed">${escapeHtml(t.defaultDesc)}</p>
        </div>
        ${canCreate ? `
          <button type="button" onclick="openCreateTaskModal('${escapeHtml(t.key)}')" class="w-full py-1.5 px-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-brand-500 hover:text-brand-600 dark:hover:text-brand-400 text-xs font-semibold text-gray-700 dark:text-gray-200 transition-colors">
            + Giao nhanh mẫu này
          </button>
        ` : ''}
      </div>
    `).join('');
  }
}

export async function quickAcknowledgeTask(taskId: number): Promise<void> {
  try {
    showLoading('Đang tiếp nhận...');
    await updateOpsTask({ id: taskId, status: 'ACKNOWLEDGED' });
    showToast('Đã tiếp nhận công việc');
    await loadOpsTasks({ silent: true });
  } catch (e: any) {
    showToast(e?.message || 'Không thể tiếp nhận');
  } finally {
    hideLoading();
  }
}

export async function quickApproveTask(taskId: number): Promise<void> {
  try {
    showLoading('Đang duyệt hoàn thành...');
    await updateOpsTask({ id: taskId, status: 'COMPLETED' });
    showToast('Đã duyệt hoàn thành công việc');
    await loadOpsTasks({ silent: true });
  } catch (e: any) {
    showToast(e?.message || 'Không thể duyệt công việc');
  } finally {
    hideLoading();
  }
}

export function exportOpsTasksReport(): void {
  exportOpsTasksExcel(gOpsTasksState.tasks, gOpsTasksState.siteStats);
}

export function onOpsTaskCategoryFilterChange(val: TaskCategory | 'ALL'): void {
  const el = document.getElementById('opsTaskFilterCategory') as HTMLSelectElement | null;
  if (el) el.value = val;
  loadOpsTasks();
}
