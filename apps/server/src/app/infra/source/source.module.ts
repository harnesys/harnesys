import { Module } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceBackupSelectionPort } from '../../domain/source/source-backup-selection.port.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceOperationGrantPort } from '../../domain/source/source-operation-grant.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { RepositoryWorktreeAdapter } from '../org-sqlite/repository-worktree.adapter.ts';
import { SourceBackupSelectionAdapter } from '../org-sqlite/source-backup-selection.adapter.ts';
import { SourceOperationGrantAdapter } from '../org-sqlite/source-operation-grant.adapter.ts';
import { SourcePathLockAdapter } from '../org-sqlite/source-path-lock.adapter.ts';
import { GitDriver } from './drivers/git/git.driver.ts';
import { GitCliAdapter } from './drivers/git/vcs/git-cli.adapter.ts';
import { MaterializationEventsAdapter } from './materialization-events.adapter.ts';
import { SourceDestinationLocalAdapter } from './source-destination.local.adapter.ts';
import { SourceLocationAdapter } from './source-location.adapter.ts';
import { SourceMaterializationAdapter } from './source-materialization.adapter.ts';
import { SourcePathRegistryAdapter } from './source-path-registry.adapter.ts';
import { SourceRegistryAdapter } from './source-registry.adapter.ts';
import { SourceRegistryEventsAdapter } from './source-registry-events.adapter.ts';
import { WorktreeEventsAdapter } from './worktree-events.adapter.ts';

@Module({
  global: true,
  imports: [MachineHomeModule],
  providers: [
    { provide: SourceRegistryPort, useClass: SourceRegistryAdapter },
    { provide: SourceRegistryEventsPort, useClass: SourceRegistryEventsAdapter },
    { provide: SourceMaterializationPort, useClass: SourceMaterializationAdapter },
    { provide: MaterializationEventsPort, useClass: MaterializationEventsAdapter },
    { provide: WorktreeEventsPort, useClass: WorktreeEventsAdapter },
    { provide: SourceLocationPort, useClass: SourceLocationAdapter },
    { provide: SourceOperationGrantPort, useClass: SourceOperationGrantAdapter },
    { provide: RepositoryWorktreePort, useClass: RepositoryWorktreeAdapter },
    { provide: SourcePathLockPort, useClass: SourcePathLockAdapter },
    { provide: SourceBackupSelectionPort, useClass: SourceBackupSelectionAdapter },
    { provide: SourcePathRegistryPort, useClass: SourcePathRegistryAdapter },
    { provide: SourceDestinationPort, useClass: SourceDestinationLocalAdapter },
    { provide: SourceDriverPort, useClass: GitDriver },
    { provide: GitVcsPort, useClass: GitCliAdapter },
  ],
  exports: [
    SourceRegistryPort,
    SourceRegistryEventsPort,
    SourceMaterializationPort,
    MaterializationEventsPort,
    WorktreeEventsPort,
    SourceLocationPort,
    SourceOperationGrantPort,
    RepositoryWorktreePort,
    SourcePathLockPort,
    SourceBackupSelectionPort,
    SourcePathRegistryPort,
    SourceDestinationPort,
    SourceDriverPort,
    GitVcsPort,
  ],
})
export class SourceModule {}
