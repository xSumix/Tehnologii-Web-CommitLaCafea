import { badRequest } from './errors.js';
import { STATUSES, DECISIONS, decisionRequiresReason } from './services/workflow.js';

export const CATEGORIES = [
  'ENVIRONMENTAL_PERMIT',
  'CONSTRUCTION_PERMIT',
  'TAX_COMPLIANCE',
  'SAFETY_CERTIFICATION',
  'OPERATING_LICENSE',
];
export const ALLOWED_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain'];
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_REQUEST = 10;
export const REQUEST_SORT_FIELDS = ['createdAt', 'updatedAt', 'title', 'status', 'category', 'id'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REGISTRY_RE = /^RO\d{2,10}$/;
const FILE_NAME_RE = /^[^\\/\u0000-\u001f]+$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function readString(src, field, rules, errors, out) {
  const raw = src[field];
  if (raw === undefined) {
    if (rules.required !== false) errors[field] = 'is required';
    return;
  }
  if (typeof raw !== 'string') {
    errors[field] = 'must be a string';
    return;
  }
  let value = rules.trim === false ? raw : raw.trim();
  if (rules.upper) value = value.toUpperCase();
  const min = rules.min ?? 1;
  if (value.length === 0 && min > 0) errors[field] = 'must not be empty';
  else if (value.length < min) errors[field] = `must be at least ${min} characters`;
  else if (rules.max && value.length > rules.max) errors[field] = `must be at most ${rules.max} characters`;
  else if (rules.pattern && !rules.pattern.test(value)) errors[field] = rules.message || 'has an invalid format';
  else if (rules.oneOf && !rules.oneOf.includes(value)) errors[field] = `must be one of: ${rules.oneOf.join(', ')}`;
  else out[field] = value;
}

function finish(errors, out) {
  if (Object.keys(errors).length > 0) throw badRequest(errors);
  return out;
}

function body(raw) {
  if (!isObject(raw)) throw badRequest({ body: 'must be a JSON object' });
  return raw;
}

export function parseId(raw, name = 'id') {
  const n = Number(raw);
  if (!/^\d+$/.test(String(raw)) || !Number.isSafeInteger(n) || n < 1) {
    throw badRequest({ [name]: 'must be a positive integer' });
  }
  return n;
}

export function validateRegister(raw) {
  const errors = {};
  const src = body(raw);
  const out = {};
  readString(src, 'email', { max: 254, pattern: EMAIL_RE, message: 'must be a valid email address' }, errors, out);
  readString(src, 'fullName', { min: 2, max: 120 }, errors, out);
  readString(src, 'password', { min: 8, trim: false }, errors, out);
  if (out.email) out.email = out.email.toLowerCase();
  if (typeof src.password === 'string' && Buffer.byteLength(src.password) > 72) {
    errors.password = 'must be at most 72 bytes';
    delete out.password;
  }
  return finish(errors, out); 
}

export function validateLogin(raw) {
  const errors = {};
  const src = body(raw);
  const out = {};
  readString(src, 'email', { max: 254 }, errors, out);
  readString(src, 'password', { max: 200, trim: false }, errors, out);
  if (out.email) out.email = out.email.toLowerCase();
  return finish(errors, out);
}

export function validateRequestInput(raw, { partial = false } = {}) {
  const errors = {};
  const src = body(raw);
  const out = {};
  const required = !partial;
  readString(src, 'title', { min: 3, max: 200, required }, errors, out);
  readString(src, 'description', { min: 10, max: 5000, required }, errors, out);
  readString(src, 'category', { oneOf: CATEGORIES, required }, errors, out);
  readString(
    src,
    'registryCode',
    { pattern: REGISTRY_RE, upper: true, required, message: 'must look like RO12345678 (RO + 2-10 digits)' },
    errors,
    out,
  );
  if (partial && Object.keys(errors).length === 0 && Object.keys(out).length === 0) {
    errors.body = 'at least one editable field is required';
  }
  return finish(errors, out); 
}

export function validateAttachment(raw) {
  const errors = {};
  const src = body(raw);
  const out = {};
  readString(src, 'fileName', { max: 255, pattern: FILE_NAME_RE, message: 'must not contain path separators' }, errors, out);
  readString(src, 'mimeType', { oneOf: ALLOWED_MIME_TYPES }, errors, out);
  if (src.sizeBytes === undefined) errors.sizeBytes = 'is required';
  else if (!Number.isInteger(src.sizeBytes) || src.sizeBytes < 1 || src.sizeBytes > MAX_ATTACHMENT_BYTES) {
    errors.sizeBytes = `must be an integer between 1 and ${MAX_ATTACHMENT_BYTES}`;
  } else out.sizeBytes = src.sizeBytes;
  return finish(errors, out);
}

export function validateDecision(raw) {
  const errors = {};
  const src = body(raw);
  const out = {};
  readString(src, 'decision', { oneOf: DECISIONS }, errors, out);
  readString(src, 'reason', { required: false, max: 2000 }, errors, out);
  if (out.decision && decisionRequiresReason(out.decision) && !out.reason && !errors.reason) {
    errors.reason = 'is required for this decision';
  }
  return finish(errors, out);
}

export function validateAssign(raw) {
  const errors = {};
  const src = body(raw);
  const out = {};
  if (!Number.isInteger(src.reviewerId) || src.reviewerId < 1) errors.reviewerId = 'must be a positive integer';
  else out.reviewerId = src.reviewerId;
  return finish(errors, out);
}

function queryString(query, field, errors) {
  const v = query[field];
  if (v === undefined) return undefined;
  if (typeof v !== 'string') {
    errors[field] = 'must be a single value';
    return undefined;
  }
  return v;
}

function queryInt(query, field, { min, max, fallback }, errors) {
  const v = queryString(query, field, errors);
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!/^\d+$/.test(v) || n < min || n > max) {
    errors[field] = `must be an integer between ${min} and ${max}`;
    return fallback;
  }
  return n;
}

function parsePagination(query, errors) {
  return {
    page: queryInt(query, 'page', { min: 1, max: 1_000_000, fallback: 1 }, errors),
    pageSize: queryInt(query, 'pageSize', { min: 1, max: 100, fallback: 20 }, errors),
  };
}

function queryDate(query, field, errors) {
  const v = queryString(query, field, errors);
  if (v === undefined) return undefined;
  const t = Date.parse(v);
  if (Number.isNaN(t)) {
    errors[field] = 'must be an ISO-8601 date';
    return undefined;
  }
  return new Date(t);
}

export function parseRequestListQuery(query) {
  const errors = {};
  const out = parsePagination(query, errors);

  const status = queryString(query, 'status', errors);
  if (status !== undefined && !STATUSES.includes(status)) errors.status = `must be one of: ${STATUSES.join(', ')}`;
  else out.status = status;

  const category = queryString(query, 'category', errors);
  if (category !== undefined && !CATEGORIES.includes(category)) errors.category = `must be one of: ${CATEGORIES.join(', ')}`;
  else out.category = category;

  const search = queryString(query, 'search', errors);
  if (search !== undefined && search.length > 100) errors.search = 'must be at most 100 characters';
  else out.search = search?.trim() || undefined;

  const sortBy = queryString(query, 'sortBy', errors) ?? 'createdAt';
  if (!REQUEST_SORT_FIELDS.includes(sortBy)) errors.sortBy = `must be one of: ${REQUEST_SORT_FIELDS.join(', ')}`;
  out.sortBy = sortBy;

  const order = (queryString(query, 'order', errors) ?? 'desc').toLowerCase();
  if (!['asc', 'desc'].includes(order)) errors.order = 'must be asc or desc';
  out.order = order;

  const unassigned = queryString(query, 'unassigned', errors);
  if (unassigned !== undefined && !['true', 'false'].includes(unassigned)) errors.unassigned = 'must be true or false';
  out.unassigned = unassigned === 'true' ? true : unassigned === 'false' ? false : undefined;

  out.assignedReviewerId = queryInt(query, 'assignedReviewerId', { min: 1, max: 2 ** 31, fallback: undefined }, errors);
  out.applicantId = queryInt(query, 'applicantId', { min: 1, max: 2 ** 31, fallback: undefined }, errors);
  return finish(errors, out);
}

export function parseAuditQuery(query) {
  const errors = {};
  const out = parsePagination(query, errors);
  out.requestId = queryInt(query, 'requestId', { min: 1, max: 2 ** 31, fallback: undefined }, errors);
  out.actorId = queryInt(query, 'actorId', { min: 1, max: 2 ** 31, fallback: undefined }, errors);
  out.action = queryString(query, 'action', errors);
  if (out.action !== undefined && !/^[A-Z_]{1,60}$/.test(out.action)) errors.action = 'has an invalid format';
  out.outcome = queryString(query, 'outcome', errors);
  if (out.outcome !== undefined && !['SUCCESS', 'FAILURE'].includes(out.outcome)) errors.outcome = 'must be SUCCESS or FAILURE';
  out.from = queryDate(query, 'from', errors);
  out.to = queryDate(query, 'to', errors);
  const order = queryString(query, 'order', errors);
  if (order !== undefined && !['asc', 'desc'].includes(order.toLowerCase())) errors.order = 'must be asc or desc';
  out.order = (order ?? (out.requestId ? 'asc' : 'desc')).toLowerCase();
  return finish(errors, out);
}