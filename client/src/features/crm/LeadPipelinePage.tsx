import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ClipboardList,
  LayoutGrid,
  List,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';
import { apiFetch } from '../../lib/api';

type LeadStatus = 'NEW' | 'CONTACTED' | 'TEST_SCHEDULED' | 'TESTED' | 'ENROLLED' | 'LOST';
type LeadSource = 'WEBSITE' | 'FACEBOOK' | 'GOOGLE' | 'REFERRAL' | 'WALK_IN' | 'EVENT';

type Lead = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  branchId: string | null;
  interestedTrack: string | null;
  source: LeadSource;
  status: LeadStatus;
  testScheduledAt: string | null;
  note: string | null;
  createdAt: string;
  counselor: { id: string; fullName: string; email: string } | null;
  branch: { id: string; code: string; name: string } | null;
  activityCount: number;
};

type Counselor = {
  id: string;
  fullName: string;
  email: string;
  branchId: string | null;
  branch: { id: string; code: string; name: string } | null;
};

type BranchOption = { id: string; code: string; name: string; isActive: boolean };

type Activity = {
  id: string;
  type: string;
  content: string;
  nextStep: string | null;
  createdAt: string;
  author: { id: string; fullName: string } | null;
};

type LeadListResponse = { leads: Lead[]; statusCounts: Record<LeadStatus, number> };
type LeadDetailResponse = { lead: Lead & { activities: Activity[] } };
type UpdateLeadBody = { status?: LeadStatus; counselorId?: string | null; branchId?: string };

const STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'TEST_SCHEDULED', 'TESTED', 'ENROLLED', 'LOST'];
const STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: 'Mới',
  CONTACTED: 'Đã liên hệ',
  TEST_SCHEDULED: 'Đã hẹn test',
  TESTED: 'Đã test',
  ENROLLED: 'Đã ghi danh',
  LOST: 'Mất khách',
};
const STATUS_STYLE: Record<LeadStatus, string> = {
  NEW: 'bg-slate-100 text-slate-700',
  CONTACTED: 'bg-sky-50 text-sky-700',
  TEST_SCHEDULED: 'bg-warning-soft text-warning',
  TESTED: 'bg-emerald-50 text-emerald-700',
  ENROLLED: 'bg-success-soft text-success',
  LOST: 'bg-danger-soft text-danger',
};
const SOURCE_LABEL: Record<string, string> = {
  WEBSITE: 'Website',
  FACEBOOK: 'Facebook',
  GOOGLE: 'Google',
  REFERRAL: 'Giới thiệu',
  WALK_IN: 'Đến trực tiếp',
  EVENT: 'Sự kiện',
};
const ACTIVITY_LABEL: Record<string, string> = {
  CALL: 'Cuộc gọi',
  EMAIL: 'Email',
  NOTE: 'Ghi chú',
  STATUS_CHANGE: 'Đổi trạng thái',
  COUNSELOR_ASSIGNED: 'Gán tư vấn viên',
  BRANCH_ASSIGNED: 'Gán chi nhánh',
  CONSULTATION_REQUESTED: 'Khách đăng ký tư vấn',
  TEST_BOOKED: 'Đặt lịch kiểm tra',
  TEST_COMPLETED: 'Hoàn thành kiểm tra',
};

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

function formatDateTime(value: string | null): string {
  if (!value) return 'Chưa hẹn';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

function StatusBadge({ status }: { status: LeadStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function SortableHeader<TValue>({ label, column }: { label: string; column: Column<Lead, TValue> }) {
  const sorted = column.getIsSorted();
  return (
    <button
      type="button"
      onClick={column.getToggleSortingHandler()}
      className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted hover:text-ink"
    >
      {label}
      {sorted === 'asc' ? (
        <ArrowUp size={12} strokeWidth={1.75} />
      ) : sorted === 'desc' ? (
        <ArrowDown size={12} strokeWidth={1.75} />
      ) : (
        <ArrowUpDown size={12} strokeWidth={1.75} className="text-slate-400" />
      )}
    </button>
  );
}

function LeadSkeleton({ table }: { table: boolean }) {
  return (
    <div
      className={table ? 'divide-y divide-line' : 'grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3'}
      aria-label="Đang tải Lead"
    >
      {Array.from({ length: table ? 5 : 6 }, (_, index) => (
        <div
          key={index}
          className={`animate-pulse border border-line bg-white p-4 ${table ? 'grid grid-cols-3 gap-4' : 'rounded-lg'}`}
        >
          <div className="h-4 w-3/4 rounded bg-slate-100" />
          <div className="mt-3 h-3 w-1/2 rounded bg-slate-100" />
          <div className="mt-3 h-3 w-2/3 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export default function LeadPipelinePage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const canAssign = Boolean(user?.permissions.includes('crm.assign'));
  const canUpdate = Boolean(user?.permissions.includes('crm.update'));
  const isChainWide = Boolean(user?.permissions.includes('system.manage'));

  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const source = params.get('source') ?? '';
  const counselorId = params.get('counselorId') ?? '';
  const branchId = params.get('branchId') ?? '';
  const view = params.get('view') === 'table' ? 'table' : 'kanban';
  const selectedId = params.get('leadId') ?? '';
  const sortBy = params.get('sortBy') ?? 'createdAt';
  const sortOrder = params.get('sortOrder') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);

  const [searchDraft, setSearchDraft] = useState(q);
  const [activityType, setActivityType] = useState<'CALL' | 'EMAIL' | 'NOTE'>('CALL');
  const [activityContent, setActivityContent] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [feedback, setFeedback] = useState('');
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    document.title = 'Pipeline Lead | Meridian';
  }, []);
  useEffect(() => setSearchDraft(q), [q]);

  function replaceParams(mutate: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    mutate(next);
    setParams(next, { replace: true });
  }

  function setParam(key: string, value: string) {
    replaceParams((next) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
  }

  function setFilter(key: string, value: string) {
    replaceParams((next) => {
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete('page');
    });
  }

  function clearFilters() {
    replaceParams((next) => {
      for (const key of ['q', 'status', 'source', 'counselorId', 'branchId', 'page', 'sortBy', 'sortOrder']) {
        next.delete(key);
      }
    });
    setSearchDraft('');
  }

  const queryString = useMemo(() => {
    const query = new URLSearchParams();
    if (q) query.set('q', q);
    if (status) query.set('status', status);
    if (source) query.set('source', source);
    if (counselorId) query.set('counselorId', counselorId);
    if (branchId) query.set('branchId', branchId);
    query.set('page', String(page));
    query.set('limit', '50');
    query.set('sortBy', sortBy);
    query.set('sortOrder', sortOrder);
    return query.toString();
  }, [q, status, source, counselorId, branchId, page, sortBy, sortOrder]);

  const leadsQuery = useQuery({
    queryKey: ['crm-leads', queryString],
    queryFn: () => apiFetch<LeadListResponse>(`/api/crm/leads?${queryString}`),
  });
  const leads = leadsQuery.data?.data.leads ?? [];
  const statusCounts = leadsQuery.data?.data.statusCounts;
  const total = leadsQuery.data?.meta?.total ?? leads.length;
  const totalPages = leadsQuery.data?.meta?.totalPages ?? 1;

  const counselorsQuery = useQuery({
    queryKey: ['crm-counselors'],
    queryFn: () => apiFetch<{ counselors: Counselor[] }>('/api/crm/counselors'),
    enabled: canAssign,
  });
  const counselors = counselorsQuery.data?.data.counselors ?? [];

  const branchesQuery = useQuery({
    queryKey: ['crm-branches'],
    queryFn: () => apiFetch<{ branches: BranchOption[] }>('/api/crm/branches'),
    enabled: isChainWide,
  });
  const branches = branchesQuery.data?.data.branches ?? [];

  const detailQuery = useQuery({
    queryKey: ['crm-lead', selectedId],
    queryFn: () => apiFetch<LeadDetailResponse>(`/api/crm/leads/${selectedId}`),
    enabled: Boolean(selectedId),
  });
  const detail = detailQuery.data?.data.lead;

  const updateMutation = useMutation({
    mutationFn: ({ leadId, body }: { leadId: string; body: UpdateLeadBody }) =>
      apiFetch<{ lead: Lead }>(`/api/crm/leads/${leadId}`, { method: 'PUT', body }),
    onSuccess: async (_result, variables) => {
      setFeedback('Đã cập nhật Lead và ghi nhật ký liên quan.');
      setErrorText('');
      await queryClient.invalidateQueries({ queryKey: ['crm-leads'] });
      await queryClient.invalidateQueries({ queryKey: ['crm-lead', variables.leadId] });
    },
    onError: (error) => {
      setFeedback('');
      setErrorText(error.message);
    },
  });

  const activityMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ activity: Activity }>(`/api/crm/leads/${selectedId}/activities`, {
        method: 'POST',
        body: {
          type: activityType,
          content: activityContent,
          ...(nextStep ? { nextStep: new Date(nextStep).toISOString() } : {}),
        },
      }),
    onSuccess: async () => {
      setActivityContent('');
      setNextStep('');
      setFeedback('Đã ghi nhật ký chăm sóc.');
      setErrorText('');
      await queryClient.invalidateQueries({ queryKey: ['crm-leads'] });
      await queryClient.invalidateQueries({ queryKey: ['crm-lead', selectedId] });
    },
    onError: (error) => {
      setFeedback('');
      setErrorText(error.message);
    },
  });

  function setLeadField(leadId: string, body: UpdateLeadBody) {
    setErrorText('');
    setFeedback('');
    updateMutation.mutate({ leadId, body });
  }

  function submitActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback('');
    setErrorText('');
    activityMutation.mutate();
  }

  const sorting: SortingState = sortBy ? [{ id: sortBy, desc: sortOrder === 'desc' }] : [];

  const columns: ColumnDef<Lead>[] = [
    {
      id: 'fullName',
      accessorKey: 'fullName',
      header: ({ column }) => <SortableHeader label="Lead" column={column} />,
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => setParam('leadId', row.original.id)}
          className="text-left"
        >
          <span className="block font-semibold text-ink">{row.original.fullName}</span>
          <span className="mt-1 block text-muted">
            {row.original.phone}
            {row.original.email ? ` · ${row.original.email}` : ''}
          </span>
        </button>
      ),
    },
    {
      id: 'source',
      accessorKey: 'source',
      header: ({ column }) => <SortableHeader label="Nguồn / Chi nhánh" column={column} />,
      cell: ({ row }) => (
        <>
          <span className="block text-ink">{SOURCE_LABEL[row.original.source] ?? row.original.source}</span>
          <span className="mt-1 block text-[11px] text-muted">
            {row.original.branch?.name ?? 'Chưa gán chi nhánh'}
          </span>
        </>
      ),
    },
    {
      id: 'counselor',
      enableSorting: false,
      header: () => <span>Tư vấn viên</span>,
      cell: ({ row }) =>
        canAssign ? (
          <select
            aria-label={`Tư vấn viên của ${row.original.fullName}`}
            value={row.original.counselor?.id ?? ''}
            onChange={(event) => setLeadField(row.original.id, { counselorId: event.target.value || null })}
            className="max-w-44 rounded-lg border border-line bg-white px-2 py-1.5 text-xs text-ink"
          >
            <option value="">Chưa gán</option>
            {counselors.map((counselor) => (
              <option key={counselor.id} value={counselor.id}>
                {counselor.fullName}
              </option>
            ))}
          </select>
        ) : (
          row.original.counselor?.fullName ?? 'Chưa gán'
        ),
    },
    {
      id: 'status',
      accessorKey: 'status',
      header: ({ column }) => <SortableHeader label="Trạng thái" column={column} />,
      cell: ({ row }) =>
        canUpdate ? (
          <select
            aria-label={`Trạng thái của ${row.original.fullName}`}
            value={row.original.status}
            onChange={(event) => setLeadField(row.original.id, { status: event.target.value as LeadStatus })}
            className="rounded-lg border border-line bg-white px-2 py-1.5 text-xs text-ink"
          >
            {STATUSES.map((item) => (
              <option key={item} value={item}>
                {STATUS_LABEL[item]}
              </option>
            ))}
          </select>
        ) : (
          <StatusBadge status={row.original.status} />
        ),
    },
    {
      id: 'createdAt',
      accessorKey: 'createdAt',
      header: ({ column }) => <SortableHeader label="Ngày tạo" column={column} />,
      cell: ({ row }) => <span className="tabular-nums text-muted">{formatDate(row.original.createdAt)}</span>,
    },
    {
      id: 'care',
      enableSorting: false,
      header: () => <span>Chăm sóc</span>,
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => setParam('leadId', row.original.id)}
          className="inline-flex items-center gap-1.5 text-brand hover:underline"
        >
          <MessageSquare size={13} strokeWidth={1.75} />
          <span className="tabular-nums">{row.original.activityCount}</span>
        </button>
      ),
    },
  ];

  const table = useReactTable({
    data: leads,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    state: { sorting },
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      const first = next[0];
      replaceParams((paramsNext) => {
        if (first) {
          paramsNext.set('sortBy', first.id);
          paramsNext.set('sortOrder', first.desc ? 'desc' : 'asc');
        } else {
          paramsNext.delete('sortBy');
          paramsNext.delete('sortOrder');
        }
        paramsNext.delete('page');
      });
    },
  });

  function goToPage(nextPage: number) {
    replaceParams((next) => {
      if (nextPage <= 1) next.delete('page');
      else next.set('page', String(nextPage));
    });
  }

  return (
    <>
      <header className="mb-5 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1.5 text-xs font-medium uppercase tracking-[0.08em] text-muted">
            Tuyển sinh / CRM
          </p>
          <h1 className="text-[22px] font-semibold tracking-tight">Pipeline Lead</h1>
          <p className="mt-1 text-sm text-muted">
            Theo dõi tư vấn, lịch hẹn và hoạt động chăm sóc trong phạm vi chi nhánh.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void leadsQuery.refetch()}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50"
        >
          <RefreshCw size={14} strokeWidth={1.75} /> Làm mới
        </button>
      </header>

      {(feedback || errorText) && (
        <div
          role={errorText ? 'alert' : 'status'}
          className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${
            errorText
              ? 'border-danger/20 bg-danger-soft text-danger'
              : 'border-success/20 bg-success-soft text-success'
          }`}
        >
          <span>{errorText || feedback}</span>
          <button
            type="button"
            onClick={() => {
              setFeedback('');
              setErrorText('');
            }}
            aria-label="Đóng thông báo"
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
      )}

      <section className="mb-4 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Search size={15} strokeWidth={1.75} className="text-muted" /> Bộ lọc Lead
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(180px,1.4fr)_minmax(150px,1fr)_minmax(150px,1fr)_minmax(160px,1fr)_minmax(170px,1fr)_auto]">
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Tìm tên, số điện thoại hoặc email
            <input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              onBlur={() => setFilter('q', searchDraft.trim())}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  setFilter('q', searchDraft.trim());
                }
              }}
              placeholder="Nhập từ khóa"
              className="h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Trạng thái
            <select
              aria-label="Trạng thái Lead"
              value={status}
              onChange={(event) => setFilter('status', event.target.value)}
              className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">Tất cả trạng thái</option>
              {STATUSES.map((item) => (
                <option key={item} value={item}>
                  {STATUS_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Nguồn
            <select
              aria-label="Nguồn Lead"
              value={source}
              onChange={(event) => setFilter('source', event.target.value)}
              className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">Tất cả nguồn</option>
              {Object.entries(SOURCE_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {canAssign && (
            <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
              Tư vấn viên
              <select
                aria-label="Tư vấn viên"
                value={counselorId}
                onChange={(event) => setFilter('counselorId', event.target.value)}
                className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
              >
                <option value="">Tất cả tư vấn viên</option>
                {counselors.map((counselor) => (
                  <option key={counselor.id} value={counselor.id}>
                    {counselor.fullName}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isChainWide && (
            <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
              Chi nhánh
              <select
                aria-label="Chi nhánh Lead"
                value={branchId}
                onChange={(event) => setFilter('branchId', event.target.value)}
                className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
              >
                <option value="">Tất cả chi nhánh</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={clearFilters}
            className="self-end rounded-md border border-line px-3 py-2.5 text-xs text-muted hover:bg-slate-50"
          >
            Xóa lọc
          </button>
        </div>
      </section>

      <section className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
        <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold">Khách hàng tiềm năng</h2>
            <p className="mt-0.5 text-xs text-muted tabular-nums">
              {leadsQuery.isLoading ? 'Đang tải…' : `${total} Lead trong phạm vi`}
            </p>
          </div>
          <div className="inline-flex self-start rounded-md border border-line p-0.5" aria-label="Chế độ xem">
            <button
              type="button"
              onClick={() => setParam('view', 'kanban')}
              aria-pressed={view === 'kanban'}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs ${
                view === 'kanban' ? 'bg-slate-100 font-medium text-brand' : 'text-muted'
              }`}
            >
              <LayoutGrid size={14} strokeWidth={1.75} /> Kanban
            </button>
            <button
              type="button"
              onClick={() => setParam('view', 'table')}
              aria-pressed={view === 'table'}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs ${
                view === 'table' ? 'bg-slate-100 font-medium text-brand' : 'text-muted'
              }`}
            >
              <List size={14} strokeWidth={1.75} /> Bảng
            </button>
          </div>
        </div>

        {leadsQuery.isLoading ? (
          <LeadSkeleton table={view === 'table'} />
        ) : leadsQuery.isError ? (
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <AlertTriangle size={24} strokeWidth={1.75} className="text-danger" />
            <p className="mt-3 text-sm font-medium">Không tải được Pipeline Lead</p>
            <p className="mt-1 text-xs text-muted">{leadsQuery.error.message}</p>
            <button
              type="button"
              onClick={() => void leadsQuery.refetch()}
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white"
            >
              <RefreshCw size={14} strokeWidth={1.75} /> Thử lại
            </button>
          </div>
        ) : leads.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <ClipboardList size={25} strokeWidth={1.75} className="text-slate-400" />
            <p className="mt-3 text-sm font-medium">Chưa có Lead phù hợp</p>
            <p className="mt-1 text-xs text-muted">
              Điều chỉnh bộ lọc hoặc kiểm tra lại phạm vi chi nhánh.
            </p>
          </div>
        ) : view === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-muted">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <th key={header.id} className="px-4 py-3">
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-line">
                {table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="align-top transition-colors hover:bg-blue-50/40">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="grid min-w-[900px] grid-cols-6 gap-3 bg-canvas p-3">
              {STATUSES.map((column) => {
                const items = leads.filter((lead) => lead.status === column);
                return (
                  <section key={column} className="min-w-0 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
                    <header className="flex items-center justify-between border-b border-line px-3 py-2.5">
                      <h3 className="text-xs font-semibold">{STATUS_LABEL[column]}</h3>
                      <span className="tabular-nums text-[11px] text-muted">
                        {statusCounts?.[column] ?? items.length}
                      </span>
                    </header>
                    <div className="space-y-2 p-2">
                      {items.length === 0 ? (
                        <p className="py-5 text-center text-[11px] text-muted">Không có Lead</p>
                      ) : (
                        items.map((lead) => (
                          <article key={lead.id} className="rounded-lg border border-line bg-white p-3 hover:border-slate-300">
                            <button
                              type="button"
                              onClick={() => setParam('leadId', lead.id)}
                              className="w-full text-left"
                            >
                              <span className="block text-xs font-semibold text-ink">{lead.fullName}</span>
                              <span className="mt-1 block text-[11px] text-muted">{lead.phone}</span>
                              <span className="mt-2 block text-[10px] text-muted">
                                {SOURCE_LABEL[lead.source] ?? lead.source} · {lead.branch?.code ?? 'Chưa gán cơ sở'}
                              </span>
                            </button>
                            <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
                              <span className="min-w-0 truncate text-[10px] text-muted">
                                {lead.counselor?.fullName ?? 'Chưa gán tư vấn viên'}
                              </span>
                              <button
                                type="button"
                                onClick={() => setParam('leadId', lead.id)}
                                aria-label={`Mở nhật ký ${lead.fullName}`}
                                className="inline-flex shrink-0 items-center gap-1 text-[10px] text-brand"
                              >
                                <MessageSquare size={12} strokeWidth={1.75} />
                                <span className="tabular-nums">{lead.activityCount}</span>
                              </button>
                            </div>
                            {canUpdate && (
                              <select
                                aria-label={`Chuyển trạng thái ${lead.fullName}`}
                                value={lead.status}
                                onChange={(event) =>
                                  setLeadField(lead.id, { status: event.target.value as LeadStatus })
                                }
                                className="mt-2 h-8 w-full rounded-lg border border-line bg-white px-2 text-[11px] text-ink"
                              >
                                {STATUSES.map((item) => (
                                  <option key={item} value={item}>
                                    {STATUS_LABEL[item]}
                                  </option>
                                ))}
                              </select>
                            )}
                          </article>
                        ))
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {!leadsQuery.isLoading && !leadsQuery.isError && leads.length > 0 && (
          <footer className="flex items-center justify-between border-t border-line px-4 py-3">
            <p className="text-[11px] text-muted tabular-nums">
              Trang {page} / {Math.max(1, totalPages)} · {leads.length} Lead đang hiển thị
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => goToPage(page - 1)}
                className="rounded-md border border-line px-3 py-1.5 text-xs text-muted disabled:opacity-40"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => goToPage(page + 1)}
                className="rounded-md border border-line px-3 py-1.5 text-xs text-muted disabled:opacity-40"
              >
                Tiếp
              </button>
            </div>
          </footer>
        )}
      </section>

      {selectedId && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/30"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setParam('leadId', '');
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết Lead"
            className="h-full w-full max-w-xl overflow-y-auto border-l border-line bg-white shadow-md"
          >
            <header className="sticky top-0 z-10 flex items-start justify-between border-b border-line bg-white px-4 py-4 sm:px-5">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-accent">Hồ sơ tuyển sinh</p>
                <h2 className="mt-1 text-lg font-semibold">{detail?.fullName ?? 'Chi tiết Lead'}</h2>
                {detail && (
                  <p className="mt-1 text-xs text-muted">
                    {detail.phone} · {detail.email ?? 'Chưa có email'}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setParam('leadId', '')}
                aria-label="Đóng chi tiết Lead"
                className="rounded-md p-2 text-muted hover:bg-slate-50"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </header>

            {detailQuery.isLoading ? (
              <div className="space-y-3 p-5">
                <div className="h-5 w-2/3 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" />
              </div>
            ) : detailQuery.isError ? (
              <div className="p-5 text-sm text-danger">
                <p>Không tải được hồ sơ: {detailQuery.error.message}</p>
                <button
                  type="button"
                  onClick={() => void detailQuery.refetch()}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold underline"
                >
                  <RefreshCw size={13} strokeWidth={1.75} /> Thử lại
                </button>
              </div>
            ) : detail ? (
              <div className="space-y-5 p-4 sm:p-5">
                <section className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-canvas p-3 text-xs">
                  <div>
                    <span className="block text-muted">Trạng thái</span>
                    <div className="mt-1">
                      <StatusBadge status={detail.status} />
                    </div>
                  </div>
                  <div>
                    <span className="block text-muted">Nguồn</span>
                    <span className="mt-1 block font-medium">
                      {SOURCE_LABEL[detail.source] ?? detail.source}
                    </span>
                  </div>
                  <div>
                    <span className="block text-muted">Chi nhánh</span>
                    <span className="mt-1 block font-medium">
                      {detail.branch?.name ?? 'Chưa gán chi nhánh'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-muted">Lịch test</span>
                    <span className="mt-1 block font-medium tabular-nums">
                      {formatDateTime(detail.testScheduledAt)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-muted">Khóa quan tâm</span>
                    <span className="mt-1 block font-medium">{detail.interestedTrack ?? 'Chưa xác định'}</span>
                  </div>
                  <div>
                    <span className="block text-muted">Tư vấn viên</span>
                    <span className="mt-1 block font-medium">
                      {detail.counselor?.fullName ?? 'Chưa gán'}
                    </span>
                  </div>
                </section>

                {detail.note && (
                  <p className="rounded-md border border-line px-3 py-2 text-xs leading-5 text-muted">
                    {detail.note}
                  </p>
                )}

                {(canUpdate || canAssign || isChainWide) && (
                  <div className="flex flex-wrap items-end gap-3">
                    {canUpdate && (
                      <label className="text-xs font-medium text-muted">
                        Trạng thái
                        <select
                          aria-label="Đổi trạng thái Lead"
                          value={detail.status}
                          onChange={(event) =>
                            setLeadField(detail.id, { status: event.target.value as LeadStatus })
                          }
                          className="ml-2 rounded-lg border border-line bg-white px-2 py-2 text-xs text-ink"
                        >
                          {STATUSES.map((item) => (
                            <option key={item} value={item}>
                              {STATUS_LABEL[item]}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {canAssign && (
                      <label className="text-xs font-medium text-muted">
                        Tư vấn viên
                        <select
                          aria-label="Gán tư vấn viên"
                          value={detail.counselor?.id ?? ''}
                          onChange={(event) =>
                            setLeadField(detail.id, { counselorId: event.target.value || null })
                          }
                          className="ml-2 max-w-48 rounded-lg border border-line bg-white px-2 py-2 text-xs text-ink"
                        >
                          <option value="">Chưa gán</option>
                          {counselors.map((counselor) => (
                            <option key={counselor.id} value={counselor.id}>
                              {counselor.fullName}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {isChainWide && (
                      <label className="text-xs font-medium text-muted">
                        Chi nhánh
                        <select
                          aria-label="Gán chi nhánh Lead"
                          value={detail.branch?.id ?? ''}
                          onChange={(event) => {
                            if (event.target.value) setLeadField(detail.id, { branchId: event.target.value });
                          }}
                          className="ml-2 max-w-52 rounded-lg border border-line bg-white px-2 py-2 text-xs text-ink"
                        >
                          {!detail.branch && (
                            <option value="" disabled>
                              Chọn chi nhánh
                            </option>
                          )}
                          {branches.map((branch) => (
                            <option key={branch.id} value={branch.id}>
                              {branch.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                <section>
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <MessageSquare size={15} strokeWidth={1.75} className="text-accent" /> Nhật ký chăm sóc
                  </h3>
                  {canUpdate && (
                    <form
                      onSubmit={submitActivity}
                      className="space-y-3 rounded-lg border border-line bg-canvas p-3"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[11px] font-medium text-muted">
                          Hình thức
                          <select
                            value={activityType}
                            onChange={(event) =>
                              setActivityType(event.target.value as 'CALL' | 'EMAIL' | 'NOTE')
                            }
                            className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs text-ink"
                          >
                            <option value="CALL">Cuộc gọi</option>
                            <option value="EMAIL">Email</option>
                            <option value="NOTE">Ghi chú</option>
                          </select>
                        </label>
                        <label className="text-[11px] font-medium text-muted">
                          Bước tiếp theo
                          <input
                            type="datetime-local"
                            value={nextStep}
                            onChange={(event) => setNextStep(event.target.value)}
                            className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs text-ink"
                          />
                        </label>
                      </div>
                      <label className="block text-[11px] font-medium text-muted">
                        Nội dung
                        <textarea
                          required
                          minLength={3}
                          maxLength={2000}
                          rows={3}
                          value={activityContent}
                          onChange={(event) => setActivityContent(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-xs text-ink outline-none focus:border-brand"
                          placeholder="Tóm tắt nội dung trao đổi…"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={activityMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-60"
                      >
                        <Phone size={13} strokeWidth={1.75} />
                        {activityMutation.isPending ? 'Đang lưu…' : 'Ghi nhật ký'}
                      </button>
                    </form>
                  )}
                  {detail.activities.length === 0 ? (
                    <div className="mt-3 rounded-lg border border-line px-4 py-7 text-center">
                      <UserRound size={20} strokeWidth={1.75} className="mx-auto text-slate-400" />
                      <p className="mt-2 text-xs font-medium">Chưa có hoạt động chăm sóc</p>
                      <p className="mt-1 text-[11px] text-muted">
                        Ghi nhận cuộc gọi, email hoặc ghi chú đầu tiên.
                      </p>
                    </div>
                  ) : (
                    <ol className="mt-3 divide-y divide-line">
                      {detail.activities.map((activity) => (
                        <li key={activity.id} className="py-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-semibold text-ink">
                              {ACTIVITY_LABEL[activity.type] ?? activity.type}
                            </span>
                            <time className="shrink-0 text-[10px] tabular-nums text-muted">
                              {formatDateTime(activity.createdAt)}
                            </time>
                          </div>
                          <p className="mt-1 text-xs leading-5 text-muted">{activity.content}</p>
                          <p className="mt-1 text-[10px] text-muted">
                            {activity.author?.fullName ?? 'Hệ thống'}
                            {activity.nextStep
                              ? ` · Theo dõi tiếp ${formatDateTime(activity.nextStep)}`
                              : ''}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            ) : null}
          </section>
        </div>
      )}
    </>
  );
}
