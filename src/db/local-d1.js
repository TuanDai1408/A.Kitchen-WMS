/**
 * Local in-memory Cloudflare D1 adapter backed by Node.js 22 built-in `node:sqlite`.
 * MOCKED — in-memory SQLite database; data resets when the container restarts.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function normalizeParam(val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint') return val;
  if (val instanceof Uint8Array) return val;
  return String(val);
}

function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
    }

    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }

    if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function execSqlFile(sqlite, filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf-8');
  const statements = splitSqlStatements(content);
  for (const stmt of statements) {
    if (/^DELETE\s+FROM\s+sqlite_sequence\b/i.test(stmt)) continue;
    try {
      sqlite.exec(stmt);
    } catch (err) {
      // Ignore already-exists or optional constraint issues during bootstrap
      if (!String(err?.message || '').includes('already exists')) {
        console.warn('[LocalD1] Schema/seed notice:', err.message);
      }
    }
  }
}

function seedDefaults(sqlite) {
  // Extra tables present in Supabase migrations or created dynamically at runtime
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS fnb_daily_summary (
      site_code TEXT NOT NULL,
      daily_date TEXT NOT NULL,
      site_name TEXT,
      region TEXT,
      total_bills INTEGER DEFAULT 0,
      net_revenue REAL DEFAULT 0,
      gross_revenue REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      food_cost REAL DEFAULT 0,
      dine_in_rev REAL DEFAULT 0,
      takeaway_rev REAL DEFAULT 0,
      catering_rev REAL DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (site_code, daily_date)
    );

    CREATE TABLE IF NOT EXISTS fnb_product_month_summary (
      month_period TEXT NOT NULL,
      site_code TEXT NOT NULL,
      ma_sp TEXT NOT NULL,
      ten_sp TEXT,
      dvt TEXT,
      nhom_sp TEXT,
      nganh_hang TEXT,
      total_qty REAL DEFAULT 0,
      net_revenue REAL DEFAULT 0,
      gross_revenue REAL DEFAULT 0,
      food_cost REAL DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (month_period, site_code, ma_sp)
    );

    CREATE TABLE IF NOT EXISTS system_tab_visibility (
      tab_id TEXT PRIMARY KEY,
      is_hidden INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS system_tab_order (
      tab_id TEXT PRIMARY KEY,
      sort_order INTEGER DEFAULT 0,
      group_id TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_email TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      doc_code TEXT,
      site_code TEXT,
      summary TEXT,
      old_data TEXT,
      new_data TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sap_po_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_number TEXT,
      po_item TEXT,
      doc_date TEXT,
      delivery_date TEXT,
      site TEXT,
      site_name TEXT,
      vendor_code TEXT,
      vendor_name TEXT,
      supplier_code TEXT,
      supplier_name TEXT,
      article TEXT,
      article_desc TEXT,
      merch_category TEXT,
      order_qty REAL DEFAULT 0,
      received_qty REAL DEFAULT 0,
      order_unit TEXT,
      net_price REAL DEFAULT 0,
      net_value REAL DEFAULT 0,
      status TEXT DEFAULT 'OPEN',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS mb51_material_docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_doc TEXT,
      posting_date TEXT,
      doc_date TEXT,
      site TEXT,
      storage_loc TEXT,
      movement_type TEXT,
      material TEXT,
      material_desc TEXT,
      quantity REAL DEFAULT 0,
      entry_unit TEXT,
      amount_lc REAL DEFAULT 0,
      purch_order TEXT,
      order_no TEXT,
      sales_order TEXT,
      doc_header_text TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS fnb_kitchen_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_code TEXT UNIQUE NOT NULL,
      site_code TEXT NOT NULL,
      issue_date TEXT NOT NULL,
      meal_shift TEXT,
      issuer_name TEXT,
      receiver_name TEXT,
      total_items INTEGER DEFAULT 0,
      total_qty REAL DEFAULT 0,
      total_amount REAL DEFAULT 0,
      notes TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS fnb_kitchen_issue_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_id INTEGER NOT NULL,
      item_code TEXT NOT NULL,
      item_name TEXT,
      unit TEXT,
      stock_before REAL DEFAULT 0,
      qty REAL DEFAULT 0,
      unit_price REAL DEFAULT 0,
      amount REAL DEFAULT 0,
      batch_hsd TEXT,
      notes TEXT,
      FOREIGN KEY(issue_id) REFERENCES fnb_kitchen_issues(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hr_employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emp_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      gender TEXT,
      dob TEXT,
      phone TEXT,
      email TEXT,
      position TEXT,
      department TEXT,
      site_code TEXT,
      site_name TEXT,
      region TEXT,
      join_date TEXT,
      contract_type TEXT,
      status TEXT DEFAULT 'ACTIVE',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS catering_staff_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id TEXT NOT NULL,
      site_code TEXT NOT NULL,
      report_date TEXT NOT NULL,
      shift_code TEXT DEFAULT 'CA_HC',
      emp_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      job_title TEXT,
      work_days REAL DEFAULT 0,
      ot_hours REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS hr_employee_salaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emp_code TEXT UNIQUE NOT NULL,
      base_monthly_salary REAL DEFAULT 0,
      standard_work_days REAL DEFAULT 26,
      daily_rate REAL DEFAULT 0,
      ot_hourly_rate REAL DEFAULT 0,
      allowance_daily REAL DEFAULT 0,
      notes TEXT,
      updated_by TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Ensure assigned_site column exists on app_users
  try {
    const cols = sqlite.prepare(`PRAGMA table_info(app_users)`).all();
    if (Array.isArray(cols) && !cols.some((c) => c.name === 'assigned_site')) {
      sqlite.exec(`ALTER TABLE app_users ADD COLUMN assigned_site TEXT`);
    }
  } catch {
    // Ignore if table not present
  }

  // Seed default system roles
  const roles = [
    ['ADMIN', 'Ban Quản Trị (ADMIN)', 'Toàn quyền quản trị hệ thống', 'rose'],
    ['BEP_TRUONG', 'Bếp Trưởng / Quản Lý Điểm', 'Kho bếp, Kiểm kê, Nhập hủy hàng, Suất ăn', 'blue'],
    ['KHO_TRUONG', 'Quản Lý Kho WMS', 'Kho FEFO, Định mức ROP, Tồn kho thực tế', 'amber'],
    ['KE_TOAN', 'Kế Toán Kiểm Soát', 'Báo cáo P&L, Doanh thu POS, Chứng từ thu chi', 'emerald'],
    ['NHAN_VIEN', 'Nhân Viên Vận Hành', 'Nhập kiểm kê hằng ngày & Báo cáo suất ăn', 'gray'],
  ];
  const insertRole = sqlite.prepare(
    `INSERT OR IGNORE INTO app_roles (role_code, role_name, description, badge_color) VALUES (?, ?, ?, ?)`
  );
  for (const r of roles) {
    try {
      insertRole.run(...r);
    } catch {
      // Ignore
    }
  }

  // Seed 14 default sites if sites table is empty
  try {
    const existingSites = sqlite.prepare(`SELECT COUNT(*) AS c FROM sites`).get();
    if (!existingSites || Number(existingSites.c) === 0) {
      const defaultSites = [
        ['K001', 'K001 - MN Bếp Ăn Đại Học Hùng Vương', 'Miền Nam', 1000000, 'Trường học'],
        ['K002', 'K002 - Bệnh viện Đại Học Quốc Tế Hồng Bàng', 'Miền Nam', 1000000, 'Bệnh viện'],
        ['K003', 'K003 - A.Kitchen - Miền Nam', 'Miền Nam', 1000000, 'Site ảo'],
        ['K004', 'K004 - MN A.Kitchen - Thuận An', 'Miền Nam', 7400000, 'Trường học'],
        ['K005', 'K005 - MN A.Kitchen - Hub Thuận An', 'Miền Nam', 1000000, 'Hub'],
        ['K006', 'K006 - MN A.Kitchen - PTNT Quảng Trực', 'Miền Nam', 1000000, 'Trường học'],
        ['K101', 'K101 - MN A.Kitchen - IaChia', 'Miền Nam', 1000000, 'Trường học'],
        ['K102', 'K102 - MN A.Kitchen - IaDom', 'Miền Nam', 1000000, 'Trường học'],
        ['K103', 'K103 - MN A.Kitchen - IaO', 'Miền Nam', 1000000, 'Trường học'],
        ['K104', 'K104 - MN A.Kitchen - IaPnôn', 'Miền Nam', 1000000, 'Trường học'],
        ['K500', 'K500 - MB A Kitchen Hòa Bình', 'Miền Bắc', 1000000, 'Căn tin'],
        ['K501', 'K501 - Site Julie Sandlau', 'Miền Bắc', 3000000, 'SITE'],
        ['K502', 'K502 - A.Kitchen - Miền Bắc', 'Miền Bắc', 1000000, 'Site ảo'],
        ['K503', 'K503 - MB A.Kitchen - TTH An Thượng', 'Miền Bắc', 1000000, 'Trung tâm'],
        ['K504', 'K504 - MB A.Kitchen - Hub An Khánh', 'Miền Bắc', 1000000, 'Hub'],
        ['K505', 'K505 - MB A.Kitchen - Hub Đa Phúc', 'Miền Bắc', 3600000, 'Hub'],
        ['K800', 'K800 - A.Kitchen - Miền Trung', 'Miền Trung', 1000000, 'Site ảo'],
        ['R515', 'R515 - MB Bếp ăn canteen G – Group', 'Miền Bắc', 1000000, 'Căn tin'],
      ];
      const insertSite = sqlite.prepare(
        `INSERT INTO sites (site_code, name, site_name, region, budget_limit, site_type) VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const [code, name, region, budget, type] of defaultSites) {
        insertSite.run(code, name, name, region, budget, type);
      }
    }
  } catch {
    // Ignore
  }
}

export function createLocalD1(rootDir = process.cwd()) {
  const sqlite = new DatabaseSync(':memory:');

  // Register compatibility SQL functions used by mixed-dialect queries
  sqlite.function('NOW', () => new Date().toISOString().replace('T', ' ').slice(0, 19));
  sqlite.function('GREATEST', { varargs: true }, (...args) => {
    const nums = args.map((v) => Number(v)).filter((v) => !Number.isNaN(v));
    return nums.length > 0 ? Math.max(...nums) : 0;
  });
  sqlite.function('LEAST', { varargs: true }, (...args) => {
    const nums = args.map((v) => Number(v)).filter((v) => !Number.isNaN(v));
    return nums.length > 0 ? Math.min(...nums) : 0;
  });

  // Load schema and seed data
  const backupSchema = path.join(rootDir, 'backup', 'd1_schema.sql');
  const rootSchema = path.join(rootDir, 'schema.sql');
  const seedFile = path.join(rootDir, 'seed.sql');

  if (fs.existsSync(backupSchema)) {
    execSqlFile(sqlite, backupSchema);
  } else if (fs.existsSync(rootSchema)) {
    execSqlFile(sqlite, rootSchema);
  }
  execSqlFile(sqlite, seedFile);
  seedDefaults(sqlite);

  function createPreparedStatement(sql, boundParams = []) {
    return {
      _sql: sql,
      _params: boundParams,
      bind(...params) {
        return createPreparedStatement(sql, params.map(normalizeParam));
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...boundParams);
        return { results: rows || [], success: true, meta: {} };
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...boundParams);
        if (!row) return null;
        return colName ? row[colName] ?? null : row;
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const trimmed = sql.trim().toUpperCase();
        // Handle RETURNING clauses on INSERT/UPDATE/DELETE
        if (/\bRETURNING\b/i.test(sql) && (trimmed.startsWith('INSERT') || trimmed.startsWith('UPDATE') || trimmed.startsWith('DELETE'))) {
          const rows = stmt.all(...boundParams);
          return {
            results: rows || [],
            success: true,
            meta: {
              changes: rows.length,
              last_row_id: rows?.[0]?.id ?? null,
            },
          };
        }
        const info = stmt.run(...boundParams);
        return {
          results: [],
          success: true,
          meta: {
            changes: Number(info?.changes ?? 0),
            last_row_id: info?.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : null,
          },
        };
      },
    };
  }

  return {
    prepare(sql) {
      return createPreparedStatement(sql, []);
    },
    async batch(statements) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) {
          results.push(await s.run());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // Ignore rollback error
        }
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1 };
    },
  };
}
