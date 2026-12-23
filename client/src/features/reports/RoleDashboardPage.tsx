import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, BarChart3, CircleAlert, Download, RefreshCw, TrendingUp, UsersRound } from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';
import { apiFetch } from '../../lib/api';

type Perspective = 'SUPER_ADMIN' | 'BRANCH_MANAGER' | 'COUNSELOR' | 'ACCOUNTANT' | 'TEACHER' | 'STUDENT';
type Kpi = { key: string; label: string; value: string | number; hint?: string };
type LeadStatusRow = { status: string; count: number };
type TeachingRow = { date: string; class: string; role: string; hours: string; amount: string };
type Dashboard = { perspective: Perspective; month: string; branchId: string | null; kpis: Kpi[]; series: Array<{ key: string; collected: number }>; tables: { leadsByStatus?: LeadStatusRow[]; teachingLogs?: TeachingRow[] } };
type Branch = { id: string; code: string; name: string };
type ExportType = 'classes' | 'grades' | 'payroll' | 'debts' | 'revenue';
const PERSPECTIVES: Array<{ value: Perspective; label: string; description: string }> = [
  { value: 'SUPER_ADMIN', label: 'Quản trị hệ thống', description: 'Toàn chuỗi: chi nhánh, lớp, học viên, doanh thu, chi phí, lương.' },
  { value: 'BRANCH_MANAGER', label: 'Quản lý chi nhánh', description: 'Vận hành chi nhánh: lớp, học viên, doanh thu và ticket.' },
  { value: 'COUNSELOR', label: 'Tư vấn tuyển sinh', description: 'Lead, tỷ lệ chuyển đổi, lịch kiểm tra và hoạt động chăm sóc.' },
  { value: 'ACCOUNTANT', label: 'Kế toán', description: 'Hóa đơn, thực thu, công nợ quá hạn, chi phí, lương, hoàn tiền.' },
  { value: 'TEACHER', label: 'Giảng viên', description: 'Giờ dạy, buổi sắp dạy, bài nộp chờ chấm và lương tháng.' },
  { value: 'STUDENT', label: 'Học viên / Phụ huynh', description: 'Khóa đang học, học phí còn nợ, bài nộp và thông báo.' },
];
const PERMISSION_FOR: Record<Perspective, string[]> = {
  SUPER_ADMIN: ['system.manage'],
  BRANCH_MANAGER: ['class.manage', 'enrollment.approve', 'branch.manage', 'room.manage'],
  COUNSELOR: ['crm.view'],
  ACCOUNTANT: ['finance.export', 'finance.invoice_manage', 'finance.payment_record', 'finance.expense_manage', 'finance.refund_approve', 'payroll.manage', 'payroll.approve'],
  TEACHER: ['lms.grade', 'payroll.view_own'],
  STUDENT: ['enrollment.view', 'lms.view'],
};
const ROLE_LABEL: Record<string, string> = { NEW: 'Mới', CONTACTED: 'Đã liên hệ', TEST_SCHEDULED: 'Đặt lịch test', TESTED: 'Đã test', ENROLLED: 'Đã ghi danh', LOST: 'Mất khách' };
const TEACHING_ROLE: Record<string, string> = { MAIN: 'Dạy chính', SUBSTITUTE: 'Dạy thay', ASSISTANT: 'Trợ giảng' };
const EXPORT_LABELS: Record<ExportType, { label: string; permission: string[] }> = {
  classes: { label: 'Danh sách lớp', permission: ['class.view', 'finance.export'] },
  grades: { label: 'Bảng điểm', permission: ['lms.view', 'finance.export'] },
  payroll: { label: 'Bảng lương', permission: ['payroll.manage', 'payroll.approve', 'payroll.view_own', 'finance.export'] },
  debts: { label: 'Công nợ', permission: ['finance.view', 'finance.export'] },
  revenue: { label: 'Doanh thu thực thu', permission: ['finance.pnl_view', 'finance.export'] },
};
function money(value: string | number): string { return typeof value === 'number' ? `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value)}₫` : value; }
function allowedPerspectives(permissions: string[]): Perspective[] {
  return PERSPECTIVES.map((item) => item.value).filter((value) => PERMISSION_FOR[value].some((permission) => permissions.includes(permission)));
}
async function downloadReport(type: ExportType, format: 'xlsx' | 'pdf', params: Record<string, string>) {
  const query = new URLSearchParams({ format, ...params }).toString();
  const result = await apiFetch<Blob>(`/api/reports/${type}/export?${query}`, { responseType: 'blob' });
  const url = URL.createObjectURL(result.data); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `bao-cao-${type}.${format}`; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RoleDashboardPage() {
  const { user } = useAuth(); const [params, setParams] = useSearchParams(); const permissions = user?.permissions ?? [];
  const perspectives = useMemo(() => allowedPerspectives(permissions), [permissions]);
  const requested = params.get('perspective') as Perspective | null;
  const perspective = requested && perspectives.includes(requested) ? requested : perspectives[0] ?? 'STUDENT';
  const month = params.get('month') ?? new Date().toISOString().slice(0, 7); const branchId = params.get('branchId') ?? ''; const chain = permissions.includes('system.manage');
  const [exportError, setExportError] = useState(''); const [exportNotice, setExportNotice] = useState('');
  const branches = useQuery({ queryKey: ['dashboard-branches'], queryFn: () => apiFetch<{ branches: Branch[] }>('/api/branches?limit=100'), enabled: chain && permissions.includes('branch.view') });
  const query = useMemo(() => new URLSearchParams({ perspective, month, ...(branchId && chain ? { branchId } : {}) }).toString(), [perspective, month, branchId, chain]);
  const dashboard = useQuery({ queryKey: ['role-dashboard', query], queryFn: () => apiFetch<Dashboard>(`/api/reports/dashboard?${query}`) });
  const data = dashboard.data?.data;
  const canExport = (type: ExportType) => EXPORT_LABELS[type].permission.some((permission) => permissions.includes(permission));
  const exportParams = useMemo(() => { const [year, monthNo] = month.split('-').map(Number); const lastDay = new Date(Date.UTC(year, monthNo, 0)).getUTCDate(); return { ...(chain && branchId ? { branchId } : {}), monthKey: month, from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` }; }, [month, branchId, chain]);
  useEffect(() => { document.title = 'Tổng quan theo vai trò | Meridian'; }, []);
  function update(key: string, value: string) { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true }); }
  async function runExport(type: ExportType, format: 'xlsx' | 'pdf') { setExportError(''); setExportNotice(''); try { await downloadReport(type, format, exportParams); setExportNotice(`Đã xuất ${EXPORT_LABELS[type].label} định dạng ${format.toUpperCase()}.`); } catch (cause) { setExportError(cause instanceof Error ? cause.message : 'Không xuất được báo cáo.'); } }
  const series = data?.series ?? []; const leads = data?.tables.leadsByStatus ?? []; const logs = data?.tables.teachingLogs ?? [];
  return <main className="min-w-0 space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5"><div><p className="text-xs font-medium uppercase tracking-wide text-muted">Meridian / Tổng quan</p><h1 className="mt-1 text-[22px] font-semibold tracking-tight">Dashboard KPI theo vai trò</h1><p className="mt-1 max-w-2xl text-sm text-muted">Số liệu lấy trực tiếp từ dữ liệu vận hành. Chọn góc nhìn phù hợp với quyền tài khoản và xuất báo cáo Excel / PDF.</p></div><div className="flex flex-wrap items-end gap-2"><label className="text-xs font-medium text-muted">Tháng<input type="month" value={month} onChange={(event) => update('month', event.target.value)} className="mt-1.5 block h-10 rounded-md border border-line bg-white px-3 text-sm"/></label>{chain && <label className="text-xs font-medium text-muted">Chi nhánh<select value={branchId} onChange={(event) => update('branchId', event.target.value)} className="mt-1.5 block h-10 rounded-md border border-line bg-white px-3 text-sm"><option value="">Toàn chuỗi</option>{(branches.data?.data.branches ?? []).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}</div></header>
    {perspectives.length > 1 && <div className="flex flex-wrap gap-2" role="tablist" aria-label="Góc nhìn dashboard">{PERSPECTIVES.filter((item) => perspectives.includes(item.value)).map((item) => <button key={item.value} role="tab" aria-selected={perspective === item.value} onClick={() => update('perspective', item.value)} className={`rounded-full border px-3.5 py-2 text-xs font-semibold transition ${perspective === item.value ? 'border-brand bg-brand text-white shadow-sm' : 'border-line bg-white text-muted hover:border-blue-200 hover:text-ink'}`}>{item.label}</button>)}</div>}
    <p className="text-xs text-muted">{PERSPECTIVES.find((item) => item.value === perspective)?.description}</p>
    {exportNotice && <p role="status" className="rounded-md border border-line bg-white px-3 py-2 text-xs text-success">{exportNotice}</p>}{exportError && <p role="alert" className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger">{exportError}</p>}
    {dashboard.isLoading ? <div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-lg border border-line bg-white"/>)}</div><div className="mt-4 h-64 animate-pulse rounded-lg border border-line bg-white"/></div> : dashboard.isError ? <section className="rounded-lg border border-danger/20 bg-white p-8 text-center"><CircleAlert size={22} className="mx-auto text-danger"/><p className="mt-2 text-sm">Không tải được dashboard.</p><button onClick={() => void dashboard.refetch()} className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-brand"><RefreshCw size={14}/>Thử lại</button></section> : data && <>
      {data.kpis.length === 0 ? <section className="rounded-lg border border-line bg-white p-8 text-center"><Activity size={22} className="mx-auto text-muted"/><p className="mt-2 text-sm text-muted">Chưa có chỉ số KPI trong kỳ này.</p></section> : <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{data.kpis.map((kpi, index) => <article key={kpi.key} className={`group relative overflow-hidden rounded-[18px] border border-line bg-white p-4 shadow-[var(--shadow-panel)] transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-float)] ${index === 0 ? 'border-t-2 border-t-brand' : ''}`}><span className={`mb-3 grid h-9 w-9 place-items-center rounded-xl ${index % 3 === 0 ? 'bg-blue-50 text-brand' : index % 3 === 1 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}><Activity size={17}/></span><p className="text-xs font-semibold text-muted">{kpi.label}</p><p className="mt-1.5 font-display text-[24px] font-extrabold tracking-tight tabular-nums text-ink">{kpi.value}</p>{kpi.hint && <p className="mt-1 text-[11px] text-muted">{kpi.hint}</p>}<span className="absolute right-4 top-4 rounded-full bg-slate-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-slate-500">KPI</span></article>)}</section>}
      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
        <div className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]"><header className="flex items-center gap-2 border-b border-line px-4 py-3"><TrendingUp size={16} className="text-brand"/><div><h2 className="text-sm font-semibold">Xu hướng thực thu 6 tháng</h2><p className="mt-1 text-xs text-muted">Tổng tiền các giao dịch PAID theo tháng.</p></div></header>{series.length ? <div className="h-64 p-4" aria-label="Biểu đồ thực thu 6 tháng"><ResponsiveContainer width="100%" height="100%"><BarChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}><CartesianGrid stroke="#e2e8f0" strokeDasharray="4 4" vertical={false}/><XAxis dataKey="key" tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false}/><YAxis tickFormatter={(value: number) => `${Math.round(value / 1_000_000)}tr`} tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} width={44}/><Tooltip formatter={(value) => [money(Number(value)), 'Thực thu']} labelFormatter={(label) => `Tháng ${label}`} cursor={{ fill: '#f1f5f9' }} contentStyle={{ fontSize: 12, borderRadius: 10, borderColor: '#e2e8f0', boxShadow: '0 8px 24px rgb(15 23 42 / 0.08)' }}/><Bar dataKey="collected" fill="#1e3a8a" radius={[6, 6, 0, 0]} maxBarSize={44}/></BarChart></ResponsiveContainer></div> : <div className="px-4 py-12 text-center"><BarChart3 size={22} className="mx-auto text-muted"/><p className="mt-2 text-sm text-muted">Biểu đồ xu hướng dành cho góc nhìn quản trị / chi nhánh.</p></div>}</div>
        <div className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]"><header className="flex items-center gap-2 border-b border-line px-4 py-3"><UsersRound size={16} className="text-brand"/><div><h2 className="text-sm font-semibold">Phễu Lead trong tháng</h2><p className="mt-1 text-xs text-muted">Số Lead theo trạng thái hiện tại.</p></div></header>{leads.length ? <div className="divide-y divide-line">{leads.map((row) => <div key={row.status} className="flex items-center justify-between gap-3 px-4 py-3 text-xs"><span className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-2.5 py-1 font-medium text-muted">{ROLE_LABEL[row.status] ?? row.status}</span><b className="tabular-nums font-semibold text-ink">{row.count}</b></div>)}</div> : <p className="px-4 py-10 text-center text-sm text-muted">Không có dữ liệu Lead cho góc nhìn này.</p>}</div>
      </section>
      {logs.length > 0 && <section className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]"><header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Công dạy gần đây</h2></header><div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-muted"><tr>{['Ngày', 'Lớp', 'Vai trò', 'Giờ', 'Thành tiền'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead><tbody className="divide-y divide-line">{logs.map((row, index) => <tr key={`${row.class}-${row.date}-${index}`}><td className="px-3 py-2.5">{new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(row.date))}</td><td className="px-3 py-2.5 font-medium">{row.class}</td><td className="px-3 py-2.5">{TEACHING_ROLE[row.role] ?? row.role}</td><td className="px-3 py-2.5 tabular-nums">{Number(row.hours).toFixed(2)}</td><td className="px-3 py-2.5 tabular-nums">{money(Number(row.amount))}</td></tr>)}</tbody></table></div></section>}
    </>}
    <section className="rounded-[18px] border border-line bg-white p-4 shadow-[var(--shadow-panel)]"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Xuất báo cáo</h2><p className="mt-1 text-xs text-muted">Tệp Excel (.xlsx) hoặc PDF · dữ liệu theo tháng {month} và phạm vi chi nhánh hiện tại. Mỗi lần xuất đều được ghi AuditLog.</p></div><Download size={17} className="text-brand"/></div><div className="mt-4 space-y-3">{Object.entries(EXPORT_LABELS).filter(([type]) => canExport(type as ExportType)).map(([type, meta]) => <div key={type} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line px-3 py-2.5"><span className="text-xs font-medium text-ink">{meta.label}</span><div className="flex gap-2"><button onClick={() => void runExport(type as ExportType, 'xlsx')} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-brand hover:bg-slate-50">Excel</button><button onClick={() => void runExport(type as ExportType, 'pdf')} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-brand hover:bg-slate-50">PDF</button></div></div>)}{Object.entries(EXPORT_LABELS).filter(([type]) => canExport(type as ExportType)).length === 0 && <p className="text-xs text-muted">Tài khoản của bạn chưa có quyền xuất báo cáo.</p>}</div></section>
  </main>;
}
