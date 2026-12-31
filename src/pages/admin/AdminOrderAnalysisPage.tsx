import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { csvDownload, formatCurrencyExact } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { Button, Card, inputCls, LoadingState, PageHeader } from '../../components/ui';

const COLORS = ['#0B1F3A', '#1D4ED8', '#0EA5E9', '#10B981', '#F59E0B', '#6366F1'];

export const AdminOrderAnalysisPage: React.FC = () => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (startDate) qs.set('start_date', startDate);
      if (endDate) qs.set('end_date', endDate);
      const res = await apiFetch(`/api/orders/analysis?${qs}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('order.')) load();
  });

  const handleExport = () => {
    if (!data) return;
    csvDownload(
      'mattress-pillow-sales-analysis.csv',
      ['Type', 'Name/Size', 'Orders', 'Quantity Sold', 'Total Sales (INR)'],
      [
        ...data.by_mattress.map((m: any) => ['Mattress', m.name, m.order_count, m.total_qty, m.total_sales]),
        ...data.by_size.map((s: any) => ['Size', s.size, s.order_count, s.total_qty, s.total_sales]),
        ...data.by_pillow.map((p: any) => ['Pillow', p.name, p.order_count, p.total_qty, p.total_sales]),
      ]
    );
  };

  if (loading && !data) return <LoadingState label="Analyzing sales..." />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Order Analysis"
        subtitle="Mattress-wise, size-wise, pillow-wise, and order source breakdown (excl. cancelled)"
        actions={
          <Button variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        }
      />

      <Card padding="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">From Date</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">To Date</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
          </div>
          <div className="flex items-end">
            <Button variant="outline" fullWidth onClick={() => { setStartDate(''); setEndDate(''); }}>
              Clear Dates
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Mattress-wise Chart */}
        <Card>
          <h2 className="text-base font-bold text-[#0B1F3A] mb-3">Mattress-wise Total Sales</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.by_mattress} layout="vertical" margin={{ left: 20, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatCurrencyExact(v)} />
                <Bar dataKey="total_sales" name="Sales" fill="#0B1F3A" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Size-wise Pie */}
        <Card>
          <h2 className="text-base font-bold text-[#0B1F3A] mb-3">Size-wise Mattress Quantities</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.by_size}
                  dataKey="total_qty"
                  nameKey="size"
                  cx="50%"
                  cy="50%"
                  outerRadius={88}
                  label={({ name, value }) => `${name}: ${value}`}
                >
                  {data.by_size.map((_: any, i: number) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Detailed Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <h3 className="text-base font-bold text-[#0B1F3A] mb-3">Mattress Performance</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1F3A] text-white">
                <tr>
                  <th className="px-3 py-2.5">Mattress</th>
                  <th className="px-3 py-2.5 text-right">Qty</th>
                  <th className="px-3 py-2.5 text-right">Sales</th>
                  <th className="px-3 py-2.5 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.by_mattress.map((m: any) => (
                  <tr key={m.name}>
                    <td className="px-3 py-2.5 font-semibold text-[#0B1F3A]">{m.name}</td>
                    <td className="px-3 py-2.5 text-right">{m.total_qty}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatCurrencyExact(m.total_sales)}</td>
                    <td className="px-3 py-2.5 text-right font-bold text-emerald-700">{formatCurrencyExact(m.gross_profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <h3 className="text-base font-bold text-[#0B1F3A] mb-3">Pillow-wise Sales</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1F3A] text-white">
                <tr>
                  <th className="px-3 py-2.5">Pillow</th>
                  <th className="px-3 py-2.5 text-right">Orders</th>
                  <th className="px-3 py-2.5 text-right">Qty Sold</th>
                  <th className="px-3 py-2.5 text-right">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.by_pillow.map((p: any) => (
                  <tr key={p.name}>
                    <td className="px-3 py-2.5 font-semibold text-[#0B1F3A]">{p.name}</td>
                    <td className="px-3 py-2.5 text-right">{p.order_count}</td>
                    <td className="px-3 py-2.5 text-right font-bold">{p.total_qty}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatCurrencyExact(p.total_sales)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
};
