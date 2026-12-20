import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, GraduationCap, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { defaultLandingPath, useAuth } from '../../app/AuthProvider';

export default function LoginPage() {
  const { login, verifyTwoFactor, status, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedPath = (location.state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (status === 'authenticated' && user) {
    return <Navigate to={requestedPath ?? defaultLandingPath(user)} replace />;
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const result = await login(email, password);
      if (result.status === '2fa_required') {
        setChallengeToken(result.challengeToken);
      } else {
        navigate(requestedPath ?? '/dashboard', { replace: true });
      }
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : cause instanceof Error ? cause.message : 'Đăng nhập không thành công.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await verifyTwoFactor(challengeToken, code.trim());
      navigate(requestedPath ?? '/dashboard', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Mã xác thực không đúng.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-canvas text-ink">
      <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-4 py-8 lg:grid-cols-[1.05fr_0.95fr] lg:px-8">
        <section className="hidden lg:block">
          <Link to="/" className="inline-flex items-center gap-2 text-base font-semibold tracking-tight text-brand">
            <GraduationCap size={23} strokeWidth={1.75} /> Meridian English
          </Link>
          <p className="mt-12 text-xs font-semibold uppercase tracking-[0.1em] text-accent">Quản trị trung tâm Anh ngữ</p>
          <h1 className="mt-3 max-w-xl text-[34px] font-semibold leading-tight tracking-[-0.03em]">
            Mọi hoạt động đào tạo, tuyển sinh và vận hành trong một nơi.
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-muted">
            Đăng nhập để tiếp tục công việc theo quyền truy cập được trung tâm cấp cho tài khoản của bạn.
          </p>
          <div className="mt-8 flex items-center gap-3 border-t border-line pt-5 text-xs text-muted">
            <ShieldCheck size={17} strokeWidth={1.75} className="text-accent" />
            Phiên đăng nhập được bảo vệ bằng token HttpOnly và phân quyền động.
          </div>
        </section>

        <section className="mx-auto w-full max-w-[440px] rounded-lg border border-line bg-white p-5 sm:p-7">
          <Link to="/" className="mb-7 inline-flex items-center gap-2 text-sm font-semibold text-brand lg:hidden">
            <GraduationCap size={20} strokeWidth={1.75} /> Meridian English
          </Link>

          {!challengeToken ? (
            <>
              <div className="mb-6">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted">Cổng thông tin nội bộ</p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight">Đăng nhập</h2>
                <p className="mt-1 text-sm text-muted">Nhập thông tin tài khoản Meridian English.</p>
              </div>
              <form onSubmit={(event) => void submitPassword(event)} className="space-y-4">
                <label className="block text-sm font-medium text-ink">
                  Email
                  <input
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="mt-1.5 h-11 w-full rounded-md border border-line px-3 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                    placeholder="ten@meridian.edu.vn"
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  Mật khẩu
                  <span className="relative mt-1.5 block">
                    <LockKeyhole size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="h-11 w-full rounded-md border border-line pl-9 pr-10 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                      placeholder="Nhập mật khẩu"
                    />
                    <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute right-2 top-2 rounded-md p-1.5 text-muted hover:bg-slate-50">
                      {showPassword ? <EyeOff size={17} strokeWidth={1.75} /> : <Eye size={17} strokeWidth={1.75} />}
                    </button>
                  </span>
                </label>
                {error && <p role="alert" className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
                <button disabled={submitting} className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-brand px-4 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:cursor-wait disabled:opacity-60">
                  {submitting ? 'Đang xác thực…' : 'Đăng nhập'}
                  {!submitting && <ArrowRight size={16} strokeWidth={1.75} />}
                </button>
              </form>
            </>
          ) : (
            <>
              <button onClick={() => { setChallengeToken(''); setCode(''); setError(''); }} className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink">
                <ArrowLeft size={14} strokeWidth={1.75} /> Quay lại đăng nhập
              </button>
              <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-md bg-slate-50 text-brand"><KeyRound size={20} strokeWidth={1.75} /></div>
              <div className="mb-6">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted">Bảo vệ tài khoản</p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight">Xác thực hai lớp</h2>
                <p className="mt-1 text-sm text-muted">Nhập mã từ ứng dụng xác thực hoặc một mã dự phòng.</p>
              </div>
              <form onSubmit={(event) => void submitCode(event)} className="space-y-4">
                <label className="block text-sm font-medium text-ink">
                  Mã xác thực
                  <input
                    autoFocus
                    inputMode="text"
                    autoComplete="one-time-code"
                    required
                    value={code}
                    onChange={(event) => setCode(event.target.value.toUpperCase())}
                    className="mt-1.5 h-12 w-full rounded-md border border-line px-3 text-center font-mono text-lg tracking-[0.22em] outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                    placeholder="000000"
                    aria-label="Mã xác thực"
                  />
                </label>
                <p className="text-xs leading-5 text-muted">Mã xác thực gồm 6 chữ số. Mã dự phòng có dạng ABCDE-12345 và chỉ dùng được một lần.</p>
                {error && <p role="alert" className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
                <button disabled={submitting} className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-brand px-4 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:cursor-wait disabled:opacity-60">
                  {submitting ? 'Đang xác thực…' : 'Xác nhận đăng nhập'}
                  {!submitting && <ArrowRight size={16} strokeWidth={1.75} />}
                </button>
              </form>
            </>
          )}
          <div className="mt-6 border-t border-line pt-4 text-center text-xs text-muted">
            Cần hỗ trợ truy cập? Liên hệ quản trị viên hệ thống.
          </div>
        </section>
      </div>
    </main>
  );
}
