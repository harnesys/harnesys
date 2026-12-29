import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostCallContext } from '../../../../domain/addons/host-service.ts';
import {
  type HostConfig,
  MachineConfigPort,
} from '../../../../domain/machine/machine-config.port.ts';
import type { SourcePathEntry } from '../../../../domain/source/source-path-registry.port.ts';
import { SourcePathRegistryPort } from '../../../../domain/source/source-path-registry.port.ts';
import type { ThreadRunEvent } from '../../../../domain/thread/thread-events.port.ts';
import { ThreadEventsPort } from '../../../../domain/thread/thread-events.port.ts';
import { FakeLayout } from '../../catalog/fake-layout.ts';
import { FilesHostService } from './files-service.ts';

class NoopThreadEvents extends ThreadEventsPort {
  subscribe(): () => void {
    return () => {};
  }
  emit(_orgId: string, _event: ThreadRunEvent): void {}
}

class StubMachineConfig extends MachineConfigPort {
  override get(): HostConfig {
    return { id: 'host-local', name: 'Local', listen: '127.0.0.1:1', token: 'tok' };
  }
  override set(_host: HostConfig): void {}
}

class StubSources extends SourcePathRegistryPort {
  entries: SourcePathEntry[] = [];
  override async listPaths(): Promise<SourcePathEntry[]> {
    return this.entries;
  }
  override async assertAvailable(): Promise<void> {}
}

const layout = new FakeLayout();
const sources = new StubSources();
const service = new FilesHostService(
  layout,
  new NoopThreadEvents(),
  sources,
  new StubMachineConfig(),
);
const attach = service.methods.find((method) => method.name === 'files.attach');
const threadId = 't-attach';
const cleanup: string[] = [];

const ctx: HostCallContext = {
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

afterEach(() => {
  sources.entries = [];
  rmSync(join(layout.root, 'orgs', 'org1', 'threads', threadId), { recursive: true, force: true });
  for (const dir of cleanup.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function seed(dir: string, name: string, content: string): string {
  mkdirSync(dir, { recursive: true });
  const absolute = join(dir, name);
  writeFileSync(absolute, content);
  return absolute;
}

describe('files.attach', () => {
  test('links a file inside a connected source without copying it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gmail-link-'));
    cleanup.push(root);
    const absolute = seed(join(root, 'inbox'), 'invoice.pdf', 'pdf-bytes');
    sources.entries = [
      {
        path: root,
        pathKey: 'root',
        kind: 'source',
        sourceId: 'src-app',
        worktreeId: null,
        state: 'ready',
      },
    ];
    const result = await attach?.handle(ctx, {
      path: absolute,
      name: 'invoice.pdf',
      mediaType: 'application/pdf',
    });
    expect(result).toEqual({
      path: absolute,
      name: 'invoice.pdf',
      mediaType: 'application/pdf',
      kind: 'file',
      sizeBytes: Buffer.byteLength('pdf-bytes'),
      link: { source: 'project', projectId: 'src-app', path: 'inbox/invoice.pdf' },
    });
  });

  test('links a file inside the thread directory', async () => {
    const absolute = seed(join(layout.threadDir('org1', threadId), 'notes'), 'a.txt', 'hi');
    const result = await attach?.handle(ctx, { path: absolute, mediaType: 'text/plain' });
    expect(result).toMatchObject({
      link: { source: 'thread', threadId, path: 'notes/a.txt' },
    });
  });

  test('rejects a file that is not in the thread directory or a connected source', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gmail-outside-'));
    cleanup.push(root);
    const absolute = seed(root, 'loose.pdf', 'x');
    await expect(attach?.handle(ctx, { path: absolute })).rejects.toMatchObject({
      reason: 'invalid_params',
    });
  });

  test('rejects a relative path and a call with no thread', async () => {
    await expect(attach?.handle(ctx, { path: 'inbox/invoice.pdf' })).rejects.toMatchObject({
      reason: 'invalid_params',
    });
    const { threadId: _omit, ...withoutThread } = ctx;
    void _omit;
    await expect(attach?.handle(withoutThread, { path: '/tmp/invoice.pdf' })).rejects.toMatchObject(
      {
        reason: 'invalid_params',
      },
    );
  });
});
