import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { swaggerSpec } from './config/swagger';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler';
import { securityHeaders } from './middlewares/securityHeaders';
import { authRouter } from './modules/auth/auth.routes';
import { auditRouter } from './modules/audit/audit.routes';
import { healthRouter } from './modules/health/health.routes';
import { rbacRouter } from './modules/rbac/rbac.routes';
import { branchesRouter } from './modules/branches/branches.routes';
import { assetsRouter } from './modules/assets/assets.routes';
import { coursesRouter } from './modules/courses/courses.routes';
import { classesRouter } from './modules/classes/classes.routes';
import { publicRouter } from './modules/public/public.routes';
import { crmRouter } from './modules/crm/crm.routes';
import { vouchersRouter } from './modules/vouchers/vouchers.routes';
import { studentsRouter } from './modules/students/students.routes';
import { enrollmentsRouter } from './modules/enrollments/enrollments.routes';
import { retentionRouter } from './modules/enrollments/retention';
import { attendanceRouter } from './modules/attendance/attendance.routes';
import { lmsRouter } from './modules/lms/lms.routes';
import { gradesRouter } from './modules/grades/grades.routes';
import { certificatesRouter, publicCertificateRouter } from './modules/certificates/certificates.routes';
import { financeRouter } from './modules/finance/finance.routes';
import { paymentsRouter, publicPaymentsRouter } from './modules/finance/payments.routes';
import { payrollRouter } from './modules/payroll/payroll.routes';
import { expensesRouter } from './modules/finance/expenses.routes';
import { supportRouter } from './modules/support/support.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { aiRouter } from './modules/ai/ai.routes';

export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);

  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/public', publicRouter);
  app.use('/api/public', publicCertificateRouter);
  app.use('/api/finance', publicPaymentsRouter);
  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api', auditRouter);
  app.use('/api/rbac', rbacRouter);
  app.use('/api/branches', branchesRouter);
  app.use('/api/assets', assetsRouter);
  app.use('/api/courses', coursesRouter);
  app.use('/api/classes', classesRouter);
  app.use('/api/crm', crmRouter);
  app.use('/api/vouchers', vouchersRouter);
  app.use('/api/students', studentsRouter);
  app.use('/api', enrollmentsRouter);
  app.use('/api', retentionRouter);
  app.use('/api/attendance', attendanceRouter);
  app.use('/api/lms', lmsRouter);
  app.use('/api/lms/grades', gradesRouter);
  app.use('/api/certificates', certificatesRouter);
  app.use('/api/finance', paymentsRouter);
  app.use('/api/finance', expensesRouter);
  app.use('/api/finance', financeRouter);
  app.use('/api/payroll', payrollRouter);
  app.use('/api', supportRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
