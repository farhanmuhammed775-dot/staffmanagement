import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LogIn,
  LogOut,
  MapPin,
  UserCircle,
  ShoppingBag,
  CalendarPlus,
  CheckCircle2,
  IndianRupee,
  Wallet,
  Clock,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { formatCurrencyExact, formatDate, formatHours, formatTime } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import { useRealtime } from '../../lib/useRealtime';
import { Button, Card, LoadingState, StatCard, StatusBadge } from '../../components/ui';
import { OrderFormModal } from '../../components/orders/OrderFormModal';

interface GpsCoords {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
}

function requestGpsPosition(): Promise<{ coords: GpsCoords; warning?: string }> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({
        coords: { latitude: null, longitude: null, accuracy: null },
        warning: 'GPS/Location is not supported on this browser or device.',
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          coords: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          },
        });
      },
      (err) => {
        let warning = 'Could not obtain GPS location.';
        if (err.code === err.PERMISSION_DENIED) {
          warning =
            'Location permission was denied. Please enable GPS/Location access in your browser settings to record your exact check-in location.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          warning = 'GPS position is currently unavailable. Check device location services.';
        } else if (err.code === err.TIMEOUT) {
          warning = 'GPS location request timed out. Please try again in an open area.';
        }
        resolve({
          coords: { latitude: null, longitude: null, accuracy: null },
          warning,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
    );
  });
}

export const StaffDashboardPage: React.FC = () => {
  const { showToast } = useToast();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [gpsWarning, setGpsWarning] = useState('');
  const [orderModalOpen, setOrderModalOpen] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiFetch('/api/staff/dashboard');
      setData(res);
    } catch (err: any) {
      showToast(err.message || 'Could not load dashboard', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useRealtime(true, (ev) => {
    if (
      ev.type.startsWith('order.') ||
      ev.type.startsWith('attendance.') ||
      ev.type.startsWith('leave.') ||
      ev.type.startsWith('salary.') ||
      ev.type.startsWith('commission.')
    ) {
      loadDashboard();
    }
  });

  const handleCheckIn = async () => {
    setGpsWarning('');
    setCheckingIn(true);
    try {
      const { coords, warning } = await requestGpsPosition();
      if (warning) {
        setGpsWarning(warning);
        showToast(warning, 'info');
      }
      await apiFetch('/api/staff/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify(coords),
      });
      showToast(
        coords.latitude != null
          ? `Checked in with GPS (±${Math.round(coords.accuracy || 0)}m accuracy)!`
          : 'Checked in (without GPS coordinates).',
        'success'
      );
      await loadDashboard();
    } catch (err: any) {
      showToast(err.message || 'Check-in failed', 'error');
    } finally {
      setCheckingIn(false);
    }
  };

  const handleCheckOut = async () => {
    setGpsWarning('');
    setCheckingOut(true);
    try {
      const { coords, warning } = await requestGpsPosition();
      if (warning) {
        setGpsWarning(warning);
      }
      const res = await apiFetch('/api/staff/attendance/check-out', {
        method: 'POST',
        body: JSON.stringify(coords),
      });
      showToast(
        `Checked out! Total working time: ${formatHours(res.attendance?.total_hours)}.`,
        'success'
      );
      await loadDashboard();
    } catch (err: any) {
      showToast(err.message || 'Check-out failed', 'error');
    } finally {
      setCheckingOut(false);
    }
  };

  if (loading || !data) return <LoadingState label="Loading your dashboard..." />;

  const { staff, attendance, summary, performance_chart, recent_orders } = data;
  const isCheckedIn = Boolean(attendance?.is_checked_in);
  const openSession = attendance?.open_session;
  const todayRec = attendance?.today_record;

  return (
    <div className="space-y-5">
      {/* Navy Welcome & Attendance Action Card */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B1F3A] via-[#0F2A4D] to-[#163A6B] text-white p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-blue-100 mb-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  isCheckedIn ? 'bg-emerald-400 animate-pulse' : 'bg-slate-300'
                }`}
              />
              {isCheckedIn
                ? `Checked In since ${formatTime(openSession?.check_in_time)}`
                : todayRec?.check_out_time
                  ? `Shift Completed (${formatHours(todayRec.total_hours)})`
                  : 'Not Checked In Yet'}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Welcome, {staff.full_name}
            </h1>
            <p className="text-xs sm:text-sm text-blue-200 mt-1">
              Staff ID: <strong className="text-white">{staff.staff_code}</strong> • Daily Target:{' '}
              {staff.daily_hours} hrs
            </p>
          </div>

          {/* Primary Attendance Buttons */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 shrink-0">
            <Button
              variant="success"
              size="lg"
              loading={checkingIn}
              disabled={isCheckedIn}
              onClick={handleCheckIn}
              className="!bg-emerald-500 hover:!bg-emerald-600 disabled:!bg-white/15 disabled:!text-white/50"
            >
              <LogIn className="h-4.5 w-4.5" />
              Log In
            </Button>
            <Button
              variant="danger"
              size="lg"
              loading={checkingOut}
              disabled={!isCheckedIn}
              onClick={handleCheckOut}
              className="disabled:!bg-white/15 disabled:!text-white/50"
            >
              <LogOut className="h-4.5 w-4.5" />
              Log Out
            </Button>
          </div>
        </div>

        {/* GPS status notice */}
        {gpsWarning && (
          <div className="mt-4 flex items-start gap-2.5 p-3 rounded-xl bg-amber-400/20 border border-amber-300/40 text-xs text-amber-100">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
            <span>{gpsWarning}</span>
          </div>
        )}

        {/* Quick Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-5 pt-5 border-t border-white/15">
          <button
            type="button"
            onClick={() => setOrderModalOpen(true)}
            className="flex items-center justify-center gap-2 min-h-[46px] px-3 rounded-xl bg-white text-[#0B1F3A] font-bold text-xs sm:text-sm hover:bg-blue-50 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" /> New Order
          </button>
          <Link
            to="/staff/orders"
            className="flex items-center justify-center gap-2 min-h-[46px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs sm:text-sm transition-colors"
          >
            <ShoppingBag className="h-4 w-4" /> Orders
          </Link>
          <Link
            to="/staff/profile"
            className="flex items-center justify-center gap-2 min-h-[46px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs sm:text-sm transition-colors"
          >
            <UserCircle className="h-4 w-4" /> My Profile
          </Link>
          <Link
            to="/staff/leave"
            className="flex items-center justify-center gap-2 min-h-[46px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs sm:text-sm transition-colors"
          >
            <CalendarPlus className="h-4 w-4" /> Raise Leave
          </Link>
        </div>
      </section>

      {/* Monthly Overview Cards (2 columns on mobile, 4 on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          title="Total Orders"
          value={summary.total_orders}
          subtitle={`${summary.pending_orders} pending`}
          icon={<ShoppingBag className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Confirmed Orders"
          value={summary.confirmed_orders}
          subtitle={`${summary.delivered_orders} delivered`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="emerald"
        />
        <StatCard
          title="Monthly Commission"
          value={formatCurrencyExact(summary.monthly_commission)}
          subtitle={`Trigger: ${staff.commission_trigger}`}
          icon={<IndianRupee className="h-5 w-5" />}
          accent="blue"
        />
        <StatCard
          title="Total Earnings"
          value={formatCurrencyExact(summary.total_earnings)}
          subtitle={
            summary.attendance_deduction > 0
              ? `Incl. -${formatCurrencyExact(summary.attendance_deduction)} ded.`
              : 'Salary + commission'
          }
          icon={<Wallet className="h-5 w-5" />}
          accent="indigo"
        />
      </div>

      {/* Today Attendance GPS Detail + Performance Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Monthly Performance Chart */}
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#0B1F3A]">Monthly Performance</h2>
              <p className="text-xs text-slate-500">Orders submitted &amp; confirmed over the last 6 months</p>
            </div>
          </div>
          <div className="h-60 sm:h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={performance_chart} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #CBD5E1',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="orders" name="Total Orders" fill="#0B1F3A" radius={[6, 6, 0, 0]} />
                <Bar dataKey="confirmed" name="Confirmed" fill="#2563EB" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Attendance Today Summary Card */}
        <Card className="flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-[#0B1F3A]">Today&apos;s Attendance</h2>
              <Link to="/staff/attendance" className="text-xs font-semibold text-blue-700 hover:underline">
                History
              </Link>
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between p-3 rounded-xl bg-[#F4F7FB]">
                <span className="text-slate-600 flex items-center gap-2 text-xs font-semibold">
                  <LogIn className="h-4 w-4 text-emerald-600" /> Check-In Time
                </span>
                <span className="font-bold text-[#0B1F3A]">
                  {formatTime(openSession?.check_in_time || todayRec?.check_in_time)}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-[#F4F7FB]">
                <span className="text-slate-600 flex items-center gap-2 text-xs font-semibold">
                  <LogOut className="h-4 w-4 text-rose-600" /> Check-Out Time
                </span>
                <span className="font-bold text-[#0B1F3A]">
                  {formatTime(todayRec?.check_out_time)}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-[#F4F7FB]">
                <span className="text-slate-600 flex items-center gap-2 text-xs font-semibold">
                  <Clock className="h-4 w-4 text-blue-600" /> Hours Logged
                </span>
                <span className="font-bold text-[#0B1F3A]">
                  {formatHours(todayRec?.total_hours)}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-[#F4F7FB]">
                <span className="text-slate-600 flex items-center gap-2 text-xs font-semibold">
                  <MapPin className="h-4 w-4 text-indigo-600" /> GPS Status
                </span>
                <span className="text-xs font-bold text-[#0B1F3A]">
                  {(openSession?.check_in_lat ?? todayRec?.check_in_lat) != null
                    ? `Recorded (±${Math.round(openSession?.check_in_accuracy ?? todayRec?.check_in_accuracy ?? 0)}m)`
                    : 'Not captured'}
                </span>
              </div>
            </div>
          </div>
          {summary.pending_leaves > 0 && (
            <Link
              to="/staff/leave"
              className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 text-center"
            >
              You have {summary.pending_leaves} pending leave request(s) awaiting review.
            </Link>
          )}
        </Card>
      </div>

      {/* Recent Orders */}
      <Card>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-[#0B1F3A]">Recent Orders</h2>
          <Link to="/staff/orders" className="text-xs font-semibold text-blue-700 hover:underline">
            View All →
          </Link>
        </div>
        {recent_orders.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">
            You haven&apos;t submitted any orders yet. Tap &ldquo;New Order&rdquo; to create your first order.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {recent_orders.map((o: any) => (
              <div key={o.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0B1F3A] truncate">
                    {o.customer_name}{' '}
                    <span className="text-xs font-medium text-slate-400 ml-1">{o.order_code}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDate(o.order_date)} • Balance: {formatCurrencyExact(o.remaining_balance)}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-sm font-extrabold text-[#0B1F3A]">
                    {formatCurrencyExact(o.total_bill)}
                  </span>
                  <StatusBadge status={o.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <OrderFormModal
        open={orderModalOpen}
        onClose={() => setOrderModalOpen(false)}
        onSaved={() => loadDashboard()}
      />
    </div>
  );
};
