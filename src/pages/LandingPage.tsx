import React from 'react';
import { Link } from 'react-router-dom';
import { BedDouble, ShieldCheck, Users, ArrowRight, CheckCircle2, Smartphone, BarChart3, MapPin } from 'lucide-react';

export const LandingPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#0B1F3A] text-white flex flex-col">
      {/* Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-5 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center">
            <BedDouble className="h-5.5 w-5.5 text-white" />
          </div>
          <div className="leading-tight">
            <p className="font-extrabold text-lg tracking-tight">SleepCore</p>
            <p className="text-[11px] text-blue-200 font-medium">Business & Staff Suite</p>
          </div>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-white/10 text-blue-100 border border-white/15">
          <span className="h-2 w-2 rounded-full bg-emerald-400" /> Centralized Real-Time System
        </span>
      </header>

      {/* Hero + Portal Cards */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-5 py-8 sm:py-14 flex flex-col justify-center">
        <div className="max-w-2xl mb-10">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">
            Mattress Business Management &amp; Staff Administration
          </h1>
          <p className="mt-4 text-sm sm:text-base text-blue-200 leading-relaxed">
            One unified, mobile-ready platform connecting orders, GPS attendance, leave workflows,
            automated salary &amp; commission calculations, profit analytics, and printable PDF reports.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-4xl">
          {/* Staff Portal Card */}
          <Link
            to="/staff/login"
            className="group bg-white text-[#0B1F3A] rounded-3xl p-6 sm:p-7 shadow-2xl border border-white/20 hover:-translate-y-1 transition-all flex flex-col justify-between"
          >
            <div>
              <div className="h-13 w-13 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center mb-5 ring-1 ring-blue-100">
                <Users className="h-7 w-7" />
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight">Staff Portal</h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                GPS check-in &amp; check-out, customer order submission, leave requests, live
                commissions, and salary history on mobile or desktop.
              </p>
              <ul className="mt-4 space-y-1.5 text-xs font-medium text-slate-600">
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Attendance with GPS verification</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Auto-calculated balance &amp; partner accounts</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Monthly earnings &amp; commission chart</li>
              </ul>
            </div>
            <div className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#0B1F3A] group-hover:text-blue-700">
              Enter Staff Login <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>

          {/* Admin Portal Card */}
          <Link
            to="/admin/login"
            className="group bg-[#0F2A4D] text-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-blue-300/25 hover:border-blue-300/60 hover:-translate-y-1 transition-all flex flex-col justify-between"
          >
            <div>
              <div className="h-13 w-13 rounded-2xl bg-white/10 text-white flex items-center justify-center mb-5 ring-1 ring-white/20">
                <ShieldCheck className="h-7 w-7" />
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight">Admin Portal</h2>
              <p className="mt-2 text-sm text-blue-200 leading-relaxed">
                Complete executive control over all orders, staff profiles, attendance GPS maps,
                leave approvals, payroll, expenses, net profit, and custom PDF reports.
              </p>
              <ul className="mt-4 space-y-1.5 text-xs font-medium text-blue-100">
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Real-time order &amp; payment dashboard</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Automated salary, commission &amp; profit engine</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Custom PDF builder &amp; audit trails</li>
              </ul>
            </div>
            <div className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-white group-hover:text-blue-200">
              Enter Admin Login <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>
        </div>

        {/* Highlights row */}
        <div className="grid grid-cols-3 gap-3 sm:gap-6 max-w-4xl mt-10 pt-8 border-t border-white/10 text-xs sm:text-sm text-blue-200">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-sky-300 shrink-0" />
            <span>Mobile-first from 320px</span>
          </div>
          <div className="flex items-center gap-2.5">
            <MapPin className="h-5 w-5 text-emerald-400 shrink-0" />
            <span>GPS Map Verification</span>
          </div>
          <div className="flex items-center gap-2.5">
            <BarChart3 className="h-5 w-5 text-amber-300 shrink-0" />
            <span>Live Profit Analytics</span>
          </div>
        </div>
      </main>
    </div>
  );
};
