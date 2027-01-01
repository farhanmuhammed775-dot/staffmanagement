import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireAdmin, requireAuth } from '../auth';
import { getSupabase, logAudit, n } from '../db';
import { round2, todayIsoDate } from '../calculations';

const catalog = new Hono<AppEnv>();

catalog.get('/', requireAuth, async (c) => {
  const user = c.get('user')!;
  const isAdmin = user.role === 'admin';
  const includeInactive = isAdmin && c.req.query('all') === 'true';
  const sb = getSupabase(c.env);

  let mq = sb.from('mattress_products').select('*').order('name', { ascending: true });
  let pq = sb.from('pillow_products').select('*').order('name', { ascending: true });
  let paq = sb.from('partner_accounts').select('*').order('partner_name', { ascending: true });

  if (!includeInactive) {
    mq = mq.eq('is_active', true);
    pq = pq.eq('is_active', true);
    paq = paq.eq('is_active', true);
  }

  const [mRes, pRes, paRes] = await Promise.all([mq, pq, paq]);

  const mattresses = (mRes.data || []).map((m: any) => {
    const sizes: Array<{ size: string; price: number; cost?: number }> = Array.isArray(m.sizes_json)
      ? m.sizes_json
      : [];
    return {
      id: Number(m.id),
      name: m.name,
      sku: m.sku,
      description: m.description,
      default_size: m.default_size,
      sizes: isAdmin ? sizes : sizes.map(({ size, price }) => ({ size, price })),
      unit_price: n(m.unit_price),
      ...(isAdmin
        ? {
            unit_cost: n(m.unit_cost),
            commission_override_type: m.commission_override_type,
            commission_override_value: m.commission_override_value != null ? n(m.commission_override_value) : null,
          }
        : {}),
      is_active: Boolean(m.is_active),
    };
  });

  const pillows = (pRes.data || []).map((p: any) => ({
    id: Number(p.id),
    name: p.name,
    sku: p.sku,
    description: p.description,
    unit_price: n(p.unit_price),
    ...(isAdmin ? { unit_cost: n(p.unit_cost) } : {}),
    is_active: Boolean(p.is_active),
  }));

  return c.json({
    mattresses,
    pillows,
    partner_accounts: paRes.data || [],
  });
});

const mattressSchema = z.object({
  name: z.string().trim().min(2).max(120),
  sku: z.string().max(40).optional().nullable(),
  description: z.string().max(400).optional().default(''),
  default_size: z.string().max(60).optional().default('Queen (72x60)'),
  sizes: z.array(z.object({ size: z.string().min(1), price: z.coerce.number().min(0), cost: z.coerce.number().min(0) })).min(1),
  commission_override_type: z.enum(['fixed_per_unit', 'percentage']).nullable().optional(),
  commission_override_value: z.coerce.number().min(0).nullable().optional(),
  is_active: z.boolean().optional().default(true),
});

catalog.post('/mattresses', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = mattressSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid mattress' }, 400);

  const d = parsed.data;
  const def = d.sizes.find((s) => s.size === d.default_size) || d.sizes[0];
  const sb = getSupabase(c.env);

  const { data: created, error } = await sb
    .from('mattress_products')
    .insert({
      name: d.name,
      sku: d.sku || null,
      description: d.description,
      default_size: def.size,
      sizes_json: d.sizes,
      unit_price: round2(def.price),
      unit_cost: round2(def.cost),
      commission_override_type: d.commission_override_type || null,
      commission_override_value: d.commission_override_value ?? null,
      is_active: d.is_active,
    })
    .select('id')
    .single();
  if (error) return c.json({ error: error.message }, 500);

  await sb.from('product_costs').insert(
    d.sizes.map((s) => ({
      product_type: 'mattress',
      product_id: created.id,
      product_name: d.name,
      size: s.size,
      cost_price: round2(s.cost),
      effective_from: todayIsoDate(),
      created_by: user.id,
      notes: 'Product created',
    }))
  );

  await logAudit(sb, {
    actor: user,
    action: 'catalog.mattress_created',
    entityType: 'mattress',
    entityId: created.id,
    summary: `Added mattress product ${d.name}`,
  });

  return c.json({ id: created.id }, 201);
});

catalog.put('/mattresses/:id', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const id = Number(c.req.param('id'));
  const body = await c.req.json().catch(() => ({}));
  const parsed = mattressSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid update' }, 400);

  const sb = getSupabase(c.env);
  const { data: existing } = await sb.from('mattress_products').select('*').eq('id', id).maybeSingle();
  if (!existing) return c.json({ error: 'Mattress product not found' }, 404);

  const d = parsed.data;
  const def = d.sizes.find((s) => s.size === d.default_size) || d.sizes[0];
  const oldSizes: Array<{ size: string; cost: number }> = Array.isArray(existing.sizes_json) ? existing.sizes_json : [];

  await sb
    .from('mattress_products')
    .update({
      name: d.name,
      sku: d.sku || null,
      description: d.description,
      default_size: def.size,
      sizes_json: d.sizes,
      unit_price: round2(def.price),
      unit_cost: round2(def.cost),
      commission_override_type: d.commission_override_type || null,
      commission_override_value: d.commission_override_value ?? null,
      is_active: d.is_active,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);

  const costChanges = d.sizes
    .filter((s) => {
      const old = oldSizes.find((o) => o.size === s.size);
      return !old || n(old.cost) !== n(s.cost);
    })
    .map((s) => ({
      product_type: 'mattress',
      product_id: id,
      product_name: d.name,
      size: s.size,
      cost_price: round2(s.cost),
      effective_from: todayIsoDate(),
      created_by: user.id,
      notes: 'Cost price updated',
    }));
  if (costChanges.length) await sb.from('product_costs').insert(costChanges);

  return c.json({ ok: true });
});

const pillowSchema = z.object({
  name: z.string().trim().min(2).max(120),
  sku: z.string().max(40).optional().nullable(),
  description: z.string().max(400).optional().default(''),
  unit_price: z.coerce.number().min(0),
  unit_cost: z.coerce.number().min(0),
  is_active: z.boolean().optional().default(true),
});

catalog.post('/pillows', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const parsed = pillowSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid pillow' }, 400);
  const d = parsed.data;
  const sb = getSupabase(c.env);
  const { data: created, error } = await sb
    .from('pillow_products')
    .insert({ name: d.name, sku: d.sku || null, description: d.description, unit_price: round2(d.unit_price), unit_cost: round2(d.unit_cost), is_active: d.is_active })
    .select('id')
    .single();
  if (error) return c.json({ error: error.message }, 500);
  await sb.from('product_costs').insert({
    product_type: 'pillow',
    product_id: created.id,
    product_name: d.name,
    size: 'Standard',
    cost_price: round2(d.unit_cost),
    effective_from: todayIsoDate(),
    created_by: user.id,
    notes: 'Product created',
  });
  return c.json({ id: created.id }, 201);
});

catalog.put('/pillows/:id', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const id = Number(c.req.param('id'));
  const parsed = pillowSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid pillow update' }, 400);
  const sb = getSupabase(c.env);
  const { data: existing } = await sb.from('pillow_products').select('*').eq('id', id).maybeSingle();
  if (!existing) return c.json({ error: 'Not found' }, 404);
  const d = parsed.data;
  await sb
    .from('pillow_products')
    .update({ name: d.name, sku: d.sku || null, description: d.description, unit_price: round2(d.unit_price), unit_cost: round2(d.unit_cost), is_active: d.is_active, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (n(existing.unit_cost) !== n(d.unit_cost)) {
    await sb.from('product_costs').insert({
      product_type: 'pillow',
      product_id: id,
      product_name: d.name,
      size: 'Standard',
      cost_price: round2(d.unit_cost),
      effective_from: todayIsoDate(),
      created_by: user.id,
      notes: 'Cost price updated',
    });
  }
  return c.json({ ok: true });
});

catalog.get('/cost-history', requireAdmin, async (c) => {
  const sb = getSupabase(c.env);
  const { data } = await sb
    .from('product_costs')
    .select('*, users:created_by(full_name)')
    .order('id', { ascending: false })
    .limit(100);
  return c.json({
    history: (data || []).map((h: any) => ({ ...h, updated_by_name: h.users?.full_name || null })),
  });
});

const partnerSchema = z.object({
  partner_name: z.string().trim().min(2).max(120),
  account_holder: z.string().max(120).optional().default(''),
  account_description: z.string().max(300).optional().default(''),
  instructions: z.string().max(300).optional().default(''),
  is_active: z.boolean().optional().default(true),
});

catalog.post('/partners', requireAdmin, async (c) => {
  const parsed = partnerSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid partner' }, 400);
  const sb = getSupabase(c.env);
  const { data, error } = await sb.from('partner_accounts').insert(parsed.data).select('id').single();
  if (error) return c.json({ error: error.message }, 500);
  return c.json({ id: data.id }, 201);
});

catalog.put('/partners/:id', requireAdmin, async (c) => {
  const id = Number(c.req.param('id'));
  const parsed = partnerSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid partner update' }, 400);
  const sb = getSupabase(c.env);
  await sb.from('partner_accounts').update(parsed.data).eq('id', id);
  return c.json({ ok: true });
});

export default catalog;
