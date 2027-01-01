import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireStaff } from '../auth';
import { getSupabase, logAudit, n } from '../db';
import {
  calculateSalaryForMonth,
  computeAttendanceMetrics,
  computeDateRangeDays,
  getMonthBounds,
  round2,
  todayIsoDate,
} from '../calculations';

const staff = new Hono<AppEnv>();
staff.use('*', requireStaff);

staff.get('/dashboard', async (c) => {
  const user = c.get('user')!;
  const staffId = user.staff_id!;
  const sb = getSupabase(c.env);

  const now = new Date();
  const year = Number(c.req.query('year')) || now.getUTCFullYear();
  const month = Number(c.req.query('month')) || now.getUTCMonth() + 1;
  const { start, end } = getMonthBounds(year, month);
  const today = todayIsoDate();
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;

  const [staffRes, openRes, todayRes, ordersRes, commsRes, leavesRes, recentRes] = await Promise.all([
    sb.from('staff_profiles').select('*').eq('id', staffId).single(),
    sb
      .from('attendance')
      .select('*')
      .eq('staff_id', staffId)
      .is('check_out_time', null)
      .eq('status', 'checked_in')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from('attendance')
      .select('*')
      .eq('staff_id', staffId)
      .eq('date', today)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from('orders')
      .select('status, total_bill, order_date')
      .eq('staff_id', staffId)
      .gte('order_date', start)
      .lte('order_date', end),
    sb
      .from('commission_records')
      .select('amount, status')
      .eq('staff_id', staffId)
      .eq('commission_month', monthPrefix)
      .neq('status', 'reversed'),
    sb
      .from('leave_requests')
      .select('id', { count: 'exact', head: true })
      .eq('staff_id', staffId)
      .eq('status', 'Pending'),
    sb
      .from('orders')
      .select('id, order_code, order_date, customer_name, total_bill, amount_paid, remaining_balance, status')
      .eq('staff_id', staffId)
      .order('id', { ascending: false })
      .limit(5),
  ]);

  const sp = staffRes.data!;
  const mOrders = ordersRes.data || [];
  const salaryCalc = await calculateSalaryForMonth(sb, staffId, year, month);

  // 6-month chart
  const chartStart = new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10);
  const [histOrdersRes, histCommsRes] = await Promise.all([
    sb
      .from('orders')
      .select('order_date, status, total_bill')
      .eq('staff_id', staffId)
      .gte('order_date', chartStart)
      .lte('order_date', end),
    sb
      .from('commission_records')
      .select('commission_month, amount, status')
      .eq('staff_id', staffId)
      .neq('status', 'reversed'),
  ]);

  const performanceChart = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    const mo = (histOrdersRes.data || []).filter((o) => String(o.order_date).startsWith(ym));
    const mc = (histCommsRes.data || []).filter((c) => c.commission_month === ym);
    performanceChart.push({
      month: label,
      orders: mo.length,
      confirmed: mo.filter((o) => o.status === 'Confirmed' || o.status === 'Delivered').length,
      commission: round2(mc.reduce((s, x) => s + n(x.amount), 0)),
      sales: round2(mo.filter((o) => o.status !== 'Cancelled').reduce((s, x) => s + n(x.total_bill), 0)),
    });
  }

  return c.json({
    staff: {
      id: Number(sp.id),
      staff_code: sp.staff_code,
      full_name: sp.full_name,
      monthly_salary: n(sp.monthly_salary),
      daily_hours: n(sp.daily_hours),
      working_days: n(sp.working_days),
      commission_type: sp.commission_type,
      commission_value: n(sp.commission_value),
      commission_trigger: sp.commission_trigger,
    },
    attendance: {
      is_checked_in: Boolean(openRes.data),
      open_session: openRes.data || null,
      today_record: todayRes.data || null,
    },
    summary: {
      year,
      month,
      total_orders: mOrders.length,
      confirmed_orders: mOrders.filter((o) => o.status === 'Confirmed' || o.status === 'Delivered').length,
      pending_orders: mOrders.filter((o) => o.status === 'Pending').length,
      delivered_orders: mOrders.filter((o) => o.status === 'Delivered').length,
      total_sales: round2(mOrders.filter((o) => o.status !== 'Cancelled').reduce((s, o) => s + n(o.total_bill), 0)),
      monthly_commission: round2((commsRes.data || []).reduce((s, x) => s + n(x.amount), 0)),
      total_earnings: round2(salaryCalc?.net_salary || 0),
      base_earned_salary: round2(salaryCalc?.base_earned_salary || 0),
      attendance_deduction: round2(salaryCalc?.attendance_deduction || 0),
      pending_leaves: leavesRes.count || 0,
    },
    performance_chart: performanceChart,
    recent_orders: recentRes.data || [],
  });
});

const gpsSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  accuracy: z.number().min(0).max(100000).nullable().optional(),
  notes: z.string().max(300).optional(),
});

staff.post('/attendance/check-in', async (c) => {
  const user = c.get('user')!;
  const staffId = user.staff_id!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = gpsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid location payload' }, 400);
  }

  const sb = getSupabase(c.env);
  const { data: openSession } = await sb
    .from('attendance')
    .select('id, date')
    .eq('staff_id', staffId)
    .is('check_out_time', null)
    .eq('status', 'checked_in')
    .limit(1)
    .maybeSingle();

  if (openSession) {
    return c.json(
      {
        error: `You already have an active check-in session (from ${openSession.date}). Please log out before checking in again.`,
      },
      409
    );
  }

  const { data: sp } = await sb.from('staff_profiles').select('*').eq('id', staffId).single();
  const nowIso = new Date().toISOString();
  const today = todayIsoDate();
  const metrics = computeAttendanceMetrics(
    nowIso,
    null,
    sp?.office_start_time || '09:30',
    n(sp?.daily_hours, 6),
    n(sp?.grace_minutes, 15)
  );

  const { data: record, error } = await sb
    .from('attendance')
    .insert({
      staff_id: staffId,
      date: today,
      check_in_time: nowIso,
      check_in_lat: parsed.data.latitude ?? null,
      check_in_lng: parsed.data.longitude ?? null,
      check_in_accuracy: parsed.data.accuracy ?? null,
      expected_hours: n(sp?.daily_hours, 6),
      is_late: metrics.isLate,
      late_minutes: metrics.lateMinutes,
      status: 'checked_in',
      notes: parsed.data.notes || '',
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      return c.json({ error: 'You already have an active check-in session. Please log out first.' }, 409);
    }
    return c.json({ error: error.message }, 500);
  }

  await logAudit(sb, {
    actor: user,
    action: 'attendance.check_in',
    entityType: 'attendance',
    entityId: record.id,
    summary: `${user.full_name} checked in${record.check_in_lat != null ? ' (GPS recorded)' : ' (No GPS)'}`,
  });

  return c.json({ attendance: record }, 201);
});

staff.post('/attendance/check-out', async (c) => {
  const user = c.get('user')!;
  const staffId = user.staff_id!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = gpsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid location payload' }, 400);
  }

  const sb = getSupabase(c.env);
  const { data: openSession } = await sb
    .from('attendance')
    .select('*')
    .eq('staff_id', staffId)
    .is('check_out_time', null)
    .eq('status', 'checked_in')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!openSession) {
    return c.json({ error: 'No active check-in session found. Please check in first.' }, 409);
  }

  const { data: sp } = await sb.from('staff_profiles').select('*').eq('id', staffId).single();
  const nowIso = new Date().toISOString();
  const metrics = computeAttendanceMetrics(
    openSession.check_in_time,
    nowIso,
    sp?.office_start_time || '09:30',
    n(openSession.expected_hours || sp?.daily_hours, 6),
    n(sp?.grace_minutes, 15)
  );

  const combinedNotes = parsed.data.notes
    ? [openSession.notes, parsed.data.notes].filter(Boolean).join(' | ')
    : openSession.notes || '';

  const { data: record, error } = await sb
    .from('attendance')
    .update({
      check_out_time: nowIso,
      check_out_lat: parsed.data.latitude ?? null,
      check_out_lng: parsed.data.longitude ?? null,
      check_out_accuracy: parsed.data.accuracy ?? null,
      total_hours: metrics.totalHours,
      missing_hours: metrics.missingHours,
      overtime_hours: metrics.overtimeHours,
      status: metrics.status,
      notes: combinedNotes,
      updated_at: nowIso,
    })
    .eq('id', openSession.id)
    .select('*')
    .single();

  if (error) return c.json({ error: error.message }, 500);

  await logAudit(sb, {
    actor: user,
    action: 'attendance.check_out',
    entityType: 'attendance',
    entityId: record.id,
    summary: `${user.full_name} checked out (${record.total_hours} hrs worked)`,
  });

  return c.json({ attendance: record });
});

staff.get('/attendance', async (c) => {
  const staffId = c.get('user')!.staff_id!;
  const sb = getSupabase(c.env);
  let q = sb.from('attendance').select('*').eq('staff_id', staffId);
  const start = c.req.query('start');
  const end = c.req.query('end');
  if (start) q = q.gte('date', start);
  if (end) q = q.lte('date', end);
  const { data } = await q.order('date', { ascending: false }).order('id', { ascending: false }).limit(120);
  return c.json({ records: data || [] });
});

staff.get('/profile', async (c) => {
  const staffId = c.get('user')!.staff_id!;
  const sb = getSupabase(c.env);
  const now = new Date();
  const year = Number(c.req.query('year')) || now.getUTCFullYear();
  const month = Number(c.req.query('month')) || now.getUTCMonth() + 1;
  const { start, end } = getMonthBounds(year, month);

  const [profRes, histRes, commsRes, attRes] = await Promise.all([
    sb.from('staff_profiles').select('*, users(username, last_login_at)').eq('id', staffId).single(),
    sb
      .from('salary_records')
      .select('*')
      .eq('staff_id', staffId)
      .order('year', { ascending: false })
      .order('month', { ascending: false })
      .limit(24),
    sb
      .from('commission_records')
      .select('*, orders(order_code, customer_name, status)')
      .eq('staff_id', staffId)
      .order('id', { ascending: false })
      .limit(50),
    sb
      .from('attendance')
      .select('status, is_late, total_hours, missing_hours')
      .eq('staff_id', staffId)
      .gte('date', start)
      .lte('date', end),
  ]);

  const rawProf = profRes.data!;
  const profile = {
    ...rawProf,
    username: (rawProf.users as any)?.username || '',
    last_login_at: (rawProf.users as any)?.last_login_at || null,
  };

  const currentSalary = await calculateSalaryForMonth(sb, staffId, year, month);
  const earningsChart = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    const calc = await calculateSalaryForMonth(sb, staffId, d.getUTCFullYear(), d.getUTCMonth() + 1);
    earningsChart.push({
      label: d.toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      salary: round2(calc?.base_earned_salary || 0),
      commission: round2(calc?.commission_earned || 0),
      deduction: round2((calc?.attendance_deduction || 0) + (calc?.leave_deduction || 0)),
      total: round2(calc?.net_salary || 0),
    });
  }

  const attRows = attRes.data || [];
  return c.json({
    profile,
    current_salary: currentSalary,
    attendance_summary: {
      days_present: attRows.filter((a) => a.status === 'present' || a.status === 'half_day').length,
      late_days: attRows.filter((a) => a.is_late).length,
      total_hours: round2(attRows.reduce((s, a) => s + n(a.total_hours), 0)),
      missing_hours: round2(attRows.reduce((s, a) => s + n(a.missing_hours), 0)),
    },
    salary_history: histRes.data || [],
    commissions: (commsRes.data || []).map((cr: any) => ({
      ...cr,
      order_code: cr.orders?.order_code,
      customer_name: cr.orders?.customer_name,
      order_status: cr.orders?.status,
    })),
    earnings_chart: earningsChart,
  });
});

// Leave Requests
const leaveSchema = z.object({
  leave_type: z.enum(['Sick Leave', 'Casual Leave', 'Emergency Leave', 'Unpaid Leave', 'Other']),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(3, 'Please provide a reason').max(300),
  description: z.string().max(1000).optional(),
});

staff.get('/leaves', async (c) => {
  const staffId = c.get('user')!.staff_id!;
  const sb = getSupabase(c.env);
  const { data } = await sb
    .from('leave_requests')
    .select('*, users:reviewed_by(full_name)')
    .eq('staff_id', staffId)
    .order('id', { ascending: false });
  return c.json({
    leaves: (data || []).map((lv: any) => ({
      ...lv,
      reviewer_name: lv.users?.full_name || null,
    })),
  });
});

staff.post('/leaves', async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = leaveSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid leave request' }, 400);
  }
  const { leave_type, start_date, end_date, reason, description } = parsed.data;
  const totalDays = computeDateRangeDays(start_date, end_date);
  if (totalDays <= 0) {
    return c.json({ error: 'End date must be on or after the start date.' }, 400);
  }

  const sb = getSupabase(c.env);
  const { data: leave, error } = await sb
    .from('leave_requests')
    .insert({
      staff_id: user.staff_id!,
      leave_type,
      start_date,
      end_date,
      total_days: totalDays,
      is_paid: false,
      reason,
      description: description || '',
      status: 'Pending',
    })
    .select('*')
    .single();

  if (error) return c.json({ error: error.message }, 500);

  await logAudit(sb, {
    actor: user,
    action: 'leave.created',
    entityType: 'leave_request',
    entityId: leave.id,
    summary: `${user.full_name} requested ${leave_type} (${start_date} to ${end_date}, ${totalDays} day(s))`,
  });

  return c.json({ leave }, 201);
});

export default staff;
