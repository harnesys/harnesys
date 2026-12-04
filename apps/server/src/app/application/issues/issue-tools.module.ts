import { Module } from '@harnesys/brix';
import { EscalationUseCaseModule } from '../escalation/escalation.use-case.module.ts';
import { SourceUseCaseModule } from '../source/source.use-case.module.ts';
import { IssueUseCaseModule } from './issue.use-case.module.ts';
import { IssueToolsProvider } from './issue-tools.provider.ts';

@Module({
  imports: [IssueUseCaseModule, EscalationUseCaseModule, SourceUseCaseModule],
  providers: [IssueToolsProvider],
})
export class IssueToolsModule {}
