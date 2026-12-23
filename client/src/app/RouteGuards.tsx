import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { defaultLandingPath, isStudentUser, useAuth } from './AuthProvider';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-muted" role="status" aria-label="Đang kiểm tra phiên đăng nhập">
        <LoaderCircle size={22} strokeWidth={1.75} className="animate-spin" />
      </div>
    );
  }
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <>{children}</>;
}

export function RequireStudent({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-muted" role="status" aria-label="Đang kiểm tra phiên đăng nhập">
        <LoaderCircle size={22} strokeWidth={1.75} className="animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!isStudentUser(user)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { status, user, hasPermission } = useAuth();
  if (status === 'loading') {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted" role="status" aria-label="Đang kiểm tra quyền truy cập">
        <LoaderCircle size={20} strokeWidth={1.75} className="animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!hasPermission(permission)) {
    const fallback = defaultLandingPath(user);
    return <Navigate to={fallback === '/admin/security' ? '/admin' : fallback} replace />;
  }
  return <>{children}</>;
}


export function RequireAnyPermission({ permissions, children }: { permissions: string[]; children: ReactNode }) {
  const { status, user, hasPermission } = useAuth();
  if (status === 'loading') {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted" role="status" aria-label="Đang kiểm tra quyền truy cập">
        <LoaderCircle size={20} strokeWidth={1.75} className="animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!permissions.some((permission) => hasPermission(permission))) {
    const fallback = defaultLandingPath(user);
    return <Navigate to={fallback === '/admin/security' ? '/admin' : fallback} replace />;
  }
  return <>{children}</>;
}
