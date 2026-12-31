import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.js';
import { requireStaff } from '../auth.js';
import {
  calculateSalaryForMonth,
  computeAttendanceMetrics,
  computeDateRangeDays,
  getMonthBounds,
  round2,
  todayIsoDate,
} from '../calculations.js';
import { emitRealtimeEvent } from '../events.js';
import { logAudit } from '../audit.js';

const router = Router();
router.use(requireStaff);

router.get('/dashboard', (req, res) => {
  const db = getDb();
  const staffId = req.user!.staff_id!;
  const now = new Date();
  const year = Number(req.query.year) || now.getFullYear();
  const month = Number(req.query.month) || now.getMonth() + 1;
  const { start, end } = getMonthBounds(year, month);
  const today = todayIsoDate();

  const staff = db.prepare(`SELECT * FROM staff_profiles WHERE id = ?`).get(staffId) as any;

  // Open or latest today attendance session
  const openSession = db
    .prepare(
      `SELECT * FROM attendance
       WHERE staff_id = ? AND check_out_time IS NULL AND status = 'checked_in'
       ORDER BY id DESC LIMIT 1`
    )
    .get(staffId) as any;

  const todayAttendance = db
    .prepare(
      `SELECT * FROM attendance WHERE staff_id = ? AND date = ? ORDER BY id DESC LIMIT 1`
    )
    .get(staffId, today) as any;

  const orderAgg = db
    .prepare(
      `SELECT
         COUNT(*) AS total_orders,
         SUM(CASE WHEN status IN ('Confirmed', 'Delivered') THEN 1 ELSE 0 END) AS confirmed_orders,
         SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending_orders,
         SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) AS delivered_orders,
         COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_bill ELSE 0 END), 0) AS total_sales
       FROM orders
       WHERE staff_id = ? AND order_date >= ? AND order_date <= ?`
    )
    .get(staffId, start, end) as any;

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const commAgg = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS monthly_commission
       FROM commission_records
       WHERE staff_id = ? AND commission_month = ? AND status != 'reversed'`
    )
    .get(staffId, monthPrefix) as { monthly_commission: number };

  const salaryCalc = calculateSalaryForMonth(staffId, year, month);

  // 6-month performance chart data (live from DB)
  const performanceChart: Array<{
    month: string;
    orders: number;
    confirmed: number;
    commission: number;
    sales: number;
  }> = [];

  for (let i = 5; i >= 0; i--) {
    const d = new Date(year, month - 1 - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const bounds = getMonthBounds(y, m);
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short' });

    const o = db
      .prepare(
        `SELECT COUNT(*) AS cnt,
                SUM(CASE WHEN status IN ('Confirmed', 'Delivered') THEN 1 ELSE 0 END) AS conf,
                COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_bill ELSE 0 END), 0) AS sales
         FROM orders WHERE staff_id = ? AND order_date >= ? AND order_date <= ?`
      )
      .get(staffId, bounds.start, bounds.end) as any;

    const c = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS comm
         FROM commission_records WHERE staff_id = ? AND commission_month = ? AND status != 'reversed'`
      )
      .get(staffId, ym) as any;

    performanceChart.push({
      month: label,
      orders: Number(o?.cnt || 0),
      confirmed: Number(o?.conf || 0),
      commission: round2(Number(c?.comm || 0)),
      sales: round2(Number(o?.sales || 0)),
    });
  }

  const pendingLeaves = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM leave_requests WHERE staff_id = ? AND status = 'Pending'`
    )
    .get(staffId) as { cnt: number };

  const recentOrders = db
    .prepare(
      `SELECT o.id, o.order_code, o.order_date, o.customer_name, o.total_bill, o.amount_paid,
              o.remaining_balance, o.status
       FROM orders o
       WHERE o.staff_id = ?
       ORDER BY o.id DESC LIMIT 5`
    )
    .all(staffId);

  res.json({
    staff: {
      id: staff.id,
      staff_code: staff.staff_code,
      full_name: staff.full_name,
      monthly_salary: staff.monthly_salary,
      daily_hours: staff.daily_hours,
      working_days: staff.working_days,
      commission_type: staff.commission_type,
      commission_value: staff.commission_value,
      commission_trigger: staff.commission_trigger,
    },
    attendance: {
      is_checked_in: Boolean(openSession),
      open_session: openSession || null,
      today_record: todayAttendance || null,
    },
    summary: {
      year,
      month,
      total_orders: Number(orderAgg?.total_orders || 0),
      confirmed_orders: Number(orderAgg?.confirmed_orders || 0),
      pending_orders: Number(orderAgg?.pending_orders || 0),
      delivered_orders: Number(orderAgg?.delivered_orders || 0),
      total_sales: round2(Number(orderAgg?.total_sales || 0)),
      monthly_commission: round2(Number(commAgg?.monthly_commission || 0)),
      total_earnings: round2(salaryCalc?.net_salary || 0),
      base_earned_salary: round2(salaryCalc?.base_earned_salary || 0),
      attendance_deduction: round2(salaryCalc?.attendance_deduction || 0),
      pending_leaves: Number(pendingLeaves?.cnt || 0),
    },
    performance_chart: performanceChart,
    recent_orders: recentOrders,
  });
});

const gpsSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  accuracy: z.number().min(0).max(100000).nullable().optional(),
  notes: z.string().max(300).optional(),
});

router.post('/attendance/check-in', (req, res) => {
  const parsed = gpsSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid location payload' });
    return;
  }

  const db = getDb();
  const staffId = req.user!.staff_id!;
  const today = todayIsoDate();
  const nowIso = new Date().toISOString();

  try {
    const record = withTransaction(() => {
      // Prevent duplicate check-ins without completing previous session
      const openSession = db
        .prepare(
          `SELECT id, date FROM attendance
           WHERE staff_id = ? AND check_out_time IS NULL AND status = 'checked_in'
           LIMIT 1`
        )
        .get(staffId) as { id: number; date: string } | undefined;

      if (openSession) {
        const err: any = new Error(
          `You already have an active check-in session (from ${openSession.date}). Please log out before checking in again.`
        );
        err.statusCode = 409;
        throw err;
      }

      const staff = db.prepare(`SELECT * FROM staff_profiles WHERE id = ?`).get(staffId) as any;
      const metrics = computeAttendanceMetrics(
        nowIso,
        null,
        staff.office_start_time || '09:30',
        Number(staff.daily_hours || 6),
        Number(staff.grace_minutes ?? 15)
      );

      const info = db
        .prepare(
          `INSERT INTO attendance
            (staff_id, date, check_in_time, check_in_lat, check_in_lng, check_in_accuracy,
             expected_hours, is_late, late_minutes, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'checked_in', ?)`
        )
        .run(
          staffId,
          today,
          nowIso,
          parsed.data.latitude ?? null,
          parsed.data.longitude ?? null,
          parsed.data.accuracy ?? null,
          Number(staff.daily_hours || 6),
          metrics.isLate ? 1 : 0,
          metrics.lateMinutes,
          parsed.data.notes || ''
        );

      return db.prepare(`SELECT * FROM attendance WHERE id = ?`).get(Number(info.lastInsertRowid)) as any;
    });

    logAudit({
      actor: req.user!,
      action: 'attendance.check_in',
      entityType: 'attendance',
      entityId: record.id,
      summary: `${req.user!.full_name} checked in at ${new Date(nowIso).toLocaleTimeString()}${record.check_in_lat != null ? ' (GPS recorded)' : ' (No GPS)'}`,
    });

    emitRealtimeEvent({
      type: 'attendance.updated',
      entityId: record.id,
      staffId,
      message: `${req.user!.full_name} checked in`,
    });

    res.status(201).json({ attendance: record });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message || 'Check-in failed' });
  }
});

router.post('/attendance/check-out', (req, res) => {
  const parsed = gpsSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid location payload' });
    return;
  }

  const db = getDb();
  const staffId = req.user!.staff_id!;
  const nowIso = new Date().toISOString();

  try {
    const record = withTransaction(() => {
      const openSession = db
        .prepare(
          `SELECT * FROM attendance
           WHERE staff_id = ? AND check_out_time IS NULL AND status = 'checked_in'
           ORDER BY id DESC LIMIT 1`
        )
        .get(staffId) as any;

      if (!openSession) {
        const err: any = new Error('No active check-in session found. Please check in first.');
        err.statusCode = 409;
        throw err;
      }

      const staff = db.prepare(`SELECT * FROM staff_profiles WHERE id = ?`).get(staffId) as any;
      const metrics = computeAttendanceMetrics(
        openSession.check_in_time,
        nowIso,
        staff.office_start_time || '09:30',
        Number(openSession.expected_hours || staff.daily_hours || 6),
        Number(staff.grace_minutes ?? 15)
      );

      db.prepare(
        `UPDATE attendance
         SET check_out_time = ?,
             check_out_lat = ?,
             check_out_lng = ?,
             check_out_accuracy = ?,
             total_hours = ?,
             missing_hours = ?,
             overtime_hours = ?,
             status = ?,
             notes = CASE WHEN ? != '' THEN TRIM(COALESCE(notes, '') || ' | ' || ?) ELSE notes END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        nowIso,
        parsed.data.latitude ?? null,
        parsed.data.longitude ?? null,
        parsed.data.accuracy ?? null,
        metrics.totalHours,
        metrics.missingHours,
        metrics.overtimeHours,
        metrics.status,
        parsed.data.notes || '',
        parsed.data.notes || '',
        openSession.id
      );

      return db.prepare(`SELECT * FROM attendance WHERE id = ?`).get(openSession.id) as any;
    });

    logAudit({
      actor: req.user!,
      action: 'attendance.check_out',
      entityType: 'attendance',
      entityId: record.id,
      summary: `${req.user!.full_name} checked out (${record.total_hours} hrs worked)`,
    });

    emitRealtimeEvent({
      type: 'attendance.updated',
      entityId: record.id,
      staffId,
      message: `${req.user!.full_name} checked out (${record.total_hours} hrs)`,
    });

    res.json({ attendance: record });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message || 'Check-out failed' });
  }
});

router.get('/attendance', (req, res) => {
  const db = getDb();
  const staffId = req.user!.staff_id!;
  const start = (req.query.start as string) || '';
  const end = (req.query.end as string) || '';

  let sql = `SELECT * FROM attendance WHERE staff_id = ?`;
  const params: any[] = [staffId];
  if (start) {
    sql += ` AND date >= ?`;
    params.push(start);
  }
  if (end) {
    sql += ` AND date <= ?`;
    params.push(end);
  }
  sql += ` ORDER BY date DESC, id DESC LIMIT 120`;

  const rows = db.prepare(sql).all(...params);
  res.json({ records: rows });
});

router.get('/profile', (req, res) => {
  const db = getDb();
  const staffId = req.user!.staff_id!;
  const now = new Date();
  const year = Number(req.query.year) || now.getFullYear();
  const month = Number(req.query.month) || now.getMonth() + 1;

  const profile = db
    .prepare(
      `SELECT sp.*, u.username, u.last_login_at
       FROM staff_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE sp.id = ?`
    )
    .get(staffId) as any;

  const currentSalary = calculateSalaryForMonth(staffId, year, month);

  // Historical salary records (past 12 months)
  const salaryHistory = db
    .prepare(
      `SELECT * FROM salary_records
       WHERE staff_id = ?
       ORDER BY year DESC, month DESC
       LIMIT 24`
    )
    .all(staffId) as any[];

  // Build 6-month combined salary & commission history chart
  const chartData: any[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(year, month - 1 - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const calc = calculateSalaryForMonth(staffId, y, m);
    chartData.push({
      label: d.toLocaleString('en-US', { month: 'short', year: '2-digit' }),
      salary: round2(calc?.base_earned_salary || 0),
      commission: round2(calc?.commission_earned || 0),
      deduction: round2((calc?.attendance_deduction || 0) + (calc?.leave_deduction || 0)),
      total: round2(calc?.net_salary || 0),
    });
  }

  const commissions = db
    .prepare(
      `SELECT cr.*, o.order_code, o.customer_name, o.status AS order_status
       FROM commission_records cr
       JOIN orders o ON o.id = cr.order_id
       WHERE cr.staff_id = ?
       ORDER BY cr.id DESC
       LIMIT 50`
    )
    .all(staffId);

  const { start, end } = getMonthBounds(year, month);
  const attSummary = db
    .prepare(
      `SELECT
         COUNT(*) AS total_sessions,
         SUM(CASE WHEN status IN ('present', 'half_day') THEN 1 ELSE 0 END) AS days_present,
         SUM(CASE WHEN is_late = 1 THEN 1 ELSE 0 END) AS late_days,
         COALESCE(SUM(total_hours), 0) AS total_hours,
         COALESCE(SUM(missing_hours), 0) AS missing_hours
       FROM attendance
       WHERE staff_id = ? AND date >= ? AND date <= ?`
    )
    .get(staffId, start, end) as any;

  res.json({
    profile,
    current_salary: currentSalary,
    attendance_summary: {
      days_present: Number(attSummary?.days_present || 0),
      late_days: Number(attSummary?.late_days || 0),
      total_hours: round2(Number(attSummary?.total_hours || 0)),
      missing_hours: round2(Number(attSummary?.missing_hours || 0)),
    },
    salary_history: salaryHistory,
    commissions,
    earnings_chart: chartData,
  });
});

// Leave Requests
const leaveSchema = z.object({
  leave_type: z.enum(['Sick Leave', 'Casual Leave', 'Emergency Leave', 'Unpaid Leave', 'Other']),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid start date'),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid end date'),
  reason: z.string().trim().min(3, 'Please provide a reason for leave').max(300),
  description: z.string().max(1000).optional(),
});

router.get('/leaves', (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT lr.*, u.full_name AS reviewer_name
       FROM leave_requests lr
       LEFT JOIN users u ON u.id = lr.reviewed_by
       WHERE lr.staff_id = ?
       ORDER BY lr.id DESC`
    )
    .all(req.user!.staff_id!);
  res.json({ leaves: rows });
});

router.post('/leaves', (req, res) => {
  const parsed = leaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid leave request' });
    return;
  }
  const { leave_type, start_date, end_date, reason, description } = parsed.data;
  const totalDays = computeDateRangeDays(start_date, end_date);
  if (totalDays <= 0) {
    res.status(400).json({ error: 'End date must be on or after the start date.' });
    return;
  }

  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO leave_requests (staff_id, leave_type, start_date, end_date, total_days, is_paid, reason, description, status)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'Pending')`
    )
    .run(req.user!.staff_id!, leave_type, start_date, end_date, totalDays, reason, description || '');

  const leave = db.prepare(`SELECT * FROM leave_requests WHERE id = ?`).get(Number(info.lastInsertRowid)) as any;

  logAudit({
    actor: req.user!,
    action: 'leave.created',
    entityType: 'leave_request',
    entityId: leave.id,
    summary: `${req.user!.full_name} requested ${leave_type} (${start_date} to ${end_date}, ${totalDays} day(s))`,
  });

  emitRealtimeEvent({
    type: 'leave.created',
    entityId: leave.id,
    staffId: req.user!.staff_id!,
    message: `New leave request from ${req.user!.full_name}`,
  });

  res.status(201).json({ leave });
});

export default router;
