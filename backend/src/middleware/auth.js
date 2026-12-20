import { User } from '../db.js';
import { forbidden, unauthorized } from '../errors.js';
import { verifyToken } from '../services/tokens.js';

export async function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) throw unauthorized();
  let payload;
  try {
    payload = verifyToken(header.slice(7));
  } catch {
    throw unauthorized('Invalid or expired token');
  }
  const user = await User.findByPk(Number(payload.sub));
  if (!user) throw unauthorized('Invalid or expired token');
  req.user = user;
  next();
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) throw forbidden('FORBIDDEN', 'Your role may not perform this action');
  next();
};