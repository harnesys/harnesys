import { Module } from '@harnesys/brix';
import { IssueUseCaseModule } from '../../application/issues/issue.use-case.module.ts';
import { IssueReconcilerPort } from '../../domain/issue/issue-reconciler.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { IssueReconcilerAdapter } from './issue-reconciler.adapter.ts';

@Module({
  global: true,
  imports: [IssueUseCaseModule, MachineHomeModule],
  providers: [{ provide: IssueReconcilerPort, useClass: IssueReconcilerAdapter }],
  exports: [IssueReconcilerPort],
})
export class IssueReconcilerModule {}
