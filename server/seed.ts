import { getDb, generateOrderCode, generateStaffCode, withTransaction } from './db.js';
import { hashPassword } from './auth.js';
import {
  computeAttendanceMetrics,
  round2,
  syncCommissionForOrder,
  todayIsoDate,
  calculateSalaryForMonth,
} from './calculations.js';

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoDateTime(dateStr: string, hour: number, minute: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function seedIfEmpty(): void {
  const db = getDb();
  const adminExists = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
  if (adminExists) return;

  console.log('[seed] Initializing centralized database with default accounts & realistic business data...');
  withTransaction(() => {
    seedInternal();
  });
  console.log('[seed] Done! Admin login: admin / Admin@123 | Staff logins: aarav, priya, rohan / Staff@123');
}

function seedInternal(): void {
  const db = getDb();

  // 1. Default salary settings
  db.prepare(
    `UPDATE salary_settings
     SET business_name = 'SleepCore Mattresses',
         currency_symbol = '₹',
         working_days = 27,
         daily_hours = 6,
         office_start_time = '09:30',
         office_end_time = '15:30',
         grace_minutes = 15,
         overtime_enabled = 1,
         overtime_rate_multiplier = 1.0,
         weekly_holiday = 0,
         paid_leave_per_month = 1,
         unpaid_leave_deduction_mode = 'daily_rate',
         deduction_enabled = 1,
         default_commission_trigger = 'confirmed'
     WHERE id = 1`
  ).run();

  // 2. Admin User
  const adminInsert = db
    .prepare(
      `INSERT INTO users (username, password_hash, role, full_name, is_active)
       VALUES (?, ?, 'admin', ?, 1)`
    )
    .run('admin', hashPassword('Admin@123'), 'Rajesh Sharma');
  const adminUserId = Number(adminInsert.lastInsertRowid);

  // 3. Partner Accounts
  const partnerInsert = db.prepare(
    `INSERT INTO partner_accounts (partner_name, account_holder, account_description, instructions, is_active)
     VALUES (?, ?, ?, ?, 1)`
  );
  const p1 = Number(
    partnerInsert.run(
      'Rajesh Sharma',
      'SleepCore Main Current A/C',
      'HDFC Bank •••• 4821 / UPI: sleepcore@hdfcbank',
      'Primary account for full payments & corporate orders'
    ).lastInsertRowid
  );
  const p2 = Number(
    partnerInsert.run(
      'Vikram Mehta',
      'Vikram Mehta (Partner)',
      'ICICI Bank •••• 9104 / GPay: 9820012345',
      'Use for showroom advances and Instagram orders'
    ).lastInsertRowid
  );
  partnerInsert.run(
    'Cash Counter',
    'Showroom Cash Box',
    'Main Showroom Reception Cash',
    'Collect signed cash receipt on handover'
  );

  // 4. Mattress Products (with size-level pricing & costs)
  const insertMattress = db.prepare(
    `INSERT INTO mattress_products (name, sku, description, default_size, sizes_json, unit_price, unit_cost, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const insertCost = db.prepare(
    `INSERT INTO product_costs (product_type, product_id, product_name, size, cost_price, effective_from, created_by, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const mattresses = [
    {
      name: 'OrthoCare Pro',
      sku: 'MAT-OCP',
      desc: 'High-density orthopedic rebonded foam with breathable cotton knit cover.',
      defaultSize: 'Queen (72x60)',
      sizes: [
        { size: 'Single (72x36)', price: 7999, cost: 4300 },
        { size: 'Double (72x48)', price: 10999, cost: 5900 },
        { size: 'Queen (72x60)', price: 14500, cost: 7800 },
        { size: 'King (72x72)', price: 17500, cost: 9400 },
        { size: 'Custom (78x72)', price: 19200, cost: 10400 },
      ],
    },
    {
      name: 'CloudGel Memory',
      sku: 'MAT-CGM',
      desc: 'Cooling gel-infused memory foam mattress for zero pressure points.',
      defaultSize: 'Queen (72x60)',
      sizes: [
        { size: 'Single (72x36)', price: 10500, cost: 5800 },
        { size: 'Double (72x48)', price: 14200, cost: 7700 },
        { size: 'Queen (72x60)', price: 18900, cost: 10200 },
        { size: 'King (72x72)', price: 22900, cost: 12400 },
      ],
    },
    {
      name: 'RoyalSpring EuroTop',
      sku: 'MAT-RSE',
      desc: 'Individually pocketed springs with plush Euro-top quilted layer.',
      defaultSize: 'King (72x72)',
      sizes: [
        { size: 'Queen (72x60)', price: 21500, cost: 11800 },
        { size: 'King (72x72)', price: 26500, cost: 14500 },
        { size: 'Custom (78x72)', price: 28900, cost: 15900 },
      ],
    },
    {
      name: 'EcoCoir Spine+',
      sku: 'MAT-ECS',
      desc: 'Natural rubberized coir core providing firm spine alignment.',
      defaultSize: 'Queen (72x60)',
      sizes: [
        { size: 'Single (72x36)', price: 6499, cost: 3600 },
        { size: 'Double (72x48)', price: 8999, cost: 4900 },
        { size: 'Queen (72x60)', price: 11900, cost: 6500 },
        { size: 'King (72x72)', price: 14200, cost: 7800 },
      ],
    },
  ];

  const mattressIds: Array<{ id: number; name: string; sizes: Array<{ size: string; price: number; cost: number }> }> = [];
  for (const m of mattresses) {
    const def = m.sizes.find((s) => s.size === m.defaultSize) || m.sizes[0];
    const id = Number(
      insertMattress.run(
        m.name,
        m.sku,
        m.desc,
        m.defaultSize,
        JSON.stringify(m.sizes),
        def.price,
        def.cost
      ).lastInsertRowid
    );
    mattressIds.push({ id, name: m.name, sizes: m.sizes });
    for (const s of m.sizes) {
      insertCost.run('mattress', id, m.name, s.size, s.cost, isoDaysAgo(60), adminUserId, 'Initial catalog cost');
    }
  }

  // 5. Pillow Products
  const insertPillow = db.prepare(
    `INSERT INTO pillow_products (name, sku, description, unit_price, unit_cost, is_active)
     VALUES (?, ?, ?, ?, ?, 1)`
  );
  const pillows = [
    { name: 'MicroFiber Plush Pillow', sku: 'PIL-MFP', desc: 'Soft hypoallergenic microfiber fill.', price: 650, cost: 280 },
    { name: 'Contoured Memory Pillow', sku: 'PIL-CMP', desc: 'Ergonomic neck-support memory foam.', price: 1200, cost: 560 },
    { name: 'Cooling Gel Pillow', sku: 'PIL-CGP', desc: 'Temperature-regulating gel layer pillow.', price: 1550, cost: 740 },
  ];
  const pillowIds: Array<{ id: number; name: string; price: number; cost: number }> = [];
  for (const p of pillows) {
    const id = Number(insertPillow.run(p.name, p.sku, p.desc, p.price, p.cost).lastInsertRowid);
    pillowIds.push({ id, ...p });
    insertCost.run('pillow', id, p.name, 'Standard', p.cost, isoDaysAgo(60), adminUserId, 'Initial catalog cost');
  }

  // 6. Staff Members
  const staffSeeds = [
    {
      username: 'aarav',
      fullName: 'Aarav Patel',
      phone: '9876543210',
      address: '14 MG Road, Indiranagar, Bengaluru',
      joiningDate: isoDaysAgo(180),
      monthlySalary: 7020,
      workingDays: 27,
      dailyHours: 6,
      commissionType: 'fixed_per_mattress',
      commissionValue: 450,
      commissionTrigger: 'confirmed',
    },
    {
      username: 'priya',
      fullName: 'Priya Nair',
      phone: '9845011223',
      address: '22 Residency Road, Bengaluru',
      joiningDate: isoDaysAgo(120),
      monthlySalary: 8100,
      workingDays: 27,
      dailyHours: 6,
      commissionType: 'percentage',
      commissionValue: 4,
      commissionTrigger: 'confirmed',
    },
    {
      username: 'rohan',
      fullName: 'Rohan Verma',
      phone: '9900123456',
      address: '8 Koramangala 4th Block, Bengaluru',
      joiningDate: isoDaysAgo(65),
      monthlySalary: 7020,
      workingDays: 27,
      dailyHours: 6,
      commissionType: 'fixed_per_order',
      commissionValue: 500,
      commissionTrigger: 'delivered',
    },
  ];

  const createdStaff: Array<{ id: number; userId: number; name: string }> = [];
  for (const s of staffSeeds) {
    const uRes = db
      .prepare(
        `INSERT INTO users (username, password_hash, role, full_name, is_active)
         VALUES (?, ?, 'staff', ?, 1)`
      )
      .run(s.username, hashPassword('Staff@123'), s.fullName);
    const userId = Number(uRes.lastInsertRowid);
    const staffCode = generateStaffCode();
    const spRes = db
      .prepare(
        `INSERT INTO staff_profiles
          (user_id, staff_code, full_name, phone, address, joining_date, employment_status,
           monthly_salary, working_days, daily_hours, office_start_time, office_end_time,
           grace_minutes, overtime_enabled, overtime_rate_multiplier, weekly_holiday,
           paid_leave_per_month, commission_type, commission_value, commission_trigger)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, '09:30', '15:30', 15, 1, 1.0, 0, 1, ?, ?, ?)`
      )
      .run(
        userId,
        staffCode,
        s.fullName,
        s.phone,
        s.address,
        s.joiningDate,
        s.monthlySalary,
        s.workingDays,
        s.dailyHours,
        s.commissionType,
        s.commissionValue,
        s.commissionTrigger
      );
    createdStaff.push({ id: Number(spRes.lastInsertRowid), userId, name: s.fullName });
  }

  // 7. Attendance records over last 18 days (skipping Sundays)
  const coords = [
    { lat: 12.9716, lng: 77.5946 },
    { lat: 12.9784, lng: 77.6408 },
    { lat: 12.9352, lng: 77.6245 },
  ];
  const insertAtt = db.prepare(
    `INSERT INTO attendance
      (staff_id, date, check_in_time, check_in_lat, check_in_lng, check_in_accuracy,
       check_out_time, check_out_lat, check_out_lng, check_out_accuracy,
       total_hours, expected_hours, missing_hours, overtime_hours, is_late, late_minutes, status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (let daysAgo = 18; daysAgo >= 1; daysAgo--) {
    const dateStr = isoDaysAgo(daysAgo);
    const dow = new Date(`${dateStr}T00:00:00`).getDay();
    if (dow === 0) continue; // Sunday holiday
    for (let i = 0; i < createdStaff.length; i++) {
      const st = createdStaff[i];
      const baseCoord = coords[i];
      // Simulate realistic minor variation (including a 1-hour short day so salary deduction demo shines!)
      const isShortDay = i === 0 && (daysAgo === 3 || daysAgo === 9);
      const isLateDay = i === 1 && daysAgo === 4;
      const inHour = isLateDay ? 10 : 9;
      const inMin = isLateDay ? 5 : 22 + ((daysAgo + i * 3) % 15);
      const outHour = isShortDay ? 14 : 15;
      const outMin = isShortDay ? inMin : inMin + ((daysAgo % 3 === 0) ? 30 : 5);
      const inIso = isoDateTime(dateStr, inHour, inMin);
      const outIso = isoDateTime(dateStr, outHour, outMin);
      const metrics = computeAttendanceMetrics(inIso, outIso, '09:30', 6, 15);

      insertAtt.run(
        st.id,
        dateStr,
        inIso,
        baseCoord.lat + (daysAgo % 5) * 0.0003,
        baseCoord.lng - (daysAgo % 4) * 0.0002,
        11.5,
        outIso,
        baseCoord.lat + (daysAgo % 3) * 0.0002,
        baseCoord.lng + (daysAgo % 2) * 0.0003,
        14.0,
        metrics.totalHours,
        6,
        metrics.missingHours,
        metrics.overtimeHours,
        metrics.isLate ? 1 : 0,
        metrics.lateMinutes,
        metrics.status,
        isShortDay ? 'Left 1 hr early' : isLateDay ? 'Traffic delay' : ''
      );
    }
  }

  // 8. Leave Requests
  const insertLeave = db.prepare(
    `INSERT INTO leave_requests
      (staff_id, leave_type, start_date, end_date, total_days, is_paid, reason, description, status, admin_response, reviewed_by, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertLeave.run(
    createdStaff[0].id,
    'Casual Leave',
    isoDaysAgo(22),
    isoDaysAgo(22),
    1,
    1,
    'Family function',
    'Attending cousin wedding',
    'Approved',
    'Approved as monthly paid leave.',
    adminUserId,
    isoDateTime(isoDaysAgo(23), 11, 0)
  );
  insertLeave.run(
    createdStaff[1].id,
    'Sick Leave',
    isoDaysAgo(0),
    isoDaysAgo(-1),
    2,
    0,
    'Fever and doctor visit',
    'Will submit medical note on return.',
    'Pending',
    '',
    null,
    null
  );

  // 9. Realistic Orders across current and previous month
  const sampleOrders = [
    {
      staffIdx: 0,
      daysAgo: 1,
      customer: 'Ananya Krishnan',
      phone: '9880123401',
      address: '45 HSR Layout Sector 2, Bengaluru',
      source: 'Instagram',
      mattressIdx: 0,
      sizeIdx: 2,
      mQty: 1,
      pillowIdx: 1,
      pQty: 2,
      paymentType: 'Full Payment',
      paidRatio: 1,
      partnerId: p1,
      partnerText: 'Rajesh Sharma — HDFC •••• 4821 (Full UPI received)',
      status: 'Confirmed',
      deliveryOffset: 3,
      sender: 'SleepCore Express Van',
      notes: 'Call customer 30 min prior to delivery.',
    },
    {
      staffIdx: 1,
      daysAgo: 2,
      customer: 'Siddharth Rao',
      phone: '9844556677',
      address: '101 Whitefield Main Rd, Bengaluru',
      source: 'Advertisement',
      mattressIdx: 1,
      sizeIdx: 3,
      mQty: 1,
      pillowIdx: 2,
      pQty: 2,
      paymentType: 'Advance Payment',
      paidRatio: 0.4,
      partnerId: p2,
      partnerText: 'Vikram Mehta — GPay 9820012345 (Advance received)',
      status: 'Confirmed',
      deliveryOffset: 5,
      sender: 'Partner Transport #2',
      notes: 'Balance on delivery via UPI.',
    },
    {
      staffIdx: 2,
      daysAgo: 4,
      customer: 'Meera Deshmukh',
      phone: '9741009988',
      address: '18 Jayanagar 3rd Block, Bengaluru',
      source: 'Call',
      mattressIdx: 2,
      sizeIdx: 1,
      mQty: 1,
      pillowIdx: 0,
      pQty: 4,
      paymentType: 'Full Payment',
      paidRatio: 1,
      partnerId: p1,
      partnerText: 'Rajesh Sharma — HDFC •••• 4821',
      status: 'Delivered',
      deliveryOffset: -1,
      sender: 'SleepCore Express Van',
      notes: 'Delivered & inspected by customer.',
    },
    {
      staffIdx: 0,
      daysAgo: 0,
      customer: 'Karthik Reddy',
      phone: '9916223344',
      address: '72 JP Nagar Phase 6, Bengaluru',
      source: 'Other',
      sourceOther: 'Referred by old customer',
      mattressIdx: 3,
      sizeIdx: 2,
      mQty: 2,
      pillowIdx: 0,
      pQty: 2,
      paymentType: 'Advance Payment',
      paidRatio: 0.25,
      partnerId: p2,
      partnerText: 'Vikram Mehta — ICICI •••• 9104',
      status: 'Pending',
      deliveryOffset: 6,
      sender: 'Showroom Pickup',
      notes: 'Confirm headboard clearance before dispatch.',
    },
    {
      staffIdx: 1,
      daysAgo: 8,
      customer: 'Neha Kulkarni',
      phone: '9611223399',
      address: '55 Malleshwaram 8th Cross, Bengaluru',
      source: 'Instagram',
      mattressIdx: 0,
      sizeIdx: 3,
      mQty: 1,
      pillowIdx: 1,
      pQty: 2,
      paymentType: 'Full Payment',
      paidRatio: 1,
      partnerId: p1,
      partnerText: 'Rajesh Sharma — HDFC •••• 4821',
      status: 'Delivered',
      deliveryOffset: -3,
      sender: 'SleepCore Express Van',
      notes: 'Customer requested cotton mattress protector next month.',
    },
    {
      staffIdx: 2,
      daysAgo: 12,
      customer: 'Arjun Malhotra',
      phone: '9980776655',
      address: '9 Bellandur Lake View, Bengaluru',
      source: 'Advertisement',
      mattressIdx: 1,
      sizeIdx: 2,
      mQty: 1,
      pillowIdx: 2,
      pQty: 1,
      paymentType: 'Advance Payment',
      paidRatio: 0.5,
      partnerId: p2,
      partnerText: 'Vikram Mehta — GPay 9820012345',
      status: 'Confirmed',
      deliveryOffset: 2,
      sender: 'Partner Transport #1',
      notes: 'Apartment lift requires prior gate pass.',
    },
    {
      staffIdx: 0,
      daysAgo: 28,
      customer: 'Divya Joshi',
      phone: '9886334455',
      address: '30 Banashankari Stage 2, Bengaluru',
      source: 'Call',
      mattressIdx: 2,
      sizeIdx: 0,
      mQty: 1,
      pillowIdx: 0,
      pQty: 2,
      paymentType: 'Full Payment',
      paidRatio: 1,
      partnerId: p1,
      partnerText: 'Rajesh Sharma — HDFC •••• 4821',
      status: 'Delivered',
      deliveryOffset: -22,
      sender: 'SleepCore Express Van',
      notes: '',
    },
    {
      staffIdx: 1,
      daysAgo: 34,
      customer: 'Prakash Hegde',
      phone: '9739001122',
      address: '12 Hebbal Kempapura, Bengaluru',
      source: 'Advertisement',
      mattressIdx: 3,
      sizeIdx: 1,
      mQty: 2,
      pillowIdx: 1,
      pQty: 2,
      paymentType: 'Full Payment',
      paidRatio: 1,
      partnerId: p1,
      partnerText: 'Rajesh Sharma — HDFC •••• 4821',
      status: 'Delivered',
      deliveryOffset: -28,
      sender: 'Partner Transport #1',
      notes: 'Bulk guest-room order.',
    },
  ];

  const insertOrder = db.prepare(
    `INSERT INTO orders
      (order_code, staff_id, order_date, customer_name, customer_phone, customer_address,
       order_source, order_source_other, payment_type, total_bill, amount_paid, remaining_balance,
       partner_account_id, partner_account_text, sender_description, expected_delivery_date,
       additional_notes, status, total_product_cost, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare(
    `INSERT INTO order_items
      (order_id, item_type, product_id, product_name, description, size, quantity, unit_price, unit_cost_snapshot, line_total, line_cost)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertPayment = db.prepare(
    `INSERT INTO payments (order_id, amount, payment_date, payment_method, partner_account_text, notes, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  for (const so of sampleOrders) {
    const st = createdStaff[so.staffIdx];
    const m = mattressIds[so.mattressIdx];
    const sz = m.sizes[so.sizeIdx] || m.sizes[0];
    const p = pillowIds[so.pillowIdx];

    const mTotal = round2(sz.price * so.mQty);
    const mCost = round2(sz.cost * so.mQty);
    const pTotal = round2(p.price * so.pQty);
    const pCost = round2(p.cost * so.pQty);
    const totalBill = round2(mTotal + pTotal);
    const totalCost = round2(mCost + pCost);
    const amountPaid = round2(so.paidRatio === 1 ? totalBill : Math.round((totalBill * so.paidRatio) / 100) * 100);
    const balance = round2(totalBill - amountPaid);
    const orderDate = isoDaysAgo(so.daysAgo);
    const deliveryDate = isoDaysAgo(-so.deliveryOffset);

    const oRes = insertOrder.run(
      generateOrderCode(),
      st.id,
      orderDate,
      so.customer,
      so.phone,
      so.address,
      so.source,
      (so as any).sourceOther || '',
      so.paymentType,
      totalBill,
      amountPaid,
      balance,
      so.partnerId,
      so.partnerText,
      so.sender,
      deliveryDate,
      so.notes,
      so.status,
      totalCost,
      st.userId
    );
    const orderId = Number(oRes.lastInsertRowid);

    insertItem.run(orderId, 'mattress', m.id, m.name, '', sz.size, so.mQty, sz.price, sz.cost, mTotal, mCost);
    insertItem.run(orderId, 'pillow', p.id, p.name, '', 'Standard', so.pQty, p.price, p.cost, pTotal, pCost);

    if (amountPaid > 0) {
      insertPayment.run(
        orderId,
        amountPaid,
        orderDate,
        so.paymentType === 'Full Payment' ? 'UPI / Bank' : 'Advance UPI',
        so.partnerText,
        so.paymentType,
        st.userId
      );
    }

    syncCommissionForOrder(orderId);
  }

  // 10. Expenses
  const insertExp = db.prepare(
    `INSERT INTO expenses (expense_name, category, amount, expense_date, description, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertExp.run('Delivery Van Diesel', 'Transportation', 4200, isoDaysAgo(3), 'Fuel refill for city deliveries', adminUserId);
  insertExp.run('Instagram Ad Campaign', 'Marketing', 8500, isoDaysAgo(6), 'Meta lead-gen campaign for OrthoCare Pro', adminUserId);
  insertExp.run('Showroom Electricity Bill', 'Electricity', 5600, isoDaysAgo(10), 'Monthly showroom power bill', adminUserId);
  insertExp.run('Brochures & Stationery', 'Office Expenses', 1850, isoDaysAgo(14), 'Order slips & warranty cards', adminUserId);
  insertExp.run('Previous Month Ads', 'Marketing', 7000, isoDaysAgo(32), 'Google search ads', adminUserId);
  insertExp.run('Local Transport Charges', 'Transportation', 3100, isoDaysAgo(35), 'Warehouse to showroom restock', adminUserId);

  // 11. Preserve previous month approved/paid salary snapshot for historical demo
  const prevMonthDate = new Date();
  prevMonthDate.setDate(1);
  prevMonthDate.setMonth(prevMonthDate.getMonth() - 1);
  const py = prevMonthDate.getFullYear();
  const pm = prevMonthDate.getMonth() + 1;
  for (const st of createdStaff) {
    const calc = calculateSalaryForMonth(st.id, py, pm, true);
    if (!calc) continue;
    db.prepare(
      `INSERT OR IGNORE INTO salary_records
        (staff_id, year, month, snapshot_monthly_salary, snapshot_working_days, snapshot_daily_hours,
         snapshot_daily_rate, snapshot_hourly_rate, present_days, paid_leave_days, unpaid_leave_days,
         absent_days, total_worked_hours, required_hours, missing_hours, overtime_hours,
         attendance_deduction, leave_deduction, overtime_bonus, base_earned_salary,
         commission_earned, gross_earnings, net_salary, status, approved_by, approved_at, paid_at, payment_reference, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?)`
    ).run(
      st.id,
      py,
      pm,
      calc.snapshot_monthly_salary,
      calc.snapshot_working_days,
      calc.snapshot_daily_hours,
      calc.snapshot_daily_rate,
      calc.snapshot_hourly_rate,
      26,
      1,
      0,
      0,
      26 * calc.snapshot_daily_hours,
      26 * calc.snapshot_daily_hours,
      0,
      0,
      0,
      0,
      0,
      calc.snapshot_monthly_salary,
      calc.commission_earned,
      round2(calc.snapshot_monthly_salary + calc.commission_earned),
      round2(calc.snapshot_monthly_salary + calc.commission_earned),
      adminUserId,
      isoDateTime(todayIsoDate(), 10, 0),
      isoDateTime(todayIsoDate(), 12, 0),
      `NEFT-${py}${String(pm).padStart(2, '0')}-${st.id}`,
      'Historical settled payroll'
    );
  }

  // Initial audit entry
  db.prepare(
    `INSERT INTO audit_logs (actor_user_id, actor_name, actor_role, action, entity_type, entity_id, summary)
     VALUES (?, 'System Setup', 'admin', 'system.init', 'database', '1', 'Initialized SleepCore centralized database with catalog, staff, and sample records')`
  ).run(adminUserId);
}
