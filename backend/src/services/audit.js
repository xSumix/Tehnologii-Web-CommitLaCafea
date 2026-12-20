import { AuditLog } from '../db.js';

export function recordAudit(transaction, { requestId, actor, action, previousState, newState, outcome = 'SUCCESS', metadata }) {
  return AuditLog.create(
    {
      requestId,
      actorId: actor?.id ?? null,
      actorRole: actor?.role ?? 'SYSTEM',
      action,
      outcome,
      previousState: previousState ?? null,
      newState,
      metadata: metadata ?? null,
    },
    { transaction },
  );
}