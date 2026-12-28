import { afterEach, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import { ArchiveTerminalSessionUseCase } from '../../application/terminal/archive-terminal-session.use-case.ts';
import { ListTerminalSessionsUseCase } from '../../application/terminal/list-terminal-sessions.use-case.ts';
import { UnarchiveTerminalSessionUseCase } from '../../application/terminal/unarchive-terminal-session.use-case.ts';
import { TerminalSessionNotFoundException } from '../../domain/terminal/terminal.error.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { TerminalEventsAdapter } from './terminal-events.adapter.ts';
import { TerminalSessionsAdapter } from './terminal-sessions.adapter.ts';

const ORG = 'org-1';
const PROJECT = 'project-1';

class StubToolchain extends ToolchainPort {
  resolve() {
    return { pathEnv: '', dirs: [] };
  }
  hasBinary() {
    return false;
  }
  overrides() {
    return {};
  }
  invalidate() {}
  async discover(): Promise<never> {
    throw new Error('not used');
  }
  async installRuntime(): Promise<never> {
    throw new Error('not used');
  }
  async reinstallRuntime(): Promise<never> {
    throw new Error('not used');
  }
  async updateRuntime(): Promise<never> {
    throw new Error('not used');
  }
  async removeRuntime(): Promise<never> {
    throw new Error('not used');
  }
}

const toolchain = new StubToolchain();

const layouts: FakeLayout[] = [];
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  for (const layout of layouts.splice(0)) {
    rmSync(layout.root, { recursive: true, force: true });
  }
});

function setup() {
  const layout = new FakeLayout();
  layouts.push(layout);
  const events = new TerminalEventsAdapter();
  const changed: TerminalSessionRecord[] = [];
  events.subscribe((_orgId, event) => {
    if (event.type === 'changed') {
      changed.push(event.session);
    }
  });
  const sessions = new TerminalSessionsAdapter(events, toolchain, layout);
  cleanups.push(() => {
    sessions.onModuleDestroy();
    for (const session of sessions.listAll(undefined, { includeArchived: true })) {
      sessions.delete(session.id);
    }
  });
  return { layout, sessions, changed };
}

async function waitForScrollback(
  sessions: TerminalSessionsAdapter,
  sessionId: string,
  needle: string,
): Promise<string> {
  const deadline = Date.now() + 10_000;
  let text = '';
  while (Date.now() < deadline) {
    text = sessions.scrollback(sessionId)?.text ?? '';
    if (text.includes(needle)) {
      return text;
    }
    await Bun.sleep(10);
  }
  throw new Error(`scrollback did not contain ${needle}; last scrollback: ${text}`);
}

describe('TerminalSessionsAdapter archive', () => {
  test('lists exclude archived sessions unless includeArchived is set', () => {
    const { layout, sessions } = setup();
    const created = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    expect(created.archivedAt).toBeNull();
    const archived = sessions.archive(created.id);
    expect(archived?.archivedAt).toEqual(expect.any(String));
    expect(sessions.list(PROJECT)).toEqual([]);
    expect(sessions.list('other-project')).toEqual([]);
    expect(sessions.listAll(ORG)).toEqual([]);
    expect(sessions.list(PROJECT, { includeArchived: true }).map((row) => row.id)).toEqual([
      created.id,
    ]);
    expect(sessions.listAll(ORG, { includeArchived: true }).map((row) => row.id)).toEqual([
      created.id,
    ]);
    expect(sessions.listArchived(ORG).map((row) => row.id)).toEqual([created.id]);
    expect(sessions.get(created.id)?.archivedAt).toBe(archived?.archivedAt ?? null);
  });

  test('archiving a running session stops it and keeps its record and scrollback', async () => {
    const { layout, sessions, changed } = setup();
    const created = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'printf hello; read _',
    });
    const before = await waitForScrollback(sessions, created.id, 'hello');
    expect(sessions.get(created.id)?.exited).toBe(false);

    const archived = sessions.archive(created.id);
    expect(archived?.archivedAt).toEqual(expect.any(String));
    expect(archived?.exited).toBe(true);
    expect(sessions.scrollback(created.id)?.text).toBe(before);
    expect(changed.some((row) => row.id === created.id && row.archivedAt !== null)).toBe(true);
  }, 15_000);

  test('unarchive clears archivedAt without restarting the exited process', () => {
    const { layout, sessions } = setup();
    const created = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    sessions.archive(created.id);
    const unarchived = sessions.unarchive(created.id);
    expect(unarchived?.archivedAt).toBeNull();
    expect(unarchived?.exited).toBe(true);
    expect(sessions.write(created.id, 'echo ok\n')).toBe(false);
    expect(sessions.list(PROJECT).map((row) => row.id)).toEqual([created.id]);
  });

  test('title reuse ignores archived sessions', () => {
    const { layout, sessions } = setup();
    const first = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
      title: 'Shell',
    });
    sessions.archive(first.id);
    const second = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
      title: 'Shell',
    });
    expect(second.title).toBe('Shell');
  });

  test('deleteArchivedBefore removes only archived sessions older than the cutoff', () => {
    const { layout, sessions } = setup();
    const first = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    const second = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    const active = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    sessions.archive(first.id);
    sessions.archive(second.id);
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 60_000).toISOString();

    expect(sessions.deleteArchivedBefore(past, ORG)).toBe(0);
    expect(sessions.deleteArchivedBefore(future, ORG)).toBe(2);
    expect(sessions.listArchived(ORG)).toEqual([]);
    expect(sessions.get(first.id)).toBeNull();
    expect(sessions.get(second.id)).toBeNull();
    expect(sessions.get(active.id)?.archivedAt).toBeNull();
  });

  test('stream sessions archive by stopping the stream and keep the record', () => {
    const { sessions } = setup();
    let stopped = 0;
    const handle = sessions.openStream({
      orgId: ORG,
      cwd: '/tmp',
      title: 'Workflow stream',
      origin: 'automation',
      onStop: () => {
        stopped += 1;
      },
    });
    handle.append('stream output');
    const archived = sessions.archive(handle.id);
    expect(archived?.archivedAt).toEqual(expect.any(String));
    expect(stopped).toBe(1);
    expect(sessions.listAll(ORG)).toEqual([]);
    expect(sessions.listAll(ORG, { includeArchived: true }).map((row) => row.id)).toEqual([
      handle.id,
    ]);
    expect(sessions.scrollback(handle.id)?.text).toBe('stream output');
    expect(sessions.unarchive(handle.id)?.archivedAt).toBeNull();
    expect(sessions.listAll(ORG).map((row) => row.id)).toEqual([handle.id]);
  });

  test('archive and unarchive use cases honor the project and org guards', () => {
    const { layout, sessions } = setup();
    const created = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    const list = new ListTerminalSessionsUseCase(sessions);
    const archive = new ArchiveTerminalSessionUseCase(sessions);
    const unarchive = new UnarchiveTerminalSessionUseCase(sessions);

    expect(() =>
      archive.execute({ orgId: ORG, projectId: 'other', sessionId: created.id }),
    ).toThrow(TerminalSessionNotFoundException);
    expect(() =>
      archive.execute({ orgId: 'org-2', projectId: PROJECT, sessionId: created.id }),
    ).toThrow(TerminalSessionNotFoundException);
    expect(list.execute({ orgId: 'org-2', projectId: PROJECT })).toEqual([]);
    expect(
      archive.execute({ orgId: ORG, projectId: PROJECT, sessionId: created.id }).archivedAt,
    ).toEqual(expect.any(String));
    expect(list.execute({ orgId: ORG, projectId: PROJECT })).toEqual([]);
    expect(list.execute({ orgId: ORG, projectId: PROJECT, includeArchived: true })).toHaveLength(1);
    expect(list.execute({ orgId: 'org-2', projectId: PROJECT, includeArchived: true })).toEqual([]);
    expect(() =>
      unarchive.execute({ orgId: ORG, projectId: 'other', sessionId: created.id }),
    ).toThrow(TerminalSessionNotFoundException);
    expect(() =>
      unarchive.execute({ orgId: 'org-2', projectId: PROJECT, sessionId: created.id }),
    ).toThrow(TerminalSessionNotFoundException);
    expect(
      unarchive.execute({ orgId: ORG, projectId: PROJECT, sessionId: created.id }).archivedAt,
    ).toBeNull();
    expect(list.execute({ orgId: ORG, projectId: PROJECT })).toHaveLength(1);
  });

  test('requires non-empty orgId on create, openStream, and upsertExternal and isolates by orgId', () => {
    const { layout, sessions } = setup();
    expect(() =>
      sessions.create({
        projectId: PROJECT,
        orgId: '',
        cwd: layout.root,
        command: 'sleep 30',
      }),
    ).toThrow();
    expect(() =>
      sessions.openStream({
        orgId: '   ',
        cwd: layout.root,
        title: 'Stream',
        origin: 'automation',
      }),
    ).toThrow();
    expect(() =>
      sessions.upsertExternal({
        id: 'ext-1',
        title: 'Agent job',
        cwd: layout.root,
        createdAt: new Date().toISOString(),
        status: 'running',
        exitCode: null,
        orgId: '',
      }),
    ).toThrow();

    const org1Session = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    const org2Session = sessions.create({
      projectId: PROJECT,
      orgId: 'org-2',
      cwd: layout.root,
      command: 'sleep 30',
    });

    expect(sessions.list(PROJECT, { orgId: ORG }).map((row) => row.id)).toEqual([org1Session.id]);
    expect(sessions.list(PROJECT, { orgId: 'org-2' }).map((row) => row.id)).toEqual([
      org2Session.id,
    ]);
    expect(sessions.get(org2Session.id, ORG)).toBeNull();
    expect(sessions.rename(org2Session.id, 'Hijacked', ORG)).toBeNull();
    expect(sessions.archive(org2Session.id, ORG)).toBeNull();
    expect(sessions.unarchive(org2Session.id, ORG)).toBeNull();
    expect(sessions.stop(org2Session.id, ORG)).toBe(false);
    expect(sessions.delete(org2Session.id, ORG)).toBe(false);
    expect(sessions.get(org2Session.id, 'org-2')?.id).toBe(org2Session.id);
  });
});
