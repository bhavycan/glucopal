import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { IANAZone } from 'luxon';
import { HttpError } from '../errors.js';
import { parse } from '../validate.js';
import { requireAuth, signToken, toUser } from './middleware.js';

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Use at least 8 characters'),
  name: z.string().trim().min(1, 'Enter your name').max(80),
  diabetesType: z.enum(['type1', 'type2'], { message: 'Choose type 1 or type 2' }),
  timezone: z.string().refine((tz) => IANAZone.isValidZone(tz), 'Unknown time zone').default('UTC'),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});

export function createUser(db, { email, password, name, diabetesType, timezone }) {
  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO users (email, password_hash, name, diabetes_type, timezone) VALUES (?, ?, ?, ?, ?)')
    .run(email.toLowerCase(), hash, name, diabetesType, timezone);
  return toUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
}

export function authRoutes() {
  const r = Router();

  r.post('/auth/register', (req, res) => {
    const data = parse(registerSchema, req.body);
    const db = req.app.locals.db;
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(data.email)) {
      throw new HttpError(409, 'An account with this email already exists', { email: 'Already registered' });
    }
    const user = createUser(db, data);
    res.status(201).json({ token: signToken(user.id), user });
  });

  r.post('/auth/login', (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const row = req.app.locals.db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!row || !bcrypt.compareSync(password, row.password_hash)) {
      throw new HttpError(401, 'Email or password is wrong');
    }
    res.json({ token: signToken(row.id), user: toUser(row) });
  });

  r.get('/me', requireAuth, (req, res) => res.json(req.user));
  return r;
}
