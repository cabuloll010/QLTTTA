import bcrypt from 'bcrypt';
import express from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const password = 'TestPassword!2026';
const suffix = randomUUID().slice(0, 8).toUpperCase();

// IP riêng mỗi lần chạy để rate limit đăng nhập không ảnh hưởng IP dev/thật.
const testIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
    put: (url: string) => request(api).put(url).set('X-Forwarded-For', testIp),
    delete: (url: string) => request(api).delete(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<string> {
  const res = await http().post('/api/auth/login').send({ email, password });
  if (res.status !== 200 || !res.body.data?.accessToken) {
    throw new Error(`Không đăng nhập được ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.accessToken as string;
}

async function createUser(email: string, roleIds: string[] = []): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email,
      fullName: 'Tài khoản kiểm thử RBAC',
      passwordHash: await bcrypt.hash(password, 10),
      userRoles: { create: roleIds.map((roleId) => ({ roleId })) },
    },
  });
  testUserIds.push(user.id);
  return user.id;
}

async function permissionIds(codes: string[]): Promise<Array<{ permissionId: string }>> {
  const rows = await prisma.permission.findMany({ where: { code: { in: codes } }, select: { id: true } });
  if (rows.length !== codes.length) throw new Error('Thiếu permission trong seed');
  return rows.map((row) => ({ permissionId: row.id }));
}

async function createRoleDirect(input: {
  code: string;
  name: string;
  isSystem?: boolean;
  permissions: string[];
}): Promise<string> {
  const role = await prisma.role.create({
    data: {
      code: input.code,
      name: input.name,
      isSystem: input.isSystem ?? false,
      rolePermissions: { create: await permissionIds(input.permissions) },
    },
  });
  testRoleIds.push(role.id);
  return role.id;
}

const testUserIds: string[] = [];
const testRoleIds: string[] = [];

let superAdminEmail = '';
let superAdminId = '';
let superAdminToken = '';
let rbacManagerEmail = '';
let rbacManagerId = '';
let rbacManagerRoleId = '';
let rbacManagerToken = '';
let counselorEmail = '';
let counselorId = '';
let counselorToken = '';
let plainUserId = '';
let systemTestRoleId = '';

beforeAll(async () => {
  const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
  const counselorRole = await prisma.role.findUniqueOrThrow({ where: { code: 'COUNSELOR' } });

  // Vai trò tùy chỉnh có rbac.manage (nhưng không có system.manage) để kiểm tra chống leo thang.
  rbacManagerRoleId = await createRoleDirect({
    code: `TEST_RBAC_MGR_${suffix}`,
    name: 'Kiểm thử quản lý RBAC',
    permissions: ['rbac.view', 'rbac.manage', 'crm.view', 'crm.create'],
  });
  // Vai trò hệ thống tạo riêng cho test để không đụng ma trận seed.
  systemTestRoleId = await createRoleDirect({
    code: `TEST_SYS_ROLE_${suffix}`,
    name: 'Vai trò hệ thống kiểm thử',
    isSystem: true,
    permissions: ['crm.view'],
  });

  superAdminEmail = `rbac-super-${randomUUID()}@example.invalid`;
  superAdminId = await createUser(superAdminEmail, [superAdminRole.id]);
  rbacManagerEmail = `rbac-mgr-${randomUUID()}@example.invalid`;
  rbacManagerId = await createUser(rbacManagerEmail, [rbacManagerRoleId]);
  counselorEmail = `rbac-counselor-${randomUUID()}@example.invalid`;
  counselorId = await createUser(counselorEmail, [counselorRole.id]);
  plainUserId = await createUser(`rbac-plain-${randomUUID()}@example.invalid`, []);

  superAdminToken = await login(superAdminEmail);
  rbacManagerToken = await login(rbacManagerEmail);
  counselorToken = await login(counselorEmail);
});

afterAll(async () => {
  const userIds = [...new Set([...testUserIds, superAdminId, rbacManagerId, counselorId, plainUserId])].filter(Boolean);
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  // Xóa các vai trò kiểm thử (rolePermissions cascade theo role).
  await prisma.role.deleteMany({ where: { id: { in: testRoleIds } } });
  await prisma.$disconnect();
});

describe('RBAC động — CRUD vai trò & ma trận quyền (1.3)', () => {
  it('chặn 401 khi thiếu token và 403 khi thiếu quyền rbac.view / rbac.manage', async () => {
    expect((await http().get('/api/rbac/roles')).status).toBe(401);

    const counselorList = await http().get('/api/rbac/roles').set('Authorization', `Bearer ${counselorToken}`);
    expect(counselorList.status).toBe(403);
    expect(counselorList.body.error.code).toBe('FORBIDDEN');

    const counselorCreate = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${counselorToken}`)
      .send({ code: `NOPE_${suffix}`, name: 'Không hợp lệ', permissions: ['crm.view'] });
    expect(counselorCreate.status).toBe(403);

    const viewerOnlyRoleId = await createRoleDirect({
      code: `TEST_RBAC_VIEW_${suffix}`,
      name: 'Chỉ xem RBAC',
      permissions: ['rbac.view'],
    });
    const viewerEmail = `rbac-viewer-${randomUUID()}@example.invalid`;
    await createUser(viewerEmail, [viewerOnlyRoleId]);
    const viewerToken = await login(viewerEmail);

    expect((await http().get('/api/rbac/roles').set('Authorization', `Bearer ${viewerToken}`)).status).toBe(200);
    const viewerCreate = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ code: `VIEWER_TRY_${suffix}`, name: 'Thử tạo', permissions: [] });
    expect(viewerCreate.status).toBe(403);
  });

  it('liệt kê quyền, vai trò và chi tiết vai trò; trả 404 với id không hợp lệ', async () => {
    const perms = await http().get('/api/rbac/permissions').set('Authorization', `Bearer ${superAdminToken}`);
    expect(perms.status).toBe(200);
    const codes = (perms.body.data.permissions as Array<{ code: string; module: string }>).map((p) => p.code);
    expect(codes).toEqual(expect.arrayContaining(['rbac.view', 'rbac.manage', 'crm.view', 'system.manage']));

    const list = await http().get('/api/rbac/roles').set('Authorization', `Bearer ${superAdminToken}`);
    expect(list.status).toBe(200);
    const roles = list.body.data.roles as Array<{ id: string; code: string; permissions: string[]; isSystem: boolean }>;
    expect(roles.map((r) => r.code)).toEqual(expect.arrayContaining(['SUPER_ADMIN', 'TEACHER', 'COUNSELOR']));

    const detail = await http().get(`/api/rbac/roles/${systemTestRoleId}`).set('Authorization', `Bearer ${superAdminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.role).toMatchObject({ id: systemTestRoleId, isSystem: true, permissions: ['crm.view'] });

    expect((await http().get('/api/rbac/roles/not-a-uuid').set('Authorization', `Bearer ${superAdminToken}`)).status).toBe(404);
    expect((await http().get(`/api/rbac/roles/${randomUUID()}`).set('Authorization', `Bearer ${superAdminToken}`)).status).toBe(404);
  });

  it('SUPER_ADMIN tạo vai trò tùy chỉnh, ghi AuditLog; mã trùng 409, mã quyền lạ 400, dữ liệu sai 400', async () => {
    const code = `TEST_CREATE_${suffix}`;
    const created = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code, name: 'Trưởng nhóm tuyển sinh', description: 'Vai trò kiểm thử', permissions: ['crm.update', 'crm.view', 'crm.view'] });
    expect(created.status).toBe(201);
    const role = created.body.data.role as { id: string; code: string; isSystem: boolean; permissions: string[]; userCount: number };
    testRoleIds.push(role.id);
    expect(role).toMatchObject({ code, isSystem: false, permissions: ['crm.update', 'crm.view'], userCount: 0 });

    const audit = await prisma.auditLog.findFirst({ where: { actorId: superAdminId, action: 'ROLE_CREATED', entityId: role.id } });
    expect(audit).not.toBeNull();
    expect(audit?.ipAddress).toBeTruthy();
    expect(audit?.afterJson).toMatchObject({ code, permissions: ['crm.update', 'crm.view'] });

    const duplicate = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code, name: 'Trùng mã', permissions: [] });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('ROLE_CODE_EXISTS');

    const unknownPerm = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code: `TEST_BAD_PERM_${suffix}`, name: 'Quyền lạ', permissions: ['khong.ton_tai'] });
    expect(unknownPerm.status).toBe(400);
    expect(unknownPerm.body.error.code).toBe('UNKNOWN_PERMISSION');

    const invalid = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code: 'bad code', name: '', permissions: 'crm.view' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('chống leo thang: chỉ được cấp quyền mình đang có', async () => {
    // rbacManager không có finance.view → không thể tạo vai trò chứa finance.view.
    const escalate = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ code: `TEST_ESCALATE_${suffix}`, name: 'Leo thang', permissions: ['crm.view', 'finance.view'] });
    expect(escalate.status).toBe(403);
    expect(escalate.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');
    const audit = await prisma.auditLog.findFirst({
      where: { actorId: rbacManagerId, action: 'PRIVILEGE_ESCALATION_BLOCKED', entity: 'Role' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.afterJson)).toContain('finance.view');

    // Quyền mình đang có → được phép tạo.
    const allowed = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ code: `TEST_MGR_OK_${suffix}`, name: 'Trong phạm vi', permissions: ['crm.view', 'rbac.view'] });
    expect(allowed.status).toBe(201);
    testRoleIds.push(allowed.body.data.role.id);

    // Có rbac.manage nhưng không phải SUPER_ADMIN → không được tạo vai trò chứa rbac.manage.
    const privileged = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ code: `TEST_MGR_PRIV_${suffix}`, name: 'Đặc quyền', permissions: ['rbac.manage'] });
    expect(privileged.status).toBe(403);
    expect(privileged.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');

    // Thử cấp system.manage (không sở hữu) → bị chặn.
    const systemEscalate = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ code: `TEST_MGR_SYS_${suffix}`, name: 'Toàn quyền', permissions: ['system.manage'] });
    expect(systemEscalate.status).toBe(403);
    expect(systemEscalate.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');
  });

  it('chống leo thang: chỉ SUPER_ADMIN được sửa/xóa vai trò hệ thống hoặc chứa system.manage / rbac.manage', async () => {
    // rbacManager sửa vai trò hệ thống → 403.
    const editSystem = await http()
      .put(`/api/rbac/roles/${systemTestRoleId}`)
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ name: 'Đổi tên hệ thống' });
    expect(editSystem.status).toBe(403);
    expect(editSystem.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');

    // rbacManager xóa vai trò hệ thống → 403 (không phải 409) vì thiếu thẩm quyền.
    const deleteSystem = await http().delete(`/api/rbac/roles/${systemTestRoleId}`).set('Authorization', `Bearer ${rbacManagerToken}`);
    expect(deleteSystem.status).toBe(403);

    // Vai trò tùy chỉnh nhưng chứa rbac.manage → chỉ SUPER_ADMIN sửa được.
    const editPrivilegedCustom = await http()
      .put(`/api/rbac/roles/${rbacManagerRoleId}`)
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ name: 'Đổi tên vai trò của mình' });
    expect(editPrivilegedCustom.status).toBe(403);
  });

  it('chống leo thang: không tự sửa vai trò của chính mình', async () => {
    const selfEditBySuper = await http()
      .put(`/api/rbac/roles/${systemTestRoleId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ description: 'SUPER_ADMIN không tự sửa vai trò của mình' });
    // systemTestRoleId không gán cho superAdmin → đây là sửa vai trò hệ thống khác nên hợp lệ.
    expect(selfEditBySuper.status).toBe(200);

    const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
    const selfEditOwn = await http()
      .put(`/api/rbac/roles/${superAdminRole.id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ description: 'Thử tự sửa' });
    expect(selfEditOwn.status).toBe(403);
    expect(selfEditOwn.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');
    const audit = await prisma.auditLog.findFirst({
      where: { actorId: superAdminId, action: 'PRIVILEGE_ESCALATION_BLOCKED', entity: 'Role', entityId: superAdminRole.id },
    });
    expect(audit).not.toBeNull();
    expect(audit?.afterJson).toMatchObject({ reason: 'SELF_ROLE_EDIT' });

    // Không tự đổi vai trò của chính mình qua API gán vai trò.
    const selfAssign = await http()
      .put(`/api/rbac/users/${superAdminId}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [superAdminRole.id] });
    expect(selfAssign.status).toBe(403);
    expect(selfAssign.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');
  });

  it('SUPER_ADMIN cập nhật tên và thay toàn bộ ma trận quyền, ghi before/after', async () => {
    const code = `TEST_UPDATE_${suffix}`;
    const created = await http()
      .post('/api/rbac/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code, name: 'Ban đầu', permissions: ['crm.view', 'crm.create'] });
    expect(created.status).toBe(201);
    const roleId = created.body.data.role.id as string;
    testRoleIds.push(roleId);

    const updated = await http()
      .put(`/api/rbac/roles/${roleId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Đã cập nhật', description: 'Mô tả mới', permissions: ['crm.view', 'crm.update', 'crm.export'] });
    expect(updated.status).toBe(200);
    expect(updated.body.data.role).toMatchObject({
      name: 'Đã cập nhật',
      description: 'Mô tả mới',
      permissions: ['crm.export', 'crm.update', 'crm.view'],
    });

    const audit = await prisma.auditLog.findFirst({ where: { actorId: superAdminId, action: 'ROLE_UPDATED', entityId: roleId } });
    expect(audit).not.toBeNull();
    expect(audit?.beforeJson).toMatchObject({ name: 'Ban đầu', permissions: ['crm.create', 'crm.view'] });
    expect(audit?.afterJson).toMatchObject({ name: 'Đã cập nhật', permissions: ['crm.export', 'crm.update', 'crm.view'] });

    const removeOnly = await http()
      .put(`/api/rbac/roles/${roleId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ permissions: ['crm.view'] });
    expect(removeOnly.status).toBe(200);
    expect(removeOnly.body.data.role.permissions).toEqual(['crm.view']);
  });

  it('gán vai trò cho user: chặn gán vai trò đặc quyền/cao hơn, cho phép trong phạm vi, quyền có hiệu lực ngay', async () => {
    const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });

    // rbacManager không được gán SUPER_ADMIN cho người khác.
    const assignSuper = await http()
      .put(`/api/rbac/users/${plainUserId}/roles`)
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ roleIds: [superAdminRole.id] });
    expect(assignSuper.status).toBe(403);
    expect(assignSuper.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');

    // rbacManager không được gán vai trò có quyền mình không có (finance.view).
    const financeRoleId = await createRoleDirect({
      code: `TEST_FINANCE_${suffix}`,
      name: 'Vai trò tài chính',
      permissions: ['finance.view'],
    });
    const assignHigher = await http()
      .put(`/api/rbac/users/${plainUserId}/roles`)
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ roleIds: [financeRoleId] });
    expect(assignHigher.status).toBe(403);
    expect(assignHigher.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');

    // rbacManager gán vai trò trong phạm vi quyền của mình → thành công + audit.
    const inScopeRoleId = await createRoleDirect({
      code: `TEST_INSCOPE_${suffix}`,
      name: 'Trong phạm vi',
      permissions: ['crm.view'],
    });
    const assignOk = await http()
      .put(`/api/rbac/users/${plainUserId}/roles`)
      .set('Authorization', `Bearer ${rbacManagerToken}`)
      .send({ roleIds: [inScopeRoleId] });
    expect(assignOk.status).toBe(200);
    expect(assignOk.body.data).toMatchObject({ userId: plainUserId, roles: [`TEST_INSCOPE_${suffix}`] });

    const audit = await prisma.auditLog.findFirst({ where: { actorId: rbacManagerId, action: 'USER_ROLES_CHANGED', entityId: plainUserId } });
    expect(audit).not.toBeNull();
    expect(audit?.beforeJson).toMatchObject({ roles: [] });
    expect(audit?.afterJson).toMatchObject({ roles: [`TEST_INSCOPE_${suffix}`] });

    // Quyền có hiệu lực ngay ở request kế tiếp (không cần đăng nhập lại).
    const beforeGrant = await http().get('/api/rbac/roles').set('Authorization', `Bearer ${counselorToken}`);
    expect(beforeGrant.status).toBe(403);

    const rbacViewRoleId = await createRoleDirect({
      code: `TEST_RBAC_VIEW_GRANT_${suffix}`,
      name: 'Xem RBAC cấp cho counselor',
      permissions: ['rbac.view'],
    });
    const grant = await http()
      .put(`/api/rbac/users/${counselorId}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [rbacViewRoleId] });
    expect(grant.status).toBe(200);
    expect(grant.body.data.roles).toEqual([`TEST_RBAC_VIEW_GRANT_${suffix}`]);

    const afterGrant = await http().get('/api/rbac/roles').set('Authorization', `Bearer ${counselorToken}`);
    expect(afterGrant.status).toBe(200);

    // Thu hồi quyền cũng có hiệu lực ngay.
    const revoke = await http()
      .put(`/api/rbac/users/${counselorId}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [] });
    expect(revoke.status).toBe(200);
    const afterRevoke = await http().get('/api/rbac/roles').set('Authorization', `Bearer ${counselorToken}`);
    expect(afterRevoke.status).toBe(403);

    // Gán lại COUNSELOR cho counselor để dọn trạng thái gốc.
    const counselorRole = await prisma.role.findUniqueOrThrow({ where: { code: 'COUNSELOR' } });
    const restore = await http()
      .put(`/api/rbac/users/${counselorId}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [counselorRole.id] });
    expect(restore.status).toBe(200);

    // Vai trò không tồn tại → 400; user không tồn tại → 404.
    const unknownRole = await http()
      .put(`/api/rbac/users/${plainUserId}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [randomUUID()] });
    expect(unknownRole.status).toBe(400);
    expect(unknownRole.body.error.code).toBe('UNKNOWN_ROLE');

    const unknownUser = await http()
      .put(`/api/rbac/users/${randomUUID()}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [counselorRole.id] });
    expect(unknownUser.status).toBe(404);
  });

  it('xóa vai trò: chặn vai trò hệ thống (409), vai trò đang gán (409), tự xóa (403); xóa được vai trò rỗng + audit', async () => {
    // Vai trò hệ thống không xóa được kể cả SUPER_ADMIN.
    const delSystem = await http().delete(`/api/rbac/roles/${systemTestRoleId}`).set('Authorization', `Bearer ${superAdminToken}`);
    expect(delSystem.status).toBe(409);
    expect(delSystem.body.error.code).toBe('ROLE_IS_SYSTEM');

    // Vai trò đang được gán → 409.
    const inUseRoleId = await createRoleDirect({
      code: `TEST_INUSE_${suffix}`,
      name: 'Đang dùng',
      permissions: [],
    });
    const tmpUserEmail = `rbac-tmp-${randomUUID()}@example.invalid`;
    const tmpUserId = await createUser(tmpUserEmail, [inUseRoleId]);
    const delInUse = await http().delete(`/api/rbac/roles/${inUseRoleId}`).set('Authorization', `Bearer ${superAdminToken}`);
    expect(delInUse.status).toBe(409);
    expect(delInUse.body.error.code).toBe('ROLE_IN_USE');

    // Gỡ vai trò khỏi user rồi xóa → 200 + audit.
    const unassign = await http()
      .put(`/api/rbac/users/${tmpUserId}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [] });
    expect(unassign.status).toBe(200);
    void tmpUserEmail;

    const delOk = await http().delete(`/api/rbac/roles/${inUseRoleId}`).set('Authorization', `Bearer ${superAdminToken}`);
    expect(delOk.status).toBe(200);
    const audit = await prisma.auditLog.findFirst({ where: { actorId: superAdminId, action: 'ROLE_DELETED', entityId: inUseRoleId } });
    expect(audit).not.toBeNull();
    expect(audit?.beforeJson).toMatchObject({ code: `TEST_INUSE_${suffix}` });

    // Không tìm thấy → 404.
    expect((await http().delete(`/api/rbac/roles/${randomUUID()}`).set('Authorization', `Bearer ${superAdminToken}`)).status).toBe(404);

    // SUPER_ADMIN tự xóa vai trò của chính mình → 403.
    const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
    const delSelf = await http().delete(`/api/rbac/roles/${superAdminRole.id}`).set('Authorization', `Bearer ${superAdminToken}`);
    expect(delSelf.status).toBe(403);
    expect(delSelf.body.error.code).toBe('PRIVILEGE_ESCALATION_BLOCKED');
  });
});
