import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, CircleAlert, FileQuestion, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';

type VerifyData = { valid: boolean; certificate: null | { verifyCode: string; status: 'VALID' | 'REVOKED'; studentName: string; studentCode: string; className: string; courseName: string; branchName: string; finalScore: string; attendanceRate: string; issuedAt: string; revokedAt: string | null; revokeReason: string | null } };
const date = (value: string | null) => value ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value)) : '—';
export default function VerifyPage() {
  const { code = '' } = useParams();
  const query = useQuery({ queryKey: ['public-certificate', code], queryFn: () => apiFetch<VerifyData>(`/api/public/certificates/${encodeURIComponent(code)}`, { skipAuth: true }), enabled: Boolean(code), retry: false });
  const data = query.data?.data;
  return <main className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
    <header className="mb-6"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">Tra cứu công khai · Meridian English</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Xác thực chứng chỉ</h1><p className="mt-2 text-sm leading-6 text-muted">Trang này xác nhận trạng thái chứng chỉ theo mã duy nhất được in trên bản PDF.</p></header>
    <section className="rounded-lg border border-line bg-white p-5 sm:p-7">
      <div className="flex items-start gap-3 border-b border-line pb-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-50 text-brand"><ShieldCheck size={21} strokeWidth={1.75}/></span><div><h2 className="text-base font-semibold">Mã tra cứu</h2><p className="mt-1 break-all font-mono text-sm text-brand">{code || 'Chưa có mã'}</p></div></div>
      {query.isLoading && <div className="flex items-center gap-2 py-8 text-sm text-muted" role="status"><LoaderCircle size={18} className="animate-spin"/>Đang xác thực trên hệ thống…</div>}
      {query.isError && <div className="py-8 text-center"><CircleAlert size={24} className="mx-auto text-danger"/><p role="alert" className="mt-2 text-sm text-danger">Không thể tra cứu chứng chỉ lúc này.</p><button onClick={() => void query.refetch()} className="mt-3 rounded-md border border-line px-3 py-2 text-xs font-medium">Thử lại</button></div>}
      {data && !data.certificate && <div className="py-9 text-center"><FileQuestion size={28} className="mx-auto text-muted"/><p className="mt-3 text-sm font-semibold">Không tìm thấy chứng chỉ</p><p className="mt-1 text-xs text-muted">Kiểm tra lại mã tra cứu trên bản PDF hoặc liên hệ trung tâm.</p></div>}
      {data?.certificate && <div className="pt-5">
        <div className={`flex items-start gap-3 rounded-md border p-4 ${data.valid ? 'border-success/20 bg-success-soft text-success' : 'border-danger/20 bg-danger-soft text-danger'}`}><BadgeCheck size={21} className="mt-0.5 shrink-0"/><div><p className="font-semibold">{data.valid ? 'Chứng chỉ hợp lệ' : 'Chứng chỉ đã bị thu hồi'}</p><p className="mt-1 text-xs leading-5">{data.valid ? 'Thông tin bên dưới khớp với chứng chỉ được Meridian English cấp.' : `Chứng chỉ không còn hiệu lực.${data.certificate.revokeReason ? ` Lý do: ${data.certificate.revokeReason}` : ''}`}</p></div></div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">{[['Học viên', data.certificate.studentName], ['Mã học viên', data.certificate.studentCode], ['Chương trình', data.certificate.courseName], ['Lớp hoàn thành', data.certificate.className], ['Chi nhánh', data.certificate.branchName], ['Ngày cấp', date(data.certificate.issuedAt)], ['Điểm tổng kết', `${Number(data.certificate.finalScore).toFixed(2)} / 10`], ['Chuyên cần', `${Number(data.certificate.attendanceRate).toFixed(1)}%`]].map(([label, value]) => <div key={label} className="rounded-md border border-line bg-slate-50/40 px-3 py-2.5"><dt className="text-[11px] font-medium text-muted">{label}</dt><dd className="mt-1 text-sm font-medium tabular-nums text-ink">{value}</dd></div>)}</dl>
        {!data.valid && data.certificate.revokedAt && <p className="mt-4 text-xs text-danger">Thu hồi ngày {date(data.certificate.revokedAt)}.</p>}
      </div>}
    </section>
    <p className="mt-5 text-center text-xs text-muted">Cần hỗ trợ? <Link to="/" className="font-medium text-brand hover:underline">Liên hệ Meridian English</Link></p>
  </main>;
}
