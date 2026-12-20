import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '../..');

dotenv.config({ path: path.join(REPO_ROOT, '.env'), quiet: true });

const PLACEHOLDER_SECRET = 'change_this_to_a_long_random_secret_in_local_env';

function resolveStorage(value) {
  const storage = value || './backend/database.sqlite';
  if (storage === ':memory:' || path.isAbsolute(storage)) return storage;
  return path.resolve(REPO_ROOT, storage); 
}

const env = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || PLACEHOLDER_SECRET;

if (env === 'production' && (jwtSecret === PLACEHOLDER_SECRET || jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET must be set to a random string of at least 32 characters in production');
}

export const config = {
  env,
  port: Number(process.env.PORT || 3000),
  storage: resolveStorage(process.env.DB_STORAGE),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 10),
  loginRateLimit: {
    windowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
    max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 20),
  },
  enableMockCompliance: process.env.ENABLE_MOCK_COMPLIANCE
    ? process.env.ENABLE_MOCK_COMPLIANCE === 'true'
    : env !== 'production',
  compliance: {
    url: process.env.COMPLIANCE_API_URL || 'http://localhost:3000/api/mock-compliance',
    apiKey: process.env.COMPLIANCE_API_KEY || 'dummy_local_key',
    timeoutMs: Number(process.env.COMPLIANCE_TIMEOUT_MS || 2000),
  },
};