import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, Download, FileText, LoaderCircle, RefreshCw, Trash2, UploadCloud, Sparkles } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/AuthProvider';
import { ApiError, apiFetch, getAccessToken } from '../../lib/api';

type Session = { id: string; sessionNumber: number; sessionDate: string; topic: string | null; class: { id: string; code: string; name: string }; _count: { materials: number } };
type Material = { id: string; sessionId: string; title: string; fileName: string; mimeType: string; sizeBytes: number; createdAt: string };
type WritingRubric = { taskResponse: { score: number; feedback: string }; coherence: { score: number; feedback: string }; vocabulary: { score: number; feedback: string }; grammar: { score: number; feedback: string }; corrections: Array<{ original: string; suggested: string; reason: string }>; overallFeedback: string };
type WritingDraft = { status: 'DRAFT'; modelGenerated: boolean; generatedAt: string; rubric: WritingRubric; suggestedOverallScore: number; note: string };
type Submission = { id: string; enrollmentId: string; submittedAt: string; isLate: boolean; score: string | null; teacherFeedback: string | null; fileName: string | null; textAnswer: string | null; gradedById: string | null; gradedAt: string | null; aiDraftFeedback: WritingDraft | null; enrollment: { student: { studentCode: string; user: { fullName: string } } } };
type Assignment = { id: string; classId: string; title: string; skill: string; description: string; attachment: string | null; dueAt: string; maxScore: string; class: { id: string; code: string; name: string }; submissions: Submission[] };
type SessionsResponse = { sessions: Session[] };
type MaterialsResponse = { materials: Material[] };
type AssignmentsResponse = { assignments: Assignment[] };

const SKILL_LABEL: Record<string, string> = { LISTENING: 'Nghe', READING: 'Đọc', WRITING: 'Viết', SPEAKING: 'Nói', GRAMMAR: 'Ngữ pháp', VOCAB: 'Từ vựng' };
const dateTime = (value: string) => new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
const fileSize = (size: number) => size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

async function uploadMultipart<T>(url: string, form: FormData, method = 'POST') {
  const token = getAccessToken();
  const response = await fetch(url, { method, body: form, credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  const payload = await response.json();
  if (!response.ok || !payload.success) throw new ApiError(response.status, payload.error?.code ?? 'REQUEST_ERROR', payload.error?.message ?? 'Yêu cầu không thành công.');
  return payload as { success: true; data: T };
}

async function downloadProtected(url: string, fileName: string) {
  const token = getAccessToken();
  const response = await fetch(url, { credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? 'Không thể tải tệp.');
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return <div className="rounded-lg border border-danger/20 bg-white p-5 text-center"><AlertTriangle className="mx-auto text-danger" size={20} /><p className="mt-2 text-sm text-ink">Không tải được dữ liệu học vụ.</p><button onClick={onRetry} className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-brand"><RefreshCw size={14} /> Thử lại</button></div>;
}

function MaterialPanel({ sessions, selectedSessionId, selectSessionId, canManage }: { sessions: Session[]; selectedSessionId: string; selectSessionId: (id: string) => void; canManage: boolean }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const queryKey = ['lms-materials', selectedSessionId];
  const materials = useQuery({ queryKey, queryFn: () => apiFetch<MaterialsResponse>(`/api/lms/materials${selectedSessionId ? `?sessionId=${encodeURIComponent(selectedSessionId)}` : ''}`) });
  const upload = useMutation({
    mutationFn: async () => {
      if (!file || !selectedSessionId) throw new Error('Chọn buổi học và tệp trước khi tải lên.');
      const form = new FormData();
      form.set('sessionId', selectedSessionId);
      form.set('title', title.trim() || file.name);
      form.set('file', file);
      return uploadMultipart<{ material: Material }>('/api/lms/materials', form);
    },
    onSuccess: () => { setTitle(''); setFile(null); void qc.invalidateQueries({ queryKey: ['lms-materials'] }); void qc.invalidateQueries({ queryKey: ['lms-sessions'] }); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/lms/materials/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['lms-materials'] }); void qc.invalidateQueries({ queryKey: ['lms-sessions'] }); },
  });
  const rows = materials.data?.data.materials ?? [];
  const active = sessions.find((session) => session.id === selectedSessionId);
  return <section className="space-y-4">
    <div className="rounded-lg border border-line bg-white p-4">
      <label className="block text-xs font-medium text-muted">Buổi học
        <select value={selectedSessionId} onChange={(event) => selectSessionId(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
          <option value="">Tất cả buổi học</option>
          {sessions.map((session) => <option key={session.id} value={session.id}>{session.class.code} · Buổi {session.sessionNumber} · {new Date(session.sessionDate).toLocaleDateString('vi-VN')}</option>)}
        </select>
      </label>
      {canManage && <form onSubmit={(event) => { event.preventDefault(); upload.mutate(); }} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="block text-xs font-medium text-muted">Tên học liệu<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Ví dụ: Phiếu luyện nghe buổi 3" className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
        <label className="block text-xs font-medium text-muted">Tệp (tối đa 10MB)<input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.mp3,.wav,.docx,.xlsx" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="mt-1.5 block h-10 w-full rounded-md border border-line px-2 py-1.5 text-xs file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1" /></label>
        <button disabled={upload.isPending || !selectedSessionId || !file} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50"><UploadCloud size={15} /> {upload.isPending ? 'Đang tải…' : 'Tải lên'}</button>
      </form>}
      {canManage && !selectedSessionId && <p className="mt-2 text-xs text-muted">Chọn buổi học cụ thể để thêm học liệu.</p>}
      {upload.isError && <p role="alert" className="mt-2 text-xs text-danger">{upload.error.message}</p>}
      {remove.isError && <p role="alert" className="mt-2 text-xs text-danger">{remove.error.message}</p>}
    </div>
    <div className="rounded-lg border border-line bg-white">
      <div className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Học liệu {active ? `· ${active.class.code} / buổi ${active.sessionNumber}` : 'theo buổi học'}</h2></div>
      {materials.isLoading ? <div className="space-y-3 p-4"><div className="h-12 animate-pulse rounded bg-slate-100" /><div className="h-12 animate-pulse rounded bg-slate-100" /></div> : materials.isError ? <div className="p-4"><ErrorState onRetry={() => void materials.refetch()} /></div> : rows.length === 0 ? <div className="px-4 py-9 text-center"><BookOpen className="mx-auto text-muted" size={21} /><p className="mt-2 text-sm text-muted">Chưa có học liệu cho lựa chọn này.</p>{canManage && <p className="mt-1 text-xs text-muted">Tải lên tài liệu đầu tiên cho buổi học.</p>}</div> : <div className="divide-y divide-line">{rows.map((material) => <article key={material.id} className="flex min-w-0 items-center gap-3 px-4 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-50 text-brand"><FileText size={17} /></span>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{material.title}</p><p className="truncate text-xs text-muted">{material.fileName} · {fileSize(material.sizeBytes)} · {dateTime(material.createdAt)}</p></div>
        <button title="Tải học liệu" aria-label={`Tải ${material.fileName}`} onClick={() => void downloadProtected(`/api/lms/materials/${material.id}/download`, material.fileName).catch(() => window.alert('Không thể tải tệp học liệu.'))} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line text-brand hover:bg-slate-50"><Download size={15} /></button>
        {canManage && <button title="Xóa học liệu" aria-label={`Xóa ${material.title}`} disabled={remove.isPending} onClick={() => { if (window.confirm(`Xóa học liệu “${material.title}”?`)) remove.mutate(material.id); }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line text-danger hover:bg-danger-soft"><Trash2 size={15} /></button>}
      </article>)}</div>}
    </div>
  </section>;
}

function AssignmentPanel({ assignments, classOptions, isLoading, isError, retry, canManage, canGrade, studentMode }: { assignments: Assignment[]; classOptions: Array<{ id: string; code: string; name: string }>; isLoading: boolean; isError: boolean; retry: () => void; canManage: boolean; canGrade: boolean; studentMode: boolean }) {
  const qc = useQueryClient();
  const [classId, setClassId] = useState('');
  const [title, setTitle] = useState('');
  const [skill, setSkill] = useState('WRITING');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [maxScore, setMaxScore] = useState('10');
  const [submissionText, setSubmissionText] = useState<Record<string, string>>({});
  const [submissionFiles, setSubmissionFiles] = useState<Record<string, File | null>>({});
  const [grade, setGrade] = useState<Record<string, { score: string; feedback: string }>>({});
  const [errorText, setErrorText] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const create = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.set('classId', classId);
      form.set('title', title);
      form.set('skill', skill);
      form.set('description', description);
      form.set('dueAt', new Date(dueAt).toISOString());
      form.set('maxScore', maxScore);
      if (attachmentFile) form.set('file', attachmentFile);
      return uploadMultipart<{ assignment: Assignment }>('/api/lms/assignments', form);
    },
    onSuccess: () => { setTitle(''); setDescription(''); setDueAt(''); setAttachmentFile(null); setErrorText(''); void qc.invalidateQueries({ queryKey: ['lms-assignments'] }); },
  });
  const submit = useMutation({
    mutationFn: async (assignmentId: string) => {
      const existing = rows.find((item) => item.id === assignmentId)?.submissions[0];
      const body = { textAnswer: submissionText[assignmentId] ?? existing?.textAnswer ?? '' };
      const file = submissionFiles[assignmentId];
      if (!file) return apiFetch(`/api/lms/assignments/${assignmentId}/submit`, { method: 'POST', body: { textAnswer: body.textAnswer } });
      const form = new FormData();
      form.set('textAnswer', body.textAnswer);
      form.set('file', file);
      return uploadMultipart(`/api/lms/assignments/${assignmentId}/submit`, form);
    },
    onSuccess: () => { setErrorText(''); void qc.invalidateQueries({ queryKey: ['lms-assignments'] }); },
  });
  const gradeMutation = useMutation({
    mutationFn: ({ submissionId, score, feedback }: { submissionId: string; score: string; feedback: string }) => apiFetch(`/api/lms/submissions/${submissionId}/grade`, { method: 'PATCH', body: { score: Number(score), teacherFeedback: feedback.trim() || null } }),
    onSuccess: () => { setErrorText(''); void qc.invalidateQueries({ queryKey: ['lms-assignments'] }); },
  });
  const aiDraft = useMutation({
    mutationFn: (submissionId: string) => apiFetch<{ submission: { id: string; aiDraftFeedback: WritingDraft; score: string | null; teacherFeedback: string | null } }>('/api/ai/writing-draft', { method: 'POST', body: { submissionId } }),
    onSuccess: () => { setErrorText(''); void qc.invalidateQueries({ queryKey: ['lms-assignments'] }); },
    onError: (error) => setErrorText(error instanceof Error ? error.message : 'Không thể tạo bản nháp AI.'),
  });
  const rows = assignments;
  const availableClasses = classOptions;
  return <section className="space-y-4">
    {canManage && <form onSubmit={(event) => { event.preventDefault(); setErrorText(''); create.mutate(); }} className="rounded-lg border border-line bg-white p-4">
      <h2 className="text-sm font-semibold">Giao bài tập</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-muted">Lớp<select required value={classId} onChange={(event) => setClassId(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink"><option value="">Chọn lớp</option>{availableClasses.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
        <label className="text-xs font-medium text-muted">Tên bài tập<input required value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
        <label className="text-xs font-medium text-muted">Kỹ năng<select value={skill} onChange={(event) => setSkill(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink">{Object.entries(SKILL_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-xs font-medium text-muted">Hạn nộp<input type="datetime-local" required value={dueAt} onChange={(event) => setDueAt(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
        <label className="text-xs font-medium text-muted">Điểm tối đa<input type="number" min="0.01" max="100" step="0.01" value={maxScore} onChange={(event) => setMaxScore(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
        <label className="text-xs font-medium text-muted sm:col-span-2">Yêu cầu<input required value={description} onChange={(event) => setDescription(event.target.value)} maxLength={10000} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
        <label className="text-xs font-medium text-muted sm:col-span-2">Tệp đề bài (không bắt buộc, tối đa 10MB)<input id="assignment-attachment" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.mp3,.wav,.docx,.xlsx" onChange={(event) => setAttachmentFile(event.target.files?.[0] ?? null)} className="mt-1.5 block h-10 w-full rounded-md border border-line px-2 py-1.5 text-xs file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1" /></label>
      </div>
      <button disabled={create.isPending || !classId || !title.trim() || !description.trim() || !dueAt} className="mt-3 inline-flex h-10 items-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50">{create.isPending ? <LoaderCircle className="animate-spin" size={15} /> : null} Giao bài</button>
    </form>}
    {create.isError && <p role="alert" className="rounded-md border border-danger/20 bg-white p-3 text-sm text-danger">{create.error.message}</p>}
    {errorText && <p role="alert" className="rounded-md border border-danger/20 bg-white p-3 text-sm text-danger">{errorText}</p>}
    {isLoading ? <div className="space-y-3"><div className="h-36 animate-pulse rounded-lg border border-line bg-white" /><div className="h-36 animate-pulse rounded-lg border border-line bg-white" /></div> : isError ? <ErrorState onRetry={retry} /> : rows.length === 0 ? <div className="rounded-lg border border-line bg-white px-4 py-10 text-center"><FileText className="mx-auto text-muted" size={22} /><p className="mt-2 text-sm text-muted">Chưa có bài tập trong phạm vi của bạn.</p></div> : <div className="space-y-3">{rows.map((assignment) => {
      const mySubmission = assignment.submissions[0];
      return <article key={assignment.id} className="rounded-lg border border-line bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-medium text-accent">{assignment.class.code} · {SKILL_LABEL[assignment.skill] ?? assignment.skill}</p><h3 className="mt-1 text-base font-semibold">{assignment.title}</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted">{assignment.description}</p></div><span className={`shrink-0 rounded-md px-2 py-1 text-xs font-medium ${mySubmission?.isLate ? 'bg-warning-soft text-warning' : 'bg-slate-50 text-muted'}`}>{mySubmission?.isLate ? 'Nộp trễ' : `Hạn ${dateTime(assignment.dueAt)}`}</span></div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-xs text-muted"><span>Thang điểm {assignment.maxScore}</span>{assignment.attachment && <button onClick={() => void downloadProtected(`/api/lms/assignments/${assignment.id}/attachment`, assignment.attachment!.split('/').pop() ?? 'tep-dinh-kem').catch(() => setErrorText('Không thể tải tệp đề bài.'))} className="inline-flex items-center gap-1.5 font-medium text-brand"><Download size={14} /> Tải đề bài đính kèm</button>}</div>
        {studentMode && <div className="mt-3 space-y-2 border-t border-line pt-3"><label className="block text-xs font-medium text-muted">Bài làm<textarea value={submissionText[assignment.id] ?? mySubmission?.textAnswer ?? ''} disabled={Boolean(mySubmission?.gradedAt)} onChange={(event) => setSubmissionText((current) => ({ ...current, [assignment.id]: event.target.value }))} maxLength={20000} rows={3} placeholder="Nhập câu trả lời hoặc ghi chú cho bài làm" className="mt-1.5 w-full resize-y rounded-md border border-line px-3 py-2 text-sm text-ink disabled:bg-slate-50" /></label>
          <label className="block text-xs font-medium text-muted">Tệp bài làm (tối đa 10MB)<input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.mp3,.wav,.docx,.xlsx" disabled={Boolean(mySubmission?.gradedAt)} onChange={(event) => setSubmissionFiles((current) => ({ ...current, [assignment.id]: event.target.files?.[0] ?? null }))} className="mt-1.5 block h-10 w-full rounded-md border border-line px-2 py-1.5 text-xs file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 disabled:opacity-50" /></label>
          <div className="flex flex-wrap items-center gap-3"><button disabled={submit.isPending || Boolean(mySubmission?.gradedAt)} onClick={() => { setErrorText(''); submit.mutate(assignment.id); }} className="inline-flex h-10 items-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50">{submit.isPending ? 'Đang nộp…' : mySubmission ? 'Cập nhật bài nộp' : 'Nộp bài'}</button>{mySubmission && <span className="text-xs text-muted">Đã nộp {dateTime(mySubmission.submittedAt)}{mySubmission.gradedAt ? ' · Đã chấm' : ' · Có thể cập nhật trước khi chấm'}</span>}</div>
          {mySubmission?.gradedAt && <div className="rounded-md border border-accent/20 bg-slate-50 p-3"><p className="text-sm font-semibold text-ink">Điểm: {mySubmission.score ?? '—'} / {assignment.maxScore}</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted">{mySubmission.teacherFeedback || 'Chưa có nhận xét.'}</p></div>}
        </div>}
        {canGrade && <div className="mt-3 space-y-3 border-t border-line pt-3">{assignment.submissions.length === 0 ? <p className="text-sm text-muted">Chưa có học viên nộp bài.</p> : assignment.submissions.map((submission) => {
          const current = grade[submission.id] ?? { score: submission.score ?? '', feedback: submission.teacherFeedback ?? '' };
          return <section key={submission.id} className="rounded-md border border-line bg-slate-50 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-medium">{submission.enrollment.student.user.fullName}</p><p className="text-xs text-muted">{submission.enrollment.student.studentCode} · {dateTime(submission.submittedAt)}{submission.isLate ? ' · Nộp trễ' : ''}</p></div>{submission.fileName && <button onClick={() => void downloadProtected(`/api/lms/submissions/${submission.id}/download`, submission.fileName!).catch(() => setErrorText('Không thể tải bài nộp.'))} className="inline-flex items-center gap-1.5 text-xs font-medium text-brand"><Download size={14} /> {submission.fileName}</button>}</div>
            {submission.textAnswer && <p className="my-2 whitespace-pre-wrap border-l-2 border-brand pl-3 text-sm leading-6">{submission.textAnswer}</p>}
            {assignment.skill === 'WRITING' && submission.textAnswer && <div className="my-2">
              <button type="button" disabled={aiDraft.isPending} onClick={() => { setErrorText(''); aiDraft.mutate(submission.id); }} className="inline-flex h-9 items-center gap-2 rounded-md border border-brand/30 bg-white px-3 text-xs font-medium text-brand hover:bg-slate-50 disabled:opacity-50"><Sparkles size={14} strokeWidth={1.75} /> {aiDraft.isPending ? 'Đang chấm nháp…' : submission.aiDraftFeedback ? 'Tạo lại bản nháp AI' : 'AI chấm nháp Writing'}</button>
              {aiDraft.isError && <p role="alert" className="mt-1 text-xs text-danger">{aiDraft.error.message}</p>}
              {submission.aiDraftFeedback && <div className="mt-2 rounded-md border border-warning/30 bg-warning-soft/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-warning">BẢN NHÁP AI · CHƯA DUYỆT</p><span className="text-xs tabular-nums text-muted">Điểm gợi ý {submission.aiDraftFeedback.suggestedOverallScore.toFixed(2)} / 9</span></div>
                <p className="mt-1 text-xs leading-5 text-muted">{submission.aiDraftFeedback.note}</p>
                <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                  {([['taskResponse', 'Task Response'], ['coherence', 'Coherence'], ['vocabulary', 'Vocabulary'], ['grammar', 'Grammar']] as const).map(([key, label]) => <div key={key} className="rounded-md border border-line bg-white p-2.5"><dt className="text-xs font-semibold text-ink">{label} · {submission.aiDraftFeedback?.rubric[key].score}/9</dt><dd className="mt-1 text-xs leading-5 text-muted">{submission.aiDraftFeedback?.rubric[key].feedback}</dd></div>)}
                </dl>
                {submission.aiDraftFeedback.rubric.corrections.length > 0 && <div className="mt-3"><p className="text-xs font-semibold text-ink">Gợi ý sửa lỗi cụ thể</p><ul className="mt-1.5 space-y-2">{submission.aiDraftFeedback.rubric.corrections.map((item, index) => <li key={`${index}-${item.original}`} className="rounded-md border border-line bg-white p-2.5 text-xs"><p><span className="font-medium text-danger">Gốc:</span> {item.original}</p><p className="mt-0.5"><span className="font-medium text-success">Gợi ý:</span> {item.suggested}</p><p className="mt-0.5 text-muted">{item.reason}</p></li>)}</ul></div>}
                <p className="mt-3 border-t border-line pt-2 text-xs leading-5 text-ink">{submission.aiDraftFeedback.rubric.overallFeedback}</p>
              </div>}
            </div>}
            <div className="grid gap-2 sm:grid-cols-[110px_1fr_auto]"><label className="text-xs font-medium text-muted">Điểm<input type="number" min="0" max={assignment.maxScore} step="0.01" value={current.score} onChange={(event) => setGrade((state) => ({ ...state, [submission.id]: { ...current, score: event.target.value } }))} className="mt-1.5 h-9 w-full rounded-md border border-line bg-white px-2 text-sm text-ink" /></label><label className="text-xs font-medium text-muted">Nhận xét inline<input value={current.feedback} onChange={(event) => setGrade((state) => ({ ...state, [submission.id]: { ...current, feedback: event.target.value } }))} maxLength={10000} placeholder="Nhận xét theo đoạn trả lời…" className="mt-1.5 h-9 w-full rounded-md border border-line bg-white px-3 text-sm text-ink" /></label><button disabled={gradeMutation.isPending || current.score === ''} onClick={() => gradeMutation.mutate({ submissionId: submission.id, score: current.score, feedback: current.feedback })} className="mt-auto h-9 rounded-md bg-brand px-3 text-xs font-medium text-white disabled:opacity-50">{submission.gradedAt ? 'Cập nhật điểm' : 'Lưu điểm & nhận xét'}</button></div>
          </section>;
        })}</div>}
      </article>;
    })}</div>}
  </section>;
}

export default function LmsPage() {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'materials' | 'assignments'>(params.get('tab') === 'assignments' ? 'assignments' : 'materials');
  const [sessionId, setSessionId] = useState(params.get('sessionId') ?? '');
  const { hasPermission } = useAuth();
  const canManage = hasPermission('lms.manage_material');
  const canGrade = hasPermission('lms.grade');
  const studentMode = hasPermission('lms.submit');
  const sessions = useQuery({ queryKey: ['lms-sessions'], queryFn: () => apiFetch<SessionsResponse>('/api/lms/sessions') });
  const assignments = useQuery({ queryKey: ['lms-assignments'], queryFn: () => apiFetch<AssignmentsResponse>('/api/lms/assignments') });
  useEffect(() => {
    const currentTab = params.get('tab') === 'assignments' ? 'assignments' : 'materials';
    const currentSession = params.get('sessionId') ?? '';
    if (currentTab === tab && currentSession === sessionId) return;
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    if (sessionId) next.set('sessionId', sessionId); else next.delete('sessionId');
    setParams(next, { replace: true });
  }, [tab, sessionId, params, setParams]);
  const sessionRows = sessions.data?.data.sessions ?? [];
  const classOptions = useMemo(() => [...new Map(sessionRows.map((session) => [session.class.id, session.class])).values()], [sessionRows]);
  const filteredAssignments = assignments.data?.data.assignments ?? [];
  return <main className="min-w-0">
    <header className="mb-5 border-b border-line pb-5"><p className="text-xs font-medium uppercase tracking-wide text-muted">Học vụ / Học liệu</p><h1 className="mt-1 text-[22px] font-semibold tracking-tight">Kho học liệu & bài tập</h1><p className="mt-1 text-sm text-muted">Tài liệu theo buổi học, hạn nộp và nhận xét của giảng viên.</p></header>
    <div role="tablist" aria-label="Nội dung học vụ" className="mb-4 flex gap-2 border-b border-line"><button role="tab" aria-selected={tab === 'materials'} onClick={() => setTab('materials')} className={`border-b-2 px-3 py-2 text-sm font-medium ${tab === 'materials' ? 'border-brand text-brand' : 'border-transparent text-muted'}`}>Học liệu</button><button role="tab" aria-selected={tab === 'assignments'} onClick={() => setTab('assignments')} className={`border-b-2 px-3 py-2 text-sm font-medium ${tab === 'assignments' ? 'border-brand text-brand' : 'border-transparent text-muted'}`}>Bài tập</button></div>
    {sessions.isError && <ErrorState onRetry={() => void sessions.refetch()} />}
    {tab === 'materials' ? <MaterialPanel sessions={sessionRows} selectedSessionId={sessionId} selectSessionId={setSessionId} canManage={canManage} /> : <AssignmentPanel assignments={filteredAssignments} classOptions={classOptions} isLoading={assignments.isLoading} isError={assignments.isError} retry={() => void assignments.refetch()} canManage={canManage} canGrade={canGrade} studentMode={studentMode} />}
  </main>;
}
