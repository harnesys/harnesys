import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostCallContext } from '../../../../domain/addons/host-service.ts';
import {
  type HostConfig,
  MachineConfigPort,
} from '../../../../domain/machine/machine-config.port.ts';
import { sourcePathKey } from '../../../../domain/source/source-path.ts';
import {
  type SourcePathEntry,
  SourcePathRegistryPort,
} from '../../../../domain/source/source-path-registry.port.ts';
import type { ThreadRunEvent } from '../../../../domain/thread/thread-events.port.ts';
import { ThreadEventsPort } from '../../../../domain/thread/thread-events.port.ts';
import { FakeLayout } from '../../catalog/fake-layout.ts';
import { FilesHostService } from './files-service.ts';

class RecordingThreadEvents extends ThreadEventsPort {
  readonly emits: ThreadRunEvent[] = [];
  subscribe(): () => void {
    return () => {};
  }
  emit(_orgId: string, event: ThreadRunEvent): void {
    this.emits.push(event);
  }
}

class StubMachineConfig extends MachineConfigPort {
  private host: HostConfig = {
    id: 'host-local',
    name: 'Local Host',
    listen: '127.0.0.1:47474',
    token: 'tok',
  };
  override get(): HostConfig {
    return this.host;
  }
  override set(host: HostConfig): void {
    this.host = host;
  }
}

class StubSourcePathRegistry extends SourcePathRegistryPort {
  readonly entries = new Map<string, SourcePathEntry[]>();
  override async listPaths(orgId: string): Promise<SourcePathEntry[]> {
    return this.entries.get(orgId) ?? [];
  }
  override async assertAvailable(): Promise<void> {}
}

const layout = new FakeLayout();
const events = new RecordingThreadEvents();
const sourcePaths = new StubSourcePathRegistry();
const machineConfig = new StubMachineConfig();
const service = new FilesHostService(layout, events, sourcePaths, machineConfig);
const read = service.methods.find((method) => method.name === 'files.read');
const stat = service.methods.find((method) => method.name === 'files.stat');
const write = service.methods.find((method) => method.name === 'files.write');
const locate = service.methods.find((method) => method.name === 'files.locate');

const threadId = 't-1';
const cleanupPaths: string[] = [];

afterEach(() => {
  sourcePaths.entries.clear();
  rmSync(join(layout.root, 'orgs', 'org1', 'threads', threadId), { recursive: true, force: true });
  rmSync(join(layout.root, 'orgs', 'org2'), { recursive: true, force: true });
  rmSync(layout.orgWorkspaceSourcePath('org1'), { recursive: true, force: true });
  rmSync(layout.orgWorkspaceSourcePath('org2'), { recursive: true, force: true });
  for (const dir of cleanupPaths.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function ctxWithThread(): HostCallContext {
  return {
    orgId: 'org1',
    addonId: 'addon1',
    instanceId: 'inst1',
    generation: 1,
    correlationId: 'corr-1',
    threadId,
    grants: [],
    now: () => 0,
    signal: new AbortController().signal,
  };
}

function ctxWithoutThread(): HostCallContext {
  const { threadId: _omit, ...rest } = ctxWithThread();
  void _omit;
  return rest;
}

function seedThreadFile(relative: string, content: string): string {
  const absolute = join(layout.threadDir('org1', threadId), relative);
  mkdirSync(join(absolute, '..'), { recursive: true });
  writeFileSync(absolute, content);
  return absolute;
}

function makeTempDir(prefix: string): string {
  const base = existsSync('/tmp') ? '/tmp' : tmpdir();
  const dir = mkdtempSync(join(base, prefix));
  cleanupPaths.push(dir);
  return dir;
}

describe('files service anchors', () => {
  test('locate thread returns the absolute thread dir', async () => {
    const result = (await locate?.handle(ctxWithThread(), { scope: 'thread' })) as {
      path: string;
    };
    expect(result.path).toBe(layout.threadDir('org1', threadId));
  });

  test('locate thread without a thread context is rejected', async () => {
    await expect(locate?.handle(ctxWithoutThread(), { scope: 'thread' })).rejects.toMatchObject({
      reason: 'invalid_params',
    });
  });

  test('locate workspace returns the absolute org workspace', async () => {
    const result = (await locate?.handle(ctxWithoutThread(), { scope: 'workspace' })) as {
      path: string;
    };
    expect(result.path).toBe(layout.ensureOrgWorkspaceSource('org1'));
  });

  test('reads an absolute path and echoes it resolved', async () => {
    const absolute = seedThreadFile('sandbox/photo.jpg', 'jpeg-bytes');
    const result = (await read?.handle(ctxWithThread(), { path: absolute })) as {
      data: string;
      eof: boolean;
      mediaType: string;
    };
    expect(Buffer.from(result?.data ?? '', 'base64').toString('utf8')).toBe('jpeg-bytes');
    expect(result?.eof).toBe(true);
    expect(result?.mediaType).toBe('image/jpeg');
  });

  test('stats an absolute path and echoes the absolute path', async () => {
    const absolute = seedThreadFile('attachments/a-1/flag.png', 'png');
    const result = (await stat?.handle(ctxWithThread(), { path: absolute })) as {
      path: string;
      name: string;
      mediaType: string;
      size: number;
    };
    expect(result?.path).toBe(absolute);
    expect(result?.name).toBe('flag.png');
    expect(result?.mediaType).toBe('image/png');
    expect(result?.size).toBe(3);
  });

  test('rejects an absolute path on the default blocklist', async () => {
    const secret = seedThreadFile('sandbox/id_ed25519', 'key-bytes');
    await expect(read?.handle(ctxWithThread(), { path: secret })).rejects.toMatchObject({
      reason: 'invalid_params',
    });
  });

  test('rejects paths with embedded NUL bytes', async () => {
    await expect(read?.handle(ctxWithThread(), { path: 'sandbox/a\0b' })).rejects.toMatchObject({
      reason: 'invalid_params',
    });
  });

  test('plain paths still resolve against the org workspace', async () => {
    const workspace = layout.ensureOrgWorkspaceSource('org1');
    writeFileSync(join(workspace, 'note.txt'), 'workspace');
    const result = (await read?.handle(ctxWithoutThread(), { path: 'note.txt' })) as {
      data: string;
    };
    expect(Buffer.from(result?.data ?? '', 'base64').toString('utf8')).toBe('workspace');
  });

  test('relative writes echo a workspace-relative path, absolute writes echo absolute', async () => {
    const relResult = (await write?.handle(ctxWithoutThread(), {
      path: 'out/rel.txt',
      data: Buffer.from('rel').toString('base64'),
    })) as { path: string; size: number };
    expect(relResult.path).toBe('out/rel.txt');
    expect(relResult.size).toBe(3);

    const target = join(layout.threadDir('org1', threadId), 'tool-outputs', 'spill.json');
    const absResult = (await write?.handle(ctxWithThread(), {
      path: target,
      data: Buffer.from('{}').toString('base64'),
    })) as { path: string; size: number };
    expect(absResult.path).toBe(target);
    expect(await Bun.file(target).text()).toBe('{}');
  });

  test('a write under a thread root emits files-changed for that root', async () => {
    const before = events.emits.length;
    const target = join(layout.threadDir('org1', threadId), 'sandbox', 'live.md');
    await write?.handle(ctxWithThread(), {
      path: target,
      data: Buffer.from('live').toString('base64'),
    });
    const changed = events.emits
      .slice(before)
      .flatMap((event) => (event.type === 'files-changed' ? [event] : []));
    expect(changed).toHaveLength(1);
    expect(changed[0]?.threadId).toBe(threadId);
    expect(changed[0]?.roots).toEqual(['thread']);
  });
});

describe('files service root confinement and symlink protection', () => {
  test('rejects absolute paths outside org workspace, thread dir, and registered sources', async () => {
    const outsideDir = makeTempDir('files-outside-');
    const outsideFile = join(outsideDir, 'outside.txt');
    writeFileSync(outsideFile, 'secret');

    const siblingWorkspace = layout.ensureOrgWorkspaceSource('org2');
    const siblingFile = join(siblingWorkspace, 'other.txt');
    writeFileSync(siblingFile, 'org2-secret');

    layout.ensureHome();
    writeFileSync(layout.identityDbPath(), 'identity-db');

    const otherThreadFile = join(layout.threadDir('org1', 't-other'), 'sandbox', 'note.txt');
    mkdirSync(join(otherThreadFile, '..'), { recursive: true });
    writeFileSync(otherThreadFile, 'other-thread');

    const ownThreadFile = seedThreadFile('sandbox/t1.txt', 't1-data');

    for (const target of [
      outsideFile,
      siblingFile,
      layout.identityDbPath(),
      otherThreadFile,
      '/etc/passwd',
    ]) {
      const payload = { path: target, data: Buffer.from('x').toString('base64') };
      await expect(read?.handle(ctxWithThread(), { path: target })).rejects.toMatchObject({
        reason: 'invalid_params',
      });
      await expect(write?.handle(ctxWithThread(), payload)).rejects.toMatchObject({
        reason: 'invalid_params',
      });
    }

    // Without a thread context, even org1's own threadDir is not accessible.
    await expect(read?.handle(ctxWithoutThread(), { path: ownThreadFile })).rejects.toMatchObject({
      reason: 'invalid_params',
    });
  });

  test('rejects symlinks inside workspace pointing outside or to blocked paths (read and write)', async () => {
    const workspace = layout.ensureOrgWorkspaceSource('org1');
    const outsideDir = makeTempDir('files-symlink-out-');
    const outsideFile = join(outsideDir, 'secret.txt');
    writeFileSync(outsideFile, 'outside-secret');

    const linkOutside = join(workspace, 'escape-read.txt');
    symlinkSync(outsideFile, linkOutside);

    const danglingOutside = join(workspace, 'escape-write.txt');
    symlinkSync(join(outsideDir, 'pwned.txt'), danglingOutside);

    const blockedTarget = join(workspace, 'id_ed25519');
    writeFileSync(blockedTarget, 'private-key');
    const linkToBlocked = join(workspace, 'innocent-name.txt');
    symlinkSync(blockedTarget, linkToBlocked);

    const danglingBlocked = join(workspace, 'innocent-write.txt');
    symlinkSync(join(workspace, '.env'), danglingBlocked);

    for (const path of [linkOutside, 'escape-read.txt', linkToBlocked, 'innocent-name.txt']) {
      await expect(read?.handle(ctxWithoutThread(), { path })).rejects.toMatchObject({
        reason: 'invalid_params',
      });
    }

    for (const path of [
      danglingOutside,
      'escape-write.txt',
      danglingBlocked,
      'innocent-write.txt',
    ]) {
      await expect(
        write?.handle(ctxWithoutThread(), {
          path,
          data: Buffer.from('overwrite').toString('base64'),
        }),
      ).rejects.toMatchObject({
        reason: 'invalid_params',
      });
    }
    expect(existsSync(join(outsideDir, 'pwned.txt'))).toBe(false);
    expect(existsSync(join(workspace, '.env'))).toBe(false);
  });

  test('allows legitimate absolute paths inside org workspace, threadDir, and registered org source roots', async () => {
    const workspace = layout.ensureOrgWorkspaceSource('org1');
    const wsFile = join(workspace, 'docs', 'spec.md');
    mkdirSync(join(wsFile, '..'), { recursive: true });
    writeFileSync(wsFile, 'ws-content');

    const registeredSource = makeTempDir('files-org-src-');
    const siblingPrefixDir = `${registeredSource}-evil`;
    mkdirSync(siblingPrefixDir, { recursive: true });
    cleanupPaths.push(siblingPrefixDir);
    writeFileSync(join(registeredSource, 'index.ts'), 'export const ok = 1;');
    writeFileSync(join(siblingPrefixDir, 'secret.ts'), 'nope');

    sourcePaths.entries.set('org1', [
      {
        path: registeredSource,
        pathKey: sourcePathKey(registeredSource),
        kind: 'source',
        sourceId: 'src-1',
        worktreeId: null,
        state: 'ready',
      },
    ]);

    const wsRead = (await read?.handle(ctxWithoutThread(), { path: wsFile })) as { data: string };
    expect(Buffer.from(wsRead.data, 'base64').toString('utf8')).toBe('ws-content');

    const threadFile = seedThreadFile('sandbox/ok.txt', 'thread-ok');
    const threadRead = (await read?.handle(ctxWithThread(), { path: threadFile })) as {
      data: string;
    };
    expect(Buffer.from(threadRead.data, 'base64').toString('utf8')).toBe('thread-ok');

    const srcRead = (await read?.handle(ctxWithoutThread(), {
      path: join(registeredSource, 'index.ts'),
    })) as { data: string };
    expect(Buffer.from(srcRead.data, 'base64').toString('utf8')).toBe('export const ok = 1;');

    const srcWriteTarget = join(registeredSource, 'generated', 'out.txt');
    await write?.handle(ctxWithoutThread(), {
      path: srcWriteTarget,
      data: Buffer.from('written').toString('base64'),
    });
    expect(await Bun.file(srcWriteTarget).text()).toBe('written');

    // Sibling prefix directory must still be rejected.
    await expect(
      read?.handle(ctxWithoutThread(), { path: join(siblingPrefixDir, 'secret.ts') }),
    ).rejects.toMatchObject({ reason: 'invalid_params' });
  });
});
