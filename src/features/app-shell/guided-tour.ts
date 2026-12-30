/**
 * Interactive Field-Level Guided Tour (Anchored Coachmark Popover)
 * Highlights each visible input/control on the active screen and displays
 * step-by-step instructions directly beneath (or above) that element.
 */

import { escapeHtml } from '@/ts/utils/formatters';

declare const lucide: any;

export interface TourStep {
  selector: string;
  fallbackSelector?: string;
  title: string;
  description: string;
  tip?: string;
  sectionLabel?: string;
}

interface ResolvedTourStep extends TourStep {
  element: HTMLElement;
}

const FIRST_LOGIN_STORAGE_PREFIX = 'akitchen_first_tour_seen_v1_';

let _tourSteps: ResolvedTourStep[] = [];
let _tourIndex: number = 0;
let _tourActive: boolean = false;
let _tourMode: 'first-login' | 'screen' = 'screen';
let _tourScreenTitle: string = '';
let _highlightedEl: HTMLElement | null = null;
let _listenersAttached: boolean = false;

const FIRST_LOGIN_SHELL_STEPS: TourStep[] = [
  {
    selector: '#headerSiteSelectorBox',
    fallbackSelector: '#taskbarSiteName',
    sectionLabel: 'Làm quen giao diện',
    title: 'Điểm bán / Bếp bạn đang phụ trách',
    description: 'Toàn bộ dữ liệu, phiếu nhập/xuất và chứng từ đều gắn theo Site hiển thị ở đây. Nếu cần đổi Site, bấm trực tiếp vào ô này.',
    tip: 'Nhân viên 1 site có thể bấm vào đây để gửi yêu cầu đổi Site chờ Quản trị viên duyệt.'
  },
  {
    selector: '#globalDateRangePicker',
    fallbackSelector: '#mobileHeaderDateBtn',
    sectionLabel: 'Làm quen giao diện',
    title: 'Bộ lọc khoảng ngày chung',
    description: 'Mặc định hệ thống lọc 2 tháng gần nhất để tải nhanh. Bấm vào đây để mở rộng Từ ngày – Đến ngày khi cần tìm phiếu cũ.'
  },
  {
    selector: '#headerTaskBellBtn',
    sectionLabel: 'Làm quen giao diện',
    title: 'Chuông thông báo công việc',
    description: 'Khi có việc mới được giao hoặc phản hồi duyệt từ Quản lý, chấm đỏ sẽ báo ngay tại đây. Bấm vào để tiếp nhận việc.'
  },
  {
    selector: '#headerHelpGuideBtn',
    sectionLabel: 'Làm quen giao diện',
    title: 'Nút ? Hướng dẫn bất kỳ lúc nào',
    description: 'Bất cứ khi nào quên thao tác trên màn hình nào, bấm nút này để mở sổ tay hướng dẫn hoặc bật lại hướng dẫn từng bước.'
  },
  {
    selector: '#sidebar',
    fallbackSelector: '#mobileBottomNav',
    sectionLabel: 'Làm quen giao diện',
    title: 'Thanh điều hướng chức năng',
    description: 'Chuyển nhanh giữa các nhóm nghiệp vụ (Kho bếp, Đặt hàng, Tải lên chứng từ, Báo cáo suất ăn...) theo đúng quyền của bạn.'
  }
];

const CURATED_SCREEN_TOURS: Record<string, TourStep[]> = {
  'portal-voucher:upload': [
    {
      selector: '#ctVoucherTypeFilter',
      sectionLabel: 'Tải lên chứng từ',
      title: '1. Chọn nghiệp vụ chứng từ',
      description: 'Chọn đúng nhóm nghiệp vụ (Nhập mua NCC, Nhập BTT, Xuất trả hoặc Điều chuyển) để lọc danh sách loại chứng từ phù hợp.'
    },
    {
      selector: '#ctLoai',
      sectionLabel: 'Tải lên chứng từ',
      title: '2. Loại hóa đơn / Chứng từ (Bắt buộc)',
      description: 'Chọn đúng loại chứng từ như Hóa đơn GTGT, Biên bản giao nhận hoặc Phiếu xuất kho.'
    },
    {
      selector: '#ctNCC',
      sectionLabel: 'Tải lên chứng từ',
      title: '3. Nhà cung cấp / Đối tác',
      description: 'Nhập tên nhà cung cấp hoặc đối tác xuất hóa đơn để dễ dàng tìm kiếm và đối soát về sau.'
    },
    {
      selector: '#ctNgayXuat',
      sectionLabel: 'Tải lên chứng từ',
      title: '4. Ngày xuất hóa đơn (Bắt buộc)',
      description: 'Chọn ngày ghi trên hóa đơn / chứng từ gốc.'
    },
    {
      selector: '#ctNgayNhan',
      sectionLabel: 'Tải lên chứng từ',
      title: '5. Ngày nhận hàng thực tế (Bắt buộc)',
      description: 'Chọn ngày điểm bán thực tế nhận hàng và ký xác nhận chứng từ.'
    },
    {
      selector: '#ctFile',
      sectionLabel: 'Tải lên chứng từ',
      title: '6. Đính kèm ảnh chụp hoặc file PDF',
      description: 'Bấm vào khung này để chọn 1 hoặc nhiều ảnh chứng từ, PDF, Excel, Word (tối đa 20MB/tệp). Sau khi chọn có thể bấm "Xem" để kiểm tra ngay.'
    },
    {
      selector: '#ctForwardTeamsToggle',
      sectionLabel: 'Tải lên chứng từ',
      title: '7. Chuyển tiếp thẳng lên Group Microsoft Teams',
      description: 'Giữ tích chọn này để hệ thống tự gửi thông tin chứng từ kèm link tệp lên đúng kênh Teams của site — không phải gửi thủ công 2 lần.'
    },
    {
      selector: '#btnLuuCT',
      sectionLabel: 'Tải lên chứng từ',
      title: '8. Lưu & chuyển tiếp chứng từ',
      description: 'Kiểm tra lại thông tin rồi bấm nút này để lưu chứng từ lên hệ thống và chuyển tiếp lên Teams trong một bước.'
    },
    {
      selector: '#btnSubTabVoucherSearch',
      sectionLabel: 'Tải lên chứng từ',
      title: '9. Chuyển nhanh sang Tra cứu chứng từ',
      description: 'Bấm mục con này để tìm lại chứng từ đã tải lên, xem ảnh trực tiếp hoặc xuất file Excel.'
    }
  ],
  'portal-voucher:search': [
    {
      selector: '#scAuditFilter',
      sectionLabel: 'Tra cứu chứng từ',
      title: '1. Lọc theo trạng thái đối soát',
      description: 'Lọc nhanh chứng từ đã đính kèm ảnh, chưa có ảnh hóa đơn hoặc đã kiểm tra khớp số.'
    },
    {
      selector: '#scLoai',
      sectionLabel: 'Tra cứu chứng từ',
      title: '2. Lọc theo loại hóa đơn',
      description: 'Chọn loại hóa đơn cụ thể cần rà soát trong khoảng ngày và site đang chọn ở thanh trên cùng.'
    },
    {
      selector: '#scBody',
      fallbackSelector: '#scMobileCards',
      sectionLabel: 'Tra cứu chứng từ',
      title: '3. Xem chi tiết & tệp đính kèm',
      description: 'Bấm trực tiếp vào biểu tượng tệp để mở xem ảnh/PDF ngay trên màn hình, hoặc bấm Sửa / Xóa nếu tài khoản có quyền.'
    }
  ],
  'portal-order:create': [
    {
      selector: '#orderSupplyChannel',
      sectionLabel: 'Đặt hàng vật tư',
      title: '1. Chọn nguồn cung ứng',
      description: 'Lọc mặt hàng theo Bếp Trung Tâm Siba, NCC giao trực tiếp điểm hoặc đặt hàng khẩn cấp.'
    },
    {
      selector: '#orderMonth',
      sectionLabel: 'Đặt hàng vật tư',
      title: '2. Chọn tháng áp dụng định mức',
      description: 'Hệ thống sẽ tự tính ngân sách tháng, lũy kế đã đặt và hạn mức còn lại theo tháng này.'
    },
    {
      selector: '#orderSearch',
      sectionLabel: 'Đặt hàng vật tư',
      title: '3. Tìm nhanh mã hoặc tên vật tư',
      description: 'Gõ vài ký tự tên nguyên liệu hoặc mã hàng để lọc nhanh danh sách bên dưới.'
    },
    {
      selector: '#orderItemsScroll',
      fallbackSelector: '#orderMobileCards',
      sectionLabel: 'Đặt hàng vật tư',
      title: '4. Nhập số lượng đặt (SL đặt)',
      description: 'Điền số lượng cần đặt vào từng dòng mặt hàng. Nhấn phím Enter để nhảy nhanh xuống dòng tiếp theo.'
    },
    {
      selector: '#orderCartSummaryCard',
      sectionLabel: 'Đặt hàng vật tư',
      title: '5. Kiểm tra tổng đơn & Gửi đơn hàng',
      description: 'Kiểm tra số món, tổng số lượng và tổng giá trị ước tính, sau đó bấm "Xác Nhận Gửi Đơn Hàng".'
    },
    {
      selector: '#btnSubTabOrderHistory',
      sectionLabel: 'Đặt hàng vật tư',
      title: '6. Theo dõi Lịch sử đặt hàng',
      description: 'Bấm mục con này để xem tiến độ duyệt đơn, hành trình giao nhận hoặc cập nhật đơn hàng đã gửi.'
    }
  ],
  'portal-order:history': [
    {
      selector: '#hsOrderStatusFilter',
      sectionLabel: 'Lịch sử đặt hàng',
      title: '1. Lọc theo trạng thái đơn hàng',
      description: 'Chọn nhanh đơn Chờ duyệt định mức, Đã phê duyệt, Đã nhận hàng tại kho hoặc Đã hủy.'
    },
    {
      selector: '#hsMonth',
      sectionLabel: 'Lịch sử đặt hàng',
      title: '2. Lọc theo tháng đặt hàng',
      description: 'Chọn tháng cần tra cứu hoặc bấm "Tất cả tháng" để hiển thị toàn bộ đơn trong phạm vi lọc.'
    },
    {
      selector: '#hsBody',
      fallbackSelector: '#hsMobileCards',
      sectionLabel: 'Lịch sử đặt hàng',
      title: '3. Theo dõi hành trình & thao tác đơn',
      description: 'Xem chi tiết từng đơn hàng, cập nhật trạng thái hành trình giao nhận hoặc xuất Excel.'
    }
  ],
  'portal-baocao:report': [
    {
      selector: '#bcShiftSelect',
      sectionLabel: 'Báo cáo suất ăn ca',
      title: '1. Chọn Ca báo cáo',
      description: 'Chọn đúng ca làm việc (Ca Sáng, Ca Chiều, Ca Tối hoặc Hành Chính) trước khi nhập số liệu.'
    },
    {
      selector: '#bcNgay',
      sectionLabel: 'Báo cáo suất ăn ca',
      title: '2. Ngày báo cáo',
      description: 'Kiểm tra và chọn đúng ngày phát sinh suất ăn của ca báo cáo.'
    },
    {
      selector: '#bcNguoiBaoCao',
      sectionLabel: 'Báo cáo suất ăn ca',
      title: '3. Người báo cáo',
      description: 'Chọn tên người chịu trách nhiệm lập báo cáo ca (hoặc chọn nhập tên mới nếu chưa có trong danh sách).'
    },
    {
      selector: '#bcSang',
      sectionLabel: 'Báo cáo suất ăn ca',
      title: '4. Nhập số suất ăn từng bữa',
      description: 'Điền lần lượt số suất Sáng, Trưa, Chiều, Nhân viên, Lưu mẫu, Giáo viên... Hệ thống tự động cộng Tổng suất.'
    },
    {
      selector: '#bcGioGiao',
      sectionLabel: 'Báo cáo suất ăn ca',
      title: '5. Giờ giao suất ăn & ghi nhận vận hành',
      description: 'Chọn tình trạng giao suất đúng giờ hay trễ, kèm ghi chú nguyên vật liệu và sự cố thiết bị nếu có.'
    },
    {
      selector: '#bcStaffSearch',
      sectionLabel: 'Báo cáo suất ăn ca',
      title: '6. Chấm công nhân sự theo ca',
      description: 'Rà soát danh sách nhân sự tại site và cập nhật công làm việc trong ca trước khi bấm gửi báo cáo.'
    },
    {
      selector: '#btnSubTabBcAcceptance',
      sectionLabel: 'Báo cáo suất ăn ca',
      title: '7. Lập Biên bản nghiệm thu bản cứng',
      description: 'Chuyển sang mục con này để nhập số suất nghiệm thu, in/tải bản cứng đi ký tên đóng dấu rồi tải lại lên hệ thống.'
    }
  ],
  'portal-baocao:acceptance': [
    {
      selector: '#maSiteName',
      sectionLabel: 'Biên bản nghiệm thu suất ăn',
      title: '1. Tên Site / Địa điểm vận hành',
      description: 'Kiểm tra tên Site hoặc điểm bếp tự điền sẵn (có thể chỉnh lại cho khớp biên bản thực tế).'
    },
    {
      selector: '#maDocCode',
      sectionLabel: 'Biên bản nghiệm thu suất ăn',
      title: '2. Mã biên bản / Điểm nhận',
      description: 'Nhập tên trường/điểm nhận hoặc số thứ tự biên bản (ví dụ: Lê Quý Đôn).'
    },
    {
      selector: '#maDocDate',
      sectionLabel: 'Biên bản nghiệm thu suất ăn',
      title: '3. Ngày lập & Ca nghiệm thu',
      description: 'Chọn ngày lập biên bản và tích đúng ca/bữa ăn nghiệm thu bên cạnh.'
    },
    {
      selector: '#maStudentMeals',
      sectionLabel: 'Biên bản nghiệm thu suất ăn',
      title: '4. Nhập số lượng suất ăn & dụng cụ giao',
      description: 'Nhập số suất Học sinh, Giáo viên, Lưu mẫu cùng số sóng, thùng cơm, thùng canh, thùng sữa. Tổng cộng tự tính tự động.'
    },
    {
      selector: '#maCnsbRepName',
      sectionLabel: 'Biên bản nghiệm thu suất ăn',
      title: '5. Đại diện CNSB & Lưu / In bản cứng',
      description: 'Điền tên người lập biên bản, sau đó bấm Lưu, In hoặc Tải bản cứng mang đi ký tên đóng dấu rồi upload bản đã ký ở danh sách bên dưới.'
    }
  ],
  'fnb-kitchen-issue': [
    {
      selector: '#kitchenIssueMealShift',
      sectionLabel: 'Xuất kho sử dụng',
      title: '1. Chọn mục đích & ca xuất bếp',
      description: 'Chọn ca nấu hoặc mục đích xuất (nấu ăn theo ca, điều chuyển...) để phân loại chi phí chính xác.'
    },
    {
      selector: '#kitchenIssueIssuer',
      sectionLabel: 'Xuất kho sử dụng',
      title: '2. Người xuất & Người nhận bếp',
      description: 'Điền tên thủ kho / bếp trưởng xuất hàng và ca trưởng nhận hàng.'
    },
    {
      selector: '#kitchenIssueSearch',
      sectionLabel: 'Xuất kho sử dụng',
      title: '3. Tìm nhanh nguyên vật liệu tồn kho',
      description: 'Gõ mã SKU hoặc tên nguyên liệu để tìm nhanh trong danh sách tồn kho hiện có tại site.'
    },
    {
      selector: '#kitchenIssueItemsScroll',
      fallbackSelector: '#kitchenIssueItemsMobile',
      sectionLabel: 'Xuất kho sử dụng',
      title: '4. Nhập số lượng xuất dùng',
      description: 'Nhập số lượng xuất cho từng nguyên liệu. Hệ thống tự kiểm tra không vượt quá tồn hiện tại.'
    },
    {
      selector: '#btnSubmitKitchenIssue',
      sectionLabel: 'Xuất kho sử dụng',
      title: '5. Xác nhận tạo phiếu xuất kho',
      description: 'Rà soát danh sách món đã chọn và bấm nút này để trừ tồn kho thực tế và lưu phiếu.'
    }
  ],
  'fnb-waste': [
    {
      selector: '#fnbWasteReasonFilter',
      sectionLabel: 'Hủy hàng & hao hụt',
      title: '1. Lọc hoặc chọn lý do hủy mặc định',
      description: 'Chọn lý do hủy phù hợp (hết hạn sử dụng, hư hỏng, đổ vỡ...) để ghi nhận minh bạch.'
    },
    {
      selector: '#fnbWasteSearchInput',
      sectionLabel: 'Hủy hàng & hao hụt',
      title: '2. Tìm mặt hàng cần hủy',
      description: 'Tìm nhanh theo mã hoặc tên mặt hàng đang có tồn kho > 0 tại điểm bán.'
    },
    {
      selector: '#fnbWasteStockScroll',
      fallbackSelector: '#fnbWasteStockMobileCards',
      sectionLabel: 'Hủy hàng & hao hụt',
      title: '3. Nhập số lượng hủy & ghi chú',
      description: 'Điền số lượng thực hủy vào từng mặt hàng hỏng/quá hạn.'
    },
    {
      selector: '#btnSubmitDirectWaste',
      fallbackSelector: '#btnSubmitDirectWasteBottom',
      sectionLabel: 'Hủy hàng & hao hụt',
      title: '4. Xác nhận tạo biên bản hủy',
      description: 'Bấm xác nhận để lưu biên bản hủy hàng và tự động giảm tồn kho thực tế.'
    }
  ],
  'wh-posap': [
    {
      selector: '#whInvTabBtnBalance',
      sectionLabel: 'Tồn kho & quản lý lô',
      title: '1. Chuyển đổi mục Tồn kho / Phiếu nhập / Hệ thống',
      description: 'Chuyển nhanh giữa bảng số dư tồn kho hiện tại, danh sách đơn đã nhập và đối soát dữ liệu hệ thống (SAP / MISA).'
    },
    {
      selector: '#whInvSearchInput',
      sectionLabel: 'Tồn kho & quản lý lô',
      title: '2. Tìm theo mã SKU hoặc tên hàng',
      description: 'Gõ mã hàng hoặc tên sản phẩm để lọc tức thì bảng tồn kho.'
    },
    {
      selector: '#whInvCategorySelect',
      sectionLabel: 'Tồn kho & quản lý lô',
      title: '3. Lọc theo ngành hàng & trạng thái',
      description: 'Thu hẹp danh sách theo nhóm nguyên vật liệu hoặc trạng thái tồn kho.'
    },
    {
      selector: '#whInventoryTable',
      fallbackSelector: '#whInventoryMobileCards',
      sectionLabel: 'Tồn kho & quản lý lô',
      title: '4. Xem thẻ kho & chi tiết từng lô',
      description: 'Bấm vào từng dòng hàng để xem lịch sử nhập/xuất và chi tiết hạn dùng từng lô.'
    }
  ]
};

function isElementVisiblyRendered(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.classList.contains('hidden')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 4 && rect.height > 4;
}

function resolveAnchorElement(selector: string, fallbackSelector?: string): HTMLElement | null {
  const tryOne = (sel?: string): HTMLElement | null => {
    if (!sel) return null;
    const raw = document.querySelector(sel) as HTMLElement | null;
    if (!raw) return null;

    // If it's a hidden <input type="file"> inside a styled <label> dropzone, anchor to the visible <label>
    if (raw.tagName === 'INPUT' && (raw as HTMLInputElement).type === 'file' && !isElementVisiblyRendered(raw)) {
      const lbl = raw.closest('label') as HTMLElement | null;
      if (isElementVisiblyRendered(lbl)) return lbl;
    }

    // If targeting #taskbarSiteName, highlight its interactive header container
    if (sel === '#taskbarSiteName' || sel === '#headerSiteSelectorBox') {
      const box = raw.closest('.header-control') as HTMLElement | null;
      if (isElementVisiblyRendered(box)) return box;
    }

    // If targeting the Teams checkbox, highlight the entire Teams option box so the site selector is also visible
    if (sel === '#ctForwardTeamsToggle') {
      const card = raw.closest('div.rounded-xl') as HTMLElement | null;
      if (isElementVisiblyRendered(card)) return card;
    }

    if (isElementVisiblyRendered(raw)) return raw;
    return null;
  };

  return tryOne(selector) || tryOne(fallbackSelector);
}

function getActiveScreenTourKey(): { key: string; title: string; panel: HTMLElement | null } {
  const panel = document.querySelector('.tab-panel.active') as HTMLElement | null;
  const tabId = panel?.id || 'fnb-chain';
  const h1 = panel?.querySelector('.page-title, h1')?.textContent?.trim() || 'Màn hình hiện tại';

  if (tabId === 'portal-voucher') {
    const searchVisible = !document.getElementById('ctSearchSubView')?.classList.contains('hidden');
    return {
      key: searchVisible ? 'portal-voucher:search' : 'portal-voucher:upload',
      title: searchVisible ? 'Tra cứu chứng từ' : 'Tải lên chứng từ',
      panel
    };
  }
  if (tabId === 'portal-order') {
    const histVisible = !document.getElementById('orderHistorySubView')?.classList.contains('hidden');
    return {
      key: histVisible ? 'portal-order:history' : 'portal-order:create',
      title: histVisible ? 'Lịch sử đặt hàng' : 'Đặt hàng vật tư',
      panel
    };
  }
  if (tabId === 'portal-baocao') {
    const accVisible = !document.getElementById('bcAcceptanceView')?.classList.contains('hidden');
    return {
      key: accVisible ? 'portal-baocao:acceptance' : 'portal-baocao:report',
      title: accVisible ? 'Biên bản nghiệm thu suất ăn' : 'Báo cáo suất ăn ca',
      panel
    };
  }

  return { key: tabId, title: h1, panel };
}

function discoverScreenFieldSteps(panel: HTMLElement | null, screenTitle: string): ResolvedTourStep[] {
  if (!panel) return [];
  const discovered: ResolvedTourStep[] = [];
  const seen = new Set<HTMLElement>();

  // Collect visible inputs, selects, textareas, and key primary buttons inside active panel
  const controls = Array.from(
    panel.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea, button.btn-primary'
    )
  );

  for (const ctrl of controls) {
    if (discovered.length >= 7) break;
    let anchor: HTMLElement = ctrl;
    if (ctrl.tagName === 'INPUT' && (ctrl as HTMLInputElement).type === 'file') {
      const lbl = ctrl.closest('label') as HTMLElement | null;
      if (lbl && isElementVisiblyRendered(lbl)) anchor = lbl;
    }
    if (!isElementVisiblyRendered(anchor) || seen.has(anchor)) continue;
    // Skip controls inside tables with dozens of repeated rows
    if (anchor.closest('tbody')) continue;

    seen.add(anchor);

    const fieldWrap = ctrl.closest('.field');
    const explicitLabel = ctrl.id ? panel.querySelector<HTMLElement>(`label[for="${CSS.escape(ctrl.id)}"]`) : null;
    const nearbyLabel = explicitLabel || fieldWrap?.querySelector<HTMLElement>('label, .field-label');
    const labelText =
      nearbyLabel?.textContent?.replace(/\*/g, '').trim() ||
      ctrl.getAttribute('aria-label') ||
      ctrl.getAttribute('title') ||
      ctrl.getAttribute('placeholder') ||
      (ctrl.tagName === 'BUTTON' ? ctrl.textContent?.trim() : '') ||
      'Trường thao tác';

    const tag = ctrl.tagName;
    let desc = '';
    if (tag === 'SELECT') {
      desc = `Chọn giá trị phù hợp tại mục "${labelText}" để lọc dữ liệu hoặc gán thông tin cho phiếu.`;
    } else if (tag === 'TEXTAREA') {
      desc = `Nhập ghi chú hoặc mô tả chi tiết cho mục "${labelText}" (nếu có).`;
    } else if (tag === 'BUTTON') {
      desc = `Sau khi kiểm tra xong các thông tin phía trên, bấm nút "${labelText}" để lưu hoặc thực hiện thao tác.`;
    } else {
      const placeholder = ctrl.getAttribute('placeholder');
      desc = placeholder
        ? `Nhập thông tin vào ô "${labelText}" (gợi ý: ${placeholder}).`
        : `Nhập hoặc chọn giá trị cho trường "${labelText}".`;
    }

    discovered.push({
      selector: ctrl.id ? `#${ctrl.id}` : '',
      element: anchor,
      sectionLabel: screenTitle,
      title: `${discovered.length + 1}. ${labelText}`,
      description: desc
    });
  }

  return discovered;
}

function buildResolvedSteps(mode: 'first-login' | 'screen'): { steps: ResolvedTourStep[]; title: string } {
  const { key, title, panel } = getActiveScreenTourKey();
  const resolved: ResolvedTourStep[] = [];
  const usedEls = new Set<HTMLElement>();

  const appendCurated = (list: TourStep[]) => {
    for (const s of list) {
      const el = resolveAnchorElement(s.selector, s.fallbackSelector);
      if (el && !usedEls.has(el)) {
        usedEls.add(el);
        resolved.push({ ...s, element: el });
      }
    }
  };

  if (mode === 'first-login') {
    appendCurated(FIRST_LOGIN_SHELL_STEPS);
  }

  const curatedForScreen = CURATED_SCREEN_TOURS[key];
  if (curatedForScreen) {
    appendCurated(curatedForScreen);
  }

  // Fallback auto-discovery if active screen has no curated list or < 2 visible curated items
  if (mode === 'screen' && resolved.length < 2) {
    const autoSteps = discoverScreenFieldSteps(panel, title);
    for (const st of autoSteps) {
      if (!usedEls.has(st.element)) {
        usedEls.add(st.element);
        resolved.push(st);
      }
    }
  }

  // Final safety fallback: if screen has no visible form fields at all, guide the shell controls
  if (resolved.length === 0) {
    appendCurated(FIRST_LOGIN_SHELL_STEPS);
  }

  return { steps: resolved, title };
}

function getTourElements() {
  return {
    root: document.getElementById('fieldGuidedTourRoot'),
    spotlight: document.getElementById('fieldGuidedTourSpotlight'),
    popover: document.getElementById('fieldGuidedTourPopover'),
    arrow: document.getElementById('fieldGuidedTourArrow'),
    meta: document.getElementById('fieldGuidedTourMeta'),
    title: document.getElementById('fieldGuidedTourTitle'),
    desc: document.getElementById('fieldGuidedTourDesc'),
    tip: document.getElementById('fieldGuidedTourTip'),
    prevBtn: document.getElementById('fieldGuidedTourPrevBtn') as HTMLButtonElement | null,
    nextBtn: document.getElementById('fieldGuidedTourNextBtn') as HTMLButtonElement | null,
    nextLabel: document.getElementById('fieldGuidedTourNextLabel')
  };
}

function positionTourPopover(): void {
  if (!_tourActive || !_tourSteps[_tourIndex]) return;
  const step = _tourSteps[_tourIndex];
  const el = step.element;
  const { spotlight, popover, arrow } = getTourElements();
  if (!spotlight || !popover || !el) return;

  const rect = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 6;

  // Position spotlight highlight frame tightly around target field
  const sTop = Math.max(4, rect.top - pad);
  const sLeft = Math.max(4, rect.left - pad);
  const sWidth = Math.min(vw - sLeft - 4, rect.width + pad * 2);
  const sHeight = Math.min(vh - sTop - 4, rect.height + pad * 2);

  spotlight.style.top = `${sTop}px`;
  spotlight.style.left = `${sLeft}px`;
  spotlight.style.width = `${Math.max(24, sWidth)}px`;
  spotlight.style.height = `${Math.max(24, sHeight)}px`;

  // Measure popover size cleanly
  const popRect = popover.getBoundingClientRect();
  const popW = popRect.width || Math.min(360, vw - 24);
  const popH = popRect.height || 180;
  const gap = 14;

  // Default: directly UNDERNEATH the field; flip ABOVE only if insufficient space below
  const spaceBelow = vh - (rect.bottom + pad);
  const spaceAbove = rect.top - pad;
  let placement: 'bottom' | 'top' = 'bottom';
  let top = rect.bottom + pad + gap;

  if (spaceBelow < popH + gap + 12 && spaceAbove > spaceBelow) {
    placement = 'top';
    top = Math.max(12, rect.top - pad - gap - popH);
  } else {
    top = Math.min(vh - popH - 12, Math.max(12, top));
  }

  // Align left edge with target field, clamped nicely inside viewport
  const targetCenterX = rect.left + rect.width / 2;
  let left = rect.left;
  if (left + popW > vw - 12) {
    left = vw - popW - 12;
  }
  if (left < 12) {
    left = 12;
  }

  popover.style.top = `${top}px`;
  popover.style.left = `${left}px`;

  // Position directional pointer arrow toward target center
  if (arrow) {
    const arrowLeft = Math.max(18, Math.min(popW - 26, targetCenterX - left - 6));
    arrow.style.left = `${arrowLeft}px`;
    if (placement === 'bottom') {
      arrow.style.top = '-7px';
      arrow.style.bottom = 'auto';
      arrow.style.transform = 'rotate(45deg)';
      arrow.style.borderTopWidth = '1px';
      arrow.style.borderLeftWidth = '1px';
      arrow.style.borderRightWidth = '0px';
      arrow.style.borderBottomWidth = '0px';
    } else {
      arrow.style.top = 'auto';
      arrow.style.bottom = '-7px';
      arrow.style.transform = 'rotate(45deg)';
      arrow.style.borderTopWidth = '0px';
      arrow.style.borderLeftWidth = '0px';
      arrow.style.borderRightWidth = '1px';
      arrow.style.borderBottomWidth = '1px';
    }
  }
}

function renderCurrentTourStep(): void {
  const step = _tourSteps[_tourIndex];
  const els = getTourElements();
  if (!step || !els.root || !els.popover) {
    closeFieldGuidedTour(true);
    return;
  }

  if (_highlightedEl) {
    _highlightedEl.classList.remove('guided-tour-active-target');
  }
  _highlightedEl = step.element;
  _highlightedEl.classList.add('guided-tour-active-target');

  // Scroll the target field comfortably into view so the popover sits right underneath it
  try {
    step.element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  } catch {
    step.element.scrollIntoView();
  }

  const total = _tourSteps.length;
  const label = step.sectionLabel || _tourScreenTitle || 'Hướng dẫn thao tác';
  if (els.meta) {
    els.meta.innerHTML = `<span class="font-mono tabular-nums font-semibold text-brand-600 dark:text-brand-400">Bước ${_tourIndex + 1}/${total}</span><span aria-hidden="true"> &middot; </span><span>${escapeHtml(label)}</span>`;
  }
  if (els.title) els.title.textContent = step.title;
  if (els.desc) els.desc.textContent = step.description;

  if (els.tip) {
    if (step.tip) {
      els.tip.innerHTML = `<strong class="text-gray-800 dark:text-gray-200">Mẹo:</strong> ${escapeHtml(step.tip)}`;
      els.tip.classList.remove('hidden');
    } else {
      els.tip.classList.add('hidden');
      els.tip.textContent = '';
    }
  }

  if (els.prevBtn) {
    els.prevBtn.disabled = _tourIndex === 0;
    els.prevBtn.classList.toggle('opacity-40', _tourIndex === 0);
    els.prevBtn.classList.toggle('cursor-not-allowed', _tourIndex === 0);
  }
  if (els.nextLabel) {
    els.nextLabel.textContent = _tourIndex === total - 1 ? 'Hoàn tất' : 'Tiếp theo';
  }

  els.root.classList.remove('hidden');

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons({ root: els.root });
  }

  // Measure & align immediately and once more after smooth scroll settles
  positionTourPopover();
  setTimeout(positionTourPopover, 160);
  setTimeout(positionTourPopover, 380);
}

function attachTourGlobalListeners(): void {
  if (_listenersAttached || typeof window === 'undefined') return;
  _listenersAttached = true;

  const onReposition = () => {
    if (_tourActive) {
      requestAnimationFrame(positionTourPopover);
    }
  };
  window.addEventListener('resize', onReposition, { passive: true });
  window.addEventListener('scroll', onReposition, true);

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!_tourActive) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeFieldGuidedTour(true);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      nextFieldGuidedTourStep();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      prevFieldGuidedTourStep();
    }
  });
}

function markFirstLoginTourSeen(): void {
  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const email = String(w.gCurrentUser?.email || 'guest').toLowerCase().trim();
    localStorage.setItem(FIRST_LOGIN_STORAGE_PREFIX + email, '1');
  } catch {
    // ignore storage errors
  }
}

export function hasSeenFirstLoginTour(email?: string): boolean {
  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const keyEmail = String(email || w.gCurrentUser?.email || 'guest').toLowerCase().trim();
    return localStorage.getItem(FIRST_LOGIN_STORAGE_PREFIX + keyEmail) === '1';
  } catch {
    return true;
  }
}

export function startFieldGuidedTour(mode: 'first-login' | 'screen' = 'screen'): void {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  // Close Help Guide modal if currently open so the screen fields are unobstructed
  if (typeof w.closeHelpGuideModal === 'function') {
    w.closeHelpGuideModal();
  }

  const { steps, title } = buildResolvedSteps(mode);
  if (!steps.length) {
    if (typeof w.showToast === 'function') {
      w.showToast('Màn hình hiện tại chưa có trường nhập liệu nào để hướng dẫn.', 'info');
    }
    return;
  }

  attachTourGlobalListeners();
  _tourMode = mode;
  _tourSteps = steps;
  _tourIndex = 0;
  _tourScreenTitle = title;
  _tourActive = true;

  renderCurrentTourStep();
}

export function startCurrentScreenTour(): void {
  startFieldGuidedTour('screen');
}

export function startFirstLoginTour(): void {
  startFieldGuidedTour('first-login');
}

export function nextFieldGuidedTourStep(): void {
  if (!_tourActive) return;
  if (_tourIndex < _tourSteps.length - 1) {
    _tourIndex += 1;
    renderCurrentTourStep();
  } else {
    closeFieldGuidedTour(true);
    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (typeof w.showToast === 'function') {
      w.showToast('Đã hoàn tất hướng dẫn thao tác từng bước!');
    }
  }
}

export function prevFieldGuidedTourStep(): void {
  if (!_tourActive || _tourIndex <= 0) return;
  _tourIndex -= 1;
  renderCurrentTourStep();
}

export function closeFieldGuidedTour(markSeen: boolean = true): void {
  _tourActive = false;
  if (_highlightedEl) {
    _highlightedEl.classList.remove('guided-tour-active-target');
    _highlightedEl = null;
  }
  const { root } = getTourElements();
  if (root) root.classList.add('hidden');
  if (markSeen && _tourMode === 'first-login') {
    markFirstLoginTourSeen();
  }
}

let _autoTourTimer: number | null = null;

/**
 * Automatically starts the anchored field-by-field onboarding tour once for a user's first login,
 * only after login & initial site selection modals are closed.
 */
export function maybeStartFirstLoginTour(): void {
  if (typeof window === 'undefined' || _tourActive) return;
  const w = window as any;
  const curUser = w.gCurrentUser;
  if (!curUser || !curUser.email || curUser.status === 'LOCKED') return;
  if (hasSeenFirstLoginTour(curUser.email)) return;

  // Wait if user still needs to pick their initial site or if any blocking modal is open
  const blockingIds = ['googleAuthModal', 'siteSelectorModal', 'helpGuideModal', 'taskArrivalPopupModal', 'vtthOrderReminderModal'];
  const isBlocked = blockingIds.some(id => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
  if (isBlocked) return;

  if (_autoTourTimer) {
    window.clearTimeout(_autoTourTimer);
  }
  _autoTourTimer = window.setTimeout(() => {
    _autoTourTimer = null;
    if (_tourActive || hasSeenFirstLoginTour(curUser.email)) return;
    const stillBlocked = blockingIds.some(id => {
      const el = document.getElementById(id);
      return el && !el.classList.contains('hidden');
    });
    if (stillBlocked) return;
    startFieldGuidedTour('first-login');
  }, 850);
}
