import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Award, Bell, BookOpen, CalendarDays, ClipboardList, Home, LogOut, MoreHorizontal, QrCode, UserRound, Wallet, ChartNoAxesCombined, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';
import { roleLabel } from './DashboardLayout';

interface PortalNavItem {
  to: string;
  label: string;
  short: string;
  icon: LucideIcon;
  end: boolean;
  permission: string;
  /** Hiển thị ở thanh điều hướng đáy (mobile) như mục chính. */
  primary: boolean;
  /** Hiển thị trong sidebar desktop. */
  desktop: boolean;
}

// Mobile: tối đa 5 mục đáy (4 mục chính + "Thêm"). Desktop: sidebar gọn đúng các mục học viên.
const PORTAL_NAV: PortalNavItem[] = [
  { to: '/portal', label: 'Tổng quan', short: 'Trang chủ', icon: Home, end: true, permission: '', primary: true, desktop: true },
  { to: '/portal/schedule', label: 'Lịch học', short: 'Lịch học', icon: CalendarDays, end: false, permission: '', primary: true, desktop: false },
  { to: '/portal/lms', label: 'Học liệu & Bài tập', short: 'Học liệu', icon: BookOpen, end: false, permission: 'lms.view', primary: true, desktop: true },
  { to: '/portal/grades', label: 'Bảng điểm & Đánh giá', short: 'Bảng điểm', icon: ChartNoAxesCombined, end: false, permission: 'lms.view', primary: true, desktop: true },
  { to: '/portal/finance', label: 'Học phí & Hóa đơn', short: 'Học phí', icon: Wallet, end: false, permission: 'finance.view', primary: false, desktop: true },
  { to: '/portal/exams', label: 'Ngân hàng & Thi online', short: 'Thi online', icon: ClipboardList, end: false, permission: 'lms.view', primary: false, desktop: true },
  { to: '/portal/certificates', label: 'Chứng chỉ hoàn thành', short: 'Chứng chỉ', icon: Award, end: false, permission: 'certificate.view', primary: false, desktop: true },
  { to: '/portal/support', label: 'Hỗ trợ & Thông báo', short: 'Hỗ trợ', icon: Bell, end: false, permission: 'ticket.view', primary: false, desktop: true },
  { to: '/portal/attendance', label: 'Điểm danh', short: 'Điểm danh', icon: QrCode, end: false, permission: 'attendance.checkin', primary: false, desktop: false },
  { to: '/portal/profile', label: 'Cá nhân', short: 'Cá nhân', icon: UserRound, end: false, permission: '', primary: false, desktop: true },
];

export default function PortalMobileLayout() {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  if (!user) return null;

  const allowed = PORTAL_NAV.filter((item) => !item.permission || hasPermission(item.permission));
  const bottomPrimary = allowed.filter((item) => item.primary);
  const bottomMore = allowed.filter((item) => !item.primary);
  const sidebarItems = allowed.filter((item) => item.desktop);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-white lg:flex">
        <div className="flex h-[72px] items-center gap-3 border-b border-line px-5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-white shadow-sm" aria-hidden="true">
            <Home size={18} strokeWidth={1.9} />
          </span>
          <span className="min-w-0">
            <span className="block font-display text-[15px] font-bold tracking-tight text-ink">Meridian</span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">English ERP</span>
          </span>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Điều hướng học viên">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                    isActive ? 'bg-blue-50 text-brand' : 'text-muted hover:bg-slate-50 hover:text-ink'
                  }`
                }
              >
                <Icon size={17} strokeWidth={1.8} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="border-t border-line p-3">
          <p className="truncate px-2 text-[13px] font-medium text-ink">{user.fullName}</p>
          <p className="truncate px-2 text-[11px] text-muted">{roleLabel(user.roles)}</p>
          <button
            onClick={() => void handleLogout()}
            className="mt-2 inline-flex w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs font-medium text-muted hover:bg-slate-50"
          >
            <LogOut size={15} strokeWidth={1.75} />
            Đăng xuất
          </button>
        </div>
      </aside>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-line bg-white lg:hidden">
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
        <main className="mx-auto max-w-lg px-4 pb-24 pt-4 lg:max-w-5xl lg:px-8 lg:pb-10 lg:pt-8">
          <Outlet />
        </main>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white lg:hidden"
        aria-label="Điều hướng học viên"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {bottomPrimary.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium ${isActive ? 'text-brand' : 'text-muted'}`
                }
              >
                <Icon size={20} strokeWidth={1.75} />
                {item.short}
              </NavLink>
            );
          })}
          {bottomMore.length > 0 && (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              className="flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium text-muted"
            >
              <MoreHorizontal size={20} strokeWidth={1.75} />
              Thêm
            </button>
          )}
        </div>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-40 flex items-end bg-slate-950/35 lg:hidden" onClick={() => setMoreOpen(false)} role="presentation">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Các mục khác"
            className="w-full rounded-t-2xl border-t border-line bg-white p-4"
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-ink">Các mục khác</p>
              <button onClick={() => setMoreOpen(false)} aria-label="Đóng" className="rounded-md p-1.5 text-muted hover:bg-slate-50">
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>
            <ul className="grid grid-cols-2 gap-2">
              {bottomMore.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      onClick={() => setMoreOpen(false)}
                      className={({ isActive }) =>
                        `flex min-h-12 items-center gap-2.5 rounded-lg border border-line px-3 py-2.5 text-sm font-medium ${isActive ? 'border-brand/30 bg-blue-50 text-brand' : 'text-ink'}`
                      }
                    >
                      <Icon size={18} strokeWidth={1.75} className="shrink-0" />
                      {item.short}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
