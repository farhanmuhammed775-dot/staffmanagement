import { Hono } from 'hono';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv } from '../env';
import { requireAdmin, requireAuth } from '../auth';
import { generateOrderCode, getSupabase, logAudit, n } from '../db';
import { round2, syncCommissionForOrder, todayIsoDate } from '../calculations';

const orders = new Hono<AppEnv>();

const orderItemSchema = z.object({
  item_type: z.enum(['mattress', 'pillow']).optional(),
  product_id: z.number().int().positive().nullable().optional(),
  product_name: z.string().trim().min(1).max(150),
  description: z.string().max(500).optional(),
  size: z.string().max(80).optional(),
  quantity: z.number().int().min(1).max(500),
  unit_price: z.number().min(0).optional(),
});

const createOrderSchema = z.object({
  customer_name: z.string().trim().min(2).max(150),
  customer_phone: z.string().trim().min(7).max(25),
  customer_address: z.string().trim().min(3).max(400),
  order_source: z.enum(['Advertisement', 'Instagram', 'Call', 'Other']),
  order_source_other: z.string().max(250).optional(),
  mattress_items: z.array(orderItemSchema).min(1),
  pillow_items: z.array(orderItemSchema).optional().default([]),
  payment_type: z.enum(['Advance Payment', 'Full Payment']),
  total_bill: z.number().min(0),
  amount_paid: z.number().min(0),
  partner_account_id: z.number().int().positive().nullable().optional(),
  partner_account_text: z.string().trim().max(500).optional().default(''),
  sender_description: z.string().max(400).optional().default(''),
  expected_delivery_date: z.string().max(30).optional().default(''),
  additional_notes: z.string().max(1000).optional().default(''),
  staff_id: z.number().int().positive().optional(),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

async function lookupUnitCost(
  sb: SupabaseClient,
  item: { item_type: 'mattress' | 'pillow'; product_id?: number | null; product_name: string; size?: string }
): Promise<{ unitCost: number; unitPrice: number }> {
  if (item.item_type === 'mattress') {
    let prod: any = null;
    if (item.product_id) {
      const { data } = await sb.from('mattress_products').select('*').eq('id', item.product_id).maybeSingle();
      prod = data;
    }
    if (!prod) {
      const { data } = await sb.from('mattress_products').select('*').ilike('name', item.product_name).limit(1).maybeSingle();
      prod = data;
    }
    if (prod) {
      const sizes: Array<{ size: string; price: number; cost: number }> = Array.isArray(prod.sizes_json)
        ? prod.sizes_json
        : [];
      const match = sizes.find((s) => s.size.toLowerCase() === (item.size || '').toLowerCase());
      if (match) return { unitCost: n(match.cost), unitPrice: n(match.price) };
      return { unitCost: n(prod.unit_cost), unitPrice: n(prod.unit_price) };
    }
  } else {
    let prod: any = null;
    if (item.product_id) {
      const { data } = await sb.from('pillow_products').select('*').eq('id', item.product_id).maybeSingle();
      prod = data;
    }
    if (!prod) {
      const { data } = await sb.from('pillow_products').select('*').ilike('name', item.product_name).limit(1).maybeSingle();
      prod = data;
    }
    if (prod) return { unitCost: n(prod.unit_cost), unitPrice: n(prod.unit_price) };
  }
  return { unitCost: 0, unitPrice: 0 };
}

async function hydrateOrders(sb: SupabaseClient, rows: any[]): Promise<any[]> {
  if (!rows.length) return [];
  const ids = rows.map((o) => o.id);
  const [itemsRes, paysRes, commsRes] = await Promise.all([
    sb.from('order_items').select('*').in('order_id', ids).order('id', { ascending: true }),
    sb.from('payments').select('*, users:recorded_by(full_name)').in('order_id', ids).order('payment_date', { ascending: false }).order('id', { ascending: false }),
    sb.from('commission_records').select('order_id, amount, status').in('order_id', ids),
  ]);

  const itemMap = new Map<number, any[]>();
  for (const it of itemsRes.data || []) {
    const arr = itemMap.get(Number(it.order_id)) || [];
    arr.push(it);
    itemMap.set(Number(it.order_id), arr);
  }
  const payMap = new Map<number, any[]>();
  for (const p of paysRes.data || []) {
    const arr = payMap.get(Number(p.order_id)) || [];
    arr.push({ ...p, recorded_by_name: (p.users as any)?.full_name || null });
    payMap.set(Number(p.order_id), arr);
  }
  const commMap = new Map<number, any>();
  for (const c of commsRes.data || []) commMap.set(Number(c.order_id), c);

  return rows.map((o) => {
    const oItems = itemMap.get(Number(o.id)) || [];
    const mattresses = oItems.filter((i) => i.item_type === 'mattress');
    const pillows = oItems.filter((i) => i.item_type === 'pillow');
    const cr = commMap.get(Number(o.id));
    return {
      ...o,
      staff_name: o.staff_profiles?.full_name || o.staff_name || '',
      staff_code: o.staff_profiles?.staff_code || o.staff_code || '',
      commission_amount: cr ? n(cr.amount) : 0,
      commission_status: cr?.status || null,
      items: oItems,
      mattress_items: mattresses,
      pillow_items: pillows,
      payments: payMap.get(Number(o.id)) || [],
      mattress_qty: mattresses.reduce((s, i) => s + n(i.quantity), 0),
      pillow_qty: pillows.reduce((s, i) => s + n(i.quantity), 0),
    };
  });
}

// List orders
orders.get('/', requireAuth, async (c) => {
  const user = c.get('user')!;
  const isAdmin = user.role === 'admin';
  const sb = getSupabase(c.env);

  const search = (c.req.query('search') || '').trim().toLowerCase();
  const status = (c.req.query('status') || '').trim();
  const staffId = c.req.query('staff_id') ? Number(c.req.query('staff_id')) : null;
  const startDate = (c.req.query('start_date') || '').trim();
  const endDate = (c.req.query('end_date') || '').trim();
  const mattressFilter = (c.req.query('mattress') || '').trim().toLowerCase();
  const sortBy = (c.req.query('sort_by') || 'id').trim();
  const sortAsc = (c.req.query('sort_dir') || 'desc').toLowerCase() === 'asc';
  const page = Math.max(1, Number(c.req.query('page')) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(c.req.query('page_size')) || 20));

  const allowedSorts = ['id', 'order_date', 'customer_name', 'total_bill', 'amount_paid', 'remaining_balance', 'status', 'expected_delivery_date'];
  const orderCol = allowedSorts.includes(sortBy) ? sortBy : 'id';

  let q = sb.from('orders').select('*, staff_profiles(full_name, staff_code)');
  if (!isAdmin) q = q.eq('staff_id', user.staff_id!);
  else if (staffId) q = q.eq('staff_id', staffId);

  if (status && status !== 'All') q = q.eq('status', status);
  if (startDate) q = q.gte('order_date', startDate);
  if (endDate) q = q.lte('order_date', endDate);

  const { data: rows, error } = await q.order(orderCol, { ascending: sortAsc }).limit(500);
  if (error) return c.json({ error: error.message }, 500);

  let hydrated = await hydrateOrders(sb, rows || []);
  if (search) {
    hydrated = hydrated.filter(
      (o) =>
        String(o.order_code).toLowerCase().includes(search) ||
        String(o.customer_name).toLowerCase().includes(search) ||
        String(o.customer_phone).toLowerCase().includes(search) ||
        String(o.staff_name).toLowerCase().includes(search) ||
        o.items.some((i: any) => String(i.product_name).toLowerCase().includes(search))
    );
  }
  if (mattressFilter) {
    hydrated = hydrated.filter((o) =>
      o.mattress_items.some((m: any) => String(m.product_name).toLowerCase().includes(mattressFilter))
    );
  }

  const total = hydrated.length;
  const startIdx = (page - 1) * pageSize;
  const paged = hydrated.slice(startIdx, startIdx + pageSize);

  return c.json({
    orders: paged,
    pagination: {
      page,
      page_size: pageSize,
      total,
      total_pages: Math.max(1, Math.ceil(total / pageSize)),
    },
  });
});

// Order Analysis (Admin only)
orders.get('/analysis', requireAdmin, async (c) => {
  const sb = getSupabase(c.env);
  const startDate = c.req.query('start_date');
  const endDate = c.req.query('end_date');

  let q = sb.from('orders').select('id, order_source, total_bill, status').neq('status', 'Cancelled');
  if (startDate) q = q.gte('order_date', startDate);
  if (endDate) q = q.lte('order_date', endDate);
  const { data: orderRows } = await q;
  const oList = orderRows || [];
  const oIds = oList.map((o) => o.id);

  let items: any[] = [];
  if (oIds.length > 0) {
    const { data } = await sb.from('order_items').select('*').in('order_id', oIds);
    items = data || [];
  }

  const aggMap = (arr: any[], keyFn: (x: any) => string, extraProfit = false) => {
    const map = new Map<string, { name: string; total_qty: number; order_ids: Set<number>; total_sales: number; total_cost: number }>();
    for (const it of arr) {
      const key = keyFn(it);
      const cur = map.get(key) || { name: key, total_qty: 0, order_ids: new Set(), total_sales: 0, total_cost: 0 };
      cur.total_qty += n(it.quantity);
      cur.order_ids.add(Number(it.order_id));
      cur.total_sales += n(it.line_total);
      cur.total_cost += n(it.line_cost);
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((v) => ({
        name: v.name,
        size: v.name,
        total_qty: v.total_qty,
        order_count: v.order_ids.size,
        total_sales: round2(v.total_sales),
        total_cost: round2(v.total_cost),
        ...(extraProfit ? { gross_profit: round2(v.total_sales - v.total_cost) } : {}),
      }))
      .sort((a, b) => b.total_sales - a.total_sales);
  };

  const sourceMap = new Map<string, { source: string; order_count: number; total_sales: number }>();
  for (const o of oList) {
    const cur = sourceMap.get(o.order_source) || { source: o.order_source, order_count: 0, total_sales: 0 };
    cur.order_count += 1;
    cur.total_sales += n(o.total_bill);
    sourceMap.set(o.order_source, cur);
  }

  return c.json({
    by_mattress: aggMap(items.filter((i) => i.item_type === 'mattress'), (i) => i.product_name, true),
    by_size: aggMap(items.filter((i) => i.item_type === 'mattress'), (i) => i.size || 'Standard'),
    by_pillow: aggMap(items.filter((i) => i.item_type === 'pillow'), (i) => i.product_name),
    by_source: Array.from(sourceMap.values()).map((s) => ({ ...s, total_sales: round2(s.total_sales) })),
  });
});

// Single order detail + audit history
orders.get('/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const orderId = Number(c.req.param('id'));
  if (!Number.isInteger(orderId)) return c.json({ error: 'Invalid order ID' }, 400);

  const sb = getSupabase(c.env);
  const { data: row } = await sb
    .from('orders')
    .select('*, staff_profiles(full_name, staff_code)')
    .eq('id', orderId)
    .maybeSingle();

  if (!row) return c.json({ error: 'Order not found' }, 404);
  if (user.role === 'staff' && Number(row.staff_id) !== user.staff_id) {
    return c.json({ error: 'You do not have permission to view this order.' }, 403);
  }

  const [hydrated] = await hydrateOrders(sb, [row]);
  const { data: history } = await sb
    .from('audit_logs')
    .select('*')
    .eq('entity_type', 'order')
    .eq('entity_id', String(orderId))
    .order('id', { ascending: false })
    .limit(50);

  return c.json({ order: hydrated, history: history || [] });
});

// Create Order
orders.post('/', requireAuth, async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid order data' }, 400);
  }
  const d = parsed.data;
  if (d.order_source === 'Other' && !d.order_source_other?.trim()) {
    return c.json({ error: 'Please specify the order source when "Other" is selected.' }, 400);
  }
  if (d.amount_paid > d.total_bill) {
    return c.json({ error: 'Amount paid cannot exceed total bill.' }, 400);
  }

  const staffId = user.role === 'admin' && d.staff_id ? d.staff_id : user.staff_id;
  if (!staffId) return c.json({ error: 'A valid staff member must be associated with this order.' }, 400);

  const sb = getSupabase(c.env);
  const orderCode = await generateOrderCode(sb);
  const orderDate = d.order_date || todayIsoDate();
  const remainingBalance = round2(d.total_bill - d.amount_paid);

  const allItems = [
    ...d.mattress_items.map((it) => ({ ...it, item_type: 'mattress' as const, product_name: it.product_name || '', quantity: it.quantity || 1 })),
    ...(d.pillow_items || []).map((it) => ({ ...it, item_type: 'pillow' as const, product_name: it.product_name || '', quantity: it.quantity || 1 })),
  ];

  let totalProductCost = 0;
  const preparedItems = [];
  for (const it of allItems) {
    const lookup = await lookupUnitCost(sb, it);
    const unitPrice = round2(it.unit_price != null && it.unit_price > 0 ? it.unit_price : lookup.unitPrice);
    const unitCost = round2(lookup.unitCost);
    const lineTotal = round2(unitPrice * it.quantity);
    const lineCost = round2(unitCost * it.quantity);
    totalProductCost += lineCost;
    preparedItems.push({ ...it, unitPrice, unitCost, lineTotal, lineCost });
  }
  totalProductCost = round2(totalProductCost);

  const { data: createdRow, error } = await sb
    .from('orders')
    .insert({
      order_code: orderCode,
      staff_id: staffId,
      order_date: orderDate,
      customer_name: d.customer_name,
      customer_phone: d.customer_phone,
      customer_address: d.customer_address,
      order_source: d.order_source,
      order_source_other: d.order_source === 'Other' ? (d.order_source_other || '').trim() : '',
      payment_type: d.payment_type,
      total_bill: round2(d.total_bill),
      amount_paid: round2(d.amount_paid),
      remaining_balance: remainingBalance,
      partner_account_id: d.partner_account_id || null,
      partner_account_text: d.partner_account_text || '',
      sender_description: d.sender_description || '',
      expected_delivery_date: d.expected_delivery_date || '',
      additional_notes: d.additional_notes || '',
      status: 'Pending',
      total_product_cost: totalProductCost,
      created_by: user.id,
    })
    .select('*, staff_profiles(full_name, staff_code)')
    .single();

  if (error) return c.json({ error: error.message }, 500);

  await sb.from('order_items').insert(
    preparedItems.map((it) => ({
      order_id: createdRow.id,
      item_type: it.item_type,
      product_id: it.product_id || null,
      product_name: it.product_name,
      description: it.description || '',
      size: it.size || '',
      quantity: it.quantity,
      unit_price: it.unitPrice,
      unit_cost_snapshot: it.unitCost,
      line_total: it.lineTotal,
      line_cost: it.lineCost,
    }))
  );

  if (d.amount_paid > 0) {
    await sb.from('payments').insert({
      order_id: createdRow.id,
      amount: round2(d.amount_paid),
      payment_date: orderDate,
      payment_method: d.payment_type === 'Full Payment' ? 'Full Payment' : 'Advance Payment',
      partner_account_text: d.partner_account_text || '',
      notes: `Initial ${d.payment_type.toLowerCase()} recorded at order submission`,
      recorded_by: user.id,
    });
  }

  await syncCommissionForOrder(sb, Number(createdRow.id));
  const [hydrated] = await hydrateOrders(sb, [createdRow]);

  await logAudit(sb, {
    actor: user,
    action: 'order.created',
    entityType: 'order',
    entityId: createdRow.id,
    summary: `Created order ${orderCode} for ${d.customer_name} (₹${round2(d.total_bill)})`,
  });

  return c.json({ order: hydrated }, 201);
});

// Admin Update Order
orders.put('/:id', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const orderId = Number(c.req.param('id'));
  const body: any = await c.req.json().catch(() => ({}));
  const sb = getSupabase(c.env);

  const { data: existing } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!existing) return c.json({ error: 'Order not found' }, 404);

  const nextBill = body.total_bill != null ? round2(n(body.total_bill)) : n(existing.total_bill);
  const nextPaid = body.amount_paid != null ? round2(n(body.amount_paid)) : n(existing.amount_paid);
  if (nextPaid > nextBill) return c.json({ error: 'Amount paid cannot exceed total bill.' }, 400);

  let totalCost = n(existing.total_product_cost);
  if (body.mattress_items || body.pillow_items) {
    const { data: oldItems } = await sb.from('order_items').select('*').eq('order_id', orderId);
    const oldM = (oldItems || []).filter((i) => i.item_type === 'mattress');
    const oldP = (oldItems || []).filter((i) => i.item_type === 'pillow');
    const nextItems = [
      ...(body.mattress_items ? body.mattress_items.map((x: any) => ({ ...x, item_type: 'mattress' as const })) : oldM),
      ...(body.pillow_items ? body.pillow_items.map((x: any) => ({ ...x, item_type: 'pillow' as const })) : oldP),
    ];

    await sb.from('order_items').delete().eq('order_id', orderId);
    totalCost = 0;
    const toInsert = [];
    for (const it of nextItems) {
      const prev = (oldItems || []).find(
        (o) =>
          o.item_type === it.item_type &&
          String(o.product_name).toLowerCase() === String(it.product_name).toLowerCase() &&
          String(o.size || '').toLowerCase() === String(it.size || '').toLowerCase()
      );
      const lookup = await lookupUnitCost(sb, it);
      const unitCost = prev ? n(prev.unit_cost_snapshot) : round2(lookup.unitCost);
      const unitPrice = round2(it.unit_price != null ? n(it.unit_price) : lookup.unitPrice);
      const qty = Math.max(1, n(it.quantity, 1));
      const lineTotal = round2(unitPrice * qty);
      const lineCost = round2(unitCost * qty);
      totalCost += lineCost;
      toInsert.push({
        order_id: orderId,
        item_type: it.item_type,
        product_id: it.product_id || null,
        product_name: it.product_name,
        description: it.description || '',
        size: it.size || '',
        quantity: qty,
        unit_price: unitPrice,
        unit_cost_snapshot: unitCost,
        line_total: lineTotal,
        line_cost: lineCost,
      });
    }
    if (toInsert.length) await sb.from('order_items').insert(toInsert);
    totalCost = round2(totalCost);
  }

  const { data: updatedRow, error } = await sb
    .from('orders')
    .update({
      customer_name: body.customer_name ?? existing.customer_name,
      customer_phone: body.customer_phone ?? existing.customer_phone,
      customer_address: body.customer_address ?? existing.customer_address,
      order_source: body.order_source ?? existing.order_source,
      order_source_other: body.order_source_other ?? existing.order_source_other,
      payment_type: body.payment_type ?? existing.payment_type,
      total_bill: nextBill,
      amount_paid: nextPaid,
      remaining_balance: round2(nextBill - nextPaid),
      partner_account_id: body.partner_account_id !== undefined ? body.partner_account_id : existing.partner_account_id,
      partner_account_text: body.partner_account_text ?? existing.partner_account_text,
      sender_description: body.sender_description ?? existing.sender_description,
      expected_delivery_date: body.expected_delivery_date ?? existing.expected_delivery_date,
      additional_notes: body.additional_notes ?? existing.additional_notes,
      status: body.status ?? existing.status,
      total_product_cost: totalCost,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
    .select('*, staff_profiles(full_name, staff_code)')
    .single();

  if (error) return c.json({ error: error.message }, 500);
  await syncCommissionForOrder(sb, orderId);
  const [hydrated] = await hydrateOrders(sb, [updatedRow]);

  await logAudit(sb, {
    actor: user,
    action: body.status && body.status !== existing.status ? 'order.status_updated' : 'order.updated',
    entityType: 'order',
    entityId: orderId,
    summary: `Updated ${existing.order_code} (status: ${hydrated.status}, bill: ₹${nextBill}, paid: ₹${nextPaid})`,
  });

  return c.json({ order: hydrated });
});

orders.patch('/:id/status', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const orderId = Number(c.req.param('id'));
  const body = await c.req.json().catch(() => ({}));
  const parsed = z.object({ status: z.enum(['Pending', 'Confirmed', 'Delivered', 'Cancelled']) }).safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid status' }, 400);

  const sb = getSupabase(c.env);
  const { data: existing } = await sb.from('orders').select('order_code, status').eq('id', orderId).maybeSingle();
  if (!existing) return c.json({ error: 'Order not found' }, 404);

  await sb
    .from('orders')
    .update({ status: parsed.data.status, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  await syncCommissionForOrder(sb, orderId);

  await logAudit(sb, {
    actor: user,
    action: 'order.status_updated',
    entityType: 'order',
    entityId: orderId,
    summary: `Order ${existing.order_code} status changed from ${existing.status} to ${parsed.data.status}`,
  });

  return c.json({ ok: true, status: parsed.data.status });
});

orders.post('/:id/payments', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const orderId = Number(c.req.param('id'));
  const body = await c.req.json().catch(() => ({}));
  const schema = z.object({
    amount: z.number().positive(),
    payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    payment_method: z.string().max(60).optional().default('UPI / Bank'),
    partner_account_text: z.string().max(300).optional().default(''),
    notes: z.string().max(300).optional().default(''),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid payment' }, 400);

  const sb = getSupabase(c.env);
  const { data: order } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!order) return c.json({ error: 'Order not found' }, 404);
  if (parsed.data.amount > n(order.remaining_balance) + 0.01) {
    return c.json({ error: `Payment exceeds remaining balance (₹${order.remaining_balance}).` }, 400);
  }

  await sb.from('payments').insert({
    order_id: orderId,
    amount: round2(parsed.data.amount),
    payment_date: parsed.data.payment_date || todayIsoDate(),
    payment_method: parsed.data.payment_method,
    partner_account_text: parsed.data.partner_account_text || order.partner_account_text || '',
    notes: parsed.data.notes,
    recorded_by: user.id,
  });

  const newPaid = round2(n(order.amount_paid) + parsed.data.amount);
  const newBal = round2(Math.max(0, n(order.total_bill) - newPaid));
  const { data: updatedRow } = await sb
    .from('orders')
    .update({
      amount_paid: newPaid,
      remaining_balance: newBal,
      payment_type: newBal <= 0 ? 'Full Payment' : order.payment_type,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
    .select('*, staff_profiles(full_name, staff_code)')
    .single();

  const [hydrated] = await hydrateOrders(sb, [updatedRow]);
  await logAudit(sb, {
    actor: user,
    action: 'payment.recorded',
    entityType: 'order',
    entityId: orderId,
    summary: `Recorded payment of ₹${parsed.data.amount} on ${order.order_code}. Remaining: ₹${newBal}`,
  });

  return c.json({ order: hydrated }, 201);
});

orders.delete('/:id', requireAdmin, async (c) => {
  const user = c.get('user')!;
  const orderId = Number(c.req.param('id'));
  const sb = getSupabase(c.env);
  const { data: existing } = await sb.from('orders').select('order_code, customer_name, total_bill').eq('id', orderId).maybeSingle();
  if (!existing) return c.json({ error: 'Order not found' }, 404);

  await sb.from('orders').delete().eq('id', orderId);
  await logAudit(sb, {
    actor: user,
    action: 'order.deleted',
    entityType: 'order',
    entityId: orderId,
    summary: `Deleted order ${existing.order_code} (${existing.customer_name}, ₹${existing.total_bill})`,
  });
  return c.json({ ok: true });
});

export default orders;
