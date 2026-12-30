import { AuthRoleDefinition, FeatureTitleInfo, AuthSiteOption, UserAccount } from './types';

export const GOOGLE_CLIENT_ID = "241889016372-b7klaa5uff117fck5tl4ajj39ukvfftr.apps.googleusercontent.com";

export function isMasterAccount(emailOrUser?: any): boolean {
  if (!emailOrUser) return false;
  let str = '';
  if (typeof emailOrUser === 'string') {
    str = emailOrUser;
  } else if (typeof emailOrUser === 'object') {
    str = emailOrUser.email || emailOrUser.username || emailOrUser.user || '';
  }
  const clean = String(str).toLowerCase().trim();
  return clean === 'trantuandai2508@gmail.com';
}

export interface TabCategoryGroup {
  groupId: string;
  groupName: string;
  icon: string;
  color: string;
  tabs: { id: string; name: string; desc: string; icon: string }[];
}

export const ALL_TAB_GROUPS: TabCategoryGroup[] = [
  {
    groupId: 'fnb-finance',
    groupName: 'Hiệu Quả & Doanh Thu',
    icon: 'trending-up',
    color: 'rose',
    tabs: [
      { id: 'fnb-chain', name: 'Toàn Chuỗi & Xếp Hạng', desc: 'Báo cáo tổng hợp doanh thu, food cost, biên EBITDA 14 điểm', icon: 'trophy' },
      { id: 'fnb-pl', name: 'Báo Cáo P&L Điểm Bán', desc: 'Báo cáo lãi lỗ, kiểm soát định mức chi phí vận hành', icon: 'pie-chart' },
      { id: 'fnb-pos', name: 'Doanh Thu POS & Bán Lẻ', desc: 'Tra cứu hóa đơn POS, dòng tiền và phân tích giờ cao điểm', icon: 'zap' }
    ]
  },
  {
    groupId: 'fnb-inventory',
    groupName: 'Vận Hành Kho Bếp',
    icon: 'utensils',
    color: 'emerald',
    tabs: [
      { id: 'wh-dashboard', name: 'Tổng Quan Kho Vận', desc: 'Trung tâm điều hành và cân đối kho vận toàn chuỗi', icon: 'layout-dashboard' },
      { id: 'fnb-counts', name: 'Kiểm Kê Hằng Ngày', desc: 'Kiểm đếm thực tế ca sáng/tối và đối soát nguyên vật liệu', icon: 'clipboard-check' },
      { id: 'fnb-receipts', name: 'Nhập kho tại site', desc: 'Kiểm đếm và nhập kho nguyên vật liệu từ đơn PO / NCC', icon: 'package-plus' },
      { id: 'fnb-kitchen-issue', name: 'Xuất Kho Sử Dụng', desc: 'Xuất kho NVL phục vụ bếp theo ca, trừ tồn kho và in phiếu xuất', icon: 'cooking-pot' },
      { id: 'fnb-waste', name: 'Hủy Hàng & Hao Hụt', desc: 'Ghi nhận hàng hỏng, quá hạn, tự động giảm tồn kho thực tế', icon: 'trash-2' }
    ]
  },
  {
    groupId: 'wh-wms',
    groupName: 'Kho Vận & WMS',
    icon: 'boxes',
    color: 'amber',
    tabs: [
      { id: 'wh-stock', name: 'Hạn dùng & Hàng cận date', desc: 'Kiểm soát hạn dùng, lô date và ưu tiên xuất trước (FEFO)', icon: 'layers' },
      { id: 'wh-reorder', name: 'Cảnh báo sắp hết hàng', desc: 'Tính toán tồn an toàn và cảnh báo thiếu hàng tự động (ROP)', icon: 'alert-triangle' },
      { id: 'wh-leadtime', name: 'Tiến độ giao hàng NCC', desc: 'Đánh giá độ trễ giao hàng (Lead Time) của từng nhà cung cấp', icon: 'clock' },
      { id: 'wh-posap', name: 'Tồn Kho', desc: 'Số lượng mặt hàng đã nhập kho, thẻ kho xuất nhập và quản lý lô', icon: 'shopping-cart' }
    ]
  },
  {
    groupId: 'portal-ops',
    groupName: 'Cổng Thông Tin & Đặt Hàng',
    icon: 'file-text',
    color: 'blue',
    tabs: [
      { id: 'portal-voucher', name: 'Tải Lên Chứng Từ', desc: 'Tải lên, import Excel và tra cứu chứng từ, hóa đơn', icon: 'file-text' },
      { id: 'fnb-input-invoices', name: 'Hóa Đơn Đầu Vào', desc: 'Theo dõi hóa đơn & chi tiết hàng hóa mua vào theo site, NCC, loại hàng, số lượng và giá trị', icon: 'receipt' },
      { id: 'portal-docs', name: 'Kho Tài Liệu Site', desc: 'Tra cứu tài liệu, hồ sơ ATTP, biểu mẫu đồng bộ từ OneDrive', icon: 'folder-open' },
      { id: 'portal-search', name: 'Tra Cứu Chứng Từ', desc: 'Mục tra cứu chứng từ trong tab Tải lên chứng từ', icon: 'search' },
      { id: 'portal-order', name: 'Đặt Hàng Vật Tư', desc: 'Tạo đơn đặt nguyên vật liệu & theo dõi lịch sử đơn', icon: 'shopping-bag' },
      { id: 'portal-history', name: 'Lịch Sử Đặt Hàng', desc: 'Mục lịch sử đơn trong tab Đặt hàng vật tư', icon: 'history' },
      { id: 'portal-baocao', name: 'Báo Cáo Suất Ăn Ca', desc: 'Báo cáo suất ăn và chi phí phát sinh', icon: 'bar-chart-2' },
      { id: 'bom-planner', name: 'BOM & Đặt Hàng Bếp', desc: 'Nhập số phần ăn theo BOM, xuất file đặt hàng theo chuyến & KHSX xuất kho ngày', icon: 'chef-hat' },
      { id: 'portal-kiemke', name: 'Kiểm Kê Tồn Kho Kỳ', desc: 'Đối soát và cân chỉnh tồn kho tổng', icon: 'check-square' }
    ]
  },
  {
    groupId: 'sys-admin',
    groupName: 'Hệ Thống & Danh Mục',
    icon: 'settings',
    color: 'purple',
    tabs: [
      { id: 'fnb-sites', name: 'Danh mục Site SACN', desc: 'Quản lý danh mục Site SACN, khu vực địa lý và cấu hình hệ thống', icon: 'map-pin' },
      { id: 'hr-employees', name: 'Quản Lý Nhân Sự', desc: 'Quản lý hồ sơ nhân sự, chức danh, nơi làm việc và trạng thái', icon: 'users' },
      { id: 'ops-tasks', name: 'Giao Việc & Điều Phối Site', desc: 'Giao task xuống site, nhắc việc qua email & popup, duyệt minh chứng', icon: 'send' },
      { id: 'user-matrix', name: 'Phân quyền tài khoản', desc: 'Ma trận phân quyền người dùng và kiểm soát truy cập', icon: 'shield' }
    ]
  }
];

export interface SubTabConfigItem {
  id: string;
  label: string;
  btnId: string;
  switchFn: string;
  switchArg: string;
}

export const TAB_SUB_VIEWS: Record<string, SubTabConfigItem[]> = {
  'fnb-receipts': [
    { id: 'subtab:fnb-receipts:po', label: 'Đơn đặt hàng chờ nhập kho (PO / PR)', btnId: 'fnbReceiptTabBtnPo', switchFn: 'switchFnbReceiptSubView', switchArg: 'po' },
    { id: 'subtab:fnb-receipts:history', label: 'Lịch sử phiếu nhập kho tại site', btnId: 'fnbReceiptTabBtnHistory', switchFn: 'switchFnbReceiptSubView', switchArg: 'history' }
  ],
  'fnb-kitchen-issue': [
    { id: 'subtab:fnb-kitchen-issue:create', label: 'Lập phiếu xuất bếp', btnId: 'btnSubTabKitchenCreate', switchFn: 'switchKitchenIssueSubView', switchArg: 'create' },
    { id: 'subtab:fnb-kitchen-issue:history', label: 'Lịch sử xuất kho sử dụng', btnId: 'btnSubTabKitchenHistory', switchFn: 'switchKitchenIssueSubView', switchArg: 'history' }
  ],
  'fnb-waste': [
    { id: 'subtab:fnb-waste:stock', label: 'Mặt hàng tồn kho (Tồn > 0)', btnId: 'subtab-fnb-waste-stock', switchFn: 'switchFnbWasteSubView', switchArg: 'stock' },
    { id: 'subtab:fnb-waste:history', label: 'Lịch sử biên bản hủy', btnId: 'subtab-fnb-waste-history', switchFn: 'switchFnbWasteSubView', switchArg: 'history' }
  ],
  'wh-stock': [
    { id: 'subtab:wh-stock:fefo', label: 'Xuất kho FEFO & Cận date', btnId: 'btnSubTabWhFefo', switchFn: 'switchWhStockSubView', switchArg: 'fefo' },
    { id: 'subtab:wh-stock:batches', label: 'Quản lý lô hàng', btnId: 'btnSubTabWhBatches', switchFn: 'switchWhStockSubView', switchArg: 'batches' }
  ],
  'wh-posap': [
    { id: 'subtab:wh-posap:balance', label: 'Cân đối tồn kho', btnId: 'whInvTabBtnBalance', switchFn: 'switchWhInvSubView', switchArg: 'balance' },
    { id: 'subtab:wh-posap:receipts', label: 'Đơn hàng PO/PR đã nhập', btnId: 'whInvTabBtnReceipts', switchFn: 'switchWhInvSubView', switchArg: 'receipts' },
    { id: 'subtab:wh-posap:sap', label: 'Tồn kho hệ thống (SAP/MISA)', btnId: 'whInvTabBtnSap', switchFn: 'switchWhInvSubView', switchArg: 'sap' }
  ],
  'portal-voucher': [
    { id: 'subtab:portal-voucher:upload', label: 'Tải lên chứng từ', btnId: 'btnSubTabVoucherUpload', switchFn: 'switchVoucherSubView', switchArg: 'upload' },
    { id: 'subtab:portal-voucher:search', label: 'Tra cứu chứng từ', btnId: 'btnSubTabVoucherSearch', switchFn: 'switchVoucherSubView', switchArg: 'search' }
  ],
  'portal-order': [
    { id: 'subtab:portal-order:create', label: 'Tạo đơn đặt hàng', btnId: 'btnSubTabOrderCreate', switchFn: 'switchOrderSubView', switchArg: 'create' },
    { id: 'subtab:portal-order:history', label: 'Lịch sử đặt hàng', btnId: 'btnSubTabOrderHistory', switchFn: 'switchOrderSubView', switchArg: 'history' }
  ],
  'portal-baocao': [
    { id: 'subtab:portal-baocao:report', label: 'Báo cáo suất ăn ca', btnId: 'btnSubTabBcReport', switchFn: 'switchBcSubView', switchArg: 'report' },
    { id: 'subtab:portal-baocao:history', label: 'Lịch sử báo cáo suất ăn', btnId: 'btnSubTabBcHistory', switchFn: 'switchBcSubView', switchArg: 'history' },
    { id: 'subtab:portal-baocao:acceptance', label: 'Biên bản nghiệm thu suất ăn', btnId: 'btnSubTabBcAcceptance', switchFn: 'switchBcSubView', switchArg: 'acceptance' }
  ],
  'bom-planner': [
    { id: 'subtab:bom-planner:order', label: '1. Đặt hàng theo BOM', btnId: 'btnBomSubOrder', switchFn: 'switchBomPlannerSubTab', switchArg: 'order' },
    { id: 'subtab:bom-planner:daily', label: '2. KHSX & Xuất kho ngày', btnId: 'btnBomSubDaily', switchFn: 'switchBomPlannerSubTab', switchArg: 'daily' },
    { id: 'subtab:bom-planner:menu', label: '3. Menu theo tuần', btnId: 'btnBomSubMenu', switchFn: 'switchBomPlannerSubTab', switchArg: 'menu' },
    { id: 'subtab:bom-planner:history', label: '4. Lịch sử đặt hàng', btnId: 'btnBomSubHistory', switchFn: 'switchBomPlannerSubTab', switchArg: 'history' }
  ],
  'portal-kiemke': [
    { id: 'subtab:portal-kiemke:create', label: 'Lập phiếu kiểm kê', btnId: 'btnSubTabKkCreate', switchFn: 'switchKkSubView', switchArg: 'create' },
    { id: 'subtab:portal-kiemke:history', label: 'Lịch sử các phiếu kiểm kê', btnId: 'btnSubTabKkHistory', switchFn: 'switchKkSubView', switchArg: 'history' }
  ],
  'user-matrix': [
    { id: 'subtab:user-matrix:users', label: 'Phân quyền từng tài khoản', btnId: 'btnSubTabRbacUsers', switchFn: 'switchRbacSubView', switchArg: 'users' },
    { id: 'subtab:user-matrix:roles', label: 'Phân quyền theo Vai trò (Role)', btnId: 'btnSubTabRbacRoles', switchFn: 'switchRbacSubView', switchArg: 'roles' }
  ]
};

export const APP_SYSTEM_ROLES: AuthRoleDefinition[] = [
  { code: 'ADMIN', name: 'Ban Quản Trị (ADMIN)', desc: 'Toàn quyền quản trị 20/20 chức năng hệ thống', color: 'rose', icon: 'shield-alert' },
  { code: 'BEP_TRUONG', name: 'Bếp Trưởng / Quản Lý Điểm', desc: 'Kho bếp, Kiểm kê, Nhập hủy hàng, Suất ăn', color: 'blue', icon: 'chef-hat' },
  { code: 'KHO_TRUONG', name: 'Quản Lý Kho WMS', desc: 'Kho FEFO, Định mức ROP, Tồn kho thực tế, Thẻ kho & Lô hàng', color: 'amber', icon: 'warehouse' },
  { code: 'KE_TOAN', name: 'Kế Toán Kiểm Soát', desc: 'Báo cáo P&L, Doanh thu POS, Chứng từ thu chi', color: 'emerald', icon: 'calculator' },
  { code: 'NHAN_VIEN', name: 'Nhân Viên Vận Hành', desc: 'Nhập kiểm kê hằng ngày & Báo cáo suất ăn', color: 'gray', icon: 'user' }
];

export const FEATURE_TITLES: Record<string, FeatureTitleInfo> = {
  // Nhóm 1: Hiệu Quả & Doanh Thu
  'fnb-chain': { name: 'Toàn Chuỗi & Xếp Hạng', role: 'ADMIN', desc: 'Báo cáo tổng hợp doanh thu, food cost, biên EBITDA 14 điểm' },
  'fnb-pl': { name: 'Báo Cáo P&L Điểm Bán', role: 'KE_TOAN', desc: 'Báo cáo lãi lỗ, kiểm soát định mức chi phí vận hành' },
  'fnb-pos': { name: 'Doanh Thu POS & Bán Lẻ', role: 'KE_TOAN', desc: 'Tra cứu hóa đơn POS, dòng tiền và phân tích giờ cao điểm' },

  // Nhóm 2: Vận Hành Kho Bếp
  'wh-dashboard': { name: 'Tổng Quan Kho Vận', role: 'KHO_TRUONG', desc: 'Trung tâm điều hành và cân đối kho vận toàn chuỗi' },
  'fnb-counts': { name: 'Kiểm Kê Hằng Ngày', role: 'BEP_TRUONG', desc: 'Kiểm đếm thực tế ca sáng/tối và đối soát nguyên vật liệu' },
  'fnb-receipts': { name: 'Nhập kho tại site', role: 'BEP_TRUONG', desc: 'Kiểm đếm và nhập kho nguyên vật liệu từ đơn PO / NCC' },
  'fnb-kitchen-issue': { name: 'Xuất Kho Sử Dụng', role: 'BEP_TRUONG', desc: 'Xuất kho NVL phục vụ bếp theo ca, trừ tồn kho và in phiếu xuất' },
  'fnb-waste': { name: 'Hủy Hàng & Hao Hụt', role: 'BEP_TRUONG', desc: 'Ghi nhận hàng hỏng, quá hạn, tự động giảm tồn kho thực tế' },

  // Nhóm 3: Kho Vận & WMS
  'wh-stock': { name: 'Hạn dùng & Hàng cận date', role: 'KHO_TRUONG', desc: 'Kiểm soát hạn dùng, lô date và ưu tiên xuất trước (FEFO)' },
  'wh-reorder': { name: 'Cảnh báo sắp hết hàng', role: 'KHO_TRUONG', desc: 'Tính toán tồn an toàn và cảnh báo thiếu hàng tự động (ROP)' },
  'wh-leadtime': { name: 'Tiến độ giao hàng NCC', role: 'KHO_TRUONG', desc: 'Đánh giá độ trễ giao hàng (Lead Time) của từng nhà cung cấp' },
  'wh-posap': { name: 'Tồn Kho', role: 'KHO_TRUONG', desc: 'Số lượng các mặt hàng đã nhập kho, thẻ kho xuất nhập và quản lý lô hàng' },

  // Nhóm 4: Cổng Thông Tin & Đặt Hàng
  'portal-voucher': { name: 'Tải Lên Chứng Từ', role: 'KE_TOAN', desc: 'Tải lên, import Excel và tra cứu chứng từ, hóa đơn' },
  'fnb-input-invoices': { name: 'Hóa Đơn Đầu Vào', role: 'KE_TOAN', desc: 'Theo dõi hóa đơn & chi tiết hàng hóa mua vào theo site, NCC, loại hàng, số lượng và giá trị' },
  'portal-docs': { name: 'Kho Tài Liệu Site', role: 'NHAN_VIEN', desc: 'Tra cứu tài liệu, hồ sơ ATTP, biểu mẫu đồng bộ từ OneDrive theo từng điểm bán' },
  'portal-search': { name: 'Tra Cứu Chứng Từ', role: 'KE_TOAN', desc: 'Mục tra cứu chứng từ trong tab Tải lên chứng từ' },
  'portal-order': { name: 'Đặt Hàng Vật Tư', role: 'NHAN_VIEN', desc: 'Tạo đơn đặt nguyên vật liệu & theo dõi lịch sử đơn' },
  'portal-history': { name: 'Lịch Sử Đặt Hàng', role: 'KHO_TRUONG', desc: 'Mục lịch sử đơn trong tab Đặt hàng vật tư' },
  'portal-baocao': { name: 'Báo Cáo Suất Ăn Ca', role: 'NHAN_VIEN', desc: 'Báo cáo suất ăn và chi phí phát sinh' },
  'bom-planner': { name: 'BOM & Đặt Hàng Bếp', role: 'BEP_TRUONG', desc: 'Nhập số phần ăn theo BOM, xuất file đặt hàng theo chuyến & KHSX xuất kho ngày' },
  'portal-kiemke': { name: 'Kiểm Kê Tồn Kho Kỳ', role: 'KHO_TRUONG', desc: 'Đối soát và cân chỉnh tồn kho tổng' },
  'ops-tasks': { name: 'Giao Việc & Điều Phối Site', role: 'BEP_TRUONG', desc: 'Giao task xuống site, thông báo email & popup và theo dõi hoàn thành' },

  // Nhóm 5: Hệ Thống & Danh Mục
  'fnb-sites': { name: 'Danh mục Site SACN', role: 'KHO_TRUONG', desc: 'Quản lý danh mục Site SACN, khu vực địa lý và cấu hình hệ thống' },
  'hr-employees': { name: 'Quản Lý Nhân Sự', role: 'ADMIN', desc: 'Quản lý hồ sơ nhân sự, chức danh, điểm làm việc và tình trạng công tác' },
  'user-matrix': { name: 'Phân quyền tài khoản', role: 'ADMIN', desc: 'Ma trận phân quyền người dùng và kiểm soát truy cập' }
};

export const DEFAULT_SITES_LIST: AuthSiteOption[] = [
  { code: 'ALL', name: 'Tất Cả Điểm Bán (Toàn Chuỗi)', region: 'Toàn Quốc', desc: 'Dành cho Quản trị viên & Kế toán' },
  { code: 'K001', name: 'K001 - MN Bếp Ăn Đại Học Hùng Vương', ten: 'K001 - MN Bếp Ăn Đại Học Hùng Vương', region: 'Miền Nam', desc: 'Trường học • MN Bếp Ăn Đại Học Hùng Vương' },
  { code: 'K002', name: 'K002 - Bệnh viện Đại Học Quốc Tế Hồng Bàng', ten: 'K002 - Bệnh viện Đại Học Quốc Tế Hồng Bàng', region: 'Miền Nam', desc: 'Bệnh viện • Bệnh viện Đại Học Quốc Tế Hồng Bàng' },
  { code: 'K003', name: 'K003 - A.Kitchen - Miền Nam', ten: 'K003 - A.Kitchen - Miền Nam', region: 'Miền Nam', desc: 'Site ảo • A.Kitchen - Miền Nam' },
  { code: 'K004', name: 'K004 - MN A.Kitchen - Thuận An', ten: 'K004 - MN A.Kitchen - Thuận An', region: 'Miền Nam', desc: 'Trường học • MN A.Kitchen - Thuận An' },
  { code: 'K005', name: 'K005 - MN A.Kitchen - Hub Thuận An', ten: 'K005 - MN A.Kitchen - Hub Thuận An', region: 'Miền Nam', desc: 'Trường học • MN A.Kitchen - Hub Thuận An' },
  { code: 'K006', name: 'K006 - MN A.Kitchen - PTNT Quảng Trực', ten: 'K006 - MN A.Kitchen - PTNT Quảng Trực', region: 'Miền Nam', desc: 'Trường học • MN A.Kitchen - PTNT Quảng Trực' },
  { code: 'K101', name: 'K101 - MN A.Kitchen - IaChia', ten: 'K101 - MN A.Kitchen - IaChia', region: 'Miền Nam', desc: 'Trường học • Trường Phổ thông nội trú Tiểu học và Trung học cơ sở Ia Chia, xã Ia Chia, tỉnh Gia Lai' },
  { code: 'K102', name: 'K102 - MN A.Kitchen - IaDom', ten: 'K102 - MN A.Kitchen - IaDom', region: 'Miền Nam', desc: 'Trường học • Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaDom, xã IaDom, tỉnh Gia Lai' },
  { code: 'K103', name: 'K103 - MN A.Kitchen - IaO', ten: 'K103 - MN A.Kitchen - IaO', region: 'Miền Nam', desc: 'Trường học • Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaO, xã IaO, tỉnh Gia Lai' },
  { code: 'K104', name: 'K104 - MN A.Kitchen - IaPnôn', ten: 'K104 - MN A.Kitchen - IaPnôn', region: 'Miền Nam', desc: 'Trường học • Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaPnôn, xã IaPnôn, tỉnh Gia Lai' },
  { code: 'R515', name: 'R515 - MB Bếp ăn canteen G – Group', ten: 'R515 - MB Bếp ăn canteen G – Group', region: 'Miền Bắc', desc: 'Căn tin • MB Bếp ăn canteen G – Group' },
  { code: 'K500', name: 'K500 - MB A Kitchen Hòa Bình', ten: 'K500 - MB A Kitchen Hòa Bình', region: 'Miền Bắc', desc: 'Căn tin • MB A Kitchen Hòa Bình' },
  { code: 'K501', name: 'K501 - Site Julie Sandlau', ten: 'K501 - Site Julie Sandlau', region: 'Miền Bắc', desc: 'SITE • Site Julie Sandlau' },
  { code: 'K502', name: 'K502 - A.Kitchen - Miền Bắc', ten: 'K502 - A.Kitchen - Miền Bắc', region: 'Miền Bắc', desc: 'Site ảo • A.Kitchen - Miền Bắc' },
  { code: 'K503', name: 'K503 - MB A.Kitchen - TTH An Thượng', ten: 'K503 - MB A.Kitchen - TTH An Thượng', region: 'Miền Bắc', desc: 'Trung tâm • MB A.Kitchen - TTH An Thượng' },
  { code: 'K504', name: 'K504 - MB A.Kitchen - Hub An Khánh', ten: 'K504 - MB A.Kitchen - Hub An Khánh', region: 'Miền Bắc', desc: 'Hub • MB A.Kitchen - Hub An Khánh' },
  { code: 'K505', name: 'K505 - MB A.Kitchen - Hub Đa Phúc', ten: 'K505 - MB A.Kitchen - Hub Đa Phúc', region: 'Miền Bắc', desc: 'Hub • MB A.Kitchen - Hub Đa Phúc' },
  { code: 'K800', name: 'K800 - A.Kitchen - Miền Trung', ten: 'K800 - A.Kitchen - Miền Trung', region: 'Miền Trung', desc: 'Site ảo • A.Kitchen - Miền Trung' }
];

export function repairAtobMojibake(str?: string | null): string {
  if (!str || typeof str !== 'string') return str || '';
  let isAllLatin1 = true;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 255) {
      isAllLatin1 = false;
      break;
    }
  }
  if (isAllLatin1) {
    try {
      const bytes = new Uint8Array(str.length);
      for (let i = 0; i < str.length; i++) {
        bytes[i] = str.charCodeAt(i);
      }
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (decoded && decoded !== str) return decoded;
    } catch (e) {}
  }
  return str;
}

export function loadPersistedUser(): UserAccount | null {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('orbit_explicit_logout') === 'true') {
      return null;
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('orbit_user');
      if (raw) {
        const u = JSON.parse(raw);
        if (u && u.email) {
          if (u.fullName) u.fullName = repairAtobMojibake(u.fullName);
          return u;
        }
      }
      const savedListRaw = localStorage.getItem('orbit_saved_accounts');
      if (savedListRaw) {
        const list = JSON.parse(savedListRaw);
        if (Array.isArray(list) && list.length > 0) {
          list.sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0));
          if (list[0] && list[0].email) {
            try { localStorage.setItem('orbit_user', JSON.stringify(list[0])); } catch (e) {}
            return list[0];
          }
        }
      }
    }
  } catch (e) {
    console.error('Error restoring gCurrentUser:', e);
  }
  return null;
}
