import type { PortalOrderItem } from './types';
import { getAppItems, renderOrderTable, calcBudget } from './order-table';
import { loadQuota, submitOrder } from './order-actions';
import { fmtVND, fmtNum, safeEscapeHtml } from './helpers';

declare const XLSX: any;
declare const ExcelJS: any;
declare const lucide: any;
declare function showToast(msg: string, type?: string): void;
declare function openGeneralModal(title: string, html: string): void;
declare function closeGeneralModal(): void;

interface MatchedImportRow {
  item: PortalOrderItem;
  qty: number;
  prevQty: number;
  rowCount: number;
}

interface UnmatchedImportRow {
  rowNum: number;
  rawCode: string;
  rawName: string;
  qty: number;
}

interface PendingOrderImportState {
  fileName: string;
  matched: MatchedImportRow[];
  unmatched: UnmatchedImportRow[];
}

let gPendingOrderImport: PendingOrderImportState | null = null;

function normalizeHeaderText(val: any): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
}

function parseImportQty(val: any): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const raw = String(val ?? '').trim();
  if (!raw) return 0;
  // Remove spaces and currency/unit noise if any
  let cleaned = raw.replace(/\s+/g, '');
  // If both comma and dot exist, assume comma is thousand separator (e.g. 1,200.5)
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      // European style: 1.200,5
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    // Single comma: if 3 digits after comma and looks like thousand sep (e.g. 1,000), treat as thousand; otherwise decimal
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = parts[0] + '.' + parts[1];
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function detectImportColumns(matrix: any[][]): {
  headerRowIdx: number;
  codeCol: number;
  qtyCol: number;
  nameCol: number;
} | null {
  const maxScan = Math.min(matrix.length, 12);

  const isCodeHeader = (h: string): boolean =>
    h === 'ma hang' ||
    h === 'ma vat tu' ||
    h === 'ma sp' ||
    h === 'ma san pham' ||
    h === 'ma nvl' ||
    h === 'ma' ||
    h === 'sku' ||
    h === 'code' ||
    h === 'material' ||
    h === 'article' ||
    h.includes('ma hang') ||
    h.includes('ma vat tu') ||
    h.includes('ma sp') ||
    h.includes('material code') ||
    h.includes('item code');

  const isQtyHeader = (h: string): boolean =>
    h === 'sl dat' ||
    h === 'so luong dat' ||
    h === 'so luong' ||
    h === 'sl' ||
    h === 'qty' ||
    h === 'quantity' ||
    h === 'order qty' ||
    h.includes('sl dat') ||
    h.includes('so luong dat') ||
    h.includes('so luong') ||
    h.includes('order qty');

  const isNameHeader = (h: string): boolean =>
    h.includes('ten san pham') ||
    h.includes('ten hang') ||
    h.includes('ten vat tu') ||
    h.includes('ten sp') ||
    h === 'ten' ||
    h === 'name';

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    let codeCol = -1;
    let qtyCol = -1;
    let nameCol = -1;

    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeaderText(row[c]);
      if (!h) continue;
      if (codeCol === -1 && isCodeHeader(h)) {
        codeCol = c;
      } else if (qtyCol === -1 && isQtyHeader(h)) {
        qtyCol = c;
      } else if (nameCol === -1 && isNameHeader(h)) {
        nameCol = c;
      }
    }

    if (codeCol !== -1 && qtyCol !== -1) {
      return { headerRowIdx: r, codeCol, qtyCol, nameCol };
    }
  }

  // Fallback for headerless 2-column files (Col A = Mã hàng, Col B = SL đặt)
  if (matrix.length > 0 && Array.isArray(matrix[0]) && matrix[0].length >= 2) {
    let numericCount = 0;
    const sampleLimit = Math.min(matrix.length, 5);
    for (let r = 0; r < sampleLimit; r++) {
      if (parseImportQty(matrix[r]?.[1]) > 0) numericCount++;
    }
    if (numericCount > 0) {
      return { headerRowIdx: -1, codeCol: 0, qtyCol: 1, nameCol: -1 };
    }
  }

  return null;
}

/**
 * Tải file Excel mẫu được format chuyên nghiệp (ExcelJS):
 * - Banner tiêu đề + Khung hướng dẫn nổi bật chỉ rõ cột cần điền
 * - Cột G ("SL đặt (Điền vào đây)") tô nền vàng nhạt, có Data Validation + tooltip nhắc khi click ô
 * - Cột H ("Thành tiền dự kiến") tự động tính bằng công thức Excel =E*G
 * - Dòng TỔNG CỘNG cuối bảng dùng công thức =SUM(...)
 * - Kèm sheet "Huong_Dan" chi tiết từng bước
 */
export async function downloadOrderImportTemplate(): Promise<void> {
  let items = getAppItems();
  if (!items.length) {
    await loadQuota();
    items = getAppItems();
  }
  if (!items.length) {
    showToast('Chưa có danh mục vật tư của Site hiện tại. Vui lòng bấm "Tải định mức" trước.', 'warning');
    return;
  }

  const fLoai = (document.getElementById('fLoai') as HTMLSelectElement | null)?.value || '';
  const exportItems = fLoai ? items.filter(it => it.tenLoai === fLoai) : items;

  const siteSelectEl = document.getElementById('orderSite') as HTMLSelectElement | null;
  const siteDisplayName = siteSelectEl?.value || localStorage.getItem('orbit_user_site') || 'SITE';
  const siteCode = (
    (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value ||
    localStorage.getItem('orbit_user_site') ||
    'SITE'
  ).replace(/[^a-zA-Z0-9_-]/g, '');
  const monthInput = (document.getElementById('orderMonth') as HTMLInputElement | null)?.value || '';
  const monthLabel = monthInput ? monthInput.split('-').reverse().join('/') : 'Hiện tại';
  const monthSlug = monthInput.replace(/[^0-9-]/g, '') || 'template';
  const fileName = `Mau_Dat_Hang_${siteCode}_${monthSlug}.xlsx`;

  const elNganSach = document.getElementById('kpiNganSach') as HTMLElement | null;
  const elDaDat = document.getElementById('kpiDaDat') as HTMLElement | null;
  const nganSachSite = Number(elNganSach?.dataset?.raw) || Number((elNganSach?.textContent || '').replace(/[^\d]/g, '')) || 0;
  const tienDaDatSite = Number(elDaDat?.dataset?.raw) || Number((elDaDat?.textContent || '').replace(/[^\d]/g, '')) || 0;

  // Ưu tiên dùng ExcelJS để format chuẩn đẹp (màu sắc, viền, freeze pane, công thức, data validation)
  if (typeof ExcelJS !== 'undefined' && ExcelJS?.Workbook) {
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'A.Kitchen WMS';
      wb.created = new Date();

      // ====================================================================
      // SHEET 1: DAT_HANG_VAT_TU
      // ====================================================================
      const ws = wb.addWorksheet('Dat_Hang_Vat_Tu', {
        views: [{ state: 'frozen', ySplit: 7, showGridLines: true }]
      });

      ws.columns = [
        { key: 'maHang', width: 16 },
        { key: 'tenSP', width: 44 },
        { key: 'tenLoai', width: 22 },
        { key: 'dvt', width: 11 },
        { key: 'donGia', width: 15 },
        { key: 'daDat', width: 15 },
        { key: 'slDat', width: 22 },
        { key: 'thanhTien', width: 18 }
      ];

      const thinBorder = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
      };
      const inputBorder = {
        top: { style: 'thin', color: { argb: 'FFF59E0B' } },
        left: { style: 'medium', color: { argb: 'FF059669' } },
        bottom: { style: 'thin', color: { argb: 'FFF59E0B' } },
        right: { style: 'medium', color: { argb: 'FF059669' } }
      };

      // Row 1: Branded Title Banner
      ws.mergeCells('A1:H1');
      const titleCell = ws.getCell('A1');
      titleCell.value = 'BIỂU MẪU ĐẶT HÀNG VẬT TƯ & CÔNG CỤ DỤNG CỤ — A.KITCHEN';
      titleCell.font = { name: 'Aptos', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
      titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
      ws.getRow(1).height = 32;

      // Row 2: Metadata Info Bar
      ws.mergeCells('A2:H2');
      const metaCell = ws.getCell('A2');
      const nowStr = new Date().toLocaleString('vi-VN');
      metaCell.value = `Điểm bán: ${siteDisplayName}   |   Tháng áp dụng: ${monthLabel}   |   Tổng danh mục: ${exportItems.length} mã   |   Xuất lúc: ${nowStr}`;
      metaCell.font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF1E3A8A' } };
      metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
      metaCell.alignment = { vertical: 'middle', horizontal: 'center' };
      ws.getRow(2).height = 22;

      // Row 3: Dòng Ngân sách định mức & Cảnh báo vượt hạn mức tự động bằng công thức Excel
      const startRow = 8;
      const endRow = startRow + exportItems.length - 1;
      ws.getRow(3).height = 26;
      ws.getCell('A3').value = 'Ngân sách định mức:';
      ws.getCell('A3').font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF334155' } };
      ws.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      ws.getCell('A3').alignment = { vertical: 'middle', horizontal: 'right' };
      ws.getCell('A3').border = thinBorder;

      ws.getCell('B3').value = nganSachSite;
      ws.getCell('B3').numFmt = '#,##0';
      ws.getCell('B3').font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1E40AF' } };
      ws.getCell('B3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
      ws.getCell('B3').alignment = { vertical: 'middle', horizontal: 'right' };
      ws.getCell('B3').border = thinBorder;

      ws.getCell('C3').value = 'Đã đặt lũy kế:';
      ws.getCell('C3').font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF334155' } };
      ws.getCell('C3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      ws.getCell('C3').alignment = { vertical: 'middle', horizontal: 'right' };
      ws.getCell('C3').border = thinBorder;

      ws.getCell('D3').value = tienDaDatSite;
      ws.getCell('D3').numFmt = '#,##0';
      ws.getCell('D3').font = { name: 'Aptos', size: 10.5, bold: true, color: { argb: 'FF475569' } };
      ws.getCell('D3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      ws.getCell('D3').alignment = { vertical: 'middle', horizontal: 'right' };
      ws.getCell('D3').border = thinBorder;

      ws.getCell('E3').value = 'Đang nhập file:';
      ws.getCell('E3').font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF334155' } };
      ws.getCell('E3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      ws.getCell('E3').alignment = { vertical: 'middle', horizontal: 'right' };
      ws.getCell('E3').border = thinBorder;

      ws.getCell('F3').value = { formula: `SUM(H${startRow}:H${endRow})` };
      ws.getCell('F3').numFmt = '#,##0';
      ws.getCell('F3').font = { name: 'Aptos', size: 10.5, bold: true, color: { argb: 'FF047857' } };
      ws.getCell('F3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
      ws.getCell('F3').alignment = { vertical: 'middle', horizontal: 'right' };
      ws.getCell('F3').border = thinBorder;

      ws.mergeCells('G3:H3');
      const statusBudgetCell = ws.getCell('G3');
      statusBudgetCell.value = {
        formula: `IF(B3<=0,"Chưa thiết lập hạn mức",IF(D3+F3>B3,"⚠ VƯỢT NGÂN SÁCH "&TEXT(D3+F3-B3,"#,##0")&" đ (Vẫn được đặt)","✓ Trong hạn mức (Còn "&TEXT(B3-D3-F3,"#,##0")&" đ)"))`
      };
      statusBudgetCell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF047857' } };
      statusBudgetCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
      statusBudgetCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      statusBudgetCell.border = thinBorder;

      if (typeof ws.addConditionalFormatting === 'function') {
        ws.addConditionalFormatting({
          ref: 'G3:H3',
          rules: [
            {
              type: 'expression',
              formulae: ['AND(B3>0,D3+F3>B3)'],
              style: {
                font: { name: 'Aptos', size: 10, bold: true, color: { argb: 'FFB91C1C' } },
                fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEE2E2' } }
              }
            }
          ]
        });
      }

      // Row 4-5: Hướng dẫn điền nổi bật
      ws.mergeCells('A4:H5');
      const guideCell = ws.getCell('A4');
      guideCell.value =
        'HƯỚNG DẪN NHANH:  ① Chỉ cần nhập số lượng cần đặt vào CỘT G ("SL đặt (Điền vào đây)" — nền vàng nhạt).  ' +
        '② Không sửa đổi Mã hàng ở Cột A.  ③ Bỏ trống hoặc để 0 với mã không đặt.  ' +
        '④ Dòng 3 tự kiểm tra Ngân sách định mức (nếu vượt sẽ cảnh báo đỏ nhưng vẫn được đặt). Sau khi nhập xong, Lưu file và bấm "Import File".';
      guideCell.font = { name: 'Aptos', size: 10.5, bold: true, color: { argb: 'FF92400E' } };
      guideCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      guideCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      guideCell.border = {
        top: { style: 'medium', color: { argb: 'FFF59E0B' } },
        left: { style: 'medium', color: { argb: 'FFF59E0B' } },
        bottom: { style: 'medium', color: { argb: 'FFF59E0B' } },
        right: { style: 'medium', color: { argb: 'FFF59E0B' } }
      };
      ws.getRow(4).height = 19;
      ws.getRow(5).height = 19;

      // Row 6: Blank spacer
      ws.getRow(6).height = 8;

      // Row 7: Table Header Row
      const headers = [
        'Mã hàng',
        'Tên sản phẩm',
        'Loại',
        'ĐVT',
        'Đơn giá (VNĐ)',
        'Đã đặt lũy kế',
        'SL đặt (Điền vào đây)',
        'Thành tiền dự kiến'
      ];
      const headerRow = ws.getRow(7);
      headerRow.values = headers;
      headerRow.height = 28;
      headerRow.eachCell((cell: any, colNum: number) => {
        const isInputCol = colNum === 7;
        cell.font = { name: 'Aptos', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isInputCol ? 'FF059669' : 'FF334155' }
        };
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNum === 2 ? 'left' : (colNum >= 5 ? 'right' : 'center'),
          wrapText: true
        };
        cell.border = thinBorder;
      });

      // Enable AutoFilter on Row 7
      ws.autoFilter = { from: 'A7', to: 'H7' };

      // Data Rows starting at Row 8
      exportItems.forEach((it, idx) => {
        const rowNum = startRow + idx;
        const row = ws.getRow(rowNum);
        const existingQty = it.soLuongDat && it.soLuongDat > 0 ? Number(it.soLuongDat) : null;
        row.values = [
          String(it.maHang || ''),
          String(it.tenSP || ''),
          String(it.tenLoai || ''),
          String(it.dvt || ''),
          Number(it.donGia || 0),
          Number(it.daDat || 0),
          existingQty,
          { formula: `IF(ISNUMBER(G${rowNum}),E${rowNum}*G${rowNum},0)` }
        ];
        row.height = 22;

        const isAlt = idx % 2 === 1;
        const baseFill = isAlt ? 'FFF8FAFC' : 'FFFFFFFF';

        row.eachCell({ includeEmpty: true }, (cell: any, colNum: number) => {
          cell.font = { name: 'Aptos', size: 10, color: { argb: 'FF0F172A' } };
          if (colNum === 1) {
            cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } };
            cell.border = thinBorder;
          } else if (colNum === 2) {
            cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } };
            cell.border = thinBorder;
          } else if (colNum === 3 || colNum === 4) {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
            cell.font = { name: 'Aptos', size: 9.5, color: { argb: 'FF475569' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } };
            cell.border = thinBorder;
          } else if (colNum === 5) {
            cell.numFmt = '#,##0';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } };
            cell.border = thinBorder;
          } else if (colNum === 6) {
            cell.numFmt = '#,##0.##';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
            cell.font = { name: 'Aptos', size: 10, color: { argb: 'FF64748B' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } };
            cell.border = thinBorder;
          } else if (colNum === 7) {
            // Cột người dùng điền SL đặt — nổi bật nền vàng kem + chữ xanh đậm + data validation
            cell.numFmt = '#,##0.##';
            cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF047857' } };
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
            cell.border = inputBorder;
            cell.dataValidation = {
              type: 'decimal',
              operator: 'greaterThanOrEqual',
              allowBlank: true,
              formulae: [0],
              showInputMessage: true,
              promptTitle: 'Nhập SL đặt',
              prompt: 'Điền số lượng cần đặt (>= 0). Bỏ trống nếu không đặt mặt hàng này.',
              showErrorMessage: true,
              errorTitle: 'Giá trị không hợp lệ',
              error: 'Vui lòng nhập số lượng >= 0.'
            };
          } else if (colNum === 8) {
            cell.numFmt = '#,##0';
            cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF1E40AF' } };
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
            cell.border = thinBorder;
          }
        });
      });

      // Summary Footer Row (Column A left empty so importer skips cleanly)
      const sumRowNum = endRow + 1;
      const sumRow = ws.getRow(sumRowNum);
      sumRow.values = [
        '',
        'TỔNG CỘNG ĐƠN HÀNG DỰ KIẾN',
        '',
        '',
        '',
        { formula: `SUM(F${startRow}:F${endRow})` },
        { formula: `SUM(G${startRow}:G${endRow})` },
        { formula: `SUM(H${startRow}:H${endRow})` }
      ];
      sumRow.height = 26;
      sumRow.eachCell({ includeEmpty: true }, (cell: any, colNum: number) => {
        cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1E3A8A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
        cell.border = {
          top: { style: 'medium', color: { argb: 'FF1E40AF' } },
          bottom: { style: 'medium', color: { argb: 'FF1E40AF' } },
          left: { style: 'thin', color: { argb: 'FF93C5FD' } },
          right: { style: 'thin', color: { argb: 'FF93C5FD' } }
        };
        if (colNum === 2) cell.alignment = { vertical: 'middle', horizontal: 'left' };
        if (colNum >= 6) {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
          cell.numFmt = colNum === 8 ? '#,##0' : '#,##0.##';
        }
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      showToast(`Đã tải file mẫu (${exportItems.length} mã hàng). Điền vào Cột G "SL đặt" rồi bấm Import File!`, 'success');
      return;
    } catch (err) {
      console.warn('ExcelJS template export fallback to XLSX:', err);
    }
  }

  // Fallback nếu ExcelJS chưa tải được
  if (typeof XLSX === 'undefined') {
    showToast('Thư viện đọc/xuất Excel (XLSX) chưa sẵn sàng. Vui lòng tải lại trang.', 'error');
    return;
  }

  const rows: any[][] = [
    ['HƯỚNG DẪN: Chỉ cần điền số lượng cần đặt vào CỘT G ("SL đặt (Điền vào đây)"). Không sửa Mã hàng ở Cột A.'],
    ['Mã hàng', 'Tên sản phẩm', 'Loại', 'ĐVT', 'Đơn giá', 'Đã đặt lũy kế', 'SL đặt (Điền vào đây)']
  ];
  exportItems.forEach(it => {
    rows.push([
      it.maHang,
      it.tenSP || '',
      it.tenLoai || '',
      it.dvt || '',
      Number(it.donGia || 0),
      Number(it.daDat || 0),
      it.soLuongDat && it.soLuongDat > 0 ? it.soLuongDat : ''
    ]);
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 42 },
    { wch: 20 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 22 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Dat_Hang_Vat_Tu');
  XLSX.writeFile(wb, fileName);
  showToast(`Đã tải file mẫu (${exportItems.length} mã hàng). Điền vào Cột G "SL đặt" rồi bấm Import File!`, 'success');
}

export async function triggerOrderFileImport(): Promise<void> {
  if (!getAppItems().length) {
    await loadQuota();
  }
  const input = document.getElementById('orderImportFileInput') as HTMLInputElement | null;
  if (!input) return;
  input.value = '';
  input.click();
}

export async function handleOrderFileImport(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;

  try {
    if (typeof XLSX === 'undefined') {
      showToast('Thư viện đọc Excel (XLSX) chưa sẵn sàng. Vui lòng tải lại trang.', 'error');
      return;
    }

    let items = getAppItems();
    if (!items.length) {
      await loadQuota();
      items = getAppItems();
    }
    if (!items.length) {
      showToast('Chưa có danh mục định mức vật tư để đối chiếu. Vui lòng bấm "Tải định mức" trước.', 'warning');
      return;
    }

    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      showToast('File không có dữ liệu sheet hợp lệ.', 'error');
      return;
    }

    const ws = wb.Sheets[firstSheetName];
    const matrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!matrix.length) {
      showToast('File rỗng, không có dòng dữ liệu nào.', 'warning');
      return;
    }

    const cols = detectImportColumns(matrix);
    if (!cols) {
      showToast('Không nhận diện được cột "Mã hàng" và "SL đặt" trong file. Hãy tải File mẫu để xem đúng định dạng.', 'error');
      return;
    }

    // Build lookup maps (exact uppercase + stripped leading zeros fallback)
    const exactMap = new Map<string, PortalOrderItem>();
    const noZeroMap = new Map<string, PortalOrderItem>();
    items.forEach(it => {
      const key = String(it.maHang || '').trim().toUpperCase();
      if (!key) return;
      exactMap.set(key, it);
      const stripped = key.replace(/^0+/, '');
      if (stripped && !noZeroMap.has(stripped)) {
        noZeroMap.set(stripped, it);
      }
    });

    const matchedMap = new Map<string, MatchedImportRow>();
    const unmatched: UnmatchedImportRow[] = [];

    for (let r = cols.headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;

      const rawCode = String(row[cols.codeCol] ?? '').trim();
      const qty = parseImportQty(row[cols.qtyCol]);
      const rawName = cols.nameCol !== -1 ? String(row[cols.nameCol] ?? '').trim() : '';

      if (!rawCode || qty <= 0) continue;
      const normCode = normalizeHeaderText(rawCode);
      if (normCode === 'tong cong' || normCode === 'tong' || normCode === 'total' || normCode.startsWith('tong cong')) continue;

      const key = rawCode.toUpperCase();
      const found = exactMap.get(key) || noZeroMap.get(key.replace(/^0+/, ''));

      if (found) {
        const existing = matchedMap.get(found.maHang);
        if (existing) {
          existing.qty = Math.round((existing.qty + qty) * 1000) / 1000;
          existing.rowCount += 1;
        } else {
          matchedMap.set(found.maHang, {
            item: found,
            qty: Math.round(qty * 1000) / 1000,
            prevQty: Number(found.soLuongDat || 0),
            rowCount: 1
          });
        }
      } else {
        unmatched.push({
          rowNum: r + 1,
          rawCode,
          rawName,
          qty
        });
      }
    }

    const matched = Array.from(matchedMap.values());

    if (!matched.length && !unmatched.length) {
      showToast('Không tìm thấy dòng nào có Mã hàng và SL đặt > 0 trong file.', 'warning');
      return;
    }

    gPendingOrderImport = {
      fileName: file.name,
      matched,
      unmatched
    };

    renderOrderImportPreviewModal();
  } catch (err: any) {
    console.error('handleOrderFileImport error:', err);
    showToast('Lỗi đọc file import: ' + (err?.message || err), 'error');
  } finally {
    input.value = '';
  }
}

function renderOrderImportPreviewModal(): void {
  if (!gPendingOrderImport) return;
  const { fileName, matched, unmatched } = gPendingOrderImport;

  const totalQty = matched.reduce((s, m) => s + m.qty, 0);
  const totalAmount = matched.reduce((s, m) => s + m.qty * (m.item.donGia || 0), 0);
  const hasExistingCart = getAppItems().some(it => (it.soLuongDat || 0) > 0);

  const elNganSach = document.getElementById('kpiNganSach') as HTMLElement | null;
  const elDaDat = document.getElementById('kpiDaDat') as HTMLElement | null;
  const nganSach = Number(elNganSach?.dataset?.raw) || Number((elNganSach?.textContent || '').replace(/[^\d]/g, '')) || 0;
  const daDat = Number(elDaDat?.dataset?.raw) || Number((elDaDat?.textContent || '').replace(/[^\d]/g, '')) || 0;
  const projectedTotal = daDat + totalAmount;
  const overBudgetAmount = nganSach > 0 ? Math.max(0, projectedTotal - nganSach) : 0;
  const overBudgetPct = nganSach > 0 ? Math.round((projectedTotal / nganSach) * 100) : 0;

  const overBudgetBannerHtml = overBudgetAmount > 0
    ? `
      <div class="rounded-xl border border-rose-300 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/30 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
        <span class="text-base leading-none shrink-0">⚠️</span>
        <div class="space-y-0.5">
          <div class="font-bold">Cảnh báo vượt ngân sách định mức (${overBudgetPct}% hạn mức tháng)</div>
          <div>
            Ngân sách tháng: <b>${fmtVND(nganSach)}</b> • Đã đặt lũy kế: <b>${fmtVND(daDat)}</b> • File import: <b>${fmtVND(totalAmount)}</b> →
            Vượt định mức <b class="text-rose-700 dark:text-rose-300">+${fmtVND(overBudgetAmount)}</b>.
            <span class="font-semibold">Bạn vẫn có thể tiếp tục đặt hàng</span>, vui lòng nhập ghi chú giải trình bên dưới.
          </div>
        </div>
      </div>
    `
    : '';

  const matchedRowsHtml = matched.length
    ? matched.map((m, idx) => `
        <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
          <td class="py-2 px-2.5 text-center text-gray-400 font-mono">${idx + 1}</td>
          <td class="py-2 px-2.5 font-mono font-semibold text-gray-900 dark:text-white whitespace-nowrap">${safeEscapeHtml(m.item.maHang)}</td>
          <td class="py-2 px-2.5 text-gray-800 dark:text-gray-200">
            <div class="font-medium">${safeEscapeHtml(m.item.tenSP)}</div>
            ${m.rowCount > 1 ? `<span class="text-[10px] text-amber-600 dark:text-amber-400">Gộp từ ${m.rowCount} dòng trùng mã trong file</span>` : ''}
          </td>
          <td class="py-2 px-2 text-center text-gray-500">${safeEscapeHtml(m.item.dvt || '')}</td>
          <td class="py-2 px-2.5 text-right font-mono font-bold text-brand-600 dark:text-brand-400">${fmtNum(m.qty)}</td>
          <td class="py-2 px-2.5 text-right font-mono text-gray-600 dark:text-gray-300 price-col">${fmtVND(m.item.donGia)}</td>
          <td class="py-2 px-2.5 text-right font-mono font-semibold text-gray-900 dark:text-white price-col">${fmtVND(m.qty * (m.item.donGia || 0))}</td>
        </tr>
      `).join('')
    : `<tr><td colspan="7" class="p-6 text-center text-xs text-rose-500">Không có mã hàng nào khớp với danh mục vật tư của Site hiện tại.</td></tr>`;

  const unmatchedHtml = unmatched.length
    ? `
      <div class="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
        <div class="flex items-center justify-between gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
          <span>⚠️ ${unmatched.length} mã hàng trong file không có trong danh mục Site (sẽ bỏ qua):</span>
        </div>
        <div class="max-h-28 overflow-y-auto custom-scrollbar text-xs space-y-1">
          ${unmatched.map(u => `
            <div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white/80 dark:bg-gray-900/60">
              <span class="font-mono font-semibold text-amber-900 dark:text-amber-200">Dòng ${u.rowNum}: ${safeEscapeHtml(u.rawCode)}${u.rawName ? ` — ${safeEscapeHtml(u.rawName)}` : ''}</span>
              <span class="font-mono text-gray-500 shrink-0">SL: ${fmtNum(u.qty)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `
    : '';

  const modeSelectorHtml = hasExistingCart
    ? `
      <div class="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-200/80 dark:border-gray-700/60 text-xs">
        <span class="font-semibold text-gray-700 dark:text-gray-300">Cách áp dụng:</span>
        <label class="inline-flex items-center gap-1.5 cursor-pointer text-gray-700 dark:text-gray-200">
          <input type="radio" name="orderImportMode" value="replace" checked class="text-brand-600">
          <span>Ghi đè SL đang nhập</span>
        </label>
        <label class="inline-flex items-center gap-1.5 cursor-pointer text-gray-700 dark:text-gray-200">
          <input type="radio" name="orderImportMode" value="add" class="text-brand-600">
          <span>Cộng dồn vào SL đang nhập</span>
        </label>
      </div>
    `
    : '';

  const html = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
        <span>File: <b class="text-gray-800 dark:text-gray-200">${safeEscapeHtml(fileName)}</b></span>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div class="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
          <div class="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Khớp danh mục</div>
          <div class="text-lg font-bold font-mono text-emerald-800 dark:text-emerald-200 mt-0.5">${matched.length} mã</div>
        </div>
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/40 p-3">
          <div class="text-[11px] font-semibold text-gray-500">Tổng SL đặt</div>
          <div class="text-lg font-bold font-mono text-gray-900 dark:text-white mt-0.5">${fmtNum(totalQty)}</div>
        </div>
        <div class="rounded-xl border border-brand-200 dark:border-brand-800/60 bg-brand-50/60 dark:bg-brand-950/30 p-3 price-col">
          <div class="text-[11px] font-semibold text-brand-700 dark:text-brand-300">Giá trị dự kiến</div>
          <div class="text-base font-bold font-mono text-brand-700 dark:text-brand-300 mt-0.5 truncate" title="${fmtVND(totalAmount)}">${fmtVND(totalAmount)}</div>
        </div>
        <div class="rounded-xl border ${unmatched.length ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30' : 'border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/40'} p-3">
          <div class="text-[11px] font-semibold ${unmatched.length ? 'text-amber-700 dark:text-amber-300' : 'text-gray-500'}">Không khớp</div>
          <div class="text-lg font-bold font-mono ${unmatched.length ? 'text-amber-800 dark:text-amber-200' : 'text-gray-700 dark:text-gray-300'} mt-0.5">${unmatched.length} mã</div>
        </div>
      </div>

      ${overBudgetBannerHtml}
      ${modeSelectorHtml}
      ${unmatchedHtml}

      <div class="max-h-[54vh] overflow-y-auto overflow-x-auto custom-scrollbar rounded-xl border border-gray-200 dark:border-gray-800">
        <table class="w-full text-xs text-left">
          <thead class="bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-bold uppercase text-[10px] sticky top-0 z-10 border-b border-gray-200 dark:border-gray-700">
            <tr>
              <th class="py-2 px-2.5 text-center w-9">#</th>
              <th class="py-2 px-2.5">Mã hàng</th>
              <th class="py-2 px-2.5">Tên sản phẩm</th>
              <th class="py-2 px-2 text-center">ĐVT</th>
              <th class="py-2 px-2.5 text-right">SL import</th>
              <th class="py-2 px-2.5 text-right price-col">Đơn giá</th>
              <th class="py-2 px-2.5 text-right price-col">Thành tiền</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            ${matchedRowsHtml}
          </tbody>
        </table>
      </div>

      <div>
        <label for="orderImportNoteInput" class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Ghi chú đơn hàng (tùy chọn khi gửi ngay):</label>
        <input type="text" id="orderImportNoteInput" placeholder="VD: Đặt hàng VTTH tháng này (Import từ file Excel)..." class="input w-full text-xs">
      </div>

      <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
        <button type="button" onclick="closeGeneralModal()" class="btn btn-secondary text-xs">Hủy bỏ</button>
        ${matched.length > 0 ? `
          <button type="button" onclick="applyOrderImportPreview()" class="px-3.5 py-2 rounded-xl border border-brand-200 dark:border-brand-800 bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/40 dark:hover:bg-brand-900/50 text-brand-700 dark:text-brand-300 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors">
            <i data-lucide="list-checks" class="w-4 h-4"></i>
            <span>Điền vào bảng để xem lại</span>
          </button>
          <button type="button" onclick="applyAndSubmitOrderImport()" class="btn btn-primary text-xs">
            <i data-lucide="send" class="w-4 h-4"></i>
            <span>Import &amp; Lưu gửi đơn ngay (${matched.length} mã)</span>
          </button>
        ` : ''}
      </div>
    </div>
  `;

  openGeneralModal('Xác nhận Import File Đặt Hàng', html);
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons();
  }
}

export function applyOrderImportPreview(): void {
  if (!gPendingOrderImport || !gPendingOrderImport.matched.length) {
    closeGeneralModal();
    return;
  }

  const modeEl = document.querySelector('input[name="orderImportMode"]:checked') as HTMLInputElement | null;
  const mode = modeEl?.value === 'add' ? 'add' : 'replace';

  const items = getAppItems();
  if (mode === 'replace') {
    items.forEach(it => {
      it.soLuongDat = 0;
    });
  }

  let appliedCount = 0;
  let totalQty = 0;
  gPendingOrderImport.matched.forEach(m => {
    const cur = mode === 'add' ? Number(m.item.soLuongDat || 0) : 0;
    m.item.soLuongDat = Math.round((cur + m.qty) * 1000) / 1000;
    appliedCount += 1;
    totalQty += m.qty;
  });

  // Reset search/category filters & check "Chỉ hiện dòng đang nhập" so user immediately sees all imported lines
  const searchEl = document.getElementById('orderSearch') as HTMLInputElement | null;
  const fLoaiEl = document.getElementById('fLoai') as HTMLSelectElement | null;
  const fChiNhapEl = document.getElementById('fChiNhap') as HTMLInputElement | null;
  if (searchEl) searchEl.value = '';
  if (fLoaiEl) fLoaiEl.value = '';
  if (fChiNhapEl) fChiNhapEl.checked = true;

  renderOrderTable();
  calcBudget();
  closeGeneralModal();

  const unmatchedCount = gPendingOrderImport.unmatched.length;
  gPendingOrderImport = null;

  showToast(
    unmatchedCount > 0
      ? `Đã điền ${appliedCount} mã hàng (Tổng SL: ${fmtNum(totalQty)}, bỏ qua ${unmatchedCount} mã không khớp). Bấm "Xác nhận gửi đơn hàng" để lưu đơn!`
      : `Đã điền ${appliedCount} mã hàng (Tổng SL: ${fmtNum(totalQty)}) vào bảng. Bấm "Xác nhận gửi đơn hàng" để lưu đơn!`,
    'success'
  );
}

/**
 * Import vào danh sách và gửi lưu đơn hàng trực tiếp lên CSDL chỉ trong 1 click
 */
export async function applyAndSubmitOrderImport(): Promise<void> {
  if (!gPendingOrderImport || !gPendingOrderImport.matched.length) {
    closeGeneralModal();
    return;
  }

  const site = (document.getElementById('orderSite') as HTMLSelectElement)?.value || '';
  if (!site || site.toUpperCase() === 'ALL' || site.toLowerCase().includes('tất cả')) {
    showToast('Vui lòng chọn một Điểm bán (Site) cụ thể ở thanh trên cùng trước khi lưu gửi đơn hàng!', 'warning');
    return;
  }

  const noteVal = (document.getElementById('orderImportNoteInput') as HTMLInputElement | null)?.value?.trim() || '';
  const modeEl = document.querySelector('input[name="orderImportMode"]:checked') as HTMLInputElement | null;
  const mode = modeEl?.value === 'add' ? 'add' : 'replace';

  const items = getAppItems();
  if (mode === 'replace') {
    items.forEach(it => {
      it.soLuongDat = 0;
    });
  }

  gPendingOrderImport.matched.forEach(m => {
    const cur = mode === 'add' ? Number(m.item.soLuongDat || 0) : 0;
    m.item.soLuongDat = Math.round((cur + m.qty) * 1000) / 1000;
  });

  // Pass note into a temporary hidden textarea/input or let submitOrder read #orderNote
  let noteEl = document.getElementById('orderNote') as HTMLTextAreaElement | null;
  if (!noteEl && noteVal) {
    const input = document.getElementById('orderImportNoteInput') as HTMLInputElement | null;
    if (input) input.id = 'orderNote';
  } else if (noteEl && noteVal) {
    noteEl.value = noteVal;
  }

  gPendingOrderImport = null;
  renderOrderTable();
  calcBudget();

  await submitOrder();
}
