import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, IndianRupee, Landmark } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrencyExact, todayInputDate } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import type {
  MattressProduct,
  Order,
  OrderSource,
  PartnerAccount,
  PaymentType,
  PillowProduct,
  StaffProfile,
} from '../../types';
import { Button, Field, inputCls, Modal, textareaCls } from '../ui';

interface OrderFormModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (order: Order) => void;
  isAdmin?: boolean;
  editOrder?: Order | null;
}

interface MattressDraft {
  product_id: number | null;
  product_name: string;
  description: string;
  size: string;
  quantity: number;
  unit_price: number;
}

interface PillowDraft {
  product_id: number | null;
  product_name: string;
  quantity: number;
  unit_price: number;
}

const COMMON_SIZES = [
  'Single (72x36)',
  'Double (72x48)',
  'Queen (72x60)',
  'King (72x72)',
  'Custom (78x72)',
];

export const OrderFormModal: React.FC<OrderFormModalProps> = ({
  open,
  onClose,
  onSaved,
  isAdmin = false,
  editOrder = null,
}) => {
  const { showToast } = useToast();
  const [mattresses, setMattresses] = useState<MattressProduct[]>([]);
  const [pillows, setPillows] = useState<PillowProduct[]>([]);
  const [partners, setPartners] = useState<PartnerAccount[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [saving, setSaving] = useState(false);

  // Customer
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');

  // Order Info
  const [orderDate, setOrderDate] = useState(todayInputDate());
  const [orderSource, setOrderSource] = useState<OrderSource>('Instagram');
  const [orderSourceOther, setOrderSourceOther] = useState('');
  const [staffId, setStaffId] = useState<string>('');
  const [status, setStatus] = useState('Pending');

  // Items
  const [mattressRows, setMattressRows] = useState<MattressDraft[]>([
    { product_id: null, product_name: '', description: '', size: 'Queen (72x60)', quantity: 1, unit_price: 0 },
  ]);
  const [pillowRows, setPillowRows] = useState<PillowDraft[]>([]);

  // Payment
  const [paymentType, setPaymentType] = useState<PaymentType>('Advance Payment');
  const [totalBill, setTotalBill] = useState<string>('0');
  const [manualBill, setManualBill] = useState(false);
  const [amountPaid, setAmountPaid] = useState<string>('0');
  const [partnerId, setPartnerId] = useState<string>('');
  const [partnerText, setPartnerText] = useState('');

  // Additional Info
  const [senderDescription, setSenderDescription] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    apiFetch<{ mattresses: MattressProduct[]; pillows: PillowProduct[]; partner_accounts: PartnerAccount[] }>(
      '/api/catalog'
    )
      .then((res) => {
        setMattresses(res.mattresses);
        setPillows(res.pillows);
        setPartners(res.partner_accounts);
      })
      .catch(() => {});

    if (isAdmin) {
      apiFetch<{ staff: StaffProfile[] }>('/api/admin/staff')
        .then((res) => setStaffList(res.staff.filter((s) => s.employment_status === 'active')))
        .catch(() => {});
    }
  }, [open, isAdmin]);

  useEffect(() => {
    if (!open) return;
    if (editOrder) {
      setCustomerName(editOrder.customer_name);
      setCustomerPhone(editOrder.customer_phone);
      setCustomerAddress(editOrder.customer_address);
      setOrderDate(editOrder.order_date);
      setOrderSource(editOrder.order_source);
      setOrderSourceOther(editOrder.order_source_other || '');
      setStaffId(String(editOrder.staff_id));
      setStatus(editOrder.status);
      setMattressRows(
        editOrder.mattress_items.length
          ? editOrder.mattress_items.map((m) => ({
              product_id: m.product_id ?? null,
              product_name: m.product_name,
              description: m.description || '',
              size: m.size || 'Queen (72x60)',
              quantity: m.quantity,
              unit_price: Number(m.unit_price || 0),
            }))
          : [{ product_id: null, product_name: '', description: '', size: 'Queen (72x60)', quantity: 1, unit_price: 0 }]
      );
      setPillowRows(
        editOrder.pillow_items.map((p) => ({
          product_id: p.product_id ?? null,
          product_name: p.product_name,
          quantity: p.quantity,
          unit_price: Number(p.unit_price || 0),
        }))
      );
      setPaymentType(editOrder.payment_type);
      setTotalBill(String(editOrder.total_bill));
      setManualBill(true);
      setAmountPaid(String(editOrder.amount_paid));
      setPartnerId(editOrder.partner_account_id ? String(editOrder.partner_account_id) : '');
      setPartnerText(editOrder.partner_account_text || '');
      setSenderDescription(editOrder.sender_description || '');
      setDeliveryDate(editOrder.expected_delivery_date || '');
      setAdditionalNotes(editOrder.additional_notes || '');
    } else {
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setOrderDate(todayInputDate());
      setOrderSource('Instagram');
      setOrderSourceOther('');
      setStaffId('');
      setStatus('Pending');
      setMattressRows([
        { product_id: null, product_name: '', description: '', size: 'Queen (72x60)', quantity: 1, unit_price: 0 },
      ]);
      setPillowRows([]);
      setPaymentType('Advance Payment');
      setTotalBill('0');
      setManualBill(false);
      setAmountPaid('0');
      setPartnerId('');
      setPartnerText('');
      setSenderDescription('');
      setDeliveryDate('');
      setAdditionalNotes('');
    }
  }, [open, editOrder]);

  const suggestedTotal = useMemo(() => {
    const mSum = mattressRows.reduce((s, r) => s + Number(r.unit_price || 0) * Number(r.quantity || 0), 0);
    const pSum = pillowRows.reduce((s, r) => s + Number(r.unit_price || 0) * Number(r.quantity || 0), 0);
    return Math.round((mSum + pSum) * 100) / 100;
  }, [mattressRows, pillowRows]);

  useEffect(() => {
    if (!manualBill && !editOrder) {
      setTotalBill(String(suggestedTotal));
      if (paymentType === 'Full Payment') {
        setAmountPaid(String(suggestedTotal));
      }
    }
  }, [suggestedTotal, manualBill, editOrder, paymentType]);

  const totalBillNum = Math.max(0, Number(totalBill) || 0);
  const amountPaidNum = Math.max(0, Number(amountPaid) || 0);
  const remainingBalance = Math.max(0, Math.round((totalBillNum - amountPaidNum) * 100) / 100);

  const handleMattressSelect = (idx: number, productName: string) => {
    const found = mattresses.find((m) => m.name === productName);
    setMattressRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (!found) {
          return { ...row, product_id: null, product_name: productName };
        }
        const sz = found.sizes.find((s) => s.size === row.size) || found.sizes[0];
        return {
          ...row,
          product_id: found.id,
          product_name: found.name,
          size: sz?.size || row.size,
          unit_price: Number(sz?.price ?? found.unit_price ?? 0),
        };
      })
    );
  };

  const handleSizeSelect = (idx: number, size: string) => {
    setMattressRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const found = mattresses.find((m) => m.id === row.product_id || m.name === row.product_name);
        const sz = found?.sizes.find((s) => s.size === size);
        return {
          ...row,
          size,
          unit_price: sz ? Number(sz.price) : row.unit_price,
        };
      })
    );
  };

  const handlePillowSelect = (idx: number, productName: string) => {
    const found = pillows.find((p) => p.name === productName);
    setPillowRows((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              product_id: found?.id ?? null,
              product_name: productName,
              unit_price: found ? Number(found.unit_price) : row.unit_price,
            }
          : row
      )
    );
  };

  const handlePartnerPick = (p: PartnerAccount) => {
    setPartnerId(String(p.id));
    setPartnerText(`${p.partner_name} — ${p.account_holder}${p.account_description ? ` (${p.account_description})` : ''}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mattressRows.some((m) => !m.product_name.trim())) {
      showToast('Please select or enter a mattress name for each mattress item.', 'error');
      return;
    }
    if (orderSource === 'Other' && !orderSourceOther.trim()) {
      showToast('Please describe the order source when "Other" is selected.', 'error');
      return;
    }
    if (amountPaidNum > totalBillNum) {
      showToast('Amount paid cannot exceed the total bill.', 'error');
      return;
    }

    const payload: any = {
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      customer_address: customerAddress.trim(),
      order_source: orderSource,
      order_source_other: orderSource === 'Other' ? orderSourceOther.trim() : '',
      order_date: orderDate,
      mattress_items: mattressRows.map((m) => ({
        item_type: 'mattress',
        product_id: m.product_id,
        product_name: m.product_name.trim(),
        description: m.description.trim(),
        size: m.size.trim(),
        quantity: Number(m.quantity) || 1,
        unit_price: Number(m.unit_price) || 0,
      })),
      pillow_items: pillowRows
        .filter((p) => p.product_name.trim())
        .map((p) => ({
          item_type: 'pillow',
          product_id: p.product_id,
          product_name: p.product_name.trim(),
          size: 'Standard',
          quantity: Number(p.quantity) || 1,
          unit_price: Number(p.unit_price) || 0,
        })),
      payment_type: paymentType,
      total_bill: totalBillNum,
      amount_paid: amountPaidNum,
      partner_account_id: partnerId ? Number(partnerId) : null,
      partner_account_text: partnerText.trim(),
      sender_description: senderDescription.trim(),
      expected_delivery_date: deliveryDate,
      additional_notes: additionalNotes.trim(),
    };

    if (isAdmin) {
      if (staffId) payload.staff_id = Number(staffId);
      if (editOrder) payload.status = status;
    }

    setSaving(true);
    try {
      const res = editOrder
        ? await apiFetch<{ order: Order }>(`/api/orders/${editOrder.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiFetch<{ order: Order }>('/api/orders', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      showToast(
        editOrder
          ? `Order ${res.order.order_code} updated.`
          : `Order ${res.order.order_code} submitted successfully!`,
        'success'
      );
      onSaved(res.order);
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Could not save order.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editOrder ? `Edit Order ${editOrder.order_code}` : 'Submit New Order'}
      subtitle={editOrder ? 'All changes are logged in the audit trail' : `Order Date: ${orderDate} (auto-generated)`}
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Section 1: Customer Details */}
        <section className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A] border-b border-slate-200 pb-1.5">
            1. Customer Details
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Customer Name" required>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className={inputCls}
                placeholder="Full customer name"
              />
            </Field>
            <Field label="Customer Phone Number" required>
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className={inputCls}
                placeholder="10-digit mobile number"
              />
            </Field>
          </div>
          <Field label="Customer Delivery Address" required>
            <textarea
              required
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              className={textareaCls}
              placeholder="House/Flat no., street, landmark, city"
            />
          </Field>
        </section>

        {/* Section 2: Order Information */}
        <section className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A] border-b border-slate-200 pb-1.5">
            2. Order Information
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Order Date" hint="Automatically generated">
              <input
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                disabled={!isAdmin}
                className={inputCls}
              />
            </Field>
            <Field label="Order Source" required>
              <select
                value={orderSource}
                onChange={(e) => setOrderSource(e.target.value as OrderSource)}
                className={inputCls}
              >
                <option value="Advertisement">Advertisement</option>
                <option value="Instagram">Instagram</option>
                <option value="Call">Call</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            {isAdmin && (
              <Field label="Assigned Staff Member">
                <select
                  value={staffId}
                  onChange={(e) => setStaffId(e.target.value)}
                  className={inputCls}
                >
                  <option value="">Select staff...</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.staff_code})
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {isAdmin && editOrder && (
              <Field label="Order Status">
                <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
                  <option value="Pending">Pending</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Delivered">Delivered</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </Field>
            )}
          </div>
          {orderSource === 'Other' && (
            <Field label="Other Source Description" required>
              <input
                type="text"
                required
                value={orderSourceOther}
                onChange={(e) => setOrderSourceOther(e.target.value)}
                className={inputCls}
                placeholder="e.g., Customer referral, Walk-in showroom, WhatsApp campaign"
              />
            </Field>
          )}
        </section>

        {/* Section 3: Mattress Details */}
        <section className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A]">
              3. Mattress Details
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setMattressRows((prev) => [
                  ...prev,
                  { product_id: null, product_name: '', description: '', size: 'Queen (72x60)', quantity: 1, unit_price: 0 },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" /> Add Mattress
            </Button>
          </div>

          <div className="space-y-3">
            {mattressRows.map((row, idx) => {
              const selectedProd = mattresses.find((m) => m.name === row.product_name);
              const sizeOptions = selectedProd?.sizes?.length
                ? selectedProd.sizes.map((s) => s.size)
                : COMMON_SIZES;

              return (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-[#F4F7FB] border border-slate-200 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Mattress Name" required>
                      <select
                        value={row.product_name}
                        onChange={(e) => handleMattressSelect(idx, e.target.value)}
                        className={inputCls}
                        required
                      >
                        <option value="">Select mattress...</option>
                        {mattresses.map((m) => (
                          <option key={m.id} value={m.name}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Mattress Size" required>
                      <select
                        value={row.size}
                        onChange={(e) => handleSizeSelect(idx, e.target.value)}
                        className={inputCls}
                      >
                        {sizeOptions.map((sz) => (
                          <option key={sz} value={sz}>
                            {sz}
                          </option>
                        ))}
                        <option value="Custom">Custom</option>
                      </select>
                    </Field>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                    <Field label="Quantity" required>
                      <input
                        type="number"
                        min={1}
                        required
                        value={row.quantity}
                        onChange={(e) =>
                          setMattressRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) || 1 } : r))
                          )
                        }
                        className={inputCls}
                      />
                    </Field>
                    <Field label="Unit Price (₹)">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.unit_price}
                        onChange={(e) =>
                          setMattressRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, unit_price: Number(e.target.value) || 0 } : r))
                          )
                        }
                        className={inputCls}
                      />
                    </Field>
                    <div className="col-span-2 sm:col-span-1 flex items-center justify-between sm:justify-end gap-2 min-h-[44px]">
                      <span className="text-xs font-bold text-[#0B1F3A]">
                        {formatCurrencyExact(row.unit_price * row.quantity)}
                      </span>
                      {mattressRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setMattressRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="h-9 w-9 rounded-lg text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                          aria-label="Remove mattress"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <Field label="Mattress Description (optional)">
                    <input
                      type="text"
                      value={row.description}
                      onChange={(e) =>
                        setMattressRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r))
                        )
                      }
                      className={inputCls}
                      placeholder="Thickness, fabric color, firmness, or custom size note"
                    />
                  </Field>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 4: Pillow Details */}
        <section className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A]">
              4. Pillow Details (optional)
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setPillowRows((prev) => [
                  ...prev,
                  { product_id: null, product_name: '', quantity: 2, unit_price: 0 },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" /> Add Pillow
            </Button>
          </div>
          {pillowRows.length === 0 ? (
            <p className="text-xs text-slate-500">No pillows added. Tap &ldquo;Add Pillow&rdquo; if included in this order.</p>
          ) : (
            <div className="space-y-2.5">
              {pillowRows.map((row, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-[#F4F7FB] border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                >
                  <div className="sm:col-span-5">
                    <Field label="Pillow Name">
                      <select
                        value={row.product_name}
                        onChange={(e) => handlePillowSelect(idx, e.target.value)}
                        className={inputCls}
                      >
                        <option value="">Select pillow...</option>
                        {pillows.map((p) => (
                          <option key={p.id} value={p.name}>
                            {p.name} ({formatCurrencyExact(p.unit_price)})
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="sm:col-span-3">
                    <Field label="Qty">
                      <input
                        type="number"
                        min={1}
                        value={row.quantity}
                        onChange={(e) =>
                          setPillowRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) || 1 } : r))
                          )
                        }
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="sm:col-span-3">
                    <Field label="Price (₹)">
                      <input
                        type="number"
                        min={0}
                        value={row.unit_price}
                        onChange={(e) =>
                          setPillowRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, unit_price: Number(e.target.value) || 0 } : r))
                          )
                        }
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setPillowRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="h-10 w-10 rounded-lg text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 5: Payment Details */}
        <section className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A] border-b border-slate-200 pb-1.5 flex items-center gap-1.5">
            <IndianRupee className="h-3.5 w-3.5" /> 5. Payment Details
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Payment Type" required>
              <select
                value={paymentType}
                onChange={(e) => {
                  const pt = e.target.value as PaymentType;
                  setPaymentType(pt);
                  if (pt === 'Full Payment') {
                    setAmountPaid(String(totalBillNum));
                  }
                }}
                className={inputCls}
              >
                <option value="Advance Payment">Advance Payment</option>
                <option value="Full Payment">Full Payment</option>
              </select>
            </Field>
            <Field label="Total Bill (₹)" required hint={`Catalog subtotal: ${formatCurrencyExact(suggestedTotal)}`}>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={totalBill}
                onChange={(e) => {
                  setManualBill(true);
                  setTotalBill(e.target.value);
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Amount Paid (₹)" required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                className={inputCls}
              />
            </Field>
            <div className="rounded-xl bg-[#0B1F3A] text-white p-3.5 flex flex-col justify-center">
              <span className="text-[11px] uppercase tracking-wider text-blue-200 font-semibold">
                Remaining Balance (Auto-Calculated)
              </span>
              <span className="text-xl font-extrabold mt-0.5">
                {formatCurrencyExact(remainingBalance)}
              </span>
            </div>
          </div>

          {/* Payment Receiving Partner Account — explicitly required */}
          <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1F3A]">
              <Landmark className="h-4 w-4 text-blue-700" />
              Payment Receiving Partner Account
            </div>
            {partners.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {partners.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePartnerPick(p)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors min-h-[34px] cursor-pointer ${
                      partnerId === String(p.id)
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-[#0B1F3A] border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {p.partner_name}
                  </button>
                ))}
              </div>
            )}
            <textarea
              value={partnerText}
              onChange={(e) => setPartnerText(e.target.value)}
              className={textareaCls}
              placeholder="Mention partner name, account holder / bank or UPI description, and any payment instructions..."
            />
          </div>
        </section>

        {/* Section 6: Additional Information */}
        <section className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A] border-b border-slate-200 pb-1.5">
            6. Additional Information
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Sender Description">
              <input
                type="text"
                value={senderDescription}
                onChange={(e) => setSenderDescription(e.target.value)}
                className={inputCls}
                placeholder="e.g., SleepCore Express Van / Showroom Pickup"
              />
            </Field>
            <Field label="Expected Delivery Date">
              <input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Additional Notes">
            <textarea
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              className={textareaCls}
              placeholder="Any delivery timing, floor access, or special instructions"
            />
          </Field>
        </section>

        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-slate-200">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} size="lg">
            {editOrder ? 'Save Changes' : 'Submit Order'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
