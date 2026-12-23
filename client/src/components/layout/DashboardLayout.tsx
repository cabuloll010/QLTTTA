import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Award, BadgePercent, Bot, Wallet, Banknote, BarChart3, BookOpen, Bell, Building2, CalendarDays, Command, GraduationCap, HardDrive, LayoutDashboard, Library, LogOut, Phone, Menu, Search, ShieldCheck, UsersRound, ClipboardList, X } from 'lucide-react';
import { useAuth, type AuthUser } from '../../app/AuthProvider';
import { apiFetch } from '../../lib/api';

export interface DashboardNavItem {
  to: string;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
  requiredPermission: string;
  anyPermissions?: string[];
}

const NAV_ITEMS: DashboardNavItem[] = [
  { to: '/admin', label: 'Tổng quan', description: 'Bảng điều khiển theo vai trò', icon: LayoutDashboard, requiredPermission: '' },
  { to: '/admin/security', label: 'An toàn & Giám sát', description: 'Nhật ký kiểm toán và quản lý phiên', icon: ShieldCheck, requiredPermission: 'audit.view' },
  { to: '/crm', label: 'Pipeline Lead', description: 'Kanban, bảng Lead, gán tư vấn viên và nhật ký chăm sóc', icon: UsersRound, requiredPermission: 'crm.view' },
  { to: '/erp/branches', label: 'Chi nhánh & Phòng học', description: 'Cơ sở, sơ đồ phòng theo tầng và lịch bảo trì', icon: Building2, requiredPermission: 'branch.view' },
  { to: '/erp/assets', label: 'Tài sản & Thiết bị', description: 'Thiết bị theo phòng, báo hỏng và hạn bảo trì', icon: HardDrive, requiredPermission: 'asset.view' },
  { to: '/erp/courses', label: 'Khóa học & Đề cương', description: 'Chương trình đào tạo và nội dung từng buổi', icon: BookOpen, requiredPermission: 'course.view' },
  { to: '/erp/timetable', label: 'Thời khóa biểu', description: 'Lịch buổi học theo tuần, tháng và lịch bảo trì phòng', icon: CalendarDays, requiredPermission: 'class.view' },
  { to: '/finance', label: 'Học phí & Hóa đơn', description: 'Công nợ, trả góp, PDF hóa đơn và biên nhận email', icon: Wallet, requiredPermission: 'finance.view' },
  { to: '/finance/profitability', label: 'Thu chi & Lợi nhuận', description: 'Doanh thu thực thu, công nợ, chi phí và lợi nhuận theo chi nhánh/khóa học', icon: BarChart3, requiredPermission: 'finance.pnl_view' },
  { to: '/support', label: 'Hỗ trợ & Thông báo', description: 'Ticket hỗ trợ, phản hồi và thông báo realtime', icon: Bell, requiredPermission: '', anyPermissions: ['ticket.view', 'ticket.create', 'ticket.resolve', 'notification.view'] },
  { to: '/erp/payroll', label: 'Công dạy & Bảng lương', description: 'Chấm công giờ dạy, thưởng/phạt và chốt lương tháng', icon: Banknote, requiredPermission: '', anyPermissions: ['payroll.manage', 'payroll.approve', 'payroll.view_own'] },
  { to: '/erp/vouchers', label: 'Voucher & Học bổng', description: 'Mã giảm giá, học bổng và combo liên khóa', icon: BadgePercent, requiredPermission: 'finance.invoice_manage' },
  { to: '/erp/students', label: 'Học viên & Ghi danh', description: 'Hồ sơ học viên, phụ huynh, lớp học và yêu cầu duyệt', icon: GraduationCap, requiredPermission: '', anyPermissions: ['enrollment.create', 'enrollment.approve', 'crm.view', 'class.manage', 'system.manage'] },
  { to: '/erp/retention', label: 'Tái đăng ký', description: 'Danh sách học viên cần chăm sóc cuối khóa', icon: Phone, requiredPermission: 'crm.view' },
  { to: '/erp/attendance', label: 'Điểm danh lớp', description: 'Điểm danh thủ công và mở QR cho lớp phụ trách', icon: CalendarDays, requiredPermission: 'attendance.manage' },
  { to: '/erp/lms', label: 'Học liệu & Bài tập', description: 'Kho học liệu theo buổi, giao bài, nộp bài và chấm nhận xét', icon: Library, requiredPermission: 'lms.view' },
  { to: '/erp/exams', label: 'Ngân hàng & Thi online', description: 'Tạo ngân hàng câu hỏi và tổ chức thi trực tuyến', icon: ClipboardList, requiredPermission: 'lms.view' },
  { to: '/erp/grades', label: 'Bảng điểm & đánh giá', description: 'Điểm bốn kỹ năng, tiến bộ và sổ liên lạc', icon: ClipboardList, requiredPermission: 'lms.view' },
  { to: '/erp/certificates', label: 'Chứng chỉ hoàn thành', description: 'Xét tốt nghiệp, cấp PDF QR và thu hồi chứng chỉ', icon: Award, requiredPermission: 'certificate.view' },
  { to: '/ai', label: 'Trợ lý AI', description: 'Chatbot RAG, Text-to-SQL chỉ đọc và quản trị tài liệu tri thức', icon: Bot, requiredPermission: '', anyPermissions: ['ai.chatbot', 'ai.text_to_sql', 'system.manage'] },
  { to: '/ai/insights', label: 'Lộ trình & phân tích AI', description: 'Gợi ý lộ trình đầu vào, nguy cơ bỏ học và forecast vận hành', icon: BarChart3, requiredPermission: '', anyPermissions: ['ai.forecast', 'ai.dropout_risk', 'system.manage'] },
];

/** Học viên chỉ thấy các mục phục vụ chính mình; ẩn hoàn toàn thu chi, học viên, lương, CRM, an toàn. */
const STUDENT_NAV_ITEMS: DashboardNavItem[] = [
  { to: '/portal', label: 'Tổng quan cá nhân', description: 'Thông tin học viên và lối tắt học tập', icon: LayoutDashboard, requiredPermission: '' },
  { to: '/portal/schedule', label: 'Thời khóa biểu / Lớp của tôi', description: 'Lịch học và các lớp đang theo học', icon: CalendarDays, requiredPermission: '' },
  { to: '/finance', label: 'Học phí & Hóa đơn', description: 'Hóa đơn học phí và thanh toán của tôi', icon: Wallet, requiredPermission: 'finance.view' },
  { to: '/erp/lms', label: 'Học liệu & Bài tập', description: 'Tài liệu lớp học và bài tập được giao', icon: Library, requiredPermission: 'lms.view' },
  { to: '/erp/exams', label: 'Ngân hàng & Thi online', description: 'Bài thi trực tuyến được giao', icon: ClipboardList, requiredPermission: 'lms.view' },
  { to: '/erp/grades', label: 'Bảng điểm & đánh giá', description: 'Điểm bốn kỹ năng và nhận xét của giảng viên', icon: ClipboardList, requiredPermission: 'lms.view' },
  { to: '/erp/certificates', label: 'Chứng chỉ hoàn thành', description: 'Chứng chỉ đã được cấp cho tôi', icon: Award, requiredPermission: 'certificate.view' },
  { to: '/support', label: 'Hỗ trợ & Thông báo', description: 'Ticket hỗ trợ và thông báo của tôi', icon: Bell, requiredPermission: '', anyPermissions: ['ticket.view', 'ticket.create', 'ticket.resolve', 'notification.view'] },
];

const STUDENT_ONLY_ROLE = 'STUDENT';

export function isStudentOnly(user: AuthUser): boolean {
  return user.roles.includes(STUDENT_ONLY_ROLE) && !user.permissions.some((code) => code === 'system.manage' || code === 'class.manage' || code === 'enrollment.create' || code === 'enrollment.approve' || code === 'crm.view' || code === 'finance.invoice_manage' || code === 'payroll.manage' || code === 'audit.view');
}

export function navItemsForUser(user: AuthUser): DashboardNavItem[] {
  if (isStudentOnly(user)) {
    return STUDENT_NAV_ITEMS.filter((item) => item.anyPermissions ? item.anyPermissions.some((permission) => user.permissions.includes(permission)) : !item.requiredPermission || user.permissions.includes(item.requiredPermission));
  }
  return NAV_ITEMS.filter((item) => item.anyPermissions ? item.anyPermissions.some((permission) => user.permissions.includes(permission)) : !item.requiredPermission || user.permissions.includes(item.requiredPermission));
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(-2).map((part) => part[0] ?? '').join('').toLocaleUpperCase('vi-VN');
}

export function roleLabel(roles: string[]): string {
  const labels: Record<string, string> = {
    SUPER_ADMIN: 'Quản trị viên',
    BRANCH_MANAGER: 'Quản lý chi nhánh',
    COUNSELOR: 'Tư vấn viên',
    ACCOUNTANT: 'Kế toán',
    TEACHER: 'Giảng viên',
    STUDENT: 'Học viên',
  };
  return roles.map((role) => labels[role] ?? role).join(', ');
}

function useCommandPaletteOpen(): [boolean, (value: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => !current);
      }
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  return [open, setOpen];
}

function CommandPalette({
  open,
  onClose,
  items,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  items: DashboardNavItem[];
  onLogout: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('vi-VN');
    return items.filter((item) => `${item.label} ${item.description}`.toLocaleLowerCase('vi-VN').includes(term));
  }, [items, query]);

  if (!open) return null;

  function run(index: number, action: () => void) {
    if (index < 0 || index > filtered.length) return;
    action();
    onClose();
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(filtered.length, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIndex < filtered.length) {
        const item = filtered[activeIndex];
        run(activeIndex, () => navigate(item.to));
      } else {
        run(activeIndex, onLogout);
      }
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/30 px-4 pt-[12vh]" role="presentation" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bảng lệnh nhanh"
        className="w-full max-w-lg overflow-hidden rounded-lg border border-line bg-white shadow-md"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3.5 py-3">
          <Search size={16} strokeWidth={1.75} className="text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Tìm trang hoặc hành động…"
            aria-label="Tìm kiếm lệnh"
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-slate-400"
          />
          <button onClick={onClose} aria-label="Đóng bảng lệnh" className="rounded-md p-1 text-muted hover:bg-slate-50">
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
        <div className="max-h-80 overflow-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted">Không tìm thấy trang phù hợp.</div>
          ) : (
            filtered.map((item, index) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.to}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => run(index, () => navigate(item.to))}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left ${activeIndex === index ? 'bg-slate-50' : ''}`}
                >
                  <Icon size={17} strokeWidth={1.75} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{item.label}</span>
                    <span className="mt-0.5 block text-xs text-muted">{item.description}</span>
                  </span>
                </button>
              );
            })
          )}
          <button
            onMouseEnter={() => setActiveIndex(filtered.length)}
            onClick={() => run(filtered.length, onLogout)}
            className={`mt-1 flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left ${activeIndex === filtered.length ? 'bg-slate-50' : ''}`}
          >
            <LogOut size={17} strokeWidth={1.75} className="shrink-0 text-muted" />
            <span className="text-sm font-medium text-ink">Đăng xuất</span>
          </button>
        </div>
        <div className="flex items-center justify-between border-t border-line px-3.5 py-2 text-[11px] text-muted">
          <span>Dùng ↑ ↓ để chọn, Enter để mở</span>
          <span className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 font-mono text-[10px]">Esc</span>
        </div>
      </div>
    </div>
  );
}

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useCommandPaletteOpen();
  const notifications = useQuery({ queryKey: ['notifications', 'header'], queryFn: () => apiFetch<{ rows: Array<{ id: string; title: string; body: string; isRead: boolean; createdAt: string }>; unreadCount: number }>('/api/notifications?limit=8'), enabled: Boolean(user?.permissions.includes('notification.view')), refetchInterval: user?.permissions.includes('notification.view') ? 60000 : false });
  const branch = useQuery({ queryKey: ['header-branch', user?.branchId], queryFn: () => apiFetch<{ branch: { name: string } }>(`/api/branches/${user?.branchId}`), enabled: Boolean(user?.branchId && (user.permissions.includes('branch.view') || user.permissions.includes('system.manage'))), staleTime: 5 * 60 * 1000 });

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setMobileNavOpen(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKeyDown); };
  }, [mobileNavOpen]);

  if (!user) return null;
  const items = navItemsForUser(user);
  const activeTitle = [...items].sort((a, b) => b.to.length - a.to.length).find((item) => location.pathname === item.to || (item.to !== '/admin' && location.pathname.startsWith(`${item.to}/`)))?.label ?? 'Meridian';

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const sidebar = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-[72px] items-center gap-3 border-b border-line px-5">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-white shadow-sm"><GraduationCap size={20} strokeWidth={1.9} /></span>
        <span className="min-w-0"><span className="block font-display text-[15px] font-bold tracking-tight text-ink">Meridian</span><span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">English ERP</span></span>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Điều hướng quản trị">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/admin'}
              className={({ isActive }) =>
                `group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                  isActive ? 'bg-blue-50 text-brand' : 'text-muted hover:bg-slate-50 hover:text-ink'
                }`
              }
            >
              {({ isActive }) => <>
                <Icon size={17} strokeWidth={1.8} className={isActive ? 'text-brand' : 'text-slate-400 group-hover:text-brand'} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {isActive && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />}
              </>}
            </NavLink>
          );
        })}
      </nav>
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
            {initials(user.fullName)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium text-ink">{user.fullName}</span>
            <span className="block truncate text-[11px] text-muted">{roleLabel(user.roles)}</span>
            {user.branchId && (user.permissions.includes('branch.view') || user.permissions.includes('system.manage')) && branch.data?.data.branch.name && <span className="block truncate text-[10px] text-slate-400">{branch.data.data.branch.name}</span>}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-line bg-white lg:block">{sidebar}</aside>

      <div className={`fixed inset-0 z-40 lg:hidden ${mobileNavOpen ? 'pointer-events-auto' : 'pointer-events-none'}`} role="presentation" aria-hidden={!mobileNavOpen}>
        <div className={`absolute inset-0 bg-slate-950/35 transition-opacity duration-200 ${mobileNavOpen ? 'opacity-100' : 'opacity-0'}`} onClick={() => setMobileNavOpen(false)} />
        <aside className={`relative h-full w-[min(19rem,86vw)] border-r border-line bg-white shadow-[var(--shadow-float)] transition-transform duration-200 ease-out ${mobileNavOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <button
            onClick={() => setMobileNavOpen(false)}
            aria-label="Đóng menu"
            tabIndex={mobileNavOpen ? 0 : -1}
            className="absolute right-2 top-4 z-10 rounded-lg p-2 text-muted hover:bg-slate-50"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
          {sidebar}
        </aside>
      </div>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-line bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileNavOpen(true)}
              aria-label="Mở menu"
              className="rounded-md border border-line p-2 text-muted lg:hidden"
            >
              <Menu size={18} strokeWidth={1.75} />
            </button>
            <span className="min-w-0 truncate text-sm font-semibold text-ink">{activeTitle}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <span className="hidden h-8 w-8 shrink-0 place-items-center rounded-full bg-blue-50 text-[10px] font-bold text-brand sm:grid xl:hidden">{initials(user.fullName)}</span>
            <div className="hidden min-w-0 text-right xl:block">
              <p className="max-w-48 truncate text-[11px] font-semibold text-ink">{roleLabel(user.roles)}</p>
              {user.branchId && <p className="max-w-48 truncate text-[10px] text-muted">{branch.data?.data.branch.name ?? 'Đang tải chi nhánh…'}</p>}
            </div>
            <button
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-line px-2 py-2 text-xs text-muted hover:bg-slate-50 sm:px-3"
              aria-label="Mở bảng lệnh nhanh Ctrl K"
            >
              <Command size={15} strokeWidth={1.75} />
              <span className="hidden sm:inline">Tìm nhanh</span>
              <kbd className="hidden rounded border border-line bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] md:inline">Ctrl K</kbd>
            </button>
            {user.permissions.includes('notification.view') && <Link to="/support" aria-label={`Thông báo, ${notifications.data?.data.unreadCount ?? 0} chưa đọc`} className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line text-muted hover:bg-slate-50"><Bell size={15} strokeWidth={1.75}/>{Boolean(notifications.data?.data.unreadCount) && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-semibold text-white">{notifications.data?.data.unreadCount}</span>}</Link>}
            <button
              onClick={() => void handleLogout()}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-line px-2 text-xs font-medium text-muted hover:bg-slate-50 sm:px-3"
              aria-label="Đăng xuất"
            >
              <LogOut size={15} strokeWidth={1.75} />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </header>
        <div className="p-4 sm:p-6">
          <Outlet />
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={items}
        onLogout={() => void handleLogout()}
      />
    </div>
  );
}
