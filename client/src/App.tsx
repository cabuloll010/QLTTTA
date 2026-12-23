import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { ArrowRight, BookOpenCheck, CalendarDays, Check, Clock3, GraduationCap, MapPin, ShieldCheck, UsersRound } from 'lucide-react';
import { AuthProvider, defaultLandingPath, useAuth } from './app/AuthProvider';
import { RequireAuth, RequirePermission, RequireStudent } from './app/RouteGuards';
import PublicLayout from './components/layout/PublicLayout';
import DashboardLayout from './components/layout/DashboardLayout';
import PortalMobileLayout from './components/layout/PortalMobileLayout';
import LoginPage from './features/auth/LoginPage';
import PortalProfilePage from './features/auth/PortalProfilePage';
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
function PublicHomeCourses() { const data = usePublicRows<{ id: string; code: string; name: string; track: string; levelFrom: string; levelTo: string; totalSessions: number; durationMinutes: number; tuitionFee: string; description: string | null }>('/api/public/courses', 'courses'); const publicRows = data.rows.filter((course) => !/^(EN-C-|TEST-|DEMO-|TMP-)/i.test(course.code)); return <State data={{ ...data, rows: publicRows }} noun="khóa học"><CourseCards items={publicRows.slice(0, 6)} /></State>; }
function PublicHomeBranches() { const data = usePublicRows<{ id: string; code: string; name: string; address: string; phone: string; email: string | null }>('/api/public/branches', 'branches'); return <State data={data} noun="chi nhánh"><BranchCards items={data.rows} /></State>; }
function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:py-20 lg:grid-cols-[1.04fr_0.96fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-brand">
              <MapPin size={13} /> Trung tâm Anh ngữ đa chi nhánh · TP.HCM
            </p>
            <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[52px]">
              Tiếng Anh tiến bộ thật, lộ trình rõ ràng từ buổi học đầu tiên.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-muted">
              Meridian English đồng hành cùng học viên ở Thủ Đức, Bình Thạnh và Tân Phú với lộ trình cá nhân hóa, giảng viên tận tâm và tiến độ được theo dõi minh bạch.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/placement-test" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand px-5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-strong">
                Thi xếp lớp miễn phí <ArrowRight size={16} />
              </Link>
              <a href="#dang-ky" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line bg-white px-5 text-sm font-semibold text-ink transition hover:border-brand/30 hover:bg-slate-50">
                Đăng ký tư vấn
              </a>
            </div>
            <div className="mt-9 grid max-w-xl grid-cols-3 gap-3 border-t border-line pt-6">
              {[[UsersRound, '3', 'cơ sở TP.HCM'], [BookOpenCheck, '22', 'phân hệ quản trị'], [ShieldCheck, '6', 'vai trò truy cập']].map(([Icon, value, label]) => {
                const TrendIcon = Icon as typeof UsersRound;
                return <div key={label as string}><TrendIcon size={18} className="text-accent" /><p className="mt-2 font-display text-2xl font-extrabold tabular-nums text-ink">{value as string}</p><p className="mt-0.5 text-[11px] leading-4 text-muted">{label as string}</p></div>;
              })}
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-md">
            <div aria-hidden="true" className="absolute -left-10 top-10 h-36 w-36 rounded-full bg-emerald-100/70 blur-2xl" />
            <div aria-hidden="true" className="absolute -right-8 bottom-8 h-44 w-44 rounded-full bg-blue-100/80 blur-2xl" />
            <div className="relative rounded-[26px] border border-line bg-white p-5 shadow-[var(--shadow-float)]">
              <div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-accent">Minh họa lộ trình</p><h2 className="mt-1 font-display text-lg font-bold">Một tuần học tại Meridian</h2></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">Đang tuyển sinh</span></div>
              <div className="mt-5 space-y-3">
                {[['Giao tiếp A1', 'Thứ 2 · 18:00', 'Buổi 1'], ['TOEIC 550+', 'Thứ 4 · 18:30', 'Buổi 1'], ['IELTS Foundation', 'Thứ 7 · 09:00', 'Buổi 1']].map(([name, schedule, date]) => <div key={name} className="flex items-center gap-3 rounded-xl border border-line bg-canvas p-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-brand"><CalendarDays size={17} /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-ink">{name}</p><p className="mt-0.5 text-[11px] text-muted">{schedule} · {date}</p></div></div>)}
              </div>
              <div className="mt-5 rounded-xl bg-brand p-4 text-white">
                <div className="flex items-center justify-between text-[11px] text-blue-100"><span>Kết quả xếp lớp mẫu</span><Clock3 size={14} /></div>
                <div className="mt-2 flex items-center justify-between"><div><p className="font-display text-2xl font-extrabold">A2</p><p className="text-[11px] text-blue-100">Trình độ đề xuất</p></div><div className="text-right"><p className="font-display text-2xl font-extrabold tabular-nums">6.5/10</p><p className="text-[11px] text-blue-100">Điểm tham chiếu</p></div></div>
                <div className="mt-3 flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-[11px]"><Check size={14} className="text-emerald-200" /> Gợi ý lộ trình phù hợp sau bài test</div>
              </div>
            </div>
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
      <section className="rounded-lg border border-line bg-white p-5 sm:p-6">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">Cổng học viên</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">Xin chào, {user.fullName}</h1>
        <p className="mt-1 text-sm text-muted">Theo dõi việc học, học phí và thông báo của bạn tại đây.</p>
      </section>
      <section className="rounded-lg border border-line bg-white p-5 sm:p-6" aria-labelledby="today-class-title">
        <h2 id="today-class-title" className="text-base font-semibold tracking-tight text-ink">Buổi học hôm nay</h2>
        <p className="mt-2 text-sm text-muted">Chưa có buổi học nào hôm nay.</p>
      </section>
      {user.permissions.includes('ticket.view') && <Link to="/portal/support" className="flex min-h-12 items-center justify-between rounded-lg border border-line bg-white px-4 text-sm font-medium text-brand">Hỗ trợ & Thông báo <span aria-hidden="true">→</span></Link>}
      {user.permissions.includes('finance.view') && <Link to="/portal/finance" className="flex min-h-12 items-center justify-between rounded-lg border border-line bg-white px-4 text-sm font-medium text-brand">Học phí & hóa đơn <span aria-hidden="true">→</span></Link>}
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
  if (defaultLandingPath(user) === '/dashboard') return <AdminHome />;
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
              <RequireAnyPermission permissions={['enrollment.create', 'enrollment.approve', 'crm.view', 'class.manage', 'system.manage']}>
                <StudentsPage />
              </RequireAnyPermission>
            }
          />
          <Route path="/erp" element={<PlaceholderPage title="Vận hành" description="Lớp học, phòng học, thiết bị và lịch dạy." />} />

          <Route path="/finance" element={<RequirePermission permission="finance.view"><FinancePage /></RequirePermission>} />
          <Route path="/finance/profitability" element={<RequirePermission permission="finance.pnl_view"><ProfitabilityPage /></RequirePermission>} />
          <Route path="/support" element={<RequireAnyPermission permissions={['ticket.view', 'ticket.create', 'ticket.resolve', 'notification.view']}><SupportPage /></RequireAnyPermission>} />
          <Route path="/erp/payroll" element={<RequireAnyPermission permissions={['payroll.manage', 'payroll.approve', 'payroll.view_own']}><PayrollPage /></RequireAnyPermission>} />
          <Route path="/ai" element={<RequireAnyPermission permissions={['ai.chatbot', 'ai.text_to_sql', 'system.manage']}><AiPage /></RequireAnyPermission>} />
          <Route path="/ai/insights" element={<RequireAnyPermission permissions={['ai.forecast', 'ai.dropout_risk', 'system.manage']}><AiInsightsPanel /></RequireAnyPermission>} />
        </Route>
        <Route
          element={
            <RequireAuth>
              <RequireStudent>
                <PortalMobileLayout />
              </RequireStudent>
            </RequireAuth>
          }
        >
          <Route path="/portal" element={<PortalIndex />} />
          <Route path="/portal/schedule" element={<PortalPlaceholder title="Lịch học" description="Lịch học cá nhân của bạn sẽ hiển thị tại đây." />} />
          <Route path="/portal/attendance" element={<RequirePermission permission="attendance.checkin"><PortalAttendancePage /></RequirePermission>} />
          <Route path="/portal/lms" element={<RequirePermission permission="lms.view"><LmsPage /></RequirePermission>} />
          <Route path="/portal/exams" element={<RequirePermission permission="lms.view"><ExamsPage /></RequirePermission>} />
          <Route path="/portal/grades" element={<RequirePermission permission="lms.view"><GradebookPage /></RequirePermission>} />
          <Route path="/portal/finance" element={<RequirePermission permission="finance.view"><FinancePage /></RequirePermission>} />
          <Route path="/portal/certificates" element={<RequirePermission permission="certificate.view"><CertificatesPage /></RequirePermission>} />
          <Route path="/portal/support" element={<RequireAnyPermission permissions={['ticket.view', 'ticket.create', 'ticket.resolve', 'notification.view']}><SupportPage /></RequireAnyPermission>} />
          <Route path="/portal/profile" element={<PortalProfilePage />} />
        </Route>
        <Route path="/dashboard" element={<RequireAuth><AuthenticatedIndex /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
