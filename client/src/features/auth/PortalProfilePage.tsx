import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, KeyRound, LoaderCircle, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ApiError, apiFetch } from '../../lib/api';
import { isStudentUser, useAuth } from '../../app/AuthProvider';

interface MeUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  branchId: string | null;
  roles: string[];
  permissions: string[];
}
interface Enrollment {
  id: string;
  status: string;
  class: { id: string; code: string; name: string };
}
interface Branch {
  id: string;
  name: string;
}

const statusLabel: Record<string, string> = {
  ACTIVE: 'Đang học',
  COMPLETED: 'Đã hoàn thành',
  RESERVED: 'Bảo lưu',
  TRANSFERRED: 'Đã chuyển lớp',
  DROPPED: 'Đã nghỉ học',
};

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Không thể thực hiện thao tác. Vui lòng thử lại.';
}

export default function PortalProfilePage() {
  const { logout, user: authUser } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState('');

  const isStudent = Boolean(authUser && isStudentUser(authUser));
  const me = useQuery({ queryKey: ['auth-me-profile'], queryFn: () => apiFetch<{ user: MeUser }>('/api/auth/me') });
  const enrollments = useQuery({ queryKey: ['profile-enrollments'], queryFn: () => apiFetch<{ records: Enrollment[] }>('/api/lms/grades/mine/enrollments'), enabled: isStudent });
  const branches = useQuery({ queryKey: ['public-branches-profile'], queryFn: () => apiFetch<{ branches: Branch[] }>('/api/public/branches') });
  const changePassword = useMutation({
    mutationFn: () => apiFetch<{ changed: boolean }>('/api/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
    onSuccess: async () => {
      await logout();
      navigate('/login', { replace: true, state: { from: '/portal/profile' } });
    },
  });

  const user = me.data?.data.user;
  const branchName = user?.branchId ? branches.data?.data.branches.find((branch) => branch.id === user.branchId)?.name : null;
  const loading = me.isLoading || (isStudent && enrollments.isLoading) || branches.isLoading;

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    if (newPassword !== confirmPassword) {
      setFormError('Mật khẩu xác nhận không khớp.');
      return;
    }
    changePassword.mutate();
  }

  if (loading) {
    return <main className="flex min-h-[40vh] items-center justify-center text-muted" role="status" aria-label="Đang tải thông tin cá nhân"><LoaderCircle size={22} className="animate-spin" /></main>;
  }

  if (me.isError) {
    return <main className="space-y-4"><header className="border-b border-line pb-5"><p className="text-xs font-medium uppercase tracking-wide text-muted">Cổng học viên</p><h1 className="mt-1 text-[22px] font-semibold tracking-tight">Cá nhân</h1></header><section className="rounded-lg border border-danger/20 bg-white p-5 text-sm text-danger" role="alert"><AlertTriangle className="mb-2" size={18} />Không tải được thông tin tài khoản. Vui lòng tải lại trang.</section></main>;
  }

  return (
    <main className="min-w-0 space-y-4">
      <header className="border-b border-line pb-5">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">Cổng học viên</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight">Cá nhân</h1>
        <p className="mt-1 text-sm text-muted">Thông tin tài khoản, lớp đang học và bảo mật của bạn.</p>
      </header>

      <section className="rounded-lg border border-line bg-white p-5 sm:p-6" aria-labelledby="profile-info-title">
        <div className="flex items-center gap-3 border-b border-line pb-4">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-blue-50 text-brand"><UserRound size={20} /></span>
          <div><h2 id="profile-info-title" className="text-base font-semibold">Thông tin cá nhân</h2><p className="text-xs text-muted">Dữ liệu tài khoản đang đăng nhập</p></div>
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div><dt className="text-xs font-medium text-muted">Họ và tên</dt><dd className="mt-1 text-sm font-medium text-ink">{user?.fullName ?? '—'}</dd></div>
          <div><dt className="text-xs font-medium text-muted">Email</dt><dd className="mt-1 break-all text-sm text-ink">{user?.email ?? '—'}</dd></div>
          <div><dt className="text-xs font-medium text-muted">Số điện thoại</dt><dd className="mt-1 text-sm text-ink">{user?.phone || 'Chưa cập nhật'}</dd></div>
          <div><dt className="text-xs font-medium text-muted">Chi nhánh</dt><dd className="mt-1 text-sm text-ink">{branches.isError ? 'Không tải được tên chi nhánh' : branchName ?? 'Chưa cập nhật'}</dd></div>
        </dl>
      </section>

      <section className="rounded-lg border border-line bg-white p-5 sm:p-6" aria-labelledby="class-info-title">
        <div className="flex items-center gap-3 border-b border-line pb-4"><span className="grid h-10 w-10 place-items-center rounded-md bg-slate-50 text-muted"><UserRound size={19} /></span><div><h2 id="class-info-title" className="text-base font-semibold">Lớp đang theo học</h2><p className="text-xs text-muted">Các lớp gắn với tài khoản của bạn</p></div></div>
        <div className="mt-4 space-y-2">
          {!isStudent && <p className="py-5 text-center text-sm text-muted">Thông tin lớp học chỉ áp dụng cho tài khoản học viên.</p>}
          {isStudent && enrollments.isError && <p className="rounded-md border border-danger/20 bg-danger-soft px-3 py-3 text-sm text-danger" role="alert">Không tải được danh sách lớp học. Thông tin tài khoản bên trên vẫn đầy đủ.</p>}
          {isStudent && !enrollments.isError && (enrollments.data?.data.records ?? []).map((enrollment) => <div key={enrollment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-3"><div><p className="text-sm font-semibold text-ink">{enrollment.class.code} · {enrollment.class.name}</p><p className="mt-1 text-xs text-muted">Trạng thái ghi danh</p></div><span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-brand">{statusLabel[enrollment.status] ?? enrollment.status}</span></div>)}
          {isStudent && !enrollments.isError && !enrollments.data?.data.records.length && <p className="py-5 text-center text-sm text-muted">Chưa có lớp học được ghi nhận.</p>}
        </div>
      </section>

      <section className="rounded-lg border border-line bg-white p-5 sm:p-6" aria-labelledby="password-title">
        <div className="flex items-center gap-3 border-b border-line pb-4"><span className="grid h-10 w-10 place-items-center rounded-md bg-slate-50 text-muted"><KeyRound size={19} /></span><div><h2 id="password-title" className="text-base font-semibold">Đổi mật khẩu</h2><p className="text-xs text-muted">Sau khi đổi, bạn sẽ được đưa về trang đăng nhập trên mọi thiết bị.</p></div></div>
        <form onSubmit={submitPassword} className="mt-4 max-w-lg space-y-3">
          <label className="block text-xs font-medium text-muted">Mật khẩu hiện tại<input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
          <label className="block text-xs font-medium text-muted">Mật khẩu mới<input required minLength={10} type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /><span className="mt-1 block text-[11px] font-normal text-muted">Ít nhất 10 ký tự, gồm chữ hoa, chữ thường và chữ số.</span></label>
          <label className="block text-xs font-medium text-muted">Nhập lại mật khẩu mới<input required minLength={10} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
          {(formError || changePassword.isError) && <p role="alert" className="flex items-center gap-2 text-sm text-danger"><AlertTriangle size={16} />{formError || errorMessage(changePassword.error)}</p>}
          {changePassword.isSuccess && <p role="status" className="flex items-center gap-2 text-sm text-success"><CheckCircle2 size={16} />Đổi mật khẩu thành công.</p>}
          <button type="submit" disabled={changePassword.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-50"><KeyRound size={15} />{changePassword.isPending ? 'Đang cập nhật…' : 'Đổi mật khẩu'}</button>
        </form>
      </section>
    </main>
  );
}
