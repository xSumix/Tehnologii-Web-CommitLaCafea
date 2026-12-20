import { Sequelize, DataTypes } from 'sequelize';
import { config } from './config.js';
import { STATUSES } from './services/workflow.js';

export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: config.storage,
  logging: false,
});

sequelize.addHook('afterConnect', async (connection) => {
  connection.configure('busyTimeout', 5000);
  if (config.storage !== ':memory:') {
    await new Promise((resolve, reject) =>
      connection.run('PRAGMA journal_mode = WAL', (err) => (err ? reject(err) : resolve())),
    );
  }
});

export const User = sequelize.define('User', {
  email: { type: DataTypes.STRING, allowNull: false, unique: true },
  passwordHash: { type: DataTypes.STRING, allowNull: false },
  fullName: { type: DataTypes.STRING, allowNull: false },
  role: {
    type: DataTypes.ENUM('APPLICANT', 'REVIEWER', 'ADMIN'),
    allowNull: false,
    defaultValue: 'APPLICANT',
  },
  reviewerStage: { type: DataTypes.INTEGER, allowNull: true, validate: { min: 1 } },
});

export const Request = sequelize.define(
  'Request',
  {
    title: { type: DataTypes.STRING, allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: false },
    category: { type: DataTypes.STRING, allowNull: false },
    registryCode: { type: DataTypes.STRING, allowNull: false },
    status: { type: DataTypes.ENUM(...STATUSES), allowNull: false, defaultValue: 'DRAFT' },
    currentStage: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  },
  {
    indexes: [
      { fields: ['status'] },
      { fields: ['applicantId'] },
      { fields: ['assignedReviewerId'] },
      { fields: ['category'] },
      { fields: ['status', 'currentStage'] },
    ],
  },
);

export const Attachment = sequelize.define(
  'Attachment',
  {
    fileName: { type: DataTypes.STRING, allowNull: false },
    mimeType: { type: DataTypes.STRING, allowNull: false },
    sizeBytes: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  },
  { indexes: [{ fields: ['requestId'] }] },
);

export const ReviewDecision = sequelize.define(
  'ReviewDecision',
  {
    stage: { type: DataTypes.INTEGER, allowNull: false },
    decision: { type: DataTypes.STRING, allowNull: false },
    reason: { type: DataTypes.TEXT, allowNull: true },
    previousStatus: { type: DataTypes.STRING, allowNull: false },
    resultingStatus: { type: DataTypes.STRING, allowNull: false },
  },
  { updatedAt: false, indexes: [{ fields: ['requestId'] }] },
);

export const AuditLog = sequelize.define(
  'AuditLog',
  {
    action: { type: DataTypes.STRING, allowNull: false },
    actorRole: { type: DataTypes.STRING, allowNull: false },
    outcome: { type: DataTypes.STRING, allowNull: false, defaultValue: 'SUCCESS' },
    previousState: { type: DataTypes.STRING, allowNull: true },
    newState: { type: DataTypes.STRING, allowNull: false },
    metadata: { type: DataTypes.JSON, allowNull: true },
  },
  { updatedAt: false, indexes: [{ fields: ['requestId'] }, { fields: ['actorId'] }, { fields: ['action'] }] },
);

User.hasMany(Request, { foreignKey: 'applicantId' });
Request.belongsTo(User, {
  as: 'applicant',
  foreignKey: { name: 'applicantId', allowNull: false },
  onDelete: 'RESTRICT',
});
Request.belongsTo(User, { as: 'assignedReviewer', foreignKey: 'assignedReviewerId', onDelete: 'RESTRICT' });

Request.hasMany(Attachment, { as: 'attachments', foreignKey: { name: 'requestId', allowNull: false } });
Attachment.belongsTo(Request, { foreignKey: 'requestId' });

Request.hasMany(ReviewDecision, { as: 'decisions', foreignKey: { name: 'requestId', allowNull: false } });
ReviewDecision.belongsTo(Request, { foreignKey: 'requestId', onDelete: 'RESTRICT' });
ReviewDecision.belongsTo(User, { as: 'reviewer', foreignKey: { name: 'reviewerId', allowNull: false }, onDelete: 'RESTRICT' });

Request.hasMany(AuditLog, { as: 'auditLogs', foreignKey: 'requestId' });
AuditLog.belongsTo(Request, { foreignKey: 'requestId', onDelete: 'RESTRICT' });
User.hasMany(AuditLog, { foreignKey: 'actorId' });
AuditLog.belongsTo(User, { as: 'actor', foreignKey: 'actorId', onDelete: 'RESTRICT' });

function appendOnly(model) {
  const block = () => {
    throw new Error(`INTEGRITY: ${model.name} records are append-only`);
  };
  for (const hook of ['beforeUpdate', 'beforeDestroy', 'beforeBulkUpdate', 'beforeBulkDestroy', 'beforeUpsert']) {
    model.addHook(hook, block);
  }
}
appendOnly(AuditLog);
appendOnly(ReviewDecision);

const TRIGGERS = [
  `CREATE TRIGGER IF NOT EXISTS trg_auditlogs_no_update BEFORE UPDATE ON AuditLogs
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: AuditLogs are append-only'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_auditlogs_no_delete BEFORE DELETE ON AuditLogs
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: AuditLogs are append-only'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_decisions_no_update BEFORE UPDATE ON ReviewDecisions
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: ReviewDecisions are append-only'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_decisions_no_delete BEFORE DELETE ON ReviewDecisions
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: ReviewDecisions are append-only'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_decisions_reason_required BEFORE INSERT ON ReviewDecisions
   WHEN NEW.decision IN ('REJECT', 'REQUEST_INFO') AND (NEW.reason IS NULL OR trim(NEW.reason) = '')
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: a reason is required for this decision'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_decisions_no_self_review BEFORE INSERT ON ReviewDecisions
   WHEN NEW.reviewerId = (SELECT applicantId FROM Requests WHERE id = NEW.requestId)
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: self-review is not allowed'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_requests_terminal_lock BEFORE UPDATE ON Requests
   WHEN OLD.status IN ('APPROVED', 'REJECTED')
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: request is in a terminal state'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_requests_no_self_assign BEFORE UPDATE OF assignedReviewerId ON Requests
   WHEN NEW.assignedReviewerId IS NOT NULL AND NEW.assignedReviewerId = NEW.applicantId
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: self-review is not allowed'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_requests_valid_status_insert BEFORE INSERT ON Requests
   WHEN NEW.status NOT IN (${STATUSES.map((s) => `'${s}'`).join(', ')})
   BEGIN SELECT RAISE(ABORT, 'INTEGRITY: invalid status'); END`,
];

export async function initDb({ force = false } = {}) {
  await sequelize.sync({ force });
  for (const sql of TRIGGERS) await sequelize.query(sql);
}