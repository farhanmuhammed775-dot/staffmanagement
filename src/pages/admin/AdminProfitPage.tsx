import React, { useCallback, useEffect, useState } from 'react';
import {
  TrendingUp,
  IndianRupee,
  Wallet,
  AlertCircle,
  Package,
  Receipt,
  BadgeIndianRupee,
  Award,
  Plus,
  Trash2,
  Paperclip,
} from 'lucide-react';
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
  Legend,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { formatCurrency, formatCurrencyExact, formatDate, todayInputDate } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { useToast } from '../../context/ToastContext';
import type { ExpenseRecord } from '../../types';
import {
  Button,
  Card,
  Field,
  inputCls,
  LoadingState,
  Modal,
  PageHeader,
  StatCard,
  textareaCls,
} from '../../components/ui';

const COLORS = ['#0B1F3A', '#1D4ED8', '#F59E0B', '#10B981', '#E11D48'];

export const AdminProfitPage: React.FC = () => {
  const { showToast } = useToast();
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthEnd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(monthEnd);
  const [profitData, setProfitData] = useState<any>(null);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Add expense modal
  const [expOpen, setExpOpen] = useState(false);
  const [expName, setExpName] = useState('');
  const [expCat, setExpCat] = useState<ExpenseRecord['category']>('Transportation');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayInputDate());
  const [expDesc, setExpDesc] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ start_date: startDate, end_date: endDate });
      const [pRes, eRes] = await Promise.all([
        apiFetch(`/api/admin/profit?${qs}`),
        apiFetch<{ expenses: ExpenseRecord[] }>(`/api/admin/expenses?${qs}`),
      ]);
      setProfitData(pRes);
      setExpenses(eRes.expenses || []);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, () => {
    load();
  });

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('expense_name', expName.trim());
      fd.append('category', expCat);
      fd.append('amount', expAmount);
      fd.append('expense_date', expDate);
      fd.append('description', expDesc.trim());
      if (receiptFile) fd.append('receipt', receiptFile);

      await apiFetch('/api/admin/expenses', { method: 'POST', body: fd });
      showToast('Expense added and profit recalculated.', 'success');
      setExpOpen(false);
      setExpName('');
      setExpAmount('');
      setExpDesc('');
      setReceiptFile(null);
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (exp: ExpenseRecord) => {
    if (!window.confirm(`Delete expense "${exp.expense_name}" (${formatCurrencyExact(exp.amount)})?`)) return;
    try {
      await apiFetch(`/api/admin/expenses/${exp.id}`, { method: 'DELETE' });
      showToast('Expense deleted.', 'info');
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (loading || !profitData) return <LoadingState label="Calculating profit & expenses..." />;

  const { metrics, trend, expense_breakdown } = profitData;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profit & Expense Dashboard"
        subtitle="Sales revenue, cash collections, unpaid dues, historical product costs & expenses"
        actions={
          <Button onClick={() => setExpOpen(true)}>
            <Plus className="h-4 w-4" /> Add Expense
          </Button>
        }
      />

      {/* Date Filters */}
      <Card padding="p-3.5 sm:p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">From Date</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">To Date</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
          </div>
          <Button
            variant="outline"
            onClick={() => {
              const s = new Date();
              s.setDate(s.getDate() - 6);
              setStartDate(s.toISOString().slice(0, 10));
              setEndDate(todayInputDate());
            }}
          >
            Last 7 Days
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setStartDate(monthStart);
              setEndDate(monthEnd);
            }}
          >
            This Month
          </Button>
        </div>
      </Card>

      {/* Formula Highlight */}
      <div className="rounded-2xl bg-[#0B1F3A] text-white p-4 text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <span>
          <strong>Net Profit</strong> = Sales Revenue − Product Costs − Business Expenses − Salary Expenses − Commission Expenses
        </span>
        <span className="text-blue-200 text-xs">
          Unpaid balances are kept separate from received cash collections.
        </span>
      </div>

      {/* 8 Core Profit KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard title="Total Sales" value={formatCurrency(metrics.total_sales)} icon={<IndianRupee className="h-5 w-5" />} accent="navy" />
        <StatCard title="Total Collections" value={formatCurrency(metrics.total_collections)} subtitle="Cash received" icon={<Wallet className="h-5 w-5" />} accent="emerald" />
        <StatCard title="Outstanding Balance" value={formatCurrency(metrics.outstanding_balance)} subtitle="Not counted as cash" icon={<AlertCircle className="h-5 w-5" />} accent="amber" />
        <StatCard title="Total Product Cost" value={formatCurrency(metrics.total_product_cost)} subtitle="Historical snapshots" icon={<Package className="h-5 w-5" />} accent="slate" />
        <StatCard title="Total Expenses" value={formatCurrency(metrics.total_expenses)} icon={<Receipt className="h-5 w-5" />} accent="rose" />
        <StatCard title="Total Salary" value={formatCurrency(metrics.total_salary_expense)} subtitle={`Paid: ${formatCurrency(metrics.total_salary_paid)}`} icon={<BadgeIndianRupee className="h-5 w-5" />} accent="indigo" />
        <StatCard title="Total Commission" value={formatCurrency(metrics.total_commission)} icon={<Award className="h-5 w-5" />} accent="blue" />
        <StatCard
          title="Net Profit"
          value={formatCurrency(metrics.net_profit)}
          subtitle={`Gross: ${formatCurrency(metrics.gross_profit)}`}
          icon={<TrendingUp className="h-5 w-5" />}
          accent={metrics.net_profit >= 0 ? 'emerald' : 'rose'}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <h2 className="text-base font-bold text-[#0B1F3A] mb-3">6-Month Financial Performance</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend} margin={{ left: -12, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatCurrencyExact(v)} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="sales" name="Sales" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="product_cost" name="Product Cost" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Op. Expenses" fill="#E11D48" radius={[4, 4, 0, 0]} />
                <Bar dataKey="profit" name="Net Profit" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-bold text-[#0B1F3A] mb-3">Category-wise Expenses</h2>
          {expense_breakdown.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-10">No expenses in this date range.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={expense_breakdown} dataKey="total" nameKey="category" cx="50%" cy="50%" outerRadius={78} label>
                    {expense_breakdown.map((_: any, i: number) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: any) => formatCurrencyExact(v)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Expense Table */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0B1F3A]">Business Expenses ({expenses.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#0B1F3A] text-white uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Expense Name</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Receipt</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No expenses recorded for this period.
                  </td>
                </tr>
              ) : (
                expenses.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(ex.expense_date)}</td>
                    <td className="px-4 py-3 font-bold text-[#0B1F3A]">{ex.expense_name}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                        {ex.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-[200px] truncate">{ex.description || '—'}</td>
                    <td className="px-4 py-3">
                      {ex.receipt_filename ? (
                        <a
                          href={`/api/admin/expenses/receipt/${ex.receipt_filename}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline"
                        >
                          <Paperclip className="h-3.5 w-3.5" /> View
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold text-rose-700 whitespace-nowrap">
                      {formatCurrencyExact(ex.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(ex)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Expense Modal */}
      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="Add Business Expense" maxWidth="max-w-lg">
        <form onSubmit={handleAddExpense} className="space-y-4">
          <Field label="Expense Name" required>
            <input type="text" required value={expName} onChange={(e) => setExpName(e.target.value)} className={inputCls} placeholder="e.g., Delivery Van Diesel" />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category" required>
              <select value={expCat} onChange={(e) => setExpCat(e.target.value as any)} className={inputCls}>
                <option value="Transportation">Transportation</option>
                <option value="Electricity">Electricity</option>
                <option value="Marketing">Marketing</option>
                <option value="Office Expenses">Office Expenses</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Amount (₹)" required>
              <input type="number" min={1} step="0.01" required value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Date" required>
            <input type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Description">
            <textarea value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className={textareaCls} />
          </Field>
          <Field label="Receipt Attachment (optional)" hint="JPG, PNG, WEBP, or PDF (max 5MB)">
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf"
              onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#0B1F3A] file:text-white hover:file:bg-[#163A6B]"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setExpOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Expense</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
