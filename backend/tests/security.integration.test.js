
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  Request,
  resetDb,
  cleanupDb,
  makeUser,
  buildApp,
  bearer,
  actors,
  setupFlow,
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

test('SEC: invalid tokens are rejected', async () => {
  const { http } = buildApp();

  const response = await http
    .get('/api/requests')
    .set('Authorization', 'Bearer invalid.token.value');

  assert.equal(response.status, 401);
});

test('SEC: applicants cannot access another applicant request', async () => {
  const { http } = buildApp();
  const applicant = await makeUser('APPLICANT');
  const otherApplicant = await makeUser('APPLICANT');

  const created = await http
    .post('/api/requests')
    .set(bearer(applicant))
    .send({
      title: 'Private request',
      description: 'This request belongs to another applicant.',
      category: 'ENVIRONMENTAL_PERMIT',
      registryCode: 'RO12345678',
    });

  assert.equal(created.status, 201);

  const response = await http
    .get(`/api/requests/${created.body.id}`)
    .set(bearer(otherApplicant));

  assert.equal(response.status, 404);
});

test('SEC: applicants cannot modify another applicant request', async () => {
  const { http } = buildApp();
  const applicant = await makeUser('APPLICANT');
  const otherApplicant = await makeUser('APPLICANT');

  const created = await http
    .post('/api/requests')
    .set(bearer(applicant))
    .send({
      title: 'Private request',
      description: 'This request belongs to another applicant.',
      category: 'ENVIRONMENTAL_PERMIT',
      registryCode: 'RO12345678',
    });

  assert.equal(created.status, 201);

  const response = await http
    .patch(`/api/requests/${created.body.id}`)
    .set(bearer(otherApplicant))
    .send({ title: 'Unauthorized change' });

  assert.equal(response.status, 404);
});

test('SEC: reviewers cannot decide on an unassigned request', async () => {
  const { http } = buildApp();
  const { applicant, r1 } = await actors();

  const requestId = await setupFlow(http, {
    applicant,
    upTo: 'SUBMITTED',
  });

  const response = await http
    .post(`/api/requests/${requestId}/decisions`)
    .set(bearer(r1))
    .send({ decision: 'APPROVE' });

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'NOT_ASSIGNED');
});

test('SEC: reviewers cannot decide outside their assigned stage', async () => {
  const { http } = buildApp();
  const applicant = await makeUser('APPLICANT');
  const stage2Reviewer = await makeUser('REVIEWER', {
    reviewerStage: 2,
  });

  const request = await Request.create({
    title: 'Stage mismatch test',
    description: 'Request used to test reviewer stage authorization.',
    category: 'ENVIRONMENTAL_PERMIT',
    registryCode: 'RO12345678',
    applicantId: applicant.id,
    assignedReviewerId: stage2Reviewer.id,
    status: 'SUBMITTED',
    currentStage: 1,
  });

  const response = await http
    .post(`/api/requests/${request.id}/decisions`)
    .set(bearer(stage2Reviewer))
    .send({ decision: 'APPROVE' });

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'STAGE_MISMATCH');
});

test('SEC: applicants cannot access administrative reports', async () => {
  const { http } = buildApp();
  const applicant = await makeUser('APPLICANT');

  const response = await http
    .get('/api/reports/summary')
    .set(bearer(applicant));

  assert.equal(response.status, 403);
});
