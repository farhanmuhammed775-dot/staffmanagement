import { getDb } from './db.js';
import type { AuthUser } from './auth.js';

export interface AuditInput {
  actor: AuthUser | { id: number | null; full_name: string; role: string };
  action: string;
  entityType: string;
  entityId: string | number;
  summary: string;
  before?: unknown;
  after?: unknown;
}

export function logAudit(input: AuditInput): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs
      (actor_user_id, actor_name, actor_role, action, entity_type, entity_id, summary, before_json, after_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.actor.id ?? null,
    input.actor.full_name,
    input.actor.role,
    input.action,
    input.entityType,
    String(input.entityId),
    input.summary,
    input.before !== undefined ? JSON.stringify(input.before) : null,
    input.after !== undefined ? JSON.stringify(input.after) : null
  );
}
