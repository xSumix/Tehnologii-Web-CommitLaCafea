import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { config } from '../config.js';
import { User } from '../db.js';
import { AppError, unauthorized } from '../errors.js';
import { authenticate } from '../middleware/auth.js';
import { signToken } from '../services/tokens.js';
import { validateLogin, validateRegister } from '../validators.js';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', config.bcryptRounds);

export const publicUser = (u) => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role, reviewerStage: u.reviewerStage ?? null });

export function authRouter({ limiter }) {
  const r = Router();

  r.post('/register', limiter, async (req, res) => {
    const data = validateRegister(req.body);
    if (await User.findOne({ where: { email: data.email } })) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this e-mail already exists');
    }
    const passwordHash = await bcrypt.hash(data.password, config.bcryptRounds);
    const user = await User.create({ email: data.email, fullName: data.fullName, passwordHash, role: 'APPLICANT' });
    res.status(201).json({ user: publicUser(user), token: signToken(user) });
  });

  r.post('/login', limiter, async (req, res) => {
    const data = validateLogin(req.body);
    const user = await User.findOne({ where: { email: data.email } });
    const ok = await bcrypt.compare(data.password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) throw unauthorized('Invalid e-mail or password');
    res.json({ user: publicUser(user), token: signToken(user) });
  });

  r.get('/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));
  return r;
}