import { getDb } from './db.js';

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '09:30').split(':').map((x) => parseInt(x, 10));
  return (Number.isNaN(h) ? 9 : h) * 60 + (Number.isNaN(m) ? 0 : m);
}

export function computeDateRangeDays(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
  return Math.floor((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
}

export function getMonthBounds(year: number, month: number): { start: string; end: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = daysInMonth(year, month);
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function enumerateDates(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const cur = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return result;
}

export function computeAttendanceMetrics(
  checkInIso: string | null,
  checkOutIso: string | null,
  officeStartTime: string,
  expectedDailyHours: number,
  graceMinutes: number
): {
  totalHours: number;
  missingHours: number;
  overtimeHours: number;
  isLate: boolean;
  lateMinutes: number;
  status: 'checked_in' | 'present' | 'half_day' | 'absent';
} {
  if (!checkInIso) {
    return {
      totalHours: 0,
      missingHours: round2(expectedDailyHours),
      overtimeHours: 0,
      isLate: false,
      lateMinutes: 0,
      status: 'absent',
    };
  }

  const inDate = new Date(checkInIso);
  const inMinutesOfDay = inDate.getHours() * 60 + inDate.getMinutes();
  const officeStartMinutes = parseTimeToMinutes(officeStartTime);
  const diffLate = inMinutesOfDay - officeStartMinutes;
  const isLate = diffLate > graceMinutes;
  const lateMinutes = diffLate > graceMinutes ? diffLate : 0;

  if (!checkOutIso) {
    return {
      totalHours: 0,
      missingHours: 0,
      overtimeHours: 0,
      isLate,
      lateMinutes,
      status: 'checked_in',
    };
  }

  const outDate = new Date(checkOutIso);
  const elapsedMs = Math.max(0, outDate.getTime() - inDate.getTime());
  const totalHours = round2(elapsedMs / (1000 * 60 * 60));
  const missingHours = round2(Math.max(0, expectedDailyHours - totalHours));
  const overtimeHours = round2(Math.max(0, totalHours - expectedDailyHours));
  const status: 'present' | 'half_day' | 'absent' =
    totalHours <= 0 ? 'absent' : totalHours < expectedDailyHours * 0.5 ? 'half_day' : 'present';

  return { totalHours, missingHours, overtimeHours, isLate, lateMinutes, status };
}

/**
 * Syncs commission record for an order — idempotent, prevents double-counting,
 * automatically updates amount on edits, and reverses when cancelled or below trigger.
 */
export function syncCommissionForOrder(orderId: number): void {
  const db = getDb();
  const order = db
    .prepare(
      `SELECT id, staff_id, order_date, total_bill, status
       FROM orders WHERE id = ?`
    )
    .get(orderId) as
    | { id: number; staff_id: number; order_date: string; total_bill: number; status: string }
    | undefined;
  if (!order) return;

  const staff = db
    .prepare(
      `SELECT id, commission_type, commission_value, commission_trigger
       FROM staff_profiles WHERE id = ?`
    )
    .get(order.staff_id) as
    | {
        id: number;
        commission_type: 'fixed_per_mattress' | 'fixed_per_order' | 'percentage';
        commission_value: number;
        commission_trigger: 'confirmed' | 'delivered';
      }
    | undefined;
  if (!staff) return;

  const existing = db
    .prepare(`SELECT id, status FROM commission_records WHERE order_id = ?`)
    .get(order.id) as { id: number; status: string } | undefined;

  // Never overwrite already-paid commission records automatically unless order is cancelled
  const eligible =
    staff.commission_trigger === 'confirmed'
      ? order.status === 'Confirmed' || order.status === 'Delivered'
      : order.status === 'Delivered';

  const commissionMonth = order.order_date.slice(0, 7);

  if (!eligible) {
    if (existing) {
      if (existing.status === 'paid' && order.status !== 'Cancelled') return;
      db.prepare(
        `UPDATE commission_records
         SET status = 'reversed', amount = 0, notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(`Order status is ${order.status}`, existing.id);
    }
    return;
  }

  // Calculate commission considering optional mattress product overrides
  const items = db
    .prepare(
      `SELECT oi.item_type, oi.product_id, oi.quantity, oi.line_total,
              mp.commission_override_type, mp.commission_override_value
       FROM order_items oi
       LEFT JOIN mattress_products mp ON oi.item_type = 'mattress' AND oi.product_id = mp.id
       WHERE oi.order_id = ?`
    )
    .all(order.id) as Array<{
    item_type: string;
    product_id: number | null;
    quantity: number;
    line_total: number;
    commission_override_type: 'fixed_per_unit' | 'percentage' | null;
    commission_override_value: number | null;
  }>;

  let amount = 0;
  let usedOverride = false;
  let totalMattressQty = 0;

  for (const item of items) {
    if (item.item_type === 'mattress') {
      totalMattressQty += Number(item.quantity || 0);
      if (item.commission_override_type && item.commission_override_value != null) {
        usedOverride = true;
        if (item.commission_override_type === 'fixed_per_unit') {
          amount += item.commission_override_value * item.quantity;
        } else {
          amount += (item.line_total * item.commission_override_value) / 100;
        }
      }
    }
  }

  if (!usedOverride) {
    if (staff.commission_type === 'percentage') {
      amount = (order.total_bill * staff.commission_value) / 100;
    } else if (staff.commission_type === 'fixed_per_order') {
      amount = staff.commission_value;
    } else {
      amount = staff.commission_value * Math.max(0, totalMattressQty);
    }
  }

  amount = round2(amount);

  if (existing) {
    if (existing.status === 'paid') {
      // Preserve paid historical commissions
      return;
    }
    const nextStatus = existing.status === 'approved' ? 'approved' : 'accrued';
    db.prepare(
      `UPDATE commission_records
       SET staff_id = ?, order_date = ?, commission_month = ?, trigger_status = ?,
           basis_amount = ?, commission_type = ?, commission_value = ?, amount = ?,
           status = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      order.staff_id,
      order.order_date,
      commissionMonth,
      staff.commission_trigger,
      order.total_bill,
      usedOverride ? 'product_override' : staff.commission_type,
      staff.commission_value,
      amount,
      nextStatus,
      usedOverride ? 'Calculated with product commission override' : '',
      existing.id
    );
  } else {
    db.prepare(
      `INSERT INTO commission_records
        (order_id, staff_id, order_date, commission_month, trigger_status, basis_amount, commission_type, commission_value, amount, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'accrued', ?)`
    ).run(
      order.id,
      order.staff_id,
      order.order_date,
      commissionMonth,
      staff.commission_trigger,
      order.total_bill,
      usedOverride ? 'product_override' : staff.commission_type,
      staff.commission_value,
      amount,
      usedOverride ? 'Calculated with product commission override' : ''
    );
  }
}

export interface SalaryCalculationResult {
  staff_id: number;
  staff_name: string;
  staff_code: string;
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
  record_id?: number;
  paid_at?: string | null;
  approved_at?: string | null;
  payment_reference?: string;
  notes?: string;
}

/**
 * Calculates live salary for a staff member in a given year/month using actual attendance,
 * approved leave records, and commissions. If a salary record is already 'approved' or 'paid',
 * returns the preserved historical snapshot so future setting changes NEVER mutate history!
 */
export function calculateSalaryForMonth(
  staffId: number,
  year: number,
  month: number,
  forcePreview = false
): SalaryCalculationResult | null {
  const db = getDb();

  const existing = db
    .prepare(
      `SELECT sr.*, sp.full_name AS staff_name, sp.staff_code
       FROM salary_records sr
       JOIN staff_profiles sp ON sp.id = sr.staff_id
       WHERE sr.staff_id = ? AND sr.year = ? AND sr.month = ?`
    )
    .get(staffId, year, month) as any;

  if (existing && (existing.status === 'approved' || existing.status === 'paid') && !forcePreview) {
    return {
      record_id: existing.id,
      staff_id: existing.staff_id,
      staff_name: existing.staff_name,
      staff_code: existing.staff_code,
      year: existing.year,
      month: existing.month,
      snapshot_monthly_salary: existing.snapshot_monthly_salary,
      snapshot_working_days: existing.snapshot_working_days,
      snapshot_daily_hours: existing.snapshot_daily_hours,
      snapshot_daily_rate: existing.snapshot_daily_rate,
      snapshot_hourly_rate: existing.snapshot_hourly_rate,
      present_days: existing.present_days,
      paid_leave_days: existing.paid_leave_days,
      unpaid_leave_days: existing.unpaid_leave_days,
      absent_days: existing.absent_days,
      total_worked_hours: existing.total_worked_hours,
      required_hours: existing.required_hours,
      missing_hours: existing.missing_hours,
      overtime_hours: existing.overtime_hours,
      attendance_deduction: existing.attendance_deduction,
      leave_deduction: existing.leave_deduction,
      overtime_bonus: existing.overtime_bonus,
      base_earned_salary: existing.base_earned_salary,
      commission_earned: existing.commission_earned,
      gross_earnings: existing.gross_earnings,
      net_salary: existing.net_salary,
      status: existing.status,
      paid_at: existing.paid_at,
      approved_at: existing.approved_at,
      payment_reference: existing.payment_reference || '',
      notes: existing.notes || '',
    };
  }

  const staff = db
    .prepare(`SELECT * FROM staff_profiles WHERE id = ?`)
    .get(staffId) as any;
  if (!staff) return null;

  const settings = db.prepare(`SELECT * FROM salary_settings WHERE id = 1`).get() as any;

  const monthlySalary = Number(staff.monthly_salary || 0);
  const workingDays = Math.max(1, Number(staff.working_days || settings.working_days || 27));
  const dailyHours = Math.max(0.5, Number(staff.daily_hours || settings.daily_hours || 6));
  const overtimeEnabled = Boolean(staff.overtime_enabled ?? settings.overtime_enabled);
  const overtimeMultiplier = Number(staff.overtime_rate_multiplier || settings.overtime_rate_multiplier || 1);
  const deductionEnabled = Boolean(settings.deduction_enabled);
  const unpaidMode = settings.unpaid_leave_deduction_mode || 'daily_rate';

  // Exact formula from specification:
  // Daily Salary = Monthly Salary / Working Days
  // Hourly Salary = Daily Salary / Daily Working Hours
  const dailyRate = round2(monthlySalary / workingDays);
  const hourlyRate = round2(dailyRate / dailyHours);

  const { start, end } = getMonthBounds(year, month);

  const attendanceRows = db
    .prepare(
      `SELECT * FROM attendance
       WHERE staff_id = ? AND date >= ? AND date <= ?
       ORDER BY date ASC`
    )
    .all(staffId, start, end) as any[];

  // Aggregate by day
  const attendanceByDate = new Map<string, any[]>();
  for (const row of attendanceRows) {
    const arr = attendanceByDate.get(row.date) || [];
    arr.push(row);
    attendanceByDate.set(row.date, arr);
  }

  let presentDays = 0;
  let totalWorkedHours = 0;
  let missingHoursFromPresent = 0;
  let overtimeHours = 0;
  let absentDaysMarked = 0;

  for (const [, dayRows] of attendanceByDate) {
    const worked = dayRows.reduce((sum, r) => sum + Number(r.total_hours || 0), 0);
    const hasAbsent = dayRows.every((r) => r.status === 'absent');
    const hasHoliday = dayRows.some((r) => r.status === 'holiday');
    const hasLeave = dayRows.some((r) => r.status === 'leave');
    if (hasHoliday || hasLeave) continue;
    if (hasAbsent || worked === 0) {
      if (dayRows.some((r) => r.status === 'checked_in')) {
        // Incomplete session still open; count half pending without crashing
        continue;
      }
      absentDaysMarked += 1;
      continue;
    }
    presentDays += 1;
    totalWorkedHours += worked;
    if (worked < dailyHours) {
      missingHoursFromPresent += dailyHours - worked;
    } else if (worked > dailyHours) {
      overtimeHours += worked - dailyHours;
    }
  }

  // Approved leaves overlapping this month
  const leaves = db
    .prepare(
      `SELECT * FROM leave_requests
       WHERE staff_id = ? AND status = 'Approved'
         AND start_date <= ? AND end_date >= ?`
    )
    .all(staffId, end, start) as any[];

  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  const leaveDates = new Set<string>();
  for (const lv of leaves) {
    const overlapStart = lv.start_date > start ? lv.start_date : start;
    const overlapEnd = lv.end_date < end ? lv.end_date : end;
    for (const d of enumerateDates(overlapStart, overlapEnd)) {
      if (leaveDates.has(d)) continue;
      leaveDates.add(d);
      if (lv.is_paid) {
        paidLeaveDays += 1;
      } else {
        unpaidLeaveDays += 1;
      }
    }
  }

  const totalWorkedRounded = round2(totalWorkedHours);
  const missingHoursRounded = round2(missingHoursFromPresent);
  const overtimeHoursRounded = round2(overtimeHours);

  // Deductions: missing hours on worked days + unpaid leaves + explicitly marked absent days
  const attendanceDeduction = deductionEnabled ? round2(missingHoursRounded * hourlyRate) : 0;
  const leaveDeduction =
    deductionEnabled && unpaidMode === 'daily_rate'
      ? round2((unpaidLeaveDays + absentDaysMarked) * dailyRate)
      : 0;
  const overtimeBonus = overtimeEnabled
    ? round2(overtimeHoursRounded * hourlyRate * overtimeMultiplier)
    : 0;

  const baseEarnedSalary = round2(
    Math.max(0, monthlySalary - attendanceDeduction - leaveDeduction + overtimeBonus)
  );

  // Commissions earned in this month (not reversed)
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const commRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM commission_records
       WHERE staff_id = ? AND commission_month = ? AND status != 'reversed'`
    )
    .get(staffId, monthPrefix) as { total: number };
  const commissionEarned = round2(Number(commRow?.total || 0));

  const grossEarnings = round2(baseEarnedSalary + commissionEarned);
  const netSalary = round2(baseEarnedSalary + commissionEarned);
  const requiredHours = round2(presentDays * dailyHours);

  return {
    record_id: existing?.id,
    staff_id: staff.id,
    staff_name: staff.full_name,
    staff_code: staff.staff_code,
    year,
    month,
    snapshot_monthly_salary: monthlySalary,
    snapshot_working_days: workingDays,
    snapshot_daily_hours: dailyHours,
    snapshot_daily_rate: dailyRate,
    snapshot_hourly_rate: hourlyRate,
    present_days: presentDays,
    paid_leave_days: paidLeaveDays,
    unpaid_leave_days: unpaidLeaveDays,
    absent_days: absentDaysMarked,
    total_worked_hours: totalWorkedRounded,
    required_hours: requiredHours,
    missing_hours: missingHoursRounded,
    overtime_hours: overtimeHoursRounded,
    attendance_deduction: attendanceDeduction,
    leave_deduction: leaveDeduction,
    overtime_bonus: overtimeBonus,
    base_earned_salary: baseEarnedSalary,
    commission_earned: commissionEarned,
    gross_earnings: grossEarnings,
    net_salary: netSalary,
    status: existing?.status || 'draft',
    paid_at: existing?.paid_at || null,
    approved_at: existing?.approved_at || null,
    payment_reference: existing?.payment_reference || '',
    notes: existing?.notes || '',
  };
}

export function getProfitMetrics(startDate: string, endDate: string) {
  const db = getDb();

  // Active non-cancelled orders for Sales Revenue & Product Cost
  const orderAgg = db
    .prepare(
      `SELECT
         COUNT(*) AS total_orders,
         SUM(CASE WHEN status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed_orders,
         SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending_orders,
         SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) AS delivered_orders,
         SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled_orders,
         COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_bill ELSE 0 END), 0) AS total_sales,
         COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_product_cost ELSE 0 END), 0) AS total_product_cost,
         COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN remaining_balance ELSE 0 END), 0) AS outstanding_balance
       FROM orders
       WHERE order_date >= ? AND order_date <= ?`
    )
    .get(startDate, endDate) as any;

  // Actual cash collections recorded in payments table within the date range
  const payAgg = db
    .prepare(
      `SELECT COALESCE(SUM(p.amount), 0) AS total_collections
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE o.status != 'Cancelled' AND p.payment_date >= ? AND p.payment_date <= ?`
    )
    .get(startDate, endDate) as { total_collections: number };

  // Quantities sold (non-cancelled)
  const itemAgg = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN oi.item_type = 'mattress' THEN oi.quantity ELSE 0 END), 0) AS mattresses_sold,
         COALESCE(SUM(CASE WHEN oi.item_type = 'pillow' THEN oi.quantity ELSE 0 END), 0) AS pillows_sold
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'Cancelled' AND o.order_date >= ? AND o.order_date <= ?`
    )
    .get(startDate, endDate) as { mattresses_sold: number; pillows_sold: number };

  // Business expenses
  const expAgg = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total_expenses
       FROM expenses
       WHERE expense_date >= ? AND expense_date <= ?`
    )
    .get(startDate, endDate) as { total_expenses: number };

  // Salary expenses (base salary portion of approved/paid salary records for overlapping months)
  const startYm = startDate.slice(0, 7);
  const endYm = endDate.slice(0, 7);
  const salAgg = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'paid' THEN base_earned_salary ELSE 0 END), 0) AS total_salary_paid,
         COALESCE(SUM(CASE WHEN status IN ('approved', 'paid') THEN base_earned_salary ELSE 0 END), 0) AS total_salary_expense
       FROM salary_records
       WHERE printf('%04d-%02d', year, month) >= ? AND printf('%04d-%02d', year, month) <= ?`
    )
    .get(startYm, endYm) as { total_salary_paid: number; total_salary_expense: number };

  // Commission expenses (non-reversed commissions on orders in date range)
  const commAgg = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status != 'reversed' THEN amount ELSE 0 END), 0) AS total_commission,
         COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) AS total_commission_paid
       FROM commission_records
       WHERE order_date >= ? AND order_date <= ?`
    )
    .get(startDate, endDate) as { total_commission: number; total_commission_paid: number };

  const totalSales = round2(Number(orderAgg?.total_sales || 0));
  const totalCollections = round2(Number(payAgg?.total_collections || 0));
  const outstandingBalance = round2(Number(orderAgg?.outstanding_balance || 0));
  const totalProductCost = round2(Number(orderAgg?.total_product_cost || 0));
  const totalExpenses = round2(Number(expAgg?.total_expenses || 0));
  const totalSalaryPaid = round2(Number(salAgg?.total_salary_paid || 0));
  const totalSalaryExpense = round2(Number(salAgg?.total_salary_expense || 0));
  const totalCommission = round2(Number(commAgg?.total_commission || 0));
  const totalCommissionPaid = round2(Number(commAgg?.total_commission_paid || 0));

  // Net Profit = Sales Revenue - Product Costs - Business Expenses - Salary Expenses - Commission Expenses
  const netProfit = round2(
    totalSales - totalProductCost - totalExpenses - totalSalaryExpense - totalCommission
  );

  return {
    start_date: startDate,
    end_date: endDate,
    total_orders: Number(orderAgg?.total_orders || 0),
    confirmed_orders: Number(orderAgg?.confirmed_orders || 0),
    pending_orders: Number(orderAgg?.pending_orders || 0),
    delivered_orders: Number(orderAgg?.delivered_orders || 0),
    cancelled_orders: Number(orderAgg?.cancelled_orders || 0),
    mattresses_sold: Number(itemAgg?.mattresses_sold || 0),
    pillows_sold: Number(itemAgg?.pillows_sold || 0),
    total_sales: totalSales,
    total_collections: totalCollections,
    outstanding_balance: outstandingBalance,
    total_product_cost: totalProductCost,
    gross_profit: round2(totalSales - totalProductCost),
    total_expenses: totalExpenses,
    total_salary_paid: totalSalaryPaid,
    total_salary_expense: totalSalaryExpense,
    total_commission: totalCommission,
    total_commission_paid: totalCommissionPaid,
    net_profit: netProfit,
  };
}
