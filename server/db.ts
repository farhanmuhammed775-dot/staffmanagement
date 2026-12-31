import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './config.js';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH);
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    dbInstance.exec('PRAGMA busy_timeout = 5000;');
    initSchema(dbInstance);
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function withTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
      full_name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS salary_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      business_name TEXT NOT NULL DEFAULT 'SleepCore Mattresses',
      currency_symbol TEXT NOT NULL DEFAULT '₹',
      working_days INTEGER NOT NULL DEFAULT 27,
      daily_hours REAL NOT NULL DEFAULT 6,
      office_start_time TEXT NOT NULL DEFAULT '09:30',
      office_end_time TEXT NOT NULL DEFAULT '15:30',
      grace_minutes INTEGER NOT NULL DEFAULT 15,
      overtime_enabled INTEGER NOT NULL DEFAULT 1,
      overtime_rate_multiplier REAL NOT NULL DEFAULT 1.0,
      weekly_holiday INTEGER NOT NULL DEFAULT 0, -- 0=Sunday ... 6=Saturday
      paid_leave_per_month INTEGER NOT NULL DEFAULT 1,
      unpaid_leave_deduction_mode TEXT NOT NULL DEFAULT 'daily_rate' CHECK (unpaid_leave_deduction_mode IN ('daily_rate', 'none')),
      deduction_enabled INTEGER NOT NULL DEFAULT 1,
      default_commission_trigger TEXT NOT NULL DEFAULT 'confirmed' CHECK (default_commission_trigger IN ('confirmed', 'delivered')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      staff_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT DEFAULT '',
      joining_date TEXT NOT NULL,
      employment_status TEXT NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active', 'inactive')),
      monthly_salary REAL NOT NULL DEFAULT 0,
      working_days INTEGER NOT NULL DEFAULT 27,
      daily_hours REAL NOT NULL DEFAULT 6,
      office_start_time TEXT NOT NULL DEFAULT '09:30',
      office_end_time TEXT NOT NULL DEFAULT '15:30',
      grace_minutes INTEGER NOT NULL DEFAULT 15,
      overtime_enabled INTEGER NOT NULL DEFAULT 1,
      overtime_rate_multiplier REAL NOT NULL DEFAULT 1.0,
      weekly_holiday INTEGER NOT NULL DEFAULT 0,
      paid_leave_per_month INTEGER NOT NULL DEFAULT 1,
      commission_type TEXT NOT NULL DEFAULT 'fixed_per_mattress' CHECK (commission_type IN ('fixed_per_mattress', 'fixed_per_order', 'percentage')),
      commission_value REAL NOT NULL DEFAULT 0,
      commission_trigger TEXT NOT NULL DEFAULT 'confirmed' CHECK (commission_trigger IN ('confirmed', 'delivered')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS mattress_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      sku TEXT UNIQUE,
      description TEXT DEFAULT '',
      default_size TEXT NOT NULL DEFAULT 'Queen (72x60)',
      sizes_json TEXT NOT NULL DEFAULT '[]', -- [{size, price, cost}]
      unit_price REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      commission_override_type TEXT CHECK (commission_override_type IN ('fixed_per_unit', 'percentage') OR commission_override_type IS NULL),
      commission_override_value REAL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pillow_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      sku TEXT UNIQUE,
      description TEXT DEFAULT '',
      unit_price REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_costs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_type TEXT NOT NULL CHECK (product_type IN ('mattress', 'pillow')),
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      size TEXT DEFAULT '',
      cost_price REAL NOT NULL,
      effective_from TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS partner_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_name TEXT NOT NULL,
      account_holder TEXT NOT NULL DEFAULT '',
      account_description TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
      date TEXT NOT NULL, -- YYYY-MM-DD
      check_in_time TEXT,
      check_in_lat REAL,
      check_in_lng REAL,
      check_in_accuracy REAL,
      check_out_time TEXT,
      check_out_lat REAL,
      check_out_lng REAL,
      check_out_accuracy REAL,
      total_hours REAL NOT NULL DEFAULT 0,
      expected_hours REAL NOT NULL DEFAULT 6,
      missing_hours REAL NOT NULL DEFAULT 0,
      overtime_hours REAL NOT NULL DEFAULT 0,
      is_late INTEGER NOT NULL DEFAULT 0,
      late_minutes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'checked_in' CHECK (status IN ('checked_in', 'present', 'half_day', 'absent', 'leave', 'holiday')),
      notes TEXT DEFAULT '',
      corrected_by INTEGER REFERENCES users(id),
      correction_reason TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_staff_date ON attendance(staff_id, date);
    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      staff_id INTEGER NOT NULL REFERENCES staff_profiles(id),
      order_date TEXT NOT NULL, -- YYYY-MM-DD
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_address TEXT NOT NULL,
      order_source TEXT NOT NULL CHECK (order_source IN ('Advertisement', 'Instagram', 'Call', 'Other')),
      order_source_other TEXT DEFAULT '',
      payment_type TEXT NOT NULL CHECK (payment_type IN ('Advance Payment', 'Full Payment')),
      total_bill REAL NOT NULL DEFAULT 0,
      amount_paid REAL NOT NULL DEFAULT 0,
      remaining_balance REAL NOT NULL DEFAULT 0,
      partner_account_id INTEGER REFERENCES partner_accounts(id) ON DELETE SET NULL,
      partner_account_text TEXT NOT NULL DEFAULT '',
      sender_description TEXT DEFAULT '',
      expected_delivery_date TEXT DEFAULT '',
      additional_notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Confirmed', 'Delivered', 'Cancelled')),
      total_product_cost REAL NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_orders_staff ON orders(staff_id);
    CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(order_date);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK (item_type IN ('mattress', 'pillow')),
      product_id INTEGER,
      product_name TEXT NOT NULL,
      description TEXT DEFAULT '',
      size TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      unit_cost_snapshot REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      line_cost REAL NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Bank/UPI',
      partner_account_text TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      recorded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
    CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
      leave_type TEXT NOT NULL CHECK (leave_type IN ('Sick Leave', 'Casual Leave', 'Emergency Leave', 'Unpaid Leave', 'Other')),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      total_days INTEGER NOT NULL DEFAULT 1,
      is_paid INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
      admin_response TEXT DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id),
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_leave_staff ON leave_requests(staff_id);
    CREATE INDEX IF NOT EXISTS idx_leave_status ON leave_requests(status);

    CREATE TABLE IF NOT EXISTS salary_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL, -- 1..12
      snapshot_monthly_salary REAL NOT NULL,
      snapshot_working_days INTEGER NOT NULL,
      snapshot_daily_hours REAL NOT NULL,
      snapshot_daily_rate REAL NOT NULL,
      snapshot_hourly_rate REAL NOT NULL,
      present_days REAL NOT NULL DEFAULT 0,
      paid_leave_days REAL NOT NULL DEFAULT 0,
      unpaid_leave_days REAL NOT NULL DEFAULT 0,
      absent_days REAL NOT NULL DEFAULT 0,
      total_worked_hours REAL NOT NULL DEFAULT 0,
      required_hours REAL NOT NULL DEFAULT 0,
      missing_hours REAL NOT NULL DEFAULT 0,
      overtime_hours REAL NOT NULL DEFAULT 0,
      attendance_deduction REAL NOT NULL DEFAULT 0,
      leave_deduction REAL NOT NULL DEFAULT 0,
      overtime_bonus REAL NOT NULL DEFAULT 0,
      base_earned_salary REAL NOT NULL DEFAULT 0,
      commission_earned REAL NOT NULL DEFAULT 0,
      gross_earnings REAL NOT NULL DEFAULT 0,
      net_salary REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
      approved_by INTEGER REFERENCES users(id),
      approved_at TEXT,
      paid_at TEXT,
      payment_reference TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(staff_id, year, month)
    );

    CREATE TABLE IF NOT EXISTS commission_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      staff_id INTEGER NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
      order_date TEXT NOT NULL,
      commission_month TEXT NOT NULL, -- YYYY-MM
      trigger_status TEXT NOT NULL,
      basis_amount REAL NOT NULL DEFAULT 0,
      commission_type TEXT NOT NULL,
      commission_value REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'accrued' CHECK (status IN ('accrued', 'approved', 'paid', 'reversed')),
      paid_at TEXT,
      salary_record_id INTEGER REFERENCES salary_records(id) ON DELETE SET NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_commission_staff_month ON commission_records(staff_id, commission_month);

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Transportation', 'Electricity', 'Marketing', 'Office Expenses', 'Other')),
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      description TEXT DEFAULT '',
      receipt_filename TEXT DEFAULT '',
      receipt_original_name TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
    CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

    -- Ensure singleton default salary settings row exists
    INSERT OR IGNORE INTO salary_settings (id) VALUES (1);
  `);
}

export function generateOrderCode(): string {
  const db = getDb();
  const year = new Date().getFullYear();
  const prefix = `ORD-${year}-`;
  const row = db
    .prepare(`SELECT order_code FROM orders WHERE order_code LIKE ? ORDER BY id DESC LIMIT 1`)
    .get(`${prefix}%`) as { order_code: string } | undefined;
  let nextNum = 1;
  if (row?.order_code) {
    const parts = row.order_code.split('-');
    const parsed = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }
  return `${prefix}${String(nextNum).padStart(4, '0')}`;
}

export function generateStaffCode(): string {
  const db = getDb();
  const row = db
    .prepare(`SELECT staff_code FROM staff_profiles ORDER BY id DESC LIMIT 1`)
    .get() as { staff_code: string } | undefined;
  let nextNum = 1;
  if (row?.staff_code) {
    const parts = row.staff_code.split('-');
    const parsed = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }
  return `STF-${String(nextNum).padStart(4, '0')}`;
}
