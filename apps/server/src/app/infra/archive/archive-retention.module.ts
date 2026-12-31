import { Module } from '@harnesys/brix';
import { PurgeArchivedUseCase } from '../../application/archive/purge-archived.use-case.ts';
import { DashboardsUseCaseModule } from '../../application/dashboards/dashboards.use-case.module.ts';
import { EvalUseCaseModule } from '../../application/eval/eval.use-case.module.ts';
import { IssueUseCaseModule } from '../../application/issues/issue.use-case.module.ts';
import { ThreadUseCaseModule } from '../../application/threads/thread.use-case.module.ts';
import { ArchiveRetentionStorePort } from '../../domain/archive/archive-retention.port.ts';
import { AddonWiringModule } from '../addons/wiring/addons-wiring.module.ts';
import { ArchiveRetentionAdapter } from './archive-retention.adapter.ts';
import { ArchiveRetentionWorker } from './archive-retention-worker.adapter.ts';

@Module({
  global: true,
  imports: [
    ThreadUseCaseModule,
    IssueUseCaseModule,
    EvalUseCaseModule,
    DashboardsUseCaseModule,
    AddonWiringModule,
  ],
  providers: [
    { provide: ArchiveRetentionStorePort, useClass: ArchiveRetentionAdapter },
    PurgeArchivedUseCase,
    ArchiveRetentionWorker,
  ],
  exports: [ArchiveRetentionStorePort, PurgeArchivedUseCase],
})
export class ArchiveRetentionModule {}
