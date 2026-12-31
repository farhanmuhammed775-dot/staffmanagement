import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getDb, withTransaction } from '../db.js';
import { requireAdmin } from '../auth.js';
import { UPLOADS_DIR } from '../config.js';
import {
  calculateSalaryForMonth,
  getProfitMetrics,
  round2,
  syncCommissionForOrder,
} from '../calculations.js';
import { emitRealtimeEvent } from '../events.js';
import { logAudit } from '../audit.js';

const router = Router();
router.use(requireAdmin);

// Configure Multer for expense receipts
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
    const safeExt = allowed.includes(ext) ? ext : '.bin';
    cb(null, `receipt-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp', '.pdf'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, WEBP, or PDF receipt files are allowed.'));
    }
  },
});

// ======================== SALARY MANAGEMENT ========================

router.get('/salary/report', (req, res) => {
  const db = getDb();
  const now = new Date();
  const year = Number(req.query.year) || now.getFullYear();
  const month = Number(req.query.month) || now.getMonth() + 1;

  const staffList = db
    .prepare(`SELECT id FROM staff_profiles ORDER BY id ASC`)
    .all() as Array<{ id: number }>;

  const records = staffList
    .map((s) => calculateSalaryForMonth(s.id, year, month))
    .filter(Boolean);

  res.json({ year, month, records });
});

router.post('/salary/approve', (req, res) => {
  const schema = z.object({
    staff_id: z.number().int().positive(),
    year: z.number().int().min(2020).max(2100),
    month: z.number().int().min(1).max(12),
    notes: z.string().max(400).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid salary payload' });
    return;
  }

  const { staff_id, year, month, notes } = parsed.data;
  const db = getDb();
  const existing = db
    .prepare(`SELECT id, status FROM salary_records WHERE staff_id = ? AND year = ? AND month = ?`)
    .get(staff_id, year, month) as { id: number; status: string } | undefined;

  if (existing && existing.status === 'paid') {
    res.status(409).json({ error: 'This salary record is already marked as paid and preserved.' });
    return;
  }

  const calc = calculateSalaryForMonth(staff_id, year, month, true);
  if (!calc) {
    res.status(404).json({ error: 'Staff member not found' });
    return;
  }

  const saved = withTransaction(() => {
    if (existing) {
      db.prepare(
        `UPDATE salary_records
         SET snapshot_monthly_salary = ?, snapshot_working_days = ?, snapshot_daily_hours = ?,
             snapshot_daily_rate = ?, snapshot_hourly_rate = ?, present_days = ?, paid_leave_days = ?,
             unpaid_leave_days = ?, absent_days = ?, total_worked_hours = ?, required_hours = ?,
             missing_hours = ?, overtime_hours = ?, attendance_deduction = ?, leave_deduction = ?,
             overtime_bonus = ?, base_earned_salary = ?, commission_earned = ?, gross_earnings = ?,
             net_salary = ?, status = 'approved', approved_by = ?, approved_at = datetime('now'),
             notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        calc.snapshot_monthly_salary,
        calc.snapshot_working_days,
        calc.snapshot_daily_hours,
        calc.snapshot_daily_rate,
        calc.snapshot_hourly_rate,
        calc.present_days,
        calc.paid_leave_days,
        calc.unpaid_leave_days,
        calc.absent_days,
        calc.total_worked_hours,
        calc.required_hours,
        calc.missing_hours,
        calc.overtime_hours,
        calc.attendance_deduction,
        calc.leave_deduction,
        calc.overtime_bonus,
        calc.base_earned_salary,
        calc.commission_earned,
        calc.gross_earnings,
        calc.net_salary,
        req.user!.id,
        notes,
        existing.id
      );
      return existing.id;
    } else {
      const info = db
        .prepare(
          `INSERT INTO salary_records
            (staff_id, year, month, snapshot_monthly_salary, snapshot_working_days, snapshot_daily_hours,
             snapshot_daily_rate, snapshot_hourly_rate, present_days, paid_leave_days, unpaid_leave_days,
             absent_days, total_worked_hours, required_hours, missing_hours, overtime_hours,
             attendance_deduction, leave_deduction, overtime_bonus, base_earned_salary,
             commission_earned, gross_earnings, net_salary, status, approved_by, approved_at, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, datetime('now'), ?)`
        )
        .run(
          staff_id,
          year,
          month,
          calc.snapshot_monthly_salary,
          calc.snapshot_working_days,
          calc.snapshot_daily_hours,
          calc.snapshot_daily_rate,
          calc.snapshot_hourly_rate,
          calc.present_days,
          calc.paid_leave_days,
          calc.unpaid_leave_days,
          calc.absent_days,
          calc.total_worked_hours,
          calc.required_hours,
          calc.missing_hours,
          calc.overtime_hours,
          calc.attendance_deduction,
          calc.leave_deduction,
          calc.overtime_bonus,
          calc.base_earned_salary,
          calc.commission_earned,
          calc.gross_earnings,
          calc.net_salary,
          req.user!.id,
          notes
        );
      return Number(info.lastInsertRowid);
    }
  });

  logAudit({
    actor: req.user!,
    action: 'salary.approved',
    entityType: 'salary_record',
    entityId: saved,
    summary: `Approved ${year}-${String(month).padStart(2, '0')} salary for ${calc.staff_name}: ₹${calc.net_salary}`,
  });

  emitRealtimeEvent({
    type: 'salary.updated',
    entityId: saved,
    staffId: staff_id,
    message: `Salary approved for ${year}-${String(month).padStart(2, '0')}`,
  });

  res.json({ record: calculateSalaryForMonth(staff_id, year, month) });
});

router.post('/salary/mark-paid', (req, res) => {
  const schema = z.object({
    staff_id: z.number().int().positive(),
    year: z.number().int().min(2020).max(2100),
    month: z.number().int().min(1).max(12),
    payment_reference: z.string().max(120).optional().default(''),
    notes: z.string().max(400).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment payload' });
    return;
  }

  const { staff_id, year, month, payment_reference, notes } = parsed.data;
  const db = getDb();

  const existing = db
    .prepare(`SELECT * FROM salary_records WHERE staff_id = ? AND year = ? AND month = ?`)
    .get(staff_id, year, month) as any;

  if (!existing) {
    res.status(400).json({ error: 'Please review and approve this salary calculation before marking it paid.' });
    return;
  }
  if (existing.status === 'paid') {
    res.status(409).json({ error: 'Salary record is already marked as paid.' });
    return;
  }

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  withTransaction(() => {
    db.prepare(
      `UPDATE salary_records
       SET status = 'paid',
           paid_at = datetime('now'),
           payment_reference = ?,
           notes = CASE WHEN ? != '' THEN ? ELSE notes END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(payment_reference, notes, notes, existing.id);

    // Mark associated month's non-reversed commissions as paid too
    db.prepare(
      `UPDATE commission_records
       SET status = 'paid', paid_at = datetime('now'), salary_record_id = ?, updated_at = datetime('now')
       WHERE staff_id = ? AND commission_month = ? AND status IN ('accrued', 'approved')`
    ).run(existing.id, staff_id, monthPrefix);
  });

  const result = calculateSalaryForMonth(staff_id, year, month);
  logAudit({
    actor: req.user!,
    action: 'salary.paid',
    entityType: 'salary_record',
    entityId: existing.id,
    summary: `Marked ${monthPrefix} salary paid for ${result?.staff_name}: ₹${existing.net_salary}`,
  });

  emitRealtimeEvent({
    type: 'salary.updated',
    entityId: existing.id,
    staffId: staff_id,
    message: `Salary for ${monthPrefix} has been marked Paid`,
  });

  res.json({ record: result });
});

// ======================== COMMISSION MANAGEMENT ========================

router.get('/commissions', (req, res) => {
  const db = getDb();
  const staffId = req.query.staff_id ? Number(req.query.staff_id) : null;
  const month = ((req.query.month as string) || '').trim(); // YYYY-MM
  const status = ((req.query.status as string) || '').trim();

  const where: string[] = ['1=1'];
  const params: any[] = [];
  if (staffId) {
    where.push('cr.staff_id = ?');
    params.push(staffId);
  }
  if (month) {
    where.push('cr.commission_month = ?');
    params.push(month);
  }
  if (status && status !== 'All') {
    where.push('cr.status = ?');
    params.push(status);
  }

  const records = db
    .prepare(
      `SELECT cr.*, sp.full_name AS staff_name, sp.staff_code,
              o.order_code, o.customer_name, o.total_bill, o.status AS order_status
       FROM commission_records cr
       JOIN staff_profiles sp ON sp.id = cr.staff_id
       JOIN orders o ON o.id = cr.order_id
       WHERE ${where.join(' AND ')}
       ORDER BY cr.id DESC`
    )
    .all(...params);

  const summaryByStaff = db
    .prepare(
      `SELECT sp.id AS staff_id, sp.full_name AS staff_name, sp.staff_code,
              sp.commission_type, sp.commission_value, sp.commission_trigger,
              ROUND(COALESCE(SUM(CASE WHEN cr.status != 'reversed' THEN cr.amount ELSE 0 END), 0), 2) AS total_earned,
              ROUND(COALESCE(SUM(CASE WHEN cr.status = 'paid' THEN cr.amount ELSE 0 END), 0), 2) AS total_paid,
              ROUND(COALESCE(SUM(CASE WHEN cr.status IN ('accrued', 'approved') THEN cr.amount ELSE 0 END), 0), 2) AS total_unpaid,
              COUNT(CASE WHEN cr.status != 'reversed' THEN 1 END) AS order_count
       FROM staff_profiles sp
       LEFT JOIN commission_records cr ON cr.staff_id = sp.id ${month ? 'AND cr.commission_month = ?' : ''}
       GROUP BY sp.id
       ORDER BY total_earned DESC`
    )
    .all(...(month ? [month] : []));

  res.json({ records, summary_by_staff: summaryByStaff });
});

router.patch('/commissions/:id', (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['accrued', 'approved', 'paid', 'reversed']),
    notes: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid commission update' });
    return;
  }

  const db = getDb();
  const existing = db.prepare(`SELECT * FROM commission_records WHERE id = ?`).get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Commission record not found' });
    return;
  }

  db.prepare(
    `UPDATE commission_records
     SET status = ?,
         paid_at = CASE WHEN ? = 'paid' THEN datetime('now') ELSE paid_at END,
         notes = COALESCE(?, notes),
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(parsed.data.status, parsed.data.status, parsed.data.notes ?? null, id);

  logAudit({
    actor: req.user!,
    action: 'commission.updated',
    entityType: 'commission_record',
    entityId: id,
    summary: `Updated commission #${id} status to ${parsed.data.status}`,
  });

  emitRealtimeEvent({
    type: 'commission.updated',
    entityId: id,
    staffId: existing.staff_id,
    message: `Commission marked ${parsed.data.status}`,
  });

  res.json({ ok: true });
});

router.post('/commissions/recalculate', (req, res) => {
  const db = getDb();
  const orders = db.prepare(`SELECT id FROM orders`).all() as Array<{ id: number }>;
  withTransaction(() => {
    for (const o of orders) {
      syncCommissionForOrder(o.id);
    }
  });
  emitRealtimeEvent({ type: 'commission.updated', message: 'Commissions recalculated' });
  res.json({ ok: true, count: orders.length });
});

// ======================== EXPENSE MANAGEMENT ========================

router.get('/expenses', (req, res) => {
  const db = getDb();
  const startDate = ((req.query.start_date as string) || '').trim();
  const endDate = ((req.query.end_date as string) || '').trim();
  const category = ((req.query.category as string) || '').trim();

  const where: string[] = ['1=1'];
  const params: any[] = [];
  if (startDate) {
    where.push('expense_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    where.push('expense_date <= ?');
    params.push(endDate);
  }
  if (category && category !== 'All') {
    where.push('category = ?');
    params.push(category);
  }

  const expenses = db
    .prepare(
      `SELECT e.*, u.full_name AS created_by_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE ${where.join(' AND ')}
       ORDER BY e.expense_date DESC, e.id DESC`
    )
    .all(...params);

  const byCategory = db
    .prepare(
      `SELECT category, ROUND(SUM(amount), 2) AS total, COUNT(*) AS count
       FROM expenses
       WHERE ${where.join(' AND ')}
       GROUP BY category
       ORDER BY total DESC`
    )
    .all(...params);

  const totalRow = db
    .prepare(`SELECT ROUND(COALESCE(SUM(amount), 0), 2) AS total FROM expenses WHERE ${where.join(' AND ')}`)
    .get(...params) as { total: number };

  res.json({
    expenses,
    by_category: byCategory,
    total_expenses: Number(totalRow?.total || 0),
  });
});

router.post('/expenses', upload.single('receipt'), (req, res) => {
  const schema = z.object({
    expense_name: z.string().trim().min(2, 'Expense name is required').max(150),
    category: z.enum(['Transportation', 'Electricity', 'Marketing', 'Office Expenses', 'Other']),
    amount: z.coerce.number().positive('Amount must be greater than zero'),
    expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date'),
    description: z.string().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense data' });
    return;
  }

  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO expenses (expense_name, category, amount, expense_date, description, receipt_filename, receipt_original_name, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      parsed.data.expense_name,
      parsed.data.category,
      round2(parsed.data.amount),
      parsed.data.expense_date,
      parsed.data.description,
      req.file?.filename || '',
      req.file?.originalname || '',
      req.user!.id
    );

  const created = db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(Number(info.lastInsertRowid)) as any;

  logAudit({
    actor: req.user!,
    action: 'expense.created',
    entityType: 'expense',
    entityId: created.id,
    summary: `Added expense "${created.expense_name}" (${created.category}) — ₹${created.amount}`,
  });

  emitRealtimeEvent({ type: 'expense.updated', entityId: created.id, message: `Expense added: ${created.expense_name}` });
  res.status(201).json({ expense: created });
});

router.delete('/expenses/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Expense not found' });
    return;
  }
  if (existing.receipt_filename) {
    const filePath = path.join(UPLOADS_DIR, path.basename(existing.receipt_filename));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  db.prepare(`DELETE FROM expenses WHERE id = ?`).run(id);
  logAudit({
    actor: req.user!,
    action: 'expense.deleted',
    entityType: 'expense',
    entityId: id,
    summary: `Deleted expense "${existing.expense_name}" (₹${existing.amount})`,
  });
  emitRealtimeEvent({ type: 'expense.updated', entityId: id });
  res.json({ ok: true });
});

router.get('/expenses/receipt/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(UPLOADS_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Receipt not found' });
    return;
  }
  res.sendFile(filePath);
});

// ======================== PROFIT DASHBOARD ========================

router.get('/profit', (req, res) => {
  const now = new Date();
  const defaultStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const defaultEnd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const startDate = ((req.query.start_date as string) || defaultStart).trim();
  const endDate = ((req.query.end_date as string) || defaultEnd).trim();

  const metrics = getProfitMetrics(startDate, endDate);

  // Build 6-month trend
  const trend: any[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const ld = new Date(y, m, 0).getDate();
    const s = `${y}-${String(m).padStart(2, '0')}-01`;
    const e = `${y}-${String(m).padStart(2, '0')}-${String(ld).padStart(2, '0')}`;
    const pm = getProfitMetrics(s, e);
    trend.push({
      month: d.toLocaleString('en-US', { month: 'short', year: '2-digit' }),
      sales: pm.total_sales,
      collections: pm.total_collections,
      expenses: round2(pm.total_expenses + pm.total_salary_expense + pm.total_commission),
      product_cost: pm.total_product_cost,
      profit: pm.net_profit,
    });
  }

  const db = getDb();
  const expenseBreakdown = db
    .prepare(
      `SELECT category, ROUND(SUM(amount), 2) AS total
       FROM expenses
       WHERE expense_date >= ? AND expense_date <= ?
       GROUP BY category
       ORDER BY total DESC`
    )
    .all(startDate, endDate);

  res.json({
    metrics,
    trend,
    expense_breakdown: expenseBreakdown,
  });
});

export default router;
