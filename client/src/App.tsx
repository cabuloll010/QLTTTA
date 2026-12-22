import { Link, Navigate, Route, Routes } from 'react-router-dom';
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
import LeadPipelinePage from './features/crm/LeadPipelinePage';
import VouchersPage from './features/vouchers/VouchersPage';
import StudentsPage from './features/students/StudentsPage';
import RetentionPage from './features/students/RetentionPage';
import TeacherAttendancePage from './features/attendance/TeacherAttendancePage';
import PortalAttendancePage from './features/attendance/PortalAttendancePage';
import LmsPage from './features/attendance/LmsPage';
import ExamsPage from './features/attendance/ExamsPage';
import GradebookPage from './features/grades/GradebookPage';
import CertificatesPage from './features/certificates/CertificatesPage';
import FinancePage from './features/finance/FinancePage';
import ProfitabilityPage from './features/finance/ProfitabilityPage';
import SupportPage from './features/support/SupportPage';
import RoleDashboardPage from './features/reports/RoleDashboardPage';
import AiPage from './features/ai/AiPage';
import AiInsightsPanel from './features/ai/AiInsightsPanel';
import PayrollPage from './features/payroll/PayrollPage';
import { RequireAnyPermission } from './app/RouteGuards';
import VerifyPage from './features/certificates/VerifyPage';
import { PublicBranchesPage, PublicCoursesPage } from './features/public/PublicPages';
import LeadForm from './features/public/LeadForm';
import PlacementTestPage from './features/public/PlacementTestPage';

import { usePublicRows, CourseCards, BranchCards, State } from './features/public/PublicPages';
function PublicHomeCourses() { const data = usePublicRows<{ id: string; code: string; name: string; track: string; levelFrom: string; levelTo: string; totalSessions: number; durationMinutes: number; tuitionFee: string; description: string | null }>('/api/public/courses', 'courses'); return <State data={data} noun="khóa học"><CourseCards items={data.rows.slice(0, 6)} /></State>; }
function PublicHomeBranches() { const data = usePublicRows<{ id: string; code: string; name: string; address: string; phone: string; email: string | null }>('/api/public/branches', 'branches'); return <State data={data} noun="chi nhánh"><BranchCards items={data.rows} /></State>; }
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
            <a href="#dang-ky" className="rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white">Đăng ký tư vấn</a>
            <Link to="/placement-test" className="rounded-md border border-line bg-white px-4 py-2.5 text-sm font-medium text-brand hover:bg-slate-50">
              Thi xếp lớp đầu vào
            </Link>
          </div>
        </div>
      </section>

      <section id="courses" className="border-t border-line bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent">Lộ trình học</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">Khóa học đang tuyển sinh</h2>
          <div className="mt-5"><PublicHomeCourses /></div>
          <Link to="/courses" className="mt-4 inline-flex text-sm font-semibold text-brand">Xem tất cả khóa học</Link>
        </div>
      </section>

      <section id="branches" className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent">Cơ sở</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">Các chi nhánh đang hoạt động</h2>
          <div className="mt-5"><PublicHomeBranches /></div>
          <Link to="/branches" className="mt-4 inline-flex text-sm font-semibold text-brand">Xem tất cả chi nhánh</Link>
        </div>
      </section>
      <LeadForm />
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
      {user.permissions.includes('ticket.view') && <Link to="/support" className="flex min-h-12 items-center justify-between rounded-lg border border-line bg-white px-4 text-sm font-medium text-brand">Hỗ trợ & Thông báo <span aria-hidden="true">→</span></Link>}
      {user.permissions.includes('finance.view') && <Link to="/finance" className="flex min-h-12 items-center justify-between rounded-lg border border-line bg-white px-4 text-sm font-medium text-brand">Học phí & hóa đơn <span aria-hidden="true">→</span></Link>}
      {user.permissions.includes('certificate.view') && <Link to="/portal/certificates" className="flex min-h-12 items-center justify-between rounded-lg border border-line bg-white px-4 text-sm font-medium text-brand">Chứng chỉ hoàn thành <span aria-hidden="true">→</span></Link>}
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
          <Route path="/courses" element={<PublicCoursesPage />} />
          <Route path="/branches" element={<PublicBranchesPage />} />
          <Route path="/placement-test" element={<PlacementTestPage />} />
          <Route path="/verify/:code" element={<VerifyPage />} />
        </Route>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <DashboardLayout />
            </RequireAuth>
          }
        >
          <Route path="/admin" element={<RequireAnyPermission permissions={['system.manage', 'branch.view', 'class.manage', 'enrollment.approve', 'crm.view', 'finance.view', 'finance.export', 'payroll.manage', 'payroll.approve', 'payroll.view_own', 'lms.view', 'lms.grade', 'enrollment.view']}><RoleDashboardPage /></RequireAnyPermission>} />
          <Route
            path="/admin/security"
            element={
              <RequirePermission permission="audit.view">
                <SecurityPage />
              </RequirePermission>
            }
          />
          <Route
            path="/crm"
            element={
              <RequirePermission permission="crm.view">
                <LeadPipelinePage />
              </RequirePermission>
            }
          />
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
          <Route
            path="/erp/vouchers"
            element={
              <RequirePermission permission="finance.invoice_manage">
                <VouchersPage />
              </RequirePermission>
            }
          />
          <Route path="/erp/retention" element={<RequirePermission permission="crm.view"><RetentionPage /></RequirePermission>} />
          <Route path="/erp/attendance" element={<RequirePermission permission="attendance.manage"><TeacherAttendancePage /></RequirePermission>} />
          <Route path="/erp/lms" element={<RequirePermission permission="lms.view"><LmsPage /></RequirePermission>} />
          <Route path="/erp/exams" element={<RequirePermission permission="lms.view"><ExamsPage /></RequirePermission>} />
          <Route path="/erp/grades" element={<RequirePermission permission="lms.view"><GradebookPage /></RequirePermission>} />
          <Route path="/erp/certificates" element={<RequirePermission permission="certificate.view"><CertificatesPage /></RequirePermission>} />
          <Route
            path="/erp/students"
            element={
              <RequirePermission permission="enrollment.view">
                <StudentsPage />
              </RequirePermission>
            }
          />
          <Route path="/erp" element={<PlaceholderPage title="Vận hành" description="Lớp học, phòng học, thiết bị và lịch dạy." />} />

          <Route path="/finance" element={<RequirePermission permission="finance.view"><FinancePage /></RequirePermission>} />
          <Route path="/finance/profitability" element={<RequirePermission permission="finance.view"><ProfitabilityPage /></RequirePermission>} />
          <Route path="/support" element={<RequireAnyPermission permissions={['ticket.view', 'ticket.create', 'ticket.resolve', 'notification.view']}><SupportPage /></RequireAnyPermission>} />
          <Route path="/erp/payroll" element={<RequireAnyPermission permissions={['payroll.manage', 'payroll.approve', 'payroll.view_own']}><PayrollPage /></RequireAnyPermission>} />
          <Route path="/ai" element={<RequireAnyPermission permissions={['ai.chatbot', 'ai.text_to_sql', 'system.manage']}><AiPage /></RequireAnyPermission>} />
          <Route path="/ai/insights" element={<RequireAnyPermission permissions={['ai.forecast', 'ai.dropout_risk', 'system.manage']}><AiInsightsPanel /></RequireAnyPermission>} />
          <Route path="/ai/insights" element={<RequireAnyPermission permissions={['ai.forecast', 'ai.dropout_risk', 'system.manage']}><AiInsightsPanel /></RequireAnyPermission>} />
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
          <Route path="/portal/attendance" element={<RequirePermission permission="attendance.checkin"><PortalAttendancePage /></RequirePermission>} />
          <Route path="/portal/lms" element={<RequirePermission permission="lms.view"><LmsPage /></RequirePermission>} />
          <Route path="/portal/exams" element={<RequirePermission permission="lms.view"><ExamsPage /></RequirePermission>} />
          <Route path="/portal/grades" element={<RequirePermission permission="lms.view"><GradebookPage /></RequirePermission>} />
          <Route path="/portal/certificates" element={<RequirePermission permission="certificate.view"><CertificatesPage /></RequirePermission>} />
          <Route path="/portal/profile" element={<PortalPlaceholder title="Cá nhân" description="Thông tin tài khoản và bảo mật của bạn." />} />
        </Route>
        <Route path="/dashboard" element={<RequireAuth><AuthenticatedIndex /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
