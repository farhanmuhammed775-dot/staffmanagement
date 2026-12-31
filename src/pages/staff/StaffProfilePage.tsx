import React, { useCallback, useEffect, useState } from 'react';
import { Phone, Calendar, BadgeIndianRupee, Clock, Award, Wallet } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import {
  commissionLabel,
  formatCurrencyExact,
  formatDate,
  formatHours,
  monthName,
} from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { Card, LoadingState, PageHeader, StatCard, StatusBadge } from '../../components/ui';

export const StaffProfilePage: React.FC = () => {
  const [tab, setTab] = useState<'overview' | 'history'>('overview');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/staff/profile');
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('salary.') || ev.type.startsWith('commission.') || ev.type.startsWith('staff.')) {
      load();
    }
  });

  if (loading || !data) return <LoadingState label="Loading profile..." />;

  const { profile, current_salary, attendance_summary, salary_history, commissions, earnings_chart } = data;

  return (
    <div className="space-y-5">
      <PageHeader title="My Profile" subtitle="Employment details, monthly earnings, and salary history" />

      {/* Identity Banner */}
      <Card className="bg-gradient-to-r from-[#0B1F3A] to-[#163A6B] text-white border-0">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="h-16 w-16 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-2xl font-extrabold shrink-0">
            {profile.full_name?.[0]?.toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold truncate">{profile.full_name}</h2>
              <StatusBadge status={profile.employment_status} />
            </div>
            <p className="text-xs sm:text-sm text-blue-200 mt-1">
              Staff ID: <strong className="text-white">{profile.staff_code}</strong> • Username: {profile.username}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-3 text-xs text-blue-100">
              <span className="flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5" /> {profile.phone}
              </span>
              <span className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" /> Joined {formatDate(profile.joining_date)}
              </span>
              <span className="flex items-center gap-1.5">
                <BadgeIndianRupee className="h-3.5 w-3.5" /> Base Salary: {formatCurrencyExact(profile.monthly_salary)} / mo
              </span>
              <span className="flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5" /> Commission: {commissionLabel(profile.commission_type, profile.commission_value)}
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* Two Required Sections: Overview / Salary History */}
      <div className="inline-flex p-1 rounded-xl bg-white border border-slate-200 card-shadow">
        <button
          type="button"
          onClick={() => setTab('overview')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-bold min-h-[40px] cursor-pointer transition-colors ${
            tab === 'overview' ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-bold min-h-[40px] cursor-pointer transition-colors ${
            tab === 'history' ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Salary History
        </button>
      </div>

      {tab === 'overview' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <StatCard
              title="Monthly Salary"
              value={formatCurrencyExact(current_salary?.base_earned_salary)}
              subtitle={`Base: ${formatCurrencyExact(profile.monthly_salary)}`}
              icon={<BadgeIndianRupee className="h-5 w-5" />}
              accent="navy"
            />
            <StatCard
              title="Commission Earned"
              value={formatCurrencyExact(current_salary?.commission_earned)}
              subtitle={`On ${profile.commission_trigger} orders`}
              icon={<Award className="h-5 w-5" />}
              accent="blue"
            />
            <StatCard
              title="Total Earnings"
              value={formatCurrencyExact(current_salary?.net_salary)}
              subtitle="This month est./settled"
              icon={<Wallet className="h-5 w-5" />}
              accent="emerald"
            />
            <StatCard
              title="Attendance Summary"
              value={`${attendance_summary.days_present} days`}
              subtitle={`${formatHours(attendance_summary.total_hours)} • ${attendance_summary.late_days} late`}
              icon={<Clock className="h-5 w-5" />}
              accent="indigo"
            />
          </div>

          {/* Earnings Chart */}
          <Card>
            <h3 className="text-base font-bold text-[#0B1F3A] mb-1">Salary &amp; Commission Chart</h3>
            <p className="text-xs text-slate-500 mb-4">6-month breakdown of base salary, commission, and deductions</p>
            <div className="h-64 sm:h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={earnings_chart} margin={{ top: 8, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(value: any) => formatCurrencyExact(value)}
                    contentStyle={{ borderRadius: '12px', border: '1px solid #CBD5E1', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="salary" name="Earned Salary" stackId="a" fill="#0B1F3A" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="commission" name="Commission" stackId="a" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="deduction" name="Deductions" fill="#E11D48" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Current month breakdown */}
          {current_salary && (
            <Card>
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#0B1F3A] mb-3">
                Current Month Rate Formula
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[#F4F7FB]">
                  <p className="text-slate-500">Working Days</p>
                  <p className="text-base font-extrabold text-[#0B1F3A]">{current_salary.snapshot_working_days}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#F4F7FB]">
                  <p className="text-slate-500">Daily Salary</p>
                  <p className="text-base font-extrabold text-[#0B1F3A]">{formatCurrencyExact(current_salary.snapshot_daily_rate)}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#F4F7FB]">
                  <p className="text-slate-500">Hourly Salary</p>
                  <p className="text-base font-extrabold text-[#0B1F3A]">{formatCurrencyExact(current_salary.snapshot_hourly_rate)}</p>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-100">
                  <p className="text-rose-600">Missing Hours Ded.</p>
                  <p className="text-base font-extrabold text-rose-700">
                    -{formatCurrencyExact(current_salary.attendance_deduction)} ({current_salary.missing_hours}h)
                  </p>
                </div>
              </div>
            </Card>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Monthly Salary Records */}
          <Card>
            <h3 className="text-base font-bold text-[#0B1F3A] mb-3">Monthly Salary &amp; Payments</h3>
            {salary_history.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No finalized monthly salary records yet.</p>
            ) : (
              <div className="space-y-3">
                {salary_history.map((s: any) => (
                  <div key={s.id} className="p-3.5 rounded-xl bg-[#F4F7FB] border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-[#0B1F3A]">{monthName(s.year, s.month)}</p>
                        <StatusBadge status={s.status} />
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        Present: {s.present_days}d • Missing: {s.missing_hours}h (Ded: {formatCurrencyExact(s.attendance_deduction + s.leave_deduction)}) • Commission: {formatCurrencyExact(s.commission_earned)}
                      </p>
                      {s.payment_reference && (
                        <p className="text-[11px] text-slate-500 mt-0.5">Ref: {s.payment_reference}</p>
                      )}
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-xs text-slate-500">Net Paid / Payable</p>
                      <p className="text-lg font-extrabold text-[#0B1F3A]">{formatCurrencyExact(s.net_salary)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Commission History */}
          <Card>
            <h3 className="text-base font-bold text-[#0B1F3A] mb-3">Commission History</h3>
            {commissions.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No commission records yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {commissions.map((c: any) => (
                  <div key={c.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B1F3A] truncate">
                        {c.order_code} — {c.customer_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDate(c.order_date)} • Order {c.order_status}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="font-extrabold text-[#0B1F3A]">{formatCurrencyExact(c.amount)}</span>
                      <StatusBadge status={c.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
