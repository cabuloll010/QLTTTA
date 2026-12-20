import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Building2, CalendarClock, Check, ChevronDown, ChevronRight, CirclePlus, DoorOpen, Filter, RefreshCw, Wrench } from 'lucide-react';
import { apiFetch } from '../../lib/api';

type Branch = {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string | null;
  isActive: boolean;
  roomCount: number;
};

type Room = {
  id: string;
  branchId: string;
  code: string;
  name: string;
  floor: number;
  capacity: number;
  status: 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
  note: string | null;
};

type Maintenance = {
  id: string;
  roomId: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  status: 'PLANNED' | 'ONGOING' | 'DONE' | 'CANCELLED';
};

type BranchListResponse = { branches: Branch[] };
type RoomListResponse = { rooms: Room[] };
type MaintenanceListResponse = { maintenances: Maintenance[] };

const ROOM_STATUS_LABEL: Record<Room['status'], string> = {
  ACTIVE: 'Đang hoạt động',
  MAINTENANCE: 'Bảo trì',
  INACTIVE: 'Ngưng sử dụng',
};
const MAINTENANCE_STATUS_LABEL: Record<Maintenance['status'], string> = {
  PLANNED: 'Đã lên lịch',
  ONGOING: 'Đang thực hiện',
  DONE: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
};

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

function localDateTimeInput(date: Date): string {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function toIso(value: string): string {
  return new Date(value).toISOString();
}

function SkeletonRows() {
  return <div className="divide-y divide-line">{Array.from({ length: 5 }, (_, index) => <div key={index} className="grid grid-cols-[1fr_1fr_0.6fr_0.6fr] gap-3 px-4 py-4"><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /></div>)}</div>;
}

function StatusPill({ status }: { status: Room['status'] }) {
  const style = status === 'ACTIVE' ? 'bg-success-soft text-success' : status === 'MAINTENANCE' ? 'bg-warning-soft text-warning' : 'bg-slate-100 text-slate-600';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${style}`}>{ROOM_STATUS_LABEL[status]}</span>;
}

function MaintenancePill({ status }: { status: Maintenance['status'] }) {
  const style = status === 'DONE' ? 'bg-success-soft text-success' : status === 'CANCELLED' ? 'bg-slate-100 text-slate-600' : status === 'ONGOING' ? 'bg-warning-soft text-warning' : 'bg-blue-50 text-brand';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${style}`}>{MAINTENANCE_STATUS_LABEL[status]}</span>;
}

export default function BranchesPage() {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const branchId = params.get('branchId') ?? '';
  const floorParam = params.get('floor') ?? '';
  const statusParam = params.get('status') ?? '';
  const searchParam = params.get('q') ?? '';
  const selectedRoomId = params.get('roomId') ?? '';
  const [searchDraft, setSearchDraft] = useState(searchParam);
  const [notice, setNotice] = useState('');
  const [errorText, setErrorText] = useState('');
  const [roomFormOpen, setRoomFormOpen] = useState(false);
  const [maintenanceRoomId, setMaintenanceRoomId] = useState('');
  const [roomForm, setRoomForm] = useState({ code: '', name: '', floor: '1', capacity: '24', note: '' });
  const defaultStart = new Date(Date.now() + 86400000);
  const [maintenanceForm, setMaintenanceForm] = useState({ startsAt: localDateTimeInput(defaultStart), endsAt: localDateTimeInput(new Date(defaultStart.getTime() + 3600000)), reason: '' });

  useEffect(() => {
    document.title = 'Chi nhánh & Phòng học | Meridian';
  }, []);
  useEffect(() => setSearchDraft(searchParam), [searchParam]);

  const branchesQuery = useQuery({
    queryKey: ['branches', searchParam, params.get('branchStatus') ?? ''],
    queryFn: () => {
      const query = new URLSearchParams();
      if (searchParam) query.set('q', searchParam);
      const branchStatus = params.get('branchStatus');
      if (branchStatus) query.set('status', branchStatus);
      return apiFetch<BranchListResponse>(`/api/branches${query.size ? `?${query}` : ''}`);
    },
  });
  const branches = branchesQuery.data?.data.branches ?? [];
  const activeBranchId = branchId || branches[0]?.id || '';
  const roomsQuery = useQuery({
    queryKey: ['branch-rooms', activeBranchId, statusParam],
    queryFn: () => {
      const query = statusParam ? `?status=${encodeURIComponent(statusParam)}` : '';
      return apiFetch<RoomListResponse>(`/api/branches/${activeBranchId}/rooms${query}`);
    },
    enabled: Boolean(activeBranchId),
  });
  const rooms = roomsQuery.data?.data.rooms ?? [];
  const floors = useMemo(() => [...new Set(rooms.map((room) => room.floor))].sort((a, b) => a - b), [rooms]);
  const visibleRooms = floorParam ? rooms.filter((room) => room.floor === Number(floorParam)) : rooms;
  const selectedRoom = rooms.find((room) => room.id === (maintenanceRoomId || selectedRoomId)) ?? null;
  const maintenanceQuery = useQuery({
    queryKey: ['room-maintenances', activeBranchId, selectedRoom?.id],
    queryFn: () => apiFetch<MaintenanceListResponse>(`/api/branches/${activeBranchId}/rooms/${selectedRoom?.id}/maintenances`),
    enabled: Boolean(activeBranchId && selectedRoom?.id),
  });
  const maintenanceRows = maintenanceQuery.data?.data.maintenances ?? [];

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }

  const createRoomMutation = useMutation({
    mutationFn: () => apiFetch<{ room: Room }>(`/api/branches/${activeBranchId}/rooms`, {
      method: 'POST',
      body: { code: roomForm.code, name: roomForm.name, floor: Number(roomForm.floor), capacity: Number(roomForm.capacity), ...(roomForm.note ? { note: roomForm.note } : {}) },
    }),
    onSuccess: async () => {
      setNotice('Đã thêm phòng học.');
      setErrorText('');
      setRoomFormOpen(false);
      setRoomForm({ code: '', name: '', floor: '1', capacity: '24', note: '' });
      await queryClient.invalidateQueries({ queryKey: ['branch-rooms', activeBranchId] });
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
    },
    onError: (error) => { setNotice(''); setErrorText(error.message); },
  });

  const updateRoomMutation = useMutation({
    mutationFn: ({ room, status }: { room: Room; status: Room['status'] }) => apiFetch<{ room: Room }>(
      `/api/branches/${activeBranchId}/rooms/${room.id}`, { method: 'PUT', body: { status } },
    ),
    onSuccess: async () => {
      setNotice('Đã cập nhật trạng thái phòng.');
      setErrorText('');
      await queryClient.invalidateQueries({ queryKey: ['branch-rooms', activeBranchId] });
    },
    onError: (error) => { setNotice(''); setErrorText(error.message); },
  });

  const createMaintenanceMutation = useMutation({
    mutationFn: () => apiFetch<{ maintenance: Maintenance }>(`/api/branches/${activeBranchId}/rooms/${maintenanceRoomId}/maintenances`, {
      method: 'POST',
      body: { startsAt: toIso(maintenanceForm.startsAt), endsAt: toIso(maintenanceForm.endsAt), reason: maintenanceForm.reason },
    }),
    onSuccess: async () => {
      setNotice('Đã lên lịch bảo trì phòng.');
      setErrorText('');
      setMaintenanceRoomId('');
      setParam('roomId', maintenanceRoomId);
      setMaintenanceForm((form) => ({ ...form, reason: '' }));
      await queryClient.invalidateQueries({ queryKey: ['room-maintenances', activeBranchId] });
      await queryClient.invalidateQueries({ queryKey: ['branch-rooms', activeBranchId] });
    },
    onError: (error) => { setNotice(''); setErrorText(error.message); },
  });

  const updateMaintenanceMutation = useMutation({
    mutationFn: ({ roomId: targetRoomId, maintenanceId, status }: { roomId: string; maintenanceId: string; status: Maintenance['status'] }) => apiFetch(
      `/api/branches/${activeBranchId}/rooms/${targetRoomId}/maintenances/${maintenanceId}`, { method: 'PUT', body: { status } },
    ),
    onSuccess: async () => {
      setNotice('Đã cập nhật lịch bảo trì.');
      setErrorText('');
      await queryClient.invalidateQueries({ queryKey: ['room-maintenances', activeBranchId] });
      await queryClient.invalidateQueries({ queryKey: ['branch-rooms', activeBranchId] });
    },
    onError: (error) => { setNotice(''); setErrorText(error.message); },
  });

  function submitRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(''); setErrorText(''); createRoomMutation.mutate();
  }

  function submitMaintenance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(''); setErrorText(''); createMaintenanceMutation.mutate();
  }

  return (
    <>
      <header className="mb-5 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-muted"><Building2 size={15} strokeWidth={1.75} className="text-accent" /> Vận hành / Cơ sở vật chất</div>
          <h1 className="text-[22px] font-semibold tracking-tight">Chi nhánh &amp; Phòng học</h1>
          <p className="mt-1 text-sm text-muted">Quản lý cơ sở, sơ đồ phòng theo tầng và lịch bảo trì.</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-xs text-muted"><DoorOpen size={15} strokeWidth={1.75} /> Sức chứa là giới hạn vật lý</div>
      </header>

      {(notice || errorText) && <div role={errorText ? 'alert' : 'status'} className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${errorText ? 'border-danger/20 bg-danger-soft text-danger' : 'border-success/20 bg-success-soft text-success'}`}><span>{errorText || notice}</span><button type="button" onClick={() => { setNotice(''); setErrorText(''); }} aria-label="Đóng thông báo" className="font-medium">Đóng</button></div>}

      <section className="mb-4 rounded-lg border border-line bg-white p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Filter size={15} strokeWidth={1.75} className="text-muted" /> Bộ lọc chi nhánh và phòng</div>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1fr)_minmax(190px,1fr)_150px_160px_auto]">
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Chi nhánh
            <select aria-label="Chi nhánh" value={activeBranchId} onChange={(event) => { const next = new URLSearchParams(params); if (event.target.value) next.set('branchId', event.target.value); else next.delete('branchId'); next.delete('roomId'); setParams(next, { replace: true }); }} className="h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
              {branches.length === 0 && <option value="">Không có chi nhánh trong phạm vi</option>}
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Tìm chi nhánh
            <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} onBlur={() => setParam('q', searchDraft.trim())} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); setParam('q', searchDraft.trim()); } }} placeholder="Tên, mã hoặc địa chỉ" className="h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Tầng
            <select aria-label="Tầng" value={floorParam} onChange={(event) => setParam('floor', event.target.value)} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
              <option value="">Tất cả tầng</option>
              {floors.map((floor) => <option key={floor} value={String(floor)}>{floor < 0 ? `Tầng hầm ${Math.abs(floor)}` : `Tầng ${floor}`}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Trạng thái phòng
            <select aria-label="Trạng thái phòng" value={statusParam} onChange={(event) => setParam('status', event.target.value)} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
              <option value="">Tất cả trạng thái</option><option value="ACTIVE">Đang hoạt động</option><option value="MAINTENANCE">Bảo trì</option><option value="INACTIVE">Ngưng sử dụng</option>
            </select>
          </label>
          <button type="button" onClick={() => { setSearchDraft(''); setParams(new URLSearchParams(branchId ? { branchId } : {}), { replace: true }); }} className="self-end rounded-md border border-line px-3 py-2.5 text-sm text-muted hover:bg-slate-50">Xóa lọc</button>
        </div>
      </section>

      {branchesQuery.isLoading ? (
        <section className="overflow-hidden rounded-lg border border-line bg-white"><div className="border-b border-line px-4 py-3"><div className="h-4 w-40 animate-pulse rounded bg-slate-100" /></div><SkeletonRows /></section>
      ) : branchesQuery.isError ? (
        <section className="flex flex-col items-center rounded-lg border border-line bg-white px-4 py-12 text-center"><AlertTriangle size={24} strokeWidth={1.75} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được danh sách chi nhánh</p><p className="mt-1 text-xs text-muted">{branchesQuery.error.message}</p><button onClick={() => void branchesQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></section>
      ) : branches.length === 0 ? (
        <section className="flex flex-col items-center rounded-lg border border-line bg-white px-4 py-12 text-center"><Building2 size={25} strokeWidth={1.75} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Không có chi nhánh trong phạm vi</p><p className="mt-1 text-xs text-muted">Kiểm tra quyền hoặc bộ lọc tìm kiếm của bạn.</p></section>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
          <section className="overflow-hidden rounded-lg border border-line bg-white">
            <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div><h2 className="text-sm font-semibold">Sơ đồ phòng theo tầng</h2><p className="mt-0.5 text-xs text-muted">{roomsQuery.isLoading ? 'Đang tải…' : `${rooms.length} phòng · ${visibleRooms.length} đang hiển thị`}</p></div>
              <div className="flex gap-2"><button onClick={() => void roomsQuery.refetch()} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50"><RefreshCw size={14} strokeWidth={1.75} /> Làm mới</button><button onClick={() => setRoomFormOpen((open) => !open)} className="inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white hover:bg-blue-900"><CirclePlus size={14} strokeWidth={1.75} /> Thêm phòng</button></div>
            </div>
            {roomFormOpen && <form onSubmit={submitRoom} className="grid gap-3 border-b border-line bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-medium text-muted">Mã phòng<input required maxLength={20} value={roomForm.code} onChange={(event) => setRoomForm({ ...roomForm, code: event.target.value.toUpperCase() })} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand" placeholder="P09" /></label>
              <label className="text-xs font-medium text-muted">Tên phòng<input required maxLength={100} value={roomForm.name} onChange={(event) => setRoomForm({ ...roomForm, name: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand" placeholder="Phòng 09" /></label>
              <label className="text-xs font-medium text-muted">Tầng<input required type="number" min={-2} max={50} value={roomForm.floor} onChange={(event) => setRoomForm({ ...roomForm, floor: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand" /></label>
              <label className="text-xs font-medium text-muted">Sức chứa vật lý<input required type="number" min={1} max={200} value={roomForm.capacity} onChange={(event) => setRoomForm({ ...roomForm, capacity: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand" /></label>
              <label className="text-xs font-medium text-muted sm:col-span-2">Ghi chú<input maxLength={500} value={roomForm.note} onChange={(event) => setRoomForm({ ...roomForm, note: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand" placeholder="Thiết bị, cách bố trí…" /></label>
              <div className="flex items-end gap-2"><button disabled={createRoomMutation.isPending} className="inline-flex h-10 items-center gap-2 rounded-md bg-brand px-3.5 text-xs font-medium text-white disabled:opacity-60"><Check size={14} /> {createRoomMutation.isPending ? 'Đang lưu…' : 'Lưu phòng'}</button><button type="button" onClick={() => setRoomFormOpen(false)} className="h-10 rounded-md border border-line bg-white px-3.5 text-xs text-muted">Hủy</button></div>
            </form>}
            {roomsQuery.isLoading ? <SkeletonRows /> : roomsQuery.isError ? <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={24} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được danh sách phòng</p><p className="mt-1 text-xs text-muted">{roomsQuery.error.message}</p><button onClick={() => void roomsQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></div> : visibleRooms.length === 0 ? <div className="flex flex-col items-center px-4 py-12 text-center"><DoorOpen size={25} strokeWidth={1.75} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa có phòng phù hợp</p><p className="mt-1 text-xs text-muted">Thêm phòng hoặc thay đổi bộ lọc tầng/trạng thái.</p><button onClick={() => setRoomFormOpen(true)} className="mt-4 rounded-md border border-line px-3 py-2 text-xs font-medium text-brand">Thêm phòng học</button></div> : (
              <div className="divide-y divide-line">
                {visibleRooms.map((room) => {
                  const expanded = selectedRoom?.id === room.id;
                  return <article key={room.id} className="px-4 py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <button onClick={() => setParam('roomId', expanded ? '' : room.id)} className="flex min-w-0 items-start gap-3 text-left">
                        <span className="mt-0.5 rounded-md bg-slate-50 p-2 text-brand"><DoorOpen size={16} strokeWidth={1.75} /></span>
                        <span className="min-w-0"><span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">{room.name}<span className="font-mono text-[10px] font-medium text-muted">{room.code}</span><StatusPill status={room.status} /></span><span className="mt-1 block text-xs text-muted">{room.floor < 0 ? `Tầng hầm ${Math.abs(room.floor)}` : `Tầng ${room.floor}`} · Sức chứa vật lý <strong className="tabular-nums text-ink">{room.capacity}</strong> chỗ{room.note ? ` · ${room.note}` : ''}</span></span>
                      </button>
                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        <select aria-label={`Trạng thái ${room.name}`} value={room.status} disabled={updateRoomMutation.isPending} onChange={(event) => updateRoomMutation.mutate({ room, status: event.target.value as Room['status'] })} className="h-9 min-w-36 rounded-md border border-line bg-white px-2.5 text-xs text-ink outline-none focus:border-brand">
                          <option value="ACTIVE">Đang hoạt động</option><option value="MAINTENANCE">Bảo trì</option><option value="INACTIVE">Ngưng sử dụng</option>
                        </select>
                        <button onClick={() => { setMaintenanceRoomId(room.id); setParam('roomId', room.id); }} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-muted hover:bg-slate-50"><CalendarClock size={14} /> Lên lịch bảo trì</button>
                        <button aria-label={expanded ? 'Thu gọn lịch bảo trì' : 'Mở lịch bảo trì'} onClick={() => setParam('roomId', expanded ? '' : room.id)} className="rounded-md p-2 text-muted hover:bg-slate-50">{expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
                      </div>
                    </div>
                    {expanded && <div className="mt-4 border-t border-line pt-3">
                      <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-ink"><Wrench size={14} className="text-accent" /> Lịch bảo trì</div>
                      {maintenanceQuery.isLoading ? <div className="space-y-2 py-2"><div className="h-4 w-full animate-pulse rounded bg-slate-100" /><div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" /></div> : maintenanceQuery.isError ? <div className="rounded-md border border-danger/20 bg-danger-soft p-3 text-xs text-danger"><p>Không tải được lịch bảo trì: {maintenanceQuery.error.message}</p><button onClick={() => void maintenanceQuery.refetch()} className="mt-2 font-semibold underline">Thử lại</button></div> : maintenanceRows.length === 0 ? <p className="py-3 text-xs text-muted">Chưa có lịch bảo trì cho phòng này.</p> : <div className="space-y-2">{maintenanceRows.map((row) => <div key={row.id} className="flex flex-col gap-2 rounded-md border border-line bg-slate-50/70 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><MaintenancePill status={row.status} /><span className="text-xs font-medium text-ink">{formatDateTime(row.startsAt)} – {formatDateTime(row.endsAt)}</span></div><p className="mt-1 text-xs text-muted">{row.reason}</p></div><select aria-label={`Trạng thái lịch bảo trì ${row.reason}`} value={row.status} onChange={(event) => updateMaintenanceMutation.mutate({ roomId: room.id, maintenanceId: row.id, status: event.target.value as Maintenance['status'] })} className="h-9 rounded-md border border-line bg-white px-2.5 text-xs text-ink outline-none focus:border-brand"><option value="PLANNED">Đã lên lịch</option><option value="ONGOING">Đang thực hiện</option><option value="DONE">Hoàn tất</option><option value="CANCELLED">Đã hủy</option></select></div>)}</div>}
                    </div>}
                  </article>;
                })}
              </div>
            )}
          </section>

          <aside className="rounded-lg border border-line bg-white">
            <div className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Thông tin chi nhánh</h2><p className="mt-0.5 text-xs text-muted">Địa chỉ và liên hệ tại cơ sở đang chọn.</p></div>
            {branches.find((branch) => branch.id === activeBranchId) ? (() => {
              const branch = branches.find((row) => row.id === activeBranchId)!;
              return <div className="space-y-4 p-4"><div><p className="text-xs text-muted">Mã cơ sở</p><p className="mt-1 font-mono text-xs font-medium text-ink">{branch.code}</p></div><div><p className="text-xs text-muted">Tên chi nhánh</p><p className="mt-1 text-sm font-semibold text-ink">{branch.name}</p></div><div><p className="text-xs text-muted">Địa chỉ</p><p className="mt-1 text-sm leading-6 text-ink">{branch.address}</p></div><div className="grid grid-cols-2 gap-3 border-t border-line pt-3"><div><p className="text-xs text-muted">Điện thoại</p><p className="mt-1 text-sm tabular-nums text-ink">{branch.phone}</p></div><div><p className="text-xs text-muted">Số phòng</p><p className="mt-1 text-sm font-semibold tabular-nums text-ink">{branch.roomCount}</p></div></div><div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2"><span className="text-xs text-muted">Trạng thái</span><span className={`text-xs font-medium ${branch.isActive ? 'text-success' : 'text-danger'}`}>{branch.isActive ? 'Đang hoạt động' : 'Ngưng hoạt động'}</span></div><p className="border-t border-line pt-3 text-[11px] leading-5 text-muted">Sức chứa phòng phản ánh giới hạn vật lý. Kiểm tra sĩ số lớp so với sức chứa sẽ được triển khai ở lát 2.4.</p></div>;
            })() : <div className="p-4 text-sm text-muted">Chọn một chi nhánh để xem thông tin.</div>}
          </aside>
        </div>
      )}

      {maintenanceRoomId && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 px-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMaintenanceRoomId(''); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="maintenance-title" className="w-full max-w-lg rounded-lg border border-line bg-white p-5 shadow-md">
          <div className="mb-4 flex items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-xs font-medium text-accent"><Wrench size={15} /> Quản lý phòng học</div><h2 id="maintenance-title" className="mt-1 text-lg font-semibold">Lên lịch bảo trì</h2><p className="mt-1 text-xs text-muted">{selectedRoom?.name ?? 'Phòng học'} · không thể trùng lịch đang hoạt động khác.</p></div><button onClick={() => setMaintenanceRoomId('')} aria-label="Đóng hộp thoại" className="rounded-md px-2 py-1 text-muted hover:bg-slate-50">Đóng</button></div>
          <form onSubmit={submitMaintenance} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium text-muted">Bắt đầu<input required type="datetime-local" value={maintenanceForm.startsAt} onChange={(event) => setMaintenanceForm({ ...maintenanceForm, startsAt: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-xs text-ink outline-none focus:border-brand" /></label><label className="text-xs font-medium text-muted">Kết thúc<input required type="datetime-local" value={maintenanceForm.endsAt} onChange={(event) => setMaintenanceForm({ ...maintenanceForm, endsAt: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-xs text-ink outline-none focus:border-brand" /></label></div>
            <label className="block text-xs font-medium text-muted">Lý do bảo trì<textarea required minLength={3} maxLength={255} rows={3} value={maintenanceForm.reason} onChange={(event) => setMaintenanceForm({ ...maintenanceForm, reason: event.target.value })} className="mt-1.5 w-full resize-y rounded-md border border-line px-3 py-2 text-sm text-ink outline-none focus:border-brand" placeholder="Ví dụ: bảo trì máy chiếu và hệ thống âm thanh" /></label>
            <div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" onClick={() => setMaintenanceRoomId('')} className="rounded-md border border-line px-3 py-2 text-xs text-muted">Hủy</button><button disabled={createMaintenanceMutation.isPending} className="inline-flex items-center gap-2 rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-white disabled:opacity-60"><CalendarClock size={14} /> {createMaintenanceMutation.isPending ? 'Đang lưu…' : 'Lưu lịch bảo trì'}</button></div>
          </form>
        </section>
      </div>}
    </>
  );
}
