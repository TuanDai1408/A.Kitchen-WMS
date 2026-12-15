import { escapeHtml } from '@/ts/utils/formatters';
import { showToast, showLoading, hideLoading, showAppConfirmModal } from '@/features/app-shell/ui-feedback';
import { canUserCreate, canUserEdit, canUserDelete, getCurrentAppUser } from '@/features/auth';
import {
  createOpsTasks,
  deleteOpsTask,
  fetchTaskAssignees,
  fetchTaskDetail,
  fetchTaskEmailConfig,
  fetchTaskNotifications,
  markTaskNotifications,
  postTaskComment,
  saveTaskEmailConfig,
  sendTaskReminder,
  sendTaskTestEmail,
  updateOpsTask
} from './api';
import { getTasksSharedContext, loadOpsTasks, setOpsTaskStatusFilter, updateMailConfigButtonIndicator } from './task-board';
import {
  TARGET_TAB_OPTIONS,
  TASK_CATEGORY_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  TASK_TEMPLATES,
  TaskCategory,
  TaskChecklistItem,
  TaskComment,
  TaskEvidenceFile,
  TaskNotification,
  TaskRecord
} from './types';

declare const lucide: any;

let gActiveDetailTaskId: number | null = null;
let gActiveDetailChecklist: TaskChecklistItem[] = [];
let gActiveDetailEvidenceFiles: TaskEvidenceFile[] = [];
let gCreateChecklistDraft: string[] = [];
let gLastNotifSyncAt = 0;
let gCachedNotifications: TaskNotification[] = [];
let gCachedPopupTasks: TaskRecord[] = [];
let gHandledDeepLinkTask = false;
let gHasShownInitialArrivalPopup = false;
let gKnownNotifMaxId = 0;
let gIsSubmittingCreateTask = false;
const gDismissedPopupTaskIdsInSession = new Set<number>();

function defaultDueAtInput(): string {
  const dt = new Date();
  dt.setHours(17, 30, 0, 0);
  if (dt.getTime() < Date.now()) {
    dt.setDate(dt.getDate() + 1);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export async function openCreateTaskModal(templateKey?: TaskCategory): Promise<void> {
  if (!canUserCreate('ops-tasks')) {
    showToast('Tài khoản của bạn chưa được cấp quyền Giao việc mới');
    return;
  }

  const state = getTasksSharedContext();
  if (state.sites.length === 0 || state.users.length === 0) {
    try {
      const meta = await fetchTaskAssignees();
      state.users = meta.users || [];
      state.sites = meta.sites || [];
    } catch {}
  }

  const tplSelect = document.getElementById('taskModalCategory') as HTMLSelectElement | null;
  if (tplSelect) {
    tplSelect.innerHTML = TASK_TEMPLATES.map(t => `<option value="${escapeHtml(t.key)}">${escapeHtml(t.label)}</option>`).join('');
    tplSelect.value = templateKey || 'INVENTORY_COUNT';
  }
  renderQuickTemplateBar(templateKey || 'INVENTORY_COUNT');

  const targetTabSel = document.getElementById('taskModalTargetTab') as HTMLSelectElement | null;
  if (targetTabSel) {
    targetTabSel.innerHTML = TARGET_TAB_OPTIONS.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('');
  }

  const singleSiteSel = document.getElementById('taskModalSingleSite') as HTMLSelectElement | null;
  if (singleSiteSel) {
    singleSiteSel.innerHTML = `<option value="">-- Tự động theo site nhân viên --</option>` +
      state.sites.map(s => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.code)} — ${escapeHtml(s.name)}</option>`).join('');
  }

  const sitesBox = document.getElementById('taskModalMultiSitesGrid');
  if (sitesBox) {
    sitesBox.innerHTML = state.sites.map(s => `
      <label class="flex items-center gap-2 p-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 cursor-pointer hover:border-brand-500 text-xs">
        <input type="checkbox" class="task-broadcast-site-cb rounded border-gray-300 text-brand-600 focus:ring-brand-500" value="${escapeHtml(s.code)}">
        <span class="font-mono font-bold text-gray-800 dark:text-gray-200">${escapeHtml(s.code)}</span>
        <span class="truncate text-gray-500 dark:text-gray-400">${escapeHtml(s.name.replace(/^[A-Z0-9]+\s*-\s*/i, ''))}</span>
      </label>
    `).join('');
  }

  const allSitesBtn = document.getElementById('taskModeBtn-ALL_SITES');
  if (allSitesBtn && state.sites.length > 0) {
    allSitesBtn.textContent = `Tất cả (${state.sites.length} Site)`;
  }

  renderCreateModalAssigneeOptions('');
  onTaskTargetModeChange('SINGLE');
  onTaskTemplateSelect(templateKey || 'INVENTORY_COUNT');

  const dueEl = document.getElementById('taskModalDueAt') as HTMLInputElement | null;
  if (dueEl && !dueEl.value) dueEl.value = defaultDueAtInput();

  const modal = document.getElementById('taskCreateModal');
  if (modal) modal.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons && modal) lucide.createIcons({ root: modal });
}

export function closeCreateTaskModal(): void {
  document.getElementById('taskCreateModal')?.classList.add('hidden');
}

export function renderCreateModalAssigneeOptions(siteFilter: string = ''): void {
  const state = getTasksSharedContext();
  const sel = document.getElementById('taskModalAssigneeEmail') as HTMLSelectElement | null;
  if (!sel) return;

  const cleanSite = siteFilter.toUpperCase().trim();
  const users = state.users.filter(u => !cleanSite || u.assigned_site === cleanSite || u.assigned_site === 'ALL' || !u.assigned_site);
  sel.innerHTML = `<option value="">-- Giao chung cho toàn bộ nhân sự thuộc Site đã chọn --</option>` +
    users.map(u => `<option value="${escapeHtml(u.email)}">${escapeHtml(u.full_name)} (${escapeHtml(u.assigned_site || 'ALL')} · ${escapeHtml(u.role_code)})</option>`).join('');
}

export function renderQuickTemplateBar(activeKey: string): void {
  const bar = document.getElementById('taskModalTemplateBar');
  if (!bar) return;
  bar.innerHTML = TASK_TEMPLATES.map(t => {
    const active = t.key === activeKey;
    return `
      <button type="button" onclick="onTaskTemplateSelect('${escapeHtml(t.key)}')" class="px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap transition-colors border ${active
        ? 'bg-brand-600 text-white border-brand-600 font-semibold'
        : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-brand-500 font-medium'}">
        ${escapeHtml(t.shortLabel)}
      </button>
    `;
  }).join('');
}

export function onTaskTemplateSelect(catKey: string): void {
  const tpl = TASK_TEMPLATES.find(t => t.key === catKey) || TASK_TEMPLATES[TASK_TEMPLATES.length - 1];
  const catEl = document.getElementById('taskModalCategory') as HTMLSelectElement | null;
  const titleEl = document.getElementById('taskModalTitle') as HTMLInputElement | null;
  const descEl = document.getElementById('taskModalDescription') as HTMLTextAreaElement | null;
  const tabEl = document.getElementById('taskModalTargetTab') as HTMLSelectElement | null;
  const prioEl = document.getElementById('taskModalPriority') as HTMLSelectElement | null;
  const recEl = document.getElementById('taskModalRecurrence') as HTMLSelectElement | null;
  const evEl = document.getElementById('taskModalRequireEvidence') as HTMLInputElement | null;

  if (catEl) catEl.value = tpl.key;
  renderQuickTemplateBar(tpl.key);
  if (titleEl) titleEl.value = tpl.defaultTitle || '';
  if (descEl) descEl.value = tpl.defaultDesc || '';
  if (tabEl) tabEl.value = tpl.targetTab || '';
  if (prioEl) prioEl.value = tpl.defaultPriority || 'NORMAL';
  if (recEl) recEl.value = tpl.defaultRecurrence || 'NONE';
  if (evEl) evEl.checked = Boolean(tpl.requireEvidence);

  gCreateChecklistDraft = [...(tpl.checklist || [])];
  renderCreateChecklistDraft();
}

function renderCreateChecklistDraft(): void {
  const container = document.getElementById('taskModalChecklistItems');
  if (!container) return;
  if (gCreateChecklistDraft.length === 0) {
    container.innerHTML = `<div class="text-[11px] text-gray-400 italic">Chưa có bước checklist nào. Thêm bước nếu muốn nhân viên tick xác nhận từng bước.</div>`;
    return;
  }
  container.innerHTML = gCreateChecklistDraft.map((txt, idx) => `
    <div class="flex items-center gap-2">
      <span class="text-xs font-mono text-gray-400 w-4">${idx + 1}.</span>
      <input type="text" value="${escapeHtml(txt)}" oninput="updateCreateChecklistItem(${idx}, this.value)" class="input py-1.5 text-xs flex-1" placeholder="Nội dung bước thực hiện...">
      <button type="button" onclick="removeCreateChecklistItem(${idx})" class="p-1 text-gray-400 hover:text-rose-600 transition-colors" title="Xóa bước">
        <i data-lucide="x" class="w-3.5 h-3.5"></i>
      </button>
    </div>
  `).join('');
  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: container });
}

export function addCreateChecklistItem(): void {
  gCreateChecklistDraft.push('');
  renderCreateChecklistDraft();
}

export function updateCreateChecklistItem(idx: number, val: string): void {
  if (idx >= 0 && idx < gCreateChecklistDraft.length) {
    gCreateChecklistDraft[idx] = val;
  }
}

export function removeCreateChecklistItem(idx: number): void {
  gCreateChecklistDraft.splice(idx, 1);
  renderCreateChecklistDraft();
}

export function onTaskTargetModeChange(mode: 'SINGLE' | 'SITES' | 'ALL_SITES'): void {
  const singleBox = document.getElementById('taskModalSingleTargetBox');
  const multiBox = document.getElementById('taskModalMultiSitesBox');
  const allNote = document.getElementById('taskModalAllSitesNote');
  const modeInput = document.getElementById('taskModalTargetMode') as HTMLInputElement | null;
  if (modeInput) modeInput.value = mode;

  ['SINGLE', 'SITES', 'ALL_SITES'].forEach(m => {
    const btn = document.getElementById(`taskModeBtn-${m}`);
    if (!btn) return;
    if (m === mode) {
      btn.classList.add('bg-brand-500', 'text-white', 'font-bold', 'border-brand-500');
      btn.classList.remove('bg-white', 'dark:bg-gray-800', 'text-gray-700', 'dark:text-gray-300', 'border-gray-200', 'dark:border-gray-700');
    } else {
      btn.classList.remove('bg-brand-500', 'text-white', 'font-bold', 'border-brand-500');
      btn.classList.add('bg-white', 'dark:bg-gray-800', 'text-gray-700', 'dark:text-gray-300', 'border-gray-200', 'dark:border-gray-700');
    }
  });

  singleBox?.classList.toggle('hidden', mode !== 'SINGLE');
  multiBox?.classList.toggle('hidden', mode !== 'SITES');
  allNote?.classList.toggle('hidden', mode !== 'ALL_SITES');
}

export async function submitCreateTask(): Promise<void> {
  if (gIsSubmittingCreateTask) return;
  const title = ((document.getElementById('taskModalTitle') as HTMLInputElement | null)?.value || '').trim();
  const description = ((document.getElementById('taskModalDescription') as HTMLTextAreaElement | null)?.value || '').trim();
  const category = (document.getElementById('taskModalCategory') as HTMLSelectElement | null)?.value || 'OTHER';
  const targetTab = (document.getElementById('taskModalTargetTab') as HTMLSelectElement | null)?.value || '';
  const priority = (document.getElementById('taskModalPriority') as HTMLSelectElement | null)?.value || 'NORMAL';
  const recurrence = (document.getElementById('taskModalRecurrence') as HTMLSelectElement | null)?.value || 'NONE';
  const dueAt = (document.getElementById('taskModalDueAt') as HTMLInputElement | null)?.value || '';
  const requireEvidence = Boolean((document.getElementById('taskModalRequireEvidence') as HTMLInputElement | null)?.checked);
  const requirePopupAck = Boolean((document.getElementById('taskModalRequirePopup') as HTMLInputElement | null)?.checked);
  const sendEmail = Boolean((document.getElementById('taskModalSendEmail') as HTMLInputElement | null)?.checked);
  const targetMode = ((document.getElementById('taskModalTargetMode') as HTMLInputElement | null)?.value || 'SINGLE') as 'SINGLE' | 'SITES' | 'ALL_SITES';

  if (!title || title.length < 3) {
    showToast('Vui lòng nhập tiêu đề công việc');
    return;
  }

  let siteCode = (document.getElementById('taskModalSingleSite') as HTMLSelectElement | null)?.value || '';
  const assigneeEmail = (document.getElementById('taskModalAssigneeEmail') as HTMLSelectElement | null)?.value || '';
  const targetSites: string[] = [];

  if (targetMode === 'SITES') {
    document.querySelectorAll('.task-broadcast-site-cb:checked').forEach(cb => {
      const val = (cb as HTMLInputElement).value;
      if (val) targetSites.push(val);
    });
    if (targetSites.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 site nhận việc');
      return;
    }
  } else if (targetMode === 'SINGLE' && !siteCode && !assigneeEmail) {
    showToast('Vui lòng chọn Nhân viên nhận việc hoặc Site phụ trách');
    return;
  }

  const checklist = gCreateChecklistDraft
    .map(t => t.trim())
    .filter(Boolean)
    .map(text => ({ text, done: false }));

  gIsSubmittingCreateTask = true;
  const submitBtn = document.getElementById('btnSubmitCreateTask') as HTMLButtonElement | null;
  if (submitBtn) submitBtn.disabled = true;
  try {
    showLoading('Đang giao công việc & gửi thông báo...');
    const res = await createOpsTasks({
      title,
      description,
      category,
      target_tab: targetTab,
      priority,
      due_at: dueAt,
      recurrence,
      require_evidence: requireEvidence,
      require_popup_ack: requirePopupAck,
      send_email: sendEmail,
      target_mode: targetMode,
      site_code: siteCode,
      assignee_email: assigneeEmail,
      target_sites: targetSites,
      checklist
    });

    closeCreateTaskModal();
    const mailSum = res.data?.emailSummary;
    let toastMsg = res.message;
    if (sendEmail && mailSum && mailSum.total > 0 && mailSum.sent === 0 && mailSum.skipped > 0) {
      toastMsg += ' (Đã bật Popup; mở Cấu hình Email để kết nối máy chủ gửi mail)';
    } else if (sendEmail && mailSum && mailSum.sent > 0) {
      toastMsg += ` · Đã gửi ${mailSum.sent} email thông báo`;
    }
    showToast(toastMsg);
    await loadOpsTasks();
  } catch (e: any) {
    showToast(e?.message || 'Không thể giao công việc');
  } finally {
    gIsSubmittingCreateTask = false;
    if (submitBtn) submitBtn.disabled = false;
    hideLoading();
  }
}

export async function openTaskDetailModal(taskId: number): Promise<void> {
  try {
    showLoading('Đang tải chi tiết công việc...');
    const data = await fetchTaskDetail(taskId);
    gActiveDetailTaskId = taskId;
    gActiveDetailChecklist = Array.isArray(data.task.checklist) ? data.task.checklist.map(c => ({ ...c })) : [];
    gActiveDetailEvidenceFiles = Array.isArray(data.task.evidence_files) ? [...data.task.evidence_files] : [];

    renderTaskDetailModalContent(data.task, data.comments || [], data.notifications || []);
    const modal = document.getElementById('taskDetailModal');
    if (modal) modal.classList.remove('hidden');
    if (typeof lucide !== 'undefined' && lucide.createIcons && modal) lucide.createIcons({ root: modal });
  } catch (e: any) {
    showToast(e?.message || 'Không tải được chi tiết công việc');
  } finally {
    hideLoading();
  }
}

export function closeTaskDetailModal(): void {
  document.getElementById('taskDetailModal')?.classList.add('hidden');
  gActiveDetailTaskId = null;
}

function renderTaskDetailModalContent(task: TaskRecord, comments: TaskComment[], notifications: TaskNotification[]): void {
  const stMeta = TASK_STATUS_META[task.status] || TASK_STATUS_META.NEW;
  const prMeta = TASK_PRIORITY_META[task.priority] || TASK_PRIORITY_META.NORMAL;
  const catMeta = TASK_CATEGORY_META[task.category] || { label: task.category, icon: 'briefcase', tab: '' };

  const codeEl = document.getElementById('taskDetailCodeMeta');
  const titleEl = document.getElementById('taskDetailTitle');
  const statusEl = document.getElementById('taskDetailStatusBadge');
  const descEl = document.getElementById('taskDetailDescription');
  const metaGridEl = document.getElementById('taskDetailMetaInfo');
  const targetBtn = document.getElementById('taskDetailOpenTargetBtn') as HTMLButtonElement | null;
  const reviewBanner = document.getElementById('taskDetailRevisionBanner');
  const reviewBannerText = document.getElementById('taskDetailRevisionText');

  if (codeEl) codeEl.textContent = `${task.task_code} · ${task.site_code} · ${catMeta.label}`;
  if (titleEl) titleEl.textContent = task.title;
  if (statusEl) {
    statusEl.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold shrink-0 ${stMeta.badgeClass}`;
    statusEl.innerHTML = `<span class="w-1.5 h-1.5 rounded-full ${stMeta.dotClass}"></span>${escapeHtml(stMeta.label)}`;
  }
  if (descEl) descEl.textContent = task.description || 'Không có mô tả chi tiết bổ sung.';

  if (metaGridEl) {
    const dueText = task.due_at ? task.due_at.replace('T', ' ').slice(0, 16) : 'Không giới hạn';
    const assignee = task.assignee_name || task.assignee_email || `Nhân sự Site ${task.site_code}`;
    const creator = task.created_by_name || task.created_by_email;
    metaGridEl.innerHTML = `
      <div><span class="text-gray-400">Người thực hiện:</span> <strong class="text-gray-900 dark:text-white">${escapeHtml(assignee)}</strong></div>
      <div><span class="text-gray-400">Người giao việc:</span> <strong class="text-gray-900 dark:text-white">${escapeHtml(creator)}</strong></div>
      <div><span class="text-gray-400">Hạn hoàn thành:</span> <strong class="font-mono tabular-nums text-gray-900 dark:text-white">${escapeHtml(dueText)}</strong></div>
      <div><span class="text-gray-400">Mức độ:</span> <span class="${prMeta.textClass}">${escapeHtml(prMeta.label)}</span>${task.require_evidence ? ' · Bắt buộc minh chứng' : ''}</div>
    `;
  }

  if (targetBtn) {
    if (task.target_tab) {
      targetBtn.classList.remove('hidden');
      targetBtn.onclick = () => openTaskTargetTab(task.target_tab!, task.id);
    } else {
      targetBtn.classList.add('hidden');
    }
  }

  if (reviewBanner && reviewBannerText) {
    if (task.status === 'REVISION_REQUESTED' && task.review_note) {
      reviewBanner.classList.remove('hidden');
      reviewBannerText.textContent = task.review_note;
    } else {
      reviewBanner.classList.add('hidden');
    }
  }

  // Checklist
  const checklistWrap = document.getElementById('taskDetailChecklistWrap');
  const checklistList = document.getElementById('taskDetailChecklist');
  if (checklistWrap && checklistList) {
    if (gActiveDetailChecklist.length === 0) {
      checklistWrap.classList.add('hidden');
    } else {
      checklistWrap.classList.remove('hidden');
      checklistList.innerHTML = gActiveDetailChecklist.map((item, idx) => `
        <label class="flex items-start gap-2.5 p-2 rounded-lg border border-gray-200/80 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30 cursor-pointer text-xs">
          <input type="checkbox" ${item.done ? 'checked' : ''} onchange="toggleTaskDetailChecklist(${idx}, this.checked)" class="mt-0.5 rounded border-gray-300 text-brand-600 focus:ring-brand-500">
          <span class="${item.done ? 'line-through text-gray-400' : 'text-gray-800 dark:text-gray-200'}">${escapeHtml(item.text)}</span>
        </label>
      `).join('');
    }
  }

  // Evidence inputs
  const docCodeInput = document.getElementById('taskDetailLinkedDocCode') as HTMLInputElement | null;
  const evNotesInput = document.getElementById('taskDetailEvidenceNotes') as HTMLTextAreaElement | null;
  if (docCodeInput) docCodeInput.value = task.linked_doc_code || '';
  if (evNotesInput) evNotesInput.value = task.evidence_notes || '';
  renderDetailEvidenceFiles();

  // Action buttons visibility based on role & current workflow stage
  const curUser = getCurrentAppUser();
  const canManage = canUserEdit('ops-tasks') || canUserCreate('ops-tasks') || curUser?.role === 'ADMIN';
  const isFinished = task.status === 'COMPLETED' || task.status === 'CANCELLED';
  const isTodo = task.status === 'NEW' || task.status === 'ACKNOWLEDGED' || task.status === 'REVISION_REQUESTED';
  const isInProgress = task.status === 'IN_PROGRESS';
  const isPendingReview = task.status === 'PENDING_REVIEW';

  const btnInProg = document.getElementById('taskDetailBtnInProgress');
  const btnSubmit = document.getElementById('taskDetailBtnSubmitReview');
  const btnApprove = document.getElementById('taskDetailBtnApprove');
  const btnRevision = document.getElementById('taskDetailBtnRevision');
  const btnRemind = document.getElementById('taskDetailBtnRemind');
  const btnDelete = document.getElementById('taskDetailBtnDelete');

  btnInProg?.classList.toggle('hidden', !isTodo);
  btnSubmit?.classList.toggle('hidden', !(isTodo || isInProgress));
  btnApprove?.classList.toggle('hidden', !canManage || !isPendingReview);
  btnRevision?.classList.toggle('hidden', !canManage || !isPendingReview);
  btnRemind?.classList.toggle('hidden', !canManage || isFinished || isPendingReview);
  btnDelete?.classList.toggle('hidden', !canUserDelete('ops-tasks'));

  // Timeline / Comments
  const timelineEl = document.getElementById('taskDetailTimeline');
  if (timelineEl) {
    if (comments.length === 0) {
      timelineEl.innerHTML = `<div class="text-xs text-gray-400 italic">Chưa có ghi nhận trao đổi nào.</div>`;
    } else {
      timelineEl.innerHTML = comments.map(c => {
        const dt = (c.created_at || '').replace('T', ' ').slice(0, 16);
        const isSys = c.comment_type !== 'COMMENT';
        return `
          <div class="p-2.5 rounded-lg border ${isSys ? 'border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/30' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900'} text-xs space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold text-gray-800 dark:text-gray-200">${escapeHtml(c.author_name || c.author_email)}</span>
              <span class="font-mono tabular-nums text-[11px] text-gray-400">${escapeHtml(dt)}</span>
            </div>
            <div class="text-gray-600 dark:text-gray-300 whitespace-pre-line">${escapeHtml(c.message)}</div>
          </div>
        `;
      }).join('');
    }
  }

  // Email notification logs
  const mailLogEl = document.getElementById('taskDetailMailLogs');
  if (mailLogEl) {
    if (notifications.length === 0) {
      mailLogEl.innerHTML = `<div class="text-[11px] text-gray-400">Chưa có bản ghi thông báo email.</div>`;
    } else {
      mailLogEl.innerHTML = notifications.map(n => {
        const stText = n.email_status === 'SENT'
          ? 'Đã gửi Email'
          : (n.email_status === 'SKIPPED_NO_CONFIG' ? 'Chỉ bật Popup (chưa kết nối máy chủ Email)' : (n.email_status === 'FAILED' ? `Lỗi gửi mail: ${n.email_error || ''}` : 'Thông báo nội bộ'));
        return `
          <div class="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-gray-100 dark:border-gray-800 last:border-0">
            <span class="font-mono text-gray-700 dark:text-gray-300 truncate">${escapeHtml(n.recipient_email)} (${escapeHtml(n.notif_type)})</span>
            <span class="${n.email_status === 'SENT' ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-gray-500'} shrink-0">${escapeHtml(stText)}</span>
          </div>
        `;
      }).join('');
    }
  }
}

export function toggleTaskDetailChecklist(idx: number, done: boolean): void {
  if (idx >= 0 && idx < gActiveDetailChecklist.length) {
    gActiveDetailChecklist[idx].done = done;
  }
}

function renderDetailEvidenceFiles(): void {
  const listEl = document.getElementById('taskDetailEvidenceFilesList');
  if (!listEl) return;
  if (gActiveDetailEvidenceFiles.length === 0) {
    listEl.innerHTML = `<div class="text-[11px] text-gray-400">Chưa đính kèm ảnh hoặc file báo cáo.</div>`;
    return;
  }
  listEl.innerHTML = gActiveDetailEvidenceFiles.map((f, idx) => {
    const isImg = (f.type || '').startsWith('image/') || (f.dataUrl || '').startsWith('data:image/');
    const sizeKb = f.size ? `${Math.max(1, Math.round(f.size / 1024))} KB` : '';
    return `
      <div class="flex items-center justify-between gap-2 p-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/40 text-xs">
        <div class="flex items-center gap-2 min-w-0">
          ${isImg ? `<img src="${escapeHtml(f.dataUrl)}" alt="${escapeHtml(f.name)}" class="w-8 h-8 rounded object-cover shrink-0 border border-gray-200 dark:border-gray-700">` : `<i data-lucide="file-spreadsheet" class="w-4 h-4 text-brand-600 shrink-0"></i>`}
          <div class="min-w-0">
            <div class="font-medium text-gray-800 dark:text-gray-200 truncate max-w-[200px]">${escapeHtml(f.name)}</div>
            <div class="text-[11px] text-gray-400 font-mono">${escapeHtml(sizeKb)}</div>
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${isImg ? `<button type="button" onclick="openImageLightbox('${escapeHtml(f.dataUrl)}', '${escapeHtml(f.name)}', '${escapeHtml(f.type)}')" class="text-[11px] font-semibold text-brand-600 hover:underline">Xem</button>` : `<a href="${escapeHtml(f.dataUrl)}" download="${escapeHtml(f.name)}" class="text-[11px] font-semibold text-brand-600 hover:underline">Tải về</a>`}
          <button type="button" onclick="removeTaskEvidenceFile(${idx})" class="p-1 text-gray-400 hover:text-rose-600" title="Gỡ tệp">
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');
  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: listEl });
}

export async function handleTaskFileUpload(inputEl: HTMLInputElement): Promise<void> {
  const files = inputEl.files;
  if (!files || files.length === 0) return;
  for (const file of Array.from(files)) {
    if (gActiveDetailEvidenceFiles.length >= 5) {
      showToast('Chỉ đính kèm tối đa 5 tệp minh chứng');
      break;
    }
    if (file.size > 1800000) {
      showToast(`Tệp "${file.name}" vượt quá 1.8MB. Vui lòng nén nhỏ trước khi tải lên.`);
      continue;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Không đọc được tệp'));
      reader.readAsDataURL(file);
    }).catch(() => '');

    if (dataUrl) {
      gActiveDetailEvidenceFiles.push({
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl
      });
    }
  }
  inputEl.value = '';
  renderDetailEvidenceFiles();
}

export function removeTaskEvidenceFile(idx: number): void {
  gActiveDetailEvidenceFiles.splice(idx, 1);
  renderDetailEvidenceFiles();
}

export async function submitTaskStatusAction(nextStatus: string): Promise<void> {
  if (!gActiveDetailTaskId) return;
  const linkedDocCode = ((document.getElementById('taskDetailLinkedDocCode') as HTMLInputElement | null)?.value || '').trim();
  const evidenceNotes = ((document.getElementById('taskDetailEvidenceNotes') as HTMLTextAreaElement | null)?.value || '').trim();

  let reviewNote = '';
  if (nextStatus === 'REVISION_REQUESTED') {
    const box = document.getElementById('taskDetailRevisionInputBox');
    const inp = document.getElementById('taskDetailRevisionReasonInput') as HTMLTextAreaElement | null;
    if (box && box.classList.contains('hidden')) {
      box.classList.remove('hidden');
      inp?.focus();
      return;
    }
    reviewNote = (inp?.value || '').trim();
    if (!reviewNote) {
      showToast('Vui lòng nhập lý do yêu cầu làm lại');
      inp?.focus();
      return;
    }
  }

  try {
    showLoading('Đang cập nhật công việc...');
    const res = await updateOpsTask({
      id: gActiveDetailTaskId,
      status: nextStatus,
      linked_doc_code: linkedDocCode,
      evidence_notes: evidenceNotes,
      evidence_files: gActiveDetailEvidenceFiles,
      checklist: gActiveDetailChecklist,
      review_note: reviewNote
    });
    showToast(res.message);
    const revBox = document.getElementById('taskDetailRevisionInputBox');
    if (revBox) revBox.classList.add('hidden');
    const movedId = gActiveDetailTaskId;
    closeTaskDetailModal();
    hideLoading();
    const st = getTasksSharedContext();
    if (st.statusFilter !== 'ALL') {
      setOpsTaskStatusFilter('ALL');
    }
    await Promise.all([
      loadOpsTasks({ silent: true }),
      checkTaskNotificationsAndPopup({ silentPopup: true, force: true })
    ]);
    if (movedId) {
      const movedCard = document.querySelector(`article[data-task-id="${movedId}"]`) as HTMLElement | null;
      if (movedCard) {
        movedCard.classList.add('ring-2', 'ring-brand-500');
        setTimeout(() => movedCard.classList.remove('ring-2', 'ring-brand-500'), 1800);
      }
    }
  } catch (e: any) {
    showToast(e?.message || 'Lỗi cập nhật công việc');
  } finally {
    hideLoading();
  }
}

export async function submitTaskComment(): Promise<void> {
  if (!gActiveDetailTaskId) return;
  const inp = document.getElementById('taskDetailCommentInput') as HTMLInputElement | null;
  const msg = (inp?.value || '').trim();
  if (!msg) return;
  try {
    await postTaskComment(gActiveDetailTaskId, msg);
    if (inp) inp.value = '';
    await openTaskDetailModal(gActiveDetailTaskId);
  } catch (e: any) {
    showToast(e?.message || 'Không gửi được bình luận');
  }
}

export async function triggerTaskRemind(): Promise<void> {
  if (!gActiveDetailTaskId) return;
  try {
    showLoading('Đang gửi email & bật popup nhắc việc...');
    const res = await sendTaskReminder(gActiveDetailTaskId);
    showToast(res.message);
    await openTaskDetailModal(gActiveDetailTaskId);
  } catch (e: any) {
    showToast(e?.message || 'Lỗi gửi nhắc việc');
  } finally {
    hideLoading();
  }
}

export async function deleteTaskAction(taskId?: number, taskCode?: string): Promise<void> {
  const id = taskId || gActiveDetailTaskId;
  if (!id) return;
  const ok = await showAppConfirmModal(
    `Bạn có chắc muốn xóa công việc ${taskCode || '#' + id} cùng toàn bộ lịch sử liên quan?`,
    { title: 'Xác nhận xóa công việc', confirmText: 'Xóa công việc', danger: true }
  );
  if (!ok) return;
  try {
    showLoading('Đang xóa công việc...');
    const res = await deleteOpsTask(id);
    showToast(res.message);
    if (gActiveDetailTaskId === id) closeTaskDetailModal();
    await loadOpsTasks();
  } catch (e: any) {
    showToast(e?.message || 'Không thể xóa công việc');
  } finally {
    hideLoading();
  }
}

export function openTaskTargetTab(targetTab: string, taskId?: number): void {
  if (!targetTab) return;
  closeTaskDetailModal();
  closeTaskArrivalPopup();
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.switchTab === 'function') {
    w.switchTab(targetTab);
  }
  const activeTask = getTasksSharedContext().tasks.find(t => t.id === taskId) || gCachedPopupTasks.find(t => t.id === taskId);
  if (activeTask) {
    showToast(`Đang mở màn hình nghiệp vụ cho việc [${activeTask.task_code}]. Sau khi hoàn tất, quay lại Giao Việc để nộp kết quả.`);
  }
}

export async function checkTaskNotificationsAndPopup(opts: { silentPopup?: boolean; force?: boolean; trigger?: 'app_open' | 'background' } = {}): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !user.email || user.status === 'LOCKED') return;

  const now = Date.now();
  if (!opts.force && now - gLastNotifSyncAt < 25000) return;
  gLastNotifSyncAt = now;

  try {
    const data = await fetchTaskNotifications();
    const prevMaxNotifId = gKnownNotifMaxId;
    gCachedNotifications = data.notifications || [];
    gCachedPopupTasks = data.popupTasks || [];

    const maxNotifId = gCachedNotifications.reduce((mx, n) => Math.max(mx, Number(n.id) || 0), prevMaxNotifId);

    updateHeaderTaskBell(data.unreadCount || 0, gCachedNotifications);

    // Handle ?task=ID deep link from email notification on first boot
    if (!gHandledDeepLinkTask && typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const taskParam = Number(urlParams.get('task'));
      if (taskParam > 0) {
        gHandledDeepLinkTask = true;
        gHasShownInitialArrivalPopup = true;
        gKnownNotifMaxId = maxNotifId;
        const w = window as any;
        if (typeof w.switchTab === 'function') w.switchTab('ops-tasks');
        setTimeout(() => openTaskDetailModal(taskParam), 350);
        return;
      }
      gHandledDeepLinkTask = true;
    }

    if (!opts.silentPopup && gCachedPopupTasks.length > 0) {
      if (!gHasShownInitialArrivalPopup && opts.trigger !== 'background') {
        // Chỉ hiển thị 1 lần duy nhất khi user vừa mở / mở lại webapp
        gHasShownInitialArrivalPopup = true;
        const tasksToShow = gCachedPopupTasks.filter(t => !gDismissedPopupTaskIdsInSession.has(Number(t.id)));
        if (tasksToShow.length > 0) {
          tasksToShow.forEach(t => gDismissedPopupTaskIdsInSession.add(Number(t.id)));
          openTaskArrivalPopup(tasksToShow);
        }
      } else if (prevMaxNotifId > 0) {
        // Khi đang làm việc ở tab khác: CHỈ bật popup nếu vừa phát sinh giao việc / nhắc việc / yêu cầu làm lại MỚI
        const newlyAssignedTaskIds = new Set(
          gCachedNotifications
            .filter(n =>
              (Number(n.id) || 0) > prevMaxNotifId &&
              Number(n.popup_dismissed) === 0 &&
              ['ASSIGNED', 'REMINDER', 'REVISION'].includes(n.notif_type)
            )
            .map(n => Number(n.task_id))
        );
        if (newlyAssignedTaskIds.size > 0) {
          const freshTasks = gCachedPopupTasks.filter(t => newlyAssignedTaskIds.has(Number(t.id)));
          if (freshTasks.length > 0) {
            freshTasks.forEach(t => gDismissedPopupTaskIdsInSession.add(Number(t.id)));
            openTaskArrivalPopup(freshTasks);
          }
        }
      }
    }

    gKnownNotifMaxId = maxNotifId;
  } catch {}
}

function updateHeaderTaskBell(unreadCount: number, notifications: TaskNotification[]): void {
  const badge = document.getElementById('headerTaskBellCount');
  const btn = document.getElementById('headerTaskBellBtn');
  if (badge) {
    badge.dataset.taskUnread = String(unreadCount);
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const vtthUnread = typeof w.getVtthReminderUnreadCount === 'function' ? Number(w.getVtthReminderUnreadCount()) || 0 : 0;
    const totalUnread = unreadCount + vtthUnread;
    badge.textContent = totalUnread > 99 ? '99+' : String(totalUnread);
    badge.classList.toggle('hidden', totalUnread <= 0);
  }
  if (btn) {
    btn.classList.remove('hidden');
  }

  const listEl = document.getElementById('headerTaskNotifList');
  if (!listEl) return;

  if (!notifications || notifications.length === 0) {
    listEl.innerHTML = `<div class="p-4 text-center text-xs text-gray-400">Chưa có thông báo công việc mới.</div>`;
    return;
  }

  listEl.innerHTML = notifications.slice(0, 12).map(n => {
    const isUnread = Number(n.is_read) === 0;
    const dt = (n.created_at || '').replace('T', ' ').slice(5, 16);
    return `
      <div onclick="openTaskFromNotification(${n.task_id}, ${n.id})" class="p-3 border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-white/[0.03] cursor-pointer transition-colors ${isUnread ? 'bg-brand-50/40 dark:bg-brand-950/20' : ''}">
        <div class="flex items-start justify-between gap-2">
          <div class="text-xs font-semibold text-gray-900 dark:text-white leading-snug ${isUnread ? '' : 'opacity-80'}">${escapeHtml(n.title)}</div>
          ${isUnread ? '<span class="w-2 h-2 rounded-full bg-brand-500 shrink-0 mt-1"></span>' : ''}
        </div>
        ${n.message ? `<div class="text-[11px] text-gray-500 dark:text-gray-400 mt-1 line-clamp-2">${escapeHtml(n.message)}</div>` : ''}
        <div class="text-[10px] font-mono text-gray-400 mt-1">${escapeHtml(n.site_code || '')} · ${escapeHtml(dt)}</div>
      </div>
    `;
  }).join('');
}

export function toggleHeaderTaskNotifDropdown(): void {
  const dd = document.getElementById('headerTaskNotifDropdown');
  if (!dd) return;
  const isHidden = dd.classList.contains('hidden');
  if (isHidden) {
    checkTaskNotificationsAndPopup({ silentPopup: true, force: true });
    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (typeof w.checkVtthOrderReminder === 'function') {
      w.checkVtthOrderReminder({ silentPopup: true, force: true });
    }
    dd.classList.remove('hidden');
  } else {
    dd.classList.add('hidden');
  }
}

export async function openTaskFromNotification(taskId: number, notificationId?: number): Promise<void> {
  document.getElementById('headerTaskNotifDropdown')?.classList.add('hidden');
  if (notificationId) {
    // Optimistically mark single notification read immediately
    gCachedNotifications = gCachedNotifications.map(n =>
      Number(n.id) === Number(notificationId) ? { ...n, is_read: 1 } : n
    );
    const nextUnread = gCachedNotifications.filter(n => Number(n.is_read) === 0).length;
    updateHeaderTaskBell(nextUnread, gCachedNotifications);
    await markTaskNotifications({ action: 'read', notification_id: notificationId }).catch(() => {});
  }
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.switchTab === 'function') {
    w.switchTab('ops-tasks');
  }
  await openTaskDetailModal(taskId);
  void checkTaskNotificationsAndPopup({ silentPopup: true, force: true });
}

export async function markAllTaskNotifsRead(): Promise<void> {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const hadVtthUnread = typeof w.getVtthReminderUnreadCount === 'function' && Number(w.getVtthReminderUnreadCount()) > 0;
  const hadTaskUnread = gCachedNotifications.some(n => Number(n.is_read) === 0);

  // 1. Always clear VTTH reminder unread badge for today
  if (typeof w.markVtthReminderRead === 'function') {
    w.markVtthReminderRead();
  }

  // 2. Optimistic UI update so badge & unread dots clear immediately
  gCachedNotifications = gCachedNotifications.map(n => ({ ...n, is_read: 1 }));
  updateHeaderTaskBell(0, gCachedNotifications);

  // 3. Persist read state for ops-tasks notifications on server (ignore 403 if user has no ops-tasks permission)
  try {
    if (hadTaskUnread || gCachedNotifications.length > 0) {
      await markTaskNotifications({ action: 'read' });
    }
    await checkTaskNotificationsAndPopup({ silentPopup: true, force: true });
    showToast('Đã đánh dấu đã đọc tất cả thông báo');
  } catch (err: any) {
    if (hadVtthUnread && !hadTaskUnread) {
      showToast('Đã đánh dấu đã đọc tất cả thông báo');
    } else {
      showToast('Lỗi đánh dấu đã đọc: ' + (err?.message || 'Không xác định'));
    }
  }
}

export function openTaskArrivalPopup(tasks: TaskRecord[]): void {
  const modal = document.getElementById('taskArrivalPopupModal');
  const listEl = document.getElementById('taskArrivalPopupList');
  const subEl = document.getElementById('taskArrivalPopupSubtitle');
  if (!modal || !listEl || !tasks || tasks.length === 0) return;

  if (subEl) {
    subEl.textContent = `Bạn có ${tasks.length} công việc mới hoặc đang cần xử lý tại điểm phụ trách.`;
  }

  listEl.innerHTML = tasks.slice(0, 6).map(t => {
    const stMeta = TASK_STATUS_META[t.status] || TASK_STATUS_META.NEW;
    const prMeta = TASK_PRIORITY_META[t.priority] || TASK_PRIORITY_META.NORMAL;
    const dueText = t.due_at ? t.due_at.replace('T', ' ').slice(0, 16) : 'Không giới hạn';
    return `
      <div class="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/30 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-[11px] font-mono text-gray-500 dark:text-gray-400">
              ${escapeHtml(t.task_code)} · ${escapeHtml(t.site_code)} · <span class="${prMeta.textClass}">${escapeHtml(prMeta.label)}</span>
            </div>
            <div class="text-xs font-bold text-gray-900 dark:text-white mt-0.5">${escapeHtml(t.title)}</div>
          </div>
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${stMeta.badgeClass}">
            ${escapeHtml(stMeta.label)}
          </span>
        </div>
        ${t.review_note && t.status === 'REVISION_REQUESTED' ? `<div class="text-[11px] text-rose-600 dark:text-rose-400 font-medium">Lý do cần làm lại: ${escapeHtml(t.review_note)}</div>` : ''}
        <div class="flex items-center justify-between gap-2 pt-1">
          <span class="text-[11px] font-mono tabular-nums ${t.is_overdue ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-gray-500'}">Hạn: ${escapeHtml(dueText)}</span>
          <div class="flex items-center gap-1.5">
            ${t.target_tab ? `
              <button type="button" onclick="openTaskTargetTab('${escapeHtml(t.target_tab)}', ${t.id})" class="px-2.5 py-1 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-[11px] font-semibold transition-colors">
                Mở làm ngay ↗
              </button>
            ` : ''}
            <button type="button" onclick="closeTaskArrivalPopup(false); openTaskDetailModal(${t.id});" class="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-[11px] font-semibold text-gray-700 dark:text-gray-200">
              Xem chi tiết
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  modal.classList.remove('hidden');
  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: modal });
}

export async function closeTaskArrivalPopup(dismissNotifs: boolean = true): Promise<void> {
  document.getElementById('taskArrivalPopupModal')?.classList.add('hidden');
  gCachedPopupTasks.forEach(t => gDismissedPopupTaskIdsInSession.add(Number(t.id)));
  if (dismissNotifs && gCachedPopupTasks.length > 0) {
    const ids = gCachedPopupTasks.map(t => t.id);
    markTaskNotifications({ action: 'dismiss_popup', task_ids: ids }).catch(() => {});
  }
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.tryFlushQueuedVtthPopup === 'function') {
    w.tryFlushQueuedVtthPopup();
  }
}

export async function acknowledgeAllPopupTasks(): Promise<void> {
  const ids = gCachedPopupTasks.map(t => t.id);
  document.getElementById('taskArrivalPopupModal')?.classList.add('hidden');
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (ids.length === 0) {
    if (typeof w.tryFlushQueuedVtthPopup === 'function') w.tryFlushQueuedVtthPopup();
    return;
  }
  try {
    await markTaskNotifications({ action: 'acknowledge_task', task_ids: ids });
    showToast(`Đã xác nhận tiếp nhận ${ids.length} công việc`);
    await checkTaskNotificationsAndPopup({ silentPopup: true, force: true });
    const activePanel = document.querySelector('.tab-panel.active')?.id;
    if (activePanel === 'ops-tasks') {
      await loadOpsTasks();
    }
  } catch (e: any) {
    showToast(e?.message || 'Lỗi xác nhận tiếp nhận');
  } finally {
    if (typeof w.tryFlushQueuedVtthPopup === 'function') {
      w.tryFlushQueuedVtthPopup();
    }
  }
}

// ============================================================================
// EMAIL CONFIGURATION & TEST MODAL
// ============================================================================
export async function openEmailConfigModal(): Promise<void> {
  const user = getCurrentAppUser();
  const canManage = canUserCreate('ops-tasks') || canUserEdit('ops-tasks') || user?.role === 'ADMIN';
  if (!canManage) {
    showToast('Chỉ Quản lý mới có quyền mở Cấu hình Email');
    return;
  }

  try {
    showLoading('Đang tải cấu hình Email...');
    const { config, transport } = await fetchTaskEmailConfig();
    updateMailConfigButtonIndicator(Boolean(transport?.configured), Boolean(config?.enabled));

    const statusBanner = document.getElementById('taskMailTransportBanner');
    const statusLabel = document.getElementById('taskMailTransportLabel');
    const setupHint = document.getElementById('taskMailSetupHint');
    if (statusLabel) statusLabel.textContent = transport.label;
    if (statusBanner) {
      statusBanner.className = transport.configured
        ? 'p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-1.5'
        : 'p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 space-y-2';
    }
    if (setupHint) setupHint.classList.toggle('hidden', Boolean(transport.configured));

    const setVal = (id: string, val: string) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (el) el.value = val || '';
    };
    const setChk = (id: string, val: boolean) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (el) el.checked = Boolean(val);
    };

    setChk('taskMailCfgEnabled', config.enabled);
    setVal('taskMailCfgSenderName', config.sender_name);
    setVal('taskMailCfgSenderEmail', config.sender_email);
    setVal('taskMailCfgReplyTo', config.reply_to_email);
    setVal('taskMailCfgDefaultCc', config.default_cc_emails);
    setVal('taskMailCfgSubjectPrefix', config.subject_prefix);
    setVal('taskMailCfgAppUrl', config.app_public_url);

    setChk('taskMailCfgOnAssign', config.notify_on_assign);
    setChk('taskMailCfgOnStatusChange', config.notify_on_status_change);
    setChk('taskMailCfgOnSubmit', config.notify_on_submit);
    setChk('taskMailCfgOnRevision', config.notify_on_revision);
    setChk('taskMailCfgOnApproved', config.notify_on_approved);
    setChk('taskMailCfgOnRemind', config.notify_on_remind);

    const testEmailInp = document.getElementById('taskMailTestRecipient') as HTMLInputElement | null;
    if (testEmailInp && !testEmailInp.value && user?.email) {
      testEmailInp.value = user.email;
    }

    const modal = document.getElementById('taskEmailConfigModal');
    if (modal) {
      modal.classList.remove('hidden');
      if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons({ root: modal });
    }
  } catch (e: any) {
    showToast(e?.message || 'Không tải được cấu hình Email');
  } finally {
    hideLoading();
  }
}

export function closeEmailConfigModal(): void {
  document.getElementById('taskEmailConfigModal')?.classList.add('hidden');
}

export async function submitEmailConfig(): Promise<void> {
  const getVal = (id: string) => ((document.getElementById(id) as HTMLInputElement | null)?.value || '').trim();
  const getChk = (id: string) => Boolean((document.getElementById(id) as HTMLInputElement | null)?.checked);

  try {
    showLoading('Đang lưu cấu hình Email...');
    const res = await saveTaskEmailConfig({
      enabled: getChk('taskMailCfgEnabled'),
      sender_name: getVal('taskMailCfgSenderName') || 'A.Kitchen Ops',
      sender_email: getVal('taskMailCfgSenderEmail'),
      reply_to_email: getVal('taskMailCfgReplyTo'),
      default_cc_emails: getVal('taskMailCfgDefaultCc'),
      subject_prefix: getVal('taskMailCfgSubjectPrefix') || '[A.Kitchen]',
      app_public_url: getVal('taskMailCfgAppUrl') || 'https://ops.akitchen.site',
      notify_on_assign: getChk('taskMailCfgOnAssign'),
      notify_on_status_change: getChk('taskMailCfgOnStatusChange'),
      notify_on_submit: getChk('taskMailCfgOnSubmit'),
      notify_on_revision: getChk('taskMailCfgOnRevision'),
      notify_on_approved: getChk('taskMailCfgOnApproved'),
      notify_on_remind: getChk('taskMailCfgOnRemind')
    });
    updateMailConfigButtonIndicator(Boolean(res.data?.transport?.configured), Boolean(res.data?.config?.enabled));
    showToast(res.message);
    closeEmailConfigModal();
  } catch (e: any) {
    showToast(e?.message || 'Không lưu được cấu hình Email');
  } finally {
    hideLoading();
  }
}

export async function sendTestEmailAction(): Promise<void> {
  const inp = document.getElementById('taskMailTestRecipient') as HTMLInputElement | null;
  const recipient = (inp?.value || '').trim();
  if (!recipient || !recipient.includes('@')) {
    showToast('Vui lòng nhập địa chỉ email nhận thử nghiệm hợp lệ');
    inp?.focus();
    return;
  }
  try {
    showLoading(`Đang gửi email kiểm tra tới ${recipient}...`);
    const res = await sendTaskTestEmail(recipient);
    showToast(res.message);
  } catch (e: any) {
    showToast(e?.message || 'Không gửi được email kiểm tra');
  } finally {
    hideLoading();
  }
}
