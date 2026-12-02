import { getSiteFullLabel } from '@/features/kitchen-issue/helpers';
import { formatReceiptDateYMD } from '@/features/receipts/helpers';

declare const XLSX: any;
declare const ExcelJS: any;
declare const showToast: (msg: string, type?: string) => void;

export interface CountSlipExportLine {
  item_code: string;
  item_name?: string;
  unit?: string;
  book_qty: number;
  receipt_qty?: number;
  usage_qty?: number;
  count_qty: number;
  diff_qty?: number;
  unit_price: number;
  diff_val?: number;
  note?: string;
}

export interface CountSlipExportData {
  id?: string | number;
  count_code: string;
  site_code: string;
  count_date: string;
  count_type?: string;
  month_period?: string;
  opening_date?: string;
  notes?: string;
  created_by?: string;
  status_label?: string;
  lines: CountSlipExportLine[];
}

/**
 * Xuất Phiếu Kiểm Kê Tồn Kho Kỳ ra file Excel theo đúng mẫu Phiếu Nhập Kho A.KITCHEN
 * (Font Aptos, Logo, Navy Header #1F4E79, không gridlines, có thông tin tài khoản lập phiếu)
 */
export async function exportStockCountSlipExcel(slip: CountSlipExportData): Promise<void> {
  if (!slip || !slip.lines || slip.lines.length === 0) {
    if (typeof showToast === 'function') {
      showToast('Không có dữ liệu mặt hàng để xuất Excel!', 'warning');
    }
    return;
  }

  const countDateYmd = formatReceiptDateYMD(slip.count_date) || new Date().toISOString().slice(0, 10);
  const safeDate = countDateYmd.replace(/-/g, '');
  const safeCode = String(slip.count_code || `KK_${slip.id || ''}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `A.Kitchen_PhieuKiemKe_${safeCode}_${safeDate}.xlsx`;
  const siteFullLabel = slip.site_code && slip.site_code.toUpperCase() === 'ALL'
    ? 'Tất cả điểm bán (Toàn chuỗi)'
    : getSiteFullLabel(slip.site_code);

  try {
    if (typeof ExcelJS !== 'undefined') {
      await exportCountSlipWithExcelJS(slip, fileName, siteFullLabel, countDateYmd);
      return;
    }

    if (typeof XLSX !== 'undefined') {
      exportCountSlipWithXlsxFallback(slip, fileName, siteFullLabel, countDateYmd);
      return;
    }

    if (typeof showToast === 'function') {
      showToast('Lỗi: Thư viện xuất Excel chưa sẵn sàng', 'error');
    }
  } catch (err: any) {
    console.error('exportStockCountSlipExcel error:', err);
    if (typeof showToast === 'function') {
      showToast('Lỗi khi xuất file Excel phiếu kiểm kê: ' + err.message, 'error');
    }
  }
}

async function exportCountSlipWithExcelJS(
  slip: CountSlipExportData,
  fileName: string,
  siteFullLabel: string,
  countDateStr: string
): Promise<void> {
  const countTypeLabel = slip.count_type === 'DAILY'
    ? 'Kiểm kê hằng ngày'
    : (slip.month_period ? `Kiểm kê tồn kho kỳ (${slip.month_period})` : 'Kiểm kê định kỳ');

  const lines = slip.lines || [];
  const hasReceiptCol = lines.some((l) => l.receipt_qty !== undefined && l.receipt_qty !== null);
  const lastColLetter = hasReceiptCol ? 'L' : 'K';
  const totalCols = hasReceiptCol ? 12 : 11;

  let diffItemCount = 0;
  for (const l of lines) {
    const book = Number(l.book_qty) || 0;
    const rec = hasReceiptCol ? (Number(l.receipt_qty) || 0) : 0;
    const cnt = Number(l.count_qty) || 0;
    const diff = l.diff_qty !== undefined && l.diff_qty !== null ? Number(l.diff_qty) : (cnt - (book + rec));
    if (Math.abs(diff) >= 0.001) diffItemCount++;
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'A.KITCHEN WMS';
  wb.lastModifiedBy = 'A.KITCHEN WMS';
  wb.created = new Date();
  wb.modified = new Date();

  const ws = wb.addWorksheet('Phieu_Kiem_Ke', {
    views: [
      {
        showGridLines: false,
        state: 'frozen',
        xSplit: 0,
        ySplit: 12
      }
    ],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0
    }
  });

  // Tải logo công ty (đồng bộ template Phiếu Nhập Kho)
  let logoBuffer: ArrayBuffer | null = null;
  try {
    const res = await fetch('/assets/brand/logo-horizontal.png');
    if (res.ok) logoBuffer = await res.arrayBuffer();
  } catch (e) {}

  if (logoBuffer) {
    const imageId = wb.addImage({ buffer: logoBuffer, extension: 'png' });
    ws.addImage(imageId, {
      tl: { col: 0.1, row: 0.2 },
      ext: { width: 176, height: 40 }
    });
  }

  // 1. Header công ty
  ws.mergeCells(`C1:${lastColLetter}1`);
  const c1 = ws.getCell('C1');
  c1.value = 'CÔNG TY CỔ PHẦN SUẤT ĂN CÔNG NGHIỆP A.KITCHEN';
  c1.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1F4E79' } };
  c1.alignment = { vertical: 'middle', horizontal: 'left' };

  ws.mergeCells(`C2:${lastColLetter}2`);
  const c2 = ws.getCell('C2');
  c2.value = 'Bộ phận: Quản Trị Kho Vận & Vận Hành WMS';
  c2.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF374151' } };
  c2.alignment = { vertical: 'middle', horizontal: 'left' };

  ws.mergeCells(`C3:${lastColLetter}3`);
  const c3 = ws.getCell('C3');
  c3.value = 'Địa chỉ: Tầng 2, Tòa nhà Oxygen, 628C Võ Nguyên Giáp, Phường An Khánh, TP. Hồ Chí Minh.';
  c3.font = { name: 'Aptos', size: 9.5, italic: true, color: { argb: 'FF6B7280' } };
  c3.alignment = { vertical: 'middle', horizontal: 'left' };

  ws.getRow(1).height = 20;
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 18;
  ws.getRow(4).height = 10;

  // 2. Tiêu đề Phiếu
  const titleEndCol = hasReceiptCol ? 'K' : 'J';
  ws.mergeCells(`B5:${titleEndCol}5`);
  const c5 = ws.getCell('B5');
  c5.value = 'PHIẾU KIỂM KÊ TỒN KHO KỲ TẠI SITE';
  c5.font = { name: 'Aptos', size: 16, bold: true, color: { argb: 'FF1F4E79' } };
  c5.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(5).height = 28;

  ws.mergeCells(`B6:${titleEndCol}6`);
  const c6 = ws.getCell('B6');
  const openSuffix = slip.opening_date ? `   •   Mốc tồn đầu kỳ: ${formatReceiptDateYMD(slip.opening_date)}` : '';
  c6.value = `Mã phiếu kiểm kê: ${slip.count_code}   •   Ngày kiểm kê: ${countDateStr}${openSuffix}`;
  c6.font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF4B5563' } };
  c6.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(6).height = 18;
  ws.getRow(7).height = 10;

  // 3. Khối thông tin nghiệp vụ (không hiển thị thông tin Người lập phiếu trong file xuất)
  ws.getRow(8).values = [
    'Điểm bán / Bếp:',
    siteFullLabel,
    '',
    'Loại / Kỳ kiểm kê:',
    countTypeLabel,
    '',
    'Tổng số mặt hàng:',
    `${lines.length} mã`,
    '',
    '',
    '',
    ...(hasReceiptCol ? [''] : [])
  ];
  ws.mergeCells('B8:C8');
  ws.mergeCells('E8:F8');
  ws.mergeCells(`H8:${lastColLetter}8`);

  ws.getRow(9).values = [
    'Ngày kiểm thực tế:',
    countDateStr,
    '',
    'Số mã chênh lệch:',
    `${diffItemCount} mã`,
    '',
    'Trạng thái:',
    slip.status_label || 'ĐÃ KIỂM KÊ & CẬP NHẬT TỒN',
    '',
    '',
    '',
    ...(hasReceiptCol ? [''] : [])
  ];
  ws.mergeCells('B9:C9');
  ws.mergeCells('E9:F9');
  ws.mergeCells(`H9:${lastColLetter}9`);

  ws.getRow(10).values = [
    'Ghi chú phiếu:',
    slip.notes || 'Phiếu kiểm kê tồn kho kỳ tại điểm bán theo quy trình kiểm soát kho WMS',
    '', '', '', '', '', '', '', '', '',
    ...(hasReceiptCol ? [''] : [])
  ];
  ws.mergeCells(`B10:${lastColLetter}10`);

  [8, 9, 10].forEach(rIdx => {
    const row = ws.getRow(rIdx);
    row.height = 20;
    row.eachCell({ includeEmpty: false }, (cell: any, colNumber: number) => {
      cell.font = { name: 'Aptos', size: 10 };
      cell.alignment = { vertical: 'middle' };
      if ([1, 4, 7].includes(colNumber)) {
        cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF374151' } };
      } else if (rIdx === 9 && colNumber === 8) {
        cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF047857' } };
      } else if (colNumber === 2 && rIdx === 8) {
        cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF1F4E79' } };
      }
    });
  });
  ws.getRow(11).height = 10;

  // 4. Header Bảng Chi Tiết (Dòng 12)
  const headerRow = ws.getRow(12);
  headerRow.height = 26;
  headerRow.values = hasReceiptCol
    ? [
        'STT',
        'Mã Hàng (SKU)',
        'Tên Hàng Hóa / Vật Tư',
        'ĐVT',
        'Đơn Giá (VNĐ)',
        'Tồn Đầu Kỳ',
        'Nhập Kho Trong Kỳ',
        'Sử Dụng Kỳ',
        'Tồn Cuối Kỳ',
        'Chênh Lệch',
        'Thành Tiền Tồn (VNĐ)',
        'Ghi Chú'
      ]
    : [
        'STT',
        'Mã Hàng (SKU)',
        'Tên Hàng Hóa / Vật Tư',
        'ĐVT',
        'Đơn Giá (VNĐ)',
        'Tồn Kỳ Trước',
        'Sử Dụng Kỳ',
        'Tồn Cuối Kỳ',
        'Chênh Lệch',
        'Thành Tiền Tồn (VNĐ)',
        'Ghi Chú'
      ];

  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
  const headerFont = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    bottom: { style: 'medium', color: { argb: 'FF1F4E79' } },
    right: { style: 'thin', color: { argb: 'FFD1D5DB' } }
  };

  headerRow.eachCell((cell: any) => {
    cell.fill = headerFill as any;
    cell.font = headerFont;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder as any;
  });

  // 5. Dữ liệu mặt hàng
  let sumOpening = 0;
  let sumReceipt = 0;
  let sumUsage = 0;
  let sumClosing = 0;
  let sumDiff = 0;
  let sumClosingValue = 0;
  let currentRowIndex = 13;

  const dataBorder = {
    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
  };

  const diffColIdx = hasReceiptCol ? 10 : 9;
  const valColIdx = hasReceiptCol ? 11 : 10;
  const noteColIdx = hasReceiptCol ? 12 : 11;

  lines.forEach((item, idx) => {
    const bookQty = Number(item.book_qty) || 0;
    const receiptQty = hasReceiptCol ? (Number(item.receipt_qty) || 0) : 0;
    const availQty = bookQty + receiptQty;
    const countQty = Number(item.count_qty) || 0;
    const usageQty = item.usage_qty !== undefined && item.usage_qty !== null
      ? (Number(item.usage_qty) || 0)
      : Math.max(0, availQty - countQty);
    const diffQty = item.diff_qty !== undefined && item.diff_qty !== null
      ? (Number(item.diff_qty) || 0)
      : (countQty - availQty);
    const unitPrice = Number(item.unit_price) || 0;
    const closingValue = countQty * unitPrice;

    sumOpening += bookQty;
    sumReceipt += receiptQty;
    sumUsage += usageQty;
    sumClosing += countQty;
    sumDiff += diffQty;
    sumClosingValue += closingValue;

    const row = ws.getRow(currentRowIndex);
    row.height = 22;
    row.values = hasReceiptCol
      ? [
          idx + 1,
          item.item_code,
          item.item_name || item.item_code,
          item.unit || '',
          unitPrice,
          bookQty,
          receiptQty,
          usageQty,
          countQty,
          diffQty,
          closingValue,
          item.note || ''
        ]
      : [
          idx + 1,
          item.item_code,
          item.item_name || item.item_code,
          item.unit || '',
          unitPrice,
          bookQty,
          usageQty,
          countQty,
          diffQty,
          closingValue,
          item.note || ''
        ];

    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    for (let col = 5; col <= valColIdx; col++) {
      row.getCell(col).alignment = { vertical: 'middle', horizontal: 'right' };
    }
    row.getCell(noteColIdx).alignment = { vertical: 'middle', horizontal: 'left' };

    row.getCell(5).numFmt = '#,##0" ₫"';
    row.getCell(6).numFmt = '#,##0.###';
    if (hasReceiptCol) {
      row.getCell(7).numFmt = '#,##0.###';
      row.getCell(8).numFmt = '#,##0.###';
      row.getCell(9).numFmt = '#,##0.###';
    } else {
      row.getCell(7).numFmt = '#,##0.###';
      row.getCell(8).numFmt = '#,##0.###';
    }
    row.getCell(diffColIdx).numFmt = '+#,##0.###;-#,##0.###;0';
    row.getCell(valColIdx).numFmt = '#,##0" ₫"';

    for (let col = 1; col <= totalCols; col++) {
      const cell = row.getCell(col);
      if (col === valColIdx) {
        cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1F4E79' } };
      } else if (hasReceiptCol && col === 7 && receiptQty > 0) {
        cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF047857' } };
      } else if (col === diffColIdx && Math.abs(diffQty) >= 0.001) {
        cell.font = {
          name: 'Aptos',
          size: 11,
          bold: true,
          color: { argb: diffQty < 0 ? 'FFDC2626' : 'FF047857' }
        };
      } else {
        cell.font = { name: 'Aptos', size: 11 };
      }
      cell.border = dataBorder as any;
    }

    currentRowIndex++;
  });

  // 6. Dòng Tổng Cộng
  const totalRow = ws.getRow(currentRowIndex);
  totalRow.height = 25;
  totalRow.values = hasReceiptCol
    ? [
        'TỔNG CỘNG',
        '',
        `Tổng cộng ${lines.length} mặt hàng kiểm kê`,
        '',
        '',
        sumOpening,
        sumReceipt,
        sumUsage,
        sumClosing,
        sumDiff,
        sumClosingValue,
        ''
      ]
    : [
        'TỔNG CỘNG',
        '',
        `Tổng cộng ${lines.length} mặt hàng kiểm kê`,
        '',
        '',
        sumOpening,
        sumUsage,
        sumClosing,
        sumDiff,
        sumClosingValue,
        ''
      ];
  ws.mergeCells(`A${currentRowIndex}:B${currentRowIndex}`);
  ws.mergeCells(`C${currentRowIndex}:D${currentRowIndex}`);

  totalRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
  totalRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
  for (let col = 6; col <= valColIdx; col++) {
    totalRow.getCell(col).alignment = { vertical: 'middle', horizontal: 'right' };
  }

  totalRow.getCell(6).numFmt = '#,##0.###';
  if (hasReceiptCol) {
    totalRow.getCell(7).numFmt = '#,##0.###';
    totalRow.getCell(8).numFmt = '#,##0.###';
    totalRow.getCell(9).numFmt = '#,##0.###';
  } else {
    totalRow.getCell(7).numFmt = '#,##0.###';
    totalRow.getCell(8).numFmt = '#,##0.###';
  }
  totalRow.getCell(diffColIdx).numFmt = '+#,##0.###;-#,##0.###;0';
  totalRow.getCell(valColIdx).numFmt = '#,##0" ₫"';

  const totalFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
  const totalBorder = {
    top: { style: 'medium', color: { argb: 'FF1F4E79' } },
    bottom: { style: 'double', color: { argb: 'FF1F4E79' } },
    left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    right: { style: 'thin', color: { argb: 'FFD1D5DB' } }
  };

  for (let col = 1; col <= totalCols; col++) {
    const cell = totalRow.getCell(col);
    cell.fill = totalFill as any;
    cell.border = totalBorder as any;
    cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FF1F4E79' } };
  }

  // 7. AutoFilter
  ws.autoFilter = {
    from: { row: 12, column: 1 },
    to: { row: currentRowIndex - 1, column: totalCols }
  };

  // 8. Khối ký tên 4 bên (không in sẵn tên người lập)
  const signRow = currentRowIndex + 3;
  ws.getRow(signRow).values = hasReceiptCol
    ? [
        'NGƯỜI KIỂM KÊ', '', '',
        'THỦ KHO ĐIỂM BÁN', '', '',
        'KẾ TOÁN KIỂM SOÁT', '', '',
        'BẾP TRƯỞNG / QUẢN LÝ SITE', '', ''
      ]
    : [
        'NGƯỜI KIỂM KÊ', '', '',
        'THỦ KHO ĐIỂM BÁN', '',
        'KẾ TOÁN KIỂM SOÁT', '', '',
        'BẾP TRƯỞNG / QUẢN LÝ SITE', '', ''
      ];
  if (hasReceiptCol) {
    ws.mergeCells(`A${signRow}:C${signRow}`);
    ws.mergeCells(`D${signRow}:F${signRow}`);
    ws.mergeCells(`G${signRow}:I${signRow}`);
    ws.mergeCells(`J${signRow}:L${signRow}`);
  } else {
    ws.mergeCells(`A${signRow}:C${signRow}`);
    ws.mergeCells(`D${signRow}:E${signRow}`);
    ws.mergeCells(`F${signRow}:H${signRow}`);
    ws.mergeCells(`I${signRow}:K${signRow}`);
  }

  const signSubRow = signRow + 1;
  ws.getRow(signSubRow).values = hasReceiptCol
    ? [
        '(Ký & ghi rõ họ tên)', '', '',
        '(Ký & ghi rõ họ tên)', '', '',
        '(Ký & ghi rõ họ tên)', '', '',
        '(Ký & đóng dấu xác nhận)', '', ''
      ]
    : [
        '(Ký & ghi rõ họ tên)', '', '',
        '(Ký & ghi rõ họ tên)', '',
        '(Ký & ghi rõ họ tên)', '', '',
        '(Ký & đóng dấu xác nhận)', '', ''
      ];
  if (hasReceiptCol) {
    ws.mergeCells(`A${signSubRow}:C${signSubRow}`);
    ws.mergeCells(`D${signSubRow}:F${signSubRow}`);
    ws.mergeCells(`G${signSubRow}:I${signSubRow}`);
    ws.mergeCells(`J${signSubRow}:L${signSubRow}`);
  } else {
    ws.mergeCells(`A${signSubRow}:C${signSubRow}`);
    ws.mergeCells(`D${signSubRow}:E${signSubRow}`);
    ws.mergeCells(`F${signSubRow}:H${signSubRow}`);
    ws.mergeCells(`I${signSubRow}:K${signSubRow}`);
  }

  [signRow, signSubRow].forEach((r, idx) => {
    const row = ws.getRow(r);
    row.height = 18;
    for (let col = 1; col <= totalCols; col++) {
      const cell = row.getCell(col);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.font = idx === 0
        ? { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF1F4E79' } }
        : { name: 'Aptos', size: 9, italic: true, color: { argb: 'FF6B7280' } };
    }
  });

  // 9. Độ rộng cột
  ws.columns = hasReceiptCol
    ? [
        { width: 7 },   // A: STT
        { width: 15 },  // B: SKU
        { width: 34 },  // C: Tên hàng hóa
        { width: 10 },  // D: ĐVT
        { width: 15 },  // E: Đơn giá
        { width: 14 },  // F: Tồn đầu kỳ
        { width: 16 },  // G: Nhập kho trong kỳ
        { width: 14 },  // H: Sử dụng kỳ
        { width: 14 },  // I: Tồn cuối kỳ
        { width: 14 },  // J: Chênh lệch
        { width: 19 },  // K: Thành tiền tồn
        { width: 24 }   // L: Ghi chú
      ]
    : [
        { width: 7 },   // A: STT
        { width: 15 },  // B: SKU
        { width: 34 },  // C: Tên hàng hóa
        { width: 10 },  // D: ĐVT
        { width: 15 },  // E: Đơn giá
        { width: 14 },  // F: Tồn kỳ trước
        { width: 14 },  // G: Sử dụng kỳ
        { width: 14 },  // H: Tồn cuối kỳ
        { width: 14 },  // I: Chênh lệch
        { width: 19 },  // J: Thành tiền tồn
        { width: 24 }   // K: Ghi chú
      ];

  // 10. Xuất tải xuống
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  if (typeof showToast === 'function') {
    showToast(`Đã xuất file Excel: ${fileName}`, 'success');
  }
}

function exportCountSlipWithXlsxFallback(
  slip: CountSlipExportData,
  fileName: string,
  siteFullLabel: string,
  countDateStr: string
): void {
  const wb = XLSX.utils.book_new();
  const lines = slip.lines || [];
  const hasReceiptCol = lines.some((l) => l.receipt_qty !== undefined && l.receipt_qty !== null);
  const rows: any[][] = [
    ['CÔNG TY CỔ PHẦN SUẤT ĂN CÔNG NGHIỆP A.KITCHEN'],
    ['Bộ phận: Quản Trị Kho Vận & Vận Hành WMS'],
    ['Địa chỉ: Tầng 2, Tòa nhà Oxygen, 628C Võ Nguyên Giáp, Phường An Khánh, TP. Hồ Chí Minh.'],
    [],
    ['PHIẾU KIỂM KÊ TỒN KHO KỲ TẠI SITE'],
    [`Mã phiếu: ${slip.count_code} | Ngày kiểm: ${countDateStr} | Điểm bán: ${siteFullLabel}`],
    [`Ghi chú: ${slip.notes || '—'}`],
    [],
    hasReceiptCol
      ? ['STT', 'Mã Hàng (SKU)', 'Tên Hàng Hóa / Vật Tư', 'ĐVT', 'Đơn Giá (VNĐ)', 'Tồn Đầu Kỳ', 'Nhập Kho Trong Kỳ', 'Sử Dụng Kỳ', 'Tồn Cuối Kỳ', 'Chênh Lệch', 'Thành Tiền Tồn (VNĐ)', 'Ghi Chú']
      : ['STT', 'Mã Hàng (SKU)', 'Tên Hàng Hóa / Vật Tư', 'ĐVT', 'Đơn Giá (VNĐ)', 'Tồn Kỳ Trước', 'Sử Dụng Kỳ', 'Tồn Cuối Kỳ', 'Chênh Lệch', 'Thành Tiền Tồn (VNĐ)', 'Ghi Chú']
  ];

  let sumOpening = 0;
  let sumReceipt = 0;
  let sumUsage = 0;
  let sumClosing = 0;
  let sumDiff = 0;
  let sumClosingValue = 0;

  lines.forEach((l, i) => {
    const book = Number(l.book_qty) || 0;
    const rec = hasReceiptCol ? (Number(l.receipt_qty) || 0) : 0;
    const avail = book + rec;
    const cnt = Number(l.count_qty) || 0;
    const usage = l.usage_qty !== undefined && l.usage_qty !== null ? (Number(l.usage_qty) || 0) : Math.max(0, avail - cnt);
    const diff = l.diff_qty !== undefined && l.diff_qty !== null ? (Number(l.diff_qty) || 0) : (cnt - avail);
    const price = Number(l.unit_price) || 0;
    const val = cnt * price;
    sumOpening += book;
    sumReceipt += rec;
    sumUsage += usage;
    sumClosing += cnt;
    sumDiff += diff;
    sumClosingValue += val;

    rows.push(hasReceiptCol
      ? [i + 1, l.item_code, l.item_name || l.item_code, l.unit || '', price, book, rec, usage, cnt, diff, val, l.note || '']
      : [i + 1, l.item_code, l.item_name || l.item_code, l.unit || '', price, book, usage, cnt, diff, val, l.note || '']
    );
  });

  rows.push(hasReceiptCol
    ? ['TỔNG CỘNG', '', `${lines.length} mặt hàng`, '', '', sumOpening, sumReceipt, sumUsage, sumClosing, sumDiff, sumClosingValue, '']
    : ['TỔNG CỘNG', '', `${lines.length} mặt hàng`, '', '', sumOpening, sumUsage, sumClosing, sumDiff, sumClosingValue, '']
  );

  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Phieu_Kiem_Ke');
  XLSX.writeFile(wb, fileName);

  if (typeof showToast === 'function') {
    showToast(`Đã xuất file Excel: ${fileName}`, 'success');
  }
}
