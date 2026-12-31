import { Router } from 'express';
import { z } from 'zod';
import path from 'node:path';
import fs from 'node:fs';
import { getDb } from '../db.js';
import { requireAdmin } from '../auth.js';
import { getProfitMetrics, round2, todayIsoDate } from '../calculations.js';
import { DATA_DIR } from '../config.js';
import { logAudit } from '../audit.js';
import { emitRealtimeEvent } from '../events.js';

const router = Router();
router.use(requireAdmin);

function getPresetRange(preset: string, customStart?: string, customEnd?: string): { start: string; end: string } {
  const now = new Date();
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  if (preset === 'today') {
    const t = fmt(now);
    return { start: t, end: t };
  }
  if (preset === 'week') {
    const s = new Date(now);
    const day = s.getDay();
    const diff = s.getDate() - day + (day === 0 ? -6 : 1);
    s.setDate(diff);
    return { start: fmt(s), end: fmt(now) };
  }
  if (preset === 'custom' && customStart && customEnd) {
    return { start: customStart, end: customEnd };
  }
  // Default: this month
  const s = new Date(now.getFullYear(), now.getMonth(), 1);
  const e = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { start: fmt(s), end: fmt(e) };
}

router.get('/dashboard', (req, res) => {
  const preset = ((req.query.range as string) || 'month').toLowerCase();
  const { start, end } = getPresetRange(
    preset,
    req.query.start_date as string | undefined,
    req.query.end_date as string | undefined
  );

  const metrics = getProfitMetrics(start, end);
  const db = getDb();
  const today = todayIsoDate();

  // Monthly Sales & Profit trend (last 6 months)
  const now = new Date();
  const monthlyChart: any[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    const ms = `${y}-${String(m).padStart(2, '0')}-01`;
    const me = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const pm = getProfitMetrics(ms, me);
    monthlyChart.push({
      month: d.toLocaleString('en-US', { month: 'short' }),
      sales: pm.total_sales,
      collections: pm.total_collections,
      profit: pm.net_profit,
      orders: pm.total_orders,
    });
  }

  const staffToday = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM staff_profiles WHERE employment_status = 'active') AS active_staff,
         (SELECT COUNT(DISTINCT staff_id) FROM attendance WHERE date = ? AND status IN ('checked_in', 'present', 'half_day')) AS present_today,
         (SELECT COUNT(*) FROM leave_requests WHERE status = 'Pending') AS pending_leaves`
    )
    .get(today) as any;

  const recentOrders = db
    .prepare(
      `SELECT o.id, o.order_code, o.order_date, o.customer_name, sp.full_name AS staff_name,
              o.total_bill, o.amount_paid, o.remaining_balance, o.status, o.partner_account_text
       FROM orders o
       JOIN staff_profiles sp ON sp.id = o.staff_id
       ORDER BY o.id DESC LIMIT 6`
    )
    .all();

  const recentAudit = db
    .prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 8`)
    .all();

  res.json({
    range: preset,
    metrics,
    monthly_chart: monthlyChart,
    workforce: {
      active_staff: Number(staffToday?.active_staff || 0),
      present_today: Number(staffToday?.present_today || 0),
      pending_leaves: Number(staffToday?.pending_leaves || 0),
    },
    recent_orders: recentOrders,
    recent_audit: recentAudit,
  });
});

router.get('/settings', (_req, res) => {
  const db = getDb();
  const settings = db.prepare(`SELECT * FROM salary_settings WHERE id = 1`).get();
  res.json({ settings });
});

const settingsSchema = z.object({
  business_name: z.string().trim().min(2).max(120).optional(),
  currency_symbol: z.string().trim().min(1).max(5).optional(),
  working_days: z.coerce.number().int().min(1).max(31).optional(),
  daily_hours: z.coerce.number().min(1).max(16).optional(),
  office_start_time: z.string().optional(),
  office_end_time: z.string().optional(),
  grace_minutes: z.coerce.number().int().min(0).max(120).optional(),
  overtime_enabled: z.boolean().optional(),
  overtime_rate_multiplier: z.coerce.number().min(0.5).max(5).optional(),
  weekly_holiday: z.coerce.number().int().min(0).max(6).optional(),
  paid_leave_per_month: z.coerce.number().int().min(0).max(10).optional(),
  unpaid_leave_deduction_mode: z.enum(['daily_rate', 'none']).optional(),
  deduction_enabled: z.boolean().optional(),
  default_commission_trigger: z.enum(['confirmed', 'delivered']).optional(),
});

router.put('/settings', (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings' });
    return;
  }
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM salary_settings WHERE id = 1`).get() as any;
  const d = parsed.data;

  db.prepare(
    `UPDATE salary_settings
     SET business_name = ?,
         currency_symbol = ?,
         working_days = ?,
         daily_hours = ?,
         office_start_time = ?,
         office_end_time = ?,
         grace_minutes = ?,
         overtime_enabled = ?,
         overtime_rate_multiplier = ?,
         weekly_holiday = ?,
         paid_leave_per_month = ?,
         unpaid_leave_deduction_mode = ?,
         deduction_enabled = ?,
         default_commission_trigger = ?,
         updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    d.business_name ?? existing.business_name,
    d.currency_symbol ?? existing.currency_symbol,
    d.working_days ?? existing.working_days,
    d.daily_hours ?? existing.daily_hours,
    d.office_start_time ?? existing.office_start_time,
    d.office_end_time ?? existing.office_end_time,
    d.grace_minutes ?? existing.grace_minutes,
    d.overtime_enabled != null ? (d.overtime_enabled ? 1 : 0) : existing.overtime_enabled,
    d.overtime_rate_multiplier ?? existing.overtime_rate_multiplier,
    d.weekly_holiday ?? existing.weekly_holiday,
    d.paid_leave_per_month ?? existing.paid_leave_per_month,
    d.unpaid_leave_deduction_mode ?? existing.unpaid_leave_deduction_mode,
    d.deduction_enabled != null ? (d.deduction_enabled ? 1 : 0) : existing.deduction_enabled,
    d.default_commission_trigger ?? existing.default_commission_trigger
  );

  const updated = db.prepare(`SELECT * FROM salary_settings WHERE id = 1`).get();
  logAudit({
    actor: req.user!,
    action: 'settings.updated',
    entityType: 'settings',
    entityId: 1,
    summary: 'Updated global business & salary settings (previous salary snapshots preserved)',
    before: existing,
    after: updated,
  });
  emitRealtimeEvent({ type: 'settings.updated', message: 'Business settings updated' });
  res.json({ settings: updated });
});

router.get('/audit', (req, res) => {
  const db = getDb();
  const entityType = ((req.query.entity_type as string) || '').trim();
  const limit = Math.min(300, Math.max(10, Number(req.query.limit) || 100));

  let sql = `SELECT * FROM audit_logs`;
  const params: any[] = [];
  if (entityType && entityType !== 'All') {
    sql += ` WHERE entity_type = ?`;
    params.push(entityType);
  }
  sql += ` ORDER BY id DESC LIMIT ?`;
  params.push(limit);

  const logs = db.prepare(sql).all(...params);
  res.json({ logs });
});

// Centralized database backup (VACUUM INTO snapshot file download)
router.get('/backup', (req, res) => {
  const db = getDb();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(DATA_DIR, `backup-${stamp}.db`);
  try {
    db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
    logAudit({
      actor: req.user!,
      action: 'database.backup',
      entityType: 'database',
      entityId: stamp,
      summary: `${req.user!.full_name} downloaded a full SQLite database backup`,
    });
    res.download(backupPath, `sleepcore-backup-${todayIsoDate()}.db`, (err) => {
      if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
      if (err) console.error('Backup download error:', err);
    });
  } catch (err: any) {
    res.status(500).json({ error: `Backup failed: ${err.message}` });
  }
});

export default router;
