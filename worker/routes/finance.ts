import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireAdmin } from '../auth';
import { getSupabase, logAudit, n } from '../db';
import {
  calculateSalaryForMonth,
  getProfitMetrics,
  round2,
  syncCommissionForOrder,
} from '../calculations';

const finance = new Hono<AppEnv>();
finance.use('*', requireAdmin);

// ── Salary Management ─────────────────────────────────────────

finance.get('/salary/report', async (c) => {
  const sb = getSupabase(c.env);
  const now = new Date();
  const year = Number(c.req.query('year')) || now.getUTCFullYear();
  const month = Number(c.req.query('month')) || now.getUTCMonth() + 1;

  const { data: staffList } = await sb.from('staff_profiles').select('id').order('id', { ascending: true });
  const records = [];
  for (const s of staffList || []) {
    const calc = await calculateSalaryForMonth(sb, Number(s.id), year, month);
    if (calc) records.push(calc);
  }
  return c.json({ year, month, records });
});

finance.post('/salary/approve', async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      staff_id: z.number().int().positive(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      notes: z.string().max(400).optional().default(''),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid salary data' }, 400);

  const { staff_id, year, month, notes } = parsed.data;
  const sb = getSupabase(c.env);
  const { data: existing } = await sb
    .from('salary_records')
    .select('id, status')
    .eq('staff_id', staff_id)
    .eq('year', year)
    .eq('month', month)
    .maybeSingle();

  if (existing && existing.status === 'paid') {
    return c.json({ error: 'This salary record is already marked as paid and preserved.' }, 409);
  }

  const calc = await calculateSalaryForMonth(sb, staff_id, year, month, true);
  if (!calc) return c.json({ error: 'Staff member not found' }, 404);

  const payload = {
    staff_id,
    year,
    month,
    snapshot_monthly_salary: calc.snapshot_monthly_salary,
    snapshot_working_days: calc.snapshot_working_days,
    snapshot_daily_hours: calc.snapshot_daily_hours,
    snapshot_daily_rate: calc.snapshot_daily_rate,
    snapshot_hourly_rate: calc.snapshot_hourly_rate,
    present_days: calc.present_days,
    paid_leave_days: calc.paid_leave_days,
    unpaid_leave_days: calc.unpaid_leave_days,
    absent_days: calc.absent_days,
    total_worked_hours: calc.total_worked_hours,
    required_hours: calc.required_hours,
    missing_hours: calc.missing_hours,
    overtime_hours: calc.overtime_hours,
    attendance_deduction: calc.attendance_deduction,
    leave_deduction: calc.leave_deduction,
    overtime_bonus: calc.overtime_bonus,
    base_earned_salary: calc.base_earned_salary,
    commission_earned: calc.commission_earned,
    gross_earnings: calc.gross_earnings,
    net_salary: calc.net_salary,
    status: 'approved',
    approved_by: user.id,
    approved_at: new Date().toISOString(),
    notes,
    updated_at: new Date().toISOString(),
  };

  const { data: saved } = existing
    ? await sb.from('salary_records').update(payload).eq('id', existing.id).select('id').single()
    : await sb.from('salary_records').insert(payload).select('id').single();

  await logAudit(sb, {
    actor: user,
    action: 'salary.approved',
    entityType: 'salary_record',
    entityId: saved?.id || 0,
    summary: `Approved ${year}-${String(month).padStart(2, '0')} salary for ${calc.staff_name}: ₹${calc.net_salary}`,
  });

  return c.json({ record: await calculateSalaryForMonth(sb, staff_id, year, month) });
});

finance.post('/salary/mark-paid', async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      staff_id: z.number().int().positive(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      payment_reference: z.string().max(120).optional().default(''),
      notes: z.string().max(400).optional().default(''),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid payment payload' }, 400);

  const { staff_id, year, month, payment_reference, notes } = parsed.data;
  const sb = getSupabase(c.env);
  const { data: existing } = await sb
    .from('salary_records')
    .select('*')
    .eq('staff_id', staff_id)
    .eq('year', year)
    .eq('month', month)
    .maybeSingle();

  if (!existing) {
    return c.json({ error: 'Please review and approve this salary before marking it paid.' }, 400);
  }
  if (existing.status === 'paid') {
    return c.json({ error: 'Salary record is already marked as paid.' }, 409);
  }

  const nowIso = new Date().toISOString();
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  await sb
    .from('salary_records')
    .update({
      status: 'paid',
      paid_at: nowIso,
      payment_reference,
      notes: notes || existing.notes || '',
      updated_at: nowIso,
    })
    .eq('id', existing.id);

  await sb
    .from('commission_records')
    .update({ status: 'paid', paid_at: nowIso, salary_record_id: existing.id, updated_at: nowIso })
    .eq('staff_id', staff_id)
    .eq('commission_month', monthPrefix)
    .in('status', ['accrued', 'approved']);

  const record = await calculateSalaryForMonth(sb, staff_id, year, month);
  await logAudit(sb, {
    actor: user,
    action: 'salary.paid',
    entityType: 'salary_record',
    entityId: existing.id,
    summary: `Marked ${monthPrefix} salary paid for ${record?.staff_name}: ₹${existing.net_salary}`,
  });

  return c.json({ record });
});

// ── Commission Management ─────────────────────────────────────

finance.get('/commissions', async (c) => {
  const sb = getSupabase(c.env);
  const month = (c.req.query('month') || '').trim();
  const status = (c.req.query('status') || '').trim();
  const staffId = c.req.query('staff_id') ? Number(c.req.query('staff_id')) : null;

  let q = sb
    .from('commission_records')
    .select('*, staff_profiles(full_name, staff_code), orders(order_code, customer_name, total_bill, status)');
  if (staffId) q = q.eq('staff_id', staffId);
  if (month) q = q.eq('commission_month', month);
  if (status && status !== 'All') q = q.eq('status', status);

  const [{ data: recs }, { data: staffRows }, { data: allComms }] = await Promise.all([
    q.order('id', { ascending: false }),
    sb.from('staff_profiles').select('id, full_name, staff_code, commission_type, commission_value, commission_trigger'),
    month
      ? sb.from('commission_records').select('staff_id, amount, status').eq('commission_month', month)
      : sb.from('commission_records').select('staff_id, amount, status'),
  ]);

  const records = (recs || []).map((cr: any) => ({
    ...cr,
    staff_name: cr.staff_profiles?.full_name || '',
    staff_code: cr.staff_profiles?.staff_code || '',
    order_code: cr.orders?.order_code || '',
    customer_name: cr.orders?.customer_name || '',
    total_bill: n(cr.orders?.total_bill),
    order_status: cr.orders?.status || '',
  }));

  const summaryByStaff = (staffRows || [])
    .map((sp: any) => {
      const sc = (allComms || []).filter((x) => Number(x.staff_id) === Number(sp.id));
      const active = sc.filter((x) => x.status !== 'reversed');
      return {
        staff_id: Number(sp.id),
        staff_name: sp.full_name,
        staff_code: sp.staff_code,
        commission_type: sp.commission_type,
        commission_value: n(sp.commission_value),
        commission_trigger: sp.commission_trigger,
        total_earned: round2(active.reduce((s, x) => s + n(x.amount), 0)),
        total_paid: round2(sc.filter((x) => x.status === 'paid').reduce((s, x) => s + n(x.amount), 0)),
        total_unpaid: round2(
          sc.filter((x) => x.status === 'accrued' || x.status === 'approved').reduce((s, x) => s + n(x.amount), 0)
        ),
        order_count: active.length,
      };
    })
    .sort((a, b) => b.total_earned - a.total_earned);

  return c.json({ records, summary_by_staff: summaryByStaff });
});

finance.patch('/commissions/:id', async (c) => {
  const user = c.get('user')!;
  const id = Number(c.req.param('id'));
  const body = await c.req.json().catch(() => ({}));
  const parsed = z.object({ status: z.enum(['accrued', 'approved', 'paid', 'reversed']), notes: z.string().max(300).optional() }).safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid status' }, 400);

  const sb = getSupabase(c.env);
  const patch: any = { status: parsed.data.status, updated_at: new Date().toISOString() };
  if (parsed.data.status === 'paid') patch.paid_at = new Date().toISOString();
  if (parsed.data.notes !== undefined) patch.notes = parsed.data.notes;
  await sb.from('commission_records').update(patch).eq('id', id);

  await logAudit(sb, {
    actor: user,
    action: 'commission.updated',
    entityType: 'commission_record',
    entityId: id,
    summary: `Updated commission #${id} status to ${parsed.data.status}`,
  });

  return c.json({ ok: true });
});

finance.post('/commissions/recalculate', async (c) => {
  const sb = getSupabase(c.env);
  const { data: orderIds } = await sb.from('orders').select('id');
  for (const o of orderIds || []) {
    await syncCommissionForOrder(sb, Number(o.id));
  }
  return c.json({ ok: true, count: (orderIds || []).length });
});

// ── Expenses + Supabase Storage Receipts ──────────────────────

finance.get('/expenses', async (c) => {
  const sb = getSupabase(c.env);
  let q = sb.from('expenses').select('*, users:created_by(full_name)');
  if (c.req.query('start_date')) q = q.gte('expense_date', c.req.query('start_date')!);
  if (c.req.query('end_date')) q = q.lte('expense_date', c.req.query('end_date')!);
  const cat = c.req.query('category');
  if (cat && cat !== 'All') q = q.eq('category', cat);

  const { data } = await q.order('expense_date', { ascending: false }).order('id', { ascending: false });
  const expenses = (data || []).map((e: any) => ({ ...e, created_by_name: e.users?.full_name || null }));

  const catMap = new Map<string, { category: string; total: number; count: number }>();
  let totalExpenses = 0;
  for (const ex of expenses) {
    totalExpenses += n(ex.amount);
    const cur = catMap.get(ex.category) || { category: ex.category, total: 0, count: 0 };
    cur.total += n(ex.amount);
    cur.count += 1;
    catMap.set(ex.category, cur);
  }

  return c.json({
    expenses,
    by_category: Array.from(catMap.values()).map((x) => ({ ...x, total: round2(x.total) })),
    total_expenses: round2(totalExpenses),
  });
});

finance.post('/expenses', async (c) => {
  const user = c.get('user')!;
  const sb = getSupabase(c.env);
  const contentType = c.req.header('content-type') || '';

  let payload: any = {};
  let receiptFile: File | null = null;
  if (contentType.includes('multipart/form-data')) {
    const fd = await c.req.formData();
    payload = {
      expense_name: String(fd.get('expense_name') || ''),
      category: String(fd.get('category') || ''),
      amount: Number(fd.get('amount') || 0),
      expense_date: String(fd.get('expense_date') || ''),
      description: String(fd.get('description') || ''),
    };
    const file = fd.get('receipt');
    if (file && file instanceof File && file.size > 0) receiptFile = file;
  } else {
    payload = await c.req.json().catch(() => ({}));
  }

  const parsed = z
    .object({
      expense_name: z.string().trim().min(2).max(150),
      category: z.enum(['Transportation', 'Electricity', 'Marketing', 'Office Expenses', 'Other']),
      amount: z.coerce.number().positive(),
      expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      description: z.string().max(500).optional().default(''),
    })
    .safeParse(payload);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid expense' }, 400);

  let receiptFilename = '';
  let receiptOriginalName = '';
  if (receiptFile) {
    if (receiptFile.size > 5 * 1024 * 1024) {
      return c.json({ error: 'Receipt file must be 5MB or smaller.' }, 400);
    }
    const ext = (receiptFile.name.split('.').pop() || '').toLowerCase();
    if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) {
      return c.json({ error: 'Only JPG, PNG, WEBP, or PDF files are allowed.' }, 400);
    }
    receiptOriginalName = receiptFile.name;
    receiptFilename = `receipt-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const bytes = new Uint8Array(await receiptFile.arrayBuffer());
    const { error: upErr } = await sb.storage
      .from('receipts')
      .upload(receiptFilename, bytes, { contentType: receiptFile.type || 'application/octet-stream' });
    if (upErr) {
      receiptFilename = '';
      console.error('Receipt upload failed:', upErr.message);
    }
  }

  const { data: created, error } = await sb
    .from('expenses')
    .insert({
      expense_name: parsed.data.expense_name,
      category: parsed.data.category,
      amount: round2(parsed.data.amount),
      expense_date: parsed.data.expense_date,
      description: parsed.data.description,
      receipt_filename: receiptFilename,
      receipt_original_name: receiptOriginalName,
      created_by: user.id,
    })
    .select('*')
    .single();
  if (error) return c.json({ error: error.message }, 500);

  await logAudit(sb, {
    actor: user,
    action: 'expense.created',
    entityType: 'expense',
    entityId: created.id,
    summary: `Added expense "${created.expense_name}" (${created.category}) — ₹${created.amount}`,
  });

  return c.json({ expense: created }, 201);
});

finance.delete('/expenses/:id', async (c) => {
  const user = c.get('user')!;
  const id = Number(c.req.param('id'));
  const sb = getSupabase(c.env);
  const { data: existing } = await sb.from('expenses').select('*').eq('id', id).maybeSingle();
  if (!existing) return c.json({ error: 'Expense not found' }, 404);

  if (existing.receipt_filename) {
    await sb.storage.from('receipts').remove([existing.receipt_filename]).catch(() => {});
  }
  await sb.from('expenses').delete().eq('id', id);

  await logAudit(sb, {
    actor: user,
    action: 'expense.deleted',
    entityType: 'expense',
    entityId: id,
    summary: `Deleted expense "${existing.expense_name}" (₹${existing.amount})`,
  });

  return c.json({ ok: true });
});

finance.get('/expenses/receipt/:filename', async (c) => {
  const filename = c.req.param('filename').replace(/[^a-zA-Z0-9._-]/g, '');
  const sb = getSupabase(c.env);
  const { data, error } = await sb.storage.from('receipts').download(filename);
  if (error || !data) return c.json({ error: 'Receipt not found' }, 404);
  return new Response(data.stream(), {
    headers: {
      'Content-Type': data.type || 'application/octet-stream',
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

// ── Profit Dashboard ──────────────────────────────────────────

finance.get('/profit', async (c) => {
  const sb = getSupabase(c.env);
  const now = new Date();
  const defaultStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const defaultEnd = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const startDate = c.req.query('start_date') || defaultStart;
  const endDate = c.req.query('end_date') || defaultEnd;

  const metrics = await getProfitMetrics(sb, startDate, endDate);

  const trend = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const ld = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const s = `${y}-${String(m).padStart(2, '0')}-01`;
    const e = `${y}-${String(m).padStart(2, '0')}-${String(ld).padStart(2, '0')}`;
    const pm = await getProfitMetrics(sb, s, e);
    trend.push({
      month: d.toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      sales: pm.total_sales,
      collections: pm.total_collections,
      expenses: round2(pm.total_expenses + pm.total_salary_expense + pm.total_commission),
      product_cost: pm.total_product_cost,
      profit: pm.net_profit,
    });
  }

  const { data: expRows } = await sb
    .from('expenses')
    .select('category, amount')
    .gte('expense_date', startDate)
    .lte('expense_date', endDate);
  const bMap = new Map<string, number>();
  for (const r of expRows || []) {
    bMap.set(r.category, (bMap.get(r.category) || 0) + n(r.amount));
  }

  return c.json({
    metrics,
    trend,
    expense_breakdown: Array.from(bMap.entries()).map(([category, total]) => ({
      category,
      total: round2(total),
    })),
  });
});

export default finance;
