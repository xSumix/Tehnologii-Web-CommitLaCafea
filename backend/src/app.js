import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { mockComplianceRouter } from './routes/mockCompliance.js';
import { requestsRouter } from './routes/requests.js';
import { createComplianceClient } from './services/complianceClient.js';
import { createRequestService } from './services/requestService.js';

export function createApp({
  complianceClient = createComplianceClient(config.compliance),
  loginRateLimit = config.loginRateLimit,
  enableMockCompliance = config.enableMockCompliance,
} = {}) {
  const app = express();
  const service = createRequestService({ complianceClient });

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin, methods: ['GET', 'POST', 'PATCH', 'OPTIONS'] }));
  app.use(express.json({ limit: '100kb' }));

  const limiter = rateLimit({
    windowMs: loginRateLimit.windowMs,
    limit: loginRateLimit.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts, please retry later' } }),
  });

  app.get('/api/health', (req, res) =>
    res.json({
      status: 'ok',
      service: 'Aprobari Administrative si Conformitate API',
      packages: ['AUD', 'SEC'],
      timestamp: new Date().toISOString(),
    }),
  );

  app.use('/api/auth', authRouter({ limiter }));
  app.use('/api/requests', requestsRouter({ service }));
  app.use('/api', adminRouter({ service }));
  if (enableMockCompliance) app.use('/api/mock-compliance', mockComplianceRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}