import { Router } from 'express';
import { z } from 'zod';
import { generateOrderCode, getDb, withTransaction } from '../db.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { round2, syncCommissionForOrder, todayIsoDate } from '../calculations.js';
import { emitRealtimeEvent } from '../events.js';
import { logAudit } from '../audit.js';

const router = Router();

const orderItemSchema = z.object({
  item_type: z.enum(['mattress', 'pillow']),
  product_id: z.number().int().positive().nullable().optional(),
  product_name: z.string().trim().min(1, 'Product name is required').max(150),
  description: z.string().max(500).optional(),
  size: z.string().max(80).optional(),
  quantity: z.number().int().min(1, 'Quantity must be at least 1').max(500),
  unit_price: z.number().min(0).optional(),
});

const createOrderSchema = z.object({
  customer_name: z.string().trim().min(2, 'Customer name is required').max(150),
  customer_phone: z.string().trim().min(7, 'Valid phone number is required').max(25),
  customer_address: z.string().trim().min(3, 'Customer address is required').max(400),
  order_source: z.enum(['Advertisement', 'Instagram', 'Call', 'Other']),
  order_source_other: z.string().max(250).optional(),
  mattress_items: z.array(orderItemSchema).min(1, 'At least one mattress item is required'),
  pillow_items: z.array(orderItemSchema).optional().default([]),
  payment_type: z.enum(['Advance Payment', 'Full Payment']),
  total_bill: z.number().min(0, 'Total bill must be non-negative'),
  amount_paid: z.number().min(0, 'Amount paid must be non-negative'),
  partner_account_id: z.number().int().positive().nullable().optional(),
  partner_account_text: z.string().trim().max(500).optional().default(''),
  sender_description: z.string().max(400).optional().default(''),
  expected_delivery_date: z.string().max(30).optional().default(''),
  additional_notes: z.string().max(1000).optional().default(''),
  staff_id: z.number().int().positive().optional(), // Only admin may override
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

function lookupHistoricalUnitCost(item: {
  item_type: 'mattress' | 'pillow';
  product_id?: number | null;
  product_name: string;
  size?: string;
}): { unitCost: number; unitPrice: number } {
  const db = getDb();
  if (item.item_type === 'mattress') {
    let prod: any = null;
    if (item.product_id) {
      prod = db.prepare(`SELECT * FROM mattress_products WHERE id = ?`).get(item.product_id);
    }
    if (!prod) {
      prod = db
        .prepare(`SELECT * FROM mattress_products WHERE lower(name) = lower(?) LIMIT 1`)
        .get(item.product_name);
    }
    if (prod) {
      let sizes: Array<{ size: string; price: number; cost: number }> = [];
      try {
        sizes = JSON.parse(prod.sizes_json || '[]');
      } catch {
        sizes = [];
      }
      const match = sizes.find((s) => s.size.toLowerCase() === (item.size || '').toLowerCase());
      if (match) {
        return { unitCost: Number(match.cost || 0), unitPrice: Number(match.price || 0) };
      }
      return { unitCost: Number(prod.unit_cost || 0), unitPrice: Number(prod.unit_price || 0) };
    }
  } else {
    let prod: any = null;
    if (item.product_id) {
      prod = db.prepare(`SELECT * FROM pillow_products WHERE id = ?`).get(item.product_id);
    }
    if (!prod) {
      prod = db
        .prepare(`SELECT * FROM pillow_products WHERE lower(name) = lower(?) LIMIT 1`)
        .get(item.product_name);
    }
    if (prod) {
      return { unitCost: Number(prod.unit_cost || 0), unitPrice: Number(prod.unit_price || 0) };
    }
  }
  return { unitCost: 0, unitPrice: 0 };
}

function hydrateOrders(orderRows: any[]): any[] {
  if (!orderRows.length) return [];
  const db = getDb();
  const ids = orderRows.map((o) => o.id);
  const placeholders = ids.map(() => '?').join(',');

  const items = db
    .prepare(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`)
    .all(...ids) as any[];

  const payments = db
    .prepare(
      `SELECT p.*, u.full_name AS recorded_by_name
       FROM payments p
       LEFT JOIN users u ON u.id = p.recorded_by
       WHERE p.order_id IN (${placeholders})
       ORDER BY p.payment_date DESC, p.id DESC`
    )
    .all(...ids) as any[];

  const itemMap = new Map<number, any[]>();
  for (const it of items) {
    const arr = itemMap.get(it.order_id) || [];
    arr.push(it);
    itemMap.set(it.order_id, arr);
  }

  const payMap = new Map<number, any[]>();
  for (const p of payments) {
    const arr = payMap.get(p.order_id) || [];
    arr.push(p);
    payMap.set(p.order_id, arr);
  }

  return orderRows.map((o) => {
    const oItems = itemMap.get(o.id) || [];
    const mattresses = oItems.filter((i) => i.item_type === 'mattress');
    const pillows = oItems.filter((i) => i.item_type === 'pillow');
    return {
      ...o,
      items: oItems,
      mattress_items: mattresses,
      pillow_items: pillows,
      payments: payMap.get(o.id) || [],
      mattress_qty: mattresses.reduce((s, i) => s + Number(i.quantity || 0), 0),
      pillow_qty: pillows.reduce((s, i) => s + Number(i.quantity || 0), 0),
    };
  });
}

// List orders (Staff sees only their own; Admin sees all with rich filters & pagination)
router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const isAdmin = req.user!.role === 'admin';

  const search = ((req.query.search as string) || '').trim();
  const status = ((req.query.status as string) || '').trim();
  const staffId = req.query.staff_id ? Number(req.query.staff_id) : null;
  const startDate = ((req.query.start_date as string) || '').trim();
  const endDate = ((req.query.end_date as string) || '').trim();
  const mattress = ((req.query.mattress as string) || '').trim();
  const sortBy = ((req.query.sort_by as string) || 'id').trim();
  const sortDir = ((req.query.sort_dir as string) || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.page_size) || 20));

  const where: string[] = ['1=1'];
  const params: any[] = [];

  if (!isAdmin) {
    where.push('o.staff_id = ?');
    params.push(req.user!.staff_id!);
  } else if (staffId) {
    where.push('o.staff_id = ?');
    params.push(staffId);
  }

  if (status && status !== 'All') {
    where.push('o.status = ?');
    params.push(status);
  }
  if (startDate) {
    where.push('o.order_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    where.push('o.order_date <= ?');
    params.push(endDate);
  }
  if (search) {
    where.push(
      `(o.order_code LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ? OR sp.full_name LIKE ? OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.product_name LIKE ?))`
    );
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }
  if (mattress) {
    where.push(
      `EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.item_type = 'mattress' AND oi.product_name LIKE ?)`
    );
    params.push(`%${mattress}%`);
  }

  const allowedSorts: Record<string, string> = {
    id: 'o.id',
    order_date: 'o.order_date',
    customer_name: 'o.customer_name',
    total_bill: 'o.total_bill',
    amount_paid: 'o.amount_paid',
    remaining_balance: 'o.remaining_balance',
    status: 'o.status',
    expected_delivery_date: 'o.expected_delivery_date',
  };
  const orderCol = allowedSorts[sortBy] || 'o.id';

  const whereSql = where.join(' AND ');
  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS total
       FROM orders o
       JOIN staff_profiles sp ON sp.id = o.staff_id
       WHERE ${whereSql}`
    )
    .get(...params) as { total: number };

  const offset = (page - 1) * pageSize;
  const rows = db
    .prepare(
      `SELECT o.*, sp.full_name AS staff_name, sp.staff_code,
              pa.partner_name AS linked_partner_name,
              cr.amount AS commission_amount, cr.status AS commission_status
       FROM orders o
       JOIN staff_profiles sp ON sp.id = o.staff_id
       LEFT JOIN partner_accounts pa ON pa.id = o.partner_account_id
       LEFT JOIN commission_records cr ON cr.order_id = o.id
       WHERE ${whereSql}
       ORDER BY ${orderCol} ${sortDir}, o.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as any[];

  res.json({
    orders: hydrateOrders(rows),
    pagination: {
      page,
      page_size: pageSize,
      total: Number(countRow?.total || 0),
      total_pages: Math.max(1, Math.ceil(Number(countRow?.total || 0) / pageSize)),
    },
  });
});

// Order Analysis (Admin only)
router.get('/analysis', requireAdmin, (req, res) => {
  const db = getDb();
  const startDate = ((req.query.start_date as string) || '').trim();
  const endDate = ((req.query.end_date as string) || '').trim();

  const where: string[] = [`o.status != 'Cancelled'`];
  const params: any[] = [];
  if (startDate) {
    where.push('o.order_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    where.push('o.order_date <= ?');
    params.push(endDate);
  }
  const whereSql = where.join(' AND ');

  const byMattress = db
    .prepare(
      `SELECT oi.product_name AS name,
              SUM(oi.quantity) AS total_qty,
              COUNT(DISTINCT oi.order_id) AS order_count,
              ROUND(SUM(oi.line_total), 2) AS total_sales,
              ROUND(SUM(oi.line_cost), 2) AS total_cost,
              ROUND(SUM(oi.line_total - oi.line_cost), 2) AS gross_profit
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE ${whereSql} AND oi.item_type = 'mattress'
       GROUP BY oi.product_name
       ORDER BY total_sales DESC`
    )
    .all(...params);

  const bySize = db
    .prepare(
      `SELECT COALESCE(NULLIF(oi.size, ''), 'Standard') AS size,
              SUM(oi.quantity) AS total_qty,
              COUNT(DISTINCT oi.order_id) AS order_count,
              ROUND(SUM(oi.line_total), 2) AS total_sales
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE ${whereSql} AND oi.item_type = 'mattress'
       GROUP BY COALESCE(NULLIF(oi.size, ''), 'Standard')
       ORDER BY total_qty DESC`
    )
    .all(...params);

  const byPillow = db
    .prepare(
      `SELECT oi.product_name AS name,
              SUM(oi.quantity) AS total_qty,
              COUNT(DISTINCT oi.order_id) AS order_count,
              ROUND(SUM(oi.line_total), 2) AS total_sales,
              ROUND(SUM(oi.line_cost), 2) AS total_cost
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE ${whereSql} AND oi.item_type = 'pillow'
       GROUP BY oi.product_name
       ORDER BY total_qty DESC`
    )
    .all(...params);

  const bySource = db
    .prepare(
      `SELECT o.order_source AS source,
              COUNT(*) AS order_count,
              ROUND(SUM(o.total_bill), 2) AS total_sales
       FROM orders o
       WHERE ${whereSql}
       GROUP BY o.order_source
       ORDER BY total_sales DESC`
    )
    .all(...params);

  res.json({
    by_mattress: byMattress,
    by_size: bySize,
    by_pillow: byPillow,
    by_source: bySource,
  });
});

// Single order detail + audit history
router.get('/:id', requireAuth, (req, res) => {
  const db = getDb();
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId)) {
    res.status(400).json({ error: 'Invalid order ID' });
    return;
  }

  const row = db
    .prepare(
      `SELECT o.*, sp.full_name AS staff_name, sp.staff_code,
              pa.partner_name AS linked_partner_name,
              cr.amount AS commission_amount, cr.status AS commission_status
       FROM orders o
       JOIN staff_profiles sp ON sp.id = o.staff_id
       LEFT JOIN partner_accounts pa ON pa.id = o.partner_account_id
       LEFT JOIN commission_records cr ON cr.order_id = o.id
       WHERE o.id = ?`
    )
    .get(orderId) as any;

  if (!row) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  if (req.user!.role === 'staff' && row.staff_id !== req.user!.staff_id) {
    res.status(403).json({ error: 'You do not have permission to view this order.' });
    return;
  }

  const [order] = hydrateOrders([row]);
  const history = db
    .prepare(
      `SELECT * FROM audit_logs
       WHERE entity_type = 'order' AND entity_id = ?
       ORDER BY id DESC LIMIT 50`
    )
    .all(String(orderId));

  res.json({ order, history });
});

// Create Order (Staff auto-assigned to logged-in staff; Admin can assign staff_id)
router.post('/', requireAuth, (req, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid order data' });
    return;
  }

  const data = parsed.data;
  if (data.order_source === 'Other' && !data.order_source_other?.trim()) {
    res.status(400).json({ error: 'Please specify the order source description when "Other" is selected.' });
    return;
  }

  if (data.amount_paid > data.total_bill) {
    res.status(400).json({ error: 'Amount paid cannot exceed the total bill.' });
    return;
  }

  const staffId = req.user!.role === 'admin' && data.staff_id ? data.staff_id : req.user!.staff_id;
  if (!staffId) {
    res.status(400).json({ error: 'A valid staff member must be associated with this order.' });
    return;
  }

  const db = getDb();
  const orderDate = data.order_date || todayIsoDate();
  const remainingBalance = round2(data.total_bill - data.amount_paid);

  const created = withTransaction(() => {
    const orderCode = generateOrderCode();
    const allItems = [
      ...data.mattress_items.map((it) => ({ ...it, item_type: 'mattress' as const, product_name: it.product_name || '', quantity: it.quantity || 1 })),
      ...(data.pillow_items || []).map((it) => ({ ...it, item_type: 'pillow' as const, product_name: it.product_name || '', quantity: it.quantity || 1 })),
    ];

    // Snapshot historical product costs for accurate profit calculations
    let totalProductCost = 0;
    const preparedItems = allItems.map((it) => {
      const lookup = lookupHistoricalUnitCost(it);
      const unitPrice = round2(it.unit_price != null && it.unit_price > 0 ? it.unit_price : lookup.unitPrice);
      const unitCost = round2(lookup.unitCost);
      const lineTotal = round2(unitPrice * it.quantity);
      const lineCost = round2(unitCost * it.quantity);
      totalProductCost += lineCost;
      return {
        ...it,
        unitPrice,
        unitCost,
        lineTotal,
        lineCost,
      };
    });
    totalProductCost = round2(totalProductCost);

    const oInfo = db
      .prepare(
        `INSERT INTO orders
          (order_code, staff_id, order_date, customer_name, customer_phone, customer_address,
           order_source, order_source_other, payment_type, total_bill, amount_paid, remaining_balance,
           partner_account_id, partner_account_text, sender_description, expected_delivery_date,
           additional_notes, status, total_product_cost, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`
      )
      .run(
        orderCode,
        staffId,
        orderDate,
        data.customer_name,
        data.customer_phone,
        data.customer_address,
        data.order_source,
        data.order_source === 'Other' ? (data.order_source_other || '').trim() : '',
        data.payment_type,
        round2(data.total_bill),
        round2(data.amount_paid),
        remainingBalance,
        data.partner_account_id || null,
        data.partner_account_text || '',
        data.sender_description || '',
        data.expected_delivery_date || '',
        data.additional_notes || '',
        totalProductCost,
        req.user!.id
      );

    const orderId = Number(oInfo.lastInsertRowid);

    const insertItem = db.prepare(
      `INSERT INTO order_items
        (order_id, item_type, product_id, product_name, description, size, quantity, unit_price, unit_cost_snapshot, line_total, line_cost)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const it of preparedItems) {
      insertItem.run(
        orderId,
        it.item_type,
        it.product_id || null,
        it.product_name,
        it.description || '',
        it.size || '',
        it.quantity,
        it.unitPrice,
        it.unitCost,
        it.lineTotal,
        it.lineCost
      );
    }

    if (data.amount_paid > 0) {
      db.prepare(
        `INSERT INTO payments (order_id, amount, payment_date, payment_method, partner_account_text, notes, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        round2(data.amount_paid),
        orderDate,
        data.payment_type === 'Full Payment' ? 'Full Payment' : 'Advance Payment',
        data.partner_account_text || '',
        `Initial ${data.payment_type.toLowerCase()} recorded at order submission`,
        req.user!.id
      );
    }

    syncCommissionForOrder(orderId);

    const row = db
      .prepare(
        `SELECT o.*, sp.full_name AS staff_name, sp.staff_code
         FROM orders o JOIN staff_profiles sp ON sp.id = o.staff_id
         WHERE o.id = ?`
      )
      .get(orderId) as any;

    return hydrateOrders([row])[0];
  });

  logAudit({
    actor: req.user!,
    action: 'order.created',
    entityType: 'order',
    entityId: created.id,
    summary: `Created order ${created.order_code} for ${created.customer_name} (₹${created.total_bill})`,
    after: { order_code: created.order_code, total_bill: created.total_bill, amount_paid: created.amount_paid, status: created.status },
  });

  emitRealtimeEvent({
    type: 'order.created',
    entityId: created.id,
    staffId,
    message: `New order ${created.order_code} submitted by ${created.staff_name}`,
  });

  res.status(201).json({ order: created });
});

// Admin Update Order (full edit + status + audit trail)
const updateOrderSchema = z.object({
  customer_name: z.string().trim().min(2).max(150).optional(),
  customer_phone: z.string().trim().min(7).max(25).optional(),
  customer_address: z.string().trim().min(3).max(400).optional(),
  order_source: z.enum(['Advertisement', 'Instagram', 'Call', 'Other']).optional(),
  order_source_other: z.string().max(250).optional(),
  payment_type: z.enum(['Advance Payment', 'Full Payment']).optional(),
  total_bill: z.number().min(0).optional(),
  amount_paid: z.number().min(0).optional(),
  partner_account_id: z.number().int().positive().nullable().optional(),
  partner_account_text: z.string().max(500).optional(),
  sender_description: z.string().max(400).optional(),
  expected_delivery_date: z.string().max(30).optional(),
  additional_notes: z.string().max(1000).optional(),
  status: z.enum(['Pending', 'Confirmed', 'Delivered', 'Cancelled']).optional(),
  mattress_items: z.array(orderItemSchema).optional(),
  pillow_items: z.array(orderItemSchema).optional(),
});

router.put('/:id', requireAdmin, (req, res) => {
  const orderId = Number(req.params.id);
  const parsed = updateOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update data' });
    return;
  }

  const db = getDb();
  const existing = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  const data = parsed.data;
  const nextTotalBill = data.total_bill != null ? round2(data.total_bill) : existing.total_bill;
  const nextAmountPaid = data.amount_paid != null ? round2(data.amount_paid) : existing.amount_paid;
  if (nextAmountPaid > nextTotalBill) {
    res.status(400).json({ error: 'Amount paid cannot exceed total bill.' });
    return;
  }
  const nextBalance = round2(nextTotalBill - nextAmountPaid);

  const updated = withTransaction(() => {
    let totalCost = existing.total_product_cost;

    if (data.mattress_items || data.pillow_items) {
      const oldItems = db.prepare(`SELECT * FROM order_items WHERE order_id = ?`).all(orderId) as any[];
      const oldMattresses = oldItems.filter((i) => i.item_type === 'mattress');
      const oldPillows = oldItems.filter((i) => i.item_type === 'pillow');

      const nextItems = [
        ...(data.mattress_items
          ? data.mattress_items.map((it) => ({ ...it, item_type: 'mattress' as const, product_name: it.product_name || '', quantity: it.quantity || 1 }))
          : oldMattresses.map((i) => ({
          item_type: 'mattress' as const,
          product_id: i.product_id,
          product_name: i.product_name,
          description: i.description,
          size: i.size,
          quantity: i.quantity,
          unit_price: i.unit_price,
        }))),
        ...(data.pillow_items
          ? data.pillow_items.map((it) => ({ ...it, item_type: 'pillow' as const, product_name: it.product_name || '', quantity: it.quantity || 1 }))
          : oldPillows.map((i) => ({
          item_type: 'pillow' as const,
          product_id: i.product_id,
          product_name: i.product_name,
          description: i.description,
          size: i.size,
          quantity: i.quantity,
          unit_price: i.unit_price,
        }))),
      ];

      db.prepare(`DELETE FROM order_items WHERE order_id = ?`).run(orderId);
      const insertItem = db.prepare(
        `INSERT INTO order_items
          (order_id, item_type, product_id, product_name, description, size, quantity, unit_price, unit_cost_snapshot, line_total, line_cost)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      totalCost = 0;
      for (const it of nextItems) {
        // Preserve previous historical cost if product+size matches old order item
        const prev = oldItems.find(
          (o) =>
            o.item_type === it.item_type &&
            o.product_name.toLowerCase() === it.product_name.toLowerCase() &&
            (o.size || '').toLowerCase() === (it.size || '').toLowerCase()
        );
        const lookup = lookupHistoricalUnitCost(it);
        const unitCost = prev ? Number(prev.unit_cost_snapshot) : round2(lookup.unitCost);
        const unitPrice = round2(it.unit_price != null ? it.unit_price : lookup.unitPrice);
        const lineTotal = round2(unitPrice * it.quantity);
        const lineCost = round2(unitCost * it.quantity);
        totalCost += lineCost;
        insertItem.run(
          orderId,
          it.item_type,
          it.product_id || null,
          it.product_name,
          it.description || '',
          it.size || '',
          it.quantity,
          unitPrice,
          unitCost,
          lineTotal,
          lineCost
        );
      }
      totalCost = round2(totalCost);
    }

    db.prepare(
      `UPDATE orders
       SET customer_name = ?,
           customer_phone = ?,
           customer_address = ?,
           order_source = ?,
           order_source_other = ?,
           payment_type = ?,
           total_bill = ?,
           amount_paid = ?,
           remaining_balance = ?,
           partner_account_id = ?,
           partner_account_text = ?,
           sender_description = ?,
           expected_delivery_date = ?,
           additional_notes = ?,
           status = ?,
           total_product_cost = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      data.customer_name ?? existing.customer_name,
      data.customer_phone ?? existing.customer_phone,
      data.customer_address ?? existing.customer_address,
      data.order_source ?? existing.order_source,
      data.order_source_other ?? existing.order_source_other,
      data.payment_type ?? existing.payment_type,
      nextTotalBill,
      nextAmountPaid,
      nextBalance,
      data.partner_account_id !== undefined ? data.partner_account_id : existing.partner_account_id,
      data.partner_account_text ?? existing.partner_account_text,
      data.sender_description ?? existing.sender_description,
      data.expected_delivery_date ?? existing.expected_delivery_date,
      data.additional_notes ?? existing.additional_notes,
      data.status ?? existing.status,
      totalCost,
      orderId
    );

    syncCommissionForOrder(orderId);

    const row = db
      .prepare(
        `SELECT o.*, sp.full_name AS staff_name, sp.staff_code,
                cr.amount AS commission_amount, cr.status AS commission_status
         FROM orders o
         JOIN staff_profiles sp ON sp.id = o.staff_id
         LEFT JOIN commission_records cr ON cr.order_id = o.id
         WHERE o.id = ?`
      )
      .get(orderId) as any;
    return hydrateOrders([row])[0];
  });

  const changes: string[] = [];
  if (data.status && data.status !== existing.status) {
    changes.push(`status: ${existing.status} → ${data.status}`);
  }
  if (nextTotalBill !== existing.total_bill) {
    changes.push(`bill: ₹${existing.total_bill} → ₹${nextTotalBill}`);
  }
  if (nextAmountPaid !== existing.amount_paid) {
    changes.push(`paid: ₹${existing.amount_paid} → ₹${nextAmountPaid}`);
  }

  logAudit({
    actor: req.user!,
    action: data.status && data.status !== existing.status ? 'order.status_updated' : 'order.updated',
    entityType: 'order',
    entityId: orderId,
    summary: `Updated ${existing.order_code}${changes.length ? ` (${changes.join(', ')})` : ''}`,
    before: {
      status: existing.status,
      total_bill: existing.total_bill,
      amount_paid: existing.amount_paid,
      partner_account_text: existing.partner_account_text,
    },
    after: {
      status: updated.status,
      total_bill: updated.total_bill,
      amount_paid: updated.amount_paid,
      partner_account_text: updated.partner_account_text,
    },
  });

  emitRealtimeEvent({
    type: 'order.updated',
    entityId: orderId,
    staffId: existing.staff_id,
    message: `Order ${existing.order_code} updated (${updated.status})`,
  });

  res.json({ order: updated });
});

// Quick status update (Admin only)
router.patch('/:id/status', requireAdmin, (req, res) => {
  const orderId = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['Pending', 'Confirmed', 'Delivered', 'Cancelled']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }

  const db = getDb();
  const existing = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  withTransaction(() => {
    db.prepare(`UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      parsed.data.status,
      orderId
    );
    syncCommissionForOrder(orderId);
  });

  logAudit({
    actor: req.user!,
    action: 'order.status_updated',
    entityType: 'order',
    entityId: orderId,
    summary: `Order ${existing.order_code} status changed from ${existing.status} to ${parsed.data.status}`,
    before: { status: existing.status },
    after: { status: parsed.data.status },
  });

  emitRealtimeEvent({
    type: 'order.updated',
    entityId: orderId,
    staffId: existing.staff_id,
    message: `Order ${existing.order_code} marked ${parsed.data.status}`,
  });

  res.json({ ok: true, status: parsed.data.status });
});

// Record additional payment collection against an order (Admin only)
router.post('/:id/payments', requireAdmin, (req, res) => {
  const orderId = Number(req.params.id);
  const schema = z.object({
    amount: z.number().positive('Payment amount must be greater than zero'),
    payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    payment_method: z.string().max(60).optional().default('UPI / Bank'),
    partner_account_text: z.string().max(300).optional().default(''),
    notes: z.string().max(300).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment data' });
    return;
  }

  const db = getDb();
  const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  if (parsed.data.amount > order.remaining_balance + 0.01) {
    res.status(400).json({
      error: `Payment exceeds remaining balance (₹${order.remaining_balance}).`,
    });
    return;
  }

  const payDate = parsed.data.payment_date || todayIsoDate();
  const updated = withTransaction(() => {
    db.prepare(
      `INSERT INTO payments (order_id, amount, payment_date, payment_method, partner_account_text, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      round2(parsed.data.amount),
      payDate,
      parsed.data.payment_method,
      parsed.data.partner_account_text || order.partner_account_text || '',
      parsed.data.notes,
      req.user!.id
    );

    const newPaid = round2(order.amount_paid + parsed.data.amount);
    const newBal = round2(Math.max(0, order.total_bill - newPaid));
    const newType = newBal <= 0 ? 'Full Payment' : order.payment_type;
    db.prepare(
      `UPDATE orders
       SET amount_paid = ?, remaining_balance = ?, payment_type = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(newPaid, newBal, newType, orderId);

    const row = db
      .prepare(
        `SELECT o.*, sp.full_name AS staff_name, sp.staff_code
         FROM orders o JOIN staff_profiles sp ON sp.id = o.staff_id WHERE o.id = ?`
      )
      .get(orderId) as any;
    return hydrateOrders([row])[0];
  });

  logAudit({
    actor: req.user!,
    action: 'payment.recorded',
    entityType: 'order',
    entityId: orderId,
    summary: `Recorded payment of ₹${parsed.data.amount} on ${order.order_code}. Remaining: ₹${updated.remaining_balance}`,
  });

  emitRealtimeEvent({
    type: 'payment.created',
    entityId: orderId,
    staffId: order.staff_id,
    message: `Payment of ₹${parsed.data.amount} recorded for ${order.order_code}`,
  });

  res.status(201).json({ order: updated });
});

// Delete order (Admin only)
router.delete('/:id', requireAdmin, (req, res) => {
  const orderId = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  db.prepare(`DELETE FROM orders WHERE id = ?`).run(orderId);

  logAudit({
    actor: req.user!,
    action: 'order.deleted',
    entityType: 'order',
    entityId: orderId,
    summary: `Deleted order ${existing.order_code} (${existing.customer_name}, ₹${existing.total_bill})`,
    before: existing,
  });

  emitRealtimeEvent({
    type: 'order.deleted',
    entityId: orderId,
    staffId: existing.staff_id,
    message: `Order ${existing.order_code} deleted`,
  });

  res.json({ ok: true });
});

export default router;
