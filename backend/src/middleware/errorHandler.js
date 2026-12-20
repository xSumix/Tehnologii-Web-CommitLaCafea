import { AppError } from '../errors.js';

const INTEGRITY_RE = /INTEGRITY:\s*([^\n]*)/;

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

export function errorHandler(err, req, res, next) {
  const send = (status, code, message, details) =>
    res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });

  if (err instanceof AppError) return send(err.status, err.code, err.message, err.details);

  const integrity = INTEGRITY_RE.exec(`${err.message ?? ''} ${err.parent?.message ?? ''}`);
  if (integrity) return send(422, 'INTEGRITY_VIOLATION', integrity[1].trim());

  if (err.type === 'entity.parse.failed') return send(400, 'INVALID_JSON', 'Request body is not valid JSON');
  if (err.type === 'entity.too.large') return send(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  if (err.name === 'SequelizeUniqueConstraintError') return send(409, 'CONFLICT', 'A record with these values already exists');
  if (err.name === 'SequelizeValidationError') return send(400, 'VALIDATION_ERROR', 'Validation failed');

  if (process.env.NODE_ENV !== 'test') console.error('Unhandled error:', err.name, err.message);
  return send(500, 'INTERNAL_ERROR', 'Internal server error');
}