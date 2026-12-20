import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, BookOpen, Check, ChevronDown, ChevronUp, CirclePlus, Filter, GraduationCap, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

type Track = 'COMMUNICATION' | 'TOEIC' | 'IELTS' | 'KIDS' | 'BUSINESS';
type LessonPlan = { id: string; courseId: string; orderNo: number; title: string; objectives: string | null; content: string | null };
type Course = {
  id: string;
  code: string;
  name: string;
  track: Track;
  levelFrom: string;
  levelTo: string;
  totalSessions: number;
  durationMinutes: number;
  tuitionFee: string;
  minPassScore: string;
  minAttendance: string;
  description: string | null;
  isActive: boolean;
  lessonPlanCount: number;
  classCount: number;
  lessonPlans?: LessonPlan[];
};
type CourseResponse = { courses: Course[] };
type CourseDetailResponse = { course: Course };
type TrackOption = { value: Track; label: string };

const TRACKS: TrackOption[] = [
  { value: 'COMMUNICATION', label: 'Giao tiếp' },
  { value: 'TOEIC', label: 'TOEIC' },
  { value: 'IELTS', label: 'IELTS' },
  { value: 'KIDS', label: 'Thiếu nhi' },
  { value: 'BUSINESS', label: 'Tiếng Anh doanh nghiệp' },
];
const trackName = (track: Track) => TRACKS.find((item) => item.value === track)?.label ?? track;
const money = (value: string) => `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Number(value))}₫`;

function SkeletonRows() {
  return <div className="divide-y divide-line">{Array.from({ length: 5 }, (_, index) => <div key={index} className="grid grid-cols-[1.2fr_0.8fr_0.6fr_0.7fr] gap-3 px-4 py-4"><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 animate-pulse rounded bg-slate-100" /></div>)}</div>;
}

const emptyCourse = { code: '', name: '', track: 'COMMUNICATION' as Track, levelFrom: '', levelTo: '', totalSessions: '24', durationMinutes: '90', tuitionFee: '', minPassScore: '5', minAttendance: '80', description: '' };
const emptyPlan = { title: '', objectives: '', content: '' };

export default function CoursesPage() {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const q = params.get('q') ?? '';
  const track = params.get('track') ?? '';
  const status = params.get('status') ?? '';
  const selectedId = params.get('courseId') ?? '';
  const [searchDraft, setSearchDraft] = useState(q);
  const [message, setMessage] = useState('');
  const [errorText, setErrorText] = useState('');
  const [courseFormOpen, setCourseFormOpen] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [courseForm, setCourseForm] = useState(emptyCourse);
  const [planForm, setPlanForm] = useState(emptyPlan);
  const [planEditId, setPlanEditId] = useState('');

  useEffect(() => { document.title = 'Khóa học & Đề cương | Meridian'; }, []);
  useEffect(() => setSearchDraft(q), [q]);

  const queryString = useMemo(() => {
    const search = new URLSearchParams();
    if (q) search.set('q', q);
    if (track) search.set('track', track);
    if (status) search.set('status', status);
    return search.toString();
  }, [q, track, status]);
  const coursesQuery = useQuery({
    queryKey: ['courses', queryString],
    queryFn: () => apiFetch<CourseResponse>(`/api/courses${queryString ? `?${queryString}` : ''}`),
  });
  const courses = coursesQuery.data?.data.courses ?? [];
  const detailQuery = useQuery({
    queryKey: ['course-detail', selectedId],
    queryFn: () => apiFetch<CourseDetailResponse>(`/api/courses/${selectedId}`),
    enabled: Boolean(selectedId),
  });
  const selectedCourse = detailQuery.data?.data.course ?? courses.find((course) => course.id === selectedId) ?? null;
  const lessonPlans = selectedCourse?.lessonPlans ?? [];

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }

  function beginCreate() {
    setEditingId('');
    setCourseForm(emptyCourse);
    setCourseFormOpen(true);
    setErrorText(''); setMessage('');
  }

  function beginEdit(course: Course) {
    setEditingId(course.id);
    setCourseForm({
      code: course.code, name: course.name, track: course.track, levelFrom: course.levelFrom, levelTo: course.levelTo,
      totalSessions: String(course.totalSessions), durationMinutes: String(course.durationMinutes), tuitionFee: course.tuitionFee,
      minPassScore: course.minPassScore, minAttendance: course.minAttendance, description: course.description ?? '',
    });
    setCourseFormOpen(true);
    setErrorText(''); setMessage('');
  }

  const saveCourseMutation = useMutation({
    mutationFn: () => {
      const body = {
        name: courseForm.name, track: courseForm.track, levelFrom: courseForm.levelFrom, levelTo: courseForm.levelTo,
        totalSessions: Number(courseForm.totalSessions), durationMinutes: Number(courseForm.durationMinutes), tuitionFee: Number(courseForm.tuitionFee),
        minPassScore: Number(courseForm.minPassScore), minAttendance: Number(courseForm.minAttendance), description: courseForm.description || null,
      };
      return editingId
        ? apiFetch<{ course: Course }>(`/api/courses/${editingId}`, { method: 'PUT', body })
        : apiFetch<{ course: Course }>('/api/courses', { method: 'POST', body: { code: courseForm.code, ...body } });
    },
    onSuccess: async (response) => {
      setMessage(editingId ? 'Đã cập nhật khóa học.' : 'Đã tạo khóa học.'); setErrorText(''); setCourseFormOpen(false);
      await client.invalidateQueries({ queryKey: ['courses'] });
      if (response.data.course?.id) setParam('courseId', response.data.course.id);
      await client.invalidateQueries({ queryKey: ['course-detail'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (course: Course) => apiFetch<{ course: Course }>(`/api/courses/${course.id}`, { method: 'PUT', body: { isActive: !course.isActive } }),
    onSuccess: async (_response, course) => {
      setMessage(course.isActive ? 'Đã tắt kích hoạt khóa học.' : 'Đã kích hoạt khóa học.'); setErrorText('');
      await client.invalidateQueries({ queryKey: ['courses'] });
      await client.invalidateQueries({ queryKey: ['course-detail'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const deleteCourseMutation = useMutation({
    mutationFn: (course: Course) => apiFetch(`/api/courses/${course.id}`, { method: 'DELETE' }),
    onSuccess: async (_response, course) => {
      setMessage(`Đã xóa khóa học ${course.code}.`); setErrorText('');
      if (selectedId === course.id) setParam('courseId', '');
      await client.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const createPlanMutation = useMutation({
    mutationFn: () => apiFetch<{ lessonPlan: LessonPlan }>(`/api/courses/${selectedId}/lesson-plans`, { method: 'POST', body: planForm }),
    onSuccess: async () => {
      setMessage('Đã thêm buổi học vào đề cương.'); setErrorText(''); setPlanForm(emptyPlan);
      await client.invalidateQueries({ queryKey: ['course-detail', selectedId] });
      await client.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const updatePlanMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: typeof emptyPlan }) => apiFetch<{ lessonPlan: LessonPlan }>(`/api/courses/${selectedId}/lesson-plans/${id}`, { method: 'PUT', body }),
    onSuccess: async () => {
      setMessage('Đã cập nhật nội dung buổi học.'); setErrorText(''); setPlanEditId('');
      await client.invalidateQueries({ queryKey: ['course-detail', selectedId] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const deletePlanMutation = useMutation({
    mutationFn: (planId: string) => apiFetch(`/api/courses/${selectedId}/lesson-plans/${planId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setMessage('Đã xóa buổi và cập nhật lại thứ tự đề cương.'); setErrorText('');
      await client.invalidateQueries({ queryKey: ['course-detail', selectedId] });
      await client.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  const reorderMutation = useMutation({
    mutationFn: (orderedIds: string[]) => apiFetch<{ course: Course }>(`/api/courses/${selectedId}/lesson-plans/reorder`, { method: 'PUT', body: { orderedIds } }),
    onSuccess: async () => {
      setMessage('Đã sắp xếp lại đề cương.'); setErrorText('');
      await client.invalidateQueries({ queryKey: ['course-detail', selectedId] });
    },
    onError: (error) => { setMessage(''); setErrorText(error.message); },
  });

  function submitCourse(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setMessage(''); setErrorText(''); saveCourseMutation.mutate(); }
  function submitPlan(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setMessage(''); setErrorText(''); createPlanMutation.mutate(); }

  function movePlan(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= lessonPlans.length || reorderMutation.isPending) return;
    const ids = lessonPlans.map((plan) => plan.id);
    [ids[index], ids[targetIndex]] = [ids[targetIndex], ids[index]];
    reorderMutation.mutate(ids);
  }

  return <>
    <header className="mb-5 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div><div className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-muted"><GraduationCap size={15} strokeWidth={1.75} className="text-accent" /> Học vụ / Chương trình đào tạo</div><h1 className="text-[22px] font-semibold tracking-tight">Khóa học &amp; Đề cương</h1><p className="mt-1 text-sm text-muted">Quản lý chương trình dùng chung toàn chuỗi và nội dung từng buổi học.</p></div>
      <button onClick={beginCreate} className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-3.5 py-2.5 text-xs font-medium text-white hover:bg-blue-900"><CirclePlus size={15} /> Tạo khóa học</button>
    </header>

    {(message || errorText) && <div role={errorText ? 'alert' : 'status'} className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${errorText ? 'border-danger/20 bg-danger-soft text-danger' : 'border-success/20 bg-success-soft text-success'}`}><span>{errorText || message}</span><button onClick={() => { setMessage(''); setErrorText(''); }} aria-label="Đóng thông báo"><X size={15} /></button></div>}

    <section className="mb-4 rounded-lg border border-line bg-white p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Filter size={15} className="text-muted" /> Bộ lọc khóa học</div>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.2fr)_minmax(180px,0.9fr)_minmax(160px,0.8fr)_auto]">
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Tìm khóa học<div className="relative"><Search size={14} className="absolute left-3 top-3 text-slate-400" /><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} onBlur={() => setParam('q', searchDraft.trim())} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); setParam('q', searchDraft.trim()); } }} placeholder="Tên, mã hoặc trình độ" className="h-10 w-full rounded-md border border-line pl-9 pr-3 text-sm text-ink outline-none focus:border-brand" /></div></label>
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Dòng khóa<select aria-label="Dòng khóa" value={track} onChange={(event) => setParam('track', event.target.value)} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"><option value="">Tất cả dòng</option>{TRACKS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Trạng thái<select aria-label="Trạng thái khóa" value={status} onChange={(event) => setParam('status', event.target.value)} className="h-10 rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"><option value="">Tất cả trạng thái</option><option value="active">Đang kích hoạt</option><option value="inactive">Đã tắt</option></select></label>
        <button onClick={() => { setSearchDraft(''); setParams(new URLSearchParams(), { replace: true }); }} className="self-end rounded-md border border-line px-3 py-2.5 text-sm text-muted hover:bg-slate-50">Xóa lọc</button>
      </div>
    </section>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
      <section className="overflow-hidden rounded-lg border border-line bg-white">
        <div className="flex items-center justify-between border-b border-line px-4 py-3"><div><h2 className="text-sm font-semibold">Danh mục khóa học</h2><p className="mt-0.5 text-xs text-muted">{coursesQuery.isLoading ? 'Đang tải…' : `${courses.length} khóa học`}</p></div><button onClick={() => void coursesQuery.refetch()} className="rounded-md border border-line p-2 text-muted hover:bg-slate-50" aria-label="Làm mới danh sách"><RefreshCw size={14} /></button></div>
        {coursesQuery.isLoading ? <SkeletonRows /> : coursesQuery.isError ? <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={24} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được danh sách khóa học</p><p className="mt-1 text-xs text-muted">{coursesQuery.error.message}</p><button onClick={() => void coursesQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></div> : courses.length === 0 ? <div className="flex flex-col items-center px-4 py-12 text-center"><BookOpen size={25} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa có khóa học phù hợp</p><p className="mt-1 text-xs text-muted">Thử đổi bộ lọc hoặc tạo khóa học đầu tiên.</p><button onClick={beginCreate} className="mt-4 inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-medium text-brand"><CirclePlus size={14} /> Tạo khóa học</button></div> : <div className="divide-y divide-line">{courses.map((course) => <article key={course.id} className={`p-4 ${selectedId === course.id ? 'bg-slate-50/70' : ''}`}>
          <button onClick={() => setParam('courseId', selectedId === course.id ? '' : course.id)} className="flex w-full items-start justify-between gap-3 text-left"><span className="min-w-0"><span className="flex flex-wrap items-center gap-2"><span className="font-mono text-[11px] font-semibold text-brand">{course.code}</span><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">{trackName(course.track)}</span><span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${course.isActive ? 'bg-success-soft text-success' : 'bg-slate-100 text-slate-600'}`}>{course.isActive ? 'Đang kích hoạt' : 'Đã tắt'}</span></span><span className="mt-1.5 block text-sm font-semibold text-ink">{course.name}</span><span className="mt-1 block text-xs text-muted">{course.levelFrom} → {course.levelTo} · {course.totalSessions} buổi · {course.durationMinutes} phút/buổi</span><span className="mt-1.5 block text-xs font-medium tabular-nums text-ink">{money(course.tuitionFee)} <span className="font-normal text-muted">· {course.lessonPlanCount}/{course.totalSessions} buổi đề cương · {course.classCount} lớp</span></span></span><span className="mt-1 text-muted">{selectedId === course.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span></button>
          <div className="mt-3 flex flex-wrap items-center gap-2"><button onClick={() => beginEdit(course)} className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-muted hover:bg-white">Chỉnh sửa</button><button onClick={() => toggleActiveMutation.mutate(course)} className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-muted hover:bg-white">{course.isActive ? 'Tắt kích hoạt' : 'Kích hoạt lại'}</button>{course.classCount === 0 && <button onClick={() => { if (window.confirm(`Xóa khóa học ${course.code}?`)) deleteCourseMutation.mutate(course); }} className="inline-flex items-center gap-1 rounded-md border border-danger/20 px-2.5 py-1.5 text-[11px] font-medium text-danger hover:bg-danger-soft"><Trash2 size={12} /> Xóa</button>}</div>
        </article>)}</div>}
      </section>

      <section className="overflow-hidden rounded-lg border border-line bg-white">
        <div className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Đề cương buổi học</h2><p className="mt-0.5 text-xs text-muted">{selectedCourse ? `${selectedCourse.code} · ${selectedCourse.name}` : 'Chọn khóa học để xem đề cương'}</p></div>
        {!selectedId ? <div className="flex flex-col items-center px-4 py-12 text-center"><BookOpen size={24} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa chọn khóa học</p><p className="mt-1 text-xs text-muted">Đề cương và mục tiêu từng buổi sẽ hiển thị tại đây.</p></div> : detailQuery.isLoading ? <div className="space-y-3 p-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-md bg-slate-100" />)}</div> : detailQuery.isError ? <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={23} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được đề cương</p><p className="mt-1 text-xs text-muted">{detailQuery.error.message}</p><button onClick={() => void detailQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs text-white">Thử lại</button></div> : <>
          <div className="flex items-center justify-between border-b border-line bg-slate-50/70 px-4 py-2.5"><p className="text-xs text-muted"><strong className="tabular-nums text-ink">{lessonPlans.length}</strong> / {selectedCourse?.totalSessions} buổi</p><span className="text-[11px] text-muted">Kéo thứ tự bằng nút lên/xuống</span></div>
          {lessonPlans.length === 0 ? <div className="px-4 py-8 text-center"><p className="text-sm font-medium">Chưa có đề cương</p><p className="mt-1 text-xs text-muted">Thêm buổi học đầu tiên cho khóa này.</p></div> : <div className="divide-y divide-line">{lessonPlans.map((plan, index) => <article key={plan.id} className="px-4 py-3.5"><div className="flex items-start gap-2"><div className="flex flex-col"><button disabled={index === 0 || reorderMutation.isPending} onClick={() => movePlan(index, -1)} aria-label={`Chuyển buổi ${plan.orderNo} lên`} className="rounded p-1 text-muted hover:bg-slate-100 disabled:opacity-30"><ChevronUp size={14} /></button><button disabled={index === lessonPlans.length - 1 || reorderMutation.isPending} onClick={() => movePlan(index, 1)} aria-label={`Chuyển buổi ${plan.orderNo} xuống`} className="rounded p-1 text-muted hover:bg-slate-100 disabled:opacity-30"><ChevronDown size={14} /></button></div><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-wide text-accent">Buổi {plan.orderNo}</p>{planEditId === plan.id ? <PlanInlineForm plan={plan} busy={updatePlanMutation.isPending} onCancel={() => setPlanEditId('')} onSave={(body) => updatePlanMutation.mutate({ id: plan.id, body })} /> : <><h3 className="mt-1 text-sm font-semibold text-ink">{plan.title}</h3>{plan.objectives && <p className="mt-1 text-xs leading-5 text-muted"><span className="font-medium text-slate-600">Mục tiêu:</span> {plan.objectives}</p>}{plan.content && <p className="mt-1 line-clamp-3 text-xs leading-5 text-muted">{plan.content}</p>}<div className="mt-2 flex gap-2"><button onClick={() => setPlanEditId(plan.id)} className="rounded-md border border-line px-2 py-1 text-[10px] font-medium text-muted">Sửa</button><button onClick={() => { if (window.confirm(`Xóa buổi ${plan.orderNo}: ${plan.title}?`)) deletePlanMutation.mutate(plan.id); }} className="rounded-md border border-danger/20 px-2 py-1 text-[10px] font-medium text-danger">Xóa</button></div></>}</div></div></article>)}</div>}
          <form onSubmit={submitPlan} className="border-t border-line bg-slate-50/50 p-4"><h3 className="mb-3 text-xs font-semibold text-ink">Thêm buổi học</h3><div className="space-y-2"><input required minLength={2} maxLength={200} value={planForm.title} onChange={(event) => setPlanForm({ ...planForm, title: event.target.value })} placeholder="Tiêu đề buổi học" className="h-10 w-full rounded-md border border-line bg-white px-3 text-sm outline-none focus:border-brand" /><textarea rows={2} maxLength={1000} value={planForm.objectives} onChange={(event) => setPlanForm({ ...planForm, objectives: event.target.value })} placeholder="Mục tiêu buổi học (không bắt buộc)" className="w-full rounded-md border border-line bg-white px-3 py-2 text-xs outline-none focus:border-brand" /><textarea rows={3} maxLength={3000} value={planForm.content} onChange={(event) => setPlanForm({ ...planForm, content: event.target.value })} placeholder="Nội dung chi tiết (không bắt buộc)" className="w-full rounded-md border border-line bg-white px-3 py-2 text-xs outline-none focus:border-brand" /><button disabled={createPlanMutation.isPending || (selectedCourse?.lessonPlanCount ?? 0) >= (selectedCourse?.totalSessions ?? 0)} className="inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-50"><CirclePlus size={13} /> {createPlanMutation.isPending ? 'Đang lưu…' : 'Thêm vào đề cương'}</button></div></form>
        </>}
      </section>
    </div>

    {courseFormOpen && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/30 px-4 py-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCourseFormOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="course-form-title" className="my-auto w-full max-w-3xl rounded-lg border border-line bg-white p-5 shadow-md"><div className="mb-4 flex items-start justify-between"><div><div className="flex items-center gap-2 text-xs font-medium text-accent"><GraduationCap size={14} /> Danh mục đào tạo</div><h2 id="course-form-title" className="mt-1 text-lg font-semibold">{editingId ? 'Cập nhật khóa học' : 'Tạo khóa học'}</h2><p className="mt-1 text-xs text-muted">Khóa học dùng chung toàn chuỗi. Cấu trúc không thể đổi khi đang có lớp mở.</p></div><button onClick={() => setCourseFormOpen(false)} aria-label="Đóng biểu mẫu" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={15} /></button></div><form onSubmit={submitCourse} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {!editingId && <label className="text-xs font-medium text-muted">Mã khóa học<input required pattern="[A-Za-z0-9-]{2,20}" maxLength={20} value={courseForm.code} onChange={(event) => setCourseForm({ ...courseForm, code: event.target.value.toUpperCase() })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand" placeholder="COM-B1" /></label>}
      <label className={`text-xs font-medium text-muted ${editingId ? 'sm:col-span-2 lg:col-span-2' : ''}`}>Tên khóa học<input required minLength={2} maxLength={120} value={courseForm.name} onChange={(event) => setCourseForm({ ...courseForm, name: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Dòng khóa<select value={courseForm.track} onChange={(event) => setCourseForm({ ...courseForm, track: event.target.value as Track })} className="mt-1.5 h-10 w-full rounded-md border border-line bg-white px-3 text-sm outline-none focus:border-brand">{TRACKS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      <label className="text-xs font-medium text-muted">Trình độ đầu vào<input required maxLength={20} value={courseForm.levelFrom} onChange={(event) => setCourseForm({ ...courseForm, levelFrom: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand" placeholder="A2" /></label>
      <label className="text-xs font-medium text-muted">Trình độ đầu ra<input required maxLength={20} value={courseForm.levelTo} onChange={(event) => setCourseForm({ ...courseForm, levelTo: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand" placeholder="B1" /></label>
      <label className="text-xs font-medium text-muted">Tổng số buổi<input required type="number" min={1} max={200} value={courseForm.totalSessions} onChange={(event) => setCourseForm({ ...courseForm, totalSessions: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Phút mỗi buổi<input required type="number" min={30} max={240} value={courseForm.durationMinutes} onChange={(event) => setCourseForm({ ...courseForm, durationMinutes: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Học phí niêm yết (₫)<input required type="number" min={0} max={1000000000} step={1000} value={courseForm.tuitionFee} onChange={(event) => setCourseForm({ ...courseForm, tuitionFee: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Điểm đạt tối thiểu<input required type="number" min={0} max={10} step={0.1} value={courseForm.minPassScore} onChange={(event) => setCourseForm({ ...courseForm, minPassScore: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted">Chuyên cần tối thiểu (%)<input required type="number" min={0} max={100} step={1} value={courseForm.minAttendance} onChange={(event) => setCourseForm({ ...courseForm, minAttendance: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-line px-3 text-sm tabular-nums outline-none focus:border-brand" /></label>
      <label className="text-xs font-medium text-muted sm:col-span-2 lg:col-span-3">Mô tả<textarea rows={3} maxLength={1000} value={courseForm.description} onChange={(event) => setCourseForm({ ...courseForm, description: event.target.value })} className="mt-1.5 w-full rounded-md border border-line px-3 py-2 text-sm outline-none focus:border-brand" /></label>
      <div className="flex justify-end gap-2 border-t border-line pt-3 sm:col-span-2 lg:col-span-3"><button type="button" onClick={() => setCourseFormOpen(false)} className="rounded-md border border-line px-3 py-2 text-xs text-muted">Hủy</button><button disabled={saveCourseMutation.isPending} className="inline-flex items-center gap-2 rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-white disabled:opacity-60"><Check size={14} /> {saveCourseMutation.isPending ? 'Đang lưu…' : 'Lưu khóa học'}</button></div>
    </form></section></div>}
  </>;
}

function PlanInlineForm({ plan, busy, onCancel, onSave }: { plan: LessonPlan; busy: boolean; onCancel: () => void; onSave: (body: typeof emptyPlan) => void }) {
  const [form, setForm] = useState({ title: plan.title, objectives: plan.objectives ?? '', content: plan.content ?? '' });
  return <form onSubmit={(event) => { event.preventDefault(); onSave(form); }} className="mt-2 space-y-2"><input required minLength={2} maxLength={200} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="h-9 w-full rounded-md border border-line px-2.5 text-xs outline-none focus:border-brand" /><textarea rows={2} maxLength={1000} value={form.objectives} onChange={(event) => setForm({ ...form, objectives: event.target.value })} className="w-full rounded-md border border-line px-2.5 py-2 text-xs outline-none focus:border-brand" placeholder="Mục tiêu" /><textarea rows={3} maxLength={3000} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} className="w-full rounded-md border border-line px-2.5 py-2 text-xs outline-none focus:border-brand" placeholder="Nội dung" /><div className="flex gap-2"><button disabled={busy} className="rounded-md bg-brand px-2.5 py-1.5 text-[10px] font-medium text-white">{busy ? 'Đang lưu…' : 'Lưu'}</button><button type="button" onClick={onCancel} className="rounded-md border border-line px-2.5 py-1.5 text-[10px] text-muted">Hủy</button></div></form>;
}
