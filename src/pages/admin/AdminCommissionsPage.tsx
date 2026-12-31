import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { commissionLabel, formatCurrencyExact, formatDate } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { useToast } from '../../context/ToastContext';
import type { CommissionRecord } from '../../types';
import { Button, Card, inputCls, LoadingState, PageHeader, StatusBadge } from '../../components/ui';

export const AdminCommissionsPage: React.FC = () => {
  const { showToast } = useToast();
  const [records, setRecords] = useState<CommissionRecord[]>([]);
  const [summary, setSummary] = useState<any[]>([]);
  const [month, setMonth] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        ...(month ? { month } : {}),
        ...(statusFilter !== 'All' ? { status: statusFilter } : {}),
      });
      const res = await apiFetch<{ records: CommissionRecord[]; summary_by_staff: any[] }>(
        `/api/admin/commissions?${qs}`
      );
      setRecords(res.records || []);
      setSummary(res.summary_by_staff || []);
    } finally {
      setLoading(false);
    }
  }, [month, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('commission.') || ev.type.startsWith('order.')) load();
  });

  const handleRecalc = async () => {
    setSyncing(true);
    try {
      await apiFetch('/api/admin/commissions/recalculate', { method: 'POST' });
      showToast('Commissions synchronized (no double-counting).', 'success');
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const updateStatus = async (id: number, status: string) => {
    try {
      await apiFetch(`/api/admin/commissions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(`Commission marked ${status}.`, 'success');
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (loading) return <LoadingState label="Loading commissions..." />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Commission Management"
        subtitle="Order-linked staff commissions with trigger rules & duplicate-prevention"
        actions={
          <Button variant="outline" loading={syncing} onClick={handleRecalc}>
            <RefreshCw className="h-4 w-4" /> Sync Commissions
          </Button>
        }
      />

      {/* Filters */}
      <Card padding="p-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-xl">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
            <option value="All">All Statuses</option>
            <option value="accrued">Accrued (Unpaid)</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="reversed">Reversed</option>
          </select>
          <Button variant="outline" onClick={() => { setMonth(''); setStatusFilter('All'); }}>
            Clear Filter
          </Button>
        </div>
      </Card>

      {/* Staff-wise Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {summary.map((s) => (
          <Card key={s.staff_id} padding="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-[#0B1F3A]">{s.staff_name}</h3>
                <p className="text-[11px] text-slate-500">
                  {commissionLabel(s.commission_type, s.commission_value)} • on {s.commission_trigger}
                </p>
              </div>
              <span className="text-xs font-bold text-blue-700">{s.order_count} orders</span>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-center text-xs">
              <div className="p-2 rounded-lg bg-[#F4F7FB]">
                <span className="text-slate-500 block">Earned</span>
                <strong className="text-[#0B1F3A]">{formatCurrencyExact(s.total_earned)}</strong>
              </div>
              <div className="p-2 rounded-lg bg-emerald-50">
                <span className="text-emerald-700 block">Paid</span>
                <strong className="text-emerald-800">{formatCurrencyExact(s.total_paid)}</strong>
              </div>
              <div className="p-2 rounded-lg bg-amber-50">
                <span className="text-amber-700 block">Unpaid</span>
                <strong className="text-amber-900">{formatCurrencyExact(s.total_unpaid)}</strong>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Commission Records */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#0B1F3A] text-white uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Order Date</th>
                <th className="px-4 py-3">Order Status</th>
                <th className="px-4 py-3 text-right">Order Bill</th>
                <th className="px-4 py-3 text-right">Commission</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-bold text-[#0B1F3A]">{c.order_code}</p>
                    <p className="text-[11px] text-slate-500">{c.customer_name}</p>
                  </td>
                  <td className="px-4 py-3 font-medium">{c.staff_name}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatDate(c.order_date)}</td>
                  <td className="px-4 py-3"><StatusBadge status={c.order_status || ''} /></td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">{formatCurrencyExact(c.basis_amount)}</td>
                  <td className="px-4 py-3 text-right font-extrabold text-[#0B1F3A] whitespace-nowrap">
                    {formatCurrencyExact(c.amount)}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {c.status !== 'paid' && c.status !== 'reversed' && (
                      <Button size="sm" variant="success" onClick={() => updateStatus(c.id, 'paid')}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Mark Paid
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
