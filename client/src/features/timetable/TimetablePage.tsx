import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Wrench } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/utils';

type TimetableSession = {
  id: string;
  sessionNumber: number;
  sessionDate: string;
  startTime: string;
  endTime: string;
  status: string;
  class: { id: string; code: string; name: string };
  room: { id: string; code: string; name: string; floor: number };
  teacher: { id: string; user: { fullName: string } };
};
type Maintenance = { id: string; roomId: string; startsAt: string; endsAt: string; reason: string; status: string };
type TimetableResponse = { sessions: TimetableSession[]; maintenances: Maintenance[] };
type Branch = { id: string; code: string; name: string };
type View = 'week' | 'month';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const VN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });
const VN_TIME = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });

function parseYmd(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}
function toYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}
function mondayOf(date: Date): Date {
  const dow = date.getUTCDay();
  return addDays(date, dow === 0 ? -6 : 1 - dow);
}
function isValidYmd(value: string | null): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseYmd(value).getTime());
}
function todayYmd(): string {
  return VN_DAY.format(new Date());
}
function displayDate(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}
function fullDate(date: Date): string {
  return `${displayDate(date)}/${date.getUTCFullYear()}`;
}
function computeRange(anchor: Date, view: View): { from: Date; to: Date } {
  if (view === 'week') {
    const from = mondayOf(anchor);
    return { from, to: addDays(from, 6) };
  }
  const first = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
  const last = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0));
  const lastDow = last.getUTCDay();
  return { from: mondayOf(first), to: addDays(last, lastDow === 0 ? 0 : 7 - lastDow) };
}
function shiftAnchor(anchor: Date, view: View, direction: -1 | 1): Date {
  if (view === 'week') return addDays(anchor, 7 * direction);
  return new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + direction, 1));
}
function daysBetween(from: Date, to: Date): Date[] {
  const days: Date[] = [];
  for (let day = from; day.getTime() <= to.getTime(); day = addDays(day, 1)) days.push(day);
  return days;
}
function vnTime(iso: string): string {
  return VN_TIME.format(new Date(iso));
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-7">
      {Array.from({ length: 7 }, (_, index) => (
        <div key={index} className="space-y-2 bg-white p-3">
          <div className="h-3 w-16 animate-pulse rounded bg-slate-100" />
          <div className="h-14 w-full animate-pulse rounded bg-slate-100" />
          <div className="h-14 w-full animate-pulse rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export default function TimetablePage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'month' ? 'month' : 'week';
  const dateParam = params.get('date');
  const branchId = params.get('branchId') ?? '';
  const anchorYmd = isValidYmd(dateParam) ? dateParam : todayYmd();
  const anchor = useMemo(() => parseYmd(anchorYmd), [anchorYmd]);
  const range = useMemo(() => computeRange(anchor, view), [anchor, view]);
  const fromYmd = toYmd(range.from);
  const toYmdValue = toYmd(range.to);

  useEffect(() => {
    document.title = 'Thời khóa biểu | Meridian';
  }, []);

  function setParam(updates: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  }

  const branchesQuery = useQuery({
    queryKey: ['branches', 'active'],
    queryFn: () => apiFetch<{ branches: Branch[] }>('/api/branches?status=active'),
  });
  const branches = branchesQuery.data?.data.branches ?? [];

  const timetableQuery = useQuery({
    queryKey: ['timetable', fromYmd, toYmdValue, branchId],
    queryFn: () => {
      const qs = new URLSearchParams({ from: fromYmd, to: toYmdValue });
      if (branchId) qs.set('branchId', branchId);
      return apiFetch<TimetableResponse>(`/api/classes/timetable?${qs.toString()}`);
    },
  });
  const sessions = timetableQuery.data?.data.sessions ?? [];
  const maintenances = timetableQuery.data?.data.maintenances ?? [];

  const sessionsByDay = useMemo(() => {
    const map = new Map<string, TimetableSession[]>();
    for (const session of sessions) {
      const key = session.sessionDate.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), session]);
    }
    return map;
  }, [sessions]);

  const maintenancesByDay = useMemo(() => {
    const map = new Map<string, Maintenance[]>();
    for (const item of maintenances) {
      const key = VN_DAY.format(new Date(item.startsAt));
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  }, [maintenances]);

  const days = daysBetween(range.from, range.to);
  const title = view === 'week'
    ? `${fullDate(range.from)} – ${fullDate(addDays(range.from, 6))}`
    : `Tháng ${anchor.getUTCMonth() + 1}/${anchor.getUTCFullYear()}`;
  const hasAnything = sessions.length > 0 || maintenances.length > 0;

  return (
    <div className="space-y-4">
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">Thời khóa biểu</h1>
          <p className="mt-1 text-sm text-muted">Buổi học theo lớp và lịch bảo trì phòng. Dữ liệu lấy từ máy chủ theo chi nhánh của bạn.</p>
        </div>
      </header>

      <div className="flex flex-col gap-3 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setParam({ date: toYmd(shiftAnchor(anchor, view, -1)) })}
            aria-label={view === 'week' ? 'Tuần trước' : 'Tháng trước'}
            className="rounded-md border border-line p-2 text-muted hover:bg-slate-50"
          >
            <ChevronLeft size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => setParam({ date: '' })}
            className="rounded-md border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-slate-50"
          >
            Hôm nay
          </button>
          <button
            type="button"
            onClick={() => setParam({ date: toYmd(shiftAnchor(anchor, view, 1)) })}
            aria-label={view === 'week' ? 'Tuần sau' : 'Tháng sau'}
            className="rounded-md border border-line p-2 text-muted hover:bg-slate-50"
          >
            <ChevronRight size={16} strokeWidth={1.75} />
          </button>
          <p className="ml-1 text-sm font-semibold tabular-nums text-ink">{title}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-line p-0.5" role="group" aria-label="Chế độ xem">
            {(['week', 'month'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => setParam({ view: option === 'week' ? '' : option })}
                className={cn(
                  'rounded px-3 py-1.5 text-xs font-medium',
                  view === option ? 'bg-brand text-white' : 'text-muted hover:bg-slate-50',
                )}
              >
                {option === 'week' ? 'Tuần' : 'Tháng'}
              </button>
            ))}
          </div>
          <select
            aria-label="Lọc theo chi nhánh"
            value={branchId}
            onChange={(event) => setParam({ branchId: event.target.value })}
            className="h-9 rounded-lg border border-line bg-white px-2.5 text-xs text-ink outline-none focus:border-brand"
          >
            <option value="">Chi nhánh của tôi</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.name}</option>
            ))}
          </select>
        </div>
      </div>

      {timetableQuery.isLoading ? (
        <SkeletonGrid />
      ) : timetableQuery.isError ? (
        <section className="flex flex-col items-center rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] px-4 py-12 text-center">
          <AlertTriangle size={24} strokeWidth={1.75} className="text-danger" />
          <p className="mt-3 text-sm font-medium">Không tải được thời khóa biểu</p>
          <p className="mt-1 text-xs text-muted">{timetableQuery.error.message}</p>
          <button onClick={() => void timetableQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button>
        </section>
      ) : !hasAnything ? (
        <section className="flex flex-col items-center rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] px-4 py-12 text-center">
          <CalendarDays size={25} strokeWidth={1.75} className="text-slate-400" />
          <p className="mt-3 text-sm font-medium">Chưa có buổi học nào trong khoảng này</p>
          <p className="mt-1 text-xs text-muted">Chuyển sang tuần hoặc tháng khác, hoặc đổi chi nhánh để xem lịch.</p>
        </section>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line bg-line">
          <div className="hidden grid-cols-7 gap-px md:grid">
            {WEEKDAYS.map((label) => (
              <div key={label} className="bg-slate-50 px-3 py-2 text-xs font-medium text-muted">{label}</div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-px md:grid-cols-7">
            {days.map((day, index) => {
              const key = toYmd(day);
              const inScope = view === 'week' || day.getUTCMonth() === anchor.getUTCMonth();
              const daySessions = sessionsByDay.get(key) ?? [];
              const dayMaintenances = maintenancesByDay.get(key) ?? [];
              return (
                <div
                  key={key}
                  className={cn('min-h-28 space-y-2 bg-white p-2.5', !inScope && 'bg-slate-50 text-slate-400')}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs font-medium md:hidden">{WEEKDAYS[index % 7]}</p>
                    <p className={cn('text-xs font-semibold tabular-nums', key === todayYmd() ? 'text-brand' : 'text-ink')}>{displayDate(day)}</p>
                  </div>
                  {daySessions.length === 0 && dayMaintenances.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Không có lịch</p>
                  ) : null}
                  {dayMaintenances.map((item) => (
                    <div key={item.id} className="rounded-md border border-warning/30 bg-warning-soft px-2 py-1.5">
                      <p className="flex items-center gap-1 text-[11px] font-medium tabular-nums text-warning">
                        <Wrench size={11} strokeWidth={1.75} /> {vnTime(item.startsAt)}–{vnTime(item.endsAt)}
                      </p>
                      <p className="truncate text-[11px] text-muted">Bảo trì: {item.reason}</p>
                    </div>
                  ))}
                  {daySessions.map((session) => (
                    <div key={session.id} className="rounded-md border border-line border-l-2 border-l-brand bg-white px-2 py-1.5">
                      <p className="text-[11px] font-medium tabular-nums text-ink">{session.startTime}–{session.endTime}</p>
                      <p className="truncate text-xs font-medium text-ink">{session.class.code} · Buổi {session.sessionNumber}</p>
                      <p className="truncate text-[11px] text-muted">{session.room.code} · {session.teacher.user.fullName}</p>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
