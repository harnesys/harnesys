import { Module } from '@harnesys/brix';
import { ListBackupSourcesUseCase } from './list-backup-sources.use-case.ts';
import { UpdateBackupSourcesUseCase } from './update-backup-sources.use-case.ts';

@Module({
  providers: [ListBackupSourcesUseCase, UpdateBackupSourcesUseCase],
  exports: [ListBackupSourcesUseCase, UpdateBackupSourcesUseCase],
})
export class BackupUseCaseModule {}
