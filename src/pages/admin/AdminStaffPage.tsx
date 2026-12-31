import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, Edit3, Power, Phone, Calendar, Clock } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  commissionLabel,
  formatCurrencyExact,
  formatDate,
  formatHours,
  todayInputDate,
} from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { useToast } from '../../context/ToastContext';
import type { StaffProfile } from '../../types';
import {
  Button,
  Card,
  Field,
  inputCls,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/ui';

export const AdminStaffPage: React.FC = () => {
  const { showToast } = useToast();
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffProfile | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [joiningDate, setJoiningDate] = useState(todayInputDate());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [employmentStatus, setEmploymentStatus] = useState<'active' | 'inactive'>('active');
  const [monthlySalary, setMonthlySalary] = useState('7020');
  const [workingDays, setWorkingDays] = useState('27');
  const [dailyHours, setDailyHours] = useState('6');
  const [officeStart, setOfficeStart] = useState('09:30');
  const [officeEnd, setOfficeEnd] = useState('15:30');
  const [graceMinutes, setGraceMinutes] = useState('15');
  const [commissionType, setCommissionType] = useState<'fixed_per_mattress' | 'fixed_per_order' | 'percentage'>('fixed_per_mattress');
  const [commissionValue, setCommissionValue] = useState('450');
  const [commissionTrigger, setCommissionTrigger] = useState<'confirmed' | 'delivered'>('confirmed');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ staff: StaffProfile[] }>('/api/admin/staff');
      setStaff(res.staff || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('staff.') || ev.type.startsWith('attendance.') || ev.type.startsWith('leave.')) {
      load();
    }
  });

  const openAdd = () => {
    setEditing(null);
    setFullName('');
    setPhone('');
    setAddress('');
    setJoiningDate(todayInputDate());
    setUsername('');
    setPassword('');
    setEmploymentStatus('active');
    setMonthlySalary('7020');
    setWorkingDays('27');
    setDailyHours('6');
    setOfficeStart('09:30');
    setOfficeEnd('15:30');
    setGraceMinutes('15');
    setCommissionType('fixed_per_mattress');
    setCommissionValue('450');
    setCommissionTrigger('confirmed');
    setModalOpen(true);
  };

  const openEdit = (s: StaffProfile) => {
    setEditing(s);
    setFullName(s.full_name);
    setPhone(s.phone);
    setAddress(s.address || '');
    setJoiningDate(s.joining_date);
    setUsername(s.username || '');
    setPassword('');
    setEmploymentStatus(s.employment_status);
    setMonthlySalary(String(s.monthly_salary));
    setWorkingDays(String(s.working_days));
    setDailyHours(String(s.daily_hours));
    setOfficeStart(s.office_start_time || '09:30');
    setOfficeEnd(s.office_end_time || '15:30');
    setGraceMinutes(String(s.grace_minutes ?? 15));
    setCommissionType(s.commission_type);
    setCommissionValue(String(s.commission_value));
    setCommissionTrigger(s.commission_trigger);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: any = {
        full_name: fullName.trim(),
        phone: phone.trim(),
        address: address.trim(),
        joining_date: joiningDate,
        employment_status: employmentStatus,
        monthly_salary: Number(monthlySalary),
        working_days: Number(workingDays),
        daily_hours: Number(dailyHours),
        office_start_time: officeStart,
        office_end_time: officeEnd,
        grace_minutes: Number(graceMinutes),
        commission_type: commissionType,
        commission_value: Number(commissionValue),
        commission_trigger: commissionTrigger,
      };
      if (editing) {
        if (password.trim()) payload.new_password = password.trim();
        await apiFetch(`/api/admin/staff/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast(`Updated ${fullName}`, 'success');
      } else {
        payload.username = username.trim();
        payload.password = password;
        await apiFetch('/api/admin/staff', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`Added staff member ${fullName}!`, 'success');
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      showToast(err.message || 'Could not save staff', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (s: StaffProfile) => {
    const next = s.employment_status === 'active' ? 'inactive' : 'active';
    if (!window.confirm(`${next === 'inactive' ? 'Deactivate' : 'Activate'} ${s.full_name}'s account?`)) return;
    try {
      await apiFetch(`/api/admin/staff/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ employment_status: next }),
      });
      showToast(`${s.full_name} marked ${next}.`, 'info');
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (loading) return <LoadingState label="Loading staff directory..." />;

  const activeCount = staff.filter((s) => s.employment_status === 'active').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff Management"
        subtitle={`${activeCount} active • ${staff.length - activeCount} inactive staff accounts`}
        actions={
          <Button onClick={openAdd}>
            <UserPlus className="h-4 w-4" /> Add Staff Member
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {staff.map((s) => (
          <Card key={s.id} className="flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-11 w-11 rounded-xl bg-[#0B1F3A] text-white flex items-center justify-center font-extrabold text-base shrink-0">
                    {s.full_name[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#0B1F3A] truncate">{s.full_name}</h3>
                    <p className="text-xs font-semibold text-blue-700">
                      {s.staff_code} • @{s.username}
                    </p>
                  </div>
                </div>
                <StatusBadge status={s.employment_status} />
              </div>

              <div className="space-y-1.5 text-xs text-slate-600">
                <p className="flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-slate-400" /> {s.phone}
                </p>
                <p className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" /> Joined {formatDate(s.joining_date)}
                </p>
                <p className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-slate-400" /> Month Hours:{' '}
                  <strong className="text-[#0B1F3A]">{formatHours(s.month_hours)}</strong> • Orders: {s.total_orders}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-[#F4F7FB]">
                  <span className="text-slate-500 block">Salary</span>
                  <strong className="text-[#0B1F3A]">{formatCurrencyExact(s.monthly_salary)}/mo</strong>
                  <span className="block text-[10px] text-slate-500">
                    {s.working_days}d × {s.daily_hours}h
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-blue-50/70">
                  <span className="text-blue-700 block">Commission</span>
                  <strong className="text-[#0B1F3A] text-[11px]">
                    {commissionLabel(s.commission_type, s.commission_value)}
                  </strong>
                  <span className="block text-[10px] text-slate-500">On {s.commission_trigger}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {s.on_leave_today ? (
                  <StatusBadge status="leave" label="On Leave Today" />
                ) : s.today_status ? (
                  <StatusBadge status={s.today_status} label={`Today: ${s.today_status.replace('_', ' ')}`} />
                ) : (
                  <StatusBadge status="draft" label="Not Checked In" />
                )}
                {s.pending_leaves != null && s.pending_leaves > 0 && (
                  <StatusBadge status="pending" label={`${s.pending_leaves} Leave Req`} />
                )}
              </div>
            </div>

            <div className="flex gap-2 pt-3 border-t border-slate-100">
              <Button size="sm" variant="outline" fullWidth onClick={() => openEdit(s)}>
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </Button>
              <Button
                size="sm"
                variant={s.employment_status === 'active' ? 'danger' : 'success'}
                onClick={() => toggleActive(s)}
                title={s.employment_status === 'active' ? 'Deactivate' : 'Activate'}
              >
                <Power className="h-3.5 w-3.5" />
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Staff: ${editing.staff_code}` : 'Add New Staff Member'}
        subtitle={editing ? 'Changes affect future salary calculations only (history preserved)' : 'Staff ID is generated automatically'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Staff Name" required>
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Phone Number" required>
              <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Joining Date" required>
              <input type="date" required value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Employment Status">
              <select value={employmentStatus} onChange={(e) => setEmploymentStatus(e.target.value as any)} className={inputCls}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </Field>
          </div>

          <Field label="Address">
            <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
          </Field>

          <div className="p-3.5 rounded-xl bg-[#F4F7FB] border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Login Username" required={!editing}>
              <input
                type="text"
                required={!editing}
                disabled={Boolean(editing)}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={inputCls}
                placeholder="e.g., karan"
              />
            </Field>
            <Field
              label={editing ? 'Reset Password (optional)' : 'Initial Password'}
              required={!editing}
              hint="Minimum 6 characters"
            >
              <input
                type="password"
                required={!editing}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
                placeholder={editing ? 'Leave blank to keep unchanged' : 'Set login password'}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="Monthly Salary (₹)" required>
              <input type="number" min={0} required value={monthlySalary} onChange={(e) => setMonthlySalary(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Working Days/Mo" required>
              <input type="number" min={1} max={31} required value={workingDays} onChange={(e) => setWorkingDays(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Daily Hours" required>
              <input type="number" min={1} max={16} step="0.5" required value={dailyHours} onChange={(e) => setDailyHours(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Office Start">
              <input type="time" value={officeStart} onChange={(e) => setOfficeStart(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Office End">
              <input type="time" value={officeEnd} onChange={(e) => setOfficeEnd(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Grace (mins)">
              <input type="number" min={0} value={graceMinutes} onChange={(e) => setGraceMinutes(e.target.value)} className={inputCls} />
            </Field>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Commission Type">
              <select value={commissionType} onChange={(e) => setCommissionType(e.target.value as any)} className={inputCls}>
                <option value="fixed_per_mattress">Fixed / Mattress</option>
                <option value="fixed_per_order">Fixed / Order</option>
                <option value="percentage">% of Order Bill</option>
              </select>
            </Field>
            <Field label={commissionType === 'percentage' ? 'Commission (%)' : 'Commission (₹)'}>
              <input type="number" min={0} step="0.01" value={commissionValue} onChange={(e) => setCommissionValue(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Earned When">
              <select value={commissionTrigger} onChange={(e) => setCommissionTrigger(e.target.value as any)} className={inputCls}>
                <option value="confirmed">Order Confirmed</option>
                <option value="delivered">Order Delivered</option>
              </select>
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save Staff Profile' : 'Create Staff Account'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
