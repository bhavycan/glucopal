import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { HttpError } from '../errors.js';

// Never a fixed default: either JWT_SECRET, a secret file created on first start, or a random per-process key.
let secret = process.env.JWT_SECRET || randomBytes(48).toString('hex');

export function setJwtSecret(value) {
  secret = value;
}

/** Read the secret from `path`, creating a random one there on first use. */
export function loadOrCreateSecret(path) {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, randomBytes(48).toString('hex'), { mode: 0o600 });
  }
  return readFileSync(path, 'utf8').trim();
}

export function signToken(userId) {
  return jwt.sign({ sub: userId }, secret, { expiresIn: '30d' });
}

export function toUser(row) {
  return { id: row.id, email: row.email, name: row.name, diabetesType: row.diabetes_type, timezone: row.timezone };
}

export function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Please log in'));
  try {
    const { sub } = jwt.verify(token, secret);
    const row = req.app.locals.db.prepare('SELECT * FROM users WHERE id = ?').get(sub);
    if (!row) return next(new HttpError(401, 'Please log in'));
    req.user = toUser(row);
    next();
  } catch {
    next(new HttpError(401, 'Please log in'));
  }
}
