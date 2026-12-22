import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ClipboardCheck, QrCode, RefreshCw, ScanLine } from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';
import OcrDraftDialog from '../ai/OcrDraftDialog';
import { apiFetch } from '../../lib/api';

type Session = { id: string; sessionNumber: number; sessionDate: string; startTime: string; endTime: string; topic: string | null; class: { code: string; name: string; branch: { name: string }; _count: { enrollments: number } }; _count: { attendances: number } };
type RosterRow = { id: string; student: { studentCode: string; user: { fullName: string } }; attendances: Array<{ status: string; method: string }> };
type QR = { sessionId: string; token: string; ttlSeconds: number; expiresAt: string };
const date = (v: string) => new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(v));

export default function TeacherAttendancePage() {
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const [sessionId, setSessionId] = useState('');
  const [qr, setQr] = useState<QR | null>(null);
  const [ocrOpen, setOcrOpen] = useState(false);
  const canOcr = hasPermission('ai.ocr') || hasPermission('system.manage');
  const sessions = useQuery({ queryKey: ['attendance-sessions'], queryFn: () => apiFetch<{ rows: Session[] }>('/api/attendance/sessions') });
  const records = useQuery({ queryKey: ['attendance-records', sessionId], queryFn: () => apiFetch<{ rows: RosterRow[] }>(`/api/attendance/sessions/${sessionId}/records`), enabled: Boolean(sessionId) });
  const open = useMutation({ mutationFn: (id: string) => apiFetch<QR>(`/api/attendance/sessions/${id}/qr`, { method: 'POST' }), onSuccess: r => setQr(r.data) });
  const mark = useMutation({ mutationFn: ({ id, status }: { id: string; status: string }) => apiFetch(`/api/attendance/sessions/${sessionId}/records/${id}`, { method: 'PUT', body: { status } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance-records', sessionId] }) });
  const rows = sessions.data?.data.rows ?? [];

  return <main>
    <header className="mb-5 border-b border-line pb-5">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">Học vụ / Giảng viên</p>
      <h1 className="mt-1 text-[22px] font-semibold tracking-tight">Điểm danh & nhật ký buổi học</h1>
      <p className="mt-1 text-sm text-muted">Chỉ hiển thị lớp do bạn phụ trách.</p>
      {canOcr && <button type="button" onClick={() => setOcrOpen(true)} className="mt-3 inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-brand"><ScanLine size={15} />OCR phiếu điểm danh giấy</button>}
    </header>
    {sessions.isLoading ? <div className="animate-pulse rounded-lg border border-line bg-white p-6">Đang tải lịch dạy…</div>
      : sessions.isError ? <section className="rounded-lg border border-danger/20 bg-white p-6 text-center"><AlertTriangle className="mx-auto text-danger" /><p className="mt-2 text-sm">Không tải được lịch dạy.</p><button className="mt-3 inline-flex items-center gap-2 text-sm" onClick={() => void sessions.refetch()}><RefreshCw size={14} /> Thử lại</button></section>
      : rows.length === 0 ? <section className="rounded-lg border border-line bg-white p-10 text-center text-sm text-muted">Chưa có buổi học nào được phân công.</section>
      : <section className="grid gap-4 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.2fr)]">
        <div className="space-y-2">{rows.map(s => <button key={s.id} onClick={() => { setSessionId(s.id); setQr(null); }} className={`w-full rounded-lg border p-4 text-left ${sessionId === s.id ? 'border-brand bg-blue-50' : 'border-line bg-white'}`}>
          <p className="text-xs text-muted">{date(s.sessionDate)} · {s.startTime}–{s.endTime} · Buổi {s.sessionNumber}</p>
          <p className="mt-1 text-sm font-semibold">{s.class.code} — {s.class.name}</p>
          <p className="mt-1 text-xs text-muted">{s.class.branch.name} · {s._count.attendances}/{s.class._count.enrollments} đã điểm danh</p>
        </button>)}</div>
        <section className="rounded-lg border border-line bg-white p-4 sm:p-5">
          {!sessionId ? <div className="py-12 text-center text-sm text-muted">Chọn một buổi học để quản lý điểm danh.</div> : <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Danh sách học viên</h2>
              <div className="flex flex-wrap gap-2">
                <button disabled={open.isPending} onClick={() => open.mutate(sessionId)} className="inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-50"><QrCode size={15} />{open.isPending ? 'Đang tạo…' : 'Mở / xoay QR'}</button>
              </div>
            </div>
            {qr && <div className="my-4 break-all rounded-md border border-line bg-slate-50 p-3 text-xs"><p className="font-medium">QR hiệu lực 90 giây · hết hạn {new Date(qr.expiresAt).toLocaleTimeString('vi-VN')}</p><p className="mt-2 font-mono">{qr.token}</p></div>}
            {open.isError && <p role="alert" className="mt-3 text-xs text-danger">{open.error.message}</p>}
            {records.isLoading ? <div className="mt-4 h-20 animate-pulse rounded bg-slate-50" />
              : records.isError ? <p role="alert" className="mt-4 text-sm text-danger">Không tải được danh sách điểm danh.</p>
              : <div className="mt-4 divide-y divide-line">{(records.data?.data.rows ?? []).map(row => <article key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div><p className="text-sm font-medium">{row.student.user.fullName}</p><p className="text-xs text-muted">{row.student.studentCode} · {row.attendances[0]?.status ?? 'Chưa điểm danh'}</p></div>
                <select aria-label={`Điểm danh ${row.student.user.fullName}`} disabled={mark.isPending} value={row.attendances[0]?.status ?? ''} onChange={e => e.target.value && mark.mutate({ id: row.id, status: e.target.value })} className="h-9 rounded-md border border-line px-2 text-xs">
                  <option value="">Chọn trạng thái</option><option value="PRESENT">Có mặt</option><option value="LATE">Đi muộn</option><option value="ABSENT">Vắng</option><option value="EXCUSED">Có phép</option>
                </select>
              </article>)}</div>}
            {mark.isError && <p role="alert" className="mt-3 text-xs text-danger">{mark.error.message}</p>}
            <p className="mt-3 flex items-center gap-2 text-xs text-muted"><ClipboardCheck size={14} /> Thao tác điểm danh được lưu và ghi nhận người thực hiện.</p>
          </>}
        </section>
      </section>}
    {ocrOpen && <OcrDraftDialog endpoint="/api/ai/ocr/attendance" title="OCR phiếu điểm danh giấy" onClose={() => setOcrOpen(false)} />}
  </main>;
}
