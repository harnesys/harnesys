import { Injectable } from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobRegistry } from 'harnesys';
import { createProcessJobRegistry, defaultShell, sweepSshSockets } from 'harnesys';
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
  matchesOrg,
  requireOrgId,
  resolveHostId,
  type SessionMeta,
  toSessionRecord,
  unarchiveTerminalSession,
} from './terminal-session-archive.ts';
import { TerminalSessionLifecycle } from './terminal-session-limits.ts';
import { TerminalStreamSessions } from './terminal-stream-sessions.ts';

const SWEEP_SSH_SOCKET_MAX_AGE_MS = 11 * 60 * 1000;

@Injectable()
export class TerminalSessionsAdapter extends TerminalSessionsPort {
  private readonly jobs: ProcessJobRegistry;
  private readonly streams: TerminalStreamSessions;
  private readonly lifecycle: TerminalSessionLifecycle;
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
    this.lifecycle = new TerminalSessionLifecycle(
      this.jobs,
      () => this.metaBySession.keys(),
      (sessionId) => this.emitChanged(sessionId),
    );
    this.sweepSshSockets();
  }

  onModuleDestroy(): void {
    this.lifecycle.destroy();
    this.streams.stopAll();
  }

  reapIdleSessions(nowMs = Date.now()): number {
    return this.lifecycle.reapIdleSessions(nowMs);
  }

  private sweepSshSockets(): void {
    void sweepSshSockets(`${this.layout.runDir()}/ssh`, SWEEP_SSH_SOCKET_MAX_AGE_MS).catch(
      () => {},
    );
  }

  list(projectId: string, options: TerminalSessionListOptions = {}): TerminalSessionRecord[] {
    return this.listAll(options.orgId, options).filter((record) => record.projectId === projectId);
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
      if (orgId !== undefined && (!meta.orgId || meta.orgId !== orgId)) {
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

  get(sessionId: string, orgId?: string): TerminalSessionRecord | null {
    const stream = this.streams.get(sessionId);
    if (stream !== null) {
      return matchesOrg(stream, orgId) ? stream : null;
    }
    const job = this.jobs.get(sessionId);
    const meta = this.metaBySession.get(sessionId);
    if (!job || meta === undefined) {
      return null;
    }
    const record = toSessionRecord(job, meta);
    return matchesOrg(record, orgId) ? record : null;
  }

  create(input: CreateTerminalSessionInput): TerminalSessionRecord {
    const orgId = requireOrgId(input.orgId, 'create');
    this.lifecycle.assertPtyCapacity(orgId);
    const resolution = this.toolchain.resolve(orgId);
    const job = this.jobs.start({
      cwd: input.cwd,
      mode: 'pty',
      command: input.command ?? input.shell ?? resolution?.shell ?? defaultShell(),
      title: this.resolveTitle(orgId, input.projectId, input.title),
      origin: 'user',
      orgId,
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
      orgId,
      ...(hostId === undefined ? {} : { hostId }),
      archivedAt: null,
    };
    this.metaBySession.set(job.id, meta);
    this.lifecycle.touch(job.id);
    this.watchExit(job.id);
    this.emitChanged(job.id);
    return toSessionRecord(job, meta);
  }

  openStream(input: OpenTerminalStreamInput): TerminalStreamHandle {
    const orgId = requireOrgId(input.orgId, 'openStream');
    return this.streams.open({ ...input, orgId });
  }

  private resolveTitle(orgId: string, projectId: string, title: string | undefined): string {
    if (title === undefined || title.trim() === '') {
      const key = `${orgId}\u0000${projectId}`;
      const titleIndex = (this.titleIndexByProject.get(key) ?? 0) + 1;
      this.titleIndexByProject.set(key, titleIndex);
      return titleIndex === 1 ? 'Terminal' : `Terminal ${titleIndex}`;
    }
    const taken = new Set(this.list(projectId, { orgId }).map((record) => record.title));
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
    const orgId = requireOrgId(job.orgId, 'upsertExternal');
    const existing = this.metaBySession.get(job.id);
    const meta: SessionMeta = {
      projectId: '',
      orgId,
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
    const ok = this.jobs.write(sessionId, data);
    if (ok) {
      this.lifecycle.touch(sessionId);
    }
    return ok;
  }

  rename(sessionId: string, title: string, orgId?: string): TerminalSessionRecord | null {
    if (orgId !== undefined && this.get(sessionId, orgId) === null) {
      return null;
    }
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
    const ok = this.jobs.resize(sessionId, cols, rows);
    if (ok) {
      this.lifecycle.touch(sessionId);
    }
    return ok;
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
    const unsubscribe = this.jobs.subscribe(sessionId, onData, onExit);
    return unsubscribe === null ? null : this.lifecycle.trackSubscriber(sessionId, unsubscribe);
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

  stop(sessionId: string, orgId?: string): boolean {
    if (orgId !== undefined && this.get(sessionId, orgId) === null) {
      return false;
    }
    const streamStopped = this.streams.stop(sessionId);
    if (streamStopped !== null) {
      return streamStopped;
    }
    return this.jobs.kill(sessionId);
  }

  delete(sessionId: string, orgId?: string): boolean {
    if (orgId !== undefined && this.get(sessionId, orgId) === null) {
      return false;
    }
    const streamDeleted = this.streams.delete(sessionId);
    if (streamDeleted !== null) {
      return streamDeleted;
    }
    const meta = this.metaBySession.get(sessionId);
    const removed = this.jobs.delete(sessionId);
    if (removed) {
      this.metaBySession.delete(sessionId);
      this.exitWatched.delete(sessionId);
      this.lifecycle.forget(sessionId);
      this.events.emit(meta?.orgId ?? '', { type: 'removed', sessionId });
    }
    return removed;
  }

  archive(sessionId: string, orgId?: string): TerminalSessionRecord | null {
    if (orgId !== undefined && this.get(sessionId, orgId) === null) {
      return null;
    }
    return archiveTerminalSession(this.archiveContext(), sessionId);
  }

  unarchive(sessionId: string, orgId?: string): TerminalSessionRecord | null {
    if (orgId !== undefined && this.get(sessionId, orgId) === null) {
      return null;
    }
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
