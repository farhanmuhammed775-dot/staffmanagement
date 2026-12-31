import { Router } from 'express';
import { z } from 'zod';
import { generateStaffCode, getDb, withTransaction } from '../db.js';
import { hashPassword, requireAdmin } from '../auth.js';
import { computeAttendanceMetrics, round2, todayIsoDate } from '../calculations.js';
import { emitRealtimeEvent } from '../events.js';
import { logAudit } from '../audit.js';

const router = Router();
router.use(requireAdmin);

// List all staff with today's attendance & stats
router.get('/staff', (req, res) => {
  const db = getDb();
  const today = todayIsoDate();
  const monthStart = `${today.slice(0, 7)}-01`;

  const rows = db
    .prepare(
      `SELECT sp.*, u.username, u.is_active AS user_active, u.last_login_at,
              (SELECT COUNT(*) FROM orders o WHERE o.staff_id = sp.id) AS total_orders,
              (SELECT COALESCE(SUM(total_hours), 0) FROM attendance a WHERE a.staff_id = sp.id AND a.date >= ?) AS month_hours,
              (SELECT status FROM attendance a WHERE a.staff_id = sp.id AND a.date = ? ORDER BY a.id DESC LIMIT 1) AS today_status,
              (SELECT check_in_time FROM attendance a WHERE a.staff_id = sp.id AND a.date = ? ORDER BY a.id DESC LIMIT 1) AS today_check_in,
              (SELECT check_out_time FROM attendance a WHERE a.staff_id = sp.id AND a.date = ? ORDER BY a.id DESC LIMIT 1) AS today_check_out,
              (SELECT COUNT(*) FROM leave_requests lr WHERE lr.staff_id = sp.id AND lr.status = 'Pending') AS pending_leaves,
              (SELECT COUNT(*) FROM leave_requests lr WHERE lr.staff_id = sp.id AND lr.status = 'Approved' AND lr.start_date <= ? AND lr.end_date >= ?) AS on_leave_today
       FROM staff_profiles sp
       JOIN users u ON u.id = sp.user_id
       ORDER BY sp.id ASC`
    )
    .all(monthStart, today, today, today, today, today) as any[];

  res.json({
    staff: rows.map((r) => ({
      ...r,
      month_hours: round2(Number(r.month_hours || 0)),
      on_leave_today: Boolean(r.on_leave_today),
    })),
  });
});

const createStaffSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').max(120),
  phone: z.string().trim().min(7, 'Phone number is required').max(25),
  address: z.string().max(300).optional().default(''),
  joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Joining date required'),
  username: z.string().trim().min(3, 'Username must be at least 3 characters').max(50),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  employment_status: z.enum(['active', 'inactive']).optional().default('active'),
  monthly_salary: z.number().min(0),
  working_days: z.number().int().min(1).max(31).optional().default(27),
  daily_hours: z.number().min(1).max(16).optional().default(6),
  office_start_time: z.string().optional().default('09:30'),
  office_end_time: z.string().optional().default('15:30'),
  grace_minutes: z.number().int().min(0).max(120).optional().default(15),
  overtime_enabled: z.boolean().optional().default(true),
  overtime_rate_multiplier: z.number().min(0.5).max(5).optional().default(1.0),
  weekly_holiday: z.number().int().min(0).max(6).optional().default(0),
  paid_leave_per_month: z.number().int().min(0).max(10).optional().default(1),
  commission_type: z.enum(['fixed_per_mattress', 'fixed_per_order', 'percentage']).optional().default('fixed_per_mattress'),
  commission_value: z.number().min(0).optional().default(0),
  commission_trigger: z.enum(['confirmed', 'delivered']).optional().default('confirmed'),
});

router.post('/staff', (req, res) => {
  const parsed = createStaffSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid staff details' });
    return;
  }

  const d = parsed.data;
  const db = getDb();

  const existingUser = db
    .prepare(`SELECT id FROM users WHERE lower(username) = lower(?)`)
    .get(d.username);
  if (existingUser) {
    res.status(409).json({ error: 'Username is already taken. Choose another.' });
    return;
  }

  const created = withTransaction(() => {
    const isActive = d.employment_status === 'active' ? 1 : 0;
    const uRes = db
      .prepare(
        `INSERT INTO users (username, password_hash, role, full_name, is_active)
         VALUES (?, ?, 'staff', ?, ?)`
      )
      .run(d.username, hashPassword(d.password), d.full_name, isActive);
    const userId = Number(uRes.lastInsertRowid);
    const staffCode = generateStaffCode();

    const spRes = db
      .prepare(
        `INSERT INTO staff_profiles
          (user_id, staff_code, full_name, phone, address, joining_date, employment_status,
           monthly_salary, working_days, daily_hours, office_start_time, office_end_time,
           grace_minutes, overtime_enabled, overtime_rate_multiplier, weekly_holiday,
           paid_leave_per_month, commission_type, commission_value, commission_trigger)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        staffCode,
        d.full_name,
        d.phone,
        d.address,
        d.joining_date,
        d.employment_status,
        round2(d.monthly_salary),
        d.working_days,
        d.daily_hours,
        d.office_start_time,
        d.office_end_time,
        d.grace_minutes,
        d.overtime_enabled ? 1 : 0,
        d.overtime_rate_multiplier,
        d.weekly_holiday,
        d.paid_leave_per_month,
        d.commission_type,
        round2(d.commission_value),
        d.commission_trigger
      );

    return db
      .prepare(`SELECT sp.*, u.username FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = ?`)
      .get(Number(spRes.lastInsertRowid)) as any;
  });

  logAudit({
    actor: req.user!,
    action: 'staff.created',
    entityType: 'staff',
    entityId: created.id,
    summary: `Added staff ${created.full_name} (${created.staff_code})`,
  });

  emitRealtimeEvent({
    type: 'staff.updated',
    entityId: created.id,
    staffId: created.id,
    message: `Staff member ${created.full_name} added`,
  });

  res.status(201).json({ staff: created });
});

const updateStaffSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(25).optional(),
  address: z.string().max(300).optional(),
  joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  employment_status: z.enum(['active', 'inactive']).optional(),
  new_password: z.string().min(6).optional(),
  monthly_salary: z.number().min(0).optional(),
  working_days: z.number().int().min(1).max(31).optional(),
  daily_hours: z.number().min(1).max(16).optional(),
  office_start_time: z.string().optional(),
  office_end_time: z.string().optional(),
  grace_minutes: z.number().int().min(0).max(120).optional(),
  overtime_enabled: z.boolean().optional(),
  overtime_rate_multiplier: z.number().min(0.5).max(5).optional(),
  weekly_holiday: z.number().int().min(0).max(6).optional(),
  paid_leave_per_month: z.number().int().min(0).max(10).optional(),
  commission_type: z.enum(['fixed_per_mattress', 'fixed_per_order', 'percentage']).optional(),
  commission_value: z.number().min(0).optional(),
  commission_trigger: z.enum(['confirmed', 'delivered']).optional(),
});

router.put('/staff/:id', (req, res) => {
  const staffId = Number(req.params.id);
  const parsed = updateStaffSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid staff update' });
    return;
  }

  const db = getDb();
  const existing = db.prepare(`SELECT * FROM staff_profiles WHERE id = ?`).get(staffId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Staff member not found' });
    return;
  }

  const d = parsed.data;
  const updated = withTransaction(() => {
    const nextStatus = d.employment_status ?? existing.employment_status;
    db.prepare(
      `UPDATE staff_profiles
       SET full_name = ?,
           phone = ?,
           address = ?,
           joining_date = ?,
           employment_status = ?,
           monthly_salary = ?,
           working_days = ?,
           daily_hours = ?,
           office_start_time = ?,
           office_end_time = ?,
           grace_minutes = ?,
           overtime_enabled = ?,
           overtime_rate_multiplier = ?,
           weekly_holiday = ?,
           paid_leave_per_month = ?,
           commission_type = ?,
           commission_value = ?,
           commission_trigger = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      d.full_name ?? existing.full_name,
      d.phone ?? existing.phone,
      d.address ?? existing.address,
      d.joining_date ?? existing.joining_date,
      nextStatus,
      d.monthly_salary != null ? round2(d.monthly_salary) : existing.monthly_salary,
      d.working_days ?? existing.working_days,
      d.daily_hours ?? existing.daily_hours,
      d.office_start_time ?? existing.office_start_time,
      d.office_end_time ?? existing.office_end_time,
      d.grace_minutes ?? existing.grace_minutes,
      d.overtime_enabled != null ? (d.overtime_enabled ? 1 : 0) : existing.overtime_enabled,
      d.overtime_rate_multiplier ?? existing.overtime_rate_multiplier,
      d.weekly_holiday ?? existing.weekly_holiday,
      d.paid_leave_per_month ?? existing.paid_leave_per_month,
      d.commission_type ?? existing.commission_type,
      d.commission_value != null ? round2(d.commission_value) : existing.commission_value,
      d.commission_trigger ?? existing.commission_trigger,
      staffId
    );

    db.prepare(`UPDATE users SET full_name = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
      d.full_name ?? existing.full_name,
      nextStatus === 'active' ? 1 : 0,
      existing.user_id
    );

    if (d.new_password) {
      db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
        hashPassword(d.new_password),
        existing.user_id
      );
    }

    return db
      .prepare(`SELECT sp.*, u.username FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = ?`)
      .get(staffId) as any;
  });

  logAudit({
    actor: req.user!,
    action: 'staff.updated',
    entityType: 'staff',
    entityId: staffId,
    summary: `Updated staff ${updated.full_name} (${updated.staff_code}) — status: ${updated.employment_status}`,
    before: { employment_status: existing.employment_status, monthly_salary: existing.monthly_salary, commission_value: existing.commission_value },
    after: { employment_status: updated.employment_status, monthly_salary: updated.monthly_salary, commission_value: updated.commission_value },
  });

  emitRealtimeEvent({
    type: 'staff.updated',
    entityId: staffId,
    staffId,
    message: `Staff profile updated for ${updated.full_name}`,
  });

  res.json({ staff: updated });
});

// Attendance Management
router.get('/attendance', (req, res) => {
  const db = getDb();
  const staffId = req.query.staff_id ? Number(req.query.staff_id) : null;
  const startDate = ((req.query.start_date as string) || '').trim();
  const endDate = ((req.query.end_date as string) || '').trim();
  const status = ((req.query.status as string) || '').trim();

  const where: string[] = ['1=1'];
  const params: any[] = [];
  if (staffId) {
    where.push('a.staff_id = ?');
    params.push(staffId);
  }
  if (startDate) {
    where.push('a.date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    where.push('a.date <= ?');
    params.push(endDate);
  }
  if (status && status !== 'All') {
    where.push('a.status = ?');
    params.push(status);
  }

  const rows = db
    .prepare(
      `SELECT a.*, sp.full_name AS staff_name, sp.staff_code,
              u.full_name AS corrected_by_name
       FROM attendance a
       JOIN staff_profiles sp ON sp.id = a.staff_id
       LEFT JOIN users u ON u.id = a.corrected_by
       WHERE ${where.join(' AND ')}
       ORDER BY a.date DESC, a.id DESC
       LIMIT 400`
    )
    .all(...params);

  res.json({ records: rows });
});

// Admin attendance correction (with mandatory reason & audit trail)
const correctAttendanceSchema = z.object({
  check_in_time: z.string().nullable().optional(),
  check_out_time: z.string().nullable().optional(),
  status: z.enum(['checked_in', 'present', 'half_day', 'absent', 'leave', 'holiday']).optional(),
  notes: z.string().max(400).optional(),
  correction_reason: z.string().trim().min(3, 'Correction reason is required for the audit trail').max(400),
});

router.put('/attendance/:id', (req, res) => {
  const id = Number(req.params.id);
  const parsed = correctAttendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid correction payload' });
    return;
  }

  const db = getDb();
  const existing = db.prepare(`SELECT * FROM attendance WHERE id = ?`).get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Attendance record not found' });
    return;
  }

  const staff = db.prepare(`SELECT * FROM staff_profiles WHERE id = ?`).get(existing.staff_id) as any;
  const nextIn = parsed.data.check_in_time !== undefined ? parsed.data.check_in_time : existing.check_in_time;
  const nextOut = parsed.data.check_out_time !== undefined ? parsed.data.check_out_time : existing.check_out_time;

  const metrics = computeAttendanceMetrics(
    nextIn,
    nextOut,
    staff?.office_start_time || '09:30',
    Number(existing.expected_hours || staff?.daily_hours || 6),
    Number(staff?.grace_minutes ?? 15)
  );
  const nextStatus = parsed.data.status || metrics.status;
  const totalHours = nextStatus === 'absent' || nextStatus === 'leave' || nextStatus === 'holiday' ? 0 : metrics.totalHours;
  const missingHours =
    nextStatus === 'absent' || nextStatus === 'leave' || nextStatus === 'holiday' ? 0 : metrics.missingHours;

  db.prepare(
    `UPDATE attendance
     SET check_in_time = ?,
         check_out_time = ?,
         total_hours = ?,
         missing_hours = ?,
         overtime_hours = ?,
         is_late = ?,
         late_minutes = ?,
         status = ?,
         notes = ?,
         corrected_by = ?,
         correction_reason = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    nextIn,
    nextOut,
    totalHours,
    missingHours,
    metrics.overtimeHours,
    metrics.isLate ? 1 : 0,
    metrics.lateMinutes,
    nextStatus,
    parsed.data.notes ?? existing.notes,
    req.user!.id,
    parsed.data.correction_reason,
    id
  );

  const updated = db
    .prepare(
      `SELECT a.*, sp.full_name AS staff_name, sp.staff_code, u.full_name AS corrected_by_name
       FROM attendance a
       JOIN staff_profiles sp ON sp.id = a.staff_id
       LEFT JOIN users u ON u.id = a.corrected_by
       WHERE a.id = ?`
    )
    .get(id) as any;

  logAudit({
    actor: req.user!,
    action: 'attendance.corrected',
    entityType: 'attendance',
    entityId: id,
    summary: `Corrected attendance for ${updated.staff_name} on ${updated.date}: ${parsed.data.correction_reason}`,
    before: {
      check_in_time: existing.check_in_time,
      check_out_time: existing.check_out_time,
      total_hours: existing.total_hours,
      status: existing.status,
    },
    after: {
      check_in_time: updated.check_in_time,
      check_out_time: updated.check_out_time,
      total_hours: updated.total_hours,
      status: updated.status,
      correction_reason: parsed.data.correction_reason,
    },
  });

  emitRealtimeEvent({
    type: 'attendance.updated',
    entityId: id,
    staffId: existing.staff_id,
    message: `Attendance record updated by Admin`,
  });

  res.json({ attendance: updated });
});

// Leave Management
router.get('/leaves', (req, res) => {
  const db = getDb();
  const status = ((req.query.status as string) || '').trim();
  const staffId = req.query.staff_id ? Number(req.query.staff_id) : null;

  const where: string[] = ['1=1'];
  const params: any[] = [];
  if (status && status !== 'All') {
    where.push('lr.status = ?');
    params.push(status);
  }
  if (staffId) {
    where.push('lr.staff_id = ?');
    params.push(staffId);
  }

  const rows = db
    .prepare(
      `SELECT lr.*, sp.full_name AS staff_name, sp.staff_code, u.full_name AS reviewer_name
       FROM leave_requests lr
       JOIN staff_profiles sp ON sp.id = lr.staff_id
       LEFT JOIN users u ON u.id = lr.reviewed_by
       WHERE ${where.join(' AND ')}
       ORDER BY CASE WHEN lr.status = 'Pending' THEN 0 ELSE 1 END, lr.id DESC`
    )
    .all(...params);

  res.json({ leaves: rows });
});

router.patch('/leaves/:id', (req, res) => {
  const leaveId = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['Approved', 'Rejected']),
    is_paid: z.boolean().optional().default(false),
    admin_response: z.string().max(600).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid leave decision' });
    return;
  }

  const db = getDb();
  const existing = db
    .prepare(
      `SELECT lr.*, sp.full_name AS staff_name
       FROM leave_requests lr JOIN staff_profiles sp ON sp.id = lr.staff_id
       WHERE lr.id = ?`
    )
    .get(leaveId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Leave request not found' });
    return;
  }

  db.prepare(
    `UPDATE leave_requests
     SET status = ?,
         is_paid = ?,
         admin_response = ?,
         reviewed_by = ?,
         reviewed_at = datetime('now'),
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    parsed.data.status,
    parsed.data.status === 'Approved' && parsed.data.is_paid ? 1 : 0,
    parsed.data.admin_response,
    req.user!.id,
    leaveId
  );

  const updated = db
    .prepare(
      `SELECT lr.*, sp.full_name AS staff_name, sp.staff_code, u.full_name AS reviewer_name
       FROM leave_requests lr
       JOIN staff_profiles sp ON sp.id = lr.staff_id
       LEFT JOIN users u ON u.id = lr.reviewed_by
       WHERE lr.id = ?`
    )
    .get(leaveId) as any;

  logAudit({
    actor: req.user!,
    action: `leave.${parsed.data.status.toLowerCase()}`,
    entityType: 'leave_request',
    entityId: leaveId,
    summary: `${parsed.data.status} leave request for ${existing.staff_name} (${existing.start_date} to ${existing.end_date})`,
    before: { status: existing.status },
    after: { status: updated.status, is_paid: updated.is_paid, admin_response: updated.admin_response },
  });

  emitRealtimeEvent({
    type: 'leave.updated',
    entityId: leaveId,
    staffId: existing.staff_id,
    message: `Your leave request was ${parsed.data.status}`,
  });

  res.json({ leave: updated });
});

export default router;
