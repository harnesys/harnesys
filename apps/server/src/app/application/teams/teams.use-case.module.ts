import { Module } from '@harnesys/brix';
import { AgentUseCaseModule } from '../agents/agent.use-case.module.ts';
import { DepartmentUseCaseModule } from '../departments/department.use-case.module.ts';
import { EscalationUseCaseModule } from '../escalation/escalation.use-case.module.ts';
import { IssueUseCaseModule } from '../issues/issue.use-case.module.ts';
import { BootstrapOrgTeamUseCase } from './bootstrap-org-team.use-case.ts';
import { CreateTeamFromPresetUseCase } from './create-team-from-preset.use-case.ts';
import { TeamBootstrapExecutor } from './team-bootstrap-executor.service.ts';

const useCases = [CreateTeamFromPresetUseCase, BootstrapOrgTeamUseCase, TeamBootstrapExecutor];

@Module({
  imports: [
    AgentUseCaseModule,
    DepartmentUseCaseModule,
    EscalationUseCaseModule,
    IssueUseCaseModule,
  ],
  providers: [...useCases],
  exports: [...useCases],
})
export class TeamsUseCaseModule {}
