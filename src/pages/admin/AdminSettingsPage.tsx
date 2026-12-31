import React, { useCallback, useEffect, useState } from 'react';
import { Save, DatabaseBackup, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import type { AuditLog } from '../../types';
import { Button, Card, Field, inputCls, LoadingState, PageHeader } from '../../components/ui';

export const AdminSettingsPage: React.FC = () => {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<any>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sRes, aRes] = await Promise.all([
        apiFetch('/api/admin/settings'),
        apiFetch<{ logs: AuditLog[] }>('/api/admin/audit?limit=80'),
      ]);
      setSettings(sRes.settings);
      setLogs(aRes.logs || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          business_name: settings.business_name,
          working_days: Number(settings.working_days),
          daily_hours: Number(settings.daily_hours),
          office_start_time: settings.office_start_time,
          office_end_time: settings.office_end_time,
          grace_minutes: Number(settings.grace_minutes),
          overtime_enabled: Boolean(settings.overtime_enabled),
          overtime_rate_multiplier: Number(settings.overtime_rate_multiplier),
          weekly_holiday: Number(settings.weekly_holiday),
          paid_leave_per_month: Number(settings.paid_leave_per_month),
          unpaid_leave_deduction_mode: settings.unpaid_leave_deduction_mode,
          deduction_enabled: Boolean(settings.deduction_enabled),
          default_commission_trigger: settings.default_commission_trigger,
        }),
      });
      showToast('Settings saved! Historical salary snapshots are unaffected.', 'success');
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) return <LoadingState label="Loading settings..." />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings, Backups & Audit Trail"
        subtitle="Configure default salary rules, leave deductions, database backups, and system logs"
        actions={
          <a
            href="/api/admin/backup"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-[#0B1F3A] text-sm font-semibold hover:bg-slate-50"
          >
            <DatabaseBackup className="h-4 w-4" /> Download DB Backup
          </a>
        }
      />

      <Card>
        <h2 className="text-base font-bold text-[#0B1F3A] mb-4">Salary, Attendance &amp; Leave Rules</h2>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <Field label="Business Name">
              <input
                type="text"
                value={settings.business_name}
                onChange={(e) => setSettings({ ...settings, business_name: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Default Monthly Working Days">
              <input
                type="number"
                min={1}
                max={31}
                value={settings.working_days}
                onChange={(e) => setSettings({ ...settings, working_days: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Default Daily Working Hours">
              <input
                type="number"
                min={1}
                max={16}
                step="0.5"
                value={settings.daily_hours}
                onChange={(e) => setSettings({ ...settings, daily_hours: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Office Start Time">
              <input
                type="time"
                value={settings.office_start_time}
                onChange={(e) => setSettings({ ...settings, office_start_time: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Office End Time">
              <input
                type="time"
                value={settings.office_end_time}
                onChange={(e) => setSettings({ ...settings, office_end_time: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Late Arrival Grace Period (mins)">
              <input
                type="number"
                min={0}
                value={settings.grace_minutes}
                onChange={(e) => setSettings({ ...settings, grace_minutes: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Weekly Holiday">
              <select
                value={settings.weekly_holiday}
                onChange={(e) => setSettings({ ...settings, weekly_holiday: e.target.value })}
                className={inputCls}
              >
                <option value={0}>Sunday</option>
                <option value={1}>Monday</option>
                <option value={2}>Tuesday</option>
                <option value={3}>Wednesday</option>
                <option value={4}>Thursday</option>
                <option value={5}>Friday</option>
                <option value={6}>Saturday</option>
              </select>
            </Field>
            <Field label="Paid Leaves / Month">
              <input
                type="number"
                min={0}
                value={settings.paid_leave_per_month}
                onChange={(e) => setSettings({ ...settings, paid_leave_per_month: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Unpaid Leave Deduction">
              <select
                value={settings.unpaid_leave_deduction_mode}
                onChange={(e) => setSettings({ ...settings, unpaid_leave_deduction_mode: e.target.value })}
                className={inputCls}
              >
                <option value="daily_rate">Deduct Daily Salary Rate</option>
                <option value="none">No Deduction</option>
              </select>
            </Field>
            <Field label="Overtime Pay Multiplier">
              <input
                type="number"
                min={0.5}
                max={4}
                step="0.25"
                value={settings.overtime_rate_multiplier}
                onChange={(e) => setSettings({ ...settings, overtime_rate_multiplier: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Default Commission Trigger">
              <select
                value={settings.default_commission_trigger}
                onChange={(e) => setSettings({ ...settings, default_commission_trigger: e.target.value })}
                className={inputCls}
              >
                <option value="confirmed">When Order Confirmed</option>
                <option value="delivered">When Order Delivered</option>
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap gap-4 pt-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.deduction_enabled)}
                onChange={(e) => setSettings({ ...settings, deduction_enabled: e.target.checked })}
                className="h-4 w-4 accent-[#0B1F3A]"
              />
              Enable Missing-Hours Salary Deduction
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.overtime_enabled)}
                onChange={(e) => setSettings({ ...settings, overtime_enabled: e.target.checked })}
                className="h-4 w-4 accent-[#0B1F3A]"
              />
              Enable Overtime Bonus Calculation
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" loading={saving}>
              <Save className="h-4 w-4" /> Save Settings
            </Button>
          </div>
        </form>
      </Card>

      {/* Audit Trail */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#0B1F3A]" />
          <h2 className="text-base font-bold text-[#0B1F3A]">System Audit Trail ({logs.length} recent)</h2>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#0B1F3A] text-white sticky top-0">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{formatDateTime(l.created_at)}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap font-semibold text-[#0B1F3A]">
                    {l.actor_name} <span className="text-[10px] uppercase text-slate-400">({l.actor_role})</span>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                      {l.action}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{l.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
