import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  sequelize,
  Request,
  AuditLog,
  resetDb,
  cleanupDb,
  makeUser,
  buildApp,
  bearer,
  assertIntegrity,
} from './helpers.js';

before(async () => {
  await resetDb();
});

beforeEach(async () => {
  await resetDb();
});

after(async () => {
  await cleanupDb();
});

async function createAuditEntry() {
  const applicant = await makeUser('APPLICANT');

  const request = await Request.create({
    title: 'Test request',
    description: 'Request created for audit integration tests.',
    category: 'ENVIRONMENTAL_PERMIT',
    registryCode: 'RO12345678',
    applicantId: applicant.id,
    status: 'DRAFT',
    currentStage: 1,
  });

  const entry = await AuditLog.create({
    requestId: request.id,
    actorId: applicant.id,
    actorRole: applicant.role,
    action: 'REQUEST_CREATED',
    outcome: 'SUCCESS',
    previousState: null,
    newState: 'DRAFT',
    metadata: { test: true },
  });

  return { applicant, request, entry };
}

test('AUD: audit logs cannot be updated through Sequelize', async () => {
  const { entry } = await createAuditEntry();

  await assert.rejects(
    entry.update({ action: 'TAMPERED' }),
    /append-only/i,
  );
});

test('AUD: audit logs cannot be deleted through Sequelize', async () => {
  const { entry } = await createAuditEntry();

  await assert.rejects(
    entry.destroy(),
    /append-only/i,
  );
});

test('AUD: SQLite trigger blocks direct SQL updates', async () => {
  const { entry } = await createAuditEntry();

  await assertIntegrity(
    sequelize.query(
      'UPDATE AuditLogs SET action = ? WHERE id = ?',
      { replacements: ['TAMPERED', entry.id] },
    ),
    /append-only/i,
  );
});

test('AUD: SQLite trigger blocks direct SQL deletes', async () => {
  const { entry } = await createAuditEntry();

  await assertIntegrity(
    sequelize.query(
      'DELETE FROM AuditLogs WHERE id = ?',
      { replacements: [entry.id] },
    ),
    /append-only/i,
  );
});

test('SEC: unauthenticated users cannot access audit logs', async () => {
  const { app, http } = buildApp();

  const response = await http.get('/api/audit-logs');

  assert.equal(response.status, 401);
});

test('SEC: applicants cannot access audit logs', async () => {
  const { http } = buildApp();
  const applicant = await makeUser('APPLICANT');

  const response = await http
    .get('/api/audit-logs')
    .set(bearer(applicant));

  assert.equal(response.status, 403);
});

test('SEC: administrators can access audit logs', async () => {
  await createAuditEntry();

  const { http } = buildApp();
  const admin = await makeUser('ADMIN');

  const response = await http
    .get('/api/audit-logs')
    .set(bearer(admin));

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(response.body.data));
  assert.equal(response.body.data.length, 1);
});