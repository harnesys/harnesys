import type { DialerSession } from './worker-dialer.session.ts';

export function sendFrame(session: DialerSession, payload: Record<string, unknown>): void {
  try {
    session.socket?.send(JSON.stringify(payload));
  } catch {
    // ignore
  }
}

export function emitWorktreeResult(
  session: DialerSession,
  payload: {
    worktreeId: string;
    operationId: string;
    sourceId: string;
    hostId: string;
    result: 'ready' | 'removed' | 'failed';
    worktreePath?: string;
    isPrimary?: boolean;
    layoutVersion?: number;
    branch?: string;
    baseCommit?: string;
    errorCode?: string;
    message?: string;
  },
): void {
  sendFrame(session, { kind: 'SOURCE_WORKTREE', ...payload });
}

export function emitSwitchResult(
  session: DialerSession,
  hostId: string,
  payload: {
    operationId: string;
    worktreePath: string;
    branch?: string;
    head?: string;
    errorCode?: string;
    message?: string;
  },
): void {
  sendFrame(session, {
    kind: 'SOURCE_SWITCH_BRANCH',
    hostId,
    ...payload,
  });
}
