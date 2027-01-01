import type { SupabaseClient } from '@supabase/supabase-js';
import { n } from './db';

export function round2(val: number): number {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getMonthBounds(year: number, month: number): { start: string; end: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = daysInMonth(year, month);
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '09:30').split(':').map((x) => parseInt(x, 10));
  return (Number.isNaN(h) ? 9 : h) * 60 + (Number.isNaN(m) ? 0 : m);
}

export function computeDateRangeDays(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
  return Math.floor((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
}

export function enumerateDates(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const cur = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  while (cur <= end) {
    result.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return result;
}

export function computeAttendanceMetrics(
  checkInIso: string | null,
  checkOutIso: string | null,
  officeStartTime: string,
  expectedDailyHours: number,
  graceMinutes: number
) {
  if (!checkInIso) {
    return {
      totalHours: 0,
      missingHours: round2(expectedDailyHours),
      overtimeHours: 0,
      isLate: false,
      lateMinutes: 0,
      status: 'absent' as const,
    };
  }
  const inDate = new Date(checkInIso);
  const inMinutes = inDate.getUTCHours() * 60 + inDate.getUTCMinutes();
  const officeStart = parseTimeToMinutes(officeStartTime);
  const diffLate = inMinutes - officeStart;
  const isLate = diffLate > graceMinutes;
  const lateMinutes = diffLate > graceMinutes ? diffLate : 0;

  if (!checkOutIso) {
    return { totalHours: 0, missingHours: 0, overtimeHours: 0, isLate, lateMinutes, status: 'checked_in' as const };
  }
  const outDate = new Date(checkOutIso);
  const elapsedMs = Math.max(0, outDate.getTime() - inDate.getTime());
  const totalHours = round2(elapsedMs / (1000 * 60 * 60));
  const missingHours = round2(Math.max(0, expectedDailyHours - totalHours));
  const overtimeHours = round2(Math.max(0, totalHours - expectedDailyHours));
  const status = totalHours <= 0 ? 'absent' : totalHours < expectedDailyHours * 0.5 ? 'half_day' : 'present';

  return { totalHours, missingHours, overtimeHours, isLate, lateMinutes, status: status as 'present' | 'half_day' | 'absent' };
}

export async function syncCommissionForOrder(sb: SupabaseClient, orderId: number): Promise<void> {
  const { data: order } = await sb
    .from('orders')
    .select('id, staff_id, order_date, total_bill, status')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return;

  const { data: staff } = await sb
    .from('staff_profiles')
    .select('id, commission_type, commission_value, commission_trigger')
    .eq('id', order.staff_id)
    .maybeSingle();
  if (!staff) return;

  const { data: existing } = await sb
    .from('commission_records')
    .select('id, status')
    .eq('order_id', order.id)
    .maybeSingle();

  const eligible =
    staff.commission_trigger === 'confirmed'
      ? order.status === 'Confirmed' || order.status === 'Delivered'
      : order.status === 'Delivered';

  const commissionMonth = String(order.order_date).slice(0, 7);

  if (!eligible) {
    if (existing) {
      if (existing.status === 'paid' && order.status !== 'Cancelled') return;
      await sb
        .from('commission_records')
        .update({ status: 'reversed', amount: 0, notes: `Order status is ${order.status}`, updated_at: new Date().toISOString() })
        .eq('id', existing.id);
    }
    return;
  }

  const { data: items } = await sb
    .from('order_items')
    .select('item_type, product_id, quantity, line_total')
    .eq('order_id', order.id);

  const mattressIds = (items || [])
    .filter((i) => i.item_type === 'mattress' && i.product_id)
    .map((i) => i.product_id);

  const overrideMap = new Map<number, { type: string; value: number }>();
  if (mattressIds.length > 0) {
    const { data: prods } = await sb
      .from('mattress_products')
      .select('id, commission_override_type, commission_override_value')
      .in('id', mattressIds);
    for (const p of prods || []) {
      if (p.commission_override_type && p.commission_override_value != null) {
        overrideMap.set(Number(p.id), {
          type: p.commission_override_type,
          value: n(p.commission_override_value),
        });
      }
    }
  }

  let amount = 0;
  let usedOverride = false;
  let totalMattressQty = 0;
  for (const item of items || []) {
    if (item.item_type === 'mattress') {
      const qty = n(item.quantity);
      totalMattressQty += qty;
      const ov = item.product_id ? overrideMap.get(Number(item.product_id)) : null;
      if (ov) {
        usedOverride = true;
        amount += ov.type === 'fixed_per_unit' ? ov.value * qty : (n(item.line_total) * ov.value) / 100;
      }
    }
  }

  if (!usedOverride) {
    const cv = n(staff.commission_value);
    if (staff.commission_type === 'percentage') {
      amount = (n(order.total_bill) * cv) / 100;
    } else if (staff.commission_type === 'fixed_per_order') {
      amount = cv;
    } else {
      amount = cv * Math.max(0, totalMattressQty);
    }
  }
  amount = round2(amount);

  if (existing) {
    if (existing.status === 'paid') return;
    await sb
      .from('commission_records')
      .update({
        staff_id: order.staff_id,
        order_date: order.order_date,
        commission_month: commissionMonth,
        trigger_status: staff.commission_trigger,
        basis_amount: n(order.total_bill),
        commission_type: usedOverride ? 'product_override' : staff.commission_type,
        commission_value: n(staff.commission_value),
        amount,
        status: existing.status === 'approved' ? 'approved' : 'accrued',
        notes: usedOverride ? 'Calculated with product commission override' : '',
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id);
  } else {
    await sb.from('commission_records').insert({
      order_id: order.id,
      staff_id: order.staff_id,
      order_date: order.order_date,
      commission_month: commissionMonth,
      trigger_status: staff.commission_trigger,
      basis_amount: n(order.total_bill),
      commission_type: usedOverride ? 'product_override' : staff.commission_type,
      commission_value: n(staff.commission_value),
      amount,
      status: 'accrued',
      notes: usedOverride ? 'Calculated with product commission override' : '',
    });
  }
}

export async function calculateSalaryForMonth(
  sb: SupabaseClient,
  staffId: number,
  year: number,
  month: number,
  forcePreview = false
) {
  const { data: existing } = await sb
    .from('salary_records')
    .select('*, staff_profiles(full_name, staff_code)')
    .eq('staff_id', staffId)
    .eq('year', year)
    .eq('month', month)
    .maybeSingle();

  if (existing && (existing.status === 'approved' || existing.status === 'paid') && !forcePreview) {
    return {
      record_id: Number(existing.id),
      staff_id: Number(existing.staff_id),
      staff_name: (existing.staff_profiles as any)?.full_name || '',
      staff_code: (existing.staff_profiles as any)?.staff_code || '',
      year: existing.year,
      month: existing.month,
      snapshot_monthly_salary: n(existing.snapshot_monthly_salary),
      snapshot_working_days: n(existing.snapshot_working_days),
      snapshot_daily_hours: n(existing.snapshot_daily_hours),
      snapshot_daily_rate: n(existing.snapshot_daily_rate),
      snapshot_hourly_rate: n(existing.snapshot_hourly_rate),
      present_days: n(existing.present_days),
      paid_leave_days: n(existing.paid_leave_days),
      unpaid_leave_days: n(existing.unpaid_leave_days),
      absent_days: n(existing.absent_days),
      total_worked_hours: n(existing.total_worked_hours),
      required_hours: n(existing.required_hours),
      missing_hours: n(existing.missing_hours),
      overtime_hours: n(existing.overtime_hours),
      attendance_deduction: n(existing.attendance_deduction),
      leave_deduction: n(existing.leave_deduction),
      overtime_bonus: n(existing.overtime_bonus),
      base_earned_salary: n(existing.base_earned_salary),
      commission_earned: n(existing.commission_earned),
      gross_earnings: n(existing.gross_earnings),
      net_salary: n(existing.net_salary),
      status: existing.status as 'draft' | 'approved' | 'paid',
      paid_at: existing.paid_at,
      approved_at: existing.approved_at,
      payment_reference: existing.payment_reference || '',
      notes: existing.notes || '',
    };
  }

  const { data: staff } = await sb.from('staff_profiles').select('*').eq('id', staffId).maybeSingle();
  if (!staff) return null;

  const { data: settings } = await sb.from('salary_settings').select('*').eq('id', 1).maybeSingle();

  const monthlySalary = n(staff.monthly_salary);
  const workingDays = Math.max(1, n(staff.working_days || settings?.working_days, 27));
  const dailyHours = Math.max(0.5, n(staff.daily_hours || settings?.daily_hours, 6));
  const overtimeEnabled = Boolean(staff.overtime_enabled ?? settings?.overtime_enabled ?? true);
  const overtimeMultiplier = n(staff.overtime_rate_multiplier || settings?.overtime_rate_multiplier, 1);
  const deductionEnabled = Boolean(settings?.deduction_enabled ?? true);
  const unpaidMode = settings?.unpaid_leave_deduction_mode || 'daily_rate';

  const dailyRate = round2(monthlySalary / workingDays);
  const hourlyRate = round2(dailyRate / dailyHours);

  const { start, end } = getMonthBounds(year, month);

  const { data: attendanceRows } = await sb
    .from('attendance')
    .select('*')
    .eq('staff_id', staffId)
    .gte('date', start)
    .lte('date', end)
    .order('date', { ascending: true });

  const byDate = new Map<string, any[]>();
  for (const row of attendanceRows || []) {
    const arr = byDate.get(row.date) || [];
    arr.push(row);
    byDate.set(row.date, arr);
  }

  let presentDays = 0;
  let totalWorkedHours = 0;
  let missingHoursFromPresent = 0;
  let overtimeHours = 0;
  let absentDaysMarked = 0;

  for (const [, dayRows] of byDate) {
    const worked = dayRows.reduce((s, r) => s + n(r.total_hours), 0);
    if (dayRows.some((r) => r.status === 'holiday' || r.status === 'leave')) continue;
    if (dayRows.every((r) => r.status === 'absent') || worked === 0) {
      if (dayRows.some((r) => r.status === 'checked_in')) continue;
      absentDaysMarked += 1;
      continue;
    }
    presentDays += 1;
    totalWorkedHours += worked;
    if (worked < dailyHours) missingHoursFromPresent += dailyHours - worked;
    else if (worked > dailyHours) overtimeHours += worked - dailyHours;
  }

  const { data: leaves } = await sb
    .from('leave_requests')
    .select('*')
    .eq('staff_id', staffId)
    .eq('status', 'Approved')
    .lte('start_date', end)
    .gte('end_date', start);

  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  const seen = new Set<string>();
  for (const lv of leaves || []) {
    const oStart = lv.start_date > start ? lv.start_date : start;
    const oEnd = lv.end_date < end ? lv.end_date : end;
    for (const d of enumerateDates(oStart, oEnd)) {
      if (seen.has(d)) continue;
      seen.add(d);
      if (lv.is_paid) paidLeaveDays += 1;
      else unpaidLeaveDays += 1;
    }
  }

  const totalWorkedRounded = round2(totalWorkedHours);
  const missingHoursRounded = round2(missingHoursFromPresent);
  const overtimeHoursRounded = round2(overtimeHours);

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

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const { data: comms } = await sb
    .from('commission_records')
    .select('amount, status')
    .eq('staff_id', staffId)
    .eq('commission_month', monthPrefix)
    .neq('status', 'reversed');

  const commissionEarned = round2((comms || []).reduce((s, c) => s + n(c.amount), 0));
  const netSalary = round2(baseEarnedSalary + commissionEarned);

  return {
    record_id: existing ? Number(existing.id) : undefined,
    staff_id: Number(staff.id),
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
    required_hours: round2(presentDays * dailyHours),
    missing_hours: missingHoursRounded,
    overtime_hours: overtimeHoursRounded,
    attendance_deduction: attendanceDeduction,
    leave_deduction: leaveDeduction,
    overtime_bonus: overtimeBonus,
    base_earned_salary: baseEarnedSalary,
    commission_earned: commissionEarned,
    gross_earnings: netSalary,
    net_salary: netSalary,
    status: (existing?.status || 'draft') as 'draft' | 'approved' | 'paid',
    paid_at: existing?.paid_at || null,
    approved_at: existing?.approved_at || null,
    payment_reference: existing?.payment_reference || '',
    notes: existing?.notes || '',
  };
}

export async function getProfitMetrics(sb: SupabaseClient, startDate: string, endDate: string) {
  const startYm = startDate.slice(0, 7);
  const endYm = endDate.slice(0, 7);
  const [startY, startM] = startYm.split('-').map(Number);
  const [endY, endM] = endYm.split('-').map(Number);

  const [ordersRes, paymentsRes, expensesRes, salariesRes, commsRes] = await Promise.all([
    sb
      .from('orders')
      .select('id, status, total_bill, total_product_cost, remaining_balance')
      .gte('order_date', startDate)
      .lte('order_date', endDate),
    sb
      .from('payments')
      .select('amount, orders!inner(status)')
      .gte('payment_date', startDate)
      .lte('payment_date', endDate)
      .neq('orders.status', 'Cancelled'),
    sb
      .from('expenses')
      .select('amount')
      .gte('expense_date', startDate)
      .lte('expense_date', endDate),
    sb
      .from('salary_records')
      .select('year, month, status, base_earned_salary')
      .gte('year', startY)
      .lte('year', endY),
    sb
      .from('commission_records')
      .select('amount, status')
      .gte('order_date', startDate)
      .lte('order_date', endDate),
  ]);

  const orders = ordersRes.data || [];
  const activeOrders = orders.filter((o) => o.status !== 'Cancelled');
  const activeIds = activeOrders.map((o) => o.id);

  let mattressesSold = 0;
  let pillowsSold = 0;
  if (activeIds.length > 0) {
    const { data: items } = await sb
      .from('order_items')
      .select('item_type, quantity')
      .in('order_id', activeIds);
    for (const it of items || []) {
      if (it.item_type === 'mattress') mattressesSold += n(it.quantity);
      else pillowsSold += n(it.quantity);
    }
  }

  const totalSales = round2(activeOrders.reduce((s, o) => s + n(o.total_bill), 0));
  const totalProductCost = round2(activeOrders.reduce((s, o) => s + n(o.total_product_cost), 0));
  const outstandingBalance = round2(activeOrders.reduce((s, o) => s + n(o.remaining_balance), 0));
  const totalCollections = round2((paymentsRes.data || []).reduce((s, p) => s + n(p.amount), 0));
  const totalExpenses = round2((expensesRes.data || []).reduce((s, e) => s + n(e.amount), 0));

  let totalSalaryPaid = 0;
  let totalSalaryExpense = 0;
  for (const sr of salariesRes.data || []) {
    const ym = `${sr.year}-${String(sr.month).padStart(2, '0')}`;
    if (ym < startYm || ym > endYm) continue;
    if (sr.status === 'paid') totalSalaryPaid += n(sr.base_earned_salary);
    if (sr.status === 'approved' || sr.status === 'paid') totalSalaryExpense += n(sr.base_earned_salary);
  }
  totalSalaryPaid = round2(totalSalaryPaid);
  totalSalaryExpense = round2(totalSalaryExpense);

  const totalCommission = round2(
    (commsRes.data || []).filter((c) => c.status !== 'reversed').reduce((s, c) => s + n(c.amount), 0)
  );
  const totalCommissionPaid = round2(
    (commsRes.data || []).filter((c) => c.status === 'paid').reduce((s, c) => s + n(c.amount), 0)
  );

  const netProfit = round2(
    totalSales - totalProductCost - totalExpenses - totalSalaryExpense - totalCommission
  );

  return {
    start_date: startDate,
    end_date: endDate,
    total_orders: orders.length,
    confirmed_orders: orders.filter((o) => o.status === 'Confirmed').length,
    pending_orders: orders.filter((o) => o.status === 'Pending').length,
    delivered_orders: orders.filter((o) => o.status === 'Delivered').length,
    cancelled_orders: orders.filter((o) => o.status === 'Cancelled').length,
    mattresses_sold: mattressesSold,
    pillows_sold: pillowsSold,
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
