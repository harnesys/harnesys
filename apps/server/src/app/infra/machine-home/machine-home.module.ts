import { Module } from '@harnesys/brix';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgBackupArchivePort } from '../../domain/machine/org-backup-archive.port.ts';
import { OrgDataPackPort } from '../../domain/machine/org-data-pack.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { OrgBackupArchiveAdapter } from '../fs-layout/org-backup-archive.adapter.ts';
import { OrgDataPackAdapter } from '../fs-layout/org-data-pack.adapter.ts';
import { MachineConfigAdapter } from '../machine-json/machine-config.adapter.ts';
import { OrgMachineStoreAdapter } from '../machine-json/org-machine-store.adapter.ts';
import { SourcePathOwnerAdapter } from '../machine-sqlite/source-path-owner.adapter.ts';
import { NodeRepositoryAdapter } from '../org-sqlite/node-repository.adapter.ts';
import { OrgDbAdapter } from '../persistence/org-db.adapter.ts';

@Module({
  global: true,
  providers: [
    { provide: HostFsLayoutPort, useClass: HostFsLayoutAdapter },
    { provide: OrgBackupArchivePort, useClass: OrgBackupArchiveAdapter },
    { provide: OrgDataPackPort, useClass: OrgDataPackAdapter },
    { provide: MachineConfigPort, useClass: MachineConfigAdapter },
    { provide: OrgMachineStore, useClass: OrgMachineStoreAdapter },
    { provide: NodeRepository, useClass: NodeRepositoryAdapter },
    { provide: OrgDbPort, useClass: OrgDbAdapter },
    { provide: SourcePathOwnerPort, useClass: SourcePathOwnerAdapter },
  ],
  exports: [
    HostFsLayoutPort,
    OrgBackupArchivePort,
    OrgDataPackPort,
    MachineConfigPort,
    OrgMachineStore,
    NodeRepository,
    OrgDbPort,
    SourcePathOwnerPort,
  ],
})
export class MachineHomeModule {}
