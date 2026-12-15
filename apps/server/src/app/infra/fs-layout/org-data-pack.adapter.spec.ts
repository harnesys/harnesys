import { describe, expect, test } from 'bun:test';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { AppConfig } from '../../../config.schema.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  type AcquireSourcePathLockInput,
  SourcePathLockPort,
  type SourcePathLockRecord,
} from '../../domain/source/path-lock.ts';
import { HostFsLayoutAdapter } from './host-fs-layout.adapter.ts';
import { OrgDataPackAdapter } from './org-data-pack.adapter.ts';

const execFileAsync = promisify(execFile);

function testConfig(home: string): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '', previewSubdomainPrefix: 'preview' },
    githubApp: {
      appId: '',
      privateKey: '',
      clientId: '',
      clientSecret: '',
      webhookSecret: '',
      appSlug: '',
    },
  };
}

function makeHome(): string {
  return mkdtempSync(join(tmpdir(), 'harnesys-org-pack-'));
}

class FakeMachineConfig extends MachineConfigPort {
  get(): { id: string; name: string; listen: string; token: string } {
    return { id: 'host-1', name: 'host-1', listen: '127.0.0.1:0', token: '' };
  }
  set(): void {}
}

class FakeLocks extends SourcePathLockPort {
  async acquire(input: AcquireSourcePathLockInput): Promise<SourcePathLockRecord> {
    return {
      orgId: input.orgId,
      hostId: input.hostId,
      operationId: input.operationId,
      kind: input.kind,
      sourceId: input.sourceId ?? null,
      worktreeId: input.worktreeId ?? null,
      phase: 'prepared',
      journal: [],
      acquiredAt: input.now,
      expiresAt: input.now,
    };
  }
  async find(): Promise<null> {
    return null;
  }
  async setPhase(): Promise<void> {}
  async appendJournal(): Promise<void> {}
  async renew(
    _orgId: string,
    _hostId: string,
    operationId: string,
    now: string,
  ): Promise<SourcePathLockRecord> {
    return {
      orgId: _orgId,
      hostId: _hostId,
      operationId,
      kind: 'backup',
      sourceId: null,
      worktreeId: null,
      phase: 'prepared',
      journal: [],
      acquiredAt: now,
      expiresAt: now,
    };
  }
  async release(): Promise<void> {}
  async findExpired(): Promise<[]> {
    return [];
  }
}

function adapter(layout: HostFsLayoutAdapter): OrgDataPackAdapter {
  return new OrgDataPackAdapter(layout, new FakeMachineConfig(), {} as never, new FakeLocks(), {
    warn: () => undefined,
  } as never);
}

describe('OrgDataPackAdapter', () => {
  test('pack returns null when org data dir does not exist', async () => {
    const home = makeHome();
    try {
      const instance = adapter(new HostFsLayoutAdapter(testConfig(home)));
      const out = join(home, 'out.tgz');
      expect(await instance.pack({ orgId: 'org-x', includeSourceIds: new Set() }, out)).toBeNull();
      expect(existsSync(out)).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('unpack rejects a version 1 data pack', async () => {
    const home = makeHome();
    try {
      const layout = new HostFsLayoutAdapter(testConfig(home));
      const stage = join(home, 'v1');
      mkdirSync(stage);
      writeFileSync(join(stage, 'manifest.json'), JSON.stringify({ version: 1 }));
      const archive = join(home, 'v1.tgz');
      await execFileAsync('tar', ['-czf', archive, '-C', stage, '.']);
      await expect(
        adapter(layout).unpack('org-a', archive, [], '/old/data', 'host-0'),
      ).rejects.toMatchObject({ errorCode: 'LEGACY_BACKUP_UNSUPPORTED' });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
