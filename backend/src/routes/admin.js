import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';

export function adminRouter({ service }) {
  const r = Router();
  const adminOnly = [authenticate, requireRole('ADMIN')];
  r.get('/audit-logs', ...adminOnly, async (req, res) => res.json(await service.listAudit(req.query)));
  r.get('/reports/summary', ...adminOnly, async (req, res) => res.json(await service.summaryReport()));
  r.get('/reviewers', ...adminOnly, async (req, res) => res.json({ data: await service.listReviewers() }));
  return r;
}