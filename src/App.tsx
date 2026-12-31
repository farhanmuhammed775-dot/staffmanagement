import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingBag,
  UserCircle,
  CalendarPlus,
  Clock,
  BarChart3,
  Users,
  CalendarClock,
  BadgeIndianRupee,
  Award,
  TrendingUp,
  Package,
  Settings,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { useRealtime } from './lib/useRealtime';
import { apiFetch } from './lib/api';
import { AppShell, type NavItem } from './components/layout/AppShell';
import { LoadingState } from './components/ui';

import { LandingPage } from './pages/LandingPage';
import { StaffLoginPage } from './pages/auth/StaffLoginPage';
import { AdminLoginPage } from './pages/auth/AdminLoginPage';

import { StaffDashboardPage } from './pages/staff/StaffDashboardPage';
import { StaffOrdersPage } from './pages/staff/StaffOrdersPage';
import { StaffProfilePage } from './pages/staff/StaffProfilePage';
import { StaffLeavePage } from './pages/staff/StaffLeavePage';
import { StaffAttendancePage } from './pages/staff/StaffAttendancePage';

import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminOrdersPage } from './pages/admin/AdminOrdersPage';
import { AdminOrderAnalysisPage } from './pages/admin/AdminOrderAnalysisPage';
import { AdminStaffPage } from './pages/admin/AdminStaffPage';
import { AdminAttendancePage } from './pages/admin/AdminAttendancePage';
import { AdminLeavePage } from './pages/admin/AdminLeavePage';
import { AdminSalaryPage } from './pages/admin/AdminSalaryPage';
import { AdminCommissionsPage } from './pages/admin/AdminCommissionsPage';
import { AdminProfitPage } from './pages/admin/AdminProfitPage';
import { AdminCatalogPage } from './pages/admin/AdminCatalogPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';

const StaffLayout: React.FC = () => {
  const { user, loading } = useAuth();
  const { showToast } = useToast();

  const { connected } = useRealtime(Boolean(user && user.role === 'staff'), (ev) => {
    if (ev.message && ['order.updated', 'leave.updated', 'salary.updated', 'commission.updated'].includes(ev.type)) {
      showToast(ev.message, 'info');
    }
  });

  if (loading) return <LoadingState label="Verifying session..." />;
  if (!user || user.role !== 'staff') return <Navigate to="/staff/login" replace />;

  const navItems: NavItem[] = [
    { to: '/staff', end: true, label: 'Dashboard', icon: <LayoutDashboard className="h-5 w-5" /> },
    { to: '/staff/orders', label: 'Orders', icon: <ShoppingBag className="h-5 w-5" /> },
    { to: '/staff/profile', label: 'Profile', icon: <UserCircle className="h-5 w-5" /> },
    { to: '/staff/attendance', label: 'Attendance', icon: <Clock className="h-5 w-5" /> },
    { to: '/staff/leave', label: 'Raise Leave', icon: <CalendarPlus className="h-5 w-5" /> },
  ];

  // Mobile bottom navigation explicitly matches prompt: Dashboard, Orders, Profile, More
  const mobilePrimary: NavItem[] = navItems.slice(0, 3);

  return (
    <AppShell portalLabel="Staff Portal" navItems={navItems} mobilePrimaryItems={mobilePrimary} liveConnected={connected}>
      <Routes>
        <Route index element={<StaffDashboardPage />} />
        <Route path="orders" element={<StaffOrdersPage />} />
        <Route path="profile" element={<StaffProfilePage />} />
        <Route path="attendance" element={<StaffAttendancePage />} />
        <Route path="leave" element={<StaffLeavePage />} />
        <Route path="*" element={<Navigate to="/staff" replace />} />
      </Routes>
    </AppShell>
  );
};

const AdminLayout: React.FC = () => {
  const { user, loading } = useAuth();
  const { showToast } = useToast();
  const [pendingLeaves, setPendingLeaves] = useState(0);

  const refreshBadges = async () => {
    try {
      const res = await apiFetch('/api/admin/dashboard?range=today');
      setPendingLeaves(res.workforce?.pending_leaves || 0);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') refreshBadges();
  }, [user]);

  const { connected } = useRealtime(Boolean(user && user.role === 'admin'), (ev) => {
    if (ev.message && ['order.created', 'attendance.updated', 'leave.created'].includes(ev.type)) {
      showToast(ev.message, 'info');
    }
    if (ev.type.startsWith('leave.')) refreshBadges();
  });

  if (loading) return <LoadingState label="Verifying admin access..." />;
  if (!user || user.role !== 'admin') return <Navigate to="/admin/login" replace />;

  const navItems: NavItem[] = [
    { to: '/admin', end: true, label: 'Dashboard', icon: <LayoutDashboard className="h-5 w-5" /> },
    { to: '/admin/orders', label: 'Orders', icon: <ShoppingBag className="h-5 w-5" /> },
    { to: '/admin/analysis', label: 'Order Analysis', icon: <BarChart3 className="h-5 w-5" /> },
    { to: '/admin/staff', label: 'Staff', icon: <Users className="h-5 w-5" /> },
    { to: '/admin/attendance', label: 'Attendance & GPS', icon: <Clock className="h-5 w-5" /> },
    { to: '/admin/leave', label: 'Leave Requests', icon: <CalendarClock className="h-5 w-5" />, badge: pendingLeaves },
    { to: '/admin/salary', label: 'Salary Payroll', icon: <BadgeIndianRupee className="h-5 w-5" /> },
    { to: '/admin/commissions', label: 'Commissions', icon: <Award className="h-5 w-5" /> },
    { to: '/admin/profit', label: 'Profit & Expenses', icon: <TrendingUp className="h-5 w-5" /> },
    { to: '/admin/catalog', label: 'Products & Costs', icon: <Package className="h-5 w-5" /> },
    { to: '/admin/settings', label: 'Settings & Audit', icon: <Settings className="h-5 w-5" /> },
  ];

  const mobilePrimary: NavItem[] = [navItems[0], navItems[1], navItems[3]];

  return (
    <AppShell portalLabel="Admin Portal" navItems={navItems} mobilePrimaryItems={mobilePrimary} liveConnected={connected}>
      <Routes>
        <Route index element={<AdminDashboardPage />} />
        <Route path="orders" element={<AdminOrdersPage />} />
        <Route path="analysis" element={<AdminOrderAnalysisPage />} />
        <Route path="staff" element={<AdminStaffPage />} />
        <Route path="attendance" element={<AdminAttendancePage />} />
        <Route path="leave" element={<AdminLeavePage />} />
        <Route path="salary" element={<AdminSalaryPage />} />
        <Route path="commissions" element={<AdminCommissionsPage />} />
        <Route path="profit" element={<AdminProfitPage />} />
        <Route path="catalog" element={<AdminCatalogPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </AppShell>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/staff/login" element={<StaffLoginPage />} />
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/staff/*" element={<StaffLayout />} />
            <Route path="/admin/*" element={<AdminLayout />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
