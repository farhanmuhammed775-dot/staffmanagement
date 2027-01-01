import { useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';

export interface RealtimeEvent {
  type: string;
  entityId?: number | string;
  staffId?: number | null;
  message?: string;
  timestamp?: string;
}

/**
 * Universal real-time sync hook:
 * - On Cloudflare Workers + Supabase: lightweight polling against /api/sync/version (every 6s when tab visible)
 *   so changes across Staff & Admin portals reflect automatically without keeping long-lived sockets open.
 * - Falls back silently if unauthenticated or tab is hidden.
 */
export function useRealtime(
  enabled: boolean,
  onEvent: (event: RealtimeEvent) => void
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const callbackRef = useRef(onEvent);
  const lastVersionRef = useRef<number | null>(null);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let source: EventSource | null = null;

    const startVersionPolling = () => {
      if (cancelled || pollTimer) return;
      const tick = async () => {
        if (cancelled || document.visibilityState === 'hidden') return;
        try {
          const res = await apiFetch<{
            version: number;
            latest: { action: string; summary: string; created_at: string } | null;
          }>('/api/sync/version');
          if (cancelled) return;
          setConnected(true);
          if (lastVersionRef.current !== null && res.version > lastVersionRef.current) {
            callbackRef.current({
              type: res.latest?.action || 'sync.update',
              message: res.latest?.summary,
              timestamp: res.latest?.created_at,
            });
          }
          lastVersionRef.current = res.version;
        } catch {
          if (!cancelled) setConnected(false);
        }
      };

      tick();
      pollTimer = setInterval(tick, 6000);
    };

    // Try SSE first for instant localhost push; automatically switch to version polling on Cloudflare Workers
    if (typeof EventSource !== 'undefined' && window.location.hostname === 'localhost') {
      try {
        source = new EventSource('/api/events', { withCredentials: true });
        source.addEventListener('connected', () => {
          if (!cancelled) setConnected(true);
        });
        source.addEventListener('update', (ev) => {
          try {
            const parsed = JSON.parse((ev as MessageEvent).data) as RealtimeEvent;
            callbackRef.current(parsed);
          } catch {
            // ignore
          }
        });
        source.onerror = () => {
          source?.close();
          source = null;
          startVersionPolling();
        };
      } catch {
        startVersionPolling();
      }
    } else {
      startVersionPolling();
    }

    return () => {
      cancelled = true;
      setConnected(false);
      source?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [enabled]);

  return { connected };
}
