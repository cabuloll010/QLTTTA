import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, ChevronLeft, ChevronRight, Clock3, Filter, KeyRound, RefreshCw, Search, Shield, ShieldAlert, ShieldCheck, UserRound, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

type AuditActor = { id: string; fullName: string; email: string; count: number };
type AuditItem = {
  id: string;
  actor: { id: string; fullName: string; email: string } | null;
  action: string;
  entity: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
};
type Session = {
  id: string;
  userId: string;
  user: { id: string; fullName: string; email: string };
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
};
type Tab = 'audit' | 'sessions';

const PAGE_SIZE = 20;

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(-2).map((part) => part[0] ?? '').join('').toLocaleUpperCase('vi-VN');
}

function JsonValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>;
  return <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-slate-50 p-3 font-mono text-[11px] leading-5 text-slate-700">{JSON.stringify(value, null, 2)}</pre>;
}

function SkeletonRows() {
  return <div className="divide-y divide-line">{Array.from({ length: 6 }, (_, index) => <div key={index} className="grid grid-cols-[1.2fr_1fr_0.8fr_1fr] gap-4 px-4 py-4"><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /></div>)}</div>;
}

function StatusPill({ status }: { status: Session['status'] }) {
  const styles = status === 'ACTIVE' ? 'bg-success-soft text-success' : status === 'REVOKED' ? 'bg-danger-soft text-danger' : 'bg-slate-100 text-slate-600';
  const label = status === 'ACTIVE' ? 'Đang hoạt động' : status === 'REVOKED' ? 'Đã thu hồi' : 'Hết hạn';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${styles}`}>{label}</span>;
}

export default function SecurityPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') === 'sessions' ? 'sessions' : 'audit') as Tab;
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const actorId = params.get('actorId') ?? '';
  const action = params.get('action') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const sortBy = params.get('sortBy') ?? 'createdAt';
  const sortOrder = params.get('sortOrder') ?? 'desc';
  const userId = params.get('userId') ?? '';
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    document.title = 'Trung tâm An toàn & Giám sát | Meridian';
  }, []);

  const query = useMemo(() => {
    const value = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), sortBy, sortOrder });
    if (actorId) value.set('actorId', actorId);
    if (action) value.set('action', action);
    if (from) value.set('from', from);
    if (to) value.set('to', to);
    return value.toString();
  }, [page, actorId, action, from, to, sortBy, sortOrder]);

  const auditQuery = useQuery({
    queryKey: ['audit-logs', query],
    queryFn: () => apiFetch<{ items: AuditItem[] }>(`/api/audit-logs?${query}`),
    enabled: tab === 'audit',
  });
  const actorsQuery = useQuery({
    queryKey: ['audit-actors'],
    queryFn: () => apiFetch<{ actors: AuditActor[] }>('/api/audit-logs/actors'),
    enabled: tab === 'audit',
  });
  const sessionsQuery = useQuery({
    queryKey: ['audit-sessions', userId],
    queryFn: () => apiFetch<{ sessions: Session[] }>(`/api/audit-logs/sessions${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`),
    enabled: tab === 'sessions',
  });

  const items = auditQuery.data?.data.items ?? [];
  const total = auditQuery.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, auditQuery.data?.meta?.totalPages ?? 1);
  const sessions = sessionsQuery.data?.data.sessions ?? [];
  const actors = actorsQuery.data?.data.actors ?? [];

  function updateParam(key: string, value: string, resetPage = true) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (resetPage && key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  }

  function changeTab(nextTab: Tab) {
    const next = new URLSearchParams(params);
    next.set('tab', nextTab);
    if (nextTab === 'audit') next.delete('userId');
    setParams(next, { replace: true });
    setMessage('');
  }

  async function revoke(sessionId: string) {
    setMessage('');
    try {
      await apiFetch('/api/audit-logs/sessions/revoke', { method: 'POST', body: { sessionId } });
      await sessionsQuery.refetch();
      setMessage('Đã thu hồi phiên đăng nhập.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể thu hồi phiên.');
    }
  }

  function toggleSort(field: string) {
    const nextOrder = sortBy === field && sortOrder === 'desc' ? 'asc' : 'desc';
    const next = new URLSearchParams(params);
    next.set('sortBy', field);
    next.set('sortOrder', nextOrder);
    setParams(next, { replace: true });
  }

  return (
    <>
      <header className="mb-6 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-muted">
            <ShieldCheck size={16} strokeWidth={1.75} className="text-accent" />
            Quản trị hệ thống <span className="text-slate-300">/</span> Bảo mật
          </div>
          <h1 className="text-[22px] font-semibold tracking-tight">Trung tâm An toàn &amp; Giám sát</h1>
          <p className="mt-1 text-sm text-muted">Nhật ký kiểm toán và phiên đăng nhập, có kiểm soát quyền truy cập.</p>
        </div>
        <div className="flex items-center gap-2 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] px-3 py-2 text-xs text-muted">
          <Shield size={15} strokeWidth={1.75} className="text-accent" />
          AuditLog chỉ đọc
        </div>
      </header>

      <div className="mb-5 flex border-b border-line">
        <button onClick={() => changeTab('audit')} className={`relative flex items-center gap-2 px-3 py-3 text-sm font-medium ${tab === 'audit' ? 'text-brand' : 'text-muted hover:text-ink'}`}>
          <Activity size={16} strokeWidth={1.75} /> Nhật ký kiểm toán
          {tab === 'audit' && <span className="absolute inset-x-3 -bottom-px h-0.5 bg-brand" />}
        </button>
        <button onClick={() => changeTab('sessions')} className={`relative flex items-center gap-2 px-3 py-3 text-sm font-medium ${tab === 'sessions' ? 'text-brand' : 'text-muted hover:text-ink'}`}>
          <KeyRound size={16} strokeWidth={1.75} /> Phiên đăng nhập
          {tab === 'sessions' && <span className="absolute inset-x-3 -bottom-px h-0.5 bg-brand" />}
        </button>
      </div>

      {message && <div role="status" className="mb-4 flex items-center justify-between rounded-lg border border-line bg-white px-4 py-3 text-sm"><span>{message}</span><button onClick={() => setMessage('')} aria-label="Đóng thông báo"><X size={16} /></button></div>}

      {tab === 'audit' ? (
        <>
          <section className="mb-4 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Filter size={15} strokeWidth={1.75} className="text-muted" /> Bộ lọc nhật ký</div>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(180px,1.3fr)_minmax(160px,1fr)_150px_150px_auto]">
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Người thực hiện
                <select value={actorId} onChange={(event) => updateParam('actorId', event.target.value)} className="h-10 w-full min-w-0 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
                  <option value="">Tất cả người dùng</option>
                  {actors.map((actor) => <option key={actor.id} value={actor.id}>{actor.fullName} · {actor.email}</option>)}
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Action chứa
                <div className="relative"><Search size={15} className="absolute left-3 top-3 text-slate-400" strokeWidth={1.75} /><input value={action} onChange={(event) => updateParam('action', event.target.value)} className="h-10 w-full rounded-md border border-line pl-9 pr-3 text-sm text-ink outline-none focus:border-brand" placeholder="Ví dụ: LOGIN_FAILED" /></div>
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Từ ngày<input type="date" value={from} onChange={(event) => updateParam('from', event.target.value)} className="h-10 rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Đến ngày<input type="date" value={to} onChange={(event) => updateParam('to', event.target.value)} className="h-10 rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
              <button onClick={() => setParams(new URLSearchParams({ tab: 'audit' }), { replace: true })} className="self-end rounded-md border border-line px-3 py-2.5 text-sm text-muted hover:bg-slate-50">Xóa lọc</button>
            </div>
          </section>

          <section className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
            <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div><h2 className="text-sm font-semibold">Nhật ký hoạt động</h2><p className="mt-0.5 text-xs text-muted">{auditQuery.isLoading ? 'Đang tải dữ liệu…' : `${new Intl.NumberFormat('vi-VN').format(total)} bản ghi`}</p></div>
              <button onClick={() => void auditQuery.refetch()} className="inline-flex items-center justify-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50"><RefreshCw size={14} strokeWidth={1.75} /> Làm mới</button>
            </div>
            {auditQuery.isLoading ? <SkeletonRows /> : auditQuery.isError ? (
              <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={24} strokeWidth={1.75} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được nhật ký</p><p className="mt-1 text-xs text-muted">{auditQuery.error.message}</p><button onClick={() => void auditQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-12 text-center"><ShieldAlert size={25} strokeWidth={1.75} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa có bản ghi phù hợp</p><p className="mt-1 text-xs text-muted">Thử nới bộ lọc hoặc chọn khoảng ngày khác.</p></div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-muted"><tr>
                      <th className="px-4 py-3"><button onClick={() => toggleSort('createdAt')} className="inline-flex items-center gap-1">Thời điểm <span>{sortBy === 'createdAt' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}</span></button></th>
                      <th className="px-4 py-3">Người thực hiện</th>
                      <th className="px-4 py-3"><button onClick={() => toggleSort('action')} className="inline-flex items-center gap-1">Hành động <span>{sortBy === 'action' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}</span></button></th>
                      <th className="px-4 py-3"><button onClick={() => toggleSort('entity')} className="inline-flex items-center gap-1">Đối tượng <span>{sortBy === 'entity' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}</span></button></th>
                      <th className="px-4 py-3">IP</th><th className="px-4 py-3">Chi tiết</th>
                    </tr></thead>
                    <tbody className="divide-y divide-line">
                      {items.map((item) => <tr key={item.id} className="align-top transition-colors hover:bg-blue-50/40">
                        <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-muted">{formatDateTime(item.createdAt)}</td>
                        <td className="px-4 py-3.5"><div className="flex items-center gap-2"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">{item.actor ? initials(item.actor.fullName) : '—'}</span><span><span className="block font-medium text-ink">{item.actor?.fullName ?? 'Hệ thống / đã xóa'}</span><span className="mt-0.5 block text-[10px] text-muted">{item.actor?.email ?? 'Không có người dùng'}</span></span></div></td>
                        <td className="px-4 py-3.5"><span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-700">{item.action}</span></td>
                        <td className="px-4 py-3.5"><span className="font-medium">{item.entity}</span><span className="mt-1 block max-w-36 truncate font-mono text-[10px] text-muted" title={item.entityId ?? ''}>{item.entityId ?? '—'}</span></td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[10px] text-muted">{item.ipAddress ?? '—'}</td>
                        <td className="px-4 py-3.5"><button onClick={() => setExpandedId(expandedId === item.id ? null : item.id)} className="rounded-md border border-line px-2.5 py-1.5 font-medium text-brand hover:bg-slate-50">{expandedId === item.id ? 'Thu gọn' : 'Xem diff'}</button></td>
                      </tr>)}
                    </tbody>
                  </table>
                </div>
                {items.filter((item) => item.id === expandedId).map((item) => <div key={`${item.id}-diff`} className="border-t border-line bg-slate-50/70 p-4"><div className="mb-3 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Chi tiết thay đổi</h3><p className="mt-0.5 text-xs text-muted">{item.action} · {item.entity} · {formatDateTime(item.createdAt)}</p></div><button onClick={() => setExpandedId(null)} className="rounded-md p-2 text-muted hover:bg-white" aria-label="Đóng diff"><X size={16} /></button></div><div className="grid gap-3 md:grid-cols-2"><div><p className="mb-1.5 text-xs font-semibold text-muted">Trước</p><JsonValue value={item.before} /></div><div><p className="mb-1.5 text-xs font-semibold text-muted">Sau</p><JsonValue value={item.after} /></div></div><p className="mt-3 break-all text-[11px] text-muted">User-Agent: {item.userAgent ?? 'Không ghi nhận'}</p></div>)}
                <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-muted">Trang <span className="font-semibold tabular-nums text-ink">{page}</span> / {totalPages}</p><div className="flex items-center gap-2"><button disabled={page <= 1} onClick={() => updateParam('page', String(page - 1), false)} className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={14} /> Trước</button><button disabled={page >= totalPages} onClick={() => updateParam('page', String(page + 1), false)} className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40">Sau <ChevronRight size={14} /></button></div></div>
              </>
            )}
          </section>
        </>
      ) : (
        <section className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
          <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold">Phiên đăng nhập</h2><p className="mt-0.5 text-xs text-muted">{userId ? 'Đang xem phiên của người dùng được chọn' : 'Phiên của tài khoản hiện tại'} · token và hash không được trả về</p></div><button onClick={() => void sessionsQuery.refetch()} className="inline-flex items-center justify-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50"><RefreshCw size={14} strokeWidth={1.75} /> Làm mới</button></div>
          {sessionsQuery.isLoading ? <SkeletonRows /> : sessionsQuery.isError ? <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={24} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được phiên đăng nhập</p><p className="mt-1 text-xs text-muted">{sessionsQuery.error.message}</p><button onClick={() => void sessionsQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></div> : sessions.length === 0 ? <div className="flex flex-col items-center px-4 py-12 text-center"><Clock3 size={25} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa có phiên đăng nhập</p><p className="mt-1 text-xs text-muted">Các phiên đã tạo sẽ xuất hiện tại đây.</p></div> : <div className="divide-y divide-line">{sessions.map((session) => <article key={session.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-medium text-ink">{session.ipAddress ?? 'IP chưa ghi nhận'}</span><StatusPill status={session.status} />{userId && <span className="inline-flex items-center gap-1 text-xs text-muted"><UserRound size={13} /> {session.user.fullName}</span>}</div><p className="mt-1 truncate text-xs text-muted">{session.userAgent ?? 'Thiết bị không rõ'} · Tạo {formatDateTime(session.createdAt)} · Hết hạn {formatDateTime(session.expiresAt)}</p><p className="mt-1 truncate font-mono text-[10px] text-slate-400">Mã phiên: {session.id}</p></div><button disabled={session.status !== 'ACTIVE'} onClick={() => void revoke(session.id)} className="shrink-0 rounded-md border border-danger/30 px-3 py-2 text-xs font-medium text-danger hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-40">Thu hồi phiên</button></article>)}</div>}
        </section>
      )}
    </>
  );
}
