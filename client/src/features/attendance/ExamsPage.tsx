import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, ArrowRight, AudioLines, CheckCircle2, CircleHelp, Clock3, FileAudio, Plus, RefreshCw, ShieldAlert, UploadCloud } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch, getAccessToken } from '../../lib/api';
import { useAuth } from '../../app/AuthProvider';

type Question = { id: string; skill: string; level: string; difficulty: number; prompt: string; audioUrl: string | null; options: string[]; correctAnswer?: string; explanation?: string; status: string };
type Exam = { id: string; classId: string | null; title: string; type: string; durationMinutes: number; shuffleQuestions: boolean; shuffleOptions: boolean; startsAt: string | null; endsAt: string | null; isPublished: boolean; class: { code: string; name: string } | null; _count?: { examQuestions?: number; questions?: number; attempts?: number }; attempts?: Array<{ id: string; startedAt: string; serverExpiresAt: string; submittedAt: string | null; autoSubmitted: boolean; totalScore: number | null; tabSwitchCount: number }> };
type AttemptQuestion = { id: string; skill: string; level: string; prompt: string; audioUrl: string | null; options: string[]; points: number; selectedAnswer: string | null };
type Attempt = { id: string; examId: string; examTitle: string; startedAt: string; serverExpiresAt: string; serverNow?: string; remainingSeconds: number; submittedAt: string | null; autoSubmitted: boolean; tabSwitchCount: number; totalScore: number | null; questions: AttemptQuestion[] };
type Result = { id: string; examId: string; submittedAt: string; autoSubmitted: boolean; totalScore: number; maxScore: number | null; correctCount?: number; totalQuestions?: number };
type ExamsResponse = { exams: Exam[] };
type QuestionsResponse = { questions: Question[] };
type AttemptResponse = { attempt: Attempt };
type ResultResponse = { result: Result };
type AuthGate = { ready: boolean; hasToken: boolean };
const typeName: Record<string, string> = { MIDTERM: 'Giữa kỳ', FINAL: 'Cuối kỳ', QUIZ: 'Kiểm tra nhanh' };
const skillName: Record<string, string> = { LISTENING: 'Nghe', READING: 'Đọc', WRITING: 'Viết', SPEAKING: 'Nói', GRAMMAR: 'Ngữ pháp', VOCAB: 'Từ vựng' };
const fmt = (value: string) => new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
function errorMessage(cause: unknown) { return cause instanceof Error ? cause.message : 'Không thể hoàn thành thao tác.'; }
async function uploadForm<T>(url: string, form: FormData) { return apiFetch<T>(url, { method: 'POST', body: form }); }
function formatLeft(seconds: number) { const m = Math.floor(Math.max(0, seconds) / 60); const s = Math.max(0, seconds) % 60; return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }
function useProtectedAudio(url: string | null) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    let objectUrl: string | null = null;
    setBlobUrl(null);
    setError('');
    if (!url) return () => { disposed = true; };
    void apiFetch<Blob>(url, { responseType: 'blob' })
      .then((response) => {
        if (disposed) return;
        objectUrl = URL.createObjectURL(response.data);
        setBlobUrl(objectUrl);
      })
      .catch((cause: unknown) => {
        if (!disposed) setError(errorMessage(cause));
      });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);
  return { blobUrl, error };
}

function ProtectedAudio({ url, label }: { url: string | null; label: string }) {
  const { blobUrl, error } = useProtectedAudio(url);
  if (!url) return null;
  if (error) return <p role="alert" className="mt-2 text-xs text-danger">Không tải được audio: {error}</p>;
  if (!blobUrl) return <div className="mt-3 h-10 animate-pulse rounded-md bg-slate-100" aria-label="Đang tải audio" />;
  return <audio controls preload="metadata" src={blobUrl} className="mt-3 w-full" aria-label={label} />;
}

function BankPanel({ canManage, enabled }: { canManage: boolean; enabled: boolean }) {
  const qc = useQueryClient();
  const [skill, setSkill] = useState('LISTENING'); const [level, setLevel] = useState('A2'); const [difficulty, setDifficulty] = useState('2'); const [prompt, setPrompt] = useState(''); const [options, setOptions] = useState(''); const [answer, setAnswer] = useState(''); const [explanation, setExplanation] = useState(''); const [audio, setAudio] = useState<File | null>(null);
  const bank = useQuery({ queryKey: ['exam-question-bank'], queryFn: () => apiFetch<QuestionsResponse>('/api/lms/question-bank?status=PUBLISHED&limit=100'), enabled });
  const create = useMutation({ mutationFn: () => { const form = new FormData(); form.set('skill', skill); form.set('level', level); form.set('difficulty', difficulty); form.set('prompt', prompt); form.set('options', JSON.stringify(options.split('\n').map(x => x.trim()).filter(Boolean))); form.set('correctAnswer', answer); form.set('explanation', explanation); form.set('status', 'PUBLISHED'); if (audio) form.set('file', audio); return uploadForm<{ question: Question }>('/api/lms/question-bank', form); }, onSuccess: () => { setPrompt(''); setOptions(''); setAnswer(''); setExplanation(''); setAudio(null); void qc.invalidateQueries({ queryKey: ['exam-question-bank'] }); } });
  if (!canManage) return <div className="rounded-lg border border-line bg-white p-5"><h2 className="text-sm font-semibold">Ngân hàng câu hỏi</h2><p className="mt-2 text-sm text-muted">Câu hỏi được quản lý bởi giảng viên phụ trách.</p></div>;
  const rows = bank.data?.data.questions ?? [];
  return <div className="space-y-4"><form onSubmit={e => { e.preventDefault(); create.mutate(); }} className="rounded-lg border border-line bg-white p-4"><h2 className="text-sm font-semibold">Tạo câu hỏi</h2><div className="mt-3 grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-medium text-muted">Kỹ năng<select value={skill} onChange={e => setSkill(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm"><option value="LISTENING">Nghe</option><option value="READING">Đọc</option><option value="WRITING">Viết</option><option value="SPEAKING">Nói</option><option value="GRAMMAR">Ngữ pháp</option><option value="VOCAB">Từ vựng</option></select></label>
    <label className="text-xs font-medium text-muted">Cấp độ<input value={level} onChange={e => setLevel(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm" /></label>
    <label className="text-xs font-medium text-muted">Độ khó (1–5)<input type="number" min="1" max="5" value={difficulty} onChange={e => setDifficulty(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm" /></label>
    <label className="text-xs font-medium text-muted">Câu hỏi<textarea required rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} className="mt-1 w-full rounded-md border border-line px-3 py-2 text-sm" /></label>
    <label className="text-xs font-medium text-muted">Các lựa chọn (mỗi dòng một lựa chọn)<textarea required rows={4} value={options} onChange={e => setOptions(e.target.value)} className="mt-1 w-full rounded-md border border-line px-3 py-2 text-sm" /></label>
    <label className="text-xs font-medium text-muted">Đáp án đúng<input required value={answer} onChange={e => setAnswer(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm" /></label>
    <label className="text-xs font-medium text-muted">Giải thích (ẩn khi thi)<input value={explanation} onChange={e => setExplanation(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm" /></label>
    {skill === 'LISTENING' && <label className="text-xs font-medium text-muted">Audio MP3/WAV, tối đa 10MB<input required type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" onChange={e => setAudio(e.target.files?.[0] ?? null)} className="mt-1 block h-10 w-full rounded-md border border-line p-1.5 text-xs" /></label>}
  </div>{create.isError && <p role="alert" className="mt-3 text-sm text-danger">{errorMessage(create.error)}</p>}<button disabled={create.isPending || !prompt.trim() || !answer.trim()} className="mt-3 inline-flex h-10 items-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50"><Plus size={15} />{create.isPending ? 'Đang lưu…' : 'Lưu câu hỏi'}</button></form>
  {bank.isLoading ? <div className="h-28 animate-pulse rounded-lg bg-white" /> : bank.isError ? <div className="rounded-lg border border-danger/20 bg-white p-4 text-sm">Không tải được ngân hàng câu hỏi. <button className="text-brand" onClick={() => void bank.refetch()}>Thử lại</button></div> : rows.length === 0 ? <div className="rounded-lg border border-line bg-white p-8 text-center text-sm text-muted">Chưa có câu hỏi đã xuất bản.</div> : <div className="space-y-2">{rows.map(q => <article key={q.id} className="rounded-lg border border-line bg-white p-3"><div className="flex items-center gap-2 text-xs text-muted"><span className="font-medium text-accent">{skillName[q.skill]}</span><span>{q.level} · độ khó {q.difficulty}</span>{q.audioUrl && <><AudioLines size={15} aria-label="Có audio" /><span className="text-xs text-muted">Có audio</span></>}</div><p className="mt-1 whitespace-pre-wrap text-sm">{q.prompt}</p><p className="mt-2 text-xs text-muted">{q.options.join(' · ')}</p></article>)}</div>}</div>;
}

function ExamMaker({ classes, exams, refetch, enabled }: { classes: Array<{ id: string; code: string; name: string }>; exams: Exam[]; refetch: () => void; enabled: boolean }) {
  const bank = useQuery({ queryKey: ['exam-question-bank'], queryFn: () => apiFetch<QuestionsResponse>('/api/lms/question-bank?status=PUBLISHED&limit=100'), enabled });
  const [classId, setClassId] = useState(''); const [title, setTitle] = useState(''); const [type, setType] = useState('QUIZ'); const [minutes, setMinutes] = useState('30'); const [selected, setSelected] = useState<string[]>([]); const [error, setError] = useState('');
  const create = useMutation({ mutationFn: () => apiFetch<{ exam: Exam }>('/api/lms/exams', { method: 'POST', body: { title, type, classId, durationMinutes: Number(minutes), shuffleQuestions: true, shuffleOptions: true, questionIds: selected } }), onSuccess: async r => { const id = r.data.exam.id; await apiFetch(`/api/lms/exams/${id}`, { method: 'PATCH', body: { isPublished: true } }); setTitle(''); setSelected([]); setError(''); refetch(); } });
  return <form onSubmit={e => { e.preventDefault(); setError(''); create.mutate(); }} className="rounded-lg border border-line bg-white p-4"><h2 className="text-sm font-semibold">Tạo đề thi</h2><div className="mt-3 grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-medium text-muted">Lớp<select required value={classId} onChange={e => setClassId(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm"><option value="">Chọn lớp</option>{classes.map(c => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label>
    <label className="text-xs font-medium text-muted">Tên đề<input required value={title} onChange={e => setTitle(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm" /></label>
    <label className="text-xs font-medium text-muted">Loại<select value={type} onChange={e => setType(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm"><option value="QUIZ">Kiểm tra nhanh</option><option value="MIDTERM">Giữa kỳ</option><option value="FINAL">Cuối kỳ</option></select></label>
    <label className="text-xs font-medium text-muted">Thời lượng (phút)<input type="number" min="1" max="240" value={minutes} onChange={e => setMinutes(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm" /></label>
    <fieldset className="sm:col-span-2"><legend className="text-xs font-medium text-muted">Câu hỏi đã xuất bản</legend>{bank.isLoading ? <div className="mt-2 h-12 animate-pulse rounded bg-slate-100" /> : <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">{(bank.data?.data.questions ?? []).map(q => <label key={q.id} className="flex items-start gap-2 rounded-md border border-line p-2 text-xs"><input type="checkbox" checked={selected.includes(q.id)} onChange={e => setSelected(s => e.target.checked ? [...s, q.id] : s.filter(id => id !== q.id))} /><span><b>{skillName[q.skill]}</b> · {q.prompt}</span></label>)}</div>}</fieldset>
  </div>{(create.isError || error) && <p role="alert" className="mt-3 text-sm text-danger">{error || errorMessage(create.error)}</p>}<button disabled={create.isPending || !classId || !title.trim() || selected.length === 0} className="mt-3 h-10 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50">Tạo và xuất bản</button></form>;
}

function ExamTake({ attemptId, onExit }: { attemptId: string; onExit: () => void }) {
  const qc = useQueryClient(); const [remaining, setRemaining] = useState(-1); const [answers, setAnswers] = useState<Record<string, string>>({}); const [result, setResult] = useState<Result | null>(null); const [message, setMessage] = useState('');
  const attempt = useQuery({ queryKey: ['exam-attempt', attemptId], queryFn: () => apiFetch<AttemptResponse>(`/api/lms/attempts/${attemptId}`), refetchInterval: 15_000 });
  useEffect(() => { if (attempt.data) { setRemaining(attempt.data.data.attempt.remainingSeconds); const saved = attempt.data.data.attempt.questions.reduce<Record<string, string>>((acc, q) => { if (q.selectedAnswer) acc[q.id] = q.selectedAnswer; return acc; }, {}); setAnswers(saved); } }, [attempt.data]);
  useEffect(() => { if (remaining <= 0 || result) return; const id = window.setInterval(() => setRemaining(v => Math.max(0, v - 1)), 1000); return () => window.clearInterval(id); }, [remaining, result]);
  const save = useMutation({ mutationFn: () => apiFetch(`/api/lms/attempts/${attemptId}/answers`, { method: 'PUT', body: { answers: Object.entries(answers).map(([questionId, answer]) => ({ questionId, answer })) } }), onSuccess: () => setMessage('Đã lưu câu trả lời.'), onError: e => setMessage(errorMessage(e)) });
  const submit = useMutation({ mutationFn: () => apiFetch<ResultResponse>(`/api/lms/attempts/${attemptId}/submit`, { method: 'POST' }), onSuccess: r => { setResult(r.data.result); void qc.invalidateQueries({ queryKey: ['exam-attempts'] }); }, onError: e => setMessage(errorMessage(e)) });
  useEffect(() => { if (result) return; const send = (event: 'TAB_HIDDEN' | 'WINDOW_BLUR') => { void apiFetch(`/api/lms/attempts/${attemptId}/proctor-events`, { method: 'POST', body: { event } }).catch(() => undefined); }; const visibility = () => { if (document.visibilityState === 'hidden') send('TAB_HIDDEN'); }; const blur = () => send('WINDOW_BLUR'); document.addEventListener('visibilitychange', visibility); window.addEventListener('blur', blur); return () => { document.removeEventListener('visibilitychange', visibility); window.removeEventListener('blur', blur); }; }, [attemptId, result]);
  useEffect(() => { if (remaining === 0 && attempt.data && !attempt.data.data.attempt.submittedAt && !result) submit.mutate(); }, [remaining, attempt.data, result]);
  const row = attempt.data?.data.attempt;
  if (attempt.isLoading) return <div className="h-48 animate-pulse rounded-lg border border-line bg-white" />;
  if (attempt.isError || !row) return <div className="rounded-lg border border-danger/20 bg-white p-5">Không tải được lượt thi. <button className="text-brand" onClick={() => void attempt.refetch()}>Thử lại</button></div>;
  if (result || row.submittedAt) return <section className="rounded-lg border border-line bg-white p-5"><CheckCircle2 className="text-accent" size={24} /><h2 className="mt-2 text-lg font-semibold">Đã nộp bài</h2><p className="mt-1 text-sm text-muted">Điểm: {result?.totalScore ?? row.totalScore ?? '—'}{result?.maxScore !== null && result?.maxScore !== undefined ? ` / ${result.maxScore}` : ''} · {result?.autoSubmitted || row.autoSubmitted ? 'Hệ thống tự nộp khi hết giờ' : 'Nộp lúc ' + fmt(result?.submittedAt ?? row.submittedAt!)}</p><button onClick={onExit} className="mt-4 h-10 rounded-md border border-line px-3 text-sm">Quay lại danh sách đề</button></section>;
  const questions = row.questions ?? [];
  return <section className="min-w-0 space-y-4"><header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-3"><div><p className="text-xs text-muted">Đang làm bài · {questions.length} câu</p><h2 className="text-sm font-semibold">{row.examTitle}</h2></div><div className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold tabular-nums ${remaining <= 60 ? 'bg-danger-soft text-danger' : 'bg-slate-50 text-brand'}`}><Clock3 size={16} />{formatLeft(remaining)}</div></header>
    <div className="space-y-3">{questions.map((q, i) => <article key={q.id} className="rounded-lg border border-line bg-white p-4"><div className="flex items-start justify-between gap-3"><p className="text-xs font-semibold text-accent">Câu {i + 1} · {skillName[q.skill] ?? q.skill} · {q.points} điểm</p><span className="text-xs text-muted">{q.level}</span></div><p className="mt-2 whitespace-pre-wrap text-sm leading-6">{q.prompt}</p>{q.audioUrl && <ProtectedAudio url={q.audioUrl} label={`Audio câu ${i + 1}`} />}
      <fieldset className="mt-3 space-y-2">{q.options.map((option, index) => <label key={`${q.id}-${index}`} className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${answers[q.id] === option ? 'border-brand bg-slate-50' : 'border-line'}`}><input type="radio" name={`question-${q.id}`} checked={answers[q.id] === option} onChange={() => setAnswers(current => ({ ...current, [q.id]: option }))} /><span className="min-w-0 break-words">{option}</span></label>)}</fieldset>
    </article>)}</div>
    <div className="sticky bottom-16 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-3"><p className="text-xs text-muted">Đã trả lời {Object.keys(answers).length}/{questions.length} · tab chuyển: {row.tabSwitchCount}</p><div className="flex gap-2"><button disabled={save.isPending} onClick={() => save.mutate()} className="h-10 rounded-md border border-line px-3 text-sm">Lưu bài</button><button disabled={submit.isPending} onClick={() => { if (window.confirm('Nộp bài và kết thúc lượt thi?')) submit.mutate(); }} className="h-10 rounded-md bg-brand px-3 text-sm font-medium text-white">Nộp bài</button></div></div>{message && <p role="status" className="text-sm text-muted">{message}</p>}</section>;
}

export default function ExamsPage() {
  const [params, setParams] = useSearchParams(); const [tab, setTab] = useState(params.get('tab') === 'bank' ? 'bank' : 'exams'); const [attemptId, setAttemptId] = useState(params.get('attempt') ?? ''); const { hasPermission, status } = useAuth(); const canManage = hasPermission('lms.manage_exam'); const qc = useQueryClient();
  const auth: AuthGate = { ready: status === 'authenticated', hasToken: Boolean(getAccessToken()) };
  const exams = useQuery({ queryKey: ['lms-exams', auth.ready], queryFn: () => apiFetch<ExamsResponse>('/api/lms/exams'), enabled: auth.ready && auth.hasToken });
  const sessions = useQuery({ queryKey: ['lms-sessions', auth.ready], queryFn: () => apiFetch<{ sessions: Array<{ class: { id: string; code: string; name: string } }> }>('/api/lms/sessions'), enabled: auth.ready && auth.hasToken && canManage });
  const classes = useMemo(() => [...new Map((sessions.data?.data.sessions ?? []).map(s => [s.class.id, s.class])).values()], [sessions.data]);
  const start = useMutation({ mutationFn: (id: string) => apiFetch<AttemptResponse>(`/api/lms/exams/${id}/start`, { method: 'POST' }), onSuccess: r => { setAttemptId(r.data.attempt.id); } });
  useEffect(() => { const next = new URLSearchParams(params); if (attemptId) next.set('attempt', attemptId); else next.delete('attempt'); next.set('tab', tab); if (next.toString() !== params.toString()) setParams(next, { replace: true }); }, [tab, attemptId]);
  if (attemptId) return <main className="min-w-0"><button onClick={() => setAttemptId('')} className="mb-3 inline-flex items-center gap-2 text-sm text-brand"><ArrowLeft size={15} /> Trở lại</button><ExamTake attemptId={attemptId} onExit={() => setAttemptId('')} /></main>;
  const rows = exams.data?.data.exams ?? [];
  return <main className="min-w-0"><header className="mb-5 border-b border-line pb-5"><p className="text-xs font-medium uppercase tracking-wide text-muted">Học vụ / Thi trực tuyến</p><h1 className="mt-1 text-[22px] font-semibold tracking-tight">Ngân hàng câu hỏi & kỳ thi</h1><p className="mt-1 text-sm text-muted">Đề được trộn riêng cho từng lượt; thời hạn do máy chủ kiểm soát.</p></header>
    {canManage && <div role="tablist" className="mb-4 flex gap-2 border-b border-line"><button role="tab" aria-selected={tab === 'exams'} onClick={() => setTab('exams')} className={`border-b-2 px-3 py-2 text-sm ${tab === 'exams' ? 'border-brand text-brand' : 'border-transparent text-muted'}`}>Đề thi</button><button role="tab" aria-selected={tab === 'bank'} onClick={() => setTab('bank')} className={`border-b-2 px-3 py-2 text-sm ${tab === 'bank' ? 'border-brand text-brand' : 'border-transparent text-muted'}`}>Ngân hàng câu hỏi</button></div>}
    {!auth.ready || !auth.hasToken ? <div className="h-28 animate-pulse rounded-lg border border-line bg-white" aria-label="Đang chuẩn bị phiên làm bài" /> : canManage && tab === 'bank' ? <BankPanel canManage={canManage} enabled={auth.ready && auth.hasToken} /> : <div className="space-y-4">{canManage && <ExamMaker classes={classes} exams={rows} refetch={() => void qc.invalidateQueries({ queryKey: ['lms-exams'] })} enabled={auth.ready && auth.hasToken} />}{exams.isLoading ? <div className="h-28 animate-pulse rounded-lg bg-white" /> : exams.isError ? <div className="rounded-lg border border-danger/20 bg-white p-5"><AlertTriangle className="text-danger" />Không tải được danh sách đề. <button className="text-brand" onClick={() => void exams.refetch()}>Thử lại</button></div> : rows.length === 0 ? <div className="rounded-lg border border-line bg-white p-10 text-center"><CircleHelp className="mx-auto text-muted" /><p className="mt-2 text-sm text-muted">Chưa có đề thi trong phạm vi của bạn.</p></div> : <div className="space-y-3">{rows.map(exam => { const attempt = exam.attempts?.[0]; return <article key={exam.id} className="rounded-lg border border-line bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-medium text-accent">{typeName[exam.type] ?? exam.type} · {exam.class?.code ?? 'Lớp'}</p><h2 className="mt-1 text-base font-semibold">{exam.title}</h2><p className="mt-1 text-xs text-muted">{exam.durationMinutes} phút · {exam._count?.questions ?? exam._count?.examQuestions ?? 0} câu · trộn câu hỏi và lựa chọn</p>{exam.startsAt && <p className="mt-1 text-xs text-muted">Mở {fmt(exam.startsAt)}{exam.endsAt ? ` · đóng ${fmt(exam.endsAt)}` : ''}</p>}</div>{canManage ? <span className={`rounded-md px-2 py-1 text-xs ${exam.isPublished ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{exam.isPublished ? 'Đã xuất bản' : 'Bản nháp'}</span> : attempt?.submittedAt ? <span className="rounded-md bg-success-soft px-2 py-1 text-xs text-success">Đã làm · {attempt.totalScore ?? '—'} điểm</span> : <button disabled={start.isPending || !exam.isPublished} onClick={() => start.mutate(exam.id)} className="inline-flex h-10 items-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50">{attempt ? 'Tiếp tục' : 'Bắt đầu'} <ArrowRight size={15} /></button>}</div>{start.isError && <p role="alert" className="mt-2 text-sm text-danger">{errorMessage(start.error)}</p>}{canManage && <div className="mt-2 text-xs text-muted">Lượt làm: {exam._count?.attempts ?? 0}</div>}</article>; })}</div>}</div>}
  </main>;
}
