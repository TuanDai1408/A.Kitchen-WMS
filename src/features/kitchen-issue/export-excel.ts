import { KitchenIssueSlip } from './types';
import { getSiteFullLabel, parseIssuePurpose } from './helpers';

declare const XLSX: any;
declare const ExcelJS: any;
declare const showToast: (msg: string, type?: string) => void;

function fmtDateDdMmYyyy(dateStr?: string): string {
  if (!dateStr) return '……/……/………';
  const clean = String(dateStr).trim().slice(0, 10);
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return clean;
}

/**
 * Xuất Phiếu Đề Nghị Xuất Nguyên Vật Liệu theo đúng biểu mẫu AKT-BM-PhieuXuatNVL-DungChung-v1.0
 */
export async function exportKitchenIssueExcel(issue: KitchenIssueSlip): Promise<void> {
  if (!issue || !issue.lines || issue.lines.length === 0) {
    if (typeof showToast === 'function') {
      showToast('Không có dữ liệu mặt hàng để xuất Excel', 'warning');
    }
    return;
  }

  const safeDate = (issue.issue_date || '').replace(/-/g, '');
  const fileName = `AKT-PhieuXuatNVL_${issue.issue_code}_${safeDate}.xlsx`;
  const siteFullLabel = getSiteFullLabel(issue.site_code);

  try {
    if (typeof ExcelJS !== 'undefined') {
      await exportWithExcelJS(issue, fileName, siteFullLabel);
      return;
    }

    if (typeof XLSX !== 'undefined') {
      exportWithXlsxFallback(issue, fileName, siteFullLabel);
      return;
    }

    if (typeof showToast === 'function') {
      showToast('Lỗi: Thư viện xuất Excel chưa sẵn sàng', 'error');
    }
  } catch (err: any) {
    console.error('exportKitchenIssueExcel error:', err);
    if (typeof showToast === 'function') {
      showToast('Lỗi khi xuất file Excel phiếu xuất kho: ' + err.message, 'error');
    }
  }
}

async function exportWithExcelJS(
  issue: KitchenIssueSlip,
  fileName: string,
  siteFullLabel: string
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'A.KITCHEN WMS';
  wb.lastModifiedBy = issue.issuer_name || 'Bếp trưởng';
  wb.created = new Date();
  wb.modified = new Date();

  const ws = wb.addWorksheet('Phiếu xuất NVL', {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      margins: {
        left: 0.59,
        right: 0.59,
        top: 0.43,
        bottom: 0.43,
        header: 0.5,
        footer: 0.2
      }
    },
    headerFooter: {
      oddFooter: '&C&"Times New Roman"&9 A.Kitchen - Phiếu đề nghị xuất nguyên vật liệu   |   Trang &P/&N'
    }
  });

  ws.columns = [
    { width: 8 },
    { width: 12 },
    { width: 26 },
    { width: 8 },
    { width: 12 },
    { width: 16 },
    { width: 30 }
  ];

  const thinBlack = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };
  const labelFill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE8E8E8' }
  };
  const headerFill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFD9D9D9' }
  };

  const applyRangeBorder = (fromCol: number, toCol: number, rowNum: number) => {
    const row = ws.getRow(rowNum);
    for (let c = fromCol; c <= toCol; c++) {
      row.getCell(c).border = thinBlack as any;
    }
  };

  // Logo
  let logoBuffer: ArrayBuffer | null = null;
  for (const logoUrl of ['/assets/brand/logo-phieu-xuat.png', '/assets/brand/logo-mark.png']) {
    try {
      const res = await fetch(logoUrl);
      if (res.ok) {
        logoBuffer = await res.arrayBuffer();
        break;
      }
    } catch (_) {}
  }

  // Row 1: Logo + Tiêu đề + Số phiếu / Ngày lập
  ws.getRow(1).height = 62;
  applyRangeBorder(1, 7, 1);

  if (logoBuffer) {
    const imageId = wb.addImage({
      buffer: logoBuffer,
      extension: 'png'
    });
    ws.addImage(imageId, {
      tl: { col: 0.08, row: 0.14 },
      ext: { width: 50, height: 53 }
    });
  }

  ws.mergeCells('B1:E1');
  const titleCell = ws.getCell('B1');
  titleCell.value = 'PHIẾU ĐỀ NGHỊ XUẤT NGUYÊN VẬT LIỆU';
  titleCell.font = { name: 'Times New Roman', size: 15, bold: true, color: { argb: 'FF000000' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  ws.mergeCells('F1:G1');
  const metaCell = ws.getCell('F1');
  const dateDisplay = fmtDateDdMmYyyy(issue.issue_date);
  metaCell.value = `Số phiếu: ${issue.issue_code || '………………'}\nNgày lập: ${dateDisplay}`;
  metaCell.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  metaCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Row 2: Spacer
  ws.getRow(2).height = 8;

  // Row 3: A. THÔNG TIN CHUNG
  ws.mergeCells('A3:G3');
  const secACell = ws.getCell('A3');
  secACell.value = 'A. THÔNG TIN CHUNG';
  secACell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  secACell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Row 4: Site / Kho xuất & Ngày xuất kho
  ws.getRow(4).height = 24;
  ws.mergeCells('A4:B4');
  ws.mergeCells('D4:E4');
  ws.mergeCells('F4:G4');
  applyRangeBorder(1, 7, 4);

  const a4 = ws.getCell('A4');
  a4.value = 'Site / Kho xuất';
  a4.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  a4.fill = labelFill as any;
  a4.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
  ws.getCell('B4').fill = labelFill as any;

  const c4 = ws.getCell('C4');
  c4.value = siteFullLabel;
  c4.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  c4.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  const d4 = ws.getCell('D4');
  d4.value = 'Ngày xuất kho';
  d4.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  d4.fill = labelFill as any;
  d4.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
  ws.getCell('E4').fill = labelFill as any;

  const f4 = ws.getCell('F4');
  f4.value = dateDisplay;
  f4.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  f4.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Row 5: Bộ phận nhận hàng & Người lập phiếu
  ws.getRow(5).height = 24;
  ws.mergeCells('A5:B5');
  ws.mergeCells('D5:E5');
  ws.mergeCells('F5:G5');
  applyRangeBorder(1, 7, 5);

  const a5 = ws.getCell('A5');
  a5.value = 'Bộ phận nhận hàng';
  a5.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  a5.fill = labelFill as any;
  a5.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
  ws.getCell('B5').fill = labelFill as any;

  const c5 = ws.getCell('C5');
  c5.value = issue.receiver_name || 'Bếp';
  c5.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  c5.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  const d5 = ws.getCell('D5');
  d5.value = 'Người lập phiếu';
  d5.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  d5.fill = labelFill as any;
  d5.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
  ws.getCell('E5').fill = labelFill as any;

  const f5 = ws.getCell('F5');
  f5.value = issue.issuer_name || '';
  f5.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  f5.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Row 6: Spacer
  ws.getRow(6).height = 8;

  // Row 7: B. MỤC ĐÍCH XUẤT
  ws.mergeCells('A7:G7');
  const secBCell = ws.getCell('A7');
  secBCell.value = 'B. MỤC ĐÍCH XUẤT';
  secBCell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  secBCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  const parsedPurpose = parseIssuePurpose(issue.meal_shift);
  const checkNgoaiDinhMuc = parsedPurpose.purpose === 'Ngoài định mức (đã có duyệt)' ? '☑' : '☐';
  const checkDieuChuyen = parsedPurpose.purpose === 'Điều chuyển sang site khác' ? '☑' : '☐';
  const checkVtth = parsedPurpose.purpose === 'Vật tư tiêu hao (VTTH)' ? '☑' : '☐';
  const checkKhac = parsedPurpose.purpose === 'Khác' ? '☑' : '☐';

  // Row 8: Checkboxes 1 & 2
  ws.getRow(8).height = 24;
  ws.mergeCells('B8:C8');
  ws.mergeCells('E8:G8');
  applyRangeBorder(1, 7, 8);

  const a8 = ws.getCell('A8');
  a8.value = checkNgoaiDinhMuc;
  a8.font = { name: 'Times New Roman', size: 14, color: { argb: 'FF000000' } };
  a8.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  const b8 = ws.getCell('B8');
  b8.value = 'Ngoài định mức (đã có duyệt)';
  b8.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  b8.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  const d8 = ws.getCell('D8');
  d8.value = checkDieuChuyen;
  d8.font = { name: 'Times New Roman', size: 14, color: { argb: 'FF000000' } };
  d8.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  const e8 = ws.getCell('E8');
  e8.value = `Điều chuyển sang site khác. Site nhận: ${
    parsedPurpose.purpose === 'Điều chuyển sang site khác' && parsedPurpose.detail
      ? parsedPurpose.detail
      : '……………………'
  }`;
  e8.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  e8.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Row 9: Checkboxes 3 & 4
  ws.getRow(9).height = 24;
  ws.mergeCells('B9:C9');
  ws.mergeCells('E9:G9');
  applyRangeBorder(1, 7, 9);

  const a9 = ws.getCell('A9');
  a9.value = checkVtth;
  a9.font = { name: 'Times New Roman', size: 14, color: { argb: 'FF000000' } };
  a9.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  const b9 = ws.getCell('B9');
  b9.value = 'Vật tư tiêu hao (VTTH)';
  b9.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  b9.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  const d9 = ws.getCell('D9');
  d9.value = checkKhac;
  d9.font = { name: 'Times New Roman', size: 14, color: { argb: 'FF000000' } };
  d9.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  const e9 = ws.getCell('E9');
  e9.value = `Khác: ${
    parsedPurpose.purpose === 'Khác' && parsedPurpose.detail
      ? parsedPurpose.detail
      : '………………………………………………'
  }`;
  e9.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  e9.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Row 10: Spacer
  ws.getRow(10).height = 8;

  // Row 11: C. DANH MỤC NGUYÊN VẬT LIỆU ĐỀ NGHỊ XUẤT
  ws.mergeCells('A11:G11');
  const secCCell = ws.getCell('A11');
  secCCell.value = 'C. DANH MỤC NGUYÊN VẬT LIỆU ĐỀ NGHỊ XUẤT';
  secCCell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  secCCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Row 12: Table Header
  const headerRow = ws.getRow(12);
  headerRow.height = 28;
  headerRow.values = ['STT', 'Mã hàng', 'Tên nguyên vật liệu', 'ĐVT', 'SL thực xuất', 'Số lô / HSD', 'Ghi chú'];
  for (let col = 1; col <= 7; col++) {
    const cell = headerRow.getCell(col);
    cell.fill = headerFill as any;
    cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = thinBlack as any;
  }

  // Rows 13+: Data rows (tối thiểu 15 dòng đúng biểu mẫu)
  const lines = issue.lines || [];
  const totalTableRows = Math.max(15, lines.length);
  let curRow = 13;

  for (let i = 0; i < totalTableRows; i++) {
    const item = lines[i];
    const row = ws.getRow(curRow);
    row.height = 24;

    if (item) {
      row.values = [
        i + 1,
        item.item_code || '',
        item.item_name || item.item_code || '',
        item.unit || '',
        Number(item.qty) || 0,
        item.batch_hsd || '',
        item.notes || ''
      ];
    } else {
      row.values = [i + 1, '', '', '', null, '', ''];
    }

    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
    row.getCell(2).numFmt = '@';
    row.getCell(3).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
    row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    row.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(5).numFmt = '#,##0.###';
    row.getCell(6).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
    row.getCell(7).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

    for (let col = 1; col <= 7; col++) {
      const cell = row.getCell(col);
      cell.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
      cell.border = thinBlack as any;
    }
    curRow++;
  }

  // Note row
  const noteRowIdx = curRow;
  ws.getRow(noteRowIdx).height = 18;
  ws.mergeCells(`A${noteRowIdx}:G${noteRowIdx}`);
  const noteCell = ws.getCell(`A${noteRowIdx}`);
  const extraSlipNote = (issue.notes || '').trim();
  noteCell.value = extraSlipNote
    ? `Ghi chú: ĐVT ghi đúng đơn vị trên hệ thống (kg, gói, thùng, hộp, lít...). Ghi chú phiếu: ${extraSlipNote}`
    : 'Ghi chú: ĐVT ghi đúng đơn vị trên hệ thống (kg, gói, thùng, hộp, lít...).';
  noteCell.font = { name: 'Times New Roman', size: 10, italic: true, color: { argb: 'FF000000' } };
  noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  // Spacer row
  const spacerRowIdx = noteRowIdx + 1;
  ws.getRow(spacerRowIdx).height = 10;

  // Signature block (2 rows)
  const signHeaderIdx = spacerRowIdx + 1;
  const signBodyIdx = signHeaderIdx + 1;

  ws.getRow(signHeaderIdx).height = 22;
  ws.mergeCells(`A${signHeaderIdx}:C${signHeaderIdx}`);
  ws.mergeCells(`D${signHeaderIdx}:F${signHeaderIdx}`);
  applyRangeBorder(1, 7, signHeaderIdx);

  const sh1 = ws.getCell(`A${signHeaderIdx}`);
  sh1.value = 'Người lập phiếu';
  const sh2 = ws.getCell(`D${signHeaderIdx}`);
  sh2.value = 'Người nhận hàng';
  const sh3 = ws.getCell(`G${signHeaderIdx}`);
  sh3.value = 'Quản lý';

  for (let col = 1; col <= 7; col++) {
    const cell = ws.getRow(signHeaderIdx).getCell(col);
    cell.fill = labelFill as any;
    cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  ws.getRow(signBodyIdx).height = 70;
  ws.mergeCells(`A${signBodyIdx}:C${signBodyIdx}`);
  ws.mergeCells(`D${signBodyIdx}:F${signBodyIdx}`);
  applyRangeBorder(1, 7, signBodyIdx);

  ws.getCell(`A${signBodyIdx}`).value = `(Ký, ghi rõ họ tên)\n\n\nHọ tên: ${issue.issuer_name || '…………………'}`;
  ws.getCell(`D${signBodyIdx}`).value = `(Ký, ghi rõ họ tên)\n\n\nHọ tên: ${issue.receiver_name || '…………………'}`;
  ws.getCell(`G${signBodyIdx}`).value = `(Ký, ghi rõ họ tên)\n\n\nHọ tên: …………………`;

  for (let col = 1; col <= 7; col++) {
    const cell = ws.getRow(signBodyIdx).getCell(col);
    cell.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'bottom', wrapText: true };
  }

  // Sheet 2: Hướng dẫn (theo đúng mẫu template)
  const wsGuide = wb.addWorksheet('Hướng dẫn', {
    views: [{ showGridLines: false }]
  });
  wsGuide.columns = [
    { width: 26 },
    { width: 16 },
    { width: 30 },
    { width: 8 },
    { width: 14 },
    { width: 16 },
    { width: 26 }
  ];

  const guideTitle = wsGuide.getCell('A1');
  guideTitle.value = 'HƯỚNG DẪN ĐIỀN PHIẾU';
  guideTitle.font = { name: 'Times New Roman', size: 13, bold: true, color: { argb: 'FF000000' } };

  const guideLines: Array<[number, string, boolean]> = [
    [3, "Ô cần nhập (sheet 'Phiếu xuất NVL'):", true],
    [4, '  • Số phiếu, Ngày lập: ô trên cùng bên phải (sửa trực tiếp phần ……).', false],
    [5, '  • Mục A: Site / Kho xuất, Bộ phận nhận hàng, Người lập phiếu (ô trống); Ngày xuất kho.', false],
    [6, '  • Mục B: bấm vào ô ☐ → chọn ☑ trong danh sách thả xuống (chỉ chọn 1 mục đích).', false],
    [7, '  • Mục C: Mã hàng, Tên NVL, ĐVT (có danh sách gợi ý, vẫn gõ đơn vị khác được), SL thực xuất (chỉ nhận số ≥ 0), Số lô / HSD, Ghi chú.', false],
    [8, '  • Phần chữ ký: ký tay sau khi in (A4 dọc, tự co vừa 1 trang).', false],
    [10, 'Ví dụ một dòng hàng hợp lệ (chỉ minh họa, không nằm trong phiếu):', true]
  ];
  guideLines.forEach(([rIdx, text, bold]) => {
    const cell = wsGuide.getCell(`A${rIdx}`);
    cell.value = text;
    cell.font = { name: 'Times New Roman', size: 11, bold, color: { argb: 'FF000000' } };
  });

  const exHeader = wsGuide.getRow(11);
  exHeader.height = 24;
  exHeader.values = ['STT', 'Mã hàng', 'Tên nguyên vật liệu', 'ĐVT', 'SL thực xuất', 'Số lô / HSD', 'Ghi chú'];
  for (let col = 1; col <= 7; col++) {
    const c = exHeader.getCell(col);
    c.fill = headerFill as any;
    c.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = thinBlack as any;
  }

  const exRow = wsGuide.getRow(12);
  exRow.height = 22;
  exRow.values = [1, 'NVL0012', 'Gạo thơm ST25', 'kg', 25.5, 'L2411-03 / 30/06/2027', 'Xuất bổ sung ca chiều'];
  for (let col = 1; col <= 7; col++) {
    const c = exRow.getCell(col);
    c.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
    c.border = thinBlack as any;
  }

  const exFooter = wsGuide.getCell('A14');
  exFooter.value = 'Mã hàng, tên NVL và số lô trong ví dụ là dữ liệu giả định để minh họa định dạng.';
  exFooter.font = { name: 'Times New Roman', size: 10, italic: true, color: { argb: 'FF000000' } };

  // Trigger download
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
  URL.revokeObjectURL(url);

  if (typeof showToast === 'function') {
    showToast(`Đã xuất file Excel phiếu đề nghị xuất NVL: ${fileName}`, 'success');
  }
}

function exportWithXlsxFallback(
  issue: KitchenIssueSlip,
  fileName: string,
  siteFullLabel: string
): void {
  const wb = XLSX.utils.book_new();
  const parsedPurpose = parseIssuePurpose(issue.meal_shift);
  const dateDisplay = fmtDateDdMmYyyy(issue.issue_date);

  const aoa: any[][] = [
    ['', 'PHIẾU ĐỀ NGHỊ XUẤT NGUYÊN VẬT LIỆU', '', '', '', `Số phiếu: ${issue.issue_code}\nNgày lập: ${dateDisplay}`, ''],
    [],
    ['A. THÔNG TIN CHUNG', '', '', '', '', '', ''],
    ['Site / Kho xuất', '', siteFullLabel, 'Ngày xuất kho', '', dateDisplay, ''],
    ['Bộ phận nhận hàng', '', issue.receiver_name || 'Bếp', 'Người lập phiếu', '', issue.issuer_name || '', ''],
    [],
    ['B. MỤC ĐÍCH XUẤT', '', '', '', '', '', ''],
    [
      parsedPurpose.purpose === 'Ngoài định mức (đã có duyệt)' ? '☑' : '☐',
      'Ngoài định mức (đã có duyệt)',
      '',
      parsedPurpose.purpose === 'Điều chuyển sang site khác' ? '☑' : '☐',
      `Điều chuyển sang site khác. Site nhận: ${parsedPurpose.purpose === 'Điều chuyển sang site khác' && parsedPurpose.detail ? parsedPurpose.detail : '……………………'}`,
      '',
      ''
    ],
    [
      parsedPurpose.purpose === 'Vật tư tiêu hao (VTTH)' ? '☑' : '☐',
      'Vật tư tiêu hao (VTTH)',
      '',
      parsedPurpose.purpose === 'Khác' ? '☑' : '☐',
      `Khác: ${parsedPurpose.purpose === 'Khác' && parsedPurpose.detail ? parsedPurpose.detail : '………………………………………………'}`,
      '',
      ''
    ],
    [],
    ['C. DANH MỤC NGUYÊN VẬT LIỆU ĐỀ NGHỊ XUẤT', '', '', '', '', '', ''],
    ['STT', 'Mã hàng', 'Tên nguyên vật liệu', 'ĐVT', 'SL thực xuất', 'Số lô / HSD', 'Ghi chú']
  ];

  const lines = issue.lines || [];
  const totalTableRows = Math.max(15, lines.length);
  for (let i = 0; i < totalTableRows; i++) {
    const item = lines[i];
    if (item) {
      aoa.push([
        i + 1,
        item.item_code || '',
        item.item_name || item.item_code || '',
        item.unit || '',
        Number(item.qty) || 0,
        item.batch_hsd || '',
        item.notes || ''
      ]);
    } else {
      aoa.push([i + 1, '', '', '', '', '', '']);
    }
  }

  aoa.push([
    issue.notes
      ? `Ghi chú: ĐVT ghi đúng đơn vị trên hệ thống (kg, gói, thùng, hộp, lít...). Ghi chú phiếu: ${issue.notes}`
      : 'Ghi chú: ĐVT ghi đúng đơn vị trên hệ thống (kg, gói, thùng, hộp, lít...).'
  ]);
  aoa.push([]);
  aoa.push(['Người lập phiếu', '', '', 'Người nhận hàng', '', '', 'Quản lý']);
  aoa.push([
    `(Ký, ghi rõ họ tên)\n\n\nHọ tên: ${issue.issuer_name || '…………………'}`,
    '',
    '',
    `(Ký, ghi rõ họ tên)\n\n\nHọ tên: ${issue.receiver_name || '…………………'}`,
    '',
    '',
    '(Ký, ghi rõ họ tên)\n\n\nHọ tên: …………………'
  ]);

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ showGridLines: false }];
  ws['!sheetViews'] = [{ showGridLines: false }];
  ws['!cols'] = [
    { wch: 8 },
    { wch: 12 },
    { wch: 26 },
    { wch: 8 },
    { wch: 12 },
    { wch: 16 },
    { wch: 30 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Phiếu xuất NVL');
  XLSX.writeFile(wb, fileName);

  if (typeof showToast === 'function') {
    showToast(`Đã xuất file Excel phiếu đề nghị xuất NVL: ${fileName}`, 'success');
  }
}
