import { afterEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RunEnvironment } from '@harnesys/contracts';
import { MemoryAgents } from './prepare-org-target.fakes.ts';
import {
  agentRecord,
  build,
  currentBaseDir,
  disposeBaseDir,
  threadRecord,
} from './prepare-org-target.fixtures.ts';
import { prepareTarget } from './prepare-org-target.ts';

afterEach(() => {
  disposeBaseDir();
});

function environment(partial: Partial<RunEnvironment>): RunEnvironment {
  return { anchor: null, cwd: 'thread', provenance: 'fallback', ...partial };
}

describe('prepareTarget runtime context', () => {
  test('derives cwd and primaryKind per environment and keeps shared sources out of paths.allow', async () => {
    const chat = build(undefined, undefined, ['src-1']);
    const chatThreadDir = join(currentBaseDir(), 'org-1', 'thread-1');
    const chatPrepared = await prepareTarget(chat.deps, 'thread-1', 'agent-1', chat.cache);
    expect(chatPrepared?.runtime.primaryKind).toBe('thread');
    expect(chatPrepared?.runtime.primaryDirectory).toBe(chatThreadDir);
    expect(chatPrepared?.paths.cwd).toBe(chatThreadDir);
    expect(chatPrepared?.paths.threadDir).toBe(chatThreadDir);
    expect(chatPrepared?.paths.allow).toEqual([join(chatThreadDir, 'attachments'), chatThreadDir]);
    expect(chatPrepared?.paths.write).toEqual([chatThreadDir]);
    expect(chatPrepared?.runtime.hostId).toBe('host-1');
    expect(chatPrepared?.runtime.runtime).toBe('host');
    expect(chatPrepared?.runtime.activeWorktree).toBeUndefined();

    const scheduled = build(undefined, undefined, ['src-1']);
    const scheduledThreadDir = join(currentBaseDir(), 'org-1', 'thread-1');
    const scheduledPrepared = await prepareTarget(
      scheduled.deps,
      'thread-1',
      'agent-1',
      scheduled.cache,
      { environment: environment({ anchor: null, cwd: 'thread', provenance: 'run' }) },
    );
    expect(scheduledPrepared?.runtime.primaryKind).toBe('thread');
    expect(scheduledPrepared?.runtime.primaryDirectory).toBe(scheduledThreadDir);
    expect(scheduledPrepared?.paths.cwd).toBe(scheduledThreadDir);

    const directory = build(undefined, undefined, ['src-1']);
    const directoryRoot = currentBaseDir();
    const directoryPrepared = await prepareTarget(
      directory.deps,
      'thread-1',
      'agent-1',
      directory.cache,
      {
        environment: environment({
          anchor: { kind: 'folder', path: directoryRoot },
          cwd: 'anchor',
          provenance: 'run',
        }),
      },
    );
    expect(directoryPrepared?.runtime.primaryKind).toBe('directory');
    expect(directoryPrepared?.runtime.primaryDirectory).toBe(directoryRoot);
    expect(directoryPrepared?.paths.cwd).toBe(directoryRoot);
    expect(directoryPrepared?.runtime.primaryAllows).toBeUndefined();

    const trustedDirectory = build(undefined, undefined, ['src-1']);
    const trustedRoot = currentBaseDir();
    const trustedPrepared = await prepareTarget(
      trustedDirectory.deps,
      'thread-1',
      'agent-1',
      trustedDirectory.cache,
      {
        environment: environment({
          anchor: { kind: 'folder', path: trustedRoot },
          cwd: 'anchor',
          provenance: 'run',
          primaryAllows: true,
        }),
      },
    );
    expect(trustedPrepared?.runtime.primaryAllows).toBe(true);

    const worktree = build('issue', undefined, ['src-1']);
    const worktreeRoot = currentBaseDir();
    const worktreePrepared = await prepareTarget(
      worktree.deps,
      'thread-1',
      'agent-1',
      worktree.cache,
      {
        environment: environment({
          anchor: { kind: 'source', sourceId: 'src-1', worktreeId: 'wt-1' },
          cwd: 'anchor',
          provenance: 'run',
        }),
      },
    );
    expect(worktreePrepared?.runtime.primaryKind).toBe('worktree');
    expect(worktreePrepared?.runtime.primaryDirectory).toBe(worktreeRoot);
    expect(worktreePrepared?.runtime.activeWorktree).toEqual({
      worktreeId: 'wt-1',
      sourceId: 'src-1',
      hostId: 'host-1',
      root: worktreeRoot,
    });
    expect(worktreePrepared?.paths.cwd).toBe(worktreeRoot);

    const issue = build('issue', undefined, ['src-1']);
    const issueSourceRoot = currentBaseDir();
    const issuePrepared = await prepareTarget(issue.deps, 'thread-1', 'agent-1', issue.cache, {
      environment: environment({
        anchor: { kind: 'source', sourceId: 'src-1' },
        cwd: 'anchor',
        provenance: 'run',
      }),
    });
    expect(issuePrepared?.runtime.primaryKind).toBe('source');
    expect(issuePrepared?.runtime.primaryDirectory).toBe(issueSourceRoot);
    expect(issuePrepared?.runtime.primarySource).toEqual({
      sourceId: 'src-1',
      name: 'Unavailable',
      kind: 'folder',
    });
    expect(issuePrepared?.paths.cwd).toBe(issueSourceRoot);

    for (const prepared of [
      chatPrepared,
      scheduledPrepared,
      directoryPrepared,
      worktreePrepared,
      issuePrepared,
    ]) {
      expect(prepared?.runtime.sharedSources).toHaveLength(1);
      expect(prepared?.runtime.sharedSources[0]?.description).toBeNull();
      expect(prepared?.scope.sourceIds).toEqual(['src-1']);
    }
    expect(chatPrepared?.paths.allow).toHaveLength(2);
    expect(chatPrepared?.paths.allow).not.toContain(join(currentBaseDir(), 'sources', 'src-1'));
  });

  test('a subagent thread inherits the parent shared sources and keeps the delegate sources', async () => {
    const built = build(undefined);
    const parent = agentRecord(['src-1']);
    parent.sourceLevels = { 'src-1': 'read' };
    const child = agentRecord(['src-own']);
    child.id = 'researcher';
    child.name = 'Memory Researcher';
    child.level = 'delegate';
    child.parentId = parent.id;
    child.defaultModeId = null;
    const agents = built.deps.agents as MemoryAgents;
    agents.byId.set(parent.id, parent);
    agents.byId.set(child.id, child);
    const thread = threadRecord(undefined);
    thread.id = 'child-thread';
    thread.kind = 'subagent';
    thread.parentThreadId = 'thread-1';
    thread.metadata = {
      hidden: true,
      delegation: {
        parentThreadId: 'thread-1',
        parentAgentId: parent.id,
        agentId: child.id,
      },
    };
    await built.deps.threads.insert(thread);
    const prepared = await prepareTarget(built.deps, thread.id, child.id, built.cache);
    expect(prepared?.scope.sourceIds).toEqual(['src-1', 'src-own']);
    expect(prepared?.agent.sharedSourceIds).toEqual(['src-1', 'src-own']);
    expect(prepared?.agent.sourceLevels).toEqual({ 'src-1': 'read', 'src-own': 'edit' });
    expect(prepared?.runtime.sharedSources.map((source) => source.id)).toEqual([
      'src-1',
      'src-own',
    ]);
  });

  test('injects AGENTS.md from the run root by default', async () => {
    const built = build(undefined, undefined, ['src-1']);
    const root = currentBaseDir();
    writeFileSync(join(root, 'AGENTS.md'), '# House rules\nAlways run the tests.');

    const prepared = await prepareTarget(built.deps, 'thread-1', 'agent-1', built.cache, {
      environment: environment({
        anchor: { kind: 'folder', path: root },
        cwd: 'anchor',
        provenance: 'run',
      }),
    });

    expect(prepared?.contextNote).toContain('<file path="AGENTS.md">');
    expect(prepared?.contextNote).toContain('Always run the tests.');
    expect(prepared?.contextEntries).toEqual([
      { path: 'AGENTS.md', chars: '# House rules\nAlways run the tests.'.length },
    ]);
  });

  test('skips a blocked context file, leaving entries without a note', async () => {
    const built = build(undefined, undefined, ['src-1']);
    const root = currentBaseDir();
    writeFileSync(join(root, '.env'), 'SECRET=1');
    const thread = await built.deps.threads.findById('org-1', 'thread-1');
    expect(thread).toBeDefined();
    if (thread) {
      thread.policy = { version: 2, contextFiles: [{ path: '.env', enabled: true }] };
    }

    const prepared = await prepareTarget(built.deps, 'thread-1', 'agent-1', built.cache, {
      environment: environment({
        anchor: { kind: 'folder', path: root },
        cwd: 'anchor',
        provenance: 'run',
      }),
    });

    expect(prepared?.contextNote).toBeUndefined();
    expect(prepared?.contextEntries).toEqual([{ path: '.env', chars: 0, skipped: 'blocked' }]);
  });
});
