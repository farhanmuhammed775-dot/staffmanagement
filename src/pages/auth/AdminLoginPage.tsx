import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Button, Field, inputCls } from '../../components/ui';

export const AdminLoginPage: React.FC = () => {
  const { loginAdmin } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await loginAdmin(username.trim(), password);
      showToast(`Signed in as Administrator (${user.full_name}).`, 'success');
      navigate('/admin');
    } catch (err: any) {
      setError(err.message || 'Admin login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#071426] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200 hover:text-white mb-5"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Portal Selection
        </Link>

        <div className="bg-white rounded-3xl shadow-2xl overflow-hidden border border-white/10">
          <div className="bg-[#0B1F3A] text-white px-6 py-7 text-center">
            <div className="h-12 w-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mx-auto mb-3">
              <ShieldCheck className="h-6.5 w-6.5 text-emerald-300" />
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-semibold text-emerald-200 mb-2">
              <Lock className="h-3 w-3" /> Protected Access
            </div>
            <h1 className="text-xl font-extrabold tracking-tight">Admin Portal Sign In</h1>
            <p className="text-xs text-blue-200 mt-1">Authorized business administrators only</p>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}

            <Field label="Admin Username" required>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={inputCls}
                placeholder="admin"
              />
            </Field>

            <Field label="Password" required>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputCls} pr-11`}
                  placeholder="Enter admin password"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center text-slate-400 hover:text-slate-700"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            <Button type="submit" fullWidth size="lg" loading={loading}>
              Sign In to Admin Portal
            </Button>

            <div className="pt-3 border-t border-slate-100 text-center text-xs text-slate-500">
              Staff member?{' '}
              <Link to="/staff/login" className="font-bold text-[#0B1F3A] hover:underline">
                Open Staff Login
              </Link>
            </div>
          </form>
        </div>

        <div className="mt-4 rounded-2xl bg-white/10 border border-white/15 px-4 py-3 text-[11px] text-blue-100 text-center">
          Default admin: <strong className="text-white">admin</strong> • Password:{' '}
          <strong className="text-white">Admin@123</strong> (change after first login)
        </div>
      </div>
    </div>
  );
};
