import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  RefreshCw,
  Search,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { flexRender, getCoreRowModel, useReactTable, type Column, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { useAuth } from '../../app/AuthProvider';
import { ApiError, apiFetch } from '../../lib/api';

type StudentStatus = 'ACTIVE' | 'RESERVED' | 'GRADUATED' | 'DROPPED';
type EnrollmentStatus = 'ACTIVE' | 'RESERVED' | 'TRANSFERRED' | 'COMPLETED' | 'DROPPED';
type RequestType = 'RESERVE' | 'TRANSFER' | 'MAKEUP' | 'DROP';
type RequestStatus = 'SUBMITTED' | 'MANAGER_REVIEWED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

type Branch = { id: string; code: string; name: string };
type StudentUser = { id: string; fullName: string; email: string; phone: string | null; branchId: string | null; status: string; branch: Branch | null };
type Student = {
  id: string; studentCode: string; dateOfBirth: string | null; gender: string | null; address: string | null;
  currentLevel: string | null; parentName: string | null; parentPhone: string | null; parentEmail: string | null;
  emergencyContact: string | null; status: StudentStatus; joinedAt: string; user: StudentUser; enrollmentCount: number;
};
type Invoice = { id: string; invoiceNumber: string; voucherId: string | null; subtotal: string; discountAmount: string; totalAmount: string; paidAmount: string; outstanding: string; dueDate: string; status: string; note: string | null; createdAt: string };
type EnrollmentRequest = {
  id: string; enrollmentId: string; type: RequestType; status: RequestStatus; fromClassId: string | null; toClassId: string | null;
  reason: string; remainingSessions: number; feeAdjustment: string; effectiveDate: string | null;
  createdById: string; reviewedById: string | null; reviewedAt: string | null; approvedById: string | null; approvedAt: string | null;
  decisionNote: string | null; createdAt: string; updatedAt: string;
  fromClass: { id: string; code: string; name: string } | null;
  toClass: { id: string; code: string; name: string; status: string; branchId: string; courseId: string; maxStudents: number; startDate: string; endDate: string; branch: Branch; course: { id: string; code: string; name: string; totalSessions: number; tuitionFee: string } } | null;
  createdBy: { id: string; fullName: string; email: string };
  reviewedBy: { id: string; fullName: string; email: string } | null;
  approvedBy: { id: string; fullName: string; email: string } | null;
};
type Enrollment = {
  id: string; studentId: string; classId: string; enrolledAt: string; tuitionBase: string; discountAmount: string;
  finalTuition: string; sessionsBought: number; sessionsUsed: number; status: EnrollmentStatus; note: string | null; updatedAt: string;
  student: { id: string; studentCode: string; status: StudentStatus; parentName: string | null; parentPhone: string | null; parentEmail: string | null; user: { id: string; fullName: string; email: string; phone: string | null; branchId: string | null } };
  class: { id: string; code: string; name: string; branchId: string; courseId: string; maxStudents: number; minStudents: number; startDate: string; endDate: string; status: string; branch: Branch; course: { id: string; code: string; name: string; track: string; levelFrom: string; levelTo: string; totalSessions: number; tuitionFee: string } };
  invoices: Invoice[]; requests: EnrollmentRequest[];
};
type DetailEnrollment = Omit<Enrollment, 'student' | 'invoices' | 'requests'> & { invoices: Array<Omit<Invoice, 'outstanding'>>; requests: EnrollmentRequest[] };
type StudentDetailResponse = { student: Student & { debt: string; enrollments: DetailEnrollment[] } };
type RequestListRow = Omit<EnrollmentRequest, 'fromClass' | 'toClass'> & { fromClass: { id: string; code: string; name: string } | null; toClass: { id: string; code: string; name: string; status: string; branchId: string; courseId: string; maxStudents: number; startDate: string; endDate: string; branch: Branch; course: { id: string; code: string; name: string; totalSessions: number; tuitionFee: string } } | null; enrollment: { id: string; status: EnrollmentStatus; sessionsBought: number; sessionsUsed: number; finalTuition: string; enrolledAt: string; student: { id: string; studentCode: string; user: { id: string; fullName: string; email: string; phone: string | null; branchId: string | null } }; class: { id: string; code: string; name: string; branchId: string; courseId: string; maxStudents: number; minStudents: number; startDate: string; endDate: string; status: string; branch: Branch; course: { id: string; code: string; name: string; track: string; levelFrom: string; levelTo: string; totalSessions: number; tuitionFee: string } } } };
type ClassOption = { id: string; code: string; name: string; branchId: string; maxStudents: number; status: string; startDate: string; endDate: string; branch: Branch; course: { id: string; code: string; name: string; totalSessions: number; tuitionFee: string }; enrolledCount: number; remainingSeats: number };

const STATUS_LABEL: Record<StudentStatus, string> = { ACTIVE: 'Đang học', RESERVED: 'Bảo lưu', GRADUATED: 'Tốt nghiệp', DROPPED: 'Đã nghỉ' };
const STATUS_STYLE: Record<StudentStatus, string> = { ACTIVE: 'bg-success-soft text-success', RESERVED: 'bg-warning-soft text-warning', GRADUATED: 'bg-emerald-50 text-emerald-700', DROPPED: 'bg-slate-100 text-slate-600' };
const ENROLL_STATUS_LABEL: Record<EnrollmentStatus, string> = { ACTIVE: 'Đang học', RESERVED: 'Bảo lưu', TRANSFERRED: 'Đã chuyển lớp', COMPLETED: 'Hoàn thành', DROPPED: 'Đã nghỉ' };
const ENROLL_STATUS_STYLE: Record<EnrollmentStatus, string> = { ACTIVE: 'bg-success-soft text-success', RESERVED: 'bg-warning-soft text-warning', TRANSFERRED: 'bg-slate-100 text-slate-600', COMPLETED: 'bg-emerald-50 text-emerald-700', DROPPED: 'bg-danger-soft text-danger' };
const REQUEST_TYPE_LABEL: Record<RequestType, string> = { RESERVE: 'Bảo lưu', TRANSFER: 'Chuyển lớp', MAKEUP: 'Học bù', DROP: 'Nghỉ học' };
const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { SUBMITTED: 'Chờ giáo vụ tiếp nhận', MANAGER_REVIEWED: 'Chờ quyết định cuối', APPROVED: 'Đã duyệt', REJECTED: 'Bị từ chối', CANCELLED: 'Đã hủy' };
const REQUEST_STATUS_STYLE: Record<RequestStatus, string> = { SUBMITTED: 'bg-warning-soft text-warning', MANAGER_REVIEWED: 'bg-sky-50 text-sky-700', APPROVED: 'bg-success-soft text-success', REJECTED: 'bg-danger-soft text-danger', CANCELLED: 'bg-slate-100 text-slate-600' };
const INVOICE_STATUS_LABEL: Record<string, string> = { UNPAID: 'Chưa thanh toán', PARTIAL: 'Trả một phần', PAID: 'Đã thanh toán', OVERDUE: 'Quá hạn', CANCELLED: 'Đã hủy', REFUNDED: 'Đã hoàn' };

function money(value: string | number): string {
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Number(value))}₫`;
}
function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
}
function formatDateTime(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
}
function SortableHeader<T>({ label, column }: { label: string; column: Column<T, unknown> }) {
  const sorted = column.getIsSorted();
  return (
    <button type="button" onClick={column.getToggleSortingHandler()} className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted hover:text-ink">
      {label}
      {sorted === 'asc' ? <ArrowUp size={12} strokeWidth={1.75} /> : sorted === 'desc' ? <ArrowDown size={12} strokeWidth={1.75} /> : <ArrowUpDown size={12} strokeWidth={1.75} className="text-slate-400" />}
    </button>
  );
}
function TableSkeleton() {
  return (
    <div className="divide-y divide-line" aria-label="Đang tải dữ liệu">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="grid grid-cols-4 gap-4 px-4 py-4">
          {Array.from({ length: 4 }, (_, cell) => <div key={cell} className="h-4 animate-pulse rounded bg-slate-100" />)}
        </div>
      ))}
    </div>
  );
}
function Badge({ label, style }: { label: string; style: string }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${style}`}>{label}</span>;
}

function StudentFormModal({ open, onClose, onSaved, branches, isChainWide, defaultBranchId }: {
  open: boolean; onClose: () => void; onSaved: () => void; branches: Branch[]; isChainWide: boolean; defaultBranchId: string;
}) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [branchId, setBranchId] = useState(defaultBranchId);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [address, setAddress] = useState('');
  const [currentLevel, setCurrentLevel] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiFetch<{ student: Student }>('/api/students', { method: 'POST', body }),
    onSuccess: () => { setError(''); reset(); onSaved(); onClose(); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Không tạo được hồ sơ học viên'),
  });
  function reset() {
    setFullName(''); setPhone(''); setEmail(''); setBranchId(defaultBranchId); setDateOfBirth(''); setGender('');
    setAddress(''); setCurrentLevel(''); setParentName(''); setParentPhone(''); setParentEmail(''); setEmergencyContact('');
  }
  useEffect(() => { if (!open) { setError(''); } }, [open]);
  if (!open) return null;
  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const body: Record<string, unknown> = {
      fullName: fullName.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(branchId ? { branchId } : {}),
      ...(dateOfBirth ? { dateOfBirth } : {}),
      ...(gender.trim() ? { gender: gender.trim() } : {}),
      ...(address.trim() ? { address: address.trim() } : {}),
      ...(currentLevel.trim() ? { currentLevel: currentLevel.trim() } : {}),
      ...(parentName.trim() ? { parentName: parentName.trim() } : {}),
      ...(parentPhone.trim() ? { parentPhone: parentPhone.trim() } : {}),
      ...(parentEmail.trim() ? { parentEmail: parentEmail.trim() } : {}),
      ...(emergencyContact.trim() ? { emergencyContact: emergencyContact.trim() } : {}),
    };
    mutation.mutate(body);
  }
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 px-4 py-8" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={submit} className="w-full max-w-2xl rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] shadow-md">
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-accent">Hồ sơ học viên</p>
            <h2 className="mt-1 text-lg font-semibold">Thêm học viên mới</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng biểu mẫu" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={16} strokeWidth={1.75} /></button>
        </header>
        <div className="space-y-4 p-5">
          {error && <p role="alert" className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-muted">Họ tên học viên *<input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" placeholder="Nguyễn Minh Anh" /></label>
            <label className="text-xs font-medium text-muted">Số điện thoại<input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" placeholder="0901234567" /></label>
            <label className="text-xs font-medium text-muted">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" placeholder="hocvien@meridian.edu.vn" /></label>
            <label className="text-xs font-medium text-muted">Chi nhánh
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} disabled={!isChainWide} className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink disabled:bg-slate-50">
                {isChainWide && <option value="">Chọn chi nhánh</option>}
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-muted">Ngày sinh<input type="date" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
            <label className="text-xs font-medium text-muted">Giới tính<input value={gender} onChange={(e) => setGender(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" placeholder="Nam / Nữ" /></label>
            <label className="text-xs font-medium text-muted">Trình độ hiện tại<input value={currentLevel} onChange={(e) => setCurrentLevel(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" placeholder="A1, B1, IELTS 5.0..." /></label>
            <label className="text-xs font-medium text-muted">Liên hệ khẩn cấp<input value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
          </div>
          <label className="block text-xs font-medium text-muted">Địa chỉ<input value={address} onChange={(e) => setAddress(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
          <fieldset className="rounded-lg border border-line p-3">
            <legend className="px-1 text-xs font-semibold text-muted">Phụ huynh / người giám hộ</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-muted">Họ tên<input value={parentName} onChange={(e) => setParentName(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
              <label className="text-xs font-medium text-muted">Số điện thoại<input value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
              <label className="text-xs font-medium text-muted">Email<input type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" /></label>
            </div>
          </fieldset>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50">Hủy</button>
          <button type="submit" disabled={mutation.isPending} className="rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-60">{mutation.isPending ? 'Đang lưu…' : 'Tạo hồ sơ'}</button>
        </footer>
      </form>
    </div>
  );
}

function EnrollModal({ open, onClose, onSaved, classes, students, defaultLeadId }: {
  open: boolean; onClose: () => void; onSaved: () => void; classes: ClassOption[]; students: Array<{ id: string; studentCode: string; name: string }>; defaultLeadId?: string;
}) {
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [leadId, setLeadId] = useState(defaultLeadId ?? '');
  const [voucherCode, setVoucherCode] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiFetch<{ enrollment: Enrollment }>('/api/enrollments', { method: 'POST', body }),
    onSuccess: () => { reset(); onSaved(); onClose(); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Không ghi danh được'),
  });
  function reset() { setClassId(''); setStudentId(''); setLeadId(defaultLeadId ?? ''); setVoucherCode(''); setNote(''); setError(''); }
  useEffect(() => { if (open) setLeadId(defaultLeadId ?? ''); }, [open, defaultLeadId]);
  if (!open) return null;
  const selectedClass = classes.find((item) => item.id === classId);
  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!classId) { setError('Vui lòng chọn lớp học.'); return; }
    if (Boolean(studentId) === Boolean(leadId)) { setError('Chọn một học viên có sẵn hoặc một Lead để chuyển ghi danh, không chọn cả hai.'); return; }
    mutation.mutate({
      classId,
      ...(studentId ? { studentId } : {}),
      ...(leadId ? { leadId } : {}),
      ...(voucherCode.trim() ? { voucherCode: voucherCode.trim().toUpperCase() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  }
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 px-4 py-8" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={submit} className="w-full max-w-lg rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] shadow-md">
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <div><p className="text-xs font-medium uppercase tracking-wide text-accent">Ghi danh</p><h2 className="mt-1 text-lg font-semibold">Ghi danh vào lớp học</h2></div>
          <button type="button" onClick={onClose} aria-label="Đóng biểu mẫu" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={16} strokeWidth={1.75} /></button>
        </header>
        <div className="space-y-3 p-5">
          {error && <p role="alert" className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>}
          <label className="block text-xs font-medium text-muted">Lớp học *
            <select required value={classId} onChange={(e) => setClassId(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink">
              <option value="">Chọn lớp đang mở</option>
              {classes.map((item) => <option key={item.id} value={item.id} disabled={item.remainingSeats <= 0}>{item.code} · {item.name} · còn {item.remainingSeats}/{item.maxStudents} chỗ</option>)}
            </select>
          </label>
          {selectedClass && (
            <div className="rounded-md border border-line bg-canvas px-3 py-2 text-xs text-muted">
              Học phí niêm yết: <strong className="tabular-nums text-ink">{money(selectedClass.course.tuitionFee)}</strong> · {selectedClass.course.totalSessions} buổi · {selectedClass.branch.name}
            </div>
          )}
          {!defaultLeadId && (
            <>
              <label className="block text-xs font-medium text-muted">Học viên có sẵn
                <select value={studentId} onChange={(e) => { setStudentId(e.target.value); if (e.target.value) setLeadId(''); }} className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink">
                  <option value="">Không chọn học viên có sẵn</option>
                  {students.map((item) => <option key={item.id} value={item.id}>{item.studentCode} · {item.name}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-muted">Hoặc chuyển Lead thành học viên (Lead ID)
                <input value={leadId} onChange={(e) => { setLeadId(e.target.value.trim()); if (e.target.value.trim()) setStudentId(''); }} className="mt-1 h-10 w-full rounded-md border border-line px-3 font-mono text-xs text-ink" placeholder="Dán mã Lead để chuyển ghi danh" />
              </label>
            </>
          )}
          <label className="block text-xs font-medium text-muted">Mã ưu đãi (tùy chọn)
            <input value={voucherCode} onChange={(e) => setVoucherCode(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 font-mono text-sm text-ink" placeholder="MERIDIAN10" />
          </label>
          <label className="block text-xs font-medium text-muted">Ghi chú
            <input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" />
          </label>
          <p className="text-[11px] leading-5 text-muted">Máy chủ kiểm tra sĩ số, trùng lịch học viên, tính học phí bằng Decimal và áp voucher trong cùng một giao dịch; nếu có lỗi thì không trừ lượt voucher.</p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50">Hủy</button>
          <button type="submit" disabled={mutation.isPending} className="rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-60">{mutation.isPending ? 'Đang ghi danh…' : 'Xác nhận ghi danh'}</button>
        </footer>
      </form>
    </div>
  );
}

function RequestModal({ open, onClose, enrollment, classes, onSaved }: {
  open: boolean; onClose: () => void; enrollment: Enrollment | null; classes: ClassOption[]; onSaved: () => void;
}) {
  const [type, setType] = useState<RequestType>('RESERVE');
  const [reason, setReason] = useState('');
  const [toClassId, setToClassId] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiFetch<{ request: EnrollmentRequest }>(`/api/enrollments/${enrollment?.id}/requests`, { method: 'POST', body }),
    onSuccess: () => { setReason(''); setToClassId(''); setEffectiveDate(''); setError(''); onSaved(); onClose(); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Không tạo được yêu cầu'),
  });
  useEffect(() => { if (open) { setError(''); } }, [open]);
  if (!open || !enrollment) return null;
  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    mutation.mutate({
      type,
      reason: reason.trim(),
      ...(type === 'TRANSFER' ? { toClassId } : {}),
      ...(effectiveDate && type === 'MAKEUP' ? { effectiveDate: new Date(effectiveDate).toISOString() } : {}),
    });
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-900/30 px-4 py-8" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={submit} className="w-full max-w-md rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] shadow-md">
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <div><p className="text-xs font-medium uppercase tracking-wide text-accent">Yêu cầu 2 bước</p><h2 className="mt-1 text-lg font-semibold">Tạo yêu cầu mới</h2></div>
          <button type="button" onClick={onClose} aria-label="Đóng biểu mẫu" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={16} strokeWidth={1.75} /></button>
        </header>
        <div className="space-y-3 p-5">
          {error && <p role="alert" className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>}
          <label className="block text-xs font-medium text-muted">Loại yêu cầu
            <select value={type} onChange={(e) => setType(e.target.value as RequestType)} className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink">
              {Object.entries(REQUEST_TYPE_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {type === 'TRANSFER' && (
            <label className="block text-xs font-medium text-muted">Lớp đích *
              <select required value={toClassId} onChange={(e) => setToClassId(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink">
                <option value="">Chọn lớp muốn chuyển sang</option>
                {classes.filter((item) => item.id !== enrollment.classId).map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name} · còn {item.remainingSeats} chỗ</option>)}
              </select>
            </label>
          )}
          {type === 'MAKEUP' && (
            <label className="block text-xs font-medium text-muted">Thời điểm học bù
              <input type="datetime-local" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm text-ink" />
            </label>
          )}
          <label className="block text-xs font-medium text-muted">Lý do *
            <textarea required minLength={3} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-md border border-line px-3 py-2 text-sm text-ink" placeholder="Nêu rõ hoàn cảnh hoặc nguyện vọng của học viên" />
          </label>
          <p className="text-[11px] leading-5 text-muted">Hiện còn {Math.max(0, enrollment.sessionsBought - enrollment.sessionsUsed)} buổi chưa học. Yêu cầu phải qua giáo vụ xác nhận rồi mới quyết định cuối.</p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50">Hủy</button>
          <button type="submit" disabled={mutation.isPending} className="rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-60">{mutation.isPending ? 'Đang gửi…' : 'Gửi yêu cầu'}</button>
        </footer>
      </form>
    </div>
  );
}

function DecisionModal({ open, onClose, row, mode, onSaved }: {
  open: boolean; onClose: () => void; row: RequestListRow | null; mode: 'review' | 'approve'; onSaved: () => void;
}) {
  const [decision, setDecision] = useState<'REVIEW' | 'REJECT' | 'APPROVE'>('REVIEW');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiFetch(`/api/enrollment-requests/${row?.id}/${mode}`, { method: 'POST', body }),
    onSuccess: () => { setNote(''); setError(''); onSaved(); onClose(); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Không xử lý được yêu cầu'),
  });
  useEffect(() => { if (open) { setError(''); setDecision(mode === 'review' ? 'REVIEW' : 'APPROVE'); setNote(''); } }, [open, mode]);
  if (!open || !row) return null;
  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    mutation.mutate({ decision, ...(note.trim() ? { note: note.trim() } : {}) });
  }
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-slate-900/30 px-4 py-8" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={submit} className="w-full max-w-md rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] shadow-md">
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <div><p className="text-xs font-medium uppercase tracking-wide text-accent">{mode === 'review' ? 'Duyệt bước 1' : 'Quyết định bước 2'}</p><h2 className="mt-1 text-lg font-semibold">{REQUEST_TYPE_LABEL[row.type]} · {row.enrollment.student.user.fullName}</h2></div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={16} strokeWidth={1.75} /></button>
        </header>
        <div className="space-y-3 p-5 text-xs">
          {error && <p role="alert" className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-danger">{error}</p>}
          <p className="text-muted">Lý do: {row.reason}</p>
          <div className="grid grid-cols-2 gap-2 rounded-md border border-line bg-canvas p-3">
            <span className="text-muted">Buổi còn lại</span><strong className="tabular-nums">{row.remainingSessions}</strong>
            <span className="text-muted">Chênh lệch học phí</span><strong className="tabular-nums">{money(row.feeAdjustment)}</strong>
            <span className="text-muted">Lớp hiện tại</span><span>{row.fromClass?.name ?? '—'}</span>
            <span className="text-muted">Lớp đích</span><span>{row.toClass?.name ?? '—'}</span>
          </div>
          <label className="block text-xs font-medium text-muted">Quyết định
            <select value={decision} onChange={(e) => setDecision(e.target.value as 'REVIEW' | 'REJECT' | 'APPROVE')} className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink">
              {mode === 'review' ? (
                <><option value="REVIEW">Xác nhận hồ sơ, chuyển bước 2</option><option value="REJECT">Từ chối</option></>
              ) : (
                <><option value="APPROVE">Duyệt và cập nhật ghi danh/công nợ</option><option value="REJECT">Từ chối</option></>
              )}
            </select>
          </label>
          <label className="block text-xs font-medium text-muted">Ghi chú quyết định
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-md border border-line px-3 py-2 text-sm text-ink" />
          </label>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50">Đóng</button>
          <button type="submit" disabled={mutation.isPending} className="rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:opacity-60">{mutation.isPending ? 'Đang xử lý…' : 'Xác nhận'}</button>
        </footer>
      </form>
    </div>
  );
}

export default function StudentsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const canCreate = Boolean(user?.permissions.includes('enrollment.create'));
  const canRequest = Boolean(user?.permissions.includes('enrollment.request'));
  const canApprove = Boolean(user?.permissions.includes('enrollment.approve'));
  const isChainWide = Boolean(user?.permissions.includes('system.manage'));

  const tab = params.get('tab') === 'enrollments' ? 'enrollments' : 'students';
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const branchId = params.get('branchId') ?? '';
  const classId = params.get('classId') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const selectedStudentId = params.get('studentId') ?? '';
  const selectedEnrollmentId = params.get('enrollmentId') ?? '';
  const [searchDraft, setSearchDraft] = useState(q);
  const [feedback, setFeedback] = useState('');
  const [errorText, setErrorText] = useState('');
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [enrollModalOpen, setEnrollModalOpen] = useState(false);
  const [requestModalEnrollment, setRequestModalEnrollment] = useState<Enrollment | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{ row: RequestListRow; mode: 'review' | 'approve' } | null>(null);

  useEffect(() => { document.title = 'Học viên & Ghi danh | Meridian'; }, []);
  useEffect(() => { setSearchDraft(q); }, [q]);

  function replaceParams(mutate: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    mutate(next);
    setParams(next, { replace: true });
  }
  function setParam(key: string, value: string) {
    replaceParams((next) => { if (value) next.set(key, value); else next.delete(key); });
  }
  function setFilter(key: string, value: string) {
    replaceParams((next) => { if (value) next.set(key, value); else next.delete(key); next.delete('page'); });
  }
  function clearFilters() {
    replaceParams((next) => { for (const key of ['q', 'status', 'branchId', 'classId', 'page']) next.delete(key); });
    setSearchDraft('');
  }
  function switchTab(nextTab: 'students' | 'enrollments') {
    replaceParams((next) => {
      next.set('tab', nextTab);
      for (const key of ['q', 'status', 'branchId', 'classId', 'page', 'studentId', 'enrollmentId']) next.delete(key);
    });
    setSearchDraft('');
  }

  const studentsQueryString = useMemo(() => {
    const search = new URLSearchParams();
    if (q) search.set('q', q);
    if (status) search.set('status', status);
    if (branchId) search.set('branchId', branchId);
    search.set('page', String(page)); search.set('limit', '20');
    return search.toString();
  }, [q, status, branchId, page]);

  const enrollmentsQueryString = useMemo(() => {
    const search = new URLSearchParams();
    if (q) search.set('q', q);
    if (status) search.set('status', status);
    if (branchId) search.set('branchId', branchId);
    if (classId) search.set('classId', classId);
    search.set('page', String(page)); search.set('limit', '20');
    return search.toString();
  }, [q, status, branchId, classId, page]);

  const studentsQuery = useQuery({
    queryKey: ['students', studentsQueryString],
    queryFn: () => apiFetch<{ students: Student[] }>(`/api/students?${studentsQueryString}`),
    enabled: tab === 'students',
  });
  const enrollmentsQuery = useQuery({
    queryKey: ['enrollments', enrollmentsQueryString],
    queryFn: () => apiFetch<{ enrollments: Enrollment[] }>(`/api/enrollments?${enrollmentsQueryString}`),
    enabled: tab === 'enrollments',
  });
  const optionsQuery = useQuery({
    queryKey: ['enrollment-options'],
    queryFn: () => apiFetch<{ isChainWide: boolean; defaultBranchId: string | null; classes: ClassOption[] }>('/api/enrollments/options'),
    enabled: canCreate || canApprove || canRequest,
  });
  const classes = optionsQuery.data?.data.classes ?? [];
  const branches = useMemo(() => {
    const map = new Map<string, Branch>();
    for (const item of classes) if (!map.has(item.branch.id)) map.set(item.branch.id, item.branch);
    return Array.from(map.values());
  }, [classes]);
  const allStudentsForSelect = studentsQuery.data?.data.students ?? [];
  const studentOptions = allStudentsForSelect.slice(0, 100).map((item) => ({ id: item.id, studentCode: item.studentCode, name: item.user.fullName }));

  const detailQuery = useQuery({
    queryKey: ['student-detail', selectedStudentId],
    queryFn: () => apiFetch<StudentDetailResponse>(`/api/students/${selectedStudentId}`),
    enabled: Boolean(selectedStudentId),
  });
  const detail = detailQuery.data?.data.student;

  const enrollmentDetailQuery = useQuery({
    queryKey: ['enrollment-detail', selectedEnrollmentId],
    queryFn: () => apiFetch<{ enrollment: Enrollment }>(`/api/enrollments/${selectedEnrollmentId}`),
    enabled: Boolean(selectedEnrollmentId),
  });
  const enrollmentDetail = enrollmentDetailQuery.data?.data.enrollment;

  const requestsQuery = useQuery({
    queryKey: ['enrollment-requests', branchId],
    queryFn: () => {
      const search = new URLSearchParams();
      search.set('limit', '100');
      if (branchId) search.set('branchId', branchId);
      return apiFetch<{ requests: RequestListRow[] }>(`/api/enrollment-requests?${search.toString()}`);
    },
    enabled: canApprove || canRequest || tab === 'enrollments',
  });
  const requests = requestsQuery.data?.data.requests ?? [];

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['students'] }),
      queryClient.invalidateQueries({ queryKey: ['student-detail'] }),
      queryClient.invalidateQueries({ queryKey: ['enrollments'] }),
      queryClient.invalidateQueries({ queryKey: ['enrollment-detail'] }),
      queryClient.invalidateQueries({ queryKey: ['enrollment-requests'] }),
      queryClient.invalidateQueries({ queryKey: ['enrollment-options'] }),
    ]);
  }

  function onSaved(message: string) {
    setFeedback(message); setErrorText('');
    void refreshAll();
  }
  function onFailed(error: unknown, fallback: string) {
    setFeedback('');
    setErrorText(error instanceof ApiError ? error.message : fallback);
  }

  const students = studentsQuery.data?.data.students ?? [];
  const total = tab === 'students' ? (studentsQuery.data?.meta?.total ?? 0) : (enrollmentsQuery.data?.meta?.total ?? 0);
  const totalPages = tab === 'students' ? (studentsQuery.data?.meta?.totalPages ?? 1) : (enrollmentsQuery.data?.meta?.totalPages ?? 1);

  const studentColumns: ColumnDef<Student>[] = [
    {
      id: 'studentCode', accessorKey: 'studentCode',
      header: ({ column }) => <SortableHeader label="Học viên" column={column} />,
      cell: ({ row }) => (
        <button type="button" onClick={() => setParam('studentId', row.original.id)} className="text-left">
          <span className="block font-mono text-[11px] font-semibold text-brand">{row.original.studentCode}</span>
          <span className="mt-1 block text-xs font-semibold text-ink">{row.original.user.fullName}</span>
          <span className="mt-0.5 block text-[11px] text-muted">{row.original.user.phone ?? 'Chưa có SĐT'} · {row.original.user.email}</span>
        </button>
      ),
    },
    {
      id: 'parent', enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Phụ huynh</span>,
      cell: ({ row }) => row.original.parentName
        ? <><span className="block text-xs text-ink">{row.original.parentName}</span><span className="mt-0.5 block text-[11px] tabular-nums text-muted">{row.original.parentPhone ?? row.original.parentEmail ?? '—'}</span></>
        : <span className="text-[11px] text-muted">Không có</span>,
    },
    {
      id: 'branch', enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Chi nhánh</span>,
      cell: ({ row }) => <span className="text-xs text-ink">{row.original.user.branch?.name ?? 'Chưa gán'}</span>,
    },
    {
      id: 'status', accessorKey: 'status',
      header: ({ column }) => <SortableHeader label="Trạng thái" column={column} />,
      cell: ({ row }) => <Badge label={STATUS_LABEL[row.original.status]} style={STATUS_STYLE[row.original.status]} />,
    },
    {
      id: 'enrollmentCount', enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Lớp đã học</span>,
      cell: ({ row }) => <span className="text-xs tabular-nums">{row.original.enrollmentCount}</span>,
    },
  ];
  const studentSorting: SortingState = [{ id: 'joinedAt', desc: true }];
  const studentTable = useReactTable({ data: students, columns: studentColumns, getCoreRowModel: getCoreRowModel(), state: { sorting: studentSorting } });

  const enrollmentColumns: ColumnDef<Enrollment>[] = [
    {
      id: 'student', enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Học viên / Lớp</span>,
      cell: ({ row }) => (
        <button type="button" onClick={() => setParam('enrollmentId', row.original.id)} className="text-left">
          <span className="block text-xs font-semibold text-ink">{row.original.student.user.fullName}</span>
          <span className="mt-0.5 block font-mono text-[11px] text-brand">{row.original.student.studentCode}</span>
          <span className="mt-0.5 block text-[11px] text-muted">{row.original.class.code} · {row.original.class.name}</span>
        </button>
      ),
    },
    {
      id: 'sessions', enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Buổi học</span>,
      cell: ({ row }) => (
        <span className="text-xs tabular-nums text-ink">{row.original.sessionsUsed}/{row.original.sessionsBought}<span className="mt-0.5 block text-[11px] text-muted">còn {Math.max(0, row.original.sessionsBought - row.original.sessionsUsed)}</span></span>
      ),
    },
    {
      id: 'tuition', accessorKey: 'finalTuition',
      header: ({ column }) => <SortableHeader label="Học phí / Công nợ" column={column} />,
      cell: ({ row }) => {
        const outstanding = row.original.invoices.filter((i) => i.status !== 'CANCELLED' && i.status !== 'REFUNDED').reduce((sum, i) => sum + Number(i.outstanding), 0);
        return <span className="text-xs tabular-nums"><strong className="block text-ink">{money(row.original.finalTuition)}</strong><span className="mt-0.5 block text-[11px] text-muted">Còn nợ {money(outstanding)}</span></span>;
      },
    },
    {
      id: 'status', accessorKey: 'status',
      header: ({ column }) => <SortableHeader label="Trạng thái" column={column} />,
      cell: ({ row }) => <Badge label={ENROLL_STATUS_LABEL[row.original.status]} style={ENROLL_STATUS_STYLE[row.original.status]} />,
    },
    {
      id: 'actions', enableSorting: false,
      header: () => <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Thao tác</span>,
      cell: ({ row }) => (
        <button type="button" onClick={() => setParam('enrollmentId', row.original.id)} className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-muted hover:bg-slate-50">Chi tiết</button>
      ),
    },
  ];
  const enrollmentTable = useReactTable({ data: enrollmentsQuery.data?.data.enrollments ?? [], columns: enrollmentColumns, getCoreRowModel: getCoreRowModel(), state: { sorting: [{ id: 'enrolledAt', desc: true }] } });

  return (
    <>
      <header className="mb-5 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1.5 text-xs font-medium uppercase tracking-[0.08em] text-muted">Học vụ / Ghi danh</p>
          <h1 className="text-[22px] font-semibold tracking-tight">Học viên & Ghi danh</h1>
          <p className="mt-1 text-sm text-muted">Hồ sơ học viên, phụ huynh, ghi danh chống vượt sĩ số và quy trình bảo lưu/chuyển lớp 2 bước.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && <button type="button" onClick={() => setStudentModalOpen(true)} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-xs font-medium text-ink hover:bg-slate-50"><UserPlus size={14} strokeWidth={1.75} /> Thêm học viên</button>}
          {canCreate && <button type="button" onClick={() => setEnrollModalOpen(true)} className="inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white"><GraduationCap size={14} strokeWidth={1.75} /> Ghi danh mới</button>}
          <button type="button" onClick={() => void refreshAll()} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50"><RefreshCw size={14} strokeWidth={1.75} /> Làm mới</button>
        </div>
      </header>

      {(feedback || errorText) && (
        <div role={errorText ? 'alert' : 'status'} className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${errorText ? 'border-danger/20 bg-danger-soft text-danger' : 'border-success/20 bg-success-soft text-success'}`}>
          <span>{errorText || feedback}</span>
          <button type="button" onClick={() => { setFeedback(''); setErrorText(''); }} aria-label="Đóng thông báo"><X size={15} strokeWidth={1.75} /></button>
        </div>
      )}

      <div className="mb-4 inline-flex rounded-lg border border-line bg-white p-0.5" aria-label="Phân đoạn">
        <button type="button" onClick={() => switchTab('students')} aria-pressed={tab === 'students'} className={`rounded px-3 py-1.5 text-xs ${tab === 'students' ? 'bg-slate-100 font-medium text-brand' : 'text-muted'}`}>Hồ sơ học viên</button>
        <button type="button" onClick={() => switchTab('enrollments')} aria-pressed={tab === 'enrollments'} className={`rounded px-3 py-1.5 text-xs ${tab === 'enrollments' ? 'bg-slate-100 font-medium text-brand' : 'text-muted'}`}>Ghi danh & Yêu cầu</button>
      </div>

      <section className="mb-4 rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)] p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Search size={15} strokeWidth={1.75} className="text-muted" /> Bộ lọc</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(200px,1.5fr)_minmax(160px,1fr)_minmax(170px,1fr)_minmax(180px,1fr)_auto]">
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Tìm theo tên, mã, SĐT, email
            <input value={searchDraft} onChange={(e) => setSearchDraft(e.target.value)} onBlur={() => setFilter('q', searchDraft.trim())} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setFilter('q', searchDraft.trim()); } }} placeholder="Nhập từ khóa" className="h-10 w-full rounded-md border border-line px-3 text-sm text-ink outline-none focus:border-brand" />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">{tab === 'students' ? 'Trạng thái học viên' : 'Trạng thái ghi danh'}
            <select value={status} onChange={(e) => setFilter('status', e.target.value)} className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
              <option value="">Tất cả trạng thái</option>
              {tab === 'students'
                ? (Object.entries(STATUS_LABEL) as Array<[StudentStatus, string]>).map(([key, label]) => <option key={key} value={key}>{label}</option>)
                : (Object.entries(ENROLL_STATUS_LABEL) as Array<[EnrollmentStatus, string]>).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {tab === 'enrollments' && (
            <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Lớp học
              <select value={classId} onChange={(e) => setFilter('classId', e.target.value)} className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
                <option value="">Tất cả lớp</option>
                {classes.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
              </select>
            </label>
          )}
          {isChainWide && (
            <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">Chi nhánh
              <select value={branchId} onChange={(e) => setFilter('branchId', e.target.value)} className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand">
                <option value="">Tất cả chi nhánh</option>
                {branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={clearFilters} className="self-end rounded-md border border-line px-3 py-2.5 text-xs text-muted hover:bg-slate-50">Xóa lọc</button>
        </div>
      </section>

      <section className="mb-5 overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div><h2 className="text-sm font-semibold">{tab === 'students' ? 'Danh sách học viên' : 'Danh sách ghi danh'}</h2><p className="mt-0.5 text-xs tabular-nums text-muted">{(tab === 'students' ? studentsQuery.isLoading : enrollmentsQuery.isLoading) ? 'Đang tải…' : `${total} bản ghi trong phạm vi`}</p></div>
        </div>
        {tab === 'students' ? (
          studentsQuery.isLoading ? <TableSkeleton /> : studentsQuery.isError ? (
            <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={24} strokeWidth={1.75} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được hồ sơ học viên</p><p className="mt-1 text-xs text-muted">{studentsQuery.error.message}</p><button type="button" onClick={() => void studentsQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></div>
          ) : students.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-12 text-center"><ClipboardList size={25} strokeWidth={1.75} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa có học viên phù hợp</p><p className="mt-1 text-xs text-muted">Điều chỉnh bộ lọc hoặc thêm hồ sơ học viên mới.</p></div>
          ) : (
            <div className="overflow-x-auto"><table className="w-full min-w-[860px] border-collapse text-left text-xs"><thead className="sticky top-0 bg-slate-50">{studentTable.getHeaderGroups().map((hg) => <tr key={hg.id}>{hg.headers.map((header) => <th key={header.id} className="px-4 py-3">{header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}</thead><tbody className="divide-y divide-line">{studentTable.getRowModel().rows.map((row) => <tr key={row.id} className="align-top transition-colors hover:bg-blue-50/40">{row.getVisibleCells().map((cell) => <td key={cell.id} className="px-4 py-3">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table></div>
          )
        ) : (
          enrollmentsQuery.isLoading ? <TableSkeleton /> : enrollmentsQuery.isError ? (
            <div className="flex flex-col items-center px-4 py-12 text-center"><AlertTriangle size={24} strokeWidth={1.75} className="text-danger" /><p className="mt-3 text-sm font-medium">Không tải được danh sách ghi danh</p><p className="mt-1 text-xs text-muted">{enrollmentsQuery.error.message}</p><button type="button" onClick={() => void enrollmentsQuery.refetch()} className="mt-4 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white">Thử lại</button></div>
          ) : (enrollmentsQuery.data?.data.enrollments.length ?? 0) === 0 ? (
            <div className="flex flex-col items-center px-4 py-12 text-center"><ClipboardList size={25} strokeWidth={1.75} className="text-slate-400" /><p className="mt-3 text-sm font-medium">Chưa có ghi danh phù hợp</p><p className="mt-1 text-xs text-muted">Dùng nút Ghi danh mới để tạo ghi danh đầu tiên.</p></div>
          ) : (
            <div className="overflow-x-auto"><table className="w-full min-w-[900px] border-collapse text-left text-xs"><thead className="sticky top-0 bg-slate-50">{enrollmentTable.getHeaderGroups().map((hg) => <tr key={hg.id}>{hg.headers.map((header) => <th key={header.id} className="px-4 py-3">{header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}</thead><tbody className="divide-y divide-line">{enrollmentTable.getRowModel().rows.map((row) => <tr key={row.id} className="align-top transition-colors hover:bg-blue-50/40">{row.getVisibleCells().map((cell) => <td key={cell.id} className="px-4 py-3">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table></div>
          )
        )}
        <footer className="flex items-center justify-between border-t border-line px-4 py-3">
          <p className="text-[11px] tabular-nums text-muted">Trang {page} / {Math.max(1, totalPages)}</p>
          <div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => replaceParams((n) => { if (page - 1 <= 1) n.delete('page'); else n.set('page', String(page - 1)); })} className="rounded-md border border-line px-3 py-1.5 text-xs text-muted disabled:opacity-40">Trước</button><button type="button" disabled={page >= totalPages} onClick={() => replaceParams((n) => { n.set('page', String(page + 1)); })} className="rounded-md border border-line px-3 py-1.5 text-xs text-muted disabled:opacity-40">Tiếp</button></div>
        </footer>
      </section>

      {(canApprove || canRequest) && (
        <section className="overflow-hidden rounded-[18px] border border-line bg-white shadow-[var(--shadow-panel)]">
          <div className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Yêu cầu bảo lưu / chuyển lớp / học bù</h2><p className="mt-0.5 text-xs text-muted">Quy trình 2 bước: chờ giáo vụ xác nhận, sau đó quyết định cuối. Mỗi bước đều kiểm tra lại sĩ số và trùng lịch khi chuyển lớp.</p></div>
          {requestsQuery.isLoading ? <TableSkeleton /> : requestsQuery.isError ? (
            <div className="px-4 py-8 text-center text-xs text-danger">Không tải được yêu cầu: {requestsQuery.error.message}</div>
          ) : requests.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-10 text-center"><CheckCircle2 size={22} strokeWidth={1.75} className="text-slate-400" /><p className="mt-2 text-xs font-medium">Chưa có yêu cầu nào</p><p className="mt-1 text-[11px] text-muted">Tạo yêu cầu từ bảng ghi danh chi tiết.</p></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Học viên / Loại</th><th className="px-4 py-3">Lớp</th><th className="px-4 py-3">Buổi còn / Chênh lệch</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Thao tác</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {requests.map((row) => (
                    <tr key={row.id} className="align-top transition-colors hover:bg-blue-50/40">
                      <td className="px-4 py-3"><span className="block font-semibold text-ink">{row.enrollment.student.user.fullName}</span><span className="mt-0.5 block font-mono text-[11px] text-brand">{row.enrollment.student.studentCode}</span><span className="mt-0.5 block text-[11px] text-muted">{REQUEST_TYPE_LABEL[row.type]} · {formatDate(row.createdAt)}</span><span className="mt-1 block max-w-64 text-[11px] text-muted">{row.reason}</span></td>
                      <td className="px-4 py-3 text-[11px]"><span className="block text-ink">{row.fromClass?.name ?? row.enrollment.class.name}</span>{row.toClass && <span className="mt-0.5 block text-muted">→ {row.toClass.name}</span>}</td>
                      <td className="px-4 py-3 tabular-nums"><span className="block">{row.remainingSessions} buổi</span><span className="mt-0.5 block text-[11px] text-muted">{money(row.feeAdjustment)}</span></td>
                      <td className="px-4 py-3"><Badge label={REQUEST_STATUS_LABEL[row.status]} style={REQUEST_STATUS_STYLE[row.status]} /><span className="mt-1 block text-[10px] text-muted">{row.reviewedBy ? `Bước 1: ${row.reviewedBy.fullName}` : ''}{row.approvedBy ? ` · Bước 2: ${row.approvedBy.fullName}` : ''}</span></td>
                      <td className="px-4 py-3">
                        {canApprove && row.status === 'SUBMITTED' && <button type="button" onClick={() => setDecisionTarget({ row, mode: 'review' })} className="rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-slate-50">Duyệt bước 1</button>}
                        {canApprove && row.status === 'MANAGER_REVIEWED' && <button type="button" onClick={() => setDecisionTarget({ row, mode: 'approve' })} className="rounded-md bg-brand px-2.5 py-1.5 text-[11px] font-medium text-white">Quyết định bước 2</button>}
                        {row.status !== 'SUBMITTED' && row.status !== 'MANAGER_REVIEWED' && <span className="text-[11px] text-muted">{row.decisionNote ?? 'Đã xử lý'}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {selectedStudentId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setParam('studentId', ''); }}>
          <section role="dialog" aria-modal="true" aria-label="Chi tiết học viên" className="h-full w-full max-w-xl overflow-y-auto border-l border-line bg-white shadow-md">
            <header className="sticky top-0 z-10 flex items-start justify-between border-b border-line bg-white px-4 py-4 sm:px-5">
              <div><p className="text-xs font-medium uppercase tracking-wide text-accent">Hồ sơ học viên</p><h2 className="mt-1 text-lg font-semibold">{detail?.user.fullName ?? 'Chi tiết học viên'}</h2>{detail && <p className="mt-1 text-xs text-muted">{detail.studentCode} · {detail.user.phone ?? 'Chưa có SĐT'} · {detail.user.email}</p>}</div>
              <button type="button" onClick={() => setParam('studentId', '')} aria-label="Đóng chi tiết học viên" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={16} strokeWidth={1.75} /></button>
            </header>
            {detailQuery.isLoading ? <div className="space-y-3 p-5">{[1, 2, 3].map((i) => <div key={i} className="h-4 w-full animate-pulse rounded bg-slate-100" />)}</div> : detailQuery.isError ? <div className="p-5 text-sm text-danger">{detailQuery.error.message}</div> : detail ? (
              <div className="space-y-5 p-4 sm:p-5">
                <section className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-canvas p-3 text-xs">
                  <div><span className="block text-muted">Trạng thái</span><div className="mt-1"><Badge label={STATUS_LABEL[detail.status]} style={STATUS_STYLE[detail.status]} /></div></div>
                  <div><span className="block text-muted">Chi nhánh</span><span className="mt-1 block font-medium">{detail.user.branch?.name ?? 'Chưa gán'}</span></div>
                  <div><span className="block text-muted">Ngày sinh</span><span className="mt-1 block font-medium tabular-nums">{formatDate(detail.dateOfBirth)}</span></div>
                  <div><span className="block text-muted">Trình độ hiện tại</span><span className="mt-1 block font-medium">{detail.currentLevel ?? 'Chưa xác định'}</span></div>
                  <div><span className="block text-muted">Phụ huynh</span><span className="mt-1 block font-medium">{detail.parentName ?? 'Không có'}</span></div>
                  <div><span className="block text-muted">Liên hệ phụ huynh</span><span className="mt-1 block font-medium tabular-nums">{detail.parentPhone ?? detail.parentEmail ?? '—'}</span></div>
                  <div><span className="block text-muted">Công nợ tổng</span><span className="mt-1 block font-semibold tabular-nums text-warning">{money(detail.debt)}</span></div>
                  <div><span className="block text-muted">Điểm danh khẩn cấp</span><span className="mt-1 block font-medium">{detail.emergencyContact ?? '—'}</span></div>
                </section>
                <section>
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Wallet size={15} strokeWidth={1.75} className="text-accent" /> Lịch sử ghi danh</h3>
                  {detail.enrollments.length === 0 ? <p className="rounded-lg border border-line px-4 py-6 text-center text-xs text-muted">Học viên chưa có ghi danh.</p> : (
                    <div className="space-y-3">
                      {detail.enrollments.map((item) => (
                        <article key={item.id} className="rounded-lg border border-line p-3 text-xs">
                          <div className="flex items-start justify-between gap-2"><div><span className="block font-semibold">{item.class.name}</span><span className="mt-0.5 block font-mono text-[11px] text-brand">{item.class.code}</span></div><Badge label={ENROLL_STATUS_LABEL[item.status]} style={ENROLL_STATUS_STYLE[item.status]} /></div>
                          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-muted"><span>Học phí: <strong className="tabular-nums text-ink">{money(item.finalTuition)}</strong></span><span>Buổi: <strong className="tabular-nums text-ink">{item.sessionsUsed}/{item.sessionsBought}</strong></span></div>
                          {item.invoices.length > 0 && <div className="mt-2 space-y-1 border-t border-line pt-2 text-[11px]">{item.invoices.map((invoice) => <div key={invoice.id} className="flex justify-between gap-2"><span className="font-mono text-muted">{invoice.invoiceNumber}</span><span className="tabular-nums">{money(invoice.totalAmount)} · {INVOICE_STATUS_LABEL[invoice.status] ?? invoice.status}</span></div>)}</div>}
                          {canRequest && item.status === 'ACTIVE' && <button type="button" onClick={() => setRequestModalEnrollment({ ...item, student: { id: detail.id, studentCode: detail.studentCode, status: detail.status, parentName: detail.parentName, parentPhone: detail.parentPhone, parentEmail: detail.parentEmail, user: { id: detail.user.id, fullName: detail.user.fullName, email: detail.user.email, phone: detail.user.phone, branchId: detail.user.branchId } }, invoices: [], requests: [] } as unknown as Enrollment)} className="mt-2 rounded-md border border-line px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-slate-50">Tạo yêu cầu</button>}
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            ) : null}
          </section>
        </div>
      )}

      {selectedEnrollmentId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setParam('enrollmentId', ''); }}>
          <section role="dialog" aria-modal="true" aria-label="Chi tiết ghi danh" className="h-full w-full max-w-xl overflow-y-auto border-l border-line bg-white shadow-md">
            <header className="sticky top-0 z-10 flex items-start justify-between border-b border-line bg-white px-4 py-4 sm:px-5">
              <div><p className="text-xs font-medium uppercase tracking-wide text-accent">Ghi danh</p><h2 className="mt-1 text-lg font-semibold">{enrollmentDetail?.student.user.fullName ?? 'Chi tiết ghi danh'}</h2>{enrollmentDetail && <p className="mt-1 text-xs text-muted">{enrollmentDetail.class.code} · {enrollmentDetail.class.name}</p>}</div>
              <button type="button" onClick={() => setParam('enrollmentId', '')} aria-label="Đóng chi tiết ghi danh" className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={16} strokeWidth={1.75} /></button>
            </header>
            {enrollmentDetailQuery.isLoading ? <div className="space-y-3 p-5">{[1, 2, 3].map((i) => <div key={i} className="h-4 w-full animate-pulse rounded bg-slate-100" />)}</div> : enrollmentDetailQuery.isError ? <div className="p-5 text-sm text-danger">{enrollmentDetailQuery.error.message}</div> : enrollmentDetail ? (
              <div className="space-y-5 p-4 sm:p-5">
                <section className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-canvas p-3 text-xs">
                  <div><span className="block text-muted">Trạng thái</span><div className="mt-1"><Badge label={ENROLL_STATUS_LABEL[enrollmentDetail.status]} style={ENROLL_STATUS_STYLE[enrollmentDetail.status]} /></div></div>
                  <div><span className="block text-muted">Học phí sau giảm</span><span className="mt-1 block font-semibold tabular-nums">{money(enrollmentDetail.finalTuition)}</span></div>
                  <div><span className="block text-muted">Học phí niêm yết</span><span className="mt-1 block font-medium tabular-nums">{money(enrollmentDetail.tuitionBase)}</span></div>
                  <div><span className="block text-muted">Giảm giá</span><span className="mt-1 block font-medium tabular-nums">{money(enrollmentDetail.discountAmount)}</span></div>
                  <div><span className="block text-muted">Buổi đã học / mua</span><span className="mt-1 block font-medium tabular-nums">{enrollmentDetail.sessionsUsed}/{enrollmentDetail.sessionsBought}</span></div>
                  <div><span className="block text-muted">Ngày ghi danh</span><span className="mt-1 block font-medium tabular-nums">{formatDate(enrollmentDetail.enrolledAt)}</span></div>
                </section>
                <section>
                  <h3 className="mb-2 text-sm font-semibold">Hóa đơn công nợ</h3>
                  {enrollmentDetail.invoices.length === 0 ? <p className="text-xs text-muted">Chưa có hóa đơn.</p> : <div className="space-y-2">{enrollmentDetail.invoices.map((inv) => <div key={inv.id} className="rounded-md border border-line p-3 text-xs"><div className="flex items-center justify-between gap-2"><span className="font-mono text-brand">{inv.invoiceNumber}</span><Badge label={INVOICE_STATUS_LABEL[inv.status] ?? inv.status} style={inv.status === 'PAID' ? 'bg-success-soft text-success' : inv.status === 'CANCELLED' ? 'bg-slate-100 text-slate-600' : 'bg-warning-soft text-warning'} /></div><div className="mt-1 flex justify-between gap-2 tabular-nums text-muted"><span>Tổng {money(inv.totalAmount)}</span><span>Đã thu {money(inv.paidAmount)} · còn {money(inv.outstanding)}</span></div>{inv.note && <p className="mt-1 text-[11px] text-muted">{inv.note}</p>}</div>)}</div>}
                </section>
                <section>
                  <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Yêu cầu 2 bước</h3>{canRequest && enrollmentDetail.status === 'ACTIVE' && <button type="button" onClick={() => setRequestModalEnrollment(enrollmentDetail)} className="rounded-md bg-brand px-2.5 py-1.5 text-[11px] font-medium text-white">Tạo yêu cầu</button>}</div>
                  {enrollmentDetail.requests.length === 0 ? <p className="mt-2 text-xs text-muted">Chưa có yêu cầu.</p> : <ol className="mt-2 divide-y divide-line">{enrollmentDetail.requests.map((req) => <li key={req.id} className="py-2 text-xs"><div className="flex items-center justify-between gap-2"><span className="font-medium">{REQUEST_TYPE_LABEL[req.type]}</span><Badge label={REQUEST_STATUS_LABEL[req.status]} style={REQUEST_STATUS_STYLE[req.status]} /></div><p className="mt-1 text-muted">{req.reason}</p></li>)}</ol>}
                </section>
              </div>
            ) : null}
          </section>
        </div>
      )}

      {studentModalOpen && <StudentFormModal open={studentModalOpen} onClose={() => setStudentModalOpen(false)} onSaved={() => onSaved('Đã tạo hồ sơ học viên mới.')} branches={branches} isChainWide={isChainWide} defaultBranchId={user?.branchId ?? ''} />}
      {enrollModalOpen && <EnrollModal open={enrollModalOpen} onClose={() => setEnrollModalOpen(false)} onSaved={() => onSaved('Đã ghi danh và tạo hóa đơn công nợ.')} classes={classes} students={studentOptions} />}
      {requestModalEnrollment && <RequestModal open={Boolean(requestModalEnrollment)} onClose={() => setRequestModalEnrollment(null)} enrollment={requestModalEnrollment} classes={classes} onSaved={() => onSaved('Đã gửi yêu cầu chờ duyệt bước 1.')} />}
      {decisionTarget && <DecisionModal open={Boolean(decisionTarget)} onClose={() => setDecisionTarget(null)} row={decisionTarget.row} mode={decisionTarget.mode} onSaved={() => onSaved(decisionTarget.mode === 'review' ? 'Đã xác nhận bước 1.' : 'Đã quyết định bước 2 và cập nhật ghi danh/công nợ.')} />}
    </>
  );
}
