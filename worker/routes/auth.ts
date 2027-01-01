import { Hono } from 'hono';
import { setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv, AuthUser } from '../env';
import { COOKIE_NAME, TOKEN_TTL_SECONDS, hashPassword, signJwt, verifyPassword } from '../crypto';
import { getJwtSecret, getSupabase, logAudit } from '../db';
import { requireAuth, resolveUser } from '../auth';

const auth = new Hono<AppEnv>();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username or Staff ID is required'),
  password: z.string().min(1, 'Password is required'),
});

function handlePortalLogin(expectedRole: 'admin' | 'staff') {
  return async (c: any) => {
    let body: any;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body.' }, 400);
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message || 'Invalid credentials' }, 400);
    }

    const { username, password } = parsed.data;
    const sb = getSupabase(c.env);

    let userRow: any = null;
    let staffRow: any = null;

    if (expectedRole === 'staff') {
      // Allow login by username OR staff_code (e.g. STF-0001)
      const { data: u, error: uErr } = await sb
        .from('users')
        .select('*')
        .ilike('username', username)
        .eq('role', 'staff')
        .maybeSingle();

      if (uErr) {
        return c.json({ error: `Database error: ${uErr.message}` }, 500);
      }

      if (u) {
        userRow = u;
        const { data: sp, error: spErr } = await sb
          .from('staff_profiles')
          .select('id, staff_code, employment_status')
          .eq('user_id', u.id)
          .maybeSingle();
        if (spErr) {
          return c.json({ error: `Database error: ${spErr.message}` }, 500);
        }
        staffRow = sp;
      } else {
        const { data: sp, error: spErr } = await sb
          .from('staff_profiles')
          .select('id, user_id, staff_code, employment_status')
          .ilike('staff_code', username)
          .maybeSingle();
        if (spErr) {
          return c.json({ error: `Database error: ${spErr.message}` }, 500);
        }
        if (sp) {
          staffRow = sp;
          const { data: u2, error: u2Err } = await sb
            .from('users')
            .select('*')
            .eq('id', sp.user_id)
            .eq('role', 'staff')
            .maybeSingle();
          if (u2Err) {
            return c.json({ error: `Database error: ${u2Err.message}` }, 500);
          }
          userRow = u2;
        }
      }
    } else {
      const { data: u, error: uErr } = await sb
        .from('users')
        .select('*')
        .ilike('username', username)
        .eq('role', 'admin')
        .maybeSingle();
      if (uErr) {
        return c.json({ error: `Database error: ${uErr.message}` }, 500);
      }
      userRow = u;
    }

    if (!userRow) {
      return c.json({ error: 'Invalid username or password.' }, 401);
    }

    const ok = await verifyPassword(password, userRow.password_hash);
    if (!ok) {
      return c.json({ error: 'Invalid username or password.' }, 401);
    }

    if (!userRow.is_active || (expectedRole === 'staff' && (!staffRow || staffRow.employment_status === 'inactive'))) {
      return c.json({ error: 'This account has been deactivated. Contact the Administrator.' }, 403);
    }

    await sb
      .from('users')
      .update({ last_login_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', userRow.id);

    const authUser: AuthUser = {
      id: Number(userRow.id),
      username: userRow.username,
      role: userRow.role as 'admin' | 'staff',
      full_name: userRow.full_name,
      staff_id: staffRow ? Number(staffRow.id) : null,
      staff_code: staffRow?.staff_code ?? null,
    };

    const token = await signJwt(
      { sub: authUser.id, role: authUser.role, username: authUser.username },
      getJwtSecret(c.env),
      TOKEN_TTL_SECONDS
    );

    const url = new URL(c.req.url);
    setCookie(c, COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: url.protocol === 'https:',
      maxAge: TOKEN_TTL_SECONDS,
      path: '/',
    });

    await logAudit(sb, {
      actor: authUser,
      action: `${expectedRole}.login`,
      entityType: 'user',
      entityId: authUser.id,
      summary: `${authUser.full_name} logged into the ${expectedRole} portal`,
    });

    return c.json({ user: authUser, token });
  };
}

auth.post('/staff/login', handlePortalLogin('staff'));
auth.post('/admin/login', handlePortalLogin('admin'));

auth.post('/logout', (c) => {
  deleteCookie(c, COOKIE_NAME, { path: '/' });
  return c.json({ ok: true });
});

auth.get('/me', async (c) => {
  const user = await resolveUser(c);
  return c.json({ user });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
});

auth.post('/change-password', requireAuth, async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid password data' }, 400);
  }

  const sb = getSupabase(c.env);
  const { data: row } = await sb
    .from('users')
    .select('password_hash')
    .eq('id', user.id)
    .maybeSingle();

  if (!row || !(await verifyPassword(parsed.data.currentPassword, row.password_hash))) {
    return c.json({ error: 'Current password is incorrect.' }, 400);
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  await sb
    .from('users')
    .update({ password_hash: newHash, updated_at: new Date().toISOString() })
    .eq('id', user.id);

  await logAudit(sb, {
    actor: user,
    action: 'password.changed',
    entityType: 'user',
    entityId: user.id,
    summary: `${user.full_name} updated their password`,
  });

  return c.json({ ok: true, message: 'Password updated successfully.' });
});

export default auth;
