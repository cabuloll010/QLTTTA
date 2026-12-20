import { Link, Outlet } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';

export default function PublicLayout() {
  const { status, user } = useAuth();
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link to="/" className="flex items-center gap-2 text-base font-semibold tracking-tight text-brand">
            <GraduationCap size={22} strokeWidth={1.75} />
            Meridian English
          </Link>
          <nav className="flex items-center gap-3" aria-label="Điều hướng công khai">
            <Link to="/#courses" className="hidden rounded-md px-3 py-2 text-sm text-muted hover:text-ink sm:inline-block">
              Khóa học
            </Link>
            <Link to="/#branches" className="hidden rounded-md px-3 py-2 text-sm text-muted hover:text-ink sm:inline-block">
              Chi nhánh
            </Link>
            {status === 'authenticated' && user ? (
              <Link to="/admin" className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-blue-900">
                Vào hệ thống
              </Link>
            ) : (
              <Link to="/login" className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-blue-900">
                Đăng nhập
              </Link>
            )}
          </nav>
        </div>
      </header>
      <Outlet />
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <span>Meridian English · Trung tâm Anh ngữ đa chi nhánh TP.HCM</span>
          <span>Cơ sở Thủ Đức · Bình Thạnh · Tân Phú</span>
        </div>
      </footer>
    </div>
  );
}
