import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { ApprovalUseCaseModule } from '../approvals/approval.use-case.module.ts';
import { DepartmentUseCaseModule } from '../departments/department.use-case.module.ts';
import { IssueAssignmentUseCaseModule } from '../issues/issue-assignment.use-case.module.ts';
import { ThreadUseCaseModule } from '../threads/thread.use-case.module.ts';
import { AgentChangeApplyService } from './agent-change-apply.service.ts';
import { AgentChangeApprovalHandler } from './agent-change-approval.handler.ts';
import { AgentChangeRevertService } from './agent-change-revert.service.ts';
import { AgentDeletionService } from './agent-deletion.service.ts';
import { BackfillLegacyAgentOwnersUseCase } from './backfill-legacy-agent-owners.use-case.ts';
import { CreateAgentUseCase } from './create-agent.use-case.ts';
import { CreateAgentFromPresetUseCase } from './create-agent-from-preset.use-case.ts';
import { DeleteAgentUseCase } from './delete-agent.use-case.ts';
import { GetAgentUseCase } from './get-agent.use-case.ts';
import { GetAgentDeletionImpactUseCase } from './get-agent-deletion-impact.use-case.ts';
import { ListAgentChangesUseCase } from './list-agent-changes.use-case.ts';
import { ListAgentsUseCase } from './list-agents.use-case.ts';
import { UpdateAgentUseCase } from './update-agent.use-case.ts';

const useCases = [
  ListAgentsUseCase,
  GetAgentUseCase,
  CreateAgentUseCase,
  UpdateAgentUseCase,
  DeleteAgentUseCase,
  GetAgentDeletionImpactUseCase,
  CreateAgentFromPresetUseCase,
  BackfillLegacyAgentOwnersUseCase,
];

@Module({
  imports: [
    ActorUseCaseModule,
    ApprovalUseCaseModule,
    DepartmentUseCaseModule,
    IssueAssignmentUseCaseModule,
    ThreadUseCaseModule,
  ],
  providers: [
    AgentDeletionService,
    AgentChangeApplyService,
    AgentChangeRevertService,
    AgentChangeApprovalHandler,
    ListAgentChangesUseCase,
    ...useCases,
  ],
  exports: [
    AgentDeletionService,
    AgentChangeApplyService,
    AgentChangeRevertService,
    ListAgentChangesUseCase,
    ...useCases,
  ],
})
export class AgentUseCaseModule {}
