export interface VoucherFileItem {
  name: string;
  size: number;
  type?: string;
  url?: string;
  previewUrl?: string;
  file?: File;
}

export interface VoucherPayload {
  site: string;
  loaiHoaDon: string;
  ngayXuat: string;
  ngayNhan: string;
  nhaCungCap?: string;
  nguoiGiao?: string;
  nguoiNhan?: string;
  ghiChu?: string;
  nguoiNhap?: string;
  files?: Array<{ name: string; url: string; type?: string }>;
}

export interface VoucherSearchResultItem {
  maCT: string;
  site: string;
  loaiHoaDon: string;
  ngayXuat: string;
  ngayNhan: string;
  nhaCungCap?: string;
  nguoiNhap?: string;
  soFile?: number;
}

export interface VoucherDetailData {
  voucher_code: string;
  invoice_type: string;
  site_name: string;
  supplier_name?: string;
  note?: string;
  files?: Array<{ file_name: string; file_link: string }>;
}

export interface CateringReportImage {
  name: string;
  size?: number;
  previewUrl?: string;
}

export interface CateringStaffRow {
  id?: number;
  emp_code: string;
  full_name: string;
  job_title: string;
  work_location?: string;
  emp_type?: string;
  work_days: number;
  ot_hours: number;
  meal_s?: boolean;
  meal_t?: boolean;
  meal_c?: boolean;
  meal_code?: string;
}

export interface CateringReportPayload {
  site: string;
  branchCode: string;
  reportDate: string;
  reporterName: string;
  shiftCode?: string;
  plannedMeals: number;
  actualMeals: number;
  wastedMeals: number;
  hubSampleMeals?: number;
  supportTeamMeals?: number;
  staffActual: number;
  staffStandard: number;
  foodQualityNote?: string;
  feedback?: string;
  extraCost: number;
  images?: Array<{ name: string }>;
  staffAttendance?: Array<{
    emp_code: string;
    full_name: string;
    job_title: string;
    work_days: number;
    ot_hours: number;
    meal_s?: boolean;
    meal_t?: boolean;
    meal_c?: boolean;
    meal_code?: string;
  }>;
  reportData?: Record<string, any>;
}

export interface AuditItem {
  id: number | string;
  site_code?: string;
  item_code: string;
  item_name: string;
  nganh_hang?: string;
  nhom_hang?: string;
  warehouse_code?: string;
  unit?: string;
  price?: number | string;
  closing_t9?: number;
  closing_t10?: number;
  receipt_qty?: number;
  usage_t11?: number | null;
  closing_t11?: number | null;
  actual_closing?: number | null;
  _actualTouched?: boolean;
  saved_note?: string;
  stock_date?: string;
  period_month?: string;
}

export interface AuditSapDateOption {
  stock_date: string;
  total_rows?: number;
  in_stock_rows?: number;
}

export interface AuditMeta {
  site_code?: string;
  source?: string;
  period_month?: string;
  opening_date?: string | null;
  active_date?: string | null;
  prev_month_end_date?: string | null;
  latest_date?: string | null;
  available_dates?: AuditSapDateOption[];
  nganh_hang?: string[];
  nhom_hang?: string[];
  total?: number;
}

export interface MealAcceptanceSignedFile {
  id: string;
  name: string;
  type: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | string;
  size: number;
  dataUrl: string;
  publicUrl?: string;
  uploaded_at?: string;
}

export interface MealAcceptanceRowDetail {
  trays?: string;
  red_boxes?: string;
  inox_pots?: string;
  milk_boxes?: string;
  note?: string;
}

export interface MealAcceptanceRecord {
  id?: string;
  doc_code: string;
  site_code: string;
  site_name: string;
  doc_date: string;
  meal_shift: 'Sáng' | 'Trưa' | 'Chiều' | 'Tối';
  student_meals: number;
  teacher_meals: number;
  sample_meals: number;
  total_meals: number;
  trays_count: string;
  red_boxes_count: string;
  inox_pots_count: string;
  milk_boxes_text: string;
  qty_status: 'SUFFICIENT' | 'SHORTAGE' | 'UNSET';
  start_time: string;
  end_time: string;
  cnsb_rep_name: string;
  cnsb_sign_date: string;
  customer_rep_name: string;
  customer_sign_date: string;
  driver_name: string;
  driver_plate: string;
  driver_receive_time: string;
  driver_sign_date: string;
  rows_detail?: {
    student?: MealAcceptanceRowDetail;
    teacher?: MealAcceptanceRowDetail;
    sample?: MealAcceptanceRowDetail;
  };
  signed_files?: MealAcceptanceSignedFile[];
  signed_files_count?: number;
  status?: 'DRAFT' | 'SIGNED_UPLOADED';
  teams_forwarded_at?: string;
  teams_forwarded_channel?: string;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

