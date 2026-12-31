import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Plus,
  FileDown,
  Eye,
  Edit3,
  Trash2,
  ArrowUpDown,
  Landmark,
  ChevronLeft,
  ChevronRight,
  ShoppingBag,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrencyExact, formatDate } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { useToast } from '../../context/ToastContext';
import type { Order, OrderStatus, StaffProfile } from '../../types';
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
import { OrderPdfModal } from '../../components/orders/OrderPdfModal';

export const AdminOrdersPage: React.FC = () => {
  const { showToast } = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [allOrdersForPdf, setAllOrdersForPdf] = useState<Order[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [staffFilter, setStaffFilter] = useState('');
  const [mattressFilter, setMattressFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState('id');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editOrder, setEditOrder] = useState<Order | null>(null);
  const [viewId, setViewId] = useState<number | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);

  const loadOrders = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        page: String(page),
        page_size: '15',
        sort_by: sortBy,
        sort_dir: sortDir,
        ...(search ? { search } : {}),
        ...(statusFilter !== 'All' ? { status: statusFilter } : {}),
        ...(staffFilter ? { staff_id: staffFilter } : {}),
        ...(mattressFilter ? { mattress: mattressFilter } : {}),
        ...(startDate ? { start_date: startDate } : {}),
        ...(endDate ? { end_date: endDate } : {}),
      });
      const res = await apiFetch<{ orders: Order[]; pagination: any }>(`/api/orders?${qs}`);
      setOrders(res.orders || []);
      setTotalPages(res.pagination?.total_pages || 1);
      setTotalCount(res.pagination?.total || 0);
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, sortDir, search, statusFilter, staffFilter, mattressFilter, startDate, endDate]);

  useEffect(() => {
    const t = setTimeout(loadOrders, 200);
    return () => clearTimeout(t);
  }, [loadOrders]);

  useEffect(() => {
    apiFetch<{ staff: StaffProfile[] }>('/api/admin/staff')
      .then((res) => setStaffList(res.staff || []))
      .catch(() => {});
  }, []);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('order.') || ev.type === 'payment.created') {
      loadOrders();
    }
  });

  const openPdfModal = async () => {
    const res = await apiFetch<{ orders: Order[] }>('/api/orders?page_size=200');
    setAllOrdersForPdf(res.orders || []);
    setPdfOpen(true);
  };

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
    setPage(1);
  };

  const handleQuickStatus = async (order: Order, next: OrderStatus) => {
    try {
      await apiFetch(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      showToast(`${order.order_code} updated to ${next}`, 'success');
      loadOrders();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDelete = async (order: Order) => {
    if (!window.confirm(`Delete order ${order.order_code} (${order.customer_name})? This cannot be undone.`)) return;
    try {
      await apiFetch(`/api/orders/${order.id}`, { method: 'DELETE' });
      showToast(`Deleted order ${order.order_code}`, 'info');
      loadOrders();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Total Orders Management"
        subtitle={`${totalCount} total order(s) synchronized live from staff portal`}
        actions={
          <>
            <Button variant="outline" onClick={openPdfModal}>
              <FileDown className="h-4 w-4" /> Generate PDF
            </Button>
            <Button
              onClick={() => {
                setEditOrder(null);
                setFormOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Add Order
            </Button>
          </>
        }
      />

      {/* Search & Multi-Filters */}
      <Card padding="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search order ID, customer, phone, staff..."
              className={`${inputCls} pl-10`}
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className={inputCls}
          >
            <option value="All">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Confirmed">Confirmed</option>
            <option value="Delivered">Delivered</option>
            <option value="Cancelled">Cancelled</option>
          </select>
          <select
            value={staffFilter}
            onChange={(e) => { setStaffFilter(e.target.value); setPage(1); }}
            className={inputCls}
          >
            <option value="">All Staff</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>{s.full_name}</option>
            ))}
          </select>
          <input
            type="text"
            value={mattressFilter}
            onChange={(e) => { setMattressFilter(e.target.value); setPage(1); }}
            placeholder="Filter mattress..."
            className={inputCls}
          />
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="date"
              value={startDate}
              onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
              className={`${inputCls} !px-2 text-xs`}
              title="From date"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
              className={`${inputCls} !px-2 text-xs`}
              title="To date"
            />
          </div>
        </div>
      </Card>

      {loading ? (
        <LoadingState label="Loading orders..." />
      ) : orders.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ShoppingBag className="h-6 w-6" />}
            title="No matching orders"
            description="Adjust your search or filters to view other orders."
          />
        </Card>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="lg:hidden space-y-3">
            {orders.map((o) => (
              <Card key={o.id} padding="p-4" className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-blue-700">
                      {o.order_code} • {formatDate(o.order_date)}
                    </p>
                    <p className="text-base font-extrabold text-[#0B1F3A] truncate">{o.customer_name}</p>
                    <p className="text-xs text-slate-500">{o.customer_phone} • Staff: {o.staff_name}</p>
                  </div>
                  <StatusBadge status={o.status} />
                </div>

                <div className="p-2.5 rounded-xl bg-[#F4F7FB] text-xs space-y-1 text-slate-700">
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
                  <p className="text-blue-900 flex items-start gap-1">
                    <Landmark className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{o.partner_account_text || 'No partner account specified'}</span>
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2 rounded-lg bg-slate-50">
                    <span className="text-slate-500 block">Bill</span>
                    <strong className="text-[#0B1F3A]">{formatCurrencyExact(o.total_bill)}</strong>
                  </div>
                  <div className="p-2 rounded-lg bg-emerald-50">
                    <span className="text-emerald-700 block">Paid</span>
                    <strong className="text-emerald-800">{formatCurrencyExact(o.amount_paid)}</strong>
                  </div>
                  <div className="p-2 rounded-lg bg-amber-50">
                    <span className="text-amber-700 block">Balance</span>
                    <strong className="text-amber-900">{formatCurrencyExact(o.remaining_balance)}</strong>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    value={o.status}
                    onChange={(e) => handleQuickStatus(o, e.target.value as OrderStatus)}
                    className="flex-1 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-[#0B1F3A]"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Confirmed">Confirmed</option>
                    <option value="Delivered">Delivered</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                  <Button size="sm" variant="outline" onClick={() => setViewId(o.id)}>
                    <Eye className="h-3.5 w-3.5" /> View
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => { setEditOrder(o); setFormOpen(true); }}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => handleDelete(o)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop Table */}
          <Card padding="p-0" className="hidden lg:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#0B1F3A] text-white uppercase tracking-wider">
                  <tr>
                    <th className="px-3.5 py-3">Order ID</th>
                    <th className="px-3 py-3 cursor-pointer" onClick={() => handleSort('order_date')}>
                      <span className="inline-flex items-center gap-1">Date <ArrowUpDown className="h-3 w-3" /></span>
                    </th>
                    <th className="px-3 py-3 cursor-pointer" onClick={() => handleSort('customer_name')}>
                      <span className="inline-flex items-center gap-1">Customer <ArrowUpDown className="h-3 w-3" /></span>
                    </th>
                    <th className="px-3 py-3">Staff</th>
                    <th className="px-3 py-3">Mattress / Size / Qty</th>
                    <th className="px-3 py-3">Pillows</th>
                    <th className="px-3 py-3">Partner Account</th>
                    <th className="px-3 py-3 text-right cursor-pointer" onClick={() => handleSort('total_bill')}>
                      <span className="inline-flex items-center gap-1">Bill <ArrowUpDown className="h-3 w-3" /></span>
                    </th>
                    <th className="px-3 py-3 text-right">Paid</th>
                    <th className="px-3 py-3 text-right cursor-pointer" onClick={() => handleSort('remaining_balance')}>
                      <span className="inline-flex items-center gap-1">Bal <ArrowUpDown className="h-3 w-3" /></span>
                    </th>
                    <th className="px-3 py-3">Delivery</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-3.5 py-3 font-bold text-[#0B1F3A] whitespace-nowrap">{o.order_code}</td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{formatDate(o.order_date)}</td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-[#0B1F3A]">{o.customer_name}</p>
                        <p className="text-[11px] text-slate-500">{o.customer_phone}</p>
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-700 whitespace-nowrap">{o.staff_name}</td>
                      <td className="px-3 py-3 text-slate-700 max-w-[190px]">
                        {o.mattress_items.map((m, i) => (
                          <div key={i} className="truncate">
                            <strong>{m.product_name}</strong> ({m.size}) ×{m.quantity}
                          </div>
                        ))}
                      </td>
                      <td className="px-3 py-3 text-slate-600 max-w-[140px]">
                        {o.pillow_items.length
                          ? o.pillow_items.map((p) => `${p.product_name} ×${p.quantity}`).join(', ')
                          : '—'}
                      </td>
                      <td className="px-3 py-3 text-slate-600 max-w-[160px] truncate" title={o.partner_account_text}>
                        {o.partner_account_text || '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-[#0B1F3A] whitespace-nowrap">
                        {formatCurrencyExact(o.total_bill)}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-emerald-700 whitespace-nowrap">
                        {formatCurrencyExact(o.amount_paid)}
                      </td>
                      <td className={`px-3 py-3 text-right font-bold whitespace-nowrap ${o.remaining_balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {formatCurrencyExact(o.remaining_balance)}
                      </td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                        {o.expected_delivery_date ? formatDate(o.expected_delivery_date) : '—'}
                      </td>
                      <td className="px-3 py-3">
                        <select
                          value={o.status}
                          onChange={(e) => handleQuickStatus(o, e.target.value as OrderStatus)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#0B1F3A]"
                        >
                          <option value="Pending">Pending</option>
                          <option value="Confirmed">Confirmed</option>
                          <option value="Delivered">Delivered</option>
                          <option value="Cancelled">Cancelled</option>
                        </select>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewId(o.id)}
                            className="p-1.5 rounded-lg text-[#0B1F3A] hover:bg-slate-100 cursor-pointer"
                            title="View Details"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => { setEditOrder(o); setFormOpen(true); }}
                            className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 cursor-pointer"
                            title="Edit Order"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(o)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete Order"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-500">
                Page {page} of {totalPages} ({totalCount} orders)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" /> Prev
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <OrderFormModal
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditOrder(null); }}
        onSaved={() => loadOrders()}
        isAdmin
        editOrder={editOrder}
      />
      <OrderDetailModal
        orderId={viewId}
        onClose={() => setViewId(null)}
        isAdmin
        onUpdated={() => loadOrders()}
        onDeleted={() => loadOrders()}
        onEdit={(ord) => {
          setViewId(null);
          setEditOrder(ord);
          setFormOpen(true);
        }}
      />
      <OrderPdfModal open={pdfOpen} onClose={() => setPdfOpen(false)} orders={allOrdersForPdf} />
    </div>
  );
};
