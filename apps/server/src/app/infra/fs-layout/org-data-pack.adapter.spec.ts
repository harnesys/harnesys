import { afterEach, describe, expect, test } from 'bun:test';
import { execFile } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { AppConfig } from '../../../config.schema.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  type AcquireSourcePathLockInput,
  SourcePathLockPort,
  type SourcePathLockRecord,
} from '../../domain/source/path-lock.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { teardownOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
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
  return realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-org-pack-')));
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
  afterEach(() => {
    unbindOrgTransactions();
  });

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
        adapter(layout).unpack({
          orgId: 'org-a',
          archivePath: archive,
          sources: [],
          originDataDir: '/old/data',
          originHostId: 'host-0',
        }),
      ).rejects.toMatchObject({ errorCode: 'LEGACY_BACKUP_UNSUPPORTED' });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('unpack rejects a data pack containing a symlink before extracting files', async () => {
    const home = makeHome();
    try {
      const layout = new HostFsLayoutAdapter(testConfig(home));
      const outside = join(home, 'outside');
      const stage = join(home, 'malicious-stage');
      mkdirSync(outside);
      mkdirSync(stage);
      symlinkSync(outside, join(stage, 'escape'));
      const archive = join(home, 'malicious.tgz');
      await execFileAsync('tar', ['-czf', archive, '-C', stage, '.']);
      await expect(
        adapter(layout).unpack({
          orgId: 'org-a',
          archivePath: archive,
          sources: [],
          originDataDir: '/old/data',
          originHostId: 'host-0',
        }),
      ).rejects.toBeInstanceOf(OrgBackupInvalidException);
      expect(existsSync(layout.orgDataDir('org-a'))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('pack and unpack roundtrips nested dirs, binary files, and filenames longer than 100 chars', async () => {
    const home = makeHome();
    const layout = new HostFsLayoutAdapter(testConfig(home));
    const provider = new SqlitePersistenceProvider(layout);
    try {
      const transactions = new OrgTransactionStore(provider, new RecordingLogger());
      bindOrgTransactions(transactions);
      const packAdapter = new OrgDataPackAdapter(
        layout,
        new FakeMachineConfig(),
        provider,
        new FakeLocks(),
        new RecordingLogger(),
      );

      const sourceOrgId = 'org-src';
      const restoredOrgId = 'org-dst';
      const sourceId = 'src-default';
      const now = new Date().toISOString();

      await provider.openOrg(sourceOrgId);
      const srcDataDir = layout.orgDataDir(sourceOrgId);
      const workspacePath = layout.orgWorkspaceSourcePath(sourceOrgId);
      const longSubdir = join('nested', 'a'.repeat(70), 'b'.repeat(70));
      const longFileName = `${'c'.repeat(110)}.txt`;
      const longFilePath = join(workspacePath, longSubdir, longFileName);
      mkdirSync(join(workspacePath, longSubdir), { recursive: true });
      writeFileSync(longFilePath, 'long-filename-payload');

      const binaryBytes = new Uint8Array(256);
      for (let i = 0; i < 256; i += 1) {
        binaryBytes[i] = i;
      }
      const binaryRelPath = join('assets', 'deep', 'blob.bin');
      mkdirSync(join(workspacePath, 'assets', 'deep'), { recursive: true });
      writeFileSync(join(workspacePath, binaryRelPath), binaryBytes);

      const scriptPath = join(srcDataDir, 'scripts', 'check.sh');
      mkdirSync(join(srcDataDir, 'scripts'), { recursive: true });
      writeFileSync(scriptPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

      const session = await provider.openOrg(sourceOrgId);
      await session.kysely
        .insertInto('orgs')
        .values({ id: sourceOrgId, name: 'Source Org', created_at: now, updated_at: now })
        .execute();
      await session.kysely
        .insertInto('sources')
        .values({
          id: sourceId,
          org_id: sourceOrgId,
          name: 'Workspace',
          description: null,
          distribution_json: JSON.stringify({ kind: 'host-bound', hostId: 'host-1' }),
          ui_visibility: 'org',
          managed: 1,
          is_default: 1,
          lsp_json: null,
          vcs_json: null,
          availability_json: JSON.stringify({ hostIds: ['host-1'] }),
          fingerprint_json: null,
          created_at: now,
          updated_at: now,
        })
        .execute();
      await session.kysely
        .insertInto('source_materializations')
        .values({
          source_id: sourceId,
          org_id: sourceOrgId,
          host_id: 'host-1',
          origin: 'local',
          local_path: workspacePath,
          path_key: sourcePathKey(workspacePath),
          layout_version: 2,
          operation_id: null,
          state: 'ready',
          last_error: null,
          revision: 0,
          updated_at: now,
          last_conflict_paths: '[]',
          refresh_required: 0,
        })
        .execute();

      const archiveOut = join(home, 'roundtrip.tgz');
      const packed = await packAdapter.pack(
        { orgId: sourceOrgId, includeSourceIds: new Set([sourceId]) },
        archiveOut,
      );
      expect(packed).not.toBeNull();
      expect(existsSync(archiveOut)).toBe(true);

      // Prepare target org database by copying the packed org's database rows under restoredOrgId.
      await teardownOrgSqlite(layout, sourceOrgId);
      mkdirSync(layout.orgDir(restoredOrgId), { recursive: true });
      copyFileSync(layout.orgDbPath(sourceOrgId), layout.orgDbPath(restoredOrgId));
      const dstSession = await provider.openOrg(restoredOrgId);
      await dstSession.kysely
        .updateTable('orgs')
        .set({ id: restoredOrgId })
        .where('id', '=', sourceOrgId)
        .execute();
      await dstSession.kysely
        .updateTable('sources')
        .set({ org_id: restoredOrgId })
        .where('org_id', '=', sourceOrgId)
        .execute();
      await dstSession.kysely
        .updateTable('source_materializations')
        .set({ org_id: restoredOrgId, host_id: 'host-0' })
        .where('org_id', '=', sourceOrgId)
        .execute();

      await packAdapter.unpack({
        orgId: restoredOrgId,
        archivePath: archiveOut,
        sources: packed?.sources.map((entry) => ({ ...entry, hostId: 'host-0' })) ?? [],
        originDataDir: srcDataDir,
        originHostId: 'host-0',
      });

      const restoredWorkspace = layout.orgWorkspaceSourcePath(restoredOrgId);
      expect(readFileSync(join(restoredWorkspace, longSubdir, longFileName), 'utf8')).toBe(
        'long-filename-payload',
      );
      expect(new Uint8Array(readFileSync(join(restoredWorkspace, binaryRelPath)))).toEqual(
        binaryBytes,
      );
      const restoredScript = join(layout.orgDataDir(restoredOrgId), 'scripts', 'check.sh');
      expect(readFileSync(restoredScript, 'utf8')).toBe('#!/bin/sh\nexit 0\n');
      expect(statSync(restoredScript).mode & 0o100).toBe(0o100);
    } finally {
      await teardownOrgSqlite(layout, 'org-src').catch(() => undefined);
      await teardownOrgSqlite(layout, 'org-dst').catch(() => undefined);
      rmSync(home, { recursive: true, force: true });
    }
  });
});
