import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Award, Bell, BookOpen, CalendarDays, ClipboardList, Home, QrCode, UserRound, Wallet, ChartNoAxesCombined } from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';
import { roleLabel } from './DashboardLayout';

const PORTAL_NAV = [
  { to: '/portal', label: 'Tổng quan', icon: Home, end: true, permission: '' },
  { to: '/portal/schedule', label: 'Lịch học', icon: CalendarDays, end: false, permission: '' },
  { to: '/portal/attendance', label: 'Điểm danh', icon: QrCode, end: false, permission: 'attendance.checkin' },
  { to: '/portal/finance', label: 'Học phí', icon: Wallet, end: false, permission: 'finance.view' },
  { to: '/portal/lms', label: 'Học liệu', icon: BookOpen, end: false, permission: 'lms.view' },
  { to: '/portal/exams', label: 'Thi online', icon: ClipboardList, end: false, permission: 'lms.view' },
  { to: '/portal/grades', label: 'Bảng điểm', icon: ChartNoAxesCombined, end: false, permission: 'lms.view' },
  { to: '/portal/certificates', label: 'Chứng chỉ', icon: Award, end: false, permission: 'certificate.view' },
  { to: '/portal/support', label: 'Hỗ trợ', icon: Bell, end: false, permission: 'ticket.view' },
  { to: '/portal/profile', label: 'Cá nhân', icon: UserRound, end: false, permission: '' },
];

export default function PortalMobileLayout() {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  const items = PORTAL_NAV.filter((item) => !item.permission || hasPermission(item.permission));

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-brand">Meridian English</p>
            <p className="truncate text-[11px] text-muted">{user.fullName} · {roleLabel(user.roles)}</p>
          </div>
          <button onClick={() => void handleLogout()} className="rounded-md border border-line px-3 py-1.5 text-xs font-medium text-muted">
            Đăng xuất
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-lg px-4 pb-24 pt-4">
        <Outlet />
      </main>
      <nav
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white"
        aria-label="Điều hướng học viên"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium ${
                    isActive ? 'text-brand' : 'text-muted'
                  }`
                }
              >
                <Icon size={20} strokeWidth={1.75} />
                {item.label}
              </NavLink>
            );
          })}
        </div>
      </nav>
      <Link to="/" className="sr-only">Trang công khai</Link>
    </div>
  );
}
