import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { round2, todayIsoDate } from '../calculations.js';
import { emitRealtimeEvent } from '../events.js';
import { logAudit } from '../audit.js';

const router = Router();

// Shared catalog read for both Staff (order form dropdowns) and Admin
router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const includeInactive = req.user!.role === 'admin' && req.query.all === 'true';

  const mattressesRaw = db
    .prepare(
      `SELECT * FROM mattress_products ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY name ASC`
    )
    .all() as any[];

  const isAdmin = req.user!.role === 'admin';
  const mattresses = mattressesRaw.map((m) => {
    let sizes: Array<{ size: string; price: number; cost: number }> = [];
    try {
      sizes = JSON.parse(m.sizes_json || '[]');
    } catch {
      sizes = [];
    }
    return {
      id: m.id,
      name: m.name,
      sku: m.sku,
      description: m.description,
      default_size: m.default_size,
      sizes: isAdmin ? sizes : sizes.map(({ size, price }) => ({ size, price })),
      unit_price: m.unit_price,
      ...(isAdmin
        ? {
            unit_cost: m.unit_cost,
            commission_override_type: m.commission_override_type,
            commission_override_value: m.commission_override_value,
          }
        : {}),
      is_active: Boolean(m.is_active),
    };
  });

  const pillowsRaw = db
    .prepare(
      `SELECT * FROM pillow_products ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY name ASC`
    )
    .all() as any[];

  const pillows = pillowsRaw.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    description: p.description,
    unit_price: p.unit_price,
    ...(isAdmin ? { unit_cost: p.unit_cost } : {}),
    is_active: Boolean(p.is_active),
  }));

  const partnerAccounts = db
    .prepare(
      `SELECT * FROM partner_accounts ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY partner_name ASC`
    )
    .all();

  res.json({
    mattresses,
    pillows,
    partner_accounts: partnerAccounts,
  });
});

// ======================== ADMIN: MATTRESS CRUD ========================

const sizeRowSchema = z.object({
  size: z.string().trim().min(1),
  price: z.coerce.number().min(0),
  cost: z.coerce.number().min(0),
});

const mattressSchema = z.object({
  name: z.string().trim().min(2).max(120),
  sku: z.string().max(40).optional().nullable(),
  description: z.string().max(400).optional().default(''),
  default_size: z.string().max(60).optional().default('Queen (72x60)'),
  sizes: z.array(sizeRowSchema).min(1),
  commission_override_type: z.enum(['fixed_per_unit', 'percentage']).nullable().optional(),
  commission_override_value: z.coerce.number().min(0).nullable().optional(),
  is_active: z.boolean().optional().default(true),
});

router.post('/mattresses', requireAdmin, (req, res) => {
  const parsed = mattressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid mattress product' });
    return;
  }
  const d = parsed.data;
  const def = d.sizes.find((s) => s.size === d.default_size) || d.sizes[0];
  const db = getDb();

  const info = db
    .prepare(
      `INSERT INTO mattress_products
        (name, sku, description, default_size, sizes_json, unit_price, unit_cost,
         commission_override_type, commission_override_value, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      d.name,
      d.sku || null,
      d.description,
      def.size,
      JSON.stringify(d.sizes),
      round2(def.price),
      round2(def.cost),
      d.commission_override_type || null,
      d.commission_override_value ?? null,
      d.is_active ? 1 : 0
    );

  const id = Number(info.lastInsertRowid);
  const costStmt = db.prepare(
    `INSERT INTO product_costs (product_type, product_id, product_name, size, cost_price, effective_from, created_by, notes)
     VALUES ('mattress', ?, ?, ?, ?, ?, ?, 'Product created')`
  );
  for (const s of d.sizes) {
    costStmt.run(id, d.name, s.size, round2(s.cost), todayIsoDate(), req.user!.id);
  }

  logAudit({
    actor: req.user!,
    action: 'catalog.mattress_created',
    entityType: 'mattress',
    entityId: id,
    summary: `Added mattress product ${d.name}`,
  });
  emitRealtimeEvent({ type: 'catalog.updated', entityId: id });
  res.status(201).json({ id });
});

router.put('/mattresses/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const parsed = mattressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid mattress update' });
    return;
  }
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM mattress_products WHERE id = ?`).get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Mattress product not found' });
    return;
  }

  const d = parsed.data;
  const def = d.sizes.find((s) => s.size === d.default_size) || d.sizes[0];
  let oldSizes: Array<{ size: string; cost: number }> = [];
  try {
    oldSizes = JSON.parse(existing.sizes_json || '[]');
  } catch {
    oldSizes = [];
  }

  db.prepare(
    `UPDATE mattress_products
     SET name = ?, sku = ?, description = ?, default_size = ?, sizes_json = ?,
         unit_price = ?, unit_cost = ?, commission_override_type = ?,
         commission_override_value = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    d.name,
    d.sku || null,
    d.description,
    def.size,
    JSON.stringify(d.sizes),
    round2(def.price),
    round2(def.cost),
    d.commission_override_type || null,
    d.commission_override_value ?? null,
    d.is_active ? 1 : 0,
    id
  );

  // Record historical cost changes
  const costStmt = db.prepare(
    `INSERT INTO product_costs (product_type, product_id, product_name, size, cost_price, effective_from, created_by, notes)
     VALUES ('mattress', ?, ?, ?, ?, ?, ?, 'Cost price updated')`
  );
  for (const s of d.sizes) {
    const old = oldSizes.find((o) => o.size === s.size);
    if (!old || Number(old.cost) !== Number(s.cost)) {
      costStmt.run(id, d.name, s.size, round2(s.cost), todayIsoDate(), req.user!.id);
    }
  }

  logAudit({
    actor: req.user!,
    action: 'catalog.mattress_updated',
    entityType: 'mattress',
    entityId: id,
    summary: `Updated mattress product ${d.name} (historical order costs preserved)`,
  });
  emitRealtimeEvent({ type: 'catalog.updated', entityId: id });
  res.json({ ok: true });
});

// ======================== ADMIN: PILLOW CRUD ========================

const pillowSchema = z.object({
  name: z.string().trim().min(2).max(120),
  sku: z.string().max(40).optional().nullable(),
  description: z.string().max(400).optional().default(''),
  unit_price: z.coerce.number().min(0),
  unit_cost: z.coerce.number().min(0),
  is_active: z.boolean().optional().default(true),
});

router.post('/pillows', requireAdmin, (req, res) => {
  const parsed = pillowSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid pillow product' });
    return;
  }
  const d = parsed.data;
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO pillow_products (name, sku, description, unit_price, unit_cost, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(d.name, d.sku || null, d.description, round2(d.unit_price), round2(d.unit_cost), d.is_active ? 1 : 0);
  const id = Number(info.lastInsertRowid);

  db.prepare(
    `INSERT INTO product_costs (product_type, product_id, product_name, size, cost_price, effective_from, created_by, notes)
     VALUES ('pillow', ?, ?, 'Standard', ?, ?, ?, 'Product created')`
  ).run(id, d.name, round2(d.unit_cost), todayIsoDate(), req.user!.id);

  emitRealtimeEvent({ type: 'catalog.updated', entityId: id });
  res.status(201).json({ id });
});

router.put('/pillows/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const parsed = pillowSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid pillow update' });
    return;
  }
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM pillow_products WHERE id = ?`).get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Pillow product not found' });
    return;
  }
  const d = parsed.data;
  db.prepare(
    `UPDATE pillow_products
     SET name = ?, sku = ?, description = ?, unit_price = ?, unit_cost = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(d.name, d.sku || null, d.description, round2(d.unit_price), round2(d.unit_cost), d.is_active ? 1 : 0, id);

  if (Number(existing.unit_cost) !== Number(d.unit_cost)) {
    db.prepare(
      `INSERT INTO product_costs (product_type, product_id, product_name, size, cost_price, effective_from, created_by, notes)
       VALUES ('pillow', ?, ?, 'Standard', ?, ?, ?, 'Cost price updated')`
    ).run(id, d.name, round2(d.unit_cost), todayIsoDate(), req.user!.id);
  }
  emitRealtimeEvent({ type: 'catalog.updated', entityId: id });
  res.json({ ok: true });
});

// Product cost history
router.get('/cost-history', requireAdmin, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT pc.*, u.full_name AS updated_by_name
       FROM product_costs pc
       LEFT JOIN users u ON u.id = pc.created_by
       ORDER BY pc.id DESC LIMIT 100`
    )
    .all();
  res.json({ history: rows });
});

// ======================== ADMIN: PARTNER ACCOUNTS ========================

const partnerSchema = z.object({
  partner_name: z.string().trim().min(2).max(120),
  account_holder: z.string().max(120).optional().default(''),
  account_description: z.string().max(300).optional().default(''),
  instructions: z.string().max(300).optional().default(''),
  is_active: z.boolean().optional().default(true),
});

router.post('/partners', requireAdmin, (req, res) => {
  const parsed = partnerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid partner account' });
    return;
  }
  const d = parsed.data;
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO partner_accounts (partner_name, account_holder, account_description, instructions, is_active)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(d.partner_name, d.account_holder, d.account_description, d.instructions, d.is_active ? 1 : 0);
  emitRealtimeEvent({ type: 'catalog.updated' });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.put('/partners/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const parsed = partnerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid partner account' });
    return;
  }
  const d = parsed.data;
  const db = getDb();
  db.prepare(
    `UPDATE partner_accounts
     SET partner_name = ?, account_holder = ?, account_description = ?, instructions = ?, is_active = ?
     WHERE id = ?`
  ).run(d.partner_name, d.account_holder, d.account_description, d.instructions, d.is_active ? 1 : 0, id);
  emitRealtimeEvent({ type: 'catalog.updated' });
  res.json({ ok: true });
});

export default router;
