import { Op, Transaction } from 'sequelize';
import { sequelize, User, Request, Attachment, ReviewDecision, AuditLog } from '../db.js';
import { badRequest, conflict, forbidden, notFound, unprocessable } from '../errors.js';
import { recordAudit } from './audit.js';
import {DECISION, STATUS, assertEditable, isReviewable, isTerminal, reviewTransition, submitTransition, } from './workflow.js';
import { MAX_ATTACHMENTS_PER_REQUEST, parseAuditQuery, parseId, parseRequestListQuery, validateAssign, validateAttachment, validateDecision, validateRequestInput, } from '../validators.js';

const inTx = (fn) => sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, fn);

const truncate = (v, n = 200) => (typeof v === 'string' && v.length > n ? `${v.slice(0, n)}…` : v);

export function visibilityWhere(actor) {
  switch (actor.role) {
    case 'ADMIN':
      return {};
    case 'APPLICANT':
      return { applicantId: actor.id };
    case 'REVIEWER': {
      const clauses = [
        { assignedReviewerId: actor.id },
        { id: { [Op.in]: sequelize.literal(`(SELECT requestId FROM ReviewDecisions WHERE reviewerId = ${Number(actor.id)})`) } },
      ];
      if (actor.reviewerStage) {
        clauses.push({
          assignedReviewerId: null,
          status: { [Op.in]: [STATUS.SUBMITTED, STATUS.IN_REVIEW] },
          currentStage: actor.reviewerStage,
        });
      }
      return { [Op.or]: clauses };
    }
    default:
      return { id: -1 };
  }
}

const listInclude = [
  { model: User, as: 'applicant', attributes: ['id', 'fullName', 'email'] },
  { model: User, as: 'assignedReviewer', attributes: ['id', 'fullName'] },
];
const detailInclude = [
  ...listInclude,
  { model: Attachment, as: 'attachments' },
  { model: ReviewDecision, as: 'decisions', include: [{ model: User, as: 'reviewer', attributes: ['id', 'fullName'] }] },
];

export function createRequestService({ complianceClient }) {
  async function findVisible(actor, id) {
    const request = await Request.findOne({ where: { [Op.and]: [{ id }, visibilityWhere(actor)] } });
    if (!request) throw notFound('Request not found');
    return request;
  }

  async function get(actor, rawId) {
    const id = parseId(rawId);
    const request = await Request.findOne({
      where: { [Op.and]: [{ id }, visibilityWhere(actor)] },
      include: detailInclude,
      order: [[{ model: ReviewDecision, as: 'decisions' }, 'id', 'ASC']],
    });
    if (!request) throw notFound('Request not found');
    return request.toJSON();
  }

  async function list(actor, query) {
    const q = parseRequestListQuery(query);
    const filters = [visibilityWhere(actor)];
    if (q.status) filters.push({ status: q.status });
    if (q.category) filters.push({ category: q.category });
    if (q.search) filters.push({ title: { [Op.like]: `%${q.search}%` } });
    if (q.unassigned !== undefined) filters.push({ assignedReviewerId: q.unassigned ? null : { [Op.ne]: null } });
    if (actor.role === 'ADMIN') {
      if (q.assignedReviewerId) filters.push({ assignedReviewerId: q.assignedReviewerId });
      if (q.applicantId) filters.push({ applicantId: q.applicantId });
    }
    const { rows, count } = await Request.findAndCountAll({
      where: { [Op.and]: filters },
      include: listInclude,
      order: [[q.sortBy, q.order.toUpperCase()], ['id', 'ASC']],
      limit: q.pageSize,
      offset: (q.page - 1) * q.pageSize,
    });
    return {
      data: rows.map((r) => r.toJSON()),
      page: q.page,
      pageSize: q.pageSize,
      total: count,
      totalPages: Math.ceil(count / q.pageSize),
    };
  }

  async function create(actor, input) {
    const data = validateRequestInput(input);
    return inTx(async (t) => {
      const request = await Request.create(
        { ...data, applicantId: actor.id, status: STATUS.DRAFT, currentStage: 1 },
        { transaction: t },
      );
      await recordAudit(t, {
        requestId: request.id,
        actor,
        action: 'REQUEST_CREATED',
        previousState: null,
        newState: STATUS.DRAFT,
        metadata: { category: data.category },
      });
      return request.toJSON();
    });
  }

  async function update(actor, rawId, input) {
    const id = parseId(rawId);
    const patch = validateRequestInput(input, { partial: true });
    const request = await findVisible(actor, id);
    assertEditable(request.status);

    const changes = {};
    for (const [field, value] of Object.entries(patch)) {
      if (request[field] !== value) changes[field] = { from: truncate(request[field]), to: truncate(value) };
    }
    if (Object.keys(changes).length === 0) return request.toJSON();

    return inTx(async (t) => {
      const [affected] = await Request.update(patch, { where: { id, status: request.status }, transaction: t });
      if (affected !== 1) throw conflict();
      await recordAudit(t, {
        requestId: id,
        actor,
        action: 'REQUEST_EDITED',
        previousState: request.status,
        newState: request.status,
        metadata: { changes },
      });
      return (await Request.findByPk(id, { transaction: t })).toJSON();
    });
  }

  async function addAttachment(actor, rawId, input) {
    const id = parseId(rawId);
    const data = validateAttachment(input);
    const request = await findVisible(actor, id);
    assertEditable(request.status);

    return inTx(async (t) => {
      const count = await Attachment.count({ where: { requestId: id }, transaction: t });
      if (count >= MAX_ATTACHMENTS_PER_REQUEST) {
        throw unprocessable('ATTACHMENT_LIMIT', `A request can have at most ${MAX_ATTACHMENTS_PER_REQUEST} attachments`);
      }
      if ((await Request.count({ where: { id, status: request.status }, transaction: t })) !== 1) throw conflict();
      const attachment = await Attachment.create({ ...data, requestId: id }, { transaction: t });
      await recordAudit(t, {
        requestId: id,
        actor,
        action: 'ATTACHMENT_ADDED',
        previousState: request.status,
        newState: request.status,
        metadata: { attachmentId: attachment.id, fileName: data.fileName, mimeType: data.mimeType, sizeBytes: data.sizeBytes },
      });
      return attachment.toJSON();
    });
  }

  async function submit(actor, rawId) {
    const id = parseId(rawId);
    const request = await findVisible(actor, id);
    const transition = submitTransition(request.status);

    return inTx(async (t) => {
      const [affected] = await Request.update(
        { status: transition.toStatus },
        { where: { id, status: request.status }, transaction: t },
      );
      if (affected !== 1) throw conflict(); // e.g. a double-click: the second call loses the race
      await recordAudit(t, {
        requestId: id,
        actor,
        action: transition.action,
        previousState: request.status,
        newState: transition.toStatus,
        metadata: { stage: request.currentStage },
      });
      return (await Request.findByPk(id, { transaction: t })).toJSON();
    });
  }

  async function assignReviewer(actor, rawId, input) {
    const id = parseId(rawId);
    const { reviewerId } = validateAssign(input);
    const request = await Request.findByPk(id);
    if (!request) throw notFound('Request not found');
    if (isTerminal(request.status)) {
      throw unprocessable('REQUEST_FINALIZED', 'The request is in a terminal state and can no longer change');
    }
    if (!isReviewable(request.status)) {
      throw unprocessable('INVALID_STATE', `Reviewers can only be assigned to submitted requests (status is ${request.status})`);
    }
    const reviewer = await User.findByPk(reviewerId);
    if (!reviewer || reviewer.role !== 'REVIEWER') {
      throw badRequest({ reviewerId: 'must reference an existing reviewer' });
    }
    if (reviewer.reviewerStage !== request.currentStage) {
      throw unprocessable('STAGE_MISMATCH', `Reviewer is not responsible for stage ${request.currentStage}`);
    }
    if (request.assignedReviewerId === reviewerId) return request.toJSON(); // idempotent

    return inTx(async (t) => {
      const [affected] = await Request.update(
        { assignedReviewerId: reviewerId },
        {
          where: { id, status: request.status, currentStage: request.currentStage, assignedReviewerId: request.assignedReviewerId },
          transaction: t,
        },
      );
      if (affected !== 1) throw conflict();
      await recordAudit(t, {
        requestId: id,
        actor,
        action: request.assignedReviewerId ? 'REVIEWER_REASSIGNED' : 'REVIEWER_ASSIGNED',
        previousState: request.status,
        newState: request.status,
        metadata: { stage: request.currentStage, previousReviewerId: request.assignedReviewerId, newReviewerId: reviewerId },
      });
      return (await Request.findByPk(id, { transaction: t })).toJSON();
    });
  }

  const auditFailure = (actor, request, action, metadata) =>
    inTx((t) =>
      recordAudit(t, {
        requestId: request.id,
        actor,
        action,
        outcome: 'FAILURE',
        previousState: request.status,
        newState: request.status,
        metadata,
      }),
    );

  async function decide(actor, rawId, input) {
    const id = parseId(rawId);
    const data = validateDecision(input);
    const request = await findVisible(actor, id);

    if (request.applicantId === actor.id) throw forbidden('SELF_REVIEW', 'You cannot review your own request');
    if (request.assignedReviewerId !== actor.id) {
      throw forbidden('NOT_ASSIGNED', 'This request is not assigned to you');
    }
    if (actor.reviewerStage !== request.currentStage) {
      throw forbidden('STAGE_MISMATCH', `You are not responsible for stage ${request.currentStage}`);
    }

    const transition = reviewTransition({
      status: request.status,
      currentStage: request.currentStage,
      decision: data.decision,
    });

    if (transition.isFinal && data.decision === DECISION.APPROVE) {
      let check;
      try {
        check = await complianceClient.verify({ registryCode: request.registryCode, category: request.category });
      } catch (err) {
        await auditFailure(actor, request, 'COMPLIANCE_CHECK_FAILED', { reason: 'SERVICE_UNAVAILABLE' });
        throw err;
      }
      if (!check.valid) {
        await auditFailure(actor, request, 'COMPLIANCE_CHECK_FAILED', { reason: 'COMPLIANCE_HOLD', checkedAt: check.checkedAt });
        throw unprocessable('COMPLIANCE_HOLD', 'The registry reports a compliance hold; the request cannot be approved');
      }
    }

    return inTx(async (t) => {
      const [affected] = await Request.update(
        {
          status: transition.toStatus,
          currentStage: transition.toStage,
          assignedReviewerId: transition.advancesStage ? null : request.assignedReviewerId,
        },
        {
          where: { id, status: request.status, currentStage: request.currentStage, assignedReviewerId: actor.id },
          transaction: t,
        },
      );
      if (affected !== 1) throw conflict();

      const decision = await ReviewDecision.create(
        {
          requestId: id,
          reviewerId: actor.id,
          stage: request.currentStage,
          decision: data.decision,
          reason: data.reason ?? null,
          previousStatus: request.status,
          resultingStatus: transition.toStatus,
        },
        { transaction: t },
      );
      await recordAudit(t, {
        requestId: id,
        actor,
        action: transition.action,
        previousState: request.status,
        newState: transition.toStatus,
        metadata: { stage: request.currentStage, toStage: transition.toStage, decisionId: decision.id, hasReason: Boolean(data.reason) },
      });
      return {
        decision: decision.toJSON(),
        request: { id, status: transition.toStatus, currentStage: transition.toStage },
      };
    });
  }

  async function listAudit(query) {
    const q = parseAuditQuery(query);
    const where = {};
    if (q.requestId) where.requestId = q.requestId;
    if (q.actorId) where.actorId = q.actorId;
    if (q.action) where.action = q.action;
    if (q.outcome) where.outcome = q.outcome;
    if (q.from || q.to) {
      where.createdAt = {};
      if (q.from) where.createdAt[Op.gte] = q.from;
      if (q.to) where.createdAt[Op.lte] = q.to;
    }
    const { rows, count } = await AuditLog.findAndCountAll({
      where,
      include: [{ model: User, as: 'actor', attributes: ['id', 'fullName'] }],
      order: [['id', q.order.toUpperCase()]],
      limit: q.pageSize,
      offset: (q.page - 1) * q.pageSize,
    });
    return {
      data: rows.map((r) => r.toJSON()),
      page: q.page,
      pageSize: q.pageSize,
      total: count,
      totalPages: Math.ceil(count / q.pageSize),
    };
  }

  async function summaryReport() {
    const group = async (field, where) =>
      Object.fromEntries(
        (
          await Request.findAll({
            attributes: [field, [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
            where,
            group: [field],
            raw: true,
          })
        ).map((r) => [r[field], Number(r.n)]),
      );
    const [byStatus, byCategory, inFlightByStage, unassignedSubmitted, decisions] = await Promise.all([
      group('status'),
      group('category'),
      group('currentStage', { status: { [Op.in]: [STATUS.SUBMITTED, STATUS.IN_REVIEW] } }),
      Request.count({ where: { status: { [Op.in]: [STATUS.SUBMITTED, STATUS.IN_REVIEW] }, assignedReviewerId: null } }),
      ReviewDecision.count(),
    ]);
    return {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      byCategory,
      inFlightByStage,
      unassignedInReview: unassignedSubmitted,
      totalDecisions: decisions,
    };
  }

  async function listReviewers() {
    const rows = await User.findAll({
      where: { role: 'REVIEWER' },
      attributes: ['id', 'email', 'fullName', 'role', 'reviewerStage'],
      order: [['reviewerStage', 'ASC'], ['id', 'ASC']],
    });
    return rows.map((r) => r.toJSON());
  }

  return { get, list, create, update, addAttachment, submit, assignReviewer, decide, listAudit, summaryReport, listReviewers };
}