import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireAdmin } from '../auth';
import { hashPassword } from '../crypto';
import { generateStaffCode, getSupabase, logAudit, n } from '../db';
import { computeAttendanceMetrics, round2, todayIsoDate } from '../calculations';

const adminStaff = new Hono<AppEnv>();
adminStaff.use('*', requireAdmin);

adminStaff.get('/staff', async (c) => {
  const sb = getSupabase(c.env);
  const today = todayIsoDate();
  const monthStart = `${today.slice(0, 7)}-01`;

  const [staffRes, ordersRes, attRes, leavesRes] = await Promise.all([
    sb.from('staff_profiles').select('*, users(username, is_active, last_login_at)').order('id', { ascending: true }),
    sb.from('orders').select('staff_id'),
    sb.from('attendance').select('staff_id, date, total_hours, status, check_in_time, check_out_time').gte('date', monthStart),
    sb.from('leave_requests').select('staff_id, status, start_date, end_date'),
  ]);

  const result = (staffRes.data || []).map((sp: any) => {
    const sid = Number(sp.id);
    const sAtt = (attRes.data || []).filter((a) => Number(a.staff_id) === sid);
    const todayRec = sAtt.filter((a) => a.date === today).pop();
    const sLeaves = (leavesRes.data || []).filter((l) => Number(l.staff_id) === sid);
    return {
      ...sp,
      username: sp.users?.username || '',
      user_active: sp.users?.is_active ?? true,
      last_login_at: sp.users?.last_login_at || null,
      total_orders: (ordersRes.data || []).filter((o) => Number(o.staff_id) === sid).length,
      month_hours: round2(sAtt.reduce((s, a) => s + n(a.total_hours), 0)),
      today_status: todayRec?.status || null,
      today_check_in: todayRec?.check_in_time || null,
      today_check_out: todayRec?.check_out_time || null,
      pending_leaves: sLeaves.filter((l) => l.status === 'Pending').length,
      on_leave_today: sLeaves.some((l) => l.status === 'Approved' && l.start_date <= today && l.end_date >= today),
    };
  });

  return c.json({ staff: result });
});

const createStaffSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(25),
  address: z.string().max(300).optional().default(''),
  joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  username: z.string().trim().min(3).max(50),
  password: z.string().min(6),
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

adminStaff.post('/staff', async (c) => {
  const user = c.get('user')!;
  const body: any = await c.req.json().catch(() => ({}));
  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid staff details' }, 400);

  const d = parsed.data;
  const sb = getSupabase(c.env);
  const { data: dup } = await sb.from('users').select('id').ilike('username', d.username).maybeSingle();
  if (dup) return c.json({ error: 'Username is already taken. Choose another.' }, 409);

  const pwHash = await hashPassword(d.password);
  const { data: uRow, error: uErr } = await sb
    .from('users')
    .insert({
      username: d.username,
      password_hash: pwHash,
      role: 'staff',
      full_name: d.full_name,
      is_active: d.employment_status === 'active',
    })
    .select('id')
    .single();
  if (uErr) return c.json({ error: uErr.message }, 500);

  const staffCode = await generateStaffCode(sb);
  const { data: spRow, error: spErr } = await sb
    .from('staff_profiles')
    .insert({
      user_id: uRow.id,
      staff_code: staffCode,
      full_name: d.full_name,
      phone: d.phone,
      address: d.address,
      joining_date: d.joining_date,
      employment_status: d.employment_status,
      monthly_salary: round2(d.monthly_salary),
      working_days: d.working_days,
      daily_hours: d.daily_hours,
      office_start_time: d.office_start_time,
      office_end_time: d.office_end_time,
      grace_minutes: d.grace_minutes,
      overtime_enabled: d.overtime_enabled,
      overtime_rate_multiplier: d.overtime_rate_multiplier,
      weekly_holiday: d.weekly_holiday,
      paid_leave_per_month: d.paid_leave_per_month,
      commission_type: d.commission_type,
      commission_value: round2(d.commission_value),
      commission_trigger: d.commission_trigger,
    })
    .select('*')
    .single();

  if (spErr) {
    await sb.from('users').delete().eq('id', uRow.id);
    return c.json({ error: spErr.message }, 500);
  }

  await logAudit(sb, {
    actor: user,
    action: 'staff.created',
    entityType: 'staff',
    entityId: spRow.id,
    summary: `Added staff ${d.full_name} (${staffCode})`,
  });

  return c.json({ staff: { ...spRow, username: d.username } }, 201);
});

adminStaff.put('/staff/:id', async (c) => {
  const user = c.get('user')!;
  const staffId = Number(c.req.param('id'));
  const body: any = await c.req.json().catch(() => ({}));
  const sb = getSupabase(c.env);

  const { data: existing } = await sb.from('staff_profiles').select('*').eq('id', staffId).maybeSingle();
  if (!existing) return c.json({ error: 'Staff member not found' }, 404);

  const nextStatus = body.employment_status ?? existing.employment_status;
  const { data: updated, error } = await sb
    .from('staff_profiles')
    .update({
      full_name: body.full_name ?? existing.full_name,
      phone: body.phone ?? existing.phone,
      address: body.address ?? existing.address,
      joining_date: body.joining_date ?? existing.joining_date,
      employment_status: nextStatus,
      monthly_salary: body.monthly_salary != null ? round2(n(body.monthly_salary)) : existing.monthly_salary,
      working_days: body.working_days ?? existing.working_days,
      daily_hours: body.daily_hours ?? existing.daily_hours,
      office_start_time: body.office_start_time ?? existing.office_start_time,
      office_end_time: body.office_end_time ?? existing.office_end_time,
      grace_minutes: body.grace_minutes ?? existing.grace_minutes,
      overtime_enabled: body.overtime_enabled ?? existing.overtime_enabled,
      overtime_rate_multiplier: body.overtime_rate_multiplier ?? existing.overtime_rate_multiplier,
      weekly_holiday: body.weekly_holiday ?? existing.weekly_holiday,
      paid_leave_per_month: body.paid_leave_per_month ?? existing.paid_leave_per_month,
      commission_type: body.commission_type ?? existing.commission_type,
      commission_value: body.commission_value != null ? round2(n(body.commission_value)) : existing.commission_value,
      commission_trigger: body.commission_trigger ?? existing.commission_trigger,
      updated_at: new Date().toISOString(),
    })
    .eq('id', staffId)
    .select('*, users(username)')
    .single();

  if (error) return c.json({ error: error.message }, 500);

  const userPatch: any = {
    full_name: body.full_name ?? existing.full_name,
    is_active: nextStatus === 'active',
    updated_at: new Date().toISOString(),
  };
  if (body.new_password && String(body.new_password).length >= 6) {
    userPatch.password_hash = await hashPassword(String(body.new_password));
  }
  await sb.from('users').update(userPatch).eq('id', existing.user_id);

  await logAudit(sb, {
    actor: user,
    action: 'staff.updated',
    entityType: 'staff',
    entityId: staffId,
    summary: `Updated staff ${updated.full_name} (${updated.staff_code}) — status: ${updated.employment_status}`,
  });

  return c.json({ staff: { ...updated, username: (updated.users as any)?.username || '' } });
});

// Attendance Management
adminStaff.get('/attendance', async (c) => {
  const sb = getSupabase(c.env);
  let q = sb
    .from('attendance')
    .select('*, staff_profiles(full_name, staff_code), users:corrected_by(full_name)');
  if (c.req.query('staff_id')) q = q.eq('staff_id', Number(c.req.query('staff_id')));
  if (c.req.query('start_date')) q = q.gte('date', c.req.query('start_date')!);
  if (c.req.query('end_date')) q = q.lte('date', c.req.query('end_date')!);
  const st = c.req.query('status');
  if (st && st !== 'All') q = q.eq('status', st);

  const { data } = await q.order('date', { ascending: false }).order('id', { ascending: false }).limit(400);
  return c.json({
    records: (data || []).map((r: any) => ({
      ...r,
      staff_name: r.staff_profiles?.full_name || '',
      staff_code: r.staff_profiles?.staff_code || '',
      corrected_by_name: r.users?.full_name || null,
    })),
  });
});

adminStaff.put('/attendance/:id', async (c) => {
  const user = c.get('user')!;
  const id = Number(c.req.param('id'));
  const body: any = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      check_in_time: z.string().nullable().optional(),
      check_out_time: z.string().nullable().optional(),
      status: z.enum(['checked_in', 'present', 'half_day', 'absent', 'leave', 'holiday']).optional(),
      notes: z.string().max(400).optional(),
      correction_reason: z.string().trim().min(3, 'Correction reason required').max(400),
    })
    .safeParse(body);

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid correction' }, 400);

  const sb = getSupabase(c.env);
  const { data: existing } = await sb.from('attendance').select('*').eq('id', id).maybeSingle();
  if (!existing) return c.json({ error: 'Attendance record not found' }, 404);

  const { data: sp } = await sb.from('staff_profiles').select('*').eq('id', existing.staff_id).single();
  const nextIn = parsed.data.check_in_time !== undefined ? parsed.data.check_in_time : existing.check_in_time;
  const nextOut = parsed.data.check_out_time !== undefined ? parsed.data.check_out_time : existing.check_out_time;

  const metrics = computeAttendanceMetrics(
    nextIn,
    nextOut,
    sp?.office_start_time || '09:30',
    n(existing.expected_hours || sp?.daily_hours, 6),
    n(sp?.grace_minutes, 15)
  );
  const nextStatus = parsed.data.status || metrics.status;
  const zeroHours = nextStatus === 'absent' || nextStatus === 'leave' || nextStatus === 'holiday';

  const { data: updated, error } = await sb
    .from('attendance')
    .update({
      check_in_time: nextIn,
      check_out_time: nextOut,
      total_hours: zeroHours ? 0 : metrics.totalHours,
      missing_hours: zeroHours ? 0 : metrics.missingHours,
      overtime_hours: metrics.overtimeHours,
      is_late: metrics.isLate,
      late_minutes: metrics.lateMinutes,
      status: nextStatus,
      notes: parsed.data.notes ?? existing.notes,
      corrected_by: user.id,
      correction_reason: parsed.data.correction_reason,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*, staff_profiles(full_name, staff_code)')
    .single();

  if (error) return c.json({ error: error.message }, 500);

  await logAudit(sb, {
    actor: user,
    action: 'attendance.corrected',
    entityType: 'attendance',
    entityId: id,
    summary: `Corrected attendance for ${(updated.staff_profiles as any)?.full_name} on ${updated.date}: ${parsed.data.correction_reason}`,
  });

  return c.json({ attendance: { ...updated, staff_name: (updated.staff_profiles as any)?.full_name } });
});

// Leave Management
adminStaff.get('/leaves', async (c) => {
  const sb = getSupabase(c.env);
  let q = sb.from('leave_requests').select('*, staff_profiles(full_name, staff_code), users:reviewed_by(full_name)');
  const st = c.req.query('status');
  if (st && st !== 'All') q = q.eq('status', st);
  if (c.req.query('staff_id')) q = q.eq('staff_id', Number(c.req.query('staff_id')));

  const { data } = await q.order('id', { ascending: false });
  const list = (data || [])
    .map((lv: any) => ({
      ...lv,
      staff_name: lv.staff_profiles?.full_name || '',
      staff_code: lv.staff_profiles?.staff_code || '',
      reviewer_name: lv.users?.full_name || null,
    }))
    .sort((a: any, b: any) => (a.status === 'Pending' ? -1 : 1) - (b.status === 'Pending' ? -1 : 1));
  return c.json({ leaves: list });
});

adminStaff.patch('/leaves/:id', async (c) => {
  const user = c.get('user')!;
  const leaveId = Number(c.req.param('id'));
  const body: any = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      status: z.enum(['Approved', 'Rejected']),
      is_paid: z.boolean().optional().default(false),
      admin_response: z.string().max(600).optional().default(''),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid leave decision' }, 400);

  const sb = getSupabase(c.env);
  const { data: existing } = await sb
    .from('leave_requests')
    .select('*, staff_profiles(full_name)')
    .eq('id', leaveId)
    .maybeSingle();
  if (!existing) return c.json({ error: 'Leave request not found' }, 404);

  const { data: updated, error } = await sb
    .from('leave_requests')
    .update({
      status: parsed.data.status,
      is_paid: parsed.data.status === 'Approved' && parsed.data.is_paid,
      admin_response: parsed.data.admin_response,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', leaveId)
    .select('*, staff_profiles(full_name, staff_code)')
    .single();

  if (error) return c.json({ error: error.message }, 500);

  await logAudit(sb, {
    actor: user,
    action: `leave.${parsed.data.status.toLowerCase()}`,
    entityType: 'leave_request',
    entityId: leaveId,
    summary: `${parsed.data.status} leave request for ${(existing.staff_profiles as any)?.full_name} (${existing.start_date} to ${existing.end_date})`,
  });

  return c.json({ leave: updated });
});

export default adminStaff;
