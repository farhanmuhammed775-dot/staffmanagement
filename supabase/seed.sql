-- ============================================================
-- SleepCore Demo Seed Data (Idempotent — Safe to run once)
-- Default Admin login: admin / Admin@123
-- Default Staff logins: aarav (STF-0001), priya (STF-0002), rohan (STF-0003) / Staff@123
-- Change passwords immediately after first login!
-- ============================================================

DO $$
DECLARE
  v_admin_id BIGINT;
  v_p1 BIGINT;
  v_p2 BIGINT;
  v_m1 BIGINT;
  v_m2 BIGINT;
  v_m3 BIGINT;
  v_m4 BIGINT;
  v_pil1 BIGINT;
  v_pil2 BIGINT;
  v_pil3 BIGINT;
  v_u_aarav BIGINT;
  v_u_priya BIGINT;
  v_u_rohan BIGINT;
  v_s_aarav BIGINT;
  v_s_priya BIGINT;
  v_s_rohan BIGINT;
  v_o1 BIGINT;
  v_o2 BIGINT;
  v_o3 BIGINT;
  v_o4 BIGINT;
  v_o5 BIGINT;
  v_o6 BIGINT;
  v_year TEXT := TO_CHAR(NOW(), 'YYYY');
  v_ym TEXT := TO_CHAR(NOW(), 'YYYY-MM');
BEGIN
  -- Skip if already seeded
  IF EXISTS (SELECT 1 FROM users WHERE role = 'admin' LIMIT 1) THEN
    RAISE NOTICE 'SleepCore database already contains an admin user — skipping seed.';
    RETURN;
  END IF;

  -- 1. Admin Account (admin / Admin@123)
  INSERT INTO users (username, password_hash, role, full_name, is_active)
  VALUES (
    'admin',
    'pbkdf2:100000:45ced9f96d0eaa487b37731b83edb326:dad999f1544b4ecc46226e30de68fed8252e319633e9d3fc593b0d0f1da8608a',
    'admin',
    'Rajesh Sharma',
    TRUE
  ) RETURNING id INTO v_admin_id;

  -- 2. Partner Accounts
  INSERT INTO partner_accounts (partner_name, account_holder, account_description, instructions, is_active)
  VALUES ('Rajesh Sharma', 'SleepCore Main Current A/C', 'HDFC Bank •••• 4821 / UPI: sleepcore@hdfcbank', 'Primary account for full payments & corporate orders', TRUE)
  RETURNING id INTO v_p1;

  INSERT INTO partner_accounts (partner_name, account_holder, account_description, instructions, is_active)
  VALUES ('Vikram Mehta', 'Vikram Mehta (Partner)', 'ICICI Bank •••• 9104 / GPay: 9820012345', 'Use for showroom advances and Instagram orders', TRUE)
  RETURNING id INTO v_p2;

  INSERT INTO partner_accounts (partner_name, account_holder, account_description, instructions, is_active)
  VALUES ('Cash Counter', 'Showroom Cash Box', 'Main Showroom Reception Cash', 'Collect signed cash receipt on handover', TRUE);

  -- 3. Mattress Products
  INSERT INTO mattress_products (name, sku, description, default_size, sizes_json, unit_price, unit_cost, is_active)
  VALUES (
    'OrthoCare Pro', 'MAT-OCP',
    'High-density orthopedic rebonded foam with breathable cotton knit cover.',
    'Queen (72x60)',
    '[{"size":"Single (72x36)","price":7999,"cost":4300},{"size":"Double (72x48)","price":10999,"cost":5900},{"size":"Queen (72x60)","price":14500,"cost":7800},{"size":"King (72x72)","price":17500,"cost":9400},{"size":"Custom (78x72)","price":19200,"cost":10400}]'::jsonb,
    14500, 7800, TRUE
  ) RETURNING id INTO v_m1;

  INSERT INTO mattress_products (name, sku, description, default_size, sizes_json, unit_price, unit_cost, is_active)
  VALUES (
    'CloudGel Memory', 'MAT-CGM',
    'Cooling gel-infused memory foam mattress for zero pressure points.',
    'Queen (72x60)',
    '[{"size":"Single (72x36)","price":10500,"cost":5800},{"size":"Double (72x48)","price":14200,"cost":7700},{"size":"Queen (72x60)","price":18900,"cost":10200},{"size":"King (72x72)","price":22900,"cost":12400}]'::jsonb,
    18900, 10200, TRUE
  ) RETURNING id INTO v_m2;

  INSERT INTO mattress_products (name, sku, description, default_size, sizes_json, unit_price, unit_cost, is_active)
  VALUES (
    'RoyalSpring EuroTop', 'MAT-RSE',
    'Individually pocketed springs with plush Euro-top quilted layer.',
    'King (72x72)',
    '[{"size":"Queen (72x60)","price":21500,"cost":11800},{"size":"King (72x72)","price":26500,"cost":14500},{"size":"Custom (78x72)","price":28900,"cost":15900}]'::jsonb,
    26500, 14500, TRUE
  ) RETURNING id INTO v_m3;

  INSERT INTO mattress_products (name, sku, description, default_size, sizes_json, unit_price, unit_cost, is_active)
  VALUES (
    'EcoCoir Spine+', 'MAT-ECS',
    'Natural rubberized coir core providing firm spine alignment.',
    'Queen (72x60)',
    '[{"size":"Single (72x36)","price":6499,"cost":3600},{"size":"Double (72x48)","price":8999,"cost":4900},{"size":"Queen (72x60)","price":11900,"cost":6500},{"size":"King (72x72)","price":14200,"cost":7800}]'::jsonb,
    11900, 6500, TRUE
  ) RETURNING id INTO v_m4;

  -- 4. Pillow Products
  INSERT INTO pillow_products (name, sku, description, unit_price, unit_cost, is_active)
  VALUES ('MicroFiber Plush Pillow', 'PIL-MFP', 'Soft hypoallergenic microfiber fill.', 650, 280, TRUE)
  RETURNING id INTO v_pil1;

  INSERT INTO pillow_products (name, sku, description, unit_price, unit_cost, is_active)
  VALUES ('Contoured Memory Pillow', 'PIL-CMP', 'Ergonomic neck-support memory foam.', 1200, 560, TRUE)
  RETURNING id INTO v_pil2;

  INSERT INTO pillow_products (name, sku, description, unit_price, unit_cost, is_active)
  VALUES ('Cooling Gel Pillow', 'PIL-CGP', 'Temperature-regulating gel layer pillow.', 1550, 740, TRUE)
  RETURNING id INTO v_pil3;

  -- Initial product cost logs
  INSERT INTO product_costs (product_type, product_id, product_name, size, cost_price, effective_from, created_by, notes) VALUES
    ('mattress', v_m1, 'OrthoCare Pro', 'Queen (72x60)', 7800, CURRENT_DATE - 60, v_admin_id, 'Initial catalog cost'),
    ('mattress', v_m2, 'CloudGel Memory', 'Queen (72x60)', 10200, CURRENT_DATE - 60, v_admin_id, 'Initial catalog cost'),
    ('mattress', v_m3, 'RoyalSpring EuroTop', 'King (72x72)', 14500, CURRENT_DATE - 60, v_admin_id, 'Initial catalog cost'),
    ('mattress', v_m4, 'EcoCoir Spine+', 'Queen (72x60)', 6500, CURRENT_DATE - 60, v_admin_id, 'Initial catalog cost'),
    ('pillow', v_pil1, 'MicroFiber Plush Pillow', 'Standard', 280, CURRENT_DATE - 60, v_admin_id, 'Initial catalog cost'),
    ('pillow', v_pil2, 'Contoured Memory Pillow', 'Standard', 560, CURRENT_DATE - 60, v_admin_id, 'Initial catalog cost'),
    ('pillow', v_pil3, 'Cooling Gel Pillow', 'Standard', 740, CURRENT_DATE - 60, v_admin_id, 'Initial catalog cost');

  -- 5. Staff Accounts (all passwords: Staff@123)
  INSERT INTO users (username, password_hash, role, full_name, is_active)
  VALUES ('aarav', 'pbkdf2:100000:0d8bfc6c98d5b5b46df41db826c69a84:42df1a706bbd2878608bca4b2e078d4b09dab8e77520e4bb193d06b921ad67f6', 'staff', 'Aarav Patel', TRUE)
  RETURNING id INTO v_u_aarav;

  INSERT INTO users (username, password_hash, role, full_name, is_active)
  VALUES ('priya', 'pbkdf2:100000:f0688ce7da610852cfeb24e8f66b1465:a9c1a872fbc1191e1eae0d1ccaf9e6078eb58ed024adc63def6976e1188204a5', 'staff', 'Priya Nair', TRUE)
  RETURNING id INTO v_u_priya;

  INSERT INTO users (username, password_hash, role, full_name, is_active)
  VALUES ('rohan', 'pbkdf2:100000:d53c5710d052eef3a9cfe781f73c283c:3766d4054d322deacd1aded9e806d95c454963682c56cd4bcbbe9ae901cc9a87', 'staff', 'Rohan Verma', TRUE)
  RETURNING id INTO v_u_rohan;

  INSERT INTO staff_profiles (user_id, staff_code, full_name, phone, address, joining_date, monthly_salary, working_days, daily_hours, commission_type, commission_value, commission_trigger)
  VALUES (v_u_aarav, 'STF-0001', 'Aarav Patel', '9876543210', '14 MG Road, Indiranagar, Bengaluru', CURRENT_DATE - 180, 7020, 27, 6, 'fixed_per_mattress', 450, 'confirmed')
  RETURNING id INTO v_s_aarav;

  INSERT INTO staff_profiles (user_id, staff_code, full_name, phone, address, joining_date, monthly_salary, working_days, daily_hours, commission_type, commission_value, commission_trigger)
  VALUES (v_u_priya, 'STF-0002', 'Priya Nair', '9845011223', '22 Residency Road, Bengaluru', CURRENT_DATE - 120, 8100, 27, 6, 'percentage', 4, 'confirmed')
  RETURNING id INTO v_s_priya;

  INSERT INTO staff_profiles (user_id, staff_code, full_name, phone, address, joining_date, monthly_salary, working_days, daily_hours, commission_type, commission_value, commission_trigger)
  VALUES (v_u_rohan, 'STF-0003', 'Rohan Verma', '9900123456', '8 Koramangala 4th Block, Bengaluru', CURRENT_DATE - 65, 7020, 27, 6, 'fixed_per_order', 500, 'delivered')
  RETURNING id INTO v_s_rohan;

  -- 6. Sample Attendance records (past 5 days)
  INSERT INTO attendance (staff_id, date, check_in_time, check_in_lat, check_in_lng, check_in_accuracy, check_out_time, check_out_lat, check_out_lng, check_out_accuracy, total_hours, expected_hours, missing_hours, overtime_hours, is_late, late_minutes, status, notes)
  VALUES
    (v_s_aarav, CURRENT_DATE - 1, (CURRENT_DATE - 1) + TIME '09:25', 12.9716, 77.5946, 11, (CURRENT_DATE - 1) + TIME '15:35', 12.9719, 77.5949, 13, 6.17, 6, 0, 0.17, FALSE, 0, 'present', ''),
    (v_s_aarav, CURRENT_DATE - 2, (CURRENT_DATE - 2) + TIME '09:30', 12.9716, 77.5946, 10, (CURRENT_DATE - 2) + TIME '14:30', 12.9717, 77.5947, 12, 5.00, 6, 1.00, 0, FALSE, 0, 'present', 'Left 1 hr early'),
    (v_s_priya, CURRENT_DATE - 1, (CURRENT_DATE - 1) + TIME '09:55', 12.9784, 77.6408, 12, (CURRENT_DATE - 1) + TIME '16:00', 12.9786, 77.6410, 14, 6.08, 6, 0, 0.08, TRUE, 25, 'present', 'Traffic delay'),
    (v_s_rohan, CURRENT_DATE - 1, (CURRENT_DATE - 1) + TIME '09:28', 12.9352, 77.6245, 9,  (CURRENT_DATE - 1) + TIME '15:32', 12.9355, 77.6248, 11, 6.07, 6, 0, 0.07, FALSE, 0, 'present', '');

  -- 7. Sample Leave Requests
  INSERT INTO leave_requests (staff_id, leave_type, start_date, end_date, total_days, is_paid, reason, description, status, admin_response, reviewed_by, reviewed_at)
  VALUES
    (v_s_aarav, 'Casual Leave', CURRENT_DATE - 12, CURRENT_DATE - 12, 1, TRUE, 'Family function', 'Attending cousin wedding', 'Approved', 'Approved as monthly paid leave.', v_admin_id, NOW() - INTERVAL '13 days'),
    (v_s_priya, 'Sick Leave', CURRENT_DATE, CURRENT_DATE + 1, 2, FALSE, 'Fever and doctor visit', 'Will submit medical note on return.', 'Pending', '', NULL, NULL);

  -- 8. Sample Orders + Items + Payments + Commissions
  INSERT INTO orders (order_code, staff_id, order_date, customer_name, customer_phone, customer_address, order_source, payment_type, total_bill, amount_paid, remaining_balance, partner_account_id, partner_account_text, sender_description, expected_delivery_date, additional_notes, status, total_product_cost, created_by)
  VALUES ('ORD-' || v_year || '-0001', v_s_aarav, CURRENT_DATE - 1, 'Ananya Krishnan', '9880123401', '45 HSR Layout Sector 2, Bengaluru', 'Instagram', 'Full Payment', 16900, 16900, 0, v_p1, 'Rajesh Sharma — HDFC •••• 4821 (Full UPI received)', 'SleepCore Express Van', TO_CHAR(CURRENT_DATE + 3, 'YYYY-MM-DD'), 'Call customer 30 min prior.', 'Confirmed', 8920, v_u_aarav)
  RETURNING id INTO v_o1;
  INSERT INTO order_items (order_id, item_type, product_id, product_name, size, quantity, unit_price, unit_cost_snapshot, line_total, line_cost) VALUES
    (v_o1, 'mattress', v_m1, 'OrthoCare Pro', 'Queen (72x60)', 1, 14500, 7800, 14500, 7800),
    (v_o1, 'pillow', v_pil2, 'Contoured Memory Pillow', 'Standard', 2, 1200, 560, 2400, 1120);
  INSERT INTO payments (order_id, amount, payment_date, payment_method, partner_account_text, notes, recorded_by)
  VALUES (v_o1, 16900, CURRENT_DATE - 1, 'UPI / Bank', 'Rajesh Sharma — HDFC •••• 4821', 'Full Payment', v_u_aarav);
  INSERT INTO commission_records (order_id, staff_id, order_date, commission_month, trigger_status, basis_amount, commission_type, commission_value, amount, status)
  VALUES (v_o1, v_s_aarav, CURRENT_DATE - 1, v_ym, 'confirmed', 16900, 'fixed_per_mattress', 450, 450, 'accrued');

  INSERT INTO orders (order_code, staff_id, order_date, customer_name, customer_phone, customer_address, order_source, payment_type, total_bill, amount_paid, remaining_balance, partner_account_id, partner_account_text, sender_description, expected_delivery_date, additional_notes, status, total_product_cost, created_by)
  VALUES ('ORD-' || v_year || '-0002', v_s_priya, CURRENT_DATE - 2, 'Siddharth Rao', '9844556677', '101 Whitefield Main Rd, Bengaluru', 'Advertisement', 'Advance Payment', 26000, 10000, 16000, v_p2, 'Vikram Mehta — GPay 9820012345 (Advance received)', 'Partner Transport #2', TO_CHAR(CURRENT_DATE + 5, 'YYYY-MM-DD'), 'Balance on delivery via UPI.', 'Confirmed', 13880, v_u_priya)
  RETURNING id INTO v_o2;
  INSERT INTO order_items (order_id, item_type, product_id, product_name, size, quantity, unit_price, unit_cost_snapshot, line_total, line_cost) VALUES
    (v_o2, 'mattress', v_m2, 'CloudGel Memory', 'King (72x72)', 1, 22900, 12400, 22900, 12400),
    (v_o2, 'pillow', v_pil3, 'Cooling Gel Pillow', 'Standard', 2, 1550, 740, 3100, 1480);
  INSERT INTO payments (order_id, amount, payment_date, payment_method, partner_account_text, notes, recorded_by)
  VALUES (v_o2, 10000, CURRENT_DATE - 2, 'Advance UPI', 'Vikram Mehta — GPay 9820012345', 'Advance Payment', v_u_priya);
  INSERT INTO commission_records (order_id, staff_id, order_date, commission_month, trigger_status, basis_amount, commission_type, commission_value, amount, status)
  VALUES (v_o2, v_s_priya, CURRENT_DATE - 2, v_ym, 'confirmed', 26000, 'percentage', 4, 1040, 'accrued');

  INSERT INTO orders (order_code, staff_id, order_date, customer_name, customer_phone, customer_address, order_source, payment_type, total_bill, amount_paid, remaining_balance, partner_account_id, partner_account_text, sender_description, expected_delivery_date, additional_notes, status, total_product_cost, created_by)
  VALUES ('ORD-' || v_year || '-0003', v_s_rohan, CURRENT_DATE - 4, 'Meera Deshmukh', '9741009988', '18 Jayanagar 3rd Block, Bengaluru', 'Call', 'Full Payment', 29100, 29100, 0, v_p1, 'Rajesh Sharma — HDFC •••• 4821', 'SleepCore Express Van', TO_CHAR(CURRENT_DATE - 1, 'YYYY-MM-DD'), 'Delivered & inspected.', 'Delivered', 15620, v_u_rohan)
  RETURNING id INTO v_o3;
  INSERT INTO order_items (order_id, item_type, product_id, product_name, size, quantity, unit_price, unit_cost_snapshot, line_total, line_cost) VALUES
    (v_o3, 'mattress', v_m3, 'RoyalSpring EuroTop', 'King (72x72)', 1, 26500, 14500, 26500, 14500),
    (v_o3, 'pillow', v_pil1, 'MicroFiber Plush Pillow', 'Standard', 4, 650, 280, 2600, 1120);
  INSERT INTO payments (order_id, amount, payment_date, payment_method, partner_account_text, notes, recorded_by)
  VALUES (v_o3, 29100, CURRENT_DATE - 4, 'UPI / Bank', 'Rajesh Sharma — HDFC •••• 4821', 'Full Payment', v_u_rohan);
  INSERT INTO commission_records (order_id, staff_id, order_date, commission_month, trigger_status, basis_amount, commission_type, commission_value, amount, status)
  VALUES (v_o3, v_s_rohan, CURRENT_DATE - 4, TO_CHAR(CURRENT_DATE - 4, 'YYYY-MM'), 'delivered', 29100, 'fixed_per_order', 500, 500, 'accrued');

  INSERT INTO orders (order_code, staff_id, order_date, customer_name, customer_phone, customer_address, order_source, order_source_other, payment_type, total_bill, amount_paid, remaining_balance, partner_account_id, partner_account_text, sender_description, expected_delivery_date, additional_notes, status, total_product_cost, created_by)
  VALUES ('ORD-' || v_year || '-0004', v_s_aarav, CURRENT_DATE, 'Karthik Reddy', '9916223344', '72 JP Nagar Phase 6, Bengaluru', 'Other', 'Referred by old customer', 'Advance Payment', 25100, 6000, 19100, v_p2, 'Vikram Mehta — ICICI •••• 9104', 'Showroom Pickup', TO_CHAR(CURRENT_DATE + 6, 'YYYY-MM-DD'), 'Confirm headboard clearance.', 'Pending', 13560, v_u_aarav)
  RETURNING id INTO v_o4;
  INSERT INTO order_items (order_id, item_type, product_id, product_name, size, quantity, unit_price, unit_cost_snapshot, line_total, line_cost) VALUES
    (v_o4, 'mattress', v_m4, 'EcoCoir Spine+', 'Queen (72x60)', 2, 11900, 6500, 23800, 13000),
    (v_o4, 'pillow', v_pil1, 'MicroFiber Plush Pillow', 'Standard', 2, 650, 280, 1300, 560);
  INSERT INTO payments (order_id, amount, payment_date, payment_method, partner_account_text, notes, recorded_by)
  VALUES (v_o4, 6000, CURRENT_DATE, 'Advance UPI', 'Vikram Mehta — ICICI •••• 9104', 'Advance Payment', v_u_aarav);

  -- 9. Expenses
  INSERT INTO expenses (expense_name, category, amount, expense_date, description, created_by) VALUES
    ('Delivery Van Diesel', 'Transportation', 4200, CURRENT_DATE - 3, 'Fuel refill for city deliveries', v_admin_id),
    ('Instagram Ad Campaign', 'Marketing', 8500, CURRENT_DATE - 6, 'Meta lead-gen campaign for OrthoCare Pro', v_admin_id),
    ('Showroom Electricity Bill', 'Electricity', 5600, CURRENT_DATE - 10, 'Monthly showroom power bill', v_admin_id),
    ('Brochures & Stationery', 'Office Expenses', 1850, CURRENT_DATE - 14, 'Order slips & warranty cards', v_admin_id);

  -- 10. Initial audit entry
  INSERT INTO audit_logs (actor_user_id, actor_name, actor_role, action, entity_type, entity_id, summary)
  VALUES (v_admin_id, 'System Setup', 'admin', 'system.init', 'database', '1', 'Initialized SleepCore Supabase database with catalog, staff, and sample records');

  RAISE NOTICE 'SleepCore Supabase seed completed successfully!';
END $$;
