import {
  AssignableSite,
  AssignableUser,
  MailTransportStatus,
  SiteTaskStat,
  TaskChecklistItem,
  TaskComment,
  TaskEmailConfig,
  TaskEvidenceFile,
  TaskNotification,
  TaskRecord,
  TaskSummary
} from './types';

function getAuthHeaders(): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const user = w.gCurrentUser || JSON.parse(localStorage.getItem('orbit_user') || 'null');
    if (user?.email) headers['x-user-email'] = user.email;
    if (user?.role || user?.role_code) headers['x-user-role'] = user.role || user.role_code;
  } catch {}
  return headers;
}

export async function fetchTaskAssignees(): Promise<{ users: AssignableUser[]; sites: AssignableSite[] }> {
  const res = await fetch('/api/tasks/assignees', { headers: getAuthHeaders() });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không tải được danh sách nhân sự');
  return json.data || { users: [], sites: [] };
}

export async function fetchTasksList(params: {
  scope?: string;
  site_code?: string;
  status?: string;
  category?: string;
  priority?: string;
  q?: string;
} = {}): Promise<{
  tasks: TaskRecord[];
  summary: TaskSummary;
  siteStats: SiteTaskStat[];
  canManage: boolean;
}> {
  const qs = new URLSearchParams();
  if (params.scope) qs.set('scope', params.scope);
  if (params.site_code && params.site_code !== 'ALL') qs.set('site_code', params.site_code);
  if (params.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params.category && params.category !== 'ALL') qs.set('category', params.category);
  if (params.priority && params.priority !== 'ALL') qs.set('priority', params.priority);
  if (params.q) qs.set('q', params.q);
  qs.set('_t', String(Date.now()));

  const res = await fetch(`/api/tasks?${qs.toString()}`, {
    headers: getAuthHeaders(),
    cache: 'no-store'
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không tải được danh sách công việc');
  return json.data;
}

export async function fetchTaskDetail(taskId: number): Promise<{
  task: TaskRecord;
  comments: TaskComment[];
  notifications: TaskNotification[];
}> {
  const res = await fetch(`/api/tasks/detail?id=${encodeURIComponent(String(taskId))}`, { headers: getAuthHeaders() });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không tải được chi tiết công việc');
  return json.data;
}

export async function createOpsTasks(payload: {
  title: string;
  description: string;
  category: string;
  target_tab: string;
  priority: string;
  due_at: string;
  recurrence: string;
  require_evidence: boolean;
  require_popup_ack: boolean;
  send_email: boolean;
  target_mode: 'SINGLE' | 'SITES' | 'ALL_SITES';
  site_code?: string;
  assignee_email?: string;
  assignee_name?: string;
  target_sites?: string[];
  checklist?: TaskChecklistItem[];
}): Promise<{ message: string; data: { tasks: TaskRecord[]; emailSummary: { total: number; sent: number; skipped: number; failed: number } } }> {
  const res = await fetch('/api/tasks', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload)
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không thể giao công việc');
  return json;
}

export async function updateOpsTask(payload: {
  id: number;
  status?: string;
  linked_doc_code?: string;
  evidence_notes?: string;
  evidence_files?: TaskEvidenceFile[];
  checklist?: TaskChecklistItem[];
  review_note?: string;
  edit_metadata?: boolean;
  title?: string;
  description?: string;
  priority?: string;
  due_at?: string;
  target_tab?: string;
}): Promise<{ message: string }> {
  const res = await fetch('/api/tasks', {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload)
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không thể cập nhật công việc');
  return json;
}

export async function postTaskComment(taskId: number, message: string): Promise<void> {
  const res = await fetch('/api/tasks/comment', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ task_id: taskId, message })
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không gửi được bình luận');
}

export async function sendTaskReminder(taskId: number, note: string = ''): Promise<{ message: string }> {
  const res = await fetch('/api/tasks/remind', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ task_id: taskId, note })
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không gửi được nhắc việc');
  return json;
}

export async function deleteOpsTask(taskId: number): Promise<{ message: string }> {
  const res = await fetch(`/api/tasks?id=${encodeURIComponent(String(taskId))}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không xóa được công việc');
  return json;
}

export async function fetchTaskNotifications(): Promise<{
  unreadCount: number;
  notifications: TaskNotification[];
  popupTasks: TaskRecord[];
}> {
  const res = await fetch(`/api/tasks/notifications?_t=${Date.now()}`, {
    headers: getAuthHeaders(),
    cache: 'no-store'
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không tải được thông báo');
  return json.data || { unreadCount: 0, notifications: [], popupTasks: [] };
}

export async function markTaskNotifications(payload: {
  action: 'read' | 'dismiss_popup' | 'acknowledge_task';
  notification_id?: number;
  task_ids?: number[];
}): Promise<void> {
  const res = await fetch('/api/tasks/notifications/read', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || 'Lỗi cập nhật thông báo');
}

export async function fetchTaskEmailConfig(): Promise<{
  config: TaskEmailConfig;
  transport: MailTransportStatus;
}> {
  const res = await fetch('/api/tasks/email-config', { headers: getAuthHeaders() });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không tải được cấu hình Email');
  return json.data;
}

export async function saveTaskEmailConfig(payload: Partial<TaskEmailConfig>): Promise<{
  message: string;
  data: { config: TaskEmailConfig; transport: MailTransportStatus };
}> {
  const res = await fetch('/api/tasks/email-config', {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload)
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không lưu được cấu hình Email');
  return json;
}

export async function sendTaskTestEmail(recipientEmail: string): Promise<{ message: string }> {
  const res = await fetch('/api/tasks/email-test', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ recipient_email: recipientEmail })
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Không gửi được email kiểm tra');
  return json;
}
