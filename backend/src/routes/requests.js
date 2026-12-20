import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';

export function requestsRouter({ service }) {
  const r = Router();
  r.use(authenticate);

  r.get('/', async (req, res) => res.json(await service.list(req.user, req.query)));
  r.post('/', requireRole('APPLICANT'), async (req, res) => res.status(201).json(await service.create(req.user, req.body)));
  r.get('/:id', async (req, res) => res.json(await service.get(req.user, req.params.id)));
  r.patch('/:id', requireRole('APPLICANT'), async (req, res) => res.json(await service.update(req.user, req.params.id, req.body)));
  r.post('/:id/attachments', requireRole('APPLICANT'), async (req, res) =>
    res.status(201).json(await service.addAttachment(req.user, req.params.id, req.body)),
  );
  r.post('/:id/submit', requireRole('APPLICANT'), async (req, res) => res.json(await service.submit(req.user, req.params.id)));
  r.post('/:id/decisions', requireRole('REVIEWER'), async (req, res) =>
    res.status(201).json(await service.decide(req.user, req.params.id, req.body)),
  );
  r.patch('/:id/assign', requireRole('ADMIN'), async (req, res) =>
    res.json(await service.assignReviewer(req.user, req.params.id, req.body)),
  );
  return r;
}