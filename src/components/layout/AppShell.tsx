import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  BedDouble,
  LogOut,
  Menu,
  X,
  Wifi,
  WifiOff,
  ChevronRight,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiFetch } from '../../lib/api';
import { Button, Field, inputCls, Modal } from '../ui';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  end?: boolean;
}

interface AppShellProps {
  portalLabel: string;
  navItems: NavItem[];
  mobilePrimaryItems: NavItem[]; // first 3 shown + "More" button on bottom bar
  liveConnected?: boolean;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  portalLabel,
  navItems,
  mobilePrimaryItems,
  liveConnected = true,
  children,
}) => {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [moreOpen, setMoreOpen] = useState(false);
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const handleLogout = async () => {
    const dest = user?.role === 'admin' ? '/admin/login' : '/staff/login';
    await logout();
    showToast('Signed out securely.', 'info');
    navigate(dest);
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      });
      showToast('Password updated successfully.', 'success');
      setPwOpen(false);
      setCurPw('');
      setNewPw('');
    } catch (err: any) {
      showToast(err.message || 'Could not update password', 'error');
    } finally {
      setSavingPw(false);
    }
  };

  const renderBrand = () => (
    <div className="flex items-center gap-2.5">
      <div className="h-9 w-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
        <BedDouble className="h-5 w-5 text-white" />
      </div>
      <div className="min-w-0 leading-tight">
        <p className="font-extrabold text-white text-sm tracking-tight truncate">SleepCore</p>
        <p className="text-[10px] font-medium text-blue-200 uppercase tracking-wider truncate">
          {portalLabel}
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] text-slate-900 overflow-x-hidden">
      {/* Desktop Fixed Navy Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-[#0B1F3A] text-white z-30 border-r border-white/10">
        <div className="px-5 py-5 border-b border-white/10">{renderBrand()}</div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors min-h-[44px] ${
                  isActive
                    ? 'bg-white text-[#0B1F3A] font-semibold shadow-sm'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <span className="shrink-0">{item.icon}</span>
              <span className="truncate flex-1">{item.label}</span>
              {item.badge != null && item.badge > 0 && (
                <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-400 text-[#0B1F3A]">
                  {item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="p-3.5 border-t border-white/10 space-y-2.5">
          <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white/5 text-[11px]">
            <span className="flex items-center gap-1.5 text-blue-100">
              {liveConnected ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              )}
              {liveConnected ? 'Live Sync Active' : 'Reconnecting...'}
            </span>
          </div>
          <div className="flex items-center gap-2.5 px-2.5">
            <div className="h-9 w-9 rounded-full bg-[#1E4B87] flex items-center justify-center font-bold text-sm shrink-0">
              {user?.full_name?.[0]?.toUpperCase() || 'U'}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-sm font-semibold text-white truncate">{user?.full_name}</p>
              <p className="text-[11px] text-blue-200 truncate">
                {user?.staff_code || user?.username}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setPwOpen(true)}
              className="flex items-center justify-center gap-1.5 min-h-[38px] rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center justify-center gap-1.5 min-h-[38px] rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-medium text-rose-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Mobile/Tablet Sticky Top Bar */}
        <header className="lg:hidden sticky top-0 z-30 bg-[#0B1F3A] text-white px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-md">
          <button
            type="button"
            onClick={() => setSidebarDrawerOpen(true)}
            className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center text-white shrink-0"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex-1 min-w-0 flex justify-center">{renderBrand()}</div>
          <div
            className="h-10 px-2.5 rounded-xl bg-white/10 flex items-center gap-1 text-[11px] font-medium shrink-0"
            title={liveConnected ? 'Real-time sync connected' : 'Reconnecting'}
          >
            {liveConnected ? (
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            ) : (
              <span className="h-2 w-2 rounded-full bg-amber-400" />
            )}
            <span className="hidden sm:inline">{liveConnected ? 'Live' : 'Sync'}</span>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3.5 sm:px-5 lg:px-7 py-4 sm:py-6 pb-24 lg:pb-8 min-w-0">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-[0_-4px_20px_rgba(11,31,58,0.08)] safe-bottom">
        <div className="grid grid-cols-4 h-16">
          {mobilePrimaryItems.slice(0, 3).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMoreOpen(false)}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors min-h-[48px] ${
                  isActive ? 'text-[#0B1F3A]' : 'text-slate-400 hover:text-slate-600'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#0B1F3A]" />
                  )}
                  <span className="shrink-0">{item.icon}</span>
                  <span className="truncate max-w-[74px]">{item.label}</span>
                  {item.badge != null && item.badge > 0 && (
                    <span className="absolute top-1.5 right-[22%] h-4 min-w-[16px] px-1 rounded-full bg-amber-400 text-[#0B1F3A] text-[10px] font-bold flex items-center justify-center">
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold min-h-[48px] cursor-pointer ${
              moreOpen ? 'text-[#0B1F3A]' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Action Sheet */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#071426]/55 backdrop-blur-[2px] flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-4 pb-6 safe-bottom max-h-[82vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#0B1F3A] truncate">{user?.full_name}</p>
                <p className="text-xs text-slate-500">{user?.staff_code || user?.username} • {portalLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="h-9 w-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMoreOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold min-h-[48px] ${
                      isActive ? 'bg-[#0B1F3A] text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  {item.icon}
                  <span className="flex-1">{item.label}</span>
                  {item.badge != null && item.badge > 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-400 text-[#0B1F3A]">
                      {item.badge}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 opacity-50" />
                </NavLink>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-slate-200">
              <Button variant="outline" onClick={() => { setMoreOpen(false); setPwOpen(true); }}>
                <Lock className="h-4 w-4" /> Password
              </Button>
              <Button variant="danger" onClick={handleLogout}>
                <LogOut className="h-4 w-4" /> Sign Out
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Collapsible Sidebar Drawer */}
      {sidebarDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#071426]/60 backdrop-blur-[2px] flex"
          onClick={() => setSidebarDrawerOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] h-full bg-[#0B1F3A] text-white flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between">
              {renderBrand()}
              <button
                type="button"
                onClick={() => setSidebarDrawerOpen(false)}
                className="h-9 w-9 rounded-lg bg-white/10 flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setSidebarDrawerOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium min-h-[46px] ${
                      isActive ? 'bg-white text-[#0B1F3A] font-semibold' : 'text-blue-100 hover:bg-white/10'
                    }`
                  }
                >
                  {item.icon}
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.badge != null && item.badge > 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-400 text-[#0B1F3A]">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              ))}
            </nav>
            <div className="p-3.5 border-t border-white/10 space-y-2">
              <Button
                variant="outline"
                fullWidth
                onClick={() => { setSidebarDrawerOpen(false); setPwOpen(true); }}
                className="!bg-white/10 !text-white !border-white/20 hover:!bg-white/20"
              >
                <Lock className="h-4 w-4" /> Change Password
              </Button>
              <Button variant="danger" fullWidth onClick={handleLogout}>
                <LogOut className="h-4 w-4" /> Sign Out
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      <Modal open={pwOpen} onClose={() => setPwOpen(false)} title="Change Password" maxWidth="max-w-md">
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <Field label="Current Password" required>
            <input
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              className={inputCls}
              placeholder="Enter current password"
            />
          </Field>
          <Field label="New Password" required hint="Minimum 6 characters">
            <input
              type="password"
              required
              minLength={6}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className={inputCls}
              placeholder="Enter new password"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPwOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingPw}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
