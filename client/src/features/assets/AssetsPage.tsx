import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, BellRing, Building2, Check, CirclePlus, Clock3, Filter, HardDrive, RefreshCw, Search, Wrench, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

type AssetStatus = 'GOOD' | 'NEED_REPAIR' | 'BROKEN' | 'RETIRED';
type DueState = 'NONE' | 'OVERDUE' | 'DUE_SOON' | 'OK';
type Asset = {
  id: string;
  roomId: string;
  code: string;
  name: string;
  category: string;
  serialNumber: string | null;
  purchaseDate: string | null;
  purchasePrice: string | null;
  nextMaintainAt: string | null;
  status: AssetStatus;
  note: string | null;
  dueState: DueState;
  room: { id: string; code: string; name: string; floor: number; branchId: string; branch: { id: string; name: string; code: string } };
};
type AssetLog = { id: string; issue: string; resolution: string | null; cost: string; repairedAt: string | null; createdAt: string };
type Branch = { id: string; name: string; code: string };
type Room = { id: string; branchId: string; code: string; name: string; floor: number };

type AssetListResponse = { assets: Asset[] };
type SummaryResponse = { summary: { total: number; overdue: number; dueSoon: number; needRepair: number } };
type BranchResponse = { branches: Branch[] };
type RoomResponse = { rooms: Room[] };
type LogsResponse = { logs: AssetLog[] };

const STATUS_LABEL: Record<AssetStatus, string> = { GOOD: 'Tốt', NEED_REPAIR: 'Cần sửa', BROKEN: 'Đang hỏng', RETIRED: 'Đã thanh lý' };
const DUE_LABEL: Record<DueState, string> = { NONE: 'Chưa đặt lịch', OVERDUE: 'Quá hạn', DUE_SOON: 'Sắp đến hạn', OK: 'Còn hạn' };
const DUE_STYLE: Record<DueState, string> = { NONE: 'bg-slate-100 text-slate-600', OVERDUE: 'bg-danger-soft text-danger', DUE_SOON: 'bg-warning-soft text-warning', OK: 'bg-success-soft text-success' };

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
}

function formatMoney(value: string | null): string {
  if (value === null) return '—';
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Number(value))}₫`;
}

function SkeletonRows() {
  return <div className="divide-y divide-line">{Array.from({ length: 6 }, (_, index) => <div key={index} className="grid grid-cols-[1.2fr_1fr_0.8fr_0.8fr] gap-3 px-4 py-4"><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /></div>)}</div>;
}

export default function AssetsPage() {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const queryText = params.get('q') ?? '';
  const branchId = params.get('branchId') ?? '';
  const roomId = params.get('roomId') ?? '';
  const status = params.get('status') ?? '';
  const due = params.get('due') ?? '';
  const selectedId = params.get('assetId') ?? '';
  const [searchDraft, setSearchDraft] = useState(queryText);
  const [message, setMessage] = useState('');
  const [errorText, setErrorText] = useState('');
  const [assetFormOpen, setAssetFormOpen] = useState(false);
  const [logAssetId, setLogAssetId] = useState('');
  const [resolveLogId, setResolveLogId] = useState('');
  const [issue, setIssue] = useState('');
  const [resolution, setResolution] = useState('');
  const [repairCost, setRepairCost] = useState('0');
  const [nextMaintainAt, setNextMaintainAt] = useState('');
  const [assetForm, setAssetForm] = useState({ roomId: '', code: '', name: '', category: '', serialNumber: '', purchaseDate: '', purchasePrice: '', nextMaintainAt: '', note: '' });

  useEffect(() => { document.title = 'Tài sản & Thiết bị | Meridian'; }, []);
  useEffect(() => setSearchDraft(queryText), [queryText]);

  const branchesQuery = useQuery({ queryKey: ['asset-branches'], queryFn: () => apiFetch<BranchResponse>('/api/branches') });
  const branches = branchesQuery.data?.data.branches ?? [];
  const effectiveBranchId = branchId || branches[0]?.id || '';
  const roomsQuery = useQuery({
    queryKey: ['asset-rooms', effectiveBranchId],
    queryFn: () => apiFetch<RoomResponse>(`/api/branches/${effectiveBranchId}/rooms`),
    enabled: Boolean(effectiveBranchId),
  });
  const rooms = roomsQuery.data?.data.rooms ?? [];

  const assetsQueryString = useMemo(() => {
    const search = new URLSearchParams();
    if (queryText) search.set('q', queryText);
    if (effectiveBranchId) search.set('branchId', effectiveBranchId);
    if (roomId) search.set('roomId', roomId);
    if (status) search.set('status', status);
    if (due) search.set('due', due);
    return search.toString();
  }, [queryText, effectiveBranchId, roomId, status, due]);

  const assetsQuery = useQuery({
    queryKey: ['assets', assetsQueryString],
    queryFn: () => apiFetch<AssetListResponse>(`/api/assets${assetsQueryString ? `?${assetsQueryString}` : ''}`),
  });
  const summaryQuery = useQuery({ queryKey: ['asset-maintenance-summary'], queryFn: () => apiFetch<SummaryResponse>('/api/assets/maintenance-summary') });
  const assets = assetsQuery.data?.data.assets ?? [];
  const selectedAsset = assets.find((asset) => asset.id === selectedId) ?? null;
  const logsQuery = useQuery({
    queryKey: ['asset-logs', selectedId],
    queryFn: () => apiFetch<LogsResponse>(`/api/assets/${selectedId}/logs`),
    enabled: Boolean(selectedId),
  });
  const logs = logsQuery.data?.data.logs ?? [];
  const summary = summaryQuery.data?.data.summary;

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }

  const createAssetMutation = useMutation({
    mutationFn: () => apiFetch<{ asset: Asset }>('/api/assets', {
      method: 'POST',
      body: {
        roomId: assetForm.roomId,
        code: assetForm.code,
        name: assetForm.name,
        category: assetForm.category,
        ...(assetForm.serialNumber ? { serialNumber: assetForm.serialNumber } : {}),
        ...(assetForm.purchaseDate ? { purchaseDate: assetForm.purchaseDate } : {}),
        ...(assetForm.purchasePrice ? { purchasePrice: Number(assetForm.purchasePrice) } : {}),
        ...(assetForm.nextMaintainAt ? { nextMaintainAt: assetForm.nextMaintainAt } : {}),
        ...(assetForm.note ? { note: assetForm.note } : {}),
      },
    }),
    onSuccess: async () => {
      setMessage('Đã thêm tài sản.'); setErrorText(''); setAssetFormOpen(false);
      setAssetForm({ roomId: '', code: '', name: '', category: '', serialNumber: '', purchaseDate: '', purchasePrice: '', nextMaintainAt: '', note: '' });
      await client.invalidateQueries({ queryKey: ['assets'] });
      await client.invalidateQueries({ queryKey: ['asset-maintenance-summary'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const createLogMutation = useMutation({
    mutationFn: () => apiFetch<{ log: AssetLog }>(`/api/assets/${logAssetId}/logs`, { method: 'POST', body: { issue, markAs: 'NEED_REPAIR' } }),
    onSuccess: async () => {
      setMessage('Đã ghi nhận sự cố và cập nhật trạng thái thiết bị.'); setErrorText(''); setIssue(''); setLogAssetId('');
      await client.invalidateQueries({ queryKey: ['assets'] });
      await client.invalidateQueries({ queryKey: ['asset-logs'] });
      await client.invalidateQueries({ queryKey: ['asset-maintenance-summary'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const resolveMutation = useMutation({
    mutationFn: () => apiFetch<{ log: AssetLog }>(`/api/assets/${selectedId}/logs/${resolveLogId}/resolve`, {
      method: 'PUT', body: { resolution, cost: Number(repairCost), ...(nextMaintainAt ? { nextMaintainAt } : {}) },
    }),
    onSuccess: async () => {
      setMessage('Đã cập nhật kết quả sửa chữa và hạn bảo trì.'); setErrorText(''); setResolveLogId(''); setResolution('');
      await client.invalidateQueries({ queryKey: ['assets'] });
      await client.invalidateQueries({ queryKey: ['asset-logs', selectedId] });
      await client.invalidateQueries({ queryKey: ['asset-maintenance-summary'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  function submitAsset(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setMessage(''); setErrorText(''); createAssetMutation.mutate(); }
  function submitIssue(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setMessage(''); setErrorText(''); createLogMutation.mutate(); }
  function submitResolve(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setMessage(''); setErrorText(''); resolveMutation.mutate(); }

  return <>
    <header className="mb-5 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div><div className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-muted"><HardDrive size={15} strokeWidth={1.75} className="text-accent" /> Vận hành / Cơ sở vật chất</div><h1 className="text-[22px] font-semibold tracking-tight">Tài sản &amp; Thiết bị</h1><p className="mt-1 text-sm text-muted">Theo dõi thiết bị theo phòng, tình trạng sửa chữa và hạn bảo trì.</p></div>
      <button onClick={() => setAssetFormOpen((open) => !open)} className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-3.5 py-2.5 text-xs font-medium text-white hover:bg-blue-900"><CirclePlus size={15} strokeWidth={1.75} /> Thêm thiết bị</button>
    </header>

    {(message || errorText) && <div role={errorText ? 'alert' : 'status'} className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${errorText ? 'border-danger/20 bg-danger-soft text-danger' : 'border-success/20 bg-success-soft text-success'}`}><span>{errorText || message}</span><button onClick={() => { setMessage(''); setErrorText(''); }} aria-label="Đóng thông báo"><X size={15} /></button></div>}

    <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tóm tắt bảo trì">
      {summaryQuery.isLoading ? Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[92px] animate-pulse rounded-lg border border-line bg-white p-4"><div className="h-3 w-24 rounded bg-slate-100" /><div className="mt-4 h-6 w-12 rounded bg-slate-100" /></div>) : summaryQuery.isError ? <div className="flex items-center gap-3 rounded-lg border border-danger/20 bg-danger-soft p-4 text-sm text-danger sm:col-span-2 xl:col-span-4"><AlertTriangle size={18} /><div className="flex-1"><p className="font-medium">Không tải được tóm tắt bảo trì</p><p className="mt-1 text-xs">{summaryQuery.error.message}</p></div><button onClick={() => void summaryQuery.refetch()} className="rounded-md border border-danger/20 px-3 py-2 text-xs">Thử lại</button></div> : <>
        <article className="rounded-lg border border-line bg-white p-4"><div className="flex items-center gap-2 text-xs text-muted"><HardDrive size={14} /> Tổng thiết bị</div><p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{summary?.total ?? 0}</p></article>
        <button onClick={() => setParam('due', due === 'overdue' ? '' : 'overdue')} className={`rounded-lg border p-4 text-left ${due === 'overdue' ? 'border-danger/30 bg-danger-soft' : 'border-line bg-white'}`}><div className="flex items-center gap-2 text-xs text-muted"><BellRing size={14} className="text-danger" /> Quá hạn bảo trì</div><p className="mt-2 text-2xl font-semibold tabular-nums text-danger">{summary?.overdue ?? 0}</p></button>
        <button onClick={() => setParam('due', due === 'due30' ? '' : 'due30')} className={`rounded-lg border p-4 text-left ${due === 'due30' ? 'border-warning/30 bg-warning-soft' : 'border-line bg-white'}`}><div className="flex items-center gap-2 text-xs text-muted"><Clock3 size={14} className="text-warning" /> Sắp đến hạn (30 ngày)</div><p className="mt-2 text-2xl font-semibold tabular-nums text-warning">{summary?.dueSoon ?? 0}</p></button>
        <button onClick={() => setParam('status', status === 'NEED_REPAIR' ? '' : 'NEED_REPAIR')} className={`rounded-lg border p-4 text-left ${status === 'NEED_REPAIR' ? 'border-danger/30 bg-danger-soft' : 'border-line bg-white'}`}><div className="flex items-center gap-2 text-xs text-muted"><Wrench size={14} className="text-danger" /> Cần sửa / đang hỏng</div><p className="mt-2 text-2xl font-semibold tabular-nums text-danger">{summary?.needRepair ?? 0}</p></button>
      </>}</section>

    <section className="mb-4 rounded-lg border border-line bg-white p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Filter size={15} strokeWidth={1.75} className="text-muted" /> Bộ lọc thiết bị</div>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(180px,1.2fr)_minmax(170px,1fr)_minmax(150px,0.8fr)_minmax(160px,0.9fr)_minmax(150px,0.9fr)_auto]">
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Tìm thiết bị<div className="relative"><Search size={14} className="absolute left-3 top-3 text-slate-400" /><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} onBlur={() => setParam('q', searchDraft.trim())} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); setParam('q', searchDraft.trim()); } }} placeholder="Tên, mã, serial" className="h-10 w-full rounded-md border border-line pl-9 pr-3 text-sm text-ink outline-none focus:border-brand" /></div></label>
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Chi nhánh<select aria-label="Chi nhánh" value={effectiveBranchId} onChange={(event) => { const next = new URLSearchParams(params); if (event.target.value) next.set('branchId', event.target.value); else next.delete('branchId'); next.delete('roomId'); setParams(next, { replace: true }); }} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">{branches.length === 0 && <option value="">Không có chi nhánh</option>}{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Phòng<select aria-label="Phòng học" value={roomId} onChange={(event) => setParam('roomId', event.target.value)} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"><option value="">Tất cả phòng</option>{rooms.map((room) => <option key={room.id} value={room.id}>{room.code} · {room.name}</option>)}</select></label>
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Tình trạng<select aria-label="Tình trạng" value={status} onChange={(event) => setParam('status', event.target.value)} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"><option value="">Tất cả tình trạng</option><option value="GOOD">Tốt</option><option value="NEED_REPAIR">Cần sửa</option><option value="BROKEN">Đang hỏng</option><option value="RETIRED">Đã thanh lý</option></select></label>
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Hạn bảo trì<select aria-label="Hạn bảo trì" value={due} onChange={(event) => setParam('due', event.target.value)} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"><option value="">Tất cả hạn</option><option value="overdue">Đã quá hạn</option><option value="due7">Trong 7 ngày</option><option value="due30">Trong 30 ngày</option></select></label>
        <button onClick={() => { setSearchDraft(''); setParams(new URLSearchParams(branchId ? { branchId } : {}), { replace: true }); }} className="self-end rounded-md border border-line px-3 py-2.5 text-sm text-muted hover:bg-slate-50">Xóa lọc</button>
      </div>
    </section>

    {assetFormOpen && <form onSubmit={submitAsset} className="mb-4 grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="sm:col-span-2 lg:col-span-4"><h2 className="text-sm font-semibold">Thêm tài sản / thiết bị</h2><p className="mt-1 text-xs text-muted">Chọn phòng thuộc chi nhánh được cấp quyền.</p></div>
      <label className="text-xs font-medium text-muted">Phòng học<select required value={assetForm.roomId} onChange={(event) => setAssetForm({ ...assetForm, roomId: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"><option value="">Chọn phòng</option>{rooms.map((room) => <option key={room.id} value={room.id}>{room.code} · {room.name}</option>)}</select></label>
      <label className="text-xs font-medium text-muted">Mã tài sản<input required maxLength={30} value={assetForm.code} onChange={(event) => setAssetForm({ ...assetForm, code: event.target.value.toUpperCase() })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" placeholder="TB-MC-001" /></label>
      <label className="text-xs font-medium text-muted">Tên thiết bị<input required maxLength={120} value={assetForm.name} onChange={(event) => setAssetForm({ ...assetForm, name: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" placeholder="Máy chiếu Epson" /></label>
      <label className="text-xs font-medium text-muted">Nhóm thiết bị<input required maxLength={60} value={assetForm.category} onChange={(event) => setAssetForm({ ...assetForm, category: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" placeholder="Máy chiếu" /></label>
      <label className="text-xs font-medium text-muted">Số serial<input maxLength={60} value={assetForm.serialNumber} onChange={(event) => setAssetForm({ ...assetForm, serialNumber: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Ngày mua<input type="date" value={assetForm.purchaseDate} onChange={(event) => setAssetForm({ ...assetForm, purchaseDate: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Giá mua (₫)<input type="number" min="0" step="1000" value={assetForm.purchasePrice} onChange={(event) => setAssetForm({ ...assetForm, purchasePrice: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Hạn bảo trì tiếp theo<input type="date" value={assetForm.nextMaintainAt} onChange={(event) => setAssetForm({ ...assetForm, nextMaintainAt: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted sm:col-span-2 lg:col-span-3">Ghi chú<input maxLength={500} value={assetForm.note} onChange={(event) => setAssetForm({ ...assetForm, note: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" /></label>
      <div className="flex items-end gap-2"><button disabled={createAssetMutation.isPending} className="inline-flex h-10 items-center gap-2 rounded-md bg-brand px-3.5 text-xs font-medium text-white disabled:opacity-60"><Check size={14} /> {createAssetMutation.isPending ? 'Đang lưu…' : 'Lưu thiết bị'}</button><button type="button" onClick={() => setAssetFormOpen(false)} className="h-10 rounded-md border border-line px-3 text-xs text-muted">Hủy</button></div>
    </form>}

    <section className="overflow-hidden rounded-lg border border-line bg-white">
      <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold">Danh mục thiết bị</h2><p className="mt-0.5 text-xs text-muted">{assetsQuery.isLoading ? 'Đang tải…' : `${assets.length} thiết bị`}</p></div><button onClick={() => void assetsQuery.refetch()} className="inline-flex items-center justify-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50"><RefreshCw size={14} /> Làm mới</button></div>
      {assetsQuery.isLoading ? <SkeletonRows /> : assetsQuery.isError ? <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={24} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được danh mục thiết bị</p><p className="mt-1 text-xs text-muted">{assetsQuery.error.message}</p><button onClick={() => void assetsQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></div> : assets.length === 0 ? <div className="flex flex-col items-center px-4 py-12 text-center"><HardDrive size={25} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa có thiết bị phù hợp</p><p className="mt-1 text-xs text-muted">Thêm thiết bị đầu tiên hoặc điều chỉnh bộ lọc.</p><button onClick={() => setAssetFormOpen(true)} className="mt-4 inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-brand"><CirclePlus size={14} /> Thêm thiết bị</button></div> : <div className="overflow-x-auto"><table className="w-full min-w-[960px] border-collapse text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Tài sản</th><th className="px-4 py-3">Phòng / Chi nhánh</th><th className="px-4 py-3">Tình trạng</th><th className="px-4 py-3">Hạn bảo trì</th><th className="px-4 py-3">Giá mua</th><th className="px-4 py-3">Thao tác</th></tr></thead><tbody className="divide-y divide-line">{assets.map((asset) => <tr key={asset.id} className={`align-top hover:bg-slate-50/70 ${selectedId === asset.id ? 'bg-slate-50' : ''}`}><td className="px-4 py-3.5"><button onClick={() => setParam('assetId', selectedId === asset.id ? '' : asset.id)} className="text-left"><span className="block font-semibold text-ink">{asset.name}</span><span className="mt-1 block font-mono text-[10px] text-muted">{asset.code}{asset.serialNumber ? ` · SN ${asset.serialNumber}` : ''}</span><span className="mt-1 block text-[11px] text-muted">{asset.category}</span></button></td><td className="px-4 py-3.5"><span className="block font-medium text-ink">{asset.room.code} · {asset.room.name}</span><span className="mt-1 block text-[11px] text-muted">{asset.room.floor < 0 ? `Tầng hầm ${Math.abs(asset.room.floor)}` : `Tầng ${asset.room.floor}`} · {asset.room.branch.name}</span></td><td className="px-4 py-3.5"><span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${asset.status === 'GOOD' ? 'bg-success-soft text-success' : asset.status === 'RETIRED' ? 'bg-slate-100 text-slate-600' : 'bg-danger-soft text-danger'}`}>{STATUS_LABEL[asset.status]}</span></td><td className="px-4 py-3.5"><span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${DUE_STYLE[asset.dueState]}`}>{DUE_LABEL[asset.dueState]}</span><span className="mt-1 block tabular-nums text-muted">{formatDate(asset.nextMaintainAt)}</span></td><td className="px-4 py-3.5 tabular-nums text-ink">{formatMoney(asset.purchasePrice)}</td><td className="px-4 py-3.5"><div className="flex items-center gap-2"><button onClick={() => setLogAssetId(asset.id)} className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-muted hover:bg-slate-50">Báo hỏng</button><button onClick={() => setParam('assetId', selectedId === asset.id ? '' : asset.id)} className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-brand hover:bg-slate-50">Nhật ký</button></div></td></tr>)}</tbody></table></div>}
    </section>

    {selectedId && <section className="mt-4 overflow-hidden rounded-lg border border-line bg-white"><div className="flex items-center justify-between border-b border-line px-4 py-3"><div><h2 className="text-sm font-semibold">Nhật ký báo hỏng / sửa chữa</h2><p className="mt-0.5 text-xs text-muted">{selectedAsset ? `${selectedAsset.code} · ${selectedAsset.name}` : 'Tài sản đang chọn'}</p></div><button onClick={() => setParam('assetId', '')} aria-label="Đóng nhật ký" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={15} /></button></div>{logsQuery.isLoading ? <div className="space-y-3 p-4"><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" /></div> : logsQuery.isError ? <div className="p-4 text-sm text-danger"><p>Không tải được nhật ký: {logsQuery.error.message}</p><button onClick={() => void logsQuery.refetch()} className="mt-2 text-xs font-medium underline">Thử lại</button></div> : logs.length === 0 ? <div className="px-4 py-8 text-center"><Wrench size={22} className="mx-auto text-slate-400" /><p className="mt-2 text-sm font-medium">Chưa có sự cố nào được ghi nhận</p><p className="mt-1 text-xs text-muted">Báo hỏng để tạo nhật ký sửa chữa.</p></div> : <div className="divide-y divide-line">{logs.map((log) => <article key={log.id} className="px-4 py-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${log.repairedAt ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>{log.repairedAt ? 'Đã xử lý' : 'Chưa xử lý'}</span><span className="text-[11px] tabular-nums text-muted">Báo ngày {formatDate(log.createdAt)}</span></div><p className="mt-2 text-sm font-medium text-ink">{log.issue}</p>{log.resolution && <p className="mt-1 text-xs leading-5 text-muted">Xử lý: {log.resolution} · Chi phí {formatMoney(log.cost)}</p>}{log.repairedAt && <p className="mt-1 text-[11px] text-muted">Hoàn tất {formatDate(log.repairedAt)}</p>}</div>{!log.repairedAt && <button onClick={() => { setResolveLogId(log.id); setNextMaintainAt(''); }} className="shrink-0 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Ghi nhận sửa xong</button>}</div>{resolveLogId === log.id && <form onSubmit={submitResolve} className="mt-3 grid gap-3 rounded-md border border-line bg-slate-50/70 p-3 sm:grid-cols-2"><label className="text-xs font-medium text-muted sm:col-span-2">Kết quả xử lý<textarea required minLength={3} maxLength={500} rows={2} value={resolution} onChange={(event) => setResolution(event.target.value)} className="mt-1.5 w-full rounded-md border border-line bg-white px-3 py-2 text-sm outline-none focus:border-brand" /></label><label className="text-xs font-medium text-muted">Chi phí sửa chữa (₫)<input type="number" min="0" step="1000" value={repairCost} onChange={(event) => setRepairCost(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm outline-none focus:border-brand" /></label><label className="text-xs font-medium text-muted">Hạn bảo trì tiếp theo<input type="date" value={nextMaintainAt} onChange={(event) => setNextMaintainAt(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm outline-none focus:border-brand" /></label><div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setResolveLogId('')} className="rounded-md border border-line bg-white px-3 py-2 text-xs text-muted">Hủy</button><button disabled={resolveMutation.isPending} className="rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-60">{resolveMutation.isPending ? 'Đang lưu…' : 'Lưu kết quả'}</button></div></form>}</article>)}</div>}</section>}

    {logAssetId && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 px-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLogAssetId(''); }}><section role="dialog" aria-modal="true" aria-labelledby="issue-title" className="w-full max-w-lg rounded-lg border border-line bg-white p-5 shadow-md"><div className="mb-4 flex items-start justify-between"><div><div className="flex items-center gap-2 text-xs font-medium text-accent"><Wrench size={14} /> Nhật ký thiết bị</div><h2 id="issue-title" className="mt-1 text-lg font-semibold">Báo hỏng / cần sửa</h2><p className="mt-1 text-xs text-muted">Trạng thái thiết bị sẽ chuyển thành “Cần sửa”.</p></div><button onClick={() => setLogAssetId('')} aria-label="Đóng" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={15} /></button></div><form onSubmit={submitIssue} className="space-y-3"><label className="block text-xs font-medium text-muted">Mô tả sự cố<textarea required minLength={3} maxLength={500} rows={4} value={issue} onChange={(event) => setIssue(event.target.value)} className="mt-1.5 w-full rounded-md border border-line px-3 py-2 text-sm outline-none focus:border-brand" placeholder="Mô tả dấu hiệu hỏng hoặc vấn đề cần kiểm tra…" /></label><div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" onClick={() => setLogAssetId('')} className="rounded-md border border-line px-3 py-2 text-xs text-muted">Hủy</button><button disabled={createLogMutation.isPending} className="rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-white disabled:opacity-60">{createLogMutation.isPending ? 'Đang lưu…' : 'Ghi nhận sự cố'}</button></div></form></section></div>}
  </>;
}
