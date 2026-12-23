import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import { Prisma, PrismaClient, type Course } from '@prisma/client';

// Seed chạy lặp an toàn: mọi bản ghi có id/khóa unique ổn định (upsert), không nhân đôi dữ liệu.
dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });

const prisma = new PrismaClient();
const TODAY = new Date(Date.UTC(2026, 11, 20, 12)); // mốc 20/12/2026 (múi giờ VN ~ trưa)
const DAY = 86400000;

/** UUID v4-dạng ổn định từ chuỗi khóa, để seed lặp không tạo bản ghi mới. */
function sid(key: string): string {
  const h = createHash('md5').update(`meridian-seed:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12));
const dec = (n: number) => new Prisma.Decimal(n);

const LAST_NAMES = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ'];
const MID_NAMES = ['Minh', 'Thanh', 'Ngọc', 'Gia', 'Quốc', 'Hoàng', 'Thảo', 'Bảo', 'Khánh', 'Thu', 'Đức', 'Hà'];
const GIVEN_NAMES = ['Anh', 'Huy', 'Yến', 'Khải', 'Trân', 'Bảo', 'Tâm', 'Linh', 'Khang', 'Nguyên', 'Tuấn', 'My', 'Nam', 'Ánh', 'Hân', 'Long', 'Châu', 'Quân', 'Thảo', 'Đăng', 'Diệp', 'Đạt', 'Vy', 'Triết', 'Phúc', 'Ngọc', 'Đức', 'Hương'];
/** Tên Việt Nam tự nhiên, xác định theo chỉ số (không dùng tên Tây giả lập). */
function viName(i: number): string {
  return `${LAST_NAMES[i % LAST_NAMES.length]} ${MID_NAMES[(i * 7) % MID_NAMES.length]} ${GIVEN_NAMES[(i * 11) % GIVEN_NAMES.length]}`;
}

const BRANCHES = [
  { code: 'CS1-TD', name: 'Cơ sở 1 – Thủ Đức', address: '12 Võ Văn Ngân, TP. Thủ Đức, TP. Hồ Chí Minh', phone: '02837220001', rooms: 8 },
  { code: 'CS2-BT', name: 'Cơ sở 2 – Bình Thạnh', address: '85 Xô Viết Nghệ Tĩnh, Bình Thạnh, TP. Hồ Chí Minh', phone: '02837220002', rooms: 6 },
  { code: 'CS3-TP', name: 'Cơ sở 3 – Tân Phú', address: '210 Lũy Bán Bích, Tân Phú, TP. Hồ Chí Minh', phone: '02837220003', rooms: 6 },
];

const PERMISSIONS = [
  'crm.view', 'crm.create', 'crm.update', 'crm.assign', 'crm.export',
  'branch.view', 'branch.manage', 'room.view', 'room.manage', 'asset.view', 'asset.manage',
  'course.view', 'course.manage', 'class.view', 'class.manage', 'schedule.view', 'schedule.manage', 'schedule.override_conflict',
  'enrollment.view', 'enrollment.create', 'enrollment.request', 'enrollment.approve',
  'attendance.view', 'attendance.checkin', 'attendance.manage',
  'lms.view', 'lms.manage_material', 'lms.grade', 'lms.submit', 'lms.take_exam', 'lms.manage_exam',
  'certificate.view', 'certificate.issue', 'certificate.revoke',
  'finance.view', 'finance.invoice_manage', 'finance.payment_record', 'finance.refund_approve', 'finance.expense_manage', 'finance.export',
  'finance.pnl_view',
  'payroll.view_own', 'payroll.manage', 'payroll.approve',
  'ticket.view', 'ticket.create', 'ticket.resolve', 'notification.view', 'notification.broadcast',
  'rbac.view', 'rbac.manage', 'audit.view', 'audit.manage', 'system.view', 'system.manage',
  'ai.chatbot', 'ai.text_to_sql', 'ai.writing_assist', 'ai.question_gen', 'ai.ocr', 'ai.forecast', 'ai.dropout_risk',
];

/** Ma trận quyền mặc định: '*' = toàn quyền; tiền tố kết thúc bằng '.' = cả module; còn lại là khớp chính xác. */
const ROLE_MATRIX: Record<string, { name: string; grants: string[] }> = {
  SUPER_ADMIN: { name: 'Quản trị viên toàn hệ thống', grants: ['*'] },
  BRANCH_MANAGER: { name: 'Quản lý chi nhánh / Giáo vụ', grants: ['branch.', 'room.', 'asset.', 'course.', 'class.', 'schedule.', 'enrollment.', 'attendance.', 'lms.view', 'lms.manage_material', 'lms.manage_exam', 'certificate.view', 'certificate.issue', 'certificate.revoke', 'ticket.', 'notification.view', 'ai.dropout_risk', 'finance.pnl_view'] },
  COUNSELOR: { name: 'Tư vấn viên', grants: ['crm.', 'enrollment.view', 'enrollment.create', 'enrollment.request', 'course.view', 'class.view', 'ticket.view', 'ticket.create', 'ai.chatbot', 'ai.forecast'] },
  ACCOUNTANT: { name: 'Kế toán', grants: ['finance.', 'payroll.', 'branch.view', 'ticket.view', 'ticket.create', 'notification.view', 'ai.text_to_sql', 'ai.ocr', 'ai.forecast'] },
  TEACHER: { name: 'Giảng viên / Trợ giảng', grants: ['class.view', 'schedule.view', 'attendance.view', 'attendance.checkin', 'attendance.manage', 'lms.view', 'lms.manage_material', 'lms.grade', 'lms.take_exam', 'lms.manage_exam', 'certificate.view', 'payroll.view_own', 'ticket.view', 'ticket.create', 'notification.view', 'ai.writing_assist', 'ai.question_gen'] },
  STUDENT: { name: 'Học viên / Phụ huynh', grants: ['enrollment.view', 'attendance.view', 'attendance.checkin', 'lms.view', 'lms.submit', 'lms.take_exam', 'certificate.view', 'finance.view', 'ticket.view', 'ticket.create', 'notification.view', 'ai.chatbot'] },
};

const COURSES: Array<[string, string, 'COMMUNICATION' | 'TOEIC' | 'IELTS' | 'KIDS' | 'BUSINESS', string, string, number, number]> = [
  ['COM-A1', 'Giao tiếp A1', 'COMMUNICATION', 'Mất gốc', 'A1', 24, 4800000],
  ['COM-A2', 'Giao tiếp A2', 'COMMUNICATION', 'A1', 'A2', 24, 5200000],
  ['COM-B1', 'Giao tiếp B1', 'COMMUNICATION', 'A2', 'B1', 30, 6500000],
  ['COM-B2', 'Giao tiếp B2', 'COMMUNICATION', 'B1', 'B2', 30, 7200000],
  ['TOEIC-550', 'TOEIC 550+', 'TOEIC', '350', '550', 30, 6800000],
  ['TOEIC-750', 'TOEIC 750+', 'TOEIC', '550', '750', 36, 8500000],
  ['IELTS-F', 'IELTS Foundation', 'IELTS', '3.0', '4.5', 30, 7800000],
  ['IELTS-65', 'IELTS 6.5+', 'IELTS', '5.5', '6.5', 36, 12000000],
  ['KIDS-1', 'Tiếng Anh Thiếu nhi', 'KIDS', 'Pre-A1', 'A1', 24, 5600000],
  ['BUS-1', 'Business English', 'BUSINESS', 'B1', 'B2', 24, 9500000],
];

const TEACHERS = [
  { name: 'Nguyễn Minh Thư', email: 'gv.minhthu@meridian.edu.vn', rate: 320000, bilingual: false },
  ...Array.from({ length: 12 }, (_, i) => ({ name: viName(i + 40), email: `giangvien.${pad(i + 2)}@meridian.edu.vn`, rate: 280000 + (i % 5) * 20000, bilingual: false })),
  { name: 'David Miller', email: 'giangvien.14@meridian.edu.vn', rate: 650000, bilingual: true },
  { name: 'Hannah Clarke', email: 'giangvien.15@meridian.edu.vn', rate: 620000, bilingual: true },
];

const DEMO_ACCOUNTS = [
  { role: 'SUPER_ADMIN', email: 'admin@meridian.edu.vn', name: 'Quản trị Meridian', branch: 'CS1-TD', scope: 'Toàn chuỗi (mặc định Thủ Đức)' },
  { role: 'BRANCH_MANAGER', email: 'quanly.thuduc@meridian.edu.vn', name: 'Nguyễn Hoàng Nam', branch: 'CS1-TD', scope: 'Cơ sở 1 – Thủ Đức' },
  { role: 'COUNSELOR', email: 'tuvan.binhthanh@meridian.edu.vn', name: 'Lê Thị Thanh Hà', branch: 'CS2-BT', scope: 'Cơ sở 2 – Bình Thạnh' },
  { role: 'ACCOUNTANT', email: 'ketoan@meridian.edu.vn', name: 'Trần Thu Hương', branch: 'CS1-TD', scope: 'Toàn chuỗi' },
  { role: 'TEACHER', email: 'gv.minhthu@meridian.edu.vn', name: 'Nguyễn Minh Thư', branch: 'CS1-TD', scope: 'Cơ sở 1 – Thủ Đức' },
  { role: 'STUDENT', email: 'hv.minhanh@meridian.edu.vn', name: 'Nguyễn Minh Anh', branch: 'CS1-TD', scope: 'Cơ sở 1 – Thủ Đức' },
];

/** Ghi LOCAL_ACCOUNTS.md (gitignored) từ DEMO_PASSWORD nếu chưa có. Không ghi đè file đã tồn tại. */
function ensureLocalAccounts(demoPassword: string): void {
  // seed.ts nằm ở server/prisma → gốc repo là hai cấp phía trên.
  const file = path.resolve(__dirname, '..', '..', 'LOCAL_ACCOUNTS.md');
  if (fs.existsSync(file)) return;
  const rows = DEMO_ACCOUNTS.map((a) => `| ${a.role} | ${a.email} | ${a.scope} | ${demoPassword} |`);
  const body = [
    '# Tài khoản Demo local',
    '',
    '> Tệp riêng tư (đã nằm trong `.gitignore`). Chỉ dùng trên máy local, không đưa lên Git.',
    '',
    '| Vai trò | Email | Phạm vi | Mật khẩu |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
  fs.writeFileSync(file, body, { flag: 'wx', mode: 0o600 });
}

async function main(): Promise<void> {
  const demoPassword = process.env.DEMO_PASSWORD;
  if (!demoPassword) throw new Error('DEMO_PASSWORD phải có trong .env để seed tài khoản demo.');
  const passwordHash = await bcrypt.hash(demoPassword, 10);
  ensureLocalAccounts(demoPassword);

  await prisma.$transaction(
    async (tx) => {
      // 1. Chi nhánh & phòng học
      const branchRows = new Map<string, { id: string; rooms: Array<{ id: string }> }>();
      for (const b of BRANCHES) {
        const branch = await tx.branch.upsert({
          where: { code: b.code },
          create: { code: b.code, name: b.name, address: b.address, phone: b.phone },
          update: { name: b.name, address: b.address, phone: b.phone, isActive: true },
        });
        const rooms: Array<{ id: string }> = [];
        for (let i = 1; i <= b.rooms; i++) {
          const code = `${b.code}-P${pad(i)}`;
          rooms.push(
            await tx.room.upsert({
              where: { branchId_code: { branchId: branch.id, code } },
              create: { id: sid(`room:${code}`), branchId: branch.id, code, name: `Phòng ${pad(i)}`, floor: Math.ceil(i / 3), capacity: 24 },
              update: {},
            }),
          );
        }
        branchRows.set(b.code, { id: branch.id, rooms });
      }
      const branchId = (code: string) => branchRows.get(code)!.id;

      // 2. Quyền & vai trò (RBAC động)
      const permIds = new Map<string, string>();
      for (const code of PERMISSIONS) {
        const [module, action] = code.split('.');
        const p = await tx.permission.upsert({
          where: { code },
          create: { code, module, action, description: `Quyền ${action} · ${module}` },
          update: { module, action },
        });
        permIds.set(code, p.id);
      }
      const roleIds = new Map<string, string>();
      for (const [code, cfg] of Object.entries(ROLE_MATRIX)) {
        const role = await tx.role.upsert({
          where: { code },
          create: { code, name: cfg.name, isSystem: true },
          update: { name: cfg.name, isSystem: true },
        });
        roleIds.set(code, role.id);
        for (const perm of PERMISSIONS) {
          const granted = cfg.grants.some((g) => (g === '*' ? true : g.endsWith('.') ? perm.startsWith(g) : perm === g));
          if (!granted) continue;
          await tx.rolePermission.upsert({
            where: { roleId_permissionId: { roleId: role.id, permissionId: permIds.get(perm)! } },
            create: { roleId: role.id, permissionId: permIds.get(perm)! },
            update: {},
          });
        }
      }

      const userRole = (userId: string, role: string) =>
        tx.userRole.upsert({
          where: { userId_roleId: { userId, roleId: roleIds.get(role)! } },
          create: { userId, roleId: roleIds.get(role)! },
          update: {},
        });

      // 3. Tài khoản Demo cố định (6 vai trò)
      const demoUserIds = new Map<string, string>();
      for (const a of DEMO_ACCOUNTS) {
        const u = await tx.user.upsert({
          where: { email: a.email },
          create: { email: a.email, fullName: a.name, passwordHash, branchId: branchId(a.branch) },
          update: { fullName: a.name, passwordHash, branchId: branchId(a.branch), status: 'ACTIVE' },
        });
        demoUserIds.set(a.role, u.id);
        await userRole(u.id, a.role);
      }

      // 4. Khóa học & đề cương buổi học
      const courses: Course[] = [];
      for (const [code, name, track, levelFrom, levelTo, totalSessions, fee] of COURSES) {
        const course = await tx.course.upsert({
          where: { code },
          create: { code, name, track, levelFrom, levelTo, totalSessions, tuitionFee: dec(fee), description: `Chương trình ${name}.` },
          update: { name, track, levelFrom, levelTo, totalSessions, tuitionFee: dec(fee), isActive: true },
        });
        courses.push(course);
        const planCount = Math.min(12, Math.max(6, Math.ceil(totalSessions / 3)));
        for (let n = 1; n <= planCount; n++) {
          await tx.lessonPlan.upsert({
            where: { courseId_orderNo: { courseId: course.id, orderNo: n } },
            create: { id: sid(`lp:${code}:${n}`), courseId: course.id, orderNo: n, title: `Buổi ${n}: ${name}`, objectives: `Mục tiêu buổi ${n}`, content: `Từ vựng, ngữ pháp và thực hành ${name}.` },
            update: { title: `Buổi ${n}: ${name}` },
          });
        }
      }

      // 5. Giảng viên
      const teacherIds: Array<{ profileId: string; userId: string; branch: string; rate: number }> = [];
      for (let i = 0; i < TEACHERS.length; i++) {
        const t = TEACHERS[i];
        const branch = BRANCHES[i % 3].code;
        const u = await tx.user.upsert({
          where: { email: t.email },
          create: { email: t.email, fullName: t.name, passwordHash, branchId: branchId(branch) },
          update: { fullName: t.name, passwordHash, branchId: branchId(branch) },
        });
        const profile = await tx.teacherProfile.upsert({
          where: { userId: u.id },
          create: { id: sid(`teacher:${i}`), userId: u.id, teacherCode: `GV${pad(i + 1)}`, specialization: t.bilingual ? 'Giảng viên bản ngữ' : 'Tiếng Anh tổng quát', hourlyRate: dec(t.rate), availability: { days: [1, 2, 3, 4, 5, 6] } },
          update: { hourlyRate: dec(t.rate) },
        });
        await userRole(u.id, 'TEACHER');
        teacherIds.push({ profileId: profile.id, userId: u.id, branch, rate: TEACHERS[i].rate });
      }

      // 6. Lớp học (18 lớp, 6 lớp/chi nhánh, mỗi lớp phòng riêng, lịch không trùng 3 chiều)
      interface ClassRow { id: string; course: Course; branch: string; teacher: (typeof teacherIds)[number]; start: Date; end: Date; status: 'OPEN' | 'ONGOING' | 'COMPLETED' | 'PLANNED'; roomId: string; slot: 'EVE' | 'NIGHT'; }
      const classes: ClassRow[] = [];
      const perBranchIdx: Record<string, number> = { 'CS1-TD': 0, 'CS2-BT': 0, 'CS3-TP': 0 };
      for (let i = 0; i < 18; i++) {
        const course = courses[i % courses.length];
        const branch = BRANCHES[i % 3].code;
        const k = perBranchIdx[branch]++;
        const startMonth = 1 + Math.floor((i * 12) / 18);
        const start = day(2026, startMonth, 5);
        const end = new Date(start.getTime() + course.totalSessions * 3.5 * DAY);
        // Lớp 16–18 (i>=15) dùng khung 19:45 Thứ 3/Thứ 5 để không trùng giảng viên tái sử dụng với 15 GV đầu.
        const slot = i >= 15 ? 'NIGHT' : 'EVE';
        const status = end < TODAY ? 'COMPLETED' : start > TODAY ? 'OPEN' : 'ONGOING';
        const roomId = branchRows.get(branch)!.rooms[k].id;
        const code = `CLS-${pad(i + 1, 3)}`;
        const row = await tx.class.upsert({
          where: { code },
          create: { id: sid(`class:${code}`), code, name: `Lớp ${course.name} ${pad(i + 1)}`, branchId: branchId(branch), courseId: course.id, mainTeacherId: teacherIds[i % teacherIds.length].profileId, maxStudents: 30, minStudents: 8, startDate: start, endDate: end, status },
          update: { startDate: start, endDate: end, status, mainTeacherId: teacherIds[i % teacherIds.length].profileId },
        });
        const times = slot === 'EVE' ? ['18:00', '19:30'] : ['19:45', '21:15'];
        const days = slot === 'EVE' ? [2, 4] : [1, 3];
        for (const d of days) {
          const sched = sid(`sched:${code}:${d}`);
          await tx.classSchedule.upsert({
            where: { id: sched },
            create: { id: sched, classId: row.id, roomId, teacherId: teacherIds[i % teacherIds.length].profileId, dayOfWeek: d, startTime: times[0], endTime: times[1] },
            update: { roomId, teacherId: teacherIds[i % teacherIds.length].profileId, startTime: times[0], endTime: times[1] },
          });
        }
        classes.push({ id: row.id, course, branch, teacher: teacherIds[i % teacherIds.length], start, end, status, roomId, slot });
      }

      // 7. Học viên (450) & ghi danh vào 1 lớp mỗi học viên
      const studentRows: Array<{ profileId: string; userId: string; branch: string }> = [];
      for (let i = 0; i < 450; i++) {
        const branch = BRANCHES[i % 3].code;
        const email = i === 0 ? 'hv.minhanh@meridian.edu.vn' : `hocvien.${pad(i + 1, 3)}@meridian.edu.vn`;
        const name = i === 0 ? 'Nguyễn Minh Anh' : viName(i);
        const age = 9 + (i % 30);
        const u = await tx.user.upsert({
          where: { email },
          create: { email, fullName: name, passwordHash, branchId: branchId(branch) },
          update: { fullName: name, passwordHash, branchId: branchId(branch), status: 'ACTIVE' },
        });
        const minor = age < 18;
        const profile = await tx.studentProfile.upsert({
          where: { userId: u.id },
          create: { id: sid(`student:${i}`), userId: u.id, studentCode: `HV${pad(i + 1, 4)}`, dateOfBirth: day(2026 - age, 1 + (i % 12), 10), gender: i % 2 ? 'Nữ' : 'Nam', address: BRANCHES[i % 3].name, currentLevel: ['Mất gốc', 'A1', 'A2', 'B1', 'TOEIC 450'][i % 5], parentName: minor ? `Phụ huynh ${name}` : null, parentPhone: minor ? `0912${pad(100000 + i, 6)}` : null, parentEmail: minor ? `phuhuynh.${pad(i + 1, 3)}@example.local` : null, joinedAt: day(2026, 1 + (i % 12), 3) },
          update: {},
        });
        // Số điện thoại mẫu cho riêng tài khoản học viên demo (idempotent).
        if (i === 0) await tx.user.update({ where: { id: u.id }, data: { phone: '0909123456' } });
        await userRole(u.id, 'STUDENT');
        studentRows.push({ profileId: profile.id, userId: u.id, branch });
      }

      const enrollmentsByClass = new Map<number, Array<{ id: string; studentIdx: number }>>();
      const enrollmentIds: string[] = [];
      for (let i = 0; i < 450; i++) {
        const ci = i % classes.length;
        const cl = classes[ci];
        const completed = cl.status === 'COMPLETED';
        const status = completed ? 'COMPLETED' : 'ACTIVE';
        const atRisk = i % 29 === 0;
        const used = completed ? cl.course.totalSessions : Math.min(cl.course.totalSessions - 1, i % cl.course.totalSessions);
        const e = await tx.enrollment.upsert({
          where: { studentId_classId: { studentId: studentRows[i].profileId, classId: cl.id } },
          create: { id: sid(`enroll:${i}`), studentId: studentRows[i].profileId, classId: cl.id, tuitionBase: cl.course.tuitionFee, finalTuition: cl.course.tuitionFee, sessionsBought: cl.course.totalSessions, sessionsUsed: used, status, dropoutRiskScore: atRisk ? 78 : 8, dropoutRiskNote: atRisk ? 'Vắng nhiều buổi gần đây, cần tư vấn chủ động.' : null, enrolledAt: cl.start },
          update: { status, sessionsUsed: used, dropoutRiskScore: atRisk ? 78 : 8 },
        });
        enrollmentIds.push(e.id);
        const list = enrollmentsByClass.get(ci) ?? [];
        list.push({ id: e.id, studentIdx: i });
        enrollmentsByClass.set(ci, list);
      }

      // 8. Hóa đơn, đợt thanh toán & giao dịch (12 tháng, có PAID/PARTIAL/OVERDUE/UNPAID)
      for (let i = 0; i < 450; i++) {
        const cl = classes[i % classes.length];
        const total = cl.course.tuitionFee;
        const totalNum = total.toNumber();
        const bucket = i % 10;
        const invoiceStatus = bucket < 5 ? 'PAID' : bucket < 7 ? 'PARTIAL' : bucket < 9 ? 'OVERDUE' : 'UNPAID';
        const paidNum = invoiceStatus === 'PAID' ? totalNum : invoiceStatus === 'PARTIAL' ? Math.floor(totalNum / 2) : 0;
        const invNo = `HD26-${pad(i + 1, 5)}`;
        const invoice = await tx.invoice.upsert({
          where: { invoiceNumber: invNo },
          create: { id: sid(`inv:${invNo}`), invoiceNumber: invNo, branchId: branchId(cl.branch), enrollmentId: enrollmentIds[i], subtotal: total, totalAmount: total, paidAmount: dec(paidNum), dueDate: invoiceStatus === 'OVERDUE' ? day(2026, 1 + (i % 9), 10) : day(2026, 12, 28), status: invoiceStatus },
          update: { paidAmount: dec(paidNum), status: invoiceStatus, totalAmount: total },
        });
        const first = Math.floor(totalNum / 2);
        const parts = [
          { no: 1, amount: first, paid: invoiceStatus === 'PAID' || invoiceStatus === 'PARTIAL', due: day(2026, 1 + (i % 12), 10) },
          { no: 2, amount: totalNum - first, paid: invoiceStatus === 'PAID', due: day(2026, 1 + ((i + 6) % 12), 10) },
        ];
        for (const part of parts) {
          const st = part.paid ? 'PAID' : invoiceStatus === 'OVERDUE' && part.no === 1 ? 'OVERDUE' : 'UNPAID';
          const inst = await tx.invoiceInstallment.upsert({
            where: { invoiceId_installmentNo: { invoiceId: invoice.id, installmentNo: part.no } },
            create: { id: sid(`inst:${invNo}:${part.no}`), invoiceId: invoice.id, installmentNo: part.no, amount: dec(part.amount), paidAmount: dec(part.paid ? part.amount : 0), dueDate: part.due, status: st },
            update: { amount: dec(part.amount), paidAmount: dec(part.paid ? part.amount : 0), status: st },
          });
          if (part.paid) {
            const ref = `SEED-${invNo}-${part.no}`;
            await tx.payment.upsert({
              where: { refCode: ref },
              create: { id: sid(`pay:${ref}`), invoiceId: invoice.id, installmentId: inst.id, refCode: ref, method: 'BANK_TRANSFER', amount: dec(part.amount), status: 'PAID', paidAt: part.due, recordedById: demoUserIds.get('ACCOUNTANT')! },
              update: { amount: dec(part.amount), status: 'PAID' },
            });
          }
        }
      }

      // 9. Buổi học & điểm danh đến ngày 20/12/2026
      for (let ci = 0; ci < classes.length; ci++) {
        const cl = classes[ci];
        const roster = enrollmentsByClass.get(ci) ?? [];
        for (let s = 0; s < cl.course.totalSessions; s++) {
          const date = new Date(cl.start.getTime() + s * 3.5 * DAY);
          if (date > TODAY) break;
          const sKey = `session:CLS-${pad(ci + 1, 3)}:${s + 1}`;
          const session = await tx.classSession.upsert({
            where: { classId_sessionNumber: { classId: cl.id, sessionNumber: s + 1 } },
            create: { id: sid(sKey), classId: cl.id, roomId: cl.roomId, teacherId: cl.teacher.profileId, sessionNumber: s + 1, sessionDate: date, startTime: cl.slot === 'EVE' ? '18:00' : '19:45', endTime: cl.slot === 'EVE' ? '19:30' : '21:15', topic: `Buổi ${s + 1}: luyện tập giao tiếp`, status: 'COMPLETED' },
            update: { sessionDate: date, status: 'COMPLETED' },
          });
          for (const en of roster) {
            const absent = en.studentIdx % 29 === 0 && s % 4 < 3;
            const late = !absent && en.studentIdx % 13 === 0;
            const status = absent ? 'ABSENT' : late ? 'LATE' : 'PRESENT';
            await tx.attendance.upsert({
              where: { sessionId_enrollmentId: { sessionId: session.id, enrollmentId: en.id } },
              create: { id: sid(`att:${sKey}:${en.id}`), sessionId: session.id, enrollmentId: en.id, status, method: 'MANUAL', checkedInAt: date, recordedById: cl.teacher.userId },
              update: { status },
            });
          }

          // Nhật ký giờ dạy: giảng viên chính, 1.5 giờ/buổi, tính theo đơn giá giảng viên.
          const hours = 1.5;
          const rate = cl.teacher.rate;
          const monthKey = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
          await tx.teachingLog.upsert({
            where: { teacherId_sessionId_role: { teacherId: cl.teacher.profileId, sessionId: session.id, role: 'MAIN' } },
            create: { id: sid(`teachinglog:${sKey}`), teacherId: cl.teacher.profileId, sessionId: session.id, role: 'MAIN', hours: dec(hours), rate: dec(rate), amount: dec(hours * rate), monthKey, approved: monthKey < '2026-12' },
            update: { hours: dec(hours), rate: dec(rate), amount: dec(hours * rate), monthKey },
          });
        }
      }

      // 10. Lương giảng viên 12 tháng (tháng 12 còn DRAFT để demo AI hỏi bảng công chưa chốt)
      for (let ti = 0; ti < teacherIds.length; ti++) {
        const t = teacherIds[ti];
        for (let m = 1; m <= 12; m++) {
          const monthKey = `2026-${pad(m)}`;
          const hours = 24 + (ti % 5) * 3;
          const rate = TEACHERS[ti].rate;
          const net = hours * rate;
          const status = m < 12 ? 'PAID' : 'DRAFT';
          await tx.payroll.upsert({
            where: { teacherId_monthKey: { teacherId: t.profileId, monthKey } },
            create: { id: sid(`payroll:${ti}:${monthKey}`), branchId: branchId(t.branch), teacherId: t.profileId, monthKey, totalHours: dec(hours), baseSalary: dec(net), netPay: dec(net), status },
            update: { totalHours: dec(hours), baseSalary: dec(net), netPay: dec(net), status },
          });
        }
      }

      // 11. Chi phí vận hành 12 tháng
      for (const b of BRANCHES) for (let m = 1; m <= 12; m++) {
        const items: Array<[string, string, number]> = [['RENT', 'Chi phí mặt bằng', 28000000], ['UTILITY', 'Điện nước', 3500000], ['MARKETING', 'Tiếp thị', 5000000]];
        for (const [cat, title, amount] of items) {
          const key = `exp:${b.code}:${m}:${cat}`;
          await tx.expense.upsert({
            where: { id: sid(key) },
            create: { id: sid(key), branchId: branchId(b.code), category: cat, title: `${title} tháng ${pad(m)}/2026`, amount: dec(amount), expenseDate: day(2026, m, 15), createdById: demoUserIds.get('ACCOUNTANT')! },
            update: { amount: dec(amount) },
          });
        }
      }

      // 12. CRM Lead (120) với đủ 6 trạng thái
      const leadStatuses = ['NEW', 'CONTACTED', 'TEST_SCHEDULED', 'TESTED', 'ENROLLED', 'LOST'] as const;
      const sources = ['FACEBOOK', 'GOOGLE', 'WEBSITE', 'REFERRAL', 'WALK_IN'] as const;
      const counselorIds = [demoUserIds.get('COUNSELOR')!, demoUserIds.get('BRANCH_MANAGER')!];
      for (let i = 0; i < 120; i++) {
        const leadId = sid(`lead:${i}`);
        await tx.lead.upsert({
          where: { id: leadId },
          create: { id: leadId, fullName: viName(i + 200), phone: `0933${pad(100000 + i, 6)}`, email: `lead.${pad(i + 1, 3)}@example.local`, branchId: branchId(BRANCHES[i % 3].code), counselorId: counselorIds[i % 2], interestedTrack: courses[i % courses.length].track, source: sources[i % sources.length], status: leadStatuses[i % 6], createdAt: day(2026, 1 + (i % 12), 1 + (i % 25)) },
          update: { status: leadStatuses[i % 6] },
        });
        const actId = sid(`lead-activity:${i}`);
        await tx.leadActivity.upsert({
          where: { id: actId },
          create: { id: actId, leadId, authorId: counselorIds[i % 2], type: 'NOTE', content: 'Đã trao đổi nhu cầu học tập và thời gian phù hợp.' },
          update: {},
        });
      }

      // 12b. Đề thi xếp lớp đầu vào công khai (/placement-test) — id cố định, chạy lặp không nhân đôi
      const placementExamId = sid('exam:placement:public');
      const placementAudio = '/audio/placement-listening-1.mp3';
      const readingPassage =
        'Meridian English offers a 24-week communication course with two evening sessions each week. Before joining, students take a placement test and receive a personalized study plan. Students who miss a session can attend a free make-up class if they inform the center in advance.';
      const placementQuestions: Array<{
        skill: 'LISTENING' | 'READING' | 'GRAMMAR' | 'VOCAB';
        level: string;
        difficulty: number;
        prompt: string;
        audioUrl?: string;
        options: string[];
        correctAnswer: string;
        explanation: string;
      }> = [
        { skill: 'LISTENING', level: 'A2', difficulty: 2, audioUrl: placementAudio, prompt: 'Nghe đoạn hội thoại và chọn đáp án đúng: What day does the speaker want to take the placement test?', options: ['Saturday morning', 'Sunday afternoon', 'Monday evening', 'Friday morning'], correctAnswer: 'Saturday morning', explanation: 'Người nói đề nghị đặt lịch kiểm tra xếp lớp vào sáng thứ Bảy.' },
        { skill: 'LISTENING', level: 'A2', difficulty: 2, audioUrl: placementAudio, prompt: 'Nghe đoạn hội thoại và chọn đáp án đúng: What time is the available appointment?', options: ['9 a.m.', '10 a.m.', '2 p.m.', '4 p.m.'], correctAnswer: '9 a.m.', explanation: 'Nhân viên cho biết còn một suất lúc 9 giờ sáng.' },
        { skill: 'LISTENING', level: 'A2', difficulty: 2, audioUrl: placementAudio, prompt: 'Nghe đoạn hội thoại và chọn đáp án đúng: What does the speaker need to bring?', options: ['Student ID or passport', 'A passport photo', 'A bank card', 'A textbook'], correctAnswer: 'Student ID or passport', explanation: 'Nhân viên dặn mang theo thẻ học sinh hoặc hộ chiếu.' },
        { skill: 'GRAMMAR', level: 'A2', difficulty: 2, prompt: 'Chọn đáp án đúng: She ___ to the library every Saturday morning.', options: ['goes', 'go', 'going', 'gone'], correctAnswer: 'goes', explanation: 'Chủ ngữ ngôi thứ ba số ít ở thì hiện tại đơn dùng động từ thêm -es.' },
        { skill: 'GRAMMAR', level: 'B1', difficulty: 3, prompt: 'Chọn đáp án đúng: If I ___ more free time, I would join the evening speaking class.', options: ['had', 'have', 'will have', 'having'], correctAnswer: 'had', explanation: 'Câu điều kiện loại 2 dùng quá khứ đơn ở mệnh đề If.' },
        { skill: 'VOCAB', level: 'B1', difficulty: 2, prompt: 'Choose the word closest in meaning to "submit".', options: ['Hand in', 'Look up', 'Put off', 'Give up'], correctAnswer: 'Hand in', explanation: '"Submit" gần nghĩa nhất với "hand in" (nộp).' },
        { skill: 'VOCAB', level: 'B1', difficulty: 2, prompt: 'Choose the opposite of "temporary".', options: ['Permanent', 'Flexible', 'Frequent', 'Available'], correctAnswer: 'Permanent', explanation: '"Permanent" (lâu dài) trái nghĩa với "temporary" (tạm thời).' },
        { skill: 'READING', level: 'B1', difficulty: 2, prompt: `Đọc đoạn văn và chọn đáp án đúng:\n\n${readingPassage}\n\nHow often does the evening class meet?`, options: ['Twice a week', 'Three times a week', 'Once a week', 'Every weekend'], correctAnswer: 'Twice a week', explanation: 'Đoạn văn nêu rõ lớp có hai buổi tối mỗi tuần.' },
        { skill: 'READING', level: 'B1', difficulty: 2, prompt: `Đọc đoạn văn và chọn đáp án đúng:\n\n${readingPassage}\n\nWhat do students receive after taking the placement test?`, options: ['A personalized study plan', 'A free textbook', 'A certificate', 'A discount voucher'], correctAnswer: 'A personalized study plan', explanation: 'Học viên nhận được kế hoạch học tập cá nhân hóa sau bài kiểm tra.' },
        { skill: 'READING', level: 'B1', difficulty: 2, prompt: `Đọc đoạn văn và chọn đáp án đúng:\n\n${readingPassage}\n\nWhat should students do to attend a free make-up class?`, options: ['Inform the center in advance', 'Pay an extra fee', 'Ask another teacher', 'Wait for the next course'], correctAnswer: 'Inform the center in advance', explanation: 'Học viên cần báo trước với trung tâm để tham gia buổi học bù miễn phí.' },
      ];
      await tx.exam.upsert({
        where: { id: placementExamId },
        create: { id: placementExamId, title: 'Bài kiểm tra xếp lớp đầu vào Meridian English', type: 'PLACEMENT', durationMinutes: 20, shuffleQuestions: true, shuffleOptions: true, isPublished: true },
        update: { title: 'Bài kiểm tra xếp lớp đầu vào Meridian English', type: 'PLACEMENT', durationMinutes: 20, shuffleQuestions: true, shuffleOptions: true, isPublished: true, courseId: null, classId: null },
      });
      const placementQuestionIds: string[] = [];
      for (let i = 0; i < placementQuestions.length; i++) {
        const q = placementQuestions[i];
        const questionId = sid(`placement-question:${i + 1}`);
        placementQuestionIds.push(questionId);
        await tx.questionBank.upsert({
          where: { id: questionId },
          create: { id: questionId, courseId: null, skill: q.skill, level: q.level, difficulty: q.difficulty, prompt: q.prompt, audioUrl: q.audioUrl ?? null, optionsJson: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation, status: 'PUBLISHED', aiGenerated: false },
          update: { skill: q.skill, level: q.level, difficulty: q.difficulty, prompt: q.prompt, audioUrl: q.audioUrl ?? null, optionsJson: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation, status: 'PUBLISHED' },
        });
        await tx.examQuestion.upsert({
          where: { examId_questionId: { examId: placementExamId, questionId } },
          create: { examId: placementExamId, questionId, orderNo: i + 1, points: dec(1) },
          update: { orderNo: i + 1, points: dec(1) },
        });
      }
      await tx.examQuestion.deleteMany({ where: { examId: placementExamId, questionId: { notIn: placementQuestionIds } } });

      // 13. Voucher (6 mã)
      const vouchers: Array<[string, string, 'PERCENT' | 'FIXED_AMOUNT', number, boolean, boolean]> = [
        ['MERIDIAN10', 'Ưu đãi nhập học 10%', 'PERCENT', 10, false, false],
        ['IELTS15', 'Ưu đãi IELTS 15%', 'PERCENT', 15, false, false],
        ['GIAM500', 'Giảm 500.000₫', 'FIXED_AMOUNT', 500000, false, false],
        ['TANHOC300', 'Ưu đãi tân học viên', 'FIXED_AMOUNT', 300000, false, false],
        ['COMBO2KHOA', 'Combo liên khóa', 'PERCENT', 8, false, true],
        ['HETHAN2025', 'Mã đã hết hạn', 'FIXED_AMOUNT', 200000, true, false],
      ];
      for (const [code, name, type, value, expired, combo] of vouchers) {
        await tx.voucher.upsert({
          where: { code },
          create: { id: sid(`voucher:${code}`), code, name, discountType: type, discountValue: dec(value), usageLimit: 100, usedCount: expired ? 0 : 12, startsAt: expired ? day(2025, 1, 1) : day(2026, 1, 1), endsAt: expired ? day(2025, 12, 31) : day(2027, 3, 31), isCombo: combo, isActive: true },
          update: { name, discountValue: dec(value) },
        });
      }

      // 14. Chứng chỉ (10 VALID, 2 REVOKED) trên học viên đã hoàn thành
      const completedIds = enrollmentIds.filter((_, idx) => classes[idx % classes.length].status === 'COMPLETED');
      if (completedIds.length < 12) throw new Error('Không đủ học viên hoàn thành để cấp 12 chứng chỉ.');
      for (let i = 0; i < 12; i++) {
        const code = `MER-2026-${pad(i + 1, 4)}`;
        const status = i < 10 ? 'VALID' : 'REVOKED';
        await tx.certificate.upsert({
          where: { verifyCode: code },
          create: { id: sid(`cert:${code}`), enrollmentId: completedIds[i], verifyCode: code, contentHash: sid(`content:${code}`), finalScore: dec(7 + (i % 25) / 10), attendanceRate: dec(82 + (i % 18)), status, revokedAt: status === 'REVOKED' ? day(2026, 12, 1) : null, revokeReason: status === 'REVOKED' ? 'Cấp thử nghiệm, đã thu hồi' : null },
          update: { status },
        });
      }

      // 15. Tài liệu RAG (tiếng Việt, theo chuẩn SPEC)
      const rag: Array<[string, string, string]> = [
        ['Nội quy học vụ', 'POLICY', 'Học viên cần tham gia tối thiểu 80% số buổi để được xét hoàn thành khóa. Vui lòng đến lớp đúng giờ và báo nghỉ với giáo vụ trước buổi học.'],
        ['Chính sách bảo lưu', 'POLICY', 'Học viên gửi yêu cầu bảo lưu cho tư vấn viên hoặc quản lý chi nhánh. Yêu cầu được xem xét theo số buổi còn lại và tình trạng học phí.'],
        ['Chính sách hoàn phí', 'POLICY', 'Yêu cầu hoàn phí do kế toán tiếp nhận và quản lý phê duyệt. Mức hoàn căn cứ số buổi chưa sử dụng và điều khoản ghi danh.'],
        ['Lịch khai giảng Cơ sở 1 – Thủ Đức', 'SCHEDULE', 'Cơ sở 1 – Thủ Đức mở lớp giao tiếp, TOEIC và IELTS. Lịch mở lớp được tư vấn viên cập nhật theo tình hình ghi danh.'],
        ['Lịch khai giảng Cơ sở 2 – Bình Thạnh', 'SCHEDULE', 'Cơ sở 2 – Bình Thạnh mở lớp giao tiếp, TOEIC và tiếng Anh thiếu nhi. Học viên liên hệ tư vấn viên để chọn lịch phù hợp.'],
        ['Lịch khai giảng Cơ sở 3 – Tân Phú', 'SCHEDULE', 'Cơ sở 3 – Tân Phú mở lớp giao tiếp và IELTS Foundation. Lớp tối thứ 2 và thứ 4 được ưu tiên cho học viên đi làm.'],
        ...COURSES.map(([, name, , , , sessions, fee]): [string, string, string] => [`Học phí ${name}`, 'COURSE', `Khóa ${name} gồm ${sessions} buổi. Học phí niêm yết ${fee.toLocaleString('vi-VN')} đồng.`]),
        ['Câu hỏi thường gặp', 'FAQ', 'Học viên liên hệ tư vấn viên phụ trách để đổi lịch kiểm tra đầu vào, tra cứu học phí, hỏi lịch lớp và nhận hỗ trợ tài khoản.'],
        ['Hướng dẫn điểm danh QR', 'POLICY', 'Mã QR điểm danh có thời hạn ngắn. Học viên quét mã trong lớp và không chia sẻ mã cho người khác.'],
      ];
      for (let i = 0; i < rag.length; i++) {
        const [title, category, content] = rag[i];
        const id = sid(`rag:${i}`);
        await tx.knowledgeDocument.upsert({
          where: { id },
          create: { id, title, category, content, authorId: demoUserIds.get('SUPER_ADMIN')!, isActive: true },
          update: { title, category, content, isActive: true },
        });
      }

      // 16. Audit log mẫu (INSERT-only theo trigger) & 20 ticket hỗ trợ
      for (let i = 1; i <= 40; i++) {
        const id = sid(`audit:${i}`);
        const actions = ['SEED_INVOICE_PAID', 'SEED_STUDENT_CREATED', 'SEED_PAYROLL_APPROVED'] as const;
        const entities = ['Invoice', 'StudentProfile', 'Payroll'] as const;
        await tx.auditLog.upsert({
          where: { id },
          create: { id, actorId: demoUserIds.get(i % 2 ? 'ACCOUNTANT' : 'SUPER_ADMIN')!, action: actions[i % 3], entity: entities[i % 3], entityId: String(i), beforeJson: { status: 'PENDING' }, afterJson: { status: 'DONE' }, ipAddress: '127.0.0.1', userAgent: 'Meridian local seed', createdAt: day(2026, 1 + (i % 12), 1 + (i % 27)) },
          update: {},
        });
      }
      const ticketStatuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
      const subjects = ['Hỏi lịch học bù', 'Tra cứu học phí', 'Hỗ trợ tài khoản', 'Báo thiết bị phòng học'];
      for (let i = 1; i <= 20; i++) {
        const code = `TK-26-${pad(i, 4)}`;
        const opener = studentRows[i - 1].userId;
        const ticket = await tx.ticket.upsert({
          where: { code },
          create: { id: sid(`ticket:${code}`), code, openerId: opener, assigneeId: demoUserIds.get('BRANCH_MANAGER')!, category: ['SCHEDULE', 'TUITION', 'TEACHING', 'FACILITY', 'OTHER'][i % 5], subject: subjects[i % 4], priority: i % 7 === 0 ? 'HIGH' : 'NORMAL', status: ticketStatuses[i % 4] },
          update: { status: ticketStatuses[i % 4] },
        });
        const msgId = sid(`ticket-msg:${code}`);
        await tx.ticketMessage.upsert({
          where: { id: msgId },
          create: { id: msgId, ticketId: ticket.id, senderId: opener, content: 'Tôi cần được hỗ trợ thông tin học tập. Nhờ trung tâm liên hệ lại trong giờ hành chính.' },
          update: {},
        });
      }

      // 17. Một lớp kết thúc trong 25 ngày tới để demo Retention & AI
      const retentionClass = classes[17];
      await tx.class.update({
        where: { id: retentionClass.id },
        data: { status: 'ONGOING', endDate: day(2027, 1, 10) },
      });

      // 18. Học vụ cho học viên demo hv.minhanh @ CLS-001 (idempotent: ID cố định, upsert)
      //     Học liệu theo buổi, bài tập có bài đã chấm và bài chưa nộp, bảng điểm 4 kỹ năng theo kỳ.
      const demoStudentUserId = studentRows[0].userId;
      const demoEnrollment = await tx.enrollment.findFirst({ where: { studentId: studentRows[0].profileId, classId: classes[0].id }, select: { id: true } });
      if (!demoEnrollment) throw new Error('Thiếu ghi danh CLS-001 cho hv.minhanh');
      const cls1Teacher = classes[0].teacher;

      const sessionIdOf = async (n: number) => (await tx.classSession.findUnique({ where: { classId_sessionNumber: { classId: classes[0].id, sessionNumber: n } }, select: { id: true } }))?.id;

      // 18a. Học liệu: một file TXT thật cho mỗi học liệu (copy sang uploads/materials khi seed)
      const materialSeeds: Array<{ session: number; title: string; file: string; mime: string }> = [
        { session: 1, title: 'Slide Buổi 1: Chào hỏi và giới thiệu', file: 'buoi-01-greetings.txt', mime: 'text/plain' },
        { session: 5, title: 'Tài liệu Buổi 5: Thói quen hằng ngày', file: 'buoi-05-daily-routine.txt', mime: 'text/plain' },
        { session: 10, title: 'Luyện nghe: Mua sắm (Phần 1)', file: 'luyen-nghe-shopping.txt', mime: 'text/plain' },
        { session: 14, title: 'Từ vựng chủ đề Gia đình', file: 'tu-vung-chu-de-gia-dinh.txt', mime: 'text/plain' },
      ];
      const seedAssetsDir = path.resolve(__dirname, 'seed-assets');
      const uploadsMaterialsDir = path.resolve(__dirname, '..', 'uploads', 'materials');
      fs.mkdirSync(uploadsMaterialsDir, { recursive: true });
      for (const m of materialSeeds) {
        const sessionId = await sessionIdOf(m.session);
        if (!sessionId) continue;
        const id = sid(`material:CLS-001:${m.session}:${m.file}`);
        const storedName = `${id}.txt`;
        const src = path.join(seedAssetsDir, m.file);
        const dst = path.join(uploadsMaterialsDir, storedName);
        if (!fs.existsSync(dst)) fs.copyFileSync(src, dst);
        const size = fs.statSync(dst).size;
        await tx.material.upsert({
          where: { id },
          create: { id, sessionId, title: m.title, fileName: m.file, storagePath: `materials/${storedName}`, mimeType: m.mime, sizeBytes: size, uploadedById: demoUserIds.get('TEACHER')! },
          update: { title: m.title, storagePath: `materials/${storedName}`, sizeBytes: size },
        });
      }

      // 18b. Bài tập: 1 đã nộp + có điểm/nhận xét, 2 chưa nộp (một bài sắp hết hạn)
      const assignmentSeeds = [
        { key: 'hw-1', title: 'Bài tập về nhà: Giới thiệu bản thân', skill: 'SPEAKING', dueAt: day(2026, 1, 20), maxScore: 10 },
        { key: 'hw-2', title: 'Viết đoạn văn ngày thường (80–120 từ)', skill: 'WRITING', dueAt: day(2026, 12, 28), maxScore: 10 },
        { key: 'hw-3', title: 'Nghe và trả lời câu hỏi Mua sắm', skill: 'LISTENING', dueAt: day(2027, 1, 5), maxScore: 10 },
      ] as const;
      const assignmentIds: Record<string, string> = {};
      for (const a of assignmentSeeds) {
        const id = sid(`assignment:CLS-001:${a.key}`);
        assignmentIds[a.key] = id;
        await tx.assignment.upsert({
          where: { id },
          create: { id, classId: classes[0].id, title: a.title, skill: a.skill, description: `Hoàn thành ${a.title.toLowerCase()} theo hướng dẫn của giảng viên.`, dueAt: a.dueAt, maxScore: dec(a.maxScore) },
          update: { title: a.title, dueAt: a.dueAt, maxScore: dec(a.maxScore) },
        });
      }
      const submissionId = sid('submission:CLS-001:hw-1:hv.minhanh');
      await tx.submission.upsert({
        where: { assignmentId_enrollmentId: { assignmentId: assignmentIds['hw-1'], enrollmentId: demoEnrollment.id } },
        create: { id: submissionId, assignmentId: assignmentIds['hw-1'], enrollmentId: demoEnrollment.id, textAnswer: 'Hello, my name is Minh Anh. I am a student. I live in Thu Duc.', submittedAt: day(2026, 1, 19), isLate: false, score: dec(8.5), teacherFeedback: 'Phát âm rõ, ngữ điệu tự nhiên. Cần chú ý thêm mạo từ "a" trước "student".', gradedById: cls1Teacher.userId, gradedAt: day(2026, 1, 21) },
        update: { score: dec(8.5), teacherFeedback: 'Phát âm rõ, ngữ điệu tự nhiên. Cần chú ý thêm mạo từ "a" trước "student".', gradedById: cls1Teacher.userId, gradedAt: day(2026, 1, 21) },
      });

      // 18c. Bảng điểm định kỳ: mỗi kỳ có đủ 4 kỹ năng (LISTENING/SPEAKING/READING/WRITING) + nhận xét
      const gradePeriods = [
        { period: 'Đánh giá tuần 2', remark: 'Tiến bộ rõ ở phần chào hỏi. Cần luyện thêm nghe số đếm.', scores: { LISTENING: 6.5, SPEAKING: 7.0, READING: 7.5, WRITING: 6.0 }, recordedAt: day(2026, 1, 16) },
        { period: 'Giữa kỳ', remark: 'Phản xạ nói tốt hơn, viết còn lỗi thì hiện tại đơn ngôi thứ ba.', scores: { LISTENING: 7.5, SPEAKING: 7.5, READING: 8.0, WRITING: 6.5 }, recordedAt: day(2026, 2, 14) },
        { period: 'Cuối tháng', remark: 'Hoàn thành tốt mục tiêu. Duy trì luyện viết mỗi tuần.', scores: { LISTENING: 8.0, SPEAKING: 8.0, READING: 8.5, WRITING: 7.5 }, recordedAt: day(2026, 3, 13) },
      ] as const;
      for (const gp of gradePeriods) {
        for (const skill of ['LISTENING', 'SPEAKING', 'READING', 'WRITING'] as const) {
          const assessment = `${gp.period}:${skill}`;
          const id = sid(`grade:${demoEnrollment.id}:${assessment}`);
          await tx.grade.upsert({
            where: { id },
            create: { id, enrollmentId: demoEnrollment.id, assessment, skill, score: dec(gp.scores[skill]), weight: dec(25), remark: gp.remark, recordedAt: gp.recordedAt },
            update: { score: dec(gp.scores[skill]), remark: gp.remark, recordedAt: gp.recordedAt },
          });
        }
      }
    },
    { timeout: 300000, maxWait: 20000 },
  );

  console.log('Seed hoàn tất: dữ liệu mốc 20/12/2026, chạy lặp không nhân đôi bản ghi.');
}

main()
  .catch((error: unknown) => {
    console.error('Seed thất bại:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
