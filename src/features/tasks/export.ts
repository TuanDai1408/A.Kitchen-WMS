import {
  SiteTaskStat,
  TASK_CATEGORY_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  TaskRecord
} from './types';
import { showToast } from '@/features/app-shell/ui-feedback';

declare const XLSX: any;

function formatDue(val?: string): string {
  if (!val) return '';
  return String(val).replace('T', ' ').slice(0, 16);
}

export function exportOpsTasksExcel(tasks: TaskRecord[], siteStats: SiteTaskStat[]): void {
  if (typeof XLSX === 'undefined') {
    showToast('Thư viện Excel đang tải, vui lòng thử lại sau giây lát');
    return;
  }

  const wb = XLSX.utils.book_new();

  const headers1 = [
    'Mã Công Việc',
    'Site',
    'Nhóm Nghiệp Vụ',
    'Tiêu Đề Công Việc',
    'Mức Độ',
    'Trạng Thái',
    'Quá Hạn',
    'Người Thực Hiện',
    'Người Giao',
    'Hạn Hoàn Thành',
    'Định Kỳ',
    'Mã Phiếu Liên Kết',
    'Ghi Chú Kết Quả',
    'Ngày Hoàn Thành'
  ];

  const rows1 = (tasks || []).map(t => [
    t.task_code,
    t.site_code,
    TASK_CATEGORY_META[t.category]?.label || t.category,
    t.title,
    TASK_PRIORITY_META[t.priority]?.label || t.priority,
    TASK_STATUS_META[t.status]?.label || t.status,
    t.is_overdue ? 'Quá hạn' : 'Trong hạn',
    t.assignee_name || t.assignee_email || `Site ${t.site_code}`,
    t.created_by_name || t.created_by_email,
    formatDue(t.due_at),
    t.recurrence || 'NONE',
    t.linked_doc_code || '',
    t.evidence_notes || '',
    formatDue(t.completed_at)
  ]);

  const ws1 = XLSX.utils.aoa_to_sheet([headers1, ...rows1]);
  ws1['!cols'] = [
    { wch: 20 }, { wch: 10 }, { wch: 24 }, { wch: 42 }, { wch: 14 },
    { wch: 16 }, { wch: 12 }, { wch: 24 }, { wch: 24 }, { wch: 18 },
    { wch: 12 }, { wch: 18 }, { wch: 36 }, { wch: 18 }
  ];
  ws1['!autofilter'] = { ref: ws1['!ref'] };
  XLSX.utils.book_append_sheet(wb, ws1, 'DanhSachCongViec');

  const headers2 = [
    'Mã Site',
    'Tổng Việc',
    'Hoàn Thành',
    'Chờ Duyệt',
    'Đang Xử Lý',
    'Quá Hạn',
    'Tỷ Lệ Hoàn Thành (%)'
  ];
  const rows2 = (siteStats || []).map(s => [
    s.site_code,
    s.total,
    s.completed,
    s.pending_review,
    s.active,
    s.overdue,
    s.completion_rate
  ]);
  const ws2 = XLSX.utils.aoa_to_sheet([headers2, ...rows2]);
  ws2['!cols'] = [
    { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 20 }
  ];
  XLSX.utils.book_append_sheet(wb, ws2, 'ThongKeTheoSite');

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `AKitchen_GiaoViec_Site_${today}.xlsx`);
  showToast('Đã xuất file Excel theo dõi công việc');
}
