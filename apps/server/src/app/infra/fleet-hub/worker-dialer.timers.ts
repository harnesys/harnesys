import { type DialerSession, WS_PING_INTERVAL_MS } from './worker-dialer.session.ts';

export function startDialerPing(session: DialerSession): void {
  clearDialerPing(session);
  session.pingTimer = setInterval(() => {
    try {
      session.socket?.send(JSON.stringify({ kind: 'PING' }));
    } catch {
      // ignore
    }
  }, WS_PING_INTERVAL_MS);
}

export function clearDialerPing(session: DialerSession): void {
  if (session.pingTimer) {
    clearInterval(session.pingTimer);
    session.pingTimer = null;
  }
}

export function clearDialerSessionTimers(session: DialerSession): void {
  clearDialerPing(session);
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
}
