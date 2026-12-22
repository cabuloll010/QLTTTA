import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, Bot, Database, FileText, Pencil, Plus, RefreshCw, Send, Table2, Trash2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, Pie, PieChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../app/AuthProvider';
import { apiFetch } from '../../lib/api';

type KnowledgeDoc = { id: string; title: string; category: string; content: string; isActive: boolean; createdAt: string; updatedAt: string };
type KnowledgeResponse = { documents: KnowledgeDoc[] };
type ChatResponse = { answer: string; sources: Array<{ id: string; title: string; category: string }> };
type ChatTurn = { question: string; answer: string; sources: Array<{ id: string; title: string; category: string }> };
type ChartSuggestion = { type: 'bar' | 'line' | 'pie' | 'table'; xKey: string | null; yKey: string | null; label: string };
type SqlResponse = { available: boolean; message: string; sql: string | null; columns: string[]; rows: Array<Record<string, unknown>>; chart: ChartSuggestion; samples: Array<{ id: number; question: string }>; total: number };

const CATEGORY_LABEL: Record<string, string> = { POLICY: 'Nội quy', COURSE: 'Khóa học', FAQ: 'Hỏi đáp', SCHEDULE: 'Lịch khai giảng' };
const CHART_COLORS = ['#1E3A8A', '#0F766E', '#B45309', '#15803D', '#7C3AED'];
const dateText = (value: string) => new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
const displayValue = (value: unknown) => value === null || value === undefined ? '—' : typeof value === 'number' ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value) : String(value);

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-lg border border-danger/20 bg-white p-5 text-center">
      <AlertTriangle className="mx-auto text-danger" size={20} strokeWidth={1.75} />
      <p className="mt-2 text-sm text-ink">{message}</p>
      <button onClick={onRetry} className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-brand"><RefreshCw size={14} strokeWidth={1.75} /> Thử lại</button>
    </div>
  );
}

function ChatPanel() {
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [errorText, setErrorText] = useState('');
  const chat = useMutation({
    mutationFn: (value: string) => apiFetch<ChatResponse>('/api/ai/chat', { method: 'POST', body: { question: value } }),
    onSuccess: (payload, value) => {
      setTurns((current) => [{ question: value, answer: payload.data.answer, sources: payload.data.sources }, ...current]);
      setQuestion('');
      setErrorText('');
    },
    onError: (error) => setErrorText(error instanceof Error ? error.message : 'Không thể gửi câu hỏi lúc này.'),
  });
  return (
    <div className="space-y-4">
      <section className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
        <h2 className="text-sm font-semibold text-ink">Trợ lý hỏi đáp nội quy & khóa học</h2>
        <p className="mt-1 text-xs text-muted">Câu trả lời chỉ dựa trên tài liệu tri thức đang hoạt động và luôn kèm nguồn tham chiếu.</p>
        <form className="mt-4" onSubmit={(event) => { event.preventDefault(); const value = question.trim(); if (value.length >= 3) chat.mutate(value); }}>
          <label htmlFor="ai-question" className="text-xs font-medium text-muted">Câu hỏi của bạn</label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <textarea id="ai-question" value={question} onChange={(event) => setQuestion(event.target.value)} rows={2} maxLength={2000} placeholder="Ví dụ: Học viên cần tham gia bao nhiêu phần trăm số buổi để được xét hoàn thành khóa?" className="min-h-11 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand" />
            <button type="submit" disabled={chat.isPending || question.trim().length < 3} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50">
              <Send size={15} strokeWidth={1.75} /> {chat.isPending ? 'Đang tra cứu…' : 'Gửi câu hỏi'}
            </button>
          </div>
        </form>
        {errorText && <p role="alert" className="mt-2 text-xs text-danger">{errorText}</p>}
      </section>
      {chat.isPending && <div className="space-y-3 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4"><div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" /><div className="h-4 w-5/6 animate-pulse rounded bg-slate-100" /><div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" /></div>}
      {turns.length === 0 && !chat.isPending ? (
        <div className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] px-4 py-10 text-center">
          <Bot className="mx-auto text-muted" size={22} strokeWidth={1.75} />
          <p className="mt-2 text-sm text-muted">Chưa có câu hỏi nào trong phiên này. Hãy thử hỏi về nội quy, học phí hoặc lịch khai giảng.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {turns.map((turn, index) => (
            <article key={`${index}-${turn.question}`} className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Câu hỏi</p>
              <p className="mt-1 text-sm font-medium text-ink">{turn.question}</p>
              <p className="mt-3 text-xs font-medium uppercase tracking-wide text-muted">Trả lời</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-6 text-ink">{turn.answer}</p>
              {turn.sources.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <p className="text-xs font-medium text-muted">Nguồn trích dẫn</p>
                  <ul className="mt-1.5 space-y-1">
                    {turn.sources.map((source) => (
                      <li key={source.id} className="flex items-center gap-2 text-xs text-muted"><FileText size={13} strokeWidth={1.75} /><span className="text-ink">{source.title}</span><span>· {CATEGORY_LABEL[source.category] ?? source.category}</span></li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function ResultChart({ chart, rows }: { chart: ChartSuggestion; rows: Array<Record<string, unknown>> }) {
  if (!chart.xKey || !chart.yKey || rows.length === 0) return null;
  const data = rows.slice(0, 12).map((row) => ({ label: String(row[chart.xKey as string] ?? ''), value: Number(row[chart.yKey as string]) || 0 }));
  return (
    <div className="h-64 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
      <p className="mb-2 text-xs font-medium text-muted">{chart.label}</p>
      <ResponsiveContainer width="100%" height="88%">
        {chart.type === 'line' ? (
          <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} width={44} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }} />
            <Line type="monotone" dataKey="value" stroke="#1E3A8A" strokeWidth={2} dot={{ r: 3 }} />
          </LineChart>
        ) : chart.type === 'pie' ? (
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="label" outerRadius={84} innerRadius={42}>
              {data.map((entry, index) => <Cell key={entry.label} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
            </Pie>
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }} />
          </PieChart>
        ) : (
          <BarChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} width={44} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }} />
            <Bar dataKey="value" fill="#1E3A8A" radius={[4, 4, 0, 0]} maxBarSize={44} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

function TextToSqlPanel() {
  const [question, setQuestion] = useState('');
  const [errorText, setErrorText] = useState('');
  const ask = useMutation({
    mutationFn: (value: string) => apiFetch<SqlResponse>('/api/ai/text-to-sql', { method: 'POST', body: { question: value } }),
    onSuccess: () => setErrorText(''),
    onError: (error) => setErrorText(error instanceof Error ? error.message : 'Không thể thực hiện truy vấn.'),
  });
  const result = ask.data?.data;
  function run(value: string) { setQuestion(value); ask.mutate(value); }
  return (
    <div className="space-y-4">
      <section className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
        <div className="flex items-start gap-2"><Database size={18} strokeWidth={1.75} className="mt-0.5 text-brand" /><div><h2 className="text-sm font-semibold text-ink">Trợ lý AI Text-to-SQL chỉ đọc</h2><p className="mt-1 text-xs text-muted">Chạy bằng kết nối <span className="font-mono">ai_readonly</span> trên 8 view thống kê. Mọi truy vấn ghi, DDL hoặc ngoài whitelist bị chặn trước khi tới cơ sở dữ liệu.</p></div></div>
        <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); const value = question.trim(); if (value.length >= 5) ask.mutate(value); }}>
          <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1000} aria-label="Câu hỏi phân tích dữ liệu" placeholder="Nhập câu hỏi phân tích hoặc chọn câu hỏi mẫu bên dưới…" className="h-10 min-w-0 flex-1 rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" />
          <button type="submit" disabled={ask.isPending || question.trim().length < 5} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50"><Table2 size={15} strokeWidth={1.75} /> {ask.isPending ? 'Đang phân tích…' : 'Hỏi dữ liệu'}</button>
        </form>
        {errorText && <p role="alert" className="mt-2 text-xs text-danger">{errorText}</p>}
        <div className="mt-4 border-t border-line pt-3">
          <p className="text-xs font-medium text-muted">Câu hỏi mẫu</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(result?.samples ?? []).map((sample) => (
              <button key={sample.id} type="button" disabled={ask.isPending} onClick={() => run(sample.question)} className="rounded-md border border-line bg-slate-50 px-2.5 py-1.5 text-left text-xs text-ink hover:border-brand hover:text-brand disabled:opacity-50">{sample.question}</button>
            ))}
          </div>
        </div>
      </section>
      {ask.isPending && <div className="space-y-3 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4"><div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" /><div className="h-28 animate-pulse rounded bg-slate-100" /></div>}
      {result && (
        <>
          <section className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-ink">{result.message}</p><span className="text-xs text-muted tabular-nums">{result.total} dòng</span></div>
            {result.sql && <pre className="mt-3 overflow-x-auto rounded-md border border-line bg-slate-50 p-3 font-mono text-xs leading-5 text-ink">{result.sql}</pre>}
          </section>
          {result.available && result.rows.length > 0 && <ResultChart chart={result.chart} rows={result.rows} />}
          {result.available && result.rows.length > 0 ? (
            <section className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs font-medium text-muted"><tr>{result.columns.map((column) => <th key={column} className="whitespace-nowrap px-4 py-2.5">{column}</th>)}</tr></thead>
                  <tbody className="divide-y divide-line">{result.rows.map((row, rowIndex) => <tr key={rowIndex}>{result.columns.map((column) => <td key={column} className="whitespace-nowrap px-4 py-2.5 tabular-nums text-ink">{displayValue(row[column])}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </section>
          ) : result.available ? (
            <div className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] px-4 py-10 text-center"><Table2 className="mx-auto text-muted" size={22} strokeWidth={1.75} /><p className="mt-2 text-sm text-muted">Truy vấn hợp lệ nhưng chưa có dòng dữ liệu phù hợp.</p></div>
          ) : null}
        </>
      )}
    </div>
  );
}

function KnowledgePanel() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('search') ?? '';
  const category = searchParams.get('category') ?? '';
  const [editing, setEditing] = useState<KnowledgeDoc | null>(null);
  const [title, setTitle] = useState('');
  const [docCategory, setDocCategory] = useState('POLICY');
  const [content, setContent] = useState('');
  const [formError, setFormError] = useState('');
  const query = useQuery({
    queryKey: ['ai-knowledge', search, category],
    queryFn: () => apiFetch<KnowledgeResponse>(`/api/ai/knowledge?${new URLSearchParams({ ...(search ? { search } : {}), ...(category ? { category } : {}), limit: '50' }).toString()}`),
  });
  const save = useMutation({
    mutationFn: () => editing
      ? apiFetch(`/api/ai/knowledge/${editing.id}`, { method: 'PATCH', body: { title, category: docCategory, content } })
      : apiFetch('/api/ai/knowledge', { method: 'POST', body: { title, category: docCategory, content } }),
    onSuccess: () => {
      setEditing(null); setTitle(''); setContent(''); setFormError('');
      void qc.invalidateQueries({ queryKey: ['ai-knowledge'] });
    },
    onError: (error) => setFormError(error instanceof Error ? error.message : 'Không thể lưu tài liệu.'),
  });
  const archive = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/ai/knowledge/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ai-knowledge'] }),
  });
  const documents = query.data?.data.documents ?? [];

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value); else next.delete(key);
    setSearchParams(next, { replace: true });
  }
  function startEdit(doc: KnowledgeDoc) { setEditing(doc); setTitle(doc.title); setDocCategory(doc.category); setContent(doc.content); setFormError(''); }
  function resetForm() { setEditing(null); setTitle(''); setDocCategory('POLICY'); setContent(''); setFormError(''); }

  return (
    <div className="space-y-4">
      <section className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
        <div className="flex items-center justify-between gap-3">
          <div><h2 className="text-sm font-semibold text-ink">{editing ? 'Sửa tài liệu tri thức' : 'Thêm tài liệu tri thức'}</h2><p className="mt-0.5 text-xs text-muted">Nội dung đang hoạt động được dùng để chatbot tra cứu và trích dẫn.</p></div>
          {editing && <button onClick={resetForm} className="rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-slate-50">Hủy sửa</button>}
        </div>
        <form className="mt-4 grid gap-3" onSubmit={(event) => { event.preventDefault(); setFormError(''); save.mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <label className="block text-xs font-medium text-muted">Tiêu đề<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
            <label className="block text-xs font-medium text-muted">Nhóm
              <select value={docCategory} onChange={(event) => setDocCategory(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
                {Object.entries(CATEGORY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-xs font-medium text-muted">Nội dung<textarea value={content} onChange={(event) => setContent(event.target.value)} rows={4} maxLength={20000} required className="mt-1.5 w-full rounded-md border border-line px-3 py-2 text-sm leading-6 text-ink outline-none focus:border-brand" /></label>
          <div className="flex items-center gap-3">
            <button type="submit" disabled={save.isPending} className="inline-flex h-10 items-center gap-2 rounded-md bg-brand px-3 text-sm font-medium text-white disabled:opacity-50"><Plus size={15} strokeWidth={1.75} /> {save.isPending ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Thêm tài liệu'}</button>
            {formError && <p role="alert" className="text-xs text-danger">{formError}</p>}
          </div>
        </form>
      </section>

      <section className="rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <input value={search} onChange={(event) => updateFilter('search', event.target.value)} placeholder="Tìm tiêu đề hoặc nội dung…" aria-label="Tìm tài liệu" className="h-9 min-w-0 flex-1 rounded-md border border-line px-3 text-sm outline-none focus:border-brand" />
          <select value={category} onChange={(event) => updateFilter('category', event.target.value)} aria-label="Lọc nhóm tài liệu" className="h-9 rounded-lg border border-line bg-white px-2 text-xs text-ink">
            <option value="">Tất cả nhóm</option>
            {Object.entries(CATEGORY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {query.isLoading ? (
          <div className="space-y-3 p-4"><div className="h-12 animate-pulse rounded bg-slate-100" /><div className="h-12 animate-pulse rounded bg-slate-100" /><div className="h-12 animate-pulse rounded bg-slate-100" /></div>
        ) : query.isError ? (
          <div className="p-4"><ErrorState message="Không tải được danh sách tài liệu tri thức." onRetry={() => void query.refetch()} /></div>
        ) : documents.length === 0 ? (
          <div className="px-4 py-10 text-center"><BookOpen className="mx-auto text-muted" size={22} strokeWidth={1.75} /><p className="mt-2 text-sm text-muted">Chưa có tài liệu nào phù hợp. Hãy thêm nội quy hoặc thông tin khóa học đầu tiên.</p></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs font-medium text-muted">
                <tr><th className="px-4 py-2.5">Tài liệu</th><th className="px-4 py-2.5">Nhóm</th><th className="px-4 py-2.5">Trạng thái</th><th className="px-4 py-2.5">Cập nhật</th><th className="px-4 py-2.5 text-right">Thao tác</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {documents.map((doc) => (
                  <tr key={doc.id}>
                    <td className="max-w-md px-4 py-3"><p className="truncate font-medium text-ink">{doc.title}</p><p className="mt-0.5 line-clamp-1 text-xs text-muted">{doc.content}</p></td>
                    <td className="px-4 py-3 text-xs text-muted">{CATEGORY_LABEL[doc.category] ?? doc.category}</td>
                    <td className="px-4 py-3"><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${doc.isActive ? 'bg-success-soft text-success' : 'bg-slate-100 text-muted'}`}>{doc.isActive ? 'Đang hoạt động' : 'Đã lưu trữ'}</span></td>
                    <td className="px-4 py-3 text-xs tabular-nums text-muted">{dateText(doc.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <button title="Sửa tài liệu" aria-label={`Sửa ${doc.title}`} onClick={() => startEdit(doc)} className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-brand hover:bg-slate-50"><Pencil size={14} strokeWidth={1.75} /></button>
                        {doc.isActive && <button title="Lưu trữ tài liệu" aria-label={`Lưu trữ ${doc.title}`} disabled={archive.isPending} onClick={() => { if (window.confirm(`Lưu trữ tài liệu “${doc.title}”?`)) archive.mutate(doc.id); }} className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-danger hover:bg-danger-soft"><Trash2 size={14} strokeWidth={1.75} /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

type TabKey = 'chat' | 'sql' | 'documents';

export default function AiPage() {
  const { hasPermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = hasPermission('system.manage');
  const canChat = canManage || hasPermission('ai.chatbot');
  const canSql = canManage || hasPermission('ai.text_to_sql');
  const tabs: Array<{ key: TabKey; label: string }> = [
    ...(canChat ? [{ key: 'chat' as const, label: 'Chatbot RAG' }] : []),
    ...(canSql ? [{ key: 'sql' as const, label: 'Trợ lý Text-to-SQL' }] : []),
    ...(canManage ? [{ key: 'documents' as const, label: 'Tài liệu tri thức' }] : []),
  ];
  const requestedTab = searchParams.get('tab') as TabKey | null;
  const tab = tabs.some((item) => item.key === requestedTab) ? (requestedTab as TabKey) : tabs[0]?.key ?? 'chat';

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">Trợ lý AI học vụ</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Hỏi đáp trên tài liệu nội bộ và phân tích số liệu có kiểm soát. Khi mô hình AI chưa cấu hình hoặc lỗi, hệ thống trả về trạng thái an toàn và nguồn dữ liệu liên quan.</p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Phân mục AI">
          {tabs.map((item) => (
            <button key={item.key} role="tab" aria-selected={tab === item.key} onClick={() => { const next = new URLSearchParams(searchParams); if (item.key === tabs[0]?.key) next.delete('tab'); else next.set('tab', item.key); setSearchParams(next, { replace: true }); }} className={`rounded-md border px-3 py-1.5 text-xs font-medium ${tab === item.key ? 'border-brand bg-brand text-white' : 'border-line bg-white text-muted hover:bg-slate-50'}`}>{item.label}</button>
          ))}
        </div>
      </div>
      {tab === 'documents' ? <KnowledgePanel /> : tab === 'sql' ? <TextToSqlPanel /> : <ChatPanel />}
    </section>
  );
}
