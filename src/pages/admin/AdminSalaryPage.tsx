import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Wallet, Calculator, ShieldCheck, Lock } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrencyExact, monthName } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { useToast } from '../../context/ToastContext';
import type { SalaryRecord } from '../../types';
import { Button, Card, Field, inputCls, LoadingState, Modal, PageHeader, StatusBadge } from '../../components/ui';

export const AdminSalaryPage: React.FC = () => {
  const { showToast } = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [records, setRecords] = useState<SalaryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [payingRec, setPayingRec] = useState<SalaryRecord | null>(null);
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ records: SalaryRecord[] }>(
        `/api/admin/salary/report?year=${year}&month=${month}`
      );
      setRecords(res.records || []);
    } finally {
      setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('salary.') || ev.type.startsWith('attendance.') || ev.type.startsWith('commission.')) {
      load();
    }
  });

  const handleApprove = async (rec: SalaryRecord) => {
    if (!window.confirm(`Approve ${monthName(year, month)} salary (${formatCurrencyExact(rec.net_salary)}) for ${rec.staff_name}? This locks a historical snapshot.`)) {
      return;
    }
    setBusyId(rec.staff_id);
    try {
      await apiFetch('/api/admin/salary/approve', {
        method: 'POST',
        body: JSON.stringify({ staff_id: rec.staff_id, year, month }),
      });
      showToast(`Salary approved & locked for ${rec.staff_name}.`, 'success');
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingRec) return;
    setBusyId(payingRec.staff_id);
    try {
      await apiFetch('/api/admin/salary/mark-paid', {
        method: 'POST',
        body: JSON.stringify({
          staff_id: payingRec.staff_id,
          year,
          month,
          payment_reference: payRef.trim(),
          notes: payNotes.trim(),
        }),
      });
      showToast(`Marked salary Paid for ${payingRec.staff_name}.`, 'success');
      setPayingRec(null);
      setPayRef('');
      setPayNotes('');
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const totalNet = records.reduce((s, r) => s + Number(r.net_salary || 0), 0);
  const totalDed = records.reduce((s, r) => s + Number(r.attendance_deduction || 0) + Number(r.leave_deduction || 0), 0);
  const totalComm = records.reduce((s, r) => s + Number(r.commission_earned || 0), 0);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Salary Calculation System"
        subtitle="Automated monthly payroll based on working days, hourly rate, attendance, leaves & commissions"
        actions={
          <div className="flex items-center gap-2">
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className={`${inputCls} w-auto`}
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {new Date(2026, m - 1, 1).toLocaleString('en-IN', { month: 'long' })}
                </option>
              ))}
            </select>
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className={`${inputCls} w-auto`}
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        }
      />

      {/* Formula Info Banner */}
      <div className="rounded-2xl bg-[#0B1F3A] text-white p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <Calculator className="h-5 w-5 text-sky-300 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <p className="font-bold text-sm">Automated Hourly Deduction Formula</p>
            <p className="text-blue-200">
              Daily Salary = Monthly Salary ÷ Working Days • Hourly Salary = Daily Salary ÷ Daily Hours • Deduction = Missing Hours × Hourly Salary. Approved &amp; Paid records preserve historical snapshots.
            </p>
          </div>
        </div>
        <div className="flex gap-4 text-xs shrink-0">
          <div>
            <span className="text-blue-200 block">Total Payroll</span>
            <strong className="text-base">{formatCurrencyExact(totalNet)}</strong>
          </div>
          <div>
            <span className="text-blue-200 block">Deductions</span>
            <strong className="text-base text-rose-300">-{formatCurrencyExact(totalDed)}</strong>
          </div>
          <div>
            <span className="text-blue-200 block">Commissions</span>
            <strong className="text-base text-emerald-300">{formatCurrencyExact(totalComm)}</strong>
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingState label="Calculating payroll..." />
      ) : (
        <div className="space-y-3">
          {records.map((r) => (
            <Card key={r.staff_id} padding="p-4 sm:p-5">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="space-y-2.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold text-[#0B1F3A]">{r.staff_name}</h3>
                    <span className="text-xs font-semibold text-blue-700">{r.staff_code}</span>
                    <StatusBadge status={r.status} />
                    {(r.status === 'approved' || r.status === 'paid') && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                        <Lock className="h-3 w-3" /> Historical Snapshot Locked
                      </span>
                    )}
                  </div>

                  {/* Rate calculation strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-[#F4F7FB]">
                      <span className="text-slate-500 block">Base Salary</span>
                      <strong className="text-[#0B1F3A]">{formatCurrencyExact(r.snapshot_monthly_salary)}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F4F7FB]">
                      <span className="text-slate-500 block">Daily ({r.snapshot_working_days}d)</span>
                      <strong className="text-[#0B1F3A]">{formatCurrencyExact(r.snapshot_daily_rate)}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F4F7FB]">
                      <span className="text-slate-500 block">Hourly ({r.snapshot_daily_hours}h)</span>
                      <strong className="text-[#0B1F3A]">{formatCurrencyExact(r.snapshot_hourly_rate)}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50">
                      <span className="text-slate-500 block">Present / Hours</span>
                      <strong className="text-[#0B1F3A]">{r.present_days}d ({r.total_worked_hours}h)</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-100">
                      <span className="text-rose-600 block">Missing ({r.missing_hours}h)</span>
                      <strong className="text-rose-700">-{formatCurrencyExact(r.attendance_deduction + r.leave_deduction)}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-100">
                      <span className="text-blue-700 block">Commission</span>
                      <strong className="text-blue-900">+{formatCurrencyExact(r.commission_earned)}</strong>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Paid Leaves: {r.paid_leave_days}d • Unpaid Leaves: {r.unpaid_leave_days}d • Absent: {r.absent_days}d • Overtime: {r.overtime_hours}h (+{formatCurrencyExact(r.overtime_bonus)})
                    {r.payment_reference ? ` • Ref: ${r.payment_reference}` : ''}
                  </p>
                </div>

                {/* Net Total & Actions */}
                <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-2.5 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
                  <div className="lg:text-right">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
                      Net Payable
                    </span>
                    <span className="text-2xl font-extrabold text-[#0B1F3A]">
                      {formatCurrencyExact(r.net_salary)}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {r.status === 'draft' && (
                      <Button
                        size="sm"
                        loading={busyId === r.staff_id}
                        onClick={() => handleApprove(r)}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Approve
                      </Button>
                    )}
                    {r.status === 'approved' && (
                      <Button
                        size="sm"
                        variant="success"
                        onClick={() => {
                          setPayingRec(r);
                          setPayRef(`NEFT-${year}${String(month).padStart(2, '0')}-${r.staff_id}`);
                        }}
                      >
                        <Wallet className="h-3.5 w-3.5" /> Mark Paid
                      </Button>
                    )}
                    {r.status === 'paid' && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                        <CheckCircle2 className="h-4 w-4" /> Settled
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(payingRec)}
        onClose={() => setPayingRec(null)}
        title={`Mark Salary Paid — ${payingRec?.staff_name || ''}`}
        subtitle={`${monthName(year, month)} • Amount: ${formatCurrencyExact(payingRec?.net_salary)}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleMarkPaid} className="space-y-4">
          <Field label="Payment Reference (UPI / NEFT / Cash)" required>
            <input
              type="text"
              required
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Notes (optional)">
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              className={inputCls}
              placeholder="e.g., Transferred via HDFC account"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayingRec(null)}>Cancel</Button>
            <Button type="submit" variant="success" loading={busyId != null}>Confirm Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
