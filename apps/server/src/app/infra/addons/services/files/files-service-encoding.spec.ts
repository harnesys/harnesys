import { afterEach, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import type { HostCallContext } from '../../../../domain/addons/host-service.ts';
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

const layout = new FakeLayout();
const service = new FilesHostService(layout, new NoopThreadEvents());
const read = service.methods.find((method) => method.name === 'files.read');
const write = service.methods.find((method) => method.name === 'files.write');

const ctx: HostCallContext = {
  orgId: 'org-enc',
  addonId: 'harnesys.documents',
  instanceId: 'inst-1',
  generation: 1,
  correlationId: 'corr-enc',
  grants: [],
  now: () => 0,
  signal: new AbortController().signal,
};

afterEach(() => {
  rmSync(layout.orgWorkspaceSourcePath('org-enc'), { recursive: true, force: true });
});

describe('FilesHostService encoding support', () => {
  test('round-trips arbitrary binary bytes with encoding: base64 and preserves default base64', async () => {
    const binaryBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x42]);
    await write?.handle(ctx, {
      path: 'docs/sample.docx',
      data: binaryBytes.toString('base64'),
      encoding: 'base64',
    });
    const readExplicit = (await read?.handle(ctx, {
      path: 'docs/sample.docx',
      encoding: 'base64',
    })) as { data: string; encoding: string; size: number };
    expect(readExplicit.encoding).toBe('base64');
    expect(readExplicit.size).toBe(binaryBytes.length);
    expect(Buffer.from(readExplicit.data, 'base64')).toEqual(binaryBytes);

    const readDefault = (await read?.handle(ctx, {
      path: 'docs/sample.docx',
    })) as { data: string; encoding: string };
    expect(readDefault.encoding).toBe('base64');
    expect(Buffer.from(readDefault.data, 'base64')).toEqual(binaryBytes);
  });

  test('round-trips UTF-8 text when encoding: utf8 is passed', async () => {
    await write?.handle(ctx, {
      path: 'docs/note.txt',
      data: 'Hello UTF-8 — résumé',
      encoding: 'utf8',
    });
    const readUtf8 = (await read?.handle(ctx, {
      path: 'docs/note.txt',
      encoding: 'utf8',
    })) as { data: string; encoding: string };
    expect(readUtf8.encoding).toBe('utf8');
    expect(readUtf8.data).toBe('Hello UTF-8 — résumé');
  });
});
