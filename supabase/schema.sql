-- ============================================================
-- SleepCore Mattress Business Management & Staff Admin System
-- Supabase PostgreSQL Schema
-- Run this in Supabase Dashboard → SQL Editor → New Query
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users (Auth for separate Admin & Staff portals)
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
  full_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

-- 2. Global Salary / Business Settings (singleton id=1)
CREATE TABLE IF NOT EXISTS salary_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  business_name TEXT NOT NULL DEFAULT 'SleepCore Mattresses',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  working_days INTEGER NOT NULL DEFAULT 27,
  daily_hours NUMERIC(6,2) NOT NULL DEFAULT 6,
  office_start_time TEXT NOT NULL DEFAULT '09:30',
  office_end_time TEXT NOT NULL DEFAULT '15:30',
  grace_minutes INTEGER NOT NULL DEFAULT 15,
  overtime_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  overtime_rate_multiplier NUMERIC(6,2) NOT NULL DEFAULT 1.0,
  weekly_holiday INTEGER NOT NULL DEFAULT 0,
  paid_leave_per_month INTEGER NOT NULL DEFAULT 1,
  unpaid_leave_deduction_mode TEXT NOT NULL DEFAULT 'daily_rate' CHECK (unpaid_leave_deduction_mode IN ('daily_rate', 'none')),
  deduction_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  default_commission_trigger TEXT NOT NULL DEFAULT 'confirmed' CHECK (default_commission_trigger IN ('confirmed', 'delivered')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO salary_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 3. Staff Profiles
CREATE TABLE IF NOT EXISTS staff_profiles (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  staff_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  joining_date DATE NOT NULL,
  employment_status TEXT NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active', 'inactive')),
  monthly_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  working_days INTEGER NOT NULL DEFAULT 27,
  daily_hours NUMERIC(6,2) NOT NULL DEFAULT 6,
  office_start_time TEXT NOT NULL DEFAULT '09:30',
  office_end_time TEXT NOT NULL DEFAULT '15:30',
  grace_minutes INTEGER NOT NULL DEFAULT 15,
  overtime_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  overtime_rate_multiplier NUMERIC(6,2) NOT NULL DEFAULT 1.0,
  weekly_holiday INTEGER NOT NULL DEFAULT 0,
  paid_leave_per_month INTEGER NOT NULL DEFAULT 1,
  commission_type TEXT NOT NULL DEFAULT 'fixed_per_mattress' CHECK (commission_type IN ('fixed_per_mattress', 'fixed_per_order', 'percentage')),
  commission_value NUMERIC(12,2) NOT NULL DEFAULT 0,
  commission_trigger TEXT NOT NULL DEFAULT 'confirmed' CHECK (commission_trigger IN ('confirmed', 'delivered')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Mattress Products
CREATE TABLE IF NOT EXISTS mattress_products (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  default_size TEXT NOT NULL DEFAULT 'Queen (72x60)',
  sizes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  commission_override_type TEXT CHECK (commission_override_type IN ('fixed_per_unit', 'percentage') OR commission_override_type IS NULL),
  commission_override_value NUMERIC(12,2),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Pillow Products
CREATE TABLE IF NOT EXISTS pillow_products (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Historical Product Cost Log
CREATE TABLE IF NOT EXISTS product_costs (
  id BIGSERIAL PRIMARY KEY,
  product_type TEXT NOT NULL CHECK (product_type IN ('mattress', 'pillow')),
  product_id BIGINT NOT NULL,
  product_name TEXT NOT NULL,
  size TEXT NOT NULL DEFAULT '',
  cost_price NUMERIC(12,2) NOT NULL,
  effective_from DATE NOT NULL,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Partner Receiving Accounts
CREATE TABLE IF NOT EXISTS partner_accounts (
  id BIGSERIAL PRIMARY KEY,
  partner_name TEXT NOT NULL,
  account_holder TEXT NOT NULL DEFAULT '',
  account_description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Attendance (GPS check-in/out + audited corrections)
CREATE TABLE IF NOT EXISTS attendance (
  id BIGSERIAL PRIMARY KEY,
  staff_id BIGINT NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  check_in_time TIMESTAMPTZ,
  check_in_lat DOUBLE PRECISION,
  check_in_lng DOUBLE PRECISION,
  check_in_accuracy DOUBLE PRECISION,
  check_out_time TIMESTAMPTZ,
  check_out_lat DOUBLE PRECISION,
  check_out_lng DOUBLE PRECISION,
  check_out_accuracy DOUBLE PRECISION,
  total_hours NUMERIC(6,2) NOT NULL DEFAULT 0,
  expected_hours NUMERIC(6,2) NOT NULL DEFAULT 6,
  missing_hours NUMERIC(6,2) NOT NULL DEFAULT 0,
  overtime_hours NUMERIC(6,2) NOT NULL DEFAULT 0,
  is_late BOOLEAN NOT NULL DEFAULT FALSE,
  late_minutes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'checked_in' CHECK (status IN ('checked_in', 'present', 'half_day', 'absent', 'leave', 'holiday')),
  notes TEXT NOT NULL DEFAULT '',
  corrected_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  correction_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attendance_staff_date ON attendance (staff_id, date);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance (date);
-- Prevent duplicate open check-in sessions at the database level too!
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_single_open
  ON attendance (staff_id)
  WHERE check_out_time IS NULL AND status = 'checked_in';

-- 9. Orders
CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  staff_id BIGINT NOT NULL REFERENCES staff_profiles(id),
  order_date DATE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_address TEXT NOT NULL,
  order_source TEXT NOT NULL CHECK (order_source IN ('Advertisement', 'Instagram', 'Call', 'Other')),
  order_source_other TEXT NOT NULL DEFAULT '',
  payment_type TEXT NOT NULL CHECK (payment_type IN ('Advance Payment', 'Full Payment')),
  total_bill NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
  remaining_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  partner_account_id BIGINT REFERENCES partner_accounts(id) ON DELETE SET NULL,
  partner_account_text TEXT NOT NULL DEFAULT '',
  sender_description TEXT NOT NULL DEFAULT '',
  expected_delivery_date TEXT NOT NULL DEFAULT '',
  additional_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Confirmed', 'Delivered', 'Cancelled')),
  total_product_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_orders_staff ON orders (staff_id);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders (order_date);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);

-- 10. Order Items (preserves unit_cost_snapshot for historical profit)
CREATE TABLE IF NOT EXISTS order_items (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('mattress', 'pillow')),
  product_id BIGINT,
  product_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  unit_cost_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0,
  line_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  line_cost NUMERIC(12,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);

-- 11. Payments (tracks collections separately from sales & balances)
CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL,
  payment_date DATE NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Bank/UPI',
  partner_account_text TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  recorded_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments (order_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments (payment_date);

-- 12. Leave Requests
CREATE TABLE IF NOT EXISTS leave_requests (
  id BIGSERIAL PRIMARY KEY,
  staff_id BIGINT NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  leave_type TEXT NOT NULL CHECK (leave_type IN ('Sick Leave', 'Casual Leave', 'Emergency Leave', 'Unpaid Leave', 'Other')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days INTEGER NOT NULL DEFAULT 1,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  admin_response TEXT NOT NULL DEFAULT '',
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_leave_staff ON leave_requests (staff_id);
CREATE INDEX IF NOT EXISTS idx_leave_status ON leave_requests (status);

-- 13. Salary Records (preserves immutable approved/paid snapshots)
CREATE TABLE IF NOT EXISTS salary_records (
  id BIGSERIAL PRIMARY KEY,
  staff_id BIGINT NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  snapshot_monthly_salary NUMERIC(12,2) NOT NULL,
  snapshot_working_days INTEGER NOT NULL,
  snapshot_daily_hours NUMERIC(6,2) NOT NULL,
  snapshot_daily_rate NUMERIC(12,2) NOT NULL,
  snapshot_hourly_rate NUMERIC(12,2) NOT NULL,
  present_days NUMERIC(6,2) NOT NULL DEFAULT 0,
  paid_leave_days NUMERIC(6,2) NOT NULL DEFAULT 0,
  unpaid_leave_days NUMERIC(6,2) NOT NULL DEFAULT 0,
  absent_days NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_worked_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
  required_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
  missing_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
  overtime_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
  attendance_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  leave_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  overtime_bonus NUMERIC(12,2) NOT NULL DEFAULT 0,
  base_earned_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  commission_earned NUMERIC(12,2) NOT NULL DEFAULT 0,
  gross_earnings NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  approved_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  payment_reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (staff_id, year, month)
);

-- 14. Commission Records (UNIQUE order_id prevents double-counting)
CREATE TABLE IF NOT EXISTS commission_records (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  staff_id BIGINT NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  order_date DATE NOT NULL,
  commission_month TEXT NOT NULL, -- YYYY-MM
  trigger_status TEXT NOT NULL,
  basis_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  commission_type TEXT NOT NULL,
  commission_value NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'accrued' CHECK (status IN ('accrued', 'approved', 'paid', 'reversed')),
  paid_at TIMESTAMPTZ,
  salary_record_id BIGINT REFERENCES salary_records(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_commission_staff_month ON commission_records (staff_id, commission_month);

-- 15. Business Expenses (receipts stored in Supabase Storage bucket 'receipts')
CREATE TABLE IF NOT EXISTS expenses (
  id BIGSERIAL PRIMARY KEY,
  expense_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Transportation', 'Electricity', 'Marketing', 'Office Expenses', 'Other')),
  amount NUMERIC(12,2) NOT NULL,
  expense_date DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  receipt_filename TEXT NOT NULL DEFAULT '',
  receipt_original_name TEXT NOT NULL DEFAULT '',
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses (category);

-- 16. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id BIGINT,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC);

-- 17. Realtime Event Feed (for instant live sync via Supabase Realtime Broadcast/Postgres Changes)
-- Note: Keeping RLS ON with NO public anon policies locks down direct access;
-- the Cloudflare Worker talks to Supabase strictly via the secret SUPABASE_SERVICE_ROLE_KEY.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE mattress_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE pillow_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE commission_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Explicitly grant full access to Supabase server-side service_role only
-- (anon and authenticated roles remain locked out by RLS + no grants)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;

-- Private storage bucket for expense receipts (ignore error if already created)
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO NOTHING;
