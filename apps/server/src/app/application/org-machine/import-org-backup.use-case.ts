import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { MachineOrgEntry, OrgBackupFileDigest, OrgBackupManifest } from '@harnesys/contracts';
import { ORG_BACKUP_VERSION, OrgBackupManifestSchema } from '@harnesys/contracts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgBackupArchivePort } from '../../domain/machine/org-backup-archive.port.ts';
import { OrgDataPackPort } from '../../domain/machine/org-data-pack.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import {
  OrgBackupConflictException,
  OrgBackupInvalidException,
} from '../../domain/org/org.error.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import {
  ExternalPathRemapRequiredException,
  LegacyBackupUnsupportedException,
} from '../../domain/source/source-path.error.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { EnsureWorkspaceUseCase } from '../source/ensure-workspace.use-case.ts';
import { reindexVectorSourcesAfterRestore } from './reindex-restored-org.ts';

export interface ImportOrgBackupInput {
  bytes?: Uint8Array;
  archiveId?: string;
  userId: string;
  externalRemap?: Array<{ from: string; to: string }>;
}

const RESTORE_STAGING_DIR = 'restore-staging';
const ARCHIVE_ID_PATTERN = /^[a-f0-9]{64}$/;

@Injectable()
export class ImportOrgBackupUseCase {
  private readonly logger: Logger;

  constructor(
    private readonly store: OrgMachineStore,
    private readonly layout: HostFsLayoutPort,
    private readonly orgDb: OrgDbPort,
    private readonly dataPack: OrgDataPackPort,
    private readonly archive: OrgBackupArchivePort,
    private readonly profiles: ExecutionProfilePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly memberships: MembershipRepository,
    private readonly ensureWorkspace: EnsureWorkspaceUseCase,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly knowledge: KnowledgeStorePort,
    private readonly indexer: KnowledgeIndexerPort,
    private readonly storage: DeploymentStoragePort,
    private readonly orgSettings: OrgSettingsPort,
    @Inject(Logger) logger: Logger,
    private readonly pathOwners?: SourcePathOwnerPort,
  ) {
    this.logger = logger.child('org-import');
  }

  async execute(input: ImportOrgBackupInput): Promise<MachineOrgEntry> {
    const bytes = this.archiveBytes(input);
    const workDir = mkdtempSync(join(tmpdir(), 'harnesys-org-restore-'));
    let restoredOrgId: string | null = null;
    try {
      const sourceArchive = join(workDir, 'backup.tar.gz');
      writeFileSync(sourceArchive, bytes);
      const unpacked = join(workDir, 'unpacked');
      mkdirSync(unpacked);
      await this.archive.extract(sourceArchive, unpacked);
      const manifest = this.readManifest(unpacked);
      await this.assertAvailable(manifest.orgId);
      await this.verifyArchiveEntry(join(unpacked, 'org.db'), manifest.orgDb, 'org.db');
      if (manifest.data) {
        await this.verifyArchiveEntry(join(unpacked, 'data.tgz'), manifest.data, 'data.tgz');
      }
      await this.orgDb.restore(manifest.orgId, join(unpacked, 'org.db'));
      restoredOrgId = manifest.orgId;
      if (manifest.data === null) {
        throw new OrgBackupInvalidException('data.tgz is missing from the manifest');
      }
      await this.dataPack.unpack({
        orgId: manifest.orgId,
        archivePath: join(unpacked, 'data.tgz'),
        sources: manifest.sources,
        originDataDir: manifest.originDataDir,
        originHostId: manifest.originHostId,
        externalRemap: externalRemapMap(input.externalRemap),
      });
      const entry = await this.registerOrg(manifest.orgId, manifest.orgName, input.userId);
      await reindexVectorSourcesAfterRestore(manifest.orgId, {
        sources: this.sources,
        materializations: this.materializations,
        knowledge: this.knowledge,
        indexer: this.indexer,
        storage: this.storage,
        machineConfig: this.machineConfig,
        logger: this.logger,
      });
      this.removeStagedArchive(input.archiveId);
      return entry;
    } catch (error) {
      if (restoredOrgId !== null) {
        await this.discardRestored(restoredOrgId);
      }
      if (error instanceof ExternalPathRemapRequiredException && error.archiveId !== null) {
        this.stageArchive(bytes, error.archiveId);
      }
      throw error;
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  }

  private archiveBytes(input: ImportOrgBackupInput): Uint8Array {
    if (input.bytes !== undefined) {
      return input.bytes;
    }
    const archiveId = input.archiveId;
    if (archiveId === undefined || !ARCHIVE_ID_PATTERN.test(archiveId)) {
      throw new OrgBackupInvalidException(
        'a backup archive file or a staged archive id is required',
      );
    }
    const path = join(this.stagingDir(), `${archiveId}.tar.gz`);
    if (!existsSync(path)) {
      throw new OrgBackupInvalidException(
        'the staged backup archive is no longer available; upload the archive again',
      );
    }
    return readFileSync(path);
  }

  private stageArchive(bytes: Uint8Array, archiveId: string): void {
    if (!ARCHIVE_ID_PATTERN.test(archiveId)) {
      return;
    }
    mkdirSync(this.stagingDir(), { recursive: true, mode: 0o700 });
    writeFileSync(join(this.stagingDir(), `${archiveId}.tar.gz`), bytes, { mode: 0o600 });
  }

  private removeStagedArchive(archiveId: string | undefined): void {
    if (archiveId === undefined || !ARCHIVE_ID_PATTERN.test(archiveId)) {
      return;
    }
    const path = join(this.stagingDir(), `${archiveId}.tar.gz`);
    if (existsSync(path)) {
      unlinkSync(path);
    }
  }

  private stagingDir(): string {
    return join(this.layout.home(), RESTORE_STAGING_DIR);
  }

  private readManifest(unpacked: string): OrgBackupManifest {
    const manifestPath = join(unpacked, 'manifest.json');
    if (!existsSync(manifestPath)) {
      throw new OrgBackupInvalidException('manifest.json is missing');
    }
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
      throw new OrgBackupInvalidException('manifest.json is not valid JSON');
    }
    const version =
      typeof raw === 'object' && raw !== null && 'version' in raw
        ? (raw as { version?: unknown }).version
        : undefined;
    if (version !== ORG_BACKUP_VERSION) {
      throw new LegacyBackupUnsupportedException(typeof version === 'number' ? version : null);
    }
    const parsed = OrgBackupManifestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new OrgBackupInvalidException('manifest does not match the backup format');
    }
    return parsed.data;
  }

  private async assertAvailable(orgId: string): Promise<void> {
    if (this.store.get(orgId) !== undefined || (await this.orgDb.exists(orgId))) {
      throw new OrgBackupConflictException(orgId);
    }
  }

  private async verifyArchiveEntry(
    path: string,
    expected: OrgBackupFileDigest,
    label: string,
  ): Promise<void> {
    if (!existsSync(path)) {
      throw new OrgBackupInvalidException(`${label} is missing from the archive`);
    }
    if (statSync(path).size !== expected.sizeBytes) {
      throw new OrgBackupInvalidException(`${label} size does not match the manifest`);
    }
    const sha256 = await this.archive.hashFile(path);
    if (sha256 !== expected.sha256) {
      throw new OrgBackupInvalidException(`${label} checksum does not match the manifest`);
    }
  }

  private async registerOrg(orgId: string, name: string, userId: string): Promise<MachineOrgEntry> {
    await this.orgDb.bootstrapForImport(orgId, name);
    await this.orgSettings.load(orgId);
    await this.ensureWorkspace.execute(orgId);
    const host = this.machineConfig.get();
    await this.profiles.ensureLocalDefault(orgId, host.id);
    const entry: MachineOrgEntry = { orgId, name, description: '', role: 'relay' };
    this.store.upsert(entry);
    await this.memberships.upsert({
      userId,
      orgId,
      capabilities: [...ROLE_PRESETS.owner],
      updatedAt: new Date().toISOString(),
    });
    return entry;
  }

  private async discardRestored(orgId: string): Promise<void> {
    await this.orgDb.remove(orgId);
    await this.orgDb.teardown(orgId, () => {
      this.store.remove(orgId);
      this.layout.removeOrgDir(orgId);
      this.layout.removeOrgDataDir(orgId);
    });
    this.orgSettings.evict(orgId);
    await this.pathOwners?.releaseByOrg(orgId);
  }
}

function externalRemapMap(
  entries: Array<{ from: string; to: string }> | undefined,
): ReadonlyMap<string, string> | undefined {
  if (entries === undefined || entries.length === 0) {
    return undefined;
  }
  return new Map(entries.map((entry) => [entry.from, entry.to]));
}
