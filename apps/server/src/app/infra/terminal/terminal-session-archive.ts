import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobRegistry } from 'harnesys';
import type { TerminalStreamSessions } from './terminal-stream-sessions.ts';

export interface SessionMeta {
  projectId: string;
  orgId: string;
  hostId?: string;
  archivedAt: string | null;
}

export interface TerminalArchiveContext {
  jobs: ProcessJobRegistry;
  streams: TerminalStreamSessions;
  metaBySession: Map<string, SessionMeta>;
  get(sessionId: string): TerminalSessionRecord | null;
  emitChanged(sessionId: string): void;
}

export function archiveTerminalSession(
  context: TerminalArchiveContext,
  sessionId: string,
): TerminalSessionRecord | null {
  if (context.streams.has(sessionId)) {
    return context.streams.archive(sessionId) === true ? context.get(sessionId) : null;
  }
  const job = context.jobs.get(sessionId);
  const meta = context.metaBySession.get(sessionId);
  if (!job || meta === undefined) {
    return null;
  }
  if (job.status === 'running') {
    context.jobs.kill(sessionId);
  }
  if (meta.archivedAt === null) {
    context.metaBySession.set(sessionId, { ...meta, archivedAt: new Date().toISOString() });
  }
  context.emitChanged(sessionId);
  return context.get(sessionId);
}

export function unarchiveTerminalSession(
  context: TerminalArchiveContext,
  sessionId: string,
): TerminalSessionRecord | null {
  if (context.streams.has(sessionId)) {
    return context.streams.unarchive(sessionId) === true ? context.get(sessionId) : null;
  }
  const job = context.jobs.get(sessionId);
  const meta = context.metaBySession.get(sessionId);
  if (!job || meta === undefined) {
    return null;
  }
  if (meta.archivedAt !== null) {
    context.metaBySession.set(sessionId, { ...meta, archivedAt: null });
  }
  context.emitChanged(sessionId);
  return context.get(sessionId);
}
