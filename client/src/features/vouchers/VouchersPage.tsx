import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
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
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgePercent,
  Calculator,
  Check,
  CirclePlus,
  Filter,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';
import { ApiError, apiFetch } from '../../lib/api';

type DiscountType = 'PERCENT' | 'FIXED_AMOUNT';
type VoucherState = 'ACTIVE' | 'INACTIVE' | 'UPCOMING' | 'EXPIRED' | 'EXHAUSTED';

type Voucher = {
  id: string;
  code: string;
  name: string;
  branchId: string | null;
  courseId: string | null;
  discountType: DiscountType;
  discountValue: string;
  minOrderAmount: string;
  maxDiscount: string | null;
  usageLimit: number;
  usedCount: number;
  remainingUses: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  isCombo: boolean;
  createdAt: string;
  invoiceCount: number;
  state: VoucherState;
  branch: { id: string; code: string; name: string } | null;
  course: { id: string; code: string; name: string } | null;
};

type BranchOption = { id: string; code: string; name: string };
type CourseOption = { id: string; code: string; name: string; isActive: boolean };
type VoucherOptions = {
  branches: BranchOption[];
  courses: CourseOption[];
  isChainWide: boolean;
  defaultBranchId: string | null;
};
type VoucherListResponse = { vouchers: Voucher[] };
type ValidateResponse = {
  voucher: {
    id: string;
    code: string;
    name: string;
    discountType: DiscountType;
    discountValue: string;
    usageLimit: number;
    usedCount: number;
  };
  subtotal: string;
  discountAmount: string;
  finalAmount: string;
  remainingUses: number;
};

const STATE_LABEL: Record<VoucherState, string> = {
  ACTIVE: 'Đang hiệu lực',
  INACTIVE: 'Đã tắt',
  UPCOMING: 'Chưa bắt đầu',
  EXPIRED: 'Hết hạn',
  EXHAUSTED: 'Hết lượt',
};
const STATE_STYLE: Record<VoucherState, string> = {
  ACTIVE: 'bg-success-soft text-success',
  INACTIVE: 'bg-slate-100 text-slate-600',
  UPCOMING: 'bg-warning-soft text-warning',
  EXPIRED: 'bg-danger-soft text-danger',
  EXHAUSTED: 'bg-warning-soft text-warning',
};
const STATE_OPTIONS: VoucherState[] = ['ACTIVE', 'INACTIVE', 'UPCOMING', 'EXPIRED', 'EXHAUSTED'];

function money(value: string | number): string {
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Number(value))}₫`;
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const offset = date.getTime() - date.getTimezoneOffset() * 60000;
  return new Date(offset).toISOString().slice(0, 16);
}

function discountLabel(voucher: Pick<Voucher, 'discountType' | 'discountValue'>): string {
  if (voucher.discountType === 'PERCENT') {
    return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(Number(voucher.discountValue))}%`;
  }
  return money(voucher.discountValue);
}

const voucherFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3, 'Mã ưu đãi phải có ít nhất 3 ký tự')
      .max(32, 'Mã ưu đãi tối đa 32 ký tự')
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/, 'Mã chỉ gồm chữ, số, gạch ngang hoặc gạch dưới'),
    name: z
      .string()
      .trim()
      .min(3, 'Tên ưu đãi phải có ít nhất 3 ký tự')
      .max(160, 'Tên ưu đãi tối đa 160 ký tự'),
    branchId: z.string(),
    courseId: z.string(),
    discountType: z.enum(['PERCENT', 'FIXED_AMOUNT']),
    discountValue: z
      .string()
      .trim()
      .min(1, 'Nhập giá trị giảm')
      .refine((value) => Number.isFinite(Number(value)) && Number(value) > 0, 'Giá trị giảm phải lớn hơn 0'),
    minOrderAmount: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || (Number.isFinite(Number(value)) && Number(value) >= 0),
        'Đơn tối thiểu không được âm',
      ),
    maxDiscount: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || (Number.isFinite(Number(value)) && Number(value) > 0),
        'Mức giảm tối đa phải lớn hơn 0',
      ),
    usageLimit: z
      .string()
      .trim()
      .refine(
        (value) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 1000000,
        'Tổng lượt dùng từ 1 đến 1.000.000',
      ),
    startsAt: z.string().min(1, 'Chọn thời gian bắt đầu'),
    endsAt: z.string().min(1, 'Chọn thời gian kết thúc'),
    isCombo: z.boolean(),
    isActive: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.discountType === 'PERCENT' && Number(value.discountValue) > 100) {
      ctx.addIssue({
        code: 'custom',
        path: ['discountValue'],
        message: 'Giảm giá theo phần trăm tối đa 100%',
      });
    }
    if (
      value.startsAt &&
      value.endsAt &&
      new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'Thời gian kết thúc phải sau thời gian bắt đầu',
      });
    }
  });

type VoucherFormValues = z.infer<typeof voucherFormSchema>;

function emptyVoucherForm(defaultBranchId: string): VoucherFormValues {
  const start = new Date(Date.now() + 5 * 60 * 1000);
  const end = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return {
    code: '',
    name: '',
    branchId: defaultBranchId,
    courseId: '',
    discountType: 'PERCENT',
    discountValue: '10',
    minOrderAmount: '0',
    maxDiscount: '',
    usageLimit: '100',
    startsAt: toLocalInput(start.toISOString()),
    endsAt: toLocalInput(end.toISOString()),
    isCombo: false,
    isActive: true,
  };
}

function SortableHeader<TValue>({ label, column }: { label: string; column: Column<Voucher, TValue> }) {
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

function TableSkeleton() {
  return (
    <div className="divide-y divide-line" aria-label="Đang tải danh sách voucher">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="grid grid-cols-6 gap-4 px-4 py-4">
          {Array.from({ length: 6 }, (_, cell) => (
            <div key={cell} className="h-4 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      ))}
    </div>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-[11px] text-danger">{message}</p>;
}

export default function VouchersPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();

  const q = params.get('q') ?? '';
  const state = params.get('state') ?? '';
  const discountType = params.get('discountType') ?? '';
  const isCombo = params.get('isCombo') ?? '';
  const branchId = params.get('branchId') ?? '';
  const sortBy = params.get('sortBy') ?? 'createdAt';
  const sortOrder = params.get('sortOrder') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);

  const [searchDraft, setSearchDraft] = useState(q);
  const [message, setMessage] = useState('');
  const [errorText, setErrorText] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [editing, setEditing] = useState<Voucher | null>(null);

  const [validateOpen, setValidateOpen] = useState(false);
  const [validateBusy, setValidateBusy] = useState(false);
  const [validateError, setValidateError] = useState('');
  const [validateResult, setValidateResult] = useState<ValidateResponse | null>(null);
  const [validateForm, setValidateForm] = useState({ code: '', subtotal: '', branchId: '', courseId: '' });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<VoucherFormValues>({
    resolver: zodResolver(voucherFormSchema),
    defaultValues: emptyVoucherForm(''),
  });

  const watchedDiscountType = watch('discountType');

  useEffect(() => {
    document.title = 'Voucher & Học bổng | Meridian';
  }, []);
  useEffect(() => setSearchDraft(q), [q]);

  function replaceParams(mutate: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    mutate(next);
    setParams(next, { replace: true });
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
      for (const key of ['q', 'state', 'discountType', 'isCombo', 'branchId', 'page', 'sortBy', 'sortOrder']) {
        next.delete(key);
      }
    });
    setSearchDraft('');
  }

  const queryString = useMemo(() => {
    const search = new URLSearchParams();
    if (q) search.set('q', q);
    if (state) search.set('state', state);
    if (discountType) search.set('discountType', discountType);
    if (isCombo) search.set('isCombo', isCombo);
    if (branchId) search.set('branchId', branchId);
    search.set('page', String(page));
    search.set('limit', '20');
    search.set('sortBy', sortBy);
    search.set('sortOrder', sortOrder);
    return search.toString();
  }, [q, state, discountType, isCombo, branchId, page, sortBy, sortOrder]);

  const vouchersQuery = useQuery({
    queryKey: ['vouchers', queryString],
    queryFn: () => apiFetch<VoucherListResponse>(`/api/vouchers?${queryString}`),
  });
  const vouchers = vouchersQuery.data?.data.vouchers ?? [];
  const total = vouchersQuery.data?.meta?.total ?? 0;
  const totalPages = vouchersQuery.data?.meta?.totalPages ?? 1;

  const optionsQuery = useQuery({
    queryKey: ['voucher-options'],
    queryFn: () => apiFetch<VoucherOptions>('/api/vouchers/options'),
  });
  const options = optionsQuery.data?.data;
  const isChainWide = options?.isChainWide ?? Boolean(user?.permissions.includes('system.manage'));
  const branches = options?.branches ?? [];
  const courses = options?.courses ?? [];

  const saveMutation = useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: Record<string, unknown> }) =>
      id
        ? apiFetch<{ voucher: Voucher }>(`/api/vouchers/${id}`, { method: 'PUT', body })
        : apiFetch<{ voucher: Voucher }>('/api/vouchers', { method: 'POST', body }),
    onSuccess: async (_response, variables) => {
      setMessage(variables.id ? 'Đã cập nhật voucher.' : 'Đã tạo voucher mới.');
      setErrorText('');
      setFormError('');
      setFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['vouchers'] });
    },
    onError: (error) => {
      setFormError(error instanceof ApiError ? error.message : 'Không lưu được voucher. Vui lòng thử lại.');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (voucher: Voucher) =>
      apiFetch<{ voucher: Voucher }>(`/api/vouchers/${voucher.id}`, {
        method: 'PUT',
        body: { isActive: !voucher.isActive },
      }),
    onSuccess: async (_response, voucher) => {
      setMessage(voucher.isActive ? 'Đã tắt voucher.' : 'Đã bật lại voucher.');
      setErrorText('');
      await queryClient.invalidateQueries({ queryKey: ['vouchers'] });
    },
    onError: (error) => {
      setMessage('');
      setErrorText(error instanceof ApiError ? error.message : 'Không cập nhật được trạng thái voucher.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (voucher: Voucher) => apiFetch(`/api/vouchers/${voucher.id}`, { method: 'DELETE' }),
    onSuccess: async (_response, voucher) => {
      setMessage(`Đã xóa voucher ${voucher.code}.`);
      setErrorText('');
      await queryClient.invalidateQueries({ queryKey: ['vouchers'] });
    },
    onError: (error) => {
      setMessage('');
      setErrorText(error instanceof ApiError ? error.message : 'Không xóa được voucher.');
    },
  });

  function beginCreate() {
    setEditing(null);
    setFormError('');
    reset(emptyVoucherForm(isChainWide ? '' : (user?.branchId ?? '')));
    setFormOpen(true);
  }

  function beginEdit(voucher: Voucher) {
    setEditing(voucher);
    setFormError('');
    reset({
      code: voucher.code,
      name: voucher.name,
      branchId: voucher.branchId ?? '',
      courseId: voucher.courseId ?? '',
      discountType: voucher.discountType,
      discountValue: voucher.discountValue,
      minOrderAmount: voucher.minOrderAmount,
      maxDiscount: voucher.maxDiscount ?? '',
      usageLimit: String(voucher.usageLimit),
      startsAt: toLocalInput(voucher.startsAt),
      endsAt: toLocalInput(voucher.endsAt),
      isCombo: voucher.isCombo,
      isActive: voucher.isActive,
    });
    setFormOpen(true);
  }

  function canManage(voucher: Voucher): boolean {
    if (isChainWide) return true;
    return voucher.branchId !== null && voucher.branchId === user?.branchId;
  }

  const onSubmit = handleSubmit((values) => {
    setFormError('');
    const body: Record<string, unknown> = {
      name: values.name.trim(),
      branchId: values.branchId || null,
      courseId: values.courseId || null,
      discountType: values.discountType,
      discountValue: Number(values.discountValue),
      minOrderAmount: Number(values.minOrderAmount || '0'),
      maxDiscount: values.maxDiscount.trim() === '' ? null : Number(values.maxDiscount),
      usageLimit: Number(values.usageLimit),
      startsAt: new Date(values.startsAt).toISOString(),
      endsAt: new Date(values.endsAt).toISOString(),
      isCombo: values.isCombo,
      isActive: values.isActive,
    };
    if (!editing) body.code = values.code.trim().toUpperCase();
    saveMutation.mutate({ id: editing?.id ?? null, body });
  });

  async function submitValidate() {
    setValidateError('');
    setValidateResult(null);
    const subtotal = Number(validateForm.subtotal);
    if (!validateForm.code.trim()) {
      setValidateError('Vui lòng nhập mã ưu đãi.');
      return;
    }
    if (!Number.isFinite(subtotal) || subtotal <= 0) {
      setValidateError('Giá trị đơn hàng phải lớn hơn 0.');
      return;
    }
    setValidateBusy(true);
    try {
      const response = await apiFetch<ValidateResponse>('/api/vouchers/validate', {
        method: 'POST',
        body: {
          code: validateForm.code.trim().toUpperCase(),
          subtotal,
          ...(validateForm.branchId ? { branchId: validateForm.branchId } : {}),
          ...(validateForm.courseId ? { courseId: validateForm.courseId } : {}),
        },
      });
      setValidateResult(response.data);
    } catch (error) {
      setValidateError(error instanceof ApiError ? error.message : 'Không kiểm tra được mã ưu đãi.');
    } finally {
      setValidateBusy(false);
    }
  }

  const sorting: SortingState = [{ id: sortBy, desc: sortOrder === 'desc' }];

  const columns: ColumnDef<Voucher>[] = [
    {
      id: 'code',
      accessorKey: 'code',
      header: ({ column }) => <SortableHeader label="Mã ưu đãi" column={column} />,
      cell: ({ row }) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[11px] font-semibold text-brand">{row.original.code}</span>
            {row.original.isCombo && (
              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-medium text-teal-800">
                Combo liên khóa
              </span>
            )}
          </div>
          <span className="mt-1 block text-xs font-semibold text-ink">{row.original.name}</span>
        </div>
      ),
    },
    {
      id: 'discountValue',
      accessorKey: 'discountValue',
      header: ({ column }) => <SortableHeader label="Mức giảm" column={column} />,
      cell: ({ row }) => (
        <div className="min-w-0">
          <span className="block font-semibold tabular-nums text-ink">{discountLabel(row.original)}</span>
          {row.original.maxDiscount && (
            <span className="mt-0.5 block text-[11px] tabular-nums text-muted">
              Tối đa {money(row.original.maxDiscount)}
            </span>
          )}
          {Number(row.original.minOrderAmount) > 0 && (
            <span className="mt-0.5 block text-[11px] tabular-nums text-muted">
              Đơn từ {money(row.original.minOrderAmount)}
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'scope',
      enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Phạm vi</span>,
      cell: ({ row }) => (
        <div className="min-w-0 text-[11px]">
          <span className="block font-medium text-ink">
            {row.original.branch ? row.original.branch.name : 'Toàn chuỗi'}
          </span>
          <span className="mt-0.5 block text-muted">
            {row.original.course ? row.original.course.name : 'Mọi khóa học'}
          </span>
        </div>
      ),
    },
    {
      id: 'usageLimit',
      accessorKey: 'usageLimit',
      header: ({ column }) => <SortableHeader label="Lượt dùng" column={column} />,
      cell: ({ row }) => (
        <div className="min-w-0 tabular-nums">
          <span className="text-xs font-semibold text-ink">
            {row.original.usedCount}/{row.original.usageLimit}
          </span>
          <span className="mt-0.5 block text-[11px] text-muted">Còn {row.original.remainingUses} lượt</span>
          <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand"
              style={{
                width: `${Math.min(100, Math.round((row.original.usedCount / row.original.usageLimit) * 100))}%`,
              }}
            />
          </div>
        </div>
      ),
    },
    {
      id: 'endsAt',
      accessorKey: 'endsAt',
      header: ({ column }) => <SortableHeader label="Hiệu lực" column={column} />,
      cell: ({ row }) => (
        <span className="block text-[11px] tabular-nums text-muted">
          {formatDate(row.original.startsAt)}
          <br />
          {formatDate(row.original.endsAt)}
        </span>
      ),
    },
    {
      id: 'state',
      enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Trạng thái</span>,
      cell: ({ row }) => (
        <span
          className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${STATE_STYLE[row.original.state]}`}
        >
          {STATE_LABEL[row.original.state]}
        </span>
      ),
    },
    {
      id: 'actions',
      enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Thao tác</span>,
      cell: ({ row }) =>
        canManage(row.original) ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => beginEdit(row.original)}
              className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-muted hover:bg-slate-50"
            >
              Sửa
            </button>
            <button
              type="button"
              onClick={() => toggleMutation.mutate(row.original)}
              disabled={toggleMutation.isPending}
              className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-muted hover:bg-slate-50 disabled:opacity-50"
            >
              {row.original.isActive ? 'Tắt' : 'Bật'}
            </button>
            {row.original.invoiceCount === 0 && (
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  if (window.confirm(`Xóa voucher ${row.original.code}?`)) deleteMutation.mutate(row.original);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-danger/20 px-2.5 py-1.5 text-[11px] font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
              >
                <Trash2 size={12} strokeWidth={1.75} /> Xóa
              </button>
            )}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] text-muted">
            <Lock size={12} strokeWidth={1.75} /> Chỉ toàn chuỗi
          </span>
        ),
    },
  ];

  const table = useReactTable({
    data: vouchers,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    state: { sorting },
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      const first = next[0];
      replaceParams((nextParams) => {
        if (first) {
          nextParams.set('sortBy', first.id);
          nextParams.set('sortOrder', first.desc ? 'desc' : 'asc');
        } else {
          nextParams.delete('sortBy');
          nextParams.delete('sortOrder');
        }
        nextParams.delete('page');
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
          <p className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-muted">
            <BadgePercent size={15} strokeWidth={1.75} className="text-accent" /> Tài chính / Ưu đãi tuyển sinh
          </p>
          <h1 className="text-[22px] font-semibold tracking-tight">Voucher, Học bổng &amp; Combo</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Quản lý mã giảm giá, học bổng và combo liên khóa. Lượt dùng được máy chủ kiểm tra và trừ nguyên tử khi áp mã.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setValidateOpen(true);
              setValidateError('');
              setValidateResult(null);
              setValidateForm({
                code: '',
                subtotal: '',
                branchId: isChainWide ? '' : (user?.branchId ?? ''),
                courseId: '',
              });
            }}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-line bg-white px-3 py-2.5 text-xs font-medium text-muted hover:bg-slate-50"
          >
            <Calculator size={14} strokeWidth={1.75} /> Kiểm tra mã
          </button>
          <button
            type="button"
            onClick={beginCreate}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-3.5 py-2.5 text-xs font-medium text-white hover:bg-blue-900"
          >
            <CirclePlus size={15} strokeWidth={1.75} /> Tạo voucher
          </button>
        </div>
      </header>

      {(message || errorText) && (
        <div
          role={errorText ? 'alert' : 'status'}
          className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${
            errorText
              ? 'border-danger/20 bg-danger-soft text-danger'
              : 'border-success/20 bg-success-soft text-success'
          }`}
        >
          <span>{errorText || message}</span>
          <button
            type="button"
            onClick={() => {
              setMessage('');
              setErrorText('');
            }}
            aria-label="Đóng thông báo"
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
      )}

      <section className="mb-4 rounded-lg border border-line bg-white p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Filter size={15} strokeWidth={1.75} className="text-muted" /> Bộ lọc voucher
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(200px,1.4fr)_minmax(150px,1fr)_minmax(150px,1fr)_minmax(140px,0.8fr)_minmax(150px,1fr)_auto]">
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Tìm mã hoặc tên ưu đãi
            <div className="relative">
              <Search size={14} strokeWidth={1.75} className="absolute left-3 top-3 text-slate-400" />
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
                placeholder="Nhập mã hoặc tên"
                className="h-10 w-full rounded-md border border-line pl-9 pr-3 text-sm text-ink outline-none focus:border-brand"
              />
            </div>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Trạng thái
            <select
              aria-label="Trạng thái voucher"
              value={state}
              onChange={(event) => setFilter('state', event.target.value)}
              className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">Tất cả trạng thái</option>
              {STATE_OPTIONS.map((item) => (
                <option key={item} value={item}>
                  {STATE_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Loại giảm giá
            <select
              aria-label="Loại giảm giá"
              value={discountType}
              onChange={(event) => setFilter('discountType', event.target.value)}
              className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">Tất cả loại</option>
              <option value="PERCENT">Theo phần trăm</option>
              <option value="FIXED_AMOUNT">Số tiền cố định</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Combo liên khóa
            <select
              aria-label="Loại voucher combo"
              value={isCombo}
              onChange={(event) => setFilter('isCombo', event.target.value)}
              className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">Tất cả</option>
              <option value="true">Combo liên khóa</option>
              <option value="false">Voucher / Học bổng</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
            Chi nhánh
            <select
              aria-label="Chi nhánh áp dụng"
              value={branchId}
              onChange={(event) => setFilter('branchId', event.target.value)}
              className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">Tất cả chi nhánh</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={clearFilters}
            className="self-end rounded-md border border-line px-3 py-2.5 text-xs text-muted hover:bg-slate-50"
          >
            Xóa lọc
          </button>
        </div>
        {optionsQuery.isError && (
          <p className="mt-3 text-[11px] text-warning">
            Không tải được danh sách chi nhánh hoặc khóa học để lọc. Bộ lọc vẫn hoạt động theo dữ liệu hiện có.
          </p>
        )}
      </section>

      <section className="overflow-hidden rounded-lg border border-line bg-white">
        <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold">Danh sách mã ưu đãi</h2>
            <p className="mt-0.5 text-xs tabular-nums text-muted">
              {vouchersQuery.isLoading ? 'Đang tải…' : `${total} voucher trong phạm vi`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void vouchersQuery.refetch()}
            className="inline-flex items-center gap-1.5 self-start rounded-md border border-line px-2.5 py-1.5 text-xs text-muted hover:bg-slate-50"
          >
            <RefreshCw size={13} strokeWidth={1.75} /> Làm mới
          </button>
        </div>

        {vouchersQuery.isLoading ? (
          <TableSkeleton />
        ) : vouchersQuery.isError ? (
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <AlertTriangle size={24} strokeWidth={1.75} className="text-danger" />
            <p className="mt-3 text-sm font-medium">Không tải được danh sách voucher</p>
            <p className="mt-1 text-xs text-muted">{vouchersQuery.error.message}</p>
            <button
              type="button"
              onClick={() => void vouchersQuery.refetch()}
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white"
            >
              <RefreshCw size={14} strokeWidth={1.75} /> Thử lại
            </button>
          </div>
        ) : vouchers.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <BadgePercent size={25} strokeWidth={1.75} className="text-slate-400" />
            <p className="mt-3 text-sm font-medium">Chưa có voucher phù hợp</p>
            <p className="mt-1 text-xs text-muted">Thử đổi bộ lọc hoặc tạo mã ưu đãi đầu tiên.</p>
            <button
              type="button"
              onClick={beginCreate}
              className="mt-4 inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-brand hover:bg-slate-50"
            >
              <CirclePlus size={14} strokeWidth={1.75} /> Tạo voucher
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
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
                  <tr key={row.id} className="align-top hover:bg-slate-50/70">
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
        )}

        {!vouchersQuery.isLoading && !vouchersQuery.isError && vouchers.length > 0 && (
          <footer className="flex items-center justify-between border-t border-line px-4 py-3">
            <p className="text-[11px] tabular-nums text-muted">
              Trang {page} / {Math.max(1, totalPages)} · {vouchers.length} voucher đang hiển thị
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

      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/30 px-4 py-5"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFormOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="voucher-form-title"
            className="my-auto w-full max-w-3xl rounded-lg border border-line bg-white p-5 shadow-md"
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-accent">
                  <BadgePercent size={14} strokeWidth={1.75} /> Ưu đãi tuyển sinh
                </div>
                <h2 id="voucher-form-title" className="mt-1 text-lg font-semibold">
                  {editing ? 'Cập nhật voucher' : 'Tạo voucher / học bổng / combo'}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Hạn dùng, phạm vi chi nhánh/khóa học và tổng lượt được kiểm tra lại ở máy chủ trong transaction.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Đóng biểu mẫu voucher"
                className="rounded-md p-2 text-muted hover:bg-slate-50"
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>

            {formError && (
              <p role="alert" className="mb-3 rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger">
                {formError}
              </p>
            )}

            <form onSubmit={(event) => void onSubmit(event)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-medium text-muted">
                Mã ưu đãi
                <input
                  {...register('code')}
                  disabled={Boolean(editing)}
                  maxLength={32}
                  placeholder="MERIDIAN15"
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 font-mono text-sm uppercase text-ink outline-none focus:border-brand disabled:bg-slate-50 disabled:text-muted"
                />
                <FieldError message={errors.code?.message} />
              </label>
              <label className="text-xs font-medium text-muted sm:col-span-1 lg:col-span-2">
                Tên ưu đãi
                <input
                  {...register('name')}
                  maxLength={160}
                  placeholder="Ưu đãi nhập học học kỳ mùa thu"
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand"
                />
                <FieldError message={errors.name?.message} />
              </label>

              <label className="text-xs font-medium text-muted">
                Chi nhánh áp dụng
                <select
                  {...register('branchId')}
                  disabled={!isChainWide}
                  className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand disabled:bg-slate-50 disabled:text-muted"
                >
                  {isChainWide && <option value="">Toàn chuỗi (mọi chi nhánh)</option>}
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
                {!isChainWide && (
                  <span className="mt-1 block text-[11px] font-normal text-muted">
                    Tài khoản chi nhánh chỉ tạo được voucher cho chi nhánh của mình.
                  </span>
                )}
              </label>
              <label className="text-xs font-medium text-muted">
                Khóa học áp dụng
                <select
                  {...register('courseId')}
                  className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
                >
                  <option value="">Mọi khóa học</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.code} · {course.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-muted">
                Loại giảm giá
                <select
                  {...register('discountType')}
                  className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
                >
                  <option value="PERCENT">Theo phần trăm (%)</option>
                  <option value="FIXED_AMOUNT">Số tiền cố định (₫)</option>
                </select>
              </label>
              <label className="text-xs font-medium text-muted">
                Giá trị giảm {watchedDiscountType === 'PERCENT' ? '(%)' : '(₫)'}
                <input
                  {...register('discountValue')}
                  inputMode="decimal"
                  placeholder={watchedDiscountType === 'PERCENT' ? '15' : '500000'}
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums text-ink outline-none focus:border-brand"
                />
                <FieldError message={errors.discountValue?.message} />
              </label>
              <label className="text-xs font-medium text-muted">
                Đơn tối thiểu (₫)
                <input
                  {...register('minOrderAmount')}
                  inputMode="numeric"
                  placeholder="0"
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums text-ink outline-none focus:border-brand"
                />
                <FieldError message={errors.minOrderAmount?.message} />
              </label>
              <label className="text-xs font-medium text-muted">
                Mức giảm tối đa (₫, không bắt buộc)
                <input
                  {...register('maxDiscount')}
                  inputMode="numeric"
                  placeholder="Không giới hạn"
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums text-ink outline-none focus:border-brand"
                />
                <FieldError message={errors.maxDiscount?.message} />
              </label>
              <label className="text-xs font-medium text-muted">
                Tổng lượt dùng
                <input
                  {...register('usageLimit')}
                  inputMode="numeric"
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums text-ink outline-none focus:border-brand"
                />
                <FieldError message={errors.usageLimit?.message} />
              </label>
              <label className="text-xs font-medium text-muted">
                Bắt đầu
                <input
                  type="datetime-local"
                  {...register('startsAt')}
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums text-ink outline-none focus:border-brand"
                />
                <FieldError message={errors.startsAt?.message} />
              </label>
              <label className="text-xs font-medium text-muted">
                Kết thúc
                <input
                  type="datetime-local"
                  {...register('endsAt')}
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums text-ink outline-none focus:border-brand"
                />
                <FieldError message={errors.endsAt?.message} />
              </label>
              <div className="flex flex-wrap items-center gap-5 pt-2 text-xs font-medium text-ink sm:col-span-2 lg:col-span-3">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" {...register('isCombo')} className="h-4 w-4 rounded border-line" />
                  Combo liên khóa
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" {...register('isActive')} className="h-4 w-4 rounded border-line" />
                  Đang kích hoạt
                </label>
              </div>
              <div className="flex justify-end gap-2 border-t border-line pt-3 sm:col-span-2 lg:col-span-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-md border border-line px-3 py-2 text-xs text-muted hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-white disabled:opacity-60"
                >
                  <Check size={14} strokeWidth={1.75} />
                  {saveMutation.isPending ? 'Đang lưu…' : 'Lưu voucher'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {validateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/30 px-4 py-5"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setValidateOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="voucher-validate-title"
            className="my-auto w-full max-w-lg rounded-lg border border-line bg-white p-5 shadow-md"
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-accent">
                  <Calculator size={14} strokeWidth={1.75} /> Kiểm tra phía máy chủ
                </div>
                <h2 id="voucher-validate-title" className="mt-1 text-lg font-semibold">
                  Kiểm tra mã ưu đãi
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Không trừ lượt sử dụng. Máy chủ tự tính số tiền giảm theo hạn dùng, phạm vi và mức giảm tối đa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setValidateOpen(false)}
                aria-label="Đóng kiểm tra mã"
                className="rounded-md p-2 text-muted hover:bg-slate-50"
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-muted">
                Mã ưu đãi
                <input
                  value={validateForm.code}
                  onChange={(event) => setValidateForm({ ...validateForm, code: event.target.value.toUpperCase() })}
                  placeholder="MERIDIAN10"
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 font-mono text-sm text-ink outline-none focus:border-brand"
                />
              </label>
              <label className="text-xs font-medium text-muted">
                Giá trị đơn hàng (₫)
                <input
                  value={validateForm.subtotal}
                  onChange={(event) => setValidateForm({ ...validateForm, subtotal: event.target.value })}
                  inputMode="numeric"
                  placeholder="5000000"
                  className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums text-ink outline-none focus:border-brand"
                />
              </label>
              <label className="text-xs font-medium text-muted">
                Chi nhánh
                <select
                  value={validateForm.branchId}
                  onChange={(event) => setValidateForm({ ...validateForm, branchId: event.target.value })}
                  disabled={!isChainWide}
                  className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand disabled:bg-slate-50"
                >
                  {isChainWide && <option value="">Không chọn chi nhánh</option>}
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-muted">
                Khóa học
                <select
                  value={validateForm.courseId}
                  onChange={(event) => setValidateForm({ ...validateForm, courseId: event.target.value })}
                  className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
                >
                  <option value="">Không chọn khóa học</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.code} · {course.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {validateError && (
              <p role="alert" className="mt-3 rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger">
                {validateError}
              </p>
            )}

            {validateResult && (
              <div role="status" className="mt-4 rounded-lg border border-success/20 bg-success-soft p-3 text-xs">
                <p className="font-semibold text-success">
                  Mã {validateResult.voucher.code} hợp lệ · {validateResult.voucher.name}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-2 tabular-nums text-ink">
                  <div>
                    <dt className="text-muted">Tạm tính</dt>
                    <dd className="font-medium">{money(validateResult.subtotal)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Giảm giá</dt>
                    <dd className="font-medium text-success">-{money(validateResult.discountAmount)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Cần thanh toán</dt>
                    <dd className="font-semibold">{money(validateResult.finalAmount)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Lượt còn lại</dt>
                    <dd className="font-medium">{validateResult.remainingUses}</dd>
                  </div>
                </dl>
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setValidateOpen(false)}
                className="rounded-md border border-line px-3 py-2 text-xs text-muted hover:bg-slate-50"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => void submitValidate()}
                disabled={validateBusy}
                className="inline-flex items-center gap-2 rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-white disabled:opacity-60"
              >
                <Calculator size={14} strokeWidth={1.75} />
                {validateBusy ? 'Đang kiểm tra…' : 'Kiểm tra mã'}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
