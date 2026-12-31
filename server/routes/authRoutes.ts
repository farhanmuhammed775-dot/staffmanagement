import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import {
  clearSessionCookie,
  hashPassword,
  requireAuth,
  resolveUserFromRequest,
  setSessionCookie,
  signToken,
  verifyPassword,
} from '../auth.js';
import { logAudit } from '../audit.js';

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username or Staff ID is required'),
  password: z.string().min(1, 'Password is required'),
});

function handlePortalLogin(expectedRole: 'admin' | 'staff') {
  return (req: any, res: any) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials' });
      return;
    }

    const { username, password } = parsed.data;
    const db = getDb();

    let row: any;
    if (expectedRole === 'staff') {
      // Allow login by username OR staff_code (e.g. STF-0001)
      row = db
        .prepare(
          `SELECT u.id, u.username, u.password_hash, u.role, u.full_name, u.is_active,
                  sp.id AS staff_id, sp.staff_code, sp.employment_status
           FROM users u
           LEFT JOIN staff_profiles sp ON sp.user_id = u.id
           WHERE (lower(u.username) = lower(?) OR lower(sp.staff_code) = lower(?))
             AND u.role = 'staff'
           LIMIT 1`
        )
        .get(username, username);
    } else {
      row = db
        .prepare(
          `SELECT u.id, u.username, u.password_hash, u.role, u.full_name, u.is_active,
                  NULL AS staff_id, NULL AS staff_code, NULL AS employment_status
           FROM users u
           WHERE lower(u.username) = lower(?) AND u.role = 'admin'
           LIMIT 1`
        )
        .get(username);
    }

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    if (!row.is_active || (expectedRole === 'staff' && row.employment_status === 'inactive')) {
      res.status(403).json({ error: 'This account has been deactivated. Contact the Administrator.' });
      return;
    }

    db.prepare(`UPDATE users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(
      row.id
    );

    const authUser = {
      id: row.id,
      username: row.username,
      role: row.role as 'admin' | 'staff',
      full_name: row.full_name,
      staff_id: row.staff_id ?? null,
      staff_code: row.staff_code ?? null,
    };

    const token = signToken(authUser);
    setSessionCookie(res, token);

    logAudit({
      actor: authUser,
      action: `${expectedRole}.login`,
      entityType: 'user',
      entityId: authUser.id,
      summary: `${authUser.full_name} logged into the ${expectedRole} portal`,
    });

    res.json({ user: authUser, token });
  };
}

router.post('/staff/login', handlePortalLogin('staff'));
router.post('/admin/login', handlePortalLogin('admin'));

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.json({ user: null });
    return;
  }
  res.json({ user });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
});

router.post('/change-password', requireAuth, (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password data' });
    return;
  }
  const db = getDb();
  const row = db
    .prepare(`SELECT password_hash FROM users WHERE id = ?`)
    .get(req.user!.id) as { password_hash: string } | undefined;
  if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(parsed.data.newPassword),
    req.user!.id
  );
  logAudit({
    actor: req.user!,
    action: 'password.changed',
    entityType: 'user',
    entityId: req.user!.id,
    summary: `${req.user!.full_name} updated their password`,
  });
  res.json({ ok: true, message: 'Password updated successfully.' });
});

export default router;
