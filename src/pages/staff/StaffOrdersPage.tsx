import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, ShoppingBag, Eye, Landmark } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrencyExact, formatDate } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import type { Order } from '../../types';
import {
  Button,
  Card,
  EmptyState,
  inputCls,
  LoadingState,
  PageHeader,
  StatusBadge,
} from '../../components/ui';
import { OrderFormModal } from '../../components/orders/OrderFormModal';
import { OrderDetailModal } from '../../components/orders/OrderDetailModal';

export const StaffOrdersPage: React.FC = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [formOpen, setFormOpen] = useState(false);
  const [viewId, setViewId] = useState<number | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        page_size: '100',
        ...(search ? { search } : {}),
        ...(statusFilter !== 'All' ? { status: statusFilter } : {}),
      });
      const res = await apiFetch<{ orders: Order[] }>(`/api/orders?${qs}`);
      setOrders(res.orders || []);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const t = setTimeout(loadOrders, 200);
    return () => clearTimeout(t);
  }, [loadOrders]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('order.') || ev.type === 'payment.created') {
      loadOrders();
    }
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="My Orders"
        subtitle="Submit new customer orders and track confirmation & delivery statuses"
        actions={
          <Button onClick={() => setFormOpen(true)} size="lg">
            <Plus className="h-4.5 w-4.5" /> Submit New Order
          </Button>
        }
      />

      {/* Search & Status Filters */}
      <Card padding="p-3 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, phone, order ID, or mattress..."
              className={`${inputCls} pl-10`}
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={inputCls}
          >
            <option value="All">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Confirmed">Confirmed</option>
            <option value="Delivered">Delivered</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>
      </Card>

      {loading ? (
        <LoadingState label="Loading your orders..." />
      ) : orders.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ShoppingBag className="h-6 w-6" />}
            title="No orders found"
            description="Submit your first customer mattress order to see it synced live with Admin."
            action={
              <Button onClick={() => setFormOpen(true)}>
                <Plus className="h-4 w-4" /> Submit Order
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {/* Mobile Cards View */}
          <div className="md:hidden space-y-3">
            {orders.map((o) => (
              <Card key={o.id} padding="p-4" className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-blue-700">{o.order_code}</p>
                    <p className="text-base font-bold text-[#0B1F3A] truncate">{o.customer_name}</p>
                    <p className="text-xs text-slate-500">{o.customer_phone} • {formatDate(o.order_date)}</p>
                  </div>
                  <StatusBadge status={o.status} />
                </div>

                <div className="text-xs text-slate-700 bg-[#F4F7FB] rounded-xl p-2.5 space-y-1">
                  <p>
                    <strong>Mattress:</strong>{' '}
                    {o.mattress_items.map((m) => `${m.product_name} (${m.size}) ×${m.quantity}`).join(', ')}
                  </p>
                  {o.pillow_items.length > 0 && (
                    <p>
                      <strong>Pillows:</strong>{' '}
                      {o.pillow_items.map((p) => `${p.product_name} ×${p.quantity}`).join(', ')}
                    </p>
                  )}
                  {o.partner_account_text && (
                    <p className="flex items-center gap-1 text-blue-900">
                      <Landmark className="h-3 w-3 shrink-0" />
                      <span className="truncate">{o.partner_account_text}</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="flex gap-3 text-xs">
                    <div>
                      <span className="text-slate-500">Bill: </span>
                      <strong className="text-[#0B1F3A]">{formatCurrencyExact(o.total_bill)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Bal: </span>
                      <strong className={o.remaining_balance > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                        {formatCurrencyExact(o.remaining_balance)}
                      </strong>
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setViewId(o.id)}>
                    <Eye className="h-3.5 w-3.5" /> Details
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop Table View */}
          <Card padding="p-0" className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#0B1F3A] text-white text-xs uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Order ID</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Mattress &amp; Size</th>
                    <th className="px-4 py-3">Partner Account</th>
                    <th className="px-4 py-3 text-right">Bill</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3 font-bold text-[#0B1F3A] whitespace-nowrap">{o.order_code}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDate(o.order_date)}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0B1F3A]">{o.customer_name}</p>
                        <p className="text-xs text-slate-500">{o.customer_phone}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {o.mattress_items.map((m) => `${m.product_name} (${m.size}) ×${m.quantity}`).join(', ')}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-[180px] truncate" title={o.partner_account_text}>
                        {o.partner_account_text || '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#0B1F3A] whitespace-nowrap">
                        {formatCurrencyExact(o.total_bill)}
                      </td>
                      <td className={`px-4 py-3 text-right font-bold whitespace-nowrap ${o.remaining_balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {formatCurrencyExact(o.remaining_balance)}
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={o.status} /></td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => setViewId(o.id)}>
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <OrderFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={() => loadOrders()}
      />
      <OrderDetailModal
        orderId={viewId}
        onClose={() => setViewId(null)}
        isAdmin={false}
      />
    </div>
  );
};
