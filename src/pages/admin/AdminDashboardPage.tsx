import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingBag,
  CheckCircle2,
  Clock,
  BedDouble,
  Moon,
  IndianRupee,
  Wallet,
  AlertCircle,
  Receipt,
  BadgeIndianRupee,
  Award,
  TrendingUp,
  Users,
  CalendarClock,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { formatCurrency, formatCurrencyExact, formatDate, formatDateTime, todayInputDate } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { Card, LoadingState, PageHeader, StatCard, StatusBadge, inputCls } from '../../components/ui';

type RangeKey = 'today' | 'week' | 'month' | 'custom';

export const AdminDashboardPage: React.FC = () => {
  const [range, setRange] = useState<RangeKey>('month');
  const [startDate, setStartDate] = useState(todayInputDate());
  const [endDate, setEndDate] = useState(todayInputDate());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom') {
        qs.set('start_date', startDate);
        qs.set('end_date', endDate);
      }
      const res = await apiFetch(`/api/admin/dashboard?${qs}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useRealtime(true, () => {
    loadDashboard();
  });

  if (loading && !data) return <LoadingState label="Loading business dashboard..." />;

  const { metrics, monthly_chart, workforce, recent_orders, recent_audit } = data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admin Dashboard"
        subtitle={`Live metrics from ${formatDate(metrics.start_date)} to ${formatDate(metrics.end_date)}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 card-shadow">
            {([
              ['today', 'Today'],
              ['week', 'This Week'],
              ['month', 'This Month'],
              ['custom', 'Custom'],
            ] as Array<[RangeKey, string]>).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold min-h-[36px] transition-colors cursor-pointer ${
                  range === key ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      {range === 'custom' && (
        <Card padding="p-3 sm:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg">
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
        </Card>
      )}

      {/* Workforce Live Strip */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <Link to="/admin/staff" className="rounded-2xl bg-[#0B1F3A] text-white p-3.5 sm:p-4 flex items-center gap-3 hover:bg-[#163A6B] transition-colors">
          <Users className="h-5 w-5 sm:h-6 sm:w-6 text-sky-300 shrink-0" />
          <div className="min-w-0">
            <p className="text-[10px] sm:text-xs text-blue-200 font-semibold truncate">Active Staff</p>
            <p className="text-lg sm:text-2xl font-extrabold leading-tight">{workforce.active_staff}</p>
          </div>
        </Link>
        <Link to="/admin/attendance" className="rounded-2xl bg-emerald-700 text-white p-3.5 sm:p-4 flex items-center gap-3 hover:bg-emerald-800 transition-colors">
          <CheckCircle2 className="h-5 w-5 sm:h-6 sm:w-6 text-emerald-200 shrink-0" />
          <div className="min-w-0">
            <p className="text-[10px] sm:text-xs text-emerald-100 font-semibold truncate">Present Today</p>
            <p className="text-lg sm:text-2xl font-extrabold leading-tight">{workforce.present_today}</p>
          </div>
        </Link>
        <Link to="/admin/leave" className="rounded-2xl bg-amber-600 text-white p-3.5 sm:p-4 flex items-center gap-3 hover:bg-amber-700 transition-colors">
          <CalendarClock className="h-5 w-5 sm:h-6 sm:w-6 text-amber-100 shrink-0" />
          <div className="min-w-0">
            <p className="text-[10px] sm:text-xs text-amber-100 font-semibold truncate">Pending Leaves</p>
            <p className="text-lg sm:text-2xl font-extrabold leading-tight">{workforce.pending_leaves}</p>
          </div>
        </Link>
      </div>

      {/* All 12 Required Business Statistics */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          title="Total Orders"
          value={metrics.total_orders}
          subtitle={`${metrics.delivered_orders} delivered`}
          icon={<ShoppingBag className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Confirmed Orders"
          value={metrics.confirmed_orders}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="emerald"
        />
        <StatCard
          title="Pending Orders"
          value={metrics.pending_orders}
          icon={<Clock className="h-5 w-5" />}
          accent="amber"
        />
        <StatCard
          title="Mattresses Sold"
          value={metrics.mattresses_sold}
          icon={<BedDouble className="h-5 w-5" />}
          accent="blue"
        />
        <StatCard
          title="Pillows Sold"
          value={metrics.pillows_sold}
          icon={<Moon className="h-5 w-5" />}
          accent="indigo"
        />
        <StatCard
          title="Total Sales"
          value={formatCurrency(metrics.total_sales)}
          subtitle="Excl. cancelled"
          icon={<IndianRupee className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Total Collections"
          value={formatCurrency(metrics.total_collections)}
          subtitle="Actual cash received"
          icon={<Wallet className="h-5 w-5" />}
          accent="emerald"
        />
        <StatCard
          title="Outstanding Balance"
          value={formatCurrency(metrics.outstanding_balance)}
          subtitle="Unpaid customer dues"
          icon={<AlertCircle className="h-5 w-5" />}
          accent="amber"
        />
        <StatCard
          title="Total Expenses"
          value={formatCurrency(metrics.total_expenses)}
          icon={<Receipt className="h-5 w-5" />}
          accent="rose"
        />
        <StatCard
          title="Total Salary Paid"
          value={formatCurrency(metrics.total_salary_paid)}
          subtitle={`Accrued: ${formatCurrency(metrics.total_salary_expense)}`}
          icon={<BadgeIndianRupee className="h-5 w-5" />}
          accent="slate"
        />
        <StatCard
          title="Total Commission"
          value={formatCurrency(metrics.total_commission)}
          subtitle={`Paid: ${formatCurrency(metrics.total_commission_paid)}`}
          icon={<Award className="h-5 w-5" />}
          accent="blue"
        />
        <StatCard
          title="Net Profit"
          value={formatCurrency(metrics.net_profit)}
          subtitle={`Cost: ${formatCurrency(metrics.total_product_cost)}`}
          icon={<TrendingUp className="h-5 w-5" />}
          accent={metrics.net_profit >= 0 ? 'emerald' : 'rose'}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <h2 className="text-base font-bold text-[#0B1F3A]">Monthly Sales &amp; Collections</h2>
          <p className="text-xs text-slate-500 mb-4">Revenue billed vs. actual cash received (6 months)</p>
          <div className="h-64 sm:h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly_chart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip
                  formatter={(v: any) => formatCurrencyExact(v)}
                  contentStyle={{ borderRadius: '12px', border: '1px solid #CBD5E1', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="sales" name="Sales" fill="#0B1F3A" radius={[6, 6, 0, 0]} />
                <Bar dataKey="collections" name="Collections" fill="#10B981" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-bold text-[#0B1F3A]">Monthly Net Profit Trend</h2>
          <p className="text-xs text-slate-500 mb-4">Sales minus product costs, expenses, salaries &amp; commissions</p>
          <div className="h-64 sm:h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthly_chart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="profitGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip
                  formatter={(v: any) => formatCurrencyExact(v)}
                  contentStyle={{ borderRadius: '12px', border: '1px solid #CBD5E1', fontSize: '12px' }}
                />
                <Area
                  type="monotone"
                  dataKey="profit"
                  name="Net Profit"
                  stroke="#1D4ED8"
                  strokeWidth={2.5}
                  fill="url(#profitGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Bottom Row: Recent Orders + Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-[#0B1F3A]">Recent Staff Orders</h2>
            <Link to="/admin/orders" className="text-xs font-bold text-blue-700 hover:underline flex items-center gap-1">
              Manage All <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {recent_orders.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No orders yet.</p>
            ) : (
              recent_orders.map((o: any) => (
                <div key={o.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0B1F3A] truncate">
                      {o.customer_name}{' '}
                      <span className="text-xs font-medium text-slate-400">({o.order_code})</span>
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      By {o.staff_name} • {formatDate(o.order_date)} • Bal: {formatCurrencyExact(o.remaining_balance)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-sm font-extrabold text-[#0B1F3A]">
                      {formatCurrencyExact(o.total_bill)}
                    </span>
                    <StatusBadge status={o.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-[#0B1F3A]">Live Audit Feed</h2>
            <Link to="/admin/settings" className="text-xs font-bold text-blue-700 hover:underline">
              All Logs
            </Link>
          </div>
          <div className="space-y-2.5 max-h-80 overflow-y-auto">
            {recent_audit.map((a: any) => (
              <div key={a.id} className="p-2.5 rounded-xl bg-[#F4F7FB] text-xs">
                <p className="font-semibold text-[#0B1F3A] leading-snug">{a.summary}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {a.actor_name} • {formatDateTime(a.created_at)}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
};
