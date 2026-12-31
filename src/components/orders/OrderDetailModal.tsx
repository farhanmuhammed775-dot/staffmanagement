import React, { useEffect, useState } from 'react';
import {
  Phone,
  MapPin,
  Calendar,
  Landmark,
  History,
  PlusCircle,
  Truck,
  Edit3,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrencyExact, formatDate, formatDateTime, todayInputDate } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import type { AuditLog, Order, OrderStatus } from '../../types';
import { Button, Field, inputCls, Modal, StatusBadge } from '../ui';

interface OrderDetailModalProps {
  orderId: number | null;
  onClose: () => void;
  isAdmin?: boolean;
  onUpdated?: () => void;
  onEdit?: (order: Order) => void;
  onDeleted?: () => void;
}

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({
  orderId,
  onClose,
  isAdmin = false,
  onUpdated,
  onEdit,
  onDeleted,
}) => {
  const { showToast } = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('UPI / Bank');
  const [payNotes, setPayNotes] = useState('');
  const [recordingPay, setRecordingPay] = useState(false);
  const [showPayForm, setShowPayForm] = useState(false);

  const loadOrder = async () => {
    if (!orderId) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ order: Order; history: AuditLog[] }>(`/api/orders/${orderId}`);
      setOrder(res.order);
      setHistory(res.history || []);
      setPayAmount(String(res.order.remaining_balance > 0 ? res.order.remaining_balance : ''));
    } catch (err: any) {
      showToast(err.message || 'Could not load order details', 'error');
      onClose();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setShowPayForm(false);
    if (orderId) loadOrder();
  }, [orderId]);

  const handleStatusChange = async (next: OrderStatus) => {
    if (!order) return;
    try {
      await apiFetch(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      showToast(`Order marked ${next}`, 'success');
      await loadOrder();
      onUpdated?.();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) return;
    setRecordingPay(true);
    try {
      await apiFetch(`/api/orders/${order.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: amt,
          payment_date: todayInputDate(),
          payment_method: payMethod,
          partner_account_text: order.partner_account_text,
          notes: payNotes,
        }),
      });
      showToast(`Payment of ${formatCurrencyExact(amt)} recorded.`, 'success');
      setShowPayForm(false);
      setPayNotes('');
      await loadOrder();
      onUpdated?.();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setRecordingPay(false);
    }
  };

  const handleDelete = async () => {
    if (!order) return;
    if (!window.confirm(`Permanently delete order ${order.order_code} for ${order.customer_name}?`)) return;
    try {
      await apiFetch(`/api/orders/${order.id}`, { method: 'DELETE' });
      showToast(`Order ${order.order_code} deleted.`, 'info');
      onDeleted?.();
      onClose();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  return (
    <Modal
      open={Boolean(orderId)}
      onClose={onClose}
      title={order ? order.order_code : 'Order Details'}
      subtitle={order ? `Submitted ${formatDate(order.order_date)} by ${order.staff_name || 'Staff'}` : undefined}
      maxWidth="max-w-3xl"
    >
      {loading || !order ? (
        <div className="py-12 text-center text-sm text-slate-500">Loading order details...</div>
      ) : (
        <div className="space-y-5">
          {/* Status + Admin quick actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F4F7FB] border border-slate-200">
            <div className="flex items-center gap-2.5 flex-wrap">
              <StatusBadge status={order.status} />
              <span className="text-xs font-medium text-slate-600">
                Source: <strong>{order.order_source}</strong>
                {order.order_source === 'Other' && order.order_source_other
                  ? ` (${order.order_source_other})`
                  : ''}
              </span>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={order.status}
                  onChange={(e) => handleStatusChange(e.target.value as OrderStatus)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-[#0B1F3A]"
                >
                  <option value="Pending">Pending</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Delivered">Delivered</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
                {onEdit && (
                  <Button size="sm" variant="outline" onClick={() => onEdit(order)}>
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </Button>
                )}
                <Button size="sm" variant="danger" onClick={handleDelete}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              </div>
            )}
          </div>

          {/* Customer & Delivery */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Customer</p>
              <p className="text-sm font-bold text-[#0B1F3A]">{order.customer_name}</p>
              <p className="text-xs text-slate-600 flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-slate-400" /> {order.customer_phone}
              </p>
              <p className="text-xs text-slate-600 flex items-start gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" /> {order.customer_address}
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Delivery & Sender</p>
              <p className="text-xs text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                Expected Delivery: <strong>{formatDate(order.expected_delivery_date)}</strong>
              </p>
              <p className="text-xs text-slate-700 flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5 text-slate-400" />
                Sender: <strong>{order.sender_description || '—'}</strong>
              </p>
              {order.additional_notes && (
                <p className="text-xs text-slate-600 pt-1 border-t border-slate-100">
                  <strong>Notes:</strong> {order.additional_notes}
                </p>
              )}
            </div>
          </div>

          {/* Partner Account Description */}
          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
              <Landmark className="h-3.5 w-3.5" /> Payment Receiving Partner Account
            </p>
            <p className="text-sm font-medium text-[#0B1F3A] mt-1">
              {order.partner_account_text || 'Not specified'}
            </p>
          </div>

          {/* Items Table */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0B1F3A] text-white px-3.5 py-2 text-xs font-bold uppercase tracking-wider">
              Order Items
            </div>
            <div className="divide-y divide-slate-100">
              {order.items.map((item, idx) => (
                <div key={idx} className="p-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mr-2">
                      {item.item_type}
                    </span>
                    <span className="font-semibold text-[#0B1F3A]">{item.product_name}</span>
                    {item.size && <span className="text-xs text-slate-500 ml-1.5">({item.size})</span>}
                    {item.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{item.description}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-slate-500">
                      {item.quantity} × {formatCurrencyExact(item.unit_price)}
                    </p>
                    <p className="font-bold text-[#0B1F3A]">{formatCurrencyExact(item.line_total)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Financial Summary */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <p className="text-[11px] font-semibold text-slate-500">Total Bill</p>
              <p className="text-sm sm:text-lg font-extrabold text-[#0B1F3A]">
                {formatCurrencyExact(order.total_bill)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
              <p className="text-[11px] font-semibold text-emerald-700">Paid</p>
              <p className="text-sm sm:text-lg font-extrabold text-emerald-800">
                {formatCurrencyExact(order.amount_paid)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-center">
              <p className="text-[11px] font-semibold text-amber-700">Balance</p>
              <p className="text-sm sm:text-lg font-extrabold text-amber-900">
                {formatCurrencyExact(order.remaining_balance)}
              </p>
            </div>
          </div>

          {/* Payments History & Balance Collection */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A]">
                Payments Received ({order.payments.length})
              </p>
              {isAdmin && order.remaining_balance > 0 && order.status !== 'Cancelled' && (
                <Button size="sm" variant="success" onClick={() => setShowPayForm((v) => !v)}>
                  <PlusCircle className="h-3.5 w-3.5" /> Record Payment
                </Button>
              )}
            </div>

            {showPayForm && (
              <form onSubmit={handleRecordPayment} className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Amount Received (₹)" required>
                    <input
                      type="number"
                      min={1}
                      max={order.remaining_balance}
                      step="0.01"
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Payment Method">
                    <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={inputCls}>
                      <option value="UPI / Bank">UPI / Bank</option>
                      <option value="Cash">Cash</option>
                      <option value="Card">Card</option>
                      <option value="NEFT / IMPS">NEFT / IMPS</option>
                    </select>
                  </Field>
                </div>
                <Field label="Notes">
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    className={inputCls}
                    placeholder="UPI reference or handover note"
                  />
                </Field>
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setShowPayForm(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" variant="success" loading={recordingPay}>
                    Save Collection
                  </Button>
                </div>
              </form>
            )}

            {order.payments.length === 0 ? (
              <p className="text-xs text-slate-500">No payments recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {order.payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-slate-50">
                    <div>
                      <span className="font-bold text-[#0B1F3A]">{formatCurrencyExact(p.amount)}</span>
                      <span className="text-slate-500 ml-2">{p.payment_method} • {formatDate(p.payment_date)}</span>
                      {p.notes && <p className="text-slate-500 mt-0.5">{p.notes}</p>}
                    </div>
                    <span className="text-[11px] text-slate-400">{p.recorded_by_name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Modification History / Audit Trail */}
          {history.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A] flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" /> Modification History
              </p>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {history.map((h) => (
                  <div key={h.id} className="text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1F3A]">{h.summary}</span>
                      <span className="text-[10px] text-slate-400 whitespace-nowrap">
                        {formatDateTime(h.created_at)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      By {h.actor_name} ({h.actor_role})
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
