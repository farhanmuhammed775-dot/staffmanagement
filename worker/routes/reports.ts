import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requireAdmin } from '../auth';
import { getSupabase, logAudit } from '../db';
import { getProfitMetrics, todayIsoDate } from '../calculations';

const reports = new Hono<AppEnv>();
reports.use('*', requireAdmin);

function getPresetRange(preset: string, customStart?: string, customEnd?: string) {
  const now = new Date();
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  if (preset === 'today') {
    const t = fmt(now);
    return { start: t, end: t };
  }
  if (preset === 'week') {
    const s = new Date(now);
    const day = s.getUTCDay();
    const diff = s.getUTCDate() - day + (day === 0 ? -6 : 1);
    s.setUTCDate(diff);
    return { start: fmt(s), end: fmt(now) };
  }
  if (preset === 'custom' && customStart && customEnd) {
    return { start: customStart, end: customEnd };
  }
  const s = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const e = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  return { start: fmt(s), end: fmt(e) };
}

reports.get('/dashboard', async (c) => {
  const preset = (c.req.query('range') || 'month').toLowerCase();
  const { start, end } = getPresetRange(preset, c.req.query('start_date'), c.req.query('end_date'));
  const sb = getSupabase(c.env);
  const today = todayIsoDate();

  const metrics = await getProfitMetrics(sb, start, end);

  const now = new Date();
  const monthlyChart = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const ld = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const pm = await getProfitMetrics(
      sb,
      `${y}-${String(m).padStart(2, '0')}-01`,
      `${y}-${String(m).padStart(2, '0')}-${String(ld).padStart(2, '0')}`
    );
    monthlyChart.push({
      month: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
      sales: pm.total_sales,
      collections: pm.total_collections,
      profit: pm.net_profit,
      orders: pm.total_orders,
    });
  }

  const [activeStaffRes, presentRes, pendingLeaveRes, recentOrdersRes, recentAuditRes] = await Promise.all([
    sb.from('staff_profiles').select('id', { count: 'exact', head: true }).eq('employment_status', 'active'),
    sb.from('attendance').select('staff_id').eq('date', today).in('status', ['checked_in', 'present', 'half_day']),
    sb.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'Pending'),
    sb
      .from('orders')
      .select('id, order_code, order_date, customer_name, total_bill, amount_paid, remaining_balance, status, partner_account_text, staff_profiles(full_name)')
      .order('id', { ascending: false })
      .limit(6),
    sb.from('audit_logs').select('*').order('id', { ascending: false }).limit(8),
  ]);

  const presentIds = new Set((presentRes.data || []).map((x) => x.staff_id));

  return c.json({
    range: preset,
    metrics,
    monthly_chart: monthlyChart,
    workforce: {
      active_staff: activeStaffRes.count || 0,
      present_today: presentIds.size,
      pending_leaves: pendingLeaveRes.count || 0,
    },
    recent_orders: (recentOrdersRes.data || []).map((o: any) => ({
      ...o,
      staff_name: o.staff_profiles?.full_name || '',
    })),
    recent_audit: recentAuditRes.data || [],
  });
});

reports.get('/settings', async (c) => {
  const sb = getSupabase(c.env);
  const { data } = await sb.from('salary_settings').select('*').eq('id', 1).maybeSingle();
  return c.json({ settings: data });
});

reports.put('/settings', async (c) => {
  const user = c.get('user')!;
  const body: any = await c.req.json().catch(() => ({}));
  const sb = getSupabase(c.env);
  const { data: existing } = await sb.from('salary_settings').select('*').eq('id', 1).single();

  const patch = {
    business_name: body.business_name ?? existing.business_name,
    currency_symbol: body.currency_symbol ?? existing.currency_symbol,
    working_days: Number(body.working_days ?? existing.working_days),
    daily_hours: Number(body.daily_hours ?? existing.daily_hours),
    office_start_time: body.office_start_time ?? existing.office_start_time,
    office_end_time: body.office_end_time ?? existing.office_end_time,
    grace_minutes: Number(body.grace_minutes ?? existing.grace_minutes),
    overtime_enabled: body.overtime_enabled != null ? Boolean(body.overtime_enabled) : existing.overtime_enabled,
    overtime_rate_multiplier: Number(body.overtime_rate_multiplier ?? existing.overtime_rate_multiplier),
    weekly_holiday: Number(body.weekly_holiday ?? existing.weekly_holiday),
    paid_leave_per_month: Number(body.paid_leave_per_month ?? existing.paid_leave_per_month),
    unpaid_leave_deduction_mode: body.unpaid_leave_deduction_mode ?? existing.unpaid_leave_deduction_mode,
    deduction_enabled: body.deduction_enabled != null ? Boolean(body.deduction_enabled) : existing.deduction_enabled,
    default_commission_trigger: body.default_commission_trigger ?? existing.default_commission_trigger,
    updated_at: new Date().toISOString(),
  };

  const { data: updated } = await sb.from('salary_settings').update(patch).eq('id', 1).select('*').single();
  await logAudit(sb, {
    actor: user,
    action: 'settings.updated',
    entityType: 'settings',
    entityId: 1,
    summary: 'Updated global business & salary settings (previous salary snapshots preserved)',
  });

  return c.json({ settings: updated });
});

reports.get('/audit', async (c) => {
  const sb = getSupabase(c.env);
  const limit = Math.min(300, Math.max(10, Number(c.req.query('limit')) || 100));
  let q = sb.from('audit_logs').select('*');
  const et = c.req.query('entity_type');
  if (et && et !== 'All') q = q.eq('entity_type', et);
  const { data } = await q.order('id', { ascending: false }).limit(limit);
  return c.json({ logs: data || [] });
});

// Full JSON snapshot backup export from Supabase
reports.get('/backup', async (c) => {
  const user = c.get('user')!;
  const sb = getSupabase(c.env);
  const tables = [
    'salary_settings',
    'staff_profiles',
    'mattress_products',
    'pillow_products',
    'product_costs',
    'partner_accounts',
    'attendance',
    'orders',
    'order_items',
    'payments',
    'leave_requests',
    'salary_records',
    'commission_records',
    'expenses',
    'audit_logs',
  ];
  const dump: Record<string, unknown> = { exported_at: new Date().toISOString(), tables: {} };
  for (const t of tables) {
    const { data } = await sb.from(t).select('*');
    (dump.tables as Record<string, unknown>)[t] = data || [];
  }
  await logAudit(sb, {
    actor: user,
    action: 'database.backup',
    entityType: 'database',
    entityId: todayIsoDate(),
    summary: `${user.full_name} exported a full Supabase JSON backup`,
  });

  return new Response(JSON.stringify(dump, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="sleepcore-backup-${todayIsoDate()}.json"`,
    },
  });
});

export default reports;
