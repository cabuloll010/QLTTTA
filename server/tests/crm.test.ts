import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const suffix = randomUUID().slice(0, 7).toUpperCase();
const password = 'TestPassword!2026';
const testIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
    put: (url: string) => request(api).put(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<string> {
  const response = await http().post('/api/auth/login').send({ email, password });
  if (response.status !== 200 || !response.body.data?.accessToken) throw new Error(`Không đăng nhập được ${email}: HTTP ${response.status}`);
  return response.body.data.accessToken as string;
}

const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const leadIds: string[] = [];

async function makeRole(code: string, permissionCodes: string[]): Promise<string> {
  const permissions = await prisma.permission.findMany({ where: { code: { in: permissionCodes } }, select: { id: true, code: true } });
  if (permissions.length !== permissionCodes.length) throw new Error(`Thiếu permission trong seed: ${permissionCodes.join(', ')}`);
  const role = await prisma.role.create({ data: { code, name: `Kiểm thử ${code}`, rolePermissions: { create: permissions.map((permission) => ({ permissionId: permission.id })) } } });
  roleIds.push(role.id);
  return role.id;
}

async function makeUser(email: string, roleId: string, branchId: string | null): Promise<string> {
  const user = await prisma.user.create({ data: {
    email,
    fullName: `Tư vấn kiểm thử ${suffix}`,
    passwordHash: await bcrypt.hash(password, 10),
    branchId,
    userRoles: { create: [{ roleId }] },
  } });
  userIds.push(user.id);
  return user.id;
}

let scopedToken = '';
let noPermissionToken = '';
let assignOnlyToken = '';
let chainToken = '';
let branchAId = '';
let branchBId = '';
let counselorAId = '';
let counselorBId = '';
let leadAId = '';
let leadBId = '';
let unassignedLeadId = '';

beforeAll(async () => {
  const permissions = await prisma.permission.findMany({ where: { code: { in: ['crm.view', 'crm.update', 'crm.assign', 'system.manage'] } }, select: { id: true, code: true } });
  if (permissions.length !== 4) throw new Error('Seed phải có crm.view, crm.update, crm.assign và system.manage.');
  const permissionId = (code: string) => permissions.find((permission) => permission.code === code)!.id;

  const makeInlineRole = async (code: string, codes: string[]) => {
    const role = await prisma.role.create({
      data: {
        code,
        name: `Kiểm thử ${code}`,
        rolePermissions: { create: codes.map((permission) => ({ permissionId: permissionId(permission) })) },
      },
    });
    roleIds.push(role.id);
    return role.id;
  };

  const scopedRoleId = await makeInlineRole(`TEST_CRM_SCOPE_${suffix}`, ['crm.view', 'crm.update', 'crm.assign']);
  const viewerRoleId = await makeInlineRole(`TEST_CRM_VIEW_${suffix}`, ['crm.view']);
  const noneRoleId = await makeInlineRole(`TEST_CRM_NONE_${suffix}`, []);
  const assignOnlyRoleId = await makeInlineRole(`TEST_CRM_ASSIGN_${suffix}`, ['crm.view', 'crm.assign']);
  const chainRoleId = await makeInlineRole(`TEST_CRM_CHAIN_${suffix}`, ['crm.view', 'crm.update', 'crm.assign', 'system.manage']);

  const branchA = await prisma.branch.create({ data: { code: `CRM-A-${suffix}`, name: 'Cơ sở CRM A', address: '1 Đường Tuyển Sinh, TP.HCM', phone: '02837231101' } });
  const branchB = await prisma.branch.create({ data: { code: `CRM-B-${suffix}`, name: 'Cơ sở CRM B', address: '2 Đường Tuyển Sinh, TP.HCM', phone: '02837231102' } });
  branchAId = branchA.id; branchBId = branchB.id; branchIds.push(branchA.id, branchB.id);

  const scopedEmail = `crm-scope-${randomUUID()}@example.invalid`;
  await makeUser(scopedEmail, scopedRoleId, branchA.id);
  const wrongEmail = `crm-other-${randomUUID()}@example.invalid`;
  await makeUser(wrongEmail, scopedRoleId, branchB.id);
  const viewerEmail = `crm-view-${randomUUID()}@example.invalid`;
  await makeUser(viewerEmail, viewerRoleId, branchA.id);
  const noneEmail = `crm-none-${randomUUID()}@example.invalid`;
  await makeUser(noneEmail, noneRoleId, branchA.id);
  const assignEmail = `crm-assign-${randomUUID()}@example.invalid`;
  await makeUser(assignEmail, assignOnlyRoleId, branchA.id);
  const chainEmail = `crm-chain-${randomUUID()}@example.invalid`;
  await makeUser(chainEmail, chainRoleId, null);

  scopedToken = await login(scopedEmail);
  noPermissionToken = await login(noneEmail);
  assignOnlyToken = await login(assignEmail);
  chainToken = await login(chainEmail);

  counselorAId = await makeUser(`crm-counselor-a-${randomUUID()}@example.invalid`, scopedRoleId, branchA.id);
  counselorBId = await makeUser(`crm-counselor-b-${randomUUID()}@example.invalid`, scopedRoleId, branchB.id);

  const phoneBase = suffix.replace(/[^0-9]/g, '').padEnd(7, '1').slice(0, 7);
  const leadA = await prisma.lead.create({ data: { fullName: `Khách hàng CRM ${suffix} A`, phone: `090${phoneBase}`, branchId: branchA.id, status: 'NEW' } });
  const leadB = await prisma.lead.create({ data: { fullName: `Khách hàng CRM ${suffix} B`, phone: `091${phoneBase}`, branchId: branchB.id, status: 'NEW' } });
  const leadUnassigned = await prisma.lead.create({ data: { fullName: `Khách hàng CRM ${suffix} toàn chuỗi`, phone: `092${phoneBase}`, branchId: null, status: 'NEW' } });
  leadAId = leadA.id; leadBId = leadB.id; unassignedLeadId = leadUnassigned.id;
  leadIds.push(leadA.id, leadB.id, leadUnassigned.id);
});

afterAll(async () => {
  await prisma.leadActivity.deleteMany({ where: { leadId: { in: leadIds } } });
  await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('CRM Lead Pipeline (3.2)', () => {
  it('seed có quyền crm.*; list Kanban/Table chung và filter chi nhánh không rò dữ liệu', async () => {
    const permissions = await prisma.permission.findMany({ where: { code: { in: ['crm.view', 'crm.update', 'crm.assign'] } }, select: { code: true } });
    expect(permissions.map((row) => row.code).sort()).toEqual(['crm.assign', 'crm.update', 'crm.view']);

    expect((await http().get('/api/crm/leads')).status).toBe(401);
    expect((await http().get('/api/crm/leads').set('Authorization', `Bearer ${noPermissionToken}`)).status).toBe(403);
    const local = await http().get('/api/crm/leads').set('Authorization', `Bearer ${scopedToken}`);
    expect(local.status).toBe(200);
    expect(local.body.data.leads.some((lead: { id: string }) => lead.id === leadAId)).toBe(true);
    expect(local.body.data.leads.some((lead: { id: string }) => lead.id === leadBId)).toBe(false);
    expect(local.body.data.leads.some((lead: { id: string }) => lead.id === unassignedLeadId)).toBe(false);
    expect(local.body.data.statusCounts.NEW).toBeGreaterThanOrEqual(1);

    const filtered = await http().get(`/api/crm/leads?status=NEW&branchId=${branchBId}`).set('Authorization', `Bearer ${scopedToken}`);
    expect(filtered.status).toBe(403);
    const all = await http().get('/api/crm/leads').set('Authorization', `Bearer ${chainToken}`);
    expect(all.body.data.leads.some((lead: { id: string }) => lead.id === unassignedLeadId)).toBe(true);
  });

  it('chặn đọc, cập nhật và ghi hoạt động lên Lead chéo chi nhánh; Lead null chỉ chain-wide', async () => {
    expect((await http().get(`/api/crm/leads/${leadBId}`).set('Authorization', `Bearer ${scopedToken}`)).status).toBe(403);
    expect((await http().put(`/api/crm/leads/${leadBId}`).set('Authorization', `Bearer ${scopedToken}`).send({ status: 'CONTACTED' })).status).toBe(403);
    expect((await http().post(`/api/crm/leads/${leadBId}/activities`).set('Authorization', `Bearer ${scopedToken}`).send({ type: 'CALL', content: 'Đã gọi tư vấn' })).status).toBe(403);
    expect((await http().get(`/api/crm/leads/${unassignedLeadId}`).set('Authorization', `Bearer ${scopedToken}`)).status).toBe(403);
    expect((await http().get(`/api/crm/leads/${unassignedLeadId}`).set('Authorization', `Bearer ${chainToken}`)).status).toBe(200);
  });

  it('đổi trạng thái ghi old -> new trong LeadActivity và AuditLog cùng transaction', async () => {
    const response = await http().put(`/api/crm/leads/${leadAId}`).set('Authorization', `Bearer ${scopedToken}`).send({ status: 'CONTACTED' });
    expect(response.status).toBe(200);
    const activity = await prisma.leadActivity.findFirst({ where: { leadId: leadAId, type: 'STATUS_CHANGE' }, orderBy: { createdAt: 'desc' } });
    expect(activity?.content).toContain('NEW → CONTACTED');
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'Lead', entityId: leadAId, action: 'LEAD_STATUS_CHANGED' }, orderBy: { createdAt: 'desc' } });
    expect(audit?.beforeJson).toMatchObject({ status: 'NEW' });
    expect(audit?.afterJson).toMatchObject({ status: 'CONTACTED' });
  });

  it('gán tư vấn viên ACTIVE cùng chi nhánh, ghi LeadActivity và audit; chặn sai chi nhánh/ID', async () => {
    const assigned = await http().put(`/api/crm/leads/${leadAId}`).set('Authorization', `Bearer ${scopedToken}`).send({ counselorId: counselorAId });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.lead.counselorId).toBe(counselorAId);
    expect(await prisma.leadActivity.findFirst({ where: { leadId: leadAId, type: 'COUNSELOR_ASSIGNED' } })).not.toBeNull();
    expect(await prisma.auditLog.findFirst({ where: { entity: 'Lead', entityId: leadAId, action: 'LEAD_COUNSELOR_ASSIGNED' } })).not.toBeNull();

    const wrongBranch = await http().put(`/api/crm/leads/${leadAId}`).set('Authorization', `Bearer ${scopedToken}`).send({ counselorId: counselorBId });
    expect(wrongBranch.status).toBe(400);
    const invalidId = await http().put(`/api/crm/leads/${leadAId}`).set('Authorization', `Bearer ${scopedToken}`).send({ counselorId: randomUUID() });
    expect(invalidId.status).toBe(404);
    const inactiveId = await prisma.user.create({ data: { email: `crm-inactive-${randomUUID()}@example.invalid`, fullName: `Tư vấn ngừng hoạt động ${suffix}`, passwordHash: await bcrypt.hash(password, 10), branchId: branchAId, status: 'INACTIVE' } });
    userIds.push(inactiveId.id);
    const inactive = await http().put(`/api/crm/leads/${leadAId}`).set('Authorization', `Bearer ${scopedToken}`).send({ counselorId: inactiveId.id });
    expect(inactive.status).toBe(400);
  });

  it('crm.assign không bị lẫn với crm.update; ghi hoạt động yêu cầu crm.update', async () => {
    const assign = await http().put(`/api/crm/leads/${leadAId}`).set('Authorization', `Bearer ${assignOnlyToken}`).send({ counselorId: counselorAId });
    expect(assign.status).toBe(200);
    const status = await http().put(`/api/crm/leads/${leadAId}`).set('Authorization', `Bearer ${assignOnlyToken}`).send({ status: 'TEST_SCHEDULED' });
    expect(status.status).toBe(403);
    const activity = await http().post(`/api/crm/leads/${leadAId}/activities`).set('Authorization', `Bearer ${assignOnlyToken}`).send({ type: 'CALL', content: 'Ghi chú chỉ với quyền gán.' });
    expect(activity.status).toBe(403);
  });

  it('ghi hoạt động chăm sóc và từ chối validation; role chỉ đọc không được ghi', async () => {
    const invalid = await http().post(`/api/crm/leads/${leadAId}/activities`).set('Authorization', `Bearer ${scopedToken}`).send({ type: 'CALL', content: 'x' });
    expect(invalid.status).toBe(400);
    const valid = await http().post(`/api/crm/leads/${leadAId}/activities`).set('Authorization', `Bearer ${scopedToken}`).send({ type: 'CALL', content: 'Đã gọi và trao đổi lộ trình phù hợp.' });
    expect(valid.status).toBe(201);
    expect(valid.body.data.activity.author.fullName).toContain('Tư vấn kiểm thử');

    const viewEmail = `crm-view-${randomUUID()}@example.invalid`;
    const viewRole = await prisma.role.create({ data: { code: `TEST_CRM_VIEW_2_${randomUUID().slice(0, 5)}`, name: `Quyền xem CRM ${suffix}`, rolePermissions: { create: [{ permissionId: (await prisma.permission.findUniqueOrThrow({ where: { code: 'crm.view' } })).id }] } } });
    roleIds.push(viewRole.id);
    const viewerId = await makeUser(viewEmail, viewRole.id, branchAId);
    const viewerToken = await login(viewEmail);
    userIds.push(viewerId);
    expect((await http().post(`/api/crm/leads/${leadAId}/activities`).set('Authorization', `Bearer ${viewerToken}`).send({ type: 'NOTE', content: 'Không được ghi hoạt động.' })).status).toBe(403);
  });
});
