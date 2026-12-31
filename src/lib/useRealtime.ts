import { useEffect, useRef, useState } from 'react';

export interface RealtimeEvent {
  type: string;
  entityId?: number | string;
  staffId?: number | null;
  message?: string;
  timestamp?: string;
}

export function useRealtime(
  enabled: boolean,
  onEvent: (event: RealtimeEvent) => void
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;

    let closed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      source = new EventSource('/api/events', { withCredentials: true });

      source.addEventListener('connected', () => {
        if (!closed) setConnected(true);
      });

      source.addEventListener('update', (ev) => {
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as RealtimeEvent;
          callbackRef.current(parsed);
        } catch {
          // ignore malformed payload
        }
      });

      source.onerror = () => {
        if (!closed) setConnected(false);
        source?.close();
        if (!closed) {
          retryTimer = setTimeout(connect, 4000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      setConnected(false);
      if (retryTimer) clearTimeout(retryTimer);
      source?.close();
    };
  }, [enabled]);

  return { connected };
}
