import { Injectable } from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobRegistry } from 'harnesys';
import {
  createProcessJobRegistry,
  defaultShell,
  type ProcessJobRecord,
  sweepSshSockets,
} from 'harnesys';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { TerminalNameConflictException } from '../../domain/terminal/terminal.error.ts';
import { TerminalEventsPort } from '../../domain/terminal/terminal-events.port.ts';
import {
  type CreateTerminalSessionInput,
  type OpenTerminalStreamInput,
  type TerminalDataListener,
  type TerminalExitListener,
  type TerminalJobSnapshot,
  type TerminalScrollback,
  type TerminalSessionListOptions,
  TerminalSessionsPort,
  type TerminalStreamHandle,
} from '../../domain/terminal/terminal-session.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import {
  archiveTerminalSession,
  type SessionMeta,
  unarchiveTerminalSession,
} from './terminal-session-archive.ts';
import { TerminalStreamSessions } from './terminal-stream-sessions.ts';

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

function resolveHostId(input: CreateTerminalSessionInput): string | undefined {
  if (input.hostId !== undefined) {
    return input.hostId;
  }
  return input.target?.kind === 'ssh' ? input.target.host : undefined;
}

function toSessionRecord(job: ProcessJobRecord, meta: SessionMeta): TerminalSessionRecord {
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

const SWEEP_SSH_SOCKET_MAX_AGE_MS = 11 * 60 * 1000;

@Injectable()
export class TerminalSessionsAdapter extends TerminalSessionsPort {
  private readonly jobs: ProcessJobRegistry;
  private readonly streams: TerminalStreamSessions;
  private readonly metaBySession = new Map<string, SessionMeta>();
  private readonly titleIndexByProject = new Map<string, number>();
  private readonly exitWatched = new Set<string>();

  constructor(
    private readonly events: TerminalEventsPort,
    private readonly toolchain: ToolchainPort,
    private readonly layout: HostFsLayoutPort,
  ) {
    super();
    this.jobs = createProcessJobRegistry(undefined, {
      sshRuntimeDir: `${this.layout.runDir()}/ssh`,
    });
    this.streams = new TerminalStreamSessions({
      onChanged: (sessionId) => this.emitChanged(sessionId),
      onRemoved: (orgId, sessionId) => this.events.emit(orgId, { type: 'removed', sessionId }),
    });
    this.sweepSshSockets();
  }

  private sweepSshSockets(): void {
    void sweepSshSockets(`${this.layout.runDir()}/ssh`, SWEEP_SSH_SOCKET_MAX_AGE_MS).catch(
      () => {},
    );
  }

  list(projectId: string, options: TerminalSessionListOptions = {}): TerminalSessionRecord[] {
    return this.listAll(undefined, options).filter((record) => record.projectId === projectId);
  }

  listAll(orgId?: string, options: TerminalSessionListOptions = {}): TerminalSessionRecord[] {
    const includeArchived = options.includeArchived === true;
    const records: TerminalSessionRecord[] = [];
    for (const [sessionId, meta] of this.metaBySession) {
      const job = this.jobs.get(sessionId);
      if (!job) {
        this.metaBySession.delete(sessionId);
        continue;
      }
      if (orgId !== undefined && meta.orgId !== orgId) {
        continue;
      }
      if (!includeArchived && meta.archivedAt !== null) {
        continue;
      }
      records.push(toSessionRecord(job, meta));
    }
    records.push(...this.streams.listAll(orgId, options));
    return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  get(sessionId: string): TerminalSessionRecord | null {
    const stream = this.streams.get(sessionId);
    if (stream !== null) {
      return stream;
    }
    const job = this.jobs.get(sessionId);
    const meta = this.metaBySession.get(sessionId);
    if (!job || meta === undefined) {
      return null;
    }
    return toSessionRecord(job, meta);
  }

  create(input: CreateTerminalSessionInput): TerminalSessionRecord {
    const resolution = input.orgId === undefined ? undefined : this.toolchain.resolve(input.orgId);
    const job = this.jobs.start({
      cwd: input.cwd,
      mode: 'pty',
      command: input.command ?? input.shell ?? resolution?.shell ?? defaultShell(),
      title: this.resolveTitle(input.projectId, input.title),
      origin: 'user',
      ...(input.orgId === undefined ? {} : { orgId: input.orgId }),
      ...(input.target === undefined ? {} : { process: input.target }),
      ...(resolution === undefined
        ? {}
        : {
            env: {
              PATH: resolution.pathEnv,
              ...(resolution.shell === undefined ? {} : { SHELL: resolution.shell }),
            },
          }),
    });
    const hostId = resolveHostId(input);
    const meta: SessionMeta = {
      projectId: input.projectId,
      orgId: input.orgId ?? '',
      ...(hostId === undefined ? {} : { hostId }),
      archivedAt: null,
    };
    this.metaBySession.set(job.id, meta);
    this.watchExit(job.id);
    this.emitChanged(job.id);
    return toSessionRecord(job, meta);
  }

  openStream(input: OpenTerminalStreamInput): TerminalStreamHandle {
    return this.streams.open(input);
  }

  private resolveTitle(projectId: string, title: string | undefined): string {
    if (title === undefined || title.trim() === '') {
      const titleIndex = (this.titleIndexByProject.get(projectId) ?? 0) + 1;
      this.titleIndexByProject.set(projectId, titleIndex);
      return titleIndex === 1 ? 'Terminal' : `Terminal ${titleIndex}`;
    }
    const taken = new Set(this.list(projectId).map((record) => record.title));
    let candidate = title.trim();
    let suffix = 2;
    while (taken.has(candidate)) {
      candidate = `${title.trim()} ${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  private watchExit(sessionId: string): void {
    if (this.exitWatched.has(sessionId)) {
      return;
    }
    this.exitWatched.add(sessionId);
    this.jobs.subscribe(
      sessionId,
      () => {},
      () => this.emitChanged(sessionId),
    );
  }

  upsertExternal(job: TerminalJobSnapshot): void {
    const existing = this.metaBySession.get(job.id);
    const meta: SessionMeta = {
      projectId: '',
      orgId: job.orgId ?? '',
      archivedAt: existing?.archivedAt ?? null,
    };
    this.metaBySession.set(job.id, meta);
    this.watchExit(job.id);
    this.emitChanged(job.id);
  }

  jobRegistry(): ProcessJobRegistry {
    return this.jobs;
  }

  write(sessionId: string, data: string): boolean {
    if (this.streams.has(sessionId)) {
      return false;
    }
    return this.jobs.write(sessionId, data);
  }

  rename(sessionId: string, title: string): TerminalSessionRecord | null {
    const streamRenamed = this.streams.rename(sessionId, title);
    if (streamRenamed !== null) {
      return streamRenamed ? this.get(sessionId) : null;
    }
    if (this.jobs.get(sessionId) === null) {
      return null;
    }
    try {
      this.jobs.rename(sessionId, title);
    } catch {
      throw new TerminalNameConflictException(title);
    }
    this.emitChanged(sessionId);
    return this.get(sessionId);
  }

  resize(sessionId: string, cols: number, rows: number): boolean {
    if (this.streams.has(sessionId)) {
      return false;
    }
    return this.jobs.resize(sessionId, cols, rows);
  }

  subscribe(
    sessionId: string,
    onData: TerminalDataListener,
    onExit?: TerminalExitListener,
  ): (() => void) | null {
    const streamSubscription = this.streams.subscribe(sessionId, onData, onExit);
    if (streamSubscription !== null) {
      return streamSubscription;
    }
    return this.jobs.subscribe(sessionId, onData, onExit);
  }

  scrollback(sessionId: string): TerminalScrollback | null {
    const streamScrollback = this.streams.scrollback(sessionId);
    if (streamScrollback !== null) {
      return streamScrollback;
    }
    const result = this.jobs.read(sessionId);
    if (result === null) {
      return null;
    }
    return { text: result.text, truncated: result.truncated };
  }

  stop(sessionId: string): boolean {
    const streamStopped = this.streams.stop(sessionId);
    if (streamStopped !== null) {
      return streamStopped;
    }
    return this.jobs.kill(sessionId);
  }

  delete(sessionId: string): boolean {
    const streamDeleted = this.streams.delete(sessionId);
    if (streamDeleted !== null) {
      return streamDeleted;
    }
    const meta = this.metaBySession.get(sessionId);
    const removed = this.jobs.delete(sessionId);
    if (removed) {
      this.metaBySession.delete(sessionId);
      this.exitWatched.delete(sessionId);
      this.events.emit(meta?.orgId ?? '', { type: 'removed', sessionId });
    }
    return removed;
  }

  archive(sessionId: string): TerminalSessionRecord | null {
    return archiveTerminalSession(this.archiveContext(), sessionId);
  }

  unarchive(sessionId: string): TerminalSessionRecord | null {
    return unarchiveTerminalSession(this.archiveContext(), sessionId);
  }

  listArchived(orgId?: string): TerminalSessionRecord[] {
    return this.listAll(orgId, { includeArchived: true }).filter(
      (record) => record.archivedAt !== null,
    );
  }

  deleteArchivedBefore(cutoff: string, orgId?: string): number {
    let deleted = 0;
    for (const record of this.listArchived(orgId)) {
      if (record.archivedAt !== null && record.archivedAt < cutoff && this.delete(record.id)) {
        deleted += 1;
      }
    }
    return deleted;
  }

  private archiveContext() {
    return {
      jobs: this.jobs,
      streams: this.streams,
      metaBySession: this.metaBySession,
      get: (sessionId: string) => this.get(sessionId),
      emitChanged: (sessionId: string) => this.emitChanged(sessionId),
    };
  }

  private emitChanged(sessionId: string): void {
    const record = this.get(sessionId);
    if (record === null) {
      return;
    }
    this.events.emit(record.orgId ?? '', { type: 'changed', session: record });
  }
}
