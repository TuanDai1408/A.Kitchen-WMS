import db from './db/index.js';

// ============================================================================
// A.KITCHEN ENTERPRISE PORTAL BACKEND (CLOUDFLARE WORKER + D1 + POSTGRESQL)
// ============================================================================

async function sha256(str) {
  const enc = new TextEncoder();
  const data = enc.encode(str);
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  const hashArr = Array.from(new Uint8Array(hashBuf));
  return hashArr.map(b => b.toString(16).padStart(2, '0')).join('');
}

function formatDate(date) {
  const d = new Date(date);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function repairAtobMojibake(str) {
  if (!str || typeof str !== 'string') return str;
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

function generateCode(prefix, site) {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let siteCode = 'SITE';
  if (site) {
    const m = site.match(/^[A-Za-z0-9]+/);
    if (m) siteCode = m[0];
  }
  return `${prefix}-${ts}-${siteCode}`;
}

function extractSiteCode(site) {
  if (!site) return '';
  const str = String(site).trim();
  const codeMatch = str.match(/\b([KD][0-9]{3}|R[0-9]{3})\b/i);
  if (codeMatch) return codeMatch[1].toUpperCase();
  const m = str.match(/^[A-Za-z0-9]+/);
  return m ? m[0].toUpperCase() : str;
}

function isAllSites(val) {
  if (!val) return true;
  const clean = String(val).trim().toUpperCase();
  return clean === '' || clean === 'ALL' || clean === 'TOÀN CHUỖI' || clean === 'TẤT CẢ' || clean.includes('TẤT CẢ');
}

function normalizeMonth(thang) {
  if (!thang) return '';
  const s = String(thang).trim();
  if (s.includes('/')) {
    const p = s.split('/');
    if (p.length === 2) return `${p[1]}-${p[0]}`; // MM/YYYY -> YYYY-MM
  }
  return s;
}

function getMonthRange(yearMonth) {
  if (!yearMonth || !yearMonth.includes('-')) {
    return { start: '1970-01-01', end: '2099-12-31' };
  }
  const parts = yearMonth.trim().split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(y) || isNaN(m)) {
    return { start: `${yearMonth}-01`, end: `${yearMonth}-28` };
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${parts[0]}-${String(m).padStart(2, '0')}-01`,
    end: `${parts[0]}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  };
}

function getVietnamDateParts(nowDate = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(nowDate);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  const year = map.year || nowDate.getUTCFullYear();
  const month = map.month || (nowDate.getUTCMonth() + 1);
  const day = map.day || nowDate.getUTCDate();
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const currentMonthYm = `${year}-${String(month).padStart(2, '0')}`;
  const currentMonthVi = `${String(month).padStart(2, '0')}/${year}`;
  const targetMonthYm = `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
  const targetMonthVi = `${String(nextMonth).padStart(2, '0')}/${nextYear}`;
  return {
    year,
    month,
    day,
    currentDateVi: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
    currentMonthYm,
    currentMonthVi,
    targetMonthYm,
    targetMonthVi
  };
}


const FEATURE_NAME_TO_CODE = {
  'fnb-chain': 'fnb-chain',
  'Toàn Chuỗi & P&L 14 Điểm Bán': 'fnb-chain',
  'fnb-pl': 'fnb-pl',
  'Báo Cáo Lợi Nhuận P&L Chi Tiết': 'fnb-pl',
  'fnb-pos': 'fnb-pos',
  'Doanh Thu POS Thời Gian Thực': 'fnb-pos',
  'fnb-stock': 'fnb-stock',
  'Tồn Kho Điểm Bán': 'fnb-stock',
  'Tồn Kho & Điểm Bán': 'fnb-stock',
  'fnb-counts': 'fnb-counts',
  'Kiểm Kê Điểm Bán': 'fnb-counts',
  'Kiểm kê': 'fnb-counts',
  'fnb-receipts': 'fnb-receipts',
  'Nhập kho tại site': 'fnb-receipts',
  'Quản Lý Nhập Kho Tại Site': 'fnb-receipts',
  'Quản Lý Nhập Hàng Điểm Bán': 'fnb-receipts',
  'fnb-kitchen-issue': 'fnb-kitchen-issue',
  'Xuất Kho Sử Dụng': 'fnb-kitchen-issue',
  'fnb-waste': 'fnb-waste',
  'Biên Bản Hủy Hàng & Hao Hụt': 'fnb-waste',
  'wh-dashboard': 'wh-dashboard',
  'Kho Tổng WMS': 'wh-dashboard',
  'wh-stock': 'wh-stock',
  'Tồn Kho & FEFO Kho Tổng': 'wh-stock',
  'wh-reorder': 'wh-reorder',
  'Cảnh Báo Điểm Đặt Hàng (ROP)': 'wh-reorder',
  'wh-leadtime': 'wh-leadtime',
  'Lead Time Nhà Cung Cấp': 'wh-leadtime',
  'wh-posap': 'wh-posap',
  'Đơn Hàng SAP PO': 'wh-posap',
  'portal-voucher': 'portal-voucher',
  'Chứng Từ Thu Chi & Hóa Đơn': 'portal-voucher',
  'Tạo & Duyệt Chứng Từ': 'portal-voucher',
  'Tải Lên Chứng Từ': 'portal-voucher',
  'fnb-input-invoices': 'fnb-input-invoices',
  'Hóa Đơn Đầu Vào': 'fnb-input-invoices',
  'Hóa đơn đầu vào': 'fnb-input-invoices',
  'portal-search': 'portal-search',
  'Tra Cứu Báo Cáo Chuyên Sâu': 'portal-search',
  'portal-order': 'portal-order',
  'Đặt Hàng Kho Tổng': 'portal-order',
  'Đặt Hàng Nội Bộ': 'portal-order',
  'portal-history': 'portal-history',
  'Lịch Sử Nhập Xuất Kho Tổng': 'portal-history',
  'portal-baocao': 'portal-baocao',
  'bom-planner': 'bom-planner',
  'BOM & Đặt Hàng Bếp': 'bom-planner',
  'Báo Cáo Suất Ăn Hằng Ngày': 'portal-baocao',
  'Báo Cáo Suất Ăn & Vận Hành': 'portal-baocao',
  'portal-kiemke': 'portal-kiemke',
  'Kiểm Kê Kho Tổng': 'portal-kiemke',
  'ops-tasks': 'ops-tasks',
  'Giao Việc & Điều Phối Site': 'ops-tasks',
  'fnb-sites': 'fnb-sites',
  'Danh Mục 14 Điểm Bán & Mã SAP': 'fnb-sites',
  'hr-employees': 'hr-employees',
  'Quản Lý Nhân Sự': 'hr-employees',
  'user-matrix': 'user-matrix',
  'Quản Lý User & Phân Quyền': 'user-matrix'
};

async function ensureRolePermissions(env) {
  if (_rolePermsEnsured) return;
  try {
    const essentialKhoPerms = [
      ['KHO_TRUONG', 'portal-kiemke', true, true, true, true],
      ['KHO_TRUONG', 'fnb-counts', true, true, true, true],
      ['KHO_TRUONG', 'portal-baocao', true, true, true, false],
      ['KHO_TRUONG', 'fnb-receipts', true, true, true, true]
    ];
    await db.withClient(env, async (conn) => {
      const { rows } = await conn.query(
        `SELECT role_code, feature_code FROM role_permissions WHERE role_code = 'KHO_TRUONG'`
      ).catch(() => ({ rows: [] }));
      const existingSet = new Set((rows || []).map(x => `${x.role_code}::${x.feature_code}`));
      for (const [r, f, v, c, e, d] of essentialKhoPerms) {
        if (!existingSet.has(`${r}::${f}`)) {
          await conn.exec(
            `INSERT INTO role_permissions (role_code, feature_code, can_view, can_create, can_edit, can_delete) VALUES (?, ?, ?, ?, ?, ?)`,
            [r, f, v, c, e, d]
          );
        }
      }
    });
    _rolePermsEnsured = true;
  } catch (err) {
    console.error('ensureRolePermissions notice:', err);
  }
}


async function autoCleanDemoData(env) {
  try {
    // 1. Xóa các tài khoản demo fake trong app_users
    await db.exec(env, `
      DELETE FROM app_users 
      WHERE email LIKE '%@sibafood.vn' 
         OR email = 'admin@sibafood.vn' 
         OR email LIKE '%test%'
    `).catch(() => {});

    // 2. Xóa phân quyền và yêu cầu cấp quyền của user demo
    await db.exec(env, `
      DELETE FROM user_permissions 
      WHERE user_email LIKE '%@sibafood.vn' 
         OR user_email LIKE '%test%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM access_requests 
      WHERE user_email LIKE '%@sibafood.vn' 
         OR user_email LIKE '%test%'
    `).catch(() => {});

    // 3. Xóa dữ liệu seed demo mock ban đầu
    await db.exec(env, `
      DELETE FROM purchase_orders 
      WHERE id LIKE 'po_%' OR po_number LIKE 'PO #%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM purchase_order_items 
      WHERE po_id LIKE 'po_%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM vouchers 
      WHERE id LIKE 'vc_%' OR voucher_code LIKE 'CT-202611-%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM inventory_batches 
      WHERE id LIKE 'bat_%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM stock_audits 
      WHERE id LIKE 'sa_%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM branches 
      WHERE id IN ('b_q1', 'b_q7', 'b_td')
    `).catch(() => {});

    await ensureBranchesSynced(env);

    await db.exec(env, `
      DELETE FROM items 
      WHERE sku IN ('GV-BBQ-01', 'GV-SWCH-02', 'GV-MUSH-09', 'GV-PEP-01', 'GV-SUG-05', 'GV-OYST-04', 'GV-OYST-08', 'GV-FSH-01', 'VT-GLV-01', 'VT-WRP-02', 'CC-KNF-04')
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM daily_catering_reports
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM don_hang 
      WHERE ordered_by LIKE '%test%' OR ordered_by LIKE '%demo%' OR ordered_by LIKE '%sibafood.vn%'
    `).catch(() => {});

    // 4. Xóa các mã hàng test (HB%, VT%, TH%,...) và phiếu kiểm kê/hủy/nhập demo
    await db.exec(env, `
      DELETE FROM chung_tu_file 
      WHERE voucher_code IN ('CT-20261117-012453-K001', 'CT-20261117-012625-K001')
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM chung_tu 
      WHERE voucher_code IN ('CT-20261117-012453-K001', 'CT-20261117-012625-K001')
         OR supplier_name ILIKE '%TEST%' 
         OR note ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_count_lines 
      WHERE item_code ~ '^[A-Z]{2}-\\d+' OR item_code ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_counts 
      WHERE id IN ('1', '2', '3') OR count_code ILIKE '%TEST%' OR notes ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_waste_lines 
      WHERE item_code ~ '^[A-Z]{2}-\\d+' OR item_code ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_wastes 
      WHERE id IN ('1', '2', '3') OR waste_code ILIKE '%TEST%' OR notes ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_receipt_lines 
      WHERE item_code ~ '^[A-Z]{2}-\\d+' OR item_code ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_receipts 
      WHERE id IN ('1', '2', '3', '4') OR receipt_code ILIKE '%TEST%' OR supplier ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_balances 
      WHERE item_code ~ '^[A-Z]{2}-\\d+' OR item_code ILIKE '%TEST%'
    `).catch(() => {});

    await db.exec(env, `
      DELETE FROM fnb_stock_items 
      WHERE code ~ '^[A-Z]{2}-\\d+' OR code ILIKE '%TEST%' OR name ILIKE '%TEST%'
    `).catch(() => {});
  } catch (err) {
    console.error('autoCleanDemoData error:', err);
  }
}


async function ensureBranchesSynced(env) {
  try {
    // 1. Đồng bộ các điểm bán từ master sites sang branches nếu còn thiếu
    await db.exec(env, {
      d1: `
        INSERT INTO branches (id, code, name, address, phone, is_active)
        SELECT LOWER(site_code) as id, site_code as code, COALESCE(site_name, name) as name, 'Hệ thống căn tin Tân Long Group' as address, '0903.000.xxx' as phone, 1 as is_active
        FROM sites
        WHERE site_code NOT IN (SELECT code FROM branches)
        ON CONFLICT (id) DO NOTHING
      `,
      pg: `
        INSERT INTO branches (id, code, name, address, phone, is_active)
        SELECT LOWER(site_code) as id, site_code as code, COALESCE(site_name, name) as name, 'Hệ thống căn tin Tân Long Group' as address, '0903.000.xxx' as phone, true as is_active
        FROM sites
        WHERE site_code NOT IN (SELECT code FROM branches)
        ON CONFLICT (id) DO NOTHING
      `
    }).catch(() => {});

    // 2. Đảm bảo K505 luôn có mặt và active trong branches
    await db.exec(env, {
      d1: `
        INSERT INTO branches (id, code, name, address, phone, is_active)
        VALUES ('k505', 'K505', 'K505 - MB A.Kitchen - Hub Đa Phúc', 'Hệ thống căn tin Tân Long Group - Hub Đa Phúc', '0903.000.505', 1)
        ON CONFLICT (id) DO UPDATE SET
          code = excluded.code,
          name = excluded.name,
          address = excluded.address,
          phone = excluded.phone,
          is_active = excluded.is_active
      `,
      pg: `
        INSERT INTO branches (id, code, name, address, phone, is_active)
        VALUES ('k505', 'K505', 'K505 - MB A.Kitchen - Hub Đa Phúc', 'Hệ thống căn tin Tân Long Group - Hub Đa Phúc', '0903.000.505', true)
        ON CONFLICT (id) DO UPDATE SET
          code = excluded.code,
          name = excluded.name,
          address = excluded.address,
          phone = excluded.phone,
          is_active = excluded.is_active
      `
    }).catch(() => {});
    // 3. Đảm bảo các site Gia Lai (K101..K104) tồn tại & R515 thuộc Miền Bắc trong sites & branches
    await ensureSiteMasterUpdates(env);
  } catch (err) {
    console.error('ensureBranchesSynced notice:', err);
  }
}

let _siteMasterUpdatesEnsured = false;
let _siteMonthlyBudgetsEnsured = false;
async function ensureSiteMonthlyBudgetsTable(env) {
  if (_siteMonthlyBudgetsEnsured) return;
  try {
    await db.exec(env, {
      d1: `
        CREATE TABLE IF NOT EXISTS site_monthly_budgets (
          site_code TEXT NOT NULL,
          month_key TEXT NOT NULL,
          budget_limit REAL NOT NULL DEFAULT 0,
          updated_by TEXT,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (site_code, month_key)
        )
      `,
      pg: `
        CREATE TABLE IF NOT EXISTS site_monthly_budgets (
          site_code TEXT NOT NULL,
          month_key TEXT NOT NULL,
          budget_limit NUMERIC NOT NULL DEFAULT 0,
          updated_by TEXT,
          updated_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (site_code, month_key)
        )
      `
    });
    _siteMonthlyBudgetsEnsured = true;
  } catch (err) {
    console.warn('ensureSiteMonthlyBudgetsTable warning:', err?.message || err);
  }
}

async function ensureSiteMasterUpdates(env) {
  if (_siteMasterUpdatesEnsured) return;
  try {
    const giaLaiSites = [
      { code: 'K101', id: 'k101', shortName: 'MN A.Kitchen - IaChia', fullName: 'K101 - MN A.Kitchen - IaChia', address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở Ia Chia, xã Ia Chia, tỉnh Gia Lai' },
      { code: 'K102', id: 'k102', shortName: 'MN A.Kitchen - IaDom', fullName: 'K102 - MN A.Kitchen - IaDom', address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaDom, xã IaDom, tỉnh Gia Lai' },
      { code: 'K103', id: 'k103', shortName: 'MN A.Kitchen - IaO', fullName: 'K103 - MN A.Kitchen - IaO', address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaO, xã IaO, tỉnh Gia Lai' },
      { code: 'K104', id: 'k104', shortName: 'MN A.Kitchen - IaPnôn', fullName: 'K104 - MN A.Kitchen - IaPnôn', address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaPnôn, xã IaPnôn, tỉnh Gia Lai' }
    ];
    await db.withClient(env, async (conn) => {
      // 1) Đảm bảo K101..K104 có mặt trong sites & branches
      for (const s of giaLaiSites) {
        const existingSite = await conn.queryOne(`SELECT site_code, name FROM sites WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [s.code]).catch(() => null);
        if (!existingSite) {
          await conn.exec(`
            INSERT INTO sites (site_code, name, site_name, region, budget_limit, site_type)
            VALUES (?, ?, ?, 'Miền Nam', 1000000, 'Trường học')
          `, [s.code, s.shortName, s.fullName]).catch(async () => {
            await conn.exec(`
              INSERT INTO sites (site_code, site_name, region, budget_limit, site_type)
              VALUES (?, ?, 'Miền Nam', 1000000, 'Trường học')
            `, [s.code, s.fullName]).catch(() => {});
          });
        } else if (!existingSite.name) {
          await conn.exec(`UPDATE sites SET name = ? WHERE UPPER(site_code) = UPPER(?)`, [s.shortName, s.code]).catch(() => {});
        }

        await conn.exec({
          d1: `
            INSERT INTO branches (id, code, name, address, phone, is_active)
            VALUES (?, ?, ?, ?, '0900000000', 1)
            ON CONFLICT (id) DO UPDATE SET
              code = excluded.code,
              name = excluded.name,
              address = excluded.address,
              is_active = excluded.is_active
          `,
          pg: `
            INSERT INTO branches (id, code, name, address, phone, is_active)
            VALUES (?, ?, ?, ?, '0900000000', true)
            ON CONFLICT (id) DO UPDATE SET
              code = excluded.code,
              name = excluded.name,
              address = excluded.address,
              is_active = excluded.is_active
          `
        }, [s.id, s.code, s.fullName, s.address]).catch(() => {});
      }

      // 2) Đổi vùng miền của R515 sang Miền Bắc
      await conn.exec(`
        UPDATE sites SET region = 'Miền Bắc'
        WHERE UPPER(site_code) = 'R515' AND COALESCE(region, '') != 'Miền Bắc'
      `).catch(() => {});
    });
    _siteMasterUpdatesEnsured = true;
  } catch (e) {
    console.warn('ensureSiteMasterUpdates notice:', e?.message || e);
  }
}

async function ensureUserPermissionsTable(env) {
  if (db.isPg(env)) return;
  try {
    await db.exec(env, `
      CREATE TABLE IF NOT EXISTS user_permissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_email TEXT NOT NULL,
        feature_code TEXT NOT NULL,
        can_view INTEGER DEFAULT 1,
        can_create INTEGER DEFAULT 0,
        can_edit INTEGER DEFAULT 0,
        can_delete INTEGER DEFAULT 0,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_email, feature_code)
      )
    `);
    await db.exec(env, `CREATE INDEX IF NOT EXISTS idx_user_perms_email ON user_permissions(user_email)`).catch(() => {});
  } catch (err) {
    console.error('ensureUserPermissionsTable notice:', err);
  }
}

let _tabVisEnsured = false;
async function ensureSystemTabVisibilityTable(env) {
  if (_tabVisEnsured) return;
  const isPostgres = db.isPg(env);
  const timeType = isPostgres ? 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
  try {
    await db.exec(env, `
      CREATE TABLE IF NOT EXISTS system_tab_visibility (
        tab_id TEXT PRIMARY KEY,
        is_hidden INTEGER DEFAULT 0,
        updated_by TEXT,
        updated_at ${timeType}
      )
    `);
    await db.exec(env, `
      CREATE TABLE IF NOT EXISTS system_tab_order (
        id TEXT PRIMARY KEY,
        structure_json TEXT,
        updated_by TEXT,
        updated_at ${timeType}
      )
    `);
    _tabVisEnsured = true;
  } catch (err) {
    console.error('ensureSystemTabVisibilityTable error:', err);
  }
}

const DEFAULT_CATEGORY_RULES = [
  { category: 'Rau củ', rop_safety_stock: 5, rop_daily_usage: 15, rop_threshold: 20, rop_target_stock: 35, leadtime_days: 1, sla_target_hours: 24, fefo_red_days: 2, fefo_yellow_days: 5 },
  { category: 'Thịt cá & Hải sản', rop_safety_stock: 5, rop_daily_usage: 12, rop_threshold: 17, rop_target_stock: 30, leadtime_days: 1, sla_target_hours: 24, fefo_red_days: 2, fefo_yellow_days: 7 },
  { category: 'Gia vị & Đồ khô', rop_safety_stock: 8, rop_daily_usage: 5, rop_threshold: 18, rop_target_stock: 30, leadtime_days: 2, sla_target_hours: 48, fefo_red_days: 14, fefo_yellow_days: 45 },
  { category: 'Bao bì & Vật tư', rop_safety_stock: 10, rop_daily_usage: 8, rop_threshold: 34, rop_target_stock: 50, leadtime_days: 3, sla_target_hours: 72, fefo_red_days: 30, fefo_yellow_days: 90 }
];

const DEFAULT_SYSTEM_CONFIG = {
  // 1. Cảnh báo Tồn kho & Điểm đặt hàng (ROP)
  rop_safety_stock: 5.0,
  rop_daily_usage: 10.0,
  rop_threshold_default: 25.0,
  rop_target_stock_default: 35.0,
  rop_calc_mode: 'fixed', // 'fixed' | 'auto_history'
  rop_history_days: 14,
  rop_peak_multiplier: 1.0,
  // 2. Leadtime & SLA Nhà cung cấp
  leadtime_default_days: 2,
  leadtime_fresh_days: 1,
  leadtime_sla_target_hours: 24,
  // 3. Hạn dùng & Xuất kho FEFO
  fefo_red_days: 7,
  fefo_yellow_days: 30,
  fefo_default_expiry_days: 45,
  fefo_enforce_strict: true,
  // 4. Kiểm kê, Hủy hàng & Hiển thị
  count_variance_alert_pct: 5,
  blind_count_default: false,
  daily_count_cutoff_time: '22:00',
  allow_negative_stock: false,
  waste_require_image: false,
  waste_approval_amount_threshold: 500000,
  waste_approval_pct_threshold: 3,
  default_page_size: 25,
  // 5. Nguồn dữ liệu Thẻ kho & Chi tiết mã hàng
  history_src_receipts: true,
  history_src_wastes: true,
  history_src_kitchen_issues: true,
  history_src_sap_mb51: true,
  voucher_forward_teams_default: true,
  // 6. Quy tắc riêng theo Nhóm hàng
  category_rules_json: JSON.stringify(DEFAULT_CATEGORY_RULES),
  // 7. Tùy chỉnh Tên Tab & Mục con đồng bộ toàn hệ thống
  custom_tab_labels_json: '{}'
};

function getCategoryRules(cfg) {
  try {
    const raw = cfg?.category_rules_json;
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(arr)) return arr;
  } catch (e) {}
  return DEFAULT_CATEGORY_RULES;
}

function matchCategoryRule(categoryName, rules) {
  if (!categoryName || !Array.isArray(rules) || !rules.length) return null;
  const cat = String(categoryName).toLowerCase().trim();
  return rules.find(r => {
    const rc = String(r?.category || '').toLowerCase().trim();
    return rc && (cat.includes(rc) || rc.includes(cat));
  }) || null;
}

let _systemSettingsEnsured = false;
let _systemConfigCache = null;
let _systemConfigCacheAt = 0;

function invalidateSystemConfigCache() {
  _systemConfigCache = null;
  _systemConfigCacheAt = 0;
}

function resolveDateRange(searchParams, defaultMonths = 2) {
  const s = (searchParams.get('start_date') || '').trim().slice(0, 10);
  const e = (searchParams.get('end_date') || '').trim().slice(0, 10);
  if (s && e && /^\d{4}-\d{2}-\d{2}$/.test(s) && /^\d{4}-\d{2}-\d{2}$/.test(e)) {
    return { startDate: s, endDate: e };
  }
  const end = new Date();
  const endWithTzBuffer = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
  const start = new Date(end.getFullYear(), end.getMonth() - defaultMonths, end.getDate());
  const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return { startDate: fmt(start), endDate: fmt(endWithTzBuffer) };
}

async function ensureSystemSettingsTable(env) {
  if (_systemSettingsEnsured) return;
  const isPostgres = db.isPg(env);
  const timeType = isPostgres ? 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
  try {
    await db.exec(env, `
      CREATE TABLE IF NOT EXISTS system_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        value_type TEXT DEFAULT 'number',
        updated_by TEXT,
        updated_at ${timeType}
      )
    `);
    _systemSettingsEnsured = true;
  } catch (err) {
    console.error('ensureSystemSettingsTable error:', err);
  }
}

function parseSettingValue(raw, defaultVal) {
  if (typeof defaultVal === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    return String(raw).toLowerCase() === 'true' || raw === '1' || raw === 1;
  }
  if (typeof defaultVal === 'number') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : defaultVal;
  }
  return raw !== undefined && raw !== null ? String(raw) : defaultVal;
}

async function getSystemConfig(env) {
  const now = Date.now();
  if (_systemConfigCache && (now - _systemConfigCacheAt) < 30000) {
    return _systemConfigCache;
  }
  const cfg = { ...DEFAULT_SYSTEM_CONFIG };
  try {
    await ensureSystemSettingsTable(env);
    const { rows } = await db.query(env, `SELECT setting_key, setting_value FROM system_settings`).catch(() => ({ rows: [] }));
    for (const r of (rows || [])) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_SYSTEM_CONFIG, r.setting_key)) {
        cfg[r.setting_key] = parseSettingValue(r.setting_value, DEFAULT_SYSTEM_CONFIG[r.setting_key]);
      }
    }
  } catch (err) {
    console.warn('getSystemConfig fallback to defaults:', err?.message || err);
  }
  _systemConfigCache = cfg;
  _systemConfigCacheAt = now;
  return cfg;
}


const ALL_SYSTEM_FEATURES = [
  'fnb-chain', 'fnb-pl', 'fnb-pos', 'fnb-stock', 'fnb-counts', 'fnb-receipts', 'fnb-kitchen-issue', 'fnb-waste',
  'wh-dashboard', 'wh-stock', 'wh-reorder', 'wh-leadtime', 'wh-posap',
  'portal-voucher', 'fnb-input-invoices', 'portal-docs', 'portal-search', 'portal-order', 'portal-history', 'portal-baocao', 'bom-planner', 'portal-kiemke', 'ops-tasks',
  'fnb-sites', 'hr-employees', 'user-matrix', 'view-prices'
];

async function buildUserPermissions(env, user) {
  const permissions = {};

  // NẾU TÀI KHOẢN BỊ KHÓA -> TẤT CẢ QUYỀN ĐỀU BỊ CẮT TUYỆT ĐỐI
  if (user.status === 'LOCKED') {
    ALL_SYSTEM_FEATURES.forEach(f => {
      permissions[f] = { canView: false, canCreate: false, canEdit: false, canDelete: false, isRevoked: true };
    });
    return permissions;
  }

  // 1. Khởi tạo quyền mặc định theo vai trò (Role Defaults)
  if (user.role_code === 'ADMIN') {
    ALL_SYSTEM_FEATURES.forEach(f => {
      permissions[f] = { canView: true, canCreate: true, canEdit: true, canDelete: true };
    });
  } else {
    // Với các vai trò khác, khởi tạo mặc định tất cả canView = false
    ALL_SYSTEM_FEATURES.forEach(f => {
      permissions[f] = { canView: false, canCreate: false, canEdit: false, canDelete: false };
    });

    const { rows: permRows } = await db.query(env, `
      SELECT feature_code, can_view, can_create, can_edit, can_delete
      FROM role_permissions
      WHERE role_code = ?
    `, [user.role_code]).catch(() => ({ rows: [] }));

    (permRows || []).forEach(p => {
      permissions[p.feature_code] = {
        canView: p.can_view === 1 || p.can_view === true,
        canCreate: p.can_create === 1 || p.can_create === true,
        canEdit: p.can_edit === 1 || p.can_edit === true,
        canDelete: p.can_delete === 1 || p.can_delete === true
      };
    });

    // Quyền cơ bản nếu chưa có trong role_permissions
    if (user.role_code === 'KHO_TRUONG') {
      ['fnb-stock', 'fnb-counts', 'fnb-receipts', 'fnb-kitchen-issue', 'fnb-sites', 'wh-dashboard', 'wh-stock', 'wh-reorder', 'wh-leadtime', 'wh-posap', 'fnb-input-invoices', 'portal-kiemke', 'portal-history', 'portal-order', 'portal-baocao', 'bom-planner', 'portal-docs', 'ops-tasks', 'view-prices'].forEach(f => {
        if (!permissions[f] || !permissions[f].canView) {
          permissions[f] = { canView: true, canCreate: true, canEdit: true, canDelete: false };
        }
      });
    } else if (user.role_code === 'BEP_TRUONG') {
      ['fnb-stock', 'fnb-counts', 'fnb-receipts', 'fnb-kitchen-issue', 'fnb-waste', 'fnb-sites', 'portal-baocao', 'bom-planner', 'portal-docs', 'portal-order', 'portal-kiemke', 'portal-history', 'ops-tasks', 'view-prices'].forEach(f => {
        if (!permissions[f] || !permissions[f].canView) {
          permissions[f] = { canView: true, canCreate: true, canEdit: true, canDelete: false };
        }
      });
    } else if (user.role_code === 'KE_TOAN') {
      ['fnb-stock', 'fnb-sites', 'fnb-input-invoices', 'portal-baocao', 'portal-voucher', 'portal-docs', 'portal-search', 'ops-tasks', 'view-prices'].forEach(f => {
        if (!permissions[f] || !permissions[f].canView) {
          permissions[f] = { canView: true, canCreate: true, canEdit: true, canDelete: false };
        }
      });
    } else if (user.role_code === 'NHAN_VIEN') {
      let hasCustomDefault = false;
      try {
        await ensureSystemSettingsTable(env);
        const defRow = await db.queryOne(env, `SELECT setting_value FROM system_settings WHERE setting_key = 'new_user_default_permissions' LIMIT 1`).catch(() => null);
        if (defRow && defRow.setting_value) {
          const parsed = JSON.parse(defRow.setting_value);
          if (parsed && typeof parsed === 'object') {
            hasCustomDefault = true;
            ALL_SYSTEM_FEATURES.forEach(f => {
              const p = parsed[f];
              if (p) {
                permissions[f] = {
                  canView: Boolean(p.canView),
                  canCreate: Boolean(p.canCreate),
                  canEdit: Boolean(p.canEdit),
                  canDelete: Boolean(p.canDelete)
                };
              }
            });
          }
        }
      } catch (_) {}

      if (!hasCustomDefault) {
        ['fnb-stock', 'fnb-counts', 'fnb-kitchen-issue', 'portal-baocao', 'portal-order'].forEach(f => {
          if (!permissions[f] || !permissions[f].canView) {
            permissions[f] = { canView: true, canCreate: true, canEdit: false, canDelete: false };
          }
        });
      }
      // Nhân viên luôn được xem và tiếp nhận/cập nhật task được giao (trừ khi admin cắt quyền riêng ở user_permissions)
      if (!permissions['ops-tasks'] || !permissions['ops-tasks'].canView) {
        permissions['ops-tasks'] = { canView: true, canCreate: false, canEdit: false, canDelete: false };
      }
      if (!permissions['portal-docs'] || !permissions['portal-docs'].canView) {
        permissions['portal-docs'] = { canView: true, canCreate: false, canEdit: false, canDelete: false };
      }
    }
  }

  // 2. Cộng dồn quyền nếu có yêu cầu truy cập được duyệt (access_requests)
  if (user.email) {
    const { rows: approvedRequests } = await db.query(env, `
      SELECT requested_role, requested_feature
      FROM access_requests
      WHERE user_email = ? AND status = 'APPROVED'
    `, [user.email]);

    const extraRoles = [...new Set(
      (approvedRequests || [])
        .map(r => r.requested_role)
        .filter(role => role && role !== user.role_code)
    )];
    const rolePermsByRole = new Map();
    if (extraRoles.length > 0) {
      const ph = extraRoles.map(() => '?').join(',');
      const { rows: allExtraPerms } = await db.query(env, `
        SELECT role_code, feature_code, can_view, can_create, can_edit, can_delete
        FROM role_permissions
        WHERE role_code IN (${ph})
      `, extraRoles);
      for (const p of (allExtraPerms || [])) {
        const arr = rolePermsByRole.get(p.role_code) || [];
        arr.push(p);
        rolePermsByRole.set(p.role_code, arr);
      }
    }

    for (const req of (approvedRequests || [])) {
      if (req.requested_role && req.requested_role !== user.role_code) {
        const rolePerms = rolePermsByRole.get(req.requested_role) || [];

        rolePerms.forEach(p => {
          const cv = p.can_view === 1 || p.can_view === true;
          const cc = p.can_create === 1 || p.can_create === true;
          const ce = p.can_edit === 1 || p.can_edit === true;
          const cd = p.can_delete === 1 || p.can_delete === true;

          if (!permissions[p.feature_code]) {
            permissions[p.feature_code] = { canView: cv, canCreate: cc, canEdit: ce, canDelete: cd };
          } else {
            permissions[p.feature_code].canView = permissions[p.feature_code].canView || cv;
            permissions[p.feature_code].canCreate = permissions[p.feature_code].canCreate || cc;
            permissions[p.feature_code].canEdit = permissions[p.feature_code].canEdit || ce;
            permissions[p.feature_code].canDelete = permissions[p.feature_code].canDelete || cd;
          }
        });
      }

      if (req.requested_feature) {
        const featureCode = FEATURE_NAME_TO_CODE[req.requested_feature] || req.requested_feature;
        if (featureCode && permissions[featureCode]) {
          permissions[featureCode].canView = true;
          permissions[featureCode].canCreate = true;
          permissions[featureCode].canEdit = true;
        }
      }
    }
  }

  // 3. ÁP DỤNG MA TRẬN PHÂN QUYỀN TÙY CHỈNH CHO TỪNG USER (Cấp quyền hoặc Cắt quyền)
  // ĐÂY LÀ QUYỀN TỐI CAO ĐÈ LÊN MỌI VAI TRÒ MẶC ĐỊNH
  if (user.email) {
    try {
      const { rows: customPerms } = await db.query(env, `
        SELECT feature_code, can_view, can_create, can_edit, can_delete
        FROM user_permissions
        WHERE user_email = ?
      `, [user.email]).catch(() => ({ rows: [] }));

      (customPerms || []).forEach(cp => {
        const isGranted = cp.can_view === 1 || cp.can_view === true;
        const isRevoked = cp.can_view === 0 || cp.can_view === false;

        if (isRevoked) {
          // CẮT / KHÓA QUYỀN TUYỆT ĐỐI (Dù vai trò là ADMIN hay KHO_TRUONG đều bị khóa)
          permissions[cp.feature_code] = {
            canView: false,
            canCreate: false,
            canEdit: false,
            canDelete: false,
            isRevoked: true
          };
        } else if (isGranted) {
          // CẤP QUYỀN RIÊNG BIỆT
          permissions[cp.feature_code] = {
            canView: true,
            canCreate: cp.can_create === 1 || cp.can_create === true,
            canEdit: cp.can_edit === 1 || cp.can_edit === true,
            canDelete: cp.can_delete === 1 || cp.can_delete === true,
            isCustom: true
          };
        }
      });
    } catch (err) {
      console.error('Error applying user_permissions:', err);
    }
  }

  // 4. Bảo vệ an toàn: Owner hệ thống luôn có quyền quản lý phân quyền (user-matrix) khi không bị khóa
  if (user.email === 'trantuandai2508@gmail.com' && user.status !== 'LOCKED') {
    permissions['user-matrix'] = { canView: true, canCreate: true, canEdit: true, canDelete: true };
  }

  // 5. CƠ CHẾ ẨN / HIỆN TAB TOÀN HỆ THỐNG (DO RIÊNG TÀI KHOẢN trantuandai2508 CẤU HÌNH)
  // NẾU TAB BỊ ẨN -> KHÔNG MỘT USER NÀO XEM ĐƯỢC KỂ CẢ ADMIN VÀ MASTER USER KHI DUYỆT GIAO DIỆN
  // CHỈ RIÊNG TÀI KHOẢN trantuandai2508 MỚI ĐƯỢC PHÉP TRUY CẬP VÀO MODAL CẤU HÌNH ĐỂ MỞ LẠI
  try {
    const { rows: tabRows } = await db.query(env, `SELECT tab_id, is_hidden FROM system_tab_visibility`).catch(() => ({ rows: [] }));
    const hiddenTabRows = (tabRows || []).filter(r => r.is_hidden === 1 || r.is_hidden === true || r.is_hidden === '1');
    if (hiddenTabRows && hiddenTabRows.length > 0) {
      hiddenTabRows.forEach(row => {
        const tId = row.tab_id;
        // Bất kỳ người dùng nào (kể cả ADMIN và Master User khi duyệt webapp) đều bị ẩn tab
        permissions[tId] = {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          isRevoked: true,
          isGloballyHidden: true
        };
      });
    }
  } catch (err) {
    console.error('Error applying system_tab_visibility in buildUserPermissions:', err);
  }

  return permissions;
}

function isMasterEmail(email) {
  return String(email || '').toLowerCase().trim() === 'trantuandai2508@gmail.com';
}

async function getCallerPermissions(env, request) {
  try {
    const callerEmail = (request.headers.get('x-user-email') || '').toLowerCase().trim();
    if (!callerEmail) return null;
    const cacheKey = `auth_me_caller_${callerEmail}`;
    const cached = getMemoryCache(cacheKey);
    if (cached) return cached;

    const isMaster = isMasterEmail(callerEmail);
    let user = await db.queryOne(env, `SELECT * FROM app_users WHERE email = ? LIMIT 1`, [callerEmail]);
    if (!user && isMaster) {
      user = { id: 1, email: callerEmail, full_name: 'Trần Tuấn Đại', role_code: 'ADMIN', status: 'ACTIVE' };
    }
    if (!user) {
      return { user: { email: callerEmail, role_code: 'UNKNOWN', status: 'LOCKED' }, permissions: {}, isMaster: false };
    }
    const permissions = await buildUserPermissions(env, user);
    const result = { user, permissions, isMaster };
    setMemoryCache(cacheKey, result, 30);
    return result;
  } catch (e) {
    console.error('getCallerPermissions error:', e);
    return null;
  }
}

async function requireCallerPermission(env, request, featureCodes, action = 'view', errorMsg = 'Bạn không có quyền thực hiện thao tác này') {
  const errHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-email, x-user-role',
    'Content-Type': 'application/json; charset=utf-8'
  };
  const caller = await getCallerPermissions(env, request);
  if (!caller || !caller.user || !caller.user.email) {
    return { ok: false, response: new Response(JSON.stringify({ success: false, error: 'Chưa xác thực người dùng' }), { status: 401, headers: errHeaders }) };
  }
  if (caller.user.status === 'LOCKED' || caller.user.role_code === 'UNKNOWN') {
    return { ok: false, response: new Response(JSON.stringify({ success: false, error: 'Tài khoản không hợp lệ hoặc đã bị khóa' }), { status: 403, headers: errHeaders }) };
  }
  if (caller.isMaster) {
    return { ok: true, caller };
  }
  const codes = Array.isArray(featureCodes) ? featureCodes : [featureCodes];
  const actions = Array.isArray(action) ? action : [action];
  const hasPerm = codes.some(code => {
    const p = caller.permissions?.[code];
    if (!p || p.isRevoked || p.canView === false) return false;
    return actions.some(act => {
      if (act === 'view') return p.canView === true;
      if (act === 'create') return p.canCreate === true;
      if (act === 'edit') return p.canEdit === true;
      if (act === 'delete') return p.canDelete === true;
      return false;
    });
  });
  if (!hasPerm) {
    return { ok: false, response: new Response(JSON.stringify({ success: false, error: errorMsg }), { status: 403, headers: errHeaders }) };
  }
  return { ok: true, caller };
}



const MASTER_14_SITES_FALLBACK = [
  { code: 'K001', name: 'K001 - MN Bếp Ăn Đại Học Hùng Vương', region: 'Miền Nam', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K002', name: 'K002 - Bệnh viện Đại Học Quốc Tế Hồng Bàng', region: 'Miền Nam', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K003', name: 'K003 - A.Kitchen - Miền Nam', region: 'Miền Nam', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K004', name: 'K004 - MN A.Kitchen - Thuận An', region: 'Miền Nam', budget: 7400000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K005', name: 'K005 - MN A.Kitchen - Hub Thuận An', region: 'Miền Nam', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K006', name: 'K006 - MN A.Kitchen - PTNT Quảng Trực', region: 'Miền Nam', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K101', name: 'K101 - MN A.Kitchen - IaChia', region: 'Miền Nam', budget: 1000000, address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở Ia Chia, xã Ia Chia, tỉnh Gia Lai', phone: '0900000000', is_active: 1 },
  { code: 'K102', name: 'K102 - MN A.Kitchen - IaDom', region: 'Miền Nam', budget: 1000000, address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaDom, xã IaDom, tỉnh Gia Lai', phone: '0900000000', is_active: 1 },
  { code: 'K103', name: 'K103 - MN A.Kitchen - IaO', region: 'Miền Nam', budget: 1000000, address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaO, xã IaO, tỉnh Gia Lai', phone: '0900000000', is_active: 1 },
  { code: 'K104', name: 'K104 - MN A.Kitchen - IaPnôn', region: 'Miền Nam', budget: 1000000, address: 'Trường Phổ thông nội trú Tiểu học và Trung học cơ sở IaPnôn, xã IaPnôn, tỉnh Gia Lai', phone: '0900000000', is_active: 1 },
  { code: 'K500', name: 'K500 - MB A Kitchen Hòa Bình', region: 'Miền Bắc', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K501', name: 'K501 - Site Julie Sandlau', region: 'Miền Bắc', budget: 3000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K502', name: 'K502 - A.Kitchen - Miền Bắc', region: 'Miền Bắc', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K503', name: 'K503 - MB A.Kitchen - TTH An Thượng', region: 'Miền Bắc', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K504', name: 'K504 - MB A.Kitchen - Hub An Khánh', region: 'Miền Bắc', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'K505', name: 'K505 - MB A.Kitchen - Hub Đa Phúc', region: 'Miền Bắc', budget: 3600000, address: 'Hệ thống căn tin Tân Long Group - Hub Đa Phúc', phone: '0903.000.505', is_active: 1 },
  { code: 'K800', name: 'K800 - A.Kitchen - Miền Trung', region: 'Miền Trung', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 },
  { code: 'R515', name: 'R515 - MB Bếp ăn canteen G – Group', region: 'Miền Bắc', budget: 1000000, address: 'Site vận hành A.Kitchen', phone: '0900000000', is_active: 1 }
];


// ============================================================================
// AUDIT LOGS: LƯU VẾT TOÀN BỘ THAO TÁC TẠO / SỬA / HỦY PHIẾU TRONG DATABASE
// ============================================================================
let _auditLogsEnsured = false;
let _activityLogsEnsured = false;
let _rolePermsEnsured = false;
let _teamsChannelsEnsured = false;
let _teamsSentMsgsEnsured = false;
let _bomPlannerEnsured = false;
let _tasksTablesEnsured = false;
let _laborTablesEnsured = false;
let _siteDocsEnsured = false;
let _mealAcceptanceEnsured = false;
let _hrEmployeesEnsured = false;
let _kitchenIssuesEnsured = false;
async function ensureAuditLogsTable(env) {
  if (_auditLogsEnsured) return;
  try {
    const isPg = db.isPg(env);
    const idType = isPg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    const timeType = isPg ? 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
    await db.withClient(env, async (conn) => {
      await conn.exec(`
        CREATE TABLE IF NOT EXISTS audit_logs (
          id ${idType},
          user_email TEXT,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          doc_code TEXT,
          site_code TEXT,
          summary TEXT,
          old_data TEXT,
          new_data TEXT,
          created_at ${timeType}
        )
      `);
      await conn.exec(`CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, created_at)`).catch(() => {});
      await conn.exec(`CREATE INDEX IF NOT EXISTS idx_audit_logs_doc ON audit_logs(doc_code)`).catch(() => {});
    });
    _auditLogsEnsured = true;
  } catch (e) {
    console.warn('ensureAuditLogsTable warning:', e?.message || e);
  }
}

async function writeAuditLog(env, request, entry) {
  try {
    await ensureAuditLogsTable(env);
    const callerEmail = entry.userEmail
      || request?.headers?.get('X-User-Email')
      || request?.headers?.get('x-user-email')
      || 'system';
    const oldStr = entry.oldData !== undefined && entry.oldData !== null ? JSON.stringify(entry.oldData) : null;
    const newStr = entry.newData !== undefined && entry.newData !== null ? JSON.stringify(entry.newData) : null;

    await db.exec(env, `
      INSERT INTO audit_logs (user_email, action, entity_type, entity_id, doc_code, site_code, summary, old_data, new_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      String(callerEmail || 'system'),
      String(entry.action || 'UPDATE'),
      String(entry.entityType || 'SYSTEM'),
      entry.entityId !== undefined && entry.entityId !== null ? String(entry.entityId) : null,
      entry.docCode || null,
      entry.siteCode || null,
      entry.summary || null,
      oldStr,
      newStr
    ]);
  } catch (e) {
    console.warn('writeAuditLog warning:', e?.message || e);
  }
}

// ============================================================================
// PERFORMANCE & D1 QUOTA OPTIMIZATION: IN-MEMORY CACHE & AUTO-INDEXES
// ============================================================================
const MEMORY_CACHE = new Map();

function getMemoryCache(key) {
  const item = MEMORY_CACHE.get(key);
  if (!item) return null;
  if (Date.now() > item.expiresAt) {
    MEMORY_CACHE.delete(key);
    return null;
  }
  return item.value;
}

function setMemoryCache(key, value, ttlSeconds = 60) {
  if (MEMORY_CACHE.size > 250) {
    const oldestKey = MEMORY_CACHE.keys().next().value;
    MEMORY_CACHE.delete(oldestKey);
  }
  MEMORY_CACHE.set(key, {
    value,
    expiresAt: Date.now() + (ttlSeconds * 1000)
  });
}

function invalidateMemoryCache(prefix) {
  for (const key of MEMORY_CACHE.keys()) {
    if (key.includes(prefix)) {
      MEMORY_CACHE.delete(key);
    }
  }
}

function createCachedResponse(data, ttlSeconds, corsHeaders, isNoCache, url, request, ctx, customKey) {
  const cKey = url ? (url.pathname + (url.search || '')) : null;
  const memKey = customKey || cKey;
  if (memKey && !isNoCache) {
    setMemoryCache(memKey, data, ttlSeconds);
    if (cKey && cKey !== memKey) {
      setMemoryCache(cKey, data, ttlSeconds);
    }
    if (url) {
      setMemoryCache(url.toString(), data, ttlSeconds);
    }
  }
  const headers = new Headers(corsHeaders);
  headers.set('Cache-Control', `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`);
  headers.set('X-D1-Cache', 'MISS');
  const resp = new Response(JSON.stringify(data), { headers });
  if (!isNoCache && ctx && typeof ctx.waitUntil === 'function' && url && request) {
    try {
      ctx.waitUntil(caches.default.put(new Request(url.toString(), request), resp.clone()));
    } catch (e) {}
  }
  return resp;
}

let gIndexesCreated = false;
async function ensureDatabaseIndexes(env) {
  if (gIndexesCreated) return;
  gIndexesCreated = true;

  const indexes = [
    // 1. Branches & Sites
    'CREATE INDEX IF NOT EXISTS idx_branches_code ON branches(code)',
    'CREATE INDEX IF NOT EXISTS idx_branches_active ON branches(is_active)',
    'CREATE INDEX IF NOT EXISTS idx_sites_code ON sites(site_code)',
    'CREATE INDEX IF NOT EXISTS idx_sites_name ON sites(site_name)',

    // 2. Inventory Batches & Stock (FEFO & Tồn kho)
    'CREATE INDEX IF NOT EXISTS idx_inv_batches_branch_sku ON inventory_batches(branch_id, sku)',
    'CREATE INDEX IF NOT EXISTS idx_inv_batches_exp ON inventory_batches(exp_date)',
    'CREATE INDEX IF NOT EXISTS idx_inv_batches_qty ON inventory_batches(qty)',
    'CREATE INDEX IF NOT EXISTS idx_stock_trans_branch_created ON stock_transactions(branch_id, created_at)',
    'CREATE INDEX IF NOT EXISTS idx_stock_trans_sku ON stock_transactions(sku)',

    // 3. Purchase Orders & Vouchers
    'CREATE INDEX IF NOT EXISTS idx_po_branch_status ON purchase_orders(branch_id, status)',
    'CREATE INDEX IF NOT EXISTS idx_po_number ON purchase_orders(po_number)',
    'CREATE INDEX IF NOT EXISTS idx_po_order_time ON purchase_orders(order_time)',
    'CREATE INDEX IF NOT EXISTS idx_poi_po_id ON purchase_order_items(po_id)',
    'CREATE INDEX IF NOT EXISTS idx_poi_sku ON purchase_order_items(sku)',
    'CREATE INDEX IF NOT EXISTS idx_vouchers_code ON vouchers(voucher_code)',
    'CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(status)',

    // 4. Báo cáo vận hành & Kiểm kê
    'CREATE INDEX IF NOT EXISTS idx_catering_branch_date ON daily_catering_reports(branch_id, report_date)',
    'CREATE INDEX IF NOT EXISTS idx_stock_audits_branch_period ON stock_audits(branch_id, period_month)',

    // 5. Users, Roles & Permissions
    'CREATE INDEX IF NOT EXISTS idx_app_users_email ON app_users(email)',
    'CREATE INDEX IF NOT EXISTS idx_app_users_role ON app_users(role_code)',
    'CREATE INDEX IF NOT EXISTS idx_role_perms_role ON role_permissions(role_code)',
    'CREATE INDEX IF NOT EXISTS idx_user_perms_email ON user_permissions(user_email)',
    'CREATE INDEX IF NOT EXISTS idx_access_req_user_status ON access_requests(user_email, status)',

    // 6. Đơn Hàng & Định Mức (NVL, Quota)
    'CREATE INDEX IF NOT EXISTS idx_don_hang_site_month ON don_hang(site_name, applied_month)',
    'CREATE INDEX IF NOT EXISTS idx_don_hang_item ON don_hang(item_code)',
    'CREATE INDEX IF NOT EXISTS idx_don_hang_status ON don_hang(status)',
    'CREATE INDEX IF NOT EXISTS idx_dinh_muc_site_month ON dinh_muc(site_name, month_period)',
    'CREATE INDEX IF NOT EXISTS idx_dinh_muc_item ON dinh_muc(item_code)',
    'CREATE INDEX IF NOT EXISTS idx_nvl_items_code ON nvl_items(item_code)',
    'CREATE INDEX IF NOT EXISTS idx_nvl_items_region ON nvl_items(region)',

    // 7. POS & F&B Analytics
    'CREATE INDEX IF NOT EXISTS idx_trans_billing_date ON transactions(billing_date)',
    'CREATE INDEX IF NOT EXISTS idx_trans_store_date ON transactions(ma_cua_hang, billing_date)',
    'CREATE INDEX IF NOT EXISTS idx_fnb_summary_month ON fnb_monthly_summary(month_period)',
    'CREATE INDEX IF NOT EXISTS idx_fnb_summary_site_month ON fnb_monthly_summary(site_code, month_period)',
    'CREATE INDEX IF NOT EXISTS idx_fnb_bal_site_item ON fnb_stock_balances(site_code, item_code)',
    'CREATE INDEX IF NOT EXISTS idx_fnb_count_lines_cid ON fnb_stock_count_lines(count_id)',
    'CREATE INDEX IF NOT EXISTS idx_fnb_receipt_lines_rid ON fnb_stock_receipt_lines(receipt_id)',
    'CREATE INDEX IF NOT EXISTS idx_fnb_waste_lines_wid ON fnb_stock_waste_lines(waste_id)',
    'CREATE TABLE IF NOT EXISTS dim_article_stock (id INTEGER PRIMARY KEY AUTOINCREMENT, site TEXT NOT NULL, site_name TEXT, nganh_hang TEXT, nhom_hang TEXT, material TEXT NOT NULL, material_desc TEXT NOT NULL, entry_unit TEXT, price REAL DEFAULT 0, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(site, material))',
    'CREATE INDEX IF NOT EXISTS idx_dim_art_site ON dim_article_stock(site)',
    'CREATE INDEX IF NOT EXISTS idx_dim_art_mat ON dim_article_stock(material)',
    'CREATE INDEX IF NOT EXISTS idx_dim_art_site_mat ON dim_article_stock(site, material)'
  ];

  if (db.getBackend(env) === 'd1' && env.DB) {
    for (const idxSql of indexes) {
      try {
        await env.DB.prepare(idxSql).run().catch(() => {});
      } catch (e) {}
    }
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === 'warehouse.akitchen.site') {
      url.hostname = 'ops.akitchen.site';
      return Response.redirect(url.toString(), 301);
    }
    const { pathname, searchParams } = url;

    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-email, x-user-role',
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Pragma': 'no-cache'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // Fast-path: trả thẳng static assets (CSS/JS/PNG/font/HTML), không chạy ensureDatabaseIndexes hay activity rules
    if ((request.method === 'GET' || request.method === 'HEAD') && !pathname.startsWith('/api/') && !pathname.startsWith('/fnb/') && env.ASSETS) {
      const assetResponse = await env.ASSETS.fetch(request);
      if (pathname === '/' || pathname === '/index.html' || assetResponse.headers.get('content-type')?.includes('text/html')) {
        const htmlHeaders = new Headers(assetResponse.headers);
        htmlHeaders.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        htmlHeaders.set('Pragma', 'no-cache');
        htmlHeaders.set('Expires', '0');
        return new Response(assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers: htmlHeaders
        });
      }
      return assetResponse;
    }

    // Lazy initialize database indexes in background (0ms latency impact)
    if (!gIndexesCreated && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(ensureDatabaseIndexes(env));
    }

    // Lightweight Major User Activity Tracking (chỉ lưu thao tác chính POST/PUT/DELETE, chạy nền ctx.waitUntil = 0ms latency)
    const MAJOR_ACTIVITY_RULES = [
      { test: (p) => p === '/api/order' || p === '/api/orders', module: 'Đặt hàng vật tư', create: 'Tạo đơn đặt hàng mới', update: 'Chỉnh sửa đơn đặt hàng', del: 'Xóa đơn đặt hàng' },
      { test: (p) => p === '/api/order-journey' || p === '/api/order-step', module: 'Đặt hàng vật tư', create: 'Cập nhật tiến độ đơn hàng', update: 'Cập nhật tiến độ đơn hàng', del: 'Cập nhật tiến độ đơn hàng' },
      { test: (p) => p === '/api/report' || p === '/api/daily-report' || (p.startsWith('/api/report/') && !p.startsWith('/api/report/site-defaults') && !p.startsWith('/api/report/staff')), module: 'Báo cáo suất ăn', create: 'Gửi báo cáo suất ăn ca', update: 'Chỉnh sửa báo cáo suất ăn', del: 'Xóa báo cáo suất ăn' },
      { test: (p) => p.startsWith('/api/meal-acceptance'), module: 'Biên bản nghiệm thu', create: 'Lưu biên bản nghiệm thu', update: 'Cập nhật biên bản nghiệm thu', del: 'Xóa biên bản nghiệm thu' },
      { test: (p) => p === '/api/voucher' || p === '/api/vouchers' || p.startsWith('/api/voucher/'), module: 'Chứng từ', create: 'Tải lên chứng từ mới', update: 'Chỉnh sửa chứng từ', del: 'Xóa chứng từ' },
      { test: (p) => p === '/api/inventory-audit', module: 'Kiểm kê tồn kho', create: 'Lưu phiếu kiểm kê kỳ', update: 'Cập nhật phiếu kiểm kê', del: 'Xóa phiếu kiểm kê' },
      { test: (p) => p === '/api/site-docs/upload', module: 'Kho tài liệu', create: 'Tải tài liệu lên OneDrive', update: 'Tải tài liệu lên OneDrive', del: 'Tải tài liệu lên OneDrive' },
      { test: (p) => p === '/api/site-docs/folder', module: 'Kho tài liệu', create: 'Tạo thư mục tài liệu mới', update: 'Tạo thư mục tài liệu mới', del: 'Xóa thư mục tài liệu' },
      { test: (p) => p === '/api/site-docs/delete', module: 'Kho tài liệu', create: 'Xóa tệp trong Kho tài liệu', update: 'Xóa tệp trong Kho tài liệu', del: 'Xóa tệp trong Kho tài liệu' },
      { test: (p) => p === '/api/teams-channels/forward', module: 'Microsoft Teams', create: 'Gửi báo cáo / chứng từ lên Group Teams', update: 'Gửi lên Group Teams', del: 'Gửi lên Group Teams' },
      { test: (p) => p === '/api/hr/employees', module: 'Quản lý nhân sự', create: 'Thêm / Import nhân sự', update: 'Cập nhật hồ sơ nhân sự', del: 'Xóa nhân sự' },
      { test: (p) => p === '/api/hr/salaries', module: 'Bảng lương nhân sự', create: 'Cập nhật bảng lương theo tháng', update: 'Cập nhật bảng lương theo tháng', del: 'Xóa bảng lương' },
      { test: (p) => p === '/api/auth/role-permissions', module: 'Phân quyền', create: 'Cập nhật phân quyền theo Vai trò', update: 'Cập nhật phân quyền theo Vai trò', del: 'Cập nhật phân quyền theo Vai trò' },
      { test: (p) => p.startsWith('/api/auth/users') || p.startsWith('/api/auth/user-permissions'), module: 'Phân quyền', create: 'Cập nhật tài khoản / phân quyền user', update: 'Cập nhật tài khoản / phân quyền user', del: 'Xóa / khóa tài khoản user' },
      { test: (p) => p === '/api/system/config' || p === '/api/system/tab-visibility', module: 'Cấu hình hệ thống', create: 'Cập nhật cấu hình hệ thống', update: 'Cập nhật cấu hình hệ thống', del: 'Cập nhật cấu hình hệ thống' },
      { test: (p) => p.startsWith('/api/tasks') && !p.includes('/notifications/read'), module: 'Điều phối Site', create: 'Giao việc / Cập nhật công việc', update: 'Cập nhật công việc', del: 'Xóa công việc' },
      { test: (p) => p.startsWith('/api/fnb/receipts') || p.startsWith('/api/fnb/kitchen-issue') || p.startsWith('/api/fnb/waste') || p.startsWith('/api/fnb/counts'), module: 'Kho bếp Site', create: 'Ghi nhận nhập / xuất / hủy / kiểm kê bếp', update: 'Cập nhật phiếu kho bếp', del: 'Xóa phiếu kho bếp' },
      { test: (p) => p.startsWith('/api/bom-planner'), module: 'BOM & Đặt hàng bếp', create: 'Lưu BOM / Kế hoạch suất / Rule giao hàng', update: 'Cập nhật BOM / Kế hoạch bếp', del: 'Xóa tuần BOM / Rule giao hàng' }
    ];

    async function ensureUserActivityLogsTable(envRef, existingConn = null) {
      if (_activityLogsEnsured) return;
      const isPgBackend = db.isPg(envRef);
      const idCol = isPgBackend ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
      const tsCol = isPgBackend ? 'TIMESTAMPTZ DEFAULT NOW()' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
      const runDdl = async (conn) => {
        await conn.exec(`
          CREATE TABLE IF NOT EXISTS user_activity_logs (
            id ${idCol},
            user_email TEXT NOT NULL,
            user_role TEXT DEFAULT '',
            site_code TEXT DEFAULT '',
            module_name TEXT NOT NULL,
            action_type TEXT NOT NULL,
            summary TEXT NOT NULL,
            method TEXT DEFAULT '',
            endpoint TEXT DEFAULT '',
            created_at ${tsCol}
          )
        `).catch(() => {});
        await conn.exec(`CREATE INDEX IF NOT EXISTS idx_user_act_created ON user_activity_logs(created_at DESC)`).catch(() => {});
      };
      if (existingConn) {
        await runDdl(existingConn);
      } else {
        await db.withClient(envRef, runDdl).catch(() => {});
      }
      _activityLogsEnsured = true;
    }

    async function writeUserActivityLog(envRef, entry) {
      try {
        if (!entry?.user_email) return;
        await db.withClient(envRef, async (conn) => {
          await ensureUserActivityLogsTable(envRef, conn);
          await conn.exec(`
            INSERT INTO user_activity_logs (user_email, user_role, site_code, module_name, action_type, summary, method, endpoint)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            String(entry.user_email).toLowerCase().trim().slice(0, 120),
            String(entry.user_role || '').toUpperCase().slice(0, 40),
            String(entry.site_code || '').toUpperCase().slice(0, 30),
            String(entry.module_name || 'Hệ thống').slice(0, 80),
            String(entry.action_type || 'ACTION').slice(0, 30),
            String(entry.summary || '').slice(0, 220),
            String(entry.method || '').slice(0, 12),
            String(entry.endpoint || '').slice(0, 120)
          ]);

          // Auto-prune nhẹ (~3% số lần ghi) giữ tối đa 3.000 dòng gần nhất để không phình bộ nhớ DB
          if (Math.random() < 0.03) {
            await conn.exec(`
              DELETE FROM user_activity_logs
              WHERE id NOT IN (SELECT id FROM user_activity_logs ORDER BY id DESC LIMIT 3000)
            `).catch(() => {});
          }
        });
      } catch (_) {}
    }

    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
      pathname.startsWith('/api/') &&
      pathname !== '/api/auth/google' &&
      !pathname.startsWith('/api/system/activity-logs')
    ) {
      const rule = MAJOR_ACTIVITY_RULES.find(r => r.test(pathname));
      const actorEmail = (request.headers.get('X-User-Email') || request.headers.get('x-user-email') || '').trim();
      if (rule && actorEmail && ctx && typeof ctx.waitUntil === 'function') {
        const method = request.method;
        const actionType = method === 'DELETE' || pathname.endsWith('/delete')
          ? 'DELETE'
          : (method === 'PUT' || method === 'PATCH')
            ? 'UPDATE'
            : (pathname.includes('/forward') ? 'SEND' : 'CREATE');
        const summary = actionType === 'DELETE' ? rule.del : (actionType === 'UPDATE' ? rule.update : rule.create);
        const siteHint = extractSiteCode(searchParams.get('site') || searchParams.get('branch') || '').toUpperCase();
        ctx.waitUntil(writeUserActivityLog(env, {
          user_email: actorEmail,
          user_role: request.headers.get('X-User-Role') || request.headers.get('x-user-role') || '',
          site_code: siteHint === 'ALL' ? '' : siteHint,
          module_name: rule.module,
          action_type: actionType,
          summary,
          method,
          endpoint: pathname
        }));
      }
    }

    // 0. High-Performance Multi-tier Caching Layer (RAM Cache + Edge Cache)
    const CACHEABLE_GET_ROUTES = [
      '/api/init',
      '/api/fnb/chain',
      '/api/fnb/pl',
      '/api/fnb/pos',
      '/api/fnb/stock',
      '/api/fnb/stock/items-for-site',
      '/api/fnb/counts',
      '/fnb/stock',
      '/fnb/stock/items-for-site',
      '/fnb/counts',
      '/api/branches',
      '/api/dashboard-summary',
      '/api/stock',
      '/api/reorder',
      '/api/leadtime',
      '/api/po-sap',
      '/api/quota',
      '/api/orders',
      '/api/vouchers',
      '/api/inventory-audit',
      '/api/system/tab-visibility',
      '/api/system/config'
    ];
    const isCacheableReport = CACHEABLE_GET_ROUTES.includes(pathname) && request.method === 'GET';
    const isNoCache = searchParams.get('refresh') === 'true' || searchParams.get('nocache') === '1' || searchParams.get('no-cache') === '1';

    const canonicalKey = url.pathname + (url.search || '');
    if (isCacheableReport && !isNoCache) {
      // 0a. Ultra-fast RAM Cache (<0.5ms, 0 D1 rows read)
      const memCached = getMemoryCache(canonicalKey) || getMemoryCache(url.toString());
      if (memCached) {
        const resp = new Response(JSON.stringify(memCached), { headers: corsHeaders });
        resp.headers.set('X-D1-Cache', 'RAM-HIT');
        return resp;
      }

      // 0b. Cloudflare Edge Cache API
      try {
        const cache = caches.default;
        const cacheKey = new Request(url.toString(), request);
        const cachedResponse = await cache.match(cacheKey);
        if (cachedResponse) {
          const resp = new Response(cachedResponse.body, cachedResponse);
          resp.headers.set('X-D1-Cache', 'EDGE-HIT');
          return resp;
        }
      } catch (cacheErr) {
        console.warn('Cache match notice:', cacheErr);
      }
    }

    try {
      // ======================================================================
      // PHÂN HỆ 1: QUẢN LÝ KHO GIA VỊ, FEFO & VẬN HÀNH BẾP (WMS)
      // ======================================================================

      // 1.1 GET /api/branches (Tối ưu: RAM Cache 300s, không ghi DB trong GET)
      if (pathname === '/api/branches' && request.method === 'GET') {
        const includeInactive = searchParams.get('include_inactive') === '1';
        const curYm = new Date().toISOString().slice(0, 7);
        const memKey = includeInactive ? `api_branches_all_${curYm}` : `api_branches_${curYm}`;
        const memBranches = !isNoCache ? getMemoryCache(memKey) : null;
        if (memBranches) {
          const resp = new Response(JSON.stringify(memBranches), { headers: corsHeaders });
          resp.headers.set('X-D1-Cache', 'RAM-HIT');
          return resp;
        }

        try {
          if (!_siteMasterUpdatesEnsured) {
            await ensureSiteMasterUpdates(env);
          }
          await ensureSiteMonthlyBudgetsTable(env);
          let { rows: results } = await db.query(env, {
            d1: `
              SELECT 
                COALESCE(b.id, LOWER(s.site_code)) as id,
                s.site_code as code,
                COALESCE(b.name, s.site_name, s.name) as name,
                s.name as short_name,
                s.region,
                COALESCE(b.address, 'Hệ thống căn tin Tân Long Group') as address,
                COALESCE(b.phone, '0903.000.xxx') as phone,
                COALESCE(mb_cur.budget_limit, s.budget_limit, 10000000) as budget,
                COALESCE(s.budget_limit, 10000000) as default_budget,
                COALESCE(mb_cnt.cnt, 0) as monthly_budgets_count,
                COALESCE(b.is_active, 1) as is_active,
                s.site_type
              FROM sites s
              LEFT JOIN branches b ON LOWER(b.code) = LOWER(s.site_code)
              LEFT JOIN site_monthly_budgets mb_cur ON UPPER(mb_cur.site_code) = UPPER(s.site_code) AND mb_cur.month_key = ?
              LEFT JOIN (SELECT UPPER(site_code) AS sc, COUNT(*) AS cnt FROM site_monthly_budgets GROUP BY UPPER(site_code)) mb_cnt ON mb_cnt.sc = UPPER(s.site_code)
              WHERE s.site_name IS NOT NULL AND s.site_name != '' ${includeInactive ? '' : 'AND COALESCE(b.is_active, 1) = 1'}
              ORDER BY s.site_code
            `,
            pg: `
              SELECT 
                COALESCE(b.id, LOWER(s.site_code)) as id,
                s.site_code as code,
                COALESCE(b.name, s.site_name, s.name) as name,
                s.name as short_name,
                s.region,
                COALESCE(b.address, 'Hệ thống căn tin Tân Long Group') as address,
                COALESCE(b.phone, '0903.000.xxx') as phone,
                COALESCE(mb_cur.budget_limit, s.budget_limit, 10000000) as budget,
                COALESCE(s.budget_limit, 10000000) as default_budget,
                COALESCE(mb_cnt.cnt, 0) as monthly_budgets_count,
                CASE WHEN COALESCE(b.is_active, true) = true THEN 1 ELSE 0 END as is_active,
                s.site_type
              FROM sites s
              LEFT JOIN branches b ON LOWER(b.code) = LOWER(s.site_code)
              LEFT JOIN site_monthly_budgets mb_cur ON UPPER(mb_cur.site_code) = UPPER(s.site_code) AND mb_cur.month_key = ?
              LEFT JOIN (SELECT UPPER(site_code) AS sc, COUNT(*) AS cnt FROM site_monthly_budgets GROUP BY UPPER(site_code)) mb_cnt ON mb_cnt.sc = UPPER(s.site_code)
              WHERE s.site_name IS NOT NULL AND s.site_name != '' ${includeInactive ? '' : 'AND COALESCE(b.is_active, true) = true'}
              ORDER BY s.site_code
            `
          }, [curYm]);

          if (!results || results.length === 0) {
            await ensureBranchesSynced(env);
            results = MASTER_14_SITES_FALLBACK;
          }

          const responseData = { success: true, data: results, current_month: curYm };
          setMemoryCache(memKey, responseData, 300);
          return createCachedResponse(responseData, 300, corsHeaders, isNoCache, url, request, ctx, url.toString());
        } catch (dbErr) {
          console.warn('D1 limit or connection fallback for branches:', dbErr.message);
          return new Response(JSON.stringify({ success: true, data: MASTER_14_SITES_FALLBACK, fallback: true }), { headers: corsHeaders });
        }
      }

      // 1.1.4 GET /api/branches/monthly-budgets - Lấy danh sách ngân sách định mức theo tháng
      if (pathname === '/api/branches/monthly-budgets' && request.method === 'GET') {
        try {
          await ensureSiteMonthlyBudgetsTable(env);
          const sc = String(searchParams.get('site_code') || '').trim().toUpperCase();
          const { rows } = sc
            ? await db.query(env, `SELECT site_code, month_key, budget_limit, updated_by, updated_at FROM site_monthly_budgets WHERE UPPER(site_code) = UPPER(?) ORDER BY month_key ASC`, [sc])
            : await db.query(env, `SELECT site_code, month_key, budget_limit, updated_by, updated_at FROM site_monthly_budgets ORDER BY site_code ASC, month_key ASC`);
          return new Response(JSON.stringify({ success: true, data: rows || [] }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi tải ngân sách theo tháng' }), { status: 500, headers: corsHeaders });
        }
      }

      // 1.1.5 POST /api/branches/monthly-budgets/import - Import ngân sách định mức theo tháng từ file Excel
      if (pathname === '/api/branches/monthly-budgets/import' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, ['fnb-sites', 'sys-config'], ['create', 'edit'], 'Bạn không có quyền import ngân sách định mức theo tháng');
        if (!auth.ok) return auth.response;
        try {
          await ensureSiteMonthlyBudgetsTable(env);
          const body = await request.json().catch(() => ({}));
          const rawRows = Array.isArray(body.entries) ? body.entries : [];
          const shouldFloor100k = body.floor_100k !== false;
          const actor = String(auth.caller?.user?.email || request.headers.get('X-User-Email') || 'admin').trim().slice(0, 120);

          if (!rawRows.length) {
            return new Response(JSON.stringify({ success: false, error: 'File import không có dòng dữ liệu ngân sách hợp lệ.' }), { status: 400, headers: corsHeaders });
          }

          const normalized = [];
          const touchedSites = new Set();
          for (const r of rawRows) {
            const sc = String(r.site_code || '').trim().toUpperCase().replace(/\s+/g, '');
            const mk = normalizeMonth(String(r.month_key || '').trim());
            if (!sc || !/^\d{4}-\d{2}$/.test(mk)) continue;
            const rawVal = Number(r.budget_limit);
            if (!Number.isFinite(rawVal) || rawVal < 0) continue;
            const finalVal = shouldFloor100k ? Math.floor(rawVal / 100000) * 100000 : Math.round(rawVal);
            normalized.push({ site_code: sc, month_key: mk, budget_limit: finalVal });
            touchedSites.add(sc);
          }

          if (!normalized.length) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy dòng hợp lệ nào (cần Mã Site & cột tháng dạng YYYY-MM).' }), { status: 400, headers: corsHeaders });
          }

          const nowIso = new Date().toISOString();
          await db.withTransaction(env, async (tx) => {
            // Batch upsert theo từng lô 40 dòng để chạy cực nhanh trên Hyperdrive
            const BATCH = 40;
            for (let i = 0; i < normalized.length; i += BATCH) {
              const chunk = normalized.slice(i, i + BATCH);
              const placeholders = chunk.map(() => '(?, ?, ?, ?, ?)').join(', ');
              const params = [];
              chunk.forEach((item) => {
                params.push(item.site_code, item.month_key, item.budget_limit, actor, nowIso);
              });
              await tx.exec(`
                INSERT INTO site_monthly_budgets (site_code, month_key, budget_limit, updated_by, updated_at)
                VALUES ${placeholders}
                ON CONFLICT (site_code, month_key) DO UPDATE SET
                  budget_limit = EXCLUDED.budget_limit,
                  updated_by = EXCLUDED.updated_by,
                  updated_at = EXCLUDED.updated_at
              `, params);
            }
          });

          invalidateMemoryCache('api_branches');
          invalidateMemoryCache('/api/branches');
          invalidateMemoryCache('/api/init');
          invalidateMemoryCache('/api/quota');

          await writeAuditLog(env, request, {
            userEmail: actor,
            action: 'SITE_MONTHLY_BUDGET_IMPORT',
            entityType: 'SITE_BUDGET',
            entityId: Array.from(touchedSites).join(',').slice(0, 120),
            summary: `Import ${normalized.length} mốc ngân sách định mức theo tháng cho ${touchedSites.size} Site (${Array.from(touchedSites).join(', ')})`
          });

          return new Response(JSON.stringify({
            success: true,
            importedCount: normalized.length,
            siteCount: touchedSites.size,
            sites: Array.from(touchedSites),
            message: `Đã import ${normalized.length} mốc ngân sách định mức cho ${touchedSites.size} Site!`
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi import ngân sách theo tháng' }), { status: 500, headers: corsHeaders });
        }
      }

      // 1.1.1 POST /api/branches - Thêm Site SACN mới (đồng bộ cả sites & branches)
      if (pathname === '/api/branches' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, ['fnb-sites', 'sys-config'], 'create', 'Bạn không có quyền thêm Site mới');
        if (!auth.ok) return auth.response;
        try {
          const body = await request.json().catch(() => ({}));
          const rawCode = String(body.code || body.site_code || '').trim().toUpperCase().replace(/\s+/g, '');
          const rawName = String(body.name || body.short_name || '').trim();
          const region = String(body.region || 'Miền Nam').trim() || 'Miền Nam';
          const siteType = String(body.site_type || 'SITE').trim() || 'SITE';
          const address = String(body.address || '').trim() || 'Hệ thống căn tin Tân Long Group';
          const phone = String(body.phone || '').trim() || '0900000000';
          const budget = Math.max(0, Number(body.budget ?? 1000000) || 0);
          const isActive = body.is_active === undefined ? true : Boolean(Number(body.is_active) !== 0 && body.is_active !== false);

          if (!rawCode || !/^[A-Z0-9_-]{2,20}$/.test(rawCode)) {
            return new Response(JSON.stringify({ success: false, error: 'Mã Site không hợp lệ (2–20 ký tự chữ/số, VD: K105).' }), { status: 400, headers: corsHeaders });
          }
          if (!rawName) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập Tên Site.' }), { status: 400, headers: corsHeaders });
          }

          const shortName = rawName.toUpperCase().startsWith(rawCode + ' - ')
            ? rawName.slice(rawCode.length + 3).trim()
            : rawName;
          const fullName = rawName.toUpperCase().startsWith(rawCode + ' - ')
            ? rawName
            : `${rawCode} - ${shortName}`;
          const branchId = rawCode.toLowerCase();

          const existing = await db.queryOne(env, `SELECT site_code FROM sites WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [rawCode]).catch(() => null);
          if (existing) {
            return new Response(JSON.stringify({ success: false, error: `Mã Site "${rawCode}" đã tồn tại trong hệ thống.` }), { status: 409, headers: corsHeaders });
          }

          await db.withTransaction(env, async (tx) => {
            await tx.exec(`
              INSERT INTO sites (site_code, name, site_name, region, budget_limit, site_type)
              VALUES (?, ?, ?, ?, ?, ?)
            `, [rawCode, shortName, fullName, region, budget, siteType]);

            await tx.exec({
              d1: `
                INSERT INTO branches (id, code, name, address, phone, is_active)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET
                  code = excluded.code,
                  name = excluded.name,
                  address = excluded.address,
                  phone = excluded.phone,
                  is_active = excluded.is_active
              `,
              pg: `
                INSERT INTO branches (id, code, name, address, phone, is_active)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET
                  code = excluded.code,
                  name = excluded.name,
                  address = excluded.address,
                  phone = excluded.phone,
                  is_active = excluded.is_active
              `
            }, [branchId, rawCode, fullName, address, phone, db.isPg(env) ? isActive : (isActive ? 1 : 0)]);
          });

          invalidateMemoryCache('api_branches');
          invalidateMemoryCache('api_branches_all');
          invalidateMemoryCache('/api/branches');
          invalidateMemoryCache('/api/init');

          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'SITE_CREATE',
            entityType: 'SITE',
            entityId: rawCode,
            summary: `Thêm Site mới: ${fullName} (${region})`,
            newData: { code: rawCode, name: fullName, region, site_type: siteType, address, phone, budget, is_active: isActive ? 1 : 0 }
          });

          return new Response(JSON.stringify({
            success: true,
            data: { id: branchId, code: rawCode, name: fullName, short_name: shortName, region, site_type: siteType, address, phone, budget, is_active: isActive ? 1 : 0 },
            message: `Đã thêm Site ${fullName}`
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi thêm Site mới' }), { status: 500, headers: corsHeaders });
        }
      }

      // 1.1.2 PUT /api/branches - Cập nhật Site SACN (đồng bộ sites, branches và các bảng liên quan nếu đổi mã)
      if (pathname === '/api/branches' && request.method === 'PUT') {
        const auth = await requireCallerPermission(env, request, ['fnb-sites', 'sys-config'], 'edit', 'Bạn không có quyền chỉnh sửa Site');
        if (!auth.ok) return auth.response;
        try {
          const body = await request.json().catch(() => ({}));
          const originalCode = String(body.original_code || body.code || body.site_code || '').trim().toUpperCase().replace(/\s+/g, '');
          const newCode = String(body.code || body.site_code || originalCode).trim().toUpperCase().replace(/\s+/g, '');
          const rawName = String(body.name || body.short_name || '').trim();
          const region = String(body.region || 'Miền Nam').trim() || 'Miền Nam';
          const siteType = String(body.site_type || 'SITE').trim() || 'SITE';
          const address = String(body.address || '').trim() || 'Hệ thống căn tin Tân Long Group';
          const phone = String(body.phone || '').trim() || '0900000000';
          const budget = Math.max(0, Number(body.budget ?? 1000000) || 0);
          const isActive = body.is_active === undefined ? true : Boolean(Number(body.is_active) !== 0 && body.is_active !== false);

          if (!originalCode || !newCode || !/^[A-Z0-9_-]{2,20}$/.test(newCode)) {
            return new Response(JSON.stringify({ success: false, error: 'Mã Site không hợp lệ.' }), { status: 400, headers: corsHeaders });
          }
          if (!rawName) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập Tên Site.' }), { status: 400, headers: corsHeaders });
          }

          const shortName = rawName.toUpperCase().startsWith(newCode + ' - ')
            ? rawName.slice(newCode.length + 3).trim()
            : (rawName.toUpperCase().startsWith(originalCode + ' - ') ? rawName.slice(originalCode.length + 3).trim() : rawName);
          const fullName = `${newCode} - ${shortName}`;
          const newBranchId = newCode.toLowerCase();

          const oldSite = await db.queryOne(env, `SELECT * FROM sites WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [originalCode]).catch(() => null);
          if (!oldSite) {
            return new Response(JSON.stringify({ success: false, error: `Không tìm thấy Site "${originalCode}".` }), { status: 404, headers: corsHeaders });
          }
          if (newCode !== originalCode) {
            const clash = await db.queryOne(env, `SELECT site_code FROM sites WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [newCode]).catch(() => null);
            if (clash) {
              return new Response(JSON.stringify({ success: false, error: `Mã Site "${newCode}" đã tồn tại.` }), { status: 409, headers: corsHeaders });
            }
          }

          await db.withTransaction(env, async (tx) => {
            await tx.exec(`
              UPDATE sites
              SET site_code = ?, name = ?, site_name = ?, region = ?, budget_limit = ?, site_type = ?
              WHERE UPPER(site_code) = UPPER(?)
            `, [newCode, shortName, fullName, region, budget, siteType, originalCode]);

            const exBr = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [originalCode]).catch(() => null);
            const activeVal = db.isPg(env) ? isActive : (isActive ? 1 : 0);
            if (exBr) {
              await tx.exec(`
                UPDATE branches
                SET id = ?, code = ?, name = ?, address = ?, phone = ?, is_active = ?
                WHERE UPPER(code) = UPPER(?)
              `, [newBranchId, newCode, fullName, address, phone, activeVal, originalCode]);
            } else {
              await tx.exec(`
                INSERT INTO branches (id, code, name, address, phone, is_active)
                VALUES (?, ?, ?, ?, ?, ?)
              `, [newBranchId, newCode, fullName, address, phone, activeVal]);
            }

            // Nếu đổi mã site -> đồng bộ các bảng vận hành liên quan
            if (newCode !== originalCode) {
              const syncUpdates = [
                [`UPDATE bom_planner_weeks SET site_code = ? WHERE UPPER(site_code) = UPPER(?)`, [newCode, originalCode]],
                [`UPDATE bom_planner_plans SET site_code = ? WHERE UPPER(site_code) = UPPER(?)`, [newCode, originalCode]],
                [`UPDATE bom_planner_delivery_rules SET site_code = ? WHERE UPPER(site_code) = UPPER(?)`, [newCode, originalCode]],
                [`UPDATE bom_planner_item_groups SET site_code = ? WHERE UPPER(site_code) = UPPER(?)`, [newCode, originalCode]],
                [`UPDATE bom_planner_order_history SET site_code = ? WHERE UPPER(site_code) = UPPER(?)`, [newCode, originalCode]],
                [`UPDATE app_users SET assigned_site = ? WHERE UPPER(TRIM(COALESCE(assigned_site,''))) = UPPER(?)`, [newCode, originalCode]],
                [`UPDATE access_requests SET requested_site = ? WHERE UPPER(TRIM(COALESCE(requested_site,''))) = UPPER(?)`, [newCode, originalCode]],
                [`UPDATE site_monthly_budgets SET site_code = ? WHERE UPPER(site_code) = UPPER(?)`, [newCode, originalCode]]
              ];
              for (const [sql, params] of syncUpdates) {
                await tx.trySavepoint(() => tx.exec(sql, params));
              }
            }
          });

          invalidateMemoryCache('api_branches');
          invalidateMemoryCache('api_branches_all');
          invalidateMemoryCache('/api/branches');
          invalidateMemoryCache('/api/init');

          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'SITE_UPDATE',
            entityType: 'SITE',
            entityId: newCode,
            summary: newCode !== originalCode ? `Đổi mã & cập nhật Site ${originalCode} → ${fullName}` : `Cập nhật thông tin Site ${fullName}`,
            oldData: oldSite,
            newData: { code: newCode, name: fullName, region, site_type: siteType, address, phone, budget, is_active: isActive ? 1 : 0 }
          });

          return new Response(JSON.stringify({
            success: true,
            data: { id: newBranchId, code: newCode, name: fullName, short_name: shortName, region, site_type: siteType, address, phone, budget, is_active: isActive ? 1 : 0 },
            message: `Đã cập nhật Site ${fullName}`
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi cập nhật Site' }), { status: 500, headers: corsHeaders });
        }
      }

      // 1.1.3 DELETE /api/branches?code=... - Xóa Site SACN
      if (pathname === '/api/branches' && request.method === 'DELETE') {
        const auth = await requireCallerPermission(env, request, ['fnb-sites', 'sys-config'], 'delete', 'Bạn không có quyền xóa Site');
        if (!auth.ok) return auth.response;
        try {
          const targetCode = String(searchParams.get('code') || '').trim().toUpperCase();
          if (!targetCode) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã Site cần xóa.' }), { status: 400, headers: corsHeaders });
          }
          const oldSite = await db.queryOne(env, `SELECT * FROM sites WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [targetCode]).catch(() => null);
          if (!oldSite) {
            return new Response(JSON.stringify({ success: false, error: `Không tìm thấy Site "${targetCode}".` }), { status: 404, headers: corsHeaders });
          }

          await db.withTransaction(env, async (tx) => {
            await tx.exec(`DELETE FROM sites WHERE UPPER(site_code) = UPPER(?)`, [targetCode]);
            await tx.exec(`DELETE FROM branches WHERE UPPER(code) = UPPER(?) OR LOWER(id) = LOWER(?)`, [targetCode, targetCode]);
          });

          invalidateMemoryCache('api_branches');
          invalidateMemoryCache('api_branches_all');
          invalidateMemoryCache('/api/branches');
          invalidateMemoryCache('/api/init');

          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'SITE_DELETE',
            entityType: 'SITE',
            entityId: targetCode,
            summary: `Xóa Site ${oldSite.site_name || targetCode}`,
            oldData: oldSite
          });

          return new Response(JSON.stringify({
            success: true,
            message: `Đã xóa Site ${oldSite.site_name || targetCode}`
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi xóa Site' }), { status: 500, headers: corsHeaders });
        }
      }

      // 1.2 GET /api/dashboard-summary - Dữ liệu thực tế cho Tổng Quan Kho Vận
      if (pathname === '/api/dashboard-summary' && request.method === 'GET') {
        const branchCode = searchParams.get('branch') || searchParams.get('site') || 'ALL';
        const upperCode = isAllSites(branchCode) ? 'ALL' : extractSiteCode(branchCode);
        const dashCacheKey = `dash_summary_${upperCode}`;
        if (!isNoCache) {
          const cachedDash = getMemoryCache(dashCacheKey);
          if (cachedDash) return new Response(JSON.stringify(cachedDash), { headers: corsHeaders });
        }
        const isPostgres = db.isPg(env);
        const sysCfg = await getSystemConfig(env);
        const cfgSafety = Number(sysCfg.rop_safety_stock) || 5.0;
        const cfgRop = Number(sysCfg.rop_threshold_default) || 25.0;
        const cfgLeadHours = (Number(sysCfg.leadtime_default_days) || 2) * 24;
        const cfgFreshHours = (Number(sysCfg.leadtime_fresh_days) || 1) * 24;

        let stockRow = null;
        let ropRow = null;
        let critRow = null;
        let slowRow = null;
        let leadRow = null;
        let alertsRows = [];
        let chartData = {
          categories: ['T06', 'T07', 'T08', 'T09', 'T10', 'T11'],
          inbound: [413.2, 1557.0, 534.6, 1151.2, 2098.3, 1028.5],
          outbound: [128.6, 244.2, 1532.6, 5057.2, 4938.8, 2051.5]
        };

        if (isPostgres) {
          try {
            // Tối ưu: Gom 8 truy vấn nối tiếp thành 1 kết nối PG duy nhất + gộp 4 câu query fnb_stock_balances thành 1 câu
            await db.withClient(env, async (conn) => {
              const combinedMetrics = (await conn.queryOne(`
                SELECT
                  COUNT(DISTINCT item_code) as total_skus,
                  ROUND(COALESCE(SUM(book_qty), 0)::numeric, 1) as total_qty,
                  ROUND(COALESCE(SUM(total_value), 0)::numeric, 0) as total_value,
                  COUNT(*) FILTER (WHERE book_qty <= ?) as rop_count,
                  COUNT(*) FILTER (WHERE no_opening = true OR book_qty < 0) as critical_count,
                  COUNT(*) FILTER (WHERE receipt_qty = 0 AND sales_bom_qty = 0) as slow_count
                FROM fnb_stock_balances
                WHERE (? = 'ALL' OR site_code = ?)
              `, [cfgSafety, upperCode, upperCode])) || {};
              stockRow = {
                total_skus: combinedMetrics.total_skus || 0,
                total_qty: combinedMetrics.total_qty || 0,
                total_value: combinedMetrics.total_value || 0
              };
              ropRow = { rop_count: combinedMetrics.rop_count || 0 };
              critRow = { critical_count: combinedMetrics.critical_count || 0 };
              slowRow = { slow_count: combinedMetrics.slow_count || 0 };

              leadRow = (await conn.queryOne(`
                SELECT
                  COUNT(DISTINCT po_number) as total_orders,
                  ROUND(AVG(CASE WHEN status = 'COMPLETED' THEN ?::numeric ELSE ?::numeric END)::numeric, 1) as avg_lead_time
                FROM sap_po_items
                WHERE (? = 'ALL' OR site = ?)
              `, [cfgFreshHours, cfgLeadHours, upperCode, upperCode])) || { total_orders: 0, avg_lead_time: cfgFreshHours };

              const alertsRes = await conn.query(`
                SELECT
                  b.id,
                  b.item_code as sku,
                  COALESCE(d.material_desc, p.article_desc, b.item_code) as item_name,
                  COALESCE(d.nhom_hang, p.merch_category, 'Hàng hóa') as category,
                  COALESCE(d.entry_unit, p.order_unit, 'Phần') as unit,
                  b.site_code as batch_code,
                  COALESCE(b.last_count_date::text, CURRENT_DATE::text) as exp_date,
                  ROUND(b.book_qty::numeric, 1) as qty,
                  CASE
                    WHEN b.no_opening = true THEN 3
                    WHEN b.book_qty <= 0 THEN 0
                    ELSE 7
                  END as days_left,
                  ? as safety_stock,
                  CASE
                    WHEN b.book_qty < 0 THEN 'OUT_OF_STOCK'
                    WHEN b.book_qty <= ? THEN 'LOW_STOCK'
                    WHEN b.no_opening = true THEN 'NEAR_EXPIRY'
                    ELSE 'NORMAL'
                  END as alert_level
                FROM (
                  SELECT id, item_code, site_code, last_count_date, book_qty, no_opening
                  FROM fnb_stock_balances
                  WHERE (? = 'ALL' OR site_code = ?) AND (book_qty <= ? OR no_opening = true)
                  ORDER BY book_qty ASC, item_code ASC
                  LIMIT 10
                ) b
                LEFT JOIN LATERAL (
                  SELECT material_desc, nhom_hang, entry_unit
                  FROM dim_article_stock WHERE material = b.item_code LIMIT 1
                ) d ON true
                LEFT JOIN LATERAL (
                  SELECT article_desc, merch_category, order_unit
                  FROM sap_po_items WHERE article = b.item_code LIMIT 1
                ) p ON true
              `, [cfgSafety, cfgSafety, upperCode, upperCode, cfgSafety]);
              alertsRows = alertsRes.rows || [];

              const inbRes = await conn.query(`
                SELECT to_char(doc_date, 'MM') as m_code, 'T' || to_char(doc_date, 'MM') as m_name, ROUND(SUM(order_qty * net_price) / 1e6, 1) as val
                FROM sap_po_items
                WHERE doc_date >= '2026-06-01'
                GROUP BY 1, 2
                ORDER BY 1
              `);

              const outRes = await conn.query(`
                SELECT to_char(billing_date, 'MM') as m_code, 'T' || to_char(billing_date, 'MM') as m_name, ROUND(SUM(so_luong * don_gia_khong_thue) / 1e6, 1) as val
                FROM transactions
                WHERE billing_date >= '2026-06-01'
                GROUP BY 1, 2
                ORDER BY 1
              `);

              if (inbRes.rows && inbRes.rows.length) {
                chartData = {
                  categories: inbRes.rows.map(r => r.m_name),
                  inbound: inbRes.rows.map(r => Number(r.val)),
                  outbound: (outRes.rows || []).map(r => Number(r.val))
                };
              }
            });
          } catch (err) {
            console.error('Error fetching real postgres dashboard summary:', err);
          }
        } else {
          // Fallback D1
          stockRow = await db.queryOne(env, `
            SELECT COUNT(DISTINCT item_code) as total_skus, ROUND(COALESCE(SUM(book_qty), 0), 1) as total_qty, ROUND(COALESCE(SUM(total_value), 0), 0) as total_value
            FROM fnb_stock_balances
            WHERE (? = 'ALL' OR site_code = ?)
          `, [upperCode, upperCode]).catch(() => ({ total_skus: 49, total_qty: 49680, total_value: 1680310050 }));

          ropRow = await db.queryOne(env, `
            SELECT COUNT(*) as rop_count FROM fnb_stock_balances WHERE (? = 'ALL' OR site_code = ?) AND book_qty <= 0
          `, [upperCode, upperCode]).catch(() => ({ rop_count: 51 }));

          critRow = await db.queryOne(env, `
            SELECT COUNT(*) as critical_count FROM fnb_stock_balances WHERE (? = 'ALL' OR site_code = ?) AND (no_opening = 1 OR book_qty < 0)
          `, [upperCode, upperCode]).catch(() => ({ critical_count: 70 }));

          leadRow = { avg_lead_time: 24.5, total_orders: 1304 };
        }

        const totalSkus = Number(stockRow?.total_skus) || 0;
        const ropCount = Number(ropRow?.rop_count) || 0;
        const safetyRate = totalSkus > 0 
          ? Math.min(100, Math.max(0, Math.round(((totalSkus - ropCount) / totalSkus) * 1000) / 10))
          : 92.4;

        const dashSummaryData = {
          success: true,
          data: {
            critical_exp_count: Number(critRow?.critical_count) || 0,
            rop_reorder_count: ropCount,
            avg_lead_time: Number(leadRow?.avg_lead_time) || 24.5,
            total_skus: totalSkus,
            total_qty: Number(stockRow?.total_qty) || 0,
            total_value: Number(stockRow?.total_value) || 0,
            slow_moving_count: Number(slowRow?.slow_count) || 0,
            safety_rate: safetyRate,
            alerts: alertsRows,
            chart_inbound_outbound: chartData
          }
        };
        setMemoryCache(dashCacheKey, dashSummaryData, 30);
        return createCachedResponse(dashSummaryData, 60, corsHeaders, isNoCache, url, request, ctx, url.toString());
      }

      // 1.3 GET /api/stock - Danh mục tồn kho FEFO thực tế từ fnb_stock_balances
      if (pathname === '/api/stock' && request.method === 'GET') {
        const branchParam = searchParams.get('branch') || '';
        const branchCode = isAllSites(branchParam) ? 'ALL' : extractSiteCode(branchParam);
        const sysCfg = await getSystemConfig(env);
        const cfgSafety = Number(sysCfg.rop_safety_stock) || 5.0;
        const cfgRedDays = Number(sysCfg.fefo_red_days) || 7;
        const cfgYellowDays = Number(sysCfg.fefo_yellow_days) || 30;
        const cfgDefaultExpDays = Number(sysCfg.fefo_default_expiry_days) || 45;

        const isPg = db.isPg(env);
        let results = [];

        if (isPg) {
          if (branchCode === 'ALL') {
            const pgAllQuery = `
              SELECT 
                'all_' || b.item_code as id,
                b.item_code as sku,
                COALESCE(d.material_desc, p.article_desc, i.name, b.item_code) as item_name,
                COALESCE(d.nhom_hang, p.merch_category, i.category, 'Hàng hóa') as category,
                COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                'Toàn chuỗi' as batch_code,
                'ALL' as site_code,
                COALESCE(MAX(b.last_count_date::text), (CURRENT_DATE + INTERVAL '30 days')::text) as exp_date,
                ROUND(SUM(b.book_qty)::numeric, 1) as qty,
                ROUND(SUM(b.total_value)::numeric, 0) as total_value,
                ROUND((CASE WHEN SUM(b.book_qty) > 0 THEN SUM(b.total_value) / SUM(b.book_qty) ELSE COALESCE(MAX(p.net_price), MAX(i.standard_cost_sap), 0) END)::numeric, 0) as standard_cost_sap,
                COALESCE(MAX(i.safety_stock), 5.0) as safety_stock,
                CASE 
                  WHEN BOOL_OR(b.no_opening) THEN 3
                  WHEN SUM(b.book_qty) < 0 THEN 0
                  WHEN SUM(b.book_qty) = 0 THEN 0
                  ELSE 45
                END as days_remaining,
                'ALL' as branch_code,
                'Toàn Hệ Thống' as branch_name
              FROM fnb_stock_balances b
              LEFT JOIN (
                SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit, MAX(price) as price 
                FROM dim_article_stock 
                GROUP BY material
              ) d ON b.item_code = d.material
              LEFT JOIN (
                SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price 
                FROM sap_po_items 
                GROUP BY article
              ) p ON b.item_code = p.article
              LEFT JOIN items i ON b.item_code = i.sku
              GROUP BY b.item_code, d.material_desc, p.article_desc, i.name, d.nhom_hang, p.merch_category, i.category, d.entry_unit, p.order_unit, i.unit
              ORDER BY 
                CASE 
                  WHEN SUM(b.book_qty) < 0 THEN 1
                  WHEN BOOL_OR(b.no_opening) THEN 2
                  WHEN SUM(b.book_qty) = 0 THEN 3
                  ELSE 4
                END ASC,
                SUM(b.book_qty) DESC, 
                b.item_code ASC
            `;
            const res = await db.query(env, pgAllQuery);
            results = res.rows || [];
          } else {
            const pgSiteQuery = `
              SELECT 
                COALESCE(b.id::text, 'bal_' || b.item_code || '_' || b.site_code) as id,
                b.item_code as sku,
                COALESCE(d.material_desc, p.article_desc, i.name, b.item_code) as item_name,
                COALESCE(d.nhom_hang, p.merch_category, i.category, 'Hàng hóa') as category,
                COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                COALESCE(bat.batch_code, b.site_code) as batch_code,
                b.site_code as site_code,
                COALESCE(bat.exp_date::text, b.last_count_date::text, (CURRENT_DATE + INTERVAL '30 days')::text) as exp_date,
                ROUND(COALESCE(bat.qty, b.book_qty)::numeric, 1) as qty,
                ROUND(b.total_value::numeric, 0) as total_value,
                ROUND((CASE WHEN b.book_qty > 0 THEN b.total_value / b.book_qty ELSE COALESCE(p.net_price, i.standard_cost_sap, 0) END)::numeric, 0) as standard_cost_sap,
                COALESCE(i.safety_stock, 5.0) as safety_stock,
                CASE 
                  WHEN bat.exp_date IS NOT NULL THEN (bat.exp_date::date - CURRENT_DATE)
                  WHEN b.no_opening = true THEN 3
                  WHEN b.book_qty < 0 THEN 0
                  WHEN b.book_qty = 0 THEN 0
                  ELSE 45
                END as days_remaining,
                b.site_code as branch_code,
                COALESCE(br.name, b.site_code) as branch_name
              FROM fnb_stock_balances b
              LEFT JOIN branches br ON UPPER(b.site_code) = UPPER(br.code)
              LEFT JOIN (
                SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit, MAX(price) as price 
                FROM dim_article_stock 
                GROUP BY material
              ) d ON b.item_code = d.material
              LEFT JOIN (
                SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price 
                FROM sap_po_items 
                GROUP BY article
              ) p ON b.item_code = p.article
              LEFT JOIN items i ON b.item_code = i.sku
              LEFT JOIN inventory_batches bat ON b.item_code = bat.sku AND (br.id = bat.branch_id) AND bat.qty > 0
              WHERE UPPER(b.site_code) = ?
              ORDER BY 
                CASE 
                  WHEN b.book_qty < 0 THEN 1
                  WHEN b.no_opening = true THEN 2
                  WHEN b.book_qty = 0 THEN 3
                  ELSE 4
                END ASC,
                b.book_qty DESC, 
                b.item_code ASC
            `;
            const res = await db.query(env, pgSiteQuery, [branchCode]);
            results = res.rows || [];
          }
        } else {
          // D1 / SQLite fallback
          if (branchCode === 'ALL') {
            const d1AllQuery = `
              SELECT 
                'all_' || b.item_code as id,
                b.item_code as sku,
                COALESCE(d.material_desc, p.article_desc, i.name, b.item_code) as item_name,
                COALESCE(d.nhom_hang, p.merch_category, i.category, 'Hàng hóa') as category,
                COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                'Toàn chuỗi' as batch_code,
                'ALL' as site_code,
                COALESCE(MAX(b.last_count_date), date('now', '+30 days')) as exp_date,
                ROUND(SUM(b.book_qty), 1) as qty,
                ROUND(SUM(b.total_value), 0) as total_value,
                ROUND(CASE WHEN SUM(b.book_qty) > 0 THEN SUM(b.total_value) / SUM(b.book_qty) ELSE COALESCE(MAX(p.net_price), MAX(i.standard_cost_sap), 0) END, 0) as standard_cost_sap,
                COALESCE(MAX(i.safety_stock), 5.0) as safety_stock,
                CASE 
                  WHEN MAX(b.no_opening) = 1 THEN 3
                  WHEN SUM(b.book_qty) < 0 THEN 0
                  WHEN SUM(b.book_qty) = 0 THEN 0
                  ELSE 45
                END as days_remaining,
                'ALL' as branch_code,
                'Toàn Hệ Thống' as branch_name
              FROM fnb_stock_balances b
              LEFT JOIN (SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit FROM dim_article_stock GROUP BY material) d ON b.item_code = d.material
              LEFT JOIN (SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price FROM sap_po_items GROUP BY article) p ON b.item_code = p.article
              LEFT JOIN items i ON b.item_code = i.sku
              GROUP BY b.item_code
              ORDER BY 
                CASE 
                  WHEN SUM(b.book_qty) < 0 THEN 1
                  WHEN MAX(b.no_opening) = 1 THEN 2
                  WHEN SUM(b.book_qty) = 0 THEN 3
                  ELSE 4
                END ASC,
                SUM(b.book_qty) DESC, 
                b.item_code ASC
            `;
            const res = await db.query(env, d1AllQuery);
            results = res.rows || [];
          } else {
            const d1SiteQuery = `
              SELECT 
                b.id,
                b.item_code as sku,
                COALESCE(d.material_desc, p.article_desc, i.name, b.item_code) as item_name,
                COALESCE(d.nhom_hang, p.merch_category, i.category, 'Hàng hóa') as category,
                COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                COALESCE(bat.batch_code, b.site_code) as batch_code,
                b.site_code as site_code,
                COALESCE(bat.exp_date, b.last_count_date, date('now', '+30 days')) as exp_date,
                ROUND(COALESCE(bat.qty, b.book_qty), 1) as qty,
                ROUND(b.total_value, 0) as total_value,
                ROUND(CASE WHEN b.book_qty > 0 THEN b.total_value / b.book_qty ELSE COALESCE(p.net_price, i.standard_cost_sap, 0) END, 0) as standard_cost_sap,
                COALESCE(i.safety_stock, 5.0) as safety_stock,
                CASE 
                  WHEN bat.exp_date IS NOT NULL THEN ROUND(julianday(bat.exp_date) - julianday('now'))
                  WHEN b.no_opening = 1 THEN 3
                  WHEN b.book_qty < 0 THEN 0
                  WHEN b.book_qty = 0 THEN 0
                  ELSE 45
                END as days_remaining,
                b.site_code as branch_code,
                COALESCE(br.name, b.site_code) as branch_name
              FROM fnb_stock_balances b
              LEFT JOIN branches br ON UPPER(b.site_code) = UPPER(br.code)
              LEFT JOIN (SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit FROM dim_article_stock GROUP BY material) d ON b.item_code = d.material
              LEFT JOIN (SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price FROM sap_po_items GROUP BY article) p ON b.item_code = p.article
              LEFT JOIN items i ON b.item_code = i.sku
              LEFT JOIN inventory_batches bat ON b.item_code = bat.sku AND (br.id = bat.branch_id) AND bat.qty > 0
              WHERE UPPER(b.site_code) = ?
              ORDER BY 
                CASE 
                  WHEN b.book_qty < 0 THEN 1
                  WHEN b.no_opening = 1 THEN 2
                  WHEN b.book_qty = 0 THEN 3
                  ELSE 4
                END ASC,
                b.book_qty DESC, 
                b.item_code ASC
            `;
            const res = await db.query(env, d1SiteQuery, [branchCode]);
            results = res.rows || [];
          }
        }

        const catRules = getCategoryRules(sysCfg);
        const enriched = (results || []).map((r, idx) => {
          let dangerLevel = 'green';
          let statusText = 'An toàn';
          const qty = parseFloat(r.qty) || 0;
          const days = parseInt(r.days_remaining, 10) || 0;
          const catRule = matchCategoryRule(r.category, catRules);
          const effRedDays = catRule && Number(catRule.fefo_red_days) > 0 ? Number(catRule.fefo_red_days) : cfgRedDays;
          const effYellowDays = catRule && Number(catRule.fefo_yellow_days) > 0 ? Number(catRule.fefo_yellow_days) : cfgYellowDays;
          
          if (qty < 0) {
            dangerLevel = 'red';
            statusText = 'Tồn âm (Cần kiểm kê)';
          } else if (qty === 0) {
            dangerLevel = 'yellow';
            statusText = 'Hết hàng (ROP)';
          } else if (days <= effRedDays) {
            dangerLevel = 'red';
            statusText = `Cận Date (≤ ${effRedDays} ngày)`;
          } else if (days <= effYellowDays) {
            dangerLevel = 'yellow';
            statusText = `Cần dùng sớm (≤ ${effYellowDays} ngày)`;
          }

          return {
            ...r,
            qty: qty,
            safety_stock: r.safety_stock !== undefined && r.safety_stock !== null ? Number(r.safety_stock) : cfgSafety,
            days_left: days === 45 && cfgDefaultExpDays !== 45 ? cfgDefaultExpDays : days,
            days_remaining: days === 45 && cfgDefaultExpDays !== 45 ? cfgDefaultExpDays : days,
            batch_no: r.batch_code,
            uom: r.unit,
            fefo_priority: idx + 1,
            danger_level: dangerLevel,
            status_text: statusText
          };
        });

        return createCachedResponse({ success: true, data: enriched }, 60, corsHeaders, isNoCache, url, request, ctx, url.toString());
      }

      // 1.4 POST /api/stock/receipt
      if (pathname === '/api/stock/receipt' && request.method === 'POST') {
        const body = await request.json();
        const { branch_code, sku, batch_code, mfg_date, exp_date, qty, storage_loc, ref_code } = body;
        const branch = await db.queryOne(env, 'SELECT id FROM branches WHERE code = ?', [branch_code.toUpperCase()]);
        if (!branch) return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy chi nhánh' }), { status: 400, headers: corsHeaders });

        const batchId = 'bat_' + Date.now();
        await db.exec(env, `
          INSERT INTO inventory_batches (id, branch_id, sku, batch_code, mfg_date, exp_date, qty, storage_loc)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [batchId, branch.id, sku, batch_code, mfg_date, exp_date, parseFloat(qty), storage_loc || 'Kho gia vị']);

        const transId = 'tx_' + Date.now();
        await db.exec(env, `
          INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note, ref_code)
          VALUES (?, ?, ?, ?, 'NHAP_KHO', ?, 'Nhập kho lô mới', ?)
        `, [transId, branch.id, sku, batchId, parseFloat(qty), ref_code || '']);

        return new Response(JSON.stringify({ success: true, message: 'Nhập kho thành công', batch_id: batchId }), { headers: corsHeaders });
      }

      // 1.5 POST /api/stock/issue (Đồng bộ 2 chiều FEFO + Xuất kho sử dụng + fnb_stock_balances)
      if (pathname === '/api/stock/issue' && request.method === 'POST') {
        const body = await request.json();
        const { branch_code, sku, qty_needed, note } = body;
        const safeBranchCode = (!branch_code || String(branch_code).toUpperCase() === 'ALL') ? 'K001' : String(branch_code).toUpperCase();
        const branch = await db.queryOne(env, 'SELECT id, code FROM branches WHERE UPPER(code) = UPPER(?)', [safeBranchCode]);
        if (!branch) return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy chi nhánh' }), { status: 400, headers: corsHeaders });
        const qtyNum = parseFloat(qty_needed);
        if (!sku || isNaN(qtyNum) || qtyNum <= 0) {
          return new Response(JSON.stringify({ success: false, error: 'Số lượng xuất phải lớn hơn 0' }), { status: 400, headers: corsHeaders });
        }
        let remain = qtyNum;

        const { rows: batches } = await db.query(env, {
          d1: `
            SELECT id, qty, batch_code, exp_date
            FROM inventory_batches
            WHERE branch_id = ? AND sku = ? AND qty > 0
            ORDER BY julianday(exp_date) ASC
          `,
          pg: `
            SELECT id, qty, batch_code, exp_date
            FROM inventory_batches
            WHERE branch_id = ? AND sku = ? AND qty > 0
            ORDER BY exp_date ASC
          `
        }, [branch.id, sku]);

        const ops = [];
        for (const b of (batches || [])) {
          if (remain <= 0) break;
          const deduct = Math.min(b.qty, remain);
          ops.push({
            updateSql: 'UPDATE inventory_batches SET qty = qty - ? WHERE id = ?',
            updateParams: [deduct, b.id],
            insertSql: `INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note) VALUES (?, ?, ?, ?, 'XUAT_BEP', ?, ?)`,
            insertParams: ['tx_' + Math.random().toString(36).substr(2, 9), branch.id, sku, b.id, deduct, note || 'Xuất bếp ca nấu']
          });
          remain -= deduct;
        }

        if (remain > 0) {
          return new Response(JSON.stringify({ success: false, error: `Tồn kho lô FEFO không đủ (thiếu ${remain.toFixed(1)})` }), { status: 400, headers: corsHeaders });
        }

        const itemInfo = await db.queryOne(env, `
          SELECT COALESCE(d.material_desc, i.name, ?) as item_name,
                 COALESCE(d.entry_unit, i.unit, 'Phần') as unit,
                 COALESCE(d.price, i.unit_price, 0) as unit_price,
                 COALESCE(bal.book_qty, 0) as book_qty
          FROM (SELECT ? as code) s
          LEFT JOIN dim_article_stock d ON d.material = s.code
          LEFT JOIN fnb_stock_items i ON i.code = s.code
          LEFT JOIN fnb_stock_balances bal ON bal.item_code = s.code AND UPPER(bal.site_code) = UPPER(?)
          LIMIT 1
        `, [sku, sku, safeBranchCode]).catch(() => ({ item_name: sku, unit: 'Phần', unit_price: 0, book_qty: 0 }));

        const unitPrice = Number(itemInfo?.unit_price) || 0;
        const lineAmount = qtyNum * unitPrice;
        const stockBefore = Number(itemInfo?.book_qty) || 0;
        const validDate = new Date().toISOString().split('T')[0];
        const issueCode = `XKSD-FEFO-${validDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

        await db.withTransaction(env, async (tx) => {
          for (const op of ops) {
            await tx.exec(op.updateSql, op.updateParams);
            await tx.exec(op.insertSql, op.insertParams);
          }

          // Đồng bộ trừ tồn kho fnb_stock_balances
          await tx.exec(`
            UPDATE fnb_stock_balances
            SET book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                total_value = GREATEST(0, (COALESCE(book_qty, 0) - ?) * ?),
                updated_at = NOW()
            WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
          `, [qtyNum, qtyNum, unitPrice, sku, safeBranchCode]);

          // Đồng bộ tạo phiếu sang tab Xuất kho sử dụng (fnb_kitchen_issues)
          try {
            const insertH = await tx.queryOne(`
              INSERT INTO fnb_kitchen_issues (issue_code, site_code, issue_date, meal_shift, issuer_name, receiver_name, total_items, total_qty, total_amount, notes)
              VALUES (?, ?, ?, 'Xuất bếp FEFO', 'Thủ kho / FEFO', 'Bếp ca nấu', 1, ?, ?, ?) RETURNING id
            `, [issueCode, safeBranchCode, validDate, qtyNum, lineAmount, note || 'Xuất bếp trực tiếp từ tab Tồn kho FEFO']);
            if (insertH && insertH.id) {
              await tx.exec(`
                INSERT INTO fnb_kitchen_issue_lines (issue_id, item_code, item_name, unit, stock_before, qty, unit_price, amount, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              `, [insertH.id, sku, itemInfo?.item_name || sku, itemInfo?.unit || 'Phần', stockBefore, qtyNum, unitPrice, lineAmount, note || 'Xuất bếp FEFO']);
            }
          } catch (eKi) {}

          try {
            await tx.exec(`
              INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
              VALUES (?, 'XUAT_BEP', ?, ?, ?, ?, ?, ?, 'Thủ kho / FEFO')
            `, [issueCode, sku, safeBranchCode, -qtyNum, unitPrice, -lineAmount, note || 'Xuất bếp chuẩn FEFO']);
          } catch (eTx) {}
        });

        invalidateMemoryCache('/api/fnb');
        invalidateMemoryCache('/api/stock');
        invalidateMemoryCache('/api/wh');

        return new Response(JSON.stringify({ success: true, message: `Đã xuất kho chuẩn FEFO & đồng bộ phiếu ${issueCode} thành công` }), { headers: corsHeaders });
      }

      // 1.6 GET /api/reorder - Cảnh báo đặt hàng ROP từ fnb_stock_balances
      if (pathname === '/api/reorder' && request.method === 'GET') {
        const branchParam = searchParams.get('site') || searchParams.get('branch') || '';
        const branchCode = isAllSites(branchParam) ? 'ALL' : extractSiteCode(branchParam);
        const sysCfg = await getSystemConfig(env);
        const cfgDaily = Number(sysCfg.rop_daily_usage) || 10.0;
        const cfgLeadDays = Number(sysCfg.leadtime_default_days) || 2.0;
        const cfgLeadHours = cfgLeadDays * 24.0;
        const cfgSafety = Number(sysCfg.rop_safety_stock) || 5.0;
        const cfgRop = Number(sysCfg.rop_threshold_default) || (cfgDaily * cfgLeadDays + cfgSafety);
        const cfgTarget = Number(sysCfg.rop_target_stock_default) || (cfgRop + cfgDaily);
        const calcMode = sysCfg.rop_calc_mode === 'auto_history' ? 'auto_history' : 'fixed';
        const histDays = Math.max(1, Number(sysCfg.rop_history_days) || 14);
        const peakMult = Math.max(0.5, Number(sysCfg.rop_peak_multiplier) || 1.0);
        const catRules = getCategoryRules(sysCfg);

        const isPg = db.isPg(env);
        let results = [];

        if (isPg) {
          const pgQuery = `
            SELECT 
              b.item_code as sku,
              COALESCE(d.material_desc, p.article_desc, b.item_code) as item_name,
              COALESCE(d.entry_unit, p.order_unit, 'Phần') as unit,
              COALESCE(d.entry_unit, p.order_unit, 'Phần') as uom,
              COALESCE(d.nhom_hang, p.merch_category, 'Hàng hóa') as category,
              COALESCE(NULLIF(ROUND((SUM(COALESCE(b.sales_bom_qty, 0)) / ${histDays})::numeric, 2), 0), ${cfgDaily}) as hist_daily_usage,
              ${cfgDaily} as daily_usage,
              ${cfgLeadHours} as lead_time_hours,
              ${cfgLeadDays} as lead_time_days,
              ${cfgSafety} as safety_stock,
              COALESCE(d.price, p.net_price, 0) as standard_cost_sap,
              ROUND(SUM(b.book_qty)::numeric, 1) as current_stock,
              ${cfgRop} as rop_threshold,
              ${cfgRop} as rop,
              CASE 
                WHEN SUM(b.book_qty) < ${cfgRop}
                THEN ROUND((${cfgTarget} - SUM(b.book_qty))::numeric, 0)
                ELSE 0
              END as suggested_order_qty,
              CASE 
                WHEN SUM(b.book_qty) < ${cfgRop}
                THEN ROUND((${cfgTarget} - SUM(b.book_qty))::numeric, 0)
                ELSE 0
              END as suggested_order,
              CASE 
                WHEN SUM(b.book_qty) <= 0 THEN 'HẾT HÀNG'
                WHEN SUM(b.book_qty) < ${cfgRop} THEN 'CẦN ĐẶT'
                ELSE 'AN TOÀN'
              END as status
            FROM fnb_stock_balances b
            LEFT JOIN (
              SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit, MAX(price) as price 
              FROM dim_article_stock 
              GROUP BY material
            ) d ON b.item_code = d.material
            LEFT JOIN (
              SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price 
              FROM sap_po_items 
              GROUP BY article
            ) p ON b.item_code = p.article
            WHERE (? = 'ALL' OR UPPER(b.site_code) = ?)
            GROUP BY b.item_code, d.material_desc, p.article_desc, d.entry_unit, p.order_unit, d.nhom_hang, p.merch_category, d.price, p.net_price
            HAVING SUM(b.book_qty) <= ${cfgRop} OR '${calcMode}' = 'auto_history'
            ORDER BY SUM(b.book_qty) ASC
          `;
          const res = await db.query(env, pgQuery, [branchCode, branchCode]);
          results = res.rows || [];
        } else {
          // D1 fallback
          const d1Query = `
            SELECT 
              b.item_code as sku,
              COALESCE(d.material_desc, p.article_desc, b.item_code) as item_name,
              COALESCE(d.entry_unit, p.order_unit, 'Phần') as unit,
              COALESCE(d.entry_unit, p.order_unit, 'Phần') as uom,
              COALESCE(d.nhom_hang, p.merch_category, 'Hàng hóa') as category,
              ${cfgDaily} as daily_usage,
              ${cfgLeadHours} as lead_time_hours,
              ${cfgLeadDays} as lead_time_days,
              ${cfgSafety} as safety_stock,
              COALESCE(d.price, p.net_price, 0) as standard_cost_sap,
              ROUND(SUM(b.book_qty), 1) as current_stock,
              ${cfgRop} as rop_threshold,
              ${cfgRop} as rop,
              CASE 
                WHEN SUM(b.book_qty) < ${cfgRop}
                THEN ROUND(${cfgTarget} - SUM(b.book_qty), 0)
                ELSE 0
              END as suggested_order_qty,
              CASE 
                WHEN SUM(b.book_qty) < ${cfgRop}
                THEN ROUND(${cfgTarget} - SUM(b.book_qty), 0)
                ELSE 0
              END as suggested_order,
              CASE 
                WHEN SUM(b.book_qty) <= 0 THEN 'HẾT HÀNG'
                WHEN SUM(b.book_qty) < ${cfgRop} THEN 'CẦN ĐẶT'
                ELSE 'AN TOÀN'
              END as status
            FROM fnb_stock_balances b
            LEFT JOIN (SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit, MAX(price) as price FROM dim_article_stock GROUP BY material) d ON b.item_code = d.material
            LEFT JOIN (SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price FROM sap_po_items GROUP BY article) p ON b.item_code = p.article
            WHERE (? = 'ALL' OR UPPER(b.site_code) = ?)
            GROUP BY b.item_code
            HAVING SUM(b.book_qty) <= ${cfgRop}
            ORDER BY SUM(b.book_qty) ASC
          `;
          const res = await db.query(env, d1Query, [branchCode, branchCode]);
          results = res.rows || [];
        }

        // Apply dynamic category rules & auto_history ROP formula if configured
        results = (results || []).map(r => {
          const catRule = matchCategoryRule(r.category, catRules);
          const effLeadDays = catRule && Number(catRule.leadtime_days) > 0 ? Number(catRule.leadtime_days) : cfgLeadDays;
          const effSafety = catRule && catRule.rop_safety_stock !== undefined && Number(catRule.rop_safety_stock) >= 0
            ? Number(catRule.rop_safety_stock)
            : cfgSafety;
          const baseDaily = catRule && Number(catRule.rop_daily_usage) > 0 ? Number(catRule.rop_daily_usage) : cfgDaily;
          const effDaily = calcMode === 'auto_history'
            ? Math.round((Number(r.hist_daily_usage || baseDaily) * peakMult) * 10) / 10
            : baseDaily;
          const effRop = calcMode === 'auto_history'
            ? Math.round((effDaily * effLeadDays + effSafety) * 10) / 10
            : (catRule && Number(catRule.rop_threshold) > 0
                ? Number(catRule.rop_threshold)
                : (catRule ? Math.round((effDaily * effLeadDays + effSafety) * 10) / 10 : cfgRop));
          const curStock = Number(r.current_stock) || 0;
          const effTarget = calcMode === 'auto_history'
            ? Math.round((effRop + effDaily * effLeadDays) * 10) / 10
            : (catRule && Number(catRule.rop_target_stock) > 0
                ? Number(catRule.rop_target_stock)
                : (catRule ? Math.round((effRop + effDaily * effLeadDays) * 10) / 10 : cfgTarget));
          const effSuggested = curStock < effRop ? Math.max(0, Math.round(effTarget - curStock)) : 0;
          const effStatus = curStock <= 0 ? 'HẾT HÀNG' : (curStock < effRop ? 'CẦN ĐẶT' : 'AN TOÀN');
          return {
            ...r,
            safety_stock: effSafety,
            daily_usage: effDaily,
            lead_time_days: effLeadDays,
            lead_time_hours: effLeadDays * 24,
            rop_threshold: effRop,
            rop: effRop,
            suggested_order_qty: effSuggested,
            suggested_order: effSuggested,
            status: effStatus
          };
        }).filter(r => calcMode === 'auto_history' ? (Number(r.current_stock) <= Number(r.rop)) : true);

        return createCachedResponse({ success: true, data: results }, 60, corsHeaders, isNoCache, url, request, ctx, url.toString());
      }

      // 1.7 GET /api/leadtime
      if (pathname === '/api/leadtime' && request.method === 'GET') {
        const site = searchParams.get('site');
        const siteParam = !isAllSites(site) ? extractSiteCode(site) : '';
        const sysCfg = await getSystemConfig(env);
        const cfgLeadDays = Number(sysCfg.leadtime_default_days) || 2;
        const cfgFreshDays = Number(sysCfg.leadtime_fresh_days) || 1;
        const cfgSlaHours = Number(sysCfg.leadtime_sla_target_hours) || 24;

        const monthRaw = (searchParams.get('month') || searchParams.get('thang') || '').trim();
        let monthParam = '';
        if (monthRaw) {
          if (monthRaw.includes('-')) {
            monthParam = monthRaw; // e.g. '2026-11'
          } else if (monthRaw.includes('/')) {
            const parts = monthRaw.split('/');
            if (parts.length === 2) {
              monthParam = `${parts[1]}-${parts[0].padStart(2, '0')}`;
            }
          }
        }
        const { startDate, endDate } = resolveDateRange(searchParams, 2);

        const query = {
          d1: `
            SELECT 
              po.po_number,
              po.site as branch_code,
              COALESCE(NULLIF(po.supplier_name, ''), 'Bếp Trung Tâm Siba Food (BTT)') as supplier_name,
              COALESCE(NULLIF(po.supplier_name, ''), 'Bếp Trung Tâm Siba Food (BTT)') as vendor_name,
              SUBSTR(MIN(po.doc_date), 1, 10) as order_date,
              SUBSTR(MIN(po.doc_date), 1, 10) as order_time,
              CASE 
                WHEN MAX(CAST(po.received_qty AS NUMERIC)) > 0 THEN SUBSTR(MIN(po.doc_date), 1, 10)
                ELSE NULL
              END as actual_delivery_date,
              CASE 
                WHEN MAX(CAST(po.received_qty AS NUMERIC)) > 0 THEN SUBSTR(MIN(po.doc_date), 1, 10)
                ELSE NULL
              END as received_time,
              CASE 
                WHEN COALESCE(NULLIF(po.supplier_name, ''), '') LIKE '%RAU CỦ%' THEN ${cfgFreshDays}
                WHEN COALESCE(NULLIF(po.supplier_name, ''), '') = '' THEN ${cfgFreshDays}
                ELSE ${cfgLeadDays}
              END as committed_lead_time_days,
              CASE 
                WHEN MAX(CAST(po.received_qty AS NUMERIC)) > 0 THEN ${cfgFreshDays}
                ELSE NULL
              END as actual_lead_time_days,
              ${cfgSlaHours} as lead_time_hours,
              ${cfgSlaHours} as sla_target_hours,
              CASE 
                WHEN MAX(CAST(po.received_qty AS NUMERIC)) > 0 THEN 'ĐÚNG HẠN'
                ELSE 'ĐANG GIAO'
              END as status,
              CASE 
                WHEN MAX(CAST(po.received_qty AS NUMERIC)) > 0 THEN 'Đạt SLA'
                ELSE 'Chờ giao'
              END as sla_status,
              ROUND(SUM(CAST(po.order_qty AS NUMERIC) * CAST(po.net_price AS NUMERIC)), 0) as total_amount
            FROM sap_po_items po
            WHERE (? = '' OR UPPER(po.site) = ?)
              AND (
                (? <> '' AND SUBSTR(po.doc_date, 1, 7) = ?)
                OR (? = '' AND SUBSTR(CAST(po.doc_date AS TEXT), 1, 10) >= ? AND SUBSTR(CAST(po.doc_date AS TEXT), 1, 10) <= ?)
              )
            GROUP BY po.po_number, po.site, po.supplier_name
            ORDER BY MIN(po.doc_date) DESC, po.po_number DESC
            LIMIT 100
          `,
          pg: `
            SELECT 
              po.po_number,
              po.site as branch_code,
              COALESCE(NULLIF(po.supplier_name, ''), 'Bếp Trung Tâm Siba Food (BTT)') as supplier_name,
              COALESCE(NULLIF(po.supplier_name, ''), 'Bếp Trung Tâm Siba Food (BTT)') as vendor_name,
              TO_CHAR(MIN(po.doc_date), 'YYYY-MM-DD') as order_date,
              TO_CHAR(MIN(po.doc_date), 'YYYY-MM-DD') as order_time,
              CASE 
                WHEN MAX(po.received_qty::numeric) > 0 THEN TO_CHAR(MIN(po.doc_date) + INTERVAL '1 day', 'YYYY-MM-DD')
                ELSE NULL
              END as actual_delivery_date,
              CASE 
                WHEN MAX(po.received_qty::numeric) > 0 THEN TO_CHAR(MIN(po.doc_date) + INTERVAL '1 day', 'YYYY-MM-DD')
                ELSE NULL
              END as received_time,
              CASE 
                WHEN COALESCE(NULLIF(po.supplier_name, ''), '') LIKE '%RAU CỦ%' THEN ${cfgFreshDays}
                WHEN COALESCE(NULLIF(po.supplier_name, ''), '') = '' THEN ${cfgFreshDays}
                ELSE ${cfgLeadDays}
              END as committed_lead_time_days,
              CASE 
                WHEN MAX(po.received_qty::numeric) > 0 THEN ${cfgFreshDays}
                ELSE NULL
              END as actual_lead_time_days,
              ${cfgSlaHours} as lead_time_hours,
              ${cfgSlaHours} as sla_target_hours,
              CASE 
                WHEN MAX(po.received_qty::numeric) > 0 THEN 'ĐÚNG HẠN'
                WHEN MIN(po.doc_date) >= CURRENT_DATE - (${cfgLeadDays} || ' days')::interval THEN 'ĐANG GIAO'
                ELSE 'TRỄ HẠN'
              END as status,
              CASE 
                WHEN MAX(po.received_qty::numeric) > 0 THEN 'Đạt SLA'
                ELSE 'Chờ giao'
              END as sla_status,
              ROUND(SUM(po.order_qty::numeric * po.net_price::numeric)::numeric, 0) as total_amount
            FROM sap_po_items po
            WHERE ($1 = '' OR UPPER(po.site) = $1)
              AND (
                ($2 <> '' AND TO_CHAR(po.doc_date, 'YYYY-MM') = $2)
                OR ($2 = '' AND TO_CHAR(po.doc_date, 'YYYY-MM-DD') >= $3 AND TO_CHAR(po.doc_date, 'YYYY-MM-DD') <= $4)
              )
            GROUP BY po.po_number, po.site, po.supplier_name
            ORDER BY MIN(po.doc_date) DESC, po.po_number DESC
            LIMIT 100
          `
        };
        const queryParams = db.isPg(env) 
          ? [siteParam, monthParam, startDate, endDate] 
          : [siteParam, siteParam, monthParam, monthParam, monthParam, startDate, endDate];
        let { rows: results } = await db.query(env, query, queryParams);
        let effectiveMonth = monthParam;

        if ((!results || results.length === 0) && monthParam && searchParams.get('auto_latest') === '1') {
          const latestRow = await db.queryOne(env, {
            d1: `SELECT SUBSTR(MAX(doc_date), 1, 7) as ym FROM sap_po_items WHERE (? = '' OR UPPER(site) = ?)`,
            pg: `SELECT TO_CHAR(MAX(doc_date), 'YYYY-MM') as ym FROM sap_po_items WHERE ($1 = '' OR UPPER(site) = $1)`
          }, db.isPg(env) ? [siteParam] : [siteParam, siteParam]);

          if (latestRow && latestRow.ym && latestRow.ym !== monthParam) {
            effectiveMonth = latestRow.ym;
            const retryParams = db.isPg(env)
              ? [siteParam, effectiveMonth, startDate, endDate]
              : [siteParam, siteParam, effectiveMonth, effectiveMonth, effectiveMonth, startDate, endDate];
            const retryRes = await db.query(env, query, retryParams);
            results = retryRes.rows || [];
          }
        }

        return new Response(JSON.stringify({ success: true, data: results, month: effectiveMonth }), { headers: corsHeaders });
      }

      // 1.8 GET /api/po-sap
      if (pathname === '/api/po-sap' && request.method === 'GET') {
        const query = {
          d1: `
            SELECT 
              i.sku,
              i.name as item_name,
              i.unit,
              i.standard_cost_sap,
              i.old_cost_sap,
              ROUND(((i.standard_cost_sap - i.old_cost_sap) / NULLIF(i.old_cost_sap, 0)) * 100, 1) as price_change_pct,
              po.po_number,
              po.vendor_name
            FROM items i
            LEFT JOIN purchase_orders po ON po.status IN ('DA_DAT', 'DA_NHAN', 'DANG_GIAO')
            WHERE i.category = 'Gia vị'
            GROUP BY i.sku, i.name, i.unit, i.standard_cost_sap, i.old_cost_sap, po.po_number, po.vendor_name
            ORDER BY price_change_pct DESC
          `,
          pg: `
            SELECT 
              i.sku,
              i.name as item_name,
              i.unit,
              i.standard_cost_sap,
              i.old_cost_sap,
              ROUND((((i.standard_cost_sap - i.old_cost_sap) / NULLIF(i.old_cost_sap, 0)) * 100)::numeric, 1) as price_change_pct,
              po.po_number,
              po.vendor_name
            FROM items i
            LEFT JOIN purchase_orders po ON po.status IN ('DA_DAT', 'DA_NHAN', 'DANG_GIAO')
            WHERE i.category = 'Gia vị'
            GROUP BY i.sku, i.name, i.unit, i.standard_cost_sap, i.old_cost_sap, po.po_number, po.vendor_name
            ORDER BY price_change_pct DESC
          `
        };
        const { rows: results } = await db.query(env, query);
        return new Response(JSON.stringify({ success: true, data: results }), { headers: corsHeaders });
      }

      // 1.8.5 GET /api/wh/sap-stock - Tồn kho hệ thống SAP (wms.mb52_stock_daily, chỉ load trong 1 tháng gần nhất)
      if (pathname === '/api/wh/sap-stock' && request.method === 'GET') {
        const rawSiteParam = searchParams.get('site') || searchParams.get('branch') || 'ALL';
        const siteParam = isAllSites(rawSiteParam) ? 'ALL' : extractSiteCode(rawSiteParam);
        const requestedDateRaw = String(searchParams.get('date') || '').trim();
        const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDateRaw) ? requestedDateRaw : '';

        if (!db.isPg(env)) {
          return new Response(JSON.stringify({
            success: true,
            data: [],
            meta: { site: siteParam, active_date: null, latest_date: null, min_date_30d: null, available_dates: [], total_rows: 0 }
          }), { headers: corsHeaders });
        }

        const sapCacheKey = `wh_sap_stock_${siteParam}_${requestedDate || 'latest'}`;
        if (!isNoCache) {
          const cachedSap = getMemoryCache(sapCacheKey);
          if (cachedSap) return new Response(JSON.stringify(cachedSap), { headers: corsHeaders });
        }

        try {
          const payload = await db.withClient(env, async (conn) => {
            // 1. Tìm ngày mới nhất trong bảng wms.mb52_stock_daily (theo site hoặc toàn chuỗi)
            let maxDateRow = null;
            if (siteParam !== 'ALL') {
              maxDateRow = await conn.queryOne(
                `SELECT MAX(stock_date)::text AS max_date FROM wms.mb52_stock_daily WHERE UPPER(site) = UPPER(?)`,
                [siteParam]
              );
            }
            if (!maxDateRow?.max_date) {
              maxDateRow = await conn.queryOne(
                `SELECT MAX(stock_date)::text AS max_date FROM wms.mb52_stock_daily`
              );
            }

            const latestDate = maxDateRow?.max_date ? String(maxDateRow.max_date).slice(0, 10) : null;
            if (!latestDate) {
              return {
                success: true,
                data: [],
                meta: { site: siteParam, active_date: null, latest_date: null, min_date_30d: null, available_dates: [], total_rows: 0 }
              };
            }

            // 2. Chỉ lấy danh sách các thời điểm (ngày) trong 1 tháng gần nhất (30 ngày)
            const datesSql = siteParam !== 'ALL'
              ? `SELECT stock_date::text AS stock_date,
                        MAX(updated_at) AS last_synced_at,
                        COUNT(*)::int AS total_rows,
                        SUM(CASE WHEN qty_unrestricted > 0 THEN 1 ELSE 0 END)::int AS in_stock_rows
                 FROM wms.mb52_stock_daily
                 WHERE stock_date >= (?::date - INTERVAL '30 days')
                   AND stock_date <= ?::date
                   AND UPPER(site) = UPPER(?)
                 GROUP BY stock_date
                 ORDER BY stock_date DESC`
              : `SELECT stock_date::text AS stock_date,
                        MAX(updated_at) AS last_synced_at,
                        COUNT(*)::int AS total_rows,
                        SUM(CASE WHEN qty_unrestricted > 0 THEN 1 ELSE 0 END)::int AS in_stock_rows
                 FROM wms.mb52_stock_daily
                 WHERE stock_date >= (?::date - INTERVAL '30 days')
                   AND stock_date <= ?::date
                 GROUP BY stock_date
                 ORDER BY stock_date DESC`;
            const datesParams = siteParam !== 'ALL' ? [latestDate, latestDate, siteParam] : [latestDate, latestDate];
            const { rows: availableDates } = await conn.query(datesSql, datesParams);

            const validDateStrings = new Set((availableDates || []).map((d) => String(d.stock_date).slice(0, 10)));
            const activeDate = (requestedDate && validDateStrings.has(requestedDate))
              ? requestedDate
              : (availableDates?.[0]?.stock_date ? String(availableDates[0].stock_date).slice(0, 10) : latestDate);

            const minDate30d = availableDates?.length
              ? String(availableDates[availableDates.length - 1].stock_date).slice(0, 10)
              : latestDate;

            // 3. Lấy chi tiết tồn kho SAP đúng thời điểm activeDate (trên cùng 1 kết nối DB)
            const rowsSql = siteParam !== 'ALL'
              ? `SELECT id, site, site_name, stock_date::text AS stock_date,
                        slinh, slinh_desc, article, article_desc,
                        qty_unrestricted, base_uom, value_unrestricted,
                        material_group, merch_category_desc, description_2,
                        updated_at
                 FROM wms.mb52_stock_daily
                 WHERE stock_date = ?::date
                   AND UPPER(site) = UPPER(?)
                 ORDER BY slinh ASC, article ASC`
              : `SELECT id, site, site_name, stock_date::text AS stock_date,
                        slinh, slinh_desc, article, article_desc,
                        qty_unrestricted, base_uom, value_unrestricted,
                        material_group, merch_category_desc, description_2,
                        updated_at
                 FROM wms.mb52_stock_daily
                 WHERE stock_date = ?::date
                 ORDER BY site ASC, slinh ASC, article ASC`;
            const rowsParams = siteParam !== 'ALL' ? [activeDate, siteParam] : [activeDate];
            const { rows } = await conn.query(rowsSql, rowsParams);

            return {
              success: true,
              data: rows || [],
              meta: {
                site: siteParam,
                active_date: activeDate,
                latest_date: latestDate,
                min_date_30d: minDate30d,
                available_dates: availableDates || [],
                total_rows: (rows || []).length
              }
            };
          });
          setMemoryCache(sapCacheKey, payload, 45);
          return createCachedResponse(payload, 120, corsHeaders, isNoCache, url, request, ctx);
        } catch (err) {
          console.error('GET /api/wh/sap-stock error:', err);
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi tải dữ liệu tồn kho SAP' }), {
            headers: corsHeaders,
            status: 500
          });
        }
      }

      // 1.9 GET /api/wh/inventory - Báo cáo số lượng mặt hàng đã nhập kho & tồn kho WMS
      if (pathname === '/api/wh/inventory' && request.method === 'GET') {
        const rawSiteParam = searchParams.get('site') || searchParams.get('branch') || 'ALL';
        const siteParam = isAllSites(rawSiteParam) ? 'ALL' : extractSiteCode(rawSiteParam);
        const isPg = db.isPg(env);
        let results = [];

        if (isPg) {
          if (siteParam === 'ALL') {
            const q = `
              WITH all_batches AS (
                SELECT sku, COUNT(DISTINCT batch_code) as batch_count FROM inventory_batches GROUP BY sku
              ),
              all_rec_batches AS (
                SELECT l.item_code as sku, COUNT(DISTINCT l.batch_code) as batch_count, MAX(r.receipt_date) as last_receipt_date
                FROM fnb_stock_receipt_lines l
                JOIN fnb_stock_receipts r ON l.receipt_id = r.id
                WHERE l.batch_code IS NOT NULL AND l.batch_code != ''
                GROUP BY l.item_code
              )
              SELECT 
                b.item_code as sku,
                COALESCE(d.material_desc, p.article_desc, fsi.name, i.name, b.item_code) as name,
                COALESCE(d.nhom_hang, p.merch_category, fsi.item_group, i.category, 'Chưa phân loại') as category,
                COALESCE(d.entry_unit, p.order_unit, fsi.unit, i.unit, 'Phần') as unit,
                'ALL' as site_code,
                ROUND(SUM(b.opening_qty)::numeric, 1) as opening_qty,
                ROUND(SUM(b.receipt_qty)::numeric, 1) as receipt_qty,
                ROUND(SUM(b.sales_bom_qty)::numeric, 1) as sales_bom_qty,
                ROUND(SUM(b.waste_qty)::numeric, 1) as waste_qty,
                ROUND(SUM(b.book_qty)::numeric, 1) as book_qty,
                ROUND(SUM(b.total_value)::numeric, 0) as total_value,
                ROUND((CASE WHEN SUM(b.book_qty) > 0 THEN SUM(b.total_value) / SUM(b.book_qty) ELSE COALESCE(MAX(p.net_price), MAX(i.standard_cost_sap), 0) END)::numeric, 0) as unit_price,
                COALESCE(MAX(ab.batch_count), MAX(arb.batch_count), 0) as batch_count,
                MAX(arb.last_receipt_date)::text as last_receipt_date,
                MAX(b.last_count_date)::text as last_count_date
              FROM fnb_stock_balances b
              LEFT JOIN (
                SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit 
                FROM dim_article_stock GROUP BY material
              ) d ON b.item_code = d.material
              LEFT JOIN (
                SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price 
                FROM sap_po_items GROUP BY article
              ) p ON b.item_code = p.article
              LEFT JOIN fnb_stock_items fsi ON b.item_code = fsi.code
              LEFT JOIN items i ON b.item_code = i.sku
              LEFT JOIN all_batches ab ON b.item_code = ab.sku
              LEFT JOIN all_rec_batches arb ON b.item_code = arb.sku
              GROUP BY b.item_code, d.material_desc, p.article_desc, fsi.name, i.name, d.nhom_hang, p.merch_category, fsi.item_group, i.category, d.entry_unit, p.order_unit, fsi.unit, i.unit
              ORDER BY receipt_qty DESC, book_qty DESC;
            `;
            const res = await db.query(env, q);
            results = res.rows || [];
          } else {
            const q = `
              WITH site_batches AS (
                SELECT sku, UPPER(branch_id) as branch_code, COUNT(DISTINCT batch_code) as batch_count
                FROM inventory_batches
                WHERE UPPER(branch_id) = UPPER($1)
                GROUP BY sku, UPPER(branch_id)
              ),
              rec_batches AS (
                SELECT l.item_code as sku, UPPER(r.site_code) as site_code, COUNT(DISTINCT l.batch_code) as batch_count, MAX(r.receipt_date) as last_receipt_date
                FROM fnb_stock_receipt_lines l
                JOIN fnb_stock_receipts r ON l.receipt_id = r.id
                WHERE l.batch_code IS NOT NULL AND l.batch_code != '' AND UPPER(r.site_code) = UPPER($1)
                GROUP BY l.item_code, UPPER(r.site_code)
              )
              SELECT 
                b.item_code as sku,
                COALESCE(d.material_desc, p.article_desc, fsi.name, i.name, b.item_code) as name,
                COALESCE(d.nhom_hang, p.merch_category, fsi.item_group, i.category, 'Chưa phân loại') as category,
                COALESCE(d.entry_unit, p.order_unit, fsi.unit, i.unit, 'Phần') as unit,
                b.site_code,
                ROUND(b.opening_qty::numeric, 1) as opening_qty,
                ROUND(b.receipt_qty::numeric, 1) as receipt_qty,
                ROUND(b.sales_bom_qty::numeric, 1) as sales_bom_qty,
                ROUND(b.waste_qty::numeric, 1) as waste_qty,
                ROUND(b.book_qty::numeric, 1) as book_qty,
                ROUND(b.total_value::numeric, 0) as total_value,
                ROUND((CASE WHEN b.book_qty > 0 THEN b.total_value / b.book_qty ELSE COALESCE(p.net_price, i.standard_cost_sap, 0) END)::numeric, 0) as unit_price,
                COALESCE(sb.batch_count, rb.batch_count, 0) as batch_count,
                rb.last_receipt_date::text as last_receipt_date,
                b.last_count_date::text as last_count_date
              FROM fnb_stock_balances b
              LEFT JOIN (
                SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit 
                FROM dim_article_stock GROUP BY material
              ) d ON b.item_code = d.material
              LEFT JOIN (
                SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price 
                FROM sap_po_items GROUP BY article
              ) p ON b.item_code = p.article
              LEFT JOIN fnb_stock_items fsi ON b.item_code = fsi.code
              LEFT JOIN items i ON b.item_code = i.sku
              LEFT JOIN site_batches sb ON b.item_code = sb.sku AND UPPER(b.site_code) = sb.branch_code
              LEFT JOIN rec_batches rb ON b.item_code = rb.sku AND UPPER(b.site_code) = rb.site_code
              WHERE UPPER(b.site_code) = UPPER($1)
              ORDER BY receipt_qty DESC, book_qty DESC;
            `;
            const res = await db.query(env, q, [siteParam]);
            results = res.rows || [];
          }
        } else {
          // D1 Fallback
          const q = `
            SELECT 
              b.item_code as sku,
              b.item_code as name,
              'Chưa phân loại' as category,
              'Phần' as unit,
              b.site_code,
              ROUND(b.opening_qty, 1) as opening_qty,
              ROUND(b.receipt_qty, 1) as receipt_qty,
              ROUND(b.sales_bom_qty, 1) as sales_bom_qty,
              ROUND(b.waste_qty, 1) as waste_qty,
              ROUND(b.book_qty, 1) as book_qty,
              ROUND(b.total_value, 0) as total_value,
              0 as unit_price,
              0 as batch_count,
              null as last_receipt_date,
              b.last_count_date
            FROM fnb_stock_balances b
            ${siteParam === 'ALL' ? '' : 'WHERE UPPER(b.site_code) = ?'}
            ORDER BY b.receipt_qty DESC;
          `;
          const res = await db.query(env, q, siteParam === 'ALL' ? [] : [siteParam]);
          results = res.rows || [];
        }

        return new Response(JSON.stringify({ success: true, data: results, site: siteParam }), { headers: corsHeaders });
      }

      // 1.10 GET /api/wh/item-history - Thẻ kho: Lịch sử xuất nhập của mã hàng
      if (pathname === '/api/wh/item-history' && request.method === 'GET') {
        const sku = (searchParams.get('sku') || '').trim();
        const rawSiteParam = searchParams.get('site') || searchParams.get('branch') || 'ALL';
        const siteParam = isAllSites(rawSiteParam) ? 'ALL' : extractSiteCode(rawSiteParam);
        if (!sku) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu mã SKU' }), { headers: corsHeaders });
        }

        const isPg = db.isPg(env);
        const sysCfg = await getSystemConfig(env);
        let rows = [];

        if (isPg) {
          const unionParts = [];
          if (sysCfg.history_src_receipts !== false) {
            unionParts.push(`
              SELECT 
                r.receipt_date::date as doc_date,
                r.receipt_code as doc_no,
                'NHAP_KHO' as trans_type,
                CASE 
                  WHEN r.supplier ILIKE '%bếp trung tâm%' THEN 'Nhập từ Bếp Trung Tâm'
                  ELSE 'Nhập mua hàng NCC'
                END as trans_name,
                r.site_code,
                l.batch_code,
                l.exp_date::text as exp_date,
                l.qty::numeric as qty_in,
                0::numeric as qty_out,
                l.unit_price::numeric as unit_price,
                ROUND((l.qty * l.unit_price)::numeric, 0) as amount,
                r.supplier as partner_name,
                COALESCE(l.note, r.notes, '') as notes,
                r.created_at as sort_time
              FROM fnb_stock_receipt_lines l
              JOIN fnb_stock_receipts r ON l.receipt_id = r.id
              WHERE l.item_code = $1 AND ($2 = 'ALL' OR UPPER(r.site_code) = UPPER($2))
            `);
          }
          if (sysCfg.history_src_wastes !== false) {
            unionParts.push(`
              SELECT 
                w.waste_date::date as doc_date,
                w.waste_code as doc_no,
                'XUAT_HUY' as trans_type,
                'Xuất hủy hàng hỏng/hết hạn' as trans_name,
                w.site_code,
                null as batch_code,
                null as exp_date,
                0::numeric as qty_in,
                l.qty::numeric as qty_out,
                l.unit_price::numeric as unit_price,
                ROUND((l.qty * l.unit_price)::numeric, 0) as amount,
                w.created_by as partner_name,
                COALESCE(l.reason_detail, w.notes, '') as notes,
                w.created_at as sort_time
              FROM fnb_stock_waste_lines l
              JOIN fnb_stock_wastes w ON l.waste_id = w.id
              WHERE l.item_code = $1 AND ($2 = 'ALL' OR UPPER(w.site_code) = UPPER($2))
            `);
          }
          if (sysCfg.history_src_kitchen_issues !== false) {
            unionParts.push(`
              SELECT 
                ki.issue_date::date as doc_date,
                ki.issue_code as doc_no,
                'XUAT_BEP' as trans_type,
                'Xuất kho sử dụng bếp' as trans_name,
                ki.site_code,
                null as batch_code,
                null as exp_date,
                0::numeric as qty_in,
                l.qty::numeric as qty_out,
                l.unit_price::numeric as unit_price,
                ROUND((l.qty * l.unit_price)::numeric, 0) as amount,
                ki.issuer_name as partner_name,
                COALESCE(l.notes, ki.notes, ki.meal_shift, '') as notes,
                ki.created_at as sort_time
              FROM fnb_kitchen_issue_lines l
              JOIN fnb_kitchen_issues ki ON l.issue_id = ki.id
              WHERE l.item_code = $1 AND ($2 = 'ALL' OR UPPER(ki.site_code) = UPPER($2))
            `);
          }
          if (sysCfg.history_src_sap_mb51 !== false) {
            unionParts.push(`
              SELECT 
                m.posting_date::date as doc_date,
                m.mat_doc as doc_no,
                CASE 
                  WHEN m.mov_type IN ('101', '102', '561') THEN 'NHAP_KHO'
                  WHEN m.mov_type IN ('551', '552') THEN 'XUAT_HUY'
                  WHEN m.mov_type IN ('351', '352', '309') THEN 'DIEU_CHUYEN'
                  ELSE 'XUAT_KHO'
                END as trans_type,
                COALESCE(m.mov_text_vi, m.mov_text_sap, 'Chứng từ SAP') as trans_name,
                m.site as site_code,
                null as batch_code,
                null as exp_date,
                (CASE WHEN m.quantity > 0 THEN m.quantity ELSE 0 END)::numeric as qty_in,
                (CASE WHEN m.quantity < 0 THEN ABS(m.quantity) ELSE 0 END)::numeric as qty_out,
                ROUND((CASE WHEN m.quantity != 0 THEN ABS(m.amount_lc / m.quantity) ELSE 0 END)::numeric, 0) as unit_price,
                ROUND(ABS(m.amount_lc)::numeric, 0) as amount,
                COALESCE(m.purch_order, m.order_no, m.sales_order, '') as partner_name,
                COALESCE(m.doc_header_text, '') as notes,
                m.posting_date::timestamp as sort_time
              FROM mb51_material_docs m
              WHERE m.material = $1 AND ($2 = 'ALL' OR UPPER(m.site) = UPPER($2))
            `);
          }

          if (unionParts.length > 0) {
            const q = `
              WITH raw_history AS (
                ${unionParts.join('\nUNION ALL\n')}
              )
              SELECT * FROM raw_history
              ORDER BY doc_date DESC, sort_time DESC
              LIMIT 100;
            `;
            const res = await db.query(env, q, [sku, siteParam]);
            rows = res.rows || [];
          }
        }

        let totalIn = 0;
        let totalOut = 0;
        for (const r of rows) {
          totalIn += parseFloat(r.qty_in || 0);
          totalOut += parseFloat(r.qty_out || 0);
        }

        return new Response(JSON.stringify({
          success: true,
          data: {
            sku,
            site: siteParam,
            total_in: Math.round(totalIn * 10) / 10,
            total_out: Math.round(totalOut * 10) / 10,
            history: rows
          }
        }), { headers: corsHeaders });
      }

      // 1.10.1 QUẢN LÝ LÔ HÀNG (CRUD ĐỒNG BỘ XUẤT NHẬP KHO & AUDIT LOGS): /api/wh/batches
      if (pathname === '/api/wh/batches') {
        const isPg = db.isPg(env);
        const safeTxStep = async (tx, fn) => {
          if (!isPg) {
            try { return await fn(); } catch (_) { return null; }
          }
          const sp = 'sp_' + Math.random().toString(36).slice(2, 10);
          await tx.exec(`SAVEPOINT ${sp}`);
          try {
            const res = await fn();
            await tx.exec(`RELEASE SAVEPOINT ${sp}`);
            return res;
          } catch (err) {
            await tx.exec(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
            await tx.exec(`RELEASE SAVEPOINT ${sp}`).catch(() => {});
            return null;
          }
        };

        if (request.method === 'GET') {
          try {
            const rawSiteParam = searchParams.get('branch') || searchParams.get('site') || 'ALL';
            const siteParam = isAllSites(rawSiteParam) ? 'ALL' : extractSiteCode(rawSiteParam);
            const search = (searchParams.get('search') || '').trim().toLowerCase();

            let q = `
              SELECT
                b.id::text as id,
                b.sku,
                b.branch_id,
                UPPER(COALESCE(br.code, b.branch_id)) as branch_code,
                COALESCE(br.name, b.branch_id) as branch_name,
                b.batch_code,
                b.mfg_date::text as mfg_date,
                b.exp_date::text as exp_date,
                b.qty,
                COALESCE(b.storage_loc, 'Kệ Bếp') as storage_loc,
                b.created_at,
                COALESCE(d.material_desc, p.article_desc, i.name, b.sku) as item_name,
                COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                COALESCE(d.nhom_hang, p.merch_category, i.category, 'Hàng hóa') as category,
                COALESCE(NULLIF(d.price, 0), NULLIF(p.net_price, 0), 0) as unit_price
              FROM inventory_batches b
              LEFT JOIN branches br ON b.branch_id = br.id OR UPPER(br.code) = UPPER(b.branch_id)
              LEFT JOIN (
                SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit, MAX(price) as price
                FROM dim_article_stock GROUP BY material
              ) d ON b.sku = d.material
              LEFT JOIN (
                SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price
                FROM sap_po_items GROUP BY article
              ) p ON b.sku = p.article
              LEFT JOIN items i ON b.sku = i.sku
              WHERE 1=1
            `;
            const params = [];
            if (siteParam && siteParam !== 'ALL') {
              q += ` AND (UPPER(COALESCE(br.code, b.branch_id)) = UPPER(?) OR LOWER(b.branch_id) = LOWER(?))`;
              params.push(siteParam, siteParam);
            }
            if (search) {
              q += ` AND (LOWER(b.sku) LIKE ? OR LOWER(b.batch_code) LIKE ? OR LOWER(COALESCE(d.material_desc, p.article_desc, i.name, '')) LIKE ?)`;
              const like = `%${search}%`;
              params.push(like, like, like);
            }
            q += ` ORDER BY b.exp_date ASC NULLS LAST, b.created_at DESC LIMIT 300`;

            const { rows } = await db.query(env, q, params);
            return new Response(JSON.stringify({ success: true, data: rows || [] }), { headers: corsHeaders });
          } catch (e) {
            console.error('GET /api/wh/batches error:', e);
            return new Response(JSON.stringify({ success: false, error: e.message }), { status: 500, headers: corsHeaders });
          }
        }

        if (request.method === 'POST') {
          const auth = await requireCallerPermission(env, request, 'wh-stock', 'create', 'Bạn không có quyền Thêm lô hàng mới');
          if (!auth.ok) return auth.response;

          try {
            const body = await request.json();
            const branchCode = String(body.branch_code || body.site_code || 'K001').trim().toUpperCase();
            const sku = String(body.sku || '').trim();
            const batchCode = String(body.batch_code || '').trim();
            const mfgDate = body.mfg_date ? String(body.mfg_date).slice(0, 10) : null;
            const expDate = body.exp_date ? String(body.exp_date).slice(0, 10) : null;
            const qty = Number(body.qty) || 0;
            const storageLoc = String(body.storage_loc || 'Kệ Bếp').trim();
            const note = String(body.note || 'Thêm lô trực tiếp từ Quản lý lô hàng').trim();

            if (!sku || !batchCode || qty <= 0) {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập đầy đủ Mã hàng, Mã lô và Số lượng > 0' }), { status: 400, headers: corsHeaders });
            }

            const batchId = `bat_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
            const fallbackExp = new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0];
            const finalExp = expDate || fallbackExp;

            await db.withTransaction(env, async (tx) => {
              const brRow = await safeTxStep(tx, () => tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [branchCode]));
              const publicBranchId = brRow?.id || branchCode.toLowerCase();

              const priceRow = await safeTxStep(tx, () => tx.queryOne(`
                SELECT COALESCE(NULLIF(MAX(price), 0), 0) as price FROM dim_article_stock WHERE material = ?
              `, [sku]));
              const unitPrice = Number(priceRow?.price) || 0;
              const lineAmount = qty * unitPrice;

              await tx.exec(`
                INSERT INTO inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
              `, [batchId, sku, publicBranchId, batchCode, mfgDate, finalExp, qty, storageLoc]);

              await safeTxStep(tx, () => tx.exec(`
                INSERT INTO wms.inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
              `, [batchId, sku, branchCode.toLowerCase(), batchCode, mfgDate, finalExp, qty, storageLoc]));

              await safeTxStep(tx, () => tx.exec(`
                INSERT INTO fnb_stock_balances (item_code, site_code, region, opening_qty, receipt_qty, sales_bom_qty, waste_qty, book_qty, total_value, updated_at)
                VALUES (?, ?, 'Miền Nam', 0, ?, 0, 0, ?, ?, NOW())
                ON CONFLICT (item_code, site_code) DO UPDATE SET
                  receipt_qty = COALESCE(fnb_stock_balances.receipt_qty, 0) + EXCLUDED.receipt_qty,
                  book_qty = COALESCE(fnb_stock_balances.book_qty, 0) + EXCLUDED.receipt_qty,
                  total_value = (COALESCE(fnb_stock_balances.book_qty, 0) + EXCLUDED.receipt_qty) * CASE WHEN ? > 0 THEN ? ELSE 0 END,
                  updated_at = NOW()
              `, [sku, branchCode, qty, qty, lineAmount, unitPrice, unitPrice]));

              await safeTxStep(tx, () => tx.exec(`
                INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note)
                VALUES (?, ?, ?, ?, 'NHAP_LO', ?, ?)
              `, ['tx_' + Math.random().toString(36).slice(2, 11), publicBranchId, sku, batchId, qty, `${batchCode} - ${note}`]));

              await safeTxStep(tx, () => tx.exec(`
                INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                VALUES (?, 'NHAP_LO', ?, ?, ?, ?, ?, ?, ?)
              `, [batchCode, sku, branchCode, qty, unitPrice, lineAmount, note, auth.caller?.user?.email || 'Quản lý kho']));
            });

            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/wh');

            await writeAuditLog(env, request, {
              userEmail: auth.caller?.user?.email,
              action: 'CREATE',
              entityType: 'BATCH',
              entityId: batchId,
              docCode: batchCode,
              siteCode: branchCode,
              summary: `Thêm lô ${batchCode} cho mã ${sku} (SL: ${qty}, HSD: ${finalExp})`,
              newData: { batchId, branch_code: branchCode, sku, batch_code: batchCode, mfg_date: mfgDate, exp_date: finalExp, qty, storage_loc: storageLoc, note }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã thêm lô ${batchCode} và đồng bộ tồn kho thành công!`,
              data: { id: batchId, batch_code: batchCode }
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: 'Lỗi thêm lô: ' + e.message }), { status: 500, headers: corsHeaders });
          }
        }

        if (request.method === 'PUT') {
          const auth = await requireCallerPermission(env, request, 'wh-stock', 'edit', 'Bạn không có quyền Sửa lô hàng');
          if (!auth.ok) return auth.response;

          try {
            const body = await request.json();
            const id = body.id || searchParams.get('id');
            if (!id) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID lô hàng' }), { status: 400, headers: corsHeaders });
            }

            const existing = await db.queryOne(env, `SELECT * FROM inventory_batches WHERE id = ?`, [id]);
            if (!existing) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy lô hàng' }), { status: 404, headers: corsHeaders });
            }

            const brRow = await db.queryOne(env, `SELECT code FROM branches WHERE id = ? OR UPPER(code) = UPPER(?) LIMIT 1`, [existing.branch_id, existing.branch_id]).catch(() => null);
            const branchCode = (brRow?.code || existing.branch_id || 'K001').toUpperCase();

            const newBatchCode = String(body.batch_code || existing.batch_code).trim();
            const newMfg = body.mfg_date !== undefined ? (body.mfg_date ? String(body.mfg_date).slice(0, 10) : null) : existing.mfg_date;
            const newExp = body.exp_date !== undefined ? (body.exp_date ? String(body.exp_date).slice(0, 10) : null) : existing.exp_date;
            const newQty = body.qty !== undefined ? Math.max(0, Number(body.qty) || 0) : (Number(existing.qty) || 0);
            const newLoc = String(body.storage_loc ?? existing.storage_loc ?? 'Kệ Bếp').trim();
            const note = String(body.note || 'Điều chỉnh lô từ Quản lý lô hàng').trim();
            const oldQty = Number(existing.qty) || 0;
            const deltaQty = newQty - oldQty;

            await db.withTransaction(env, async (tx) => {
              await tx.exec(`
                UPDATE inventory_batches
                SET batch_code = ?, mfg_date = ?, exp_date = ?, qty = ?, storage_loc = ?
                WHERE id = ?
              `, [newBatchCode, newMfg, newExp, newQty, newLoc, id]);

              await safeTxStep(tx, () => tx.exec(`
                UPDATE wms.inventory_batches
                SET batch_code = ?, mfg_date = ?, exp_date = ?, qty = ?, storage_loc = ?
                WHERE id = ?
              `, [newBatchCode, newMfg, newExp, newQty, newLoc, id]));

              if (Math.abs(deltaQty) > 0.0001) {
                const priceRow = await safeTxStep(tx, () => tx.queryOne(`
                  SELECT COALESCE(NULLIF(MAX(price), 0), 0) as price FROM dim_article_stock WHERE material = ?
                `, [existing.sku]));
                const unitPrice = Number(priceRow?.price) || 0;

                await safeTxStep(tx, () => tx.exec(`
                  UPDATE fnb_stock_balances
                  SET book_qty = GREATEST(0, COALESCE(book_qty, 0) + ?),
                      total_value = CASE WHEN ? > 0 THEN GREATEST(0, COALESCE(book_qty, 0) + ?) * ? ELSE COALESCE(total_value, 0) END,
                      updated_at = NOW()
                  WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                `, [deltaQty, unitPrice, deltaQty, unitPrice, existing.sku, branchCode]));

                await safeTxStep(tx, () => tx.exec(`
                  INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note)
                  VALUES (?, ?, ?, ?, 'DIEU_CHINH_LO', ?, ?)
                `, ['tx_' + Math.random().toString(36).slice(2, 11), existing.branch_id, existing.sku, id, deltaQty, `${newBatchCode} (${oldQty} → ${newQty}) - ${note}`]));

                await safeTxStep(tx, () => tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'DIEU_CHINH_LO', ?, ?, ?, ?, ?, ?, ?)
                `, [newBatchCode, existing.sku, branchCode, deltaQty, unitPrice, deltaQty * unitPrice, `Sửa lô ${newBatchCode}: ${oldQty} → ${newQty}. ${note}`, auth.caller?.user?.email || 'Quản lý kho']));
              }
            });

            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/wh');

            await writeAuditLog(env, request, {
              userEmail: auth.caller?.user?.email,
              action: 'UPDATE',
              entityType: 'BATCH',
              entityId: id,
              docCode: newBatchCode,
              siteCode: branchCode,
              summary: `Sửa lô ${newBatchCode} (${existing.sku}): SL ${oldQty} → ${newQty}, HSD ${newExp || '—'}`,
              oldData: existing,
              newData: { batch_code: newBatchCode, mfg_date: newMfg, exp_date: newExp, qty: newQty, storage_loc: newLoc, note }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã cập nhật lô ${newBatchCode} và đồng bộ tồn kho thành công!`
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: 'Lỗi sửa lô: ' + e.message }), { status: 500, headers: corsHeaders });
          }
        }

        if (request.method === 'DELETE') {
          const auth = await requireCallerPermission(env, request, 'wh-stock', 'delete', 'Bạn không có quyền Xóa lô hàng');
          if (!auth.ok) return auth.response;

          try {
            let id = searchParams.get('id');
            if (!id) {
              try {
                const body = await request.json();
                id = body?.id;
              } catch (_) {}
            }
            if (!id) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID lô hàng cần xóa' }), { status: 400, headers: corsHeaders });
            }

            const existing = await db.queryOne(env, `SELECT * FROM inventory_batches WHERE id = ?`, [id]);
            if (!existing) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy lô hàng' }), { status: 404, headers: corsHeaders });
            }

            const brRow = await db.queryOne(env, `SELECT code FROM branches WHERE id = ? OR UPPER(code) = UPPER(?) LIMIT 1`, [existing.branch_id, existing.branch_id]).catch(() => null);
            const branchCode = (brRow?.code || existing.branch_id || 'K001').toUpperCase();
            const oldQty = Number(existing.qty) || 0;

            await db.withTransaction(env, async (tx) => {
              await tx.exec(`DELETE FROM inventory_batches WHERE id = ?`, [id]);
              await safeTxStep(tx, () => tx.exec(`DELETE FROM wms.inventory_batches WHERE id = ?`, [id]));

              if (oldQty > 0) {
                const priceRow = await safeTxStep(tx, () => tx.queryOne(`
                  SELECT COALESCE(NULLIF(MAX(price), 0), 0) as price FROM dim_article_stock WHERE material = ?
                `, [existing.sku]));
                const unitPrice = Number(priceRow?.price) || 0;

                await safeTxStep(tx, () => tx.exec(`
                  UPDATE fnb_stock_balances
                  SET book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                      total_value = CASE WHEN ? > 0 THEN GREATEST(0, COALESCE(book_qty, 0) - ?) * ? ELSE COALESCE(total_value, 0) END,
                      updated_at = NOW()
                  WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                `, [oldQty, unitPrice, oldQty, unitPrice, existing.sku, branchCode]));

                await safeTxStep(tx, () => tx.exec(`
                  INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note)
                  VALUES (?, ?, ?, ?, 'XOA_LO', ?, ?)
                `, ['tx_' + Math.random().toString(36).slice(2, 11), existing.branch_id, existing.sku, id, oldQty, `Xóa lô ${existing.batch_code}`]));

                await safeTxStep(tx, () => tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'XOA_LO', ?, ?, ?, ?, ?, ?, ?)
                `, [existing.batch_code, existing.sku, branchCode, -oldQty, unitPrice, -oldQty * unitPrice, `Xóa lô ${existing.batch_code}`, auth.caller?.user?.email || 'Quản lý kho']));
              }
            });

            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/wh');

            await writeAuditLog(env, request, {
              userEmail: auth.caller?.user?.email,
              action: 'DELETE',
              entityType: 'BATCH',
              entityId: id,
              docCode: existing.batch_code,
              siteCode: branchCode,
              summary: `Xóa lô ${existing.batch_code} (${existing.sku}, SL: ${oldQty}) và đồng bộ trừ tồn kho`,
              oldData: existing
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã xóa lô ${existing.batch_code} và đồng bộ tồn kho!`
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: 'Lỗi xóa lô: ' + e.message }), { status: 500, headers: corsHeaders });
          }
        }
      }

      // 1.11 GET /api/wh/item-batches - Chi tiết các lô hàng đã nhập của mã hàng
      if (pathname === '/api/wh/item-batches' && request.method === 'GET') {
        const sku = (searchParams.get('sku') || '').trim();
        const siteParam = (searchParams.get('site') || searchParams.get('branch') || 'ALL').trim().toUpperCase();
        if (!sku) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu mã SKU' }), { headers: corsHeaders });
        }

        const isPg = db.isPg(env);
        let rows = [];

        if (isPg) {
          const q = `
            WITH raw_batches AS (
              SELECT 
                b.id::text,
                b.sku,
                b.batch_code,
                UPPER(COALESCE(br.code, b.branch_id)) as site_code,
                b.mfg_date::text as mfg_date,
                b.exp_date::text as exp_date,
                b.qty::numeric as current_qty,
                b.qty::numeric as initial_qty,
                COALESCE(b.storage_loc, 'Kệ Bếp') as storage_loc,
                'inventory_batches' as source,
                null::text as receipt_code,
                null::text as supplier,
                b.created_at::text as created_at
              FROM inventory_batches b
              LEFT JOIN branches br ON b.branch_id = br.id OR UPPER(br.code) = UPPER(b.branch_id)
              WHERE b.sku = $1 AND ($2 = 'ALL' OR UPPER(COALESCE(br.code, b.branch_id)) = UPPER($2))

              UNION ALL

              SELECT 
                'rc_' || l.id as id,
                l.item_code as sku,
                l.batch_code,
                UPPER(r.site_code) as site_code,
                l.mfg_date::text as mfg_date,
                l.exp_date::text as exp_date,
                l.qty::numeric as current_qty,
                l.qty::numeric as initial_qty,
                'Kệ Bếp' as storage_loc,
                'fnb_stock_receipts' as source,
                r.receipt_code::text as receipt_code,
                r.supplier::text as supplier,
                r.created_at::text as created_at
              FROM fnb_stock_receipt_lines l
              JOIN fnb_stock_receipts r ON l.receipt_id = r.id
              WHERE l.item_code = $1 
                AND l.batch_code IS NOT NULL AND l.batch_code != ''
                AND ($2 = 'ALL' OR UPPER(r.site_code) = UPPER($2))
                AND NOT EXISTS (
                  SELECT 1 FROM inventory_batches ib
                  LEFT JOIN branches ibr ON ib.branch_id = ibr.id OR UPPER(ibr.code) = UPPER(ib.branch_id)
                  WHERE ib.sku = l.item_code 
                    AND UPPER(COALESCE(ibr.code, ib.branch_id)) = UPPER(r.site_code) 
                    AND ib.batch_code = l.batch_code
                )
            )
            SELECT 
              id,
              sku,
              batch_code,
              site_code,
              mfg_date,
              exp_date,
              current_qty,
              initial_qty,
              storage_loc,
              receipt_code,
              supplier,
              CASE 
                WHEN NULLIF(exp_date, '') IS NOT NULL THEN (NULLIF(exp_date, '')::date - CURRENT_DATE)
                ELSE 999
              END as days_left,
              CASE 
                WHEN NULLIF(exp_date, '') IS NULL THEN 'UNKNOWN'
                WHEN (NULLIF(exp_date, '')::date - CURRENT_DATE) < 0 THEN 'EXPIRED'
                WHEN (NULLIF(exp_date, '')::date - CURRENT_DATE) <= 30 THEN 'NEAR_EXPIRY'
                ELSE 'GOOD'
              END as status,
              created_at
            FROM raw_batches
            ORDER BY exp_date ASC NULLS LAST;
          `;
          const res = await db.query(env, q, [sku, siteParam]);
          rows = res.rows || [];
        }

        return new Response(JSON.stringify({
          success: true,
          data: {
            sku,
            site: siteParam,
            batches: rows
          }
        }), { headers: corsHeaders });
      }

      // 1.9.1 GET /api/wh/received-orders - Danh sách các đơn hàng PO, PR đã nhập kho cho tab Tồn kho
      if (pathname === '/api/wh/received-orders' && request.method === 'GET') {
        const rawSiteParam = searchParams.get('site') || searchParams.get('site_code') || searchParams.get('branch') || 'ALL';
        const siteParam = isAllSites(rawSiteParam) ? 'ALL' : extractSiteCode(rawSiteParam);
        const search = (searchParams.get('search') || '').trim().toLowerCase();

        try {
          // 1. Lấy tất cả các phiếu nhập kho fnb_stock_receipts
          let qReceipts = `
            SELECT r.*,
                   COUNT(l.id) as line_count,
                   COALESCE(SUM(l.qty), 0) as total_qty
            FROM fnb_stock_receipts r
            LEFT JOIN fnb_stock_receipt_lines l ON r.id = l.receipt_id
            WHERE 1=1
          `;
          const rParams = [];
          if (siteParam !== 'ALL') {
            qReceipts += ` AND UPPER(r.site_code) = ?`;
            rParams.push(siteParam);
          }
          qReceipts += ` GROUP BY r.id, r.receipt_code, r.site_code, r.receipt_date, r.supplier, r.invoice_no, r.total_amount, r.notes, r.attachment_url, r.created_by, r.created_at ORDER BY r.receipt_date DESC, r.id DESC LIMIT 150`;
          const { rows: receipts } = await db.query(env, qReceipts, rParams);

          // 2. Lấy các PO từ sap_po_items có trạng thái COMPLETED
          let qPo = `
            SELECT 
              po_number,
              site as site_code,
              MAX(doc_date) as receipt_date,
              supplier_code,
              COALESCE(NULLIF(supplier_name, ''), 'Bếp Trung Tâm Siba') as supplier,
              COUNT(*) as line_count,
              SUM(received_qty) as total_qty,
              SUM(received_qty * net_price) as total_amount,
              status
            FROM wms.sap_po_items
            WHERE status = 'COMPLETED'
          `;
          const poParams = [];
          if (siteParam !== 'ALL') {
            qPo += ` AND UPPER(site) = ?`;
            poParams.push(siteParam);
          }
          qPo += ` GROUP BY po_number, site, supplier_code, supplier_name, status
                   ORDER BY MAX(doc_date) DESC, po_number DESC LIMIT 150`;
          const { rows: completedPos } = await db.query(env, qPo, poParams);

          const poNumbersInReceipts = new Set();
          const items = [];

          (receipts || []).forEach(r => {
            const inv = (r.invoice_no || '').trim();
            if (inv) poNumbersInReceipts.add(inv.toUpperCase());
            const isPo = inv.startsWith('PO') || /^\d{10}$/.test(inv) || /^\d{6,}$/.test(inv);
            const isPr = inv.startsWith('PR') || inv.includes('PR');

            items.push({
              id: r.id,
              receipt_code: r.receipt_code,
              po_number: inv || 'Nhập ngoài PO/PR',
              site_code: (r.site_code || '').toUpperCase(),
              receipt_date: r.receipt_date ? (typeof r.receipt_date === 'string' ? r.receipt_date.slice(0, 10) : new Date(r.receipt_date).toISOString().slice(0, 10)) : '',
              supplier: r.supplier || 'N/A',
              item_count: Number(r.line_count) || 0,
              total_qty: Number(r.total_qty) || 0,
              total_amount: Number(r.total_amount) || 0,
              created_by: r.created_by || 'Thủ kho / Bếp trưởng',
              notes: r.notes || '',
              doc_type: isPr ? 'PR' : (isPo ? 'PO' : 'DIRECT'),
              status: 'COMPLETED',
              status_label: 'Đã nhập kho',
              has_receipt_record: true
            });
          });

          (completedPos || []).forEach(po => {
            if (!poNumbersInReceipts.has(po.po_number.toUpperCase())) {
              const isPr = po.po_number.startsWith('PR') || po.po_number.includes('PR');
              items.push({
                id: null,
                receipt_code: `PO-${po.po_number}`,
                po_number: po.po_number,
                site_code: (po.site_code || '').toUpperCase(),
                receipt_date: po.receipt_date ? (typeof po.receipt_date === 'string' ? po.receipt_date.slice(0, 10) : new Date(po.receipt_date).toISOString().slice(0, 10)) : '',
                supplier: po.supplier || 'Bếp Trung Tâm Siba',
                item_count: Number(po.line_count) || 0,
                total_qty: Number(po.total_qty) || 0,
                total_amount: Number(po.total_amount) || 0,
                created_by: 'SAP WMS Sync',
                notes: 'Đơn hàng nhập kho từ hệ thống SAP',
                doc_type: isPr ? 'PR' : 'PO',
                status: 'COMPLETED',
                status_label: 'Đã nhập kho',
                has_receipt_record: false
              });
            }
          });

          // Lọc tìm kiếm
          let filtered = items;
          if (search) {
            filtered = items.filter(it => 
              it.po_number.toLowerCase().includes(search) ||
              it.receipt_code.toLowerCase().includes(search) ||
              it.supplier.toLowerCase().includes(search) ||
              it.site_code.toLowerCase().includes(search) ||
              it.notes.toLowerCase().includes(search)
            );
          }

          return new Response(JSON.stringify({
            success: true,
            data: { orders: filtered, total: filtered.length }
          }), { headers: corsHeaders });
        } catch (err) {
          console.error('Error in /api/wh/received-orders:', err);
          return new Response(JSON.stringify({ success: false, error: err.message }), { headers: corsHeaders, status: 500 });
        }
      }

      // ======================================================================
      // PHÂN HỆ 2: VẬT TƯ, ĐỊNH MỨC SITE & CHỨNG TỪ GIAO NHẬN (PORTAL)
      // ======================================================================

      // 2.1 GET /api/init
      if (pathname === '/api/init' && request.method === 'GET') {
        let sites = [];
        try {
          if (!_siteMasterUpdatesEnsured) {
            await ensureSiteMasterUpdates(env);
          }
          const res = await db.query(env, `
            SELECT DISTINCT site_code, name, site_name, budget_limit, region, site_type, month_period
            FROM sites
            WHERE site_name IS NOT NULL AND site_name != ''
            ORDER BY site_code
          `);
          sites = res.rows || [];
        } catch (e) {
          console.warn('D1 limit or connection fallback for sites in /api/init:', e.message);
          sites = MASTER_14_SITES_FALLBACK.map(s => ({
            site_code: s.code,
            name: s.name,
            site_name: s.name,
            budget_limit: s.budget,
            region: s.region,
            site_type: 'Trường học',
            month_period: '11/2026'
          }));
        }

        const vungMien = ['Miền Bắc', 'Miền Nam', 'Miền Trung'];
        const loaiHoaDon = [
          'Phiếu nhập kho',
          'Hóa đơn GTGT',
          'Phiếu xuất kho',
          'Biên bản giao nhận',
          'Khác'
        ];

        const now = new Date();
        const thangHienTai = `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

        const initResponseData = {
          success: true,
          data: {
            sites: sites.map(s => s.site_name),
            siteObjs: sites.map(s => ({
              code: s.site_code,
              name: s.name,
              ten: s.site_name,
              vungMien: s.region || 'Miền Nam',
              budget: s.budget_limit || 0,
              loai: s.site_type
            })),
            vungMien,
            loaiHoaDon,
            thangHienTai,
            maxFileMB: 15
          }
        };
        return createCachedResponse(initResponseData, 300, corsHeaders, isNoCache, url, request, ctx);
      }

      // 2.2 GET /api/quota
      if (pathname === '/api/quota' && request.method === 'GET') {
        const site = searchParams.get('site') || '';
        const thang = searchParams.get('thang') || '';
        const siteCode = extractSiteCode(site);
        const normMonth = normalizeMonth(thang);
        const allSitesMode = isAllSites(site) || isAllSites(siteCode);

        let siteRow = null;
        let nganSach = 0;
        let region = '';

        // Reuse 1 single DB connection for all read queries in /api/quota (ưu tiên ngân sách định mức theo tháng nếu có)
        await ensureSiteMonthlyBudgetsTable(env);
        const quotaDbResult = await db.withClient(env, async (conn) => {
          if (allSitesMode) {
            const sumBudgetRow = await conn.queryOne(`
              SELECT COALESCE(SUM(COALESCE(mb.budget_limit, s.budget_limit, 0)), 0) as total_budget
              FROM sites s
              LEFT JOIN site_monthly_budgets mb
                ON UPPER(mb.site_code) = UPPER(s.site_code) AND mb.month_key = ?
            `, [normMonth]).catch(() => null);
            nganSach = Number(sumBudgetRow?.total_budget) || 0;
          } else {
            siteRow = await conn.queryOne(`
              SELECT * FROM sites WHERE site_name = ? OR site_code = ? OR name = ? LIMIT 1
            `, [site, siteCode, site]);
            const resolvedCode = String(siteRow?.site_code || siteCode || '').toUpperCase();
            const monthlyRow = resolvedCode && normMonth
              ? await conn.queryOne(
                  `SELECT budget_limit FROM site_monthly_budgets WHERE UPPER(site_code) = UPPER(?) AND month_key = ? LIMIT 1`,
                  [resolvedCode, normMonth]
                ).catch(() => null)
              : null;
            nganSach = monthlyRow !== null && monthlyRow !== undefined
              ? (Number(monthlyRow.budget_limit) || 0)
              : (siteRow ? (Number(siteRow.budget_limit) || 0) : 0);
            region = siteRow ? siteRow.region : '';
          }

          // Query accumulated orders with flexible site and month matching
          const daDatQuery = allSitesMode ? `
            SELECT 
              dh.item_code,
              SUM(dh.order_qty) as total_sl,
              SUM(dh.order_qty * COALESCE(nvl.unit_price, 0)) as total_tien
            FROM don_hang dh
            LEFT JOIN (
              SELECT item_code, MAX(unit_price) AS unit_price, MAX(type_name) AS type_name
              FROM nvl_items
              GROUP BY item_code
            ) nvl ON dh.item_code = nvl.item_code
            WHERE LOWER(COALESCE(dh.status, '')) NOT LIKE '%hủy%'
              AND LOWER(COALESCE(dh.status, '')) NOT LIKE '%huy%'
              AND LOWER(COALESCE(dh.status, '')) NOT LIKE '%xóa%'
              AND LOWER(COALESCE(dh.status, '')) NOT LIKE '%xoa%'
              AND LOWER(COALESCE(dh.status, '')) NOT IN ('cancelled', 'canceled', 'deleted')
              AND (
                dh.applied_month = ? OR dh.applied_month LIKE ? OR dh.applied_month LIKE ?
              )
            GROUP BY dh.item_code
          ` : `
            SELECT 
              dh.item_code,
              SUM(dh.order_qty) as total_sl,
              SUM(dh.order_qty * COALESCE(nvl.unit_price, 0)) as total_tien
            FROM don_hang dh
            LEFT JOIN (
              SELECT item_code, MAX(unit_price) AS unit_price, MAX(type_name) AS type_name
              FROM nvl_items
              GROUP BY item_code
            ) nvl ON dh.item_code = nvl.item_code
            WHERE (dh.site_name = ? OR dh.site_name LIKE ?)
              AND LOWER(COALESCE(dh.status, '')) NOT LIKE '%hủy%'
              AND LOWER(COALESCE(dh.status, '')) NOT LIKE '%huy%'
              AND LOWER(COALESCE(dh.status, '')) NOT LIKE '%xóa%'
              AND LOWER(COALESCE(dh.status, '')) NOT LIKE '%xoa%'
              AND LOWER(COALESCE(dh.status, '')) NOT IN ('cancelled', 'canceled', 'deleted')
              AND (
                dh.applied_month = ? OR dh.applied_month LIKE ? OR dh.applied_month LIKE ?
              )
            GROUP BY dh.item_code
          `;
          const daDatBinds = allSitesMode
            ? [thang, `%${normMonth}%`, `%${thang}%`]
            : [site, `%${siteCode}%`, thang, `%${normMonth}%`, `%${thang}%`];
          const { rows: daDatRows } = await conn.query(daDatQuery, daDatBinds);

          // Query NVL items with region preference, fallback to all if region empty
          let nvlQuery = `SELECT * FROM nvl_items`;
          let nvlBindings = [];
          if (region && region !== 'Miền Trung') {
            nvlQuery += ` WHERE region = ? OR region IS NULL OR region = '' ORDER BY name`;
            nvlBindings = [region];
          } else {
            nvlQuery += ` ORDER BY name`;
          }

          let { rows: nvlList } = await conn.query(nvlQuery, nvlBindings);
          if (!nvlList || nvlList.length === 0) {
            const fallback = await conn.query(`SELECT * FROM nvl_items ORDER BY name`);
            nvlList = fallback.rows || [];
          }

          const { rows: dmList } = allSitesMode
            ? await conn.query(`
                SELECT item_code, SUM(quota_qty) as quota_qty FROM dinh_muc
                WHERE (month_period = ? OR month_period = ?)
                GROUP BY item_code
              `, [thang, normMonth])
            : await conn.query(`
                SELECT item_code, quota_qty FROM dinh_muc 
                WHERE (site_name = ? OR site_name LIKE ?) AND (month_period = ? OR month_period = ?)
              `, [site, `%${siteCode}%`, thang, normMonth]);

          return { daDatRows, nvlList, dmList };
        });

        const { daDatRows, nvlList, dmList } = quotaDbResult;
        const daDatMap = {};
        let tienDaDat = 0;
        for (const r of (daDatRows || [])) {
          daDatMap[r.item_code] = Number(r.total_sl) || 0;
          tienDaDat += Number(r.total_tien) || 0;
        }

        const dmMap = {};
        for (const dm of (dmList || [])) {
          dmMap[dm.item_code] = Number(dm.quota_qty) || 0;
        }

        // Lọc trùng theo mã hàng (chỉ giữ 1 dòng duy nhất cho mỗi item_code, ưu tiên đúng vùng miền & có đơn giá > 0)
        const uniqueNvlMap = new Map();
        for (const item of (nvlList || [])) {
          const codeKey = String(item.item_code || '').trim().toUpperCase();
          if (!codeKey) continue;
          const prev = uniqueNvlMap.get(codeKey);
          if (!prev) {
            uniqueNvlMap.set(codeKey, item);
          } else {
            const prevScore = (region && prev.region === region ? 2 : 0) + (Number(prev.unit_price) > 0 ? 1 : 0);
            const currScore = (region && item.region === region ? 2 : 0) + (Number(item.unit_price) > 0 ? 1 : 0);
            if (currScore > prevScore) {
              uniqueNvlMap.set(codeKey, item);
            }
          }
        }

        const items = Array.from(uniqueNvlMap.values()).map(item => {
          const cleanCode = String(item.item_code || '').trim();
          return {
            maHang: cleanCode,
            tenSP: item.name,
            dvt: item.unit,
            donGia: Number(item.unit_price) || 0,
            tenLoai: item.type_name || '',
            vungMien: item.region || '',
            daDat: Number(daDatMap[cleanCode] ?? daDatMap[item.item_code]) || 0,
            dinhMucSL: dmMap[cleanCode] != null ? Number(dmMap[cleanCode]) : (dmMap[item.item_code] != null ? Number(dmMap[item.item_code]) : null)
          };
        });

        const quotaResponseData = {
          success: true,
          data: {
            site: allSitesMode ? 'Tất Cả Điểm Bán (Toàn Chuỗi)' : (siteRow ? siteRow.site_name : site),
            nganSach,
            tienDaDat,
            items
          }
        };
        return createCachedResponse(quotaResponseData, 60, corsHeaders, isNoCache, url, request, ctx);
      }

      // 2.3 POST /api/order
      if (pathname === '/api/order' && request.method === 'POST') {
        const payload = await request.json();
        const { site, thang, items, nguoiDat, ghiChu } = payload;

        if (isAllSites(site)) {
          return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi tạo đơn đặt hàng!' }), {
            status: 400,
            headers: corsHeaders
          });
        }

        if (!items || !items.length) {
          return new Response(JSON.stringify({ success: false, error: 'Chưa có mặt hàng nào được nhập số lượng.' }), {
            status: 400,
            headers: corsHeaders
          });
        }

        const maDon = generateCode('DH', site);
        const nowStr = formatDate(new Date());

        const validItems = items.filter(it => (Number(it.soLuong) || 0) > 0);
        if (validItems.length === 0) {
          return new Response(JSON.stringify({ success: false, error: 'Số lượng đặt phải lớn hơn 0.' }), {
            status: 400,
            headers: corsHeaders
          });
        }

        await db.withTransaction(env, async (tx) => {
          for (const it of validItems) {
            const qty = Number(it.soLuong) || 0;
            const luyKe = (Number(it.daDat) || 0) + qty;
            await tx.exec(`
              INSERT INTO don_hang (
                order_code, order_date, site_name, ordered_by, applied_month,
                item_code, item_name, unit, order_qty, accumulated_qty,
                over_quota_note, status
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
              maDon, nowStr, site, nguoiDat || 'Người dùng', thang,
              it.maHang, it.tenSP, it.dvt, qty, luyKe,
              it.ghiChu || ghiChu || '', 'Mới tạo'
            ]);
          }

          await tx.exec(`
            INSERT INTO quy_trinh_don (
              order_code, step, step_name, status, action_time, actor, note
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `, [maDon, 1, 'Gửi đơn hàng', 'Hoàn tất', nowStr, nguoiDat || 'Người dùng', 'Tạo đơn hàng thành công qua Portal']);
        });

        invalidateMemoryCache('/api/orders');
        invalidateMemoryCache('/api/quota');
        invalidateMemoryCache('/api/dashboard-summary');

        return new Response(JSON.stringify({ success: true, data: { maDon, soDong: validItems.length } }), { headers: corsHeaders });
      }

      // 2.3.1 PUT /api/order - Chỉnh sửa đơn hàng (RBAC)
      if ((pathname === '/api/order' || pathname === '/api/orders') && request.method === 'PUT') {
        const auth = await requireCallerPermission(env, request, ['portal-history', 'portal-order'], 'edit', 'Bạn không có quyền CHỈNH SỬA đơn hàng này');
        if (!auth.ok) return auth.response;

        const body = await request.json();
        const { orderCode, maDon, site, orderDate, ngayDat, orderedBy, nguoiDat, status, trangThai, month, thang, items, ghiChu, actor } = body;
        const code = orderCode || maDon;
        if (!code) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu mã đơn hàng cần cập nhật' }), { status: 400, headers: corsHeaders });
        }

        const existing = await db.queryOne(env, `SELECT order_code, site_name, order_date, ordered_by, applied_month, status FROM don_hang WHERE order_code = ? LIMIT 1`, [code]);
        if (!existing) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng trong hệ thống' }), { status: 404, headers: corsHeaders });
        }

        const newSite = site || existing.site_name;
        const newDate = orderDate || ngayDat || existing.order_date;
        const newOrderedBy = orderedBy || nguoiDat || existing.ordered_by;
        const newStatus = status || trangThai || existing.status || 'Mới tạo';
        const newMonth = month || thang || existing.applied_month;

        await db.withTransaction(env, async (tx) => {
          if (Array.isArray(items) && items.length > 0) {
            const validItems = items.filter(it => (Number(it.soLuong ?? it.order_qty ?? it.qty) || 0) > 0);
            if (validItems.length === 0) {
              throw new Error('Đơn hàng phải có ít nhất 1 mặt hàng có số lượng > 0');
            }

            // Xóa các dòng cũ và chèn lại các dòng đã cập nhật
            await tx.exec(`DELETE FROM don_hang WHERE order_code = ?`, [code]);

            for (const it of validItems) {
              const qty = Number(it.soLuong ?? it.order_qty ?? it.qty) || 0;
              const luyKe = Number(it.luyKe ?? it.accumulated_qty ?? 0) || qty;
              await tx.exec(`
                INSERT INTO don_hang (
                  order_code, order_date, site_name, ordered_by, applied_month,
                  item_code, item_name, unit, order_qty, accumulated_qty,
                  over_quota_note, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `, [
                code, newDate, newSite, newOrderedBy, newMonth,
                it.maHang ?? it.item_code, it.tenSP ?? it.item_name, it.dvt ?? it.unit, qty, luyKe,
                it.ghiChu ?? it.over_quota_note ?? ghiChu ?? '', newStatus
              ]);
            }
          } else {
            // Chỉ cập nhật thông tin chung nếu không truyền mảng items
            await tx.exec(`
              UPDATE don_hang SET
                site_name = ?,
                order_date = ?,
                ordered_by = ?,
                applied_month = ?,
                status = ?
              WHERE order_code = ?
            `, [newSite, newDate, newOrderedBy, newMonth, newStatus, code]);
          }

          // Ghi nhận lịch sử chỉnh sửa vào quy_trinh_don
          const nowStr = formatDate(new Date());
          const maxStepRow = await tx.queryOne(`SELECT COALESCE(MAX(step), 1) as max_step FROM quy_trinh_don WHERE order_code = ?`, [code]).catch(() => ({ max_step: 1 }));
          const nextStep = (Number(maxStepRow?.max_step) || 1) + 1;
          await tx.exec(`
            INSERT INTO quy_trinh_don (
              order_code, step, step_name, status, action_time, actor, note
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `, [code, nextStep, 'Chỉnh sửa đơn hàng', newStatus, nowStr, actor || newOrderedBy || 'Người quản lý', ghiChu || 'Cập nhật thông tin/mặt hàng đơn qua Portal']);
        });

        invalidateMemoryCache('/api/orders');
        invalidateMemoryCache('/api/order-detail');
        invalidateMemoryCache('/api/quota');
        invalidateMemoryCache('/api/dashboard-summary');

        return new Response(JSON.stringify({ success: true, message: 'Đã cập nhật đơn hàng thành công', data: { orderCode: code } }), { headers: corsHeaders });
      }

      // 2.3.2 DELETE /api/order - Xóa đơn hàng (RBAC)
      if ((pathname === '/api/order' || pathname === '/api/orders') && request.method === 'DELETE') {
        const auth = await requireCallerPermission(env, request, ['portal-history', 'portal-order'], 'delete', 'Bạn không có quyền XÓA đơn hàng này');
        if (!auth.ok) return auth.response;

        let code = searchParams.get('orderCode') || searchParams.get('maDon');
        if (!code) {
          try {
            const body = await request.json();
            code = body.orderCode || body.maDon;
          } catch(e) {}
        }
        if (!code) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu mã đơn hàng cần xóa' }), { status: 400, headers: corsHeaders });
        }

        const existing = await db.queryOne(env, `SELECT * FROM don_hang WHERE order_code = ? LIMIT 1`, [code]);
        if (!existing) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng trong hệ thống' }), { status: 404, headers: corsHeaders });
        }
        const { rows: oldRows } = await db.query(env, `SELECT * FROM don_hang WHERE order_code = ?`, [code]).catch(() => ({ rows: [] }));
        const { rows: oldSteps } = await db.query(env, `SELECT * FROM quy_trinh_don WHERE order_code = ?`, [code]).catch(() => ({ rows: [] }));

        await db.withTransaction(env, async (tx) => {
          await tx.exec(`DELETE FROM quy_trinh_don WHERE order_code = ?`, [code]);
          await tx.exec(`DELETE FROM don_hang WHERE order_code = ?`, [code]);
        });

        await writeAuditLog(env, request, {
          userEmail: auth.caller?.user?.email || auth.caller?.email || request.headers.get('X-User-Email') || '',
          action: 'DELETE',
          entityType: 'ORDER',
          entityId: code,
          docCode: code,
          siteCode: existing.site_code || existing.branch_code || extractSiteCode(existing.site_name) || null,
          summary: `Xóa đơn đặt hàng ${code} (${(oldRows || []).length} dòng vật tư)`,
          oldData: { header: existing, items: oldRows || [], steps: oldSteps || [] }
        });

        invalidateMemoryCache('/api/orders');
        invalidateMemoryCache('/api/order-detail');
        invalidateMemoryCache('/api/quota');
        invalidateMemoryCache('/api/dashboard-summary');

        return new Response(JSON.stringify({ success: true, message: 'Đã xóa đơn hàng thành công', data: { orderCode: code } }), { headers: corsHeaders });
      }

      // 2.3.3 POST /api/order-journey - Xác thực & Cập nhật tiến độ hành trình đơn hàng (RBAC Admin/Kho trưởng)
      if ((pathname === '/api/order-journey' || pathname === '/api/order-step') && request.method === 'POST') {
        const body = await request.json();
        const { orderCode, maDon, step, buoc, stepName, tenBuoc, status, trangThai, note, ghiChu, actor, nguoiXuLy, orderStatus } = body;
        const code = (orderCode || maDon || '').trim();
        const numStep = Number(step || buoc);
        const nameStep = (stepName || tenBuoc || '').trim();
        const stepStatus = (status || trangThai || 'Hoàn thành').trim();
        const actorName = (actor || nguoiXuLy || 'Admin').trim();
        const stepNote = (note || ghiChu || '').trim();

        if (!code) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu mã đơn hàng' }), { status: 400, headers: corsHeaders });
        }
        if (!numStep || numStep < 1 || numStep > 7) {
          return new Response(JSON.stringify({ success: false, error: 'Bước quy trình không hợp lệ (phải từ 1 đến 7)' }), { status: 400, headers: corsHeaders });
        }

        const existing = await db.queryOne(env, `SELECT order_code, site_name, order_date, status FROM don_hang WHERE order_code = ? LIMIT 1`, [code]);
        if (!existing) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng trong hệ thống' }), { status: 404, headers: corsHeaders });
        }

        const nowStr = new Date().toISOString();

        // 7 bước chuẩn trong quy trình đặt hàng
        const stepDefaultNames = {
          1: 'Quản lý site đặt hàng',
          2: 'Admin tiếp nhận đơn hàng',
          3: 'Chuyển bộ phận Trưởng Kho',
          4: 'Kho mail cho PMH',
          5: 'PMH tiếp nhận & đặt hàng',
          6: 'Vận chuyển về kho',
          7: 'Kho giao về các site'
        };

        const resolvedStepName = nameStep || stepDefaultNames[numStep] || `Bước ${numStep}`;

        const stepToOrderStatus = {
          1: 'Đã xuất phiếu',
          2: 'Admin đã tiếp nhận',
          3: 'Đang xử lý: Chuyển bộ phận Trưởng Kho',
          4: 'Kho đã mail PMH',
          5: 'PMH tiếp nhận & đặt hàng',
          6: 'Vận chuyển về kho',
          7: 'Đã giao về site'
        };
        const newOrderStatus = orderStatus || stepToOrderStatus[numStep] || existing.status;

        await db.withTransaction(env, async (tx) => {
          const existingStep = await tx.queryOne(`SELECT step FROM quy_trinh_don WHERE order_code = ? AND step = ? LIMIT 1`, [code, numStep]);
          if (existingStep) {
            await tx.exec(`
              UPDATE quy_trinh_don
              SET step_name = ?, status = ?, action_time = ?, actor = ?, note = ?
              WHERE order_code = ? AND step = ?
            `, [resolvedStepName, stepStatus, nowStr, actorName, stepNote, code, numStep]);
          } else {
            await tx.exec(`
              INSERT INTO quy_trinh_don (
                order_code, step, step_name, status, action_time, actor, note
              ) VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [code, numStep, resolvedStepName, stepStatus, nowStr, actorName, stepNote]);
          }

          // Cập nhật trạng thái tổng quan trong don_hang
          await tx.exec(`UPDATE don_hang SET status = ? WHERE order_code = ?`, [newOrderStatus, code]);
        });

        invalidateMemoryCache('/api/orders');
        invalidateMemoryCache('/api/order-detail');
        invalidateMemoryCache('/api/quota');
        invalidateMemoryCache('/api/dashboard-summary');

        // Lấy timeline cập nhật
        const { rows: updatedTimeline } = await db.query(env, `
          SELECT step as buoc, step_name as tenBuoc, status as trangThai, action_time as thoiGian, actor as nguoiXuLy, note as ghiChu
          FROM quy_trinh_don WHERE order_code = ? ORDER BY step ASC, action_time ASC
        `, [code]);

        return new Response(JSON.stringify({
          success: true,
          message: `Đã xác thực thành công Bước ${numStep}: ${resolvedStepName}`,
          data: {
            orderCode: code,
            currentStep: numStep,
            currentStepName: resolvedStepName,
            orderStatus: newOrderStatus,
            timeline: (updatedTimeline || []).map(t => ({
              buoc: t.buoc,
              tenBuoc: t.tenBuoc ?? t.tenbuoc,
              trangThai: t.trangThai ?? t.trangthai,
              thoiGian: t.thoiGian ?? t.thoigian,
              nguoiXuLy: t.nguoiXuLy ?? t.nguoixuly,
              ghiChu: t.ghiChu ?? t.ghichu
            }))
          }
        }), { headers: corsHeaders });
      }

      // 2.3.9 GET /api/orders/vtth-reminder - Kiểm tra nhắc nhở đặt hàng VTTH trước ngày 10 tháng hiện tại (cho tháng M+1)
      if (pathname === '/api/orders/vtth-reminder' && request.method === 'GET') {
        const caller = await getCallerPermissions(env, request);
        if (!caller || !caller.user || !caller.user.email) {
          return new Response(JSON.stringify({ success: false, error: 'Chưa xác thực người dùng' }), { status: 401, headers: corsHeaders });
        }
        if (caller.user.status === 'LOCKED' || caller.user.role_code === 'UNKNOWN') {
          return new Response(JSON.stringify({ success: false, error: 'Tài khoản không hợp lệ hoặc đã bị khóa' }), { status: 403, headers: corsHeaders });
        }

        const orderPerm = caller.permissions?.['portal-order'];
        const canOrderVtth = Boolean(orderPerm && !orderPerm.isRevoked && orderPerm.canView !== false);
        const canSwitchSite = caller.isMaster ||
          caller.user.role_code === 'ADMIN' ||
          Boolean(caller.permissions?.['all_sites']?.canView) ||
          Boolean(caller.permissions?.['switch_site']?.canView) ||
          Boolean(caller.permissions?.['chuyen_site']?.canView);

        const vn = getVietnamDateParts(new Date());
        const deadlineDay = 10;
        const inReminderWindow = vn.day <= deadlineDay;
        const isDeadlineDay = vn.day === deadlineDay;
        const isBeforeDeadline = vn.day < deadlineDay;
        const daysRemaining = Math.max(0, deadlineDay - vn.day);

        const requestedSite = String(searchParams.get('site') || '').trim();
        const assignedRaw = String(caller.user.assigned_site || '').trim();

        let isAllMode = false;
        let targetSiteCode = '';
        if (!canSwitchSite) {
          if (assignedRaw && !isAllSites(assignedRaw)) {
            targetSiteCode = extractSiteCode(assignedRaw);
          }
        } else {
          const effectiveRaw = requestedSite || assignedRaw || 'ALL';
          if (isAllSites(effectiveRaw)) {
            isAllMode = true;
            targetSiteCode = 'ALL';
          } else {
            targetSiteCode = extractSiteCode(effectiveRaw);
          }
        }

        const { rows: rawSites } = await db.query(env, `
          SELECT DISTINCT site_code, site_name, name, region
          FROM sites
          WHERE site_code IS NOT NULL AND site_code != ''
          ORDER BY site_code
        `).catch(() => ({ rows: [] }));

        const siteMap = new Map();
        const siteSource = (rawSites && rawSites.length > 0) ? rawSites : MASTER_14_SITES_FALLBACK;
        for (const s of siteSource) {
          const code = extractSiteCode(s.site_code || s.code || '');
          if (!code || code === 'ALL') continue;
          if (!siteMap.has(code)) {
            siteMap.set(code, {
              code,
              name: s.site_name || s.name || code,
              region: s.region || ''
            });
          }
        }

        const targetMonthUnpadded = `${Number(vn.targetMonthVi.split('/')[0])}/${vn.targetMonthYm.split('-')[0]}`;
        const { rows: vtthOrderRows } = await db.query(env, `
          SELECT
            dh.order_code,
            dh.order_date,
            dh.site_name,
            dh.ordered_by,
            dh.applied_month,
            dh.status,
            dh.item_code,
            dh.item_name,
            dh.order_qty,
            nvl.type_name as nvl_type_name
          FROM don_hang dh
          LEFT JOIN (
            SELECT item_code, MAX(unit_price) AS unit_price, MAX(type_name) AS type_name
            FROM nvl_items
            GROUP BY item_code
          ) nvl ON dh.item_code = nvl.item_code
          WHERE COALESCE(dh.status, '') NOT IN ('Đã xóa', 'Đã hủy')
            AND COALESCE(dh.order_qty, 0) > 0
            AND (
              dh.applied_month LIKE ?
              OR dh.applied_month LIKE ?
              OR dh.applied_month = ?
            )
            AND (
              LOWER(COALESCE(nvl.type_name, '')) LIKE '%tiêu hao%'
              OR LOWER(COALESCE(nvl.type_name, '')) LIKE '%vtth%'
              OR UPPER(COALESCE(dh.item_code, '')) LIKE '32%'
            )
          ORDER BY dh.order_date DESC, dh.id DESC
        `, [`${vn.targetMonthYm}%`, `%${vn.targetMonthVi}%`, targetMonthUnpadded]).catch(() => ({ rows: [] }));

        const ordersBySite = new Map();
        for (const row of (vtthOrderRows || [])) {
          const code = extractSiteCode(row.site_name);
          if (!code) continue;
          if (!ordersBySite.has(code)) {
            ordersBySite.set(code, { orderMap: new Map(), totalQty: 0, itemLines: 0 });
          }
          const siteStats = ordersBySite.get(code);
          const qty = Number(row.order_qty) || 0;
          siteStats.totalQty += qty;
          siteStats.itemLines += 1;

          const oCode = String(row.order_code || '');
          if (!siteStats.orderMap.has(oCode)) {
            siteStats.orderMap.set(oCode, {
              orderCode: oCode,
              orderDate: row.order_date || '',
              status: row.status || 'Mới tạo',
              orderedBy: row.ordered_by || '',
              appliedMonth: row.applied_month || '',
              itemCount: 0,
              totalQty: 0
            });
          }
          const oEntry = siteStats.orderMap.get(oCode);
          oEntry.itemCount += 1;
          oEntry.totalQty += qty;
        }

        const missingSites = [];
        const orderedSites = [];
        for (const [code, info] of siteMap.entries()) {
          const st = ordersBySite.get(code);
          if (st && st.orderMap.size > 0) {
            orderedSites.push({
              code: info.code,
              name: info.name,
              region: info.region,
              orderCount: st.orderMap.size,
              totalQty: st.totalQty,
              orders: Array.from(st.orderMap.values())
            });
          } else {
            missingSites.push({
              code: info.code,
              name: info.name,
              region: info.region
            });
          }
        }

        let siteName = '';
        let hasOrderedVtth = false;
        let existingOrders = [];
        if (isAllMode) {
          siteName = 'Tất Cả Điểm Bán (Toàn Chuỗi)';
          hasOrderedVtth = missingSites.length === 0;
        } else if (targetSiteCode) {
          const info = siteMap.get(targetSiteCode);
          siteName = info ? info.name : targetSiteCode;
          const st = ordersBySite.get(targetSiteCode);
          if (st && st.orderMap.size > 0) {
            hasOrderedVtth = true;
            existingOrders = Array.from(st.orderMap.values());
          }
        }

        const shouldShowPopup = canOrderVtth &&
          inReminderWindow &&
          (isAllMode ? missingSites.length > 0 : (Boolean(targetSiteCode) && !hasOrderedVtth));

        return new Response(JSON.stringify({
          success: true,
          data: {
            inReminderWindow,
            isBeforeDeadline,
            isDeadlineDay,
            dayOfMonth: vn.day,
            deadlineDay,
            daysRemaining,
            currentDateVi: vn.currentDateVi,
            currentMonthYm: vn.currentMonthYm,
            currentMonthVi: vn.currentMonthVi,
            targetMonthYm: vn.targetMonthYm,
            targetMonthVi: vn.targetMonthVi,
            canOrderVtth,
            canSwitchSite,
            isAllMode,
            siteCode: targetSiteCode,
            siteName,
            hasOrderedVtth,
            shouldShowPopup,
            existingOrders,
            missingSites: isAllMode ? missingSites : (hasOrderedVtth || !targetSiteCode ? [] : [{ code: targetSiteCode, name: siteName }]),
            orderedSites: isAllMode ? orderedSites : (hasOrderedVtth && targetSiteCode ? [{ code: targetSiteCode, name: siteName, orderCount: existingOrders.length, orders: existingOrders }] : []),
            totalSitesCount: siteMap.size
          }
        }), { headers: corsHeaders });
      }

      // 2.4 GET /api/orders
      if (pathname === '/api/orders' && request.method === 'GET') {
        const site = searchParams.get('site') || '';
        const thang = searchParams.get('thang') || '';
        const allSitesMode = isAllSites(site);
        const siteCode = allSitesMode ? '' : extractSiteCode(site);
        const normMonth = normalizeMonth(thang);

        let query = `
          SELECT 
            dh.order_code as maDon,
            dh.order_date as ngayDat,
            dh.site_name as site,
            dh.ordered_by as nguoiDat,
            dh.applied_month as thang,
            dh.status as trangThai,
            COUNT(dh.id) as soDong,
            SUM(dh.order_qty) as tongSL,
            SUM(dh.order_qty * COALESCE(nvl.unit_price, 0)) as tongTien,
            (SELECT MAX(qtd.step) FROM quy_trinh_don qtd WHERE qtd.order_code = dh.order_code) as currentStep,
            (SELECT qtd.step_name FROM quy_trinh_don qtd WHERE qtd.order_code = dh.order_code ORDER BY qtd.step DESC, qtd.action_time DESC LIMIT 1) as currentStepName
          FROM don_hang dh
          LEFT JOIN (
            SELECT item_code, MAX(unit_price) AS unit_price, MAX(type_name) AS type_name
            FROM nvl_items
            GROUP BY item_code
          ) nvl ON dh.item_code = nvl.item_code
        `;

        const conditions = [];
        const bindings = [];

        if (!allSitesMode && siteCode) {
          conditions.push('(dh.site_name = ? OR dh.site_name LIKE ?)');
          bindings.push(site, `%${siteCode}%`);
        }
        if (thang && thang.trim()) {
          conditions.push('(dh.applied_month LIKE ? OR dh.applied_month LIKE ? OR dh.applied_month = ?)');
          bindings.push(`%${normMonth}%`, `%${thang}%`, thang);
        }

        if (conditions.length) {
          query += ' WHERE ' + conditions.join(' AND ');
        }
        query += ` GROUP BY dh.order_code, dh.order_date, dh.site_name, dh.ordered_by, dh.applied_month, dh.status ORDER BY dh.order_date DESC`;

        const { rows: rawResults } = await db.query(env, query, bindings);
        const results = (rawResults || []).map(r => ({
          maDon: r.maDon ?? r.madon,
          ngayDat: r.ngayDat ?? r.ngaydat,
          site: r.site,
          nguoiDat: r.nguoiDat ?? r.nguoidat,
          thang: r.thang,
          trangThai: r.trangThai ?? r.trangthai,
          soDong: Number(r.soDong ?? r.sodong ?? 0),
          tongSL: Number(r.tongSL ?? r.tongsl ?? 0),
          tongTien: Number(r.tongTien ?? r.tongtien ?? 0),
          currentStep: Number(r.currentStep ?? r.currentstep ?? 1),
          currentStepName: r.currentStepName ?? r.currentstepname ?? ''
        }));
        return createCachedResponse({ success: true, data: results }, 60, corsHeaders, isNoCache, url, request, ctx);
      }

      // 2.5 GET /api/order-detail (luôn trả dữ liệu mới nhất, không cache Edge/Browser để tránh lệch sau khi sửa đơn)
      if (pathname === '/api/order-detail' && request.method === 'GET') {
        const orderCode = searchParams.get('orderCode') || '';
        const { rawItems, rawTimeline, summary } = await db.withClient(env, async (conn) => {
          const r1 = await conn.query(`
            SELECT 
              dh.item_code as maHang,
              dh.item_name as tenSP,
              dh.unit as dvt,
              dh.order_qty as soLuong,
              dh.accumulated_qty as luyKe,
              dh.over_quota_note as ghiChu,
              COALESCE(nvl.unit_price, 0) as donGia,
              (dh.order_qty * COALESCE(nvl.unit_price, 0)) as thanhTien
            FROM don_hang dh
            LEFT JOIN (
              SELECT item_code, MAX(unit_price) AS unit_price, MAX(type_name) AS type_name
              FROM nvl_items
              GROUP BY item_code
            ) nvl ON dh.item_code = nvl.item_code
            WHERE dh.order_code = ?
            ORDER BY dh.id
          `, [orderCode]);
          const r2 = await conn.query(`
            SELECT step as buoc, step_name as tenBuoc, status as trangThai, action_time as thoiGian, actor as nguoiXuLy, note as ghiChu
            FROM quy_trinh_don WHERE order_code = ? ORDER BY step ASC, action_time ASC
          `, [orderCode]);
          const r3 = await conn.queryOne(`
            SELECT order_code, order_date, site_name, ordered_by, applied_month, status
            FROM don_hang WHERE order_code = ? LIMIT 1
          `, [orderCode]);
          return { rawItems: r1.rows || [], rawTimeline: r2.rows || [], summary: r3 };
        });

        const items = rawItems.map(i => ({
          maHang: i.maHang ?? i.mahang,
          tenSP: i.tenSP ?? i.tensp,
          dvt: i.dvt,
          soLuong: Number(i.soLuong ?? i.soluong ?? 0),
          luyKe: Number(i.luyKe ?? i.luyke ?? 0),
          ghiChu: i.ghiChu ?? i.ghichu ?? '',
          donGia: Number(i.donGia ?? i.dongia ?? 0),
          thanhTien: Number(i.thanhTien ?? i.thanhtien ?? 0)
        }));

        const timeline = rawTimeline.map(t => ({
          buoc: t.buoc,
          tenBuoc: t.tenBuoc ?? t.tenbuoc,
          trangThai: t.trangThai ?? t.trangthai,
          thoiGian: t.thoiGian ?? t.thoigian,
          nguoiXuLy: t.nguoiXuLy ?? t.nguoixuly,
          ghiChu: t.ghiChu ?? t.ghichu
        }));

        return new Response(JSON.stringify({ success: true, data: { info: summary, items, timeline } }), {
          headers: { ...corsHeaders, 'Cache-Control': 'no-store, no-cache, must-revalidate' }
        });
      }

      // 2.6 GET /api/vouchers
      if (pathname === '/api/vouchers' && request.method === 'GET') {
        const site = searchParams.get('site') || '';
        const loai = searchParams.get('loaiHoaDon') || '';
        const tuNgay = searchParams.get('tuNgay') || '';
        const denNgay = searchParams.get('denNgay') || '';
        const siteCode = extractSiteCode(site);

        let query = `SELECT * FROM chung_tu`;
        const conditions = [];
        const bindings = [];

        if (!isAllSites(site) && !isAllSites(siteCode)) {
          conditions.push('(site_name = ? OR site_name LIKE ?)');
          bindings.push(site, `%${siteCode}%`);
        }
        if (loai && loai.trim()) {
          conditions.push('invoice_type = ?');
          bindings.push(loai);
        }
        if (tuNgay && tuNgay.trim()) {
          conditions.push('receive_date >= ?');
          bindings.push(tuNgay);
        }
        if (denNgay && denNgay.trim()) {
          conditions.push('receive_date <= ?');
          bindings.push(denNgay);
        }

        if (conditions.length) query += ' WHERE ' + conditions.join(' AND ');
        query += ` ORDER BY created_at DESC`;

        const { rows: results } = await db.query(env, query, bindings);
        const { rows: fileCounts } = await db.query(env, `
          SELECT voucher_code, COUNT(id) as cnt FROM chung_tu_file GROUP BY voucher_code
        `);
        const fileMap = {};
        for (const f of (fileCounts || [])) fileMap[f.voucher_code] = f.cnt;

        const data = (results || []).map(r => ({
          maCT: r.voucher_code,
          site: r.site_name,
          loaiHoaDon: r.invoice_type,
          ngayXuat: r.invoice_date,
          ngayNhan: r.receive_date,
          nguoiGiao: r.deliverer_name,
          nguoiNhan: r.receiver_name,
          nhaCungCap: r.supplier_name,
          ghiChu: r.note,
          nguoiNhap: r.created_by,
          soFile: fileMap[r.voucher_code] || (r.attachment_link ? 1 : 0),
          fileChinh: r.attachment_link
        }));

        return createCachedResponse({ success: true, data }, 60, corsHeaders, isNoCache, url, request, ctx);
      }

      // 2.7 POST /api/voucher
      if (pathname === '/api/voucher' && request.method === 'POST') {
        const body = await request.json();
        const { site, loaiHoaDon, ngayXuat, ngayNhan, nguoiGiao, nguoiNhan, nhaCungCap, ghiChu, nguoiNhap, files } = body;
        if (isAllSites(site)) {
          return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi tạo chứng từ!' }), { headers: corsHeaders, status: 400 });
        }
        const maCT = generateCode('CT', site);
        const nowStr = formatDate(new Date());

        await db.withTransaction(env, async (tx) => {
          await tx.exec(`
            INSERT INTO chung_tu (voucher_code, site_name, invoice_type, invoice_date, receive_date, deliverer_name, receiver_name, supplier_name, note, created_at, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `, [maCT, site, loaiHoaDon, ngayXuat || nowStr, ngayNhan || nowStr, nguoiGiao || '', nguoiNhan || '', nhaCungCap || '', ghiChu || '', nowStr, nguoiNhap || 'Thủ kho']);

          if (files && files.length) {
            for (const f of files) {
              await tx.exec(`
                INSERT INTO chung_tu_file (voucher_code, file_name, file_link, file_type, upload_date)
                VALUES (?, ?, ?, ?, ?)
              `, [maCT, f.name || 'Tài liệu', f.url || '', f.type || 'IMAGE', nowStr]);
            }
          }
        });

        invalidateMemoryCache('/api/vouchers');
        return new Response(JSON.stringify({ success: true, data: { maCT } }), { headers: corsHeaders });
      }

      // 2.7.2 PUT /api/voucher - Cập nhật chứng từ
      if (pathname === '/api/voucher' && request.method === 'PUT') {
        const auth = await requireCallerPermission(env, request, ['portal-voucher', 'portal-search'], 'edit', 'Bạn không có quyền CHỈNH SỬA chứng từ này');
        if (!auth.ok) return auth.response;

        const body = await request.json();
        const { maCT, site, loaiHoaDon, ngayXuat, ngayNhan, nguoiGiao, nguoiNhan, nhaCungCap, ghiChu, files, updateFiles } = body;
        if (!maCT) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu mã chứng từ cần cập nhật' }), { status: 400, headers: corsHeaders });
        }

        const existing = await db.queryOne(env, `SELECT voucher_code FROM chung_tu WHERE voucher_code = ?`, [maCT]);
        if (!existing) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy chứng từ trong hệ thống' }), { status: 404, headers: corsHeaders });
        }

        const nowStr = formatDate(new Date());
        const shouldUpdateFiles = updateFiles === true || Array.isArray(files);
        const normalizedFiles = Array.isArray(files) ? files.filter(f => f && (f.url || f.file_link)) : [];
        const firstLink = normalizedFiles.length > 0 ? (normalizedFiles[0].url || normalizedFiles[0].file_link || '') : '';

        await db.withTransaction(env, async (tx) => {
          await tx.exec(`
            UPDATE chung_tu SET
              site_name = COALESCE(?, site_name),
              invoice_type = COALESCE(?, invoice_type),
              invoice_date = COALESCE(?, invoice_date),
              receive_date = COALESCE(?, receive_date),
              supplier_name = ?,
              deliverer_name = ?,
              receiver_name = ?,
              note = ?
              ${shouldUpdateFiles ? ', attachment_link = ?' : ''}
            WHERE voucher_code = ?
          `, shouldUpdateFiles ? [
            site || null,
            loaiHoaDon || null,
            ngayXuat || null,
            ngayNhan || null,
            nhaCungCap !== undefined ? nhaCungCap : '',
            nguoiGiao !== undefined ? nguoiGiao : '',
            nguoiNhan !== undefined ? nguoiNhan : '',
            ghiChu !== undefined ? ghiChu : '',
            firstLink,
            maCT
          ] : [
            site || null,
            loaiHoaDon || null,
            ngayXuat || null,
            ngayNhan || null,
            nhaCungCap !== undefined ? nhaCungCap : '',
            nguoiGiao !== undefined ? nguoiGiao : '',
            nguoiNhan !== undefined ? nguoiNhan : '',
            ghiChu !== undefined ? ghiChu : '',
            maCT
          ]);

          if (shouldUpdateFiles) {
            await tx.exec(`DELETE FROM chung_tu_file WHERE voucher_code = ?`, [maCT]);
            for (const f of normalizedFiles) {
              await tx.exec(`
                INSERT INTO chung_tu_file (voucher_code, file_name, file_link, file_type, upload_date)
                VALUES (?, ?, ?, ?, ?)
              `, [maCT, f.name || f.file_name || 'Tài liệu', f.url || f.file_link || '', f.type || f.file_type || 'IMAGE', nowStr]);
            }
          }
        });

        invalidateMemoryCache('/api/vouchers');
        return new Response(JSON.stringify({ success: true, message: 'Đã cập nhật chứng từ thành công', data: { maCT } }), { headers: corsHeaders });
      }

      // 2.7.3 DELETE /api/voucher - Xóa chứng từ
      if (pathname === '/api/voucher' && request.method === 'DELETE') {
        const auth = await requireCallerPermission(env, request, ['portal-voucher', 'portal-search'], 'delete', 'Bạn không có quyền XÓA chứng từ này');
        if (!auth.ok) return auth.response;

        let maCT = searchParams.get('maCT');
        if (!maCT) {
          try {
            const body = await request.json();
            maCT = body.maCT;
          } catch(e) {}
        }
        if (!maCT) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu mã chứng từ cần xóa' }), { status: 400, headers: corsHeaders });
        }

        const existing = await db.queryOne(env, `SELECT * FROM chung_tu WHERE voucher_code = ?`, [maCT]);
        if (!existing) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy chứng từ trong hệ thống' }), { status: 404, headers: corsHeaders });
        }
        const { rows: oldFiles } = await db.query(env, `SELECT * FROM chung_tu_file WHERE voucher_code = ?`, [maCT]).catch(() => ({ rows: [] }));

        await db.withTransaction(env, async (tx) => {
          await tx.exec(`DELETE FROM chung_tu_file WHERE voucher_code = ?`, [maCT]);
          await tx.exec(`DELETE FROM chung_tu WHERE voucher_code = ?`, [maCT]);
        });

        await writeAuditLog(env, request, {
          userEmail: auth.caller?.user?.email,
          action: 'DELETE',
          entityType: 'VOUCHER',
          entityId: maCT,
          docCode: maCT,
          siteCode: existing.site_code || existing.branch_code || null,
          summary: `Xóa chứng từ ${maCT}`,
          oldData: { header: existing, files: oldFiles || [] }
        });

        invalidateMemoryCache('/api/vouchers');
        return new Response(JSON.stringify({ success: true, message: 'Đã xóa chứng từ thành công', data: { maCT } }), { headers: corsHeaders });
      }

      // 2.7.1 POST /api/vouchers/import - Nhập hàng loạt từ Excel
      if (pathname === '/api/vouchers/import' && request.method === 'POST') {
        const body = await request.json();
        const { items } = body;
        if (!items || !items.length) {
          return new Response(JSON.stringify({ success: false, error: 'Không có dữ liệu import' }), { status: 400, headers: corsHeaders });
        }
        const nowStr = formatDate(new Date());
        let count = 0;
        await db.withTransaction(env, async (tx) => {
          for (const item of items) {
            const site = item.site || item.site_name || '';
            if (!site) continue;
            const maCT = generateCode('CT', site);
            await tx.exec(`
              INSERT INTO chung_tu (voucher_code, site_name, invoice_type, invoice_date, receive_date, deliverer_name, receiver_name, supplier_name, note, created_at, created_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
              maCT, site, item.loaiHoaDon || 'Hóa đơn GTGT',
              item.ngayXuat || nowStr, item.ngayNhan || nowStr,
              item.nguoiGiao || '', item.nguoiNhan || '',
              item.nhaCungCap || '', item.ghiChu || '',
              nowStr, item.nguoiNhap || 'Import Excel'
            ]);

            if (item.linkAnh && String(item.linkAnh).trim()) {
              const links = String(item.linkAnh).split(',').map(s => s.trim()).filter(Boolean);
              for (let idx = 0; idx < links.length; idx++) {
                await tx.exec(`
                  INSERT INTO chung_tu_file (voucher_code, file_name, file_link, file_type, upload_date)
                  VALUES (?, ?, ?, ?, ?)
                `, [maCT, `Ảnh đính kèm ${idx + 1}`, links[idx], 'DRIVE_LINK', nowStr]);
              }
            }
            count++;
          }
        });

        invalidateMemoryCache('/api/vouchers');
        return new Response(JSON.stringify({ success: true, count, message: `Đã import thành công ${count} chứng từ` }), { headers: corsHeaders });
      }

      // 2.7.5 MICROSOFT TEAMS CHANNELS & CHUYỂN TIẾP CHỨNG TỪ (/api/teams-channels)
      const DEFAULT_SITE_TEAMS_CHANNELS = [
        {
          site_code: 'K505',
          site_label: 'Đa Phúc',
          channel_name: '1.SACN - ĐA PHÚC',
          channel_url: 'https://teams.microsoft.com/l/channel/19%3A99fc57ae2f6a4903882192d1ed7fa80f%40thread.tacv2/1.SACN%20-%20%C4%90A%20PH%C3%9AC?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
          sort_order: 1
        },
        {
          site_code: 'K501',
          site_label: 'Sandlau',
          channel_name: '2.SACN - SANLDAU',
          channel_url: 'https://teams.microsoft.com/l/channel/19%3A346a0f7037414aa48129020be46729c2%40thread.tacv2/2.SACN%20-%20SANLDAU?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
          sort_order: 2
        },
        {
          site_code: 'K500',
          site_label: 'Benk (Hòa Bình)',
          channel_name: '3.SACN - BENK',
          channel_url: 'https://teams.microsoft.com/l/channel/19%3Ac7ffdf03d6034abf8afae260231e89e3%40thread.tacv2/3.SACN%20-%20BENK?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
          sort_order: 3
        },
        {
          site_code: 'K001',
          site_label: 'Hùng Vương',
          channel_name: '4.SACN - ĐH HÙNG VƯƠNG',
          channel_url: 'https://teams.microsoft.com/l/channel/19%3Afcd4ecf2d0de4327922494814e0a8d3a%40thread.tacv2/4.SACN%20-%20%C4%90H%20H%C3%99NG%20V%C6%AF%C6%A0NG?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
          sort_order: 4
        },
        {
          site_code: 'K005',
          site_label: 'Hub Thuận An',
          channel_name: '5.SACN - HUB THUẬN AN',
          channel_url: 'https://teams.microsoft.com/l/channel/19%3A314ce21499294ca380aebbaa76a2468b%40thread.tacv2/5.SACN%20-%20HUB%20THU%E1%BA%ACN%20AN?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
          sort_order: 5
        },
        {
          site_code: 'K004',
          site_label: 'Trường Thuận An',
          channel_name: '6.SACN - TRƯỜNG LIÊN CẤP THUẬN AN',
          channel_url: 'https://teams.microsoft.com/l/channel/19%3Af02b2214a24d4d33a1ed484510206064%40thread.tacv2/6.SACN%20-%20TR%C6%AF%E1%BB%9CNG%20LI%C3%8AN%20C%E1%BA%A4P%20THU%E1%BA%ACN%20AN?groupId=d5460b36-499e-4c3e-b40c-b344c3631365&tenantId=6f4b7320-5025-4c68-a7c5-ed7b218ad5a7',
          sort_order: 6
        }
      ];

      function isValidTeamsChannelUrl(rawUrl) {
        try {
          const u = new URL(String(rawUrl || '').trim());
          if (u.protocol !== 'https:') return false;
          const host = u.hostname.toLowerCase();
          return host === 'teams.microsoft.com' || host === 'teams.live.com';
        } catch (_) {
          return false;
        }
      }

      function isValidTeamsWebhookUrl(rawUrl) {
        const s = String(rawUrl || '').trim();
        if (!s) return true; // empty clears webhook
        try {
          const u = new URL(s);
          if (u.protocol !== 'https:') return false;
          const host = u.hostname.toLowerCase();
          return (
            host.endsWith('.webhook.office.com') ||
            host.endsWith('.logic.azure.com') ||
            host.endsWith('.api.powerplatform.com') ||
            host.endsWith('.powerautomate.com')
          );
        } catch (_) {
          return false;
        }
      }

      function isSafePublicHttpsUrl(rawUrl) {
        try {
          const u = new URL(String(rawUrl || '').trim());
          return u.protocol === 'https:' && Boolean(u.hostname);
        } catch (_) {
          return false;
        }
      }

      async function ensureSiteTeamsChannelsTable(envRef) {
        if (_teamsChannelsEnsured) return;
        const nowStr = formatDate(new Date());
        await db.withClient(envRef, async (conn) => {
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS site_teams_channels (
              site_code TEXT PRIMARY KEY,
              site_label TEXT NOT NULL,
              channel_name TEXT NOT NULL,
              channel_url TEXT NOT NULL,
              webhook_url TEXT DEFAULT '',
              sort_order INTEGER DEFAULT 99,
              updated_by TEXT DEFAULT '',
              updated_at TEXT
            )
          `).catch(() => {});

          const { rows: existingRows } = await conn.query(
            `SELECT site_code, sort_order, webhook_url FROM site_teams_channels`
          ).catch(() => ({ rows: [] }));
          const byCode = new Map();
          for (const row of (existingRows || [])) {
            byCode.set(String(row.site_code || '').toUpperCase(), row);
          }

          // Migrate legacy BENK row -> K500 (K500 Hòa Bình chính là site Benk)
          const legacyBenk = byCode.get('BENK');
          if (legacyBenk) {
            const existingK500 = byCode.get('K500');
            if (!existingK500) {
              await conn.exec(`
                UPDATE site_teams_channels
                SET site_code = 'K500', site_label = 'Benk (Hòa Bình)', sort_order = 3, updated_at = ?
                WHERE UPPER(site_code) = 'BENK'
              `, [nowStr]).catch(() => {});
              byCode.set('K500', { ...legacyBenk, site_code: 'K500', sort_order: 3 });
              byCode.delete('BENK');
            } else {
              if (!String(existingK500.webhook_url || '').trim() && String(legacyBenk.webhook_url || '').trim()) {
                await conn.exec(`
                  UPDATE site_teams_channels SET webhook_url = ?, updated_at = ? WHERE UPPER(site_code) = 'K500'
                `, [legacyBenk.webhook_url, nowStr]).catch(() => {});
              }
              await conn.exec(`DELETE FROM site_teams_channels WHERE UPPER(site_code) = 'BENK'`).catch(() => {});
              byCode.delete('BENK');
            }
          }

          for (const ch of DEFAULT_SITE_TEAMS_CHANNELS) {
            const exists = byCode.get(String(ch.site_code || '').toUpperCase());
            if (!exists) {
              await conn.exec(`
                INSERT INTO site_teams_channels (site_code, site_label, channel_name, channel_url, webhook_url, sort_order, updated_by, updated_at)
                VALUES (?, ?, ?, ?, '', ?, 'SYSTEM', ?)
              `, [ch.site_code, ch.site_label, ch.channel_name, ch.channel_url, ch.sort_order, nowStr]).catch(() => {});
            } else if (Number(exists.sort_order) !== ch.sort_order) {
              await conn.exec(`
                UPDATE site_teams_channels SET sort_order = ? WHERE UPPER(site_code) = UPPER(?)
              `, [ch.sort_order, ch.site_code]).catch(() => {});
            }
          }
        });
        _teamsChannelsEnsured = true;
      }

      if (pathname === '/api/teams-channels' && request.method === 'GET') {
        const auth = await requireCallerPermission(env, request, ['portal-voucher', 'portal-search', 'sys-config'], 'view', 'Bạn không có quyền xem danh sách kênh Microsoft Teams');
        if (!auth.ok) return auth.response;

        try {
          await ensureSiteTeamsChannelsTable(env);
          const { rows } = await db.query(env, `
            SELECT site_code, site_label, channel_name, channel_url, webhook_url, sort_order, updated_at
            FROM site_teams_channels
            ORDER BY sort_order ASC, site_label ASC
          `);
          const canManage = Boolean(auth.caller?.isMaster || auth.caller?.user?.role_code === 'ADMIN' || auth.caller?.user?.role_code === 'MANAGER');
          const data = (rows || []).map(r => ({
            site_code: r.site_code,
            site_label: r.site_label,
            channel_name: r.channel_name,
            channel_url: r.channel_url,
            has_webhook: Boolean(String(r.webhook_url || '').trim()),
            webhook_url: canManage ? String(r.webhook_url || '') : '',
            sort_order: Number(r.sort_order) || 99,
            updated_at: r.updated_at || ''
          }));
          return new Response(JSON.stringify({ success: true, canManage, data }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/teams-channels' && request.method === 'PUT') {
        const auth = await requireCallerPermission(env, request, ['portal-voucher', 'sys-config'], 'edit', 'Bạn không có quyền cấu hình kênh Microsoft Teams');
        if (!auth.ok) return auth.response;

        try {
          if (!db.isPg(env)) {
            await ensureSiteTeamsChannelsTable(env);
          }
          const body = await request.json();
          const items = Array.isArray(body.channels) ? body.channels : [body];
          const nowStr = formatDate(new Date());
          const updatedBy = String(auth.caller?.user?.full_name || auth.caller?.user?.email || 'Admin').slice(0, 120);

          // Validate toàn bộ trước khi ghi DB để tránh ghi dở khi có item sai
          const validatedItems = [];
          for (const item of items) {
            const siteCode = extractSiteCode(item.site_code || '').toUpperCase();
            if (!siteCode || siteCode === 'ALL') {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu mã Site hợp lệ.' }), { status: 400, headers: corsHeaders });
            }
            const channelUrl = String(item.channel_url || '').trim();
            if (channelUrl && !isValidTeamsChannelUrl(channelUrl)) {
              return new Response(JSON.stringify({ success: false, error: `Link kênh Teams của ${siteCode} phải là địa chỉ https://teams.microsoft.com/... hợp lệ.` }), { status: 400, headers: corsHeaders });
            }
            const webhookUrl = String(item.webhook_url || '').trim();
            if (!isValidTeamsWebhookUrl(webhookUrl)) {
              return new Response(JSON.stringify({ success: false, error: `Webhook URL của ${siteCode} phải là địa chỉ HTTPS chính thức của Microsoft Teams / Power Automate (*.webhook.office.com, *.logic.azure.com, *.api.powerplatform.com).` }), { status: 400, headers: corsHeaders });
            }
            validatedItems.push({ item, siteCode, channelUrl, webhookUrl });
          }

          const saveErr = await db.withClient(env, async (conn) => {
            const { rows: existingRows } = await conn.query(`SELECT * FROM site_teams_channels`).catch(() => ({ rows: [] }));
            const byCode = new Map();
            for (const row of (existingRows || [])) {
              byCode.set(String(row.site_code || '').toUpperCase(), row);
            }

            for (const { item, siteCode, channelUrl, webhookUrl } of validatedItems) {
              const existing = byCode.get(siteCode);
              if (existing) {
                await conn.exec(`
                  UPDATE site_teams_channels
                  SET site_label = ?, channel_name = ?, channel_url = ?, webhook_url = ?, updated_by = ?, updated_at = ?
                  WHERE UPPER(site_code) = UPPER(?)
                `, [
                  String(item.site_label || existing.site_label).trim().slice(0, 100),
                  String(item.channel_name || existing.channel_name).trim().slice(0, 160),
                  channelUrl || existing.channel_url,
                  webhookUrl,
                  updatedBy,
                  nowStr,
                  siteCode
                ]);
              } else {
                if (!channelUrl) {
                  return `Vui lòng nhập link kênh Teams cho site ${siteCode}.`;
                }
                await conn.exec(`
                  INSERT INTO site_teams_channels (site_code, site_label, channel_name, channel_url, webhook_url, sort_order, updated_by, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                  siteCode,
                  String(item.site_label || siteCode).trim().slice(0, 100),
                  String(item.channel_name || siteCode).trim().slice(0, 160),
                  channelUrl,
                  webhookUrl,
                  Number(item.sort_order) || 50,
                  updatedBy,
                  nowStr
                ]);
                byCode.set(siteCode, { site_code: siteCode, channel_url: channelUrl });
              }
            }
            return null;
          });
          if (saveErr) {
            return new Response(JSON.stringify({ success: false, error: saveErr }), { status: 400, headers: corsHeaders });
          }

          return new Response(JSON.stringify({ success: true, message: 'Đã lưu cấu hình kênh Microsoft Teams.' }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/teams-channels/forward' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, ['portal-voucher', 'portal-search', 'portal-baocao'], ['create', 'edit'], 'Bạn không có quyền chuyển tiếp chứng từ lên Microsoft Teams');
        if (!auth.ok) return auth.response;

        try {
          if (!db.isPg(env)) {
            await ensureSiteTeamsChannelsTable(env);
          }
          const body = await request.json();
          const siteCode = extractSiteCode(body.siteCode || body.site_code || body.site || '').toUpperCase();
          if (!siteCode || siteCode === 'ALL') {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã Site để chuyển tiếp lên Teams.' }), { status: 400, headers: corsHeaders });
          }

          const canAllSites = Boolean(
            auth.caller?.isMaster ||
            auth.caller?.user?.role_code === 'ADMIN' ||
            auth.caller?.permissions?.['all_sites']?.canView ||
            auth.caller?.permissions?.['switch_site']?.canView ||
            auth.caller?.permissions?.['chuyen_site']?.canView
          );
          const callerAssignedSite = extractSiteCode(auth.caller?.user?.assigned_site || '').toUpperCase();
          if (!canAllSites && callerAssignedSite && callerAssignedSite !== 'ALL' && callerAssignedSite !== siteCode) {
            return new Response(JSON.stringify({
              success: false,
              error: `Bạn chỉ có quyền chuyển tiếp chứng từ lên kênh Microsoft Teams của site phụ trách (${callerAssignedSite}).`
            }), { status: 403, headers: corsHeaders });
          }

          const channel = await db.queryOne(env, `SELECT * FROM site_teams_channels WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [siteCode]);
          if (!channel) {
            return new Response(JSON.stringify({ success: false, mode: 'no_channel', error: `Site ${siteCode} chưa được cấu hình link Group Microsoft Teams.` }), { status: 404, headers: corsHeaders });
          }

          const webhookUrl = String(channel.webhook_url || '').trim();
          if (!webhookUrl) {
            return new Response(JSON.stringify({
              success: false,
              mode: 'manual_required',
              channelLabel: channel.site_label,
              channelName: channel.channel_name,
              channelUrl: channel.channel_url,
              error: 'Kênh Teams này chưa gắn Webhook tự động.'
            }), { status: 200, headers: corsHeaders });
          }

          if (!isValidTeamsWebhookUrl(webhookUrl)) {
            return new Response(JSON.stringify({ success: false, error: 'Webhook URL không thuộc tên miền Microsoft Teams hợp lệ.' }), { status: 400, headers: corsHeaders });
          }

          const docType = String(body.docType || 'voucher').trim();
          const maCT = String(body.maCT || '').trim().slice(0, 80);
          const loaiHoaDon = String(body.loaiHoaDon || '').trim().slice(0, 120);
          const siteName = String(body.siteName || channel.site_label || siteCode).trim().slice(0, 160);
          const nhaCungCap = String(body.nhaCungCap || '').trim().slice(0, 160);
          const ngayXuat = String(body.ngayXuat || '').trim().slice(0, 30);
          const ngayNhan = String(body.ngayNhan || '').trim().slice(0, 30);
          const nguoiGiao = String(body.nguoiGiao || '').trim().slice(0, 120);
          const nguoiNhan = String(body.nguoiNhan || '').trim().slice(0, 120);
          const nguoiNhap = String(body.nguoiNhap || auth.caller?.user?.full_name || auth.caller?.user?.email || '').trim().slice(0, 120);
          const ghiChu = String(body.ghiChu || '').trim().slice(0, 500);
          const rawFiles = Array.isArray(body.files) ? body.files : [];

          const validFiles = rawFiles
            .filter(f => f && isSafePublicHttpsUrl(f.url))
            .slice(0, 10)
            .map(f => ({
              name: String(f.name || 'Tệp đính kèm').slice(0, 120),
              url: String(f.url).trim(),
              type: String(f.type || '').toLowerCase()
            }));

          const imageFiles = validFiles.filter(f =>
            f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(f.url)
          ).slice(0, 4);

          const facts = [];
          if (Array.isArray(body.customFacts) && body.customFacts.length > 0) {
            for (const f of body.customFacts.slice(0, 12)) {
              const title = String(f?.title || f?.label || '').trim().slice(0, 80);
              const value = String(f?.value || '').trim().slice(0, 300);
              if (title && value) {
                facts.push({ title: title.endsWith(':') ? title : `${title}:`, value });
              }
            }
          } else {
            if (maCT) facts.push({ title: 'Mã chứng từ:', value: maCT });
            if (siteName) facts.push({ title: 'Site / Điểm bán:', value: siteName });
            if (loaiHoaDon) facts.push({ title: 'Loại chứng từ:', value: loaiHoaDon });
            if (nhaCungCap) facts.push({ title: 'Nhà cung cấp:', value: nhaCungCap });
            if (ngayXuat && ngayNhan) {
              facts.push({ title: 'Ngày xuất / nhận:', value: `${ngayXuat} / ${ngayNhan}` });
            } else if (ngayXuat) {
              facts.push({ title: 'Ngày xuất:', value: ngayXuat });
            } else if (ngayNhan) {
              facts.push({ title: 'Ngày nhận:', value: ngayNhan });
            }
            if (nguoiGiao && nguoiNhan) {
              facts.push({ title: 'Giao / Nhận:', value: `${nguoiGiao} → ${nguoiNhan}` });
            } else if (nguoiGiao) {
              facts.push({ title: 'Người giao:', value: nguoiGiao });
            } else if (nguoiNhan) {
              facts.push({ title: 'Người nhận:', value: nguoiNhan });
            }
            if (nguoiNhap) facts.push({ title: 'Người lập:', value: nguoiNhap });
            if (ghiChu) facts.push({ title: 'Ghi chú:', value: ghiChu });
          }
          if (validFiles.length > 0) {
            facts.push({ title: 'Số tệp đính kèm:', value: `${validFiles.length} tệp` });
          }

          const cardHeading = docType === 'meal_acceptance'
            ? `Biên bản nghiệm thu đã ký: ${maCT || 'Biên bản'} — ${channel.site_label}`
            : docType === 'catering_report'
              ? `Báo cáo suất ăn: ${loaiHoaDon || 'Tổng hợp suất ăn'} — ${channel.site_label}`
              : `Chứng từ mới: ${maCT || loaiHoaDon || 'Chứng từ'} — ${channel.site_label}`;

          const cardBody = [
            {
              type: 'TextBlock',
              size: 'Medium',
              weight: 'Bolder',
              text: cardHeading,
              wrap: true
            }
          ];
          if (facts.length > 0) {
            cardBody.push({
              type: 'FactSet',
              facts
            });
          }

          for (const img of imageFiles) {
            cardBody.push({
              type: 'Image',
              url: img.url,
              altText: img.name,
              size: 'Large',
              msTeams: { allowExpand: true }
            });
          }

          if (validFiles.length > 0) {
            const safeMdLabel = (name) => String(name || 'Tệp đính kèm').replace(/[\[\]()]/g, ' ').trim();
            const linkLines = validFiles.map((f, idx) => `${idx + 1}. [${safeMdLabel(f.name)}](${f.url})`).join('\n\n');
            const filesHeading = docType === 'catering_report'
              ? '**File Excel đính kèm (bấm để tải về):**'
              : '**Tệp chứng từ đính kèm (bấm để mở xem):**';
            cardBody.push({
              type: 'TextBlock',
              text: `${filesHeading}\n\n${linkLines}`,
              wrap: true,
              spacing: 'Medium'
            });
          }

          const cardActions = validFiles.slice(0, 5).map((f, idx) => ({
            type: 'Action.OpenUrl',
            title: docType === 'catering_report' && validFiles.length === 1
              ? 'Tải file Excel TH suất ăn'
              : validFiles.length === 1
                ? `Mở tệp (${f.name.slice(0, 26)})`
                : `Mở tệp ${idx + 1}: ${f.name.slice(0, 22)}`,
            url: f.url
          }));

          const cardContent = {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            msteams: { width: 'Full' },
            body: cardBody
          };
          if (cardActions.length > 0) {
            cardContent.actions = cardActions;
          }

          const rawAttachment = body.fileAttachment && typeof body.fileAttachment === 'object' ? body.fileAttachment : null;
          const baseAttachFileName = rawAttachment?.fileName
            ? String(rawAttachment.fileName).trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 160)
            : '';
          // Append VN HHmmss timestamp so OneDrive/SharePoint never throws "file is locked for shared use"
          // when someone is viewing the previous report in Teams while a new send happens.
          const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
          const hhmmss = vnNow.toISOString().slice(11, 19).replace(/:/g, '');
          const attachFileName = baseAttachFileName
            ? baseAttachFileName.replace(/(\.[^.]+)$/, `_${hhmmss}$1`)
            : '';
          const attachFileBase64Raw = rawAttachment?.fileBase64 ? String(rawAttachment.fileBase64).trim() : '';
          const attachFileBase64 = attachFileBase64Raw.includes(',') ? attachFileBase64Raw.split(',').pop() : attachFileBase64Raw;
          const hasBinaryFile = Boolean(attachFileName && attachFileBase64 && attachFileBase64.length <= 10 * 1024 * 1024);

          const callerEmail = String(auth.caller?.user?.email || request.headers.get('X-User-Email') || '').trim().slice(0, 120);
          const callerFullName = String(auth.caller?.user?.full_name || '').trim().slice(0, 120);
          const operatorDisplay = callerFullName && callerEmail
            ? `${callerFullName} (${callerEmail})`
            : (callerEmail || callerFullName || nguoiNhap || 'Người dùng WebApp');

          const escHtml = (s) => String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          const factsHtml = facts
            .map(f => `<li><b>${escHtml(f.title)}</b> ${escHtml(f.value)}</li>`)
            .join('');
          const messageHtml = `<p><b>${escHtml(cardHeading)}</b></p><p>👤 <b>Người thao tác gửi:</b> ${escHtml(operatorDisplay)}</p>${factsHtml ? `<ul>${factsHtml}</ul>` : ''}`;

          const adaptivePayload = {
            type: 'message',
            attachments: [
              {
                contentType: 'application/vnd.microsoft.card.adaptive',
                contentUrl: null,
                content: cardContent
              }
            ],
            hasFile: hasBinaryFile,
            fileName: attachFileName || (validFiles[0]?.name || ''),
            fileBase64: hasBinaryFile ? attachFileBase64 : '',
            fileUrl: validFiles[0]?.url || '',
            messageTitle: cardHeading,
            messageHtml
          };

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 20000);
          let teamsResp;
          try {
            teamsResp = await fetch(webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              redirect: 'manual',
              signal: controller.signal,
              body: JSON.stringify(adaptivePayload)
            });
          } finally {
            clearTimeout(timer);
          }

          if (teamsResp.status >= 300 && teamsResp.status < 400) {
            return new Response(JSON.stringify({
              success: false,
              mode: 'webhook_error',
              channelLabel: channel.site_label,
              channelUrl: channel.channel_url,
              error: `Webhook trả về chuyển hướng không hợp lệ (${teamsResp.status}), vui lòng kiểm tra lại URL Webhook.`
            }), { status: 200, headers: corsHeaders });
          }

          if (!teamsResp.ok) {
            const respText = await teamsResp.text().catch(() => '');
            return new Response(JSON.stringify({
              success: false,
              mode: 'webhook_error',
              channelLabel: channel.site_label,
              channelUrl: channel.channel_url,
              error: `Microsoft Teams từ chối gửi (${teamsResp.status})${respText ? ': ' + respText.slice(0, 140) : ''}`
            }), { status: 200, headers: corsHeaders });
          }

          // Lưu lại lịch sử tin đã gửi lên Group Teams (chạy nền ctx.waitUntil, 1 connection, tự xoay vòng tối đa 2.000 dòng)
          const logTeamsSent = async () => {
            try {
              await db.withClient(env, async (conn) => {
                if (!_teamsSentMsgsEnsured) {
                  const isPgBackend = db.isPg(env);
                  const idCol = isPgBackend ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
                  const tsCol = isPgBackend ? 'TIMESTAMPTZ DEFAULT NOW()' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
                  await conn.exec(`
                    CREATE TABLE IF NOT EXISTS teams_sent_messages (
                      id ${idCol},
                      site_code TEXT NOT NULL,
                      site_label TEXT DEFAULT '',
                      channel_name TEXT DEFAULT '',
                      doc_type TEXT DEFAULT 'voucher',
                      doc_code TEXT DEFAULT '',
                      title TEXT NOT NULL,
                      sender_email TEXT DEFAULT '',
                      sender_name TEXT DEFAULT '',
                      file_name TEXT DEFAULT '',
                      status TEXT DEFAULT 'SENT',
                      recalled_at TEXT DEFAULT '',
                      recalled_by TEXT DEFAULT '',
                      recall_reason TEXT DEFAULT '',
                      created_at ${tsCol}
                    )
                  `).catch(() => {});
                  await conn.exec(`CREATE INDEX IF NOT EXISTS idx_teams_sent_created ON teams_sent_messages(created_at DESC)`).catch(() => {});
                  _teamsSentMsgsEnsured = true;
                }
                await conn.exec(`
                  INSERT INTO teams_sent_messages (site_code, site_label, channel_name, doc_type, doc_code, title, sender_email, sender_name, file_name, status)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SENT')
                `, [
                  siteCode,
                  String(channel.site_label || siteCode).slice(0, 160),
                  String(channel.channel_name || '').slice(0, 160),
                  String(docType || 'voucher').slice(0, 40),
                  String(maCT || '').slice(0, 80),
                  String(cardHeading || 'Tin nhắn Teams').slice(0, 240),
                  String(callerEmail || '').toLowerCase().slice(0, 120),
                  String(callerFullName || nguoiNhap || '').slice(0, 120),
                  String(attachFileName || validFiles[0]?.name || '').slice(0, 180)
                ]);
                if (Math.random() < 0.03) {
                  await conn.exec(`
                    DELETE FROM teams_sent_messages
                    WHERE id NOT IN (SELECT id FROM teams_sent_messages ORDER BY id DESC LIMIT 2000)
                  `).catch(() => {});
                }
              });
            } catch (_) {}
          };
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(logTeamsSent());
          } else {
            await logTeamsSent();
          }

          return new Response(JSON.stringify({
            success: true,
            mode: 'webhook',
            channelLabel: channel.site_label,
            channelName: channel.channel_name,
            channelUrl: channel.channel_url
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({
            success: false,
            mode: 'webhook_error',
            error: err?.name === 'AbortError' ? 'Hết thời gian kết nối tới Microsoft Teams.' : (err?.message || String(err))
          }), { status: 200, headers: corsHeaders });
        }
      }

      // 2.7.6 QUẢN LÝ, THU HỒI & XÓA LỊCH SỬ TIN NHẮN ĐÃ GỬI LÊN GROUP TEAMS (CHỈ MASTER OWNER)
      if (pathname === '/api/system/teams-messages' || pathname === '/api/system/teams-messages/recall') {
        const caller = await getCallerPermissions(env, request);
        const isMaster = Boolean(caller && (caller.isMaster || isMasterEmail(caller?.user?.email)));
        if (!isMaster) {
          return new Response(JSON.stringify({ success: false, error: 'Chức năng này chỉ dành riêng cho tài khoản Master Owner.' }), { status: 403, headers: corsHeaders });
        }

        const ensureTeamsSentTableOnce = async (conn) => {
          if (_teamsSentMsgsEnsured) return;
          const isPgBackend = db.isPg(env);
          const idCol = isPgBackend ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
          const tsCol = isPgBackend ? 'TIMESTAMPTZ DEFAULT NOW()' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS teams_sent_messages (
              id ${idCol},
              site_code TEXT NOT NULL,
              site_label TEXT DEFAULT '',
              channel_name TEXT DEFAULT '',
              doc_type TEXT DEFAULT 'voucher',
              doc_code TEXT DEFAULT '',
              title TEXT NOT NULL,
              sender_email TEXT DEFAULT '',
              sender_name TEXT DEFAULT '',
              file_name TEXT DEFAULT '',
              status TEXT DEFAULT 'SENT',
              recalled_at TEXT DEFAULT '',
              recalled_by TEXT DEFAULT '',
              recall_reason TEXT DEFAULT '',
              created_at ${tsCol}
            )
          `).catch(() => {});
          await conn.exec(`CREATE INDEX IF NOT EXISTS idx_teams_sent_created ON teams_sent_messages(created_at DESC)`).catch(() => {});
          _teamsSentMsgsEnsured = true;
        };

        if (pathname === '/api/system/teams-messages' && request.method === 'GET') {
          try {
            const qSite = extractSiteCode(searchParams.get('site_code') || '').toUpperCase();
            const qStatus = String(searchParams.get('status') || '').trim().toUpperCase();
            const qSearch = String(searchParams.get('search') || '').trim().toLowerCase();
            const limit = Math.min(300, Math.max(20, Number(searchParams.get('limit')) || 150));

            const { rows, stats } = await db.withClient(env, async (conn) => {
              await ensureTeamsSentTableOnce(conn);
              let sql = `SELECT * FROM teams_sent_messages WHERE 1=1`;
              const params = [];
              if (qSite && qSite !== 'ALL') {
                sql += ` AND UPPER(site_code) = UPPER(?)`;
                params.push(qSite);
              }
              if (qStatus === 'SENT' || qStatus === 'RECALLED') {
                sql += ` AND UPPER(status) = ?`;
                params.push(qStatus);
              }
              if (qSearch) {
                sql += ` AND (LOWER(title) LIKE ? OR LOWER(doc_code) LIKE ? OR LOWER(sender_email) LIKE ? OR LOWER(file_name) LIKE ? OR LOWER(site_code) LIKE ?)`;
                const like = `%${qSearch}%`;
                params.push(like, like, like, like, like);
              }
              sql += ` ORDER BY id DESC LIMIT ?`;
              params.push(limit);

              const r1 = await conn.query(sql, params);
              const r2 = await conn.queryOne(`
                SELECT
                  COUNT(*) AS total,
                  SUM(CASE WHEN UPPER(status) = 'RECALLED' THEN 1 ELSE 0 END) AS recalled_count
                FROM teams_sent_messages
              `).catch(() => ({ total: 0, recalled_count: 0 }));
              const total = Number(r2?.total) || 0;
              const recalledCount = Number(r2?.recalled_count) || 0;
              return {
                rows: r1.rows || [],
                stats: { total, sentCount: Math.max(0, total - recalledCount), recalledCount }
              };
            });

            return new Response(JSON.stringify({ success: true, data: rows, stats }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/system/teams-messages/recall' && request.method === 'POST') {
          try {
            const body = await request.json().catch(() => ({}));
            const msgId = Number(body.id);
            const reason = String(body.reason || 'Thu hồi / Hủy hiệu lực tin nhắn trước đó theo yêu cầu Quản trị').trim().slice(0, 300);
            if (!msgId) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID tin nhắn cần thu hồi.' }), { status: 400, headers: corsHeaders });
            }

            const { msg, channel } = await db.withClient(env, async (conn) => {
              await ensureTeamsSentTableOnce(conn);
              const m = await conn.queryOne(`SELECT * FROM teams_sent_messages WHERE id = ?`, [msgId]);
              if (!m) return { msg: null, channel: null };
              const ch = await conn.queryOne(`SELECT * FROM site_teams_channels WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [m.site_code]);
              return { msg: m, channel: ch };
            });

            if (!msg) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy bản ghi tin nhắn.' }), { status: 404, headers: corsHeaders });
            }
            const webhookUrl = String(channel?.webhook_url || '').trim();
            if (!webhookUrl || !isValidTeamsWebhookUrl(webhookUrl)) {
              return new Response(JSON.stringify({ success: false, error: `Site ${msg.site_code} chưa có Webhook Teams hợp lệ để gửi thông báo thu hồi.` }), { status: 400, headers: corsHeaders });
            }

            const recallActor = String(caller?.user?.full_name || caller?.user?.email || 'Master Owner').trim();
            const recallEmail = String(caller?.user?.email || '').trim();
            const sentDate = msg.created_at ? new Date(msg.created_at) : null;
            const sentTimeVn = sentDate && !isNaN(sentDate.getTime())
              ? sentDate.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })
              : String(msg.created_at || '—');

            const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const recallHeading = `⚠️ THU HỒI / HỦY HIỆU LỰC TIN NHẮN — ${msg.site_label || msg.site_code}`;
            const recallFacts = [
              { title: 'Tin nhắn bị hủy:', value: msg.title },
              { title: 'Thời gian gửi gốc:', value: sentTimeVn },
              ...(msg.doc_code ? [{ title: 'Mã chứng từ / phiếu:', value: msg.doc_code }] : []),
              ...(msg.file_name ? [{ title: 'Tệp đính kèm gốc:', value: msg.file_name }] : []),
              ...(msg.sender_email ? [{ title: 'Người gửi gốc:', value: msg.sender_email }] : []),
              { title: 'Người thu hồi:', value: recallEmail ? `${recallActor} (${recallEmail})` : recallActor },
              { title: 'Lý do:', value: reason }
            ];

            const recallCard = {
              $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
              type: 'AdaptiveCard',
              version: '1.4',
              msteams: { width: 'Full' },
              body: [
                { type: 'TextBlock', size: 'Medium', weight: 'Bolder', color: 'Attention', text: recallHeading, wrap: true },
                { type: 'TextBlock', text: 'Tin nhắn nêu dưới đây đã được Quản trị hệ thống **thu hồi / hủy hiệu lực**. Vui lòng bỏ qua nội dung tin nhắn trước đó.', wrap: true },
                { type: 'FactSet', facts: recallFacts }
              ]
            };
            const recallHtml = `<p><b style="color:#dc2626;">${escHtml(recallHeading)}</b></p><p>Tin nhắn nêu dưới đây đã được Quản trị hệ thống <b>thu hồi / hủy hiệu lực</b>. Vui lòng bỏ qua nội dung tin nhắn trước đó.</p><ul>${recallFacts.map(f => `<li><b>${escHtml(f.title)}</b> ${escHtml(f.value)}</li>`).join('')}</ul>`;

            const payload = {
              type: 'message',
              attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: recallCard }],
              hasFile: false,
              fileName: '',
              fileBase64: '',
              fileUrl: '',
              messageTitle: recallHeading,
              messageHtml: recallHtml
            };

            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 15000);
            let tResp;
            try {
              tResp = await fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                redirect: 'manual',
                signal: ctrl.signal,
                body: JSON.stringify(payload)
              });
            } finally {
              clearTimeout(t);
            }

            if (!tResp.ok) {
              const txt = await tResp.text().catch(() => '');
              return new Response(JSON.stringify({ success: false, error: `Teams từ chối lệnh thu hồi (${tResp.status})${txt ? ': ' + txt.slice(0, 120) : ''}` }), { status: 502, headers: corsHeaders });
            }

            const nowIso = new Date().toISOString();
            await db.exec(env, `
              UPDATE teams_sent_messages
              SET status = 'RECALLED', recalled_at = ?, recalled_by = ?, recall_reason = ?
              WHERE id = ?
            `, [nowIso, recallEmail || recallActor, reason, msgId]);

            return new Response(JSON.stringify({
              success: true,
              message: `Đã gửi thông báo thu hồi/hủy hiệu lực lên Group Teams của site ${msg.site_code}!`
            }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/system/teams-messages' && request.method === 'DELETE') {
          try {
            const idParam = searchParams.get('id');
            const mode = String(searchParams.get('mode') || '').trim().toLowerCase();
            const result = await db.withClient(env, async (conn) => {
              await ensureTeamsSentTableOnce(conn);
              if (mode === 'all') {
                return await conn.exec(`DELETE FROM teams_sent_messages`);
              }
              if (mode === 'recalled') {
                return await conn.exec(`DELETE FROM teams_sent_messages WHERE UPPER(status) = 'RECALLED'`);
              }
              if (!idParam) return null;
              return await conn.exec(`DELETE FROM teams_sent_messages WHERE id = ?`, [Number(idParam)]);
            });
            if (!result) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID hoặc chế độ xóa.' }), { status: 400, headers: corsHeaders });
            }
            return new Response(JSON.stringify({
              success: true,
              deletedCount: Number(result.rowCount) || 0,
              message: mode === 'all'
                ? 'Đã xóa toàn bộ lịch sử tin nhắn đã gửi Teams khỏi WebApp!'
                : mode === 'recalled'
                  ? 'Đã dọn toàn bộ tin nhắn đã thu hồi!'
                  : 'Đã xóa bản ghi tin nhắn khỏi lịch sử!'
            }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }
      }

      // 2.8 GET /api/voucher-detail
      if (pathname === '/api/voucher-detail' && request.method === 'GET') {
        const maCT = searchParams.get('maCT');
        const voucher = await db.queryOne(env, `SELECT * FROM chung_tu WHERE voucher_code = ?`, [maCT]);
        if (!voucher) return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy chứng từ' }), { status: 404, headers: corsHeaders });

        const { rows: files } = await db.query(env, `
          SELECT file_name, file_link, file_type, upload_date FROM chung_tu_file WHERE voucher_code = ?
        `, [maCT]);

        const allFiles = [...(files || [])];
        if (voucher.attachment_link && !allFiles.some(f => f.file_link === voucher.attachment_link)) {
          allFiles.unshift({
            file_name: 'File_chung_tu_goc.jpg',
            file_link: voucher.attachment_link,
            file_type: 'image/jpeg',
            upload_date: voucher.created_at || voucher.invoice_date || ''
          });
        }

        return new Response(JSON.stringify({ success: true, data: { ...voucher, files: allFiles } }), { headers: corsHeaders });
      }

      // 2.9 GET /api/inventory-audit & POST
      if (pathname === '/api/inventory-audit') {
        if (request.method === 'GET') {
          const site = searchParams.get('site') || '';
          const siteCode = extractSiteCode(site);
          const allSitesMode = isAllSites(site) || isAllSites(siteCode);
          const rawDateParam = String(searchParams.get('date') || '').trim();
          const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDateParam) ? rawDateParam : '';
          const rawMonthParam = String(searchParams.get('month') || '').trim();
          const requestedMonth = /^\d{4}-\d{2}$/.test(rawMonthParam) ? rawMonthParam : '';

          let results = [];
          let dataSource = 'wms.mb52_stock_daily';
          let activeMonth = requestedMonth || new Date().toISOString().slice(0, 7);
          let openingDate = null;
          let prevMonthEndDate = null;
          let latestDate = null;
          let availableDates = [];

          // 1. Primary source: wms.mb52_stock_daily (Tồn đầu kỳ = Tồn cuối kỳ tháng trước)
          //    + Nhập kho trong kỳ (mb51_material_docs 101/102 + fnb_stock_receipts chưa đồng bộ SAP)
          //    Reuses 1 single DB connection via db.withClient (cuts 8-10 TCP+TLS handshakes down to 1)
          await db.withClient(env, async (conn) => {
          if (db.isPg(env)) {
            try {
              const latestRes = allSitesMode
                ? await conn.queryOne(`SELECT MAX(stock_date)::text AS latest_date FROM wms.mb52_stock_daily`)
                : await conn.queryOne(`SELECT MAX(stock_date)::text AS latest_date FROM wms.mb52_stock_daily WHERE UPPER(site) = UPPER(?)`, [siteCode]);

              latestDate = latestRes?.latest_date ? String(latestRes.latest_date).slice(0, 10) : null;

              if (latestDate) {
                if (!requestedMonth) {
                  activeMonth = latestDate.slice(0, 7);
                }
                const periodStart = `${activeMonth}-01`;

                // Ngày cuối cùng có dữ liệu của tháng trước (< ngày 01 tháng đang kiểm kê)
                const prevEndRes = allSitesMode
                  ? await conn.queryOne(`SELECT MAX(stock_date)::text AS prev_end FROM wms.mb52_stock_daily WHERE stock_date < ?::date`, [periodStart])
                  : await conn.queryOne(`SELECT MAX(stock_date)::text AS prev_end FROM wms.mb52_stock_daily WHERE UPPER(site) = UPPER(?) AND stock_date < ?::date`, [siteCode, periodStart]);
                prevMonthEndDate = prevEndRes?.prev_end ? String(prevEndRes.prev_end).slice(0, 10) : null;

                // Nếu tháng trước chưa có snapshot (vd chọn tháng đầu tiên có dữ liệu), lấy ngày sớm nhất trong tháng đang chọn
                let fallbackMonthStartDate = null;
                if (!prevMonthEndDate) {
                  const firstInMonthRes = allSitesMode
                    ? await conn.queryOne(`SELECT MIN(stock_date)::text AS first_d FROM wms.mb52_stock_daily WHERE SUBSTR(stock_date::text, 1, 7) = ?`, [activeMonth])
                    : await conn.queryOne(`SELECT MIN(stock_date)::text AS first_d FROM wms.mb52_stock_daily WHERE UPPER(site) = UPPER(?) AND SUBSTR(stock_date::text, 1, 7) = ?`, [siteCode, activeMonth]);
                  fallbackMonthStartDate = firstInMonthRes?.first_d ? String(firstInMonthRes.first_d).slice(0, 10) : null;
                }

                // Danh sách ngày khả dụng trong 30 ngày gần nhất (+ mốc cuối tháng trước để không bị rơi khi qua ngày 31)
                const datesSql = allSitesMode
                  ? `
                    SELECT stock_date::text AS stock_date,
                           COUNT(DISTINCT article)::int AS total_rows,
                           COUNT(DISTINCT CASE WHEN COALESCE(qty_unrestricted, 0) > 0 THEN article END)::int AS in_stock_rows
                    FROM wms.mb52_stock_daily
                    WHERE (stock_date >= (?::date - INTERVAL '30 days') AND stock_date <= ?::date)
                       OR (? <> '' AND stock_date = NULLIF(?, '')::date)
                    GROUP BY stock_date
                    ORDER BY stock_date DESC
                  `
                  : `
                    SELECT stock_date::text AS stock_date,
                           COUNT(DISTINCT article)::int AS total_rows,
                           COUNT(DISTINCT CASE WHEN COALESCE(qty_unrestricted, 0) > 0 THEN article END)::int AS in_stock_rows
                    FROM wms.mb52_stock_daily
                    WHERE UPPER(site) = UPPER(?)
                      AND (
                        (stock_date >= (?::date - INTERVAL '30 days') AND stock_date <= ?::date)
                        OR (? <> '' AND stock_date = NULLIF(?, '')::date)
                      )
                    GROUP BY stock_date
                    ORDER BY stock_date DESC
                  `;
                const prevBind = prevMonthEndDate || fallbackMonthStartDate || '';
                const datesBinds = allSitesMode
                  ? [latestDate, latestDate, prevBind, prevBind]
                  : [siteCode, latestDate, latestDate, prevBind, prevBind];
                const { rows: dateRows } = await conn.query(datesSql, datesBinds);
                availableDates = (dateRows || []).map((r) => ({
                  stock_date: String(r.stock_date).slice(0, 10),
                  total_rows: Number(r.total_rows || 0),
                  in_stock_rows: Number(r.in_stock_rows || 0)
                }));

                const validDateSet = new Set(availableDates.map((d) => d.stock_date));
                if (requestedDate && validDateSet.has(requestedDate)) {
                  openingDate = requestedDate;
                } else if (prevMonthEndDate) {
                  openingDate = prevMonthEndDate;
                } else if (fallbackMonthStartDate) {
                  openingDate = fallbackMonthStartDate;
                } else {
                  openingDate = latestDate;
                }

                if (!allSitesMode) {
                  const res = await conn.query(`
                    WITH sap_agg AS (
                      SELECT
                        MIN(m.id) AS id,
                        UPPER(m.site) AS site_code,
                        MAX(m.site_name) AS site_name,
                        m.article AS item_code,
                        MAX(NULLIF(TRIM(m.article_desc), '')) AS article_desc,
                        MAX(NULLIF(TRIM(m.base_uom), '')) AS base_uom,
                        MAX(NULLIF(TRIM(m.merch_category_desc), '')) AS merch_category_desc,
                        MAX(NULLIF(TRIM(m.description_2), '')) AS description_2,
                        MAX(NULLIF(TRIM(m.material_group), '')) AS material_group,
                        STRING_AGG(DISTINCT NULLIF(TRIM(m.slinh), ''), ', ' ORDER BY NULLIF(TRIM(m.slinh), '')) AS warehouse_code,
                        MAX(NULLIF(TRIM(m.slinh_desc), '')) AS warehouse_name,
                        COALESCE(SUM(m.qty_unrestricted), 0)::numeric AS qty_unrestricted,
                        COALESCE(SUM(m.value_unrestricted), 0)::numeric AS value_unrestricted
                      FROM wms.mb52_stock_daily m
                      WHERE UPPER(m.site) = UPPER(?) AND m.stock_date = ?::date
                      GROUP BY UPPER(m.site), m.article
                    ),
                    sap_gr AS (
                      SELECT
                        m.material AS item_code,
                        COALESCE(SUM(m.quantity), 0)::numeric AS sap_receipt_qty,
                        COALESCE(SUM(COALESCE(m.amount_lc, 0)), 0)::numeric AS sap_receipt_amt,
                        MAX(NULLIF(TRIM(m.material_desc), '')) AS material_desc,
                        MAX(NULLIF(TRIM(m.entry_unit), '')) AS entry_unit,
                        MAX(NULLIF(TRIM(m.nganh_hang), '')) AS nganh_hang,
                        MAX(NULLIF(TRIM(m.nhom_hang), '')) AS nhom_hang
                      FROM mb51_material_docs m
                      WHERE UPPER(m.site) = UPPER(?)
                        AND SUBSTR(m.posting_date::text, 1, 7) = ?
                        AND m.mov_type IN ('101', '102')
                      GROUP BY m.material
                    ),
                    wms_gr AS (
                      SELECT
                        l.item_code,
                        COALESCE(SUM(l.qty), 0)::numeric AS wms_receipt_qty,
                        MAX(COALESCE(l.unit_price, 0))::numeric AS wms_unit_price
                      FROM fnb_stock_receipts r
                      INNER JOIN fnb_stock_receipt_lines l ON l.receipt_id = r.id
                      WHERE UPPER(r.site_code) = UPPER(?)
                        AND SUBSTR(CAST(r.receipt_date AS TEXT), 1, 7) = ?
                        AND NOT EXISTS (
                          SELECT 1
                          FROM mb51_material_docs m2
                          WHERE UPPER(m2.site) = UPPER(?)
                            AND m2.material = l.item_code
                            AND SUBSTR(m2.posting_date::text, 1, 7) = ?
                            AND m2.mov_type IN ('101', '102')
                            AND NULLIF(TRIM(r.invoice_no), '') IS NOT NULL
                            AND TRIM(m2.purch_order) = TRIM(r.invoice_no)
                        )
                      GROUP BY l.item_code
                    ),
                    receipt_agg AS (
                      SELECT
                        COALESCE(sg.item_code, wg.item_code) AS item_code,
                        (COALESCE(sg.sap_receipt_qty, 0) + COALESCE(wg.wms_receipt_qty, 0))::numeric AS receipt_qty,
                        sg.sap_receipt_qty,
                        sg.sap_receipt_amt,
                        wg.wms_unit_price,
                        sg.material_desc,
                        sg.entry_unit,
                        sg.nganh_hang,
                        sg.nhom_hang
                      FROM sap_gr sg
                      FULL OUTER JOIN wms_gr wg ON sg.item_code = wg.item_code
                    ),
                    merged AS (
                      SELECT
                        COALESCE(s.item_code, r.item_code) AS item_code,
                        s.id AS sap_id,
                        s.site_code,
                        s.site_name,
                        s.article_desc,
                        s.base_uom,
                        s.merch_category_desc,
                        s.description_2,
                        s.material_group,
                        s.warehouse_code,
                        s.warehouse_name,
                        COALESCE(s.qty_unrestricted, 0)::numeric AS opening_qty,
                        COALESCE(s.value_unrestricted, 0)::numeric AS opening_val,
                        COALESCE(r.receipt_qty, 0)::numeric AS receipt_qty,
                        r.sap_receipt_qty,
                        r.sap_receipt_amt,
                        r.wms_unit_price,
                        r.material_desc AS rec_desc,
                        r.entry_unit AS rec_unit,
                        r.nganh_hang AS rec_nganh,
                        r.nhom_hang AS rec_nhom
                      FROM sap_agg s
                      FULL OUTER JOIN receipt_agg r ON s.item_code = r.item_code
                    ),
                    dim_agg AS (
                      SELECT
                        material,
                        MAX(NULLIF(TRIM(material_desc), '')) AS material_desc,
                        MAX(NULLIF(TRIM(nganh_hang), '')) AS nganh_hang,
                        MAX(NULLIF(TRIM(nhom_hang), '')) AS nhom_hang,
                        MAX(NULLIF(TRIM(entry_unit), '')) AS entry_unit,
                        MAX(COALESCE(price, 0)) AS price
                      FROM dim_article_stock
                      WHERE UPPER(site) = UPPER(?)
                      GROUP BY material
                    ),
                    kk_agg AS (
                      SELECT DISTINCT ON (item_code)
                        item_code,
                        usage_t11,
                        closing_t11
                      FROM kiemke_tonkho
                      WHERE UPPER(site_code) = UPPER(?)
                      ORDER BY item_code, id DESC
                    )
                    SELECT
                      COALESCE(mg.sap_id, ROW_NUMBER() OVER (ORDER BY mg.item_code) + 900000000) AS id,
                      COALESCE(mg.site_code, UPPER(?)) AS site_code,
                      COALESCE(NULLIF(TRIM(mg.site_name), ''), b.name, COALESCE(mg.site_code, UPPER(?))) AS site_name,
                      mg.item_code,
                      COALESCE(mg.article_desc, mg.rec_desc, d.material_desc, mg.item_code) AS item_name,
                      COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, 'Chưa phân loại') AS nganh_hang,
                      COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, mg.material_group, 'Chưa phân loại') AS nhom_hang,
                      COALESCE(mg.base_uom, mg.rec_unit, d.entry_unit, '') AS unit,
                      CASE
                        WHEN ABS(mg.opening_qty) > 0.0001 AND ABS(mg.opening_val) > 0 THEN ROUND(ABS(mg.opening_val / mg.opening_qty)::numeric, 2)
                        WHEN ABS(COALESCE(mg.sap_receipt_qty, 0)) > 0.0001 AND ABS(COALESCE(mg.sap_receipt_amt, 0)) > 0 THEN ROUND(ABS(mg.sap_receipt_amt / mg.sap_receipt_qty)::numeric, 2)
                        WHEN COALESCE(mg.wms_unit_price, 0) > 0 THEN ROUND(mg.wms_unit_price::numeric, 2)
                        ELSE COALESCE(d.price, 0)
                      END AS price,
                      mg.opening_qty AS closing_t10,
                      mg.receipt_qty AS receipt_qty,
                      0::numeric AS closing_t9,
                      k.usage_t11,
                      k.closing_t11,
                      COALESCE(mg.warehouse_code, 'KHO') AS warehouse_code,
                      COALESCE(mg.warehouse_name, '') AS warehouse_name,
                      ?::text AS stock_date,
                      ?::text AS period_month
                    FROM merged mg
                    LEFT JOIN branches b ON UPPER(b.code) = COALESCE(mg.site_code, UPPER(?))
                    LEFT JOIN dim_agg d ON mg.item_code = d.material
                    LEFT JOIN kk_agg k ON mg.item_code = k.item_code
                    WHERE (
                      COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%vật tư tiêu hao%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%vat tu tieu hao%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%vtth%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%công cụ dụng cụ%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%cong cu dung cu%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%ccdc%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%vật tư tiêu hao%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%vtth%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%công cụ dụng cụ%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%ccdc%'
                    )
                    ORDER BY nhom_hang, mg.item_code
                  `, [
                    siteCode, openingDate,
                    siteCode, activeMonth,
                    siteCode, activeMonth, siteCode, activeMonth,
                    siteCode,
                    siteCode,
                    siteCode, siteCode,
                    openingDate, activeMonth,
                    siteCode
                  ]);
                  results = res.rows || [];
                } else {
                  const res = await conn.query(`
                    WITH sap_agg AS (
                      SELECT
                        MIN(m.id) AS id,
                        m.article AS item_code,
                        MAX(NULLIF(TRIM(m.article_desc), '')) AS article_desc,
                        MAX(NULLIF(TRIM(m.base_uom), '')) AS base_uom,
                        MAX(NULLIF(TRIM(m.merch_category_desc), '')) AS merch_category_desc,
                        MAX(NULLIF(TRIM(m.description_2), '')) AS description_2,
                        MAX(NULLIF(TRIM(m.material_group), '')) AS material_group,
                        STRING_AGG(DISTINCT NULLIF(TRIM(m.slinh), ''), ', ' ORDER BY NULLIF(TRIM(m.slinh), '')) AS warehouse_code,
                        COALESCE(SUM(m.qty_unrestricted), 0)::numeric AS qty_unrestricted,
                        COALESCE(SUM(m.value_unrestricted), 0)::numeric AS value_unrestricted
                      FROM wms.mb52_stock_daily m
                      WHERE m.stock_date = ?::date
                      GROUP BY m.article
                    ),
                    sap_gr AS (
                      SELECT
                        m.material AS item_code,
                        COALESCE(SUM(m.quantity), 0)::numeric AS sap_receipt_qty,
                        COALESCE(SUM(COALESCE(m.amount_lc, 0)), 0)::numeric AS sap_receipt_amt,
                        MAX(NULLIF(TRIM(m.material_desc), '')) AS material_desc,
                        MAX(NULLIF(TRIM(m.entry_unit), '')) AS entry_unit,
                        MAX(NULLIF(TRIM(m.nganh_hang), '')) AS nganh_hang,
                        MAX(NULLIF(TRIM(m.nhom_hang), '')) AS nhom_hang
                      FROM mb51_material_docs m
                      WHERE SUBSTR(m.posting_date::text, 1, 7) = ?
                        AND m.mov_type IN ('101', '102')
                      GROUP BY m.material
                    ),
                    wms_gr AS (
                      SELECT
                        l.item_code,
                        COALESCE(SUM(l.qty), 0)::numeric AS wms_receipt_qty,
                        MAX(COALESCE(l.unit_price, 0))::numeric AS wms_unit_price
                      FROM fnb_stock_receipts r
                      INNER JOIN fnb_stock_receipt_lines l ON l.receipt_id = r.id
                      WHERE SUBSTR(CAST(r.receipt_date AS TEXT), 1, 7) = ?
                        AND NOT EXISTS (
                          SELECT 1
                          FROM mb51_material_docs m2
                          WHERE UPPER(m2.site) = UPPER(r.site_code)
                            AND m2.material = l.item_code
                            AND SUBSTR(m2.posting_date::text, 1, 7) = ?
                            AND m2.mov_type IN ('101', '102')
                            AND NULLIF(TRIM(r.invoice_no), '') IS NOT NULL
                            AND TRIM(m2.purch_order) = TRIM(r.invoice_no)
                        )
                      GROUP BY l.item_code
                    ),
                    receipt_agg AS (
                      SELECT
                        COALESCE(sg.item_code, wg.item_code) AS item_code,
                        (COALESCE(sg.sap_receipt_qty, 0) + COALESCE(wg.wms_receipt_qty, 0))::numeric AS receipt_qty,
                        sg.sap_receipt_qty,
                        sg.sap_receipt_amt,
                        wg.wms_unit_price,
                        sg.material_desc,
                        sg.entry_unit,
                        sg.nganh_hang,
                        sg.nhom_hang
                      FROM sap_gr sg
                      FULL OUTER JOIN wms_gr wg ON sg.item_code = wg.item_code
                    ),
                    merged AS (
                      SELECT
                        COALESCE(s.item_code, r.item_code) AS item_code,
                        s.id AS sap_id,
                        s.article_desc,
                        s.base_uom,
                        s.merch_category_desc,
                        s.description_2,
                        s.material_group,
                        s.warehouse_code,
                        COALESCE(s.qty_unrestricted, 0)::numeric AS opening_qty,
                        COALESCE(s.value_unrestricted, 0)::numeric AS opening_val,
                        COALESCE(r.receipt_qty, 0)::numeric AS receipt_qty,
                        r.sap_receipt_qty,
                        r.sap_receipt_amt,
                        r.wms_unit_price,
                        r.material_desc AS rec_desc,
                        r.entry_unit AS rec_unit,
                        r.nganh_hang AS rec_nganh,
                        r.nhom_hang AS rec_nhom
                      FROM sap_agg s
                      FULL OUTER JOIN receipt_agg r ON s.item_code = r.item_code
                    ),
                    dim_agg AS (
                      SELECT
                        material,
                        MAX(NULLIF(TRIM(material_desc), '')) AS material_desc,
                        MAX(NULLIF(TRIM(nganh_hang), '')) AS nganh_hang,
                        MAX(NULLIF(TRIM(nhom_hang), '')) AS nhom_hang,
                        MAX(NULLIF(TRIM(entry_unit), '')) AS entry_unit,
                        MAX(COALESCE(price, 0)) AS price
                      FROM dim_article_stock
                      GROUP BY material
                    ),
                    kk_agg AS (
                      SELECT
                        item_code,
                        SUM(usage_t11) AS usage_t11,
                        SUM(closing_t11) AS closing_t11
                      FROM kiemke_tonkho
                      GROUP BY item_code
                    )
                    SELECT
                      COALESCE(mg.sap_id, ROW_NUMBER() OVER (ORDER BY mg.item_code) + 900000000) AS id,
                      'ALL' AS site_code,
                      'Tất cả điểm bán' AS site_name,
                      mg.item_code,
                      COALESCE(mg.article_desc, mg.rec_desc, d.material_desc, mg.item_code) AS item_name,
                      COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, 'Chưa phân loại') AS nganh_hang,
                      COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, mg.material_group, 'Chưa phân loại') AS nhom_hang,
                      COALESCE(mg.base_uom, mg.rec_unit, d.entry_unit, '') AS unit,
                      CASE
                        WHEN ABS(mg.opening_qty) > 0.0001 AND ABS(mg.opening_val) > 0 THEN ROUND(ABS(mg.opening_val / mg.opening_qty)::numeric, 2)
                        WHEN ABS(COALESCE(mg.sap_receipt_qty, 0)) > 0.0001 AND ABS(COALESCE(mg.sap_receipt_amt, 0)) > 0 THEN ROUND(ABS(mg.sap_receipt_amt / mg.sap_receipt_qty)::numeric, 2)
                        WHEN COALESCE(mg.wms_unit_price, 0) > 0 THEN ROUND(mg.wms_unit_price::numeric, 2)
                        ELSE COALESCE(d.price, 0)
                      END AS price,
                      mg.opening_qty AS closing_t10,
                      mg.receipt_qty AS receipt_qty,
                      0::numeric AS closing_t9,
                      k.usage_t11,
                      k.closing_t11,
                      COALESCE(mg.warehouse_code, 'KHO') AS warehouse_code,
                      'Toàn chuỗi' AS warehouse_name,
                      ?::text AS stock_date,
                      ?::text AS period_month
                    FROM merged mg
                    LEFT JOIN dim_agg d ON mg.item_code = d.material
                    LEFT JOIN kk_agg k ON mg.item_code = k.item_code
                    WHERE (
                      COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%vật tư tiêu hao%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%vat tu tieu hao%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%vtth%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%công cụ dụng cụ%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%cong cu dung cu%'
                      OR COALESCE(d.nganh_hang, mg.merch_category_desc, mg.description_2, mg.rec_nganh, mg.material_group, '') ILIKE '%ccdc%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%vật tư tiêu hao%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%vtth%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%công cụ dụng cụ%'
                      OR COALESCE(mg.merch_category_desc, mg.description_2, mg.rec_nhom, d.nhom_hang, '') ILIKE '%ccdc%'
                    )
                    ORDER BY nhom_hang, mg.item_code
                    LIMIT 2500
                  `, [openingDate, activeMonth, activeMonth, activeMonth, openingDate, activeMonth]);
                  results = res.rows || [];
                }
              }
            } catch (e) {
              console.warn('wms.mb52_stock_daily audit query failed, falling back:', e.message);
            }
          }

          // 2. Fallback to dim_article_stock if wms.mb52_stock_daily returned no rows
          if (!results.length) {
            dataSource = 'dim_article_stock';
            try {
              if (!allSitesMode) {
                const res = await conn.query(`
                  SELECT 
                    d.id,
                    d.site as site_code,
                    COALESCE(d.site_name, b.name, d.site) as site_name,
                    d.material as item_code,
                    d.material_desc as item_name,
                    COALESCE(d.nganh_hang, 'Chưa phân loại') as nganh_hang,
                    COALESCE(d.nhom_hang, 'Chưa phân loại') as nhom_hang,
                    d.entry_unit as unit,
                    COALESCE(d.price, 0) as price,
                    COALESCE(k.closing_t10, bal.book_qty, 0) as closing_t10,
                    COALESCE(bal.receipt_qty, 0) as receipt_qty,
                    COALESCE(k.closing_t9, bal.opening_qty, 0) as closing_t9,
                    k.usage_t11,
                    k.closing_t11,
                    COALESCE(k.warehouse_code, 'KHO') as warehouse_code,
                    k.warehouse_name
                  FROM dim_article_stock d
                  LEFT JOIN branches b ON d.site = b.code
                  LEFT JOIN kiemke_tonkho k ON d.site = k.site_code AND d.material = k.item_code
                  LEFT JOIN fnb_stock_balances bal ON d.site = bal.site_code AND d.material = bal.item_code
                  WHERE UPPER(d.site) = UPPER(?)
                  ORDER BY d.nhom_hang, d.material
                `, [siteCode]);
                results = res.rows || [];
              } else {
                const res = await conn.query(`
                  SELECT 
                    MIN(d.id) as id,
                    'ALL' as site_code,
                    'Tất cả điểm bán' as site_name,
                    d.material as item_code,
                    MAX(d.material_desc) as item_name,
                    COALESCE(MAX(d.nganh_hang), 'Chưa phân loại') as nganh_hang,
                    COALESCE(MAX(d.nhom_hang), 'Chưa phân loại') as nhom_hang,
                    MAX(d.entry_unit) as unit,
                    COALESCE(MAX(d.price), 0) as price,
                    COALESCE(SUM(COALESCE(k.closing_t10, bal.book_qty, 0)), 0) as closing_t10,
                    COALESCE(SUM(COALESCE(bal.receipt_qty, 0)), 0) as receipt_qty,
                    COALESCE(SUM(COALESCE(k.closing_t9, bal.opening_qty, 0)), 0) as closing_t9,
                    SUM(k.usage_t11) as usage_t11,
                    SUM(k.closing_t11) as closing_t11,
                    COALESCE(MAX(k.warehouse_code), 'KHO') as warehouse_code,
                    'Toàn chuỗi' as warehouse_name
                  FROM dim_article_stock d
                  LEFT JOIN kiemke_tonkho k ON d.site = k.site_code AND d.material = k.item_code
                  LEFT JOIN fnb_stock_balances bal ON d.site = bal.site_code AND d.material = bal.item_code
                  GROUP BY d.material
                  ORDER BY nhom_hang, d.material
                  LIMIT 1500
                `);
                results = res.rows || [];
              }
            } catch (e) {
              console.warn('dim_article_stock audit query failed:', e.message);
            }
          }

          // 3. Final fallback to kiemke_tonkho if both tables have no rows
          if (!results.length) {
            dataSource = 'kiemke_tonkho';
            let query = `SELECT * FROM kiemke_tonkho`;
            const bindings = [];
            if (!allSitesMode) {
              query += ` WHERE site_code = ? OR site_name = ? OR full_site_name LIKE ?`;
              bindings.push(siteCode, site, `%${siteCode}%`);
            }
            query += ` ORDER BY item_code LIMIT 1000`;
            try {
              const res = await conn.query(query, bindings);
              results = res.rows || [];
            } catch (e) {}
          }

          // 4. Đồng bộ số Tồn thực tế đã lưu gần nhất trong kỳ (PERIODIC) từ fnb_stock_counts -> Lập phiếu kiểm kê
          if (!allSitesMode && results.length && activeMonth) {
            try {
              const { rows: periodLines } = await conn.query(`
                SELECT l.item_code, l.count_qty, l.note
                FROM fnb_stock_counts c
                INNER JOIN fnb_stock_count_lines l ON l.count_id = c.id
                WHERE UPPER(c.site_code) = UPPER(?)
                  AND c.count_type = 'PERIODIC'
                  AND (c.notes LIKE ? OR SUBSTR(CAST(c.count_date AS TEXT), 1, 7) = ?)
                ORDER BY c.id DESC, l.id DESC
              `, [siteCode, `%${activeMonth}%`, activeMonth]);
              if (periodLines && periodLines.length) {
                const actualMap = new Map();
                for (const pl of periodLines) {
                  const code = String(pl.item_code || '').trim();
                  if (code && !actualMap.has(code)) {
                    actualMap.set(code, {
                      actual_closing: Number(pl.count_qty),
                      note: String(pl.note || '').trim()
                    });
                  }
                }
                for (const row of results) {
                  const code = String(row.item_code || '').trim();
                  const found = actualMap.get(code);
                  if (found && Number.isFinite(found.actual_closing)) {
                    row.actual_closing = found.actual_closing;
                    if (found.note) row.saved_note = found.note;
                  }
                }
              }
            } catch (e) {
              console.warn('period_actual enrichment skipped:', e?.message || e);
            }
          }
          });

          // Enforce VTTH & CCDC category filter across all sources (including fallback tables)
          const isVtthOrCcdcRow = (row) => {
            const hay = [row?.nganh_hang, row?.nhom_hang, row?.material_type]
              .filter(Boolean)
              .join(' | ')
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/đ/g, 'd');
            return (
              hay.includes('vat tu tieu hao') ||
              hay.includes('vtth') ||
              hay.includes('cong cu dung cu') ||
              hay.includes('ccdc')
            );
          };
          results = (results || []).filter(isVtthOrCcdcRow);

          // Metadata for frontend filters
          const nganhSet = new Set();
          const nhomSet = new Set();
          for (const r of results) {
            if (r.nganh_hang && r.nganh_hang !== 'Chưa phân loại') nganhSet.add(r.nganh_hang);
            if (r.nhom_hang && r.nhom_hang !== 'Chưa phân loại') nhomSet.add(r.nhom_hang);
          }
          const meta = {
            site_code: allSitesMode ? 'ALL' : siteCode,
            source: dataSource,
            period_month: activeMonth,
            opening_date: openingDate,
            active_date: openingDate,
            prev_month_end_date: prevMonthEndDate,
            latest_date: latestDate,
            available_dates: availableDates,
            nganh_hang: Array.from(nganhSet).sort(),
            nhom_hang: Array.from(nhomSet).sort(),
            total: results.length
          };

          const auditPayload = { success: true, data: results, meta };
          return createCachedResponse(auditPayload, 45, corsHeaders, isNoCache, url, request, ctx);
        }
        if (request.method === 'POST') {
          try {
            const body = await request.json();
            const rawItems = Array.isArray(body?.items) ? body.items : [];
            if (!rawItems.length) {
              return new Response(JSON.stringify({ success: false, error: 'Không có dữ liệu mặt hàng để lưu!' }), { headers: corsHeaders, status: 400 });
            }

            const countDateRaw = String(body?.count_date || '').trim();
            const validCountDate = /^\d{4}-\d{2}-\d{2}$/.test(countDateRaw)
              ? countDateRaw
              : new Date().toISOString().split('T')[0];
            const monthPeriod = String(body?.month_period || '').trim();
            const rawNotes = String(body?.notes || '').trim();
            const slipNotes = rawNotes
              ? (monthPeriod && !rawNotes.includes(monthPeriod) ? `${rawNotes} [Kỳ ${monthPeriod}]` : rawNotes)
              : (monthPeriod ? `Kiểm kê tồn kho kỳ ${monthPeriod}` : 'Kiểm kê tồn kho kỳ');
            const rawCreatedBy = String(body?.created_by || '').trim();
            const isGenericCreator = !rawCreatedBy || ['nhân sự kho', 'bếp trưởng', 'thủ kho'].includes(rawCreatedBy.toLowerCase());
            let createdBy = rawCreatedBy;
            if (isGenericCreator) {
              const caller = await getCallerPermissions(env, request).catch(() => null);
              const cName = String(caller?.user?.full_name || '').trim();
              const cEmail = String(caller?.user?.email || '').trim();
              if (cName && cEmail && cName.toLowerCase() !== cEmail.toLowerCase()) {
                createdBy = `${cName} (${cEmail})`;
              } else if (cName || cEmail) {
                createdBy = cName || cEmail;
              } else {
                createdBy = rawCreatedBy || 'Nhân sự kho';
              }
            }

            // Chuẩn hóa và khử trùng theo (site_code, item_code), chặn lưu chế độ ALL
            const dedupMap = new Map();
            let hasAllSite = false;
            for (const it of rawItems) {
              const rawSite = String(it?.site_code || '').trim();
              if (isAllSites(rawSite)) {
                hasAllSite = true;
                continue;
              }
              const siteCode = extractSiteCode(rawSite);
              const itemCode = String(it?.item_code || '').trim();
              if (!siteCode || !itemCode) continue;

              const opening = Number(it?.opening);
              const receiptQty = Number(it?.receipt_qty);
              const usage = Number(it?.usage);
              const bookClosingRaw = it?.book_closing !== undefined && it?.book_closing !== null ? Number(it.book_closing) : NaN;
              const actualClosingRaw = it?.actual_closing !== undefined && it?.actual_closing !== null ? Number(it.actual_closing) : NaN;
              const closing = it?.closing !== undefined && it?.closing !== null ? Number(it.closing) : NaN;
              const price = Number(it?.price);
              const safeOpening = Number.isFinite(opening) ? opening : 0;
              const safeReceipt = Number.isFinite(receiptQty) ? receiptQty : 0;
              const safeUsage = Number.isFinite(usage) ? usage : 0;
              const safeBookClosing = Number.isFinite(bookClosingRaw) ? bookClosingRaw : (safeOpening + safeReceipt - safeUsage);
              const safeClosing = Number.isFinite(actualClosingRaw)
                ? actualClosingRaw
                : (Number.isFinite(closing) ? closing : safeBookClosing);
              const safePrice = Number.isFinite(price) ? price : 0;

              dedupMap.set(`${siteCode}::${itemCode}`, {
                site_code: siteCode,
                item_code: itemCode,
                item_name: String(it?.item_name || ''),
                unit: String(it?.unit || ''),
                opening: safeOpening,
                receipt_qty: safeReceipt,
                usage: safeUsage,
                book_closing: safeBookClosing,
                closing: safeClosing,
                price: safePrice,
                note: String(it?.note || '').trim()
              });
            }

            const validItems = Array.from(dedupMap.values());
            if (!validItems.length) {
              const msg = hasAllSite
                ? 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi lưu kiểm kê!'
                : 'Không có mặt hàng hợp lệ để lưu kiểm kê!';
              return new Response(JSON.stringify({ success: false, error: msg }), { headers: corsHeaders, status: 400 });
            }

            const distinctSites = Array.from(new Set(validItems.map((x) => x.site_code)));
            const isPgBackend = db.isPg(env);
            const createdSlips = [];

            await db.withTransaction(env, async (tx) => {
              // 1. Lấy danh sách dòng đã có theo từng site (chỉ 1 query/site thay vì N query)
              const existingMap = new Map();
              for (const sc of distinctSites) {
                const { rows } = await tx.query(
                  `SELECT id, UPPER(site_code) as site_code, item_code FROM kiemke_tonkho WHERE UPPER(site_code) = UPPER(?) ORDER BY id DESC`,
                  [sc]
                );
                for (const r of (rows || [])) {
                  const key = `${String(r.site_code || '').toUpperCase()}::${String(r.item_code || '').trim()}`;
                  if (!existingMap.has(key)) {
                    existingMap.set(key, r.id);
                  }
                }
              }

              const toUpdate = [];
              const toInsert = [];
              for (const item of validItems) {
                const key = `${item.site_code}::${item.item_code}`;
                const existingId = existingMap.get(key);
                if (existingId !== undefined && existingId !== null) {
                  toUpdate.push({ ...item, existingId });
                } else {
                  toInsert.push(item);
                }
              }

              if (isPgBackend) {
                const CHUNK_SIZE = 100;
                for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
                  const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
                  const placeholders = chunk.map(() => '(?::bigint, ?::numeric, ?::numeric)').join(', ');
                  const params = [];
                  for (const row of chunk) {
                    params.push(row.existingId, row.usage, row.closing);
                  }
                  await tx.exec(
                    `UPDATE kiemke_tonkho AS k SET usage_t11 = v.usage_t11, closing_t11 = v.closing_t11 FROM (VALUES ${placeholders}) AS v(id, usage_t11, closing_t11) WHERE k.id = v.id`,
                    params
                  );
                }
                for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
                  const chunk = toInsert.slice(i, i + CHUNK_SIZE);
                  const placeholders = chunk.map(() => '(?, ?, ?, ?, ?::numeric, ?::numeric, ?::numeric)').join(', ');
                  const params = [];
                  for (const row of chunk) {
                    params.push(row.site_code, row.item_code, row.item_name, row.unit, row.opening, row.usage, row.closing);
                  }
                  await tx.exec(
                    `INSERT INTO kiemke_tonkho (site_code, item_code, item_name, unit, closing_t10, usage_t11, closing_t11) VALUES ${placeholders}`,
                    params
                  );
                }
              } else {
                for (const row of toUpdate) {
                  await tx.exec(
                    `UPDATE kiemke_tonkho SET usage_t11 = ?, closing_t11 = ? WHERE id = ?`,
                    [row.usage, row.closing, row.existingId]
                  );
                }
                for (const row of toInsert) {
                  await tx.exec(
                    `INSERT INTO kiemke_tonkho (site_code, item_code, item_name, unit, closing_t10, usage_t11, closing_t11) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [row.site_code, row.item_code, row.item_name, row.unit, row.opening, row.usage, row.closing]
                  );
                }
              }

              // 2. Tạo phiếu kiểm kê định kỳ trong fnb_stock_counts & fnb_stock_count_lines cho từng site
              for (const sc of distinctSites) {
                const siteItems = validItems.filter((x) => x.site_code === sc);
                if (!siteItems.length) continue;

                const randSuffix = Math.floor(1000 + Math.random() * 9000);
                const countCode = `KK-${validCountDate.replace(/-/g, '')}-${sc}-${randSuffix}`;

                let matchedItems = 0;
                let diffItems = 0;
                let totalDiffVal = 0;
                const lineRows = siteItems.map((row) => {
                  const bookQty = Number.isFinite(row.book_closing)
                    ? row.book_closing
                    : (row.opening + (row.receipt_qty || 0) - (row.usage || 0));
                  const countQty = row.closing;
                  const diffQty = countQty - bookQty;
                  const unitPrice = row.price;
                  const diffVal = diffQty * unitPrice;
                  if (Math.abs(diffQty) < 0.001) matchedItems++;
                  else diffItems++;
                  totalDiffVal += diffVal;
                  return {
                    item_code: row.item_code,
                    book_qty: bookQty,
                    count_qty: countQty,
                    diff_qty: diffQty,
                    unit_price: unitPrice,
                    diff_val: diffVal,
                    note: row.note
                  };
                });

                const insertedHeader = await tx.queryOne(
                  `INSERT INTO fnb_stock_counts (count_code, site_code, count_date, count_type, total_items, matched_items, diff_items, total_diff_val, notes, created_by)
                   VALUES (?, ?, ?, 'PERIODIC', ?, ?, ?, ?, ?, ?) RETURNING id`,
                  [countCode, sc, validCountDate, lineRows.length, matchedItems, diffItems, totalDiffVal, slipNotes, createdBy]
                );
                const countId = insertedHeader?.id;

                if (countId) {
                  if (isPgBackend) {
                    const CHUNK_SIZE = 100;
                    for (let i = 0; i < lineRows.length; i += CHUNK_SIZE) {
                      const chunk = lineRows.slice(i, i + CHUNK_SIZE);
                      const placeholders = chunk.map(() => '(?::bigint, ?, ?::numeric, ?::numeric, ?::numeric, ?::numeric, ?::numeric, ?)').join(', ');
                      const params = [];
                      for (const lr of chunk) {
                        params.push(countId, lr.item_code, lr.book_qty, lr.count_qty, lr.diff_qty, lr.unit_price, lr.diff_val, lr.note);
                      }
                      await tx.exec(
                        `INSERT INTO fnb_stock_count_lines (count_id, item_code, book_qty, count_qty, diff_qty, unit_price, diff_val, note) VALUES ${placeholders}`,
                        params
                      );
                    }
                  } else {
                    for (const lr of lineRows) {
                      await tx.exec(
                        `INSERT INTO fnb_stock_count_lines (count_id, item_code, book_qty, count_qty, diff_qty, unit_price, diff_val, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                        [countId, lr.item_code, lr.book_qty, lr.count_qty, lr.diff_qty, lr.unit_price, lr.diff_val, lr.note]
                      );
                    }
                  }

                  for (const lr of lineRows) {
                    await tx.exec(
                      `UPDATE fnb_stock_balances SET last_count_qty = ?, last_count_date = ? WHERE item_code = ? AND site_code = ?`,
                      [lr.count_qty, validCountDate, lr.item_code, sc]
                    );
                  }

                  createdSlips.push({
                    count_id: countId,
                    count_code: countCode,
                    site_code: sc,
                    total_items: lineRows.length,
                    diff_items: diffItems,
                    total_diff_val: totalDiffVal
                  });
                }
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/inventory-audit');
            invalidateMemoryCache('/api/wh');

            const primarySlip = createdSlips[0] || null;
            if (primarySlip) {
              await writeAuditLog(env, request, {
                userEmail: createdBy,
                action: 'CREATE',
                entityType: 'COUNT',
                entityId: primarySlip.count_id,
                docCode: primarySlip.count_code,
                siteCode: primarySlip.site_code,
                summary: `Lưu kiểm kê kỳ ${primarySlip.count_code} (${primarySlip.total_items} mã, chênh lệch ${Math.round(primarySlip.total_diff_val).toLocaleString('vi-VN')} đ)`,
                newData: { count_date: validCountDate, count_type: 'PERIODIC', notes: slipNotes, items_count: primarySlip.total_items }
              });
            }

            return new Response(JSON.stringify({
              success: true,
              saved: validItems.length,
              data: primarySlip
                ? {
                    count_code: primarySlip.count_code,
                    count_id: primarySlip.count_id,
                    total_diff_val: primarySlip.total_diff_val
                  }
                : null
            }), { headers: corsHeaders });
          } catch (err) {
            console.error('POST /api/inventory-audit error:', err);
            return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi lưu kiểm kê' }), { headers: corsHeaders, status: 500 });
          }
        }
      }

      // 2.10a Helper: Đảm bảo bảng chấm công ca bếp & bảng lương nhân sự tồn tại
      async function ensureLaborTables(envRef) {
        if (_laborTablesEnsured) return;
        const isPgBackend = db.isPg(envRef);
        const idCol = isPgBackend ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
        const numCol = (p, s) => (isPgBackend ? `NUMERIC(${p},${s})` : 'REAL');
        const tsCol = isPgBackend ? 'TIMESTAMPTZ DEFAULT NOW()' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
        await db.withClient(envRef, async (conn) => {
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS catering_staff_attendance (
              id ${idCol},
              report_id TEXT NOT NULL,
              site_code TEXT NOT NULL,
              report_date TEXT NOT NULL,
              shift_code TEXT DEFAULT 'CA_HC',
              emp_code TEXT NOT NULL,
              full_name TEXT NOT NULL,
              job_title TEXT,
              work_days ${numCol(6, 2)} DEFAULT 0,
              ot_hours ${numCol(6, 2)} DEFAULT 0,
              created_at ${tsCol}
            )
          `).catch(() => {});
          await conn.exec(`CREATE INDEX IF NOT EXISTS idx_catering_att_date_site ON catering_staff_attendance(report_date, site_code)`).catch(() => {});
          await conn.exec(`CREATE INDEX IF NOT EXISTS idx_catering_att_report ON catering_staff_attendance(report_id)`).catch(() => {});
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS hr_employee_salaries (
              id ${idCol},
              emp_code TEXT UNIQUE NOT NULL,
              base_monthly_salary ${numCol(18, 2)} DEFAULT 0,
              standard_work_days ${numCol(6, 2)} DEFAULT 26,
              daily_rate ${numCol(18, 2)} DEFAULT 0,
              ot_hourly_rate ${numCol(18, 2)} DEFAULT 0,
              allowance_daily ${numCol(18, 2)} DEFAULT 0,
              notes TEXT,
              updated_by TEXT,
              updated_at ${tsCol}
            )
          `).catch(() => {});
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS hr_employee_salary_monthly (
              emp_code TEXT NOT NULL,
              salary_month TEXT NOT NULL,
              base_monthly_salary ${numCol(18, 2)} DEFAULT 0,
              standard_work_days ${numCol(6, 2)} DEFAULT 26,
              daily_rate ${numCol(18, 2)} DEFAULT 0,
              ot_hourly_rate ${numCol(18, 2)} DEFAULT 0,
              allowance_daily ${numCol(18, 2)} DEFAULT 0,
              notes TEXT,
              updated_by TEXT,
              updated_at ${tsCol},
              PRIMARY KEY (emp_code, salary_month)
            )
          `).catch(() => {});
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS hr_employee_salary_history (
              id ${idCol},
              emp_code TEXT NOT NULL,
              full_name TEXT DEFAULT '',
              salary_month TEXT NOT NULL,
              old_base_salary ${numCol(18, 2)} DEFAULT 0,
              new_base_salary ${numCol(18, 2)} DEFAULT 0,
              old_daily_rate ${numCol(18, 2)} DEFAULT 0,
              new_daily_rate ${numCol(18, 2)} DEFAULT 0,
              old_ot_rate ${numCol(18, 2)} DEFAULT 0,
              new_ot_rate ${numCol(18, 2)} DEFAULT 0,
              old_allowance ${numCol(18, 2)} DEFAULT 0,
              new_allowance ${numCol(18, 2)} DEFAULT 0,
              change_source TEXT DEFAULT 'MANUAL',
              change_note TEXT DEFAULT '',
              changed_by TEXT DEFAULT '',
              changed_at ${tsCol}
            )
          `).catch(() => {});
          await conn.exec(`CREATE INDEX IF NOT EXISTS idx_hr_sal_hist_emp_month ON hr_employee_salary_history(emp_code, salary_month)`).catch(() => {});
        }).catch(() => {});
        _laborTablesEnsured = true;
      }

      function matchHrWorkLocationToSite(workLocation, targetSiteCode, siteFullName) {
        const codeUpper = String(targetSiteCode || '').trim().toUpperCase();
        if (!codeUpper || codeUpper === 'ALL') return true;
        const loc = String(workLocation || '').toLowerCase().trim();
        if (!loc) return false;
        if (loc.includes(codeUpper.toLowerCase())) return true;
        const rawFull = String(siteFullName || '').toLowerCase().trim();
        const stripped = rawFull
          .replace(/^[a-z]\d{3}\s*-\s*/i, '')
          .replace(/^(mn|mb)\s+a\.?kitchen\s*-\s*/i, '')
          .trim();
        if (stripped && (loc.includes(stripped) || stripped.includes(loc))) return true;
        const noSitePrefix = stripped.replace(/^site\s+/i, '').trim();
        const locNoPrefix = loc.replace(/^(site|hub)\s+/i, '').trim();
        if (noSitePrefix && locNoPrefix && (locNoPrefix.includes(noSitePrefix) || noSitePrefix.includes(locNoPrefix))) return true;
        return false;
      }

      // 2.10b GET /api/report/staff - Lấy danh sách nhân viên từ QLNS của site để chấm công báo cáo ca (KHÔNG trả thông tin lương)
      if (pathname === '/api/report/staff' && request.method === 'GET') {
        const auth = await requireCallerPermission(env, request, ['portal-baocao', 'hr-employees'], 'view', 'Bạn không có quyền truy cập danh sách nhân sự báo cáo ca');
        if (!auth.ok) return auth.response;

        const caller = auth.caller;
        const requestedSiteRaw = searchParams.get('site') || '';
        let siteCode = extractSiteCode(requestedSiteRaw);
        const userAssigned = caller?.user?.assigned_site ? extractSiteCode(caller.user.assigned_site) : '';
        if (!caller.isMaster && caller.user.role_code !== 'ADMIN' && userAssigned && userAssigned !== 'ALL') {
          siteCode = userAssigned;
        }
        if (!siteCode || siteCode === 'ALL') {
          return new Response(JSON.stringify({ success: true, data: [], siteCode: siteCode || 'ALL' }), { headers: corsHeaders });
        }

        try {
          let siteFullName = '';
          const siteRow = await db.queryOne(env, `SELECT site_code, site_name, name FROM sites WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [siteCode]).catch(() => null);
          if (siteRow) {
            siteFullName = siteRow.site_name || siteRow.name || '';
          } else {
            const fb = MASTER_14_SITES_FALLBACK.find(s => s.code.toUpperCase() === siteCode.toUpperCase());
            if (fb) siteFullName = fb.name;
          }

          const { rows: empRows } = await db.query(env, `
            SELECT id, emp_code, full_name, job_title, work_location, emp_type,
                   COALESCE(NULLIF(status, ''), 'Đang làm việc') as status
            FROM hr_employees
            WHERE COALESCE(NULLIF(status, ''), 'Đang làm việc') <> 'Đã nghỉ'
            ORDER BY full_name ASC
          `).catch(() => ({ rows: [] }));

          const matched = (empRows || [])
            .filter(e => matchHrWorkLocationToSite(e.work_location, siteCode, siteFullName))
            .map(e => ({
              id: e.id,
              emp_code: e.emp_code,
              full_name: e.full_name,
              job_title: e.job_title || '',
              work_location: e.work_location || '',
              emp_type: e.emp_type || 'Fulltime'
            }));

          return new Response(JSON.stringify({
            success: true,
            siteCode,
            siteName: siteFullName || siteCode,
            data: matched
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // 2.10 GET & POST /api/report & /api/daily-report
      async function ensureDailyCateringReportColumns(envRef) {
        if (db.isPg(envRef)) {
          await db.exec(envRef, `ALTER TABLE daily_catering_reports ADD COLUMN IF NOT EXISTS hub_sample_meals bigint DEFAULT 0`).catch(() => {});
          await db.exec(envRef, `ALTER TABLE daily_catering_reports ADD COLUMN IF NOT EXISTS support_team_meals bigint DEFAULT 0`).catch(() => {});
        } else {
          await db.exec(envRef, `ALTER TABLE daily_catering_reports ADD COLUMN hub_sample_meals INTEGER DEFAULT 0`).catch(() => {});
          await db.exec(envRef, `ALTER TABLE daily_catering_reports ADD COLUMN support_team_meals INTEGER DEFAULT 0`).catch(() => {});
        }
      }

      // 2.10c GET & POST /api/report/site-defaults - Lưu & tự điền Thông tin Khách hàng & Người báo cáo theo từng Site
      async function readBcSiteDefaultsMap(envRef) {
        const row = await db.queryOne(envRef, `SELECT setting_value FROM system_settings WHERE setting_key = 'bc_site_defaults_json' LIMIT 1`).catch(() => null);
        if (!row?.setting_value) return {};
        try {
          const parsed = JSON.parse(String(row.setting_value));
          return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
          return {};
        }
      }

      async function saveBcSiteDefaultsEntry(envRef, siteCodeRaw, patch, updatedBy) {
        const sc = extractSiteCode(siteCodeRaw || '').toUpperCase();
        if (!sc || sc === 'ALL') return null;
        const map = await readBcSiteDefaultsMap(envRef);
        const prev = (map[sc] && typeof map[sc] === 'object') ? map[sc] : {};
        const nextEntry = {
          ...prev,
          customerName: patch.customerName !== undefined ? String(patch.customerName || '').trim().slice(0, 160) : (prev.customerName || ''),
          customerTitle: patch.customerTitle !== undefined ? String(patch.customerTitle || '').trim().slice(0, 160) : (prev.customerTitle || ''),
          reporterSel: patch.reporterSel !== undefined ? String(patch.reporterSel || '').trim().slice(0, 120) : (prev.reporterSel || ''),
          reporterOther: patch.reporterOther !== undefined ? String(patch.reporterOther || '').trim().slice(0, 120) : (prev.reporterOther || ''),
          reporterName: patch.reporterName !== undefined ? String(patch.reporterName || '').trim().slice(0, 120) : (prev.reporterName || ''),
          updatedBy: String(updatedBy || '').slice(0, 120),
          updatedAt: new Date().toISOString()
        };
        map[sc] = nextEntry;
        const nowIso = new Date().toISOString();
        await db.exec(envRef, `
          INSERT INTO system_settings (setting_key, setting_value, updated_by, updated_at)
          VALUES ('bc_site_defaults_json', ?, ?, ?)
          ON CONFLICT(setting_key) DO UPDATE SET
            setting_value = excluded.setting_value,
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at
        `, [JSON.stringify(map), String(updatedBy || 'User').slice(0, 120), nowIso]);
        return nextEntry;
      }

      if (pathname === '/api/report/site-defaults' && request.method === 'GET') {
        try {
          const siteParam = searchParams.get('site') || searchParams.get('branch') || '';
          const map = await readBcSiteDefaultsMap(env);
          if (siteParam && !isAllSites(siteParam)) {
            const sc = extractSiteCode(siteParam).toUpperCase();
            return new Response(JSON.stringify({ success: true, siteCode: sc, data: map[sc] || null }), { headers: corsHeaders });
          }
          return new Response(JSON.stringify({ success: true, data: map }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/report/site-defaults' && request.method === 'POST') {
        try {
          const caller = await getCallerPermissions(env, request).catch(() => null);
          const body = await request.json().catch(() => ({}));
          const sc = extractSiteCode(body.siteCode || body.site || '').toUpperCase();
          if (!sc || sc === 'ALL') {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã Site hợp lệ' }), { status: 400, headers: corsHeaders });
          }
          const updatedBy = caller?.user?.email || caller?.user?.full_name || request.headers.get('X-User-Email') || 'User';
          const saved = await saveBcSiteDefaultsEntry(env, sc, body, updatedBy);
          return new Response(JSON.stringify({ success: true, siteCode: sc, data: saved }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if ((pathname === '/api/report' || pathname === '/api/daily-report') && request.method === 'GET') {
        if (!db.isPg(env)) {
          await ensureDailyCateringReportColumns(env);
        }
        const branch = searchParams.get('branch') || searchParams.get('site') || 'ALL';
        let query = `
          SELECT r.*, b.name as branch_name, b.code as branch_code
          FROM daily_catering_reports r
          LEFT JOIN branches b ON r.branch_id = b.id
        `;
        let bindings = [];
        if (!isAllSites(branch)) {
          const cleanCode = extractSiteCode(branch);
          query += ` WHERE UPPER(b.code) = UPPER(?) OR UPPER(r.branch_id) = UPPER(?) `;
          bindings.push(cleanCode, cleanCode);
        }
        query += ` ORDER BY r.report_date DESC, r.created_at DESC LIMIT 100`;
        const { rows: results } = await db.query(env, query, bindings);
        return new Response(JSON.stringify({ success: true, data: results }), { headers: corsHeaders });
      }

      // PUT /api/report/:id - Cập nhật báo cáo suất ăn đã gửi
      if (
        (pathname.startsWith('/api/report/') && !pathname.startsWith('/api/report/staff') && !pathname.startsWith('/api/report/site-defaults')) &&
        request.method === 'PUT'
      ) {
        const auth = await requireCallerPermission(env, request, ['portal-baocao'], ['edit'], 'Bạn không có quyền sửa báo cáo suất ăn');
        if (!auth.ok) return auth.response;
        try {
          const reportId = decodeURIComponent(pathname.slice('/api/report/'.length)).trim();
          if (!reportId) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã báo cáo cần cập nhật' }), { status: 400, headers: corsHeaders });
          }
          const existing = await db.queryOne(env, `
            SELECT r.id, r.branch_id, b.code as branch_code
            FROM daily_catering_reports r
            LEFT JOIN branches b ON r.branch_id = b.id
            WHERE r.id = ? LIMIT 1
          `, [reportId]);
          if (!existing) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy báo cáo suất ăn cần sửa' }), { status: 404, headers: corsHeaders });
          }
          const canAllSites = Boolean(
            auth.caller?.isMaster ||
            auth.caller?.user?.role_code === 'ADMIN' ||
            auth.caller?.permissions?.['all_sites']?.canView ||
            auth.caller?.permissions?.['switch_site']?.canView
          );
          const callerSite = extractSiteCode(auth.caller?.user?.assigned_site || '').toUpperCase();
          const rowSite = extractSiteCode(existing.branch_code || existing.branch_id || '').toUpperCase();
          if (!canAllSites && callerSite && callerSite !== 'ALL' && rowSite && callerSite !== rowSite) {
            return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền sửa báo cáo của site ${callerSite}` }), { status: 403, headers: corsHeaders });
          }

          const body = await request.json();
          const {
            reportDate, reporterName,
            plannedMeals, actualMeals, wastedMeals, hubSampleMeals, supportTeamMeals,
            staffActual, staffStandard,
            foodQualityNote, feedback, extraCost,
            staffAttendance, reportData
          } = body;
          const parsedReportData = typeof reportData === 'object' && reportData !== null
            ? reportData
            : (() => { try { return JSON.parse(reportData || '{}'); } catch { return {}; } })();
          const cleanHubSampleMeals = Math.max(0, Number(hubSampleMeals ?? parsedReportData?.['Suất lưu mẫu tại HUB'] ?? 0) || 0);
          const cleanSupportTeamMeals = Math.max(0, Number(supportTeamMeals ?? parsedReportData?.['Suất ăn team hỗ trợ'] ?? 0) || 0);
          const attList = Array.isArray(staffAttendance) ? staffAttendance : [];
          const computedStaffActual = attList.length > 0
            ? attList.filter(a => (Number(a.work_days) || 0) > 0).length
            : (Number(staffActual) || 0);
          const computedStaffStandard = attList.length > 0
            ? attList.length
            : (Number(staffStandard) || 0);

          await db.exec(env, `
            UPDATE daily_catering_reports
            SET report_date = ?,
                planned_meals = ?,
                actual_meals = ?,
                wasted_meals = ?,
                hub_sample_meals = ?,
                support_team_meals = ?,
                staff_actual = ?,
                staff_standard = ?,
                food_quality_note = ?,
                customer_feedback = ?,
                extra_cost = ?,
                reporter_name = ?,
                report_data = ?
            WHERE id = ?
          `, [
            reportDate || formatDate(new Date()).slice(0, 10),
            Number(plannedMeals) || 0,
            Number(actualMeals) || 0,
            Number(wastedMeals) || 0,
            cleanHubSampleMeals,
            cleanSupportTeamMeals,
            computedStaffActual,
            computedStaffStandard,
            foodQualityNote || '',
            feedback || '',
            Number(extraCost) || 0,
            reporterName || 'Quản lý Site',
            JSON.stringify(parsedReportData),
            reportId
          ]);

          return new Response(JSON.stringify({ success: true, id: reportId, message: 'Đã cập nhật báo cáo suất ăn thành công!' }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // DELETE /api/report/:id - Xóa báo cáo suất ăn
      if (
        (pathname.startsWith('/api/report/') && !pathname.startsWith('/api/report/staff') && !pathname.startsWith('/api/report/site-defaults')) &&
        request.method === 'DELETE'
      ) {
        const auth = await requireCallerPermission(env, request, ['portal-baocao'], ['delete', 'edit'], 'Bạn không có quyền xóa báo cáo suất ăn');
        if (!auth.ok) return auth.response;
        try {
          const reportId = decodeURIComponent(pathname.slice('/api/report/'.length)).trim();
          if (!reportId) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã báo cáo cần xóa' }), { status: 400, headers: corsHeaders });
          }
          const existing = await db.queryOne(env, `
            SELECT r.id, r.branch_id, b.code as branch_code
            FROM daily_catering_reports r
            LEFT JOIN branches b ON r.branch_id = b.id
            WHERE r.id = ? LIMIT 1
          `, [reportId]);
          if (!existing) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy báo cáo suất ăn cần xóa' }), { status: 404, headers: corsHeaders });
          }
          const canAllSites = Boolean(
            auth.caller?.isMaster ||
            auth.caller?.user?.role_code === 'ADMIN' ||
            auth.caller?.permissions?.['all_sites']?.canView ||
            auth.caller?.permissions?.['switch_site']?.canView
          );
          const callerSite = extractSiteCode(auth.caller?.user?.assigned_site || '').toUpperCase();
          const rowSite = extractSiteCode(existing.branch_code || existing.branch_id || '').toUpperCase();
          if (!canAllSites && callerSite && callerSite !== 'ALL' && rowSite && callerSite !== rowSite) {
            return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền xóa báo cáo của site ${callerSite}` }), { status: 403, headers: corsHeaders });
          }

          await db.exec(env, `DELETE FROM daily_catering_reports WHERE id = ?`, [reportId]);
          return new Response(JSON.stringify({ success: true, id: reportId, message: 'Đã xóa báo cáo suất ăn thành công!' }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if ((pathname === '/api/report' || pathname === '/api/daily-report') && request.method === 'POST') {
        await ensureDailyCateringReportColumns(env);
        const body = await request.json();
        const {
          branchCode, site, reportDate, reporterName, shiftCode,
          plannedMeals, actualMeals, wastedMeals, hubSampleMeals, supportTeamMeals,
          staffActual, staffStandard,
          foodQualityNote, feedback, extraCost, images,
          staffAttendance, reportData
        } = body;
        const parsedReportData = typeof reportData === 'object' && reportData !== null
          ? reportData
          : (() => { try { return JSON.parse(reportData || '{}'); } catch { return {}; } })();
        const cleanHubSampleMeals = Math.max(0, Number(hubSampleMeals ?? parsedReportData?.['Suất lưu mẫu tại HUB'] ?? 0) || 0);
        const cleanSupportTeamMeals = Math.max(0, Number(supportTeamMeals ?? parsedReportData?.['Suất ăn team hỗ trợ'] ?? 0) || 0);
        const nowStr = formatDate(new Date());
        const id = 'RPT-' + Date.now();
        const siteCodeUpper = extractSiteCode(site || branchCode || 'k001').toUpperCase();
        const siteCode = siteCodeUpper.toLowerCase();
        const branchRow = await db.queryOne(env, `SELECT id FROM branches WHERE id = ? OR LOWER(code) = ? LIMIT 1`, [siteCode, siteCode]);
        const validBranchId = branchRow ? branchRow.id : 'k505';
        const imgLinkStr = Array.isArray(images) ? images.map(im => im.name || im.url).join(' , ') : (images || '');

        const attList = Array.isArray(staffAttendance) ? staffAttendance : [];
        const computedStaffActual = attList.length > 0
          ? attList.filter(a => (Number(a.work_days) || 0) > 0).length
          : (Number(staffActual) || 0);
        const computedStaffStandard = attList.length > 0
          ? attList.length
          : (Number(staffStandard) || 0);

        await db.exec(env, `
          INSERT INTO daily_catering_reports (
            id, branch_id, report_date, planned_meals, actual_meals, wasted_meals,
            hub_sample_meals, support_team_meals,
            staff_actual, staff_standard, food_quality_note, customer_feedback, extra_cost,
            created_at, reporter_name, report_data, images_link
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          id, validBranchId, reportDate || nowStr.slice(0, 10),
          Number(plannedMeals) || 0, Number(actualMeals) || 0, Number(wastedMeals) || 0,
          cleanHubSampleMeals, cleanSupportTeamMeals,
          computedStaffActual, computedStaffStandard,
          foodQualityNote || '', feedback || '', Number(extraCost) || 0,
          nowStr, reporterName || 'Quản lý Site',
          typeof reportData === 'object' ? JSON.stringify(reportData) : (reportData || '{}'),
          imgLinkStr
        ]);

        // Tự động lưu thông tin Khách hàng & Người báo cáo gần nhất cho Site này để lần sau (và khi Admin mở site) tự điền sẵn
        const cName = String(parsedReportData?.['Đại diện khách hàng - Họ tên'] || body.customerName || '').trim();
        const cTitle = String(parsedReportData?.['Đại diện khách hàng - Chức vụ'] || body.customerTitle || '').trim();
        const repSel = String(body.reporterSel || '').trim();
        const repOther = String(body.reporterOther || '').trim();
        if (siteCodeUpper && siteCodeUpper !== 'ALL' && (cName || cTitle || reporterName)) {
          await saveBcSiteDefaultsEntry(env, siteCodeUpper, {
            ...(cName ? { customerName: cName } : {}),
            ...(cTitle ? { customerTitle: cTitle } : {}),
            ...(repSel ? { reporterSel: repSel } : {}),
            ...(repOther || repSel ? { reporterOther: repOther } : {}),
            ...(reporterName ? { reporterName } : {})
          }, request.headers.get('X-User-Email') || reporterName || 'User').catch(() => {});
        }

        if (attList.length > 0) {
          await ensureLaborTables(env);
          const cleanShift = String(shiftCode || parsedReportData?.['Ca báo cáo'] || 'CA_HC').trim() || 'CA_HC';
          const cleanDate = String(reportDate || nowStr.slice(0, 10)).slice(0, 10);
          await db.withClient(env, async (conn) => {
            for (const row of attList) {
              const empCode = String(row.emp_code || '').trim();
              const fullName = String(row.full_name || '').trim();
              if (!empCode || !fullName) continue;
              const workDays = Math.max(0, Number(row.work_days) || 0);
              const otHours = Math.max(0, Number(row.ot_hours) || 0);
              await conn.exec(`
                INSERT INTO catering_staff_attendance (
                  report_id, site_code, report_date, shift_code, emp_code, full_name, job_title, work_days, ot_hours
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              `, [
                id, siteCodeUpper, cleanDate, cleanShift,
                empCode, fullName, String(row.job_title || '').trim(),
                workDays, otHours
              ]);
            }
          });
        }

        return new Response(JSON.stringify({
          success: true,
          data: {
            id,
            tongSuatAn: Number(actualMeals) || Number(plannedMeals) || 0,
            hubSampleMeals: cleanHubSampleMeals,
            supportTeamMeals: cleanSupportTeamMeals,
            staffAttendanceSaved: attList.length
          }
        }), { headers: corsHeaders });
      }

      // 2.10d KHO TÀI LIỆU SITE (ONEDRIVE + POWER AUTOMATE METADATA INDEX)
      async function ensureSiteDocumentsTables(envRef) {
        if (_siteDocsEnsured) return;
        const isPgBackend = db.isPg(envRef);
        const tsCol = isPgBackend ? 'timestamptz DEFAULT now()' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
        const sizeCol = isPgBackend ? 'bigint DEFAULT 0' : 'INTEGER DEFAULT 0';
        await db.withClient(envRef, async (conn) => {
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS site_doc_folders (
              site_code TEXT PRIMARY KEY,
              folder_name TEXT DEFAULT '',
              onedrive_url TEXT DEFAULT '',
              note TEXT DEFAULT '',
              updated_by TEXT DEFAULT '',
              updated_at ${tsCol}
            )
          `).catch(() => {});
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS site_documents (
              id TEXT PRIMARY KEY,
              site_code TEXT NOT NULL,
              folder_path TEXT DEFAULT '',
              file_name TEXT NOT NULL,
              is_folder INTEGER DEFAULT 0,
              file_ext TEXT DEFAULT '',
              file_size ${sizeCol},
              onedrive_url TEXT DEFAULT '',
              source TEXT DEFAULT 'power_automate',
              modified_by TEXT DEFAULT '',
              modified_at TEXT DEFAULT '',
              synced_at ${tsCol}
            )
          `).catch(() => {});
          await conn.exec(`CREATE INDEX IF NOT EXISTS idx_site_docs_site_path ON site_documents(site_code, folder_path)`).catch(() => {});
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS site_doc_outbox (
              id TEXT PRIMARY KEY,
              action TEXT NOT NULL,
              site_code TEXT NOT NULL,
              folder_path TEXT DEFAULT '',
              file_name TEXT NOT NULL,
              file_ext TEXT DEFAULT '',
              file_size ${sizeCol},
              file_base64 TEXT,
              status TEXT DEFAULT 'PENDING',
              error_msg TEXT DEFAULT '',
              created_by TEXT DEFAULT '',
              created_at ${tsCol},
              synced_at ${isPgBackend ? 'timestamptz' : 'DATETIME'}
            )
          `).catch(() => {});
        }).catch(() => {});
        _siteDocsEnsured = true;
      }

      function parseOneDriveSitePath(rawPath, explicitSiteCode, explicitFolderPath, explicitFileName) {
        const normPath = String(rawPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        const segments = normPath ? normPath.split('/').filter(Boolean) : [];
        const siteRegex = /\b([KD][0-9]{3}|R[0-9]{3})\b/i;

        let siteCode = '';
        if (explicitSiteCode) {
          const m = String(explicitSiteCode).match(siteRegex);
          siteCode = (m ? m[1] : String(explicitSiteCode)).trim().toUpperCase();
        }
        let siteSegmentIdx = -1;
        for (let i = 0; i < segments.length; i++) {
          const m = segments[i].match(siteRegex);
          if (m) {
            if (!siteCode) siteCode = m[1].toUpperCase();
            siteSegmentIdx = i;
            break;
          }
        }
        if (!siteCode) siteCode = 'ALL';

        let fileName = String(explicitFileName || '').trim();
        let folderPath = String(explicitFolderPath ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');

        if (!fileName && segments.length > 0) {
          fileName = segments[segments.length - 1];
        }
        if (!folderPath && segments.length > 0) {
          const afterSite = siteSegmentIdx >= 0 ? segments.slice(siteSegmentIdx + 1) : segments;
          // Drop trailing segment if it matches fileName
          const dirSegs = afterSite.length > 0 && afterSite[afterSite.length - 1] === fileName
            ? afterSite.slice(0, -1)
            : afterSite;
          folderPath = dirSegs.join('/');
        }
        return { siteCode, folderPath, fileName };
      }

      // GET /api/site-docs?site=K001&q=...
      if (pathname === '/api/site-docs' && request.method === 'GET') {
        try {
          const reqSiteRaw = searchParams.get('site') || searchParams.get('branch') || 'ALL';
          const caller = await getCallerPermissions(env, request).catch(() => null);
          let effectiveSite = isAllSites(reqSiteRaw) ? 'ALL' : extractSiteCode(reqSiteRaw).toUpperCase();

          // Lock non-multi-site users to their assigned site
          if (caller && !caller.isMaster && caller.user && caller.user.role_code !== 'ADMIN' && caller.user.role_code !== 'MANAGER') {
            const canSwitch = Boolean(
              caller.permissions?.['all_sites']?.canView ||
              caller.permissions?.['switch_site']?.canView ||
              caller.permissions?.['chuyen_site']?.canView
            );
            const assigned = extractSiteCode(caller.user.assigned_site || '').toUpperCase();
            if (!canSwitch && assigned && assigned !== 'ALL') {
              effectiveSite = assigned;
            }
          }

          const docsCacheKey = `site_docs_${effectiveSite}`;
          if (!isNoCache) {
            const cachedDocs = getMemoryCache(docsCacheKey);
            if (cachedDocs) {
              const resp = new Response(JSON.stringify(cachedDocs), { headers: corsHeaders });
              resp.headers.set('X-D1-Cache', 'RAM-HIT');
              return resp;
            }
          }

          let docSql = `SELECT * FROM site_documents`;
          const docParams = [];
          if (effectiveSite !== 'ALL') {
            docSql += ` WHERE UPPER(site_code) = UPPER(?)`;
            docParams.push(effectiveSite);
          }
          docSql += ` ORDER BY is_folder DESC, folder_path ASC, file_name ASC LIMIT 2000`;

          const { folderRows, docs } = await db.withClient(env, async (conn) => {
            const fRes = await conn.query(`SELECT * FROM site_doc_folders ORDER BY site_code ASC`).catch(() => ({ rows: [] }));
            const dRes = await conn.query(docSql, docParams).catch(() => ({ rows: [] }));
            return { folderRows: fRes.rows || [], docs: dRes.rows || [] };
          });

          const rootFolder = effectiveSite !== 'ALL'
            ? (folderRows || []).find(f => String(f.site_code || '').toUpperCase() === effectiveSite) || null
            : null;

          const totalFolders = (docs || []).filter(d => Number(d.is_folder) === 1).length;
          const totalFiles = (docs || []).length - totalFolders;
          const lastSyncedAt = (docs || []).reduce((latest, d) => {
            const t = String(d.synced_at || d.modified_at || '');
            return t > latest ? t : latest;
          }, '');

          const payload = {
            success: true,
            siteCode: effectiveSite,
            rootFolder,
            allFolders: folderRows || [],
            items: docs || [],
            stats: { totalFiles, totalFolders, lastSyncedAt }
          };
          setMemoryCache(docsCacheKey, payload, 45);
          return new Response(JSON.stringify(payload), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // POST /api/site-docs/folder-link - Admin sets root OneDrive link per site
      if (pathname === '/api/site-docs/folder-link' && request.method === 'POST') {
        try {
          await ensureSiteDocumentsTables(env);
          const body = await request.json();
          const headerKey = request.headers.get('X-Admin-Key') || request.headers.get('x-admin-key') || '';
          const expectedKey = String(env.ADMIN_KEY || '').trim();
          const hasValidKey = Boolean(expectedKey && headerKey === expectedKey);
          let updatedBy = 'AutoSync';
          if (!hasValidKey) {
            const auth = await requireCallerPermission(env, request, ['portal-docs', 'sys-config'], ['create', 'edit'], 'Bạn không có quyền cấu hình thư mục OneDrive');
            if (!auth.ok) return auth.response;
            updatedBy = String(auth.caller?.user?.full_name || auth.caller?.user?.email || 'Admin').slice(0, 120);
          }
          const siteCode = extractSiteCode(body.site_code || body.siteCode || '').toUpperCase();
          const onedriveUrl = String(body.onedrive_url || body.onedriveUrl || '').trim();
          const folderName = String(body.folder_name || body.folderName || '').trim().slice(0, 160);
          const note = String(body.note || '').trim().slice(0, 300);
          if (!siteCode || siteCode === 'ALL') {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn mã Site hợp lệ (VD: K001)' }), { status: 400, headers: corsHeaders });
          }
          if (onedriveUrl && !/^https?:\/\//i.test(onedriveUrl)) {
            return new Response(JSON.stringify({ success: false, error: 'Link OneDrive phải bắt đầu bằng https://' }), { status: 400, headers: corsHeaders });
          }
          const nowIso = new Date().toISOString();
          await db.exec(env, `
            INSERT INTO site_doc_folders (site_code, folder_name, onedrive_url, note, updated_by, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(site_code) DO UPDATE SET
              folder_name = excluded.folder_name,
              onedrive_url = excluded.onedrive_url,
              note = excluded.note,
              updated_by = excluded.updated_by,
              updated_at = excluded.updated_at
          `, [siteCode, folderName, onedriveUrl, note, updatedBy, nowIso]);
          return new Response(JSON.stringify({ success: true, site_code: siteCode, onedrive_url: onedriveUrl }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // POST /api/site-docs/sync - Power Automate Webhook & Manual Sync
      if (pathname === '/api/site-docs/sync' && request.method === 'POST') {
        try {
          await ensureSiteDocumentsTables(env);
          const body = await request.json();
          const headerKey = request.headers.get('X-Admin-Key') || request.headers.get('x-admin-key') || '';
          const bodyKey = String(body?.api_key || body?.adminKey || '');
          const expectedKey = String(env.ADMIN_KEY || '').trim();
          const hasValidKey = Boolean(expectedKey && (headerKey === expectedKey || bodyKey === expectedKey));

          if (!hasValidKey) {
            const auth = await requireCallerPermission(env, request, ['portal-docs', 'sys-config'], ['create', 'edit'], 'Thiếu X-Admin-Key hợp lệ hoặc quyền quản trị để đồng bộ tài liệu');
            if (!auth.ok) return auth.response;
          }

          const rawItems = Array.isArray(body?.items) ? body.items : [body];
          const mode = String(body?.mode || 'upsert').toLowerCase();
          const batchSite = body?.site_code ? extractSiteCode(body.site_code).toUpperCase() : '';

          if (mode === 'replace_site' && batchSite && batchSite !== 'ALL') {
            await db.exec(env, `DELETE FROM site_documents WHERE UPPER(site_code) = UPPER(?) AND COALESCE(source, '') != 'pending_onedrive'`, [batchSite]);
          }

          let upserted = 0;
          let deleted = 0;
          const nowIso = new Date().toISOString();
          const upsertMap = new Map();

          for (const raw of rawItems) {
            if (!raw || typeof raw !== 'object') continue;
            const action = String(raw.action || 'upsert').toLowerCase();
            const parsed = parseOneDriveSitePath(
              raw.path || raw.full_path || raw.Path || '',
              raw.site_code || raw.siteCode || batchSite,
              raw.folder_path ?? raw.folderPath,
              raw.file_name || raw.fileName || raw.name || raw.Name
            );
            const fileName = parsed.fileName;
            if (!fileName) continue;

            const docId = String(raw.id || raw.Id || raw.item_id || `${parsed.siteCode}::${parsed.folderPath}::${fileName}`).slice(0, 240);

            if (action === 'delete' || action === 'remove') {
              await db.exec(env, `DELETE FROM site_documents WHERE id = ?`, [docId]);
              deleted++;
              continue;
            }

            const isFolder = raw.is_folder === true || raw.is_folder === 1 || raw.IsFolder === true ? 1 : 0;
            const extMatch = !isFolder && fileName.includes('.') ? fileName.split('.').pop() : '';
            const fileExt = String(raw.file_ext || extMatch || '').toLowerCase().slice(0, 16);
            const fileSize = Math.max(0, Number(raw.file_size ?? raw.Size ?? 0) || 0);
            const onedriveUrl = String(raw.onedrive_url || raw.url || raw.Link || raw.webUrl || '').trim().slice(0, 1000);
            const modifiedBy = String(raw.modified_by || raw.ModifiedBy || raw.author || '').trim().slice(0, 120);
            const modifiedAt = String(raw.modified_at || raw.LastModified || raw.modified || nowIso).trim().slice(0, 40);
            const source = String(raw.source || 'power_automate').trim().slice(0, 40);

            upsertMap.set(docId, [
              docId, parsed.siteCode, parsed.folderPath, fileName, isFolder, fileExt,
              fileSize, onedriveUrl, source, modifiedBy, modifiedAt, nowIso
            ]);
          }

          const upsertRows = Array.from(upsertMap.values());

          // Batch multi-row INSERT (50 rows per query) to stay well within Worker CPU/time limits
          const BATCH_SIZE = 50;
          for (let i = 0; i < upsertRows.length; i += BATCH_SIZE) {
            const batch = upsertRows.slice(i, i + BATCH_SIZE);
            const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
            const flatBindings = batch.flat();
            await db.exec(env, `
              INSERT INTO site_documents (
                id, site_code, folder_path, file_name, is_folder, file_ext,
                file_size, onedrive_url, source, modified_by, modified_at, synced_at
              ) VALUES ${placeholders}
              ON CONFLICT(id) DO UPDATE SET
                site_code = excluded.site_code,
                folder_path = excluded.folder_path,
                file_name = excluded.file_name,
                is_folder = excluded.is_folder,
                file_ext = excluded.file_ext,
                file_size = excluded.file_size,
                onedrive_url = CASE WHEN excluded.onedrive_url != '' THEN excluded.onedrive_url ELSE site_documents.onedrive_url END,
                modified_by = excluded.modified_by,
                modified_at = excluded.modified_at,
                synced_at = excluded.synced_at
            `, flatBindings);
            upserted += batch.length;
          }

          return new Response(JSON.stringify({
            success: true,
            upserted,
            deleted,
            syncedAt: nowIso
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // POST /api/site-docs/mkdir - Create a new folder on WebApp (queued for Windows OneDrive sync)
      if (pathname === '/api/site-docs/mkdir' && request.method === 'POST') {
        try {
          await ensureSiteDocumentsTables(env);
          const caller = await getCallerPermissions(env, request).catch(() => null);
          if (!caller || (!caller.isMaster && !caller.user)) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng đăng nhập để tạo thư mục' }), { status: 401, headers: corsHeaders });
          }
          const body = await request.json();
          const siteCode = extractSiteCode(body.site_code || body.siteCode || '').toUpperCase();
          const parentPath = String(body.folder_path || body.parent_path || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').slice(0, 300);
          const rawFolder = String(body.folder_name || body.folderName || '').trim().replace(/[\\/:*?"<>|]/g, '').slice(0, 140);
          if (!siteCode || siteCode === 'ALL') {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn 1 Điểm bán (Site) cụ thể trước khi tạo thư mục' }), { status: 400, headers: corsHeaders });
          }
          if (!rawFolder) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập tên thư mục hợp lệ' }), { status: 400, headers: corsHeaders });
          }

          const nowIso = new Date().toISOString();
          const createdBy = String(caller.user?.full_name || caller.user?.email || 'User').slice(0, 120);
          const outboxId = 'OUT-DIR-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
          const docId = `${siteCode}::${parentPath}::${rawFolder}`.slice(0, 240);

          await db.exec(env, `
            INSERT INTO site_doc_outbox (
              id, action, site_code, folder_path, file_name, file_ext, file_size, file_base64, status, created_by, created_at
            ) VALUES (?, 'mkdir', ?, ?, ?, '', 0, NULL, 'PENDING', ?, ?)
          `, [outboxId, siteCode, parentPath, rawFolder, createdBy, nowIso]);

          await db.exec(env, `
            INSERT INTO site_documents (
              id, site_code, folder_path, file_name, is_folder, file_ext, file_size, onedrive_url, source, modified_by, modified_at, synced_at
            ) VALUES (?, ?, ?, ?, 1, '', 0, '', 'pending_onedrive', ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              source = 'pending_onedrive',
              modified_by = excluded.modified_by,
              modified_at = excluded.modified_at
          `, [docId, siteCode, parentPath, rawFolder, createdBy, nowIso, nowIso]);

          return new Response(JSON.stringify({
            success: true,
            outboxId,
            docId,
            siteCode,
            folderPath: parentPath,
            folderName: rawFolder
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // POST /api/site-docs/upload - Upload a file on WebApp (temporarily queued in outbox until Windows agent writes to OneDrive)
      if (pathname === '/api/site-docs/upload' && request.method === 'POST') {
        try {
          if (!db.isPg(env)) {
            await ensureSiteDocumentsTables(env);
          }
          const caller = await getCallerPermissions(env, request).catch(() => null);
          if (!caller || (!caller.isMaster && !caller.user)) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng đăng nhập để tải tài liệu lên' }), { status: 401, headers: corsHeaders });
          }
          const body = await request.json();
          const siteCode = extractSiteCode(body.site_code || body.siteCode || '').toUpperCase();
          const folderPath = String(body.folder_path || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').slice(0, 300);
          const fileName = String(body.file_name || '').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 180);
          const rawB64 = String(body.file_base64 || '').trim();
          const cleanB64 = rawB64.includes(',') ? rawB64.split(',').pop() : rawB64;

          if (!siteCode || siteCode === 'ALL') {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn 1 Điểm bán (Site) cụ thể trước khi tải tài liệu lên' }), { status: 400, headers: corsHeaders });
          }
          if (!fileName || !cleanB64) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu tên tệp hoặc dữ liệu tệp' }), { status: 400, headers: corsHeaders });
          }
          // Max ~10MB binary (~14MB base64)
          if (cleanB64.length > 14 * 1024 * 1024) {
            return new Response(JSON.stringify({ success: false, error: 'Dung lượng tệp vượt quá giới hạn 10MB/tệp' }), { status: 400, headers: corsHeaders });
          }

          const fileSize = Math.max(0, Number(body.file_size) || Math.floor((cleanB64.length * 3) / 4));
          const fileExt = fileName.includes('.') ? fileName.split('.').pop().toLowerCase().slice(0, 16) : '';
          const nowIso = new Date().toISOString();
          const createdBy = String(caller.user?.full_name || caller.user?.email || 'User').slice(0, 120);
          const outboxId = 'OUT-FILE-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
          const docId = `${siteCode}::${folderPath}::${fileName}`.slice(0, 240);

          const CHUNK_SIZE = 48000;
          await db.withClient(env, async (cx) => {
            if (cleanB64.length <= CHUNK_SIZE) {
              await cx.exec(`
                INSERT INTO site_doc_outbox (
                  id, action, site_code, folder_path, file_name, file_ext, file_size, file_base64, status, created_by, created_at
                ) VALUES (?, 'upload', ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
              `, [outboxId, siteCode, folderPath, fileName, fileExt, fileSize, cleanB64, createdBy, nowIso]);
            } else {
              const firstChunk = cleanB64.slice(0, CHUNK_SIZE);
              await cx.exec(`
                INSERT INTO site_doc_outbox (
                  id, action, site_code, folder_path, file_name, file_ext, file_size, file_base64, status, created_by, created_at
                ) VALUES (?, 'upload', ?, ?, ?, ?, ?, ?, 'UPLOADING', ?, ?)
              `, [outboxId, siteCode, folderPath, fileName, fileExt, fileSize, firstChunk, createdBy, nowIso]);

              for (let offset = CHUNK_SIZE; offset < cleanB64.length; offset += CHUNK_SIZE) {
                const piece = cleanB64.slice(offset, offset + CHUNK_SIZE);
                await cx.exec(`
                  UPDATE site_doc_outbox
                  SET file_base64 = COALESCE(file_base64, '') || ?
                  WHERE id = ?
                `, [piece, outboxId]);
              }

              await cx.exec(`
                UPDATE site_doc_outbox
                SET status = 'PENDING'
                WHERE id = ?
              `, [outboxId]);
            }

            await cx.exec(`
              INSERT INTO site_documents (
                id, site_code, folder_path, file_name, is_folder, file_ext, file_size, onedrive_url, source, modified_by, modified_at, synced_at
              ) VALUES (?, ?, ?, ?, 0, ?, ?, '', 'pending_onedrive', ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                file_size = excluded.file_size,
                source = 'pending_onedrive',
                modified_by = excluded.modified_by,
                modified_at = excluded.modified_at
            `, [docId, siteCode, folderPath, fileName, fileExt, fileSize, createdBy, nowIso, nowIso]);
          });

          return new Response(JSON.stringify({
            success: true,
            outboxId,
            docId,
            siteCode,
            folderPath,
            fileName
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // GET /api/site-docs/pending-file?site=...&folder=...&name=... - Instant view/download of pending uploaded file before OneDrive sync finishes
      if (pathname === '/api/site-docs/pending-file' && request.method === 'GET') {
        try {
          if (!db.isPg(env)) {
            await ensureSiteDocumentsTables(env);
          }
          const siteCode = extractSiteCode(searchParams.get('site') || '').toUpperCase();
          const folderPath = String(searchParams.get('folder') || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
          const fileName = String(searchParams.get('name') || '').trim();
          if (!siteCode || !fileName) {
            return new Response('Missing site or file name', { status: 400, headers: corsHeaders });
          }

          const row = await db.queryOne(env, `
            SELECT file_name, file_ext, file_base64, status
            FROM site_doc_outbox
            WHERE UPPER(site_code) = UPPER(?)
              AND COALESCE(folder_path, '') = ?
              AND file_name = ?
              AND action = 'upload'
              AND file_base64 IS NOT NULL
              AND file_base64 != ''
            ORDER BY created_at DESC
            LIMIT 1
          `, [siteCode, folderPath, fileName]);

          if (!row || !row.file_base64) {
            const syncedDoc = await db.queryOne(env, `
              SELECT onedrive_url FROM site_documents
              WHERE UPPER(site_code) = UPPER(?)
                AND COALESCE(folder_path, '') = ?
                AND file_name = ?
                AND onedrive_url IS NOT NULL
                AND onedrive_url != ''
              LIMIT 1
            `, [siteCode, folderPath, fileName]).catch(() => null);
            if (syncedDoc?.onedrive_url && /^https:\/\//i.test(String(syncedDoc.onedrive_url))) {
              return Response.redirect(String(syncedDoc.onedrive_url), 302);
            }
            return new Response('File đã được đồng bộ lên OneDrive hoặc không còn bản tạm. Vui lòng mở trong Kho Tài Liệu Site.', {
              status: 404,
              headers: { ...corsHeaders, 'Content-Type': 'text/plain; charset=utf-8' }
            });
          }

          const b64 = String(row.file_base64);
          const binStr = atob(b64);
          const bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) {
            bytes[i] = binStr.charCodeAt(i);
          }

          const ext = String(row.file_ext || '').toLowerCase();
          const mimeMap = {
            pdf: 'application/pdf',
            png: 'image/png',
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            webp: 'image/webp',
            gif: 'image/gif',
            txt: 'text/plain; charset=utf-8',
            csv: 'text/csv; charset=utf-8',
            xls: 'application/vnd.ms-excel',
            xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            doc: 'application/msword',
            docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          };
          const contentType = mimeMap[ext] || 'application/octet-stream';
          const isInline = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'txt'].includes(ext);
          const disp = isInline ? 'inline' : 'attachment';
          const encodedName = encodeURIComponent(row.file_name);

          return new Response(bytes, {
            status: 200,
            headers: {
              ...corsHeaders,
              'Content-Type': contentType,
              'Content-Disposition': `${disp}; filename*=UTF-8''${encodedName}`,
              'Cache-Control': 'no-store'
            }
          });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // GET /api/site-docs/outbox?status=PENDING - Windows OneDrive agent pulls pending uploads/mkdirs
      if (pathname === '/api/site-docs/outbox' && request.method === 'GET') {
        try {
          await ensureSiteDocumentsTables(env);
          const headerKey = request.headers.get('X-Admin-Key') || request.headers.get('x-admin-key') || '';
          const expectedKey = String(env.ADMIN_KEY || '').trim();
          const hasValidKey = Boolean(expectedKey && headerKey === expectedKey);
          if (!hasValidKey) {
            return new Response(JSON.stringify({ success: false, error: 'Unauthorized (Invalid X-Admin-Key)' }), { status: 401, headers: corsHeaders });
          }
          const statusFilter = String(searchParams.get('status') || 'PENDING').toUpperCase();
          const { rows } = await db.query(env, `
            SELECT id, action, site_code, folder_path, file_name, file_ext, file_size, file_base64, status, created_by, created_at
            FROM site_doc_outbox
            WHERE UPPER(status) = UPPER(?)
            ORDER BY created_at ASC
            LIMIT 25
          `, [statusFilter]);
          return new Response(JSON.stringify({ success: true, items: rows || [] }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // POST /api/site-docs/outbox/:id/ack - Windows agent confirms file written to OneDrive & clears temp base64 from Supabase
      if (pathname.startsWith('/api/site-docs/outbox/') && pathname.endsWith('/ack') && request.method === 'POST') {
        try {
          await ensureSiteDocumentsTables(env);
          const headerKey = request.headers.get('X-Admin-Key') || request.headers.get('x-admin-key') || '';
          const expectedKey = String(env.ADMIN_KEY || '').trim();
          if (!expectedKey || headerKey !== expectedKey) {
            return new Response(JSON.stringify({ success: false, error: 'Unauthorized (Invalid X-Admin-Key)' }), { status: 401, headers: corsHeaders });
          }
          const outboxId = decodeURIComponent(pathname.slice('/api/site-docs/outbox/'.length, -'/ack'.length));
          const body = await request.json().catch(() => ({}));
          const status = String(body.status || 'SYNCED').toUpperCase() === 'FAILED' ? 'FAILED' : 'SYNCED';
          const errorMsg = String(body.error || '').slice(0, 300);
          const onedriveUrl = String(body.onedrive_url || '').trim().slice(0, 1000);
          const nowIso = new Date().toISOString();

          const outRow = await db.queryOne(env, `SELECT * FROM site_doc_outbox WHERE id = ?`, [outboxId]);
          // Immediately clear file_base64 to NULL so Supabase storage stays near zero!
          await db.exec(env, `
            UPDATE site_doc_outbox
            SET status = ?, error_msg = ?, file_base64 = NULL, synced_at = ?
            WHERE id = ?
          `, [status, errorMsg, nowIso, outboxId]);

          if (outRow && status === 'SYNCED') {
            const docId = `${outRow.site_code}::${outRow.folder_path || ''}::${outRow.file_name}`.slice(0, 240);
            await db.exec(env, `
              UPDATE site_documents
              SET source = 'onedrive_local_sync',
                  onedrive_url = CASE WHEN ? != '' THEN ? ELSE onedrive_url END,
                  synced_at = ?
              WHERE id = ?
            `, [onedriveUrl, onedriveUrl, nowIso, docId]);
          }

          return new Response(JSON.stringify({ success: true, id: outboxId, status }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // DELETE /api/site-docs/:id
      if (pathname.startsWith('/api/site-docs/') && request.method === 'DELETE') {
        try {
          await ensureSiteDocumentsTables(env);
          const auth = await requireCallerPermission(env, request, ['portal-docs', 'sys-config'], 'delete', 'Bạn không có quyền xóa mục lục tài liệu');
          if (!auth.ok) return auth.response;
          const docId = decodeURIComponent(pathname.slice('/api/site-docs/'.length));
          await db.exec(env, `DELETE FROM site_documents WHERE id = ?`, [docId]);
          return new Response(JSON.stringify({ success: true, id: docId }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // 2.10c BIÊN BẢN NGHIỆM THU SUẤT ĂN (/api/meal-acceptance)
      async function ensureMealAcceptanceTable(envRef) {
        if (_mealAcceptanceEnsured) return;
        const isPgBackend = db.isPg(envRef);
        const intCol = isPgBackend ? 'INTEGER' : 'INTEGER';
        await db.withClient(envRef, async (conn) => {
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS meal_acceptance_records (
              id TEXT PRIMARY KEY,
              doc_code TEXT NOT NULL,
              site_code TEXT NOT NULL,
              site_name TEXT NOT NULL,
              doc_date TEXT NOT NULL,
              meal_shift TEXT NOT NULL DEFAULT 'Trưa',
              student_meals ${intCol} DEFAULT 0,
              teacher_meals ${intCol} DEFAULT 0,
              sample_meals ${intCol} DEFAULT 0,
              total_meals ${intCol} DEFAULT 0,
              trays_count TEXT DEFAULT '',
              red_boxes_count TEXT DEFAULT '',
              inox_pots_count TEXT DEFAULT '',
              milk_boxes_text TEXT DEFAULT '',
              qty_status TEXT DEFAULT 'UNSET',
              start_time TEXT DEFAULT '',
              end_time TEXT DEFAULT '',
              cnsb_rep_name TEXT DEFAULT '',
              cnsb_sign_date TEXT DEFAULT '',
              customer_rep_name TEXT DEFAULT '',
              customer_sign_date TEXT DEFAULT '',
              driver_name TEXT DEFAULT '',
              driver_plate TEXT DEFAULT '',
              driver_receive_time TEXT DEFAULT '',
              driver_sign_date TEXT DEFAULT '',
              rows_detail_json TEXT DEFAULT '{}',
              signed_files_json TEXT DEFAULT '[]',
              signed_files_count ${intCol} DEFAULT 0,
              status TEXT DEFAULT 'DRAFT',
              teams_forwarded_at TEXT DEFAULT '',
              teams_forwarded_channel TEXT DEFAULT '',
              created_by TEXT DEFAULT '',
              created_at TEXT,
              updated_at TEXT
            )
          `).catch(() => {});
          await conn.exec(`ALTER TABLE meal_acceptance_records ADD COLUMN teams_forwarded_at TEXT DEFAULT ''`).catch(() => {});
          await conn.exec(`ALTER TABLE meal_acceptance_records ADD COLUMN teams_forwarded_channel TEXT DEFAULT ''`).catch(() => {});
          await conn.exec(`CREATE INDEX IF NOT EXISTS idx_meal_acc_site_date ON meal_acceptance_records(site_code, doc_date)`).catch(() => {});
          await conn.exec(`CREATE INDEX IF NOT EXISTS idx_meal_acc_status ON meal_acceptance_records(status)`).catch(() => {});
        }).catch(() => {});
        _mealAcceptanceEnsured = true;
      }

      function sanitizeMealAcceptanceFiles(rawFiles) {
        if (!Array.isArray(rawFiles)) return { ok: true, files: [] };
        const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
        const MAX_FILES = 5;
        const MAX_DATAURL_LEN = 7 * 1024 * 1024; // ~5MB binary file in base64
        if (rawFiles.length > MAX_FILES) {
          return { ok: false, error: `Chỉ được đính kèm tối đa ${MAX_FILES} tệp cho mỗi biên bản.` };
        }
        const cleaned = [];
        for (const item of rawFiles) {
          if (!item || typeof item !== 'object') continue;
          const mime = String(item.type || '').trim().toLowerCase();
          if (!ALLOWED_MIMES.has(mime)) {
            return { ok: false, error: `Định dạng tệp không hợp lệ (${mime || 'unknown'}). Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc PDF.` };
          }
          const dataUrl = String(item.dataUrl || '').trim();
          const publicUrl = isSafePublicHttpsUrl(item.publicUrl) ? String(item.publicUrl).trim().slice(0, 1000) : '';
          if (dataUrl) {
            const expectedPrefix = `data:${mime};base64,`;
            if (!dataUrl.startsWith(expectedPrefix)) {
              return { ok: false, error: 'Dữ liệu tệp đính kèm không khớp với định dạng cho phép.' };
            }
            if (dataUrl.length > MAX_DATAURL_LEN) {
              return { ok: false, error: 'Mỗi tệp đính kèm không được vượt quá 5MB.' };
            }
          } else if (!publicUrl) {
            return { ok: false, error: 'Thiếu dữ liệu hoặc đường dẫn hợp lệ cho tệp đính kèm.' };
          }
          const safeName = String(item.name || 'bien-ban-ky').replace(/[\r\n<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 160);
          cleaned.push({
            id: String(item.id || ('FILE-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6))).slice(0, 64),
            name: safeName,
            type: mime,
            size: Math.max(0, Math.min(Number(item.size) || 0, 10 * 1024 * 1024)),
            dataUrl,
            ...(publicUrl ? { publicUrl } : {}),
            uploaded_at: String(item.uploaded_at || formatDate(new Date())).slice(0, 32)
          });
        }
        return { ok: true, files: cleaned };
      }

      function normalizeMealShiftValue(val) {
        const s = String(val || '').trim();
        if (['Sáng', 'Trưa', 'Chiều', 'Tối'].includes(s)) return s;
        return 'Trưa';
      }

      function normalizeQtyStatusValue(val) {
        const s = String(val || '').trim().toUpperCase();
        if (['SUFFICIENT', 'SHORTAGE', 'UNSET'].includes(s)) return s;
        return 'UNSET';
      }

      function safeParseJsonObj(str, fallback) {
        try {
          if (!str) return fallback;
          const parsed = typeof str === 'string' ? JSON.parse(str) : str;
          return parsed && typeof parsed === 'object' ? parsed : fallback;
        } catch (_) {
          return fallback;
        }
      }

      if (pathname === '/api/meal-acceptance' && request.method === 'GET') {
        const auth = await requireCallerPermission(env, request, ['portal-baocao'], 'view', 'Bạn không có quyền xem biên bản nghiệm thu suất ăn');
        if (!auth.ok) return auth.response;

        try {
          await ensureMealAcceptanceTable(env);
          const caller = auth.caller;
          const isAdminCaller = Boolean(caller?.isMaster || caller?.user?.role_code === 'ADMIN');
          const userAssigned = caller?.user?.assigned_site ? extractSiteCode(caller.user.assigned_site).toUpperCase() : '';
          const restrictToSite = (!isAdminCaller && userAssigned && userAssigned !== 'ALL') ? userAssigned : '';

          const targetId = String(searchParams.get('id') || '').trim();
          if (targetId) {
            const row = await db.queryOne(env, `SELECT * FROM meal_acceptance_records WHERE id = ? LIMIT 1`, [targetId]);
            if (!row) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy biên bản nghiệm thu' }), { status: 404, headers: corsHeaders });
            }
            if (restrictToSite && String(row.site_code || '').toUpperCase() !== restrictToSite) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền xem biên bản của điểm bán khác' }), { status: 403, headers: corsHeaders });
            }
            return new Response(JSON.stringify({
              success: true,
              data: {
                ...row,
                rows_detail: safeParseJsonObj(row.rows_detail_json, {}),
                signed_files: Array.isArray(safeParseJsonObj(row.signed_files_json, [])) ? safeParseJsonObj(row.signed_files_json, []) : []
              }
            }), { headers: corsHeaders });
          }

          const requestedSiteRaw = searchParams.get('site') || 'ALL';
          let filterSite = isAllSites(requestedSiteRaw) ? 'ALL' : extractSiteCode(requestedSiteRaw).toUpperCase();
          if (restrictToSite) filterSite = restrictToSite;

          const statusFilter = String(searchParams.get('status') || '').trim().toUpperCase();
          const shiftFilter = String(searchParams.get('meal_shift') || '').trim();

          let sql = `
            SELECT id, doc_code, site_code, site_name, doc_date, meal_shift,
                   student_meals, teacher_meals, sample_meals, total_meals,
                   trays_count, red_boxes_count, inox_pots_count, milk_boxes_text,
                   qty_status, start_time, end_time,
                   cnsb_rep_name, cnsb_sign_date, customer_rep_name, customer_sign_date,
                   driver_name, driver_plate, driver_receive_time, driver_sign_date,
                   rows_detail_json, signed_files_count, status,
                   teams_forwarded_at, teams_forwarded_channel,
                   created_by, created_at, updated_at
            FROM meal_acceptance_records
            WHERE 1=1
          `;
          const params = [];
          if (filterSite && filterSite !== 'ALL') {
            sql += ` AND UPPER(site_code) = UPPER(?)`;
            params.push(filterSite);
          }
          if (statusFilter === 'DRAFT' || statusFilter === 'SIGNED_UPLOADED') {
            sql += ` AND status = ?`;
            params.push(statusFilter);
          }
          if (['Sáng', 'Trưa', 'Chiều', 'Tối'].includes(shiftFilter)) {
            sql += ` AND meal_shift = ?`;
            params.push(shiftFilter);
          }
          sql += ` ORDER BY doc_date DESC, created_at DESC LIMIT 200`;

          const { rows } = await db.query(env, sql, params);
          const list = (rows || []).map(r => ({
            ...r,
            rows_detail: safeParseJsonObj(r.rows_detail_json, {})
          }));
          return new Response(JSON.stringify({ success: true, data: list }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/meal-acceptance' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, ['portal-baocao'], 'create', 'Bạn không có quyền lập biên bản nghiệm thu suất ăn');
        if (!auth.ok) return auth.response;

        try {
          await ensureMealAcceptanceTable(env);
          const body = await request.json();
          const caller = auth.caller;
          const isAdminCaller = Boolean(caller?.isMaster || caller?.user?.role_code === 'ADMIN');
          const userAssigned = caller?.user?.assigned_site ? extractSiteCode(caller.user.assigned_site).toUpperCase() : '';
          const restrictToSite = (!isAdminCaller && userAssigned && userAssigned !== 'ALL') ? userAssigned : '';

          let siteCode = extractSiteCode(body.site_code || body.site || '').toUpperCase();
          if (restrictToSite) siteCode = restrictToSite;
          if (!siteCode || siteCode === 'ALL') {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn Điểm bán (Site) cụ thể trước khi lưu biên bản.' }), { status: 400, headers: corsHeaders });
          }

          const nowStr = formatDate(new Date());
          const docDate = String(body.doc_date || nowStr.slice(0, 10)).slice(0, 10);
          const docCode = String(body.doc_code || '').trim().slice(0, 120) || `BBNT-${siteCode}-${docDate.replace(/-/g, '')}`;
          const siteName = String(body.site_name || siteCode).trim().slice(0, 200);
          const mealShift = normalizeMealShiftValue(body.meal_shift);

          const studentMeals = Math.max(0, Math.round(Number(body.student_meals) || 0));
          const teacherMeals = Math.max(0, Math.round(Number(body.teacher_meals) || 0));
          const sampleMeals = Math.max(0, Math.round(Number(body.sample_meals) || 0));
          const totalMeals = studentMeals + teacherMeals + sampleMeals;

          const fileCheck = sanitizeMealAcceptanceFiles(body.signed_files);
          if (!fileCheck.ok) {
            return new Response(JSON.stringify({ success: false, error: fileCheck.error }), { status: 400, headers: corsHeaders });
          }
          const files = fileCheck.files;
          const status = files.length > 0 ? 'SIGNED_UPLOADED' : 'DRAFT';
          const id = 'BBNT-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
          const createdBy = String(caller?.user?.full_name || caller?.user?.email || body.created_by || 'Nhân viên Site').slice(0, 120);

          const rowsDetail = safeParseJsonObj(body.rows_detail, {});

          await db.exec(env, `
            INSERT INTO meal_acceptance_records (
              id, doc_code, site_code, site_name, doc_date, meal_shift,
              student_meals, teacher_meals, sample_meals, total_meals,
              trays_count, red_boxes_count, inox_pots_count, milk_boxes_text,
              qty_status, start_time, end_time,
              cnsb_rep_name, cnsb_sign_date, customer_rep_name, customer_sign_date,
              driver_name, driver_plate, driver_receive_time, driver_sign_date,
              rows_detail_json, signed_files_json, signed_files_count, status,
              created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            id, docCode, siteCode, siteName, docDate, mealShift,
            studentMeals, teacherMeals, sampleMeals, totalMeals,
            String(body.trays_count || '').trim().slice(0, 80),
            String(body.red_boxes_count || '').trim().slice(0, 80),
            String(body.inox_pots_count || '').trim().slice(0, 80),
            String(body.milk_boxes_text || '').trim().slice(0, 120),
            normalizeQtyStatusValue(body.qty_status),
            String(body.start_time || '').trim().slice(0, 40),
            String(body.end_time || '').trim().slice(0, 40),
            String(body.cnsb_rep_name || '').trim().slice(0, 120),
            String(body.cnsb_sign_date || '').trim().slice(0, 20),
            String(body.customer_rep_name || '').trim().slice(0, 120),
            String(body.customer_sign_date || '').trim().slice(0, 20),
            String(body.driver_name || '').trim().slice(0, 120),
            String(body.driver_plate || '').trim().slice(0, 40),
            String(body.driver_receive_time || '').trim().slice(0, 40),
            String(body.driver_sign_date || '').trim().slice(0, 20),
            JSON.stringify(rowsDetail),
            JSON.stringify(files),
            files.length,
            status,
            createdBy,
            nowStr,
            nowStr
          ]);

          return new Response(JSON.stringify({
            success: true,
            data: { id, doc_code: docCode, total_meals: totalMeals, status, signed_files_count: files.length }
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/meal-acceptance' && request.method === 'PUT') {
        const auth = await requireCallerPermission(env, request, ['portal-baocao'], 'edit', 'Bạn không có quyền cập nhật biên bản nghiệm thu suất ăn');
        if (!auth.ok) return auth.response;

        try {
          await ensureMealAcceptanceTable(env);
          const body = await request.json();
          const targetId = String(body.id || '').trim();
          if (!targetId) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã biên bản cần cập nhật.' }), { status: 400, headers: corsHeaders });
          }

          const existing = await db.queryOne(env, `SELECT * FROM meal_acceptance_records WHERE id = ? LIMIT 1`, [targetId]);
          if (!existing) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy biên bản nghiệm thu.' }), { status: 404, headers: corsHeaders });
          }

          const caller = auth.caller;
          const isAdminCaller = Boolean(caller?.isMaster || caller?.user?.role_code === 'ADMIN');
          const userAssigned = caller?.user?.assigned_site ? extractSiteCode(caller.user.assigned_site).toUpperCase() : '';
          const restrictToSite = (!isAdminCaller && userAssigned && userAssigned !== 'ALL') ? userAssigned : '';
          if (restrictToSite && String(existing.site_code || '').toUpperCase() !== restrictToSite) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền cập nhật biên bản của điểm bán khác.' }), { status: 403, headers: corsHeaders });
          }

          const nowStr = formatDate(new Date());
          const mode = String(body.mode || 'full').trim();

          if (mode === 'mark_teams_forwarded') {
            const channelName = String(body.teams_forwarded_channel || body.channelName || '').trim().slice(0, 180);
            let nextFilesJson = existing.signed_files_json || '[]';
            let nextFilesCount = Number(existing.signed_files_count) || 0;
            if (Array.isArray(body.signed_files)) {
              const fileCheck = sanitizeMealAcceptanceFiles(body.signed_files);
              if (fileCheck.ok && fileCheck.files.length > 0) {
                nextFilesJson = JSON.stringify(fileCheck.files);
                nextFilesCount = fileCheck.files.length;
              }
            }
            await db.exec(env, `
              UPDATE meal_acceptance_records
              SET teams_forwarded_at = ?, teams_forwarded_channel = ?, signed_files_json = ?, signed_files_count = ?, updated_at = ?
              WHERE id = ?
            `, [nowStr, channelName, nextFilesJson, nextFilesCount, nowStr, targetId]);

            return new Response(JSON.stringify({
              success: true,
              data: { id: targetId, teams_forwarded_at: nowStr, teams_forwarded_channel: channelName }
            }), { headers: corsHeaders });
          }

          if (mode === 'append_files' || mode === 'replace_files') {
            const existingFiles = Array.isArray(safeParseJsonObj(existing.signed_files_json, []))
              ? safeParseJsonObj(existing.signed_files_json, [])
              : [];
            const incomingCheck = sanitizeMealAcceptanceFiles(body.signed_files);
            if (!incomingCheck.ok) {
              return new Response(JSON.stringify({ success: false, error: incomingCheck.error }), { status: 400, headers: corsHeaders });
            }
            const nextFiles = mode === 'append_files'
              ? [...existingFiles, ...incomingCheck.files]
              : incomingCheck.files;
            if (nextFiles.length > 5) {
              return new Response(JSON.stringify({ success: false, error: 'Tổng số tệp đính kèm không được vượt quá 5 tệp cho mỗi biên bản.' }), { status: 400, headers: corsHeaders });
            }
            const nextStatus = nextFiles.length > 0 ? 'SIGNED_UPLOADED' : 'DRAFT';
            await db.exec(env, `
              UPDATE meal_acceptance_records
              SET signed_files_json = ?, signed_files_count = ?, status = ?, updated_at = ?
              WHERE id = ?
            `, [JSON.stringify(nextFiles), nextFiles.length, nextStatus, nowStr, targetId]);

            return new Response(JSON.stringify({
              success: true,
              data: { id: targetId, status: nextStatus, signed_files_count: nextFiles.length }
            }), { headers: corsHeaders });
          }

          // Full update
          const studentMeals = Math.max(0, Math.round(Number(body.student_meals ?? existing.student_meals) || 0));
          const teacherMeals = Math.max(0, Math.round(Number(body.teacher_meals ?? existing.teacher_meals) || 0));
          const sampleMeals = Math.max(0, Math.round(Number(body.sample_meals ?? existing.sample_meals) || 0));
          const totalMeals = studentMeals + teacherMeals + sampleMeals;

          let nextFiles = Array.isArray(safeParseJsonObj(existing.signed_files_json, []))
            ? safeParseJsonObj(existing.signed_files_json, [])
            : [];
          if (Array.isArray(body.signed_files)) {
            const fileCheck = sanitizeMealAcceptanceFiles(body.signed_files);
            if (!fileCheck.ok) {
              return new Response(JSON.stringify({ success: false, error: fileCheck.error }), { status: 400, headers: corsHeaders });
            }
            nextFiles = fileCheck.files;
          }
          const nextStatus = nextFiles.length > 0 ? 'SIGNED_UPLOADED' : 'DRAFT';
          const rowsDetail = body.rows_detail !== undefined
            ? safeParseJsonObj(body.rows_detail, {})
            : safeParseJsonObj(existing.rows_detail_json, {});

          await db.exec(env, `
            UPDATE meal_acceptance_records
            SET doc_code = ?, site_name = ?, doc_date = ?, meal_shift = ?,
                student_meals = ?, teacher_meals = ?, sample_meals = ?, total_meals = ?,
                trays_count = ?, red_boxes_count = ?, inox_pots_count = ?, milk_boxes_text = ?,
                qty_status = ?, start_time = ?, end_time = ?,
                cnsb_rep_name = ?, cnsb_sign_date = ?, customer_rep_name = ?, customer_sign_date = ?,
                driver_name = ?, driver_plate = ?, driver_receive_time = ?, driver_sign_date = ?,
                rows_detail_json = ?, signed_files_json = ?, signed_files_count = ?, status = ?, updated_at = ?
            WHERE id = ?
          `, [
            String(body.doc_code ?? existing.doc_code).trim().slice(0, 120) || existing.doc_code,
            String(body.site_name ?? existing.site_name).trim().slice(0, 200) || existing.site_name,
            String(body.doc_date ?? existing.doc_date).slice(0, 10),
            normalizeMealShiftValue(body.meal_shift ?? existing.meal_shift),
            studentMeals, teacherMeals, sampleMeals, totalMeals,
            String(body.trays_count ?? existing.trays_count ?? '').trim().slice(0, 80),
            String(body.red_boxes_count ?? existing.red_boxes_count ?? '').trim().slice(0, 80),
            String(body.inox_pots_count ?? existing.inox_pots_count ?? '').trim().slice(0, 80),
            String(body.milk_boxes_text ?? existing.milk_boxes_text ?? '').trim().slice(0, 120),
            normalizeQtyStatusValue(body.qty_status ?? existing.qty_status),
            String(body.start_time ?? existing.start_time ?? '').trim().slice(0, 40),
            String(body.end_time ?? existing.end_time ?? '').trim().slice(0, 40),
            String(body.cnsb_rep_name ?? existing.cnsb_rep_name ?? '').trim().slice(0, 120),
            String(body.cnsb_sign_date ?? existing.cnsb_sign_date ?? '').trim().slice(0, 20),
            String(body.customer_rep_name ?? existing.customer_rep_name ?? '').trim().slice(0, 120),
            String(body.customer_sign_date ?? existing.customer_sign_date ?? '').trim().slice(0, 20),
            String(body.driver_name ?? existing.driver_name ?? '').trim().slice(0, 120),
            String(body.driver_plate ?? existing.driver_plate ?? '').trim().slice(0, 40),
            String(body.driver_receive_time ?? existing.driver_receive_time ?? '').trim().slice(0, 40),
            String(body.driver_sign_date ?? existing.driver_sign_date ?? '').trim().slice(0, 20),
            JSON.stringify(rowsDetail),
            JSON.stringify(nextFiles),
            nextFiles.length,
            nextStatus,
            nowStr,
            targetId
          ]);

          return new Response(JSON.stringify({
            success: true,
            data: { id: targetId, total_meals: totalMeals, status: nextStatus, signed_files_count: nextFiles.length }
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/meal-acceptance' && request.method === 'DELETE') {
        const auth = await requireCallerPermission(env, request, ['portal-baocao'], 'delete', 'Bạn không có quyền xóa biên bản nghiệm thu suất ăn');
        if (!auth.ok) return auth.response;

        try {
          await ensureMealAcceptanceTable(env);
          const targetId = String(searchParams.get('id') || '').trim();
          if (!targetId) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã biên bản cần xóa.' }), { status: 400, headers: corsHeaders });
          }

          const existing = await db.queryOne(env, `SELECT id, site_code FROM meal_acceptance_records WHERE id = ? LIMIT 1`, [targetId]);
          if (!existing) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy biên bản cần xóa.' }), { status: 404, headers: corsHeaders });
          }

          const caller = auth.caller;
          const isAdminCaller = Boolean(caller?.isMaster || caller?.user?.role_code === 'ADMIN');
          const userAssigned = caller?.user?.assigned_site ? extractSiteCode(caller.user.assigned_site).toUpperCase() : '';
          const restrictToSite = (!isAdminCaller && userAssigned && userAssigned !== 'ALL') ? userAssigned : '';
          if (restrictToSite && String(existing.site_code || '').toUpperCase() !== restrictToSite) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền xóa biên bản của điểm bán khác.' }), { status: 403, headers: corsHeaders });
          }

          await db.exec(env, `DELETE FROM meal_acceptance_records WHERE id = ?`, [targetId]);
          return new Response(JSON.stringify({ success: true, id: targetId }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      
            // 2.11.0 LẤY THÔNG TIN VÀ PHÂN QUYỀN MỚI NHẤT CỦA USER (/api/auth/me)
      if (pathname === '/api/auth/me' && request.method === 'GET') {
        const email = searchParams.get('email');
        if (!email) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu email' }), { status: 400, headers: corsHeaders });
        }

        const authCacheKey = 'auth_me_' + email.toLowerCase().trim();
        if (!isNoCache) {
          const cached = getMemoryCache(authCacheKey);
          if (cached) {
            const resp = new Response(JSON.stringify(cached), { headers: corsHeaders });
            resp.headers.set('X-D1-Cache', 'RAM-HIT');
            return resp;
          }
        }

        try {
          let user = await db.queryOne(env, `SELECT * FROM app_users WHERE email = ? LIMIT 1`, [email]);
          if (!user) {
            // Nếu chưa có trong DB nhưng là Owner
            if (email === 'trantuandai2508@gmail.com') {
              user = { id: 1, email, full_name: 'Trần Tuấn Đại', role_code: 'ADMIN', status: 'ACTIVE' };
            } else {
              return new Response(JSON.stringify({ success: false, error: 'User không tồn tại' }), { status: 404, headers: corsHeaders });
            }
          }

          // NẾU TÀI KHOẢN ĐÃ BỊ KHÓA -> CHẶN TUYỆT ĐỐI KHÔNG TRẢ VỀ QUYỀN
          if (user.status === 'LOCKED') {
            return new Response(JSON.stringify({
              success: false,
              isLocked: true,
              error: 'Tài khoản của bạn đã bị khóa bởi Quản trị viên. Bạn không có quyền truy cập hệ thống.',
              data: {
                user: {
                  id: user.id,
                  email: user.email,
                  fullName: repairAtobMojibake(user.full_name),
                  role: user.role_code,
                  status: 'LOCKED'
                },
                permissions: {}
              }
            }), { status: 403, headers: corsHeaders });
          }

          const permissions = await buildUserPermissions(env, user);
          const roleInfo = await db.queryOne(env, `SELECT * FROM app_roles WHERE role_code = ? LIMIT 1`, [user.role_code]).catch(() => null);

          let approvedRoles = [user.role_code];
          if (user.role_code === 'ADMIN' || user.email === 'trantuandai2508@gmail.com') {
            approvedRoles = ['ADMIN', 'BEP_TRUONG', 'KHO_TRUONG', 'KE_TOAN', 'NHAN_VIEN'];
          } else {
            const { rows: appReqs } = await db.query(env, `
              SELECT requested_role FROM access_requests WHERE user_email = ? AND status = 'APPROVED'
            `, [user.email]).catch(() => ({ rows: [] }));
            (appReqs || []).forEach(r => {
              if (r.requested_role && !approvedRoles.includes(r.requested_role)) {
                approvedRoles.push(r.requested_role);
              }
            });
          }

          const isMaster = isMasterEmail(user?.email);
          await ensureSystemTabVisibilityTable(env);
          const { rows: tabVisRows } = await db.query(env, `SELECT tab_id, is_hidden FROM system_tab_visibility`).catch(() => ({ rows: [] }));
          const tabVisibility = {};
          (tabVisRows || []).forEach(r => {
            tabVisibility[r.tab_id] = r.is_hidden === 1 || r.is_hidden === true;
          });

          const orderRow = await db.queryOne(env, `SELECT structure_json FROM system_tab_order WHERE id = 'GLOBAL_ORDER' LIMIT 1`).catch(() => null);
          let tabOrder = null;
          if (orderRow && orderRow.structure_json) {
            try {
              tabOrder = JSON.parse(orderRow.structure_json);
            } catch (e) {}
          }

          const authResponseData = {
            success: true,
            data: {
              user: {
                id: user.id,
                email: user.email,
                fullName: repairAtobMojibake(user.full_name),
                avatarUrl: user.avatar_url,
                role: user.role_code,
                roleName: roleInfo?.role_name || user.role_code,
                status: user.status,
                assignedSite: user.assigned_site || null,
                approvedRoles
              },
              role: user.role_code,
              roleName: roleInfo?.role_name || user.role_code,
              assignedSite: user.assigned_site || null,
              badgeColor: roleInfo?.badge_color || 'bg-brand-500',
              approvedRoles,
              permissions,
              isMasterOwner: isMaster,
              tabVisibility,
              tabOrder
            }
          };
          setMemoryCache(authCacheKey, authResponseData, 60);
          return new Response(JSON.stringify(authResponseData), { headers: corsHeaders });
        } catch (dbErr) {
          console.warn('D1 limit or connection fallback for /api/auth/me:', dbErr.message);
          const isOwner = isMasterEmail(email);
          const role = isOwner ? 'ADMIN' : 'NHAN_VIEN';
          const defaultPermissions = {};
          ALL_SYSTEM_FEATURES.forEach(f => {
            defaultPermissions[f] = { canView: isOwner, canCreate: isOwner, canEdit: isOwner, canDelete: isOwner };
          });
          return new Response(JSON.stringify({
            success: true,
            fallback: true,
            data: {
              user: {
                id: 1,
                email,
                fullName: email.split('@')[0],
                avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(email)}&background=465fff&color=fff&bold=true`,
                role,
                roleName: isOwner ? 'Ban Quản Trị Hệ Thống' : 'Nhân Viên Vận Hành',
                status: 'ACTIVE',
                approvedRoles: isOwner ? ['ADMIN', 'BEP_TRUONG', 'KHO_TRUONG', 'KE_TOAN', 'NHAN_VIEN'] : ['NHAN_VIEN']
              },
              role,
              roleName: isOwner ? 'Ban Quản Trị Hệ Thống' : 'Nhân Viên Vận Hành',
              badgeColor: isOwner ? 'rose' : 'gray',
              approvedRoles: isOwner ? ['ADMIN', 'BEP_TRUONG', 'KHO_TRUONG', 'KE_TOAN', 'NHAN_VIEN'] : ['NHAN_VIEN'],
              permissions: defaultPermissions
            }
          }), { headers: corsHeaders });
        }
      }

      // 2.11.1 GOOGLE AUTHENTICATION & RBAC (/api/auth/google)
      if (pathname === '/api/auth/google' && request.method === 'POST') {
        let email, fullName, avatarUrl, googleId, credential;
        try {
          const body = await request.json();
          ({ email, fullName, avatarUrl, googleId, credential } = body);

          // Nếu gửi credential dạng JWT token từ Google One Tap / GSI
          if (credential && !email) {
            try {
              const parts = credential.split('.');
              if (parts.length === 3) {
                let payloadBase64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
                while (payloadBase64.length % 4 !== 0) payloadBase64 += '=';
                const binaryStr = atob(payloadBase64);
                const bytes = Uint8Array.from(binaryStr, c => c.charCodeAt(0));
                const decodedJson = JSON.parse(new TextDecoder('utf-8').decode(bytes));
                email = decodedJson.email;
                fullName = decodedJson.name || decodedJson.given_name;
                avatarUrl = decodedJson.picture;
                googleId = decodedJson.sub;
              }
            } catch (errDec) {
              console.error('Error decoding Google JWT credential:', errDec);
            }
          }

          if (!email) {
            return new Response(JSON.stringify({ success: false, error: 'Không nhận được thông tin email từ Google' }), { status: 400, headers: corsHeaders });
          }
          email = String(email).trim().toLowerCase();

          // Xóa cache phân quyền cũ của email này để tránh trả trạng thái cũ khi vừa chuyển tài khoản
          try {
            if (typeof MEMORY_CACHE !== 'undefined' && MEMORY_CACHE?.delete) {
              MEMORY_CACHE.delete(`auth_me_caller_${email}`);
            }
          } catch (_) {}

          // 1. Tìm kiếm user trong app_users
          let user = await db.queryOne(env, `SELECT * FROM app_users WHERE LOWER(email) = LOWER(?) LIMIT 1`, [email]);

          if (user && user.full_name) {
            const repaired = repairAtobMojibake(user.full_name);
            if (repaired !== user.full_name) {
              user.full_name = repaired;
              await db.exec(env, `UPDATE app_users SET full_name = ? WHERE id = ?`, [repaired, user.id]).catch(() => {});
            }
          }

          // NẾU TÀI KHOẢN ĐÃ BỊ KHÓA -> CHẶN ĐĂNG NHẬP GOOGLE
          if (user && user.status === 'LOCKED') {
            return new Response(JSON.stringify({
              success: false,
              isLocked: true,
              error: 'Tài khoản Google này (' + email + ') đã bị khóa bởi Quản trị viên. Bạn không thể đăng nhập.'
            }), { status: 403, headers: corsHeaders });
          }

          if (!user) {
            // Xác định vai trò mặc định:
            // Chỉ tài khoản Master Owner mới mặc định ADMIN, các user mới khác mặc định là NHAN_VIEN
            let defaultRole = 'NHAN_VIEN';
            if (isMasterEmail(email)) {
              defaultRole = 'ADMIN';
            }

            user = await db.queryOne(env, {
              d1: `INSERT INTO app_users (email, full_name, avatar_url, google_id, role_code, auth_provider, status, last_login)
                   VALUES (?, ?, ?, ?, ?, 'google', 'ACTIVE', datetime('now')) RETURNING *`,
              pg: `INSERT INTO app_users (email, full_name, avatar_url, google_id, role_code, auth_provider, status, last_login)
                   VALUES (?, ?, ?, ?, ?, 'google', 'ACTIVE', now()) RETURNING *`
            }, [email, fullName || email.split('@')[0], avatarUrl || '', googleId || '', defaultRole]);
          } else {
            // Cập nhật thông tin Google, full_name chuẩn UTF-8 và last_login
            user = await db.queryOne(env, {
              d1: `UPDATE app_users
                   SET last_login = datetime('now'),
                       full_name = COALESCE(?, full_name),
                       avatar_url = COALESCE(?, avatar_url),
                       google_id = COALESCE(?, google_id),
                       updated_at = datetime('now')
                   WHERE id = ? RETURNING *`,
              pg: `UPDATE app_users
                   SET last_login = now(),
                       full_name = COALESCE(?, full_name),
                       avatar_url = COALESCE(?, avatar_url),
                       google_id = COALESCE(?, google_id),
                       updated_at = now()
                   WHERE id = ? RETURNING *`
            }, [fullName || null, avatarUrl || user.avatar_url, googleId || user.google_id, user.id]);
          }

          // 2. Lấy thông tin Role & Permissions
          const roleInfo = await db.queryOne(env, `SELECT * FROM app_roles WHERE role_code = ? LIMIT 1`, [user.role_code]) || {
            role_code: user.role_code,
            role_name: user.role_code,
            badge_color: 'stone'
          };

          const permissions = await buildUserPermissions(env, user);

          function getCleanInitials(name) {
            if (!name) return 'U';
            try {
              const cleaned = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
              const parts = cleaned.trim().split(/\s+/).filter(Boolean);
              if (parts.length === 0) return 'U';
              if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
              return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
            } catch (e) {
              return 'U';
            }
          }

          let approvedRoles = [user.role_code];
          if (user.role_code === 'ADMIN' || user.email === 'trantuandai2508@gmail.com') {
            approvedRoles = ['ADMIN', 'BEP_TRUONG', 'KHO_TRUONG', 'KE_TOAN', 'NHAN_VIEN'];
          } else {
            const { rows: appReqs } = await db.query(env, `
              SELECT requested_role FROM access_requests WHERE user_email = ? AND status = 'APPROVED'
            `, [user.email]);
            (appReqs || []).forEach(r => {
              if (r.requested_role && !approvedRoles.includes(r.requested_role)) {
                approvedRoles.push(r.requested_role);
              }
            });
          }

          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(writeUserActivityLog(env, {
              user_email: user.email,
              user_role: user.role_code || '',
              site_code: user.assigned_site || '',
              module_name: 'Xác thực',
              action_type: 'LOGIN',
              summary: `Đăng nhập hệ thống (${user.full_name || user.email})`,
              method: 'POST',
              endpoint: '/api/auth/google'
            }));
          }

          return new Response(JSON.stringify({
            success: true,
            message: 'Đăng nhập bằng Google thành công!',
            data: {
              id: user.id,
              email: user.email,
              fullName: user.full_name,
              avatarUrl: user.avatar_url || `https://ui-avatars.com/api/?name=${getCleanInitials(user.full_name || user.email)}&background=465fff&color=fff&bold=true`,
              role: user.role_code,
              roleName: roleInfo.role_name,
              badgeColor: roleInfo.badge_color,
              assignedSite: user.assigned_site || null,
              authProvider: user.auth_provider,
              approvedRoles,
              permissions
            }
          }), { headers: corsHeaders });
        } catch (err) {
          console.error('Google Auth API Error:', err);
          if (email) {
            console.warn('D1 limit or connection fallback for /api/auth/google:', err.message);
            const isOwner = isMasterEmail(email);
            const role = isOwner ? 'ADMIN' : 'NHAN_VIEN';
            const defaultPermissions = {};
            ALL_SYSTEM_FEATURES.forEach(f => {
              defaultPermissions[f] = { canView: isOwner, canCreate: isOwner, canEdit: isOwner, canDelete: isOwner };
            });
            return new Response(JSON.stringify({
              success: true,
              fallback: true,
              message: 'Đăng nhập Google thành công (Chế độ dự phòng D1 Quota)',
              data: {
                id: 1,
                email,
                fullName: fullName || email.split('@')[0],
                avatarUrl: avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(email)}&background=19723c&color=fff&bold=true`,
                role,
                roleName: isOwner ? 'Ban Quản Trị Hệ Thống' : 'Nhân Viên Vận Hành',
                badgeColor: isOwner ? 'rose' : 'gray',
                authProvider: 'google',
                approvedRoles: isOwner ? ['ADMIN', 'BEP_TRUONG', 'KHO_TRUONG', 'KE_TOAN', 'NHAN_VIEN'] : ['NHAN_VIEN'],
                permissions: defaultPermissions
              }
            }), { headers: corsHeaders });
          }
          return new Response(JSON.stringify({ success: false, error: err.message }), { status: 500, headers: corsHeaders });
        }
      }

      // 2.11.2 LẤY QUYỀN & VAI TRÒ HỆ THỐNG (/api/auth/roles-permissions)
      if (pathname === '/api/auth/roles-permissions' && request.method === 'GET') {
        const { rows: roles } = await db.query(env, `SELECT * FROM app_roles`);
        const { rows: perms } = await db.query(env, `SELECT * FROM role_permissions`);
        const { rows: rawUsers } = await db.query(env, `SELECT id, email, full_name, avatar_url, role_code, status, last_login FROM app_users ORDER BY id`);
        const users = (rawUsers || []).map(u => {
          const repaired = repairAtobMojibake(u.full_name);
          return { ...u, full_name: repaired || u.full_name };
        });

        return new Response(JSON.stringify({
          success: true,
          data: { roles, perms, users }
        }), { headers: corsHeaders });
      }

      // ======================================================================
      // 2.11.X MA TRẬN PHÂN QUYỀN USER & CHỨC NĂNG (USER PERMISSIONS MATRIX)
      // ======================================================================
      
      // 1. Lấy toàn bộ dữ liệu Ma Trận User x Chức Năng
      
      // 2.11.CLEAN DỌN DẸP TOÀN BỘ DỮ LIỆU DEMO (/api/admin/clean-demo-data)
      
      // Kiểm tra bảo mật cho tất cả route /api/admin/*
      if (pathname.startsWith('/api/admin/')) {
        if (env.ADMIN_KEY) {
          const authKey = request.headers.get('X-Admin-Key') || searchParams.get('admin_key');
          if (!authKey || authKey !== env.ADMIN_KEY) {
            return new Response(JSON.stringify({
              success: false,
              error: 'Không có quyền truy cập quản trị (Invalid X-Admin-Key)'
            }), { status: 403, headers: corsHeaders });
          }
        }
      }

      // Diagnostic DB status
      if (pathname === '/api/admin/db-status' && request.method === 'GET') {
        const isPg = db.getBackend(env) === 'supabase';
        let indexes = [];
        if (isPg) {
          const { rows } = await db.query(env, `
            SELECT indexname as name, tablename as tbl_name 
            FROM pg_indexes 
            WHERE schemaname = 'wms'
            ORDER BY tablename, indexname
          `);
          indexes = rows;
        } else {
          const { rows } = await db.query(env, "SELECT name, tbl_name FROM sqlite_master WHERE type='index'");
          indexes = rows;
        }

        const counts = {};
        const checkTables = ['transactions', 'app_users', 'branches', 'sites', 'don_hang', 'dinh_muc', 'nvl_items', 'fnb_monthly_summary', 'inventory_batches', 'purchase_orders', 'vouchers', 'dim_article_stock'];
        for (const tbl of checkTables) {
          try {
            const r = await db.queryOne(env, `SELECT COUNT(*) as c FROM ${tbl}`);
            counts[tbl] = r ? Number(r.c) : 0;
          } catch (e) {
            counts[tbl] = 'error: ' + e.message;
          }
        }
        return new Response(JSON.stringify({
          success: true,
          backend: db.getBackend(env),
          indexesCount: indexes ? indexes.length : 0,
          indexes: indexes || [],
          tableCounts: counts
        }), { headers: corsHeaders });
      }

      
      // Sync monthly summary from transactions table (Hỗ trợ sync riêng 1 tháng ?month=YYYY-MM)
      if (pathname === '/api/admin/sync-monthly-summary') {
        const monthParam = searchParams.get('month') || '';
        let targetMonth = monthParam ? normalizeMonth(monthParam) : '';
        if (targetMonth && targetMonth.includes('/')) {
          const parts = targetMonth.split('/');
          if (parts.length === 2) targetMonth = `${parts[1]}-${parts[0].padStart(2, '0')}`;
        }

        const isPg = db.getBackend(env) === 'supabase';
        if (isPg) {
          if (targetMonth) {
            await db.query(env, `SELECT wms.refresh_fnb_summaries($1)`, [targetMonth]);
          } else {
            await db.query(env, `SELECT wms.refresh_fnb_summaries(NULL)`);
          }
        } else {
          let syncSql = `
            INSERT OR REPLACE INTO fnb_monthly_summary (
              month_period, site_code, site_name, region,
              total_bills, active_days, net_revenue, gross_revenue,
              discount, food_cost, dine_in_rev, takeaway_rev, catering_rev
            )
            SELECT 
              SUBSTR(billing_date, 1, 7) as month_period,
              ma_cua_hang as site_code,
              COALESCE(ten_cua_hang, ma_cua_hang) as site_name,
              COALESCE(vung_mien, 'Miền Nam') as region,
              COUNT(DISTINCT so_hoa_don) as total_bills,
              COUNT(DISTINCT billing_date) as active_days,
              COALESCE(SUM(thanh_tien_truoc_thue), 0) as net_revenue,
              COALESCE(SUM(tong_tien_billing), 0) as gross_revenue,
              COALESCE(SUM(ck_truoc_thue), 0) as discount,
              COALESCE(SUM(gia_von), 0) as food_cost,
              COALESCE(SUM(CASE WHEN LOWER(ten_kenh_ban_hang) LIKE '%tại chỗ%' THEN thanh_tien_truoc_thue ELSE 0 END), 0) as dine_in_rev,
              COALESCE(SUM(CASE WHEN LOWER(ten_kenh_ban_hang) LIKE '%mang đi%' THEN thanh_tien_truoc_thue ELSE 0 END), 0) as takeaway_rev,
              COALESCE(SUM(CASE WHEN LOWER(ten_kenh_ban_hang) LIKE '%suất ăn%' THEN thanh_tien_truoc_thue ELSE 0 END), 0) as catering_rev
            FROM transactions
            WHERE billing_date IS NOT NULL AND billing_date != ''
          `;

          let binds = [];
          if (targetMonth) {
            const mRange = getMonthRange(targetMonth);
            syncSql += ` AND billing_date >= ? AND billing_date <= ?`;
            binds.push(mRange.start, mRange.end);
          }
          syncSql += ` GROUP BY SUBSTR(billing_date, 1, 7), ma_cua_hang`;
          await db.exec(env, syncSql, binds);
        }

        // Xóa sạch bộ nhớ đệm RAM Cache và Edge Cache
        invalidateMemoryCache('/api/fnb');

        let querySummaries = 'SELECT month_period, site_code, net_revenue FROM fnb_monthly_summary';
        let queryBinds = [];
        if (targetMonth) {
          querySummaries += ' WHERE month_period = ?';
          queryBinds.push(targetMonth);
        }
        const { rows: summaries } = await db.query(env, querySummaries, queryBinds);

        return new Response(JSON.stringify({
          success: true,
          message: targetMonth 
            ? `Đã tổng hợp số liệu tháng ${targetMonth} thành công!` 
            : 'Đã tổng hợp toàn bộ số liệu fnb_monthly_summary thành công!',
          month: targetMonth || 'all',
          count: summaries ? summaries.length : 0,
          summaries: summaries || []
        }), { headers: corsHeaders });
      }

      // 3.4.2 POST /api/admin/sync-dim-article-stock - Nạp danh mục mặt hàng theo từng điểm bán từ local SQL Server
      if (pathname === '/api/admin/sync-dim-article-stock' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const items = body.items || [];
        if (!items.length) {
          return new Response(JSON.stringify({ success: false, error: 'Không có dữ liệu items' }), { status: 400, headers: corsHeaders });
        }

        let count = 0;
        await db.withTransaction(env, async tx => {
          for (const it of items) {
            const site = it.site || '';
            const mat = it.material || '';
            if (!site || !mat) continue;
            await tx.query({
              d1: `INSERT OR REPLACE INTO dim_article_stock (site, site_name, nganh_hang, nhom_hang, material, material_desc, entry_unit, price, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
              pg: `INSERT INTO dim_article_stock (site, site_name, nganh_hang, nhom_hang, material, material_desc, entry_unit, price, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, now()) ON CONFLICT (site, material) DO UPDATE SET site_name = EXCLUDED.site_name, nganh_hang = EXCLUDED.nganh_hang, nhom_hang = EXCLUDED.nhom_hang, material_desc = EXCLUDED.material_desc, entry_unit = EXCLUDED.entry_unit, price = EXCLUDED.price, updated_at = now()`
            }, [
              site,
              it.site_name || '',
              it.nganh_hang || '',
              it.nhom_hang || '',
              mat,
              it.material_desc || '',
              it.entry_unit || '',
              Number(it.price) || 0
            ]);
            count++;
          }
        });

        invalidateMemoryCache('/api/fnb/stock');

        return new Response(JSON.stringify({
          success: true,
          count: count,
          message: `Đã lưu thành công ${count} mặt hàng vào dim_article_stock`
        }), { headers: corsHeaders });
      }

      if (pathname === '/api/admin/clean-demo-data') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Chỉ Quản trị viên mới được dọn dữ liệu demo');
        if (!auth.ok) return auth.response;
        await autoCleanDemoData(env);
        const { rows: remainingUsers } = await db.query(env, `SELECT id, email, full_name, role_code, status FROM app_users`);
        return new Response(JSON.stringify({
          success: true,
          message: 'Đã xóa toàn bộ dữ liệu demo thành công',
          remainingUsers: remainingUsers || []
        }), { headers: corsHeaders });
      }

      // GET & POST /api/auth/role-permissions - Đọc & lưu ma trận phân quyền mặc định theo từng Vai trò (Role)
      if (pathname === '/api/auth/role-permissions' && request.method === 'GET') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', 'view', 'Bạn không có quyền xem phân quyền theo vai trò');
        if (!auth.ok) return auth.response;
        const { rows: perms } = await db.query(env, `SELECT role_code, feature_code, can_view, can_create, can_edit, can_delete FROM role_permissions`);
        const map = {};
        (perms || []).forEach(p => {
          const rc = String(p.role_code || '').toUpperCase();
          const fc = String(p.feature_code || '').trim();
          if (!rc || !fc) return;
          if (!map[rc]) map[rc] = {};
          map[rc][fc] = {
            can_view: Number(p.can_view) === 1,
            can_create: Number(p.can_create) === 1,
            can_edit: Number(p.can_edit) === 1,
            can_delete: Number(p.can_delete) === 1
          };
        });
        return new Response(JSON.stringify({ success: true, data: map }), { headers: corsHeaders });
      }

      if (pathname === '/api/auth/role-permissions' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', 'edit', 'Bạn không có quyền cấu hình phân quyền theo vai trò');
        if (!auth.ok) return auth.response;
        try {
          const body = await request.json().catch(() => ({}));
          const roleCode = String(body.roleCode || body.role_code || '').trim().toUpperCase();
          const permissions = body.permissions && typeof body.permissions === 'object' ? body.permissions : null;
          if (!roleCode || !permissions) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu roleCode hoặc danh sách permissions' }), { status: 400, headers: corsHeaders });
          }

          await db.withClient(env, async (conn) => {
            for (const [featureCodeRaw, flags] of Object.entries(permissions)) {
              const featureCode = String(featureCodeRaw || '').trim();
              if (!featureCode || !flags || typeof flags !== 'object') continue;
              const v = flags.can_view ? 1 : 0;
              const c = v && flags.can_create ? 1 : 0;
              const e = v && flags.can_edit ? 1 : 0;
              const d = v && flags.can_delete ? 1 : 0;
              const existing = await conn.queryOne(
                `SELECT id FROM role_permissions WHERE UPPER(role_code) = UPPER(?) AND feature_code = ? LIMIT 1`,
                [roleCode, featureCode]
              );
              if (existing?.id) {
                await conn.exec(
                  `UPDATE role_permissions SET can_view = ?, can_create = ?, can_edit = ?, can_delete = ? WHERE id = ?`,
                  [v, c, e, d, existing.id]
                );
              } else {
                await conn.exec(
                  `INSERT INTO role_permissions (role_code, feature_code, can_view, can_create, can_edit, can_delete) VALUES (?, ?, ?, ?, ?, ?)`,
                  [roleCode, featureCode, v, c, e, d]
                );
              }
            }
          });

          // Clear RAM caches so updated role permissions apply immediately
          if (typeof MEMORY_CACHE !== 'undefined' && MEMORY_CACHE?.clear) {
            MEMORY_CACHE.clear();
          }

          return new Response(JSON.stringify({
            success: true,
            roleCode,
            message: `Đã lưu phân quyền cho vai trò ${roleCode} thành công!`
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/auth/users-matrix' && request.method === 'GET') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', 'view', 'Bạn không có quyền xem Ma trận phân quyền');
        if (!auth.ok) return auth.response;

        const matrixRaw = await db.withClient(env, async (conn) => {
          const { rows: roles } = await conn.query(`SELECT * FROM app_roles`);
          const { rows: perms } = await conn.query(`SELECT * FROM role_permissions`);
          const { rows: rawUsers } = await conn.query(`SELECT id, email, full_name, avatar_url, role_code, status, assigned_site, last_login, created_at FROM app_users ORDER BY id ASC`);
          const { rows: userPerms } = await conn.query(`SELECT * FROM user_permissions`);
          const { rows: settingRows } = await conn.query(`
            SELECT setting_key, setting_value
            FROM system_settings
            WHERE setting_key IN ('new_user_default_permissions', 'custom_tab_labels_json')
          `).catch(() => ({ rows: [] }));
          return { roles, perms, rawUsers, userPerms, settingRows };
        });

        const { roles, perms, rawUsers, userPerms, settingRows } = matrixRaw;
        let newUserDefaultPermissions = null;
        let customLabels = null;
        for (const sr of (settingRows || [])) {
          try {
            if (sr.setting_key === 'new_user_default_permissions' && sr.setting_value) {
              newUserDefaultPermissions = JSON.parse(sr.setting_value);
            } else if (sr.setting_key === 'custom_tab_labels_json' && sr.setting_value) {
              customLabels = JSON.parse(sr.setting_value);
            }
          } catch (_) {}
        }

        const users = (rawUsers || []).map(u => {
          const repaired = repairAtobMojibake(u.full_name);
          return { ...u, full_name: repaired || u.full_name };
        });

        const features = [
          // Nhóm 1: Doanh Thu & P&L
          { code: 'fnb-chain', name: 'Toàn Chuỗi & Xếp Hạng', group: 'fnb-finance', groupName: 'Doanh Thu & P&L', icon: 'trophy', color: 'rose' },
          { code: 'fnb-pl', name: 'Báo Cáo P&L Điểm Bán', group: 'fnb-finance', groupName: 'Doanh Thu & P&L', icon: 'pie-chart', color: 'rose' },
          { code: 'fnb-pos', name: 'Doanh Thu POS & Bán Lẻ', group: 'fnb-finance', groupName: 'Doanh Thu & P&L', icon: 'zap', color: 'rose' },
          
          // Nhóm 2: Bếp & Tồn Kho Điểm Bán
          { code: 'fnb-stock', name: 'Ma Trận Tồn Kho', group: 'fnb-inventory', groupName: 'Bếp & Tồn Kho Điểm Bán', icon: 'boxes', color: 'emerald' },
          { code: 'fnb-counts', name: 'Kiểm Kê Hằng Ngày', group: 'fnb-inventory', groupName: 'Bếp & Tồn Kho Điểm Bán', icon: 'clipboard-check', color: 'emerald' },
          { code: 'fnb-receipts', name: 'Nhập kho tại site', group: 'fnb-inventory', groupName: 'Bếp & Tồn Kho Điểm Bán', icon: 'package-plus', color: 'emerald' },
          { code: 'fnb-kitchen-issue', name: 'Xuất Kho Sử Dụng', group: 'fnb-inventory', groupName: 'Bếp & Tồn Kho Điểm Bán', icon: 'cooking-pot', color: 'emerald' },
          { code: 'fnb-waste', name: 'Hủy Hàng & Hao Hụt', group: 'fnb-inventory', groupName: 'Bếp & Tồn Kho Điểm Bán', icon: 'trash-2', color: 'emerald' },
          
          // Nhóm 3: Kho Tổng WMS
          { code: 'wh-dashboard', name: 'Tổng Quan Kho Vận', group: 'wh-wms', groupName: 'Kho Tổng WMS', icon: 'layout-dashboard', color: 'amber' },
          { code: 'wh-stock', name: 'Hạn dùng & Hàng cận date', group: 'wh-wms', groupName: 'Kho Tổng WMS', icon: 'layers', color: 'amber' },
          { code: 'wh-reorder', name: 'Cảnh báo sắp hết hàng', group: 'wh-wms', groupName: 'Kho Tổng WMS', icon: 'alert-triangle', color: 'amber' },
          { code: 'wh-leadtime', name: 'Tiến độ giao hàng NCC', group: 'wh-wms', groupName: 'Kho Tổng WMS', icon: 'clock', color: 'amber' },
          { code: 'wh-posap', name: 'Tồn Kho', group: 'wh-wms', groupName: 'Kho Tổng WMS', icon: 'shopping-cart', color: 'amber' },
          
          // Nhóm 4: Portal Nghiệp Vụ
          { code: 'portal-voucher', name: 'Tải Lên Chứng Từ', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'file-text', color: 'blue' },
          { code: 'fnb-input-invoices', name: 'Hóa Đơn Đầu Vào', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'receipt', color: 'blue' },
          { code: 'portal-search', name: 'Tra Cứu Chứng Từ', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'search', color: 'blue' },
          { code: 'portal-order', name: 'Đặt Hàng Vật Tư', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'shopping-bag', color: 'blue' },
          { code: 'portal-history', name: 'Lịch Sử Đặt Hàng', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'history', color: 'blue' },
          { code: 'portal-baocao', name: 'Báo Cáo Suất Ăn Ca', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'utensils', color: 'blue' },
          { code: 'bom-planner', name: 'BOM & Đặt Hàng Bếp', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'chef-hat', color: 'blue' },
          { code: 'portal-docs', name: 'Kho Tài Liệu Site', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'folder-open', color: 'blue' },
          { code: 'portal-kiemke', name: 'Kiểm Kê Tồn Kho Kỳ', group: 'portal-ops', groupName: 'Portal Nghiệp Vụ', icon: 'check-square', color: 'blue' },
          
          // Nhóm 5: Hệ Thống
          { code: 'fnb-sites', name: 'Danh mục Site SACN', group: 'sys-admin', groupName: 'Hệ Thống & Danh Mục', icon: 'building-2', color: 'purple' },
          { code: 'hr-employees', name: 'Quản Lý Nhân Sự', group: 'sys-admin', groupName: 'Hệ Thống & Danh Mục', icon: 'users', color: 'purple' },
          { code: 'ops-tasks', name: 'Giao Việc & Điều Phối Site', group: 'sys-admin', groupName: 'Hệ Thống & Danh Mục', icon: 'send', color: 'purple' },
          { code: 'user-matrix', name: 'Phân quyền tài khoản', group: 'sys-admin', groupName: 'Hệ Thống & Danh Mục', icon: 'users-cog', color: 'purple' },
          { code: 'view-prices', name: 'Xem Giá & Thành Tiền', group: 'sys-admin', groupName: 'Hệ Thống & Danh Mục', icon: 'dollar-sign', color: 'purple' }
        ];

        // Đồng bộ tên Tab tùy chỉnh từ Cấu hình hệ thống (nếu có)
        if (customLabels && typeof customLabels === 'object') {
          features.forEach(f => {
            if (typeof customLabels[f.code] === 'string' && customLabels[f.code].trim()) {
              f.name = customLabels[f.code].trim();
            }
          });
        }

        return new Response(JSON.stringify({
          success: true,
          data: {
            users,
            roles: roles || [],
            rolePermissions: perms || [],
            userPermissions: userPerms || [],
            newUserDefaultPermissions,
            features
          }
        }), { headers: corsHeaders });
      }

      // 2. Toggle Phân Quyền hoặc Cắt Quyền cho từng user đối với từng chức năng
      if (pathname === '/api/auth/user-permissions/toggle' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Bạn không có quyền thay đổi phân quyền người dùng');
        if (!auth.ok) return auth.response;

        await ensureUserPermissionsTable(env);
        const { userEmail, featureCode, action } = await request.json(); // action: 'GRANT', 'REVOKE', 'RESET'
        if (!userEmail || !featureCode) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu userEmail hoặc featureCode' }), { status: 400, headers: corsHeaders });
        }

        if (action === 'RESET') {
          await db.exec(env, `DELETE FROM user_permissions WHERE user_email = ? AND feature_code = ?`, [userEmail, featureCode]);
          invalidateMemoryCache('auth_me_');
          return new Response(JSON.stringify({ success: true, message: 'Đã khôi phục quyền mặc định theo vai trò' }), { headers: corsHeaders });
        }

        const canView = action === 'GRANT' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
        const canCreate = action === 'GRANT' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
        const canEdit = action === 'GRANT' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
        const canDelete = action === 'GRANT' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);

        await db.exec(env, {
          d1: `INSERT INTO user_permissions (user_email, feature_code, can_view, can_create, can_edit, can_delete, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
               ON CONFLICT(user_email, feature_code) DO UPDATE SET
                 can_view = excluded.can_view,
                 can_create = excluded.can_create,
                 can_edit = excluded.can_edit,
                 can_delete = excluded.can_delete,
                 updated_at = datetime('now')`,
          pg: `INSERT INTO user_permissions (user_email, feature_code, can_view, can_create, can_edit, can_delete, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, now())
               ON CONFLICT(user_email, feature_code) DO UPDATE SET
                 can_view = excluded.can_view,
                 can_create = excluded.can_create,
                 can_edit = excluded.can_edit,
                 can_delete = excluded.can_delete,
                 updated_at = now()`
        }, [userEmail, featureCode, canView, canCreate, canEdit, canDelete]);

        invalidateMemoryCache('auth_me_');
        invalidateMemoryCache('/api/system/tab-visibility');
        return new Response(JSON.stringify({
          success: true,
          message: action === 'GRANT' ? `Đã CẤP quyền ${featureCode} cho ${userEmail}` : `Đã CẮT quyền ${featureCode} của ${userEmail}`
        }), { headers: corsHeaders });
      }

      // 3. Reset toàn bộ quyền của 1 user về mặc định theo Role
      if (pathname === '/api/auth/user-permissions/reset-user' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Bạn không có quyền khôi phục phân quyền người dùng');
        if (!auth.ok) return auth.response;

        const { userEmail } = await request.json();
        if (!userEmail) return new Response(JSON.stringify({ success: false, error: 'Thiếu userEmail' }), { status: 400, headers: corsHeaders });
        await db.exec(env, `DELETE FROM user_permissions WHERE user_email = ?`, [userEmail]);
        invalidateMemoryCache('auth_me_');
        invalidateMemoryCache('/api/system/tab-visibility');
        return new Response(JSON.stringify({ success: true, message: `Đã khôi phục toàn bộ quyền của ${userEmail} về vai trò gốc` }), { headers: corsHeaders });
      }

      // 3.5. Cấp hoặc Khóa / Cắt toàn bộ quyền các tab cho 1 user
      if (pathname === '/api/auth/user-permissions/bulk-set' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Bạn không có quyền phân quyền hàng loạt cho người dùng');
        if (!auth.ok) return auth.response;

        await ensureUserPermissionsTable(env);
        const { userEmail, action } = await request.json(); // action: 'REVOKE_ALL' or 'GRANT_ALL'
        if (!userEmail || !action) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu userEmail hoặc action' }), { status: 400, headers: corsHeaders });
        }

        const canView = action === 'GRANT_ALL' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
        const canCreate = action === 'GRANT_ALL' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
        const canEdit = action === 'GRANT_ALL' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
        const canDelete = action === 'GRANT_ALL' ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);

        for (const fCode of ALL_SYSTEM_FEATURES) {
          await db.exec(env, {
            d1: `INSERT INTO user_permissions (user_email, feature_code, can_view, can_create, can_edit, can_delete, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
                 ON CONFLICT(user_email, feature_code) DO UPDATE SET
                   can_view = excluded.can_view,
                   can_create = excluded.can_create,
                   can_edit = excluded.can_edit,
                   can_delete = excluded.can_delete,
                   updated_at = datetime('now')`,
            pg: `INSERT INTO user_permissions (user_email, feature_code, can_view, can_create, can_edit, can_delete, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, now())
                 ON CONFLICT(user_email, feature_code) DO UPDATE SET
                   can_view = excluded.can_view,
                   can_create = excluded.can_create,
                   can_edit = excluded.can_edit,
                   can_delete = excluded.can_delete,
                   updated_at = now()`
          }, [userEmail, fCode, canView, canCreate, canEdit, canDelete]);
        }

        invalidateMemoryCache('auth_me_');
        invalidateMemoryCache('/api/system/tab-visibility');
        return new Response(JSON.stringify({
          success: true,
          message: action === 'GRANT_ALL'
            ? `Đã CẤP TOÀN BỘ quyền các tab cho ${userEmail}`
            : `Đã KHÓA / CẮT TOÀN BỘ quyền các tab của ${userEmail}`
        }), { headers: corsHeaders });
      }

      // 3.6. Lưu phân quyền chi tiết (Xem / Tạo / Sửa / Xóa) theo từng User và từng Tab
      if (pathname === '/api/auth/user-permissions/save-granular' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Bạn không có quyền cập nhật phân quyền chi tiết');
        if (!auth.ok) return auth.response;

        await ensureUserPermissionsTable(env);
        const { userEmail, permissions } = await request.json();
        if (!userEmail || !Array.isArray(permissions)) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu userEmail hoặc danh sách permissions' }), { status: 400, headers: corsHeaders });
        }

        for (const item of permissions) {
          if (!item || !item.featureCode) continue;
          const cv = item.canView ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
          const cc = (item.canView && item.canCreate) ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
          const ce = (item.canView && item.canEdit) ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);
          const cd = (item.canView && item.canDelete) ? (db.isPg(env) ? true : 1) : (db.isPg(env) ? false : 0);

          await db.exec(env, {
            d1: `INSERT INTO user_permissions (user_email, feature_code, can_view, can_create, can_edit, can_delete, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
                 ON CONFLICT(user_email, feature_code) DO UPDATE SET
                   can_view = excluded.can_view,
                   can_create = excluded.can_create,
                   can_edit = excluded.can_edit,
                   can_delete = excluded.can_delete,
                   updated_at = datetime('now')`,
            pg: `INSERT INTO user_permissions (user_email, feature_code, can_view, can_create, can_edit, can_delete, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, now())
                 ON CONFLICT(user_email, feature_code) DO UPDATE SET
                   can_view = excluded.can_view,
                   can_create = excluded.can_create,
                   can_edit = excluded.can_edit,
                   can_delete = excluded.can_delete,
                   updated_at = now()`
          }, [userEmail, item.featureCode, cv, cc, ce, cd]);
        }

        invalidateMemoryCache('auth_me_');
        invalidateMemoryCache('/api/system/tab-visibility');
        return new Response(JSON.stringify({
          success: true,
          message: `Đã lưu phân quyền chi tiết (Xem/Tạo/Sửa/Xóa) cho ${userEmail}`
        }), { headers: corsHeaders });
      }

      // 4. Cập nhật Vai trò (Role) cho User
      if (pathname === '/api/auth/users/update-role' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Bạn không có quyền cập nhật vai trò người dùng');
        if (!auth.ok) return auth.response;

        const { userEmail, roleCode, resetPermissions } = await request.json();
        if (!userEmail || !roleCode) return new Response(JSON.stringify({ success: false, error: 'Thiếu userEmail hoặc roleCode' }), { status: 400, headers: corsHeaders });
        await db.exec(env, `UPDATE app_users SET role_code = ? WHERE email = ?`, [roleCode, userEmail]);
        if (resetPermissions) {
          await db.exec(env, `DELETE FROM user_permissions WHERE user_email = ?`, [userEmail]);
        }
        invalidateMemoryCache('auth_me_');
        invalidateMemoryCache('/api/system/tab-visibility');
        return new Response(JSON.stringify({ success: true, message: `Đã cập nhật vai trò ${roleCode} cho ${userEmail}` }), { headers: corsHeaders });
      }

      // 5. Khóa / Mở khóa tài khoản User
      if (pathname === '/api/auth/users/toggle-status' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Bạn không có quyền khóa hoặc mở khóa tài khoản người dùng');
        if (!auth.ok) return auth.response;

        const { userEmail, status } = await request.json(); // 'ACTIVE' or 'LOCKED'
        if (!userEmail || !status) return new Response(JSON.stringify({ success: false, error: 'Thiếu thông tin' }), { status: 400, headers: corsHeaders });
        await db.exec(env, `UPDATE app_users SET status = ? WHERE email = ?`, [status, userEmail]);
        invalidateMemoryCache('auth_me_');
        invalidateMemoryCache('/api/system/tab-visibility');
        return new Response(JSON.stringify({ success: true, message: `Đã ${status === 'ACTIVE' ? 'mở khóa' : 'khóa'} tài khoản ${userEmail}` }), { headers: corsHeaders });
      }

      // 6. Thêm tài khoản User mới
      if (pathname === '/api/auth/users/create' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['create', 'edit'], 'Bạn không có quyền thêm tài khoản người dùng mới');
        if (!auth.ok) return auth.response;

        const { email, fullName, roleCode } = await request.json();
        if (!email) return new Response(JSON.stringify({ success: false, error: 'Email là bắt buộc' }), { status: 400, headers: corsHeaders });
        const cleanEmail = email.trim().toLowerCase();
        const existing = await db.queryOne(env, `SELECT id FROM app_users WHERE email = ? LIMIT 1`, [cleanEmail]);
        if (existing) {
          return new Response(JSON.stringify({ success: false, error: 'Tài khoản email này đã tồn tại trong hệ thống' }), { status: 400, headers: corsHeaders });
        }
        const safeName = (fullName || cleanEmail.split('@')[0]).trim();
        const initialRole = roleCode || 'NHAN_VIEN';
        const avatarUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(safeName)}&background=465fff&color=fff&bold=true`;
        await db.exec(env, {
          d1: `INSERT INTO app_users (email, full_name, avatar_url, role_code, auth_provider, status, created_at)
               VALUES (?, ?, ?, ?, 'GOOGLE', 'ACTIVE', datetime('now'))`,
          pg: `INSERT INTO app_users (email, full_name, avatar_url, role_code, auth_provider, status, created_at)
               VALUES (?, ?, ?, ?, 'GOOGLE', 'ACTIVE', now())`
        }, [cleanEmail, safeName, avatarUrl, initialRole]);

        return new Response(JSON.stringify({ success: true, message: `Đã thêm người dùng ${cleanEmail} thành công` }), { headers: corsHeaders });
      }

      // ======================================================================
      // 2.11.TV QUẢN LÝ ẨN/HIỆN TAB TOÀN HỆ THỐNG (CHỈ DÀNH RIÊNG trantuandai2508)
      // ======================================================================
      if (pathname === '/api/system/tab-visibility' && request.method === 'GET') {
        const result = await db.withClient(env, async (conn) => {
          const { rows } = await conn.query(`SELECT tab_id, is_hidden, updated_by, updated_at FROM system_tab_visibility`).catch(() => ({ rows: [] }));
          const orderRow = await conn.queryOne(`SELECT structure_json FROM system_tab_order WHERE id = 'GLOBAL_ORDER' LIMIT 1`).catch(() => null);
          const lblRow = await conn.queryOne(`SELECT setting_value FROM system_settings WHERE setting_key = 'custom_tab_labels_json' LIMIT 1`).catch(() => null);
          return { rows, orderRow, lblRow };
        });

        const visibilityMap = {};
        (result.rows || []).forEach(r => {
          visibilityMap[r.tab_id] = r.is_hidden === 1 || r.is_hidden === true || r.is_hidden === '1';
        });

        let tabOrder = null;
        if (result.orderRow && result.orderRow.structure_json) {
          try {
            tabOrder = JSON.parse(result.orderRow.structure_json);
          } catch (e) {}
        }

        let customTabLabels = {};
        if (result.lblRow && result.lblRow.setting_value) {
          try {
            const parsed = JSON.parse(result.lblRow.setting_value);
            if (parsed && typeof parsed === 'object') customTabLabels = parsed;
          } catch (e) {}
        }

        const payload = {
          success: true,
          data: visibilityMap,
          tabOrder,
          customTabLabels,
          masterEmail: 'trantuandai2508@gmail.com'
        };
        return createCachedResponse(payload, 60, corsHeaders, isNoCache, url, request, ctx);
      }

      if (pathname === '/api/system/tab-visibility' && request.method === 'POST') {
        await ensureSystemTabVisibilityTable(env);
        const caller = await getCallerPermissions(env, request);
        const body = await request.json().catch(() => ({}));
        const { tabId, isHidden, tabOrder } = body;
        const requestorEmail = caller?.user?.email || body.requestorEmail || request.headers.get('X-User-Email') || '';
        const bulkUpdates = body.bulkUpdates || body.visibility;

        // BẢO MẬT TUYỆT ĐỐI: CHỈ DUY NHẤT TÀI KHOẢN trantuandai2508@gmail.com ĐƯỢC PHÉP CẤU HÌNH
        const isMaster = Boolean((caller && caller.isMaster) || isMasterEmail(requestorEmail));
        if (!isMaster) {
          return new Response(JSON.stringify({
            success: false,
            error: 'Từ chối truy cập: Chức năng phân quyền ẩn/hiện tab chỉ dành riêng cho tài khoản trantuandai2508.'
          }), { status: 403, headers: corsHeaders });
        }

        if (bulkUpdates && typeof bulkUpdates === 'object') {
          for (const [tId, hiddenVal] of Object.entries(bulkUpdates)) {
            const hVal = (hiddenVal === true || hiddenVal === 1 || hiddenVal === '1') ? 1 : 0;
            await db.exec(env, `
              INSERT INTO system_tab_visibility (tab_id, is_hidden, updated_by, updated_at)
              VALUES (?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(tab_id) DO UPDATE SET
                is_hidden = EXCLUDED.is_hidden,
                updated_by = EXCLUDED.updated_by,
                updated_at = CURRENT_TIMESTAMP
            `, [tId, hVal, requestorEmail]).catch(err => {
              console.error(`Error saving tab visibility for ${tId}:`, err);
            });
          }
        } else if (tabId) {
          const hVal = (isHidden === true || isHidden === 1 || isHidden === '1') ? 1 : 0;
          await db.exec(env, `
            INSERT INTO system_tab_visibility (tab_id, is_hidden, updated_by, updated_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(tab_id) DO UPDATE SET
              is_hidden = EXCLUDED.is_hidden,
              updated_by = EXCLUDED.updated_by,
              updated_at = CURRENT_TIMESTAMP
          `, [tabId, hVal, requestorEmail]).catch(err => {
            console.error(`Error saving tab visibility for ${tabId}:`, err);
          });
        }

        // Lưu cấu trúc thứ tự vị trí các tab nếu có truyền vào
        if (tabOrder && Array.isArray(tabOrder)) {
          await db.exec(env, `
            INSERT INTO system_tab_order (id, structure_json, updated_by, updated_at)
            VALUES ('GLOBAL_ORDER', ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              structure_json = EXCLUDED.structure_json,
              updated_by = EXCLUDED.updated_by,
              updated_at = CURRENT_TIMESTAMP
          `, [JSON.stringify(tabOrder), requestorEmail]).catch(err => {
            console.error('Error saving system_tab_order:', err);
          });
        }

        invalidateMemoryCache('auth_me_');
        invalidateMemoryCache('/api/system/tab-visibility');
        return new Response(JSON.stringify({
          success: true,
          message: 'Đã cập nhật trạng thái ẩn/hiện và thứ tự vị trí các tab hệ thống thành công!'
        }), { headers: corsHeaders });
      }

      // ======================================================================
      // 2.11.DEF CẤU HÌNH QUYỀN MẶC ĐỊNH CHO USER MỚI (ADMIN / MASTER)
      // ======================================================================
      if (pathname === '/api/auth/default-user-permissions' && request.method === 'GET') {
        await ensureSystemSettingsTable(env);
        const defRow = await db.queryOne(env, `SELECT setting_value, updated_by, updated_at FROM system_settings WHERE setting_key = 'new_user_default_permissions' LIMIT 1`).catch(() => null);
        const fallbackPerms = {};
        const defaultList = ['fnb-stock', 'fnb-counts', 'fnb-kitchen-issue', 'portal-baocao', 'portal-order'];
        ALL_SYSTEM_FEATURES.forEach(f => {
          const isDef = defaultList.includes(f);
          fallbackPerms[f] = { canView: isDef, canCreate: isDef, canEdit: false, canDelete: false };
        });

        let permsMap = fallbackPerms;
        let isCustom = false;
        if (defRow && defRow.setting_value) {
          try {
            const parsed = JSON.parse(defRow.setting_value);
            if (parsed && typeof parsed === 'object') {
              permsMap = { ...fallbackPerms };
              ALL_SYSTEM_FEATURES.forEach(f => {
                if (parsed[f]) {
                  permsMap[f] = {
                    canView: Boolean(parsed[f].canView),
                    canCreate: Boolean(parsed[f].canCreate),
                    canEdit: Boolean(parsed[f].canEdit),
                    canDelete: Boolean(parsed[f].canDelete)
                  };
                }
              });
              isCustom = true;
            }
          } catch (_) {}
        }

        return new Response(JSON.stringify({
          success: true,
          data: permsMap,
          isCustom,
          updatedBy: defRow?.updated_by || null,
          updatedAt: defRow?.updated_at || null
        }), { headers: corsHeaders });
      }

      if (pathname === '/api/auth/default-user-permissions' && request.method === 'POST') {
        await ensureSystemSettingsTable(env);
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Chỉ ADMIN hoặc Master Owner được cấu hình quyền mặc định cho User mới');
        if (!auth.ok) return auth.response;
        const caller = auth.caller;

        const body = await request.json().catch(() => ({}));
        const perms = body.permissions || body.data || {};
        const requestorEmail = caller?.user?.email || body.requestorEmail || request.headers.get('X-User-Email') || 'ADMIN';
        const cleanMap = {};
        ALL_SYSTEM_FEATURES.forEach(f => {
          const p = perms[f] || {};
          cleanMap[f] = {
            canView: Boolean(p.canView),
            canCreate: Boolean(p.canCreate),
            canEdit: Boolean(p.canEdit),
            canDelete: Boolean(p.canDelete)
          };
        });

        await db.exec(env, `
          INSERT INTO system_settings (setting_key, setting_value, value_type, updated_by, updated_at)
          VALUES ('new_user_default_permissions', ?, 'json', ?, CURRENT_TIMESTAMP)
          ON CONFLICT(setting_key) DO UPDATE SET
            setting_value = EXCLUDED.setting_value,
            value_type = EXCLUDED.value_type,
            updated_by = EXCLUDED.updated_by,
            updated_at = CURRENT_TIMESTAMP
        `, [JSON.stringify(cleanMap), requestorEmail]);

        invalidateMemoryCache('auth_me_');
        await writeAuditLog(env, request, {
          userEmail: requestorEmail,
          action: 'UPDATE',
          entityType: 'NEW_USER_DEFAULT_PERMS',
          entityId: 'NHAN_VIEN',
          summary: 'Cập nhật bộ tab và quyền mặc định cho tài khoản User mới',
          newData: cleanMap
        });

        return new Response(JSON.stringify({
          success: true,
          data: cleanMap,
          message: 'Đã lưu cấu hình phân quyền mặc định cho User mới!'
        }), { headers: corsHeaders });
      }

      // ======================================================================
      // 2.11.SITE CHỌN SITE LẦN ĐĂNG NHẬP ĐẦU TIÊN (MỖI USER CHỈ CHỌN 1 LẦN)
      // ======================================================================
      if (pathname === '/api/auth/set-initial-site' && request.method === 'POST') {
        const caller = await getCallerPermissions(env, request);
        const body = await request.json().catch(() => ({}));
        const targetEmail = (caller?.user?.email || body.email || request.headers.get('X-User-Email') || '').trim();
        const siteCode = String(body.siteCode || body.site || '').trim().toUpperCase();

        if (!targetEmail || !siteCode || siteCode === 'ALL') {
          return new Response(JSON.stringify({
            success: false,
            error: 'Thiếu thông tin email hoặc mã điểm bán hợp lệ (không chọn ALL).'
          }), { status: 400, headers: corsHeaders });
        }

        await db.exec(env, `ALTER TABLE app_users ADD COLUMN IF NOT EXISTS assigned_site TEXT`).catch(() => {});
        const userRow = await db.queryOne(env, `SELECT id, email, role_code, assigned_site FROM app_users WHERE LOWER(email) = LOWER(?) LIMIT 1`, [targetEmail]).catch(() => null);
        if (!userRow) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy tài khoản người dùng.' }), { status: 404, headers: corsHeaders });
        }

        const isAdminOrMaster = (caller && (caller.isMaster || caller.user?.role_code === 'ADMIN')) || userRow.role_code === 'ADMIN';
        if (userRow.assigned_site && String(userRow.assigned_site).trim() !== '' && !isAdminOrMaster) {
          return new Response(JSON.stringify({
            success: false,
            error: `Tài khoản của bạn đã được cố định tại site [${userRow.assigned_site}]. Vui lòng gửi yêu cầu đổi site để Quản trị viên duyệt!`
          }), { status: 403, headers: corsHeaders });
        }

        await db.exec(env, `UPDATE app_users SET assigned_site = ? WHERE LOWER(email) = LOWER(?)`, [siteCode, targetEmail]);
        invalidateMemoryCache('auth_me_');

        await writeAuditLog(env, request, {
          userEmail: targetEmail,
          action: 'SET_INITIAL_SITE',
          entityType: 'USER_SITE',
          entityId: String(userRow.id),
          siteCode,
          summary: `Người dùng chọn điểm bán làm việc mặc định lần đầu: ${siteCode}`,
          newData: { email: targetEmail, assigned_site: siteCode }
        });

        return new Response(JSON.stringify({
          success: true,
          data: { assignedSite: siteCode },
          message: `Đã lưu điểm bán mặc định [${siteCode}] cho tài khoản của bạn!`
        }), { headers: corsHeaders });
      }

      // ======================================================================
      // 2.11.CFG CẤU HÌNH THAM SỐ HỆ THỐNG (ĐỌC PUBLIC ĐỂ ÁP DỤNG, GHI CHỈ trantuandai2508)
      // ======================================================================
      // 2.11.4a QUẢN LÝ NHÂN SỰ (HR EMPLOYEES): GET / POST / PUT / DELETE /api/hr/employees
      if (pathname === '/api/hr/employees') {
        try {
          if (!_hrEmployeesEnsured) {
            await db.exec(env, `
              CREATE TABLE IF NOT EXISTS hr_employees (
                id SERIAL PRIMARY KEY,
                emp_code TEXT UNIQUE NOT NULL,
                full_name TEXT NOT NULL,
                job_title TEXT,
                gender TEXT,
                hire_date DATE,
                birth_date DATE,
                age INTEGER,
                status TEXT DEFAULT 'Đang làm việc',
                work_location TEXT,
                emp_type TEXT DEFAULT 'Fulltime',
                phone TEXT,
                company_email TEXT,
                resign_date DATE,
                notes TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
              )
            `).catch(() => {});
            _hrEmployeesEnsured = true;
          }

          if (request.method === 'GET') {
            const auth = await requireCallerPermission(env, request, 'hr-employees', 'view', 'Bạn không có quyền xem danh sách nhân sự');
            if (!auth.ok) return auth.response;
            const { rows } = await db.query(env, `
              SELECT id, emp_code, full_name, job_title, gender, hire_date, birth_date, age,
                     COALESCE(NULLIF(status, ''), 'Đang làm việc') as status,
                     work_location, emp_type, phone, company_email, resign_date, notes
              FROM hr_employees
              ORDER BY CASE WHEN status = 'Đã nghỉ' THEN 1 ELSE 0 END ASC, full_name ASC
            `);
            return new Response(JSON.stringify({ success: true, data: rows || [] }), { headers: corsHeaders });
          }

          if (request.method === 'POST') {
            const caller = await getCallerPermissions(env, request);
            if (!caller?.isMaster && !caller?.permissions?.['hr-employees']?.canCreate) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền thêm/import nhân sự' }), { headers: corsHeaders, status: 403 });
            }
            const body = await request.json().catch(() => ({}));
            const list = Array.isArray(body.employees) ? body.employees : [body];
            let saved = 0;
            await db.withClient(env, async (conn) => {
              for (const emp of list) {
                const empCode = String(emp.emp_code || '').trim();
                const fullName = String(emp.full_name || '').trim();
                if (!empCode || !fullName) continue;
                const statusVal = String(emp.status || '').trim() || (emp.resign_date ? 'Đã nghỉ' : 'Đang làm việc');
                await conn.exec(`
                  INSERT INTO hr_employees (emp_code, full_name, job_title, gender, hire_date, birth_date, age, status, work_location, emp_type, phone, company_email, resign_date, notes, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
                  ON CONFLICT (emp_code) DO UPDATE SET
                    full_name = EXCLUDED.full_name,
                    job_title = EXCLUDED.job_title,
                    gender = EXCLUDED.gender,
                    hire_date = EXCLUDED.hire_date,
                    birth_date = EXCLUDED.birth_date,
                    age = EXCLUDED.age,
                    status = EXCLUDED.status,
                    work_location = EXCLUDED.work_location,
                    emp_type = EXCLUDED.emp_type,
                    phone = EXCLUDED.phone,
                    company_email = EXCLUDED.company_email,
                    resign_date = EXCLUDED.resign_date,
                    notes = COALESCE(EXCLUDED.notes, hr_employees.notes),
                    updated_at = NOW()
                `, [
                  empCode, fullName, emp.job_title || '', emp.gender || '',
                  emp.hire_date || null, emp.birth_date || null, emp.age ? Number(emp.age) : null,
                  statusVal, emp.work_location || '', emp.emp_type || 'Fulltime',
                  emp.phone || '', emp.company_email || '', emp.resign_date || null, emp.notes || ''
                ]);
                saved++;
              }
            });
            return new Response(JSON.stringify({ success: true, saved }), { headers: corsHeaders });
          }

          if (request.method === 'PUT') {
            const caller = await getCallerPermissions(env, request);
            if (!caller?.isMaster && !caller?.permissions?.['hr-employees']?.canEdit) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền chỉnh sửa nhân sự' }), { headers: corsHeaders, status: 403 });
            }
            const body = await request.json().catch(() => ({}));
            const idVal = Number(body.id);
            const empCode = String(body.emp_code || '').trim();
            const fullName = String(body.full_name || '').trim();
            if (!idVal || !empCode || !fullName) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu id, mã nhân viên hoặc họ tên' }), { headers: corsHeaders, status: 400 });
            }
            const statusVal = String(body.status || '').trim() || (body.resign_date ? 'Đã nghỉ' : 'Đang làm việc');
            await db.exec(env, `
              UPDATE hr_employees
              SET emp_code = ?, full_name = ?, job_title = ?, gender = ?,
                  hire_date = ?, birth_date = ?, age = ?, status = ?,
                  work_location = ?, emp_type = ?, phone = ?, company_email = ?,
                  resign_date = ?, notes = ?, updated_at = NOW()
              WHERE id = ?
            `, [
              empCode, fullName, body.job_title || '', body.gender || '',
              body.hire_date || null, body.birth_date || null, body.age ? Number(body.age) : null,
              statusVal, body.work_location || '', body.emp_type || 'Fulltime',
              body.phone || '', body.company_email || '', body.resign_date || null, body.notes || '', idVal
            ]);
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
          }

          if (request.method === 'DELETE') {
            const caller = await getCallerPermissions(env, request);
            if (!caller?.isMaster && !caller?.permissions?.['hr-employees']?.canDelete) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền xóa nhân sự' }), { headers: corsHeaders, status: 403 });
            }
            const idVal = Number(searchParams.get('id'));
            if (!idVal) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu id nhân sự' }), { headers: corsHeaders, status: 400 });
            }
            await db.exec(env, `DELETE FROM hr_employees WHERE id = ?`, [idVal]);
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
          }
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { headers: corsHeaders, status: 500 });
        }
      }

      // 2.11.4b BẢNG LƯƠNG NHÂN SỰ (CHỈ ADMIN & KẾ TOÁN — SITE KHÔNG ĐƯỢC XEM)
      if (pathname === '/api/hr/salaries/history' && request.method === 'GET') {
        try {
          const caller = await getCallerPermissions(env, request);
          const role = caller?.user?.role_code;
          const explicitSalaryPerm = caller?.permissions?.['hr-salary'];
          const canViewSalary = Boolean(
            caller && caller.user && caller.user.status !== 'LOCKED' && (
              caller.isMaster ||
              (explicitSalaryPerm ? Boolean(explicitSalaryPerm.canView && !explicitSalaryPerm.isRevoked) : (role === 'ADMIN' || role === 'KE_TOAN'))
            )
          );
          if (!canViewSalary) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền xem lịch sử bảng lương' }), { headers: corsHeaders, status: 403 });
          }

          await ensureLaborTables(env);
          const empCode = String(searchParams.get('emp_code') || '').trim();
          const monthFilter = String(searchParams.get('month') || '').trim();

          let sql = `
            SELECT h.*, COALESCE(NULLIF(h.full_name, ''), e.full_name, h.emp_code) as emp_full_name,
                   COALESCE(e.work_location, '') as work_location
            FROM hr_employee_salary_history h
            LEFT JOIN hr_employees e ON h.emp_code = e.emp_code
            WHERE 1=1
          `;
          const params = [];
          if (empCode) {
            sql += ` AND h.emp_code = ?`;
            params.push(empCode);
          }
          if (monthFilter && /^\d{4}-\d{2}$/.test(monthFilter)) {
            sql += ` AND h.salary_month = ?`;
            params.push(monthFilter);
          }
          sql += ` ORDER BY h.changed_at DESC, h.id DESC LIMIT 150`;

          const { rows } = await db.query(env, sql, params);
          return new Response(JSON.stringify({ success: true, data: rows || [] }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { headers: corsHeaders, status: 500 });
        }
      }

      if (pathname === '/api/hr/salaries') {
        try {
          const caller = await getCallerPermissions(env, request);
          const role = caller?.user?.role_code;
          const explicitSalaryPerm = caller?.permissions?.['hr-salary'];
          const canViewSalary = Boolean(
            caller && caller.user && caller.user.status !== 'LOCKED' && (
              caller.isMaster ||
              (explicitSalaryPerm ? Boolean(explicitSalaryPerm.canView && !explicitSalaryPerm.isRevoked) : (role === 'ADMIN' || role === 'KE_TOAN'))
            )
          );
          if (!canViewSalary) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền truy cập bảng lương nhân sự' }), { headers: corsHeaders, status: 403 });
          }

          await ensureLaborTables(env);
          const defaultMonth = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);

          if (request.method === 'GET') {
            const siteFilter = extractSiteCode(searchParams.get('site') || '');
            const rawMonth = String(searchParams.get('month') || '').trim();
            const targetMonth = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : defaultMonth;
            const hrSalCacheKey = `hr_salaries_${siteFilter || 'ALL'}_${targetMonth}`;
            if (!isNoCache) {
              const cachedSal = getMemoryCache(hrSalCacheKey);
              if (cachedSal) return new Response(JSON.stringify(cachedSal), { headers: corsHeaders });
            }

            const { siteFullName, rows, monthlyRows } = await db.withClient(env, async (conn) => {
              let sName = '';
              if (siteFilter && siteFilter !== 'ALL') {
                const siteRow = await conn.queryOne(`SELECT site_name, name FROM sites WHERE UPPER(site_code) = UPPER(?) LIMIT 1`, [siteFilter]).catch(() => null);
                sName = siteRow?.site_name || siteRow?.name || '';
              }
              const r1 = await conn.query(`
                SELECT e.id, e.emp_code, e.full_name, e.job_title, e.work_location, e.emp_type,
                       COALESCE(NULLIF(e.status, ''), 'Đang làm việc') as status,
                       COALESCE(s.base_monthly_salary, 0) as base_monthly_salary,
                       COALESCE(s.standard_work_days, 26) as standard_work_days,
                       COALESCE(s.daily_rate, 0) as daily_rate,
                       COALESCE(s.ot_hourly_rate, 0) as ot_hourly_rate,
                       COALESCE(s.allowance_daily, 0) as allowance_daily,
                       COALESCE(s.notes, '') as salary_notes,
                       s.updated_by, s.updated_at
                FROM hr_employees e
                LEFT JOIN hr_employee_salaries s ON e.emp_code = s.emp_code
                ORDER BY CASE WHEN e.status = 'Đã nghỉ' THEN 1 ELSE 0 END ASC, e.work_location ASC, e.full_name ASC
              `);
              const r2 = await conn.query(`
                SELECT emp_code, salary_month, base_monthly_salary, standard_work_days, daily_rate, ot_hourly_rate, allowance_daily, notes, updated_by, updated_at
                FROM hr_employee_salary_monthly
                WHERE salary_month <= ?
                ORDER BY salary_month DESC
              `, [targetMonth]).catch(() => ({ rows: [] }));
              return { siteFullName: sName, rows: r1.rows || [], monthlyRows: r2.rows || [] };
            });

            // Map latest monthly salary <= targetMonth per emp_code
            const exactMonthMap = new Map();
            const latestPriorMap = new Map();
            for (const m of monthlyRows) {
              const ec = String(m.emp_code || '');
              if (!ec) continue;
              if (m.salary_month === targetMonth && !exactMonthMap.has(ec)) {
                exactMonthMap.set(ec, m);
              } else if (m.salary_month < targetMonth && !latestPriorMap.has(ec)) {
                latestPriorMap.set(ec, m);
              }
            }

            const enriched = rows.map(r => {
              const exact = exactMonthMap.get(r.emp_code);
              const prior = latestPriorMap.get(r.emp_code);
              const chosen = exact || prior;
              if (chosen) {
                return {
                  ...r,
                  base_monthly_salary: Number(chosen.base_monthly_salary) || 0,
                  standard_work_days: Number(chosen.standard_work_days) || 26,
                  daily_rate: Number(chosen.daily_rate) || 0,
                  ot_hourly_rate: Number(chosen.ot_hourly_rate) || 0,
                  allowance_daily: Number(chosen.allowance_daily) || 0,
                  salary_notes: chosen.notes || '',
                  updated_by: chosen.updated_by || r.updated_by,
                  updated_at: chosen.updated_at || r.updated_at,
                  salary_month: targetMonth,
                  effective_month: chosen.salary_month,
                  salary_source: exact ? 'monthly' : 'inherited'
                };
              }
              return {
                ...r,
                salary_month: targetMonth,
                effective_month: targetMonth,
                salary_source: 'base'
              };
            });

            const filtered = (siteFilter && siteFilter !== 'ALL')
              ? enriched.filter(r => matchHrWorkLocationToSite(r.work_location, siteFilter, siteFullName))
              : enriched;

            const salPayload = { success: true, month: targetMonth, data: filtered };
            setMemoryCache(hrSalCacheKey, salPayload, 30);
            return new Response(JSON.stringify(salPayload), { headers: corsHeaders });
          }

          if (request.method === 'POST' || request.method === 'PUT') {
            const body = await request.json().catch(() => ({}));
            const list = Array.isArray(body.salaries) ? body.salaries : [body];
            const rawBodyMonth = String(body.salary_month || body.month || '').trim();
            const bodyMonth = /^\d{4}-\d{2}$/.test(rawBodyMonth) ? rawBodyMonth : defaultMonth;
            const changeSource = String(body.change_source || 'MANUAL').trim().toUpperCase().slice(0, 30);
            const updatedBy = caller.user?.email || 'admin';
            let saved = 0;
            let historyLogged = 0;

            await db.withClient(env, async (conn) => {
              for (const item of list) {
                const empCode = String(item.emp_code || '').trim();
                if (!empCode) continue;
                const rawItemMonth = String(item.salary_month || '').trim();
                const itemMonth = /^\d{4}-\d{2}$/.test(rawItemMonth) ? rawItemMonth : bodyMonth;
                const baseMonthly = Math.max(0, Number(item.base_monthly_salary) || 0);
                const stdDays = Math.max(1, Number(item.standard_work_days) || 26);
                const dailyRateInput = Number(item.daily_rate);
                const dailyRate = (!Number.isNaN(dailyRateInput) && dailyRateInput > 0)
                  ? Math.round(dailyRateInput)
                  : (baseMonthly > 0 ? Math.round(baseMonthly / stdDays) : 0);
                const otRateInput = Number(item.ot_hourly_rate);
                const otRate = (!Number.isNaN(otRateInput) && otRateInput > 0)
                  ? Math.round(otRateInput)
                  : (dailyRate > 0 ? Math.round((dailyRate / 8) * 1.5) : 0);
                const allowanceDaily = Math.max(0, Math.round(Number(item.allowance_daily) || 0));
                const notes = String(item.notes || item.salary_notes || '').trim();

                // Read previous salary for history comparison
                const prevMonthRow = await conn.queryOne(
                  `SELECT base_monthly_salary, daily_rate, ot_hourly_rate, allowance_daily FROM hr_employee_salary_monthly WHERE emp_code = ? AND salary_month <= ? ORDER BY salary_month DESC LIMIT 1`,
                  [empCode, itemMonth]
                ).catch(() => null);
                const prevBaseRow = prevMonthRow ? null : await conn.queryOne(
                  `SELECT base_monthly_salary, daily_rate, ot_hourly_rate, allowance_daily FROM hr_employee_salaries WHERE emp_code = ? LIMIT 1`,
                  [empCode]
                ).catch(() => null);
                const prev = prevMonthRow || prevBaseRow || { base_monthly_salary: 0, daily_rate: 0, ot_hourly_rate: 0, allowance_daily: 0 };
                const oldBase = Number(prev.base_monthly_salary) || 0;
                const oldDaily = Number(prev.daily_rate) || 0;
                const oldOt = Number(prev.ot_hourly_rate) || 0;
                const oldAllow = Number(prev.allowance_daily) || 0;

                const empRow = await conn.queryOne(`SELECT full_name FROM hr_employees WHERE emp_code = ? LIMIT 1`, [empCode]).catch(() => null);
                const empFullName = String(item.full_name || empRow?.full_name || empCode).trim();

                // 1. Upsert monthly salary table
                await conn.exec(`
                  INSERT INTO hr_employee_salary_monthly (
                    emp_code, salary_month, base_monthly_salary, standard_work_days, daily_rate, ot_hourly_rate, allowance_daily, notes, updated_by, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT (emp_code, salary_month) DO UPDATE SET
                    base_monthly_salary = EXCLUDED.base_monthly_salary,
                    standard_work_days = EXCLUDED.standard_work_days,
                    daily_rate = EXCLUDED.daily_rate,
                    ot_hourly_rate = EXCLUDED.ot_hourly_rate,
                    allowance_daily = EXCLUDED.allowance_daily,
                    notes = EXCLUDED.notes,
                    updated_by = EXCLUDED.updated_by,
                    updated_at = CURRENT_TIMESTAMP
                `, [empCode, itemMonth, baseMonthly, stdDays, dailyRate, otRate, allowanceDaily, notes, updatedBy]);

                // 2. Keep base hr_employee_salaries synced for current/latest month
                if (itemMonth >= defaultMonth) {
                  await conn.exec(`
                    INSERT INTO hr_employee_salaries (
                      emp_code, base_monthly_salary, standard_work_days, daily_rate, ot_hourly_rate, allowance_daily, notes, updated_by, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT (emp_code) DO UPDATE SET
                      base_monthly_salary = EXCLUDED.base_monthly_salary,
                      standard_work_days = EXCLUDED.standard_work_days,
                      daily_rate = EXCLUDED.daily_rate,
                      ot_hourly_rate = EXCLUDED.ot_hourly_rate,
                      allowance_daily = EXCLUDED.allowance_daily,
                      notes = EXCLUDED.notes,
                      updated_by = EXCLUDED.updated_by,
                      updated_at = CURRENT_TIMESTAMP
                  `, [empCode, baseMonthly, stdDays, dailyRate, otRate, allowanceDaily, notes, updatedBy]);
                }

                // 3. Log history if changed or newly set
                const changed = oldBase !== baseMonthly || oldDaily !== dailyRate || oldOt !== otRate || oldAllow !== allowanceDaily;
                if (changed) {
                  await conn.exec(`
                    INSERT INTO hr_employee_salary_history (
                      emp_code, full_name, salary_month,
                      old_base_salary, new_base_salary,
                      old_daily_rate, new_daily_rate,
                      old_ot_rate, new_ot_rate,
                      old_allowance, new_allowance,
                      change_source, change_note, changed_by, changed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  `, [
                    empCode, empFullName, itemMonth,
                    oldBase, baseMonthly,
                    oldDaily, dailyRate,
                    oldOt, otRate,
                    oldAllow, allowanceDaily,
                    changeSource, notes, updatedBy
                  ]);
                  historyLogged++;
                }

                saved++;
              }
            });

            invalidateMemoryCache('hr_salaries_');
            return new Response(JSON.stringify({ success: true, saved, historyLogged, month: bodyMonth }), { headers: corsHeaders });
          }
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { headers: corsHeaders, status: 500 });
        }
      }

      // 2.11.4c CHI PHÍ NHÂN SỰ THEO NGÀY DỰA TRÊN DỮ LIỆU SITE BÁO CÁO (THEO PHÂN QUYỀN ROLE)
      if (pathname === '/api/hr/daily-labor-cost' && request.method === 'GET') {
        try {
          const caller = await getCallerPermissions(env, request);
          const role = caller?.user?.role_code;
          const explicitCostPerm = caller?.permissions?.['hr-labor-cost'];
          const canViewLaborCost = Boolean(
            caller && caller.user && caller.user.status !== 'LOCKED' && (
              caller.isMaster ||
              (explicitCostPerm ? Boolean(explicitCostPerm.canView && !explicitCostPerm.isRevoked) : (role === 'ADMIN' || role === 'KE_TOAN'))
            )
          );
          if (!canViewLaborCost) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền xem chi phí nhân sự' }), { headers: corsHeaders, status: 403 });
          }

          await ensureLaborTables(env);

          const rawSiteParam = searchParams.get('site') || '';
          const siteFilter = isAllSites(rawSiteParam) ? 'ALL' : extractSiteCode(rawSiteParam);
          const { startDate, endDate } = resolveDateRange(searchParams, 1);

          let q = `
            SELECT a.id, a.report_id, a.site_code, a.report_date, a.shift_code,
                   a.emp_code, a.full_name, a.job_title,
                   COALESCE(a.work_days, 0) as work_days,
                   COALESCE(a.ot_hours, 0) as ot_hours,
                   COALESCE(s.base_monthly_salary, 0) as base_monthly_salary,
                   COALESCE(s.standard_work_days, 26) as standard_work_days,
                   COALESCE(s.daily_rate, 0) as daily_rate,
                   COALESCE(s.ot_hourly_rate, 0) as ot_hourly_rate,
                   COALESCE(s.allowance_daily, 0) as allowance_daily
            FROM catering_staff_attendance a
            LEFT JOIN hr_employee_salaries s ON a.emp_code = s.emp_code
            WHERE a.report_date >= ? AND a.report_date <= ?
          `;
          const params = [startDate, endDate];
          if (siteFilter && siteFilter !== 'ALL') {
            q += ` AND UPPER(a.site_code) = UPPER(?)`;
            params.push(siteFilter);
          }
          q += ` ORDER BY a.report_date DESC, a.site_code ASC, a.full_name ASC`;

          const { rows } = await db.query(env, q, params);
          const dailyMap = new Map();
          const details = [];
          let totalWorkDays = 0;
          let totalOtHours = 0;
          let totalRegularCost = 0;
          let totalOtCost = 0;
          let missingSalaryCount = 0;

          for (const r of (rows || [])) {
            const workDays = Number(r.work_days) || 0;
            const otHours = Number(r.ot_hours) || 0;
            const stdDays = Math.max(1, Number(r.standard_work_days) || 26);
            const rawDaily = Number(r.daily_rate) || 0;
            const baseMonthly = Number(r.base_monthly_salary) || 0;
            const effDailyRate = rawDaily > 0 ? rawDaily : (baseMonthly > 0 ? Math.round(baseMonthly / stdDays) : 0);
            const allowanceDaily = Number(r.allowance_daily) || 0;
            const rawOt = Number(r.ot_hourly_rate) || 0;
            const effOtRate = rawOt > 0 ? rawOt : (effDailyRate > 0 ? Math.round((effDailyRate / 8) * 1.5) : 0);

            if ((workDays > 0 || otHours > 0) && effDailyRate <= 0) {
              missingSalaryCount++;
            }

            const regularCost = Math.round(workDays * (effDailyRate + allowanceDaily));
            const otCost = Math.round(otHours * effOtRate);
            const totalCost = regularCost + otCost;

            totalWorkDays += workDays;
            totalOtHours += otHours;
            totalRegularCost += regularCost;
            totalOtCost += otCost;

            details.push({
              id: r.id,
              report_id: r.report_id,
              site_code: r.site_code,
              report_date: r.report_date,
              shift_code: r.shift_code,
              emp_code: r.emp_code,
              full_name: r.full_name,
              job_title: r.job_title,
              work_days: workDays,
              ot_hours: otHours,
              daily_rate: effDailyRate,
              allowance_daily: allowanceDaily,
              ot_hourly_rate: effOtRate,
              regular_cost: regularCost,
              ot_cost: otCost,
              total_cost: totalCost
            });

            const key = `${r.report_date}__${r.site_code}`;
            if (!dailyMap.has(key)) {
              dailyMap.set(key, {
                report_date: r.report_date,
                site_code: r.site_code,
                staff_present: 0,
                total_work_days: 0,
                total_ot_hours: 0,
                regular_cost: 0,
                ot_cost: 0,
                total_cost: 0
              });
            }
            const dRow = dailyMap.get(key);
            if (workDays > 0) dRow.staff_present += 1;
            dRow.total_work_days += workDays;
            dRow.total_ot_hours += otHours;
            dRow.regular_cost += regularCost;
            dRow.ot_cost += otCost;
            dRow.total_cost += totalCost;
          }

          return new Response(JSON.stringify({
            success: true,
            data: {
              startDate,
              endDate,
              dailySummary: Array.from(dailyMap.values()),
              details,
              totals: {
                total_work_days: Math.round(totalWorkDays * 100) / 100,
                total_ot_hours: Math.round(totalOtHours * 100) / 100,
                total_regular_cost: totalRegularCost,
                total_ot_cost: totalOtCost,
                total_labor_cost: totalRegularCost + totalOtCost,
                missing_salary_count: missingSalaryCount
              }
            }
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { headers: corsHeaders, status: 500 });
        }
      }

      // GET /api/system/activity-logs - Tracking các thao tác chính của toàn bộ user (Master Owner / ADMIN)
      if (pathname === '/api/system/activity-logs' && request.method === 'GET') {
        const caller = await getCallerPermissions(env, request);
        const isAllowed = Boolean(caller && caller.user && caller.user.status !== 'LOCKED' && (caller.isMaster || caller.user.role_code === 'ADMIN'));
        if (!isAllowed) {
          return new Response(JSON.stringify({ success: false, error: 'Chỉ Ban Quản Trị / Master Owner được xem nhật ký thao tác user' }), { status: 403, headers: corsHeaders });
        }
        try {
          await ensureUserActivityLogsTable(env);
          const qSearch = String(searchParams.get('search') || '').trim().toLowerCase();
          const qModule = String(searchParams.get('module') || '').trim();
          const qAction = String(searchParams.get('action') || '').trim().toUpperCase();
          const limit = Math.min(300, Math.max(20, Number(searchParams.get('limit')) || 150));

          const todayPrefix = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
          const { rows, statsRow, todayRows } = await db.withClient(env, async (conn) => {
            let sql = `SELECT id, user_email, user_role, site_code, module_name, action_type, summary, method, endpoint, created_at FROM user_activity_logs WHERE 1=1`;
            const params = [];
            if (qModule) {
              sql += ` AND module_name = ?`;
              params.push(qModule);
            }
            if (qAction) {
              sql += ` AND action_type = ?`;
              params.push(qAction);
            }
            if (qSearch) {
              sql += ` AND (LOWER(user_email) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(module_name) LIKE ? OR LOWER(site_code) LIKE ?)`;
              const like = `%${qSearch}%`;
              params.push(like, like, like, like);
            }
            sql += ` ORDER BY id DESC LIMIT ?`;
            params.push(limit);

            const r1 = await conn.query(sql, params);
            const r2 = await conn.queryOne(`SELECT COUNT(*) as total FROM user_activity_logs`).catch(() => ({ total: 0 }));
            const r3 = await conn.query(`
              SELECT user_email, module_name, created_at
              FROM user_activity_logs
              ORDER BY id DESC
              LIMIT 500
            `).catch(() => ({ rows: [] }));
            return { rows: r1.rows || [], statsRow: r2, todayRows: r3.rows || [] };
          });

          const todayItems = todayRows.filter(r => {
            const d = new Date(r.created_at);
            if (isNaN(d.getTime())) return String(r.created_at || '').startsWith(todayPrefix);
            return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10) === todayPrefix;
          });
          const activeUsersToday = new Set(todayItems.map(r => String(r.user_email || '').toLowerCase()).filter(Boolean)).size;
          const modCounts = {};
          todayRows.forEach(r => {
            const m = String(r.module_name || '');
            if (m) modCounts[m] = (modCounts[m] || 0) + 1;
          });
          const topModule = Object.entries(modCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

          return new Response(JSON.stringify({
            success: true,
            data: rows,
            stats: {
              totalLogs: Number(statsRow?.total) || rows.length,
              todayLogs: todayItems.length,
              activeUsersToday,
              topModule,
              maxRetained: 3000
            }
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // POST /api/system/activity-logs/prune - Dọn bớt log cũ để giảm tải bộ nhớ DB
      if (pathname === '/api/system/activity-logs/prune' && request.method === 'POST') {
        const caller = await getCallerPermissions(env, request);
        const isMaster = Boolean(caller && (caller.isMaster || isMasterEmail(caller?.user?.email)));
        if (!isMaster) {
          return new Response(JSON.stringify({ success: false, error: 'Chỉ Master Owner được dọn nhật ký hoạt động' }), { status: 403, headers: corsHeaders });
        }
        try {
          await ensureUserActivityLogsTable(env);
          const body = await request.json().catch(() => ({}));
          const keepDays = Math.max(1, Math.min(365, Number(body.keepDays) || 30));
          const cutoffIso = new Date(Date.now() - keepDays * 86400000).toISOString();
          const delRes = await db.exec(env, `DELETE FROM user_activity_logs WHERE created_at < ?`, [cutoffIso]);
          const remRow = await db.queryOne(env, `SELECT COUNT(*) as total FROM user_activity_logs`).catch(() => ({ total: 0 }));
          return new Response(JSON.stringify({
            success: true,
            deletedCount: Number(delRes?.rowCount) || 0,
            remainingCount: Number(remRow?.total) || 0,
            keepDays
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
        }
      }

      // ======================================================================
      // QUẢN LÝ DANH MỤC MÃ HÀNG HÓA & GIÁ CHO TAB ĐẶT HÀNG VẬT TƯ (nvl_items)
      // ======================================================================
      if (pathname === '/api/system/nvl-items' && request.method === 'GET') {
        const auth = await requireCallerPermission(env, request, ['sys-config', 'portal-order'], 'view', 'Bạn không có quyền xem danh mục vật tư đặt hàng');
        if (!auth.ok) return auth.response;
        try {
          const { rows } = await db.query(env, `
            SELECT id, item_code, name, type_code, type_name, unit, unit_price, region
            FROM nvl_items
            ORDER BY region ASC, type_name ASC, item_code ASC, id ASC
          `);
          return new Response(JSON.stringify({
            success: true,
            data: (rows || []).map(r => ({
              id: Number(r.id),
              item_code: String(r.item_code || '').trim(),
              name: String(r.name || '').trim(),
              type_code: String(r.type_code || '').trim(),
              type_name: String(r.type_name || '').trim(),
              unit: String(r.unit || '').trim(),
              unit_price: Number(r.unit_price) || 0,
              region: String(r.region || 'Miền Nam').trim()
            }))
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi tải danh mục vật tư' }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/system/nvl-items' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, ['sys-config', 'portal-order'], 'create', 'Bạn không có quyền thêm mã vật tư đặt hàng');
        if (!auth.ok) return auth.response;
        try {
          const body = await request.json().catch(() => ({}));
          const itemCode = String(body.item_code || '').trim().toUpperCase();
          const name = String(body.name || '').trim();
          const typeName = String(body.type_name || 'Công cụ dụng cụ').trim();
          const typeCode = String(body.type_code || (typeName.toLowerCase().includes('tiêu hao') ? 'Z320' : 'Z310')).trim().toUpperCase();
          const unit = String(body.unit || 'Cái').trim();
          const unitPrice = Math.max(0, Number(body.unit_price) || 0);
          const region = String(body.region || 'Miền Nam').trim();

          if (!itemCode || !name) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập đầy đủ Mã hàng và Tên hàng hóa.' }), { status: 400, headers: corsHeaders });
          }

          const dup = await db.queryOne(
            env,
            `SELECT id FROM nvl_items WHERE UPPER(TRIM(COALESCE(item_code,''))) = UPPER(?) AND LOWER(TRIM(COALESCE(region,''))) = LOWER(?) LIMIT 1`,
            [itemCode, region]
          ).catch(() => null);
          if (dup) {
            return new Response(JSON.stringify({ success: false, error: `Mã hàng "${itemCode}" đã tồn tại ở vùng ${region}.` }), { status: 409, headers: corsHeaders });
          }

          const res = await db.exec(env, {
            d1: `INSERT INTO nvl_items (item_code, name, type_code, type_name, unit, unit_price, region) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            pg: `INSERT INTO nvl_items (item_code, name, type_code, type_name, unit, unit_price, region) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`
          }, [itemCode, name, typeCode, typeName, unit, unitPrice, region]);

          invalidateMemoryCache('/api/quota');
          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'NVL_ITEM_CREATE',
            entityType: 'NVL_ITEM',
            entityId: itemCode,
            summary: `Thêm mã vật tư đặt hàng ${itemCode} - ${name} (${region}, ${unitPrice.toLocaleString('vi-VN')} đ)`
          });

          return new Response(JSON.stringify({
            success: true,
            id: Number(res.lastRowId || 0),
            message: `Đã thêm mã hàng ${itemCode} - ${name}`
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi thêm mã hàng' }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/system/nvl-items' && request.method === 'PUT') {
        const auth = await requireCallerPermission(env, request, ['sys-config', 'portal-order'], 'edit', 'Bạn không có quyền sửa mã vật tư đặt hàng');
        if (!auth.ok) return auth.response;
        try {
          const body = await request.json().catch(() => ({}));
          const id = Number(body.id);
          const itemCode = String(body.item_code || '').trim().toUpperCase();
          const name = String(body.name || '').trim();
          const typeName = String(body.type_name || 'Công cụ dụng cụ').trim();
          const typeCode = String(body.type_code || (typeName.toLowerCase().includes('tiêu hao') ? 'Z320' : 'Z310')).trim().toUpperCase();
          const unit = String(body.unit || 'Cái').trim();
          const unitPrice = Math.max(0, Number(body.unit_price) || 0);
          const region = String(body.region || 'Miền Nam').trim();

          if (!id || !itemCode || !name) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu ID, Mã hàng hoặc Tên hàng hóa.' }), { status: 400, headers: corsHeaders });
          }

          await db.exec(env, `
            UPDATE nvl_items
            SET item_code = ?, name = ?, type_code = ?, type_name = ?, unit = ?, unit_price = ?, region = ?
            WHERE id = ?
          `, [itemCode, name, typeCode, typeName, unit, unitPrice, region, id]);

          invalidateMemoryCache('/api/quota');
          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'NVL_ITEM_UPDATE',
            entityType: 'NVL_ITEM',
            entityId: `${itemCode}#${id}`,
            summary: `Cập nhật mã vật tư ${itemCode} - ${name} (${region}, ${unitPrice.toLocaleString('vi-VN')} đ)`
          });

          return new Response(JSON.stringify({
            success: true,
            message: `Đã cập nhật mã hàng ${itemCode}`
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi cập nhật mã hàng' }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/system/nvl-items' && request.method === 'DELETE') {
        const auth = await requireCallerPermission(env, request, ['sys-config', 'portal-order'], 'delete', 'Bạn không có quyền xóa mã vật tư đặt hàng');
        if (!auth.ok) return auth.response;
        try {
          const id = Number(searchParams.get('id'));
          if (!id) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu ID mã hàng cần xóa.' }), { status: 400, headers: corsHeaders });
          }
          await db.exec(env, `DELETE FROM nvl_items WHERE id = ?`, [id]);
          invalidateMemoryCache('/api/quota');
          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'NVL_ITEM_DELETE',
            entityType: 'NVL_ITEM',
            entityId: String(id),
            summary: `Xóa mã vật tư đặt hàng #${id}`
          });
          return new Response(JSON.stringify({ success: true, message: 'Đã xóa mã hàng khỏi danh mục đặt hàng.' }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi xóa mã hàng' }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/system/nvl-items/bulk-delete' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, ['sys-config', 'portal-order'], 'delete', 'Bạn không có quyền xóa hàng loạt mã vật tư');
        if (!auth.ok) return auth.response;
        try {
          const body = await request.json().catch(() => ({}));
          const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(n => Number.isFinite(n) && n > 0);
          if (!ids.length) {
            return new Response(JSON.stringify({ success: false, error: 'Chưa chọn mã hàng nào để xóa.' }), { status: 400, headers: corsHeaders });
          }
          await db.withTransaction(env, async (tx) => {
            const BATCH = 100;
            for (let i = 0; i < ids.length; i += BATCH) {
              const chunk = ids.slice(i, i + BATCH);
              const ph = chunk.map(() => '?').join(', ');
              await tx.exec(`DELETE FROM nvl_items WHERE id IN (${ph})`, chunk);
            }
          });
          invalidateMemoryCache('/api/quota');
          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'NVL_ITEM_BULK_DELETE',
            entityType: 'NVL_ITEM',
            entityId: `BULK_${ids.length}`,
            summary: `Xóa hàng loạt ${ids.length} mã vật tư đặt hàng`
          });
          return new Response(JSON.stringify({ success: true, deletedCount: ids.length, message: `Đã xóa ${ids.length} mã hàng.` }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi xóa hàng loạt' }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/system/nvl-items/import' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, ['sys-config', 'portal-order'], ['create', 'edit'], 'Bạn không có quyền import danh mục vật tư đặt hàng');
        if (!auth.ok) return auth.response;
        try {
          const body = await request.json().catch(() => ({}));
          const mode = ['replace', 'upsert', 'append'].includes(body.mode) ? body.mode : 'upsert';
          const scopeRegion = String(body.scope_region || 'ALL').trim();
          const rawItems = Array.isArray(body.items) ? body.items : [];
          if (!rawItems.length) {
            return new Response(JSON.stringify({ success: false, error: 'File import không có dòng hàng hóa hợp lệ.' }), { status: 400, headers: corsHeaders });
          }

          // Chuẩn hóa & khử trùng ngay trong file theo (item_code, region)
          const dedupMap = new Map();
          for (const r of rawItems) {
            const itemCode = String(r.item_code || '').trim().toUpperCase();
            const name = String(r.name || '').trim();
            if (!itemCode || !name) continue;
            const typeName = String(r.type_name || 'Công cụ dụng cụ').trim();
            const typeCode = String(r.type_code || (typeName.toLowerCase().includes('tiêu hao') ? 'Z320' : 'Z310')).trim().toUpperCase();
            const unit = String(r.unit || 'Cái').trim();
            const unitPrice = Math.max(0, Number(r.unit_price) || 0);
            const region = String(r.region || (scopeRegion !== 'ALL' ? scopeRegion : 'Miền Nam')).trim();
            dedupMap.set(`${itemCode}::${region.toLowerCase()}`, { item_code: itemCode, name, type_code: typeCode, type_name: typeName, unit, unit_price: unitPrice, region });
          }
          const cleanItems = Array.from(dedupMap.values());
          if (!cleanItems.length) {
            return new Response(JSON.stringify({ success: false, error: 'Không có dòng nào đủ Mã hàng & Tên hàng hóa.' }), { status: 400, headers: corsHeaders });
          }

          let insertedCount = 0;
          let updatedCount = 0;
          let skippedCount = 0;
          let deletedCount = 0;

          await db.withTransaction(env, async (tx) => {
            if (mode === 'replace') {
              if (scopeRegion && scopeRegion !== 'ALL') {
                const delRes = await tx.exec(`DELETE FROM nvl_items WHERE LOWER(TRIM(COALESCE(region,''))) = LOWER(?)`, [scopeRegion]);
                deletedCount = Number(delRes?.rowCount) || 0;
              } else {
                const delRes = await tx.exec(`DELETE FROM nvl_items`);
                deletedCount = Number(delRes?.rowCount) || 0;
              }
              const BATCH = 50;
              for (let i = 0; i < cleanItems.length; i += BATCH) {
                const chunk = cleanItems.slice(i, i + BATCH);
                const ph = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
                const params = [];
                chunk.forEach(it => params.push(it.item_code, it.name, it.type_code, it.type_name, it.unit, it.unit_price, it.region));
                await tx.exec(`INSERT INTO nvl_items (item_code, name, type_code, type_name, unit, unit_price, region) VALUES ${ph}`, params);
              }
              insertedCount = cleanItems.length;
            } else {
              const existingRes = await tx.query(`SELECT id, item_code, region FROM nvl_items`);
              const existingMap = new Map();
              (existingRes.rows || []).forEach(r => {
                const k = `${String(r.item_code || '').trim().toUpperCase()}::${String(r.region || '').trim().toLowerCase()}`;
                if (!existingMap.has(k)) existingMap.set(k, Number(r.id));
              });

              const toInsert = [];
              for (const it of cleanItems) {
                const k = `${it.item_code}::${it.region.toLowerCase()}`;
                const exId = existingMap.get(k);
                if (exId) {
                  if (mode === 'upsert') {
                    await tx.exec(`
                      UPDATE nvl_items
                      SET name = ?, type_code = ?, type_name = ?, unit = ?, unit_price = ?, region = ?
                      WHERE id = ?
                    `, [it.name, it.type_code, it.type_name, it.unit, it.unit_price, it.region, exId]);
                    updatedCount++;
                  } else {
                    skippedCount++;
                  }
                } else {
                  toInsert.push(it);
                }
              }

              const BATCH = 50;
              for (let i = 0; i < toInsert.length; i += BATCH) {
                const chunk = toInsert.slice(i, i + BATCH);
                const ph = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
                const params = [];
                chunk.forEach(it => params.push(it.item_code, it.name, it.type_code, it.type_name, it.unit, it.unit_price, it.region));
                await tx.exec(`INSERT INTO nvl_items (item_code, name, type_code, type_name, unit, unit_price, region) VALUES ${ph}`, params);
              }
              insertedCount = toInsert.length;
            }
          });

          invalidateMemoryCache('/api/quota');
          const modeLabel = mode === 'replace' ? 'Ghi đè' : (mode === 'upsert' ? 'Cập nhật & Thêm mới' : 'Chỉ thêm mới');
          await writeAuditLog(env, request, {
            userEmail: auth.caller?.user?.email || '',
            action: 'NVL_ITEM_IMPORT',
            entityType: 'NVL_ITEM',
            entityId: mode.toUpperCase(),
            summary: `Import danh mục vật tư (${modeLabel}): thêm ${insertedCount}, cập nhật ${updatedCount}, bỏ qua ${skippedCount}, xóa cũ ${deletedCount}`
          });

          return new Response(JSON.stringify({
            success: true,
            mode,
            insertedCount,
            updatedCount,
            skippedCount,
            deletedCount,
            message: mode === 'replace'
              ? `Đã ghi đè thành công ${insertedCount} mã hàng (thay thế ${deletedCount} dòng cũ)!`
              : (mode === 'upsert'
                  ? `Import xong: cập nhật ${updatedCount} mã, thêm mới ${insertedCount} mã!`
                  : `Import xong: thêm mới ${insertedCount} mã, bỏ qua ${skippedCount} mã đã tồn tại!`)
          }), { headers: corsHeaders });
        } catch (err) {
          return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi import danh mục vật tư' }), { status: 500, headers: corsHeaders });
        }
      }

      if (pathname === '/api/system/config' && request.method === 'GET') {
        const cfg = await getSystemConfig(env);
        const { rows, catRows } = await db.withClient(env, async (conn) => {
          const r1 = await conn.query(`SELECT setting_key, updated_by, updated_at FROM system_settings`).catch(() => ({ rows: [] }));
          const r2 = await conn.query(`
            SELECT DISTINCT cat FROM (
              SELECT NULLIF(TRIM(nhom_hang), '') AS cat FROM dim_article_stock
              UNION
              SELECT NULLIF(TRIM(merch_category), '') AS cat FROM sap_po_items
            ) c WHERE cat IS NOT NULL ORDER BY cat ASC LIMIT 100
          `).catch(() => ({ rows: [] }));
          return { rows: r1.rows || [], catRows: r2.rows || [] };
        });
        const meta = {};
        (rows || []).forEach(r => {
          meta[r.setting_key] = { updated_by: r.updated_by, updated_at: r.updated_at };
        });
        const payload = {
          success: true,
          data: cfg,
          defaults: DEFAULT_SYSTEM_CONFIG,
          available_categories: (catRows || []).map(c => c.cat).filter(Boolean),
          meta
        };
        return createCachedResponse(payload, 60, corsHeaders, isNoCache, url, request, ctx);
      }

      if (pathname === '/api/system/config' && request.method === 'POST') {
        await ensureSystemSettingsTable(env);
        const caller = await getCallerPermissions(env, request);
        const body = await request.json().catch(() => ({}));
        const requestorEmail = caller?.user?.email || caller?.email || body.requestorEmail || request.headers.get('X-User-Email') || '';
        const isMaster = Boolean((caller && caller.isMaster) || isMasterEmail(requestorEmail));
        if (!isMaster) {
          return new Response(JSON.stringify({
            success: false,
            error: 'Từ chối truy cập: Chức năng Cấu hình hệ thống chỉ dành riêng cho tài khoản Quản trị tối cao (trantuandai2508).'
          }), { status: 403, headers: corsHeaders });
        }

        const oldCfg = await getSystemConfig(env);
        const updates = body.settings || body.config || body;
        const newCfg = { ...oldCfg };
        const changedKeys = [];

        await db.withClient(env, async (conn) => {
          for (const [key, defVal] of Object.entries(DEFAULT_SYSTEM_CONFIG)) {
            if (Object.prototype.hasOwnProperty.call(updates, key)) {
              const parsed = parseSettingValue(updates[key], defVal);
              // Basic sanity bounds
              if (typeof defVal === 'number' && parsed < 0) continue;
              const vType = typeof defVal;
              await conn.exec(`
                INSERT INTO system_settings (setting_key, setting_value, value_type, updated_by, updated_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(setting_key) DO UPDATE SET
                  setting_value = EXCLUDED.setting_value,
                  value_type = EXCLUDED.value_type,
                  updated_by = EXCLUDED.updated_by,
                  updated_at = CURRENT_TIMESTAMP
              `, [key, String(parsed), vType, requestorEmail]);
              if (oldCfg[key] !== parsed) changedKeys.push(key);
              newCfg[key] = parsed;
            }
          }
        });

        invalidateSystemConfigCache();
        invalidateMemoryCache('/api/system/config');
        invalidateMemoryCache('/api/system/tab-visibility');
        invalidateMemoryCache('/api/stock');
        invalidateMemoryCache('/api/reorder');
        invalidateMemoryCache('/api/leadtime');
        invalidateMemoryCache('/api/wh-dashboard');
        invalidateMemoryCache('/api/wh');

        await writeAuditLog(env, request, {
          userEmail: requestorEmail,
          action: 'SYSTEM_CONFIG_UPDATE',
          entityType: 'SYSTEM_SETTINGS',
          entityId: 'GLOBAL',
          summary: changedKeys.length
            ? `Cập nhật ${changedKeys.length} tham số cấu hình hệ thống (${changedKeys.join(', ')})`
            : 'Lưu cấu hình hệ thống',
          oldData: oldCfg,
          newData: newCfg
        });

        return new Response(JSON.stringify({
          success: true,
          data: newCfg,
          message: 'Đã lưu cấu hình hệ thống và áp dụng toàn chuỗi!'
        }), { headers: corsHeaders });
      }

      if (pathname === '/api/system/config/reset' && request.method === 'POST') {
        await ensureSystemSettingsTable(env);
        const caller = await getCallerPermissions(env, request);
        const body = await request.json().catch(() => ({}));
        const requestorEmail = caller?.user?.email || caller?.email || body.requestorEmail || request.headers.get('X-User-Email') || '';
        const isMaster = Boolean((caller && caller.isMaster) || isMasterEmail(requestorEmail));
        if (!isMaster) {
          return new Response(JSON.stringify({
            success: false,
            error: 'Từ chối truy cập: Chỉ tài khoản trantuandai2508 được phép khôi phục cấu hình mặc định.'
          }), { status: 403, headers: corsHeaders });
        }
        const oldCfg = await getSystemConfig(env);
        await db.exec(env, `DELETE FROM system_settings`);
        invalidateSystemConfigCache();
        invalidateMemoryCache('/api/system/config');
        invalidateMemoryCache('/api/system/tab-visibility');
        invalidateMemoryCache('/api/stock');
        invalidateMemoryCache('/api/reorder');
        invalidateMemoryCache('/api/leadtime');
        invalidateMemoryCache('/api/wh-dashboard');
        invalidateMemoryCache('/api/wh');
        await writeAuditLog(env, request, {
          userEmail: requestorEmail,
          action: 'SYSTEM_CONFIG_RESET',
          entityType: 'SYSTEM_SETTINGS',
          entityId: 'GLOBAL',
          summary: 'Khôi phục toàn bộ cấu hình hệ thống về giá trị mặc định',
          oldData: oldCfg,
          newData: DEFAULT_SYSTEM_CONFIG
        });
        return new Response(JSON.stringify({
          success: true,
          data: { ...DEFAULT_SYSTEM_CONFIG },
          message: 'Đã khôi phục toàn bộ cấu hình về mặc định!'
        }), { headers: corsHeaders });
      }

      // ======================================================================
      // 2.11.RST DANH SÁCH DỮ LIỆU ĐÃ XÓA & KHÔI PHỤC (CHỈ DÀNH RIÊNG trantuandai2508)
      // ======================================================================
      if (pathname === '/api/system/deleted-records' && request.method === 'GET') {
        await ensureAuditLogsTable(env);
        const caller = await getCallerPermissions(env, request);
        const requestorEmail = caller?.user?.email || caller?.email || request.headers.get('X-User-Email') || '';
        const isMaster = Boolean((caller && caller.isMaster) || isMasterEmail(requestorEmail));
        if (!isMaster) {
          return new Response(JSON.stringify({
            success: false,
            error: 'Từ chối truy cập: Chức năng khôi phục dữ liệu chỉ dành riêng cho tài khoản trantuandai2508.'
          }), { status: 403, headers: corsHeaders });
        }

        const entityType = (searchParams.get('entity_type') || '').trim().toUpperCase();
        const qText = (searchParams.get('q') || '').trim().toLowerCase();
        const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit')) || 100));

        let sql = `SELECT id, user_email, action, entity_type, entity_id, doc_code, site_code, summary, old_data, created_at
                   FROM audit_logs
                   WHERE action IN ('DELETE', 'CANCEL') AND old_data IS NOT NULL`;
        const params = [];
        if (entityType && entityType !== 'ALL') {
          sql += ` AND UPPER(entity_type) = ?`;
          params.push(entityType);
        }
        sql += ` ORDER BY id DESC LIMIT ?`;
        params.push(limit);

        const { rows } = await db.query(env, sql, params).catch(() => ({ rows: [] }));
        const { rows: restoredRows } = await db.query(env, `
          SELECT entity_type, entity_id, doc_code, created_at
          FROM audit_logs
          WHERE action = 'RESTORE'
          ORDER BY id DESC LIMIT 300
        `).catch(() => ({ rows: [] }));

        const restoredMap = new Map();
        for (const rr of (restoredRows || [])) {
          const k = `${String(rr.entity_type || '').toUpperCase()}|${String(rr.entity_id || '')}|${String(rr.doc_code || '')}`;
          if (!restoredMap.has(k)) restoredMap.set(k, rr.created_at);
        }

        let items = (rows || []).map(r => {
          const k = `${String(r.entity_type || '').toUpperCase()}|${String(r.entity_id || '')}|${String(r.doc_code || '')}`;
          const restoredAt = restoredMap.get(k) || null;
          return {
            ...r,
            is_restored: Boolean(restoredAt && String(restoredAt) >= String(r.created_at || '')),
            restored_at: restoredAt
          };
        });

        if (qText) {
          items = items.filter(it =>
            String(it.doc_code || '').toLowerCase().includes(qText) ||
            String(it.summary || '').toLowerCase().includes(qText) ||
            String(it.site_code || '').toLowerCase().includes(qText) ||
            String(it.user_email || '').toLowerCase().includes(qText) ||
            String(it.old_data || '').toLowerCase().includes(qText)
          );
        }

        return new Response(JSON.stringify({ success: true, data: items }), { headers: corsHeaders });
      }

      if (pathname === '/api/system/restore' && request.method === 'POST') {
        await ensureAuditLogsTable(env);
        const caller = await getCallerPermissions(env, request);
        const body = await request.json().catch(() => ({}));
        const requestorEmail = caller?.user?.email || caller?.email || body.requestorEmail || request.headers.get('X-User-Email') || '';
        const isMaster = Boolean((caller && caller.isMaster) || isMasterEmail(requestorEmail));
        if (!isMaster) {
          return new Response(JSON.stringify({
            success: false,
            error: 'Từ chối truy cập: Chỉ tài khoản trantuandai2508 được phép khôi phục dữ liệu đã xóa.'
          }), { status: 403, headers: corsHeaders });
        }

        const auditLogId = Number(body.auditLogId || body.id);
        if (!auditLogId) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu auditLogId cần khôi phục' }), { status: 400, headers: corsHeaders });
        }

        const logRow = await db.queryOne(env, `SELECT * FROM audit_logs WHERE id = ? LIMIT 1`, [auditLogId]);
        if (!logRow || !logRow.old_data) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy bản ghi audit hoặc không có dữ liệu gốc để khôi phục' }), { status: 404, headers: corsHeaders });
        }

        let oldObj = null;
        try {
          oldObj = typeof logRow.old_data === 'string' ? JSON.parse(logRow.old_data) : logRow.old_data;
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: 'Dữ liệu old_data không hợp lệ' }), { status: 400, headers: corsHeaders });
        }

        const eType = String(logRow.entity_type || '').toUpperCase();
        const isPgRestore = db.isPg(env);
        const safeTxStep = async (tx, fn) => {
          if (!isPgRestore) {
            try { return await fn(); } catch (_) { return null; }
          }
          const sp = 'sp_' + Math.random().toString(36).slice(2, 10);
          await tx.exec(`SAVEPOINT ${sp}`);
          try {
            const res = await fn();
            await tx.exec(`RELEASE SAVEPOINT ${sp}`);
            return res;
          } catch (err) {
            await tx.exec(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
            await tx.exec(`RELEASE SAVEPOINT ${sp}`).catch(() => {});
            return null;
          }
        };
        const insertDynamic = async (tx, tableName, obj, excludeCols = ['id'], returningId = false) => {
          const keys = Object.keys(obj || {}).filter(k => !excludeCols.includes(k) && obj[k] !== undefined);
          if (!keys.length) return null;
          const cols = keys.join(', ');
          const placeholders = keys.map(() => '?').join(', ');
          const vals = keys.map(k => obj[k]);
          const sql = `INSERT INTO ${tableName} (${cols}) VALUES (${placeholders})${returningId ? ' RETURNING id' : ''}`;
          if (returningId) {
            return await tx.queryOne(sql, vals);
          }
          await tx.exec(sql, vals);
          return null;
        };

        try {
          let restoredMessage = '';
          await db.withTransaction(env, async (tx) => {
            if (eType === 'BATCH') {
              const b = oldObj;
              const bId = b.id || logRow.entity_id || ('bat_' + Math.random().toString(36).slice(2, 11));
              const qty = Number(b.qty) || 0;
              await tx.exec(`
                INSERT INTO inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
              `, [bId, b.sku, b.branch_id, b.batch_code, b.mfg_date || null, b.exp_date || null, qty, b.storage_loc || 'Kho Tổng']);
              await safeTxStep(tx, () => tx.exec(`
                INSERT INTO wms.inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
              `, [bId, b.sku, b.branch_id, b.batch_code, b.mfg_date || null, b.exp_date || null, qty, b.storage_loc || 'Kho Tổng']));

              const brRow = await safeTxStep(tx, () => tx.queryOne(`SELECT code FROM branches WHERE id = ? OR UPPER(code) = UPPER(?) LIMIT 1`, [b.branch_id, b.branch_id]));
              const siteCode = (brRow?.code || logRow.site_code || 'K001').toUpperCase();
              if (qty > 0) {
                const priceRow = await safeTxStep(tx, () => tx.queryOne(`SELECT COALESCE(NULLIF(MAX(price), 0), 0) as price FROM dim_article_stock WHERE material = ?`, [b.sku]));
                const unitPrice = Number(priceRow?.price) || 0;
                await safeTxStep(tx, () => tx.exec(`
                  UPDATE fnb_stock_balances
                  SET book_qty = COALESCE(book_qty, 0) + ?,
                      total_value = CASE WHEN ? > 0 THEN (COALESCE(book_qty, 0) + ?) * ? ELSE COALESCE(total_value, 0) END,
                      updated_at = NOW()
                  WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                `, [qty, unitPrice, qty, unitPrice, b.sku, siteCode]));
                await safeTxStep(tx, () => tx.exec(`
                  INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note)
                  VALUES (?, ?, ?, ?, 'KHOI_PHUC_LO', ?, ?)
                `, ['tx_' + Math.random().toString(36).slice(2, 11), b.branch_id, b.sku, bId, qty, `Khôi phục lô ${b.batch_code}`]));
                await safeTxStep(tx, () => tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'KHOI_PHUC_LO', ?, ?, ?, ?, ?, ?, ?)
                `, [b.batch_code, b.sku, siteCode, qty, unitPrice, qty * unitPrice, `Khôi phục lô ${b.batch_code}`, requestorEmail]));
              }
              restoredMessage = `Đã khôi phục mặt hàng ${b.sku} trong lô ${b.batch_code} (SL: ${qty})!`;
            } else if (eType === 'KITCHEN_ISSUE') {
              const header = oldObj.header || oldObj;
              const lines = Array.isArray(oldObj.lines) ? oldObj.lines : [];
              const ins = await insertDynamic(tx, 'fnb_kitchen_issues', header, ['id', 'created_at'], true);
              const newId = ins?.id;
              const siteCode = header.site_code;
              for (const ln of lines) {
                await insertDynamic(tx, 'fnb_kitchen_issue_lines', { ...ln, issue_id: newId }, ['id', 'created_at'], false);
                const qty = Number(ln.qty) || 0;
                const price = Number(ln.unit_price) || 0;
                if (qty > 0) {
                  await safeTxStep(tx, () => tx.exec(`
                    UPDATE fnb_stock_balances
                    SET book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                        total_value = GREATEST(0, (COALESCE(book_qty, 0) - ?) * ?),
                        updated_at = NOW()
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [qty, qty, price, ln.item_code, siteCode]));
                }
              }
              restoredMessage = `Đã khôi phục phiếu xuất kho ${header.issue_code} (${lines.length} dòng)!`;
            } else if (eType === 'WASTE') {
              const header = oldObj.header || oldObj;
              const lines = Array.isArray(oldObj.lines) ? oldObj.lines : [];
              const ins = await insertDynamic(tx, 'fnb_stock_wastes', header, ['id', 'created_at'], true);
              const newId = ins?.id;
              const siteCode = header.site_code;
              for (const ln of lines) {
                await insertDynamic(tx, 'fnb_stock_waste_lines', { ...ln, waste_id: newId }, ['id', 'created_at'], false);
                const qty = Number(ln.qty) || 0;
                const price = Number(ln.unit_price) || 0;
                if (qty > 0) {
                  await safeTxStep(tx, () => tx.exec(`
                    UPDATE fnb_stock_balances
                    SET waste_qty = COALESCE(waste_qty, 0) + ?,
                        book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                        total_value = CASE WHEN ? > 0 THEN GREATEST(0, COALESCE(book_qty, 0) - ?) * ? ELSE COALESCE(total_value, 0) END,
                        updated_at = NOW()
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [qty, qty, price, qty, price, ln.item_code, siteCode]));
                }
              }
              restoredMessage = `Đã khôi phục biên bản hủy ${header.waste_code} (${lines.length} dòng)!`;
            } else if (eType === 'COUNT') {
              const header = oldObj.header || oldObj;
              const lines = Array.isArray(oldObj.lines) ? oldObj.lines : [];
              const ins = await insertDynamic(tx, 'fnb_stock_counts', header, ['id', 'created_at'], true);
              const newId = ins?.id;
              for (const ln of lines) {
                await insertDynamic(tx, 'fnb_stock_count_lines', { ...ln, count_id: newId }, ['id', 'created_at'], false);
              }
              restoredMessage = `Đã khôi phục phiếu kiểm kê ${header.count_code}${lines.length ? ` (${lines.length} dòng)` : ''}!`;
            } else if (eType === 'RECEIPT') {
              const header = oldObj.header || (oldObj.receipt_code ? oldObj : null);
              const lines = Array.isArray(oldObj.lines) ? oldObj.lines : [];
              if (header) {
                const ins = await insertDynamic(tx, 'fnb_stock_receipts', header, ['id', 'created_at'], true);
                const newId = ins?.id;
                const siteCode = header.site_code;
                for (const ln of lines) {
                  await insertDynamic(tx, 'fnb_stock_receipt_lines', { ...ln, receipt_id: newId }, ['id', 'created_at'], false);
                  const qty = Number(ln.qty) || 0;
                  const price = Number(ln.unit_price) || 0;
                  if (qty > 0) {
                    await safeTxStep(tx, () => tx.exec(`
                      UPDATE fnb_stock_balances
                      SET book_qty = COALESCE(book_qty, 0) + ?,
                          receipt_qty = COALESCE(receipt_qty, 0) + ?,
                          total_value = CASE WHEN ? > 0 THEN (COALESCE(book_qty, 0) + ?) * ? ELSE COALESCE(total_value, 0) END,
                          updated_at = NOW()
                      WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                    `, [qty, qty, price, qty, price, ln.item_code, siteCode]));
                  }
                }
                if (header.invoice_no) {
                  await safeTxStep(tx, () => tx.exec(`UPDATE wms.sap_po_items SET status = 'COMPLETED', updated_at = NOW() WHERE po_number = ?`, [header.invoice_no]));
                }
                restoredMessage = `Đã khôi phục phiếu nhập kho ${header.receipt_code} (${lines.length} dòng)!`;
              } else if (oldObj.po_number) {
                await safeTxStep(tx, () => tx.exec(`UPDATE wms.sap_po_items SET status = 'COMPLETED', updated_at = NOW() WHERE po_number = ?`, [oldObj.po_number]));
                restoredMessage = `Đã khôi phục trạng thái đơn PO ${oldObj.po_number}!`;
              }
            } else if (eType === 'ORDER') {
              const header = oldObj.header || oldObj;
              const steps = Array.isArray(oldObj.steps) ? oldObj.steps : [];
              await insertDynamic(tx, 'don_hang', header, ['id'], false);
              for (const st of steps) {
                await insertDynamic(tx, 'quy_trinh_don', st, ['id'], false);
              }
              restoredMessage = `Đã khôi phục đơn đặt hàng ${header.order_code}!`;
            } else if (eType === 'VOUCHER') {
              const header = oldObj.header || oldObj;
              const files = Array.isArray(oldObj.files) ? oldObj.files : [];
              await insertDynamic(tx, 'chung_tu', header, ['id'], false);
              for (const fl of files) {
                await insertDynamic(tx, 'chung_tu_file', fl, ['id'], false);
              }
              restoredMessage = `Đã khôi phục chứng từ ${header.voucher_code}!`;
            } else {
              throw new Error(`Chưa hỗ trợ khôi phục loại dữ liệu: ${eType}`);
            }
          });

          invalidateMemoryCache('/api/stock');
          invalidateMemoryCache('/api/fnb');
          invalidateMemoryCache('/api/wh');
          invalidateMemoryCache('/api/po-sap');
          invalidateMemoryCache('/api/vouchers');

          await writeAuditLog(env, request, {
            userEmail: requestorEmail,
            action: 'RESTORE',
            entityType: eType,
            entityId: logRow.entity_id,
            docCode: logRow.doc_code,
            siteCode: logRow.site_code,
            summary: restoredMessage || `Khôi phục dữ liệu ${eType} (${logRow.doc_code || logRow.entity_id})`,
            newData: oldObj
          });

          return new Response(JSON.stringify({
            success: true,
            message: restoredMessage || 'Khôi phục dữ liệu thành công!'
          }), { headers: corsHeaders });
        } catch (err) {
          console.error('POST /api/system/restore error:', err);
          return new Response(JSON.stringify({
            success: false,
            error: 'Lỗi khôi phục dữ liệu: ' + (err?.message || err)
          }), { status: 500, headers: corsHeaders });
        }
      }

      // 2.11.3 CHUYỂN ĐỔI VAI TRÒ TEST NHANH (/api/auth/switch-role)
      if (pathname === '/api/auth/switch-role' && request.method === 'POST') {
        const { role, email } = await request.json();
        if (!role) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu vai trò' }), { status: 400, headers: corsHeaders });
        }
        const roleInfo = await db.queryOne(env, `SELECT * FROM app_roles WHERE role_code = ? LIMIT 1`, [role]);
        if (!roleInfo) {
          return new Response(JSON.stringify({ success: false, error: 'Vai trò không hợp lệ' }), { status: 400, headers: corsHeaders });
        }

        let user = null;
        if (email) {
          user = await db.queryOne(env, `SELECT * FROM app_users WHERE email = ? LIMIT 1`, [email]);
        }

        // BẢO VỆ PHÂN QUYỀN: Chỉ Admin (Owner) hoặc user đã được Admin phê duyệt vai trò này mới được phép chuyển
        const isOwner = email === 'trantuandai2508@gmail.com' || (user && user.role_code === 'ADMIN');
        const isCurrentRole = user && user.role_code === role;

        let isApprovedRole = false;
        if (email) {
          const approvedReq = await db.queryOne(env, `
            SELECT id FROM access_requests 
            WHERE user_email = ? AND requested_role = ? AND status = 'APPROVED' 
            LIMIT 1
          `, [email, role]);
          if (approvedReq) isApprovedRole = true;
        }

        if (!isOwner && !isCurrentRole && !isApprovedRole) {
          return new Response(JSON.stringify({
            success: false,
            error: `Bạn chưa được Ban Quản Trị phê duyệt vai trò ${roleInfo.role_name}. Vui lòng gửi yêu cầu để Admin duyệt.`
          }), { status: 403, headers: corsHeaders });
        }

        const permissions = await buildUserPermissions(env, { role_code: role, email: email || '' });

        return new Response(JSON.stringify({
          success: true,
          data: {
            role: roleInfo.role_code,
            roleName: roleInfo.role_name,
            badgeColor: roleInfo.badge_color,
            permissions
          }
        }), { headers: corsHeaders });
      }

      // 2.11.4 YÊU CẦU CẤP QUYỀN TRUY CẬP (/api/auth/request-access)
      if (pathname === '/api/auth/request-access' && request.method === 'POST') {
        const { email, fullName, requestedRole, requestedFeature, requestedSite, reason } = await request.json();
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!cleanEmail) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu email người yêu cầu' }), { status: 400, headers: corsHeaders });
        }
        await db.exec(env, `ALTER TABLE access_requests ADD COLUMN IF NOT EXISTS requested_site TEXT`).catch(() => {});

        const cleanSite = String(requestedSite || '').trim().toUpperCase();
        const cleanRole = String(requestedRole || 'NHAN_VIEN').trim();
        const featureText = String(requestedFeature || (cleanSite ? `Đổi Site → ${cleanSite}` : '')).trim();
        const cleanReason = String(reason || '').trim();

        // CHỐNG TRÙNG LẶP YÊU CẦU PENDING:
        // 1) Với yêu cầu đổi site: mỗi user chỉ giữ duy nhất 1 bản ghi PENDING đổi site
        if (cleanSite) {
          const { rows: pendingSiteReqs } = await db.query(env, `
            SELECT id, requested_site, requested_feature, reason
            FROM access_requests
            WHERE LOWER(user_email) = LOWER(?)
              AND status = 'PENDING'
              AND (
                COALESCE(TRIM(requested_site), '') <> ''
                OR COALESCE(requested_feature, '') LIKE '%Đổi Site%'
              )
            ORDER BY id DESC
          `, [cleanEmail]).catch(() => ({ rows: [] }));

          if (pendingSiteReqs && pendingSiteReqs.length > 0) {
            const latest = pendingSiteReqs[0];
            // Dọn các bản ghi PENDING đổi site dư thừa (nếu trước đó đã lỡ tạo trùng)
            for (let i = 1; i < pendingSiteReqs.length; i++) {
              await db.exec(env, `DELETE FROM access_requests WHERE id = ?`, [pendingSiteReqs[i].id]).catch(() => {});
            }

            const sameTarget = String(latest.requested_site || '').trim().toUpperCase() === cleanSite;
            await db.exec(env, `
              UPDATE access_requests
              SET user_name = COALESCE(NULLIF(?, ''), user_name),
                  requested_role = ?,
                  requested_feature = ?,
                  requested_site = ?,
                  reason = COALESCE(NULLIF(?, ''), reason),
                  created_at = CURRENT_TIMESTAMP
              WHERE id = ?
            `, [fullName || '', cleanRole, featureText, cleanSite, cleanReason, latest.id]).catch(() => {});

            return new Response(JSON.stringify({
              success: true,
              alreadyPending: sameTarget,
              updated: !sameTarget,
              message: sameTarget
                ? `Bạn đã gửi yêu cầu chuyển sang site [${cleanSite}] và đang chờ Quản trị viên duyệt (không tạo trùng).`
                : `Đã cập nhật yêu cầu chờ duyệt sang site [${cleanSite}] cho Quản trị viên!`
            }), { headers: corsHeaders });
          }
        } else {
          // 2) Với yêu cầu cấp quyền chức năng/vai trò: chống trùng cùng (email + role + feature) đang PENDING
          const existingFeatureReq = await db.queryOne(env, `
            SELECT id FROM access_requests
            WHERE LOWER(user_email) = LOWER(?)
              AND status = 'PENDING'
              AND COALESCE(TRIM(requested_site), '') = ''
              AND LOWER(COALESCE(requested_role, '')) = LOWER(?)
              AND LOWER(COALESCE(requested_feature, '')) = LOWER(?)
            ORDER BY id DESC
            LIMIT 1
          `, [cleanEmail, cleanRole, featureText]).catch(() => null);

          if (existingFeatureReq) {
            await db.exec(env, `
              UPDATE access_requests
              SET reason = COALESCE(NULLIF(?, ''), reason),
                  created_at = CURRENT_TIMESTAMP
              WHERE id = ?
            `, [cleanReason, existingFeatureReq.id]).catch(() => {});

            return new Response(JSON.stringify({
              success: true,
              alreadyPending: true,
              message: 'Yêu cầu cấp quyền này đã được gửi trước đó và đang chờ Quản trị viên duyệt!'
            }), { headers: corsHeaders });
          }
        }

        try {
          await db.exec(env, `
            INSERT INTO access_requests (user_email, user_name, requested_role, requested_feature, requested_site, reason, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'PENDING', CURRENT_TIMESTAMP)
          `, [cleanEmail, fullName || '', cleanRole, featureText, cleanSite || null, cleanReason]);
        } catch (_) {
          await db.exec(env, `
            INSERT INTO access_requests (user_email, user_name, requested_role, requested_feature, reason, status, created_at)
            VALUES (?, ?, ?, ?, ?, 'PENDING', CURRENT_TIMESTAMP)
          `, [cleanEmail, fullName || '', cleanRole, featureText, cleanReason]);
        }

        return new Response(JSON.stringify({
          success: true,
          message: cleanSite
            ? `Đã gửi yêu cầu chuyển sang site [${cleanSite}] đến Quản Trị Viên!`
            : 'Yêu cầu cấp quyền đã được gửi thành công đến Quản Trị Viên!'
        }), { headers: corsHeaders });
      }

      // 2.11.5 DANH SÁCH YÊU CẦU CẤP QUYỀN (/api/auth/access-requests)
      if (pathname === '/api/auth/access-requests' && request.method === 'GET') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', 'view', 'Bạn không có quyền xem danh sách yêu cầu cấp quyền');
        if (!auth.ok) return auth.response;
        const { rows: results } = await db.query(env, `
          SELECT * FROM access_requests ORDER BY id DESC LIMIT 50
        `);
        const cleanedResults = (results || []).map(r => ({ ...r, user_name: repairAtobMojibake(r.user_name) }));
        return new Response(JSON.stringify({ success: true, data: cleanedResults }), { headers: corsHeaders });
      }

      // 2.11.6 PHÊ DUYỆT / TỪ CHỐI YÊU CẦU CẤP QUYỀN (/api/auth/approve-access-request)
      if (pathname === '/api/auth/approve-access-request' && request.method === 'POST') {
        const auth = await requireCallerPermission(env, request, 'user-matrix', ['edit', 'delete'], 'Bạn không có quyền phê duyệt hoặc từ chối yêu cầu cấp quyền');
        if (!auth.ok) return auth.response;
        const { requestId, action, reviewedBy } = await request.json();
        const req = await db.queryOne(env, `SELECT * FROM access_requests WHERE id = ?`, [requestId]);
        if (!req) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy yêu cầu' }), { status: 404, headers: corsHeaders });
        }

        const newStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
        await db.exec(env, `
          UPDATE access_requests
          SET status = ?, reviewed_at = CURRENT_TIMESTAMP, reviewed_by = ?
          WHERE id = ?
        `, [newStatus, reviewedBy || 'Admin', requestId]);

        // Nếu có các bản ghi PENDING trùng lặp cũ cùng email + cùng site đích, tự động đóng đồng bộ luôn để Admin không phải duyệt lặp lại
        if (req.requested_site && String(req.requested_site).trim() !== '') {
          await db.exec(env, `
            UPDATE access_requests
            SET status = ?, reviewed_at = CURRENT_TIMESTAMP, reviewed_by = ?
            WHERE id <> ?
              AND LOWER(user_email) = LOWER(?)
              AND status = 'PENDING'
              AND UPPER(COALESCE(TRIM(requested_site), '')) = UPPER(?)
          `, [newStatus, reviewedBy || 'Admin', requestId, req.user_email, String(req.requested_site).trim()]).catch(() => {});
        }

        let approvedSiteMsg = '';
        if (action === 'APPROVE') {
          await db.exec(env, `ALTER TABLE app_users ADD COLUMN IF NOT EXISTS assigned_site TEXT`).catch(() => {});

          // Xác định xem đây có phải yêu cầu Đổi Site hay không
          let targetSite = (req.requested_site || '').trim();
          if (!targetSite && req.requested_feature && /Đổi Site|Chuyển Đổi Điểm Bán/i.test(req.requested_feature)) {
            const m = String(req.requested_feature).match(/→\s*([A-Za-z0-9_-]+)/);
            if (m && m[1]) targetSite = m[1].trim();
          }
          if (!targetSite && req.reason) {
            const mReason = String(req.reason).match(/(?:site|cơ sở(?:\s+phụ\s+trách)?)\s*[:\[]?\s*([A-Z]\d{3}|ALL)\b/i);
            if (mReason && mReason[1]) targetSite = mReason[1].toUpperCase();
          }

          if (targetSite) {
            if (targetSite.toUpperCase() === 'ALL') {
              await db.exec(env, `
                INSERT INTO user_permissions (user_email, feature_code, can_view)
                VALUES (?, 'all_sites', true)
                ON CONFLICT(user_email, feature_code) DO UPDATE SET can_view = true
              `, [req.user_email]).catch(() => {});
              approvedSiteMsg = `Đã phê duyệt quyền truy cập Toàn Chuỗi (ALL) cho ${req.user_email}`;
            } else {
              await db.exec(env, `
                UPDATE app_users SET assigned_site = ? WHERE LOWER(email) = LOWER(?)
              `, [targetSite, req.user_email]).catch(() => {});
              approvedSiteMsg = `Đã phê duyệt chuyển sang site [${targetSite}] cho ${req.user_email}`;
            }
          } else {
            const currentUser = await db.queryOne(env, `SELECT * FROM app_users WHERE email = ? LIMIT 1`, [req.user_email]);
            if (currentUser) {
              const roleHierarchy = {
                'ADMIN': 100,
                'KHO_TRUONG': 50,
                'BEP_TRUONG': 40,
                'KE_TOAN': 40,
                'NHAN_VIEN': 10
              };
              const currentWeight = roleHierarchy[currentUser.role_code] || 10;
              const requestedWeight = roleHierarchy[req.requested_role] || 10;

              let newRole = currentUser.role_code;
              if (currentUser.role_code === 'NHAN_VIEN' || requestedWeight > currentWeight) {
                newRole = req.requested_role;
              } else if (req.requested_role === 'KHO_TRUONG') {
                newRole = 'KHO_TRUONG';
              }

              await db.exec(env, `
                UPDATE app_users
                SET role_code = ?
                WHERE email = ?
              `, [newRole, req.user_email]);
            }
          }

          invalidateMemoryCache('auth_me_');
        }

        return new Response(JSON.stringify({
          success: true,
          message: action === 'APPROVE'
            ? (approvedSiteMsg || `Đã phê duyệt vai trò ${req.requested_role} cho ${req.user_email}`)
            : `Đã từ chối yêu cầu của ${req.user_email}`
        }), { headers: corsHeaders });
      }

      // 2.11 Admin Auth
      if (pathname === '/api/auth/login' && request.method === 'POST') {
        const { email, password } = await request.json();
        const user = await db.queryOne(env, `SELECT * FROM admin_users WHERE email = ? LIMIT 1`, [email]);
        if (!user) return new Response(JSON.stringify({ success: false, error: 'Email hoặc mật khẩu không đúng' }), { status: 401, headers: corsHeaders });

        const computedHash = await sha256(`${user.salt}::${password}`);
        if (computedHash !== user.password_hash && password !== user.password_raw) {
          return new Response(JSON.stringify({ success: false, error: 'Mật khẩu không chính xác' }), { status: 401, headers: corsHeaders });
        }

        return new Response(JSON.stringify({
          success: true,
          data: { email: user.email, fullName: user.full_name, role: user.role, phone: user.phone }
        }), { headers: corsHeaders });
      }

      if (pathname === '/api/auth/register' && request.method === 'POST') {
        const { email, fullName, phone, role, password } = await request.json();
        const existing = await db.queryOne(env, `SELECT email FROM admin_users WHERE email = ?`, [email]);
        if (existing) return new Response(JSON.stringify({ success: false, error: 'Email đã tồn tại' }), { status: 400, headers: corsHeaders });

        const salt = crypto.randomUUID();
        const hash = await sha256(`${salt}::${password}`);
        const nowStr = formatDate(new Date());

        await db.exec(env, `
          INSERT INTO admin_users (email, full_name, phone, role, password_raw, password_hash, salt, status, registered_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'Chờ duyệt', ?)
        `, [email, fullName, phone, role || 'Quản lý Site', password, hash, salt, nowStr]);

        return new Response(JSON.stringify({ success: true, message: 'Đăng ký thành công. Vui lòng chờ phê duyệt.' }), { headers: corsHeaders });
      }

      // ======================================================================
      // PHÂN HỆ 3: ORBIT SIBA FOOD - P&L VÀ XẾP HẠNG TOÀN CHUỖI (F&B CHAIN)
      // ======================================================================

      // 3.1 GET /api/fnb/pl - Báo cáo P&L chi tiết của điểm bán (Lấy từ bảng transactions trên D1 hoặc Postgres)
      if (pathname === '/api/fnb/pl' && request.method === 'GET') {
        const site = searchParams.get('site') || '';
        const thang = normalizeMonth(searchParams.get('thang') || '2026-11');
        const siteCode = isAllSites(site) ? 'ALL' : extractSiteCode(site);

        // Lấy thông tin site
        let siteRow = null;
        if (siteCode && siteCode !== 'ALL') {
          siteRow = await db.queryOne(env, `
            SELECT * FROM sites WHERE site_code = ? OR site_name = ? OR name LIKE ? LIMIT 1
          `, [siteCode, site, `%${siteCode}%`]);
        }

        let siteName = 'Toàn Hệ Thống Bếp Ăn A.Kitchen';
        if (siteCode && siteCode !== 'ALL') {
          if (siteRow) {
            siteName = siteRow.site_name;
          } else {
            const transSite = await db.queryOne(env, `
              SELECT ten_cua_hang FROM transactions WHERE ma_cua_hang = ? LIMIT 1
            `, [siteCode]);
            siteName = transSite ? transSite.ten_cua_hang : (site || 'K001 - MN Bếp Ăn Đại Học Hùng Vương');
          }
        }

        const budget = siteRow ? (siteRow.budget_limit || 45000000) : 45000000;

        let effectiveMonth = thang;
        let checkRange = getMonthRange(effectiveMonth);
        const countCheck = await db.queryOne(env, `
          SELECT 1 as cnt FROM transactions WHERE billing_date >= ? AND billing_date <= ? LIMIT 1
        `, [checkRange.start, checkRange.end]);

        if (!countCheck) {
          const latestRow = await db.queryOne(env, {
            d1: `SELECT SUBSTR(billing_date, 1, 7) as ym FROM transactions ORDER BY billing_date DESC LIMIT 1`,
            pg: `SELECT to_char(billing_date, 'YYYY-MM') as ym FROM transactions ORDER BY billing_date DESC LIMIT 1`
          });
          if (latestRow && latestRow.ym) {
            effectiveMonth = latestRow.ym;
          }
        }
        const effRange = getMonthRange(effectiveMonth);
        const effStart = effRange.start;
        const effEnd = effRange.end;

        // Ưu tiên đọc từ bảng tổng hợp fnb_monthly_summary
        let stats = null;
        let summaryQuery = `
          SELECT 
            SUM(total_bills) as total_bills,
            MAX(active_days) as active_days,
            COALESCE(SUM(net_revenue), 0) as net_revenue,
            COALESCE(SUM(gross_revenue), 0) as gross_revenue,
            COALESCE(SUM(discount), 0) as discount,
            COALESCE(SUM(food_cost), 0) as food_cost,
            COALESCE(SUM(dine_in_rev), 0) as dine_in_rev,
            COALESCE(SUM(takeaway_rev), 0) as takeaway_rev,
            COALESCE(SUM(catering_rev), 0) as catering_rev
          FROM fnb_monthly_summary
          WHERE month_period = ?
        `;
        let sumBinds = [effectiveMonth];
        if (siteCode && siteCode !== 'ALL') {
          summaryQuery += ` AND site_code = ?`;
          sumBinds.push(siteCode);
        }
        stats = await db.queryOne(env, summaryQuery, sumBinds).catch(() => null);

        // Fallback sang transactions nếu chưa có trong fnb_monthly_summary
        if (!stats || !stats.net_revenue || Number(stats.net_revenue) === 0) {
          let plQuery = `
            SELECT 
              COUNT(DISTINCT so_hoa_don) as total_bills,
              COUNT(DISTINCT billing_date) as active_days,
              COALESCE(SUM(thanh_tien_truoc_thue), 0) as net_revenue,
              COALESCE(SUM(tong_tien_billing), 0) as gross_revenue,
              COALESCE(SUM(ck_truoc_thue), 0) as discount,
              COALESCE(SUM(gia_von), 0) as food_cost
            FROM transactions
            WHERE billing_date >= ? AND billing_date <= ?
          `;
          let plBinds = [effStart, effEnd];
          if (siteCode && siteCode !== 'ALL') {
            plQuery += ` AND ma_cua_hang = ?`;
            plBinds.push(siteCode);
          }
          stats = await db.queryOne(env, plQuery, plBinds);
        }

        const plannedTargetRevenue = (siteCode === 'ALL') ? 4500000000 : (budget * 10);
        let grossRevenue = Math.round(stats?.gross_revenue || 0);
        let discount = Math.round(stats?.discount || 0);
        let netRevenue = Math.round(stats?.net_revenue || 0);
        let foodCost = Math.round(stats?.food_cost || 0);

        const foodCostPct = netRevenue > 0 ? ((foodCost / netRevenue) * 100).toFixed(1) : '0.0';
        const laborCost = Math.round(netRevenue * 0.185);
        const primeCost = foodCost + laborCost;
        const rentCost = (siteCode === 'ALL') ? 350000000 : (siteRow ? 28000000 : 25000000);
        const utilityCost = Math.round(netRevenue * 0.034);
        const supplyCost = Math.round(netRevenue * 0.030);
        const wasteCost = Math.round(netRevenue * 0.012);
        const marketingCost = Math.round(netRevenue * 0.015);

        const totalCost = foodCost + laborCost + rentCost + utilityCost + supplyCost + wasteCost + marketingCost;
        const operatingProfit = netRevenue - totalCost;
        const profitMargin = netRevenue > 0 ? ((operatingProfit / netRevenue) * 100).toFixed(1) : '0.0';
        const breakEvenRevenue = netRevenue > 0 ? Math.round(rentCost / Math.max(0.1, (1 - (foodCost + utilityCost + wasteCost) / netRevenue))) : 0;

        // Phân rã doanh thu theo kênh bán hàng
        const channels = {
          dineIn: Math.round(stats?.dine_in_rev || 0),
          takeaway: Math.round(stats?.takeaway_rev || 0),
          catering: Math.round(stats?.catering_rev || 0)
        };

        if (channels.dineIn === 0 && channels.takeaway === 0 && channels.catering === 0 && netRevenue > 0) {
          let channelQuery = `
            SELECT COALESCE(ten_kenh_ban_hang, 'Kênh khác') as ch_name, COALESCE(SUM(thanh_tien_truoc_thue), 0) as ch_rev
            FROM transactions
            WHERE billing_date >= ? AND billing_date <= ?
          `;
          let chBinds = [effStart, effEnd];
          if (siteCode && siteCode !== 'ALL') {
            channelQuery += ` AND ma_cua_hang = ?`;
            chBinds.push(siteCode);
          }
          channelQuery += ` GROUP BY ten_kenh_ban_hang ORDER BY ch_rev DESC`;
          const { rows: chRows } = await db.query(env, channelQuery, chBinds);

          (chRows || []).forEach(r => {
            const name = (r.ch_name || '').toLowerCase();
            if (name.includes('sỉ') || name.includes('b2b') || name.includes('suất ăn')) {
              channels.catering += Math.round(r.ch_rev || 0);
            } else if (name.includes('mang') || name.includes('online')) {
              channels.takeaway += Math.round(r.ch_rev || 0);
            } else {
              channels.dineIn += Math.round(r.ch_rev || 0);
            }
          });
          if (channels.dineIn === 0 && channels.takeaway === 0 && channels.catering === 0 && netRevenue > 0) {
            channels.dineIn = Math.round(netRevenue * 0.72);
            channels.takeaway = Math.round(netRevenue * 0.20);
            channels.catering = Math.round(netRevenue * 0.08);
          }
        }

        // Top 5 món bán chạy thực tế từ bảng transactions
        let topQuery = {
          d1: `
            SELECT ma_sp as code, ten_sp as name, 
                   ROUND(SUM(so_luong), 0) as qty, 
                   ROUND(SUM(thanh_tien_truoc_thue), 0) as rev,
                   ROUND((SUM(gia_von) * 1.0 / NULLIF(SUM(thanh_tien_truoc_thue), 0)) * 100, 1) as "foodCostPct"
            FROM transactions
            WHERE billing_date >= ? AND billing_date <= ?
            ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}
            GROUP BY ma_sp, ten_sp ORDER BY rev DESC LIMIT 5
          `,
          pg: `
            SELECT ma_sp as code, ten_sp as name, 
                   ROUND(SUM(so_luong)::numeric, 0) as qty, 
                   ROUND(SUM(thanh_tien_truoc_thue)::numeric, 0) as rev,
                   ROUND(((SUM(gia_von) * 1.0 / NULLIF(SUM(thanh_tien_truoc_thue), 0)) * 100)::numeric, 1) as "foodCostPct"
            FROM transactions
            WHERE billing_date >= ? AND billing_date <= ?
            ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}
            GROUP BY ma_sp, ten_sp ORDER BY rev DESC LIMIT 5
          `
        };
        let topBinds = [effStart, effEnd];
        if (siteCode && siteCode !== 'ALL') {
          topBinds.push(siteCode);
        }
        const { rows: topRows } = await db.query(env, topQuery, topBinds);

        const topDishes = (topRows && topRows.length > 0) ? topRows.map(m => ({
          code: m.code || 'SP',
          name: m.name || 'Món ăn',
          qty: m.qty || 0,
          revenue: m.rev || 0,
          rev: m.rev || 0,
          foodCostPct: m.foodCostPct || 40.0
        })) : [];

        // Xu hướng 4 tuần theo dữ liệu giao dịch thật
        let weeklyQuery = {
          d1: `
            SELECT 
              CASE 
                WHEN CAST(SUBSTR(billing_date, 9, 2) AS INTEGER) <= 7 THEN 'Tuần 1'
                WHEN CAST(SUBSTR(billing_date, 9, 2) AS INTEGER) <= 14 THEN 'Tuần 2'
                WHEN CAST(SUBSTR(billing_date, 9, 2) AS INTEGER) <= 21 THEN 'Tuần 3'
                ELSE 'Tuần 4'
              END as week,
              COUNT(DISTINCT so_hoa_don) as bills,
              COALESCE(SUM(thanh_tien_truoc_thue), 0) as "netRev",
              COALESCE(SUM(gia_von), 0) as "foodCost"
            FROM transactions
            WHERE billing_date >= ? AND billing_date <= ?
            ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}
            GROUP BY week ORDER BY week
          `,
          pg: `
            SELECT 
              CASE 
                WHEN EXTRACT(DAY FROM billing_date) <= 7 THEN 'Tuần 1'
                WHEN EXTRACT(DAY FROM billing_date) <= 14 THEN 'Tuần 2'
                WHEN EXTRACT(DAY FROM billing_date) <= 21 THEN 'Tuần 3'
                ELSE 'Tuần 4'
              END as week,
              COUNT(DISTINCT so_hoa_don) as bills,
              COALESCE(SUM(thanh_tien_truoc_thue), 0) as "netRev",
              COALESCE(SUM(gia_von), 0) as "foodCost"
            FROM transactions
            WHERE billing_date >= ? AND billing_date <= ?
            ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}
            GROUP BY week ORDER BY week
          `
        };
        let wBinds = [effStart, effEnd];
        if (siteCode && siteCode !== 'ALL') {
          wBinds.push(siteCode);
        }
        const { rows: weekRows } = await db.query(env, weeklyQuery, wBinds);

        const weeklyTrends = ['Tuần 1', 'Tuần 2', 'Tuần 3', 'Tuần 4'].map(wName => {
          const row = (weekRows || []).find(r => r.week === wName);
          const wNetRev = row ? Math.round(row.netRev || 0) : 0;
          const wFoodCost = row ? Math.round(row.foodCost || 0) : 0;
          const fcPct = wNetRev > 0 ? ((wFoodCost / wNetRev) * 100).toFixed(1) : '42.0';
          const lcPct = '18.5';
          const pMargin = wNetRev > 0 ? (100 - parseFloat(fcPct) - 18.5 - 15.0).toFixed(1) : '24.5';
          return {
            week: wName,
            netRevenue: wNetRev,
            netRev: wNetRev,
            foodCostPct: parseFloat(fcPct),
            laborCostPct: 18.5,
            profitMargin: parseFloat(pMargin),
            profitPct: parseFloat(pMargin)
          };
        });

        // Chỉ số vận hành thực tế
        const totalBills = stats?.total_bills || 0;
        const activeDays = stats?.active_days || 1;
        const opMetrics = {
          avgDailyBills: activeDays > 0 ? Math.round(totalBills / activeDays) : 0,
          totalBills: totalBills,
          avgSpendPerBill: totalBills > 0 ? Math.round(netRevenue / totalBills) : 0,
          avgBill: totalBills > 0 ? Math.round(netRevenue / totalBills) : 0,
          dailyRevenue: activeDays > 0 ? Math.round(netRevenue / activeDays) : 0,
          revenuePerSeatPerDay: activeDays > 0 ? Math.round(netRevenue / (120 * activeDays)) : 0,
          revPerSeat: activeDays > 0 ? Math.round(netRevenue / (120 * activeDays)) : 0,
          peakOccupancyPct: 78.5,
          reliability: 98.5,
          totalDays: activeDays
        };

        // Kế hoạch hành động
        const actionPlans = [
          'Tối ưu định lượng suất thịt sườn BaF 120g đúng chuẩn định mức quy định',
          'Rà soát hạn dùng gia vị tồn kho chuẩn FEFO tránh hủy cận date tại kho điểm',
          'Điều chỉnh lịch phân ca giờ cao điểm trưa (11:30 - 12:30) giảm chi phí ngoài giờ (OT)'
        ];

        const plResponseData = {
          success: true,
          data: {
            site: siteName,
            siteCode: siteCode || 'K001',
            month: effectiveMonth,
            targetRevenue: plannedTargetRevenue,
            grossRevenue,
            discount,
            netRevenue,
            foodCost,
            laborCost,
            primeCost,
            foodCostPct: parseFloat(foodCostPct),
            laborCostPct: 18.5,
            primeCostPct: parseFloat((parseFloat(foodCostPct) + 18.5).toFixed(1)),
            rentCost,
            utilityCost,
            supplyCost,
            wasteCost,
            marketingCost,
            totalCost,
            operatingProfit,
            profitMargin,
            breakEvenRevenue,
            channels,
            opMetrics,
            weeklyTrends,
            topDishes,
            actionPlans
          }
        };

        return createCachedResponse(plResponseData, 180, corsHeaders, isNoCache, url, request, ctx, url.toString());
      }

      // 3.2 GET /api/fnb/chain - Báo cáo xếp hạng toàn chuỗi (Tối ưu: Đọc bảng summary trước, fallback Range query)
      if (pathname === '/api/fnb/chain' && request.method === 'GET') {
        const month = normalizeMonth(searchParams.get('month') || '2026-11');
        let effectiveMonth = month;
        let checkRange = getMonthRange(effectiveMonth);

        // Kiểm tra xem tháng có data không (Đọc đúng 1 dòng qua LIMIT 1)
        const countCheck = await db.queryOne(env, `
          SELECT 1 as cnt FROM transactions WHERE billing_date >= ? AND billing_date <= ? LIMIT 1
        `, [checkRange.start, checkRange.end]);

        if (!countCheck) {
          const latestRow = await db.queryOne(env, {
            d1: `SELECT SUBSTR(billing_date, 1, 7) as ym FROM transactions ORDER BY billing_date DESC LIMIT 1`,
            pg: `SELECT to_char(billing_date, 'YYYY-MM') as ym FROM transactions ORDER BY billing_date DESC LIMIT 1`
          });
          if (latestRow && latestRow.ym) {
            effectiveMonth = latestRow.ym;
          }
        }
        const effRange = getMonthRange(effectiveMonth);
        const effStart = effRange.start;
        const effEnd = effRange.end;

        // Lấy danh sách điểm bán từ bảng sites
        const { rows: siteList } = await db.query(env, `SELECT * FROM sites ORDER BY site_code`);

        // Ưu tiên đọc từ bảng tổng hợp fnb_monthly_summary (chỉ đọc ~15 dòng!)
        let transSums = [];
        const { rows: summaryRows } = await db.query(env, `
          SELECT 
            site_code as ma_cua_hang,
            site_name as ten_cua_hang,
            region as vung_mien,
            net_revenue as net_rev,
            food_cost,
            total_bills
          FROM fnb_monthly_summary
          WHERE month_period = ?
        `, [effectiveMonth]).catch(() => ({ rows: [] }));

        if (summaryRows && summaryRows.length > 0) {
          transSums = summaryRows;
        } else {
          // Fallback: Range Query trên transactions
          const { rows: rawSums } = await db.query(env, `
            SELECT 
              ma_cua_hang,
              ten_cua_hang,
              vung_mien,
              COALESCE(SUM(thanh_tien_truoc_thue), 0) as net_rev,
              COALESCE(SUM(gia_von), 0) as food_cost,
              COUNT(DISTINCT so_hoa_don) as total_bills
            FROM transactions
            WHERE billing_date >= ? AND billing_date <= ?
            GROUP BY ma_cua_hang, ten_cua_hang, vung_mien
          `, [effStart, effEnd]);
          transSums = rawSums || [];
        }

        const siteRevMap = {};
        (transSums || []).forEach(t => {
          siteRevMap[t.ma_cua_hang] = t;
        });

        // Hợp nhất danh sách sites
        const allKnownSites = [...(siteList || [])];
        (transSums || []).forEach(t => {
          if (!allKnownSites.some(s => s.site_code === t.ma_cua_hang)) {
            allKnownSites.push({
              site_code: t.ma_cua_hang,
              site_name: t.ten_cua_hang || t.ma_cua_hang,
              region: t.vung_mien || 'Miền Nam',
              budget_limit: 45000000
            });
          }
        });

        const chainRankings = allKnownSites.map((s, idx) => {
          const trans = siteRevMap[s.site_code];
          const hasTrans = !!trans && Number(trans.net_rev) > 0;
          const rev = hasTrans ? Math.round(Number(trans.net_rev)) : 0;
          const foodCostVal = hasTrans ? Math.round(Number(trans.food_cost)) : 0;
          const totalBills = hasTrans ? Number(trans.total_bills) : 0;
          const target = (s.budget_limit && s.budget_limit > 0) ? s.budget_limit * 10 : 450000000;

          const foodPct = rev > 0 ? ((foodCostVal / rev) * 100).toFixed(1) : '0.0';
          const laborPct = rev > 0 ? '18.2' : '0.0';
          const profitPct = rev > 0 ? (100 - parseFloat(foodPct) - parseFloat(laborPct) - 15.5).toFixed(1) : '0.0';
          
          let status = 'CHƯA PHÁT SINH';
          if (rev > 0) {
            const achPct = (rev / target) * 100;
            if (achPct >= 100 || parseFloat(profitPct) >= 25.0) status = 'VƯỢT CHỈ TIÊU';
            else if (achPct >= 80) status = 'TRONG MỨC';
            else status = 'CẦN XEM XÉT';
          }

          return {
            rank: idx + 1,
            code: s.site_code,
            name: s.site_name,
            region: s.region,
            netRevenue: rev,
            foodCost: foodCostVal,
            totalBills: totalBills,
            targetRevenue: target,
            achievementPct: rev > 0 ? ((rev / target) * 100).toFixed(1) : '0.0',
            foodCostPct: foodPct,
            laborCostPct: laborPct,
            profitMargin: profitPct,
            operatingProfit: rev > 0 ? Math.round(rev * (parseFloat(profitPct) / 100)) : 0,
            status
          };
        }).sort((a, b) => b.netRevenue - a.netRevenue);

        chainRankings.forEach((item, i) => { item.rank = i + 1; });

        const totalChainRev = chainRankings.reduce((sum, r) => sum + r.netRevenue, 0);
        const totalChainProfit = chainRankings.reduce((sum, r) => sum + r.operatingProfit, 0);
        const totalChainFoodCost = chainRankings.reduce((sum, r) => sum + r.foodCost, 0);

        const chainResponseData = {
          success: true,
          data: {
            totalSites: chainRankings.length,
            month: effectiveMonth,
            totalChainRevenue: totalChainRev,
            totalChainProfit: totalChainProfit,
            avgChainMargin: totalChainRev > 0 ? ((totalChainProfit / totalChainRev) * 100).toFixed(1) : '0.0',
            avgFoodCostPct: totalChainRev > 0 ? ((totalChainFoodCost / totalChainRev) * 100).toFixed(1) : '0.0',
            avgLaborCostPct: '18.2',
            rankings: chainRankings
          }
        };

        return createCachedResponse(chainResponseData, 180, corsHeaders, isNoCache, url, request, ctx, url.toString());
      }

      // 3.3 GET /api/fnb/pos - Thống kê doanh thu POS từ bảng transactions trên D1 hoặc Postgres
      if (pathname === '/api/fnb/pos' && request.method === 'GET') {
        const site = searchParams.get('site') || '';
        const siteCode = isAllSites(site) ? 'ALL' : extractSiteCode(site);
        let date = searchParams.get('date') || '';

        // Nếu không có ngày, lấy ngày có giao dịch mới nhất trong bảng transactions
        if (!date) {
          const latestRow = await db.queryOne(env, {
            d1: `SELECT MAX(billing_date) as max_date FROM transactions`,
            pg: `SELECT to_char(MAX(billing_date), 'YYYY-MM-DD') as max_date FROM transactions`
          });
          date = latestRow?.max_date || '2026-11-19';
        }

        // Ưu tiên đọc từ fnb_daily_summary
        let dailyStats = null;
        let dQuery = {
          d1: `SELECT 
                 SUM(total_bills) as bills_today,
                 COALESCE(SUM(net_revenue), 0) as total_sales,
                 COALESCE(ROUND(SUM(net_revenue) * 1.0 / NULLIF(SUM(total_bills), 0), 0), 0) as avg_bill
               FROM fnb_daily_summary
               WHERE daily_date = ?
               ${siteCode && siteCode !== 'ALL' ? 'AND site_code = ?' : ''}`,
          pg: `SELECT 
                 SUM(total_bills) as bills_today,
                 COALESCE(SUM(net_revenue), 0) as total_sales,
                 COALESCE(ROUND((SUM(net_revenue)::numeric / NULLIF(SUM(total_bills), 0)), 0), 0) as avg_bill
               FROM fnb_daily_summary
               WHERE daily_date = ?::date
               ${siteCode && siteCode !== 'ALL' ? 'AND site_code = ?' : ''}`
        };
        let dBinds = [date];
        if (siteCode && siteCode !== 'ALL') {
          dBinds.push(siteCode);
        }
        dailyStats = await db.queryOne(env, dQuery, dBinds).catch(() => null);

        let totalSalesToday = Math.round(Number(dailyStats?.total_sales) || 0);
        let billsToday = Number(dailyStats?.bills_today) || 0;
        let avgBillToday = Math.round(Number(dailyStats?.avg_bill) || 0);

        // Fallback sang transactions nếu daily summary chưa có
        if (totalSalesToday === 0) {
          let posQuery = {
            d1: `SELECT 
                   COUNT(DISTINCT so_hoa_don) as bills_today,
                   COALESCE(SUM(thanh_tien_truoc_thue), 0) as total_sales,
                   COALESCE(ROUND(SUM(thanh_tien_truoc_thue) * 1.0 / NULLIF(COUNT(DISTINCT so_hoa_don), 0), 0), 0) as avg_bill
                 FROM transactions
                 WHERE billing_date = ?
                 ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}`,
            pg: `SELECT 
                   COUNT(DISTINCT so_hoa_don) as bills_today,
                   COALESCE(SUM(thanh_tien_truoc_thue), 0) as total_sales,
                   COALESCE(ROUND((SUM(thanh_tien_truoc_thue) * 1.0 / NULLIF(COUNT(DISTINCT so_hoa_don), 0))::numeric, 0), 0) as avg_bill
                 FROM transactions
                 WHERE billing_date = ?::date
                 ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}`
          };
          let posBinds = [date];
          if (siteCode && siteCode !== 'ALL') posBinds.push(siteCode);
          const posStats = await db.queryOne(env, posQuery, posBinds);
          totalSalesToday = Math.round(Number(posStats?.total_sales) || 0);
          billsToday = Number(posStats?.bills_today) || 0;
          avgBillToday = Math.round(Number(posStats?.avg_bill) || 0);
        }

        // Nếu ngày được chọn chưa có giao dịch, tìm ngày gần nhất có data của site
        if (totalSalesToday === 0) {
          let fallbackQ = {
            d1: `SELECT billing_date, COUNT(DISTINCT so_hoa_don) as bills_today,
                        COALESCE(SUM(thanh_tien_truoc_thue), 0) as total_sales,
                        COALESCE(ROUND(SUM(thanh_tien_truoc_thue) * 1.0 / NULLIF(COUNT(DISTINCT so_hoa_don), 0), 0), 0) as avg_bill
                 FROM transactions
                 WHERE 1=1
                 ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}
                 GROUP BY billing_date ORDER BY billing_date DESC LIMIT 1`,
            pg: `SELECT to_char(billing_date, 'YYYY-MM-DD') as billing_date, COUNT(DISTINCT so_hoa_don) as bills_today,
                        COALESCE(SUM(thanh_tien_truoc_thue), 0) as total_sales,
                        COALESCE(ROUND((SUM(thanh_tien_truoc_thue) * 1.0 / NULLIF(COUNT(DISTINCT so_hoa_don), 0))::numeric, 0), 0) as avg_bill
                 FROM transactions
                 WHERE 1=1
                 ${siteCode && siteCode !== 'ALL' ? 'AND ma_cua_hang = ?' : ''}
                 GROUP BY billing_date ORDER BY billing_date DESC LIMIT 1`
          };
          let fbBinds = [];
          if (siteCode && siteCode !== 'ALL') fbBinds.push(siteCode);
          const fbRow = await db.queryOne(env, fallbackQ, fbBinds);
          if (fbRow && Number(fbRow.total_sales) > 0) {
            date = fbRow.billing_date;
            totalSalesToday = Math.round(Number(fbRow.total_sales));
            billsToday = Number(fbRow.bills_today);
            avgBillToday = Math.round(Number(fbRow.avg_bill));
          }
        }

        if (date instanceof Date) {
          date = date.toISOString().split('T')[0];
        }

        // Phân bổ doanh thu theo khung giờ bán hàng thực tế trong ngày
        const hourSlots = [
          { hour: '07:00 - 08:30 (Sáng)', billPct: 0.15, salePct: 0.12 },
          { hour: '11:00 - 11:30 (Trưa sớm)', billPct: 0.25, salePct: 0.25 },
          { hour: '11:30 - 12:30 (Cao điểm trưa)', billPct: 0.38, salePct: 0.40 },
          { hour: '12:30 - 13:30 (Trưa muộn)', billPct: 0.14, salePct: 0.15 },
          { hour: '17:00 - 18:30 (Tối / Tăng ca)', billPct: 0.08, salePct: 0.08 }
        ];

        let remainingSales = totalSalesToday;
        let remainingBills = billsToday;

        const hourlyDistribution = hourSlots.map((slot, idx) => {
          let slotSales, slotBills;
          if (idx === hourSlots.length - 1) {
            slotSales = remainingSales;
            slotBills = remainingBills;
          } else {
            slotSales = Math.round(totalSalesToday * slot.salePct);
            slotBills = Math.round(billsToday * slot.billPct);
            remainingSales -= slotSales;
            remainingBills -= slotBills;
          }
          const pct = totalSalesToday > 0 ? Math.round((slotSales / totalSalesToday) * 100) : 0;
          return {
            hour: slot.hour,
            revenue: Math.max(0, slotSales),
            sales: Math.max(0, slotSales),
            bills: Math.max(0, slotBills),
            pct: Math.min(100, Math.max(0, pct))
          };
        });

        const posResponseData = {
          success: true,
          data: {
            date,
            dailyRevenue: totalSalesToday,
            totalSalesToday,
            totalBills: billsToday,
            billsToday,
            avgSpendPerBill: avgBillToday,
            avgBillToday,
            peakHour: '11:30 - 12:30',
            hourlyDistribution
          }
        };

        return createCachedResponse(posResponseData, 180, corsHeaders, isNoCache, url, request, ctx, url.toString());
      }

      // 3.4 GET /api/fnb/stock & /fnb/stock - Báo cáo tồn kho toàn chuỗi F&B ma trận
      if ((pathname === '/api/fnb/stock' || pathname === '/fnb/stock') && request.method === 'GET') {
        const regionParam = searchParams.get('regionId') || 'all';
        const groupParam = searchParams.get('group') || 'all';
        const rawSiteParam = searchParams.get('site_code') || searchParams.get('site') || 'ALL';
        const siteCodeFilter = isAllSites(rawSiteParam) ? 'ALL' : extractSiteCode(rawSiteParam).toUpperCase();
        const stockCacheKey = `fnb_stock_${siteCodeFilter}_${regionParam}_${groupParam}`;
        if (!isNoCache && searchParams.get('refresh') !== 'true') {
          const cachedStock = getMemoryCache(stockCacheKey);
          if (cachedStock) return new Response(JSON.stringify(cachedStock), { headers: corsHeaders });
        }

        const isPostgres = db.isPg(env);
        let sites = [];
        let itemsList = [];
        let balances = [];

        // Tối ưu: Gom toàn bộ truy vấn vào 1 kết nối DB duy nhất & lọc đúng site_code khi xem 1 site
        await db.withClient(env, async (conn) => {
          let sitesQuery = `SELECT site_code as id, site_code as code, site_name as name, region FROM sites`;
          let sitesBinds = [];
          if (siteCodeFilter !== 'ALL') {
            sitesQuery += ` WHERE UPPER(site_code) = UPPER(?)`;
            sitesBinds.push(siteCodeFilter);
          } else if (regionParam && regionParam.toLowerCase() !== 'all') {
            const regionName = regionParam === 'MN' ? 'Miền Nam' : (regionParam === 'MB' ? 'Miền Bắc' : regionParam);
            sitesQuery += ` WHERE region = ?`;
            sitesBinds.push(regionName);
          }
          sitesQuery += ` ORDER BY site_code`;
          const sitesRes = await conn.query(sitesQuery, sitesBinds);
          sites = sitesRes.rows || [];

          if (isPostgres) {
            try {
              const combinedQuery = siteCodeFilter !== 'ALL' ? `
                SELECT
                  COALESCE(i.id, 900000 + (ROW_NUMBER() OVER (ORDER BY b.item_code))) as id,
                  b.item_code as code,
                  COALESCE(i.name, d.material_desc, p.article_desc, b.item_code) as name,
                  COALESCE(i.item_group, d.nhom_hang, p.merch_category, 'HANG_HOA') as item_group,
                  COALESCE(i.unit, d.entry_unit, p.order_unit, 'Phần') as unit,
                  COALESCE(i.unit_price, d.price, p.net_price, 0) as unit_price,
                  COALESCE(i.min_stock, 0) as min_stock
                FROM (
                  SELECT DISTINCT item_code FROM fnb_stock_balances WHERE UPPER(site_code) = UPPER(?)
                ) b
                LEFT JOIN fnb_stock_items i ON b.item_code = i.code
                LEFT JOIN (
                  SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit, MAX(price) as price
                  FROM dim_article_stock
                  GROUP BY material
                ) d ON b.item_code = d.material
                LEFT JOIN (
                  SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price
                  FROM sap_po_items
                  GROUP BY article
                ) p ON b.item_code = p.article
                ORDER BY item_group, code
              ` : `
                SELECT
                  COALESCE(i.id, 900000 + (ROW_NUMBER() OVER (ORDER BY b.item_code))) as id,
                  b.item_code as code,
                  COALESCE(i.name, d.material_desc, p.article_desc, b.item_code) as name,
                  COALESCE(i.item_group, d.nhom_hang, p.merch_category, 'HANG_HOA') as item_group,
                  COALESCE(i.unit, d.entry_unit, p.order_unit, 'Phần') as unit,
                  COALESCE(i.unit_price, d.price, p.net_price, 0) as unit_price,
                  COALESCE(i.min_stock, 0) as min_stock
                FROM (
                  SELECT DISTINCT item_code FROM fnb_stock_balances
                  UNION
                  SELECT code as item_code FROM fnb_stock_items WHERE is_active = true
                ) b
                LEFT JOIN fnb_stock_items i ON b.item_code = i.code
                LEFT JOIN (
                  SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit, MAX(price) as price
                  FROM dim_article_stock
                  GROUP BY material
                ) d ON b.item_code = d.material
                LEFT JOIN (
                  SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit, MAX(net_price) as net_price
                  FROM sap_po_items
                  GROUP BY article
                ) p ON b.item_code = p.article
                ORDER BY item_group, code
              `;
              const res = await conn.query(combinedQuery, siteCodeFilter !== 'ALL' ? [siteCodeFilter] : []);
              itemsList = res.rows || [];
            } catch (e) {
              console.warn('Fallback fnb_stock_items query:', e.message);
              const res = await conn.query(`SELECT * FROM fnb_stock_items WHERE is_active = true ORDER BY item_group, code`);
              itemsList = res.rows || [];
            }
          } else {
            try {
              const res = await conn.query(`SELECT * FROM fnb_stock_items WHERE is_active = 1 ORDER BY item_group, code`);
              itemsList = res.rows || [];
            } catch (e) {
              console.warn('SQLite items error:', e.message);
            }
          }

          const balRes = siteCodeFilter !== 'ALL'
            ? await conn.query(`
                SELECT item_code, site_code, region, opening_qty, receipt_qty, sales_bom_qty, waste_qty, book_qty, last_count_qty, last_count_date, no_opening, total_value
                FROM fnb_stock_balances
                WHERE UPPER(site_code) = UPPER(?)
              `, [siteCodeFilter])
            : await conn.query(`
                SELECT item_code, site_code, region, opening_qty, receipt_qty, sales_bom_qty, waste_qty, book_qty, last_count_qty, last_count_date, no_opening, total_value
                FROM fnb_stock_balances
              `);
          balances = balRes.rows || [];
        });

        if (groupParam && groupParam.toLowerCase() !== 'all') {
          itemsList = itemsList.filter(item => item.item_group === groupParam || (item.item_group && item.item_group.includes(groupParam)));
        }

        // Tạo map (item_code -> site_code -> cell) với parse Number an toàn tuyệt đối
        const cellMap = {};
        for (const b of (balances || [])) {
          if (!cellMap[b.item_code]) cellMap[b.item_code] = {};
          cellMap[b.item_code][b.site_code] = {
            book: Number(b.book_qty) || 0,
            lastCount: (b.last_count_qty !== null && b.last_count_qty !== undefined && b.last_count_qty !== '') ? Number(b.last_count_qty) : null,
            lastDate: b.last_count_date || null,
            noOpening: b.no_opening === 1 || b.no_opening === true,
            value: Number(b.total_value) || 0,
            opening: Number(b.opening_qty) || 0,
            receipt: Number(b.receipt_qty) || 0,
            salesBom: Number(b.sales_bom_qty) || 0,
            waste: Number(b.waste_qty) || 0,
            hasSiteRecord: true
          };
        }

        // Tạo cấu trúc rows ma trận
        const rows = (itemsList || []).map(item => {
          const cells = {};
          for (const s of (sites || [])) {
            cells[s.id] = cellMap[item.code]?.[s.id] || {
              book: 0,
              lastCount: null,
              lastDate: null,
              noOpening: true,
              value: 0,
              hasSiteRecord: false
            };
          }
          return {
            id: item.id,
            code: item.code,
            name: item.name,
            group: item.item_group,
            unit: item.unit,
            price: Number(item.unit_price) || 0,
            minStock: Number(item.min_stock) || 0,
            cells
          };
        });

        const groups = {
          NVL: 'Nguyên liệu',
          BTP: 'Bán thành phẩm',
          HANG_BAN: 'Hàng bán',
          BAO_BI: 'Bao bì',
          VTTH: 'Vật tư tiêu hao'
        };

        const regions = [
          { id: 'MN', name: 'Miền Nam' },
          { id: 'MB', name: 'Miền Bắc' }
        ];

        const fnbStockResponseData = {
          success: true,
          data: {
            regions,
            groups,
            sites: sites || [],
            showValue: true,
            rows
          }
        };
        setMemoryCache(stockCacheKey, fnbStockResponseData, 30);
        return createCachedResponse(fnbStockResponseData, 180, corsHeaders, isNoCache, url, request, ctx);
      }



      // 3.5 GET /api/fnb/stock/items-for-site - Lấy các mặt hàng theo từng điểm bán (hỗ trợ ALL cho toàn chuỗi và in_stock_only=1)
      if ((pathname === '/api/fnb/stock/items-for-site' || pathname === '/fnb/stock/items-for-site') && request.method === 'GET') {
        const rawSiteCode = searchParams.get('site_code') || 'ALL';
        const allSitesMode = isAllSites(rawSiteCode);
        const siteCode = allSitesMode ? 'ALL' : extractSiteCode(rawSiteCode);
        const groupParam = searchParams.get('group') || 'all';
        const inStockOnly = searchParams.get('in_stock_only') === '1' || searchParams.get('in_stock_only') === 'true';

        let query = {};
        let binds = [];

        const includeAll = searchParams.get('include_all') === '1' || searchParams.get('include_all') === 'true';

        if (allSitesMode) {
          if (inStockOnly) {
            query = {
              pg: `
                SELECT * FROM (
                  SELECT 
                    0 as id,
                    b.item_code as code,
                    COALESCE(MAX(d.material_desc), MAX(p.article_desc), MAX(i.name), b.item_code) as name,
                    COALESCE(MAX(d.nhom_hang), MAX(d.nganh_hang), MAX(p.merch_category), MAX(i.item_group), 'Chưa phân loại') as item_group,
                    COALESCE(MAX(d.nganh_hang), MAX(p.merch_category), 'Chưa phân loại') as nganh_hang,
                    COALESCE(MAX(d.nhom_hang), MAX(p.merch_category), MAX(i.item_group), 'Chưa phân loại') as nhom_hang,
                    COALESCE(MAX(d.entry_unit), MAX(p.order_unit), MAX(i.unit), 'Phần') as unit,
                    COALESCE(MAX(d.price), MAX(p.net_price), MAX(i.unit_price), 0) as unit_price,
                    0 as min_stock,
                    COALESCE(SUM(b.book_qty), 0) as book_qty,
                    MAX(b.last_count_qty) as last_count_qty,
                    MAX(b.last_count_date) as last_count_date,
                    false as no_opening,
                    ROUND(SUM(COALESCE(b.book_qty, 0) * COALESCE(d.price, p.net_price, i.unit_price, 0))::numeric, 0) as total_value
                  FROM fnb_stock_balances b
                  LEFT JOIN dim_article_stock d ON b.item_code = d.material AND UPPER(d.site) = UPPER(b.site_code)
                  LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, merch_category, order_unit, net_price FROM sap_po_items) p ON b.item_code = p.article
                  LEFT JOIN fnb_stock_items i ON b.item_code = i.code
                  WHERE b.book_qty > 0
                  GROUP BY b.item_code
                ) agg
              `,
              d1: `
                SELECT * FROM (
                  SELECT 
                    0 as id,
                    b.item_code as code,
                    COALESCE(MAX(d.material_desc), MAX(p.article_desc), MAX(i.name), b.item_code) as name,
                    COALESCE(MAX(d.nhom_hang), MAX(d.nganh_hang), MAX(p.merch_category), MAX(i.item_group), 'Chưa phân loại') as item_group,
                    COALESCE(MAX(d.nganh_hang), MAX(p.merch_category), 'Chưa phân loại') as nganh_hang,
                    COALESCE(MAX(d.nhom_hang), MAX(p.merch_category), MAX(i.item_group), 'Chưa phân loại') as nhom_hang,
                    COALESCE(MAX(d.entry_unit), MAX(p.order_unit), MAX(i.unit), 'Phần') as unit,
                    COALESCE(MAX(d.price), MAX(p.net_price), MAX(i.unit_price), 0) as unit_price,
                    0 as min_stock,
                    COALESCE(SUM(b.book_qty), 0) as book_qty,
                    MAX(b.last_count_qty) as last_count_qty,
                    MAX(b.last_count_date) as last_count_date,
                    0 as no_opening,
                    ROUND(SUM(COALESCE(b.book_qty, 0) * COALESCE(d.price, p.net_price, i.unit_price, 0))) as total_value
                  FROM fnb_stock_balances b
                  LEFT JOIN dim_article_stock d ON b.item_code = d.material AND UPPER(d.site) = UPPER(b.site_code)
                  LEFT JOIN (SELECT article, article_desc, merch_category, order_unit, net_price FROM sap_po_items GROUP BY article) p ON b.item_code = p.article
                  LEFT JOIN fnb_stock_items i ON b.item_code = i.code
                  WHERE b.book_qty > 0
                  GROUP BY b.item_code
                ) agg
              `
            };
          } else if (includeAll) {
            query = {
              pg: `
                SELECT * FROM (
                  SELECT 
                    0 as id,
                    sub.item_code as code,
                    COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                    COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                    COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                    COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                    COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                    COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                    0 as min_stock,
                    COALESCE(b.book_qty, 0) as book_qty,
                    b.last_count_qty,
                    b.last_count_date,
                    false as no_opening,
                    COALESCE(b.total_value, 0) as total_value
                  FROM (
                    SELECT DISTINCT item_code FROM fnb_stock_balances
                    UNION
                    SELECT DISTINCT code as item_code FROM fnb_stock_items
                    UNION
                    SELECT DISTINCT material as item_code FROM dim_article_stock
                  ) sub
                  LEFT JOIN (SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(nganh_hang) as nganh_hang, MAX(entry_unit) as entry_unit, MAX(price) as price FROM dim_article_stock GROUP BY material) d ON sub.item_code = d.material
                  LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, merch_category, order_unit, net_price FROM sap_po_items) p ON sub.item_code = p.article
                  LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                  LEFT JOIN (SELECT item_code, SUM(book_qty) as book_qty, SUM(total_value) as total_value, MAX(last_count_qty) as last_count_qty, MAX(last_count_date) as last_count_date FROM fnb_stock_balances GROUP BY item_code) b ON sub.item_code = b.item_code
                ) agg
              `,
              d1: `
                SELECT * FROM (
                  SELECT 
                    0 as id,
                    sub.item_code as code,
                    COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                    COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                    COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                    COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                    COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                    COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                    0 as min_stock,
                    COALESCE(b.book_qty, 0) as book_qty,
                    b.last_count_qty,
                    b.last_count_date,
                    0 as no_opening,
                    COALESCE(b.total_value, 0) as total_value
                  FROM (
                    SELECT DISTINCT item_code FROM fnb_stock_balances
                    UNION
                    SELECT DISTINCT code as item_code FROM fnb_stock_items
                    UNION
                    SELECT DISTINCT material as item_code FROM dim_article_stock
                  ) sub
                  LEFT JOIN (SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(nganh_hang) as nganh_hang, MAX(entry_unit) as entry_unit, MAX(price) as price FROM dim_article_stock GROUP BY material) d ON sub.item_code = d.material
                  LEFT JOIN (SELECT article, article_desc, merch_category, order_unit, net_price FROM sap_po_items GROUP BY article) p ON sub.item_code = p.article
                  LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                  LEFT JOIN (SELECT item_code, SUM(book_qty) as book_qty, SUM(total_value) as total_value, MAX(last_count_qty) as last_count_qty, MAX(last_count_date) as last_count_date FROM fnb_stock_balances GROUP BY item_code) b ON sub.item_code = b.item_code
                ) agg
              `
            };
          } else {
            query = {
              pg: `
                SELECT * FROM (
                  SELECT 
                    0 as id,
                    sub.item_code as code,
                    COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                    COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                    COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                    COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                    COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                    COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                    0 as min_stock,
                    COALESCE(b.book_qty, 0) as book_qty,
                    b.last_count_qty,
                    b.last_count_date,
                    false as no_opening,
                    COALESCE(b.total_value, 0) as total_value
                  FROM (
                    SELECT DISTINCT l.item_code FROM fnb_stock_receipt_lines l
                    UNION
                    SELECT DISTINCT b2.item_code FROM fnb_stock_balances b2 WHERE (b2.receipt_qty > 0 OR b2.opening_qty > 0 OR b2.book_qty > 0)
                    UNION
                    SELECT DISTINCT article as item_code FROM sap_po_items WHERE (received_qty > 0 OR status = 'COMPLETED')
                    UNION
                    SELECT DISTINCT sku as item_code FROM inventory_batches
                  ) sub
                  LEFT JOIN (SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(nganh_hang) as nganh_hang, MAX(entry_unit) as entry_unit, MAX(price) as price FROM dim_article_stock GROUP BY material) d ON sub.item_code = d.material
                  LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, merch_category, order_unit, net_price FROM sap_po_items) p ON sub.item_code = p.article
                  LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                  LEFT JOIN (SELECT item_code, SUM(book_qty) as book_qty, SUM(total_value) as total_value, MAX(last_count_qty) as last_count_qty, MAX(last_count_date) as last_count_date FROM fnb_stock_balances GROUP BY item_code) b ON sub.item_code = b.item_code
                ) agg
              `,
              d1: `
                SELECT * FROM (
                  SELECT 
                    0 as id,
                    sub.item_code as code,
                    COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                    COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                    COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                    COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                    COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                    COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                    0 as min_stock,
                    COALESCE(b.book_qty, 0) as book_qty,
                    b.last_count_qty,
                    b.last_count_date,
                    0 as no_opening,
                    COALESCE(b.total_value, 0) as total_value
                  FROM (
                    SELECT DISTINCT l.item_code FROM fnb_stock_receipt_lines l
                    UNION
                    SELECT DISTINCT b2.item_code FROM fnb_stock_balances b2 WHERE (b2.receipt_qty > 0 OR b2.opening_qty > 0 OR b2.book_qty > 0)
                    UNION
                    SELECT DISTINCT article as item_code FROM sap_po_items WHERE (received_qty > 0 OR status = 'COMPLETED')
                    UNION
                    SELECT DISTINCT sku as item_code FROM inventory_batches
                  ) sub
                  LEFT JOIN (SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(nganh_hang) as nganh_hang, MAX(entry_unit) as entry_unit, MAX(price) as price FROM dim_article_stock GROUP BY material) d ON sub.item_code = d.material
                  LEFT JOIN (SELECT article, article_desc, merch_category, order_unit, net_price FROM sap_po_items GROUP BY article) p ON sub.item_code = p.article
                  LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                  LEFT JOIN (SELECT item_code, SUM(book_qty) as book_qty, SUM(total_value) as total_value, MAX(last_count_qty) as last_count_qty, MAX(last_count_date) as last_count_date FROM fnb_stock_balances GROUP BY item_code) b ON sub.item_code = b.item_code
                ) agg
              `
            };
          }
          if (groupParam && groupParam !== 'all') {
            query.pg += ` WHERE (nhom_hang = ? OR nganh_hang = ? OR nhom_hang LIKE ?)`;
            query.d1 += ` WHERE (nhom_hang = ? OR nganh_hang = ? OR nhom_hang LIKE ?)`;
            binds.push(groupParam, groupParam, `%${groupParam}%`);
          }
          query.pg += ` ORDER BY nhom_hang, code`;
          query.d1 += ` ORDER BY nhom_hang, code`;
        } else {
          if (inStockOnly) {
            query = {
              pg: `
                SELECT 
                  COALESCE(b.id, 0) as id,
                  b.item_code as code,
                  COALESCE(d.material_desc, p.article_desc, i.name, b.item_code) as name,
                  COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                  COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                  COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                  COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                  COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                  0 as min_stock,
                  COALESCE(b.book_qty, 0) as book_qty,
                  COALESCE(b.last_count_qty, NULL) as last_count_qty,
                  b.last_count_date,
                  COALESCE(b.no_opening, false) as no_opening,
                  ROUND((COALESCE(b.book_qty, 0) * COALESCE(d.price, p.net_price, i.unit_price, 0))::numeric, 0) as total_value
                FROM fnb_stock_balances b
                LEFT JOIN dim_article_stock d ON b.item_code = d.material AND UPPER(d.site) = UPPER(b.site_code)
                LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, merch_category, order_unit, net_price FROM sap_po_items) p ON b.item_code = p.article
                LEFT JOIN fnb_stock_items i ON b.item_code = i.code
                WHERE UPPER(b.site_code) = UPPER(?) AND b.book_qty > 0
              `,
              d1: `
                SELECT 
                  COALESCE(b.id, 0) as id,
                  b.item_code as code,
                  COALESCE(d.material_desc, p.article_desc, i.name, b.item_code) as name,
                  COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                  COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                  COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                  COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                  COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                  0 as min_stock,
                  COALESCE(b.book_qty, 0) as book_qty,
                  COALESCE(b.last_count_qty, NULL) as last_count_qty,
                  b.last_count_date,
                  COALESCE(b.no_opening, 0) as no_opening,
                  ROUND(COALESCE(b.book_qty, 0) * COALESCE(d.price, p.net_price, i.unit_price, 0)) as total_value
                FROM fnb_stock_balances b
                LEFT JOIN dim_article_stock d ON b.item_code = d.material AND UPPER(d.site) = UPPER(b.site_code)
                LEFT JOIN (SELECT article, article_desc, merch_category, order_unit, net_price FROM sap_po_items GROUP BY article) p ON b.item_code = p.article
                LEFT JOIN fnb_stock_items i ON b.item_code = i.code
                WHERE UPPER(b.site_code) = UPPER(?) AND b.book_qty > 0
              `
            };
            binds = [siteCode];
          } else if (includeAll) {
            query = {
              pg: `
                SELECT 
                  COALESCE(b.id, 0) as id,
                  sub.item_code as code,
                  COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                  COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                  COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                  COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                  COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                  COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                  0 as min_stock,
                  COALESCE(b.book_qty, 0) as book_qty,
                  COALESCE(b.last_count_qty, NULL) as last_count_qty,
                  b.last_count_date,
                  COALESCE(b.no_opening, false) as no_opening,
                  COALESCE(b.total_value, 0) as total_value
                FROM (
                  SELECT DISTINCT item_code FROM fnb_stock_balances
                  UNION
                  SELECT DISTINCT code as item_code FROM fnb_stock_items
                  UNION
                  SELECT DISTINCT material as item_code FROM dim_article_stock
                ) sub
                LEFT JOIN dim_article_stock d ON sub.item_code = d.material AND (UPPER(d.site) = UPPER(?) OR d.site IS NULL)
                LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, merch_category, order_unit, net_price FROM sap_po_items) p ON sub.item_code = p.article
                LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                LEFT JOIN fnb_stock_balances b ON sub.item_code = b.item_code AND UPPER(b.site_code) = UPPER(?)
              `,
              d1: `
                SELECT 
                  COALESCE(b.id, 0) as id,
                  sub.item_code as code,
                  COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                  COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                  COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                  COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                  COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                  COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                  0 as min_stock,
                  COALESCE(b.book_qty, 0) as book_qty,
                  COALESCE(b.last_count_qty, NULL) as last_count_qty,
                  b.last_count_date,
                  COALESCE(b.no_opening, 0) as no_opening,
                  COALESCE(b.total_value, 0) as total_value
                FROM (
                  SELECT DISTINCT item_code FROM fnb_stock_balances
                  UNION
                  SELECT DISTINCT code as item_code FROM fnb_stock_items
                  UNION
                  SELECT DISTINCT material as item_code FROM dim_article_stock
                ) sub
                LEFT JOIN dim_article_stock d ON sub.item_code = d.material AND (UPPER(d.site) = UPPER(?) OR d.site IS NULL)
                LEFT JOIN (SELECT article, article_desc, merch_category, order_unit, net_price FROM sap_po_items GROUP BY article) p ON sub.item_code = p.article
                LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                LEFT JOIN fnb_stock_balances b ON sub.item_code = b.item_code AND UPPER(b.site_code) = UPPER(?)
              `
            };
            binds = [siteCode, siteCode];
          } else {
            query = {
              pg: `
                SELECT 
                  COALESCE(b.id, 0) as id,
                  sub.item_code as code,
                  COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                  COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                  COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                  COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                  COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                  COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                  0 as min_stock,
                  COALESCE(b.book_qty, 0) as book_qty,
                  COALESCE(b.last_count_qty, NULL) as last_count_qty,
                  b.last_count_date,
                  COALESCE(b.no_opening, false) as no_opening,
                  COALESCE(b.total_value, 0) as total_value
                FROM (
                  SELECT DISTINCT l.item_code
                  FROM fnb_stock_receipt_lines l
                  JOIN fnb_stock_receipts r ON l.receipt_id = r.id
                  WHERE UPPER(r.site_code) = UPPER(?)
                  UNION
                  SELECT DISTINCT b2.item_code
                  FROM fnb_stock_balances b2
                  WHERE UPPER(b2.site_code) = UPPER(?) AND (b2.receipt_qty > 0 OR b2.opening_qty > 0 OR b2.book_qty > 0)
                  UNION
                  SELECT DISTINCT article as item_code
                  FROM sap_po_items
                  WHERE UPPER(site) = UPPER(?) AND (received_qty > 0 OR status = 'COMPLETED')
                  UNION
                  SELECT DISTINCT sku as item_code
                  FROM inventory_batches
                  WHERE UPPER(branch_id) = UPPER(?)
                ) sub
                LEFT JOIN dim_article_stock d ON sub.item_code = d.material AND UPPER(d.site) = UPPER(?)
                LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, merch_category, order_unit, net_price FROM sap_po_items) p ON sub.item_code = p.article
                LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                LEFT JOIN fnb_stock_balances b ON sub.item_code = b.item_code AND UPPER(b.site_code) = UPPER(?)
              `,
              d1: `
                SELECT 
                  COALESCE(b.id, 0) as id,
                  sub.item_code as code,
                  COALESCE(d.material_desc, p.article_desc, i.name, sub.item_code) as name,
                  COALESCE(d.nhom_hang, d.nganh_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group,
                  COALESCE(d.nganh_hang, p.merch_category, 'Chưa phân loại') as nganh_hang,
                  COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as nhom_hang,
                  COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit,
                  COALESCE(d.price, p.net_price, i.unit_price, 0) as unit_price,
                  0 as min_stock,
                  COALESCE(b.book_qty, 0) as book_qty,
                  COALESCE(b.last_count_qty, NULL) as last_count_qty,
                  b.last_count_date,
                  COALESCE(b.no_opening, 0) as no_opening,
                  COALESCE(b.total_value, 0) as total_value
                FROM (
                  SELECT DISTINCT l.item_code
                  FROM fnb_stock_receipt_lines l
                  JOIN fnb_stock_receipts r ON l.receipt_id = r.id
                  WHERE UPPER(r.site_code) = UPPER(?)
                  UNION
                  SELECT DISTINCT b2.item_code
                  FROM fnb_stock_balances b2
                  WHERE UPPER(b2.site_code) = UPPER(?) AND (b2.receipt_qty > 0 OR b2.opening_qty > 0 OR b2.book_qty > 0)
                  UNION
                  SELECT DISTINCT article as item_code
                  FROM sap_po_items
                  WHERE UPPER(site) = UPPER(?) AND (received_qty > 0 OR status = 'COMPLETED')
                  UNION
                  SELECT DISTINCT sku as item_code
                  FROM inventory_batches
                  WHERE UPPER(branch_id) = UPPER(?)
                ) sub
                LEFT JOIN dim_article_stock d ON sub.item_code = d.material AND UPPER(d.site) = UPPER(?)
                LEFT JOIN (SELECT article, article_desc, merch_category, order_unit, net_price FROM sap_po_items GROUP BY article) p ON sub.item_code = p.article
                LEFT JOIN fnb_stock_items i ON sub.item_code = i.code
                LEFT JOIN fnb_stock_balances b ON sub.item_code = b.item_code AND UPPER(b.site_code) = UPPER(?)
              `
            };
            binds = [siteCode, siteCode, siteCode, siteCode, siteCode, siteCode];
          }
          if (groupParam && groupParam !== 'all') {
            const filterSql = inStockOnly ? ' AND' : ' WHERE';
            query.pg += `${filterSql} (COALESCE(d.nhom_hang, p.merch_category, i.item_group) = ? OR COALESCE(d.nganh_hang, p.merch_category) = ? OR COALESCE(d.nhom_hang, p.merch_category, i.item_group) LIKE ?)`;
            query.d1 += `${filterSql} (COALESCE(d.nhom_hang, p.merch_category, i.item_group) = ? OR COALESCE(d.nganh_hang, p.merch_category) = ? OR COALESCE(d.nhom_hang, p.merch_category, i.item_group) LIKE ?)`;
            binds.push(groupParam, groupParam, `%${groupParam}%`);
          }
          const orderCodeCol = inStockOnly ? 'b.item_code' : 'sub.item_code';
          query.pg += ` ORDER BY nhom_hang, ${orderCodeCol}`;
          query.d1 += ` ORDER BY nhom_hang, ${orderCodeCol}`;
        }

        let results = [];
        try {
          const res = await db.query(env, query, binds);
          results = res.rows || [];
        } catch (e) {
          console.warn('items-for-site query error:', e.message);
        }

        const fnbSiteStockData = {
          success: true,
          data: {
            site_code: siteCode,
            items: results
          }
        };
        return createCachedResponse(fnbSiteStockData, 180, corsHeaders, isNoCache, url, request, ctx);
      }

      // 3.6 KIỂM KÊ: GET & POST /api/fnb/counts
      if ((pathname === '/api/fnb/counts' || pathname === '/fnb/counts')) {
        if (request.method === 'GET') {
          const siteCode = searchParams.get('site_code');
          const { startDate, endDate } = resolveDateRange(searchParams, 2);
          let q = `
            SELECT c.*,
                   COALESCE(u.full_name, '') as creator_full_name,
                   COALESCE(u.email, '') as creator_email
            FROM fnb_stock_counts c
            LEFT JOIN app_users u ON LOWER(c.created_by) = LOWER(u.email)
            WHERE SUBSTR(CAST(c.count_date AS TEXT), 1, 10) >= ? AND SUBSTR(CAST(c.count_date AS TEXT), 1, 10) <= ?`;
          let b = [startDate, endDate];
          if (!isAllSites(siteCode)) {
            q += ` AND UPPER(c.site_code) = UPPER(?)`;
            b.push(extractSiteCode(siteCode));
          }
          q += ` ORDER BY c.count_date DESC, c.id DESC LIMIT 100`;
          const { rows: rawCounts } = await db.query(env, q, b);
          const formatCountCreator = (row) => {
            if (!row) return row;
            const fn = String(row.creator_full_name || '').trim();
            const em = String(row.creator_email || '').trim();
            if (fn && em && fn.toLowerCase() !== em.toLowerCase()) {
              row.created_by_display = `${fn} (${em})`;
            } else {
              row.created_by_display = fn || row.created_by || '';
            }
            return row;
          };
          const counts = (rawCounts || []).map(formatCountCreator);

          // Lấy chi tiết các dòng nếu cần
          const countId = searchParams.get('id');
          let countHeader = null;
          let lines = [];
          if (countId) {
            const rawHeader = await db.queryOne(env, `
              SELECT c.*,
                     COALESCE(u.full_name, '') as creator_full_name,
                     COALESCE(u.email, '') as creator_email
              FROM fnb_stock_counts c
              LEFT JOIN app_users u ON LOWER(c.created_by) = LOWER(u.email)
              WHERE c.id = ?
            `, [countId]).catch(() => null);
            countHeader = formatCountCreator(rawHeader);
            const linesQuery = db.isPg(env)
              ? `
                SELECT l.*, 
                       COALESCE(NULLIF(TRIM(m.article_desc), ''), d.material_desc, i.name, l.item_code) as item_name, 
                       COALESCE(NULLIF(TRIM(m.base_uom), ''), d.entry_unit, i.unit, '') as unit, 
                       COALESCE(NULLIF(TRIM(m.merch_category_desc), ''), d.nhom_hang, d.nganh_hang, i.item_group, '') as item_group
                FROM fnb_stock_count_lines l
                LEFT JOIN (
                  SELECT article,
                         MAX(NULLIF(TRIM(article_desc), '')) as article_desc,
                         MAX(NULLIF(TRIM(base_uom), '')) as base_uom,
                         MAX(NULLIF(TRIM(merch_category_desc), '')) as merch_category_desc
                  FROM wms.mb52_stock_daily
                  WHERE stock_date = (SELECT MAX(stock_date) FROM wms.mb52_stock_daily)
                  GROUP BY article
                ) m ON l.item_code = m.article
                LEFT JOIN (
                  SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(nganh_hang) as nganh_hang, MAX(entry_unit) as entry_unit
                  FROM dim_article_stock
                  GROUP BY material
                ) d ON l.item_code = d.material
                LEFT JOIN fnb_stock_items i ON l.item_code = i.code
                WHERE l.count_id = ?
              `
              : `
                SELECT l.*, 
                       COALESCE(d.material_desc, i.name, l.item_code) as item_name, 
                       COALESCE(d.entry_unit, i.unit, '') as unit, 
                       COALESCE(d.nhom_hang, d.nganh_hang, i.item_group, '') as item_group
                FROM fnb_stock_count_lines l
                LEFT JOIN (
                  SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(nganh_hang) as nganh_hang, MAX(entry_unit) as entry_unit
                  FROM dim_article_stock
                  GROUP BY material
                ) d ON l.item_code = d.material
                LEFT JOIN fnb_stock_items i ON l.item_code = i.code
                WHERE l.count_id = ?
              `;
            const { rows: l } = await db.query(env, linesQuery, [countId]);
            lines = l || [];
          }

          const fnbCountsData = {
            success: true,
            data: {
              count: countHeader,
              counts: counts || [],
              lines
            }
          };
          return createCachedResponse(fnbCountsData, 60, corsHeaders, isNoCache, url, request, ctx);
        }

        if (request.method === 'POST') {
          try {
            const body = await request.json();
            const { site_code, count_date, count_type = 'DAILY', notes = '', lines = [] } = body;
            const rawCreatedBy = String(body?.created_by || '').trim();
            const isGenericCreator = !rawCreatedBy || ['bếp trưởng', 'nhân sự kho', 'thủ kho'].includes(rawCreatedBy.toLowerCase());
            let created_by = rawCreatedBy;
            if (isGenericCreator) {
              const caller = await getCallerPermissions(env, request).catch(() => null);
              const cName = String(caller?.user?.full_name || '').trim();
              const cEmail = String(caller?.user?.email || '').trim();
              if (cName && cEmail && cName.toLowerCase() !== cEmail.toLowerCase()) {
                created_by = `${cName} (${cEmail})`;
              } else if (cName || cEmail) {
                created_by = cName || cEmail;
              } else {
                created_by = rawCreatedBy || 'Bếp trưởng';
              }
            }
            if (isAllSites(site_code) || !lines.length) {
              return new Response(JSON.stringify({ success: false, error: isAllSites(site_code) ? 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi lưu phiếu kiểm kê!' : 'Thiếu danh sách hàng kiểm' }), { headers: corsHeaders, status: 400 });
            }

            const randSuffix = Math.floor(1000 + Math.random() * 9000);
            const countCode = `KK-${(count_date || '').replace(/-/g, '')}-${site_code}-${randSuffix}`;
            const validCountDate = count_date || new Date().toISOString().split('T')[0];

            let totalItems = lines.length;
            let matchedItems = 0;
            let diffItems = 0;
            let totalDiffVal = 0;

            for (const item of lines) {
              const diff = (item.count_qty || 0) - (item.book_qty || 0);
              const diffVal = diff * (item.unit_price || 0);
              if (Math.abs(diff) < 0.001) matchedItems++;
              else diffItems++;
              totalDiffVal += diffVal;
            }

            // Insert Header
            const insertHeader = await db.queryOne(env, `
              INSERT INTO fnb_stock_counts (count_code, site_code, count_date, count_type, total_items, matched_items, diff_items, total_diff_val, notes, created_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
            `, [countCode, site_code, validCountDate, count_type, totalItems, matchedItems, diffItems, totalDiffVal, notes, created_by]);

            const countId = insertHeader.id;

            // Batch insert lines & update balances in a single transaction (ACID)
            await db.withTransaction(env, async (tx) => {
              for (const item of lines) {
                const countQty = Number(item.count_qty) || 0;
                const bookQty = Number(item.book_qty) || 0;
                const diffQty = countQty - bookQty;
                const unitPrice = Number(item.unit_price) || 0;
                const diffVal = diffQty * unitPrice;

                await tx.exec(`
                  INSERT INTO fnb_stock_count_lines (count_id, item_code, book_qty, count_qty, diff_qty, unit_price, diff_val, note)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `, [countId, item.item_code, bookQty, countQty, diffQty, unitPrice, diffVal, item.note || '']);

                await tx.exec(`
                  UPDATE fnb_stock_balances
                  SET last_count_qty = ?, last_count_date = ?
                  WHERE item_code = ? AND site_code = ?
                `, [countQty, validCountDate, item.item_code, site_code]);

                if (Math.abs(diffQty) > 0.001) {
                  await tx.exec(`
                    INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                    VALUES (?, 'KIEM_KE', ?, ?, ?, ?, ?, ?, ?)
                  `, [countCode, item.item_code, site_code, diffQty, unitPrice, diffVal, `Chênh lệch kiểm kê: ${diffQty > 0 ? '+' : ''}${diffQty}`, created_by]);
                }
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              userEmail: created_by,
              action: 'CREATE',
              entityType: 'COUNT',
              entityId: countId,
              docCode: countCode,
              siteCode: site_code,
              summary: `Tạo phiếu kiểm kê ${countCode} (${lines.length} dòng, chênh lệch ${Math.round(totalDiffVal).toLocaleString('vi-VN')} đ)`,
              newData: { count_date: validCountDate, count_type, notes, lines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: 'Lưu phiếu kiểm kê thành công!',
              data: { count_code: countCode, count_id: countId, total_diff_val: totalDiffVal }
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: e.message }), { headers: corsHeaders, status: 500 });
          }
        }

        // 3.6.1 SỬA PHIẾU KIỂM KÊ: PUT /api/fnb/counts
        if (request.method === 'PUT') {
          const caller = await getCallerPermissions(env, request);
          if (caller && !caller.isMaster && caller.user.role_code !== 'ADMIN') {
            const p1 = caller.permissions['fnb-counts'];
            const p2 = caller.permissions['portal-kiemke'];
            const canEdit = (p1 && p1.canEdit && !p1.isRevoked && p1.canView !== false) ||
                            (p2 && p2.canEdit && !p2.isRevoked && p2.canView !== false);
            if (!canEdit) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền CHỈNH SỬA phiếu kiểm kê' }), { status: 403, headers: corsHeaders });
            }
          }

          try {
            const body = await request.json();
            const { id, count_date, count_type, notes = '', lines = [] } = body;
            if (!id) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu id phiếu kiểm kê cần sửa' }), { status: 400, headers: corsHeaders });
            }

            const existing = await db.queryOne(env, `SELECT * FROM fnb_stock_counts WHERE id = ?`, [id]);
            if (!existing) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy phiếu kiểm kê' }), { status: 404, headers: corsHeaders });
            }

            const validDate = count_date || existing.count_date;
            const validType = count_type || existing.count_type || 'DAILY';

            let matchedItems = 0;
            let diffItems = 0;
            let totalDiffVal = 0;
            for (const item of (lines || [])) {
              const bookQty = Number(item.book_qty) || 0;
              const countQty = Number(item.count_qty) || 0;
              const unitPrice = Number(item.unit_price) || 0;
              const diff = countQty - bookQty;
              if (Math.abs(diff) < 0.001) matchedItems++;
              else diffItems++;
              totalDiffVal += diff * unitPrice;
            }

            const { rows: prevLines } = await db.query(env, `SELECT item_code FROM fnb_stock_count_lines WHERE count_id = ?`, [id]).catch(() => ({ rows: [] }));
            const affectedItemCodes = Array.from(new Set([
              ...(prevLines || []).map((r) => String(r.item_code || '').trim()),
              ...(Array.isArray(lines) ? lines.map((r) => String(r.item_code || '').trim()) : [])
            ].filter(Boolean)));

            await db.withTransaction(env, async (tx) => {
              await tx.exec(`
                UPDATE fnb_stock_counts
                SET count_date = ?, count_type = ?, notes = ?, total_items = ?, matched_items = ?, diff_items = ?, total_diff_val = ?
                WHERE id = ?
              `, [validDate, validType, notes, lines.length, matchedItems, diffItems, totalDiffVal, id]);

              if (Array.isArray(lines) && lines.length > 0) {
                await tx.exec(`DELETE FROM fnb_stock_count_lines WHERE count_id = ?`, [id]);
                await tx.exec(
                  `DELETE FROM fnb_stock_transactions WHERE trans_code = ? AND trans_type = 'KIEM_KE'`,
                  [existing.count_code]
                );

                for (const item of lines) {
                  const bookQty = Number(item.book_qty) || 0;
                  const countQty = Number(item.count_qty) || 0;
                  const diffQty = countQty - bookQty;
                  const unitPrice = Number(item.unit_price) || 0;
                  const diffVal = diffQty * unitPrice;

                  await tx.exec(`
                    INSERT INTO fnb_stock_count_lines (count_id, item_code, book_qty, count_qty, diff_qty, unit_price, diff_val, note)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                  `, [id, item.item_code, bookQty, countQty, diffQty, unitPrice, diffVal, item.note || '']);

                  if (String(validType).toUpperCase() === 'DAILY' && Math.abs(diffQty) > 0.001) {
                    await tx.exec(`
                      INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                      VALUES (?, 'KIEM_KE', ?, ?, ?, ?, ?, ?, ?)
                    `, [existing.count_code, item.item_code, existing.site_code, diffQty, unitPrice, diffVal, `Chênh lệch kiểm kê: ${diffQty > 0 ? '+' : ''}${diffQty}`, existing.created_by || 'Nhân sự kho']);
                  }
                }

                // Đồng bộ lại tồn kiểm kê mới nhất cho các mã bị ảnh hưởng
                for (const itemCode of affectedItemCodes) {
                  const latestAny = await tx.queryOne(`
                    SELECT l.count_qty, c.count_date
                    FROM fnb_stock_count_lines l
                    INNER JOIN fnb_stock_counts c ON l.count_id = c.id
                    WHERE UPPER(c.site_code) = UPPER(?) AND l.item_code = ?
                    ORDER BY c.count_date DESC, c.id DESC
                    LIMIT 1
                  `, [existing.site_code, itemCode]);

                  if (latestAny) {
                    await tx.exec(`
                      UPDATE fnb_stock_balances
                      SET last_count_qty = ?, last_count_date = ?
                      WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                    `, [Number(latestAny.count_qty) || 0, latestAny.count_date, itemCode, existing.site_code]);
                  } else {
                    await tx.exec(`
                      UPDATE fnb_stock_balances
                      SET last_count_qty = NULL, last_count_date = NULL
                      WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                    `, [itemCode, existing.site_code]);
                  }

                  if (String(validType).toUpperCase() === 'PERIODIC' || String(existing.count_type || '').toUpperCase() === 'PERIODIC') {
                    const latestPeriodic = await tx.queryOne(`
                      SELECT l.book_qty, l.count_qty
                      FROM fnb_stock_count_lines l
                      INNER JOIN fnb_stock_counts c ON l.count_id = c.id
                      WHERE UPPER(c.site_code) = UPPER(?) AND l.item_code = ?
                        AND UPPER(COALESCE(c.count_type, '')) = 'PERIODIC'
                      ORDER BY c.count_date DESC, c.id DESC
                      LIMIT 1
                    `, [existing.site_code, itemCode]);

                    if (latestPeriodic) {
                      const latestClosing = Number(latestPeriodic.count_qty) || 0;
                      await tx.exec(`
                        UPDATE kiemke_tonkho
                        SET closing_t11 = ?
                        WHERE UPPER(site_code) = UPPER(?) AND item_code = ?
                      `, [latestClosing, existing.site_code, itemCode]);
                    } else {
                      await tx.exec(`
                        UPDATE kiemke_tonkho
                        SET usage_t11 = NULL, closing_t11 = NULL
                        WHERE UPPER(site_code) = UPPER(?) AND item_code = ?
                      `, [existing.site_code, itemCode]);
                    }
                  }
                }
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/inventory-audit');
            invalidateMemoryCache('/api/wh');

            await writeAuditLog(env, request, {
              action: 'UPDATE',
              entityType: 'COUNT',
              entityId: id,
              docCode: existing.count_code,
              siteCode: existing.site_code,
              summary: `Sửa phiếu kiểm kê ${existing.count_code} (${lines.length} dòng, chênh lệch ${Math.round(totalDiffVal).toLocaleString('vi-VN')} đ)`,
              oldData: existing,
              newData: { count_date: validDate, count_type: validType, notes, lines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã cập nhật phiếu kiểm kê ${existing.count_code} thành công!`,
              data: { id, count_code: existing.count_code, total_diff_val: totalDiffVal }
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: 'Lỗi cập nhật phiếu kiểm kê: ' + e.message }), { status: 500, headers: corsHeaders });
          }
        }

        // 3.6.2 XÓA / HỦY PHIẾU KIỂM KÊ & ROLLBACK TỒN KIỂM KÊ: DELETE /api/fnb/counts
        if (request.method === 'DELETE') {
          const caller = await getCallerPermissions(env, request);
          if (caller && !caller.isMaster && caller.user.role_code !== 'ADMIN') {
            const p1 = caller.permissions['fnb-counts'];
            const p2 = caller.permissions['portal-kiemke'];
            const canDel = (p1 && p1.canDelete && !p1.isRevoked && p1.canView !== false) ||
                           (p2 && p2.canDelete && !p2.isRevoked && p2.canView !== false);
            if (!canDel) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền XÓA phiếu kiểm kê' }), { status: 403, headers: corsHeaders });
            }
          }

          try {
            let rawCountId = searchParams.get('id');
            if (!rawCountId) {
              try {
                const body = await request.json();
                rawCountId = body?.id;
              } catch (_) {}
            }
            const countId = parseInt(String(rawCountId || ''), 10);
            if (!Number.isFinite(countId) || countId <= 0) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu hoặc sai id phiếu kiểm kê cần xóa' }), { status: 400, headers: corsHeaders });
            }

            const existing = await db.queryOne(env, `SELECT * FROM fnb_stock_counts WHERE id = ?`, [countId]);
            if (!existing) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy phiếu kiểm kê' }), { status: 404, headers: corsHeaders });
            }
            const { rows: oldCountLines } = await db.query(env, `SELECT * FROM fnb_stock_count_lines WHERE count_id = ?`, [countId]).catch(() => ({ rows: [] }));
            const affectedItemCodes = Array.from(new Set((oldCountLines || []).map((l) => String(l.item_code || '').trim()).filter(Boolean)));
            const siteCode = String(existing.site_code || '').trim();

            await db.withTransaction(env, async (tx) => {
              // 1. Xóa chi tiết phiếu, header phiếu và các bút toán chênh lệch KIEM_KE gắn với mã phiếu này
              await tx.exec(`DELETE FROM fnb_stock_count_lines WHERE count_id = ?`, [countId]);
              await tx.exec(`DELETE FROM fnb_stock_counts WHERE id = ?`, [countId]);
              if (existing.count_code) {
                await tx.exec(
                  `DELETE FROM fnb_stock_transactions WHERE trans_code = ? AND trans_type = 'KIEM_KE'`,
                  [existing.count_code]
                );
              }

              // 2. Rollback tồn kiểm kê cho từng mặt hàng trong phiếu đã xóa về trạng thái phiếu liền trước (hoặc chưa kiểm)
              for (const itemCode of affectedItemCodes) {
                // 2a. Rollback fnb_stock_balances (last_count_qty, last_count_date)
                const prevAny = await tx.queryOne(`
                  SELECT l.count_qty, c.count_date
                  FROM fnb_stock_count_lines l
                  INNER JOIN fnb_stock_counts c ON l.count_id = c.id
                  WHERE UPPER(c.site_code) = UPPER(?) AND l.item_code = ?
                  ORDER BY c.count_date DESC, c.id DESC
                  LIMIT 1
                `, [siteCode, itemCode]);

                if (prevAny) {
                  await tx.exec(`
                    UPDATE fnb_stock_balances
                    SET last_count_qty = ?, last_count_date = ?
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [Number(prevAny.count_qty) || 0, prevAny.count_date, itemCode, siteCode]);
                } else {
                  await tx.exec(`
                    UPDATE fnb_stock_balances
                    SET last_count_qty = NULL, last_count_date = NULL
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [itemCode, siteCode]);
                }

                // 2b. Rollback kiemke_tonkho (usage_t11, closing_t11) về phiếu kiểm kê kỳ gần nhất còn lại (hoặc NULL nếu không còn)
                const prevPeriodic = await tx.queryOne(`
                  SELECT l.book_qty, l.count_qty
                  FROM fnb_stock_count_lines l
                  INNER JOIN fnb_stock_counts c ON l.count_id = c.id
                  WHERE UPPER(c.site_code) = UPPER(?) AND l.item_code = ?
                    AND UPPER(COALESCE(c.count_type, '')) = 'PERIODIC'
                  ORDER BY c.count_date DESC, c.id DESC
                  LIMIT 1
                `, [siteCode, itemCode]);

                if (prevPeriodic) {
                  const restoredClosing = Number(prevPeriodic.count_qty) || 0;
                  const restoredUsage = (Number(prevPeriodic.book_qty) || 0) - restoredClosing;
                  await tx.exec(`
                    UPDATE kiemke_tonkho
                    SET usage_t11 = ?, closing_t11 = ?
                    WHERE UPPER(site_code) = UPPER(?) AND item_code = ?
                  `, [restoredUsage, restoredClosing, siteCode, itemCode]);
                } else {
                  await tx.exec(`
                    UPDATE kiemke_tonkho
                    SET usage_t11 = NULL, closing_t11 = NULL
                    WHERE UPPER(site_code) = UPPER(?) AND item_code = ?
                  `, [siteCode, itemCode]);
                }
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/inventory-audit');
            invalidateMemoryCache('/api/wh');

            await writeAuditLog(env, request, {
              action: 'CANCEL',
              entityType: 'COUNT',
              entityId: countId,
              docCode: existing.count_code,
              siteCode: existing.site_code,
              summary: `Xóa/hủy phiếu kiểm kê ${existing.count_code} & rollback tồn kiểm kê (${affectedItemCodes.length} mã)`,
              oldData: { header: existing, lines: oldCountLines || [] }
            });

            return new Response(JSON.stringify({
              success: true,
              rolled_back_items: affectedItemCodes.length,
              message: `Đã xóa phiếu kiểm kê ${existing.count_code} và hoàn tác tồn kiểm kê cho ${affectedItemCodes.length} mặt hàng!`
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: 'Lỗi xóa phiếu kiểm kê: ' + e.message }), { status: 500, headers: corsHeaders });
          }
        }
      }

      // 3.64 HÓA ĐƠN ĐẦU VÀO & SỔ CHI TIẾT MUA HÀNG MISA (GET /api/fnb/input-invoices)
      if ((pathname === '/api/fnb/input-invoices' || pathname === '/fnb/input-invoices') && request.method === 'GET') {
        try {
          const rawSite = searchParams.get('site') || searchParams.get('site_code') || 'ALL';
          const siteCode = isAllSites(rawSite) ? 'ALL' : extractSiteCode(rawSite);
          const fromDate = String(searchParams.get('from') || '').trim().slice(0, 10);
          const toDate = String(searchParams.get('to') || '').trim().slice(0, 10);
          const category = String(searchParams.get('category') || '').trim();
          const supplier = String(searchParams.get('supplier') || '').trim();
          const search = String(searchParams.get('search') || '').trim();

          let q = `
            WITH misa_po AS (
              SELECT
                po_number,
                UPPER(TRIM(COALESCE(article, ''))) AS art_code,
                UPPER(TRIM(COALESCE(supplier_code, ''))) AS sup_code,
                UPPER(TRIM(COALESCE(supplier_name, ''))) AS sup_name,
                MAX(doc_date) AS doc_date,
                SUM(COALESCE(order_qty, 0)) AS po_order_qty,
                CASE WHEN SUM(COALESCE(order_qty, 0)) > 0
                     THEN SUM(COALESCE(order_qty, 0) * COALESCE(net_price, 0)) / SUM(COALESCE(order_qty, 0))
                     ELSE MAX(COALESCE(net_price, 0)) END AS po_unit_price
              FROM wms.sap_po_items
              WHERE po_number LIKE 'ĐMH%'
                AND doc_date IS NOT NULL
              GROUP BY po_number, UPPER(TRIM(COALESCE(article, ''))), UPPER(TRIM(COALESCE(supplier_code, ''))), UPPER(TRIM(COALESCE(supplier_name, '')))
            )
            SELECT
              v.purchase_ledger_id,
              v.refid,
              v.refno,
              v.reftype,
              v.posted_date::text AS posted_date,
              v.refdate::text AS refdate,
              v.inv_date::text AS inv_date,
              v.inv_no,
              v.inv_series,
              v.inv_template_no,
              v.stock_code,
              v.stock_name,
              v.account_object_code,
              v.account_object_name,
              v.identification_number,
              v.inventory_item_code,
              v.inventory_item_name,
              CASE
                WHEN NULLIF(TRIM(COALESCE(v.inventory_item_category_code, '')), '') IS NOT NULL THEN TRIM(v.inventory_item_category_code)
                WHEN v.debit_account LIKE '152%' THEN 'NVL'
                WHEN v.debit_account LIKE '153%' THEN 'CCDC'
                WHEN v.debit_account LIKE '156%' THEN 'HH'
                WHEN v.debit_account LIKE '211%' THEN 'TS'
                WHEN v.debit_account LIKE '6%' THEN 'DV'
                ELSE ''
              END AS inventory_item_category_code,
              CASE
                WHEN NULLIF(TRIM(COALESCE(v.inventory_item_category_code, '')), '') IS NOT NULL THEN COALESCE(NULLIF(TRIM(v.inventory_item_category_name), ''), TRIM(v.inventory_item_category_code))
                WHEN v.debit_account LIKE '152%' THEN 'Nguyên vật liệu (TK 152)'
                WHEN v.debit_account LIKE '153%' THEN 'Công cụ dụng cụ (TK 153)'
                WHEN v.debit_account LIKE '156%' THEN 'Hàng hóa (TK 156)'
                WHEN v.debit_account LIKE '211%' THEN 'Tài sản cố định (TK 211)'
                WHEN v.debit_account LIKE '6%' THEN 'Dịch vụ / Chi phí'
                ELSE ''
              END AS inventory_item_category_name,
              v.description,
              v.journal_memo,
              v.unit_name,
              v.main_unit_name,
              v.purchase_quantity,
              v.main_quantity,
              v.unit_price,
              v.main_unit_price,
              v.purchase_amount,
              v.discount_amount,
              v.vat_amount,
              v.inward_amount,
              v.return_quantity,
              v.return_amount,
              v.debit_account,
              v.credit_account,
              v.vat_account,
              v.updated_at::text AS updated_at,
              po.po_number,
              po.doc_date::text AS po_doc_date,
              po.po_order_qty,
              po.po_unit_price,
              CASE WHEN po.po_number IS NOT NULL THEN 1 ELSE 0 END AS po_matched
            FROM wms.misa_pu_voucher_details v
            LEFT JOIN LATERAL (
              SELECT p.po_number, p.doc_date, p.po_order_qty, p.po_unit_price
              FROM misa_po p
              WHERE p.art_code <> ''
                AND p.art_code = UPPER(TRIM(COALESCE(v.inventory_item_code, '')))
                AND (
                  (p.sup_code <> '' AND p.sup_code = UPPER(TRIM(COALESCE(v.account_object_code, ''))))
                  OR (p.sup_name <> '' AND p.sup_name = UPPER(TRIM(COALESCE(v.account_object_name, ''))))
                )
                AND COALESCE(v.posted_date, v.refdate, v.inv_date) IS NOT NULL
                AND (COALESCE(v.posted_date, v.refdate, v.inv_date) - p.doc_date) BETWEEN -7 AND 45
              ORDER BY
                CASE WHEN ABS(p.po_order_qty - COALESCE(v.purchase_quantity, 0)) <= 0.001
                      AND ABS(p.po_unit_price - COALESCE(v.unit_price, 0)) <= 10 THEN 0
                     WHEN ABS(p.po_order_qty - COALESCE(v.purchase_quantity, 0)) <= 0.001 THEN 1
                     WHEN ABS(p.po_unit_price - COALESCE(v.unit_price, 0)) <= 10 THEN 2
                     ELSE 3 END,
                ABS(COALESCE(v.posted_date, v.refdate, v.inv_date) - p.doc_date) ASC
              LIMIT 1
            ) po ON TRUE
            WHERE 1=1
          `;
          const params = [];
          if (siteCode !== 'ALL') {
            q += ` AND UPPER(COALESCE(v.stock_code, '')) = UPPER(?)`;
            params.push(siteCode);
          }
          if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
            q += ` AND COALESCE(v.inv_date, v.refdate, v.posted_date) >= ?::date`;
            params.push(fromDate);
          }
          if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
            q += ` AND COALESCE(v.inv_date, v.refdate, v.posted_date) <= ?::date`;
            params.push(toDate);
          }
          if (category === 'UNCAT') {
            q += ` AND COALESCE(TRIM(v.inventory_item_category_code), '') = ''`;
          } else if (category) {
            q += ` AND UPPER(COALESCE(v.inventory_item_category_code, '')) = UPPER(?)`;
            params.push(category);
          }
          if (supplier) {
            q += ` AND UPPER(COALESCE(v.account_object_code, '')) = UPPER(?)`;
            params.push(supplier);
          }
          if (search) {
            q += ` AND (
              v.inv_no ILIKE ? OR v.refno ILIKE ? OR v.account_object_name ILIKE ? OR v.account_object_code ILIKE ?
              OR v.inventory_item_code ILIKE ? OR v.inventory_item_name ILIKE ? OR v.description ILIKE ? OR v.stock_code ILIKE ?
            )`;
            const like = `%${search}%`;
            params.push(like, like, like, like, like, like, like, like);
          }
          q += ` ORDER BY COALESCE(v.inv_date, v.refdate, v.posted_date) DESC, v.refno DESC, v.purchase_ledger_id DESC LIMIT 5000`;

          const { rows } = await db.query(env, q, params);
          const list = (rows || []).map(r => {
            const matched = r.po_matched === 1 || r.po_matched === true;
            const poQty = matched ? Number(r.po_order_qty || 0) : null;
            const poPrice = matched ? Number(r.po_unit_price || 0) : null;
            const qtyDiff = matched ? Math.round((Number(r.purchase_quantity || 0) - poQty) * 1000) / 1000 : null;
            const priceDiff = matched ? Math.round((Number(r.unit_price || 0) - poPrice) * 100) / 100 : null;
            return {
              ...r,
              po_matched: matched,
              po_number: matched ? (r.po_number || '') : '',
              po_doc_date: matched ? (r.po_doc_date || '') : '',
              po_order_qty: poQty,
              po_unit_price: poPrice,
              qty_diff: qtyDiff,
              price_diff: priceDiff
            };
          });

          const invSet = new Set();
          const voucherSet = new Set();
          const supSet = new Set();
          const itemSet = new Set();
          const catMap = new Map();
          const supMap = new Map();
          let totalQty = 0;
          let totalPurchase = 0;
          let totalVat = 0;
          let totalDiscount = 0;
          let latestUpdatedAt = '';

          for (const r of list) {
            if (r.inv_no) invSet.add(`${r.inv_no}|${r.account_object_code || ''}`);
            if (r.refno) voucherSet.add(r.refno);
            if (r.account_object_code) {
              supSet.add(r.account_object_code);
              if (!supMap.has(r.account_object_code)) supMap.set(r.account_object_code, r.account_object_name || r.account_object_code);
            }
            if (r.inventory_item_code) itemSet.add(r.inventory_item_code);
            const cc = (r.inventory_item_category_code || '').trim();
            if (cc && !catMap.has(cc)) catMap.set(cc, r.inventory_item_category_name || cc);
            totalQty += Number(r.purchase_quantity || 0);
            totalPurchase += Number(r.purchase_amount || 0);
            totalVat += Number(r.vat_amount || 0);
            totalDiscount += Number(r.discount_amount || 0);
            if (r.updated_at && r.updated_at > latestUpdatedAt) latestUpdatedAt = r.updated_at;
          }

          return new Response(JSON.stringify({
            success: true,
            data: list,
            summary: {
              total_lines: list.length,
              distinct_invoices: invSet.size,
              distinct_vouchers: voucherSet.size,
              distinct_suppliers: supSet.size,
              distinct_items: itemSet.size,
              total_qty: Math.round(totalQty * 1000) / 1000,
              total_purchase_amount: Math.round(totalPurchase),
              total_vat_amount: Math.round(totalVat),
              total_discount_amount: Math.round(totalDiscount),
              total_grand_amount: Math.round(totalPurchase + totalVat - totalDiscount),
              latest_updated_at: latestUpdatedAt
            },
            facets: {
              categories: Array.from(catMap.entries()).map(([code, name]) => ({ code, name })).sort((a, b) => a.code.localeCompare(b.code)),
              suppliers: Array.from(supMap.entries()).map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
            }
          }), { headers: corsHeaders });
        } catch (err) {
          console.error('GET /api/fnb/input-invoices error:', err);
          return new Response(JSON.stringify({ success: false, error: err.message || 'Lỗi tải hóa đơn đầu vào' }), { headers: corsHeaders, status: 500 });
        }
      }

      // 3.64b HÓA ĐƠN ĐIỆN TỬ ĐẦU VÀO TỪ TỔNG CỤC THUẾ / MISA MEINVOICE (ĐỐI CHIẾU CHƯA HẠCH TOÁN)
      if ((pathname === '/api/fnb/input-invoices/einvoices' || pathname === '/fnb/input-invoices/einvoices') && request.method === 'GET') {
        try {
          const fromDate = (searchParams.get('from') || '').trim();
          const toDate = (searchParams.get('to') || '').trim();

          const conds = [];
          const binds = [];
          if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
            conds.push(`ih.invoice_date >= ?::date`);
            binds.push(fromDate);
          }
          if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
            conds.push(`ih.invoice_date <= ?::date`);
            binds.push(toDate);
          }
          const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

          const sql = `
            WITH dtl_cnt AS (
              SELECT invoice_id, COUNT(*) AS item_count
              FROM wms.misa_invoice_details
              GROUP BY invoice_id
            ),
            pu_with_inv AS (
              SELECT
                LTRIM(RTRIM(COALESCE(inv_no, ''))) AS raw_inv,
                CASE WHEN LTRIM(RTRIM(COALESCE(inv_no, ''))) ~ '^[0-9]+$'
                     THEN LTRIM(LTRIM(RTRIM(inv_no)), '0')
                     ELSE UPPER(LTRIM(RTRIM(COALESCE(inv_no, '')))) END AS norm_inv,
                STRING_AGG(DISTINCT refno, ', ') AS refnos,
                MAX(refid) AS sample_refid,
                STRING_AGG(DISTINCT NULLIF(UPPER(TRIM(COALESCE(stock_code, ''))), ''), ', ') AS stock_codes
              FROM wms.misa_pu_voucher_details
              WHERE LTRIM(RTRIM(COALESCE(inv_no, ''))) <> ''
              GROUP BY 1, 2
            ),
            pu_no_inv AS (
              SELECT
                refno,
                STRING_AGG(DISTINCT NULLIF(UPPER(TRIM(COALESCE(stock_code, ''))), ''), ', ') AS stock_codes,
                SUM(COALESCE(purchase_amount, 0) + COALESCE(vat_amount, 0) - COALESCE(discount_amount, 0)) AS grand_amt
              FROM wms.misa_pu_voucher_details
              WHERE LTRIM(RTRIM(COALESCE(inv_no, ''))) = ''
              GROUP BY refno
            ),
            ih_base AS (
              SELECT
                ih.invoice_id,
                ih.inv_bot_id,
                COALESCE(ih.misa_url, '') AS misa_url,
                COALESCE(ih.pdf_path, '') AS pdf_path,
                TO_CHAR(ih.invoice_date, 'YYYY-MM-DD') AS invoice_date,
                ih.template_no_series,
                ih.series,
                ih.invoice_no,
                CASE WHEN LTRIM(RTRIM(COALESCE(ih.invoice_no, ''))) ~ '^[0-9]+$'
                     THEN LTRIM(LTRIM(RTRIM(ih.invoice_no)), '0')
                     ELSE UPPER(LTRIM(RTRIM(COALESCE(ih.invoice_no, '')))) END AS norm_inv,
                ih.seller_tax_code,
                ih.seller_name,
                ih.currency_id,
                COALESCE(ih.total_amount_without_vat, 0) AS total_amount_without_vat,
                COALESCE(ih.total_vat_amount, 0) AS total_vat_amount,
                COALESCE(ih.total_discount_amount, 0) AS total_discount_amount,
                COALESCE(ih.total_amount, 0) AS total_amount,
                ih.status,
                ih.status_invoice,
                ih.status_posted_invoice,
                COALESCE(dc.item_count, 0) AS item_count
              FROM wms.misa_invoice_headers ih
              LEFT JOIN dtl_cnt dc ON dc.invoice_id = ih.invoice_id
              ${whereSql}
            )
            SELECT
              b.invoice_id,
              b.inv_bot_id,
              b.misa_url,
              b.pdf_path,
              b.invoice_date,
              b.template_no_series,
              b.series,
              b.invoice_no,
              b.seller_tax_code,
              b.seller_name,
              b.currency_id,
              b.total_amount_without_vat,
              b.total_vat_amount,
              b.total_discount_amount,
              b.total_amount,
              b.status,
              b.status_invoice,
              b.status_posted_invoice,
              b.item_count,
              CASE WHEN pi.norm_inv IS NOT NULL THEN 1 ELSE 0 END AS is_posted,
              COALESCE(pi.refnos, '') AS matched_refnos,
              COALESCE(pi.sample_refid, '') AS matched_refid,
              COALESCE(pi.stock_codes, '') AS matched_stocks,
              CASE WHEN pi.norm_inv IS NULL THEN COALESCE((
                SELECT pni.refno FROM pu_no_inv pni
                WHERE ABS(pni.grand_amt - b.total_amount) <= 100 AND b.total_amount > 0
                ORDER BY ABS(pni.grand_amt - b.total_amount) ASC
                LIMIT 1
              ), '') ELSE '' END AS hint_refno,
              CASE WHEN pi.norm_inv IS NULL THEN COALESCE((
                SELECT pni.stock_codes FROM pu_no_inv pni
                WHERE ABS(pni.grand_amt - b.total_amount) <= 100 AND b.total_amount > 0
                ORDER BY ABS(pni.grand_amt - b.total_amount) ASC
                LIMIT 1
              ), '') ELSE '' END AS hint_stocks
            FROM ih_base b
            LEFT JOIN (
              SELECT norm_inv,
                     STRING_AGG(DISTINCT refnos, ', ') AS refnos,
                     MAX(sample_refid) AS sample_refid,
                     STRING_AGG(DISTINCT NULLIF(stock_codes, ''), ', ') AS stock_codes
              FROM pu_with_inv
              WHERE norm_inv <> ''
              GROUP BY norm_inv
            ) pi ON b.norm_inv <> '' AND pi.norm_inv = b.norm_inv
            ORDER BY b.invoice_date DESC NULLS LAST, b.invoice_no DESC
            LIMIT 2000
          `;

          const { rows: listRows } = await db.query(env, sql, binds);
          const list = (listRows || []).map(r => ({
            ...r,
            misa_url: (r.misa_url && String(r.misa_url).trim())
              ? String(r.misa_url).trim()
              : (r.invoice_id ? `https://app.meinvoice.vn/inbot/invoice/${encodeURIComponent(r.invoice_id)}?callfrom=3&taxcode=0319494667` : '')
          }));
          let postedCount = 0;
          let unpostedCount = 0;
          let hintCount = 0;
          let unpostedAmt = 0;
          let totalAmt = 0;
          for (const r of list) {
            const amt = Number(r.total_amount || 0);
            totalAmt += amt;
            if (Number(r.is_posted) === 1) {
              postedCount++;
            } else {
              unpostedCount++;
              unpostedAmt += amt;
              if (r.hint_refno) hintCount++;
            }
          }

          return new Response(JSON.stringify({
            success: true,
            data: list,
            summary: {
              total_einvoices: list.length,
              posted_count: postedCount,
              unposted_count: unpostedCount,
              hint_count: hintCount,
              unposted_amount: Math.round(unpostedAmt),
              total_amount: Math.round(totalAmt),
            }
          }), { headers: corsHeaders });
        } catch (err) {
          console.error('GET /api/fnb/input-invoices/einvoices error:', err);
          return new Response(JSON.stringify({ success: false, error: err.message || 'Lỗi tải danh sách HĐĐT' }), { headers: corsHeaders, status: 500 });
        }
      }

      // 3.64c CHI TIẾT DÒNG HÀNG CỦA HÓA ĐƠN ĐIỆN TỬ (MISA MEINVOICE - 1 HĐ HOẶC TOÀN KỲ ĐỂ XUẤT EXCEL)
      if ((pathname === '/api/fnb/input-invoices/einvoice-items' || pathname === '/fnb/input-invoices/einvoice-items') && request.method === 'GET') {
        try {
          const invoiceId = (searchParams.get('invoice_id') || '').trim();
          const fromDate = (searchParams.get('from') || '').trim();
          const toDate = (searchParams.get('to') || '').trim();

          if (invoiceId) {
            const { rows: itemRows } = await db.query(env, `
              SELECT
                id, invoice_id, line_number, item_code, item_name, unit_name,
                quantity, unit_price, amount_without_vat, vat_rate, vat_amount,
                discount_rate, discount_amount, amount_after_discount, amount,
                nature_text, is_promotion, invoice_no, TO_CHAR(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                template_no_series, seller_tax_code, seller_name
              FROM wms.misa_invoice_details
              WHERE invoice_id = ?
              ORDER BY line_number ASC NULLS LAST, id ASC
            `, [invoiceId]);
            return new Response(JSON.stringify({ success: true, data: itemRows || [] }), { headers: corsHeaders });
          }

          const conds = [];
          const binds = [];
          if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
            conds.push(`invoice_date >= ?::date`);
            binds.push(fromDate);
          }
          if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
            conds.push(`invoice_date <= ?::date`);
            binds.push(toDate);
          }
          const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
          const { rows: itemRows } = await db.query(env, `
            SELECT
              id, invoice_id, line_number, item_code, item_name, unit_name,
              quantity, unit_price, amount_without_vat, vat_rate, vat_amount,
              discount_rate, discount_amount, amount_after_discount, amount,
              nature_text, is_promotion, invoice_no, TO_CHAR(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              template_no_series, seller_tax_code, seller_name
            FROM wms.misa_invoice_details
            ${whereSql}
            ORDER BY invoice_date DESC NULLS LAST, invoice_no DESC, line_number ASC NULLS LAST, id ASC
            LIMIT 5000
          `, binds);
          return new Response(JSON.stringify({ success: true, data: itemRows || [] }), { headers: corsHeaders });
        } catch (err) {
          console.error('GET /api/fnb/input-invoices/einvoice-items error:', err);
          return new Response(JSON.stringify({ success: false, error: err.message || 'Lỗi tải chi tiết HĐĐT' }), { headers: corsHeaders, status: 500 });
        }
      }

      // 3.64d GẮN / CẬP NHẬT ĐƯỜNG LINK HÓA ĐƠN TRÊN MISA (PATCH/POST /api/fnb/input-invoices/einvoice-link)
      if ((pathname === '/api/fnb/input-invoices/einvoice-link' || pathname === '/fnb/input-invoices/einvoice-link') && (request.method === 'PATCH' || request.method === 'POST')) {
        try {
          const body = await request.json();
          const invoiceId = String(body?.invoice_id || '').trim();
          const misaUrl = String(body?.misa_url || '').trim();
          if (!invoiceId) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu invoice_id' }), { headers: corsHeaders, status: 400 });
          }
          if (misaUrl && !/^https?:\/\/\S+$/i.test(misaUrl)) {
            return new Response(JSON.stringify({ success: false, error: 'Đường link phải bắt đầu bằng http:// hoặc https://' }), { headers: corsHeaders, status: 400 });
          }
          await db.query(env, `
            UPDATE wms.misa_invoice_headers
            SET misa_url = ?, updated_at = NOW()
            WHERE invoice_id = ?
          `, [misaUrl || null, invoiceId]);
          return new Response(JSON.stringify({ success: true, invoice_id: invoiceId, misa_url: misaUrl }), { headers: corsHeaders });
        } catch (err) {
          console.error('PATCH /api/fnb/input-invoices/einvoice-link error:', err);
          return new Response(JSON.stringify({ success: false, error: err.message || 'Lỗi lưu đường link MISA' }), { headers: corsHeaders, status: 500 });
        }
      }

      // 3.64e XEM FILE PDF BẢN THỂ HIỆN HÓA ĐƠN ĐIỆN TỬ (STREAM TỪ SUPABASE PRIVATE STORAGE)
      if ((pathname === '/api/fnb/input-invoices/einvoice-pdf' || pathname === '/fnb/input-invoices/einvoice-pdf') && request.method === 'GET') {
        try {
          const invoiceId = (searchParams.get('invoice_id') || '').trim();
          if (!invoiceId) {
            return new Response('Thiếu invoice_id', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
          }
          const supaUrl = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
          const supaKey = String(env.SUPABASE_SERVICE_KEY || '').trim();
          if (!supaUrl || !supaKey) {
            return new Response('Chưa cấu hình SUPABASE_URL / SUPABASE_SERVICE_KEY trên Worker', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
          }
          const { rows } = await db.query(env, `
            SELECT invoice_no, pdf_path
            FROM wms.misa_invoice_headers
            WHERE invoice_id = ?
            LIMIT 1
          `, [invoiceId]);
          const rec = rows && rows[0];
          const pdfPath = String(rec?.pdf_path || '').trim();
          if (!pdfPath) {
            return new Response('Hóa đơn này chưa có file PDF bản thể hiện trên hệ thống.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
          }
          const storageUrl = `${supaUrl}/storage/v1/object/misa-einvoices/${encodeURIComponent(pdfPath)}`;
          const pdfResp = await fetch(storageUrl, {
            headers: {
              Authorization: `Bearer ${supaKey}`,
              apikey: supaKey,
            },
          });
          if (!pdfResp.ok) {
            return new Response(`Không tải được file PDF (HTTP ${pdfResp.status})`, { status: pdfResp.status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
          }
          const safeNo = String(rec?.invoice_no || invoiceId).replace(/[^0-9A-Za-z_-]/g, '');
          return new Response(pdfResp.body, {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': `inline; filename="HoaDon_${safeNo}.pdf"`,
              'Cache-Control': 'private, max-age=3600',
            },
          });
        } catch (err) {
          console.error('GET /api/fnb/input-invoices/einvoice-pdf error:', err);
          return new Response('Lỗi mở file PDF hóa đơn', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        }
      }

      // 3.65 DANH SÁCH ĐƠN ĐẶT HÀNG PO/PR TỪ SAP (CHO NHẬP HÀNG ĐIỂM BÁN)
      if (pathname === '/api/fnb/po-list' || pathname === '/fnb/po-list') {
        const siteCode = searchParams.get('site_code');
        const search = searchParams.get('search') || '';
        const status = searchParams.get('status') || '';
        const { startDate, endDate } = resolveDateRange(searchParams, 2);
        
        let q = `
          SELECT * FROM (
            SELECT 
              po_number,
              site,
              MAX(doc_date) as doc_date,
              supplier_code,
              COALESCE(NULLIF(supplier_name, ''), 'Bếp Trung Tâm Siba') as supplier_name,
              COUNT(*) as item_count,
              SUM(order_qty) as total_qty,
              SUM(COALESCE(received_qty, 0)) as total_received_qty,
              SUM(order_qty * net_price) as total_amount,
              CASE
                WHEN SUM(CASE WHEN COALESCE(received_qty, 0) < order_qty THEN 1 ELSE 0 END) = 0 THEN 'COMPLETED'
                WHEN SUM(CASE WHEN COALESCE(received_qty, 0) > 0 THEN 1 ELSE 0 END) > 0 THEN 'PARTIAL'
                ELSE 'OPEN'
              END as status
            FROM wms.sap_po_items
            WHERE SUBSTR(CAST(doc_date AS TEXT), 1, 10) >= ? AND SUBSTR(CAST(doc_date AS TEXT), 1, 10) <= ?
        `;
        const params = [startDate, endDate];
        if (!isAllSites(siteCode)) {
          q += ` AND UPPER(site) = UPPER(?)`;
          params.push(extractSiteCode(siteCode));
        }
        if (search) {
          q += ` AND (po_number LIKE ? OR supplier_name LIKE ? OR supplier_code LIKE ?)`;
          const s = `%${search}%`;
          params.push(s, s, s);
        }
        q += ` GROUP BY po_number, site, supplier_code, supplier_name
          ) po_agg`;
        if (status === 'OPEN') {
          q += ` WHERE status IN ('OPEN', 'PARTIAL')`;
        } else if (status) {
          q += ` WHERE status = ?`;
          params.push(status);
        }
        q += ` ORDER BY doc_date DESC, po_number DESC
               LIMIT 100`;
        const { rows } = await db.query(env, q, params);
        const formattedRows = (rows || []).map(r => {
          let dStr = r.doc_date;
          if (dStr) {
            if (typeof dStr === 'string') {
              const m = dStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
              if (m) dStr = `${m[1]}-${m[2]}-${m[3]}`;
              else dStr = dStr.slice(0, 10);
            } else if (dStr instanceof Date && !isNaN(dStr.getTime())) {
              const y = dStr.getFullYear();
              const mo = String(dStr.getMonth() + 1).padStart(2, '0');
              const da = String(dStr.getDate()).padStart(2, '0');
              dStr = `${y}-${mo}-${da}`;
            }
          }
          return {
            ...r,
            doc_date: dStr || ''
          };
        });
        return new Response(JSON.stringify({ success: true, data: formattedRows }), { headers: corsHeaders });
      }

      if (pathname === '/api/fnb/po-details' || pathname === '/fnb/po-details') {
        const poNumber = searchParams.get('po_number');
        if (!poNumber) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu số đơn đặt hàng po_number' }), { headers: corsHeaders, status: 400 });
        }
        const q = `
          SELECT 
            site,
            po_number,
            po_item,
            doc_date,
            supplier_code,
            COALESCE(NULLIF(supplier_name, ''), 'Bếp Trung Tâm Siba') as supplier_name,
            article as item_code,
            article_desc as item_name,
            merch_category,
            order_qty,
            order_unit as unit,
            net_price as unit_price,
            received_qty,
            status
          FROM wms.sap_po_items
          WHERE po_number = ?
          ORDER BY CAST(po_item AS INTEGER) ASC, po_item ASC
        `;
        const { rows } = await db.query(env, q, [poNumber]);
        return new Response(JSON.stringify({ success: true, data: rows || [] }), { headers: corsHeaders });
      }

      // 3.7 NHẬP HÀNG: GET & POST /api/fnb/receipts
      if ((pathname.startsWith('/api/fnb/receipts') || pathname.startsWith('/fnb/receipts'))) {
        // 3.7.0 KIỂM TRA TÁC ĐỘNG TRƯỚC KHI HỦY NHẬP KHO: GET /api/fnb/receipts/cancel-preview
        if (pathname.endsWith('/cancel-preview') && request.method === 'GET') {
          try {
            const receiptId = searchParams.get('id');
            const poNumber = searchParams.get('po_number');
            if (!receiptId && !poNumber) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu id phiếu nhập hoặc po_number' }), { headers: corsHeaders, status: 400 });
            }

            const previewData = await db.withClient(env, async (conn) => {
              let receipt = null;
              if (receiptId) {
                receipt = await conn.queryOne(`SELECT * FROM fnb_stock_receipts WHERE id = ?`, [receiptId]);
              } else if (poNumber) {
                receipt = await conn.queryOne(`SELECT * FROM fnb_stock_receipts WHERE invoice_no = ? ORDER BY id DESC LIMIT 1`, [poNumber]);
              }

              if (!receipt) {
                return {
                  receipt: null,
                  po_number: poNumber || null,
                  items: [],
                  summary: {
                    hasConflicts: false,
                    hasInsufficientStock: false,
                    totalIssuedAfter: 0,
                    totalWastedAfter: 0,
                    countRecordsCount: 0
                  }
                };
              }

              const siteCode = receipt.site_code;
              const rawDate = receipt.receipt_date;
              const receiptDate = rawDate instanceof Date
                ? rawDate.toISOString().slice(0, 10)
                : (String(rawDate || '').slice(0, 10) || '1970-01-01');

              const { rows: lines } = await conn.query(`
                SELECT l.*,
                       COALESCE(d.material_desc, p.article_desc, i.name, l.item_code) as item_name,
                       COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit
                FROM fnb_stock_receipt_lines l
                LEFT JOIN (
                  SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit
                  FROM dim_article_stock
                  GROUP BY material
                ) d ON l.item_code = d.material
                LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, order_unit FROM sap_po_items) p ON l.item_code = p.article
                LEFT JOIN fnb_stock_items i ON l.item_code = i.code
                WHERE l.receipt_id = ?
              `, [receipt.id]);

              // Batch query toàn bộ mã hàng theo chunk <= 80 (tối ưu N+1, tương thích cả D1 & PostgreSQL)
              const uniqueCodes = [...new Set((lines || []).map(l => l.item_code).filter(Boolean))];
              const balMap = new Map();
              const issueMap = new Map();
              const wasteMap = new Map();
              const countMap = new Map();

              const chunkSize = 80;
              for (let start = 0; start < uniqueCodes.length; start += chunkSize) {
                const chunk = uniqueCodes.slice(start, start + chunkSize);
                const ph = chunk.map(() => '?').join(',');

                const { rows: balRows } = await conn.query(`
                  SELECT item_code, COALESCE(book_qty, 0) as book_qty, COALESCE(receipt_qty, 0) as receipt_qty, COALESCE(waste_qty, 0) as waste_qty, last_count_qty, last_count_date
                  FROM fnb_stock_balances
                  WHERE UPPER(site_code) = UPPER(?) AND item_code IN (${ph})
                `, [siteCode, ...chunk]).catch(() => ({ rows: [] }));
                for (const r of (balRows || [])) {
                  if (!balMap.has(r.item_code)) balMap.set(r.item_code, r);
                }

                const { rows: issueRows } = await conn.query(`
                  SELECT l.item_code, COALESCE(SUM(l.qty), 0) as total_qty, COUNT(DISTINCT i.id) as slip_count
                  FROM fnb_kitchen_issue_lines l
                  INNER JOIN fnb_kitchen_issues i ON l.issue_id = i.id
                  WHERE UPPER(i.site_code) = UPPER(?) AND SUBSTR(CAST(i.issue_date AS TEXT), 1, 10) >= ? AND l.item_code IN (${ph})
                  GROUP BY l.item_code
                `, [siteCode, receiptDate, ...chunk]).catch(() => ({ rows: [] }));
                for (const r of (issueRows || [])) {
                  issueMap.set(r.item_code, r);
                }

                const { rows: wasteRows } = await conn.query(`
                  SELECT l.item_code, COALESCE(SUM(l.qty), 0) as total_qty, COUNT(DISTINCT w.id) as slip_count
                  FROM fnb_stock_waste_lines l
                  INNER JOIN fnb_stock_wastes w ON l.waste_id = w.id
                  WHERE UPPER(w.site_code) = UPPER(?) AND SUBSTR(CAST(w.waste_date AS TEXT), 1, 10) >= ? AND l.item_code IN (${ph})
                  GROUP BY l.item_code
                `, [siteCode, receiptDate, ...chunk]).catch(() => ({ rows: [] }));
                for (const r of (wasteRows || [])) {
                  wasteMap.set(r.item_code, r);
                }

                const { rows: countRows } = await conn.query(`
                  SELECT l.item_code, c.count_code, c.count_date, l.book_qty, l.count_qty, l.diff_qty
                  FROM fnb_stock_count_lines l
                  INNER JOIN fnb_stock_counts c ON l.count_id = c.id
                  WHERE UPPER(c.site_code) = UPPER(?) AND SUBSTR(CAST(c.count_date AS TEXT), 1, 10) >= ? AND l.item_code IN (${ph})
                  ORDER BY c.count_date DESC, c.id DESC
                `, [siteCode, receiptDate, ...chunk]).catch(() => ({ rows: [] }));
                for (const r of (countRows || [])) {
                  const arr = countMap.get(r.item_code) || [];
                  if (arr.length < 5) {
                    const { item_code: _ic, ...restCount } = r;
                    arr.push(restCount);
                    countMap.set(r.item_code, arr);
                  }
                }
              }

              const itemsAnalysis = [];
              let hasConflicts = false;
              let hasInsufficientStock = false;
              let totalIssuedAfter = 0;
              let totalWastedAfter = 0;
              let countRecordsCount = 0;

              for (const line of (lines || [])) {
                const receiptQty = Number(line.qty) || 0;
                const bal = balMap.get(line.item_code) || null;
                const currentBookQty = Number(bal?.book_qty) || 0;
                const projectedBookQty = currentBookQty - receiptQty;
                const isInsufficient = currentBookQty < receiptQty;

                const issueStats = issueMap.get(line.item_code) || { total_qty: 0, slip_count: 0 };
                const wasteStats = wasteMap.get(line.item_code) || { total_qty: 0, slip_count: 0 };
                const counts = countMap.get(line.item_code) || [];

                const issuedQty = Number(issueStats?.total_qty) || 0;
                const wastedQty = Number(wasteStats?.total_qty) || 0;

                if (isInsufficient) hasInsufficientStock = true;
                if (isInsufficient || issuedQty > 0 || wastedQty > 0 || counts.length > 0) {
                  hasConflicts = true;
                }
                totalIssuedAfter += issuedQty;
                totalWastedAfter += wastedQty;
                countRecordsCount += counts.length;

                itemsAnalysis.push({
                  item_code: line.item_code,
                  item_name: line.item_name || line.item_code,
                  unit: line.unit || 'Phần',
                  receipt_qty: receiptQty,
                  current_book_qty: currentBookQty,
                  projected_book_qty: projectedBookQty,
                  is_insufficient: isInsufficient,
                  issued_after_qty: issuedQty,
                  issued_slips: Number(issueStats?.slip_count) || 0,
                  wasted_after_qty: wastedQty,
                  wasted_slips: Number(wasteStats?.slip_count) || 0,
                  counts_after: counts
                });
              }

              return {
                receipt,
                items: itemsAnalysis,
                summary: {
                  hasConflicts,
                  hasInsufficientStock,
                  totalIssuedAfter,
                  totalWastedAfter,
                  countRecordsCount
                }
              };
            });

            return new Response(JSON.stringify({
              success: true,
              data: previewData
            }), { headers: corsHeaders });
          } catch (prevErr) {
            return new Response(JSON.stringify({ success: false, error: prevErr.message }), { headers: corsHeaders, status: 500 });
          }
        }

        if (request.method === 'GET') {
          const siteCode = searchParams.get('site_code');
          const { startDate, endDate } = resolveDateRange(searchParams, 2);
          let q = `SELECT * FROM fnb_stock_receipts WHERE SUBSTR(CAST(receipt_date AS TEXT), 1, 10) >= ? AND SUBSTR(CAST(receipt_date AS TEXT), 1, 10) <= ?`;
          let b = [startDate, endDate];
          if (!isAllSites(siteCode)) {
            q += ` AND UPPER(site_code) = UPPER(?)`;
            b.push(extractSiteCode(siteCode));
          }
          q += ` ORDER BY receipt_date DESC, id DESC LIMIT 100`;
          const { rows: receipts } = await db.query(env, q, b);

          const receiptId = searchParams.get('id');
          let lines = [];
          if (receiptId) {
            const { rows: l } = await db.query(env, `
              SELECT l.*, 
                     COALESCE(d.material_desc, p.article_desc, i.name, l.item_code) as item_name, 
                     COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit, 
                     COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group
              FROM fnb_stock_receipt_lines l
              LEFT JOIN fnb_stock_items i ON l.item_code = i.code
              LEFT JOIN (
                SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit 
                FROM dim_article_stock 
                GROUP BY material
              ) d ON l.item_code = d.material
              LEFT JOIN (
                SELECT article, MAX(article_desc) as article_desc, MAX(merch_category) as merch_category, MAX(order_unit) as order_unit 
                FROM sap_po_items 
                GROUP BY article
              ) p ON l.item_code = p.article
              WHERE l.receipt_id = ?
            `, [receiptId]);
            lines = l || [];
          }

          return new Response(JSON.stringify({
            success: true,
            data: { receipts: receipts || [], lines }
          }), { headers: corsHeaders });
        }

        if (request.method === 'POST' && !pathname.endsWith('/cancel')) {
          try {
            const body = await request.json();
            const { site_code, receipt_date, supplier = '', invoice_no = '', notes = '', attachment_url = '', created_by = 'Thủ kho / Bếp trưởng', lines = [] } = body;
            if (isAllSites(site_code) || !supplier || !lines.length) {
              return new Response(JSON.stringify({ success: false, error: isAllSites(site_code) ? 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi nhập kho!' : 'Thiếu thông tin nhà cung cấp hoặc danh sách hàng nhập' }), { headers: corsHeaders, status: 400 });
            }

            const randSuffix = Math.floor(1000 + Math.random() * 9000);
            const receiptCode = `PN-${(receipt_date || '').replace(/-/g, '')}-${randSuffix}`;
            const validReceiptDate = receipt_date || new Date().toISOString().split('T')[0];

            let totalAmount = 0;
            for (const item of lines) {
              const qty = Number(item.qty) || 0;
              const price = Number(item.unit_price) || 0;
              totalAmount += (qty * price);
            }

            // Insert Header
            const insertH = await db.queryOne(env, `
              INSERT INTO fnb_stock_receipts (receipt_code, site_code, receipt_date, supplier, invoice_no, total_amount, notes, attachment_url, created_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
            `, [receiptCode, site_code, validReceiptDate, supplier, invoice_no, totalAmount, notes, attachment_url, created_by]);

            const receiptId = insertH.id;
            const isPg = db.isPg(env);
            const safeTxStep = async (tx, fn) => {
              if (!isPg) {
                try { return await fn(); } catch (_) { return null; }
              }
              const sp = 'sp_' + Math.random().toString(36).slice(2, 10);
              await tx.exec(`SAVEPOINT ${sp}`);
              try {
                const res = await fn();
                await tx.exec(`RELEASE SAVEPOINT ${sp}`);
                return res;
              } catch (err) {
                await tx.exec(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
                await tx.exec(`RELEASE SAVEPOINT ${sp}`).catch(() => {});
                console.warn('safeTxStep warning:', err?.message || err);
                return null;
              }
            };

            // Batch insert lines & update balances in a single transaction (ACID)
            await db.withTransaction(env, async (tx) => {
              const brRow = await safeTxStep(tx, () => tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [site_code]));
              const publicBranchId = brRow?.id || site_code.toLowerCase();

              for (const item of lines) {
                const qty = Number(item.qty) || 0;
                const unitPrice = Number(item.unit_price) || 0;
                const lineAmount = qty * unitPrice;
                const batchCode = (item.batch_code || '').trim() || `LÔ-${validReceiptDate.replace(/-/g, '').slice(2)}`;
                const expDate = (item.exp_date || '').trim() || null;
                const mfgDate = (item.mfg_date || '').trim() || null;

                await tx.exec(`
                  INSERT INTO fnb_stock_receipt_lines (receipt_id, item_code, qty, unit_price, amount, batch_code, exp_date, mfg_date, note)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [receiptId, item.item_code, qty, unitPrice, lineAmount, batchCode, expDate, mfgDate, item.note || '']);

                if (batchCode && qty > 0) {
                  const batchId = `bat_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
                  const fallbackExp = new Date(new Date(validReceiptDate).getTime() + 365 * 86400000).toISOString().split('T')[0];
                  const invExpDate = expDate || fallbackExp;
                  const storageLoc = item.storage_loc || 'Kệ Bếp';

                  await safeTxStep(tx, () => tx.exec(`
                    INSERT INTO inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
                  `, [batchId, item.item_code, publicBranchId, batchCode, mfgDate, invExpDate, qty, storageLoc]));

                  await safeTxStep(tx, () => tx.exec(`
                    INSERT INTO wms.inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
                  `, [batchId, item.item_code, site_code.toLowerCase(), batchCode, mfgDate, invExpDate, qty, storageLoc]));
                }

                // Upsert vào fnb_stock_balances (cộng dồn vào book_qty hiện có để không làm mất các giao dịch Xuất kho sử dụng trước đó)
                await tx.exec(`
                  INSERT INTO fnb_stock_balances (item_code, site_code, region, opening_qty, receipt_qty, sales_bom_qty, waste_qty, book_qty, total_value, updated_at)
                  VALUES (?, ?, 'Miền Nam', 0, ?, 0, 0, ?, ?, NOW())
                  ON CONFLICT (item_code, site_code) DO UPDATE SET
                    receipt_qty = COALESCE(fnb_stock_balances.receipt_qty, 0) + EXCLUDED.receipt_qty,
                    book_qty = COALESCE(fnb_stock_balances.book_qty, 0) + EXCLUDED.receipt_qty,
                    total_value = (COALESCE(fnb_stock_balances.book_qty, 0) + EXCLUDED.receipt_qty) * ?,
                    updated_at = NOW()
                `, [item.item_code, site_code, qty, qty, lineAmount, unitPrice]);

                await tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'NHAP_KHO', ?, ?, ?, ?, ?, ?, ?)
                `, [receiptCode, item.item_code, site_code, qty, unitPrice, lineAmount, `Nhập từ ${supplier} (Số HĐ/PO: ${invoice_no || 'N/A'})`, created_by]);

                // Nếu có số PO, cập nhật trạng thái đã nhận hàng
                if (invoice_no) {
                  await safeTxStep(tx, () => tx.exec(`
                    UPDATE wms.sap_po_items
                    SET received_qty = COALESCE(received_qty, 0) + ?,
                        status = CASE WHEN (COALESCE(received_qty, 0) + ?) >= order_qty THEN 'COMPLETED' ELSE 'PARTIAL' END,
                        updated_at = NOW()
                    WHERE po_number = ? AND article = ?
                  `, [qty, qty, invoice_no, item.item_code]));
                }
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              userEmail: created_by,
              action: 'CREATE',
              entityType: 'RECEIPT',
              entityId: receiptId,
              docCode: receiptCode,
              siteCode: site_code,
              summary: `Tạo phiếu nhập kho ${receiptCode} (${lines.length} dòng, ${Math.round(totalAmount).toLocaleString('vi-VN')} đ)`,
              newData: { receipt_date: validReceiptDate, supplier, invoice_no, notes, lines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: 'Nhập hàng vào kho thành công!',
              data: { receipt_code: receiptCode, receipt_id: receiptId, total_amount: totalAmount }
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: e.message }), { headers: corsHeaders, status: 500 });
          }
        }

        // 3.7.0b CẬP NHẬT PHIẾU NHẬP KHO: PUT /api/fnb/receipts
        if (request.method === 'PUT' && !pathname.endsWith('/cancel')) {
          const caller = await getCallerPermissions(env, request);
          if (caller && !caller.isMaster && caller.user.role_code !== 'ADMIN') {
            const pReceipts = caller.permissions['fnb-receipts'];
            const pWh = caller.permissions['wh-inventory'];
            const canEdit = (pReceipts && pReceipts.canEdit) || (pWh && pWh.canEdit);
            if (!canEdit) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền Sửa phiếu nhập kho' }), { status: 403, headers: corsHeaders });
            }
          }

          try {
            const body = await request.json();
            const {
              id,
              receipt_date,
              supplier = '',
              invoice_no = '',
              notes = '',
              created_by = 'Thủ kho / Bếp trưởng',
              lines = []
            } = body;

            const receiptId = id || searchParams.get('id');
            if (!receiptId) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID phiếu nhập kho' }), { headers: corsHeaders, status: 400 });
            }

            const validLines = (Array.isArray(lines) ? lines : []).filter(l => (Number(l.qty) || 0) > 0);
            if (!validLines.length) {
              return new Response(JSON.stringify({ success: false, error: 'Phiếu nhập phải có ít nhất 1 mặt hàng với số lượng > 0' }), { headers: corsHeaders, status: 400 });
            }

            const existingReceipt = await db.queryOne(env, `SELECT * FROM fnb_stock_receipts WHERE id = ?`, [receiptId]);
            if (!existingReceipt) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy phiếu nhập kho' }), { headers: corsHeaders, status: 404 });
            }

            const { rows: oldLines } = await db.query(env, `SELECT * FROM fnb_stock_receipt_lines WHERE receipt_id = ?`, [receiptId]);
            const siteCode = existingReceipt.site_code;
            const receiptCode = existingReceipt.receipt_code;
            const validReceiptDate = receipt_date || existingReceipt.receipt_date || new Date().toISOString().split('T')[0];
            const finalSupplier = (supplier || existingReceipt.supplier || 'Bếp Trung Tâm Siba').trim();
            const finalInvoiceNo = (invoice_no ?? existingReceipt.invoice_no ?? '').trim();

            let totalAmount = 0;
            for (const item of validLines) {
              totalAmount += (Number(item.qty) || 0) * (Number(item.unit_price) || 0);
            }

            const isPg = db.isPg(env);
            const safeTxStep = async (tx, fn) => {
              if (!isPg) {
                try { return await fn(); } catch (_) { return null; }
              }
              const sp = 'sp_' + Math.random().toString(36).slice(2, 10);
              await tx.exec(`SAVEPOINT ${sp}`);
              try {
                const res = await fn();
                await tx.exec(`RELEASE SAVEPOINT ${sp}`);
                return res;
              } catch (err) {
                await tx.exec(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
                await tx.exec(`RELEASE SAVEPOINT ${sp}`).catch(() => {});
                return null;
              }
            };

            await db.withTransaction(env, async (tx) => {
              const brRow = await safeTxStep(tx, () => tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [siteCode]));
              const publicBranchId = brRow?.id || siteCode.toLowerCase();

              // 1. Hoàn tác tồn kho, batch & PO của các dòng cũ
              for (const oldLine of (oldLines || [])) {
                const oldQty = Number(oldLine.qty) || 0;
                const oldPrice = Number(oldLine.unit_price) || 0;
                if (oldQty > 0) {
                  await tx.exec(`
                    UPDATE fnb_stock_balances
                    SET receipt_qty = GREATEST(0, COALESCE(receipt_qty, 0) - ?),
                        book_qty = COALESCE(book_qty, 0) - ?,
                        total_value = (COALESCE(book_qty, 0) - ?) * ?,
                        updated_at = NOW()
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [oldQty, oldQty, oldQty, oldPrice, oldLine.item_code, siteCode]);
                }

                if (oldLine.batch_code) {
                  await safeTxStep(tx, () => tx.exec(`
                    DELETE FROM inventory_batches
                    WHERE sku = ? AND (branch_id = ? OR LOWER(branch_id) = ?) AND batch_code = ?
                  `, [oldLine.item_code, publicBranchId, siteCode.toLowerCase(), oldLine.batch_code]));
                  await safeTxStep(tx, () => tx.exec(`
                    DELETE FROM wms.inventory_batches
                    WHERE sku = ? AND branch_id = ? AND batch_code = ?
                  `, [oldLine.item_code, siteCode.toLowerCase(), oldLine.batch_code]));
                }

                if (existingReceipt.invoice_no) {
                  await safeTxStep(tx, () => tx.exec(`
                    UPDATE wms.sap_po_items
                    SET received_qty = GREATEST(0, COALESCE(received_qty, 0) - ?),
                        status = CASE
                          WHEN GREATEST(0, COALESCE(received_qty, 0) - ?) <= 0 THEN 'OPEN'
                          WHEN GREATEST(0, COALESCE(received_qty, 0) - ?) >= order_qty THEN 'COMPLETED'
                          ELSE 'PARTIAL'
                        END,
                        updated_at = NOW()
                    WHERE po_number = ? AND article = ?
                  `, [oldQty, oldQty, oldQty, existingReceipt.invoice_no, oldLine.item_code]));
                }
              }

              await safeTxStep(tx, () => tx.exec(`
                DELETE FROM fnb_stock_transactions
                WHERE trans_code = ? AND UPPER(site_code) = UPPER(?) AND trans_type = 'NHAP_KHO'
              `, [receiptCode, siteCode]));

              await tx.exec(`DELETE FROM fnb_stock_receipt_lines WHERE receipt_id = ?`, [receiptId]);

              // 2. Cập nhật header & ghi lại các dòng mới
              await tx.exec(`
                UPDATE fnb_stock_receipts
                SET receipt_date = ?, supplier = ?, invoice_no = ?, total_amount = ?, notes = ?, created_by = ?
                WHERE id = ?
              `, [validReceiptDate, finalSupplier, finalInvoiceNo, totalAmount, notes, created_by, receiptId]);

              for (const item of validLines) {
                const qty = Number(item.qty) || 0;
                const unitPrice = Number(item.unit_price) || 0;
                const lineAmount = qty * unitPrice;
                const batchCode = (item.batch_code || '').trim() || `LÔ-${validReceiptDate.replace(/-/g, '').slice(2)}`;
                const expDate = (item.exp_date || '').trim() || null;
                const mfgDate = (item.mfg_date || '').trim() || null;

                await tx.exec(`
                  INSERT INTO fnb_stock_receipt_lines (receipt_id, item_code, qty, unit_price, amount, batch_code, exp_date, mfg_date, note)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [receiptId, item.item_code, qty, unitPrice, lineAmount, batchCode, expDate, mfgDate, item.note || '']);

                if (batchCode && qty > 0) {
                  const batchId = `bat_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
                  const fallbackExp = new Date(new Date(validReceiptDate).getTime() + 365 * 86400000).toISOString().split('T')[0];
                  const invExpDate = expDate || fallbackExp;
                  const storageLoc = item.storage_loc || 'Kệ Bếp';

                  await safeTxStep(tx, () => tx.exec(`
                    INSERT INTO inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
                  `, [batchId, item.item_code, publicBranchId, batchCode, mfgDate, invExpDate, qty, storageLoc]));
                  await safeTxStep(tx, () => tx.exec(`
                    INSERT INTO wms.inventory_batches (id, sku, branch_id, batch_code, mfg_date, exp_date, qty, storage_loc, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
                  `, [batchId, item.item_code, siteCode.toLowerCase(), batchCode, mfgDate, invExpDate, qty, storageLoc]));
                }

                await tx.exec(`
                  INSERT INTO fnb_stock_balances (item_code, site_code, region, opening_qty, receipt_qty, sales_bom_qty, waste_qty, book_qty, total_value, updated_at)
                  VALUES (?, ?, 'Miền Nam', 0, ?, 0, 0, ?, ?, NOW())
                  ON CONFLICT (item_code, site_code) DO UPDATE SET
                    receipt_qty = COALESCE(fnb_stock_balances.receipt_qty, 0) + EXCLUDED.receipt_qty,
                    book_qty = COALESCE(fnb_stock_balances.book_qty, 0) + EXCLUDED.receipt_qty,
                    total_value = (COALESCE(fnb_stock_balances.book_qty, 0) + EXCLUDED.receipt_qty) * ?,
                    updated_at = NOW()
                `, [item.item_code, siteCode, qty, qty, lineAmount, unitPrice]);

                await tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'NHAP_KHO', ?, ?, ?, ?, ?, ?, ?)
                `, [receiptCode, item.item_code, siteCode, qty, unitPrice, lineAmount, `Nhập từ ${finalSupplier} (Số HĐ/PO: ${finalInvoiceNo || 'N/A'})`, created_by]);

                if (finalInvoiceNo) {
                  await safeTxStep(tx, () => tx.exec(`
                    UPDATE wms.sap_po_items
                    SET received_qty = COALESCE(received_qty, 0) + ?,
                        status = CASE WHEN (COALESCE(received_qty, 0) + ?) >= order_qty THEN 'COMPLETED' ELSE 'PARTIAL' END,
                        updated_at = NOW()
                    WHERE po_number = ? AND article = ?
                  `, [qty, qty, finalInvoiceNo, item.item_code]));
                }
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/wh');
            invalidateMemoryCache('/api/po-sap');

            await writeAuditLog(env, request, {
              userEmail: created_by,
              action: 'UPDATE',
              entityType: 'RECEIPT',
              entityId: receiptId,
              docCode: receiptCode,
              siteCode: siteCode,
              summary: `Sửa phiếu nhập kho ${receiptCode} (${validLines.length} dòng, ${Math.round(totalAmount).toLocaleString('vi-VN')} đ)`,
              oldData: { header: existingReceipt, lines: oldLines },
              newData: { receipt_date: validReceiptDate, supplier: finalSupplier, invoice_no: finalInvoiceNo, notes, lines: validLines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã cập nhật phiếu nhập ${receiptCode} thành công!`,
              data: { receipt_id: receiptId, receipt_code: receiptCode, total_amount: totalAmount }
            }), { headers: corsHeaders });
          } catch (e) {
            console.error('Update receipt error:', e);
            return new Response(JSON.stringify({ success: false, error: 'Lỗi cập nhật phiếu nhập: ' + e.message }), { headers: corsHeaders, status: 500 });
          }
        }

        // 3.7.1 HỦY NHẬP KHO: DELETE /api/fnb/receipts hoặc POST /api/fnb/receipts/cancel
        if (request.method === 'DELETE' || pathname.endsWith('/cancel')) {
          const caller = await getCallerPermissions(env, request);
          if (caller && !caller.isMaster && caller.user.role_code !== 'ADMIN') {
            const pReceipts = caller.permissions['fnb-receipts'];
            const pWh = caller.permissions['wh-inventory'];
            const canDel = (pReceipts && pReceipts.canDelete) || (pWh && pWh.canDelete);
            if (!canDel) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền Hủy nhập kho / Xóa phiếu nhập' }), { status: 403, headers: corsHeaders });
            }
          }

          try {
            let receiptId = searchParams.get('id');
            let poNumber = searchParams.get('po_number');

            if (request.method === 'POST' || request.method === 'DELETE') {
              try {
                const body = await request.json();
                if (!receiptId && body.id) receiptId = body.id;
                if (!receiptId && body.receipt_id) receiptId = body.receipt_id;
                if (!poNumber && body.po_number) poNumber = body.po_number;
              } catch (_) {}
            }

            if (!receiptId && !poNumber) {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng cung cấp mã phiếu nhập (id) hoặc số đơn đặt hàng (po_number)' }), { headers: corsHeaders, status: 400 });
            }

            let receipt = null;
            if (receiptId) {
              receipt = await db.queryOne(env, `SELECT * FROM fnb_stock_receipts WHERE id = ?`, [receiptId]);
            } else if (poNumber) {
              receipt = await db.queryOne(env, `SELECT * FROM fnb_stock_receipts WHERE invoice_no = ? ORDER BY id DESC LIMIT 1`, [poNumber]);
            }

            let deletedReceiptLines = [];
            await db.withTransaction(env, async (tx) => {
              if (receipt) {
                const rId = receipt.id;
                const siteCode = receipt.site_code;
                const poNum = receipt.invoice_no;
                const rCode = receipt.receipt_code;

                // Lấy các dòng mặt hàng
                const { rows: lines } = await tx.query(`SELECT * FROM fnb_stock_receipt_lines WHERE receipt_id = ?`, [rId]);
                deletedReceiptLines = lines || [];

                for (const line of (lines || [])) {
                  const qty = Number(line.qty) || 0;
                  const unitPrice = Number(line.unit_price) || 0;
                  const lineAmount = Number(line.amount) || (qty * unitPrice);

                  // Hoàn tác tồn kho fnb_stock_balances (trừ đúng SL nhập khỏi book_qty hiện tại để giữ nguyên các phát sinh Xuất kho sử dụng & Hủy hàng)
                  await tx.exec(`
                    UPDATE fnb_stock_balances
                    SET receipt_qty = GREATEST(0, COALESCE(receipt_qty, 0) - ?),
                        book_qty = COALESCE(book_qty, 0) - ?,
                        total_value = (COALESCE(book_qty, 0) - ?) * ?,
                        updated_at = NOW()
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [qty, qty, qty, unitPrice, line.item_code, siteCode]);

                  // Xóa batch nếu có trên cả public.inventory_batches và wms.inventory_batches
                  if (line.batch_code) {
                    try {
                      const brRow = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [siteCode]).catch(() => null);
                      const publicBranchId = brRow?.id || siteCode.toLowerCase();
                      await tx.exec(`
                        DELETE FROM inventory_batches
                        WHERE sku = ? AND (branch_id = ? OR LOWER(branch_id) = ?) AND batch_code = ?
                      `, [line.item_code, publicBranchId, siteCode.toLowerCase(), line.batch_code]).catch(() => {});
                      await tx.exec(`
                        DELETE FROM wms.inventory_batches
                        WHERE sku = ? AND branch_id = ? AND batch_code = ?
                      `, [line.item_code, siteCode.toLowerCase(), line.batch_code]);
                    } catch (eBat) {}
                  }

                  // Ghi nhật ký HUY_NHAP_KHO
                  try {
                    await tx.exec(`
                      INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                      VALUES (?, 'HUY_NHAP_KHO', ?, ?, ?, ?, ?, ?, ?)
                    `, [rCode, line.item_code, siteCode, -qty, unitPrice, -lineAmount, `Hủy nhập kho phiếu ${rCode} (PO/HĐ: ${poNum || 'N/A'})`, 'Thủ kho / Quản trị']);
                  } catch (eTx) {}
                }

                // Nếu có liên kết đơn PO/PR, hoàn tác trạng thái PO về OPEN
                if (poNum) {
                  try {
                    await tx.exec(`
                      UPDATE wms.sap_po_items
                      SET received_qty = 0,
                          status = 'OPEN',
                          updated_at = NOW()
                      WHERE po_number = ?
                    `, [poNum]);
                  } catch (ePo) {}
                }

                // Xóa chi tiết và phiếu nhập
                await tx.exec(`DELETE FROM fnb_stock_receipt_lines WHERE receipt_id = ?`, [rId]);
                await tx.exec(`DELETE FROM fnb_stock_receipts WHERE id = ?`, [rId]);
              } else if (poNumber) {
                // PO SAP không có record fnb_stock_receipts
                await tx.exec(`
                  UPDATE wms.sap_po_items
                  SET received_qty = 0,
                      status = 'OPEN',
                      updated_at = NOW()
                  WHERE po_number = ?
                `, [poNumber]);
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');
            invalidateMemoryCache('/api/wh');
            invalidateMemoryCache('/api/po-sap');

            await writeAuditLog(env, request, {
              action: 'CANCEL',
              entityType: 'RECEIPT',
              entityId: receipt?.id || receiptId || poNumber,
              docCode: receipt?.receipt_code || poNumber,
              siteCode: receipt?.site_code || null,
              summary: `Hủy phiếu nhập kho ${receipt?.receipt_code || poNumber}`,
              oldData: receipt ? { header: receipt, lines: deletedReceiptLines } : { po_number: poNumber }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Hủy nhập kho thành công! Toàn bộ số lượng tồn kho và trạng thái đơn hàng đã được hoàn tác.`
            }), { headers: corsHeaders });
          } catch (err) {
            console.error('Cancel receipt error:', err);
            return new Response(JSON.stringify({ success: false, error: 'Lỗi hủy nhập kho: ' + err.message }), { headers: corsHeaders, status: 500 });
          }
        }
      }

      // 3.8 HỦY HÀNG: GET & POST /api/fnb/wastes
      if ((pathname === '/api/fnb/wastes' || pathname === '/fnb/wastes')) {
        if (request.method === 'GET') {
          const siteCode = searchParams.get('site_code');
          const { startDate, endDate } = resolveDateRange(searchParams, 2);
          let q = `SELECT * FROM fnb_stock_wastes WHERE SUBSTR(CAST(waste_date AS TEXT), 1, 10) >= ? AND SUBSTR(CAST(waste_date AS TEXT), 1, 10) <= ?`;
          let b = [startDate, endDate];
          if (!isAllSites(siteCode)) {
            q += ` AND UPPER(site_code) = UPPER(?)`;
            b.push(extractSiteCode(siteCode));
          }
          q += ` ORDER BY waste_date DESC, id DESC LIMIT 100`;
          const { rows: wastes } = await db.query(env, q, b);

          const wasteId = searchParams.get('id');
          let lines = [];
          if (wasteId) {
            const { rows: l } = await db.query(env, `
              SELECT l.*, 
                     COALESCE(d.material_desc, p.article_desc, i.name, l.item_code) as item_name, 
                     COALESCE(d.entry_unit, p.order_unit, i.unit, 'Phần') as unit, 
                     COALESCE(d.nhom_hang, p.merch_category, i.item_group, 'Chưa phân loại') as item_group
              FROM fnb_stock_waste_lines l
              LEFT JOIN (
                SELECT material, MAX(material_desc) as material_desc, MAX(nhom_hang) as nhom_hang, MAX(entry_unit) as entry_unit
                FROM dim_article_stock
                GROUP BY material
              ) d ON l.item_code = d.material
              LEFT JOIN (SELECT DISTINCT ON (article) article, article_desc, merch_category, order_unit, net_price FROM sap_po_items) p ON l.item_code = p.article
              LEFT JOIN fnb_stock_items i ON l.item_code = i.code
              WHERE l.waste_id = ?
            `, [wasteId]);
            lines = l || [];
          }

          return new Response(JSON.stringify({
            success: true,
            data: { wastes: wastes || [], lines }
          }), { headers: corsHeaders });
        }

        if (request.method === 'POST') {
          try {
            const body = await request.json();
            const { site_code, waste_date, reason = 'Hàng hỏng / rách', confirmed_by = 'Bếp trưởng', notes = '', attachment_url = '', created_by = 'Bếp trưởng', lines = [] } = body;
            if (isAllSites(site_code) || !lines.length) {
              return new Response(JSON.stringify({ success: false, error: isAllSites(site_code) ? 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi tạo biên bản hủy hàng!' : 'Thiếu danh sách hàng hủy' }), { headers: corsHeaders, status: 400 });
            }

            const sysCfg = await getSystemConfig(env);
            if (sysCfg.waste_require_image && (!attachment_url || !String(attachment_url).trim())) {
              return new Response(JSON.stringify({
                success: false,
                error: 'Cấu hình hệ thống yêu cầu bắt buộc đính kèm hình ảnh minh chứng khi lập phiếu hủy!'
              }), { headers: corsHeaders, status: 400 });
            }

            const randSuffix = Math.floor(1000 + Math.random() * 9000);
            const wasteCode = `BBH-${(waste_date || '').replace(/-/g, '')}-${randSuffix}`;
            const validWasteDate = waste_date || new Date().toISOString().split('T')[0];

            let totalAmount = 0;
            for (const item of lines) {
              const qty = Number(item.qty) || 0;
              const price = Number(item.unit_price) || 0;
              totalAmount += (qty * price);
            }

            const approvalThreshold = Number(sysCfg.waste_approval_amount_threshold) || 500000;
            const requiresApproval = totalAmount > approvalThreshold;
            const finalNotes = requiresApproval
              ? `[CHỜ DUYỆT > ${Math.round(approvalThreshold).toLocaleString('vi-VN')}đ] ${notes || ''}`.trim()
              : notes;

            // Insert Header
            const insertH = await db.queryOne(env, `
              INSERT INTO fnb_stock_wastes (waste_code, site_code, waste_date, reason, confirmed_by, total_amount, notes, attachment_url, created_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
            `, [wasteCode, site_code, validWasteDate, reason, confirmed_by, totalAmount, finalNotes, attachment_url, created_by]);

            const wasteId = insertH.id;

            // Batch insert lines & update balances in a single transaction (ACID)
            await db.withTransaction(env, async (tx) => {
              for (const item of lines) {
                const qty = Number(item.qty) || 0;
                const unitPrice = Number(item.unit_price) || 0;
                const lineAmount = qty * unitPrice;

                await tx.exec(`
                  INSERT INTO fnb_stock_waste_lines (waste_id, item_code, qty, unit_price, amount, reason_detail)
                  VALUES (?, ?, ?, ?, ?, ?)
                `, [wasteId, item.item_code, qty, unitPrice, lineAmount, item.reason_detail || reason]);

                await tx.exec(`
                  UPDATE fnb_stock_balances
                  SET waste_qty = COALESCE(waste_qty, 0) + ?,
                      book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                      total_value = GREATEST(0, (COALESCE(book_qty, 0) - ?) * ?),
                      updated_at = NOW()
                  WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                `, [qty, qty, qty, unitPrice, item.item_code, site_code]);

                // Đồng bộ trừ lô theo chuẩn FEFO trong inventory_batches khi Hủy hàng (dùng SAVEPOINT để không làm hỏng transaction)
                await tx.trySavepoint(async () => {
                  const br = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [site_code]);
                  if (br && br.id) {
                    const { rows: batches } = await tx.query(`
                      SELECT id, qty FROM inventory_batches
                      WHERE branch_id = ? AND sku = ? AND qty > 0
                      ORDER BY exp_date ASC
                    `, [br.id, item.item_code]);
                    let rem = qty;
                    for (const b of (batches || [])) {
                      if (rem <= 0) break;
                      const deduct = Math.min(Number(b.qty) || 0, rem);
                      if (deduct > 0) {
                        await tx.exec(`UPDATE inventory_batches SET qty = qty - ? WHERE id = ?`, [deduct, b.id]);
                        await tx.exec(`INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note) VALUES (?, ?, ?, ?, 'HUY_HANG', ?, ?)`,
                          ['tx_' + Math.random().toString(36).substr(2, 9), br.id, item.item_code, b.id, deduct, `${wasteCode} - ${reason}`]);
                        rem -= deduct;
                      }
                    }
                  }
                });

                await tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'HUY_HANG', ?, ?, ?, ?, ?, ?, ?)
                `, [wasteCode, item.item_code, site_code, -qty, unitPrice, -lineAmount, `Hủy hàng: ${item.reason_detail || reason} (Xác nhận: ${confirmed_by})`, created_by]);
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              userEmail: created_by,
              action: 'CREATE',
              entityType: 'WASTE',
              entityId: wasteId,
              docCode: wasteCode,
              siteCode: site_code,
              summary: `Tạo biên bản hủy hàng ${wasteCode} (${lines.length} dòng, ${Math.round(totalAmount).toLocaleString('vi-VN')} đ)`,
              newData: { waste_date: validWasteDate, reason, confirmed_by, notes, lines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: 'Ghi nhận biên bản hủy hàng thành công!',
              data: { waste_code: wasteCode, waste_id: wasteId, total_amount: totalAmount }
            }), { headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: false, error: e.message }), { headers: corsHeaders, status: 500 });
          }
        }

        // Helper hoàn trả tồn kho & FEFO cho biên bản hủy hàng (dùng chung cho PUT & DELETE)
        const revertWasteEffects = async (tx, existingWaste, oldLines) => {
          const siteCode = existingWaste.site_code;
          const wasteCode = existingWaste.waste_code;
          let brId = null;
          await tx.trySavepoint(async () => {
            const br = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [siteCode]);
            if (br && br.id) brId = br.id;
          });

          for (const oldLine of (oldLines || [])) {
            const oldQty = Number(oldLine.qty) || 0;
            const oldPrice = Number(oldLine.unit_price) || 0;
            if (oldQty <= 0) continue;

            await tx.exec(`
              UPDATE fnb_stock_balances
              SET waste_qty = GREATEST(0, COALESCE(waste_qty, 0) - ?),
                  book_qty = COALESCE(book_qty, 0) + ?,
                  total_value = CASE WHEN ? > 0 THEN (COALESCE(book_qty, 0) + ?) * ? ELSE COALESCE(total_value, 0) END,
                  updated_at = NOW()
              WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
            `, [oldQty, oldQty, oldPrice, oldQty, oldPrice, oldLine.item_code, siteCode]);

            if (brId) {
              await tx.trySavepoint(async () => {
                const { rows: txs } = await tx.query(`
                  SELECT id, batch_id, qty FROM stock_transactions
                  WHERE branch_id = ? AND sku = ? AND trans_type = 'HUY_HANG' AND note LIKE ?
                `, [brId, oldLine.item_code, `${wasteCode}%`]);

                if (txs && txs.length > 0) {
                  for (const st of txs) {
                    const restoreQty = Number(st.qty) || 0;
                    if (restoreQty > 0 && st.batch_id) {
                      await tx.exec(`UPDATE inventory_batches SET qty = qty + ? WHERE id = ?`, [restoreQty, st.batch_id]);
                    }
                    await tx.exec(`DELETE FROM stock_transactions WHERE id = ?`, [st.id]);
                  }
                } else {
                  const latestBatch = await tx.queryOne(`
                    SELECT id FROM inventory_batches
                    WHERE branch_id = ? AND sku = ?
                    ORDER BY exp_date DESC LIMIT 1
                  `, [brId, oldLine.item_code]);
                  if (latestBatch && latestBatch.id) {
                    await tx.exec(`UPDATE inventory_batches SET qty = qty + ? WHERE id = ?`, [oldQty, latestBatch.id]);
                  }
                }
              });
            }
          }

          await tx.trySavepoint(async () => {
            await tx.exec(`
              DELETE FROM fnb_stock_transactions
              WHERE trans_code = ? AND UPPER(site_code) = UPPER(?) AND trans_type = 'HUY_HANG'
            `, [wasteCode, siteCode]);
          });
        };

        if (request.method === 'PUT') {
          const caller = await getCallerPermissions(env, request);
          if (caller && !caller.isMaster && caller.user.role_code !== 'ADMIN') {
            const pWaste = caller.permissions['fnb-waste'];
            const canEdit = pWaste && pWaste.canEdit;
            if (!canEdit) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền Sửa biên bản hủy hàng' }), { status: 403, headers: corsHeaders });
            }
          }

          try {
            const body = await request.json();
            const {
              id,
              waste_date,
              reason = 'Hàng hỏng / rách',
              confirmed_by = 'Bếp trưởng',
              notes = '',
              created_by = 'Bếp trưởng',
              lines = []
            } = body;

            const wasteId = id || searchParams.get('id');
            if (!wasteId) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID biên bản hủy' }), { headers: corsHeaders, status: 400 });
            }

            const validLines = (Array.isArray(lines) ? lines : []).filter(l => (Number(l.qty) || 0) > 0);
            if (!validLines.length) {
              return new Response(JSON.stringify({ success: false, error: 'Biên bản phải có ít nhất 1 mặt hàng với số lượng > 0' }), { headers: corsHeaders, status: 400 });
            }

            const existingWaste = await db.queryOne(env, `SELECT * FROM fnb_stock_wastes WHERE id = ?`, [wasteId]);
            if (!existingWaste) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy biên bản hủy' }), { headers: corsHeaders, status: 404 });
            }

            const { rows: oldLines } = await db.query(env, `SELECT * FROM fnb_stock_waste_lines WHERE waste_id = ?`, [wasteId]);
            const siteCode = existingWaste.site_code;
            const wasteCode = existingWaste.waste_code;
            const validWasteDate = waste_date || existingWaste.waste_date || new Date().toISOString().split('T')[0];

            let totalAmount = 0;
            for (const item of validLines) {
              totalAmount += (Number(item.qty) || 0) * (Number(item.unit_price) || 0);
            }

            await db.withTransaction(env, async (tx) => {
              await revertWasteEffects(tx, existingWaste, oldLines);
              await tx.exec(`DELETE FROM fnb_stock_waste_lines WHERE waste_id = ?`, [wasteId]);

              await tx.exec(`
                UPDATE fnb_stock_wastes
                SET waste_date = ?, reason = ?, confirmed_by = ?, total_amount = ?, notes = ?
                WHERE id = ?
              `, [validWasteDate, reason, confirmed_by, totalAmount, notes, wasteId]);

              for (const item of validLines) {
                const qty = Number(item.qty) || 0;
                const unitPrice = Number(item.unit_price) || 0;
                const lineAmount = qty * unitPrice;

                await tx.exec(`
                  INSERT INTO fnb_stock_waste_lines (waste_id, item_code, qty, unit_price, amount, reason_detail)
                  VALUES (?, ?, ?, ?, ?, ?)
                `, [wasteId, item.item_code, qty, unitPrice, lineAmount, item.reason_detail || reason]);

                await tx.exec(`
                  UPDATE fnb_stock_balances
                  SET waste_qty = COALESCE(waste_qty, 0) + ?,
                      book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                      total_value = GREATEST(0, (COALESCE(book_qty, 0) - ?) * ?),
                      updated_at = NOW()
                  WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                `, [qty, qty, qty, unitPrice, item.item_code, siteCode]);

                await tx.trySavepoint(async () => {
                  const br = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [siteCode]);
                  if (br && br.id) {
                    const { rows: batches } = await tx.query(`
                      SELECT id, qty FROM inventory_batches
                      WHERE branch_id = ? AND sku = ? AND qty > 0
                      ORDER BY exp_date ASC
                    `, [br.id, item.item_code]);
                    let rem = qty;
                    for (const b of (batches || [])) {
                      if (rem <= 0) break;
                      const deduct = Math.min(Number(b.qty) || 0, rem);
                      if (deduct > 0) {
                        await tx.exec(`UPDATE inventory_batches SET qty = qty - ? WHERE id = ?`, [deduct, b.id]);
                        await tx.exec(`INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note) VALUES (?, ?, ?, ?, 'HUY_HANG', ?, ?)`,
                          ['tx_' + Math.random().toString(36).substr(2, 9), br.id, item.item_code, b.id, deduct, `${wasteCode} - ${reason}`]);
                        rem -= deduct;
                      }
                    }
                  }
                });

                await tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'HUY_HANG', ?, ?, ?, ?, ?, ?, ?)
                `, [wasteCode, item.item_code, siteCode, -qty, unitPrice, -lineAmount, `Hủy hàng: ${item.reason_detail || reason} (Xác nhận: ${confirmed_by})`, created_by]);
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              userEmail: created_by,
              action: 'UPDATE',
              entityType: 'WASTE',
              entityId: wasteId,
              docCode: wasteCode,
              siteCode: siteCode,
              summary: `Sửa biên bản hủy hàng ${wasteCode} (${validLines.length} dòng, ${Math.round(totalAmount).toLocaleString('vi-VN')} đ)`,
              oldData: { header: existingWaste, lines: oldLines },
              newData: { waste_date: validWasteDate, reason, confirmed_by, notes, lines: validLines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã cập nhật biên bản hủy ${wasteCode} thành công!`,
              data: { waste_id: wasteId, waste_code: wasteCode, total_amount: totalAmount }
            }), { headers: corsHeaders });
          } catch (e) {
            console.error('Update waste error:', e);
            return new Response(JSON.stringify({ success: false, error: 'Lỗi cập nhật biên bản hủy: ' + e.message }), { headers: corsHeaders, status: 500 });
          }
        }

        if (request.method === 'DELETE') {
          const caller = await getCallerPermissions(env, request);
          if (caller && !caller.isMaster && caller.user.role_code !== 'ADMIN') {
            const pWaste = caller.permissions['fnb-waste'];
            const canDel = pWaste && pWaste.canDelete;
            if (!canDel) {
              return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền Hủy biên bản hủy hàng' }), { status: 403, headers: corsHeaders });
            }
          }

          try {
            let wasteId = searchParams.get('id');
            if (!wasteId) {
              try {
                const body = await request.json();
                wasteId = body?.id;
              } catch (_) {}
            }
            if (!wasteId) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID biên bản hủy cần xóa' }), { headers: corsHeaders, status: 400 });
            }

            const txRes = await db.withTransaction(env, async (tx) => {
              const existingWaste = await tx.queryOne(`SELECT * FROM fnb_stock_wastes WHERE id = ?`, [wasteId]);
              if (!existingWaste) return { notFound: true };

              const { rows: oldLines } = await tx.query(`SELECT * FROM fnb_stock_waste_lines WHERE waste_id = ?`, [wasteId]);
              await revertWasteEffects(tx, existingWaste, oldLines);
              await tx.exec(`DELETE FROM fnb_stock_waste_lines WHERE waste_id = ?`, [wasteId]);
              await tx.exec(`DELETE FROM fnb_stock_wastes WHERE id = ?`, [wasteId]);
              return { existingWaste, oldLines };
            });

            if (txRes.notFound) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy biên bản hủy' }), { headers: corsHeaders, status: 404 });
            }
            const { existingWaste, oldLines } = txRes;

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              action: 'CANCEL',
              entityType: 'WASTE',
              entityId: wasteId,
              docCode: existingWaste.waste_code,
              siteCode: existingWaste.site_code,
              summary: `Hủy biên bản hủy hàng ${existingWaste.waste_code} và hoàn trả tồn kho`,
              oldData: { header: existingWaste, lines: oldLines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã hủy phiếu ${existingWaste.waste_code} và hoàn trả tồn kho!`
            }), { headers: corsHeaders });
          } catch (e) {
            console.error('Delete waste error:', e);
            return new Response(JSON.stringify({ success: false, error: 'Lỗi hủy phiếu: ' + e.message }), { headers: corsHeaders, status: 500 });
          }
        }
      }


      // 3.9 XUẤT KHO SỬ DỤNG BẾP: GET & POST /api/fnb/kitchen-issues
      if ((pathname === '/api/fnb/kitchen-issues' || pathname === '/fnb/kitchen-issues')) {
        // Tự động đảm bảo bảng CSDL tồn tại trên cả Postgres (Supabase) và Cloudflare D1
        const isPostgres = db.isPg(env);
        const idType = isPostgres ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
        const timeType = isPostgres ? 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';

        if (!_kitchenIssuesEnsured) {
          try {
            await db.withClient(env, async (conn) => {
              await conn.exec(`
                CREATE TABLE IF NOT EXISTS fnb_kitchen_issues (
                  id ${idType},
                  issue_code TEXT UNIQUE NOT NULL,
                  site_code TEXT NOT NULL,
                  issue_date TEXT NOT NULL,
                  meal_shift TEXT DEFAULT 'Nấu ăn ca trưa',
                  issuer_name TEXT NOT NULL,
                  receiver_name TEXT NOT NULL,
                  total_items INTEGER DEFAULT 0,
                  total_qty REAL DEFAULT 0,
                  total_amount REAL DEFAULT 0,
                  notes TEXT,
                  created_at ${timeType}
                )
              `).catch(() => {});

              await conn.exec(`
                CREATE TABLE IF NOT EXISTS fnb_kitchen_issue_lines (
                  id ${idType},
                  issue_id INTEGER NOT NULL,
                  item_code TEXT NOT NULL,
                  item_name TEXT NOT NULL,
                  unit TEXT NOT NULL,
                  stock_before REAL DEFAULT 0,
                  qty REAL NOT NULL,
                  unit_price REAL DEFAULT 0,
                  amount REAL DEFAULT 0,
                  batch_hsd TEXT,
                  notes TEXT,
                  created_at ${timeType}
                )
              `).catch(() => {});

              await conn.exec('ALTER TABLE fnb_kitchen_issue_lines ADD COLUMN batch_hsd TEXT').catch(() => {});
              await conn.exec('CREATE INDEX IF NOT EXISTS idx_kissue_site_date ON fnb_kitchen_issues(site_code, issue_date)').catch(() => {});
              await conn.exec('CREATE INDEX IF NOT EXISTS idx_kissue_lines_iid ON fnb_kitchen_issue_lines(issue_id)').catch(() => {});
            });
            _kitchenIssuesEnsured = true;
          } catch (e) {}
        }

        if (request.method === 'GET') {
          const siteCode = searchParams.get('site_code');
          const issueId = searchParams.get('id');

          if (issueId) {
            const { rows: issues } = await db.query(env, `SELECT * FROM fnb_kitchen_issues WHERE id = ?`, [issueId]);
            const issue = issues && issues[0] ? issues[0] : null;
            if (!issue) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy phiếu xuất kho' }), { headers: corsHeaders, status: 404 });
            }
            const { rows: lines } = await db.query(env, `SELECT * FROM fnb_kitchen_issue_lines WHERE issue_id = ? ORDER BY id ASC`, [issueId]);
            return new Response(JSON.stringify({
              success: true,
              data: { issue, lines: lines || [] }
            }), { headers: corsHeaders });
          }

          const { startDate, endDate } = resolveDateRange(searchParams, 2);
          let q = `SELECT * FROM fnb_kitchen_issues WHERE SUBSTR(CAST(issue_date AS TEXT), 1, 10) >= ? AND SUBSTR(CAST(issue_date AS TEXT), 1, 10) <= ?`;
          let b = [startDate, endDate];
          if (!isAllSites(siteCode)) {
            q += ` AND UPPER(site_code) = UPPER(?)`;
            b.push(extractSiteCode(siteCode));
          }
          q += ` ORDER BY issue_date DESC, id DESC LIMIT 100`;
          const { rows: issues } = await db.query(env, q, b);

          return new Response(JSON.stringify({
            success: true,
            data: { issues: issues || [] }
          }), { headers: corsHeaders });
        }

        if (request.method === 'POST') {
          try {
            const body = await request.json();
            const {
              site_code,
              issue_date,
              meal_shift = 'Ngoài định mức (đã có duyệt)',
              issuer_name = 'Bếp trưởng',
              receiver_name = 'Ca trưởng bếp',
              notes = '',
              lines = []
            } = body;

            if (isAllSites(site_code) || !lines || lines.length === 0) {
              return new Response(JSON.stringify({ success: false, error: isAllSites(site_code) ? 'Vui lòng chọn một Điểm bán (Site) cụ thể trước khi tạo phiếu xuất kho!' : 'Thiếu danh sách hàng xuất' }), { headers: corsHeaders, status: 400 });
            }

            const sysCfg = await getSystemConfig(env);
            const allowNegative = Boolean(sysCfg.allow_negative_stock);
            if (!allowNegative) {
              const checkCodes = [...new Set(lines.filter(it => (Number(it.qty) || 0) > 0).map(it => it.item_code).filter(Boolean))];
              const balMap = new Map();
              if (checkCodes.length > 0) {
                await db.withClient(env, async (conn) => {
                  const chunkSize = 80;
                  for (let start = 0; start < checkCodes.length; start += chunkSize) {
                    const chunk = checkCodes.slice(start, start + chunkSize);
                    const ph = chunk.map(() => '?').join(',');
                    const { rows: balRows } = await conn.query(`
                      SELECT item_code, COALESCE(book_qty, 0) as book_qty FROM fnb_stock_balances
                      WHERE UPPER(site_code) = UPPER(?) AND item_code IN (${ph})
                    `, [site_code, ...chunk]).catch(() => ({ rows: [] }));
                    for (const r of (balRows || [])) {
                      if (!balMap.has(r.item_code)) balMap.set(r.item_code, Number(r.book_qty) || 0);
                    }
                  }
                });
              }
              for (const item of lines) {
                const reqQty = Number(item.qty) || 0;
                if (reqQty <= 0) continue;
                const curQty = balMap.has(item.item_code) ? balMap.get(item.item_code) : Number(item.stock_before || 0);
                if (reqQty > curQty + 0.0001) {
                  return new Response(JSON.stringify({
                    success: false,
                    error: `Không thể xuất vượt tồn kho cho mã ${item.item_code} (Tồn: ${curQty}, Yêu cầu: ${reqQty}). Cấu hình hệ thống đang tắt chế độ cho phép xuất âm.`
                  }), { headers: corsHeaders, status: 400 });
                }
              }
            }

            const validIssueDate = issue_date || new Date().toISOString().split('T')[0];
            const randSuffix = Math.floor(1000 + Math.random() * 9000);
            const issueCode = `XKSD-${validIssueDate.replace(/-/g, '')}-${randSuffix}`;

            let totalQty = 0;
            let totalAmount = 0;
            for (const item of lines) {
              const q = Number(item.qty) || 0;
              const p = Number(item.unit_price) || 0;
              totalQty += q;
              totalAmount += (q * p);
            }

            // Insert Header
            const insertH = await db.queryOne(env, `
              INSERT INTO fnb_kitchen_issues (issue_code, site_code, issue_date, meal_shift, issuer_name, receiver_name, total_items, total_qty, total_amount, notes)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
            `, [issueCode, site_code, validIssueDate, meal_shift, issuer_name, receiver_name, lines.length, totalQty, totalAmount, notes]);

            const issueId = insertH.id;

            // Batch insert lines & update balances in transaction
            await db.withTransaction(env, async (tx) => {
              for (const item of lines) {
                const qty = Number(item.qty) || 0;
                const unitPrice = Number(item.unit_price) || 0;
                const lineAmount = qty * unitPrice;
                const stockBefore = Number(item.stock_before) || 0;

                await tx.exec(`
                  INSERT INTO fnb_kitchen_issue_lines (issue_id, item_code, item_name, unit, stock_before, qty, unit_price, amount, batch_hsd, notes)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [issueId, item.item_code, item.item_name || item.item_code, item.unit || 'Phần', stockBefore, qty, unitPrice, lineAmount, item.batch_hsd || '', item.notes || '']);

                // Trừ tồn kho hiện hành trong fnb_stock_balances
                if (allowNegative) {
                  await tx.exec(`
                    UPDATE fnb_stock_balances
                    SET book_qty = COALESCE(book_qty, 0) - ?,
                        total_value = GREATEST(0, (COALESCE(book_qty, 0) - ?) * ?),
                        updated_at = NOW()
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [qty, qty, unitPrice, item.item_code, site_code]);
                } else {
                  await tx.exec(`
                    UPDATE fnb_stock_balances
                    SET book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                        total_value = GREATEST(0, (COALESCE(book_qty, 0) - ?) * ?),
                        updated_at = NOW()
                    WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                  `, [qty, qty, unitPrice, item.item_code, site_code]);
                }

                // Đồng bộ trừ lô theo chuẩn FEFO trong inventory_batches (dùng SAVEPOINT để không làm hỏng transaction)
                await tx.trySavepoint(async () => {
                  const br = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [site_code]);
                  if (br && br.id) {
                    const { rows: batches } = await tx.query(`
                      SELECT id, qty FROM inventory_batches
                      WHERE branch_id = ? AND sku = ? AND qty > 0
                      ORDER BY exp_date ASC
                    `, [br.id, item.item_code]);
                    let rem = qty;
                    for (const b of (batches || [])) {
                      if (rem <= 0) break;
                      const deduct = Math.min(Number(b.qty) || 0, rem);
                      if (deduct > 0) {
                        await tx.exec(`UPDATE inventory_batches SET qty = qty - ? WHERE id = ?`, [deduct, b.id]);
                        await tx.exec(`INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note) VALUES (?, ?, ?, ?, 'XUAT_BEP', ?, ?)`,
                          ['tx_' + Math.random().toString(36).substr(2, 9), br.id, item.item_code, b.id, deduct, `${issueCode} - ${meal_shift}`]);
                        rem -= deduct;
                      }
                    }
                  }
                });

                // Ghi nhận lịch sử giao dịch biến động kho
                await tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'XUAT_BEP', ?, ?, ?, ?, ?, ?, ?)
                `, [issueCode, item.item_code, site_code, -qty, unitPrice, -lineAmount, `Xuất kho sử dụng: ${meal_shift} (Nhận: ${receiver_name})`, issuer_name]);
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              userEmail: issuer_name,
              action: 'CREATE',
              entityType: 'KITCHEN_ISSUE',
              entityId: issueId,
              docCode: issueCode,
              siteCode: site_code,
              summary: `Tạo phiếu xuất kho sử dụng ${issueCode} (${lines.length} dòng, ${Math.round(totalAmount).toLocaleString('vi-VN')} đ)`,
              newData: { issue_date: validIssueDate, meal_shift, issuer_name, receiver_name, notes, lines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: 'Tạo phiếu xuất kho sử dụng thành công!',
              data: {
                issue_id: issueId,
                issue_code: issueCode,
                total_items: lines.length,
                total_qty: totalQty,
                total_amount: totalAmount
              }
            }), { headers: corsHeaders });
          } catch (e) {
            console.error('kitchen-issues POST error:', e);
            return new Response(JSON.stringify({ success: false, error: e.message }), { headers: corsHeaders, status: 500 });
          }
        }

        // Helper hoàn trả tồn kho & FEFO cho phiếu xuất kho sử dụng (dùng chung cho PUT và DELETE)
        const revertKitchenIssueEffects = async (tx, issue, oldLines) => {
          const siteCode = issue.site_code;
          const issueCode = issue.issue_code;
          let brId = null;
          await tx.trySavepoint(async () => {
            const br = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [siteCode]);
            if (br && br.id) brId = br.id;
          });

          for (const oldLine of (oldLines || [])) {
            const oldQty = Number(oldLine.qty) || 0;
            const oldPrice = Number(oldLine.unit_price) || 0;
            if (oldQty <= 0) continue;

            await tx.exec(`
              UPDATE fnb_stock_balances
              SET book_qty = COALESCE(book_qty, 0) + ?,
                  total_value = (COALESCE(book_qty, 0) + ?) * ?,
                  updated_at = NOW()
              WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
            `, [oldQty, oldQty, oldPrice, oldLine.item_code, siteCode]);

            if (brId) {
              await tx.trySavepoint(async () => {
                const { rows: txs } = await tx.query(`
                  SELECT id, batch_id, qty FROM stock_transactions
                  WHERE branch_id = ? AND sku = ? AND trans_type = 'XUAT_BEP' AND note LIKE ?
                `, [brId, oldLine.item_code, `${issueCode}%`]);

                if (txs && txs.length > 0) {
                  for (const st of txs) {
                    const restoreQty = Number(st.qty) || 0;
                    if (restoreQty > 0 && st.batch_id) {
                      await tx.exec(`UPDATE inventory_batches SET qty = qty + ? WHERE id = ?`, [restoreQty, st.batch_id]);
                    }
                    await tx.exec(`DELETE FROM stock_transactions WHERE id = ?`, [st.id]);
                  }
                } else {
                  const latestBatch = await tx.queryOne(`
                    SELECT id FROM inventory_batches
                    WHERE branch_id = ? AND sku = ?
                    ORDER BY exp_date DESC LIMIT 1
                  `, [brId, oldLine.item_code]);
                  if (latestBatch && latestBatch.id) {
                    await tx.exec(`UPDATE inventory_batches SET qty = qty + ? WHERE id = ?`, [oldQty, latestBatch.id]);
                  }
                }
              });
            }
          }

          await tx.trySavepoint(async () => {
            await tx.exec(`
              DELETE FROM fnb_stock_transactions
              WHERE trans_code = ? AND UPPER(site_code) = UPPER(?) AND trans_type = 'XUAT_BEP'
            `, [issueCode, siteCode]);
          });
        };

        if (request.method === 'PUT') {
          try {
            const body = await request.json();
            const {
              id,
              issue_date,
              meal_shift = 'Ngoài định mức (đã có duyệt)',
              issuer_name = 'Bếp trưởng',
              receiver_name = 'Ca trưởng bếp',
              notes = '',
              lines = []
            } = body;

            const issueId = id || searchParams.get('id');
            if (!issueId) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID phiếu xuất kho' }), { headers: corsHeaders, status: 400 });
            }

            const validLines = (Array.isArray(lines) ? lines : []).filter(l => (Number(l.qty) || 0) > 0);
            if (validLines.length === 0) {
              return new Response(JSON.stringify({ success: false, error: 'Phiếu xuất phải có ít nhất 1 mặt hàng với số lượng > 0' }), { headers: corsHeaders, status: 400 });
            }

            const { rows: existingIssues } = await db.query(env, `SELECT * FROM fnb_kitchen_issues WHERE id = ?`, [issueId]);
            const existingIssue = existingIssues && existingIssues[0] ? existingIssues[0] : null;
            if (!existingIssue) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy phiếu xuất kho' }), { headers: corsHeaders, status: 404 });
            }

            const { rows: oldLines } = await db.query(env, `SELECT * FROM fnb_kitchen_issue_lines WHERE issue_id = ?`, [issueId]);

            const validIssueDate = issue_date || existingIssue.issue_date || new Date().toISOString().split('T')[0];
            let totalQty = 0;
            let totalAmount = 0;
            for (const item of validLines) {
              const q = Number(item.qty) || 0;
              const p = Number(item.unit_price) || 0;
              totalQty += q;
              totalAmount += (q * p);
            }

            await db.withTransaction(env, async (tx) => {
              await revertKitchenIssueEffects(tx, existingIssue, oldLines);

              await tx.exec(`DELETE FROM fnb_kitchen_issue_lines WHERE issue_id = ?`, [issueId]);

              await tx.exec(`
                UPDATE fnb_kitchen_issues
                SET issue_date = ?, meal_shift = ?, issuer_name = ?, receiver_name = ?,
                    total_items = ?, total_qty = ?, total_amount = ?, notes = ?
                WHERE id = ?
              `, [validIssueDate, meal_shift, issuer_name, receiver_name, validLines.length, totalQty, totalAmount, notes, issueId]);

              const siteCode = existingIssue.site_code;
              const issueCode = existingIssue.issue_code;

              for (const item of validLines) {
                const qty = Number(item.qty) || 0;
                const unitPrice = Number(item.unit_price) || 0;
                const lineAmount = qty * unitPrice;
                const stockBefore = Number(item.stock_before) || 0;

                await tx.exec(`
                  INSERT INTO fnb_kitchen_issue_lines (issue_id, item_code, item_name, unit, stock_before, qty, unit_price, amount, batch_hsd, notes)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [issueId, item.item_code, item.item_name || item.item_code, item.unit || 'Phần', stockBefore, qty, unitPrice, lineAmount, item.batch_hsd || '', item.notes || '']);

                await tx.exec(`
                  UPDATE fnb_stock_balances
                  SET book_qty = GREATEST(0, COALESCE(book_qty, 0) - ?),
                      total_value = GREATEST(0, (COALESCE(book_qty, 0) - ?) * ?),
                      updated_at = NOW()
                  WHERE item_code = ? AND UPPER(site_code) = UPPER(?)
                `, [qty, qty, unitPrice, item.item_code, siteCode]);

                await tx.trySavepoint(async () => {
                  const br = await tx.queryOne(`SELECT id FROM branches WHERE UPPER(code) = UPPER(?) LIMIT 1`, [siteCode]);
                  if (br && br.id) {
                    const { rows: batches } = await tx.query(`
                      SELECT id, qty FROM inventory_batches
                      WHERE branch_id = ? AND sku = ? AND qty > 0
                      ORDER BY exp_date ASC
                    `, [br.id, item.item_code]);
                    let rem = qty;
                    for (const b of (batches || [])) {
                      if (rem <= 0) break;
                      const deduct = Math.min(Number(b.qty) || 0, rem);
                      if (deduct > 0) {
                        await tx.exec(`UPDATE inventory_batches SET qty = qty - ? WHERE id = ?`, [deduct, b.id]);
                        await tx.exec(`INSERT INTO stock_transactions (id, branch_id, sku, batch_id, trans_type, qty, note) VALUES (?, ?, ?, ?, 'XUAT_BEP', ?, ?)`,
                          ['tx_' + Math.random().toString(36).substr(2, 9), br.id, item.item_code, b.id, deduct, `${issueCode} - ${meal_shift}`]);
                        rem -= deduct;
                      }
                    }
                  }
                });

                await tx.exec(`
                  INSERT INTO fnb_stock_transactions (trans_code, trans_type, item_code, site_code, qty, unit_price, total_amount, note, created_by)
                  VALUES (?, 'XUAT_BEP', ?, ?, ?, ?, ?, ?, ?)
                `, [issueCode, item.item_code, siteCode, -qty, unitPrice, -lineAmount, `Xuất kho sử dụng: ${meal_shift} (Nhận: ${receiver_name})`, issuer_name]);
              }
            });

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              userEmail: issuer_name,
              action: 'UPDATE',
              entityType: 'KITCHEN_ISSUE',
              entityId: issueId,
              docCode: existingIssue.issue_code,
              siteCode: existingIssue.site_code,
              summary: `Sửa phiếu xuất kho sử dụng ${existingIssue.issue_code} (${validLines.length} dòng, ${Math.round(totalAmount).toLocaleString('vi-VN')} đ)`,
              oldData: { header: existingIssue, lines: oldLines },
              newData: { issue_date: validIssueDate, meal_shift, issuer_name, receiver_name, notes, lines: validLines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã cập nhật phiếu ${existingIssue.issue_code} thành công!`,
              data: {
                issue_id: issueId,
                issue_code: existingIssue.issue_code,
                total_items: validLines.length,
                total_qty: totalQty,
                total_amount: totalAmount
              }
            }), { headers: corsHeaders });
          } catch (e) {
            console.error('kitchen-issues PUT error:', e);
            return new Response(JSON.stringify({ success: false, error: e.message }), { headers: corsHeaders, status: 500 });
          }
        }

        if (request.method === 'DELETE') {
          try {
            let issueId = searchParams.get('id');
            if (!issueId) {
              try {
                const body = await request.json();
                issueId = body?.id;
              } catch (e) {}
            }
            if (!issueId) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID phiếu xuất kho cần xóa' }), { headers: corsHeaders, status: 400 });
            }

            const txRes = await db.withTransaction(env, async (tx) => {
              const existingIssue = await tx.queryOne(`SELECT * FROM fnb_kitchen_issues WHERE id = ?`, [issueId]);
              if (!existingIssue) return { notFound: true };

              const { rows: oldLines } = await tx.query(`SELECT * FROM fnb_kitchen_issue_lines WHERE issue_id = ?`, [issueId]);
              await revertKitchenIssueEffects(tx, existingIssue, oldLines);
              await tx.exec(`DELETE FROM fnb_kitchen_issue_lines WHERE issue_id = ?`, [issueId]);
              await tx.exec(`DELETE FROM fnb_kitchen_issues WHERE id = ?`, [issueId]);
              return { existingIssue, oldLines };
            });

            if (txRes.notFound) {
              return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy phiếu xuất kho' }), { headers: corsHeaders, status: 404 });
            }
            const { existingIssue, oldLines } = txRes;

            invalidateMemoryCache('/api/fnb');
            invalidateMemoryCache('/api/stock');

            await writeAuditLog(env, request, {
              action: 'CANCEL',
              entityType: 'KITCHEN_ISSUE',
              entityId: issueId,
              docCode: existingIssue.issue_code,
              siteCode: existingIssue.site_code,
              summary: `Hủy phiếu xuất kho sử dụng ${existingIssue.issue_code} và hoàn trả tồn kho`,
              oldData: { header: existingIssue, lines: oldLines }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã hủy phiếu ${existingIssue.issue_code} và hoàn trả tồn kho!`
            }), { headers: corsHeaders });
          } catch (e) {
            console.error('kitchen-issues DELETE error:', e);
            return new Response(JSON.stringify({ success: false, error: e.message }), { headers: corsHeaders, status: 500 });
          }
        }
      }

      // =====================================================================
      // 3.9B GIAO VIỆC & ĐIỀU PHỐI SITE (OPS TASKS & NOTIFICATIONS ENGINE)
      // =====================================================================
      if (pathname.startsWith('/api/tasks')) {
        const isPg = db.isPg(env);
        const idType = isPg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

        async function ensureTasksTables() {
          if (_tasksTablesEnsured) return;
          await db.withClient(env, async (conn) => {
            await conn.exec(`
              CREATE TABLE IF NOT EXISTS ops_tasks (
                id ${idType},
                task_code TEXT NOT NULL UNIQUE,
                batch_code TEXT,
                title TEXT NOT NULL,
                description TEXT,
                category TEXT NOT NULL DEFAULT 'OTHER',
                target_tab TEXT,
                priority TEXT NOT NULL DEFAULT 'NORMAL',
                status TEXT NOT NULL DEFAULT 'NEW',
                site_code TEXT NOT NULL,
                assignee_email TEXT,
                assignee_name TEXT,
                created_by_email TEXT NOT NULL,
                created_by_name TEXT,
                due_at TEXT,
                recurrence TEXT DEFAULT 'NONE',
                require_evidence INTEGER DEFAULT 0,
                require_popup_ack INTEGER DEFAULT 1,
                checklist_json TEXT,
                linked_doc_code TEXT,
                evidence_notes TEXT,
                evidence_files_json TEXT,
                review_note TEXT,
                acknowledged_at TEXT,
                submitted_at TEXT,
                completed_at TEXT,
                completed_by_email TEXT,
                last_reminded_at TEXT,
                created_at TEXT,
                updated_at TEXT
              )
            `);
            await conn.exec(`
              CREATE TABLE IF NOT EXISTS ops_task_comments (
                id ${idType},
                task_id INTEGER NOT NULL,
                author_email TEXT NOT NULL,
                author_name TEXT,
                author_role TEXT,
                comment_type TEXT DEFAULT 'COMMENT',
                message TEXT NOT NULL,
                created_at TEXT
              )
            `);
            await conn.exec(`
              CREATE TABLE IF NOT EXISTS ops_task_notifications (
                id ${idType},
                task_id INTEGER NOT NULL,
                recipient_email TEXT NOT NULL,
                notif_type TEXT NOT NULL,
                title TEXT NOT NULL,
                message TEXT,
                is_read INTEGER DEFAULT 0,
                popup_dismissed INTEGER DEFAULT 0,
                email_status TEXT DEFAULT 'PENDING',
                email_error TEXT,
                created_at TEXT,
                read_at TEXT
              )
            `);
            await conn.exec(`
              CREATE TABLE IF NOT EXISTS ops_task_email_config (
                id INTEGER PRIMARY KEY,
                enabled INTEGER DEFAULT 1,
                sender_name TEXT DEFAULT 'A.Kitchen Ops',
                sender_email TEXT DEFAULT '',
                reply_to_email TEXT DEFAULT '',
                default_cc_emails TEXT DEFAULT '',
                subject_prefix TEXT DEFAULT '[A.Kitchen]',
                app_public_url TEXT DEFAULT 'https://ops.akitchen.site',
                notify_on_assign INTEGER DEFAULT 1,
                notify_on_status_change INTEGER DEFAULT 0,
                notify_on_submit INTEGER DEFAULT 1,
                notify_on_revision INTEGER DEFAULT 1,
                notify_on_approved INTEGER DEFAULT 0,
                notify_on_remind INTEGER DEFAULT 1,
                updated_by TEXT,
                updated_at TEXT
              )
            `);
            await conn.exec(`CREATE INDEX IF NOT EXISTS idx_ops_tasks_assignee ON ops_tasks(assignee_email)`).catch(() => {});
            await conn.exec(`CREATE INDEX IF NOT EXISTS idx_ops_tasks_site ON ops_tasks(site_code)`).catch(() => {});
            await conn.exec(`CREATE INDEX IF NOT EXISTS idx_ops_tasks_status ON ops_tasks(status)`).catch(() => {});
            await conn.exec(`CREATE INDEX IF NOT EXISTS idx_ops_notif_recipient ON ops_task_notifications(recipient_email)`).catch(() => {});
          });
          _tasksTablesEnsured = true;
        }

        const VALID_CATEGORIES = new Set([
          'INVENTORY_COUNT', 'WASTE_REPORT', 'HR_SCHEDULE', 'RECEIPT_CHECK',
          'FEFO_CHECK', 'ORDER_CHECK', 'CATERING_REPORT', 'HYGIENE_QA', 'OTHER'
        ]);
        const VALID_PRIORITIES = new Set(['URGENT', 'HIGH', 'NORMAL', 'LOW']);
        const VALID_STATUSES = new Set([
          'NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'PENDING_REVIEW',
          'COMPLETED', 'REVISION_REQUESTED', 'CANCELLED'
        ]);
        const VALID_RECURRENCES = new Set(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY']);

        function escHtml(str) {
          return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        }

        function nowIso() {
          return new Date().toISOString();
        }

        function sanitizeFilesArray(rawFiles) {
          if (!Array.isArray(rawFiles)) return [];
          const clean = [];
          for (const f of rawFiles.slice(0, 5)) {
            if (!f || typeof f !== 'object') continue;
            const name = String(f.name || 'tep-dinh-kem').slice(0, 180);
            const type = String(f.type || 'application/octet-stream').slice(0, 100);
            const size = Math.max(0, Number(f.size) || 0);
            const urlVal = String(f.dataUrl || f.url || '').trim();
            if (!urlVal) continue;
            if (urlVal.length > 2600000) {
              throw new Error(`Tệp "${name}" vượt quá giới hạn dung lượng cho phép (tối đa ~1.8MB).`);
            }
            const isSafeHttp = /^https?:\/\//i.test(urlVal);
            const isSafeData = /^data:(image\/(png|jpeg|jpg|webp|gif)|application\/(pdf|vnd\.openxmlformats-officedocument\.[^\s;]+|vnd\.ms-excel|msword)|text\/(csv|plain));base64,[A-Za-z0-9+/=]+$/i.test(urlVal);
            if (!isSafeHttp && !isSafeData) {
              throw new Error(`Định dạng liên kết hoặc tệp đính kèm "${name}" không được hỗ trợ.`);
            }
            clean.push({ name, type, size, dataUrl: urlVal });
          }
          return clean;
        }

        function sanitizeChecklist(rawChecklist) {
          if (!Array.isArray(rawChecklist)) return [];
          return rawChecklist
            .slice(0, 20)
            .map((item) => {
              if (typeof item === 'string') {
                return { text: item.trim().slice(0, 240), done: false };
              }
              return {
                text: String(item?.text || '').trim().slice(0, 240),
                done: Boolean(item?.done)
              };
            })
            .filter((x) => x.text.length > 0);
        }

        function computeNextDueAt(dueAtStr, recurrence) {
          if (!dueAtStr || !recurrence || recurrence === 'NONE') return dueAtStr || '';
          const dt = new Date(dueAtStr);
          if (isNaN(dt.getTime())) return dueAtStr;
          if (recurrence === 'DAILY') {
            dt.setDate(dt.getDate() + 1);
          } else if (recurrence === 'WEEKLY') {
            dt.setDate(dt.getDate() + 7);
          } else if (recurrence === 'MONTHLY') {
            dt.setMonth(dt.getMonth() + 1);
          }
          const pad = (n) => String(n).padStart(2, '0');
          return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
        }

        const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        function parseEmailList(rawStr) {
          return [...new Set(
            String(rawStr || '')
              .split(/[,;\n]+/)
              .map(s => s.trim().toLowerCase())
              .filter(s => EMAIL_RE.test(s))
          )].slice(0, 5);
        }

        function maskEmailAddress(email) {
          const clean = String(email || '').trim();
          const at = clean.indexOf('@');
          if (at <= 1) return clean;
          return `${clean.slice(0, 2)}***${clean.slice(at)}`;
        }

        function getDefaultMailFromEmail() {
          const envFromRaw = String(env.TASK_MAIL_FROM || '').trim();
          const envFromEmailMatch = envFromRaw.match(/<([^>]+)>/);
          return (envFromEmailMatch ? envFromEmailMatch[1] : (EMAIL_RE.test(envFromRaw) ? envFromRaw : ''))
            || String(env.SMTP_USER || '').trim()
            || 'noreply@mail.akitchen.site';
        }

        function getMailTransportStatus() {
          const hasSmtp = Boolean(String(env.SMTP_USER || '').trim() && String(env.SMTP_PASS || '').trim() && typeof env.sendSmtpEmail === 'function');
          const hasResend = Boolean(String(env.RESEND_API_KEY || '').trim());
          const hasBrevo = Boolean(String(env.BREVO_API_KEY || '').trim());
          const envDefaultFrom = getDefaultMailFromEmail();
          if (hasSmtp) {
            return {
              configured: true,
              provider: 'SMTP',
              label: `SMTP (${String(env.SMTP_HOST || 'smtp.gmail.com')} · ${maskEmailAddress(env.SMTP_USER)})`,
              defaultFromEmail: String(env.SMTP_USER || '').trim()
            };
          }
          if (hasResend) {
            return {
              configured: true,
              provider: 'RESEND',
              label: 'Resend API (Đã kết nối)',
              defaultFromEmail: envDefaultFrom
            };
          }
          if (hasBrevo) {
            return {
              configured: true,
              provider: 'BREVO',
              label: 'Brevo SMTP API (Đã kết nối)',
              defaultFromEmail: envDefaultFrom
            };
          }
          return {
            configured: false,
            provider: 'NONE',
            label: 'Chưa cấu hình kênh gửi Email trên Server',
            defaultFromEmail: envDefaultFrom
          };
        }

        async function getTaskEmailConfig() {
          const row = await db.queryOne(env, `SELECT * FROM ops_task_email_config WHERE id = 1`).catch(() => null);
          const defaultSenderEmail = getDefaultMailFromEmail();
          const defaultAppUrl = String(env.APP_PUBLIC_URL || 'https://ops.akitchen.site').replace(/\/+$/, '');

          if (!row) {
            return {
              enabled: true,
              sender_name: 'A.Kitchen Ops',
              sender_email: defaultSenderEmail,
              reply_to_email: '',
              default_cc_emails: '',
              subject_prefix: '[A.Kitchen]',
              app_public_url: defaultAppUrl,
              notify_on_assign: true,
              notify_on_status_change: false,
              notify_on_submit: true,
              notify_on_revision: true,
              notify_on_approved: false,
              notify_on_remind: true,
              updated_by: '',
              updated_at: ''
            };
          }
          return {
            enabled: Number(row.enabled) !== 0,
            sender_name: String(row.sender_name || 'A.Kitchen Ops').trim() || 'A.Kitchen Ops',
            sender_email: String(row.sender_email || defaultSenderEmail).trim(),
            reply_to_email: String(row.reply_to_email || '').trim(),
            default_cc_emails: String(row.default_cc_emails || '').trim(),
            subject_prefix: String(row.subject_prefix || '[A.Kitchen]').trim(),
            app_public_url: String(row.app_public_url || defaultAppUrl).replace(/\/+$/, ''),
            notify_on_assign: Number(row.notify_on_assign) !== 0,
            notify_on_status_change: Number(row.notify_on_status_change) === 1,
            notify_on_submit: Number(row.notify_on_submit) !== 0,
            notify_on_revision: Number(row.notify_on_revision) !== 0,
            notify_on_approved: Number(row.notify_on_approved) === 1,
            notify_on_remind: Number(row.notify_on_remind) !== 0,
            updated_by: row.updated_by || '',
            updated_at: row.updated_at || ''
          };
        }

        async function sendTaskEmail(recipientEmail, rawSubject, opts = {}, emailCfgArg = null) {
          const cfg = emailCfgArg || await getTaskEmailConfig();
          const transport = getMailTransportStatus();
          const cleanRecipient = String(recipientEmail || '').toLowerCase().trim();

          if (!cleanRecipient || !EMAIL_RE.test(cleanRecipient)) {
            return { emailStatus: 'FAILED', emailError: 'Email người nhận không hợp lệ', provider: transport.provider };
          }
          if (!opts.forceTest && !cfg.enabled) {
            return { emailStatus: 'SKIPPED_DISABLED', emailError: 'Tính năng gửi email đang tắt trong Cấu hình Email', provider: transport.provider };
          }
          if (!transport.configured) {
            return { emailStatus: 'SKIPPED_NO_CONFIG', emailError: 'Chưa cấu hình SMTP_USER/SMTP_PASS hoặc RESEND_API_KEY trên server', provider: 'NONE' };
          }

          const senderName = String(cfg.sender_name || 'A.Kitchen Ops').replace(/[\r\n<>"]/g, '').trim() || 'A.Kitchen Ops';
          const senderEmail = EMAIL_RE.test(cfg.sender_email)
            ? cfg.sender_email
            : (transport.defaultFromEmail || 'noreply@mail.akitchen.site');
          const fromAddr = `${senderName} <${senderEmail}>`;
          const replyTo = EMAIL_RE.test(cfg.reply_to_email) ? cfg.reply_to_email : '';
          const ccList = opts.forceTest ? [] : parseEmailList(cfg.default_cc_emails).filter(em => em !== cleanRecipient);
          const prefix = String(cfg.subject_prefix || '').trim();
          const subject = (prefix && !rawSubject.startsWith(prefix)) ? `${prefix} ${rawSubject}` : rawSubject;

          const appBase = /^https?:\/\//i.test(cfg.app_public_url) ? cfg.app_public_url : 'https://ops.akitchen.site';
          const taskLink = opts.taskId ? `${appBase}/?task=${encodeURIComponent(String(opts.taskId))}` : appBase;
          const priorityBadge = opts.priority === 'URGENT' ? 'KHẨN CẤP' : (opts.priority === 'HIGH' ? 'ƯU TIÊN CAO' : 'BÌNH THƯỜNG');
          const html = `
            <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;background:#ffffff;color:#111827;">
              <div style="background:#19723C;color:#ffffff;padding:18px 24px;">
                <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.85;">${escHtml(senderName)}</div>
                <h2 style="margin:6px 0 0;font-size:18px;font-weight:700;">${escHtml(opts.heading || subject)}</h2>
              </div>
              <div style="padding:20px 24px;font-size:14px;line-height:1.6;">
                <p style="margin:0 0 12px;">Xin chào <strong>${escHtml(opts.recipientName || cleanRecipient)}</strong>,</p>
                <p style="margin:0 0 16px;">${escHtml(opts.intro || 'Bạn có một thông báo công việc mới trên hệ thống A.Kitchen:')}</p>
                <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:18px;">
                  <div style="font-size:12px;color:#64748b;font-family:monospace;">Mã việc: ${escHtml(opts.taskCode || 'TEST')} · Site: ${escHtml(opts.siteCode || 'ALL')} · Mức độ: ${escHtml(priorityBadge)}</div>
                  <div style="font-size:16px;font-weight:700;color:#0f172a;margin:6px 0;">${escHtml(opts.title || subject)}</div>
                  ${opts.dueAt ? `<div style="font-size:13px;color:#b45309;font-weight:600;">Hạn hoàn thành: ${escHtml(opts.dueAt.replace('T', ' '))}</div>` : ''}
                  ${opts.description ? `<div style="font-size:13px;color:#334155;margin-top:8px;white-space:pre-line;">${escHtml(opts.description)}</div>` : ''}
                </div>
                <a href="${escHtml(taskLink)}" style="display:inline-block;background:#19723C;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:8px;font-size:13px;">Mở công việc trên A.Kitchen →</a>
                <p style="margin:18px 0 0;font-size:12px;color:#64748b;">Người thực hiện / cập nhật: ${escHtml(opts.actorName || opts.actorEmail || senderName)}</p>
              </div>
            </div>
          `;

          try {
            if (transport.provider === 'SMTP') {
              await env.sendSmtpEmail({
                from: fromAddr,
                to: cleanRecipient,
                cc: ccList,
                replyTo: replyTo || undefined,
                subject,
                html
              });
              return { emailStatus: 'SENT', emailError: '', provider: 'SMTP' };
            }

            if (transport.provider === 'RESEND') {
              const sendViaResend = async (fromHeader) => {
                const payload = {
                  from: fromHeader,
                  to: [cleanRecipient],
                  subject,
                  html
                };
                if (ccList.length > 0) payload.cc = ccList;
                if (replyTo) payload.reply_to = replyTo;

                const mailRes = await fetch('https://api.resend.com/emails', {
                  method: 'POST',
                  headers: {
                    Authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`,
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify(payload)
                });
                if (mailRes.ok) {
                  return { ok: true, status: mailRes.status, message: '' };
                }
                const rawErr = await mailRes.text().catch(() => `HTTP ${mailRes.status}`);
                let parsedMsg = rawErr;
                try {
                  const j = JSON.parse(rawErr);
                  if (j?.message) parsedMsg = String(j.message);
                } catch (_) {}
                return { ok: false, status: mailRes.status, message: parsedMsg };
              };

              let attempt = await sendViaResend(fromAddr);
              let usedFallbackFrom = '';

              // If custom domain is not yet verified/authorized on this Resend key, retry once via onboarding@resend.dev
              if (!attempt.ok && attempt.status === 403 && senderEmail.toLowerCase() !== 'onboarding@resend.dev' && /not authorized|not verified/i.test(attempt.message)) {
                const fallbackAttempt = await sendViaResend(`${senderName} <onboarding@resend.dev>`);
                if (fallbackAttempt.ok) {
                  attempt = fallbackAttempt;
                  usedFallbackFrom = 'onboarding@resend.dev';
                } else {
                  attempt = fallbackAttempt;
                }
              }

              if (!attempt.ok) {
                let friendlyErr = attempt.message.slice(0, 300);
                if (/only send testing emails to your own email/i.test(attempt.message)) {
                  friendlyErr = 'Resend đang ở chế độ test (chỉ gửi về email chủ tài khoản). Hãy xác thực domain akitchen.site trong Resend → Domains và cấp quyền domain cho API Key để gửi tới mọi nhân viên.';
                } else if (/not authorized|not verified/i.test(attempt.message)) {
                  friendlyErr = `Domain gửi "${senderEmail.split('@')[1] || senderEmail}" chưa được xác thực hoặc API Key chưa có quyền gửi trên domain này trong Resend.`;
                }
                return { emailStatus: 'FAILED', emailError: friendlyErr, provider: 'RESEND' };
              }
              return { emailStatus: 'SENT', emailError: '', provider: 'RESEND', usedFallbackFrom };
            }

            if (transport.provider === 'BREVO') {
              const payload = {
                sender: { name: senderName, email: senderEmail },
                to: [{ email: cleanRecipient, name: opts.recipientName || cleanRecipient }],
                subject,
                htmlContent: html
              };
              if (ccList.length > 0) payload.cc = ccList.map(em => ({ email: em }));
              if (replyTo) payload.replyTo = { email: replyTo };

              const mailRes = await fetch('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                headers: {
                  'api-key': String(env.BREVO_API_KEY).trim(),
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
              });
              if (!mailRes.ok) {
                const errText = await mailRes.text().catch(() => `HTTP ${mailRes.status}`);
                return { emailStatus: 'FAILED', emailError: errText.slice(0, 300), provider: 'BREVO' };
              }
              return { emailStatus: 'SENT', emailError: '', provider: 'BREVO' };
            }

            return { emailStatus: 'SKIPPED_NO_CONFIG', emailError: 'Chưa cấu hình kênh gửi Email trên server', provider: 'NONE' };
          } catch (mailErr) {
            return { emailStatus: 'FAILED', emailError: String(mailErr?.message || mailErr).slice(0, 300), provider: transport.provider };
          }
        }

        async function resolveRecipientsForTask(task) {
          const emails = new Map();
          if (task.assignee_email && task.assignee_email.includes('@')) {
            emails.set(task.assignee_email.toLowerCase().trim(), {
              email: task.assignee_email.toLowerCase().trim(),
              name: task.assignee_name || task.assignee_email
            });
          } else if (task.site_code) {
            const { rows: siteUsers } = await db.query(env, `
              SELECT email, full_name FROM app_users
              WHERE (status IS NULL OR status != 'LOCKED')
                AND UPPER(COALESCE(assigned_site, '')) = UPPER(?)
            `, [task.site_code]).catch(() => ({ rows: [] }));
            for (const u of (siteUsers || [])) {
              if (u.email && u.email.includes('@')) {
                emails.set(u.email.toLowerCase().trim(), {
                  email: u.email.toLowerCase().trim(),
                  name: repairAtobMojibake(u.full_name) || u.email
                });
              }
            }
          }
          return Array.from(emails.values());
        }

        async function notifyUsersForTask(task, notifType, title, message, recipients, opts = {}) {
          const deliverySummary = { total: 0, sent: 0, skipped: 0, failed: 0 };
          const ts = nowIso();
          const emailCfg = opts.sendEmail === false ? null : await getTaskEmailConfig();
          for (const rec of recipients) {
            if (!rec?.email) continue;
            deliverySummary.total++;
            const mailResult = opts.sendEmail === false
              ? { emailStatus: 'SKIPPED_BY_OPTION', emailError: '' }
              : await sendTaskEmail(rec.email, title, {
                  taskId: task.id,
                  taskCode: task.task_code,
                  siteCode: task.site_code,
                  priority: task.priority,
                  title: task.title,
                  dueAt: task.due_at,
                  description: message || task.description,
                  heading: title,
                  intro: message,
                  recipientName: rec.name,
                  actorName: opts.actorName,
                  actorEmail: opts.actorEmail
                }, emailCfg);

            if (mailResult.emailStatus === 'SENT') deliverySummary.sent++;
            else if (mailResult.emailStatus.startsWith('SKIPPED')) deliverySummary.skipped++;
            else deliverySummary.failed++;

            await db.exec(env, `
              INSERT INTO ops_task_notifications (task_id, recipient_email, notif_type, title, message, is_read, popup_dismissed, email_status, email_error, created_at)
              VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
            `, [
              task.id,
              rec.email.toLowerCase().trim(),
              notifType,
              title.slice(0, 240),
              String(message || '').slice(0, 1000),
              mailResult.emailStatus,
              mailResult.emailError || '',
              ts
            ]);
          }
          return deliverySummary;
        }

        function isTaskManager(caller) {
          if (!caller) return false;
          if (caller.isMaster || caller.user?.role_code === 'ADMIN') return true;
          const p = caller.permissions?.['ops-tasks'];
          return Boolean(p && !p.isRevoked && p.canView !== false && (p.canCreate || p.canEdit));
        }

        function canAccessSingleTask(caller, task) {
          if (!caller || !task) return false;
          if (isTaskManager(caller)) return true;
          const callerEmail = String(caller.user?.email || '').toLowerCase().trim();
          const callerSite = String(caller.user?.assigned_site || '').toUpperCase().trim();
          const assigneeEmail = String(task.assignee_email || '').toLowerCase().trim();
          const creatorEmail = String(task.created_by_email || '').toLowerCase().trim();
          const taskSite = String(task.site_code || '').toUpperCase().trim();
          if (callerEmail && (assigneeEmail === callerEmail || creatorEmail === callerEmail)) return true;
          if (!assigneeEmail && callerSite && callerSite !== 'ALL' && taskSite === callerSite) return true;
          if (callerSite === 'ALL') return true;
          return false;
        }

        await ensureTasksTables();

        // A. GET /api/tasks/assignees - Lấy danh sách nhân sự & site hợp lệ để giao việc
        if (pathname === '/api/tasks/assignees' && request.method === 'GET') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'view', 'Bạn chưa được cấp quyền truy cập Giao Việc & Điều Phối');
          if (!auth.ok) return auth.response;

          const { rows: rawUsers } = await db.query(env, `
            SELECT email, full_name, role_code, assigned_site, status
            FROM app_users
            WHERE status IS NULL OR status != 'LOCKED'
            ORDER BY full_name ASC, email ASC
          `).catch(() => ({ rows: [] }));

          const users = (rawUsers || [])
            .filter(u => u.email)
            .map(u => ({
              email: String(u.email).toLowerCase().trim(),
              full_name: repairAtobMojibake(u.full_name) || u.email,
              role_code: u.role_code || 'NHAN_VIEN',
              assigned_site: String(u.assigned_site || '').toUpperCase()
            }));

          const { rows: dbBranches } = await db.query(env, `SELECT code, name, region FROM branches ORDER BY code ASC`).catch(() => ({ rows: [] }));
          const sites = (dbBranches && dbBranches.length > 0 ? dbBranches : MASTER_14_SITES_FALLBACK).map(s => ({
            code: String(s.code || '').toUpperCase(),
            name: s.name || s.code,
            region: s.region || ''
          }));

          return new Response(JSON.stringify({
            success: true,
            data: { users, sites }
          }), { headers: corsHeaders });
        }

        // B. GET /api/tasks/notifications - Lấy thông báo & danh sách việc cần bật popup khi mở app
        if (pathname === '/api/tasks/notifications' && request.method === 'GET') {
          const caller = await getCallerPermissions(env, request);
          if (!caller || !caller.user || !caller.user.email) {
            return new Response(JSON.stringify({ success: false, error: 'Chưa xác thực người dùng' }), { status: 401, headers: corsHeaders });
          }
          if (caller.user.status === 'LOCKED' || caller.user.role_code === 'UNKNOWN') {
            return new Response(JSON.stringify({ success: true, data: { unreadCount: 0, notifications: [], popupTasks: [] } }), { headers: corsHeaders });
          }
          const taskPerm = caller.permissions?.['ops-tasks'];
          if (!caller.isMaster && (!taskPerm || taskPerm.isRevoked || taskPerm.canView === false)) {
            return new Response(JSON.stringify({ success: true, data: { unreadCount: 0, notifications: [], popupTasks: [] } }), { headers: corsHeaders });
          }

          const callerEmail = String(caller.user.email).toLowerCase().trim();
          const callerSite = String(caller.user.assigned_site || '').toUpperCase().trim();

          const { rows: notifRows } = await db.query(env, `
            SELECT n.*, t.task_code, t.title as task_title, t.site_code, t.priority, t.status as task_status, t.due_at, t.target_tab, t.category
            FROM ops_task_notifications n
            LEFT JOIN ops_tasks t ON t.id = n.task_id
            WHERE LOWER(n.recipient_email) = LOWER(?)
            ORDER BY n.id DESC
            LIMIT 30
          `, [callerEmail]).catch(() => ({ rows: [] }));

          const unreadCount = (notifRows || []).filter(n => Number(n.is_read) === 0).length;

          // Popup tasks: các công việc đang giao cho user này (hoặc toàn site của user) mà chưa hoàn thành / cần chú ý / chưa dismiss popup
          const { rows: candidateTasks } = await db.query(env, `
            SELECT t.*
            FROM ops_tasks t
            WHERE t.status IN ('NEW', 'REVISION_REQUESTED', 'ACKNOWLEDGED', 'IN_PROGRESS')
              AND (
                LOWER(COALESCE(t.assignee_email, '')) = LOWER(?)
                OR (COALESCE(t.assignee_email, '') = '' AND UPPER(t.site_code) = UPPER(?))
              )
            ORDER BY
              CASE t.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END,
              t.due_at ASC,
              t.id DESC
            LIMIT 25
          `, [callerEmail, callerSite || '__NONE__']).catch(() => ({ rows: [] }));

          const nowMs = Date.now();
          const undismissedNotifTaskIds = new Set(
            (notifRows || [])
              .filter(n => Number(n.popup_dismissed) === 0 && ['ASSIGNED', 'REMINDER', 'REVISION'].includes(n.notif_type))
              .map(n => Number(n.task_id))
          );

          const popupTasks = (candidateTasks || []).filter(t => {
            const isOverdue = t.due_at ? (new Date(t.due_at).getTime() < nowMs) : false;
            if (t.status === 'NEW' || t.status === 'REVISION_REQUESTED') return true;
            if (Number(t.require_popup_ack) === 1 && undismissedNotifTaskIds.has(Number(t.id))) return true;
            if (isOverdue && undismissedNotifTaskIds.has(Number(t.id))) return true;
            return false;
          }).map(t => ({
            id: t.id,
            task_code: t.task_code,
            title: t.title,
            description: t.description,
            category: t.category,
            target_tab: t.target_tab,
            priority: t.priority,
            status: t.status,
            site_code: t.site_code,
            due_at: t.due_at,
            created_by_name: t.created_by_name || t.created_by_email,
            require_evidence: Number(t.require_evidence) === 1,
            review_note: t.review_note || '',
            is_overdue: t.due_at ? (new Date(t.due_at).getTime() < nowMs) : false
          }));

          return new Response(JSON.stringify({
            success: true,
            data: {
              unreadCount,
              notifications: notifRows || [],
              popupTasks
            }
          }), { headers: corsHeaders });
        }

        // C. POST /api/tasks/notifications/read - Đánh dấu đã đọc / tắt popup / xác nhận nhận việc
        if (pathname === '/api/tasks/notifications/read' && request.method === 'POST') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'view', 'Bạn không có quyền thao tác thông báo');
          if (!auth.ok) return auth.response;

          const body = await request.json().catch(() => ({}));
          const callerEmail = String(auth.caller.user.email).toLowerCase().trim();
          const action = String(body.action || 'read'); // 'read' | 'dismiss_popup' | 'acknowledge_task'
          const notificationId = body.notification_id ? Number(body.notification_id) : null;
          const taskIds = Array.isArray(body.task_ids) ? body.task_ids.map(Number).filter(n => n > 0) : [];
          const ts = nowIso();

          if (action === 'read') {
            if (notificationId) {
              await db.exec(env, `
                UPDATE ops_task_notifications
                SET is_read = 1, read_at = COALESCE(read_at, ?)
                WHERE id = ? AND LOWER(recipient_email) = LOWER(?)
              `, [ts, notificationId, callerEmail]);
            } else {
              await db.exec(env, `
                UPDATE ops_task_notifications
                SET is_read = 1, read_at = COALESCE(read_at, ?)
                WHERE LOWER(recipient_email) = LOWER(?) AND is_read = 0
              `, [ts, callerEmail]);
            }
          } else if (action === 'dismiss_popup') {
            if (taskIds.length > 0) {
              const limitedIds = taskIds.slice(0, 30);
              const ph = limitedIds.map(() => '?').join(',');
              await db.exec(env, `
                UPDATE ops_task_notifications
                SET popup_dismissed = 1, is_read = 1, read_at = COALESCE(read_at, ?)
                WHERE task_id IN (${ph}) AND LOWER(recipient_email) = LOWER(?)
              `, [ts, ...limitedIds, callerEmail]);
            } else {
              await db.exec(env, `
                UPDATE ops_task_notifications
                SET popup_dismissed = 1
                WHERE LOWER(recipient_email) = LOWER(?) AND popup_dismissed = 0
              `, [callerEmail]);
            }
          } else if (action === 'acknowledge_task' && taskIds.length > 0) {
            await db.withClient(env, async (conn) => {
              for (const tid of taskIds.slice(0, 30)) {
                const task = await conn.queryOne(`SELECT * FROM ops_tasks WHERE id = ?`, [tid]);
                if (task && canAccessSingleTask(auth.caller, task)) {
                  if (task.status === 'NEW') {
                    await conn.exec(`
                      UPDATE ops_tasks
                      SET status = 'ACKNOWLEDGED', acknowledged_at = COALESCE(acknowledged_at, ?), updated_at = ?
                      WHERE id = ?
                    `, [ts, ts, tid]);
                    await conn.exec(`
                      INSERT INTO ops_task_comments (task_id, author_email, author_name, author_role, comment_type, message, created_at)
                      VALUES (?, ?, ?, ?, 'STATUS_CHANGE', ?, ?)
                    `, [tid, callerEmail, auth.caller.user.full_name || callerEmail, auth.caller.user.role_code || 'NHAN_VIEN', 'Đã xác nhận tiếp nhận công việc qua thông báo.', ts]);
                  }
                  await conn.exec(`
                    UPDATE ops_task_notifications
                    SET popup_dismissed = 1, is_read = 1, read_at = COALESCE(read_at, ?)
                    WHERE task_id = ? AND LOWER(recipient_email) = LOWER(?)
                  `, [ts, tid, callerEmail]);
                }
              }
            });
          }

          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        }

        // D. GET /api/tasks/detail - Chi tiết 1 công việc + lịch sử trao đổi + log gửi mail
        if (pathname === '/api/tasks/detail' && request.method === 'GET') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'view', 'Bạn không có quyền xem chi tiết công việc');
          if (!auth.ok) return auth.response;

          const id = Number(searchParams.get('id'));
          if (!id) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu mã ID công việc' }), { status: 400, headers: corsHeaders });
          }

          const detailData = await db.withClient(env, async (conn) => {
            const task = await conn.queryOne(`SELECT * FROM ops_tasks WHERE id = ?`, [id]);
            if (!task) return { status: 404 };
            if (!canAccessSingleTask(auth.caller, task)) return { status: 403 };
            const commentsRes = await conn.query(`SELECT * FROM ops_task_comments WHERE task_id = ? ORDER BY id ASC`, [id]);
            const notifsRes = await conn.query(`SELECT id, recipient_email, notif_type, email_status, email_error, is_read, created_at, read_at FROM ops_task_notifications WHERE task_id = ? ORDER BY id DESC LIMIT 20`, [id]);
            return { status: 200, task, comments: commentsRes.rows || [], notifications: notifsRes.rows || [] };
          });

          if (detailData.status === 404) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy công việc' }), { status: 404, headers: corsHeaders });
          }
          if (detailData.status === 403) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền xem công việc này' }), { status: 403, headers: corsHeaders });
          }
          const { task, comments, notifications } = detailData;

          let checklist = [];
          let evidenceFiles = [];
          try { checklist = task.checklist_json ? JSON.parse(task.checklist_json) : []; } catch (_) {}
          try { evidenceFiles = task.evidence_files_json ? JSON.parse(task.evidence_files_json) : []; } catch (_) {}

          return new Response(JSON.stringify({
            success: true,
            data: {
              task: { ...task, checklist, evidence_files: evidenceFiles },
              comments: comments || [],
              notifications: notifications || []
            }
          }), { headers: corsHeaders });
        }

        // E. GET /api/tasks - Danh sách công việc + KPI tổng hợp + Thống kê theo Site
        if (pathname === '/api/tasks' && request.method === 'GET') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'view', 'Bạn không có quyền xem danh sách công việc');
          if (!auth.ok) return auth.response;

          const caller = auth.caller;
          const callerEmail = String(caller.user.email).toLowerCase().trim();
          const callerSite = String(caller.user.assigned_site || '').toUpperCase().trim();
          const manager = isTaskManager(caller);

          const scope = String(searchParams.get('scope') || (manager ? 'all' : 'assigned_to_me')).toLowerCase();
          const siteFilter = String(searchParams.get('site_code') || '').trim().toUpperCase();
          const statusFilter = String(searchParams.get('status') || '').trim().toUpperCase();
          const categoryFilter = String(searchParams.get('category') || '').trim().toUpperCase();
          const priorityFilter = String(searchParams.get('priority') || '').trim().toUpperCase();
          const keyword = String(searchParams.get('q') || '').trim().toLowerCase();

          let sql = `SELECT id, task_code, batch_code, title, description, category, target_tab, priority, status,
                            site_code, assignee_email, assignee_name, created_by_email, created_by_name, due_at,
                            recurrence, require_evidence, require_popup_ack, checklist_json, linked_doc_code,
                            evidence_notes, review_note, acknowledged_at, submitted_at, completed_at,
                            completed_by_email, last_reminded_at, created_at, updated_at,
                            CASE WHEN evidence_files_json IS NOT NULL AND TRIM(evidence_files_json) NOT IN ('', '[]') THEN 1 ELSE 0 END AS has_evidence_files
                     FROM ops_tasks WHERE 1=1`;
          const params = [];

          if (!manager) {
            // Nhân viên chỉ xem được việc giao cho mình hoặc việc chung của site mình
            sql += ` AND (LOWER(COALESCE(assignee_email, '')) = LOWER(?) OR (COALESCE(assignee_email, '') = '' AND UPPER(site_code) = UPPER(?)) OR LOWER(created_by_email) = LOWER(?))`;
            params.push(callerEmail, callerSite || '__NONE__', callerEmail);
          } else {
            if (scope === 'assigned_to_me') {
              sql += ` AND (LOWER(COALESCE(assignee_email, '')) = LOWER(?) OR (COALESCE(assignee_email, '') = '' AND UPPER(site_code) = UPPER(?)))`;
              params.push(callerEmail, callerSite || '__NONE__');
            } else if (scope === 'created_by_me') {
              sql += ` AND LOWER(created_by_email) = LOWER(?)`;
              params.push(callerEmail);
            }
          }

          if (siteFilter && siteFilter !== 'ALL') {
            sql += ` AND UPPER(site_code) = UPPER(?)`;
            params.push(siteFilter);
          }
          if (categoryFilter && categoryFilter !== 'ALL') {
            sql += ` AND UPPER(category) = UPPER(?)`;
            params.push(categoryFilter);
          }
          if (priorityFilter && priorityFilter !== 'ALL') {
            sql += ` AND UPPER(priority) = UPPER(?)`;
            params.push(priorityFilter);
          }

          sql += ` ORDER BY id DESC LIMIT 400`;
          const { rows: rawTasks } = await db.query(env, sql, params);

          const nowMs = Date.now();
          const enrichedAll = (rawTasks || []).map((t) => {
            const dueMs = t.due_at ? new Date(t.due_at).getTime() : NaN;
            const isOverdue = !isNaN(dueMs) && dueMs < nowMs && !['COMPLETED', 'CANCELLED'].includes(t.status);
            let checklist = [];
            try { checklist = t.checklist_json ? JSON.parse(t.checklist_json) : []; } catch (_) {}
            const lightEvidenceFiles = Number(t.has_evidence_files) === 1
              ? [{ name: 'attached', type: 'file', size: 1 }]
              : [];
            const { has_evidence_files: _omitHasEv, ...restTask } = t;
            return {
              ...restTask,
              checklist,
              evidence_files: lightEvidenceFiles,
              is_overdue: isOverdue,
              require_evidence: Number(t.require_evidence) === 1,
              require_popup_ack: Number(t.require_popup_ack) === 1
            };
          }).filter((t) => {
            if (!keyword) return true;
            return (
              String(t.task_code || '').toLowerCase().includes(keyword) ||
              String(t.title || '').toLowerCase().includes(keyword) ||
              String(t.site_code || '').toLowerCase().includes(keyword) ||
              String(t.assignee_name || t.assignee_email || '').toLowerCase().includes(keyword)
            );
          });

          const summary = {
            total: enrichedAll.length,
            newCount: enrichedAll.filter(t => t.status === 'NEW').length,
            inProgressCount: enrichedAll.filter(t => ['ACKNOWLEDGED', 'IN_PROGRESS', 'REVISION_REQUESTED'].includes(t.status)).length,
            pendingReviewCount: enrichedAll.filter(t => t.status === 'PENDING_REVIEW').length,
            completedCount: enrichedAll.filter(t => t.status === 'COMPLETED').length,
            overdueCount: enrichedAll.filter(t => t.is_overdue).length,
            onTimeRate: 0
          };
          const finishedTasks = enrichedAll.filter(t => t.status === 'COMPLETED');
          if (finishedTasks.length > 0) {
            const onTime = finishedTasks.filter(t => {
              if (!t.due_at || !t.completed_at) return true;
              return new Date(t.completed_at).getTime() <= new Date(t.due_at).getTime();
            }).length;
            summary.onTimeRate = Math.round((onTime / finishedTasks.length) * 100);
          }

          // Thống kê tuân thủ theo từng Site (Giai đoạn 2 Analytics)
          const siteStatMap = new Map();
          for (const t of enrichedAll) {
            const sc = String(t.site_code || 'KHAC').toUpperCase();
            if (!siteStatMap.has(sc)) {
              siteStatMap.set(sc, { site_code: sc, total: 0, completed: 0, pending_review: 0, active: 0, overdue: 0, completion_rate: 0 });
            }
            const st = siteStatMap.get(sc);
            if (t.status !== 'CANCELLED') {
              st.total++;
              if (t.status === 'COMPLETED') st.completed++;
              else if (t.status === 'PENDING_REVIEW') st.pending_review++;
              else st.active++;
              if (t.is_overdue) st.overdue++;
            }
          }
          const siteStats = Array.from(siteStatMap.values())
            .map(s => ({ ...s, completion_rate: s.total > 0 ? Math.round((s.completed / s.total) * 100) : 0 }))
            .sort((a, b) => a.site_code.localeCompare(b.site_code));

          const filteredTasks = enrichedAll.filter((t) => {
            if (!statusFilter || statusFilter === 'ALL') return true;
            if (statusFilter === 'OVERDUE') return t.is_overdue;
            if (statusFilter === 'ACTIVE') return ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'REVISION_REQUESTED'].includes(t.status);
            return t.status === statusFilter;
          });

          return new Response(JSON.stringify({
            success: true,
            data: {
              tasks: filteredTasks,
              summary,
              siteStats,
              canManage: manager
            }
          }), { headers: corsHeaders });
        }

        // F. POST /api/tasks - Tạo & giao việc mới (hỗ trợ giao 1 người, 1 site hoặc broadcast nhiều site)
        if (pathname === '/api/tasks' && request.method === 'POST') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'create', 'Bạn không có quyền giao việc xuống site');
          if (!auth.ok) return auth.response;

          const body = await request.json().catch(() => ({}));
          const title = String(body.title || '').trim();
          const description = String(body.description || '').trim();
          const category = VALID_CATEGORIES.has(String(body.category || '').toUpperCase()) ? String(body.category).toUpperCase() : 'OTHER';
          const priority = VALID_PRIORITIES.has(String(body.priority || '').toUpperCase()) ? String(body.priority).toUpperCase() : 'NORMAL';
          const recurrence = VALID_RECURRENCES.has(String(body.recurrence || '').toUpperCase()) ? String(body.recurrence).toUpperCase() : 'NONE';
          const targetTab = String(body.target_tab || '').trim().slice(0, 64);
          const dueAt = String(body.due_at || '').trim();
          const requireEvidence = body.require_evidence ? 1 : 0;
          const requirePopupAck = body.require_popup_ack !== false ? 1 : 0;
          const sendEmail = body.send_email !== false;
          const checklist = sanitizeChecklist(body.checklist);
          const checklistJson = JSON.stringify(checklist);

          if (!title || title.length < 3) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập tiêu đề công việc (ít nhất 3 ký tự)' }), { status: 400, headers: corsHeaders });
          }

          const targetMode = String(body.target_mode || 'SINGLE').toUpperCase(); // SINGLE | SITES | ALL_SITES
          let targets = [];

          if (targetMode === 'ALL_SITES') {
            const { rows: dbBranches } = await db.query(env, `SELECT code FROM branches ORDER BY code ASC`).catch(() => ({ rows: [] }));
            const allSites = (dbBranches && dbBranches.length > 0 ? dbBranches : MASTER_14_SITES_FALLBACK).map(s => String(s.code || '').toUpperCase()).filter(c => c && c !== 'ALL');
            targets = allSites.map(sc => ({ site_code: sc, assignee_email: '', assignee_name: `Nhân sự Site ${sc}` }));
          } else if (targetMode === 'SITES') {
            const rawSites = Array.isArray(body.target_sites) ? body.target_sites : [];
            const uniqueSites = [...new Set(rawSites.map(s => String(s || '').toUpperCase().trim()).filter(c => c && c !== 'ALL'))].slice(0, 25);
            if (uniqueSites.length === 0) {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn ít nhất 1 site nhận việc' }), { status: 400, headers: corsHeaders });
            }
            targets = uniqueSites.map(sc => ({ site_code: sc, assignee_email: '', assignee_name: `Nhân sự Site ${sc}` }));
          } else {
            const assigneeEmail = String(body.assignee_email || '').toLowerCase().trim();
            let siteCode = String(body.site_code || '').toUpperCase().trim();
            let assigneeName = String(body.assignee_name || '').trim();

            if (assigneeEmail) {
              const userRow = await db.queryOne(env, `SELECT email, full_name, assigned_site FROM app_users WHERE LOWER(email) = LOWER(?) LIMIT 1`, [assigneeEmail]).catch(() => null);
              if (userRow) {
                assigneeName = repairAtobMojibake(userRow.full_name) || assigneeName || assigneeEmail;
                if (!siteCode || siteCode === 'ALL') {
                  siteCode = String(userRow.assigned_site || 'K001').toUpperCase();
                }
              }
            }
            if (!siteCode || siteCode === 'ALL') siteCode = 'K001';
            targets = [{ site_code: siteCode, assignee_email: assigneeEmail, assignee_name: assigneeName || (assigneeEmail || `Nhân sự Site ${siteCode}`) }];
          }

          const creatorEmail = String(auth.caller.user.email).toLowerCase().trim();
          const creatorName = repairAtobMojibake(auth.caller.user.full_name) || creatorEmail;
          const ts = nowIso();
          const pad = (n) => String(n).padStart(2, '0');
          const d = new Date();
          const dateSlug = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
          const randSlug = () => Math.random().toString(36).substring(2, 6).toUpperCase();
          const batchCode = targets.length > 1 ? `BATCH-${dateSlug}-${randSlug()}` : '';

          const createdTasks = [];
          await db.withTransaction(env, async (tx) => {
            for (const tgt of targets) {
              const taskCode = `TASK-${dateSlug}-${randSlug()}`;
              const ins = await tx.exec({
                d1: `INSERT INTO ops_tasks (task_code, batch_code, title, description, category, target_tab, priority, status, site_code, assignee_email, assignee_name, created_by_email, created_by_name, due_at, recurrence, require_evidence, require_popup_ack, checklist_json, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                pg: `INSERT INTO ops_tasks (task_code, batch_code, title, description, category, target_tab, priority, status, site_code, assignee_email, assignee_name, created_by_email, created_by_name, due_at, recurrence, require_evidence, require_popup_ack, checklist_json, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
              }, [
                taskCode, batchCode, title, description, category, targetTab, priority,
                tgt.site_code, tgt.assignee_email, tgt.assignee_name,
                creatorEmail, creatorName, dueAt, recurrence,
                requireEvidence, requirePopupAck, checklistJson, ts, ts
              ]);
              const newId = ins.lastRowId || ins.rows?.[0]?.id;
              const taskObj = {
                id: newId,
                task_code: taskCode,
                batch_code: batchCode,
                title,
                description,
                category,
                target_tab: targetTab,
                priority,
                status: 'NEW',
                site_code: tgt.site_code,
                assignee_email: tgt.assignee_email,
                assignee_name: tgt.assignee_name,
                created_by_email: creatorEmail,
                created_by_name: creatorName,
                due_at: dueAt,
                recurrence,
                require_evidence: requireEvidence,
                require_popup_ack: requirePopupAck
              };
              createdTasks.push(taskObj);

              await tx.exec(`
                INSERT INTO ops_task_comments (task_id, author_email, author_name, author_role, comment_type, message, created_at)
                VALUES (?, ?, ?, ?, 'STATUS_CHANGE', ?, ?)
              `, [newId, creatorEmail, creatorName, auth.caller.user.role_code || 'ADMIN', `Đã giao công việc [${taskCode}] tới ${tgt.assignee_name} (${tgt.site_code}).`, ts]);
            }
          });

          const emailCfg = await getTaskEmailConfig();
          const shouldSendAssignEmail = sendEmail && emailCfg.notify_on_assign;
          const totalMail = { total: 0, sent: 0, skipped: 0, failed: 0 };
          for (const taskObj of createdTasks) {
            const recipients = await resolveRecipientsForTask(taskObj);
            const mailStat = await notifyUsersForTask(
              taskObj,
              'ASSIGNED',
              `Giao việc mới (${taskObj.site_code}): ${taskObj.title}`,
              `${creatorName} đã giao cho bạn công việc "${taskObj.title}"${taskObj.due_at ? ` (Hạn: ${taskObj.due_at.replace('T', ' ')})` : ''}.`,
              recipients,
              { sendEmail: shouldSendAssignEmail, actorName: creatorName, actorEmail: creatorEmail }
            );
            totalMail.total += mailStat.total;
            totalMail.sent += mailStat.sent;
            totalMail.skipped += mailStat.skipped;
            totalMail.failed += mailStat.failed;
          }

          await writeAuditLog(env, request, {
            action: 'CREATE',
            entityType: 'OPS_TASK',
            entityId: String(createdTasks[0]?.id || ''),
            docCode: batchCode || createdTasks[0]?.task_code || '',
            siteCode: createdTasks.length === 1 ? createdTasks[0].site_code : 'MULTI',
            summary: `Giao ${createdTasks.length} công việc: ${title}`,
            newData: { count: createdTasks.length, taskCodes: createdTasks.map(t => t.task_code) }
          });

          return new Response(JSON.stringify({
            success: true,
            message: createdTasks.length > 1
              ? `Đã giao ${createdTasks.length} công việc xuống các site thành công!`
              : `Đã giao công việc ${createdTasks[0].task_code} thành công!`,
            data: {
              tasks: createdTasks,
              emailSummary: totalMail
            }
          }), { headers: corsHeaders });
        }

        // G. PUT /api/tasks - Cập nhật trạng thái, nộp kết quả minh chứng, duyệt hoặc yêu cầu làm lại
        if (pathname === '/api/tasks' && request.method === 'PUT') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'view', 'Bạn không có quyền thao tác công việc');
          if (!auth.ok) return auth.response;

          const body = await request.json().catch(() => ({}));
          const taskId = Number(body.id);
          if (!taskId) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu ID công việc' }), { status: 400, headers: corsHeaders });
          }

          const existing = await db.queryOne(env, `SELECT * FROM ops_tasks WHERE id = ?`, [taskId]);
          if (!existing) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy công việc' }), { status: 404, headers: corsHeaders });
          }
          if (!canAccessSingleTask(auth.caller, existing)) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền cập nhật công việc này' }), { status: 403, headers: corsHeaders });
          }

          const manager = isTaskManager(auth.caller);
          const callerEmail = String(auth.caller.user.email).toLowerCase().trim();
          const callerName = repairAtobMojibake(auth.caller.user.full_name) || callerEmail;
          const callerRole = auth.caller.user.role_code || 'NHAN_VIEN';
          const nextStatus = body.status ? String(body.status).toUpperCase().trim() : existing.status;

          if (!VALID_STATUSES.has(nextStatus)) {
            return new Response(JSON.stringify({ success: false, error: 'Trạng thái công việc không hợp lệ' }), { status: 400, headers: corsHeaders });
          }

          const managerOnlyStatuses = new Set(['COMPLETED', 'REVISION_REQUESTED', 'CANCELLED']);
          const isEditingMetadata = Boolean(body.edit_metadata);
          if ((managerOnlyStatuses.has(nextStatus) && nextStatus !== existing.status) || isEditingMetadata) {
            if (!manager) {
              return new Response(JSON.stringify({ success: false, error: 'Chỉ quản lý hoặc người được cấp quyền Sửa mới được duyệt / yêu cầu làm lại / chỉnh sửa thông tin công việc' }), { status: 403, headers: corsHeaders });
            }
          }

          const ts = nowIso();
          const linkedDocCode = body.linked_doc_code !== undefined ? String(body.linked_doc_code || '').trim().slice(0, 100) : (existing.linked_doc_code || '');
          const evidenceNotes = body.evidence_notes !== undefined ? String(body.evidence_notes || '').trim().slice(0, 2000) : (existing.evidence_notes || '');
          const reviewNote = body.review_note !== undefined ? String(body.review_note || '').trim().slice(0, 1000) : (existing.review_note || '');

          let evidenceFilesJson = existing.evidence_files_json || '[]';
          if (body.evidence_files !== undefined) {
            const cleanFiles = sanitizeFilesArray(body.evidence_files);
            evidenceFilesJson = JSON.stringify(cleanFiles);
          }
          let parsedFiles = [];
          try { parsedFiles = JSON.parse(evidenceFilesJson || '[]'); } catch (_) {}

          let checklistJson = existing.checklist_json || '[]';
          if (body.checklist !== undefined) {
            checklistJson = JSON.stringify(sanitizeChecklist(body.checklist));
          }

          if (nextStatus === 'PENDING_REVIEW' && Number(existing.require_evidence) === 1) {
            const hasEvidence = Boolean(evidenceNotes || linkedDocCode || (Array.isArray(parsedFiles) && parsedFiles.length > 0));
            if (!hasEvidence) {
              return new Response(JSON.stringify({ success: false, error: 'Công việc này yêu cầu đính kèm minh chứng, mã phiếu hoặc ghi chú kết quả trước khi nộp duyệt' }), { status: 400, headers: corsHeaders });
            }
          }

          if (nextStatus === 'REVISION_REQUESTED' && !reviewNote) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập lý do yêu cầu làm lại' }), { status: 400, headers: corsHeaders });
          }

          const nextTitle = isEditingMetadata && body.title ? String(body.title).trim() : existing.title;
          const nextDesc = isEditingMetadata && body.description !== undefined ? String(body.description).trim() : existing.description;
          const nextPriority = isEditingMetadata && VALID_PRIORITIES.has(String(body.priority || '').toUpperCase()) ? String(body.priority).toUpperCase() : existing.priority;
          const nextDueAt = isEditingMetadata && body.due_at !== undefined ? String(body.due_at).trim() : existing.due_at;
          const nextTargetTab = isEditingMetadata && body.target_tab !== undefined ? String(body.target_tab).trim() : existing.target_tab;

          const acknowledgedAt = (nextStatus === 'ACKNOWLEDGED' || nextStatus === 'IN_PROGRESS' || nextStatus === 'PENDING_REVIEW')
            ? (existing.acknowledged_at || ts) : existing.acknowledged_at;
          const submittedAt = nextStatus === 'PENDING_REVIEW' ? ts : existing.submitted_at;
          const completedAt = nextStatus === 'COMPLETED' ? ts : existing.completed_at;
          const completedByEmail = nextStatus === 'COMPLETED' ? callerEmail : existing.completed_by_email;

          const statusLabels = {
            NEW: 'Mới giao',
            ACKNOWLEDGED: 'Đã tiếp nhận',
            IN_PROGRESS: 'Đang thực hiện',
            PENDING_REVIEW: 'Đã nộp chờ duyệt',
            COMPLETED: 'Đã nghiệm thu hoàn thành',
            REVISION_REQUESTED: 'Yêu cầu làm lại',
            CANCELLED: 'Đã hủy'
          };

          await db.withClient(env, async (conn) => {
            await conn.exec(`
              UPDATE ops_tasks
              SET title = ?, description = ?, priority = ?, due_at = ?, target_tab = ?,
                  status = ?, linked_doc_code = ?, evidence_notes = ?, evidence_files_json = ?,
                  checklist_json = ?, review_note = ?,
                  acknowledged_at = ?, submitted_at = ?, completed_at = ?, completed_by_email = ?,
                  updated_at = ?
              WHERE id = ?
            `, [
              nextTitle, nextDesc, nextPriority, nextDueAt, nextTargetTab,
              nextStatus, linkedDocCode, evidenceNotes, evidenceFilesJson,
              checklistJson, reviewNote,
              acknowledgedAt, submittedAt, completedAt, completedByEmail,
              ts, taskId
            ]);

            if (nextStatus !== existing.status) {
              const logMsg = nextStatus === 'REVISION_REQUESTED'
                ? `Yêu cầu làm lại: ${reviewNote}`
                : (nextStatus === 'PENDING_REVIEW'
                  ? `Đã nộp kết quả chờ duyệt${linkedDocCode ? ` (Mã phiếu: ${linkedDocCode})` : ''}. ${evidenceNotes || ''}`.trim()
                  : `Chuyển trạng thái sang [${statusLabels[nextStatus] || nextStatus}].`);

              await conn.exec(`
                INSERT INTO ops_task_comments (task_id, author_email, author_name, author_role, comment_type, message, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
              `, [taskId, callerEmail, callerName, callerRole, nextStatus === 'REVISION_REQUESTED' ? 'REVISION' : 'STATUS_CHANGE', logMsg, ts]);
            }
          });

          // Trigger Notifications & Emails asynchronously (ctx.waitUntil) so PUT /api/tasks responds instantly
          const updatedTask = { ...existing, title: nextTitle, description: nextDesc, priority: nextPriority, due_at: nextDueAt, status: nextStatus };
          const runBackgroundNotifications = async () => {
            try {
              const emailCfg = await getTaskEmailConfig();
              if (nextStatus === 'PENDING_REVIEW' && existing.status !== 'PENDING_REVIEW') {
                if (existing.created_by_email && existing.created_by_email.toLowerCase() !== callerEmail) {
                  await notifyUsersForTask(
                    updatedTask,
                    'SUBMITTED',
                    `${existing.site_code} đã nộp kết quả: ${nextTitle}`,
                    `${callerName} đã nộp báo cáo hoàn thành công việc "${nextTitle}" để bạn kiểm tra & nghiệm thu.`,
                    [{ email: existing.created_by_email, name: existing.created_by_name || existing.created_by_email }],
                    { sendEmail: emailCfg.notify_on_submit, actorName: callerName, actorEmail: callerEmail }
                  );
                }
              } else if (nextStatus === 'REVISION_REQUESTED' && existing.status !== 'REVISION_REQUESTED') {
                const recipients = await resolveRecipientsForTask(updatedTask);
                await notifyUsersForTask(
                  updatedTask,
                  'REVISION',
                  `Cần làm lại (${existing.site_code}): ${nextTitle}`,
                  `${callerName} yêu cầu chỉnh sửa công việc "${nextTitle}". Lý do: ${reviewNote}`,
                  recipients,
                  { sendEmail: emailCfg.notify_on_revision, actorName: callerName, actorEmail: callerEmail }
                );
              } else if (nextStatus === 'COMPLETED' && existing.status !== 'COMPLETED') {
                const recipients = await resolveRecipientsForTask(updatedTask);
                await notifyUsersForTask(
                  updatedTask,
                  'APPROVED',
                  `Đã nghiệm thu (${existing.site_code}): ${nextTitle}`,
                  `${callerName} đã duyệt hoàn thành công việc "${nextTitle}".`,
                  recipients.filter(r => r.email !== callerEmail),
                  { sendEmail: emailCfg.notify_on_approved, actorName: callerName, actorEmail: callerEmail }
                );
              } else if (nextStatus !== existing.status && emailCfg.notify_on_status_change) {
                const targetList = [];
                if (existing.created_by_email && existing.created_by_email.toLowerCase() !== callerEmail) {
                  targetList.push({ email: existing.created_by_email.toLowerCase(), name: existing.created_by_name || existing.created_by_email });
                }
                const assignedList = await resolveRecipientsForTask(updatedTask);
                for (const r of assignedList) {
                  if (r.email && r.email !== callerEmail && !targetList.some(x => x.email === r.email)) {
                    targetList.push(r);
                  }
                }
                if (targetList.length > 0) {
                  await notifyUsersForTask(
                    updatedTask,
                    'STATUS_CHANGE',
                    `Cập nhật tiến độ (${existing.site_code}): ${nextTitle}`,
                    `${callerName} đã chuyển công việc "${nextTitle}" sang trạng thái "${statusLabels[nextStatus] || nextStatus}".`,
                    targetList,
                    { sendEmail: true, actorName: callerName, actorEmail: callerEmail }
                  );
                }
              }
            } catch (notifErr) {
              console.warn('[Tasks] Background notification error:', notifErr?.message || notifErr);
            }
          };

          let spawnedNextTask = null;
          if (nextStatus === 'COMPLETED' && existing.status !== 'COMPLETED' && existing.recurrence && existing.recurrence !== 'NONE') {
            const pad = (n) => String(n).padStart(2, '0');
            const d = new Date();
            const dateSlug = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
            const nextCode = `TASK-${dateSlug}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
            const nextDue = computeNextDueAt(existing.due_at || ts, existing.recurrence);
            const resetChecklist = (() => {
              try {
                const arr = JSON.parse(existing.checklist_json || '[]');
                return JSON.stringify(arr.map(x => ({ text: x.text, done: false })));
              } catch (_) { return '[]'; }
            })();
            const nextIns = await db.exec(env, {
              d1: `INSERT INTO ops_tasks (task_code, batch_code, title, description, category, target_tab, priority, status, site_code, assignee_email, assignee_name, created_by_email, created_by_name, due_at, recurrence, require_evidence, require_popup_ack, checklist_json, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              pg: `INSERT INTO ops_tasks (task_code, batch_code, title, description, category, target_tab, priority, status, site_code, assignee_email, assignee_name, created_by_email, created_by_name, due_at, recurrence, require_evidence, require_popup_ack, checklist_json, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
            }, [
              nextCode, existing.batch_code || '', nextTitle, nextDesc, existing.category, existing.target_tab,
              existing.priority, existing.site_code, existing.assignee_email || '', existing.assignee_name || '',
              existing.created_by_email, existing.created_by_name || '', nextDue, existing.recurrence,
              Number(existing.require_evidence) === 1 ? 1 : 0, Number(existing.require_popup_ack) === 1 ? 1 : 0,
              resetChecklist, ts, ts
            ]);
            const nextId = nextIns.lastRowId || nextIns.rows?.[0]?.id;
            if (nextId) {
              spawnedNextTask = { id: nextId, task_code: nextCode, title: nextTitle, site_code: existing.site_code, due_at: nextDue };
              await db.exec(env, `
                INSERT INTO ops_task_comments (task_id, author_email, author_name, author_role, comment_type, message, created_at)
                VALUES (?, ?, ?, ?, 'STATUS_CHANGE', ?, ?)
              `, [nextId, callerEmail, callerName, callerRole, `Tự động tạo chu kỳ định kỳ (${existing.recurrence}) từ ${existing.task_code}.`, ts]);
              const spawnNotify = async () => {
                try {
                  const recipients = await resolveRecipientsForTask(updatedTask);
                  await notifyUsersForTask(
                    { ...updatedTask, id: nextId, task_code: nextCode, due_at: nextDue },
                    'ASSIGNED',
                    `[A.Kitchen] Chu kỳ định kỳ mới (${existing.site_code}): ${nextTitle}`,
                    `Hệ thống tự động tạo công việc chu kỳ tiếp theo từ ${existing.task_code}.`,
                    recipients,
                    { sendEmail: false, actorName: callerName, actorEmail: callerEmail }
                  );
                } catch (_) {}
              };
              if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(spawnNotify());
              else await spawnNotify();
            }
          }

          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(runBackgroundNotifications());
          } else {
            await runBackgroundNotifications();
          }

          if (spawnedNextTask) {
            return new Response(JSON.stringify({
              success: true,
              message: `Đã cập nhật công việc [${existing.task_code}] thành công!`,
              data: { nextTask: spawnedNextTask }
            }), { headers: corsHeaders });
          }

          return new Response(JSON.stringify({
            success: true,
            message: `Đã cập nhật công việc [${existing.task_code}] thành công!`
          }), { headers: corsHeaders });
        }

        // H. POST /api/tasks/comment - Bình luận trao đổi trong task
        if (pathname === '/api/tasks/comment' && request.method === 'POST') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'view', 'Bạn không có quyền bình luận công việc');
          if (!auth.ok) return auth.response;

          const body = await request.json().catch(() => ({}));
          const taskId = Number(body.task_id);
          const message = String(body.message || '').trim().slice(0, 2000);
          if (!taskId || !message) {
            return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập nội dung trao đổi' }), { status: 400, headers: corsHeaders });
          }

          const task = await db.queryOne(env, `SELECT * FROM ops_tasks WHERE id = ?`, [taskId]);
          if (!task) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy công việc' }), { status: 404, headers: corsHeaders });
          }
          if (!canAccessSingleTask(auth.caller, task)) {
            return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền trao đổi trong công việc này' }), { status: 403, headers: corsHeaders });
          }

          const callerEmail = String(auth.caller.user.email).toLowerCase().trim();
          const callerName = repairAtobMojibake(auth.caller.user.full_name) || callerEmail;
          const callerRole = auth.caller.user.role_code || 'NHAN_VIEN';
          const ts = nowIso();

          await db.exec(env, `
            INSERT INTO ops_task_comments (task_id, author_email, author_name, author_role, comment_type, message, created_at)
            VALUES (?, ?, ?, ?, 'COMMENT', ?, ?)
          `, [taskId, callerEmail, callerName, callerRole, message, ts]);

          // Notify counterpart in-app
          const recipients = await resolveRecipientsForTask(task);
          if (task.created_by_email && task.created_by_email.toLowerCase() !== callerEmail) {
            recipients.push({ email: task.created_by_email.toLowerCase(), name: task.created_by_name || task.created_by_email });
          }
          const uniqueRecs = [];
          const seen = new Set([callerEmail]);
          for (const r of recipients) {
            const em = String(r.email || '').toLowerCase();
            if (em && !seen.has(em)) {
              seen.add(em);
              uniqueRecs.push(r);
            }
          }
          await notifyUsersForTask(
            task,
            'COMMENT',
            `Trao đổi mới (${task.task_code}): ${task.title}`,
            `${callerName}: ${message}`,
            uniqueRecs,
            { sendEmail: false, actorName: callerName, actorEmail: callerEmail }
          );

          return new Response(JSON.stringify({ success: true, message: 'Đã gửi bình luận' }), { headers: corsHeaders });
        }

        // I. POST /api/tasks/remind - Gửi mail & kích hoạt lại popup nhắc việc
        if (pathname === '/api/tasks/remind' && request.method === 'POST') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', ['create', 'edit'], 'Bạn không có quyền gửi nhắc việc');
          if (!auth.ok) return auth.response;

          const body = await request.json().catch(() => ({}));
          const taskId = Number(body.task_id);
          const customNote = String(body.note || '').trim().slice(0, 500);
          if (!taskId) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu ID công việc' }), { status: 400, headers: corsHeaders });
          }

          const task = await db.queryOne(env, `SELECT * FROM ops_tasks WHERE id = ?`, [taskId]);
          if (!task) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy công việc' }), { status: 404, headers: corsHeaders });
          }

          const callerEmail = String(auth.caller.user.email).toLowerCase().trim();
          const callerName = repairAtobMojibake(auth.caller.user.full_name) || callerEmail;
          const ts = nowIso();

          await db.exec(env, `UPDATE ops_tasks SET last_reminded_at = ?, require_popup_ack = 1, updated_at = ? WHERE id = ?`, [ts, ts, taskId]);
          await db.exec(env, `
            INSERT INTO ops_task_comments (task_id, author_email, author_name, author_role, comment_type, message, created_at)
            VALUES (?, ?, ?, ?, 'REMINDER', ?, ?)
          `, [taskId, callerEmail, callerName, auth.caller.user.role_code || 'ADMIN', customNote ? `Đã gửi nhắc việc: ${customNote}` : 'Đã gửi thông báo nhắc hoàn thành công việc (Email & Popup).', ts]);

          const emailCfg = await getTaskEmailConfig();
          const recipients = await resolveRecipientsForTask(task);
          const mailStat = await notifyUsersForTask(
            task,
            'REMINDER',
            `Nhắc việc (${task.site_code}): ${task.title}`,
            customNote || `${callerName} nhắc bạn xử lý công việc "${task.title}"${task.due_at ? ` (Hạn: ${task.due_at.replace('T', ' ')})` : ''}.`,
            recipients,
            { sendEmail: emailCfg.notify_on_remind, actorName: callerName, actorEmail: callerEmail }
          );

          return new Response(JSON.stringify({
            success: true,
            message: `Đã gửi nhắc việc (Email gửi thành công: ${mailStat.sent}/${mailStat.total}, Popup bật lại khi user mở app).`,
            data: { emailSummary: mailStat }
          }), { headers: corsHeaders });
        }

        // J. DELETE /api/tasks - Xóa công việc (chỉ người có quyền Xóa hoặc Admin)
        if (pathname === '/api/tasks' && request.method === 'DELETE') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', 'delete', 'Bạn không có quyền xóa công việc');
          if (!auth.ok) return auth.response;

          const id = Number(searchParams.get('id'));
          if (!id) {
            return new Response(JSON.stringify({ success: false, error: 'Thiếu ID công việc' }), { status: 400, headers: corsHeaders });
          }

          const existing = await db.queryOne(env, `SELECT * FROM ops_tasks WHERE id = ?`, [id]);
          if (!existing) {
            return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy công việc' }), { status: 404, headers: corsHeaders });
          }

          await db.withTransaction(env, async (tx) => {
            await tx.exec(`DELETE FROM ops_task_comments WHERE task_id = ?`, [id]);
            await tx.exec(`DELETE FROM ops_task_notifications WHERE task_id = ?`, [id]);
            await tx.exec(`DELETE FROM ops_tasks WHERE id = ?`, [id]);
          });

          await writeAuditLog(env, request, {
            action: 'DELETE',
            entityType: 'OPS_TASK',
            entityId: String(id),
            docCode: existing.task_code,
            siteCode: existing.site_code,
            summary: `Xóa công việc ${existing.task_code}: ${existing.title}`,
            oldData: existing
          });

          return new Response(JSON.stringify({
            success: true,
            message: `Đã xóa công việc ${existing.task_code}`
          }), { headers: corsHeaders });
        }

        // K. GET /api/tasks/email-config - Đọc cấu hình gửi email & trạng thái kênh gửi trên server
        if (pathname === '/api/tasks/email-config' && request.method === 'GET') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', ['create', 'edit'], 'Chỉ quản lý mới có quyền xem cấu hình Email');
          if (!auth.ok) return auth.response;

          const config = await getTaskEmailConfig();
          const transport = getMailTransportStatus();
          return new Response(JSON.stringify({
            success: true,
            data: { config, transport }
          }), { headers: corsHeaders });
        }

        // L. PUT /api/tasks/email-config - Lưu cấu hình gửi email cho phân hệ Giao Việc
        if (pathname === '/api/tasks/email-config' && request.method === 'PUT') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', ['create', 'edit'], 'Chỉ quản lý mới có quyền cập nhật cấu hình Email');
          if (!auth.ok) return auth.response;

          const body = await request.json().catch(() => ({}));
          const enabled = body.enabled !== false ? 1 : 0;
          const senderName = String(body.sender_name || 'A.Kitchen Ops').replace(/[\r\n<>"]/g, '').trim().slice(0, 80) || 'A.Kitchen Ops';
          const senderEmail = String(body.sender_email || '').trim().toLowerCase().slice(0, 120);
          const replyToEmail = String(body.reply_to_email || '').trim().toLowerCase().slice(0, 120);
          const defaultCcList = parseEmailList(body.default_cc_emails || '');
          const defaultCcEmails = defaultCcList.join(', ');
          const subjectPrefix = String(body.subject_prefix || '[A.Kitchen]').replace(/[\r\n]/g, '').trim().slice(0, 40);
          const rawUrl = String(body.app_public_url || 'https://ops.akitchen.site').trim().replace(/\/+$/, '');

          if (senderEmail && !EMAIL_RE.test(senderEmail)) {
            return new Response(JSON.stringify({ success: false, error: 'Địa chỉ Email người gửi (From) không hợp lệ' }), { status: 400, headers: corsHeaders });
          }
          if (replyToEmail && !EMAIL_RE.test(replyToEmail)) {
            return new Response(JSON.stringify({ success: false, error: 'Địa chỉ Email nhận phản hồi (Reply-To) không hợp lệ' }), { status: 400, headers: corsHeaders });
          }
          if (rawUrl && !/^https?:\/\/[^\s"'<>]+$/i.test(rawUrl)) {
            return new Response(JSON.stringify({ success: false, error: 'Đường dẫn Webapp phải bắt đầu bằng https:// hoặc http://' }), { status: 400, headers: corsHeaders });
          }

          const notifyOnAssign = body.notify_on_assign !== false ? 1 : 0;
          const notifyOnStatusChange = body.notify_on_status_change ? 1 : 0;
          const notifyOnSubmit = body.notify_on_submit !== false ? 1 : 0;
          const notifyOnRevision = body.notify_on_revision !== false ? 1 : 0;
          const notifyOnApproved = body.notify_on_approved ? 1 : 0;
          const notifyOnRemind = body.notify_on_remind !== false ? 1 : 0;
          const updatedBy = String(auth.caller.user.email || '').toLowerCase().trim();
          const ts = nowIso();

          const existingCfg = await db.queryOne(env, `SELECT id FROM ops_task_email_config WHERE id = 1`).catch(() => null);
          if (existingCfg) {
            await db.exec(env, `
              UPDATE ops_task_email_config
              SET enabled = ?, sender_name = ?, sender_email = ?, reply_to_email = ?,
                  default_cc_emails = ?, subject_prefix = ?, app_public_url = ?,
                  notify_on_assign = ?, notify_on_status_change = ?, notify_on_submit = ?,
                  notify_on_revision = ?, notify_on_approved = ?, notify_on_remind = ?,
                  updated_by = ?, updated_at = ?
              WHERE id = 1
            `, [
              enabled, senderName, senderEmail, replyToEmail,
              defaultCcEmails, subjectPrefix, rawUrl || 'https://ops.akitchen.site',
              notifyOnAssign, notifyOnStatusChange, notifyOnSubmit,
              notifyOnRevision, notifyOnApproved, notifyOnRemind,
              updatedBy, ts
            ]);
          } else {
            await db.exec(env, `
              INSERT INTO ops_task_email_config (
                id, enabled, sender_name, sender_email, reply_to_email,
                default_cc_emails, subject_prefix, app_public_url,
                notify_on_assign, notify_on_status_change, notify_on_submit,
                notify_on_revision, notify_on_approved, notify_on_remind,
                updated_by, updated_at
              ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
              enabled, senderName, senderEmail, replyToEmail,
              defaultCcEmails, subjectPrefix, rawUrl || 'https://ops.akitchen.site',
              notifyOnAssign, notifyOnStatusChange, notifyOnSubmit,
              notifyOnRevision, notifyOnApproved, notifyOnRemind,
              updatedBy, ts
            ]);
          }

          const config = await getTaskEmailConfig();
          const transport = getMailTransportStatus();
          return new Response(JSON.stringify({
            success: true,
            message: 'Đã lưu cấu hình gửi Email công việc!',
            data: { config, transport }
          }), { headers: corsHeaders });
        }

        // M. POST /api/tasks/email-test - Gửi thử 1 email kiểm tra bằng cấu hình hiện tại
        if (pathname === '/api/tasks/email-test' && request.method === 'POST') {
          const auth = await requireCallerPermission(env, request, 'ops-tasks', ['create', 'edit'], 'Chỉ quản lý mới có quyền gửi Email kiểm tra');
          if (!auth.ok) return auth.response;

          const body = await request.json().catch(() => ({}));
          const targetEmail = String(body.recipient_email || auth.caller.user.email || '').trim().toLowerCase();
          if (!EMAIL_RE.test(targetEmail)) {
            return new Response(JSON.stringify({ success: false, error: 'Địa chỉ email nhận thử nghiệm không hợp lệ' }), { status: 400, headers: corsHeaders });
          }

          const cfg = await getTaskEmailConfig();
          const actorName = repairAtobMojibake(auth.caller.user.full_name) || auth.caller.user.email;
          const resMail = await sendTaskEmail(targetEmail, 'Kiểm tra kết nối gửi Email tự động', {
            forceTest: true,
            taskCode: 'TEST-MAIL',
            siteCode: 'ALL',
            priority: 'NORMAL',
            title: 'Email kiểm tra từ phân hệ Giao Việc & Điều Phối',
            heading: 'Kiểm tra kết nối gửi Email thành công',
            intro: 'Đây là email thử nghiệm xác nhận cấu hình gửi thông báo giao việc xuống nhân sự site trên hệ thống A.Kitchen đã hoạt động.',
            description: 'Khi quản lý giao việc mới hoặc đôn đốc nhắc việc, nhân sự được phân công sẽ nhận email với giao diện tương tự kèm nút mở thẳng công việc.',
            recipientName: actorName,
            actorName,
            actorEmail: auth.caller.user.email
          }, cfg);

          if (resMail.emailStatus === 'SENT') {
            const fallbackNote = resMail.usedFallbackFrom
              ? ` (đang dùng tạm ${resMail.usedFallbackFrom} — hãy xác thực domain akitchen.site trên Resend để gửi tới toàn bộ nhân viên)`
              : '';
            return new Response(JSON.stringify({
              success: true,
              message: `Đã gửi email kiểm tra thành công tới ${targetEmail} qua ${resMail.provider}${fallbackNote}!`,
              data: resMail
            }), { headers: corsHeaders });
          }
          return new Response(JSON.stringify({
            success: false,
            error: resMail.emailError || 'Không thể gửi email kiểm tra',
            data: resMail
          }), { status: 400, headers: corsHeaders });
        }
      }

      // =====================================================================
      // 3.9C BOMCOST, ĐẶT HÀNG BẾP, KHSX & RULE GIAO HÀNG (/api/bom-planner/*)
      // =====================================================================
      if (pathname.startsWith('/api/bom-planner')) {
        const ensureBomPlannerTables = async (conn) => {
          if (_bomPlannerEnsured) return;
          const isPgBackend = db.isPg(env);
          const idCol = isPgBackend ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
          const tsCol = isPgBackend ? 'TIMESTAMPTZ DEFAULT NOW()' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS bom_planner_weeks (
              id ${idCol},
              site_code TEXT NOT NULL,
              week_code TEXT NOT NULL,
              week_label TEXT DEFAULT '',
              start_date TEXT DEFAULT '',
              ingredients_json TEXT DEFAULT '[]',
              dishes_json TEXT DEFAULT '[]',
              menu_json TEXT DEFAULT '[]',
              updated_by TEXT DEFAULT '',
              updated_at ${tsCol},
              UNIQUE(site_code, week_code)
            )
          `);
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS bom_planner_plans (
              id ${idCol},
              site_code TEXT NOT NULL,
              week_code TEXT NOT NULL,
              start_date TEXT DEFAULT '',
              buffer_pct REAL DEFAULT 0,
              rule_id TEXT DEFAULT '',
              portions_json TEXT DEFAULT '{}',
              updated_by TEXT DEFAULT '',
              updated_at ${tsCol},
              UNIQUE(site_code, week_code)
            )
          `);
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS bom_planner_delivery_rules (
              id ${idCol},
              site_code TEXT NOT NULL,
              rule_name TEXT NOT NULL,
              is_default INTEGER DEFAULT 0,
              trips_json TEXT DEFAULT '[]',
              updated_by TEXT DEFAULT '',
              updated_at ${tsCol}
            )
          `);
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS bom_planner_order_history (
              id ${idCol},
              order_code TEXT NOT NULL,
              site_code TEXT NOT NULL,
              week_code TEXT DEFAULT '',
              week_label TEXT DEFAULT '',
              start_date TEXT DEFAULT '',
              buffer_pct REAL DEFAULT 0,
              rule_name TEXT DEFAULT '',
              total_portions INTEGER DEFAULT 0,
              total_items INTEGER DEFAULT 0,
              total_amount REAL DEFAULT 0,
              dish_details_json TEXT DEFAULT '[]',
              items_json TEXT DEFAULT '[]',
              trips_json TEXT DEFAULT '[]',
              created_by TEXT DEFAULT '',
              created_at ${tsCol}
            )
          `);
          await conn.exec(`
            CREATE TABLE IF NOT EXISTS bom_planner_item_groups (
              id ${idCol},
              site_code TEXT NOT NULL,
              group_name TEXT NOT NULL,
              source_type TEXT DEFAULT 'BTT',
              color_tag TEXT DEFAULT 'indigo',
              sort_order INTEGER DEFAULT 0,
              is_active INTEGER DEFAULT 1,
              notes TEXT DEFAULT '',
              updated_by TEXT DEFAULT '',
              updated_at ${tsCol},
              UNIQUE(site_code, group_name)
            )
          `);
          _bomPlannerEnsured = true;
        };

        const defaultItemGroupsFor = () => ([
          { group_name: 'BTP đạm từ BTT', source_type: 'BTT', color_tag: 'indigo', sort_order: 1, notes: 'Bán thành phẩm đạm do Bếp Trung Tâm sản xuất & giao' },
          { group_name: 'BTP đạm mua ngoài', source_type: 'MUA_NGOAI', color_tag: 'amber', sort_order: 2, notes: 'Bán thành phẩm đạm đặt mua từ NCC ngoài' },
          { group_name: 'BTP sốt từ BTT', source_type: 'BTT', color_tag: 'violet', sort_order: 3, notes: 'Nước sốt / xốt chế biến sẵn từ Bếp Trung Tâm' },
          { group_name: 'BTP món mặn', source_type: 'BTT', color_tag: 'blue', sort_order: 4, notes: 'BTP món mặn đã sơ chế / tẩm ướp sẵn' },
          { group_name: 'Gia vị từ BTT', source_type: 'BTT', color_tag: 'sky', sort_order: 5, notes: 'Gia vị pha sẵn do Bếp Trung Tâm cung cấp' },
          { group_name: 'Rau củ (site tự mua)', source_type: 'SITE_TU_MUA', color_tag: 'emerald', sort_order: 6, notes: 'Rau củ quả tươi site chủ động nhập gần ngày nấu' },
          { group_name: 'NVL site tự nhập', source_type: 'SITE_TU_MUA', color_tag: 'teal', sort_order: 7, notes: 'Nguyên vật liệu tươi / phụ site tự nhập tại địa phương' },
          { group_name: 'NVL bữa sáng', source_type: 'MUA_NGOAI', color_tag: 'orange', sort_order: 8, notes: 'Nguyên liệu chuyên dùng cho thực đơn bữa sáng' },
          { group_name: 'NVL hàng khô', source_type: 'KHO_TONG', color_tag: 'slate', sort_order: 9, notes: 'Hàng khô bảo quản lâu, giao từ kho tổng / NCC' },
          { group_name: 'Gia vị', source_type: 'KHO_TONG', color_tag: 'cyan', sort_order: 10, notes: 'Gia vị cơ bản (muối, đường, nước mắm, dầu ăn...)' },
          { group_name: 'Tinh bột', source_type: 'KHO_TONG', color_tag: 'yellow', sort_order: 11, notes: 'Gạo, bún, mì, phở, nếp...' },
          { group_name: 'Combo SACN', source_type: 'BTT', color_tag: 'rose', sort_order: 12, notes: 'Combo suất ăn công nghiệp đóng gói sẵn' }
        ]);

        const defaultDeliveryRulesFor = (siteCode) => ([
          {
            id: 'preset_2trips',
            site_code: siteCode,
            rule_name: 'Giao 2 chuyến / tuần (T2 dùng T2-T4 · T5 dùng T5-T7)',
            is_default: 1,
            is_preset: true,
            trips: [
              { id: 't1', name: 'Chuyến 1 — Đầu tuần', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3', 'Thứ 4'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] },
              { id: 't2', name: 'Chuyến 2 — Cuối tuần', deliveryDay: 'Thứ 5', coverDays: ['Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] }
            ]
          },
          {
            id: 'preset_1trip',
            site_code: siteCode,
            rule_name: 'Giao 1 chuyến / tuần (Thứ 2 gom cả tuần)',
            is_default: 0,
            is_preset: true,
            trips: [
              { id: 't1', name: 'Chuyến duy nhất — Cả tuần', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] }
            ]
          },
          {
            id: 'preset_3trips',
            site_code: siteCode,
            rule_name: 'Giao 3 chuyến / tuần (T2 · T4 · T6)',
            is_default: 0,
            is_preset: true,
            trips: [
              { id: 't1', name: 'Chuyến 1 (T2-T3)', deliveryDay: 'Thứ 2', coverDays: ['Thứ 2', 'Thứ 3'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] },
              { id: 't2', name: 'Chuyến 2 (T4-T5)', deliveryDay: 'Thứ 4', coverDays: ['Thứ 4', 'Thứ 5'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] },
              { id: 't3', name: 'Chuyến 3 (T6-CN)', deliveryDay: 'Thứ 6', coverDays: ['Thứ 6', 'Thứ 7', 'Chủ nhật'], coverShifts: ['Sáng', 'Trưa', 'Tối'], itemGroups: [] }
            ]
          }
        ]);

        const safeJsonParse = (str, fallback) => {
          try { return JSON.parse(str); } catch { return fallback; }
        };

        // Phân quyền theo Site phụ trách: User phụ trách site nào chỉ thấy & thao tác BOM/Rule của site đó
        const bomCaller = await getCallerPermissions(env, request);
        const bomCanAllSites = Boolean(
          !bomCaller ||
          bomCaller.isMaster ||
          bomCaller.user?.role_code === 'ADMIN' ||
          bomCaller.permissions?.['all_sites']?.canView ||
          bomCaller.permissions?.['switch_site']?.canView ||
          bomCaller.permissions?.['chuyen_site']?.canView
        );
        const bomAssignedSite = extractSiteCode(bomCaller?.user?.assigned_site || '').toUpperCase();
        const resolveScopedBomSite = (requestedRaw) => {
          const reqCode = extractSiteCode(requestedRaw || '').toUpperCase();
          if (!bomCanAllSites && bomAssignedSite && bomAssignedSite !== 'ALL') {
            return { siteCode: bomAssignedSite, forbidden: Boolean(reqCode && reqCode !== 'ALL' && reqCode !== bomAssignedSite) };
          }
          return { siteCode: reqCode || 'K101', forbidden: false };
        };

        if (pathname === '/api/bom-planner/state' && request.method === 'GET') {
          try {
            const scoped = resolveScopedBomSite(searchParams.get('site_code') || '');
            const siteCode = scoped.siteCode;
            const data = await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              const wRes = await conn.query(
                `SELECT * FROM bom_planner_weeks WHERE UPPER(site_code) = UPPER(?) ORDER BY updated_at DESC, id DESC`,
                [siteCode]
              );
              const pRes = await conn.query(
                `SELECT * FROM bom_planner_plans WHERE UPPER(site_code) = UPPER(?)`,
                [siteCode]
              );
              const rRes = await conn.query(
                `SELECT * FROM bom_planner_delivery_rules WHERE UPPER(site_code) = UPPER(?) ORDER BY is_default DESC, id ASC`,
                [siteCode]
              );
              let gRes = await conn.query(
                `SELECT * FROM bom_planner_item_groups WHERE UPPER(site_code) = UPPER(?) ORDER BY sort_order ASC, id ASC`,
                [siteCode]
              ).catch(() => ({ rows: [] }));
              if (!gRes.rows || gRes.rows.length === 0) {
                const defaults = defaultItemGroupsFor();
                const nowIso = new Date().toISOString();
                for (const d of defaults) {
                  await conn.exec(`
                    INSERT INTO bom_planner_item_groups (site_code, group_name, source_type, color_tag, sort_order, is_active, notes, updated_by, updated_at)
                    VALUES (?, ?, ?, ?, ?, 1, ?, 'system', ?)
                    ON CONFLICT (site_code, group_name) DO NOTHING
                  `, [siteCode, d.group_name, d.source_type, d.color_tag, d.sort_order, d.notes, nowIso]).catch(() => {});
                }
                gRes = await conn.query(
                  `SELECT * FROM bom_planner_item_groups WHERE UPPER(site_code) = UPPER(?) ORDER BY sort_order ASC, id ASC`,
                  [siteCode]
                ).catch(() => ({ rows: [] }));
              }
              return {
                weeks: (wRes.rows || []).map(w => ({
                  id: w.id,
                  site_code: w.site_code,
                  week_code: w.week_code,
                  week_label: w.week_label || w.week_code,
                  start_date: w.start_date || '',
                  ingredients: safeJsonParse(w.ingredients_json, []),
                  dishes: safeJsonParse(w.dishes_json, []),
                  menu: safeJsonParse(w.menu_json, []),
                  updated_by: w.updated_by || '',
                  updated_at: w.updated_at || ''
                })),
                plans: (pRes.rows || []).map(p => ({
                  site_code: p.site_code,
                  week_code: p.week_code,
                  start_date: p.start_date || '',
                  buffer_pct: Number(p.buffer_pct) || 0,
                  rule_id: p.rule_id || '',
                  portions: safeJsonParse(p.portions_json, {}),
                  updated_by: p.updated_by || '',
                  updated_at: p.updated_at || ''
                })),
                rules: (rRes.rows && rRes.rows.length > 0)
                  ? rRes.rows.map(r => ({
                      id: String(r.id),
                      site_code: r.site_code,
                      rule_name: r.rule_name,
                      is_default: Number(r.is_default) === 1,
                      trips: safeJsonParse(r.trips_json, []),
                      updated_by: r.updated_by || '',
                      updated_at: r.updated_at || ''
                    }))
                  : defaultDeliveryRulesFor(siteCode),
                itemGroups: (gRes.rows || []).map(g => ({
                  id: Number(g.id),
                  site_code: g.site_code,
                  group_name: g.group_name,
                  source_type: g.source_type || 'BTT',
                  color_tag: g.color_tag || 'indigo',
                  sort_order: Number(g.sort_order) || 0,
                  is_active: Number(g.is_active) !== 0,
                  notes: g.notes || '',
                  updated_by: g.updated_by || '',
                  updated_at: g.updated_at || ''
                }))
              };
            });
            return new Response(JSON.stringify({ success: true, data }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/weeks' && request.method === 'POST') {
          try {
            const body = await request.json();
            const scoped = resolveScopedBomSite(body.site_code || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền thao tác dữ liệu BOM của site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            const weekCode = String(body.week_code || '').trim().slice(0, 60);
            const weekLabel = String(body.week_label || weekCode).trim().slice(0, 120);
            const startDate = String(body.start_date || '').trim().slice(0, 20);
            const ingredients = Array.isArray(body.ingredients) ? body.ingredients : [];
            const dishes = Array.isArray(body.dishes) ? body.dishes : [];
            const menu = Array.isArray(body.menu) ? body.menu : [];
            const actor = String(request.headers.get('X-User-Email') || body.updated_by || 'user').trim().slice(0, 120);

            if (!siteCode || siteCode === 'ALL') {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn 1 Điểm bán (Site) cụ thể trước khi lưu BOM.' }), { status: 400, headers: corsHeaders });
            }
            if (!weekCode) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu mã Tuần menu (VD: Tuần 1).' }), { status: 400, headers: corsHeaders });
            }

            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              const existing = await conn.queryOne(
                `SELECT id FROM bom_planner_weeks WHERE UPPER(site_code) = UPPER(?) AND UPPER(week_code) = UPPER(?)`,
                [siteCode, weekCode]
              );
              const nowIso = new Date().toISOString();
              if (existing && existing.id) {
                await conn.exec(`
                  UPDATE bom_planner_weeks
                  SET week_label = ?, start_date = ?, ingredients_json = ?, dishes_json = ?, menu_json = ?, updated_by = ?, updated_at = ?
                  WHERE id = ?
                `, [weekLabel, startDate, JSON.stringify(ingredients), JSON.stringify(dishes), JSON.stringify(menu), actor, nowIso, existing.id]);
              } else {
                await conn.exec(`
                  INSERT INTO bom_planner_weeks (site_code, week_code, week_label, start_date, ingredients_json, dishes_json, menu_json, updated_by, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [siteCode, weekCode, weekLabel, startDate, JSON.stringify(ingredients), JSON.stringify(dishes), JSON.stringify(menu), actor, nowIso]);
              }
            });

            return new Response(JSON.stringify({
              success: true,
              message: `Đã lưu BOM "${weekLabel}" cho site ${siteCode} (${dishes.length} món, ${ingredients.length} NVL, ${menu.length} dòng menu)!`
            }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/weeks' && request.method === 'PATCH') {
          try {
            const body = await request.json();
            const scoped = resolveScopedBomSite(body.site_code || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền đổi tên tuần BOM của site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            const weekCode = String(body.week_code || '').trim();
            const weekLabel = String(body.week_label || '').trim().slice(0, 120);
            const actor = String(request.headers.get('X-User-Email') || 'user').trim().slice(0, 120);
            if (!siteCode || !weekCode || !weekLabel) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu site_code, week_code hoặc tên tuần mới.' }), { status: 400, headers: corsHeaders });
            }
            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              await conn.exec(
                `UPDATE bom_planner_weeks SET week_label = ?, updated_by = ?, updated_at = ? WHERE UPPER(site_code) = UPPER(?) AND UPPER(week_code) = UPPER(?)`,
                [weekLabel, actor, new Date().toISOString(), siteCode, weekCode]
              );
            });
            return new Response(JSON.stringify({ success: true, message: `Đã đổi tên tuần thành "${weekLabel}"!` }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/weeks' && request.method === 'DELETE') {
          try {
            const scoped = resolveScopedBomSite(searchParams.get('site_code') || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền xóa dữ liệu BOM của site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            const weekCode = String(searchParams.get('week_code') || '').trim();
            if (!siteCode || !weekCode) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu site_code hoặc week_code.' }), { status: 400, headers: corsHeaders });
            }
            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              await conn.exec(`DELETE FROM bom_planner_weeks WHERE UPPER(site_code) = UPPER(?) AND UPPER(week_code) = UPPER(?)`, [siteCode, weekCode]);
              await conn.exec(`DELETE FROM bom_planner_plans WHERE UPPER(site_code) = UPPER(?) AND UPPER(week_code) = UPPER(?)`, [siteCode, weekCode]);
            });
            return new Response(JSON.stringify({ success: true, message: `Đã xóa tuần menu "${weekCode}"!` }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/plan' && request.method === 'POST') {
          try {
            const body = await request.json();
            const scoped = resolveScopedBomSite(body.site_code || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền lưu kế hoạch của site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            const weekCode = String(body.week_code || '').trim().slice(0, 60);
            const startDate = String(body.start_date || '').trim().slice(0, 20);
            const bufferPct = Math.max(0, Math.min(100, Number(body.buffer_pct) || 0));
            const ruleId = String(body.rule_id || '').trim().slice(0, 60);
            const portions = body.portions && typeof body.portions === 'object' ? body.portions : {};
            const actor = String(request.headers.get('X-User-Email') || body.updated_by || 'user').trim().slice(0, 120);

            if (!siteCode || siteCode === 'ALL' || !weekCode) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu site_code hoặc tuần menu.' }), { status: 400, headers: corsHeaders });
            }

            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              const existing = await conn.queryOne(
                `SELECT id FROM bom_planner_plans WHERE UPPER(site_code) = UPPER(?) AND UPPER(week_code) = UPPER(?)`,
                [siteCode, weekCode]
              );
              const nowIso = new Date().toISOString();
              if (existing && existing.id) {
                await conn.exec(`
                  UPDATE bom_planner_plans
                  SET start_date = ?, buffer_pct = ?, rule_id = ?, portions_json = ?, updated_by = ?, updated_at = ?
                  WHERE id = ?
                `, [startDate, bufferPct, ruleId, JSON.stringify(portions), actor, nowIso, existing.id]);
              } else {
                await conn.exec(`
                  INSERT INTO bom_planner_plans (site_code, week_code, start_date, buffer_pct, rule_id, portions_json, updated_by, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `, [siteCode, weekCode, startDate, bufferPct, ruleId, JSON.stringify(portions), actor, nowIso]);
              }
            });

            return new Response(JSON.stringify({ success: true, message: 'Đã lưu kế hoạch số phần ăn!' }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/rules' && request.method === 'POST') {
          try {
            const body = await request.json();
            const scoped = resolveScopedBomSite(body.site_code || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền cấu hình Rule giao hàng cho site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            const ruleName = String(body.rule_name || '').trim().slice(0, 140);
            const isDefault = body.is_default ? 1 : 0;
            const trips = Array.isArray(body.trips) ? body.trips : [];
            const rawId = body.id ? String(body.id) : '';
            const numericId = /^\d+$/.test(rawId) ? Number(rawId) : null;
            const actor = String(request.headers.get('X-User-Email') || body.updated_by || 'user').trim().slice(0, 120);

            if (!siteCode || siteCode === 'ALL') {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn 1 Site cụ thể để lưu Rule giao hàng.' }), { status: 400, headers: corsHeaders });
            }
            if (!ruleName || !trips.length) {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập tên Rule và ít nhất 1 chuyến giao hàng.' }), { status: 400, headers: corsHeaders });
            }

            let savedId = numericId;
            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              if (isDefault) {
                await conn.exec(`UPDATE bom_planner_delivery_rules SET is_default = 0 WHERE UPPER(site_code) = UPPER(?)`, [siteCode]);
              }
              const nowIso = new Date().toISOString();
              if (numericId) {
                await conn.exec(`
                  UPDATE bom_planner_delivery_rules
                  SET rule_name = ?, is_default = ?, trips_json = ?, updated_by = ?, updated_at = ?
                  WHERE id = ? AND UPPER(site_code) = UPPER(?)
                `, [ruleName, isDefault, JSON.stringify(trips), actor, nowIso, numericId, siteCode]);
              } else {
                const ins = await conn.queryOne(`
                  INSERT INTO bom_planner_delivery_rules (site_code, rule_name, is_default, trips_json, updated_by, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?) RETURNING id
                `, [siteCode, ruleName, isDefault, JSON.stringify(trips), actor, nowIso]);
                savedId = ins?.id || null;
              }
            });

            return new Response(JSON.stringify({
              success: true,
              id: savedId ? String(savedId) : '',
              message: `Đã lưu Rule giao hàng "${ruleName}" thành công!`
            }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/rules' && request.method === 'DELETE') {
          try {
            const idParam = searchParams.get('id');
            if (!idParam || !/^\d+$/.test(idParam)) {
              return new Response(JSON.stringify({ success: false, error: 'Rule mẫu mặc định không cần xóa, chỉ xóa được Rule đã lưu.' }), { status: 400, headers: corsHeaders });
            }
            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              await conn.exec(`DELETE FROM bom_planner_delivery_rules WHERE id = ?`, [Number(idParam)]);
            });
            return new Response(JSON.stringify({ success: true, message: 'Đã xóa Rule giao hàng!' }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        // MASTER DATA NHÓM DANH MỤC NVL (POST / DELETE /api/bom-planner/groups)
        if (pathname === '/api/bom-planner/groups' && request.method === 'POST') {
          try {
            const body = await request.json();
            const scoped = resolveScopedBomSite(body.site_code || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền cấu hình Master Data NVL cho site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            if (!siteCode || siteCode === 'ALL') {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn 1 Site cụ thể trước khi lưu Master Data nhóm NVL.' }), { status: 400, headers: corsHeaders });
            }
            const actor = String(request.headers.get('X-User-Email') || body.updated_by || 'user').trim().slice(0, 120);
            const nowIso = new Date().toISOString();

            // Action 1: Đồng bộ tự động các nhóm NVL từ các tuần BOM đã import
            if (body.action === 'sync_from_bom') {
              let addedCount = 0;
              await db.withClient(env, async (conn) => {
                await ensureBomPlannerTables(conn);
                const wRes = await conn.query(`SELECT ingredients_json, dishes_json FROM bom_planner_weeks WHERE UPPER(site_code) = UPPER(?)`, [siteCode]);
                const existingRes = await conn.query(`SELECT LOWER(group_name) as gn FROM bom_planner_item_groups WHERE UPPER(site_code) = UPPER(?)`, [siteCode]);
                const existingSet = new Set((existingRes.rows || []).map(r => String(r.gn || '').trim()));
                const found = new Set();
                (wRes.rows || []).forEach(w => {
                  const ings = safeJsonParse(w.ingredients_json, []);
                  ings.forEach(i => { const g = String(i?.group || '').trim(); if (g) found.add(g); });
                  const dishes = safeJsonParse(w.dishes_json, []);
                  dishes.forEach(d => (d?.items || []).forEach(it => { const g = String(it?.group || '').trim(); if (g) found.add(g); }));
                });
                let nextOrder = existingSet.size + 1;
                for (const gName of found) {
                  if (existingSet.has(gName.toLowerCase())) continue;
                  const src = /btt/i.test(gName) ? 'BTT'
                    : /site tự|rau củ|tươi/i.test(gName) ? 'SITE_TU_MUA'
                    : /mua ngoài|bữa sáng/i.test(gName) ? 'MUA_NGOAI'
                    : 'KHO_TONG';
                  const color = src === 'BTT' ? 'indigo' : src === 'SITE_TU_MUA' ? 'emerald' : src === 'MUA_NGOAI' ? 'amber' : 'slate';
                  await conn.exec(`
                    INSERT INTO bom_planner_item_groups (site_code, group_name, source_type, color_tag, sort_order, is_active, notes, updated_by, updated_at)
                    VALUES (?, ?, ?, ?, ?, 1, 'Đồng bộ tự động từ file BOM', ?, ?)
                    ON CONFLICT (site_code, group_name) DO NOTHING
                  `, [siteCode, gName, src, color, nextOrder++, actor, nowIso]);
                  addedCount++;
                }
              });
              return new Response(JSON.stringify({
                success: true,
                addedCount,
                message: addedCount > 0 ? `Đã đồng bộ thêm ${addedCount} nhóm NVL mới từ dữ liệu BOM!` : 'Tất cả nhóm NVL trong BOM đã có đầy đủ trong Master Data!'
              }), { headers: corsHeaders });
            }

            // Action 2: Tạo mới hoặc cập nhật 1 nhóm NVL
            const groupName = String(body.group_name || '').trim().slice(0, 120);
            if (!groupName) {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng nhập tên nhóm nguyên vật liệu!' }), { status: 400, headers: corsHeaders });
            }
            const sourceType = ['BTT', 'MUA_NGOAI', 'SITE_TU_MUA', 'KHO_TONG', 'KHAC'].includes(String(body.source_type || '').toUpperCase())
              ? String(body.source_type).toUpperCase()
              : 'BTT';
            const colorTag = String(body.color_tag || 'indigo').trim().slice(0, 24);
            const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 50;
            const isActive = body.is_active === false || body.is_active === 0 ? 0 : 1;
            const notes = String(body.notes || '').trim().slice(0, 300);
            const numericId = body.id && /^\d+$/.test(String(body.id)) ? Number(body.id) : null;

            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              if (numericId) {
                await conn.exec(`
                  UPDATE bom_planner_item_groups
                  SET group_name = ?, source_type = ?, color_tag = ?, sort_order = ?, is_active = ?, notes = ?, updated_by = ?, updated_at = ?
                  WHERE id = ? AND UPPER(site_code) = UPPER(?)
                `, [groupName, sourceType, colorTag, sortOrder, isActive, notes, actor, nowIso, numericId, siteCode]);
              } else {
                await conn.exec(`
                  INSERT INTO bom_planner_item_groups (site_code, group_name, source_type, color_tag, sort_order, is_active, notes, updated_by, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT (site_code, group_name) DO UPDATE SET
                    source_type = EXCLUDED.source_type,
                    color_tag = EXCLUDED.color_tag,
                    sort_order = EXCLUDED.sort_order,
                    is_active = EXCLUDED.is_active,
                    notes = EXCLUDED.notes,
                    updated_by = EXCLUDED.updated_by,
                    updated_at = EXCLUDED.updated_at
                `, [siteCode, groupName, sourceType, colorTag, sortOrder, isActive, notes, actor, nowIso]);
              }
            });

            return new Response(JSON.stringify({
              success: true,
              message: numericId ? `Đã cập nhật nhóm NVL "${groupName}"!` : `Đã thêm nhóm NVL "${groupName}" vào Master Data!`
            }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/groups' && request.method === 'DELETE') {
          try {
            const idParam = searchParams.get('id');
            if (!idParam || !/^\d+$/.test(idParam)) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID nhóm NVL cần xóa.' }), { status: 400, headers: corsHeaders });
            }
            const scoped = resolveScopedBomSite(searchParams.get('site_code') || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền xóa Master Data NVL của site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              await conn.exec(`DELETE FROM bom_planner_item_groups WHERE id = ?`, [Number(idParam)]);
            });
            return new Response(JSON.stringify({ success: true, message: 'Đã xóa nhóm NVL khỏi Master Data!' }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        // CHUYỂN 1 HOẶC HÀNG LOẠT NVL SANG NHÓM MỚI TRONG TOÀN BỘ TUẦN BOM CỦA SITE
        if (pathname === '/api/bom-planner/groups/move-items' && request.method === 'POST') {
          try {
            const body = await request.json();
            const scoped = resolveScopedBomSite(body.site_code || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền chuyển nhóm NVL cho site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            const targetGroup = String(body.target_group || '').trim().slice(0, 120);
            const rawItems = Array.isArray(body.items) ? body.items : [];
            if (!siteCode || siteCode === 'ALL') {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn 1 Site cụ thể.' }), { status: 400, headers: corsHeaders });
            }
            if (!targetGroup) {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn nhóm NVL đích cần chuyển đến.' }), { status: 400, headers: corsHeaders });
            }
            if (!rawItems.length) {
              return new Response(JSON.stringify({ success: false, error: 'Vui lòng chọn ít nhất 1 nguyên vật liệu để chuyển.' }), { status: 400, headers: corsHeaders });
            }

            const codeSet = new Set();
            const nameSet = new Set();
            rawItems.forEach(it => {
              const c = String(it?.code || '').trim().toLowerCase();
              const n = String(it?.name || '').trim().toLowerCase();
              if (c) codeSet.add(c);
              if (n) nameSet.add(n);
            });
            const matchesItem = (obj) => {
              const c = String(obj?.code || obj?.ingCode || '').trim().toLowerCase();
              const n = String(obj?.name || obj?.ingName || '').trim().toLowerCase();
              return (c && codeSet.has(c)) || (n && nameSet.has(n));
            };

            const actor = String(request.headers.get('X-User-Email') || body.updated_by || 'user').trim().slice(0, 120);
            const nowIso = new Date().toISOString();
            let updatedWeeks = 0;

            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              const wRes = await conn.query(
                `SELECT id, ingredients_json, dishes_json FROM bom_planner_weeks WHERE UPPER(site_code) = UPPER(?)`,
                [siteCode]
              );
              for (const wk of (wRes.rows || [])) {
                let changed = false;
                const ings = safeJsonParse(wk.ingredients_json, []);
                for (const ing of ings) {
                  if (matchesItem(ing) && String(ing.group || '').trim() !== targetGroup) {
                    ing.group = targetGroup;
                    changed = true;
                  }
                }
                const dishes = safeJsonParse(wk.dishes_json, []);
                for (const d of dishes) {
                  if (!Array.isArray(d?.items)) continue;
                  for (const it of d.items) {
                    if (matchesItem(it) && String(it.group || '').trim() !== targetGroup) {
                      it.group = targetGroup;
                      changed = true;
                    }
                  }
                }
                if (changed) {
                  await conn.exec(
                    `UPDATE bom_planner_weeks SET ingredients_json = ?, dishes_json = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
                    [JSON.stringify(ings), JSON.stringify(dishes), actor, nowIso, wk.id]
                  );
                  updatedWeeks++;
                }
              }
            });

            return new Response(JSON.stringify({
              success: true,
              movedCount: rawItems.length,
              updatedWeeks,
              message: `Đã chuyển ${rawItems.length} NVL sang nhóm "${targetGroup}" (đồng bộ ${updatedWeeks} tuần BOM)!`
            }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        // LỊCH SỬ ĐƠN HÀNG ĐÃ ĐẶT THEO BOM (GET / POST / DELETE /api/bom-planner/history)
        if (pathname === '/api/bom-planner/history' && request.method === 'GET') {
          try {
            const scoped = resolveScopedBomSite(searchParams.get('site_code') || '');
            const siteCode = scoped.siteCode;
            const rows = await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              const res = await conn.query(
                `SELECT * FROM bom_planner_order_history WHERE UPPER(site_code) = UPPER(?) ORDER BY id DESC LIMIT 100`,
                [siteCode]
              );
              return (res.rows || []).map(r => ({
                id: r.id,
                order_code: r.order_code,
                site_code: r.site_code,
                week_code: r.week_code,
                week_label: r.week_label,
                start_date: r.start_date,
                buffer_pct: Number(r.buffer_pct) || 0,
                rule_name: r.rule_name || '',
                total_portions: Number(r.total_portions) || 0,
                total_items: Number(r.total_items) || 0,
                total_amount: Number(r.total_amount) || 0,
                dish_details: safeJsonParse(r.dish_details_json, []),
                items: safeJsonParse(r.items_json, []),
                trips: safeJsonParse(r.trips_json, []),
                created_by: r.created_by || '',
                created_at: r.created_at || ''
              }));
            });
            return new Response(JSON.stringify({ success: true, data: rows }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/history' && request.method === 'POST') {
          try {
            const body = await request.json();
            const scoped = resolveScopedBomSite(body.site_code || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền lưu đơn BOM của site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            const siteCode = scoped.siteCode;
            const nowVn = new Date(Date.now() + 7 * 3600 * 1000);
            const ymd = nowVn.toISOString().slice(0, 10).replace(/-/g, '');
            const rand = Math.floor(1000 + Math.random() * 9000);
            const orderCode = String(body.order_code || `BOM-${siteCode}-${ymd}-${rand}`).slice(0, 60);
            const actor = String(request.headers.get('X-User-Email') || body.created_by || 'user').trim().slice(0, 120);
            const dishDetails = Array.isArray(body.dish_details) ? body.dish_details : [];
            const items = Array.isArray(body.items) ? body.items : [];
            const trips = Array.isArray(body.trips) ? body.trips : [];

            let savedId = null;
            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              const ins = await conn.queryOne(`
                INSERT INTO bom_planner_order_history (
                  order_code, site_code, week_code, week_label, start_date, buffer_pct, rule_name,
                  total_portions, total_items, total_amount, dish_details_json, items_json, trips_json, created_by, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
              `, [
                orderCode,
                siteCode,
                String(body.week_code || '').slice(0, 60),
                String(body.week_label || '').slice(0, 120),
                String(body.start_date || '').slice(0, 20),
                Number(body.buffer_pct) || 0,
                String(body.rule_name || '').slice(0, 140),
                Math.round(Number(body.total_portions) || 0),
                Math.round(Number(body.total_items) || items.length),
                Math.round(Number(body.total_amount) || 0),
                JSON.stringify(dishDetails),
                JSON.stringify(items),
                JSON.stringify(trips),
                actor,
                new Date().toISOString()
              ]);
              savedId = ins?.id || null;
            });
            return new Response(JSON.stringify({
              success: true,
              id: savedId,
              order_code: orderCode,
              message: `Đã lưu đơn đặt hàng BOM ${orderCode} vào lịch sử!`
            }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }

        if (pathname === '/api/bom-planner/history' && request.method === 'DELETE') {
          try {
            const idParam = searchParams.get('id');
            const scoped = resolveScopedBomSite(searchParams.get('site_code') || '');
            if (scoped.forbidden) {
              return new Response(JSON.stringify({ success: false, error: `Bạn chỉ có quyền xóa lịch sử BOM của site phụ trách (${scoped.siteCode}).` }), { status: 403, headers: corsHeaders });
            }
            if (!idParam || !/^\d+$/.test(idParam)) {
              return new Response(JSON.stringify({ success: false, error: 'Thiếu ID đơn hàng lịch sử.' }), { status: 400, headers: corsHeaders });
            }
            await db.withClient(env, async (conn) => {
              await ensureBomPlannerTables(conn);
              await conn.exec(`DELETE FROM bom_planner_order_history WHERE id = ? AND UPPER(site_code) = UPPER(?)`, [Number(idParam), scoped.siteCode]);
            });
            return new Response(JSON.stringify({ success: true, message: 'Đã xóa đơn hàng khỏi lịch sử!' }), { headers: corsHeaders });
          } catch (err) {
            return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), { status: 500, headers: corsHeaders });
          }
        }
      }

      // 3.10 AUDIT LOGS: GET /api/audit-logs
      if (pathname === '/api/audit-logs' && request.method === 'GET') {
        await ensureAuditLogsTable(env);
        const entityType = searchParams.get('entity_type');
        const action = searchParams.get('action');
        const siteCode = searchParams.get('site_code');
        const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit')) || 100));

        let q = `SELECT * FROM audit_logs WHERE 1=1`;
        const b = [];
        if (entityType && entityType !== 'ALL') {
          q += ` AND UPPER(entity_type) = UPPER(?)`;
          b.push(entityType);
        }
        if (action && action !== 'ALL') {
          q += ` AND UPPER(action) = UPPER(?)`;
          b.push(action);
        }
        if (siteCode && siteCode !== 'ALL') {
          q += ` AND UPPER(site_code) = UPPER(?)`;
          b.push(siteCode);
        }
        q += ` ORDER BY id DESC LIMIT ?`;
        b.push(limit);

        const { rows } = await db.query(env, q, b);
        return new Response(JSON.stringify({ success: true, data: rows || [] }), { headers: corsHeaders });
      }

      // Fallback: Static Assets
      if (env.ASSETS) {
        const response = await env.ASSETS.fetch(request);
        // Ngăn chặn cache tĩnh HTML để đảm bảo client luôn thấy bản cập nhật mới nhất ngay lập tức
        if (pathname === '/' || pathname === '/index.html' || response.headers.get('content-type')?.includes('text/html')) {
          const newHeaders = new Headers(response.headers);
          newHeaders.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          newHeaders.set('Pragma', 'no-cache');
          newHeaders.set('Expires', '0');
          return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers: newHeaders
          });
        }
        return response;
      }

      return new Response(JSON.stringify({ error: 'Endpoint Not Found' }), { status: 404, headers: corsHeaders });

    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err.message }), { status: 500, headers: corsHeaders });
    }
  },

  async scheduled(event, env, ctx) {
    // Keep-alive ping định kỳ (12 tiếng/lần) để ngăn chặn Supabase Free tier bị tự động Pause sau 7 ngày không hoạt động
    try {
      console.log(`[Scheduled Cron] Keep-alive ping executed at ${new Date().toISOString()}`);
      if (db.getBackend(env) === 'supabase') {
        const res = await db.queryOne(env, 'SELECT count(*) as c FROM sites');
        console.log(`[Scheduled Cron] Supabase ping successful (sites count: ${res?.c})`);
      } else if (env.DB) {
        const res = await db.queryOne(env, 'SELECT count(*) as c FROM sites');
        console.log(`[Scheduled Cron] D1 ping successful (sites count: ${res?.c})`);
      }
    } catch (e) {
      console.error(`[Scheduled Cron Error]`, e.message);
    }
  }
};
