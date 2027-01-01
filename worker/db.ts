import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthUser, Env } from './env';

export function getSupabase(env: Env): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable in Cloudflare Worker.'
    );
  }
  // Automatically strip accidental /rest/v1/ suffix or trailing slash
  const cleanUrl = env.SUPABASE_URL.trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  return createClient(cleanUrl, env.SUPABASE_SERVICE_ROLE_KEY.trim(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function n(v: unknown, fallback = 0): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : fallback;
}

export async function generateOrderCode(sb: SupabaseClient): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `ORD-${year}-`;
  const { data } = await sb
    .from('orders')
    .select('order_code')
    .like('order_code', `${prefix}%`)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  let nextNum = 1;
  if (data?.order_code) {
    const parts = String(data.order_code).split('-');
    const parsed = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }
  return `${prefix}${String(nextNum).padStart(4, '0')}`;
}

export async function generateStaffCode(sb: SupabaseClient): Promise<string> {
  const { data } = await sb
    .from('staff_profiles')
    .select('staff_code')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  let nextNum = 1;
  if (data?.staff_code) {
    const parts = String(data.staff_code).split('-');
    const parsed = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }
  return `STF-${String(nextNum).padStart(4, '0')}`;
}

export async function logAudit(
  sb: SupabaseClient,
  input: {
    actor: AuthUser | { id: number | null; full_name: string; role: string };
    action: string;
    entityType: string;
    entityId: string | number;
    summary: string;
    before?: unknown;
    after?: unknown;
  }
): Promise<void> {
  await sb.from('audit_logs').insert({
    actor_user_id: input.actor.id ?? null,
    actor_name: input.actor.full_name,
    actor_role: input.actor.role,
    action: input.action,
    entity_type: input.entityType,
    entity_id: String(input.entityId),
    summary: input.summary,
    before_json: input.before !== undefined ? input.before : null,
    after_json: input.after !== undefined ? input.after : null,
  });
}

export function getJwtSecret(env: Env): string {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 16) {
    throw new Error('Missing JWT_SECRET environment variable (minimum 16 characters) in Cloudflare Worker.');
  }
  return env.JWT_SECRET;
}
