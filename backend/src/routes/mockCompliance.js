import { Router } from 'express';
import { config } from '../config.js';
import { AppError, badRequest, unauthorized } from '../errors.js';

const REGISTRY_RE = /^RO\d{2,10}$/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function mockComplianceRouter() {
  const r = Router();
  r.post('/verify', async (req, res) => {
    if (req.get('x-api-key') !== config.compliance.apiKey) throw unauthorized('Invalid API key');
    const { registryCode, category } = req.body ?? {};
    if (typeof registryCode !== 'string' || !REGISTRY_RE.test(registryCode) || typeof category !== 'string') {
      throw badRequest({ registryCode: 'must look like RO12345678', category: 'is required' });
    }
    const delay = Number(req.query.delayMs);
    if (Number.isFinite(delay) && delay > 0) await sleep(Math.min(delay, 10_000));
    if (req.query.simulateError === 'true') throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Simulated outage');
    res.json({ registryCode, valid: !registryCode.endsWith('000'), checkedAt: new Date().toISOString() });
  });
  return r;
}