import React from 'react';
import { Loader2, X } from 'lucide-react';

// ── Button ───────────────────────────────────────────────────
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'success' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  ...rest
}) => {
  const base =
    'inline-flex items-center justify-center gap-2 font-semibold rounded-xl transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.99] cursor-pointer';
  const variants: Record<string, string> = {
    primary: 'bg-[#0B1F3A] text-white hover:bg-[#163A6B] focus:ring-[#163A6B]',
    secondary: 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF] focus:ring-[#2563EB]',
    outline: 'bg-white text-[#0B1F3A] border border-slate-300 hover:bg-slate-50 focus:ring-[#163A6B]',
    danger: 'bg-rose-600 text-white hover:bg-rose-700 focus:ring-rose-500',
    success: 'bg-emerald-600 text-white hover:bg-emerald-700 focus:ring-emerald-500',
    ghost: 'bg-transparent text-slate-700 hover:bg-slate-100 focus:ring-slate-300',
  };
  const sizes: Record<string, string> = {
    sm: 'min-h-[38px] px-3 py-1.5 text-xs',
    md: 'min-h-[44px] px-4 py-2.5 text-sm',
    lg: 'min-h-[48px] px-5 py-3 text-sm sm:text-base',
  };

  return (
    <button
      disabled={disabled || loading}
      className={`${base} ${variants[variant]} ${sizes[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
};

// ── Card ─────────────────────────────────────────────────────
export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  padding?: string;
}> = ({ children, className = '', padding = 'p-4 sm:p-5' }) => (
  <div className={`bg-white rounded-2xl border border-slate-200/80 card-shadow ${padding} ${className}`}>
    {children}
  </div>
);

// ── StatCard ─────────────────────────────────────────────────
interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  accent?: 'navy' | 'blue' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate';
}

export const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  accent = 'navy',
}) => {
  const accentMap: Record<string, string> = {
    navy: 'bg-[#0B1F3A] text-white',
    blue: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200',
    emerald: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    amber: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    rose: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
    indigo: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200',
    slate: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 card-shadow p-3.5 sm:p-4.5 flex items-start justify-between gap-2.5 min-w-0">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wide text-slate-500 truncate">
          {title}
        </p>
        <p className="mt-1.5 text-lg sm:text-2xl font-extrabold text-[#0B1F3A] tracking-tight break-words leading-tight">
          {value}
        </p>
        {subtitle && (
          <p className="mt-1 text-[11px] sm:text-xs text-slate-500 truncate">{subtitle}</p>
        )}
      </div>
      <div className={`h-9 w-9 sm:h-11 sm:w-11 rounded-xl flex items-center justify-center shrink-0 ${accentMap[accent]}`}>
        {icon}
      </div>
    </div>
  );
};

// ── Badge ────────────────────────────────────────────────────
export const StatusBadge: React.FC<{ status: string; label?: string }> = ({ status, label }) => {
  const s = (status || '').toLowerCase();
  let cls = 'bg-slate-100 text-slate-700 border-slate-200';
  if (['confirmed', 'approved', 'paid', 'present', 'active'].includes(s)) {
    cls = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  } else if (['pending', 'checked_in', 'accrued', 'draft', 'half_day', 'late'].includes(s)) {
    cls = 'bg-amber-50 text-amber-800 border-amber-200';
  } else if (['cancelled', 'rejected', 'absent', 'inactive', 'reversed'].includes(s)) {
    cls = 'bg-rose-50 text-rose-700 border-rose-200';
  } else if (['delivered', 'holiday', 'leave'].includes(s)) {
    cls = 'bg-indigo-50 text-indigo-700 border-indigo-200';
  }
  const text = label || status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${cls}`}>
      {text}
    </span>
  );
};

// ── Form Fields ──────────────────────────────────────────────
interface FieldWrapProps {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}

export const Field: React.FC<FieldWrapProps> = ({ label, required, hint, error, children }) => (
  <label className="block space-y-1.5 min-w-0">
    <span className="block text-xs font-semibold text-slate-700">
      {label}
      {required && <span className="text-rose-500 ml-0.5">*</span>}
    </span>
    {children}
    {hint && !error && <span className="block text-[11px] text-slate-500">{hint}</span>}
    {error && <span className="block text-[11px] font-medium text-rose-600">{error}</span>}
  </label>
);

export const inputCls =
  'w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#163A6B] focus:outline-none focus:ring-2 focus:ring-[#163A6B]/15 transition-colors disabled:bg-slate-100 disabled:text-slate-500';

export const textareaCls =
  'w-full min-h-[84px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#163A6B] focus:outline-none focus:ring-2 focus:ring-[#163A6B]/15 transition-colors';

// ── Modal ────────────────────────────────────────────────────
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-2xl',
  children,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#071426]/60 backdrop-blur-[2px]">
      <div
        className={`relative w-full ${maxWidth} max-h-[94vh] sm:max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 bg-[#0B1F3A] text-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold leading-tight truncate">{title}</h2>
            {subtitle && <p className="text-xs text-blue-200 mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto flex-1 px-4 sm:px-6 py-4 sm:py-5">{children}</div>
      </div>
    </div>
  );
};

// ── Empty State ──────────────────────────────────────────────
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-10 px-4">
    <div className="h-12 w-12 rounded-2xl bg-[#E8EEF7] text-[#0B1F3A] flex items-center justify-center mb-3">
      {icon}
    </div>
    <h3 className="text-sm sm:text-base font-bold text-[#0B1F3A]">{title}</h3>
    <p className="mt-1 text-xs sm:text-sm text-slate-500 max-w-sm">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

// ── Spinner ──────────────────────────────────────────────────
export const LoadingState: React.FC<{ label?: string }> = ({ label = 'Loading data...' }) => (
  <div className="flex flex-col items-center justify-center py-16 text-slate-500 gap-2.5">
    <Loader2 className="h-7 w-7 animate-spin text-[#0B1F3A]" />
    <span className="text-sm font-medium">{label}</span>
  </div>
);

// ── Section Header ───────────────────────────────────────────
export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
    <div className="min-w-0">
      <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F3A] tracking-tight truncate">
        {title}
      </h1>
      {subtitle && <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);
