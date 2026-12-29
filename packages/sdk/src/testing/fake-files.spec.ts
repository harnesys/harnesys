import { describe, expect, test } from 'bun:test';
import { defineAddon } from '../define-addon.ts';
import type { FakeHostOptions } from './fake-host.ts';
import { createFakeHost } from './fake-host.ts';
import { toolPackManifest } from './fixtures.ts';

function filesHost(overrides?: Partial<FakeHostOptions>) {
  return createFakeHost({
    definition: defineAddon({ tools: {} }),
    manifest: toolPackManifest([]),
    grants: [{ id: 'files.locate' }, { id: 'files.read' }, { id: 'files.write' }],
    ...overrides,
  });
}

describe('fake host files service', () => {
  test('files.locate workspace root round-trips with workspace-relative keys', async () => {
    const host = filesHost();
    const root = (await host.service('files.locate', { scope: 'workspace' })) as { path: string };
    expect(root.path).toBe('/fake-host/workspace');
    const data = Buffer.from('hello').toString('base64');
    await host.service('files.write', { path: 'notes/a.txt', data });
    const composed = (await host.service('files.stat', {
      path: `${root.path}/notes/a.txt`,
    })) as { path: string; size: number };
    expect(composed).toMatchObject({ path: `${root.path}/notes/a.txt`, size: 5 });
    await host.service('files.write', { path: `${root.path}/notes/b.txt`, data });
    const rel = (await host.service('files.read', { path: 'notes/b.txt' })) as {
      data: string;
      size: number;
    };
    expect(rel.size).toBe(5);
    expect(Buffer.from(rel.data, 'base64').toString()).toBe('hello');
    host.close();
  });

  test('files.locate thread scope requires a thread context', async () => {
    await expect(filesHost().service('files.locate', { scope: 'thread' })).rejects.toMatchObject({
      reason: 'invalid_params',
    });
    const host = filesHost({ threadId: 't-9' });
    const located = (await host.service('files.locate', { scope: 'thread' })) as { path: string };
    expect(located.path).toBe('/fake-host/threads/t-9');
    host.close();
  });

  test('files.read and files.write support explicit base64 and utf8 encodings', async () => {
    const host = filesHost();
    const binary = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x99]);
    await host.service('files.write', {
      path: 'bin/doc.docx',
      data: binary.toString('base64'),
      encoding: 'base64',
    });
    const binRead = (await host.service('files.read', {
      path: 'bin/doc.docx',
      encoding: 'base64',
    })) as { data: string; encoding: string };
    expect(binRead.encoding).toBe('base64');
    expect(Buffer.from(binRead.data, 'base64')).toEqual(binary);

    await host.service('files.write', {
      path: 'txt/hello.txt',
      data: 'hello utf8',
      encoding: 'utf8',
    });
    const textRead = (await host.service('files.read', {
      path: 'txt/hello.txt',
      encoding: 'utf8',
    })) as { data: string; encoding: string };
    expect(textRead.encoding).toBe('utf8');
    expect(textRead.data).toBe('hello utf8');
    host.close();
  });

  test('files.attach links an absolute file without copying it', async () => {
    const host = filesHost({ threadId: 't-9' });
    const root = (await host.service('files.locate', { scope: 'workspace' })) as { path: string };
    const path = `${root.path}/inbox/invoice.pdf`;
    await host.service('files.write', {
      path,
      data: Buffer.from('pdf').toString('base64'),
    });
    const attached = await host.service('files.attach', {
      path,
      name: 'invoice.pdf',
      mediaType: 'application/pdf',
    });
    expect(attached).toEqual({
      path,
      name: 'invoice.pdf',
      mediaType: 'application/pdf',
      kind: 'file',
      sizeBytes: 3,
      link: { source: 'project', projectId: 'workspace', path: 'inbox/invoice.pdf' },
    });
    host.close();
  });
});
