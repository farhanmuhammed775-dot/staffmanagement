import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Send, MessageSquare } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDate, todayInputDate } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import { useRealtime } from '../../lib/useRealtime';
import type { LeaveRequest } from '../../types';
import {
  Button,
  Card,
  EmptyState,
  Field,
  inputCls,
  LoadingState,
  PageHeader,
  StatusBadge,
  textareaCls,
} from '../../components/ui';

export const StaffLeavePage: React.FC = () => {
  const { showToast } = useToast();
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [leaveType, setLeaveType] = useState<LeaveRequest['leave_type']>('Casual Leave');
  const [startDate, setStartDate] = useState(todayInputDate());
  const [endDate, setEndDate] = useState(todayInputDate());
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');

  const loadLeaves = useCallback(async () => {
    try {
      const res = await apiFetch<{ leaves: LeaveRequest[] }>('/api/staff/leaves');
      setLeaves(res.leaves || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('leave.')) loadLeaves();
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/staff/leaves', {
        method: 'POST',
        body: JSON.stringify({
          leave_type: leaveType,
          start_date: startDate,
          end_date: endDate,
          reason: reason.trim(),
          description: description.trim(),
        }),
      });
      showToast('Leave request submitted! Admin has been notified.', 'success');
      setReason('');
      setDescription('');
      await loadLeaves();
    } catch (err: any) {
      showToast(err.message || 'Could not submit leave request', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Raise Leave"
        subtitle="Submit leave requests and view approval statuses & admin responses"
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {/* Form */}
        <Card className="lg:col-span-2 h-fit">
          <h2 className="text-base font-bold text-[#0B1F3A] mb-4 flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-blue-700" /> New Leave Request
          </h2>
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <Field label="Leave Type" required>
              <select
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as any)}
                className={inputCls}
              >
                <option value="Casual Leave">Casual Leave</option>
                <option value="Sick Leave">Sick Leave</option>
                <option value="Emergency Leave">Emergency Leave</option>
                <option value="Unpaid Leave">Unpaid Leave</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start Date" required>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (e.target.value > endDate) setEndDate(e.target.value);
                  }}
                  className={inputCls}
                />
              </Field>
              <Field label="End Date" required>
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <Field label="Reason" required>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={inputCls}
                placeholder="Brief reason for leave"
              />
            </Field>
            <Field label="Optional Description">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={textareaCls}
                placeholder="Additional details or handover note"
              />
            </Field>
            <Button type="submit" fullWidth size="lg" loading={submitting}>
              <Send className="h-4 w-4" /> Submit Leave Request
            </Button>
          </form>
        </Card>

        {/* Leave History */}
        <Card className="lg:col-span-3">
          <h2 className="text-base font-bold text-[#0B1F3A] mb-4">Previous Leave Requests</h2>
          {loading ? (
            <LoadingState label="Loading leave history..." />
          ) : leaves.length === 0 ? (
            <EmptyState
              icon={<CalendarPlus className="h-6 w-6" />}
              title="No leave requests yet"
              description="Submitted requests and admin decisions will appear here."
            />
          ) : (
            <div className="space-y-3">
              {leaves.map((lv) => (
                <div key={lv.id} className="p-4 rounded-xl border border-slate-200 bg-[#F4F7FB]/70 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm text-[#0B1F3A]">
                        {lv.leave_type}{' '}
                        <span className="text-xs font-medium text-slate-500">
                          • {lv.total_days} day{lv.total_days > 1 ? 's' : ''}
                        </span>
                      </p>
                      <p className="text-xs text-slate-600">
                        {formatDate(lv.start_date)} → {formatDate(lv.end_date)}
                      </p>
                    </div>
                    <StatusBadge status={lv.status} />
                  </div>
                  <p className="text-xs text-slate-700">
                    <strong>Reason:</strong> {lv.reason}
                  </p>
                  {lv.description && (
                    <p className="text-xs text-slate-600">{lv.description}</p>
                  )}
                  {lv.admin_response && (
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs flex items-start gap-2">
                      <MessageSquare className="h-3.5 w-3.5 text-blue-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-[#0B1F3A]">Admin Response:</span>{' '}
                        <span className="text-slate-700">{lv.admin_response}</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
