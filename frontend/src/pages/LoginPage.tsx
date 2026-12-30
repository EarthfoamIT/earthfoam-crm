import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Button, Card } from '@/components/ui';
import api from '@/lib/api';
import { Lock, Mail } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { login, loginWithToken } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isLocalDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const [email, setEmail] = useState(isLocalDev ? 'admin@earthfoam.com' : '');
  const [password, setPassword] = useState(isLocalDev ? 'Admin@1234' : '');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    const hash = window.location.hash || '';
    if (hash.startsWith('#google_token=')) {
      const token = hash.slice('#google_token='.length);
      window.history.replaceState(null, '', '/login');
      if (token) {
        setGoogleLoading(true);
        loginWithToken(token)
          .then(() => navigate('/'))
          .catch(() => setError('Google sign-in failed. Please try again.'))
          .finally(() => setGoogleLoading(false));
      }
      return;
    }
    const gErr = searchParams.get('google_error');
    if (gErr) {
      setError(gErr);
      const next = new URLSearchParams(searchParams);
      next.delete('google_error');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, loginWithToken, navigate]);

  const handleGoogleLogin = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      const res = await api.get('/auth/google/url');
      if (res.data?.configured && res.data?.url) {
        window.location.href = res.data.url;
      } else {
        setError(res.data?.message || 'Google Sign-In is not configured.');
        setGoogleLoading(false);
      }
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not start Google Sign-In.');
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Login failed. Check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-border-subtle shadow-sm mb-2.5 overflow-hidden p-1.5">
            <img src="/earthfoam-logo.png" alt="Earthfoam" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-xl font-extrabold text-ink">Earthfoam CRM</h1>
          <p className="text-xs text-muted mt-0.5">
            Earthfoam (Export) &amp; Earthfoam (Retail) Pipeline, Contacts &amp; Campaigns
          </p>
        </div>

        <Card>
          <div className="space-y-3.5">
            {error ? (
              <div className="rounded-lg bg-[#FDE8E7] text-[#B42318] px-3 py-2 text-xs font-semibold">
                {error}
              </div>
            ) : null}

            <Button
              type="button"
              variant="outlined"
              loading={googleLoading}
              onClick={handleGoogleLogin}
              className="w-full h-10 bg-white hover:bg-surface-muted font-bold text-ink"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              Sign in with Google (@earthfoam.com)
            </Button>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-border-subtle" />
              <span className="shrink mx-2.5 text-[11px] text-muted">
                or sign in with password (@earthfoam.lk / local)
              </span>
              <div className="flex-grow border-t border-border-subtle" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">Email</label>
                <div className="flex items-center gap-2 rounded-lg border border-border px-3 h-9 bg-white focus-within:border-brand">
                  <Mail className="w-4 h-4 text-muted" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full text-sm focus:outline-none bg-transparent"
                    placeholder="name@earthfoam.com"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">Password</label>
                <div className="flex items-center gap-2 rounded-lg border border-border px-3 h-9 bg-white focus-within:border-brand">
                  <Lock className="w-4 h-4 text-muted" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full text-sm focus:outline-none bg-transparent"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              <Button type="submit" variant="primary" loading={submitting} className="w-full h-9">
                Sign in to CRM
              </Button>

              {isLocalDev ? (
                <div className="rounded-lg bg-surface-muted border border-border-subtle p-2.5 text-xs text-muted">
                  <div className="font-bold text-ink mb-0.5">Local Dev Super Admin:</div>
                  <div>
                    Email: <code className="text-brand-text font-semibold">admin@earthfoam.com</code> ·
                    Password: <code className="text-brand-text font-semibold">Admin@1234</code>
                  </div>
                </div>
              ) : null}

              <div className="pt-2 border-t border-border-subtle flex items-center justify-center gap-3 text-[11px] text-muted">
                <Link to="/crm-service" className="hover:text-ink">
                  About CRM
                </Link>
                <span>·</span>
                <Link to="/privacy-policy" className="hover:text-ink">
                  Privacy Policy
                </Link>
                <span>·</span>
                <Link to="/terms-of-service" className="hover:text-ink">
                  Terms of Service
                </Link>
              </div>
            </form>
          </div>
        </Card>
      </div>
    </div>
  );
};
