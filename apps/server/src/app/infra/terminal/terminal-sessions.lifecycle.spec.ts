import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { TerminalLimitExceededException } from '../../domain/terminal/terminal.error.ts';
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
  const sessions = new TerminalSessionsAdapter(events, toolchain, layout);
  cleanups.push(() => {
    sessions.onModuleDestroy();
    for (const session of sessions.listAll(undefined, { includeArchived: true })) {
      sessions.delete(session.id);
    }
  });
  return { layout, sessions };
}

describe('TerminalSessionsAdapter lifecycle, caps, and idle reaping', () => {
  test('onModuleDestroy stops running PTY and stream sessions', () => {
    const { layout, sessions } = setup();
    const pty = sessions.create({
      projectId: PROJECT,
      orgId: ORG,
      cwd: layout.root,
      command: 'sleep 30',
    });
    let streamStopped = 0;
    sessions.openStream({
      orgId: ORG,
      cwd: layout.root,
      title: 'Build log',
      origin: 'automation',
      onStop: () => {
        streamStopped += 1;
      },
    });
    expect(sessions.get(pty.id)?.exited).toBe(false);

    sessions.onModuleDestroy();

    expect(sessions.get(pty.id)?.exited).toBe(true);
    expect(streamStopped).toBe(1);
  });

  test('enforces per-org and global active PTY caps across subdirectories', () => {
    const prevOrg = process.env.HARNESYS_TERMINAL_MAX_PER_ORG;
    const prevGlobal = process.env.HARNESYS_TERMINAL_MAX_GLOBAL;
    process.env.HARNESYS_TERMINAL_MAX_PER_ORG = '2';
    process.env.HARNESYS_TERMINAL_MAX_GLOBAL = '3';
    try {
      const { layout, sessions } = setup();
      const dir1 = join(layout.root, 'a');
      const dir2 = join(layout.root, 'b');
      const dir3 = join(layout.root, 'c');
      const dir4 = join(layout.root, 'd');
      mkdirSync(dir1, { recursive: true });
      mkdirSync(dir2, { recursive: true });
      mkdirSync(dir3, { recursive: true });
      mkdirSync(dir4, { recursive: true });

      sessions.create({ projectId: PROJECT, orgId: ORG, cwd: dir1, command: 'sleep 30' });
      sessions.create({ projectId: PROJECT, orgId: ORG, cwd: dir2, command: 'sleep 30' });
      expect(() =>
        sessions.create({ projectId: PROJECT, orgId: ORG, cwd: dir3, command: 'sleep 30' }),
      ).toThrow(TerminalLimitExceededException);

      sessions.create({ projectId: PROJECT, orgId: 'org-2', cwd: dir3, command: 'sleep 30' });
      expect(() =>
        sessions.create({ projectId: PROJECT, orgId: 'org-2', cwd: dir4, command: 'sleep 30' }),
      ).toThrow(TerminalLimitExceededException);
    } finally {
      if (prevOrg === undefined) {
        delete process.env.HARNESYS_TERMINAL_MAX_PER_ORG;
      } else {
        process.env.HARNESYS_TERMINAL_MAX_PER_ORG = prevOrg;
      }
      if (prevGlobal === undefined) {
        delete process.env.HARNESYS_TERMINAL_MAX_GLOBAL;
      } else {
        process.env.HARNESYS_TERMINAL_MAX_GLOBAL = prevGlobal;
      }
    }
  });

  test('reapIdleSessions kills idle detached PTYs while keeping subscribed PTYs alive', () => {
    const prevIdle = process.env.HARNESYS_TERMINAL_IDLE_TIMEOUT_MS;
    process.env.HARNESYS_TERMINAL_IDLE_TIMEOUT_MS = '5000';
    try {
      const { layout, sessions } = setup();
      const detached = sessions.create({
        projectId: PROJECT,
        orgId: ORG,
        cwd: layout.root,
        command: 'sleep 30',
      });
      const attached = sessions.create({
        projectId: PROJECT,
        orgId: ORG,
        cwd: layout.root,
        command: 'sleep 30',
      });
      const unsub = sessions.subscribe(attached.id, () => {});
      expect(unsub).not.toBeNull();

      expect(sessions.reapIdleSessions(Date.now() + 10_000)).toBe(1);
      expect(sessions.get(detached.id)?.exited).toBe(true);
      expect(sessions.get(attached.id)?.exited).toBe(false);

      unsub?.();
      expect(sessions.reapIdleSessions(Date.now() + 10_000)).toBe(1);
      expect(sessions.get(attached.id)?.exited).toBe(true);
    } finally {
      if (prevIdle === undefined) {
        delete process.env.HARNESYS_TERMINAL_IDLE_TIMEOUT_MS;
      } else {
        process.env.HARNESYS_TERMINAL_IDLE_TIMEOUT_MS = prevIdle;
      }
    }
  });
});
