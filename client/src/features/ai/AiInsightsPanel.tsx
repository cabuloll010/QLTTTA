import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, BookOpen, ChartColumn, CircleHelp, RefreshCw, ShieldAlert, Sparkles, UsersRound } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/AuthProvider';
import { apiFetch } from '../../lib/api';

type CourseOption = { id: string; code: string; name: string; track: string; levelFrom: string; levelTo: string; tuitionFee: string; totalSessions: number };
type Roadmap = { status: string; modelGenerated: boolean; level: string; summary: string; recommendations: Array<{ courseId: string; reason: string; priority: number }>; nextSteps: string[]; courses: CourseOption[] };
type RiskResult = { enrollmentId: string; studentName: string; className: string; riskScore: number; attendancePct: number; absentCount: number; lateCount: number; lateSubmissions: number; explanation: string; actions: string[] };
type Forecast = { projectedRevenue: number; averageFillRate: number; monthlyRevenue: Array<{ month: string; revenue: number }>; classCount: number; classesBelow50Pct: number; explanation: string; recommendations: string[] };
type EnrollmentOption = { id: string; studentName: string; studentCode: string; className: string; branchId: string; riskScore: number };
type PlacementOption = { id: string; candidateName: string; candidatePhone: string; recommendedLevel: string | null; totalScore: string | null; submittedAt: string | null; lead: { branchId: string | null } | null };
type BranchOption = { id: string; code: string; name: string };
const money = (value: number) => `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value)}₫`;
function ErrorBox({ message, retry }: { message: string; retry: () => void }) { return <div className="rounded-lg border border-danger/20 bg-white p-4 text-center"><AlertTriangle className="mx-auto text-danger" size={19} strokeWidth={1.75} /><p className="mt-2 text-sm text-ink">{message}</p><button onClick={retry} className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand"><RefreshCw size={13} strokeWidth={1.75} /> Thử lại</button></div>; }

function RoadmapPanel() {
  const [attemptId, setAttemptId] = useState('');
  const [message, setMessage] = useState('');
  const attempts = useQuery({ queryKey: ['ai-placement-attempts'], queryFn: () => apiFetch<{ attempts: PlacementOption[] }>('/api/ai/roadmap/attempts') });
  const mutation = useMutation({ mutationFn: (id: string) => apiFetch<{ roadmap: Roadmap }>('/api/ai/roadmap', { method: 'POST', body: { placementAttemptId: id } }), onSuccess: (result) => setMessage(result.data.roadmap.summary), onError: (error) => setMessage(error instanceof Error ? error.message : 'Không thể tạo lộ trình lúc này.') });
  const result = mutation.data?.data.roadmap;
  return <section className="space-y-3 rounded-lg border border-line bg-white p-4">
    <div className="flex items-start gap-2"><BookOpen size={18} className="mt-0.5 text-brand" strokeWidth={1.75} /><div><h2 className="text-sm font-semibold text-ink">Gợi ý lộ trình đầu vào</h2><p className="mt-1 text-xs text-muted">Chọn kết quả Placement Test. AI chỉ tham chiếu khóa học thật trong danh mục; lịch lớp cần tư vấn viên xác nhận.</p></div></div>
    {attempts.isLoading ? <div className="h-10 animate-pulse rounded-md bg-slate-100" /> : attempts.isError ? <ErrorBox message="Không tải được kết quả xếp lớp." retry={() => void attempts.refetch()} /> : <div className="flex flex-col gap-2 sm:flex-row"><select value={attemptId} onChange={(event) => setAttemptId(event.target.value)} aria-label="Chọn kết quả xếp lớp" className="h-10 min-w-0 flex-1 rounded-md border border-line bg-white px-3 text-sm text-ink"><option value="">Chọn kết quả Placement Test</option>{(attempts.data?.data.attempts ?? []).map((attempt) => <option key={attempt.id} value={attempt.id}>{attempt.candidateName} · {attempt.recommendedLevel ?? 'Chưa xếp trình độ'} · {attempt.submittedAt ? new Date(attempt.submittedAt).toLocaleDateString('vi-VN') : ''}</option>)}</select><button disabled={!attemptId || mutation.isPending} onClick={() => { setMessage(''); mutation.mutate(attemptId); }} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50"><Sparkles size={14} strokeWidth={1.75} />{mutation.isPending ? 'Đang gợi ý…' : 'Tạo lộ trình nháp'}</button></div>}
    {message && <p role={mutation.isError ? 'alert' : 'status'} className={`text-xs ${mutation.isError ? 'text-danger' : 'text-muted'}`}>{message}</p>}
    {result && <div className="space-y-3 border-t border-line pt-3"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning">Lộ trình nháp · {result.level}</span>{!result.modelGenerated && <span className="text-[11px] text-muted">Gợi ý theo dữ liệu khóa học</span>}</div><div className="space-y-2">{result.recommendations.map((item) => { const course = result.courses.find((row) => row.id === item.courseId); return course ? <article key={course.id} className="rounded-md border border-line bg-slate-50 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold text-ink">{course.name}</p><p className="mt-0.5 text-xs text-muted">{course.code} · {course.track} · {course.levelFrom}–{course.levelTo} · {course.totalSessions} buổi</p></div><span className="text-xs tabular-nums text-muted">{money(Number(course.tuitionFee))}</span></div><p className="mt-2 text-xs leading-5 text-muted">{item.reason}</p></article> : null; })}</div><ol className="list-inside list-decimal space-y-1 text-xs text-muted">{result.nextSteps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol></div>}
  </section>;
}

function DropoutPanel() {
  const [enrollmentId, setEnrollmentId] = useState('');
  const [message, setMessage] = useState('');
  const options = useQuery({ queryKey: ['ai-risk-enrollments'], queryFn: () => apiFetch<{ enrollments: EnrollmentOption[] }>('/api/ai/dropout-risk/candidates') });
  const mutation = useMutation({ mutationFn: (id: string) => apiFetch<{ risk: RiskResult }>('/api/ai/dropout-risk', { method: 'POST', body: { enrollmentId: id } }), onSuccess: (result) => setMessage(result.data.risk.explanation), onError: (error) => setMessage(error instanceof Error ? error.message : 'Không thể tính nguy cơ lúc này.') });
  const result = mutation.data?.data.risk;
  return <section className="space-y-3 rounded-lg border border-line bg-white p-4">
    <div className="flex items-start gap-2"><ShieldAlert size={18} className="mt-0.5 text-warning" strokeWidth={1.75} /><div><h2 className="text-sm font-semibold text-ink">Nguy cơ bỏ học</h2><p className="mt-1 text-xs text-muted">Điểm 0–100 là công thức deterministic từ chuyên cần, đi muộn, bài nộp trễ và biến động điểm.</p></div></div>
    {options.isLoading ? <div className="h-10 animate-pulse rounded-md bg-slate-100" /> : options.isError ? <ErrorBox message="Không tải được danh sách ghi danh." retry={() => void options.refetch()} /> : <div className="flex flex-col gap-2 sm:flex-row"><select value={enrollmentId} onChange={(event) => setEnrollmentId(event.target.value)} aria-label="Chọn học viên" className="h-10 min-w-0 flex-1 rounded-md border border-line bg-white px-3 text-sm text-ink"><option value="">Chọn học viên / lớp</option>{(options.data?.data.enrollments ?? []).map((item) => <option key={item.id} value={item.id}>{item.studentName} · {item.studentCode} · {item.className} · điểm hiện tại {item.riskScore}</option>)}</select><button disabled={!enrollmentId || mutation.isPending} onClick={() => { setMessage(''); mutation.mutate(enrollmentId); }} className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-medium text-brand disabled:opacity-50"><ShieldAlert size={14} strokeWidth={1.75} />{mutation.isPending ? 'Đang tính…' : 'Tính lại nguy cơ'}</button></div>}
    {message && <p role={mutation.isError ? 'alert' : 'status'} className={`text-xs ${mutation.isError ? 'text-danger' : 'text-muted'}`}>{message}</p>}
    {result && <div className="border-t border-line pt-3"><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold text-ink">{result.studentName} · {result.className}</p><p className="mt-1 text-xs text-muted">Chuyên cần {result.attendancePct}% · vắng {result.absentCount} · đi muộn {result.lateCount} · bài trễ {result.lateSubmissions}</p></div><span className={`rounded-md px-2.5 py-1 text-sm font-semibold tabular-nums ${result.riskScore >= 70 ? 'bg-danger-soft text-danger' : result.riskScore >= 40 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>{result.riskScore}/100</span></div><ul className="mt-2 list-inside list-disc space-y-1 text-xs text-muted">{result.actions.map((action, index) => <li key={`${index}-${action}`}>{action}</li>)}</ul></div>}
  </section>;
}

function ForecastPanel() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [months, setMonths] = useState(searchParams.get('months') ?? '6');
  const [branchId, setBranchId] = useState(searchParams.get('branchId') ?? '');
  const isChain = user?.permissions.includes('system.manage') ?? false;
  const branches = useQuery({ queryKey: ['ai-forecast-branches'], queryFn: () => apiFetch<{ branches: BranchOption[] }>('/api/branches?limit=100'), enabled: isChain });
  const params = new URLSearchParams({ months, ...(branchId ? { branchId } : {}) }).toString();
  const forecast = useQuery({ queryKey: ['ai-forecast', params], queryFn: () => apiFetch<{ forecast: Forecast }>(`/api/ai/forecast?${params}`) });
  function update(nextMonths: string, nextBranch: string) { setMonths(nextMonths); setBranchId(nextBranch); const next = new URLSearchParams(searchParams); next.set('months', nextMonths); if (nextBranch) next.set('branchId', nextBranch); else next.delete('branchId'); setSearchParams(next, { replace: true }); }
  const row = forecast.data?.data.forecast;
  return <section className="space-y-3 rounded-lg border border-line bg-white p-4">
    <div className="flex items-start gap-2"><ChartColumn size={18} className="mt-0.5 text-brand" strokeWidth={1.75} /><div><h2 className="text-sm font-semibold text-ink">Forecast doanh thu & lấp đầy</h2><p className="mt-1 text-xs text-muted">Đường cơ sở thống kê tính từ giao dịch PAID và sĩ số lớp thật; AI chỉ giải thích, không thay đổi dự báo.</p></div></div>
    <div className="flex flex-wrap gap-2"><label className="text-xs text-muted">Lịch sử<select value={months} onChange={(event) => update(event.target.value, branchId)} className="ml-2 h-9 rounded-md border border-line bg-white px-2 text-xs text-ink"><option value="3">3 tháng</option><option value="6">6 tháng</option><option value="12">12 tháng</option></select></label>{isChain && <label className="text-xs text-muted">Chi nhánh<select value={branchId} onChange={(event) => update(months, event.target.value)} className="ml-2 h-9 rounded-md border border-line bg-white px-2 text-xs text-ink"><option value="">Toàn chuỗi</option>{(branches.data?.data.branches ?? []).map((branch) => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>)}</select></label>}</div>
    {forecast.isLoading ? <div className="space-y-2"><div className="h-16 animate-pulse rounded bg-slate-100" /><div className="h-20 animate-pulse rounded bg-slate-100" /></div> : forecast.isError ? <ErrorBox message="Không tải được dự báo." retry={() => void forecast.refetch()} /> : row && <><div className="grid gap-2 sm:grid-cols-3"><div className="rounded-md border border-line p-3"><p className="text-xs text-muted">Doanh thu dự báo tháng tới</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{money(row.projectedRevenue)}</p></div><div className="rounded-md border border-line p-3"><p className="text-xs text-muted">Tỷ lệ lấp đầy hiện tại</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{row.averageFillRate}%</p></div><div className="rounded-md border border-line p-3"><p className="text-xs text-muted">Lớp dưới 50% sĩ số</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{row.classesBelow50Pct} / {row.classCount}</p></div></div><div className="overflow-x-auto rounded-md border border-line"><table className="w-full min-w-[360px] text-left text-xs"><thead className="bg-slate-50 text-muted"><tr><th className="px-3 py-2">Tháng</th><th className="px-3 py-2 text-right">Thực thu</th></tr></thead><tbody className="divide-y divide-line">{row.monthlyRevenue.map((item) => <tr key={item.month}><td className="px-3 py-2 font-mono">{item.month}</td><td className="px-3 py-2 text-right tabular-nums">{money(item.revenue)}</td></tr>)}</tbody></table></div><p className="text-xs leading-5 text-muted">{row.explanation}</p><ul className="list-inside list-disc space-y-1 text-xs text-muted">{row.recommendations.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></>}
  </section>;
}

export default function AiInsightsPanel() {
  const { hasPermission } = useAuth();
  const canForecast = hasPermission('ai.forecast') || hasPermission('system.manage');
  const canDropout = hasPermission('ai.dropout_risk') || hasPermission('system.manage');
  return <div className="space-y-4">
    <div><h1 className="text-[22px] font-semibold tracking-tight text-ink">Lộ trình & phân tích AI</h1><p className="mt-1 text-sm text-muted">Các gợi ý tham khảo dựa trên dữ liệu thật; nhân sự phụ trách cần xác nhận trước khi liên hệ hoặc ra quyết định.</p></div>
    {canForecast && <RoadmapPanel />}
    {canDropout && <DropoutPanel />}
    {canForecast && <ForecastPanel />}
    {!canForecast && !canDropout && <div className="rounded-lg border border-line bg-white px-4 py-10 text-center"><CircleHelp className="mx-auto text-muted" size={22} strokeWidth={1.75} /><p className="mt-2 text-sm text-muted">Tài khoản chưa được cấp quyền phân tích lộ trình hoặc nguy cơ bỏ học.</p></div>}
  </div>;
}
