/**
 * Interactive Onboarding & Contextual Help Center for A.Kitchen Ops
 * Provides role-based tracks, current-tab quick guide, search, Markdown export & PDF print.
 */

import { escapeHtml } from '@/ts/utils/formatters';

declare const lucide: any;

export interface GuideStepItem {
  id: string;
  title: string;
  goal: string;
  where: string;
  inputs: string[];
  result: string;
  tip?: string;
  targetTab?: string;
  targetSubAction?: string;
  keywords?: string[];
}

export interface GuideTrack {
  id: string;
  label: string;
  shortLabel: string;
  audience: string;
  duration: string;
  summary: string;
  icon: string;
  steps: GuideStepItem[];
}

export interface FaqItem {
  id: string;
  question: string;
  cause: string;
  solution: string[];
  keywords: string[];
}

export interface TabQuickGuide {
  tabId: string;
  title: string;
  goal: string;
  steps: string[];
  result: string;
  trackId: string;
}

export const HELP_TRACKS: GuideTrack[] = [
  {
    id: 'start-5min',
    label: 'Bắt đầu trong 5 phút',
    shortLabel: 'Bắt đầu 5 phút',
    audience: 'Tất cả nhân viên mới',
    duration: '5 phút đọc',
    summary: '4 bước làm quen nhanh từ cài đặt trên điện thoại, đăng nhập Google đến chọn đúng Site và đọc bộ lọc chung.',
    icon: 'compass',
    steps: [
      {
        id: 'start-1',
        title: 'Bước 1 — Truy cập & cài lên màn hình chính điện thoại',
        goal: 'Mở nhanh A.Kitchen Ops như một ứng dụng trên điện thoại mà không cần gõ lại địa chỉ web.',
        where: 'Mở trình duyệt Chrome (Android) hoặc Safari (iPhone) → truy cập địa chỉ https://ops.akitchen.site.',
        inputs: [
          'Trên iPhone (Safari): Bấm nút Chia sẻ (mũi tên lên ở đáy màn hình) → chọn "Thêm vào MH chính" → bấm "Thêm".',
          'Trên Android (Chrome): Bấm biểu tượng 3 chấm ở góc phải trên → chọn "Thêm vào màn hình chính" / "Cài đặt ứng dụng".'
        ],
        result: 'Biểu tượng A.Kitchen Ops xuất hiện ngoài màn hình điện thoại, bấm vào mở toàn màn hình tiện thao tác tại bếp.',
        keywords: ['cai dat', 'dien thoai', 'iphone', 'android', 'safari', 'chrome', 'app', 'man hinh chinh']
      },
      {
        id: 'start-2',
        title: 'Bước 2 — Đăng nhập bằng tài khoản Google (Gmail)',
        goal: 'Xác thực danh tính để hệ thống tự động tải đúng quyền hạn và điểm bán của bạn.',
        where: 'Tại màn hình chào mừng hoặc bấm nút tài khoản ở góc trên cùng bên phải.',
        inputs: [
          'Bấm nút Đăng nhập với Google.',
          'Chọn đúng địa chỉ Gmail công việc của bạn.'
        ],
        result: 'Hệ thống đăng nhập thành công và hiển thị các chức năng phù hợp với vai trò được cấp.',
        tip: 'Tài khoản mới mặc định có quyền cơ bản. Nếu màn hình báo "Tài khoản bị khóa" hoặc thiếu chức năng, liên hệ Quản trị viên để mở khóa / cấp quyền.',
        keywords: ['dang nhap', 'google', 'gmail', 'khoa tai khoan', 'login']
      },
      {
        id: 'start-3',
        title: 'Bước 3 — Chọn Điểm bán / Bếp làm việc lần đầu',
        goal: 'Gắn tài khoản với đúng Site/Bếp bạn phụ trách để toàn bộ số liệu và phiếu tạo ra không bị nhầm điểm.',
        where: 'Cửa sổ chọn Site tự bật ngay lần đăng nhập đầu tiên (hoặc bấm vào tên Site trên thanh trên cùng).',
        inputs: [
          'Tìm đúng tên Site / Bếp của bạn (ví dụ: K001 - ĐH Hùng Vương, K500 - Hòa Bình / Benk, K505 - Đa Phúc...).',
          'Bấm nút "Xác nhận Site làm việc".'
        ],
        result: 'Site được cố định cho tài khoản và tự động áp dụng khi nhập kho, kiểm kê, đặt hàng hay tải chứng từ.',
        tip: 'Nếu chọn nhầm hoặc chuyển công tác sang bếp khác, bấm vào tên Site trên thanh trên cùng → chọn "Gửi yêu cầu đổi Site" để Quản trị viên duyệt.',
        keywords: ['chon site', 'diem ban', 'bep', 'doi site', 'chuyen cong tac', 'xac nhan site']
      },
      {
        id: 'start-4',
        title: 'Bước 4 — Làm quen bố cục màn hình & bộ lọc chung',
        goal: 'Biết chính xác vị trí thanh menu, bộ lọc ngày/site và thông báo việc mới trên cả PC và Mobile.',
        where: 'Thanh bên trái (PC), thanh đáy màn hình (Mobile) và thanh công cụ trên cùng.',
        inputs: [
          'Menu chức năng: Trên PC nằm ở thanh bên trái; trên Mobile gồm 4 nút truy cập nhanh ở đáy + nút "Tất Cả" góc phải để mở đầy đủ danh mục.',
          'Thanh lọc chung trên cùng: Chọn Điểm bán (nếu được phép xem nhiều site) và chọn Khoảng ngày (7 ngày / 30 ngày / 2 tháng / Tháng này) — mọi bảng số liệu đều chạy theo bộ lọc này.',
          'Biểu tượng Chuông (góc phải trên): Xem danh sách công việc mới được giao và phản hồi duyệt.'
        ],
        result: 'Bạn chủ động di chuyển giữa các màn hình và luôn kiểm soát đúng phạm vi ngày/site đang xem.',
        keywords: ['bo cuc', 'menu', 'bo loc', 'khoang ngay', 'chuong', 'thong bao', 'mobile', 'pc']
      }
    ]
  },
  {
    id: 'site-ops',
    label: 'Nhân viên & Bếp tại Site',
    shortLabel: 'Nhân viên / Bếp',
    audience: 'Bếp trưởng, Thủ kho site, Nhân viên vận hành',
    duration: '6 phút đọc',
    summary: 'Toàn bộ thao tác vận hành hằng ngày tại điểm bán: nhận việc, nhập/xuất/kiểm kê/hủy kho, đặt hàng vật tư và báo cáo suất ăn ca.',
    icon: 'chef-hat',
    steps: [
      {
        id: 'site-tasks',
        title: 'Nhận & xử lý công việc được giao (Giao Việc & Điều Phối Site)',
        goal: 'Tiếp nhận đúng yêu cầu từ Quản lý, thực hiện đủ checklist và nộp minh chứng duyệt đúng hạn.',
        where: 'Bấm trực tiếp trên popup công việc mới, biểu tượng Chuông góc trên phải, hoặc mở tab "Giao Việc & Điều Phối Site".',
        inputs: [
          'Bấm "Tiếp nhận việc" (hoặc "Xem chi tiết") trên thẻ công việc cần làm.',
          'Đọc kỹ mục Nội dung / Yêu cầu và rà soát từng dòng trong Checklist thực hiện.',
          'Nếu công việc có nút "Mở tab làm việc ↗", bấm để nhảy thẳng sang màn hình thao tác (Kiểm kê, Nhập kho...).',
          'Hoàn thành xong, quay lại popup chi tiết → điền Mã phiếu liên kết (nếu có), Ghi chú kết quả, đính kèm ảnh/file minh chứng → bấm "Nộp kết quả duyệt".'
        ],
        result: 'Trạng thái công việc chuyển sang Chờ duyệt và Quản lý nhận được thông báo nghiệm thu.',
        targetTab: 'ops-tasks',
        keywords: ['giao viec', 'dieu phoi', 'task', 'checklist', 'tiep nhan viec', 'nop ket qua', 'minh chung']
      },
      {
        id: 'site-receipts',
        title: 'Nhập kho tại site (Theo đơn PO hoặc nhập lẻ NCC)',
        goal: 'Ghi nhận chính xác lượng nguyên vật liệu thực nhận kèm số lô và hạn sử dụng vào tồn kho bếp.',
        where: 'Menu "Vận hành kho bếp" → chọn "Nhập kho tại site".',
        inputs: [
          'Nhập theo đơn PO từ Kho Tổng: Chọn đơn PO ở bảng danh sách → bấm nút nhập kho → kiểm tra Số lượng thực nhận, Số lô, Hạn sử dụng (HSD) → bấm Lưu.',
          'Nhập lẻ trực tiếp từ Nhà cung cấp (NCC): Bấm nút tạo phiếu nhập tay → chọn NCC, thêm từng mặt hàng, nhập số lượng & HSD → bấm Lưu.'
        ],
        result: 'Phiếu nhập kho được lưu và tồn kho thực tế tại site tự động cộng tăng tương ứng.',
        targetTab: 'fnb-receipts',
        keywords: ['nhap kho', 'po', 'ncc', 'nha cung cap', 'han su dung', 'hsd', 'so lo']
      },
      {
        id: 'site-issue',
        title: 'Xuất kho sử dụng theo ca',
        goal: 'Ghi nhận lượng nguyên liệu xuất ra nấu cho từng ca để trừ tồn kho chính xác và in phiếu khi cần.',
        where: 'Menu "Vận hành kho bếp" → chọn "Xuất Kho Sử Dụng".',
        inputs: [
          'Tìm và chọn các nguyên liệu xuất dùng trong ca.',
          'Nhập số lượng thực xuất cho từng mặt hàng.',
          'Kiểm tra phiếu tóm tắt ở thanh dưới cùng → bấm xác nhận xuất kho.'
        ],
        result: 'Tồn kho thực tế tại site được trừ ngay lập tức và lưu lịch sử phiếu xuất.',
        targetTab: 'fnb-kitchen-issue',
        keywords: ['xuat kho', 'su dung', 'xuat bep', 'tru ton', 'phieu xuat']
      },
      {
        id: 'site-counts',
        title: 'Kiểm kê hằng ngày',
        goal: 'Đối chiếu số lượng đếm thực tế tại kho bếp với sổ sách để phát hiện sớm chênh lệch.',
        where: 'Menu "Vận hành kho bếp" → chọn "Kiểm Kê Hằng Ngày".',
        inputs: [
          'Chọn loại kiểm kê (Hằng ngày / Định kỳ) và ngày kiểm kê.',
          'Nhập số lượng đếm thực tế ngoài kho vào từng dòng vật tư (nhấn Enter để nhảy nhanh xuống dòng dưới).',
          'Kiểm tra cột chênh lệch → bấm Lưu & xuất phiếu kiểm kê.'
        ],
        result: 'Phiếu kiểm kê được ghi nhận theo ngày và lưu lại lịch sử đối soát.',
        targetTab: 'fnb-counts',
        keywords: ['kiem ke', 'hang ngay', 'chenh lech', 'dem thuc te']
      },
      {
        id: 'site-waste',
        title: 'Hủy hàng & Hao hụt',
        goal: 'Báo cáo kịp thời hàng hỏng, hết hạn hoặc hao hụt chế biến để giảm tồn kho minh bạch.',
        where: 'Menu "Vận hành kho bếp" → chọn "Hủy Hàng & Hao Hụt".',
        inputs: [
          'Chọn mặt hàng bị hỏng / quá hạn có tồn kho > 0.',
          'Nhập số lượng hủy và chọn đúng Lý do hủy (hết hạn, hư hỏng, đổ vỡ...).',
          'Bấm xác nhận lưu phiếu hủy.'
        ],
        result: 'Số lượng hủy được trừ khỏi tồn kho thực tế và thống kê rõ trong báo cáo hao hụt.',
        targetTab: 'fnb-waste',
        keywords: ['huy hang', 'hao hut', 'het han', 'hu hong', 'giam ton']
      },
      {
        id: 'site-order',
        title: 'Đặt hàng Vật tư / CCDC & Theo dõi Lịch sử đặt hàng',
        goal: 'Đặt nguyên vật liệu / công cụ dụng cụ trong hạn mức ngân sách và theo dõi tiến độ giao nhận.',
        where: 'Menu "Cổng thông tin & đặt hàng" → chọn "Đặt Hàng Vật Tư".',
        inputs: [
          'Tại mục con "Đặt hàng vật tư": Chọn Nguồn cung ứng và Tháng áp dụng → bấm "Tải định mức" (nếu cần).',
          'Nhập SL đặt cho từng mặt hàng → kiểm tra thanh tóm tắt & ngân sách còn lại → bấm "Xác Nhận Gửi Đơn Hàng".',
          'Chuyển sang mục con "Lịch sử đặt hàng" ngay trong cùng tab để theo dõi trạng thái duyệt, hành trình giao nhận hoặc chỉnh sửa khi được phân quyền.'
        ],
        result: 'Đơn đặt hàng được gửi đi với mã đơn riêng và hiển thị đầy đủ hành trình xử lý.',
        targetTab: 'portal-order',
        keywords: ['dat hang', 'vat tu', 'ccdc', 'dinh muc', 'ngan sach', 'lich su dat hang']
      },
      {
        id: 'site-catering',
        title: 'Báo cáo suất ăn ca, Biên bản nghiệm thu & Nhân sự',
        goal: 'Báo cáo sản lượng suất ăn theo ca, lập biên bản nghiệm thu bản cứng và kiểm tra thông tin nhân sự tại site.',
        where: 'Menu "Cổng thông tin & đặt hàng" → chọn "Báo Cáo Suất Ăn Ca" (và "Quản Lý Nhân Sự" khi cần tra cứu/chấm công).',
        inputs: [
          'Mục con "Báo cáo suất ăn ca": Chọn Ca báo cáo, điền số lượng suất ăn, chấm công nhân sự ca, ảnh đính kèm và ghi chú → bấm gửi báo cáo.',
          'Mục con "Biên bản nghiệm thu suất ăn": Nhập thông tin ca & số lượng suất → In hoặc Tải bản cứng mang điểm nhận ký tên, đóng dấu → sau đó tải lại bản đã ký lên hệ thống.'
        ],
        result: 'Dữ liệu suất ăn và hồ sơ nghiệm thu có chữ ký được lưu trữ tập trung, dễ đối chiếu.',
        targetTab: 'portal-baocao',
        keywords: ['suat an', 'bao cao', 'bien ban', 'nghiem thu', 'ky ten', 'nhan su', 'cham cong']
      }
    ]
  },
  {
    id: 'wms-warehouse',
    label: 'Kho Tổng WMS',
    shortLabel: 'Kho Tổng',
    audience: 'Quản lý kho tổng, Điều phối tồn kho & cung ứng',
    duration: '4 phút đọc',
    summary: 'Kiểm soát vòng đời hàng hóa toàn kho tổng: tổng quan tồn kho, xuất theo FEFO, cảnh báo ROP, lead time NCC và quản lý lô PO (SAP / MISA).',
    icon: 'warehouse',
    steps: [
      {
        id: 'wms-dashboard',
        title: 'Tổng Quan Kho Vận',
        goal: 'Nắm nhanh tình hình nhập – xuất – tồn, cảnh báo cận date và mặt hàng dưới định mức trên toàn hệ thống.',
        where: 'Menu "Vận hành kho bếp" → chọn "Tổng Quan Kho Vận".',
        inputs: [
          'Kiểm tra bộ lọc Site (chọn Tất cả điểm bán hoặc 1 site cụ thể) và Khoảng ngày trên thanh trên cùng.',
          'Theo dõi biểu đồ xu hướng nhập/xuất và bảng cảnh báo ưu tiên xử lý.'
        ],
        result: 'Phát hiện sớm các điểm bất thường về tồn kho để điều phối kịp thời.',
        targetTab: 'wh-dashboard',
        keywords: ['tong quan', 'kho van', 'wms', 'dashboard']
      },
      {
        id: 'wms-fefo',
        title: 'Hạn Dùng & Xuất FEFO',
        goal: 'Ưu tiên xuất trước các lô hàng sắp hết hạn (First Expired, First Out) để tránh hủy bỏ lãng phí.',
        where: 'Menu "Kho vận & WMS" → chọn "Hạn Dùng & Xuất FEFO".',
        inputs: [
          'Lọc danh sách theo trạng thái cận date / quá hạn hoặc tìm mã hàng.',
          'Ưu tiên điều phối xuất các lô cảnh báo đỏ/vàng trước khi xuất lô date mới.'
        ],
        result: 'Giảm tối đa tỷ lệ hàng hết hạn tại kho tổng và các bếp.',
        targetTab: 'wh-stock',
        keywords: ['fefo', 'han dung', 'can date', 'lo hang', 'sap het han']
      },
      {
        id: 'wms-rop',
        title: 'Cảnh Báo Tồn ROP (Điểm đặt hàng lại)',
        goal: 'Nhận biết sớm các mặt hàng chạm ngưỡng tồn an toàn để lên kế hoạch đặt bổ sung trước khi đứt hàng.',
        where: 'Menu "Kho vận & WMS" → chọn "Cảnh Báo Tồn ROP" (hoặc bấm nút "Cảnh báo" màu đỏ trên thanh trên cùng).',
        inputs: [
          'Rà soát danh sách vật tư có tồn hiện tại thấp hơn ngưỡng ROP.',
          'Lọc theo nhóm hàng hoặc xuất danh sách cần bổ sung.'
        ],
        result: 'Chủ động đặt hàng kịp thời, không để thiếu nguyên liệu nấu ăn tại các điểm bán.',
        targetTab: 'wh-reorder',
        keywords: ['rop', 'ton an toan', 'canh bao', 'dat hang lai']
      },
      {
        id: 'wms-leadtime-posap',
        title: 'Lead Time NCC, Tồn Kho & Quản Lý Lô (SAP / MISA) & Kiểm Kê Kỳ',
        goal: 'Đánh giá tốc độ giao hàng của NCC, đối soát số lượng nhập lô PO (SAP / MISA) và cân chỉnh tồn kho kỳ.',
        where: 'Menu "Kho vận & WMS" → chọn "Lead Time & NCC" / "Tồn Kho & Quản Lý Lô", và "Kiểm Kê Tồn Kho Kỳ" trong nhóm Portal.',
        inputs: [
          'Lead Time & NCC: Kiểm tra độ trễ giao hàng trung bình của từng nhà cung cấp.',
          'Tồn Kho & Quản Lý Lô: Tra cứu thẻ kho xuất nhập, số lượng đã nhập từ PO (SAP / MISA) và thông tin từng lô.',
          'Kiểm Kê Tồn Kho Kỳ: Đối chiếu tồn sổ sách hệ thống (SAP / MISA) và số thực kiểm để cân chỉnh cuối kỳ.'
        ],
        result: 'Số liệu kho tổng luôn khớp giữa thực tế, hệ thống và nhà cung cấp.',
        targetTab: 'wh-posap',
        keywords: ['lead time', 'ncc', 'po sap', 'quan ly lo', 'the kho', 'kiem ke ky']
      }
    ]
  },
  {
    id: 'accounting',
    label: 'Kế toán & Chứng từ',
    shortLabel: 'Kế toán',
    audience: 'Kế toán điểm bán, Kế toán tổng hợp & Kiểm soát chi phí',
    duration: '4 phút đọc',
    summary: 'Tải lên chứng từ kèm chuyển tiếp Microsoft Teams trong 1 bước, tra cứu đối soát đa chiều và theo dõi P&L / Doanh thu POS.',
    icon: 'calculator',
    steps: [
      {
        id: 'acc-upload',
        title: 'Tải lên chứng từ & Chuyển tiếp lên Group Microsoft Teams',
        goal: 'Lưu trữ hóa đơn/biên bản kèm ảnh hoặc PDF lên hệ thống và tự động chuyển tiếp sang kênh Teams của site chỉ trong 1 lần thao tác.',
        where: 'Menu "Cổng thông tin & đặt hàng" → chọn "Tải Lên Chứng Từ" → mục con "Tải lên chứng từ".',
        inputs: [
          'Nhập thủ công 1 chứng từ: Chọn Loại hóa đơn, Ngày xuất, Ngày nhận, điền Nhà cung cấp / Người giao / Người nhận (nếu có), chọn file ảnh hoặc PDF (tối đa 20MB/tệp).',
          'Kiểm tra tùy chọn "Chuyển tiếp chứng từ lên Group Microsoft Teams" (tự động chọn đúng site bạn phụ trách) → bấm "Lưu & chuyển tiếp".',
          'Hoặc dùng khung Import hàng loạt bằng Excel: bấm "Tải template Excel", điền dữ liệu → bấm "Chọn file & import".'
        ],
        result: 'Chứng từ được cấp mã lưu trên hệ thống đồng thời gửi thông tin kèm link tệp trực tiếp lên Group Teams của site.',
        targetTab: 'portal-voucher',
        keywords: ['tai len chung tu', 'chung tu', 'hoa don', 'teams', 'microsoft teams', 'excel', 'upload', 'pdf']
      },
      {
        id: 'acc-search',
        title: 'Tra cứu chứng từ & Xuất Excel đối soát',
        goal: 'Tìm nhanh hóa đơn theo trạng thái ảnh, loại chứng từ, site và khoảng ngày để kiểm tra hoặc xuất báo cáo.',
        where: 'Trong tab "Tải Lên Chứng Từ" → bấm sang mục con "Tra cứu chứng từ".',
        inputs: [
          'Chọn Site và Khoảng ngày ở thanh lọc chung trên cùng.',
          'Lọc thêm theo "Trạng thái đối soát" (Đã đính kèm ảnh / Chưa có ảnh / Đã khớp số) và "Loại hóa đơn".',
          'Bấm vào tệp đính kèm để xem ảnh/PDF trực tiếp, hoặc bấm "Xuất Excel" để tải bảng tổng hợp.'
        ],
        result: 'Dễ dàng kiểm soát chứng từ thiếu ảnh, đối chiếu hóa đơn và lưu trữ báo cáo Excel.',
        targetTab: 'portal-search',
        keywords: ['tra cuu chung tu', 'xuat excel', 'doi soat', 'xem anh', 'tim kiem']
      },
      {
        id: 'acc-finance',
        title: 'Báo cáo P&L Điểm Bán, Doanh thu POS & Toàn Chuỗi',
        goal: 'Theo dõi doanh thu bán lẻ, Food Cost, Labor Cost và biên lợi nhuận EBITDA của từng điểm bán và toàn chuỗi.',
        where: 'Menu "Hiệu quả & Doanh thu" → chọn "Toàn Chuỗi & Xếp Hạng", "Báo Cáo P&L Điểm Bán" hoặc "Doanh Thu POS & Bán Lẻ".',
        inputs: [
          'Chọn Site (hoặc Tất cả điểm bán) và kỳ tháng/khoảng ngày trên thanh lọc chung.',
          'Xem bảng xếp hạng, cơ cấu chi phí Prime Cost / EBITDA và danh sách hóa đơn POS.'
        ],
        result: 'Nắm rõ hiệu quả kinh doanh từng điểm bán để kịp thời tối ưu chi phí.',
        targetTab: 'fnb-pl',
        keywords: ['p&l', 'pnl', 'doanh thu', 'pos', 'ebitda', 'food cost', 'toan chuoi']
      }
    ]
  },
  {
    id: 'admin',
    label: 'Quản trị viên (Admin)',
    shortLabel: 'Quản trị viên',
    audience: 'Ban Quản Trị, Vận hành hệ thống',
    duration: '4 phút đọc',
    summary: 'Phê duyệt yêu cầu đổi site/mở tab, cấu hình ma trận phân quyền User Matrix, giao việc kèm email tự động và cấu hình hệ thống.',
    icon: 'shield-check',
    steps: [
      {
        id: 'adm-approve',
        title: 'Phê duyệt yêu cầu mở quyền & đổi Site',
        goal: 'Xử lý nhanh yêu cầu xin cấp quyền truy cập tab mới hoặc đổi điểm bán làm việc của nhân viên.',
        where: 'Bấm nút "Duyệt Quyền" (biểu tượng khiên màu vàng) trên thanh công cụ trên cùng.',
        inputs: [
          'Xem danh sách yêu cầu đang chờ duyệt (kèm số lượng màu đỏ trên nút).',
          'Kiểm tra tên nhân viên, site/chức năng yêu cầu và lý do → bấm Phê duyệt hoặc Từ chối.'
        ],
        result: 'Tài khoản nhân viên nhận quyền mới hoặc chuyển sang site mới ngay lập tức.',
        keywords: ['duyet quyen', 'phe duyet', 'doi site', 'yeu cau', 'admin']
      },
      {
        id: 'adm-matrix',
        title: 'Phân quyền User Matrix & Quyền Xem Giá',
        goal: 'Kiểm soát chặt chẽ từng nhân viên được thấy tab nào, được Xem / Tạo / Sửa / Xóa và có được xem giá vốn hay không.',
        where: 'Menu "Hệ thống & Danh mục" → chọn "Phân Quyền User Matrix".',
        inputs: [
          'Chọn nhân viên cần điều chỉnh quyền trong danh sách.',
          'Bật/tắt từng tab và tích chọn quyền chi tiết: Xem, Tạo, Sửa, Xóa.',
          'Tắt quyền "Xem Giá & Thành Tiền" đối với nhân viên vận hành không cần xem đơn giá / giá vốn → bấm Lưu.'
        ],
        result: 'Giao diện của nhân viên tự động ẩn/hiện đúng các tab, nút Sửa/Xóa và cột Đơn giá/Thành tiền theo cấu hình.',
        targetTab: 'user-matrix',
        keywords: ['user matrix', 'phan quyen', 'xem gia', 'thanh tien', 'sua xoa', 'quyen']
      },
      {
        id: 'adm-tasks-config',
        title: 'Giao việc xuống site, Cấu hình Email & Cấu hình hệ thống',
        goal: 'Điều phối công việc cho từng điểm bán, tự động gửi email nhắc hạn và quản lý cấu hình Webhook Teams.',
        where: 'Tab "Giao Việc & Điều Phối Site" (nút Cấu hình Email) và tab "Cấu Hình Hệ Thống".',
        inputs: [
          'Trong Giao việc: Tạo task mới, chọn site/người nhận, gắn tab liên kết và checklist → thiết lập Email Resend để gửi thông báo và nhắc việc tự động.',
          'Trong Cấu hình hệ thống: Quản lý danh sách kênh Group Microsoft Teams theo từng site, cấu hình Webhook tự động và tùy chọn mặc định tích gửi lên Teams.'
        ],
        result: 'Quy trình phối hợp giữa văn phòng và các bếp vận hành đồng bộ, tự động nhắc việc và chuyển chứng từ.',
        targetTab: 'ops-tasks',
        keywords: ['giao viec', 'email', 'resend', 'nhac viec', 'cau hinh', 'webhook', 'teams']
      }
    ]
  }
];

export const HELP_FAQS: FaqItem[] = [
  {
    id: 'faq-missing-tab',
    question: 'Tại sao tôi không thấy tab X trên thanh menu?',
    cause: 'Tài khoản của bạn chưa được cấp quyền xem chức năng đó hoặc tab đang được Quản trị viên ẩn khỏi hệ thống.',
    solution: [
      'Kiểm tra xem mục đó có được gộp vào tab cha hay không (ví dụ: "Tra cứu chứng từ" nằm trong tab "Tải lên chứng từ", "Lịch sử đặt hàng" nằm trong tab "Đặt hàng vật tư", "Biên bản nghiệm thu" nằm trong tab "Báo cáo suất ăn ca").',
      'Nếu vẫn không thấy, liên hệ Quản trị viên hoặc gửi yêu cầu cấp quyền để Admin bật tab trong mục Phân quyền User Matrix.'
    ],
    keywords: ['khong thay tab', 'an tab', 'cap quyen', 'missing', 'menu']
  },
  {
    id: 'faq-no-edit-delete',
    question: 'Tại sao tôi không thấy nút Sửa hoặc Xóa trên chứng từ / đơn hàng?',
    cause: 'Tài khoản của bạn hiện chỉ được bật quyền Xem hoặc Tạo mới, chưa bật quyền Sửa / Xóa.',
    solution: [
      'Liên hệ Quản trị viên để kiểm tra và tích bật quyền Sửa / Xóa cho chức năng tương ứng trong bảng "Phân Quyền User Matrix".',
      'Sau khi Admin lưu, bấm tải lại trang (F5) hoặc nút Làm mới trên thanh trên cùng.'
    ],
    keywords: ['nut sua', 'nut xoa', 'edit', 'delete', 'khong sua duoc', 'khong xoa duoc']
  },
  {
    id: 'faq-no-price',
    question: 'Tại sao bảng dữ liệu không hiển thị cột Đơn giá / Thành tiền?',
    cause: 'Tài khoản đang tắt quyền "Xem Giá & Thành Tiền" theo chính sách bảo mật giá vốn của công ty.',
    solution: [
      'Đây là thiết lập bình thường đối với tài khoản bếp/vận hành chỉ cần quản lý số lượng.',
      'Nếu vị trí công việc của bạn bắt buộc cần xem giá trị tiền, hãy báo Quản trị viên bật quyền "Xem Giá & Thành Tiền" trong User Matrix.'
    ],
    keywords: ['don gia', 'thanh tien', 'xem gia', 'gia von', 'an gia']
  },
  {
    id: 'faq-empty-data',
    question: 'Tại sao tôi chọn Tất cả điểm bán hoặc tìm ngày cũ nhưng không thấy số liệu?',
    cause: 'Bộ lọc chung trên thanh trên cùng đang giới hạn ở khoảng ngày mặc định (2 tháng gần nhất) hoặc sai điểm bán.',
    solution: [
      'Kiểm tra lại ô chọn Điểm bán (Site) ở góc trên bên trái xem đã đúng bếp cần tìm chưa.',
      'Bấm vào ô Khoảng ngày trên thanh trên cùng để mở rộng "Từ ngày – Đến ngày" bao trùm thời điểm phát sinh phiếu cũ.',
      'Bấm nút Làm mới (biểu tượng mũi tên xoay tròn trên thanh trên cùng) để tải lại dữ liệu mới nhất.'
    ],
    keywords: ['khong thay so lieu', 'ngay cu', 'bo loc', 'tat ca site', 'rong', 'trong']
  },
  {
    id: 'faq-change-site',
    question: 'Tôi chọn nhầm Site lần đầu hoặc vừa chuyển sang bếp khác thì đổi bằng cách nào?',
    cause: 'Sau lần xác nhận đầu tiên, Site được cố định để tránh nhập nhầm dữ liệu sang bếp khác.',
    solution: [
      'Bấm trực tiếp vào tên Site đang hiển thị ở góc trên bên trái màn hình.',
      'Chọn gửi yêu cầu đổi sang Site mới và nhập lý do ngắn gọn.',
      'Chờ Quản trị viên bấm phê duyệt trong mục "Duyệt Quyền", sau đó tải lại trang là có thể làm việc tại Site mới.'
    ],
    keywords: ['doi site', 'chon nham', 'chuyen bep', 'co dinh site']
  }
];

export const TAB_QUICK_GUIDES: Record<string, TabQuickGuide> = {
  'fnb-chain': {
    tabId: 'fnb-chain',
    title: 'Toàn Chuỗi & Xếp Hạng',
    goal: 'Xem nhanh doanh thu, EBITDA, Food Cost và thứ hạng của tất cả điểm bán.',
    steps: [
      'Chọn Khoảng ngày hoặc kỳ tháng trên thanh lọc chung phía trên.',
      'Bấm "Đồng bộ số liệu" nếu muốn cập nhật dữ liệu mới nhất vào bảng tổng hợp.',
      'Theo dõi KPI toàn chuỗi và so sánh hiệu quả giữa các điểm bán.'
    ],
    result: 'Nắm tổng quan hiệu quả vận hành toàn hệ thống trên 1 màn hình.',
    trackId: 'accounting'
  },
  'fnb-pl': {
    tabId: 'fnb-pl',
    title: 'Báo Cáo P&L Điểm Bán',
    goal: 'Theo dõi lãi lỗ, Prime Cost và định mức chi phí vận hành của từng điểm bán.',
    steps: [
      'Chọn Điểm bán (hoặc Tất cả điểm bán) và Khoảng ngày ở thanh trên cùng.',
      'Rà soát từng nhóm doanh thu, giá vốn nguyên liệu, chi phí nhân sự và biên EBITDA.'
    ],
    result: 'Đánh giá nhanh tình hình lãi lỗ và phát hiện hạng mục chi phí vượt định mức.',
    trackId: 'accounting'
  },
  'fnb-pos': {
    tabId: 'fnb-pos',
    title: 'Doanh Thu POS & Bán Lẻ',
    goal: 'Tra cứu hóa đơn POS, doanh thu theo khung giờ và cơ cấu thanh toán.',
    steps: [
      'Chọn Điểm bán và Khoảng ngày trên thanh trên cùng.',
      'Kiểm tra biểu đồ giờ cao điểm và danh sách hóa đơn phát sinh.'
    ],
    result: 'Đối chiếu doanh thu bán lẻ theo ngày/ca chính xác.',
    trackId: 'accounting'
  },
  'wh-dashboard': {
    tabId: 'wh-dashboard',
    title: 'Tổng Quan Kho Vận',
    goal: 'Theo dõi nhanh biến động nhập – xuất – tồn và cảnh báo kho quan trọng.',
    steps: [
      'Chọn Site và Khoảng ngày cần xem trên thanh trên cùng.',
      'Xem biểu đồ nhập/xuất và bấm thẳng vào các cảnh báo ROP / FEFO để xử lý.'
    ],
    result: 'Kiểm soát sức khỏe tồn kho toàn chuỗi trong vài giây.',
    trackId: 'wms-warehouse'
  },
  'fnb-counts': {
    tabId: 'fnb-counts',
    title: 'Kiểm Kê Hằng Ngày',
    goal: 'Nhập số lượng thực kiểm ngoài kho để đối soát chênh lệch hằng ngày.',
    steps: [
      'Chọn Loại kiểm kê (Hằng ngày / Định kỳ) và kiểm tra đúng Site đang chọn.',
      'Nhập số thực tế vào từng dòng (bấm Enter để nhảy nhanh xuống dòng kế tiếp).',
      'Kiểm tra cột chênh lệch → bấm Lưu phiếu kiểm kê.'
    ],
    result: 'Phiếu kiểm kê được ghi nhận và lưu lịch sử đối chiếu.',
    trackId: 'site-ops'
  },
  'fnb-receipts': {
    tabId: 'fnb-receipts',
    title: 'Nhập Kho Tại Site',
    goal: 'Ghi nhận hàng nhập từ đơn PO Kho Tổng hoặc nhập lẻ trực tiếp từ NCC.',
    steps: [
      'Nhập theo PO: Chọn đơn PO ở bảng trên → bấm nhập → kiểm tra SL thực nhận, Số lô, HSD → Lưu.',
      'Nhập lẻ NCC: Bấm nút tạo phiếu nhập tay → chọn NCC, thêm mặt hàng, SL & HSD → Lưu.'
    ],
    result: 'Tồn kho thực tế tại site tự động cộng tăng theo đúng lô và hạn dùng.',
    trackId: 'site-ops'
  },
  'fnb-kitchen-issue': {
    tabId: 'fnb-kitchen-issue',
    title: 'Xuất Kho Sử Dụng',
    goal: 'Xuất nguyên liệu phục vụ bếp theo ca và tự động trừ tồn kho thực tế.',
    steps: [
      'Tìm mặt hàng cần xuất và nhập số lượng xuất dùng.',
      'Rà soát lại danh sách ở phiếu tóm tắt phía dưới → bấm xác nhận xuất kho.'
    ],
    result: 'Phiếu xuất được lưu, trừ tồn ngay và sẵn sàng in phiếu khi cần.',
    trackId: 'site-ops'
  },
  'fnb-waste': {
    tabId: 'fnb-waste',
    title: 'Hủy Hàng & Hao Hụt',
    goal: 'Ghi nhận hàng hỏng, quá hạn sử dụng và giảm tồn kho minh bạch.',
    steps: [
      'Chọn mặt hàng có tồn > 0 bị hỏng hoặc quá hạn.',
      'Nhập số lượng hủy và chọn đúng Lý do hủy → bấm Xác nhận.'
    ],
    result: 'Tồn kho giảm tương ứng và lưu đầy đủ lý do vào nhật ký hao hụt.',
    trackId: 'site-ops'
  },
  'wh-stock': {
    tabId: 'wh-stock',
    title: 'Hạn Dùng & Xuất FEFO',
    goal: 'Kiểm soát lô cận date và ưu tiên xuất hàng hết hạn trước.',
    steps: [
      'Lọc theo trạng thái cận date / quá hạn để xác định các lô cần ưu tiên.',
      'Điều phối xuất kho theo đúng số lô FEFO hiển thị trên bảng.'
    ],
    result: 'Hạn chế tối đa hao hụt do quá hạn sử dụng.',
    trackId: 'wms-warehouse'
  },
  'wh-reorder': {
    tabId: 'wh-reorder',
    title: 'Cảnh Báo Tồn ROP',
    goal: 'Phát hiện các vật tư chạm điểm đặt hàng an toàn để đặt bổ sung kịp thời.',
    steps: [
      'Xem danh sách mặt hàng có tồn hiện tại dưới ngưỡng ROP.',
      'Lập kế hoạch đặt bổ sung hoặc điều chuyển cho các mã cảnh báo ưu tiên.'
    ],
    result: 'Đảm bảo nguồn nguyên liệu liên tục, tránh đứt hàng tại bếp.',
    trackId: 'wms-warehouse'
  },
  'wh-leadtime': {
    tabId: 'wh-leadtime',
    title: 'Lead Time & NCC',
    goal: 'Đánh giá thời gian và độ trễ giao hàng của từng nhà cung cấp.',
    steps: [
      'Chọn Khoảng ngày muốn phân tích ở thanh trên cùng.',
      'Kiểm tra các nhà cung cấp thường giao trễ để điều chỉnh lịch đặt hàng.'
    ],
    result: 'Chủ động kế hoạch nhập hàng và đánh giá chất lượng NCC.',
    trackId: 'wms-warehouse'
  },
  'wh-posap': {
    tabId: 'wh-posap',
    title: 'Tồn Kho & Quản Lý Lô',
    goal: 'Tra cứu số lượng nhập từ PO (SAP / MISA), thẻ kho xuất nhập và chi tiết từng lô hàng.',
    steps: [
      'Tìm theo mã hàng / tên sản phẩm hoặc chọn mục con thẻ kho – quản lý lô.',
      'Đối chiếu số lượng đã nhập với chứng từ giao nhận thực tế.'
    ],
    result: 'Minh bạch tồn kho theo từng lô và lịch sử nhập xuất.',
    trackId: 'wms-warehouse'
  },
  'portal-voucher': {
    tabId: 'portal-voucher',
    title: 'Tải Lên Chứng Từ & Tra Cứu',
    goal: 'Upload chứng từ kèm ảnh/PDF, chuyển tiếp thẳng lên Group Teams và tra cứu chứng từ.',
    steps: [
      'Mục "Tải lên chứng từ": Chọn Loại chứng từ, Ngày xuất/nhận, đính kèm ảnh/PDF (tối đa 20MB/file), kiểm tra tích "Chuyển tiếp chứng từ lên Group Microsoft Teams" → bấm "Lưu & chuyển tiếp".',
      'Hoặc dùng Import Excel hàng loạt bằng nút "Tải template Excel" → "Chọn file & import".',
      'Mục "Tra cứu chứng từ": Chuyển sang mục con bên cạnh để lọc theo loại/trạng thái ảnh, xem trực tiếp file hoặc bấm "Xuất Excel".'
    ],
    result: 'Chứng từ được lưu tập trung, xem lại nhanh và tự động gửi sang kênh Teams của site.',
    trackId: 'accounting'
  },
  'portal-order': {
    tabId: 'portal-order',
    title: 'Đặt Hàng Vật Tư & Lịch Sử Đặt Hàng',
    goal: 'Tạo đơn đặt hàng trong hạn mức ngân sách tháng và theo dõi hành trình đơn.',
    steps: [
      'Mục "Đặt hàng vật tư": Chọn Nguồn cung ứng & Tháng áp dụng → nhập SL đặt → kiểm tra ngân sách còn lại → bấm "Xác Nhận Gửi Đơn Hàng".',
      'Mục "Lịch sử đặt hàng": Chuyển sang mục con bên cạnh để xem trạng thái duyệt, hành trình giao nhận hoặc cập nhật đơn.'
    ],
    result: 'Đơn hàng được gửi đúng định mức và theo dõi trọn vòng đời trong cùng 1 tab.',
    trackId: 'site-ops'
  },
  'portal-baocao': {
    tabId: 'portal-baocao',
    title: 'Báo Cáo Suất Ăn Ca & Biên Bản Nghiệm Thu',
    goal: 'Ghi nhận sản lượng suất ăn theo ca và lập/upload biên bản nghiệm thu có chữ ký.',
    steps: [
      'Mục "Báo cáo suất ăn ca": Chọn Ca báo cáo, nhập số lượng suất ăn, chấm công nhân sự và ghi chú → bấm gửi báo cáo.',
      'Mục "Biên bản nghiệm thu suất ăn": Điền thông tin & số suất → In hoặc Tải bản cứng mang ký tên, đóng dấu → sau đó tải bản cứng đã ký lên lại.'
    ],
    result: 'Sản lượng suất ăn và biên bản ký nhận được lưu đầy đủ theo từng ca/ngày.',
    trackId: 'site-ops'
  },
  'portal-kiemke': {
    tabId: 'portal-kiemke',
    title: 'Kiểm Kê Tồn Kho Kỳ',
    goal: 'Đối soát tồn kho cuối kỳ giữa sổ sách hệ thống (SAP / MISA) và số lượng kiểm đếm thực tế.',
    steps: [
      'Chọn ngày SAP / kỳ kiểm kê và lọc theo ngành hàng.',
      'Nhập số lượng thực kiểm (hoặc Import file Excel) → kiểm tra chênh lệch → bấm Lưu.'
    ],
    result: 'Hoàn tất biên bản cân chỉnh tồn kho kỳ nhanh chóng, chính xác.',
    trackId: 'wms-warehouse'
  },
  'ops-tasks': {
    tabId: 'ops-tasks',
    title: 'Giao Việc & Điều Phối Site',
    goal: 'Tiếp nhận công việc được giao, làm theo checklist và nộp kết quả minh chứng.',
    steps: [
      'Bấm "Tiếp nhận việc" (hoặc "Xem chi tiết") trên công việc được giao.',
      'Nếu có nút "Mở tab làm việc ↗", bấm để đi thẳng đến màn hình cần thao tác.',
      'Hoàn thành xong, quay lại điền Ghi chú kết quả, đính kèm ảnh/file minh chứng → bấm "Nộp kết quả duyệt".'
    ],
    result: 'Công việc được theo dõi minh bạch từ lúc giao đến lúc nghiệm thu.',
    trackId: 'site-ops'
  },
  'fnb-sites': {
    tabId: 'fnb-sites',
    title: 'Danh mục Site SACN',
    goal: 'Xem và quản lý thông tin mã site, vùng miền và cấu hình điểm bán.',
    steps: [
      'Tra cứu nhanh mã site (K001–K505, R515, K800...) và vùng miền trực thuộc.',
      'Admin có thể cập nhật thông tin cấu hình của từng điểm bán khi cần.'
    ],
    result: 'Dữ liệu danh mục điểm bán đồng bộ trên toàn hệ thống.',
    trackId: 'admin'
  },
  'hr-employees': {
    tabId: 'hr-employees',
    title: 'Quản Lý Nhân Sự',
    goal: 'Tra cứu hồ sơ nhân sự, chức danh, điểm làm việc và theo dõi chấm công / chi phí nhân công.',
    steps: [
      'Lọc theo Site đang chọn ở thanh trên cùng hoặc tìm theo tên nhân viên.',
      'Cập nhật thông tin hồ sơ, chấm công và bảng chi phí nhân sự theo phân quyền.'
    ],
    result: 'Quản lý tập trung nhân sự và định biên tại từng điểm bán.',
    trackId: 'site-ops'
  },
  'user-matrix': {
    tabId: 'user-matrix',
    title: 'Phân Quyền User Matrix',
    goal: 'Cấp hoặc thu hồi quyền truy cập từng tab, quyền Xem/Tạo/Sửa/Xóa và quyền Xem Giá.',
    steps: [
      'Tìm và chọn tài khoản nhân viên cần phân quyền.',
      'Bật/tắt các tab được phép vào, tích chi tiết Xem / Tạo / Sửa / Xóa và quyền Xem Giá & Thành Tiền.',
      'Bấm Lưu thay đổi để áp dụng ngay cho nhân viên.'
    ],
    result: 'Mỗi nhân viên chỉ nhìn thấy đúng chức năng và dữ liệu thuộc trách nhiệm của mình.',
    trackId: 'admin'
  },
  'sys-config': {
    tabId: 'sys-config',
    title: 'Cấu Hình Hệ Thống',
    goal: 'Thiết lập kết nối kênh Microsoft Teams theo site, Webhook tự động và tham số hệ thống.',
    steps: [
      'Chọn mục cấu hình tương ứng (Group Microsoft Teams, Webhook chuyển tiếp, tùy chọn mặc định tích gửi lên Teams...).',
      'Cập nhật cấu hình và bấm Lưu để áp dụng đồng bộ trên toàn webapp.'
    ],
    result: 'Hệ thống vận hành theo đúng quy chuẩn quản trị đã thiết lập.',
    trackId: 'admin'
  }
};

let _activeHelpTrack: string = 'start-5min';
let _helpSearchQuery: string = '';

function getActiveTabId(): string {
  const activePanel = document.querySelector('.tab-panel.active');
  if (activePanel && activePanel.id) return activePanel.id;
  try {
    return localStorage.getItem('orbit_active_tab') || 'fnb-chain';
  } catch {
    return 'fnb-chain';
  }
}

function normalizeSearch(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function getDefaultTrackForUser(): string {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const role = String(w.gCurrentUser?.role || '').toUpperCase();
  const activeTab = getActiveTabId();
  if (TAB_QUICK_GUIDES[activeTab]?.trackId) {
    return TAB_QUICK_GUIDES[activeTab].trackId;
  }
  if (role === 'ADMIN') return 'admin';
  if (role === 'KE_TOAN') return 'accounting';
  if (role === 'KHO_TRUONG') return 'wms-warehouse';
  if (role === 'BEP_TRUONG' || role === 'NHAN_VIEN') return 'site-ops';
  return 'start-5min';
}

export function buildOnboardingMarkdown(): string {
  const lines: string[] = [
    '# Hướng dẫn sử dụng A.Kitchen Ops',
    '',
    '> Địa chỉ truy cập: **https://ops.akitchen.site**',
    '> Tài liệu được chia theo **5 lộ trình ngắn theo vai trò thực tế** cùng mục **Câu hỏi thường gặp (FAQ)** để nhân viên mới đọc đúng phần việc của mình và thao tác ngay trong 5 phút.',
    '',
    '---',
    ''
  ];

  HELP_TRACKS.forEach((track, tIdx) => {
    lines.push(`## Phần ${tIdx + 1}: ${track.label}`);
    lines.push(`*Đối tượng: ${track.audience} · Thời lượng đọc: ${track.duration}*`);
    lines.push('');
    lines.push(track.summary);
    lines.push('');

    track.steps.forEach((step, sIdx) => {
      lines.push(`### ${tIdx + 1}.${sIdx + 1}. ${step.title}`);
      lines.push(`- **Mục tiêu:** ${step.goal}`);
      lines.push(`- **Bấm ở đâu:** ${step.where}`);
      lines.push('- **Thao tác / Điền thông tin:**');
      step.inputs.forEach(inp => {
        lines.push(`  - ${inp}`);
      });
      lines.push(`- **Kết quả:** ${step.result}`);
      if (step.tip) {
        lines.push(`- **Lưu ý:** ${step.tip}`);
      }
      lines.push('');
    });
  });

  lines.push('---');
  lines.push('');
  lines.push('## Phần 6: Câu hỏi thường gặp (Xử lý nhanh khi gặp vướng)');
  lines.push('');
  HELP_FAQS.forEach((faq, idx) => {
    lines.push(`### ${idx + 1}. ${faq.question}`);
    lines.push(`- **Nguyên nhân:** ${faq.cause}`);
    lines.push('- **Cách xử lý:**');
    faq.solution.forEach(s => {
      lines.push(`  - ${s}`);
    });
    lines.push('');
  });

  return lines.join('\n');
}

function buildPrintableGuideHtml(): string {
  const trackSections = HELP_TRACKS.map((track, tIdx) => {
    const stepsHtml = track.steps.map((step, sIdx) => `
      <div class="step">
        <h3>${tIdx + 1}.${sIdx + 1}. ${escapeHtml(step.title)}</h3>
        <div class="meta-row"><strong>Mục tiêu:</strong> ${escapeHtml(step.goal)}</div>
        <div class="meta-row"><strong>Bấm ở đâu:</strong> ${escapeHtml(step.where)}</div>
        <div class="meta-row"><strong>Thao tác:</strong>
          <ul>
            ${step.inputs.map(i => `<li>${escapeHtml(i)}</li>`).join('')}
          </ul>
        </div>
        <div class="meta-row"><strong>Kết quả:</strong> ${escapeHtml(step.result)}</div>
        ${step.tip ? `<div class="tip"><strong>Lưu ý:</strong> ${escapeHtml(step.tip)}</div>` : ''}
      </div>
    `).join('');

    return `
      <section class="chapter">
        <h2>Phần ${tIdx + 1}: ${escapeHtml(track.label)}</h2>
        <p class="chapter-meta">Đối tượng: ${escapeHtml(track.audience)} &middot; ${escapeHtml(track.duration)}</p>
        <p class="chapter-summary">${escapeHtml(track.summary)}</p>
        ${stepsHtml}
      </section>
    `;
  }).join('');

  const faqHtml = HELP_FAQS.map((faq, idx) => `
    <div class="step">
      <h3>${idx + 1}. ${escapeHtml(faq.question)}</h3>
      <div class="meta-row"><strong>Nguyên nhân:</strong> ${escapeHtml(faq.cause)}</div>
      <div class="meta-row"><strong>Cách xử lý:</strong>
        <ul>
          ${faq.solution.map(s => `<li>${escapeHtml(s)}</li>`).join('')}
        </ul>
      </div>
    </div>
  `).join('');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Hướng dẫn sử dụng A.Kitchen Ops</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
      color: #111827;
      line-height: 1.55;
      font-size: 12.5px;
      margin: 0;
      padding: 0;
    }
    .doc-header {
      border-bottom: 2px solid #19723C;
      padding-bottom: 12px;
      margin-bottom: 18px;
    }
    .doc-header h1 {
      margin: 0 0 4px 0;
      font-size: 20px;
      color: #111827;
    }
    .doc-header p {
      margin: 0;
      color: #4b5563;
      font-size: 12px;
    }
    .chapter { margin-bottom: 22px; page-break-inside: auto; }
    .chapter h2 {
      font-size: 15px;
      color: #19723C;
      margin: 0 0 4px 0;
      padding-bottom: 4px;
      border-bottom: 1px solid #e5e7eb;
    }
    .chapter-meta { font-size: 11px; color: #6b7280; margin: 0 0 6px 0; }
    .chapter-summary { margin: 0 0 12px 0; color: #374151; }
    .step {
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 10px 12px;
      margin-bottom: 10px;
      page-break-inside: avoid;
    }
    .step h3 { margin: 0 0 6px 0; font-size: 13px; color: #111827; }
    .meta-row { margin-bottom: 4px; }
    .meta-row ul { margin: 4px 0 4px 18px; padding: 0; }
    .meta-row li { margin-bottom: 2px; }
    .tip {
      margin-top: 6px;
      padding: 6px 8px;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      color: #374151;
      font-size: 11.5px;
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <h1>Tài liệu hướng dẫn sử dụng A.Kitchen Ops</h1>
    <p>Địa chỉ truy cập: https://ops.akitchen.site &middot; Hướng dẫn thao tác chuẩn theo vai trò</p>
  </div>
  ${trackSections}
  <section class="chapter">
    <h2>Phần 6: Câu hỏi thường gặp (Xử lý nhanh khi gặp vướng)</h2>
    ${faqHtml}
  </section>
</body>
</html>`;
}

export interface RenderHelpGuideOptions {
  isStandalone?: boolean;
  checkedSteps?: Record<string, boolean>;
  activeTabId?: string;
}

export function getHelpGuideNewTabUrl(): string {
  const params = new URLSearchParams();
  if (_activeHelpTrack) params.set('track', _activeHelpTrack);
  if (_helpSearchQuery.trim()) params.set('q', _helpSearchQuery.trim());
  const activeTab = getActiveTabId();
  if (activeTab) params.set('tab', activeTab);
  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  params.set('theme', isDark ? 'dark' : 'light');
  const qs = params.toString();
  return qs ? `/huong-dan.html?${qs}` : '/huong-dan.html';
}

export function syncHelpGuideNewTabHref(anchorEl?: HTMLAnchorElement | null): void {
  const el = anchorEl || (document.getElementById('helpGuideOpenNewTabLink') as HTMLAnchorElement | null);
  if (!el) return;
  el.href = getHelpGuideNewTabUrl();
}

export function scrollToGuideStep(stepId: string): void {
  if (!stepId) return;
  const target = document.getElementById(`guide-step-${stepId}`);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export function renderContextualQuickCard(opts: RenderHelpGuideOptions = {}): string {
  const activeTab = opts.activeTabId || getActiveTabId();
  const guide = TAB_QUICK_GUIDES[activeTab];
  const isStandalone = Boolean(opts.isStandalone);
  const newTabUrl = escapeHtml(getHelpGuideNewTabUrl());

  if (!guide) {
    if (isStandalone) return '';
    return `
      <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div class="space-y-1 min-w-0">
          <div class="text-xs font-semibold text-brand-600 dark:text-brand-400">Hướng dẫn tương tác trực tiếp</div>
          <div class="text-base font-bold text-gray-900 dark:text-white">Hiển thị popup chỉ từng bước ngay dưới từng trường thông tin</div>
          <p class="text-xs sm:text-sm text-gray-500 dark:text-gray-400">Hoặc mở tài liệu này sang tab trình duyệt riêng để vừa xem vừa thao tác song song.</p>
        </div>
        <div class="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
          <button type="button" onclick="startCurrentScreenTour()" class="w-full sm:w-auto justify-center min-h-[40px] px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors sm:whitespace-nowrap text-center">
            <i data-lucide="mouse-pointer-click" class="w-4 h-4 shrink-0"></i>
            <span>Chỉ từng bước trên màn hình này</span>
          </button>
          <button type="button" onclick="startFirstLoginTour()" class="w-full sm:w-auto justify-center min-h-[40px] px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-200 flex items-center sm:whitespace-nowrap text-center transition-colors">
            Làm quen lần đầu
          </button>
        </div>
      </div>
    `;
  }

  return `
    <div class="rounded-2xl border border-brand-200/80 dark:border-brand-900/60 bg-white dark:bg-gray-900 p-5 sm:p-6 space-y-4">
      <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div class="space-y-1 min-w-0 flex-1">
          <div class="text-xs font-semibold text-brand-600 dark:text-brand-400">
            ${isStandalone ? 'Màn hình bạn đang thao tác ở tab chính' : 'Hướng dẫn nhanh cho màn hình bạn đang mở'}
          </div>
          <h3 class="text-base sm:text-lg font-bold text-gray-900 dark:text-white leading-snug">${escapeHtml(guide.title)}</h3>
          <p class="text-xs sm:text-sm text-gray-600 dark:text-gray-400 leading-relaxed">${escapeHtml(guide.goal)}</p>
        </div>
        ${isStandalone ? '' : `
          <div class="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto shrink-0">
            <button type="button" onclick="startCurrentScreenTour()" class="w-full sm:w-auto justify-center min-h-[40px] px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors sm:whitespace-nowrap text-center">
              <i data-lucide="mouse-pointer-click" class="w-4 h-4 shrink-0"></i>
              <span>Chỉ từng bước trên màn hình này</span>
            </button>
            <button type="button" onclick="startFirstLoginTour()" class="w-full sm:w-auto justify-center min-h-[40px] px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-200 flex items-center sm:whitespace-nowrap text-center transition-colors">
              Làm quen lần đầu
            </button>
            <a href="${newTabUrl}" target="_blank" rel="noopener noreferrer" onclick="syncHelpGuideNewTabHref(this)" class="w-full sm:w-auto justify-center min-h-[40px] px-3.5 py-2 rounded-xl border border-brand-200 dark:border-brand-800 bg-brand-50/70 dark:bg-brand-950/40 hover:bg-brand-100 dark:hover:bg-brand-900/50 text-xs sm:text-sm font-semibold text-brand-700 dark:text-brand-300 flex items-center gap-1.5 sm:whitespace-nowrap text-center transition-colors">
              <i data-lucide="external-link" class="w-4 h-4 shrink-0"></i>
              <span>Mở tab mới</span>
            </a>
          </div>
        `}
      </div>
      <ol class="divide-y divide-gray-100 dark:divide-gray-800 border-t border-gray-100 dark:border-gray-800">
        ${guide.steps.map((s, idx) => `
          <li class="py-3 flex items-start gap-3 text-sm text-gray-800 dark:text-gray-200 leading-relaxed">
            <span class="font-mono tabular-nums text-xs font-bold text-brand-600 dark:text-brand-400 mt-0.5 shrink-0">Bước ${idx + 1}</span>
            <span class="flex-1 min-w-0">${escapeHtml(s)}</span>
          </li>
        `).join('')}
      </ol>
      <div class="pt-3 border-t border-gray-100 dark:border-gray-800 flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
        <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"></i>
        <span><strong class="text-emerald-700 dark:text-emerald-400">Kết quả:</strong> ${escapeHtml(guide.result)}</span>
      </div>
    </div>
  `;
}

export function renderStepCardHtml(step: GuideStepItem, indexNumber: number, opts: RenderHelpGuideOptions = {}): string {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const isStandalone = Boolean(opts.isStandalone);
  const isDone = Boolean(opts.checkedSteps && opts.checkedSteps[step.id]);
  const canJump = !isStandalone && Boolean(
    step.targetTab &&
    (typeof w.canAccessTab !== 'function' || w.canAccessTab(step.targetTab))
  );

  const indexStr = String(indexNumber).padStart(2, '0');
  const cardBorder = isDone
    ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/20 dark:bg-emerald-950/10'
    : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900';

  return `
    <article id="guide-step-${escapeHtml(step.id)}" class="rounded-2xl border ${cardBorder} p-5 sm:p-6 space-y-4 scroll-mt-6 transition-colors">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex items-start gap-3.5 min-w-0 flex-1">
          <div class="w-9 h-9 rounded-xl ${isDone ? 'bg-emerald-600 text-white' : 'bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200/80 dark:border-brand-800/70'} flex items-center justify-center font-mono tabular-nums text-sm font-bold shrink-0 mt-0.5">
            ${isDone ? '<i data-lucide="check" class="w-4 h-4"></i>' : escapeHtml(indexStr)}
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-0.5">Mục ${indexNumber}</div>
            <h4 class="text-base sm:text-[17px] font-bold text-gray-900 dark:text-white leading-snug">${escapeHtml(step.title)}</h4>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${isStandalone ? `
            <button type="button" onclick="toggleGuideStepDone('${escapeHtml(step.id)}')" class="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              isDone
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'
            }">
              <i data-lucide="${isDone ? 'check-square' : 'square'}" class="w-4 h-4 shrink-0"></i>
              <span>${isDone ? 'Đã làm xong' : 'Đánh dấu đã xong'}</span>
            </button>
          ` : ''}
          ${canJump ? `
            <button type="button" onclick="openHelpTargetTab('${escapeHtml(step.targetTab || '')}')" class="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs sm:text-sm font-semibold text-brand-600 dark:text-brand-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5">
              <span>Mở màn hình</span>
              <i data-lucide="arrow-up-right" class="w-4 h-4"></i>
            </button>
          ` : ''}
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 py-3.5 border-y border-gray-100 dark:border-gray-800">
        <div class="space-y-1">
          <div class="text-xs font-semibold text-gray-500 dark:text-gray-400">Mục tiêu</div>
          <p class="text-sm text-gray-800 dark:text-gray-200 leading-relaxed">${escapeHtml(step.goal)}</p>
        </div>
        <div class="space-y-1">
          <div class="text-xs font-semibold text-gray-500 dark:text-gray-400">Bấm ở đâu</div>
          <p class="text-sm text-gray-800 dark:text-gray-200 leading-relaxed">${escapeHtml(step.where)}</p>
        </div>
      </div>

      <div class="space-y-2.5">
        <div class="text-xs font-semibold text-gray-500 dark:text-gray-400">Các bước thao tác (Điền / Làm)</div>
        <ol class="space-y-2.5">
          ${step.inputs.map((item, subIdx) => `
            <li class="flex items-start gap-3 text-sm text-gray-800 dark:text-gray-100 leading-relaxed">
              <span class="font-mono tabular-nums text-xs font-bold text-brand-600 dark:text-brand-400 mt-1 shrink-0 w-5 text-right">${subIdx + 1}.</span>
              <span class="flex-1 min-w-0">${escapeHtml(item)}</span>
            </li>
          `).join('')}
        </ol>
      </div>

      <div class="pt-3.5 border-t border-gray-100 dark:border-gray-800 space-y-2.5">
        <div class="flex items-start gap-2.5 text-sm leading-relaxed">
          <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"></i>
          <div class="text-gray-900 dark:text-white font-medium">
            <span class="font-semibold text-emerald-700 dark:text-emerald-400">Kết quả:</span> ${escapeHtml(step.result)}
          </div>
        </div>
        ${step.tip ? `
          <div class="flex items-start gap-2.5 text-xs sm:text-sm text-gray-700 dark:text-gray-300 leading-relaxed rounded-xl bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5">
            <i data-lucide="info" class="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"></i>
            <div><strong class="text-gray-900 dark:text-white">Lưu ý:</strong> ${escapeHtml(step.tip)}</div>
          </div>
        ` : ''}
      </div>
    </article>
  `;
}

export function renderFaqCardHtml(faq: FaqItem, idx: number): string {
  return `
    <article id="guide-step-${escapeHtml(faq.id)}" class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 sm:p-6 space-y-3.5 scroll-mt-6">
      <div class="flex items-start gap-3.5">
        <div class="w-9 h-9 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 flex items-center justify-center font-mono tabular-nums text-sm font-bold shrink-0">
          ${String(idx + 1).padStart(2, '0')}
        </div>
        <h4 class="text-base font-bold text-gray-900 dark:text-white leading-snug pt-1">${escapeHtml(faq.question)}</h4>
      </div>
      <div class="py-3 border-y border-gray-100 dark:border-gray-800 text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
        <strong class="text-gray-900 dark:text-white">Nguyên nhân:</strong> ${escapeHtml(faq.cause)}
      </div>
      <div class="space-y-2">
        <div class="text-xs font-semibold text-gray-500 dark:text-gray-400">Cách xử lý từng bước</div>
        <ol class="space-y-2">
          ${faq.solution.map((s, subIdx) => `
            <li class="flex items-start gap-3 text-sm text-gray-800 dark:text-gray-100 leading-relaxed">
              <span class="font-mono tabular-nums text-xs font-bold text-brand-600 dark:text-brand-400 mt-1 shrink-0 w-5 text-right">${subIdx + 1}.</span>
              <span class="flex-1 min-w-0">${escapeHtml(s)}</span>
            </li>
          `).join('')}
        </ol>
      </div>
    </article>
  `;
}

export function renderTrackJumpIndex(track: GuideTrack, checkedSteps?: Record<string, boolean>): string {
  if (!track.steps || track.steps.length < 2) return '';
  return `
    <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-2.5">
      <div class="text-xs font-semibold text-gray-500 dark:text-gray-400">Mục lục nhanh — bấm để nhảy tới bước cần xem</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        ${track.steps.map((s, i) => {
          const done = Boolean(checkedSteps && checkedSteps[s.id]);
          return `
            <button type="button" onclick="scrollToGuideStep('${escapeHtml(s.id)}')" class="text-left px-3 py-2 rounded-xl border border-gray-200/80 dark:border-gray-800 hover:border-brand-400 dark:hover:border-brand-700 hover:bg-brand-50/40 dark:hover:bg-brand-950/25 transition-colors flex items-center gap-2.5 min-w-0">
              <span class="font-mono tabular-nums text-xs font-bold ${done ? 'text-emerald-600 dark:text-emerald-400' : 'text-brand-600 dark:text-brand-400'} shrink-0">${String(i + 1).padStart(2, '0')}.</span>
              <span class="text-xs sm:text-sm font-medium text-gray-800 dark:text-gray-200 truncate">${escapeHtml(s.title)}</span>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

export function renderHelpGuideIntoDom(
  navEl: HTMLElement | null,
  contentEl: HTMLElement | null,
  activeTrack: string,
  searchQuery: string,
  opts: RenderHelpGuideOptions = {}
): void {
  if (!navEl || !contentEl) return;

  const navItems: Array<{ id: string; label: string; shortLabel: string; icon: string; meta: string }> = [
    ...HELP_TRACKS.map(t => ({
      id: t.id,
      label: t.label,
      shortLabel: t.shortLabel,
      icon: t.icon,
      meta: `${t.steps.length} mục`
    })),
    {
      id: 'faq',
      label: 'Câu hỏi thường gặp',
      shortLabel: 'FAQ xử lý nhanh',
      icon: 'help-circle',
      meta: `${HELP_FAQS.length} câu`
    }
  ];

  navEl.innerHTML = navItems.map(item => {
    const active = !searchQuery.trim() && activeTrack === item.id;
    const cls = active
      ? 'bg-brand-500 text-white font-semibold'
      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 font-medium';
    const metaCls = active ? 'text-white/80' : 'text-gray-400 dark:text-gray-500';
    return `
      <button type="button" onclick="selectHelpGuideTrack('${item.id}')" class="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm transition-colors whitespace-nowrap lg:w-full text-left shrink-0 ${cls}">
        <span class="flex items-center gap-2.5 min-w-0">
          <i data-lucide="${item.icon}" class="w-4 h-4 shrink-0"></i>
          <span class="truncate">${escapeHtml(item.shortLabel)}</span>
        </span>
        <span class="hidden lg:inline font-mono tabular-nums text-xs shrink-0 ${metaCls}">${escapeHtml(item.meta)}</span>
      </button>
    `;
  }).join('');

  const q = normalizeSearch(searchQuery);

  if (q) {
    const matchedSteps: Array<{ trackLabel: string; step: GuideStepItem }> = [];
    HELP_TRACKS.forEach(track => {
      track.steps.forEach(step => {
        const hay = normalizeSearch([
          track.label,
          track.audience,
          step.title,
          step.goal,
          step.where,
          step.inputs.join(' '),
          step.result,
          step.tip || '',
          (step.keywords || []).join(' ')
        ].join(' '));
        if (hay.includes(q)) {
          matchedSteps.push({ trackLabel: track.label, step });
        }
      });
    });

    const matchedFaqs = HELP_FAQS.filter(faq => {
      const hay = normalizeSearch([faq.question, faq.cause, faq.solution.join(' '), faq.keywords.join(' ')].join(' '));
      return hay.includes(q);
    });

    const total = matchedSteps.length + matchedFaqs.length;
    if (total === 0) {
      contentEl.innerHTML = `
        <div class="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center space-y-2.5">
          <p class="text-base font-semibold text-gray-800 dark:text-gray-200">Không tìm thấy hướng dẫn phù hợp với "${escapeHtml(searchQuery)}"</p>
          <p class="text-sm text-gray-500 dark:text-gray-400">Thử tìm bằng từ khóa ngắn hơn như: nhập kho, kiểm kê, đặt hàng, chứng từ, Teams, đổi site, đơn giá.</p>
          <button type="button" onclick="filterHelpGuide('');" class="mt-2 px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">Xóa từ khóa tìm kiếm</button>
        </div>
      `;
    } else {
      contentEl.innerHTML = `
        <div class="flex items-center justify-between gap-2 pb-1">
          <div class="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
            Tìm thấy <strong class="font-mono tabular-nums text-gray-900 dark:text-white">${total}</strong> mục hướng dẫn phù hợp
          </div>
          <button type="button" onclick="filterHelpGuide('');" class="text-xs sm:text-sm font-semibold text-brand-600 dark:text-brand-400 hover:underline">Xem theo lộ trình</button>
        </div>
        <div class="space-y-6">
          ${matchedSteps.map((m, i) => `
            <div class="space-y-1.5">
              <div class="text-xs font-medium text-gray-500 dark:text-gray-400 px-1">${escapeHtml(m.trackLabel)}</div>
              ${renderStepCardHtml(m.step, i + 1, opts)}
            </div>
          `).join('')}
          ${matchedFaqs.map((f, i) => renderFaqCardHtml(f, i)).join('')}
        </div>
      `;
    }
  } else if (activeTrack === 'faq') {
    contentEl.innerHTML = `
      ${renderContextualQuickCard(opts)}
      <div class="space-y-1.5 pt-1">
        <h3 class="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">Câu hỏi thường gặp — Xử lý nhanh khi gặp vướng</h3>
        <p class="text-sm text-gray-500 dark:text-gray-400">Giải đáp 5 tình huống phổ biến nhất khi mới sử dụng A.Kitchen Ops.</p>
      </div>
      <div class="space-y-6">
        ${HELP_FAQS.map((faq, idx) => renderFaqCardHtml(faq, idx)).join('')}
      </div>
    `;
  } else {
    const track = HELP_TRACKS.find(t => t.id === activeTrack) || HELP_TRACKS[0];
    contentEl.innerHTML = `
      ${renderContextualQuickCard(opts)}
      <div class="space-y-1.5 pt-1">
        <div class="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
          <span>${escapeHtml(track.audience)}</span>
          <span aria-hidden="true"> &middot; </span>
          <span>${escapeHtml(track.duration)}</span>
        </div>
        <h3 class="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">${escapeHtml(track.label)}</h3>
        <p class="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">${escapeHtml(track.summary)}</p>
      </div>
      ${renderTrackJumpIndex(track, opts.checkedSteps)}
      <div class="space-y-6">
        ${track.steps.map((step, idx) => renderStepCardHtml(step, idx + 1, opts)).join('')}
      </div>
    `;
  }
}

export function renderHelpGuideBody(): void {
  const navEl = document.getElementById('helpGuideTrackNav');
  const contentEl = document.getElementById('helpGuideContent');
  if (!navEl || !contentEl) return;

  renderHelpGuideIntoDom(navEl, contentEl, _activeHelpTrack, _helpSearchQuery, { isStandalone: false });
  syncHelpGuideNewTabHref();

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    const modal = document.getElementById('helpGuideModal');
    if (modal) lucide.createIcons({ root: modal });
  }
}

export function openHelpGuideModal(initialTrack?: string): void {
  const modal = document.getElementById('helpGuideModal');
  if (!modal) return;

  _helpSearchQuery = '';
  const searchInput = document.getElementById('helpGuideSearchInput') as HTMLInputElement | null;
  if (searchInput) searchInput.value = '';

  _activeHelpTrack = initialTrack || getDefaultTrackForUser();
  renderHelpGuideBody();

  modal.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');

  const scrollPane = document.getElementById('helpGuideScrollPane');
  if (scrollPane) scrollPane.scrollTop = 0;
}

export function closeHelpGuideModal(): void {
  const modal = document.getElementById('helpGuideModal');
  if (!modal) return;
  modal.classList.add('hidden');
  document.body.classList.remove('overflow-hidden');
}

export function selectHelpGuideTrack(trackId: string): void {
  _activeHelpTrack = trackId;
  _helpSearchQuery = '';
  const searchInput = document.getElementById('helpGuideSearchInput') as HTMLInputElement | null;
  if (searchInput) searchInput.value = '';
  renderHelpGuideBody();

  const scrollPane = document.getElementById('helpGuideScrollPane');
  if (scrollPane) scrollPane.scrollTop = 0;
}

export function filterHelpGuide(query: string): void {
  _helpSearchQuery = query || '';
  const searchInput = document.getElementById('helpGuideSearchInput') as HTMLInputElement | null;
  if (searchInput && searchInput.value !== _helpSearchQuery) {
    searchInput.value = _helpSearchQuery;
  }
  renderHelpGuideBody();
}

export function openHelpTargetTab(tabId: string): void {
  if (!tabId) return;
  closeHelpGuideModal();
  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.switchTab === 'function') {
    w.switchTab(tabId);
  }
}

export function downloadHelpGuideMarkdown(): void {
  const md = buildOnboardingMarkdown();
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Huong_Dan_Su_Dung_AKitchen_Ops.md';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const w = typeof window !== 'undefined' ? (window as any) : {};
  if (typeof w.showToast === 'function') {
    w.showToast('Đã tải tài liệu Markdown hướng dẫn sử dụng!');
  }
}

export async function copyHelpGuideMarkdown(): Promise<void> {
  const md = buildOnboardingMarkdown();
  const w = typeof window !== 'undefined' ? (window as any) : {};
  try {
    await navigator.clipboard.writeText(md);
    if (typeof w.showToast === 'function') {
      w.showToast('Đã sao chép toàn bộ nội dung Markdown để dán vào Notion / Teams / Zalo!');
    }
  } catch {
    downloadHelpGuideMarkdown();
  }
}

export function printHelpGuidePdf(): void {
  const html = buildPrintableGuideHtml();
  const existing = document.getElementById('helpGuidePrintFrame') as HTMLIFrameElement | null;
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'helpGuidePrintFrame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      downloadHelpGuideMarkdown();
    }
    setTimeout(() => {
      iframe.remove();
    }, 60000);
  };
  iframe.srcdoc = html;
}
