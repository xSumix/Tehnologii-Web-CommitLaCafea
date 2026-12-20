// Test environment is configured BEFORE the app modules are imported (they read env at load time).
// Each test file runs in its own process (node --test), so each gets its own temp SQLite file.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import request from 'supertest';

const dbFile = path.join(os.tmpdir(), `aac-test-${process.pid}-${crypto.randomUUID()}.sqlite`);
process.env.NODE_ENV = 'test';
process.env.DB_STORAGE = dbFile;
process.env.JWT_SECRET = 'test-secret-only-for-automated-tests-0123456789';
process.env.BCRYPT_ROUNDS = '4';
process.env.COMPLIANCE_API_KEY = 'test-key';

export const db = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { signToken } = await import('../src/services/tokens.js');
const { createRequestService } = await import('../src/services/requestService.js');

export const { sequelize, User, Request, Attachment, ReviewDecision, AuditLog } = db;

export function makeComplianceStub() {
  const stub = {
    mode: 'ok', // 'ok' | 'hold' | 'down'
    calls: 0,
    async verify() {
      stub.calls += 1;
      if (stub.mode === 'down') {
        const { AppError } = await import('../src/errors.js');
        throw new AppError(502, 'COMPLIANCE_UNAVAILABLE', 'The compliance service is unavailable, please retry later');
      }
      return { valid: stub.mode === 'ok', checkedAt: new Date().toISOString() };
    },
  };
  return stub;
}

export async function resetDb() {
  await db.initDb({ force: true });
}

export function buildApp(options = {}) {
  const compliance = options.complianceClient ?? makeComplianceStub();
  const app = createApp({
    complianceClient: compliance,
    loginRateLimit: { windowMs: 60_000, max: 10_000 },
    enableMockCompliance: true,
    ...options,
  });
  return { app, compliance, http: request(app) };
}

export const service = (compliance = makeComplianceStub()) => createRequestService({ complianceClient: compliance });

let counter = 0;
const hash = bcrypt.hashSync('Password123!', 4);

export async function makeUser(role = 'APPLICANT', { reviewerStage = null, email, fullName } = {}) {
  counter += 1;
  return User.create({
    email: email ?? `${role.toLowerCase()}${counter}@example.test`,
    fullName: fullName ?? `${role} User ${counter}`,
    role,
    reviewerStage,
    passwordHash: hash,
  });
}

export const bearer = (user) => ({ Authorization: `Bearer ${signToken(user)}` });

export const validRequest = (overrides = {}) => ({
  title: 'Environmental permit renewal',
  description: 'Renewal of the annual environmental permit for the northern plant.',
  category: 'ENVIRONMENTAL_PERMIT',
  registryCode: 'RO12345678',
  ...overrides,
});

export async function setupFlow(http, { stage1Reviewer, stage2Reviewer, admin, applicant, upTo = 'DRAFT' }) {
  const created = await http.post('/api/requests').set(bearer(applicant)).send(validRequest());
  const id = created.body.id;
  const steps = ['DRAFT', 'SUBMITTED', 'ASSIGNED1', 'IN_REVIEW', 'ASSIGNED2', 'APPROVED'];
  const target = steps.indexOf(upTo);
  const run = {
    SUBMITTED: () => http.post(`/api/requests/${id}/submit`).set(bearer(applicant)),
    ASSIGNED1: () => http.patch(`/api/requests/${id}/assign`).set(bearer(admin)).send({ reviewerId: stage1Reviewer.id }),
    IN_REVIEW: () => http.post(`/api/requests/${id}/decisions`).set(bearer(stage1Reviewer)).send({ decision: 'APPROVE' }),
    ASSIGNED2: () => http.patch(`/api/requests/${id}/assign`).set(bearer(admin)).send({ reviewerId: stage2Reviewer.id }),
    APPROVED: () => http.post(`/api/requests/${id}/decisions`).set(bearer(stage2Reviewer)).send({ decision: 'APPROVE' }),
  };
  for (let i = 1; i <= target; i++) {
    const res = await run[steps[i]]();
    if (res.status >= 400) throw new Error(`setupFlow failed at ${steps[i]}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return id;
}

export async function actors() {
  return {
    admin: await makeUser('ADMIN'),
    applicant: await makeUser('APPLICANT'),
    otherApplicant: await makeUser('APPLICANT'),
    r1: await makeUser('REVIEWER', { reviewerStage: 1 }),
    r1b: await makeUser('REVIEWER', { reviewerStage: 1 }),
    r2: await makeUser('REVIEWER', { reviewerStage: 2 }),
  };
}

export async function cleanupDb() {
  await sequelize.close();
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbFile + suffix, { force: true });
}

export async function assertIntegrity(promise, pattern) {
  await assert.rejects(promise, (e) => pattern.test(`${e.message} ${e.parent?.message ?? ''}`));
}