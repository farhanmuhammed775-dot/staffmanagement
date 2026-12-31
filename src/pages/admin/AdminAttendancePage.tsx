import React, { useCallback, useEffect, useState } from 'react';
import { MapPin, Edit3, Download, Clock } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { csvDownload, formatDate, formatHours, formatTime } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import { useToast } from '../../context/ToastContext';
import type { AttendanceRecord, StaffProfile } from '../../types';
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
import { AttendanceMap } from '../../components/maps/AttendanceMap';

export const AdminAttendancePage: React.FC = () => {
  const { showToast } = useToast();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [staffFilter, setStaffFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [mapRecord, setMapRecord] = useState<AttendanceRecord | null>(null);
  const [editRecord, setEditRecord] = useState<AttendanceRecord | null>(null);
  const [editInTime, setEditInTime] = useState('');
  const [editOutTime, setEditOutTime] = useState('');
  const [editStatus, setEditStatus] = useState('present');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        ...(staffFilter ? { staff_id: staffFilter } : {}),
        ...(statusFilter !== 'All' ? { status: statusFilter } : {}),
        ...(startDate ? { start_date: startDate } : {}),
        ...(endDate ? { end_date: endDate } : {}),
      });
      const res = await apiFetch<{ records: AttendanceRecord[] }>(`/api/admin/attendance?${qs}`);
      setRecords(res.records || []);
    } finally {
      setLoading(false);
    }
  }, [staffFilter, statusFilter, startDate, endDate]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    apiFetch<{ staff: StaffProfile[] }>('/api/admin/staff')
      .then((res) => setStaffList(res.staff || []))
      .catch(() => {});
  }, []);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('attendance.')) load();
  });

  const toLocalDateTimeInput = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openCorrect = (r: AttendanceRecord) => {
    setEditRecord(r);
    setEditInTime(toLocalDateTimeInput(r.check_in_time));
    setEditOutTime(toLocalDateTimeInput(r.check_out_time));
    setEditStatus(r.status);
    setEditNotes(r.notes || '');
    setEditReason('');
  };

  const handleCorrectSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRecord) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/attendance/${editRecord.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          check_in_time: editInTime ? new Date(editInTime).toISOString() : null,
          check_out_time: editOutTime ? new Date(editOutTime).toISOString() : null,
          status: editStatus,
          notes: editNotes,
          correction_reason: editReason.trim(),
        }),
      });
      showToast('Attendance corrected and logged in audit trail.', 'success');
      setEditRecord(null);
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    csvDownload(
      'attendance-report.csv',
      ['Date', 'Staff ID', 'Staff Name', 'Check-In', 'Check-Out', 'Hours', 'Missing Hrs', 'Status', 'GPS Lat/Lng', 'Correction Reason'],
      records.map((r) => [
        r.date,
        r.staff_code || '',
        r.staff_name || '',
        formatTime(r.check_in_time),
        formatTime(r.check_out_time),
        r.total_hours,
        r.missing_hours,
        r.status,
        r.check_in_lat != null ? `${r.check_in_lat},${r.check_in_lng}` : 'N/A',
        r.correction_reason || '',
      ])
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance Management"
        subtitle="Real-time staff check-ins, GPS map verification, and audited corrections"
        actions={
          <Button variant="outline" onClick={exportCsv}>
            <Download className="h-4 w-4" /> Export Report
          </Button>
        }
      />

      <Card padding="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className={inputCls}>
            <option value="">All Staff</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>{s.full_name} ({s.staff_code})</option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
            <option value="All">All Statuses</option>
            <option value="checked_in">Checked In (Live)</option>
            <option value="present">Present</option>
            <option value="half_day">Half Day</option>
            <option value="absent">Absent</option>
            <option value="leave">Leave</option>
          </select>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
        </div>
      </Card>

      {loading ? (
        <LoadingState label="Loading attendance logs..." />
      ) : records.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Clock className="h-6 w-6" />}
            title="No attendance records found"
            description="Adjust filters or wait for staff to check in."
          />
        </Card>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="lg:hidden space-y-3">
            {records.map((r) => (
              <Card key={r.id} padding="p-4" className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-sm text-[#0B1F3A]">{r.staff_name}</p>
                    <p className="text-xs text-slate-500">{formatDate(r.date)} • {r.staff_code}</p>
                  </div>
                  <StatusBadge status={r.status} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs text-center bg-[#F4F7FB] rounded-xl p-2">
                  <div><span className="text-slate-500 block">In</span><strong>{formatTime(r.check_in_time)}</strong></div>
                  <div><span className="text-slate-500 block">Out</span><strong>{formatTime(r.check_out_time)}</strong></div>
                  <div><span className="text-slate-500 block">Hours</span><strong className="text-[#0B1F3A]">{formatHours(r.total_hours)}</strong></div>
                </div>
                {r.correction_reason && (
                  <p className="text-[11px] bg-amber-50 text-amber-800 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Correction: {r.correction_reason}
                  </p>
                )}
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" fullWidth onClick={() => setMapRecord(r)}>
                    <MapPin className="h-3.5 w-3.5" /> GPS Map
                  </Button>
                  <Button size="sm" variant="outline" fullWidth onClick={() => openCorrect(r)}>
                    <Edit3 className="h-3.5 w-3.5" /> Correct
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop Table */}
          <Card padding="p-0" className="hidden lg:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#0B1F3A] text-white uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Staff</th>
                    <th className="px-4 py-3">Check-In</th>
                    <th className="px-4 py-3">Check-Out</th>
                    <th className="px-4 py-3">Hours</th>
                    <th className="px-4 py-3">GPS</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Notes / Audit</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-[#0B1F3A] whitespace-nowrap">{formatDate(r.date)}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0B1F3A]">{r.staff_name}</p>
                        <p className="text-[11px] text-slate-500">{r.staff_code}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatTime(r.check_in_time)}
                        {r.is_late === 1 && <span className="ml-1 text-[10px] font-bold text-amber-700">(+{r.late_minutes}m)</span>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatTime(r.check_out_time)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <strong className="text-[#0B1F3A]">{formatHours(r.total_hours)}</strong>
                        {r.missing_hours > 0 && (
                          <span className="block text-[10px] text-rose-600">-{r.missing_hours}h short</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {(r.check_in_lat != null || r.check_out_lat != null) ? (
                          <button
                            type="button"
                            onClick={() => setMapRecord(r)}
                            className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline cursor-pointer"
                          >
                            <MapPin className="h-3.5 w-3.5" /> View Map
                          </button>
                        ) : (
                          <span className="text-slate-400">No GPS</span>
                        )}
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                      <td className="px-4 py-3 max-w-[190px] truncate text-slate-600" title={r.correction_reason || r.notes}>
                        {r.correction_reason ? `Audit: ${r.correction_reason}` : r.notes || '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => openCorrect(r)}>
                          <Edit3 className="h-3.5 w-3.5" /> Correct
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Map Viewer Modal */}
      <Modal
        open={Boolean(mapRecord)}
        onClose={() => setMapRecord(null)}
        title={`GPS Verification — ${mapRecord?.staff_name || ''}`}
        subtitle={mapRecord ? formatDate(mapRecord.date) : ''}
        maxWidth="max-w-2xl"
      >
        {mapRecord && <AttendanceMap record={mapRecord} />}
      </Modal>

      {/* Audited Attendance Correction Modal */}
      <Modal
        open={Boolean(editRecord)}
        onClose={() => setEditRecord(null)}
        title={`Correct Attendance — ${editRecord?.staff_name || ''}`}
        subtitle={editRecord ? `${formatDate(editRecord.date)} • Logged permanently in audit trail` : ''}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCorrectSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Check-In Date & Time">
              <input type="datetime-local" value={editInTime} onChange={(e) => setEditInTime(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Check-Out Date & Time">
              <input type="datetime-local" value={editOutTime} onChange={(e) => setEditOutTime(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Status Override">
            <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className={inputCls}>
              <option value="present">Present</option>
              <option value="half_day">Half Day</option>
              <option value="absent">Absent</option>
              <option value="leave">Leave</option>
              <option value="holiday">Holiday</option>
              <option value="checked_in">Checked In</option>
            </select>
          </Field>
          <Field label="Notes">
            <input type="text" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Reason for Correction (Required for Audit Trail)" required>
            <textarea
              required
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              className={textareaCls}
              placeholder="Explain why this attendance record is being adjusted..."
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditRecord(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Audited Correction</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
