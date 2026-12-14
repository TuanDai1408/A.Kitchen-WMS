/**
 * BOM Planner Excel Engine
 * - Download clean BOMCOST import template (.xlsx) for Nutritionists
 * - Parse BOTH the standard WebApp template AND IaChia Google Sheet BOMCOST export (.xlsx)
 * - Export Purchase Order Excel (.xlsx) split by Delivery Rule trips
 * - Export Daily Warehouse Picking Slip (.xlsx) split by Sáng / Trưa / Tối
 */

export interface BomIngredient {
  code: string;
  name: string;
  group: string;
  unit: string;
  gramPerUnit: number;
  price: number;
}

export interface BomDishItem {
  ingCode: string;
  ingName: string;
  group: string;
  unit: string;
  cookedGram: number;
  yf: number;
  ep: number;
  wastePct: number;
  qtyPerPortion: number;
  price: number;
}

export interface BomDish {
  code: string;
  name: string;
  category: string;
  items: BomDishItem[];
}

export interface BomMenuEntry {
  day: string;      // 'Thứ 2' | 'Thứ 3' | 'Thứ 4' | 'Thứ 5' | 'Thứ 6' | 'Thứ 7' | 'Chủ nhật'
  shift: string;    // 'Sáng' | 'Trưa' | 'Tối'
  category: string; // 'Mặn' | 'Rau' | 'Canh' | 'Cơm' | 'Tráng miệng' | 'Món sáng' | ...
  dishCode: string;
  dishName: string;
}

export interface BomWeekData {
  id?: number;
  site_code: string;
  week_code: string;
  week_label: string;
  start_date: string;
  ingredients: BomIngredient[];
  dishes: BomDish[];
  menu: BomMenuEntry[];
  updated_by?: string;
  updated_at?: string;
}

export interface DeliveryTrip {
  id: string;
  name: string;
  deliveryDay: string;
  coverDays: string[];
  coverShifts: string[];
  itemGroups: string[]; // empty = all groups
}

export interface DeliveryRuleProfile {
  id: string;
  site_code: string;
  rule_name: string;
  is_default: boolean;
  is_preset?: boolean;
  trips: DeliveryTrip[];
}

export const DAYS_OF_WEEK = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'] as const;
export const SHIFTS_OF_DAY = ['Sáng', 'Trưa', 'Tối'] as const;

export function normalizeDayLabel(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('2') || s === 't2' || s === 'mon') return 'Thứ 2';
  if (s.includes('3') || s === 't3' || s === 'tue') return 'Thứ 3';
  if (s.includes('4') || s === 't4' || s === 'wed') return 'Thứ 4';
  if (s.includes('5') || s === 't5' || s === 'thu') return 'Thứ 5';
  if (s.includes('6') || s === 't6' || s === 'fri') return 'Thứ 6';
  if (s.includes('7') || s === 't7' || s === 'sat') return 'Thứ 7';
  if (s.includes('chủ') || s.includes('chu') || s === 'cn' || s === 'sun' || s.includes('8')) return 'Chủ nhật';
  return '';
}

export function normalizeShiftLabel(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('sáng') || s.includes('sang')) return 'Sáng';
  if (s.includes('trưa') || s.includes('trua')) return 'Trưa';
  if (s.includes('tối') || s.includes('toi') || s.includes('chiều') || s.includes('chieu')) return 'Tối';
  return '';
}

function parseNum(v: any, fallback = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (v === null || v === undefined) return fallback;
  let s = String(v).trim();
  if (!s || s === '#REF!' || s === '#DIV/0!' || s === '#N/A' || s === '#VALUE!') return fallback;
  const isPct = s.endsWith('%');
  s = s.replace(/%/g, '').replace(/\s+/g, '');
  // Handle Vietnamese number formatting: 120.856 or 0,0800
  if (s.includes('.') && s.includes(',')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length !== 3) {
      s = s.replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes('.')) {
    const parts = s.split('.');
    if (parts.length >= 2 && parts.slice(1).every(p => p.length === 3)) {
      s = s.replace(/\./g, '');
    }
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return fallback;
  return isPct ? n / 100 : n;
}

function normKey(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function triggerExcelDownload(buf: ArrayBuffer, filename: string): void {
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Built-in IaChia sample dataset (real dishes & ingredients from IaChia BOMCOST)
 */
export function getIaChiaSampleWeek(siteCode: string): BomWeekData {
  const ingredients: BomIngredient[] = [
    { code: '5100003277', name: 'Thịt heo xào', group: 'BTP đạm từ BTT', unit: 'KG', gramPerUnit: 1000, price: 96735 },
    { code: '6200017820', name: 'Trứng cút Vinaegg thanh trùng', group: 'BTP đạm từ BTT', unit: 'Quả', gramPerUnit: 10, price: 780 },
    { code: '5100003597', name: 'SỐT KHO CN', group: 'BTP sốt từ BTT', unit: 'KG', gramPerUnit: 1000, price: 28763 },
    { code: '5100003272', name: 'Chả cá basa luộc', group: 'BTP đạm từ BTT', unit: 'KG', gramPerUnit: 1000, price: 85986 },
    { code: '5100003278', name: 'Thịt heo bằm xào', group: 'BTP đạm từ BTT', unit: 'KG', gramPerUnit: 1000, price: 74019 },
    { code: '5100003267', name: 'Gà phi lê chiên bột', group: 'BTP đạm từ BTT', unit: 'KG', gramPerUnit: 1000, price: 89066 },
    { code: '5100000460', name: 'Xíu Mại SBF', group: 'BTP đạm từ BTT', unit: 'KG', gramPerUnit: 1000, price: 88445 },
    { code: '5100003269', name: 'Sốt cà chua', group: 'BTP sốt từ BTT', unit: 'KG', gramPerUnit: 1000, price: 26440 },
    { code: '6200009720', name: 'Su hào SACN', group: 'Rau củ (site tự mua)', unit: 'KG', gramPerUnit: 1000, price: 18000 },
    { code: '6200009691', name: 'Cà rốt SACN', group: 'Rau củ (site tự mua)', unit: 'KG', gramPerUnit: 1000, price: 16000 },
    { code: '6200009710', name: 'Khoai tây vàng SACN', group: 'Rau củ (site tự mua)', unit: 'KG', gramPerUnit: 1000, price: 16000 },
    { code: '6200009708', name: 'Hành lá SACN', group: 'Rau củ (site tự mua)', unit: 'KG', gramPerUnit: 1000, price: 35000 },
    { code: 'GL-BAPCAI', name: 'Bắp cải trắng SACN', group: 'Rau củ (site tự mua)', unit: 'KG', gramPerUnit: 1000, price: 14000 },
    { code: 'GL-DUDU', name: 'Đu đủ xanh SACN', group: 'Rau củ (site tự mua)', unit: 'KG', gramPerUnit: 1000, price: 13000 },
    { code: 'GL-GAO', name: 'Gạo Đài Thơm 8', group: 'Gạo & Hàng khô', unit: 'KG', gramPerUnit: 1000, price: 16600 },
    { code: 'GL-COTND', name: 'Cốt Nước Dùng', group: 'BTP sốt từ BTT', unit: 'KG', gramPerUnit: 1000, price: 30090 },
    { code: 'TRANGMIENG', name: 'Tráng miệng SACN', group: 'Combo SACN', unit: 'Phần', gramPerUnit: 17, price: 2080 }
  ];

  const dishes: BomDish[] = [
    {
      code: 'S001',
      name: 'Cháo thịt bằm cà rốt',
      category: 'Món sáng',
      items: [
        { ingCode: 'GL-GAO', ingName: 'Gạo Đài Thơm 8', group: 'Gạo & Hàng khô', unit: 'KG', cookedGram: 45, yf: 1, ep: 1, wastePct: 0, qtyPerPortion: 0.045, price: 16600 },
        { ingCode: '5100003278', ingName: 'Thịt heo bằm xào', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 25, yf: 1, ep: 1, wastePct: 0.05, qtyPerPortion: 0.0263, price: 74019 },
        { ingCode: '6200009691', ingName: 'Cà rốt SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 15, yf: 1, ep: 0.785, wastePct: 0, qtyPerPortion: 0.0191, price: 16000 },
        { ingCode: '6200009708', ingName: 'Hành lá SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 2, yf: 1, ep: 0.8, wastePct: 0, qtyPerPortion: 0.0025, price: 35000 }
      ]
    },
    {
      code: 'M001',
      name: 'Thịt heo kho rau củ',
      category: 'Mặn',
      items: [
        { ingCode: '5100003277', ingName: 'Thịt heo xào', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 35, yf: 1, ep: 1, wastePct: 0.05, qtyPerPortion: 0.0368, price: 96735 },
        { ingCode: '6200009710', ingName: 'Khoai tây vàng SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 15, yf: 1, ep: 0.8004, wastePct: 0, qtyPerPortion: 0.0187, price: 16000 },
        { ingCode: '6200009691', ingName: 'Cà rốt SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 10, yf: 1, ep: 0.7854, wastePct: 0, qtyPerPortion: 0.0127, price: 16000 },
        { ingCode: '5100003597', ingName: 'SỐT KHO CN', group: 'BTP sốt từ BTT', unit: 'KG', cookedGram: 15, yf: 1, ep: 1, wastePct: 0.02, qtyPerPortion: 0.0153, price: 28763 }
      ]
    },
    {
      code: 'M003',
      name: 'Thịt kho trứng cút',
      category: 'Mặn',
      items: [
        { ingCode: '5100003277', ingName: 'Thịt heo xào', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 30, yf: 1, ep: 1, wastePct: 0.05, qtyPerPortion: 0.0316, price: 96735 },
        { ingCode: '6200017820', ingName: 'Trứng cút Vinaegg thanh trùng', group: 'BTP đạm từ BTT', unit: 'Quả', cookedGram: 30, yf: 1, ep: 1, wastePct: 0, qtyPerPortion: 3, price: 780 },
        { ingCode: '5100003597', ingName: 'SỐT KHO CN', group: 'BTP sốt từ BTT', unit: 'KG', cookedGram: 20, yf: 1, ep: 1, wastePct: 0.02, qtyPerPortion: 0.0204, price: 28763 }
      ]
    },
    {
      code: 'M008',
      name: 'Xíu mại sốt cà',
      category: 'Mặn',
      items: [
        { ingCode: '5100000460', ingName: 'Xíu Mại SBF', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 60, yf: 1, ep: 1, wastePct: 0.05, qtyPerPortion: 0.0632, price: 88445 },
        { ingCode: '5100003269', ingName: 'Sốt cà chua', group: 'BTP sốt từ BTT', unit: 'KG', cookedGram: 15, yf: 1, ep: 1, wastePct: 0.02, qtyPerPortion: 0.0153, price: 26440 }
      ]
    },
    {
      code: 'M009',
      name: 'Gà tẩm bột chiên',
      category: 'Mặn',
      items: [
        { ingCode: '5100003267', ingName: 'Gà phi lê chiên bột', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 60, yf: 1, ep: 1, wastePct: 0.2, qtyPerPortion: 0.075, price: 89066 }
      ]
    },
    {
      code: 'R001',
      name: 'Bắp cải xào chả cá',
      category: 'Rau',
      items: [
        { ingCode: 'GL-BAPCAI', ingName: 'Bắp cải trắng SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 60, yf: 1, ep: 0.62, wastePct: 0, qtyPerPortion: 0.0964, price: 14000 },
        { ingCode: '5100003272', ingName: 'Chả cá basa luộc', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 15, yf: 1, ep: 1, wastePct: 0.05, qtyPerPortion: 0.0158, price: 85986 },
        { ingCode: '6200009708', ingName: 'Hành lá SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 1.2, yf: 1, ep: 0.8, wastePct: 0, qtyPerPortion: 0.0015, price: 35000 }
      ]
    },
    {
      code: 'R002',
      name: 'Su hào xào thịt bằm',
      category: 'Rau',
      items: [
        { ingCode: '6200009720', ingName: 'Su hào SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 60, yf: 1, ep: 0.65, wastePct: 0, qtyPerPortion: 0.092, price: 18000 },
        { ingCode: '5100003278', ingName: 'Thịt heo bằm xào', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 15, yf: 1, ep: 1, wastePct: 0.05, qtyPerPortion: 0.0158, price: 74019 }
      ]
    },
    {
      code: 'C001',
      name: 'Canh đu đủ thịt bằm',
      category: 'Canh',
      items: [
        { ingCode: 'GL-DUDU', ingName: 'Đu đủ xanh SACN', group: 'Rau củ (site tự mua)', unit: 'KG', cookedGram: 40, yf: 1, ep: 0.64, wastePct: 0, qtyPerPortion: 0.0624, price: 13000 },
        { ingCode: 'GL-COTND', ingName: 'Cốt Nước Dùng', group: 'BTP sốt từ BTT', unit: 'KG', cookedGram: 25, yf: 1, ep: 1, wastePct: 0, qtyPerPortion: 0.025, price: 30090 },
        { ingCode: '5100003278', ingName: 'Thịt heo bằm xào', group: 'BTP đạm từ BTT', unit: 'KG', cookedGram: 10, yf: 1, ep: 1, wastePct: 0.05, qtyPerPortion: 0.0105, price: 74019 }
      ]
    },
    {
      code: 'COM',
      name: 'Cơm trắng',
      category: 'Cơm',
      items: [
        { ingCode: 'GL-GAO', ingName: 'Gạo Đài Thơm 8', group: 'Gạo & Hàng khô', unit: 'KG', cookedGram: 117.2, yf: 1, ep: 1, wastePct: 0, qtyPerPortion: 0.1172, price: 16600 }
      ]
    },
    {
      code: 'TM01',
      name: 'Tráng miệng SACN',
      category: 'Tráng miệng',
      items: [
        { ingCode: 'TRANGMIENG', ingName: 'Tráng miệng SACN', group: 'Combo SACN', unit: 'Phần', cookedGram: 17, yf: 1, ep: 1, wastePct: 0, qtyPerPortion: 1, price: 2080 }
      ]
    }
  ];

  const menu: BomMenuEntry[] = [
    // Thứ 2
    { day: 'Thứ 2', shift: 'Sáng', category: 'Món sáng', dishCode: 'S001', dishName: 'Cháo thịt bằm cà rốt' },
    { day: 'Thứ 2', shift: 'Trưa', category: 'Mặn', dishCode: 'M001', dishName: 'Thịt heo kho rau củ' },
    { day: 'Thứ 2', shift: 'Trưa', category: 'Rau', dishCode: 'R001', dishName: 'Bắp cải xào chả cá' },
    { day: 'Thứ 2', shift: 'Trưa', category: 'Canh', dishCode: 'C001', dishName: 'Canh đu đủ thịt bằm' },
    { day: 'Thứ 2', shift: 'Trưa', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    { day: 'Thứ 2', shift: 'Trưa', category: 'Tráng miệng', dishCode: 'TM01', dishName: 'Tráng miệng SACN' },
    { day: 'Thứ 2', shift: 'Tối', category: 'Mặn', dishCode: 'M008', dishName: 'Xíu mại sốt cà' },
    { day: 'Thứ 2', shift: 'Tối', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    // Thứ 3
    { day: 'Thứ 3', shift: 'Sáng', category: 'Món sáng', dishCode: 'S001', dishName: 'Cháo thịt bằm cà rốt' },
    { day: 'Thứ 3', shift: 'Trưa', category: 'Mặn', dishCode: 'M009', dishName: 'Gà tẩm bột chiên' },
    { day: 'Thứ 3', shift: 'Trưa', category: 'Rau', dishCode: 'R002', dishName: 'Su hào xào thịt bằm' },
    { day: 'Thứ 3', shift: 'Trưa', category: 'Canh', dishCode: 'C001', dishName: 'Canh đu đủ thịt bằm' },
    { day: 'Thứ 3', shift: 'Trưa', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    { day: 'Thứ 3', shift: 'Tối', category: 'Mặn', dishCode: 'M001', dishName: 'Thịt heo kho rau củ' },
    { day: 'Thứ 3', shift: 'Tối', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    // Thứ 4
    { day: 'Thứ 4', shift: 'Sáng', category: 'Món sáng', dishCode: 'S001', dishName: 'Cháo thịt bằm cà rốt' },
    { day: 'Thứ 4', shift: 'Trưa', category: 'Mặn', dishCode: 'M008', dishName: 'Xíu mại sốt cà' },
    { day: 'Thứ 4', shift: 'Trưa', category: 'Rau', dishCode: 'R001', dishName: 'Bắp cải xào chả cá' },
    { day: 'Thứ 4', shift: 'Trưa', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    { day: 'Thứ 4', shift: 'Tối', category: 'Mặn', dishCode: 'M003', dishName: 'Thịt kho trứng cút' },
    { day: 'Thứ 4', shift: 'Tối', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    // Thứ 5
    { day: 'Thứ 5', shift: 'Sáng', category: 'Món sáng', dishCode: 'S001', dishName: 'Cháo thịt bằm cà rốt' },
    { day: 'Thứ 5', shift: 'Trưa', category: 'Mặn', dishCode: 'M003', dishName: 'Thịt kho trứng cút' },
    { day: 'Thứ 5', shift: 'Trưa', category: 'Rau', dishCode: 'R002', dishName: 'Su hào xào thịt bằm' },
    { day: 'Thứ 5', shift: 'Trưa', category: 'Canh', dishCode: 'C001', dishName: 'Canh đu đủ thịt bằm' },
    { day: 'Thứ 5', shift: 'Trưa', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    { day: 'Thứ 5', shift: 'Trưa', category: 'Tráng miệng', dishCode: 'TM01', dishName: 'Tráng miệng SACN' },
    { day: 'Thứ 5', shift: 'Tối', category: 'Mặn', dishCode: 'M009', dishName: 'Gà tẩm bột chiên' },
    { day: 'Thứ 5', shift: 'Tối', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    // Thứ 6
    { day: 'Thứ 6', shift: 'Sáng', category: 'Món sáng', dishCode: 'S001', dishName: 'Cháo thịt bằm cà rốt' },
    { day: 'Thứ 6', shift: 'Trưa', category: 'Mặn', dishCode: 'M001', dishName: 'Thịt heo kho rau củ' },
    { day: 'Thứ 6', shift: 'Trưa', category: 'Rau', dishCode: 'R001', dishName: 'Bắp cải xào chả cá' },
    { day: 'Thứ 6', shift: 'Trưa', category: 'Canh', dishCode: 'C001', dishName: 'Canh đu đủ thịt bằm' },
    { day: 'Thứ 6', shift: 'Trưa', category: 'Cơm', dishCode: 'COM', dishName: 'Cơm trắng' },
    { day: 'Thứ 6', shift: 'Trưa', category: 'Tráng miệng', dishCode: 'TM01', dishName: 'Tráng miệng SACN' }
  ];

  return {
    site_code: siteCode,
    week_code: 'Tuan_1_IaChia',
    week_label: 'Tuần 1 — Mẫu Ia Chia',
    start_date: new Date().toISOString().slice(0, 10),
    ingredients,
    dishes,
    menu
  };
}

/**
 * Download ultra-compact 1-sheet Excel template for Nutritionist to import weekly BOMCOST
 */
export async function downloadBomImportTemplate(siteCode: string): Promise<void> {
  const ExcelJS = (window as any).ExcelJS;
  if (!ExcelJS) throw new Error('Thư viện ExcelJS chưa sẵn sàng');

  const sample = getIaChiaSampleWeek(siteCode);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'A.Kitchen WMS';

  const ws = wb.addWorksheet('BOM_Tuan');

  // Title & compact instruction row (2 rows)
  ws.addRow([`TEMPLATE IMPORT BOMCOST TUẦN — SITE ${siteCode || 'ALL'} (CHỈ CẦN ĐIỀN 1 SHEET DUY NHẤT NÀY)`]);
  ws.getRow(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF1E3A8A' } };
  ws.addRow(['Hướng dẫn: Điền từng dòng nguyên liệu theo Tuần (VD: Tuần 1, Tuần 2...) · Thứ (Thứ 2 → Chủ nhật) · Bữa (Sáng / Trưa / Tối) · Tên món · Tên NVL. Có thể gộp nhiều tuần vào cùng 1 sheet để import 1 lần!']);
  ws.getRow(2).font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF475569' } };

  const headerRow = ws.addRow([
    'Tuần',
    'Thứ',
    'Bữa',
    'Loại món',
    'Mã món',
    'Tên món',
    'Mã NVL',
    'Tên NVL',
    'Nhóm NVL',
    'ĐVT',
    'Gram / 1 ĐVT',
    'ĐL chín / phần (g)',
    'YF',
    'EP',
    'Hao (%)',
    'Đơn giá (-VAT)'
  ]);
  headerRow.eachCell((c: any) => {
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  headerRow.height = 26;

  const dishMap = new Map(sample.dishes.map(d => [d.name, d]));
  const ingMap = new Map(sample.ingredients.map(i => [i.name, i]));

  sample.menu.forEach(m => {
    const dish = dishMap.get(m.dishName);
    if (!dish) return;
    dish.items.forEach(it => {
      const ing = ingMap.get(it.ingName);
      const row = ws.addRow([
        'Tuần 1',
        m.day,
        m.shift,
        m.category || dish.category,
        dish.code,
        dish.name,
        it.ingCode || ing?.code || '',
        it.ingName,
        it.group || ing?.group || '',
        it.unit || ing?.unit || 'KG',
        ing?.gramPerUnit || 1000,
        it.cookedGram,
        it.yf || 1,
        it.ep || 1,
        Number(((it.wastePct || 0) * 100).toFixed(2)),
        Math.round(it.price || ing?.price || 0)
      ]);
      row.getCell(16).numFmt = '#,##0';
    });
  });

  ws.columns = [
    { width: 10 }, { width: 10 }, { width: 9 }, { width: 14 }, { width: 10 }, { width: 26 },
    { width: 14 }, { width: 28 }, { width: 22 }, { width: 8 }, { width: 13 },
    { width: 16 }, { width: 7 }, { width: 8 }, { width: 10 }, { width: 15 }
  ];
  ws.views = [{ state: 'frozen', ySplit: 3 }];

  const buf = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buf, `Template_BOMCOST_1Sheet_${siteCode || 'Site'}.xlsx`);
}

/**
 * Multi-week 1-sheet parser: if the 1-sheet file has a "Tuần" column with multiple weeks
 * (e.g. Tuần 1..Tuần 5), splits and returns all BomWeekData[] so user imports ALL weeks in 1 click!
 */
export async function parseBomExcelMultiWeek(file: File, siteCode: string, fallbackLabel: string): Promise<BomWeekData[]> {
  const XLSX = (window as any).XLSX;
  if (!XLSX) throw new Error('Thư viện đọc Excel (XLSX) chưa sẵn sàng');

  const data = await file.arrayBuffer();
  const wb = XLSX.read(data, { type: 'array' });
  const sheetNames: string[] = wb.SheetNames || [];
  const findSheet = (candidates: string[]) => {
    for (const c of candidates) {
      const target = normKey(c);
      const found = sheetNames.find(n => normKey(n) === target || normKey(n).includes(target));
      if (found) return wb.Sheets[found];
    }
    return null;
  };

  const wsFlat = findSheet(['BOM_Tuan', 'BOM Tuan']) || (sheetNames.length === 1 ? wb.Sheets[sheetNames[0]] : null);
  if (wsFlat) {
    const rows: any[][] = XLSX.utils.sheet_to_json(wsFlat, { header: 1, defval: '' });
    let headerIdx = -1;
    for (let i = 0; i < Math.min(12, rows.length); i++) {
      const joined = rows[i].map(normKey).join('|');
      if (joined.includes('thu') && joined.includes('bua') && joined.includes('ten mon') && joined.includes('ten nvl')) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx >= 0) {
      const hdr = rows[headerIdx].map(normKey);
      const idxWeek = hdr.findIndex(h => h === 'tuan' || h === 'k_tuan' || h.includes('tuan'));
      const idxDay = hdr.findIndex(h => h === 'thu' || h.includes('ngay'));
      const idxShift = hdr.findIndex(h => h === 'bua' || h.includes('ca'));
      const idxCat = hdr.findIndex(h => h.includes('loai mon') || h.includes('nhom mon'));
      const idxDishCode = hdr.findIndex(h => h.includes('ma mon'));
      const idxDish = hdr.findIndex(h => h.includes('ten mon'));
      const idxIngCode = hdr.findIndex(h => h.includes('ma nvl'));
      const idxIng = hdr.findIndex(h => h.includes('ten nvl'));
      const idxGroup = hdr.findIndex(h => h.includes('nhom nvl') || h === 'nhom');
      const idxUnit = hdr.findIndex(h => h === 'dvt');
      const idxGram = hdr.findIndex(h => h.includes('gram'));
      const idxCooked = hdr.findIndex(h => h.includes('dl chin') || h.includes('dinh luong chin'));
      const idxYf = hdr.findIndex(h => h === 'yf' || h.startsWith('yf'));
      const idxEp = hdr.findIndex(h => h === 'ep' || h.startsWith('ep'));
      const idxWaste = hdr.findIndex(h => h.includes('hao'));
      const idxQtyPer = hdr.findIndex(h => h.includes('nvl can'));
      const idxPrice = hdr.findIndex(h => h.includes('don gia') || h.includes('gia'));

      interface WeekBucket {
        label: string;
        ingMap: Map<string, BomIngredient>;
        ingredients: BomIngredient[];
        dishMap: Map<string, BomDish>;
        menu: BomMenuEntry[];
        menuSeen: Set<string>;
      }
      const buckets = new Map<string, WeekBucket>();
      const getBucket = (wLabel: string): WeekBucket => {
        const cleanLabel = wLabel.trim() || fallbackLabel || 'Tuần 1';
        const bKey = normKey(cleanLabel);
        if (!buckets.has(bKey)) {
          buckets.set(bKey, {
            label: cleanLabel,
            ingMap: new Map(),
            ingredients: [],
            dishMap: new Map(),
            menu: [],
            menuSeen: new Set()
          });
        }
        return buckets.get(bKey)!;
      };

      let lastWeek = '';
      let lastDay = '';
      let lastShift = '';
      let lastDishName = '';
      let lastDishCode = '';
      let lastCat = '';

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        const rawWeek = idxWeek >= 0 ? String(row[idxWeek] || '').trim() : '';
        const rawDay = String(idxDay >= 0 ? row[idxDay] || '' : '').trim();
        const rawShift = String(idxShift >= 0 ? row[idxShift] || '' : '').trim();
        const rawDish = String(idxDish >= 0 ? row[idxDish] || '' : '').trim();
        const rawDishCode = String(idxDishCode >= 0 ? row[idxDishCode] || '' : '').trim();
        const rawCat = String(idxCat >= 0 ? row[idxCat] || '' : '').trim();
        const ingName = String(idxIng >= 0 ? row[idxIng] || '' : '').trim();
        if (!ingName) continue;

        if (rawWeek) lastWeek = rawWeek;
        if (rawDay) lastDay = rawDay;
        if (rawShift) lastShift = rawShift;
        if (rawDish) {
          lastDishName = rawDish;
          lastDishCode = rawDishCode;
          lastCat = rawCat;
        }
        const day = normalizeDayLabel(lastDay);
        const shift = normalizeShiftLabel(lastShift);
        const dishName = lastDishName;
        if (!dishName) continue;

        const bucket = getBucket(lastWeek || fallbackLabel || 'Tuần 1');
        const unit = String(idxUnit >= 0 ? row[idxUnit] || '' : '').trim() || 'KG';
        const gramPerUnit = parseNum(idxGram >= 0 ? row[idxGram] : 0, normKey(unit) === 'kg' ? 1000 : 1) || 1000;
        const group = String(idxGroup >= 0 ? row[idxGroup] || '' : '').trim() || 'Chưa phân nhóm';
        const ingCode = String(idxIngCode >= 0 ? row[idxIngCode] || '' : '').trim() || `NVL-${bucket.ingredients.length + 1}`;
        const price = parseNum(idxPrice >= 0 ? row[idxPrice] : 0, 0);

        const ingKey = normKey(ingName);
        if (!bucket.ingMap.has(ingKey)) {
          const ingObj: BomIngredient = { code: ingCode, name: ingName, group, unit, gramPerUnit, price };
          bucket.ingMap.set(ingKey, ingObj);
          bucket.ingredients.push(ingObj);
        }

        const cookedGram = parseNum(idxCooked >= 0 ? row[idxCooked] : 0, 0);
        const yf = parseNum(idxYf >= 0 ? row[idxYf] : 1, 1) || 1;
        const ep = parseNum(idxEp >= 0 ? row[idxEp] : 1, 1) || 1;
        let wastePct = parseNum(idxWaste >= 0 ? row[idxWaste] : 0, 0);
        if (wastePct > 1) wastePct = wastePct / 100;
        let qtyPerPortion = idxQtyPer >= 0 ? parseNum(row[idxQtyPer], 0) : 0;
        if (qtyPerPortion <= 0 && cookedGram > 0) {
          qtyPerPortion = cookedGram / yf / ep / Math.max(0.05, 1 - wastePct) / gramPerUnit;
        }

        const dKey = normKey(dishName);
        if (!bucket.dishMap.has(dKey)) {
          bucket.dishMap.set(dKey, {
            code: lastDishCode || `M${bucket.dishMap.size + 1}`,
            name: dishName,
            category: lastCat || 'Món chính',
            items: []
          });
        }
        const dObj = bucket.dishMap.get(dKey)!;
        if (!dObj.items.some(it => normKey(it.ingName) === ingKey)) {
          dObj.items.push({
            ingCode,
            ingName,
            group,
            unit,
            cookedGram,
            yf,
            ep,
            wastePct,
            qtyPerPortion: Number(qtyPerPortion.toFixed(6)),
            price
          });
        }
        if (day && shift) {
          const mk = `${day}|${shift}|${dKey}`;
          if (!bucket.menuSeen.has(mk)) {
            bucket.menuSeen.add(mk);
            bucket.menu.push({ day, shift, category: dObj.category, dishCode: dObj.code, dishName: dObj.name });
          }
        }
      }

      const result: BomWeekData[] = [];
      for (const b of buckets.values()) {
        if (b.dishMap.size === 0) continue;
        const wkCode = b.label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || `Tuan_${result.length + 1}`;
        result.push({
          site_code: siteCode,
          week_code: wkCode,
          week_label: b.label,
          start_date: new Date().toISOString().slice(0, 10),
          ingredients: b.ingredients,
          dishes: Array.from(b.dishMap.values()),
          menu: b.menu
        });
      }
      if (result.length > 0) return result;
    }
  }

  // Fallback to single-week / multi-sheet Google Sheet parser
  const wkCode = (fallbackLabel || 'Tuan_1').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || `Tuan_${Date.now()}`;
  const single = await parseBomExcelFile(file, siteCode, wkCode, fallbackLabel || wkCode);
  return [single];
}

/**
 * Smart parser supporting BOTH our standard 1-sheet template AND IaChia Google Sheet export
 */
export async function parseBomExcelFile(file: File, siteCode: string, weekCode: string, weekLabel: string): Promise<BomWeekData> {
  const XLSX = (window as any).XLSX;
  if (!XLSX) throw new Error('Thư viện đọc Excel (XLSX) chưa sẵn sàng');

  const data = await file.arrayBuffer();
  const wb = XLSX.read(data, { type: 'array' });
  const sheetNames: string[] = wb.SheetNames || [];

  const findSheet = (candidates: string[]) => {
    for (const c of candidates) {
      const target = normKey(c);
      const found = sheetNames.find(n => normKey(n) === target || normKey(n).includes(target));
      if (found) return wb.Sheets[found];
    }
    return null;
  };

  const ingMap = new Map<string, BomIngredient>();
  const ingredients: BomIngredient[] = [];
  const registerIng = (ing: BomIngredient) => {
    const key = normKey(ing.name);
    if (!key) return;
    if (!ingMap.has(key)) {
      ingMap.set(key, ing);
      ingredients.push(ing);
    }
  };

  // 0) Fast-path: Single-sheet flat template ('BOM_Tuan' or 1-sheet file containing Thứ + Bữa + Tên món + Tên NVL)
  const wsFlat1Sheet = findSheet(['BOM_Tuan', 'BOM Tuan']) || (sheetNames.length === 1 ? wb.Sheets[sheetNames[0]] : null);
  if (wsFlat1Sheet) {
    const rows: any[][] = XLSX.utils.sheet_to_json(wsFlat1Sheet, { header: 1, defval: '' });
    let headerIdx = -1;
    for (let i = 0; i < Math.min(12, rows.length); i++) {
      const joined = rows[i].map(normKey).join('|');
      if (joined.includes('thu') && joined.includes('bua') && joined.includes('ten mon') && joined.includes('ten nvl')) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx >= 0) {
      const hdr = rows[headerIdx].map(normKey);
      const idxDay = hdr.findIndex(h => h === 'thu' || h.includes('ngay'));
      const idxShift = hdr.findIndex(h => h === 'bua' || h.includes('ca'));
      const idxCat = hdr.findIndex(h => h.includes('loai mon') || h.includes('nhom mon'));
      const idxDishCode = hdr.findIndex(h => h.includes('ma mon'));
      const idxDish = hdr.findIndex(h => h.includes('ten mon'));
      const idxIngCode = hdr.findIndex(h => h.includes('ma nvl'));
      const idxIng = hdr.findIndex(h => h.includes('ten nvl'));
      const idxGroup = hdr.findIndex(h => h.includes('nhom nvl') || h === 'nhom');
      const idxUnit = hdr.findIndex(h => h === 'dvt');
      const idxGram = hdr.findIndex(h => h.includes('gram'));
      const idxCooked = hdr.findIndex(h => h.includes('dl chin') || h.includes('dinh luong chin'));
      const idxYf = hdr.findIndex(h => h === 'yf' || h.startsWith('yf'));
      const idxEp = hdr.findIndex(h => h === 'ep' || h.startsWith('ep'));
      const idxWaste = hdr.findIndex(h => h.includes('hao'));
      const idxQtyPer = hdr.findIndex(h => h.includes('nvl can'));
      const idxPrice = hdr.findIndex(h => h.includes('don gia') || h.includes('gia'));

      const flatDishMap = new Map<string, BomDish>();
      const flatMenu: BomMenuEntry[] = [];
      const flatMenuSeen = new Set<string>();
      let lastDay = '';
      let lastShift = '';
      let lastDishName = '';
      let lastDishCode = '';
      let lastCat = '';

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        const rawDay = String(idxDay >= 0 ? row[idxDay] || '' : '').trim();
        const rawShift = String(idxShift >= 0 ? row[idxShift] || '' : '').trim();
        const rawDish = String(idxDish >= 0 ? row[idxDish] || '' : '').trim();
        const rawDishCode = String(idxDishCode >= 0 ? row[idxDishCode] || '' : '').trim();
        const rawCat = String(idxCat >= 0 ? row[idxCat] || '' : '').trim();
        const ingName = String(idxIng >= 0 ? row[idxIng] || '' : '').trim();
        if (!ingName) continue;

        if (rawDay) lastDay = rawDay;
        if (rawShift) lastShift = rawShift;
        if (rawDish) {
          lastDishName = rawDish;
          lastDishCode = rawDishCode;
          lastCat = rawCat;
        }
        const day = normalizeDayLabel(lastDay);
        const shift = normalizeShiftLabel(lastShift);
        const dishName = lastDishName;
        if (!dishName) continue;

        const unit = String(idxUnit >= 0 ? row[idxUnit] || '' : '').trim() || 'KG';
        const gramPerUnit = parseNum(idxGram >= 0 ? row[idxGram] : 0, normKey(unit) === 'kg' ? 1000 : 1) || 1000;
        const group = String(idxGroup >= 0 ? row[idxGroup] || '' : '').trim() || 'Chưa phân nhóm';
        const ingCode = String(idxIngCode >= 0 ? row[idxIngCode] || '' : '').trim() || `NVL-${ingredients.length + 1}`;
        const price = parseNum(idxPrice >= 0 ? row[idxPrice] : 0, 0);
        registerIng({ code: ingCode, name: ingName, group, unit, gramPerUnit, price });

        const cookedGram = parseNum(idxCooked >= 0 ? row[idxCooked] : 0, 0);
        const yf = parseNum(idxYf >= 0 ? row[idxYf] : 1, 1) || 1;
        const ep = parseNum(idxEp >= 0 ? row[idxEp] : 1, 1) || 1;
        let wastePct = parseNum(idxWaste >= 0 ? row[idxWaste] : 0, 0);
        if (wastePct > 1) wastePct = wastePct / 100;
        let qtyPerPortion = idxQtyPer >= 0 ? parseNum(row[idxQtyPer], 0) : 0;
        if (qtyPerPortion <= 0 && cookedGram > 0) {
          qtyPerPortion = cookedGram / yf / ep / Math.max(0.05, 1 - wastePct) / gramPerUnit;
        }

        const dKey = normKey(dishName);
        if (!flatDishMap.has(dKey)) {
          flatDishMap.set(dKey, {
            code: lastDishCode || `M${flatDishMap.size + 1}`,
            name: dishName,
            category: lastCat || 'Món chính',
            items: []
          });
        }
        const dObj = flatDishMap.get(dKey)!;
        if (!dObj.items.some(it => normKey(it.ingName) === normKey(ingName))) {
          dObj.items.push({
            ingCode,
            ingName,
            group,
            unit,
            cookedGram,
            yf,
            ep,
            wastePct,
            qtyPerPortion: Number(qtyPerPortion.toFixed(6)),
            price
          });
        }
        if (day && shift) {
          const mk = `${day}|${shift}|${dKey}`;
          if (!flatMenuSeen.has(mk)) {
            flatMenuSeen.add(mk);
            flatMenu.push({ day, shift, category: dObj.category, dishCode: dObj.code, dishName: dObj.name });
          }
        }
      }

      if (flatDishMap.size > 0) {
        return {
          site_code: siteCode,
          week_code: weekCode,
          week_label: weekLabel || weekCode,
          start_date: new Date().toISOString().slice(0, 10),
          ingredients,
          dishes: Array.from(flatDishMap.values()),
          menu: flatMenu
        };
      }
    }
  }

  // 1) Parse Danh_muc_NVL / Danh mục NVL
  const wsIng = findSheet(['Danh_muc_NVL', 'Danh mục NVL', 'NVL']);
  if (wsIng) {
    const rows: any[][] = XLSX.utils.sheet_to_json(wsIng, { header: 1, defval: '' });
    let headerIdx = -1;
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      const joined = rows[i].map(normKey).join('|');
      if (joined.includes('ten nvl') || joined.includes('ten hang')) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx >= 0) {
      const hdr = rows[headerIdx].map(normKey);
      const idxCode = hdr.findIndex(h => h.includes('ma nvl') || h === 'ma');
      const idxName = hdr.findIndex(h => h.includes('ten nvl') || h.includes('ten hang'));
      const idxGroup = hdr.findIndex(h => h.includes('nhom'));
      const idxUnit = hdr.findIndex(h => h.includes('dvt'));
      const idxGram = hdr.findIndex(h => h.includes('gram'));
      const idxPrice = hdr.findIndex(h => h.includes('gia'));

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        const name = String(row[idxName] || '').trim();
        if (!name || normKey(name).startsWith('tong')) continue;
        const unit = String(row[idxUnit] || 'KG').trim() || 'KG';
        const gramPerUnit = parseNum(row[idxGram], normKey(unit) === 'kg' ? 1000 : 1) || 1000;
        registerIng({
          code: String(idxCode >= 0 ? row[idxCode] || '' : '').trim() || `NVL-${r}`,
          name,
          group: String(idxGroup >= 0 ? row[idxGroup] || '' : '').trim() || 'Chưa phân nhóm',
          unit,
          gramPerUnit,
          price: parseNum(idxPrice >= 0 ? row[idxPrice] : 0, 0)
        });
      }
    }
  }

  // 2) Parse BOM_Mon / BOM - Món
  const dishMap = new Map<string, BomDish>();
  const wsBomMon = findSheet(['BOM_Mon', 'BOM - Món', 'BOM - Mon']);
  if (wsBomMon) {
    const rows: any[][] = XLSX.utils.sheet_to_json(wsBomMon, { header: 1, defval: '' });
    let headerIdx = -1;
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      const joined = rows[i].map(normKey).join('|');
      if (joined.includes('ten mon') && joined.includes('ten nvl')) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx >= 0) {
      const hdr = rows[headerIdx].map(normKey);
      const idxCode = hdr.findIndex(h => h.includes('ma mon'));
      const idxDish = hdr.findIndex(h => h.includes('ten mon'));
      const idxCat = hdr.findIndex(h => h.includes('nhom mon') || h.includes('loai mon'));
      const idxIngCode = hdr.findIndex(h => h.includes('ma nvl'));
      const idxIng = hdr.findIndex(h => h.includes('ten nvl'));
      const idxUnit = hdr.findIndex(h => h === 'dvt');
      const idxCooked = hdr.findIndex(h => h.includes('dl chin') || h.includes('dinh luong chin'));
      const idxYf = hdr.findIndex(h => h.startsWith('yf'));
      const idxEp = hdr.findIndex(h => h.startsWith('ep'));
      const idxWaste = hdr.findIndex(h => h.includes('hao'));
      const idxQtyPer = hdr.findIndex(h => h.includes('nvl can'));
      const idxPrice = hdr.findIndex(h => h.includes('don gia'));

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        const dishName = String(row[idxDish] || '').trim();
        const ingName = String(row[idxIng] || '').trim();
        if (!dishName || !ingName) continue;

        const dKey = normKey(dishName);
        if (!dishMap.has(dKey)) {
          dishMap.set(dKey, {
            code: String(idxCode >= 0 ? row[idxCode] || '' : '').trim() || `M${dishMap.size + 1}`,
            name: dishName,
            category: String(idxCat >= 0 ? row[idxCat] || '' : '').trim() || 'Món chính',
            items: []
          });
        }
        const ingMeta = ingMap.get(normKey(ingName));
        const cookedGram = parseNum(idxCooked >= 0 ? row[idxCooked] : 0, 0);
        const yf = parseNum(idxYf >= 0 ? row[idxYf] : 1, 1) || 1;
        const ep = parseNum(idxEp >= 0 ? row[idxEp] : 1, 1) || 1;
        let wastePct = parseNum(idxWaste >= 0 ? row[idxWaste] : 0, 0);
        if (wastePct > 1) wastePct = wastePct / 100;
        const gramPerUnit = ingMeta?.gramPerUnit || 1000;
        let qtyPerPortion = idxQtyPer >= 0 ? parseNum(row[idxQtyPer], 0) : 0;
        if (qtyPerPortion <= 0 && cookedGram > 0) {
          const denom = Math.max(0.05, 1 - wastePct);
          qtyPerPortion = cookedGram / yf / ep / denom / gramPerUnit;
        }
        const price = ingMeta?.price || parseNum(idxPrice >= 0 ? row[idxPrice] : 0, 0);
        const unit = ingMeta?.unit || (idxUnit >= 0 ? String(row[idxUnit] || '').trim() : '') || 'KG';
        const group = ingMeta?.group || 'Chưa phân nhóm';
        const ingCode = ingMeta?.code || (idxIngCode >= 0 ? String(row[idxIngCode] || '').trim() : '') || '';
        if (!ingMeta) {
          registerIng({ code: ingCode || `NVL-${ingredients.length + 1}`, name: ingName, group, unit, gramPerUnit, price });
        }

        dishMap.get(dKey)!.items.push({
          ingCode: ingMeta?.code || ingCode,
          ingName,
          group,
          unit,
          cookedGram,
          yf,
          ep,
          wastePct,
          qtyPerPortion: Number(qtyPerPortion.toFixed(6)),
          price
        });
      }
    }
  }

  // 3) Parse Menu_Tuan OR IaChia BOM sheet (which has Tuần / Thứ / Bữa / Loại món / Tên món)
  const menu: BomMenuEntry[] = [];
  const menuSeen = new Set<string>();
  const addMenuEntry = (day: string, shift: string, category: string, dishName: string) => {
    const d = normalizeDayLabel(day);
    const s = normalizeShiftLabel(shift);
    const dn = String(dishName || '').trim();
    if (!d || !s || !dn) return;
    const dedup = `${d}|${s}|${normKey(dn)}`;
    if (menuSeen.has(dedup)) return;
    menuSeen.add(dedup);
    const foundDish = dishMap.get(normKey(dn));
    menu.push({
      day: d,
      shift: s,
      category: category || foundDish?.category || 'Món chính',
      dishCode: foundDish?.code || '',
      dishName: foundDish?.name || dn
    });
  };

  const wsMenuTuan = findSheet(['Menu_Tuan', 'Menu tuần', 'Menu tuan']);
  if (wsMenuTuan) {
    const rows: any[][] = XLSX.utils.sheet_to_json(wsMenuTuan, { header: 1, defval: '' });
    let headerIdx = -1;
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      const joined = rows[i].map(normKey).join('|');
      if (joined.includes('thu') && joined.includes('bua') && joined.includes('ten mon')) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx >= 0) {
      const hdr = rows[headerIdx].map(normKey);
      const idxDay = hdr.findIndex(h => h === 'thu' || h.includes('ngay'));
      const idxShift = hdr.findIndex(h => h.includes('bua') || h.includes('ca'));
      const idxCat = hdr.findIndex(h => h.includes('loai') || h.includes('nhom'));
      const idxDish = hdr.findIndex(h => h.includes('ten mon'));
      for (let r = headerIdx + 1; r < rows.length; r++) {
        addMenuEntry(rows[r][idxDay], rows[r][idxShift], String(rows[r][idxCat] || '').trim(), rows[r][idxDish]);
      }
    }
  } else {
    // Fallback: parse IaChia 'BOM' flat sheet directly (columns: Tuần, Thứ, Bữa, ..., Loại món, Tên món, Mã NVL, Tên NVL, ĐVT, ..., NVL cần /phần, Đơn giá)
    const wsBomFlat = findSheet(['BOM']);
    if (wsBomFlat) {
      const rows: any[][] = XLSX.utils.sheet_to_json(wsBomFlat, { header: 1, defval: '' });
      let headerIdx = -1;
      for (let i = 0; i < Math.min(20, rows.length); i++) {
        const joined = rows[i].map(normKey).join('|');
        if (joined.includes('ten mon') && joined.includes('ten nvl') && joined.includes('bua')) {
          headerIdx = i;
          break;
        }
      }
      if (headerIdx >= 0) {
        const hdr = rows[headerIdx].map(normKey);
        const idxDay = hdr.findIndex(h => h === 'thu');
        const idxShift = hdr.findIndex(h => h === 'bua');
        const idxKDay = hdr.findIndex(h => h === 'k_thu');
        const idxKShift = hdr.findIndex(h => h === 'k_bua');
        const idxCat = hdr.findIndex(h => h.includes('loai mon'));
        const idxDish = hdr.findIndex(h => h.includes('ten mon'));
        const idxIngCode = hdr.findIndex(h => h.includes('ma nvl'));
        const idxIng = hdr.findIndex(h => h.includes('ten nvl'));
        const idxUnit = hdr.findIndex(h => h === 'dvt');
        const idxCooked = hdr.findIndex(h => h.includes('dl chin'));
        const idxQtyPer = hdr.findIndex(h => h.includes('nvl can'));
        const idxPrice = hdr.findIndex(h => h.includes('don gia'));

        let curDay = '';
        let curShift = '';
        for (let r = headerIdx + 1; r < rows.length; r++) {
          const row = rows[r];
          const dVal = String((idxKDay >= 0 ? row[idxKDay] : '') || (idxDay >= 0 ? row[idxDay] : '') || '').trim();
          const sVal = String((idxKShift >= 0 ? row[idxKShift] : '') || (idxShift >= 0 ? row[idxShift] : '') || '').trim();
          if (dVal) curDay = dVal;
          if (sVal) curShift = sVal;

          const dishName = String(row[idxDish] || '').trim();
          const ingName = String(row[idxIng] || '').trim();
          const cat = String(idxCat >= 0 ? row[idxCat] || '' : '').trim();
          if (!dishName || !ingName) continue;

          if (!dishMap.has(normKey(dishName))) {
            dishMap.set(normKey(dishName), {
              code: `M${dishMap.size + 1}`,
              name: dishName,
              category: cat || 'Món chính',
              items: []
            });
          }
          const dObj = dishMap.get(normKey(dishName))!;
          const ingMeta = ingMap.get(normKey(ingName));
          if (!dObj.items.some(it => normKey(it.ingName) === normKey(ingName))) {
            const unit = ingMeta?.unit || String(idxUnit >= 0 ? row[idxUnit] || '' : '').trim() || 'KG';
            const price = ingMeta?.price || parseNum(idxPrice >= 0 ? row[idxPrice] : 0, 0);
            const qtyPerPortion = parseNum(idxQtyPer >= 0 ? row[idxQtyPer] : 0, 0);
            const group = ingMeta?.group || 'Chưa phân nhóm';
            const ingCode = ingMeta?.code || String(idxIngCode >= 0 ? row[idxIngCode] || '' : '').trim();
            if (!ingMeta) {
              registerIng({ code: ingCode || `NVL-${ingredients.length + 1}`, name: ingName, group, unit, gramPerUnit: 1000, price });
            }
            dObj.items.push({
              ingCode: ingMeta?.code || ingCode,
              ingName,
              group,
              unit,
              cookedGram: parseNum(idxCooked >= 0 ? row[idxCooked] : 0, 0),
              yf: 1,
              ep: 1,
              wastePct: 0,
              qtyPerPortion,
              price
            });
          }
          addMenuEntry(curDay, curShift, cat, dishName);
        }
      }
    }
  }

  const dishes = Array.from(dishMap.values());
  if (!dishes.length) {
    throw new Error('Không tìm thấy dữ liệu món ăn trong file Excel. Vui lòng dùng đúng File Mẫu BOMCOST hoặc file Google Sheet BOMCOST!');
  }

  return {
    site_code: siteCode,
    week_code: weekCode,
    week_label: weekLabel || weekCode,
    start_date: new Date().toISOString().slice(0, 10),
    ingredients,
    dishes,
    menu
  };
}

export interface AggregatedOrderRow {
  ingCode: string;
  ingName: string;
  group: string;
  unit: string;
  byDay: Record<string, number>;
  totalQty: number;
  price: number;
  amount: number;
  dishesUsed: string[];
}

export interface TripOrderExport {
  trip: DeliveryTrip;
  rows: AggregatedOrderRow[];
  totalAmount: number;
}

/**
 * Export styled Purchase Order Excel (.xlsx) with Summary + 1 sheet per Delivery Trip
 */
export async function exportBomPurchaseOrderExcel(opts: {
  siteCode: string;
  weekLabel: string;
  startDate: string;
  bufferPct: number;
  ruleName: string;
  summaryRows: AggregatedOrderRow[];
  tripExports: TripOrderExport[];
}): Promise<void> {
  const ExcelJS = (window as any).ExcelJS;
  if (!ExcelJS) throw new Error('Thư viện ExcelJS chưa sẵn sàng');

  const wb = new ExcelJS.Workbook();
  wb.creator = 'A.Kitchen WMS';

  const hdrStyle = {
    font: { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } },
    alignment: { vertical: 'middle', horizontal: 'center', wrapText: true }
  };

  // Sheet 1: Tổng hợp tuần
  const ws = wb.addWorksheet('Tong_hop_dat_hang');
  ws.addRow([`PHIẾU ĐẶT HÀNG THEO BOM — SITE ${opts.siteCode} · ${opts.weekLabel}`]);
  ws.getRow(1).font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
  ws.addRow([`Ngày bắt đầu: ${opts.startDate || '—'} | Dự phòng: ${opts.bufferPct}% | Rule giao hàng: ${opts.ruleName}`]);
  ws.addRow([]);

  const headerRow = ws.addRow([
    'STT', 'Mã NVL', 'Tên nguyên vật liệu', 'Nhóm NVL', 'ĐVT',
    'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN',
    'Tổng đặt', 'Đơn giá (-VAT)', 'Thành tiền (đ)', 'Dùng cho món'
  ]);
  headerRow.eachCell((c: any) => Object.assign(c, hdrStyle));
  headerRow.height = 24;

  let grandTotal = 0;
  opts.summaryRows.forEach((r, idx) => {
    grandTotal += r.amount;
    const row = ws.addRow([
      idx + 1,
      r.ingCode,
      r.ingName,
      r.group,
      r.unit,
      Number((r.byDay['Thứ 2'] || 0).toFixed(2)),
      Number((r.byDay['Thứ 3'] || 0).toFixed(2)),
      Number((r.byDay['Thứ 4'] || 0).toFixed(2)),
      Number((r.byDay['Thứ 5'] || 0).toFixed(2)),
      Number((r.byDay['Thứ 6'] || 0).toFixed(2)),
      Number((r.byDay['Thứ 7'] || 0).toFixed(2)),
      Number((r.byDay['Chủ nhật'] || 0).toFixed(2)),
      Number(r.totalQty.toFixed(2)),
      Math.round(r.price),
      Math.round(r.amount),
      r.dishesUsed.join(' · ')
    ]);
    row.getCell(14).numFmt = '#,##0';
    row.getCell(15).numFmt = '#,##0';
  });

  const totRow = ws.addRow(['', '', 'TỔNG CỘNG TUẦN', '', '', '', '', '', '', '', '', '', '', '', Math.round(grandTotal), '']);
  totRow.font = { bold: true };
  totRow.getCell(15).numFmt = '#,##0';

  ws.columns = [
    { width: 6 }, { width: 15 }, { width: 32 }, { width: 22 }, { width: 8 },
    { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 8 },
    { width: 12 }, { width: 14 }, { width: 16 }, { width: 38 }
  ];

  // Sheet 2+: One sheet per delivery trip
  opts.tripExports.forEach((te, tIdx) => {
    const safeName = `Chuyen_${tIdx + 1}_${te.trip.deliveryDay.replace(/\s+/g, '')}`.slice(0, 30);
    const wst = wb.addWorksheet(safeName);
    wst.addRow([`${te.trip.name} — Giao ${te.trip.deliveryDay} (Site ${opts.siteCode})`]);
    wst.getRow(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF047857' } };
    wst.addRow([
      `Phục vụ món các ngày: ${te.trip.coverDays.join(', ')} | Bữa: ${te.trip.coverShifts.join(', ')} | Nhóm NVL: ${te.trip.itemGroups.length ? te.trip.itemGroups.join(', ') : 'Tất cả'}`
    ]);
    wst.addRow([]);

    const hRow = wst.addRow(['STT', 'Mã NVL', 'Tên nguyên vật liệu', 'Nhóm NVL', 'ĐVT', 'Số lượng giao', 'Đơn giá (-VAT)', 'Thành tiền (đ)', 'Dùng cho món']);
    hRow.eachCell((c: any) => Object.assign(c, hdrStyle));
    hRow.height = 24;

    te.rows.forEach((r, idx) => {
      const row = wst.addRow([
        idx + 1, r.ingCode, r.ingName, r.group, r.unit,
        Number(r.totalQty.toFixed(2)), Math.round(r.price), Math.round(r.amount), r.dishesUsed.join(' · ')
      ]);
      row.getCell(7).numFmt = '#,##0';
      row.getCell(8).numFmt = '#,##0';
    });
    const tr = wst.addRow(['', '', `TỔNG ${te.trip.name.toUpperCase()}`, '', '', '', '', Math.round(te.totalAmount), '']);
    tr.font = { bold: true };
    tr.getCell(8).numFmt = '#,##0';

    wst.columns = [
      { width: 6 }, { width: 15 }, { width: 32 }, { width: 22 }, { width: 8 },
      { width: 14 }, { width: 15 }, { width: 16 }, { width: 40 }
    ];
  });

  const buf = await wb.xlsx.writeBuffer();
  const safeWeek = (opts.weekLabel || 'Tuan').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28);
  triggerExcelDownload(buf, `Dat_hang_BOM_${opts.siteCode}_${safeWeek}.xlsx`);
}

export interface DailyPickRow {
  ingCode: string;
  ingName: string;
  group: string;
  unit: string;
  sang: number;
  trua: number;
  toi: number;
  total: number;
  dishesUsed: string[];
}

/**
 * Export Daily Warehouse Picking Slip (.xlsx) split by Sáng / Trưa / Tối
 */
export async function exportDailyWarehousePickExcel(opts: {
  siteCode: string;
  weekLabel: string;
  day: string;
  shiftPortions: { sang: number; trua: number; toi: number };
  rows: DailyPickRow[];
}): Promise<void> {
  const ExcelJS = (window as any).ExcelJS;
  if (!ExcelJS) throw new Error('Thư viện ExcelJS chưa sẵn sàng');

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Phieu_xuat_kho_ngay');

  ws.addRow([`PHIẾU XUẤT KHO THEO KẾ HOẠCH SẢN XUẤT — SITE ${opts.siteCode}`]);
  ws.getRow(1).font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
  ws.addRow([`${opts.weekLabel} · ${opts.day} | Số suất: Sáng ${opts.shiftPortions.sang} · Trưa ${opts.shiftPortions.trua} · Tối ${opts.shiftPortions.toi}`]);
  ws.addRow([]);

  const hRow = ws.addRow(['STT', 'Mã NVL', 'Tên nguyên vật liệu', 'Nhóm NVL', 'ĐVT', 'Ca Sáng', 'Ca Trưa', 'Ca Tối', 'Tổng xuất kho', 'Dùng cho món']);
  hRow.eachCell((c: any) => {
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  hRow.height = 24;

  opts.rows.forEach((r, idx) => {
    ws.addRow([
      idx + 1, r.ingCode, r.ingName, r.group, r.unit,
      Number(r.sang.toFixed(2)), Number(r.trua.toFixed(2)), Number(r.toi.toFixed(2)),
      Number(r.total.toFixed(2)), r.dishesUsed.join(' · ')
    ]);
  });

  ws.addRow([]);
  ws.addRow(['', 'Người lập phiếu', '', '', 'Thủ kho xác nhận', '', '', 'Bếp trưởng duyệt']);

  ws.columns = [
    { width: 6 }, { width: 15 }, { width: 32 }, { width: 22 }, { width: 8 },
    { width: 11 }, { width: 11 }, { width: 11 }, { width: 14 }, { width: 40 }
  ];

  const buf = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buf, `Xuat_kho_KHSX_${opts.siteCode}_${opts.day.replace(/\s+/g, '')}.xlsx`);
}
