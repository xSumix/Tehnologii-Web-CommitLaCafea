import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAuditQuery, parseId, parseRequestListQuery, validateAssign, validateAttachment, validateDecision,
  validateLogin, validateRegister, validateRequestInput,
} from '../src/validators.js';

const fields = (fn) => { try { fn(); } catch (e) { return Object.keys(e.details ?? {}).sort(); } return []; };
const good = { title: 'A valid title', description: 'A sufficiently long description.', category: 'TAX_COMPLIANCE', registryCode: 'ro12345678' };

test('request input: valid payload is normalised (registry code upper-cased) and extra fields are dropped', () => {
  const out = validateRequestInput({ ...good, status: 'APPROVED', applicantId: 99, role: 'ADMIN' });
  assert.deepEqual(out, { ...good, registryCode: 'RO12345678' });
});

test('request input: reports every invalid field at once', () => {
  assert.deepEqual(fields(() => validateRequestInput({})), ['category', 'description', 'registryCode', 'title']);
  assert.deepEqual(
    fields(() => validateRequestInput({ title: 'ab', description: 'short', category: 'NOPE', registryCode: 'XX1' })),
    ['category', 'description', 'registryCode', 'title'],
  );
  assert.deepEqual(fields(() => validateRequestInput({ title: 123, description: '   ', category: 'TAX_COMPLIANCE', registryCode: 'RO12' })), ['description', 'title']);
  assert.deepEqual(fields(() => validateRequestInput('not an object')), ['body']);
  assert.deepEqual(fields(() => validateRequestInput({ title: 'x'.repeat(201), description: good.description, category: good.category, registryCode: 'RO12' })), ['title']);
});

test('request input (partial): needs at least one field but not all', () => {
  assert.deepEqual(validateRequestInput({ title: 'New title' }, { partial: true }), { title: 'New title' });
  assert.deepEqual(fields(() => validateRequestInput({}, { partial: true })), ['body']);
  assert.deepEqual(fields(() => validateRequestInput({ category: 'x' }, { partial: true })), ['category']);
});

test('register: role in the body is ignored, e-mail lower-cased, password rules enforced', () => {
  const out = validateRegister({ email: 'Jane@Example.TEST', fullName: 'Jane Doe', password: 'longenough1', role: 'ADMIN' });
  assert.deepEqual(out, { email: 'jane@example.test', fullName: 'Jane Doe', password: 'longenough1' });
  assert.deepEqual(fields(() => validateRegister({ email: 'bad', fullName: 'J', password: 'short' })), ['email', 'fullName', 'password']);
  assert.deepEqual(fields(() => validateRegister({ email: 'a@b.test', fullName: 'Jane', password: 'x'.repeat(73) })), ['password']);
});

test('login: both fields required', () => {
  assert.deepEqual(fields(() => validateLogin({})), ['email', 'password']);
  assert.equal(validateLogin({ email: 'A@B.TEST', password: 'p' }).email, 'a@b.test');
});

test('attachment: allow-listed type, size bounds, no path separators', () => {
  assert.equal(validateAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 }).sizeBytes, 10);
  assert.deepEqual(fields(() => validateAttachment({ fileName: '../etc/passwd', mimeType: 'application/x-msdownload', sizeBytes: 0 })), ['fileName', 'mimeType', 'sizeBytes']);
  assert.deepEqual(fields(() => validateAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 11 * 1024 * 1024 })), ['sizeBytes']);
  assert.deepEqual(fields(() => validateAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf' })), ['sizeBytes']);
  assert.deepEqual(fields(() => validateAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1.5 })), ['sizeBytes']);
});

test('decision: reason mandatory for REJECT and REQUEST_INFO, optional for APPROVE', () => {
  assert.deepEqual(validateDecision({ decision: 'APPROVE' }), { decision: 'APPROVE' });
  assert.deepEqual(fields(() => validateDecision({ decision: 'REJECT' })), ['reason']);
  assert.deepEqual(fields(() => validateDecision({ decision: 'REQUEST_INFO', reason: '   ' })), ['reason']);
  assert.deepEqual(fields(() => validateDecision({ decision: 'MAYBE' })), ['decision']);
  assert.deepEqual(validateDecision({ decision: 'REJECT', reason: ' Missing documents ' }), { decision: 'REJECT', reason: 'Missing documents' });
});

test('assign: reviewerId must be a positive integer (not a numeric string)', () => {
  assert.equal(validateAssign({ reviewerId: 4 }).reviewerId, 4);
  assert.deepEqual(fields(() => validateAssign({ reviewerId: '4' })), ['reviewerId']);
  assert.deepEqual(fields(() => validateAssign({ reviewerId: 0 })), ['reviewerId']);
});

test('parseId accepts only plain positive integers', () => {
  assert.equal(parseId('42'), 42);
  for (const bad of ['0', '-1', '1.5', 'abc', '1e3', '', '12 ', '99999999999999999999']) {
    assert.throws(() => parseId(bad), (e) => e.status === 400, `should reject ${JSON.stringify(bad)}`);
  }
});

test('list query: defaults, bounds and enum validation', () => {
  const q = parseRequestListQuery({});
  assert.deepEqual([q.page, q.pageSize, q.sortBy, q.order], [1, 20, 'createdAt', 'desc']);
  assert.equal(parseRequestListQuery({ pageSize: '100', unassigned: 'true', status: 'DRAFT' }).unassigned, true);
  assert.equal(parseRequestListQuery({ unassigned: 'false' }).unassigned, false);
  for (const bad of [{ pageSize: '101' }, { page: '0' }, { page: 'x' }, { status: 'NOPE' }, { sortBy: 'passwordHash' }, { order: 'sideways' },
    { category: 'x' }, { unassigned: 'maybe' }, { search: 'x'.repeat(101) }, { status: ['A', 'B'] }, { applicantId: '-3' }]) {
    assert.throws(() => parseRequestListQuery(bad), (e) => e.status === 400, JSON.stringify(bad));
  }
});

test('audit query: order defaults to ascending for one request, descending otherwise', () => {
  assert.equal(parseAuditQuery({ requestId: '5' }).order, 'asc');
  assert.equal(parseAuditQuery({}).order, 'desc');
  assert.equal(parseAuditQuery({ requestId: '5', order: 'DESC' }).order, 'desc');
  assert.ok(parseAuditQuery({ from: '2026-01-01T00:00:00Z' }).from instanceof Date);
  for (const bad of [{ from: 'yesterday' }, { action: 'drop table' }, { outcome: 'MAYBE' }, { requestId: 'a' }, { order: 'x' }]) {
    assert.throws(() => parseAuditQuery(bad), (e) => e.status === 400, JSON.stringify(bad));
  }
});