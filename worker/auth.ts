import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv, AuthUser } from './env';
import { COOKIE_NAME, verifyJwt } from './crypto';
import { getJwtSecret, getSupabase } from './db';

function extractToken(c: Context<AppEnv>): string | null {
  const cookieToken = getCookie(c, COOKIE_NAME);
  if (cookieToken) return cookieToken;
  const auth = c.req.header('authorization');
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}

export async function resolveUser(c: Context<AppEnv>): Promise<AuthUser | null> {
  const token = extractToken(c);
  if (!token) return null;
  let secret: string;
  try {
    secret = getJwtSecret(c.env);
  } catch {
    return null;
  }
  const payload = await verifyJwt(token, secret);
  if (!payload?.sub) return null;

  const sb = getSupabase(c.env);
  const { data: userRow } = await sb
    .from('users')
    .select('id, username, role, full_name, is_active')
    .eq('id', payload.sub)
    .maybeSingle();

  if (!userRow || !userRow.is_active) return null;

  let staffId: number | null = null;
  let staffCode: string | null = null;
  if (userRow.role === 'staff') {
    const { data: sp } = await sb
      .from('staff_profiles')
      .select('id, staff_code, employment_status')
      .eq('user_id', userRow.id)
      .maybeSingle();
    if (!sp || sp.employment_status === 'inactive') return null;
    staffId = Number(sp.id);
    staffCode = sp.staff_code;
  }

  return {
    id: Number(userRow.id),
    username: userRow.username,
    role: userRow.role as 'admin' | 'staff',
    full_name: userRow.full_name,
    staff_id: staffId,
    staff_code: staffCode,
  };
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await resolveUser(c);
  if (!user) return c.json({ error: 'Authentication required. Please log in.' }, 401);
  c.set('user', user);
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await resolveUser(c);
  if (!user) return c.json({ error: 'Authentication required. Please log in.' }, 401);
  if (user.role !== 'admin') return c.json({ error: 'Admin access required.' }, 403);
  c.set('user', user);
  await next();
};

export const requireStaff: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await resolveUser(c);
  if (!user) return c.json({ error: 'Authentication required. Please log in.' }, 401);
  if (user.role !== 'staff' || !user.staff_id) {
    return c.json({ error: 'Staff portal access required.' }, 403);
  }
  c.set('user', user);
  await next();
};
