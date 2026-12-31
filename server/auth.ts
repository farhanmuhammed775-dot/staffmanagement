import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { COOKIE_NAME, IS_PROD, JWT_SECRET, TOKEN_TTL_SECONDS } from './config.js';
import { getDb } from './db.js';

export interface AuthUser {
  id: number;
  username: string;
  role: 'admin' | 'staff';
  full_name: string;
  staff_id: number | null;
  staff_code: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      username: user.username,
    },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL_SECONDS }
  );
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD && process.env.ALLOW_INSECURE_COOKIE !== 'true',
    maxAge: TOKEN_TTL_SECONDS * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.[COOKIE_NAME];
  if (cookieToken && typeof cookieToken === 'string') return cookieToken;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (typeof req.query.token === 'string' && req.path === '/events') {
    return req.query.token;
  }
  return null;
}

export function resolveUserFromRequest(req: Request): AuthUser | null {
  const token = extractToken(req);
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET) as unknown as { sub: number; role: string };
    const db = getDb();
    const row = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.full_name, u.is_active,
                sp.id AS staff_id, sp.staff_code, sp.employment_status
         FROM users u
         LEFT JOIN staff_profiles sp ON sp.user_id = u.id
         WHERE u.id = ?`
      )
      .get(payload.sub) as
      | {
          id: number;
          username: string;
          role: 'admin' | 'staff';
          full_name: string;
          is_active: number;
          staff_id: number | null;
          staff_code: string | null;
          employment_status: string | null;
        }
      | undefined;
    if (!row || !row.is_active) return null;
    if (row.role === 'staff' && row.employment_status === 'inactive') return null;
    return {
      id: row.id,
      username: row.username,
      role: row.role,
      full_name: row.full_name,
      staff_id: row.staff_id ?? null,
      staff_code: row.staff_code ?? null,
    };
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  req.user = user;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  req.user = user;
  next();
}

export function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  if (user.role !== 'staff' || !user.staff_id) {
    res.status(403).json({ error: 'Staff portal access required.' });
    return;
  }
  req.user = user;
  next();
}
