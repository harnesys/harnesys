import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { IssueUseCaseModule } from '../issues/issue.use-case.module.ts';
import { IssueAssignmentUseCaseModule } from '../issues/issue-assignment.use-case.module.ts';
import { NotificationsUseCaseModule } from '../notifications/notifications-use-case.module.ts';
import { SetBoardWatchdogUseCase } from './board-watchdog-set.use-case.ts';
import { CreateEscalationPolicyUseCase } from './create-escalation-policy.use-case.ts';
import { DeleteEscalationPolicyUseCase } from './delete-escalation-policy.use-case.ts';
import { EscalateIssueUseCase } from './escalate-issue.use-case.ts';
import { EscalationActionService } from './escalation-action.service.ts';
import { EscalationDirectoryService } from './escalation-directory.service.ts';
import { EscalationIssueContextService } from './escalation-issue-context.service.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';
import { FireEscalationsUseCase } from './fire-escalations.use-case.ts';
import { ListEscalationEventsUseCase } from './list-escalation-events.use-case.ts';
import { ListEscalationPoliciesUseCase } from './list-escalation-policies.use-case.ts';
import { PreviewEscalationPolicyUseCase } from './preview-escalation-policy.use-case.ts';
import { UpdateEscalationPolicyUseCase } from './update-escalation-policy.use-case.ts';

const services = [
  EscalationPolicyService,
  EscalationDirectoryService,
  EscalationIssueContextService,
  EscalationTargetsService,
  EscalationActionService,
  FireEscalationsUseCase,
];
const useCases = [
  ListEscalationPoliciesUseCase,
  CreateEscalationPolicyUseCase,
  UpdateEscalationPolicyUseCase,
  DeleteEscalationPolicyUseCase,
  PreviewEscalationPolicyUseCase,
  ListEscalationEventsUseCase,
  EscalateIssueUseCase,
  SetBoardWatchdogUseCase,
];

@Module({
  imports: [
    ActorUseCaseModule,
    IssueAssignmentUseCaseModule,
    IssueUseCaseModule,
    NotificationsUseCaseModule,
  ],
  providers: [...services, ...useCases],
  exports: [...services, ...useCases],
})
export class EscalationUseCaseModule {}
