export interface AuthUser {
  id: number;
  username: string;
  role: 'admin' | 'staff';
  full_name: string;
  staff_id: number | null;
  staff_code: string | null;
}

export interface OrderItem {
  id?: number;
  order_id?: number;
  item_type: 'mattress' | 'pillow';
  product_id?: number | null;
  product_name: string;
  description?: string;
  size?: string;
  quantity: number;
  unit_price?: number;
  unit_cost_snapshot?: number;
  line_total?: number;
  line_cost?: number;
}

export interface PaymentRecord {
  id: number;
  order_id: number;
  amount: number;
  payment_date: string;
  payment_method: string;
  partner_account_text: string;
  notes: string;
  recorded_by_name?: string;
  created_at: string;
}

export type OrderStatus = 'Pending' | 'Confirmed' | 'Delivered' | 'Cancelled';
export type OrderSource = 'Advertisement' | 'Instagram' | 'Call' | 'Other';
export type PaymentType = 'Advance Payment' | 'Full Payment';

export interface Order {
  id: number;
  order_code: string;
  staff_id: number;
  staff_name?: string;
  staff_code?: string;
  order_date: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  order_source: OrderSource;
  order_source_other?: string;
  payment_type: PaymentType;
  total_bill: number;
  amount_paid: number;
  remaining_balance: number;
  partner_account_id?: number | null;
  partner_account_text: string;
  linked_partner_name?: string;
  sender_description: string;
  expected_delivery_date: string;
  additional_notes: string;
  status: OrderStatus;
  total_product_cost?: number;
  commission_amount?: number;
  commission_status?: string;
  items: OrderItem[];
  mattress_items: OrderItem[];
  pillow_items: OrderItem[];
  payments: PaymentRecord[];
  mattress_qty: number;
  pillow_qty: number;
  created_at: string;
  updated_at: string;
}

export interface MattressSize {
  size: string;
  price: number;
  cost?: number;
}

export interface MattressProduct {
  id: number;
  name: string;
  sku?: string;
  description: string;
  default_size: string;
  sizes: MattressSize[];
  unit_price: number;
  unit_cost?: number;
  commission_override_type?: 'fixed_per_unit' | 'percentage' | null;
  commission_override_value?: number | null;
  is_active: boolean;
}

export interface PillowProduct {
  id: number;
  name: string;
  sku?: string;
  description: string;
  unit_price: number;
  unit_cost?: number;
  is_active: boolean;
}

export interface PartnerAccount {
  id: number;
  partner_name: string;
  account_holder: string;
  account_description: string;
  instructions: string;
  is_active: number | boolean;
}

export interface AttendanceRecord {
  id: number;
  staff_id: number;
  staff_name?: string;
  staff_code?: string;
  date: string;
  check_in_time: string | null;
  check_in_lat: number | null;
  check_in_lng: number | null;
  check_in_accuracy: number | null;
  check_out_time: string | null;
  check_out_lat: number | null;
  check_out_lng: number | null;
  check_out_accuracy: number | null;
  total_hours: number;
  expected_hours: number;
  missing_hours: number;
  overtime_hours: number;
  is_late: number;
  late_minutes: number;
  status: 'checked_in' | 'present' | 'half_day' | 'absent' | 'leave' | 'holiday';
  notes: string;
  corrected_by?: number | null;
  corrected_by_name?: string | null;
  correction_reason?: string;
}

export interface LeaveRequest {
  id: number;
  staff_id: number;
  staff_name?: string;
  staff_code?: string;
  leave_type: 'Sick Leave' | 'Casual Leave' | 'Emergency Leave' | 'Unpaid Leave' | 'Other';
  start_date: string;
  end_date: string;
  total_days: number;
  is_paid: number;
  reason: string;
  description: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  admin_response: string;
  reviewer_name?: string;
  reviewed_at?: string;
  created_at: string;
}

export interface StaffProfile {
  id: number;
  user_id: number;
  username?: string;
  staff_code: string;
  full_name: string;
  phone: string;
  address: string;
  joining_date: string;
  employment_status: 'active' | 'inactive';
  monthly_salary: number;
  working_days: number;
  daily_hours: number;
  office_start_time: string;
  office_end_time: string;
  grace_minutes: number;
  overtime_enabled: number | boolean;
  overtime_rate_multiplier: number;
  weekly_holiday: number;
  paid_leave_per_month: number;
  commission_type: 'fixed_per_mattress' | 'fixed_per_order' | 'percentage';
  commission_value: number;
  commission_trigger: 'confirmed' | 'delivered';
  total_orders?: number;
  month_hours?: number;
  today_status?: string | null;
  today_check_in?: string | null;
  today_check_out?: string | null;
  pending_leaves?: number;
  on_leave_today?: boolean;
  last_login_at?: string;
}

export interface SalaryRecord {
  record_id?: number;
  id?: number;
  staff_id: number;
  staff_name?: string;
  staff_code?: string;
  year: number;
  month: number;
  snapshot_monthly_salary: number;
  snapshot_working_days: number;
  snapshot_daily_hours: number;
  snapshot_daily_rate: number;
  snapshot_hourly_rate: number;
  present_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
  absent_days: number;
  total_worked_hours: number;
  required_hours: number;
  missing_hours: number;
  overtime_hours: number;
  attendance_deduction: number;
  leave_deduction: number;
  overtime_bonus: number;
  base_earned_salary: number;
  commission_earned: number;
  gross_earnings: number;
  net_salary: number;
  status: 'draft' | 'approved' | 'paid';
  approved_at?: string | null;
  paid_at?: string | null;
  payment_reference?: string;
  notes?: string;
}

export interface CommissionRecord {
  id: number;
  order_id: number;
  order_code?: string;
  customer_name?: string;
  total_bill?: number;
  order_status?: string;
  staff_id: number;
  staff_name?: string;
  staff_code?: string;
  order_date: string;
  commission_month: string;
  trigger_status: string;
  basis_amount: number;
  commission_type: string;
  commission_value: number;
  amount: number;
  status: 'accrued' | 'approved' | 'paid' | 'reversed';
  paid_at?: string;
  notes?: string;
}

export interface ExpenseRecord {
  id: number;
  expense_name: string;
  category: 'Transportation' | 'Electricity' | 'Marketing' | 'Office Expenses' | 'Other';
  amount: number;
  expense_date: string;
  description: string;
  receipt_filename?: string;
  receipt_original_name?: string;
  created_by_name?: string;
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor_user_id: number | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  before_json?: string | null;
  after_json?: string | null;
  created_at: string;
}

export interface ProfitMetrics {
  start_date: string;
  end_date: string;
  total_orders: number;
  confirmed_orders: number;
  pending_orders: number;
  delivered_orders: number;
  cancelled_orders: number;
  mattresses_sold: number;
  pillows_sold: number;
  total_sales: number;
  total_collections: number;
  outstanding_balance: number;
  total_product_cost: number;
  gross_profit: number;
  total_expenses: number;
  total_salary_paid: number;
  total_salary_expense: number;
  total_commission: number;
  total_commission_paid: number;
  net_profit: number;
}
