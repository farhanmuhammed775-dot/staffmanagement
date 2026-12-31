import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, XCircle } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { useToast } from '../../context/ToastContext';
import type { LeaveRequest } from '../../types';
import {
  Button,
  Card,
  EmptyState,
  Field,
  inputCls,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
  textareaCls,
} from '../../components/ui';

export const AdminLeavePage: React.FC = () => {
  const { showToast } = useToast();
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');

  const [reviewing, setReviewing] = useState<LeaveRequest | null>(null);
  const [decision, setDecision] = useState<'Approved' | 'Rejected'>('Approved');
  const [isPaid, setIsPaid] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const qs = statusFilter !== 'All' ? `?status=${statusFilter}` : '';
      const res = await apiFetch<{ leaves: LeaveRequest[] }>(`/api/admin/leaves${qs}`);
      setLeaves(res.leaves || []);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('leave.')) load();
  });

  const openDecision = (lv: LeaveRequest, d: 'Approved' | 'Rejected') => {
    setReviewing(lv);
    setDecision(d);
    setIsPaid(d === 'Approved' && lv.leave_type !== 'Unpaid Leave');
    setResponseText(lv.admin_response || '');
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewing) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/leaves/${reviewing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: decision,
          is_paid: isPaid,
          admin_response: responseText.trim(),
        }),
      });
      showToast(`Leave request ${decision.toLowerCase()}. Staff notified.`, 'success');
      setReviewing(null);
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Leave Management"
        subtitle="Review, approve, or reject staff leave requests with instant notification"
        actions={
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} w-auto min-w-[140px]`}>
            <option value="All">All Requests</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        }
      />

      {loading ? (
        <LoadingState label="Loading leave requests..." />
      ) : leaves.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarClock className="h-6 w-6" />}
            title="No leave requests"
            description="Staff leave requests will appear here in real time."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {leaves.map((lv) => (
            <Card key={lv.id} padding="p-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-base text-[#0B1F3A]">{lv.staff_name}</span>
                    <span className="text-xs font-semibold text-blue-700">{lv.staff_code}</span>
                    <StatusBadge status={lv.status} />
                    {lv.status === 'Approved' && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${lv.is_paid ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                        {lv.is_paid ? 'Paid Leave' : 'Unpaid Leave'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-slate-700">
                    {lv.leave_type} • {formatDate(lv.start_date)} → {formatDate(lv.end_date)} ({lv.total_days} day{lv.total_days > 1 ? 's' : ''})
                  </p>
                  <p className="text-xs text-slate-600"><strong>Reason:</strong> {lv.reason}</p>
                  {lv.description && <p className="text-xs text-slate-500">{lv.description}</p>}
                  {lv.admin_response && (
                    <p className="text-xs bg-[#F4F7FB] border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700">
                      <strong>Admin Response:</strong> {lv.admin_response}
                    </p>
                  )}
                </div>

                {lv.status === 'Pending' && (
                  <div className="flex gap-2 shrink-0">
                    <Button size="sm" variant="success" onClick={() => openDecision(lv, 'Approved')}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => openDecision(lv, 'Rejected')}>
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(reviewing)}
        onClose={() => setReviewing(null)}
        title={`${decision === 'Approved' ? 'Approve' : 'Reject'} Leave Request`}
        subtitle={reviewing ? `${reviewing.staff_name} • ${formatDate(reviewing.start_date)} to ${formatDate(reviewing.end_date)}` : ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirm} className="space-y-4">
          {decision === 'Approved' && (
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-blue-50 border border-blue-200 cursor-pointer text-xs font-semibold text-[#0B1F3A]">
              <input
                type="checkbox"
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
                className="h-4 w-4 accent-[#0B1F3A]"
              />
              Mark as Paid Leave (no daily salary deduction)
            </label>
          )}
          <Field label="Admin Response (visible to staff)">
            <textarea
              value={responseText}
              onChange={(e) => setResponseText(e.target.value)}
              className={textareaCls}
              placeholder={decision === 'Approved' ? 'e.g., Approved. Have a good rest.' : 'e.g., Unable to approve due to showroom schedule.'}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReviewing(null)}>Cancel</Button>
            <Button type="submit" variant={decision === 'Approved' ? 'success' : 'danger'} loading={saving}>
              Confirm {decision}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
