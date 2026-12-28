import { describe, expect, test } from 'bun:test';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobRegistry } from 'harnesys';
import { ArchiveTerminalSessionUseCase } from '../../application/terminal/archive-terminal-session.use-case.ts';
import type { CreateHostTerminalUseCase } from '../../application/terminal/create-host-terminal.use-case.ts';
import type { CreateTerminalSessionUseCase } from '../../application/terminal/create-terminal-session.use-case.ts';
import { DeleteTerminalSessionUseCase } from '../../application/terminal/delete-terminal-session.use-case.ts';
import { ListTerminalSessionsUseCase } from '../../application/terminal/list-terminal-sessions.use-case.ts';
import { RenameTerminalSessionUseCase } from '../../application/terminal/rename-terminal-session.use-case.ts';
import { StopTerminalSessionUseCase } from '../../application/terminal/stop-terminal-session.use-case.ts';
import { UnarchiveTerminalSessionUseCase } from '../../application/terminal/unarchive-terminal-session.use-case.ts';
import { TerminalSessionNotFoundException } from '../../domain/terminal/terminal.error.ts';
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
import { ORG_A, ORG_B } from '../guards/org-isolation.fixtures.ts';
import { OrgTerminalsController, TerminalsController } from './terminals.controller.ts';

const SOURCE_A = 'source-a';
const SOURCE_B = 'source-b';

class InMemoryTerminalSessions extends TerminalSessionsPort {
  private readonly store = new Map<string, TerminalSessionRecord>();

  list(projectId: string, options: TerminalSessionListOptions = {}): TerminalSessionRecord[] {
    return this.listAll(options.orgId, options).filter((row) => row.projectId === projectId);
  }

  listAll(orgId?: string, options: TerminalSessionListOptions = {}): TerminalSessionRecord[] {
    const includeArchived = options.includeArchived === true;
    return [...this.store.values()].filter((row) => {
      if (orgId !== undefined && (!row.orgId || row.orgId !== orgId)) {
        return false;
      }
      return includeArchived || row.archivedAt === null;
    });
  }

  get(sessionId: string, orgId?: string): TerminalSessionRecord | null {
    const row = this.store.get(sessionId);
    if (!row) {
      return null;
    }
    if (orgId !== undefined && (!row.orgId || row.orgId !== orgId)) {
      return null;
    }
    return { ...row };
  }

  create(input: CreateTerminalSessionInput): TerminalSessionRecord {
    const record: TerminalSessionRecord = {
      id: crypto.randomUUID(),
      projectId: input.projectId,
      orgId: input.orgId,
      title: input.title ?? 'Terminal',
      cwd: input.cwd,
      createdAt: new Date().toISOString(),
      archivedAt: null,
      exitCode: null,
      exited: false,
      origin: 'user',
    };
    this.store.set(record.id, record);
    return { ...record };
  }

  openStream(_input: OpenTerminalStreamInput): TerminalStreamHandle {
    throw new Error('not implemented');
  }

  upsertExternal(_job: TerminalJobSnapshot): void {}

  jobRegistry(): ProcessJobRegistry {
    throw new Error('not implemented');
  }

  write(_sessionId: string, _data: string): boolean {
    return false;
  }

  rename(sessionId: string, title: string, orgId?: string): TerminalSessionRecord | null {
    const current = this.get(sessionId, orgId);
    if (!current) {
      return null;
    }
    const updated = { ...current, title };
    this.store.set(sessionId, updated);
    return { ...updated };
  }

  resize(_sessionId: string, _cols: number, _rows: number): boolean {
    return false;
  }

  subscribe(
    _sessionId: string,
    _onData: TerminalDataListener,
    _onExit?: TerminalExitListener,
  ): (() => void) | null {
    return null;
  }

  scrollback(_sessionId: string): TerminalScrollback | null {
    return null;
  }

  stop(sessionId: string, orgId?: string): boolean {
    const current = this.get(sessionId, orgId);
    if (!current) {
      return false;
    }
    this.store.set(sessionId, { ...current, exited: true, exitCode: 0 });
    return true;
  }

  delete(sessionId: string, orgId?: string): boolean {
    if (!this.get(sessionId, orgId)) {
      return false;
    }
    return this.store.delete(sessionId);
  }

  archive(sessionId: string, orgId?: string): TerminalSessionRecord | null {
    const current = this.get(sessionId, orgId);
    if (!current) {
      return null;
    }
    const updated = {
      ...current,
      exited: true,
      archivedAt: current.archivedAt ?? new Date().toISOString(),
    };
    this.store.set(sessionId, updated);
    return { ...updated };
  }

  unarchive(sessionId: string, orgId?: string): TerminalSessionRecord | null {
    const current = this.get(sessionId, orgId);
    if (!current) {
      return null;
    }
    const updated = { ...current, archivedAt: null };
    this.store.set(sessionId, updated);
    return { ...updated };
  }

  listArchived(orgId?: string): TerminalSessionRecord[] {
    return this.listAll(orgId, { includeArchived: true }).filter((row) => row.archivedAt !== null);
  }

  deleteArchivedBefore(_cutoff: string, _orgId?: string): number {
    return 0;
  }
}

function setup() {
  const sessions = new InMemoryTerminalSessions();
  const list = new ListTerminalSessionsUseCase(sessions);
  const del = new DeleteTerminalSessionUseCase(sessions);
  const rename = new RenameTerminalSessionUseCase(sessions);
  const stop = new StopTerminalSessionUseCase(sessions);
  const archive = new ArchiveTerminalSessionUseCase(sessions);
  const unarchive = new UnarchiveTerminalSessionUseCase(sessions);

  const sourceController = new TerminalsController(
    list,
    {} as CreateTerminalSessionUseCase,
    del,
    rename,
    stop,
    archive,
    unarchive,
  );
  const orgController = new OrgTerminalsController(
    list,
    {} as CreateHostTerminalUseCase,
    del,
    rename,
    stop,
    archive,
    unarchive,
  );

  return { sessions, sourceController, orgController };
}

describe('TerminalsController and OrgTerminalsController org isolation', () => {
  test('TerminalsController isolates list, rename, archive, unarchive, stop, and delete by orgId', () => {
    const { sessions, sourceController } = setup();
    const sessionA = sessions.create({
      orgId: ORG_A,
      projectId: SOURCE_A,
      cwd: '/tmp/a',
      title: 'Org A Shell',
    });
    const sessionB = sessions.create({
      orgId: ORG_B,
      projectId: SOURCE_B,
      cwd: '/tmp/b',
      title: 'Org B Shell',
    });

    // Org A cannot list Org B's terminals even when passing Org B's sourceId.
    expect(sourceController.list(ORG_A, SOURCE_B, {})).toEqual([]);
    expect(sourceController.list(ORG_A, SOURCE_A, {}).map((row) => row.id)).toEqual([sessionA.id]);

    // Org A cannot mutate Org B's session via source-scoped routes.
    expect(() =>
      sourceController.rename(ORG_A, SOURCE_B, sessionB.id, { title: 'Hijacked' }),
    ).toThrow(TerminalSessionNotFoundException);
    expect(() => sourceController.archive(ORG_A, SOURCE_B, sessionB.id)).toThrow(
      TerminalSessionNotFoundException,
    );
    expect(() => sourceController.unarchive(ORG_A, SOURCE_B, sessionB.id)).toThrow(
      TerminalSessionNotFoundException,
    );
    expect(() => sourceController.stop(ORG_A, SOURCE_B, sessionB.id)).toThrow(
      TerminalSessionNotFoundException,
    );
    expect(() => sourceController.delete(ORG_A, SOURCE_B, sessionB.id)).toThrow(
      TerminalSessionNotFoundException,
    );

    // Org B's session remains intact and running.
    const untouched = sessions.get(sessionB.id, ORG_B);
    expect(untouched?.title).toBe('Org B Shell');
    expect(untouched?.archivedAt).toBeNull();
    expect(untouched?.exited).toBe(false);

    // Same-org operations succeed.
    expect(
      sourceController.rename(ORG_B, SOURCE_B, sessionB.id, { title: 'Renamed B' }).title,
    ).toBe('Renamed B');
    expect(sourceController.archive(ORG_B, SOURCE_B, sessionB.id).archivedAt).toEqual(
      expect.any(String),
    );
    expect(sourceController.list(ORG_A, SOURCE_B, { includeArchived: 'true' })).toEqual([]);
    expect(sourceController.unarchive(ORG_B, SOURCE_B, sessionB.id).archivedAt).toBeNull();
    sourceController.stop(ORG_B, SOURCE_B, sessionB.id);
    expect(sessions.get(sessionB.id, ORG_B)?.exited).toBe(true);
    sourceController.delete(ORG_B, SOURCE_B, sessionB.id);
    expect(sessions.get(sessionB.id)).toBeNull();
  });

  test('OrgTerminalsController isolates list, rename, archive, unarchive, stop, and delete by orgId', () => {
    const { sessions, orgController } = setup();
    const sessionA = sessions.create({
      orgId: ORG_A,
      projectId: '',
      cwd: '/tmp/a',
      title: 'Host A',
    });
    const sessionB = sessions.create({
      orgId: ORG_B,
      projectId: '',
      cwd: '/tmp/b',
      title: 'Host B',
    });

    expect(orgController.list(ORG_A, {}).map((row) => row.id)).toEqual([sessionA.id]);
    expect(orgController.list(ORG_B, {}).map((row) => row.id)).toEqual([sessionB.id]);

    // Org A cannot mutate Org B's session via org-scoped routes.
    expect(() => orgController.rename(ORG_A, sessionB.id, { title: 'Hijacked' })).toThrow(
      TerminalSessionNotFoundException,
    );
    expect(() => orgController.archive(ORG_A, sessionB.id)).toThrow(
      TerminalSessionNotFoundException,
    );
    expect(() => orgController.unarchive(ORG_A, sessionB.id)).toThrow(
      TerminalSessionNotFoundException,
    );
    expect(() => orgController.stop(ORG_A, sessionB.id)).toThrow(TerminalSessionNotFoundException);
    expect(() => orgController.delete(ORG_A, sessionB.id)).toThrow(
      TerminalSessionNotFoundException,
    );

    const untouched = sessions.get(sessionB.id, ORG_B);
    expect(untouched?.title).toBe('Host B');
    expect(untouched?.archivedAt).toBeNull();
    expect(untouched?.exited).toBe(false);

    // Same-org operations succeed.
    expect(orgController.rename(ORG_B, sessionB.id, { title: 'Host B2' }).title).toBe('Host B2');
    expect(orgController.archive(ORG_B, sessionB.id).archivedAt).toEqual(expect.any(String));
    expect(orgController.unarchive(ORG_B, sessionB.id).archivedAt).toBeNull();
    orgController.stop(ORG_B, sessionB.id);
    expect(sessions.get(sessionB.id, ORG_B)?.exited).toBe(true);
    orgController.delete(ORG_B, sessionB.id);
    expect(sessions.get(sessionB.id)).toBeNull();
  });
});
