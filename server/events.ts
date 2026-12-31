import type { Response } from 'express';

interface SseClient {
  id: number;
  role: 'admin' | 'staff';
  staffId: number | null;
  res: Response;
}

let nextClientId = 1;
const clients = new Map<number, SseClient>();

export function registerSseClient(role: 'admin' | 'staff', staffId: number | null, res: Response): number {
  const id = nextClientId++;
  clients.set(id, { id, role, staffId, res });
  return id;
}

export function removeSseClient(id: number): void {
  clients.delete(id);
}

export interface RealtimePayload {
  type:
    | 'order.created'
    | 'order.updated'
    | 'order.deleted'
    | 'payment.created'
    | 'attendance.updated'
    | 'leave.created'
    | 'leave.updated'
    | 'staff.updated'
    | 'salary.updated'
    | 'commission.updated'
    | 'expense.updated'
    | 'catalog.updated'
    | 'settings.updated';
  entityId?: number | string;
  staffId?: number | null;
  message?: string;
  timestamp?: string;
}

export function emitRealtimeEvent(payload: RealtimePayload): void {
  const eventData = JSON.stringify({
    ...payload,
    timestamp: payload.timestamp || new Date().toISOString(),
  });
  const chunk = `event: update\ndata: ${eventData}\n\n`;

  for (const client of clients.values()) {
    // Admin sees everything; staff sees only events targeting them or global catalog/settings
    const isGlobal = payload.type === 'catalog.updated' || payload.type === 'settings.updated';
    const isForStaff = payload.staffId != null && client.staffId === payload.staffId;
    if (client.role === 'admin' || isGlobal || isForStaff) {
      try {
        client.res.write(chunk);
      } catch {
        clients.delete(client.id);
      }
    }
  }
}

export function getConnectedClientCount(): number {
  return clients.size;
}
