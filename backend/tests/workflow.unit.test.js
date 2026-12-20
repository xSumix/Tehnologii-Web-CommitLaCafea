import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECISION, STATUS, TOTAL_STAGES, assertEditable, decisionRequiresReason, isEditable, isReviewable, isTerminal,
  reviewTransition, submitTransition,
} from '../src/services/workflow.js';

const codeOf = (fn) => { try { fn(); } catch (e) { return `${e.status}:${e.code}`; } return 'no-error'; };

test('submit: DRAFT and NEEDS_INFO go to SUBMITTED, with distinct audit actions', () => {
  assert.deepEqual(submitTransition(STATUS.DRAFT), { toStatus: 'SUBMITTED', action: 'REQUEST_SUBMITTED' });
  assert.deepEqual(submitTransition(STATUS.NEEDS_INFO), { toStatus: 'SUBMITTED', action: 'REQUEST_RESUBMITTED' });
});

test('submit: every other status is rejected, terminal ones with REQUEST_FINALIZED', () => {
  for (const s of [STATUS.SUBMITTED, STATUS.IN_REVIEW]) assert.equal(codeOf(() => submitTransition(s)), '422:INVALID_TRANSITION');
  for (const s of [STATUS.APPROVED, STATUS.REJECTED]) assert.equal(codeOf(() => submitTransition(s)), '422:REQUEST_FINALIZED');
});

test('review: approving a non-final stage advances the stage and keeps the request IN_REVIEW', () => {
  const t = reviewTransition({ status: STATUS.SUBMITTED, currentStage: 1, decision: DECISION.APPROVE });
  assert.deepEqual(t, { toStatus: 'IN_REVIEW', toStage: 2, action: 'STAGE_APPROVED', isFinal: false, advancesStage: true });
});

test('review: approving the last stage approves the request', () => {
  const t = reviewTransition({ status: STATUS.IN_REVIEW, currentStage: TOTAL_STAGES, decision: DECISION.APPROVE });
  assert.equal(t.toStatus, 'APPROVED');
  assert.equal(t.isFinal, true);
});

test('review: reject is final at any stage; request-info keeps the stage', () => {
  assert.equal(reviewTransition({ status: STATUS.SUBMITTED, currentStage: 1, decision: DECISION.REJECT }).toStatus, 'REJECTED');
  const info = reviewTransition({ status: STATUS.IN_REVIEW, currentStage: 2, decision: DECISION.REQUEST_INFO });
  assert.equal(info.toStatus, 'NEEDS_INFO');
  assert.equal(info.toStage, 2);
});

test('review: impossible transitions are rejected', () => {
  for (const s of [STATUS.DRAFT, STATUS.NEEDS_INFO]) {
    assert.equal(codeOf(() => reviewTransition({ status: s, currentStage: 1, decision: DECISION.APPROVE })), '422:INVALID_TRANSITION');
  }
  for (const s of [STATUS.APPROVED, STATUS.REJECTED]) {
    for (const d of Object.values(DECISION)) {
      assert.equal(codeOf(() => reviewTransition({ status: s, currentStage: 2, decision: d })), '422:REQUEST_FINALIZED');
    }
  }
  assert.equal(codeOf(() => reviewTransition({ status: STATUS.SUBMITTED, currentStage: 1, decision: 'BOGUS' })), '422:INVALID_DECISION');
});

test('status predicates and edit guard', () => {
  assert.ok(isTerminal('APPROVED') && isTerminal('REJECTED') && !isTerminal('DRAFT'));
  assert.ok(isEditable('DRAFT') && isEditable('NEEDS_INFO') && !isEditable('SUBMITTED'));
  assert.ok(isReviewable('SUBMITTED') && isReviewable('IN_REVIEW') && !isReviewable('DRAFT'));
  assert.equal(codeOf(() => assertEditable('DRAFT')), 'no-error');
  assert.equal(codeOf(() => assertEditable('SUBMITTED')), '422:INVALID_STATE');
  assert.equal(codeOf(() => assertEditable('APPROVED')), '422:REQUEST_FINALIZED');
});

test('reason is required exactly for reject and request-info', () => {
  assert.ok(decisionRequiresReason('REJECT') && decisionRequiresReason('REQUEST_INFO'));
  assert.ok(!decisionRequiresReason('APPROVE'));
});