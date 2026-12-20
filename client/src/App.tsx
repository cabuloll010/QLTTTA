import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, defaultLandingPath, useAuth } from './app/AuthProvider';
import { RequireAuth, RequirePermission } from './app/RouteGuards';
import PublicLayout from './components/layout/PublicLayout';
import DashboardLayout from './components/layout/DashboardLayout';
import PortalMobileLayout from './components/layout/PortalMobileLayout';
import LoginPage from './features/auth/LoginPage';
import SecurityPage from './features/security/SecurityPage';
import BranchesPage from './features/branches/BranchesPage';
import AssetsPage from './features/assets/AssetsPage';
import CoursesPage from './features/courses/CoursesPage';
import TimetablePage from './features/timetable/TimetablePage';

function HomePage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 py-16 sm:py-20">
        <div className="max-w-3xl">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            Trung tâm Anh ngữ đa chi nhánh · TP.HCM
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-[40px] sm:leading-tight">
            Hệ thống quản lý tuyển sinh, vận hành và học vụ Meridian English
          </h1>
          <p className="mt-4 max-w-xl text-muted">
            Cơ sở Thủ Đức, Bình Thạnh và Tân Phú vận hành trên một nền tảng thống
            nhất: CRM tuyển sinh, xếp lịch chống trùng, học vụ và tài chính.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#courses" className="rounded-md bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-900">
              Khám phá khóa học
            </a>
            <a href="#branches" className="rounded-md border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink hover:bg-slate-50">
              Xem chi nhánh
            </a>
          </div>
        </div>
      </section>

      <section id="courses" className="border-t border-line bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent">Lộ trình học</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">Khóa học tiêu biểu</h2>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { name: 'Giao tiếp A1 – B2', detail: 'Xây nền tảng phản xạ nghe nói cho người mới bắt đầu.' },
              { name: 'TOEIC 550+ – 750+', detail: 'Luyện đề theo từng kỹ năng và mục tiêu đầu ra.' },
              { name: 'IELTS Foundation – 6.5+', detail: 'Lộ trình học thuật, chấm bài và phản hồi cá nhân.' },
              { name: 'Tiếng Anh thiếu nhi', detail: 'Lớp học tương tác dành cho học viên nhỏ tuổi.' },
            ].map((course) => (
              <article key={course.name} className="rounded-lg border border-line bg-white p-4">
                <h3 className="text-sm font-semibold text-ink">{course.name}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{course.detail}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="branches" className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent">Cơ sở</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">3 chi nhánh tại TP.HCM</h2>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {[
              ['Cơ sở 1 – Thủ Đức', '12 Võ Văn Ngân, TP. Thủ Đức'],
              ['Cơ sở 2 – Bình Thạnh', '85 Xô Viết Nghệ Tĩnh, Bình Thạnh'],
              ['Cơ sở 3 – Tân Phú', '210 Lũy Bán Bích, Tân Phú'],
            ].map(([name, address]) => (
              <article key={name} className="rounded-lg border border-line bg-white p-4">
                <h3 className="text-sm font-semibold text-ink">{name}</h3>
                <p className="mt-1.5 text-sm text-muted">{address}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return (
    <section className="rounded-lg border border-line bg-white p-5 sm:p-6">
      <h1 className="text-[22px] font-semibold tracking-tight text-ink">{title}</h1>
      <p className="mt-2 max-w-xl text-sm leading-6 text-muted">{description}</p>
      <p className="mt-4 text-xs text-muted">Phân hệ nghiệp vụ sẽ được hoàn thiện tại các lát dọc tiếp theo.</p>
    </section>
  );
}

function AdminHome() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <PlaceholderPage
      title={`Xin chào, ${user.fullName}`}
      description={user.permissions.includes('audit.view')
        ? 'Bạn đang đăng nhập vào khu vực quản trị. Dùng bảng lệnh Ctrl+K hoặc thanh điều hướng để mở các phân hệ bạn có quyền.'
        : 'Bạn đang đăng nhập vào khu vực quản trị. Các phân hệ hiển thị theo quyền được cấp từ máy chủ.'}
    />
  );
}

function PortalPlaceholder({ title, description }: { title: string; description: string }) {
  return (
    <section className="rounded-lg border border-line bg-white p-4">
      <h1 className="text-lg font-semibold tracking-tight text-ink">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
    </section>
  );
}

function AdminIndex() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <AdminHome />;
}

function PortalIndex() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  const fallback = defaultLandingPath(user) === '/portal' ? '/portal' : '/admin';
  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-line bg-white p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">Mobile Portal</p>
        <h1 className="mt-1 text-lg font-semibold tracking-tight">Xin chào, {user.fullName}</h1>
        <p className="mt-1 text-sm text-muted">Khu vực dành cho học viên và giảng viên trên thiết bị di động.</p>
      </section>
      <PortalPlaceholder title="Buổi học hôm nay" description="Thẻ buổi học và nút điểm danh QR sẽ được nối ở lát dọc Học vụ." />
      {fallback === '/admin' && <NavigatorHint />}
    </div>
  );
}

function NavigatorHint() {
  return <p className="text-xs text-muted">Tài khoản của bạn cũng có quyền truy cập khu vực quản trị.</p>;
}

function AuthenticatedIndex() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={defaultLandingPath(user)} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
        </Route>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <DashboardLayout />
            </RequireAuth>
          }
        >
          <Route path="/admin" element={<AdminIndex />} />
          <Route
            path="/admin/security"
            element={
              <RequirePermission permission="audit.view">
                <SecurityPage />
              </RequirePermission>
            }
          />
          <Route path="/crm" element={<PlaceholderPage title="CRM Tuyển sinh" description="Phễu tư vấn, lịch hẹn test và chăm sóc học viên." />} />
          <Route
            path="/erp/branches"
            element={
              <RequirePermission permission="branch.view">
                <BranchesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/erp/assets"
            element={
              <RequirePermission permission="asset.view">
                <AssetsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/erp/courses"
            element={
              <RequirePermission permission="course.view">
                <CoursesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/erp/timetable"
            element={
              <RequirePermission permission="class.view">
                <TimetablePage />
              </RequirePermission>
            }
          />
          <Route path="/erp" element={<PlaceholderPage title="Vận hành" description="Lớp học, phòng học, thiết bị và lịch dạy." />} />

          <Route path="/finance" element={<PlaceholderPage title="Tài chính" description="Học phí, hóa đơn, thu chi và bảng lương." />} />
        </Route>
        <Route
          element={
            <RequireAuth>
              <PortalMobileLayout />
            </RequireAuth>
          }
        >
          <Route path="/portal" element={<PortalIndex />} />
          <Route path="/portal/schedule" element={<PortalPlaceholder title="Lịch học" description="Lịch học cá nhân của bạn sẽ hiển thị tại đây." />} />
          <Route path="/portal/attendance" element={<PortalPlaceholder title="Điểm danh" description="Quét mã QR động tại lớp để điểm danh." />} />
          <Route path="/portal/profile" element={<PortalPlaceholder title="Cá nhân" description="Thông tin tài khoản và bảo mật của bạn." />} />
        </Route>
        <Route path="/dashboard" element={<RequireAuth><AuthenticatedIndex /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
