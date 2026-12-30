export type TaskCategory =
  | 'INVENTORY_COUNT'
  | 'WASTE_REPORT'
  | 'HR_SCHEDULE'
  | 'RECEIPT_CHECK'
  | 'FEFO_CHECK'
  | 'ORDER_CHECK'
  | 'CATERING_REPORT'
  | 'HYGIENE_QA'
  | 'OTHER';

export type TaskPriority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';

export type TaskStatus =
  | 'NEW'
  | 'ACKNOWLEDGED'
  | 'IN_PROGRESS'
  | 'PENDING_REVIEW'
  | 'COMPLETED'
  | 'REVISION_REQUESTED'
  | 'CANCELLED';

export type TaskRecurrence = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface TaskChecklistItem {
  text: string;
  done: boolean;
}

export interface TaskEvidenceFile {
  name: string;
  type: string;
  size: number;
  dataUrl: string;
}

export interface TaskRecord {
  id: number;
  task_code: string;
  batch_code?: string;
  title: string;
  description?: string;
  category: TaskCategory;
  target_tab?: string;
  priority: TaskPriority;
  status: TaskStatus;
  site_code: string;
  assignee_email?: string;
  assignee_name?: string;
  created_by_email: string;
  created_by_name?: string;
  due_at?: string;
  recurrence: TaskRecurrence;
  require_evidence: boolean;
  require_popup_ack: boolean;
  checklist?: TaskChecklistItem[];
  linked_doc_code?: string;
  evidence_notes?: string;
  evidence_files?: TaskEvidenceFile[];
  review_note?: string;
  acknowledged_at?: string;
  submitted_at?: string;
  completed_at?: string;
  completed_by_email?: string;
  last_reminded_at?: string;
  created_at?: string;
  updated_at?: string;
  is_overdue?: boolean;
}

export interface TaskComment {
  id: number;
  task_id: number;
  author_email: string;
  author_name?: string;
  author_role?: string;
  comment_type: 'COMMENT' | 'STATUS_CHANGE' | 'REMINDER' | 'REVISION';
  message: string;
  created_at: string;
}

export interface TaskNotification {
  id: number;
  task_id: number;
  recipient_email: string;
  notif_type: string;
  title: string;
  message?: string;
  is_read: number;
  popup_dismissed: number;
  email_status: string;
  email_error?: string;
  created_at: string;
  read_at?: string;
  task_code?: string;
  task_title?: string;
  site_code?: string;
  priority?: TaskPriority;
  task_status?: TaskStatus;
  due_at?: string;
  target_tab?: string;
  category?: TaskCategory;
}

export interface TaskSummary {
  total: number;
  newCount: number;
  inProgressCount: number;
  pendingReviewCount: number;
  completedCount: number;
  overdueCount: number;
  onTimeRate: number;
}

export interface SiteTaskStat {
  site_code: string;
  total: number;
  completed: number;
  pending_review: number;
  active: number;
  overdue: number;
  completion_rate: number;
}

export interface AssignableUser {
  email: string;
  full_name: string;
  role_code: string;
  assigned_site: string;
}

export interface AssignableSite {
  code: string;
  name: string;
  region?: string;
}

export interface TaskEmailConfig {
  enabled: boolean;
  sender_name: string;
  sender_email: string;
  reply_to_email: string;
  default_cc_emails: string;
  subject_prefix: string;
  app_public_url: string;
  notify_on_assign: boolean;
  notify_on_status_change: boolean;
  notify_on_submit: boolean;
  notify_on_revision: boolean;
  notify_on_approved: boolean;
  notify_on_remind: boolean;
  updated_by?: string;
  updated_at?: string;
}

export interface MailTransportStatus {
  configured: boolean;
  provider: 'SMTP' | 'RESEND' | 'BREVO' | 'NONE';
  label: string;
  defaultFromEmail: string;
}

export type KanbanStageKey = 'TODO' | 'IN_PROGRESS' | 'PENDING_REVIEW' | 'COMPLETED';

export interface KanbanStageColumn {
  key: KanbanStageKey;
  title: string;
  subtitle: string;
  dropStatus: TaskStatus;
  statuses: TaskStatus[];
  managerOnly?: boolean;
  headerAccentClass: string;
}

export const KANBAN_STAGES: KanbanStageColumn[] = [
  {
    key: 'TODO',
    title: 'Cần làm',
    subtitle: 'Mới giao hoặc cần chỉnh sửa',
    dropStatus: 'ACKNOWLEDGED',
    statuses: ['NEW', 'ACKNOWLEDGED', 'REVISION_REQUESTED'],
    headerAccentClass: 'text-sky-700 dark:text-sky-300'
  },
  {
    key: 'IN_PROGRESS',
    title: 'Đang thực hiện',
    subtitle: 'Site đang xử lý',
    dropStatus: 'IN_PROGRESS',
    statuses: ['IN_PROGRESS'],
    headerAccentClass: 'text-amber-700 dark:text-amber-300'
  },
  {
    key: 'PENDING_REVIEW',
    title: 'Chờ duyệt',
    subtitle: 'Đã nộp kết quả',
    dropStatus: 'PENDING_REVIEW',
    statuses: ['PENDING_REVIEW'],
    headerAccentClass: 'text-purple-700 dark:text-purple-300'
  },
  {
    key: 'COMPLETED',
    title: 'Hoàn thành',
    subtitle: 'Quản lý đã nghiệm thu',
    dropStatus: 'COMPLETED',
    statuses: ['COMPLETED'],
    managerOnly: true,
    headerAccentClass: 'text-emerald-700 dark:text-emerald-300'
  }
];

export interface TaskTemplate {
  key: TaskCategory;
  label: string;
  shortLabel: string;
  defaultTitle: string;
  defaultDesc: string;
  targetTab: string;
  targetTabLabel: string;
  defaultPriority: TaskPriority;
  defaultRecurrence: TaskRecurrence;
  requireEvidence: boolean;
  icon: string;
  checklist: string[];
}

export const TASK_TEMPLATES: TaskTemplate[] = [
  {
    key: 'INVENTORY_COUNT',
    label: 'Xuất & Chốt Tồn Kho',
    shortLabel: 'Tồn kho',
    defaultTitle: 'Kiểm kê & Xuất báo cáo tồn kho cuối ngày/kỳ',
    defaultDesc: 'Kiểm đếm thực tế tại kho điểm bán, đối chiếu số liệu tồn kho hệ thống (SAP / MISA) và xuất file báo cáo tồn kho.',
    targetTab: 'portal-kiemke',
    targetTabLabel: 'Kiểm Kê Tồn Kho Kỳ',
    defaultPriority: 'HIGH',
    defaultRecurrence: 'MONTHLY',
    requireEvidence: true,
    icon: 'clipboard-check',
    checklist: [
      'Xuất dữ liệu tồn kho hệ thống (SAP / MISA) mới nhất (tab Tồn Kho)',
      'Kiểm đếm thực tế các nhóm hàng chính tại site',
      'Lưu phiếu kiểm kê và ghi rõ nguyên nhân nếu có chênh lệch'
    ]
  },
  {
    key: 'WASTE_REPORT',
    label: 'Báo Cáo Hàng Hủy & Hao Hụt',
    shortLabel: 'Hàng hủy',
    defaultTitle: 'Lập biên bản & báo cáo hàng hủy trong ngày',
    defaultDesc: 'Ghi nhận toàn bộ hàng hư hỏng, quá hạn hoặc hao hụt chế biến, chụp ảnh minh chứng và lưu phiếu hủy.',
    targetTab: 'fnb-waste',
    targetTabLabel: 'Hủy Hàng & Hao Hụt',
    defaultPriority: 'HIGH',
    defaultRecurrence: 'DAILY',
    requireEvidence: true,
    icon: 'trash-2',
    checklist: [
      'Phân loại hàng hủy và cân đo chính xác số lượng',
      'Chụp ảnh thực tế hàng hủy làm minh chứng',
      'Tạo phiếu trên tab Hủy Hàng & Hao Hụt và nhập mã phiếu vào báo cáo'
    ]
  },
  {
    key: 'HR_SCHEDULE',
    label: 'Báo Cáo Lịch Làm Việc Nhân Sự',
    shortLabel: 'Lịch nhân sự',
    defaultTitle: 'Nộp bảng phân ca & lịch làm việc nhân sự tuần/tháng',
    defaultDesc: 'Tổng hợp lịch làm việc, phân ca sáng/chiều và tình trạng chấm công nhân sự tại điểm bán.',
    targetTab: 'hr-employees',
    targetTabLabel: 'Quản Lý Nhân Sự',
    defaultPriority: 'NORMAL',
    defaultRecurrence: 'WEEKLY',
    requireEvidence: true,
    icon: 'calendar-days',
    checklist: [
      'Rà soát định biên nhân sự đang làm việc tại site',
      'Cập nhật bảng phân ca tuần / tháng mới',
      'Đính kèm file Excel / ảnh lịch phân ca vào công việc'
    ]
  },
  {
    key: 'RECEIPT_CHECK',
    label: 'Đối Soát Nhập Kho & Hóa Đơn',
    shortLabel: 'Nhập kho',
    defaultTitle: 'Kiểm tra nhập kho tại site & đối chiếu hóa đơn NCC',
    defaultDesc: 'Xác nhận đủ phiếu nhập hàng, đối chiếu hóa đơn giao nhận thực tế và tải chứng từ lên hệ thống.',
    targetTab: 'fnb-receipts',
    targetTabLabel: 'Nhập kho tại site',
    defaultPriority: 'NORMAL',
    defaultRecurrence: 'DAILY',
    requireEvidence: true,
    icon: 'package-plus',
    checklist: [
      'Kiểm tra số lượng & chất lượng hàng nhận từ NCC',
      'Nhập phiếu đầy đủ trên tab Nhập kho tại site',
      'Đính kèm ảnh biên bản giao nhận / hóa đơn'
    ]
  },
  {
    key: 'FEFO_CHECK',
    label: 'Kiểm Tra Cận Date FEFO & ROP',
    shortLabel: 'FEFO / ROP',
    defaultTitle: 'Rà soát hàng cận date (FEFO) & tồn dưới ngưỡng an toàn',
    defaultDesc: 'Kiểm tra các mặt hàng sắp hết hạn sử dụng tại kho để ưu tiên xuất dùng trước hoặc điều chuyển.',
    targetTab: 'wh-stock',
    targetTabLabel: 'Hạn Dùng & Xuất FEFO',
    defaultPriority: 'HIGH',
    defaultRecurrence: 'WEEKLY',
    requireEvidence: false,
    icon: 'calendar-clock',
    checklist: [
      'Rà soát danh sách lô hàng còn dưới 15 ngày hạn dùng',
      'Ưu tiên sắp xếp xuất theo nguyên tắc FEFO',
      'Báo cáo đề xuất xử lý nếu có nguy cơ tồn quá hạn'
    ]
  },
  {
    key: 'ORDER_CHECK',
    label: 'Đặt Hàng NVL / Vật Tư Định Kỳ',
    shortLabel: 'Đặt hàng',
    defaultTitle: 'Lập đơn đặt hàng NVL & CCDC theo định mức kỳ mới',
    defaultDesc: 'Kiểm tra tồn kho hiện tại và gửi đơn đặt hàng vật tư về kho tổng đúng khung giờ quy định.',
    targetTab: 'portal-order',
    targetTabLabel: 'Đặt Hàng Vật Tư',
    defaultPriority: 'NORMAL',
    defaultRecurrence: 'WEEKLY',
    requireEvidence: false,
    icon: 'shopping-cart',
    checklist: [
      'Kiểm tra hạn mức ngân sách còn lại của site',
      'Tạo đơn đặt hàng trên tab Đặt Hàng Vật Tư',
      'Ghi lại mã đơn hàng sau khi gửi'
    ]
  },
  {
    key: 'CATERING_REPORT',
    label: 'Báo Cáo Suất Ăn & Vận Hành Ca',
    shortLabel: 'Suất ăn ca',
    defaultTitle: 'Chốt báo cáo suất ăn phục vụ trong ngày',
    defaultDesc: 'Cập nhật đầy đủ số suất ăn ca sáng/trưa/chiều/tối và các chi phí phát sinh (nếu có).',
    targetTab: 'portal-baocao',
    targetTabLabel: 'Báo Cáo Suất Ăn Ca',
    defaultPriority: 'NORMAL',
    defaultRecurrence: 'DAILY',
    requireEvidence: false,
    icon: 'utensils',
    checklist: [
      'Đối chiếu số suất ăn thực tế với khách hàng/bộ phận',
      'Nhập báo cáo trên tab Báo Cáo Suất Ăn Ca'
    ]
  },
  {
    key: 'HYGIENE_QA',
    label: 'Kiểm Tra ATTP & Vệ Sinh Bếp',
    shortLabel: 'ATTP & Bếp',
    defaultTitle: 'Kiểm tra vệ sinh an toàn thực phẩm & thiết bị cuối ca',
    defaultDesc: 'Kiểm tra lưu mẫu thực phẩm 24h, nhiệt độ tủ bảo quản và vệ sinh khu vực sơ chế - bếp nấu.',
    targetTab: '',
    targetTabLabel: '',
    defaultPriority: 'HIGH',
    defaultRecurrence: 'DAILY',
    requireEvidence: true,
    icon: 'shield-check',
    checklist: [
      'Kiểm tra tủ lưu mẫu thức ăn đủ tem nhãn & thời gian',
      'Kiểm tra nhiệt độ tủ mát (0-4°C) và tủ đông (≤ -18°C)',
      'Chụp ảnh khu vực bếp sau vệ sinh cuối ca'
    ]
  },
  {
    key: 'OTHER',
    label: 'Công Việc Khác (Tùy chỉnh)',
    shortLabel: 'Việc khác',
    defaultTitle: '',
    defaultDesc: '',
    targetTab: '',
    targetTabLabel: '',
    defaultPriority: 'NORMAL',
    defaultRecurrence: 'NONE',
    requireEvidence: false,
    icon: 'briefcase',
    checklist: []
  }
];

export const TASK_CATEGORY_META: Record<string, { label: string; icon: string; tab: string }> =
  Object.fromEntries(TASK_TEMPLATES.map(t => [t.key, { label: t.label, icon: t.icon, tab: t.targetTab }]));

export const TASK_STATUS_META: Record<TaskStatus, { label: string; badgeClass: string; dotClass: string }> = {
  NEW: {
    label: 'Mới giao',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60',
    dotClass: 'bg-sky-500'
  },
  ACKNOWLEDGED: {
    label: 'Đã tiếp nhận',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60',
    dotClass: 'bg-indigo-500'
  },
  IN_PROGRESS: {
    label: 'Đang thực hiện',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
    dotClass: 'bg-amber-500'
  },
  PENDING_REVIEW: {
    label: 'Chờ duyệt',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200/80 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800/60',
    dotClass: 'bg-purple-500'
  },
  COMPLETED: {
    label: 'Hoàn thành',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
    dotClass: 'bg-emerald-500'
  },
  REVISION_REQUESTED: {
    label: 'Cần làm lại',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
    dotClass: 'bg-rose-500'
  },
  CANCELLED: {
    label: 'Đã hủy',
    badgeClass: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700',
    dotClass: 'bg-gray-400'
  }
};

export const TASK_PRIORITY_META: Record<TaskPriority, { label: string; textClass: string }> = {
  URGENT: { label: 'Khẩn cấp', textClass: 'text-rose-600 dark:text-rose-400 font-bold' },
  HIGH: { label: 'Ưu tiên cao', textClass: 'text-amber-600 dark:text-amber-400 font-semibold' },
  NORMAL: { label: 'Bình thường', textClass: 'text-gray-500 dark:text-gray-400 font-medium' },
  LOW: { label: 'Thấp', textClass: 'text-gray-400 dark:text-gray-500 font-normal' }
};

export const TARGET_TAB_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Không liên kết tab (Thực hiện trực tiếp tại đây)' },
  { value: 'bom-planner', label: 'BOM & Đặt Hàng Bếp' },
  { value: 'fnb-input-invoices', label: 'Hóa Đơn Đầu Vào' },
  { value: 'portal-kiemke', label: 'Kiểm Kê Tồn Kho Kỳ' },
  { value: 'wh-posap', label: 'Tồn Kho Hệ Thống (SAP/MISA) & Quản Lý Lô' },
  { value: 'fnb-counts', label: 'Kiểm Kê Hằng Ngày' },
  { value: 'fnb-waste', label: 'Hủy Hàng & Hao Hụt' },
  { value: 'fnb-receipts', label: 'Nhập Kho Tại Site' },
  { value: 'fnb-kitchen-issue', label: 'Xuất Kho Sử Dụng' },
  { value: 'wh-stock', label: 'Hạn Dùng & Xuất FEFO' },
  { value: 'wh-reorder', label: 'Cảnh Báo Tồn ROP' },
  { value: 'portal-order', label: 'Đặt Hàng Vật Tư' },
  { value: 'portal-baocao', label: 'Báo Cáo Suất Ăn Ca' },
  { value: 'portal-voucher', label: 'Tải Lên Chứng Từ' },
  { value: 'hr-employees', label: 'Quản Lý Nhân Sự' }
];
