import type { LeadSource, LeadStatus, Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, type AuditMeta } from '../audit/audit.service';
import type { CreateLeadActivityInput, LeadListQuery, UpdateLeadInput } from './crm.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: 'Mới',
  CONTACTED: 'Đã liên hệ',
  TEST_SCHEDULED: 'Đã hẹn test',
  TESTED: 'Đã test',
  ENROLLED: 'Đã ghi danh',
  LOST: 'Mất khách',
};

const ALL_STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'TEST_SCHEDULED', 'TESTED', 'ENROLLED', 'LOST'];

const counselorUserSelect = {
  id: true,
  fullName: true,
  email: true,
  status: true,
  branchId: true,
  branch: { select: { id: true, code: true, name: true } },
  userRoles: {
    select: {
      role: {
        select: {
          rolePermissions: { select: { permission: { select: { code: true } } } },
        },
      },
    },
  },
} as const;

const leadListSelect = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  branchId: true,
  counselorId: true,
  interestedTrack: true,
  source: true,
  status: true,
  testScheduledAt: true,
  expectedBudget: true,
  lostReason: true,
  note: true,
  convertedAt: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, code: true, name: true } },
  counselor: { select: { id: true, fullName: true, email: true } },
  _count: { select: { activities: true } },
} as const;

const activitySelect = {
  id: true,
  leadId: true,
  authorId: true,
  type: true,
  content: true,
  nextStep: true,
  createdAt: true,
  author: { select: { id: true, fullName: true, email: true } },
} as const;

const leadDetailSelect = {
  ...leadListSelect,
  activities: {
    orderBy: { createdAt: 'desc' as const },
    select: activitySelect,
  },
} as const;

type LeadListRow = Prisma.LeadGetPayload<{ select: typeof leadListSelect }>;
type LeadDetailRow = Prisma.LeadGetPayload<{ select: typeof leadDetailSelect }>;
type CounselorUser = Prisma.UserGetPayload<{ select: typeof counselorUserSelect }>;
type Tx = Prisma.TransactionClient;

function isChainWide(ctx: AuthContext): boolean {
  return ctx.permissions.has('system.manage');
}

function assertUuid(value: string, message: string): void {
  if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message);
}

function toLeadView(row: LeadListRow) {
  const { _count, expectedBudget, ...lead } = row;
  return { ...lead, expectedBudget: expectedBudget === null ? null : expectedBudget.toString(), activityCount: _count.activities };
}

function toLeadDetailView(row: LeadDetailRow) {
  const { _count, expectedBudget, activities, ...lead } = row;
  return {
    ...lead,
    expectedBudget: expectedBudget === null ? null : expectedBudget.toString(),
    activityCount: _count.activities,
    activities: activities.map((activity) => ({ ...activity })),
  };
}

/**
 * Chặn IDOR theo chi nhánh. Lead chưa gán chi nhánh (branchId = null) chỉ role toàn chuỗi
 * (system.manage) được xem/sửa/gán; các vai trò khác bị fail-closed.
 */
function assertLeadScope(ctx: AuthContext, lead: { branchId: string | null }): void {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId || lead.branchId !== ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập Lead ngoài phạm vi chi nhánh');
  }
}

function userPermissions(user: CounselorUser): Set<string> {
  const codes = new Set<string>();
  for (const ur of user.userRoles) {
    for (const rp of ur.role.rolePermissions) codes.add(rp.permission.code);
  }
  return codes;
}

function isValidCounselor(user: CounselorUser): boolean {
  if (user.status !== 'ACTIVE') return false;
  const permissions = userPermissions(user);
  if (permissions.has('system.manage')) return true;
  return Array.from(permissions).some((code) => code.startsWith('crm.'));
}

function isCounselorCompatible(user: CounselorUser, leadBranchId: string | null): boolean {
  const permissions = userPermissions(user);
  if (permissions.has('system.manage')) return true;
  if (leadBranchId === null) return user.branchId === null;
  return user.branchId === leadBranchId;
}

async function assertCounselorAssignable(tx: Tx, counselorId: string, leadBranchId: string | null): Promise<CounselorUser> {
  assertUuid(counselorId, 'Không tìm thấy tư vấn viên');
  const user = await tx.user.findUnique({ where: { id: counselorId }, select: counselorUserSelect });
  if (!user) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tư vấn viên');
  if (user.status !== 'ACTIVE') throw new AppError(400, 'COUNSELOR_INACTIVE', 'Tư vấn viên đang không ở trạng thái hoạt động');
  if (!isValidCounselor(user)) throw new AppError(400, 'INVALID_COUNSELOR', 'Tài khoản được chọn không phải tư vấn viên có quyền CRM');
  if (!isCounselorCompatible(user, leadBranchId)) {
    throw new AppError(400, 'COUNSELOR_OUT_OF_SCOPE', 'Tư vấn viên không thuộc phạm vi chi nhánh của Lead');
  }
  return user;
}

async function auditInTx(
  tx: Tx,
  entry: { actorId: string; action: string; entity: string; entityId: string; before?: unknown; after?: unknown },
  meta: AuditMeta,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      beforeJson: entry.before === undefined ? undefined : (entry.before as Prisma.InputJsonValue),
      afterJson: entry.after === undefined ? undefined : (entry.after as Prisma.InputJsonValue),
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    },
  });
}

function scopeWhere(ctx: AuthContext, query: LeadListQuery): Prisma.LeadWhereInput {
  if (!isChainWide(ctx)) {
    if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
    if (query.branchId && query.branchId !== ctx.branchId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem Lead của chi nhánh khác');
    }
  }
  return {
    ...(isChainWide(ctx) ? (query.branchId ? { branchId: query.branchId } : {}) : { branchId: ctx.branchId as string }),
    ...(query.status ? { status: query.status as LeadStatus } : {}),
    ...(query.source ? { source: query.source as LeadSource } : {}),
    ...(query.counselorId ? { counselorId: query.counselorId } : {}),
    ...(query.q
      ? {
          OR: [
            { fullName: { contains: query.q, mode: 'insensitive' } },
            { phone: { contains: query.q, mode: 'insensitive' } },
            { email: { contains: query.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

export async function listLeads(ctx: AuthContext, query: LeadListQuery) {
  const where = scopeWhere(ctx, query);
  const orderBy: Prisma.LeadOrderByWithRelationInput[] =
    query.sortBy === 'createdAt'
      ? [{ createdAt: query.sortOrder }, { id: query.sortOrder }]
      : [{ [query.sortBy]: query.sortOrder }, { id: 'desc' }];

  const countBase = scopeWhere(ctx, { ...query, status: undefined });
  const [rows, total, groupedResult] = await prisma.$transaction([
    prisma.lead.findMany({
      where,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select: leadListSelect,
    }),
    prisma.lead.count({ where }),
    prisma.lead.groupBy({ by: ['status'], where: countBase, orderBy: { status: 'asc' }, _count: { _all: true } }),
  ]);

  const grouped = groupedResult as Array<{ status: LeadStatus; _count: { _all: number } }>;
  const statusCounts = Object.fromEntries(ALL_STATUSES.map((status) => [status, 0])) as Record<LeadStatus, number>;
  for (const row of grouped) statusCounts[row.status] = row._count._all;

  return {
    leads: rows.map(toLeadView),
    statusCounts,
    total,
  };
}

export async function listCrmBranches(ctx: AuthContext) {
  if (isChainWide(ctx)) {
    return prisma.branch.findMany({
      where: { isActive: true },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true, isActive: true },
    });
  }
  if (!ctx.branchId) return [];
  return prisma.branch.findMany({
    where: { id: ctx.branchId, isActive: true },
    orderBy: { code: 'asc' },
    select: { id: true, code: true, name: true, isActive: true },
  });
}

export async function getLead(ctx: AuthContext, leadId: string) {
  assertUuid(leadId, 'Không tìm thấy Lead');
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: leadDetailSelect });
  if (!lead) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy Lead');
  assertLeadScope(ctx, lead);
  return toLeadDetailView(lead);
}

export async function listCounselors(ctx: AuthContext) {
  const users = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      OR: [
        { userRoles: { some: { role: { rolePermissions: { some: { permission: { code: { startsWith: 'crm.' } } } } } } } },
        { userRoles: { some: { role: { rolePermissions: { some: { permission: { code: 'system.manage' } } } } } } },
      ],
    },
    orderBy: { fullName: 'asc' },
    select: counselorUserSelect,
  });

  return users
    .filter(isValidCounselor)
    .filter((user) => {
      if (isChainWide(ctx)) return true;
      return isCounselorCompatible(user, ctx.branchId);
    })
    .map((user) => ({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      branchId: user.branchId,
      branch: user.branch,
    }));
}

export async function updateLead(ctx: AuthContext, leadId: string, input: UpdateLeadInput, req: Request) {
  assertUuid(leadId, 'Không tìm thấy Lead');
  const meta = metaFromRequest(req);

  return prisma.$transaction(async (tx) => {
    const before = await tx.lead.findUnique({
      where: { id: leadId },
      select: leadListSelect,
    });
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy Lead');
    assertLeadScope(ctx, before);

    if (input.branchId !== undefined && !isChainWide(ctx)) {
      throw new AppError(403, 'FORBIDDEN', 'Chỉ quản trị viên toàn chuỗi được gán hoặc đổi chi nhánh Lead');
    }
    const hasUpdate = ctx.permissions.has('crm.update');
    const changingLeadData = input.status !== undefined || input.note !== undefined || input.lostReason !== undefined || input.branchId !== undefined;
    if (changingLeadData && !hasUpdate) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền cập nhật dữ liệu Lead');
    }
    if (input.counselorId !== undefined && !ctx.permissions.has('crm.assign')) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền gán tư vấn viên');
    }
    if (input.branchId !== undefined) {
      if (input.branchId === null) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Lead sau khi xử lý phải thuộc một chi nhánh', [{ field: 'branchId', message: 'Không thể bỏ gán chi nhánh cho Lead' }]);
      }
      const branch = await tx.branch.findUnique({ where: { id: input.branchId }, select: { id: true, isActive: true } });
      if (!branch) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
      if (!branch.isActive) throw new AppError(409, 'BRANCH_INACTIVE', 'Chi nhánh đang ngừng hoạt động');
    }

    const nextBranchId = input.branchId !== undefined ? input.branchId : before.branchId;
    const nextCounselorId = input.counselorId !== undefined ? input.counselorId : before.counselorId;

    // Kiểm tra tư vấn viên khi gán/đổi counselor hoặc khi đổi chi nhánh làm counselor hiện tại không còn hợp lệ.
    const counselorTouched = input.counselorId !== undefined || (input.branchId !== undefined && before.branchId !== nextBranchId);
    if (counselorTouched && nextCounselorId !== null) {
      await assertCounselorAssignable(tx, nextCounselorId, nextBranchId);
    }

    const data: Prisma.LeadUpdateInput = {};
    if (input.status !== undefined) data.status = input.status;
    if (input.lostReason !== undefined) data.lostReason = input.lostReason;
    if (input.note !== undefined) data.note = input.note;
    if (input.counselorId !== undefined) {
      data.counselor = input.counselorId ? { connect: { id: input.counselorId } } : { disconnect: true };
    }
    if (input.branchId !== undefined && input.branchId !== before.branchId) {
      data.branch = { connect: { id: input.branchId } };
    }

    const statusChanged = input.status !== undefined && input.status !== before.status;
    if (statusChanged) {
      if (input.status === 'ENROLLED' && before.convertedAt === null) data.convertedAt = new Date();
      if (input.status !== 'ENROLLED' && before.status === 'ENROLLED') data.convertedAt = null;
    }

    const updated = await tx.lead.update({
      where: { id: leadId },
      data,
      select: leadListSelect,
    });

    const activityCreates: Prisma.LeadActivityCreateManyInput[] = [];
    if (statusChanged) {
      activityCreates.push({
        leadId,
        authorId: ctx.id,
        type: 'STATUS_CHANGE',
        content: `Chuyển trạng thái từ ${STATUS_LABEL[before.status]} sang ${STATUS_LABEL[updated.status]} (${before.status} → ${updated.status})`,
      });
    }
    if (input.counselorId !== undefined && input.counselorId !== before.counselorId) {
      const counselorLabel = input.counselorId ? ` cho ${updated.counselor?.fullName ?? 'tư vấn viên'}` : '';
      activityCreates.push({
        leadId,
        authorId: ctx.id,
        type: 'COUNSELOR_ASSIGNED',
        content: input.counselorId ? `Gán tư vấn viên phụ trách${counselorLabel}.` : 'Bỏ gán tư vấn viên phụ trách.',
      });
    }
    if (input.branchId !== undefined && input.branchId !== before.branchId) {
      activityCreates.push({
        leadId,
        authorId: ctx.id,
        type: 'BRANCH_ASSIGNED',
        content: before.branchId ? `Chuyển Lead sang chi nhánh ${updated.branch?.name ?? ''}.` : `Gán Lead về chi nhánh ${updated.branch?.name ?? ''}.`,
      });
    }
    if (activityCreates.length > 0) {
      await tx.leadActivity.createMany({ data: activityCreates });
    }

    if (statusChanged) {
      await auditInTx(
        tx,
        {
          actorId: ctx.id,
          action: 'LEAD_STATUS_CHANGED',
          entity: 'Lead',
          entityId: leadId,
          before: { status: before.status },
          after: { status: updated.status },
        },
        meta,
      );
    }
    if (input.counselorId !== undefined && input.counselorId !== before.counselorId) {
      await auditInTx(
        tx,
        {
          actorId: ctx.id,
          action: before.counselorId ? 'LEAD_COUNSELOR_CHANGED' : 'LEAD_COUNSELOR_ASSIGNED',
          entity: 'Lead',
          entityId: leadId,
          before: { counselorId: before.counselorId },
          after: { counselorId: updated.counselorId },
        },
        meta,
      );
    }
    if (input.branchId !== undefined && input.branchId !== before.branchId) {
      await auditInTx(
        tx,
        {
          actorId: ctx.id,
          action: 'LEAD_BRANCH_ASSIGNED',
          entity: 'Lead',
          entityId: leadId,
          before: { branchId: before.branchId },
          after: { branchId: updated.branchId },
        },
        meta,
      );
    }
    if (input.note !== undefined || input.lostReason !== undefined) {
      await auditInTx(
        tx,
        {
          actorId: ctx.id,
          action: 'LEAD_UPDATED',
          entity: 'Lead',
          entityId: leadId,
          before: { note: before.note, lostReason: before.lostReason },
          after: { note: updated.note, lostReason: updated.lostReason },
        },
        meta,
      );
    }

    return toLeadView(updated);
  });
}

export async function createLeadActivity(ctx: AuthContext, leadId: string, input: CreateLeadActivityInput, req: Request) {
  assertUuid(leadId, 'Không tìm thấy Lead');
  const meta = metaFromRequest(req);
  if (input.nextStep && new Date(input.nextStep).getTime() <= Date.now()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Thời điểm theo dõi tiếp phải ở tương lai', [{ field: 'nextStep', message: 'Vui lòng chọn thời điểm trong tương lai' }]);
  }

  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { id: true, branchId: true, status: true } });
    if (!lead) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy Lead');
    assertLeadScope(ctx, lead);

    const activity = await tx.leadActivity.create({
      data: {
        leadId,
        authorId: ctx.id,
        type: input.type,
        content: input.content,
        nextStep: input.nextStep ? new Date(input.nextStep) : null,
      },
      select: activitySelect,
    });
    await auditInTx(
      tx,
      {
        actorId: ctx.id,
        action: 'LEAD_ACTIVITY_CREATED',
        entity: 'Lead',
        entityId: leadId,
        after: {
          activityId: activity.id,
          type: activity.type,
          content: activity.content,
          nextStep: activity.nextStep ? activity.nextStep.toISOString() : null,
        },
      },
      meta,
    );
    return activity;
  });
}
