import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { WORKER_CONTENT_PATH } from '../../domain/content/worker-content.protocol.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { WorkerContentHandler } from './worker-content.handler.ts';

function decodeBody(result: { body: string }): Record<string, unknown> {
  return JSON.parse(Buffer.from(result.body, 'base64').toString('utf8')) as Record<string, unknown>;
}

describe('WorkerContentHandler error sanitization', () => {
  let sandbox: string;
  let layout: HostFsLayoutAdapter;
  let sourceDir: string;

  beforeEach(() => {
    sandbox = mkdtempSync(join(existsSync('/tmp') ? '/tmp' : tmpdir(), 'harnesys-worker-err-'));
    layout = new HostFsLayoutAdapter({
      harnesys: { home: join(sandbox, 'harnesys-home') },
    } as AppConfig);
    layout.ensureHome();
    layout.ensureOrgSourcesDir('org-a');
    sourceDir = join(layout.orgSourcesDir('org-a'), 'repo');
    mkdirSync(sourceDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  test('unhandled 500 errors hide err.message and stack trace while logging server-side', async () => {
    const logged: Array<{ fields: Record<string, unknown>; msg: string }> = [];
    const spyLogger: Logger = Object.assign(Object.create(Logger.prototype), {
      error: (fields: Record<string, unknown>, msg: string) => {
        logged.push({ fields, msg });
      },
    });

    const secretError = new Error('SQLITE_CANTOPEN: /var/private/internal.db');
    const handler = new WorkerContentHandler(
      Object.assign(Object.create(GitVcsPort.prototype), { probe: async () => null }),
      Object.assign(Object.create(SourceMaterializationPort.prototype), {
        find: async () => {
          throw secretError;
        },
      }),
      Object.assign(Object.create(RepositoryWorktreePort.prototype), {
        findById: async () => null,
      }),
      Object.assign(Object.create(SourceDriverPort.prototype), {
        listCheckedOutBranches: async () => [],
      }),
      Object.assign(Object.create(MachineConfigPort.prototype), {
        get: () => ({ id: 'host-1' }),
      }),
      layout,
      spyLogger,
    );

    const res = await handler.handle(
      'org-a',
      JSON.stringify({
        op: 'read',
        sourceId: 'src-a',
        sourcePath: sourceDir,
        relPath: 'hello.txt',
      }),
    );

    expect(res.status).toBe(500);
    const body = decodeBody(res);
    expect(body.statusCode).toBe(500);
    expect(body.errorCode).toBe('INTERNAL_ERROR');
    expect(body.message).toBe('Internal Server Error');
    expect(body.path).toBe(WORKER_CONTENT_PATH);
    expect(typeof body.timestamp).toBe('string');
    expect(body.details).toBeUndefined();

    const rawJson = Buffer.from(res.body, 'base64').toString('utf8');
    expect(rawJson).not.toContain('SQLITE_CANTOPEN');
    expect(rawJson).not.toContain('/var/private/internal.db');
    expect(rawJson).not.toContain('at ');

    expect(logged).toHaveLength(1);
    const entry = logged[0];
    expect(entry?.fields.err).toBe(secretError);
  });
});
