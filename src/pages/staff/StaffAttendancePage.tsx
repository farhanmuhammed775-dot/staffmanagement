import React, { useCallback, useEffect, useState } from 'react';
import { Clock, MapPin } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDate, formatHours, formatTime } from '../../lib/format';
import { useRealtime } from '../../lib/useRealtime';
import type { AttendanceRecord } from '../../types';
import { Button, Card, EmptyState, LoadingState, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { AttendanceMap } from '../../components/maps/AttendanceMap';

export const StaffAttendancePage: React.FC = () => {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [mapRecord, setMapRecord] = useState<AttendanceRecord | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ records: AttendanceRecord[] }>('/api/staff/attendance');
      setRecords(res.records || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(true, (ev) => {
    if (ev.type.startsWith('attendance.')) load();
  });

  return (
    <div className="space-y-4">
      <PageHeader title="Attendance History" subtitle="Your recorded check-in/out times, hours, and GPS locations" />

      {loading ? (
        <LoadingState />
      ) : records.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Clock className="h-6 w-6" />}
            title="No attendance records yet"
            description="Check in from your dashboard to start logging attendance."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {records.map((r) => (
            <Card key={r.id} padding="p-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-[#0B1F3A]">{formatDate(r.date)}</span>
                    <StatusBadge status={r.status} />
                    {r.is_late === 1 && <StatusBadge status="late" label={`Late ${r.late_minutes}m`} />}
                  </div>
                  <p className="text-xs text-slate-600">
                    In: <strong>{formatTime(r.check_in_time)}</strong> • Out:{' '}
                    <strong>{formatTime(r.check_out_time)}</strong> • Worked:{' '}
                    <strong className="text-[#0B1F3A]">{formatHours(r.total_hours)}</strong>
                    {r.missing_hours > 0 && (
                      <span className="text-rose-600 ml-2">(Missing {r.missing_hours}h)</span>
                    )}
                  </p>
                  {r.correction_reason && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 inline-block">
                      Corrected by Admin: {r.correction_reason}
                    </p>
                  )}
                </div>
                {(r.check_in_lat != null || r.check_out_lat != null) && (
                  <Button size="sm" variant="outline" onClick={() => setMapRecord(r)}>
                    <MapPin className="h-3.5 w-3.5" /> View GPS Map
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(mapRecord)}
        onClose={() => setMapRecord(null)}
        title="Attendance GPS Location"
        subtitle={mapRecord ? formatDate(mapRecord.date) : ''}
        maxWidth="max-w-2xl"
      >
        {mapRecord && <AttendanceMap record={mapRecord} />}
      </Modal>
    </div>
  );
};
