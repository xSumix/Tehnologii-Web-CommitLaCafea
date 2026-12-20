import { unprocessable } from '../errors.js';

export const STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  NEEDS_INFO: 'NEEDS_INFO',
  IN_REVIEW: 'IN_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});
export const STATUSES = Object.values(STATUS);

export const DECISION = Object.freeze({
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  REQUEST_INFO: 'REQUEST_INFO',
});
export const DECISIONS = Object.values(DECISION);

export const TOTAL_STAGES = 2;
export const TERMINAL_STATUSES = [STATUS.APPROVED, STATUS.REJECTED];
export const EDITABLE_STATUSES = [STATUS.DRAFT, STATUS.NEEDS_INFO];
export const REVIEWABLE_STATUSES = [STATUS.SUBMITTED, STATUS.IN_REVIEW];

export const isTerminal = (status) => TERMINAL_STATUSES.includes(status);
export const isEditable = (status) => EDITABLE_STATUSES.includes(status);
export const isReviewable = (status) => REVIEWABLE_STATUSES.includes(status);
export const decisionRequiresReason = (decision) =>
  decision === DECISION.REJECT || decision === DECISION.REQUEST_INFO;

function finalized() {
  return unprocessable('REQUEST_FINALIZED', 'The request is in a terminal state and can no longer change');
}

export function assertEditable(status) {
  if (isTerminal(status)) throw finalized();
  if (!isEditable(status)) {
    throw unprocessable('INVALID_STATE', `A request in status ${status} cannot be edited`);
  }
}

export function submitTransition(status) {
  if (isTerminal(status)) throw finalized();
  if (status === STATUS.DRAFT) return { toStatus: STATUS.SUBMITTED, action: 'REQUEST_SUBMITTED' };
  if (status === STATUS.NEEDS_INFO) return { toStatus: STATUS.SUBMITTED, action: 'REQUEST_RESUBMITTED' };
  throw unprocessable('INVALID_TRANSITION', `Cannot submit a request in status ${status}`);
}

export function reviewTransition({ status, currentStage, decision }) {
  if (isTerminal(status)) throw finalized();
  if (!isReviewable(status)) {
    throw unprocessable('INVALID_TRANSITION', `Cannot decide a request in status ${status}`);
  }
  switch (decision) {
    case DECISION.REQUEST_INFO:
      return { toStatus: STATUS.NEEDS_INFO, toStage: currentStage, action: 'INFO_REQUESTED', isFinal: false, advancesStage: false };
    case DECISION.REJECT:
      return { toStatus: STATUS.REJECTED, toStage: currentStage, action: 'REQUEST_REJECTED', isFinal: true, advancesStage: false };
    case DECISION.APPROVE:
      if (currentStage >= TOTAL_STAGES) {
        return { toStatus: STATUS.APPROVED, toStage: currentStage, action: 'REQUEST_APPROVED', isFinal: true, advancesStage: false };
      }
      return { toStatus: STATUS.IN_REVIEW, toStage: currentStage + 1, action: 'STAGE_APPROVED', isFinal: false, advancesStage: true };
    default:
      throw unprocessable('INVALID_DECISION', `Unknown decision ${decision}`);
  }
}