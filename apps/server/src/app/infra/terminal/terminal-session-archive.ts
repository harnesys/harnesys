import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobRecord, ProcessJobRegistry } from 'harnesys';
import type {
  CreateTerminalSessionInput,
  TerminalJobSnapshot,
} from '../../domain/terminal/terminal-session.port.ts';
import type { TerminalStreamSessions } from './terminal-stream-sessions.ts';

export interface SessionMeta {
  projectId: string;
  orgId: string;
  hostId?: string;
  archivedAt: string | null;
}

export function requireOrgId(orgId: string | undefined, operation: string): string {
  const normalized = orgId?.trim() ?? '';
  if (normalized === '') {
    throw new Error(`TerminalSessionsAdapter.${operation} requires a non-empty orgId`);
  }
  return normalized;
}

export function matchesOrg(record: TerminalSessionRecord, orgId: string | undefined): boolean {
  if (orgId === undefined) {
    return true;
  }
  return Boolean(record.orgId) && record.orgId === orgId;
}

export function resolveHostId(input: CreateTerminalSessionInput): string | undefined {
  if (input.hostId !== undefined) {
    return input.hostId;
  }
  return input.target?.kind === 'ssh' ? input.target.host : undefined;
}

function targetLabelOf(job: ProcessJobRecord | TerminalJobSnapshot): string {
  const target = job.target as
    | { kind?: string; host?: string; user?: string; port?: number; containerId?: string }
    | undefined;
  if (target === undefined || target.kind === undefined || target.kind === 'host') {
    return 'host';
  }
  if (target.kind === 'container') {
    return `container:${target.containerId ?? ''}`;
  }
  const userPart = target.user === undefined ? '' : `${target.user}@`;
  const portPart = target.port === undefined || target.port === 22 ? '' : `:${String(target.port)}`;
  return `ssh:${userPart}${target.host ?? ''}${portPart}`;
}

export function toSessionRecord(job: ProcessJobRecord, meta: SessionMeta): TerminalSessionRecord {
  return {
    id: job.id,
    projectId: meta.projectId,
    title: job.title,
    cwd: job.cwd,
    createdAt: job.createdAt,
    archivedAt: meta.archivedAt,
    exitCode: job.exitCode,
    exited: job.status !== 'running',
    origin: job.origin ?? 'user',
    ...(meta.orgId === '' ? {} : { orgId: meta.orgId }),
    ...(job.name === undefined ? {} : { name: job.name }),
    ...(meta.hostId === undefined ? {} : { hostId: meta.hostId }),
    target: targetLabelOf(job),
  };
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
