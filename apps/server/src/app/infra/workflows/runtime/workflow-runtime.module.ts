import { Module } from '@harnesys/brix';
import type { WorkflowIssueOperations } from '@harnesys/contracts';
import type { WorkflowExpressionPort } from 'harnesys';
import { ActorUseCaseModule } from '../../../application/actors/actor.use-case.module.ts';
import { FleetUseCaseModule } from '../../../application/fleet/fleet.use-case.module.ts';
import { NotificationService } from '../../../application/notifications/notification.service.ts';
import { NotificationsUseCaseModule } from '../../../application/notifications/notifications-use-case.module.ts';
import { SourceUseCaseModule } from '../../../application/source/source.use-case.module.ts';
import { RunCancellationService } from '../../../application/threads/run-cancellation.service.ts';
import { SendThreadRunUseCase } from '../../../application/threads/send-thread-run.use-case.ts';
import { ThreadUseCaseModule } from '../../../application/threads/thread.use-case.module.ts';
import { CreateWorkflowAmendmentUseCase } from '../../../application/workflows/amendments/create-workflow-amendment.use-case.ts';
import { ListWorkflowAmendmentsUseCase } from '../../../application/workflows/amendments/list-workflow-amendments.use-case.ts';
import { SaveAmendmentAsVersionUseCase } from '../../../application/workflows/amendments/save-amendment-as-version.use-case.ts';
import { ControlWorkflowRunUseCase } from '../../../application/workflows/control/control-workflow-run.use-case.ts';
import { RetryWorkflowRunUseCase } from '../../../application/workflows/control/retry-workflow-run.use-case.ts';
import { RetryWorkflowStepUseCase } from '../../../application/workflows/control/retry-workflow-step.use-case.ts';
import { WorkflowRunCanceller } from '../../../application/workflows/control/workflow-run-canceller.ts';
import { ListWorkflowHumanTasksUseCase } from '../../../application/workflows/human/list-workflow-human-tasks.use-case.ts';
import { RespondWorkflowHumanTaskUseCase } from '../../../application/workflows/human/respond-workflow-human-task.use-case.ts';
import { WorkflowHumanTaskService } from '../../../application/workflows/human/workflow-human-task.service.ts';
import { WorkflowNotificationService } from '../../../application/workflows/notifications/workflow-notification.service.ts';
import type { WorkflowNotificationSink } from '../../../application/workflows/notifications/workflow-notification.sink.ts';
import { WorkflowRecipientResolver } from '../../../application/workflows/notifications/workflow-recipient-resolver.ts';
import { GetWorkflowAgentStepExecutionUseCase } from '../../../application/workflows/runs/get-workflow-agent-step-execution.use-case.ts';
import { GetWorkflowLlmStepExecutionUseCase } from '../../../application/workflows/runs/get-workflow-llm-step-execution.use-case.ts';
import { GetWorkflowRunUseCase } from '../../../application/workflows/runs/get-workflow-run.use-case.ts';
import { ListWorkflowRunsUseCase } from '../../../application/workflows/runs/list-workflow-runs.use-case.ts';
import { StartIssueWorkflowRunUseCase } from '../../../application/workflows/runs/start-issue-workflow-run.use-case.ts';
import { StartWorkflowRunUseCase } from '../../../application/workflows/runs/start-workflow-run.use-case.ts';
import { WorkflowActorResolver } from '../../../application/workflows/runs/workflow-actor.resolver.ts';
import { WorkflowArtifactService } from '../../../application/workflows/runs/workflow-artifact.service.ts';
import { WorkflowAuditService } from '../../../application/workflows/runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../../../application/workflows/runs/workflow-event-log.service.ts';
import { WorkflowExecutionSession } from '../../../application/workflows/runs/workflow-execution.session.ts';
import { WorkflowPlanLoader } from '../../../application/workflows/runs/workflow-plan-loader.ts';
import { WorkflowRunCoordinator } from '../../../application/workflows/runs/workflow-run-coordinator.ts';
import { WorkflowRunLauncher } from '../../../application/workflows/runs/workflow-run-launcher.ts';
import { WorkflowRunSettlementService } from '../../../application/workflows/runs/workflow-run-settlement.service.ts';
import { WorkflowRunTickerService } from '../../../application/workflows/runs/workflow-run-ticker.service.ts';
import { WorkflowThreadEventBridge } from '../../../application/workflows/runs/workflow-thread-event.bridge.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { WorkflowArtifactStorePort } from '../../../domain/workflow/run/workflow-artifact-store.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowDecisionStepPort } from '../../../domain/workflow/run/workflow-decision.port.ts';
import {
  WorkflowDefinitionReaderPort,
  WorkflowVersionWriterPort,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowEventRepositoryPort } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import {
  WorkflowHttpExecutorPort,
  WorkflowToolExecutorPort,
} from '../../../domain/workflow/run/workflow-integration.port.ts';
import { WorkflowIssueActorsPort } from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
import { WorkflowLlmStepPort } from '../../../domain/workflow/run/workflow-llm.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowRunSettlementHookPort } from '../../../domain/workflow/run/workflow-run-settlement-hook.port.ts';
import {
  WORKFLOW_EXPRESSION_PORT,
  WORKFLOW_ISSUE_OPERATIONS,
  WORKFLOW_NOTIFICATION_SINK,
} from '../../../domain/workflow/run/workflow-runtime.tokens.ts';
import { WorkflowRuntimeEventsPort } from '../../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowRuntimeSettingsPort } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import {
  WorkflowScriptExecutorPort,
  WorkflowScriptPlacementPort,
} from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowThreadEventPort } from '../../../domain/workflow/run/workflow-thread-event.port.ts';
import { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { IdentitySqliteModule } from '../../identity-sqlite/identity-sqlite.module.ts';
import { WorkflowIssueBridgeModule } from '../../issues/workflow-issue-bridge.module.ts';
import { PersistenceModule } from '../../persistence/persistence.module.ts';
import { RuntimeModule } from '../../runtime/runtime.module.ts';
import { WorkflowDefinitionsInfraModule } from '../definitions/workflow-definitions.module.ts';
import { WorkflowBoardStartAdapter } from './workflow-board-start.adapter.ts';
import { WORKFLOW_RUNTIME_FACTORY_PROVIDERS } from './workflow-runtime.factory-providers.ts';
import { WORKFLOW_RUNTIME_INFRA_PROVIDERS } from './workflow-runtime.providers.ts';
import { WorkflowTriggerStartAdapter } from './workflow-trigger-start.adapter.ts';

@Module({
  global: true,
  imports: [
    PersistenceModule,
    WorkflowDefinitionsInfraModule,
    SourceUseCaseModule,
    IdentitySqliteModule,
    ActorUseCaseModule,
    ThreadUseCaseModule,
    FleetUseCaseModule,
    NotificationsUseCaseModule,
    RuntimeModule,
    WorkflowIssueBridgeModule,
  ],
  providers: [
    ...WORKFLOW_RUNTIME_INFRA_PROVIDERS,
    WorkflowEventLogService,
    WorkflowActorResolver,
    WorkflowRunLauncher,
    WorkflowPlanLoader,
    WorkflowAuditService,
    WorkflowArtifactService,
    WorkflowRunSettlementService,
    WorkflowThreadEventBridge,
    WorkflowRunCanceller,
    WorkflowRecipientResolver,
    WorkflowNotificationService,
    WorkflowHumanTaskService,
    StartWorkflowRunUseCase,
    StartIssueWorkflowRunUseCase,
    ListWorkflowRunsUseCase,
    GetWorkflowRunUseCase,
    GetWorkflowAgentStepExecutionUseCase,
    GetWorkflowLlmStepExecutionUseCase,
    ControlWorkflowRunUseCase,
    RetryWorkflowStepUseCase,
    RetryWorkflowRunUseCase,
    CreateWorkflowAmendmentUseCase,
    ListWorkflowAmendmentsUseCase,
    SaveAmendmentAsVersionUseCase,
    ListWorkflowHumanTasksUseCase,
    RespondWorkflowHumanTaskUseCase,
    WorkflowRunTickerService,
    WorkflowBoardStartAdapter,
    WorkflowTriggerStartAdapter,
    ...WORKFLOW_RUNTIME_FACTORY_PROVIDERS,
  ],
  exports: [
    WorkflowRunRepositoryPort,
    WorkflowStepRepositoryPort,
    WorkflowAmendmentRepositoryPort,
    WorkflowHumanTaskRepositoryPort,
    WorkflowArtifactRepositoryPort,
    WorkflowEventRepositoryPort,
    WorkflowClockPort,
    WorkflowRuntimeEventsPort,
    WorkflowRunKickPort,
    WorkflowRuntimeSettingsPort,
    WorkflowDefinitionReaderPort,
    WorkflowVersionWriterPort,
    WORKFLOW_ISSUE_OPERATIONS,
    WORKFLOW_NOTIFICATION_SINK,
    WORKFLOW_EXPRESSION_PORT,
    WorkflowIssueActorsPort,
    WorkflowRunSettlementHookPort,
    WorkflowArtifactStorePort,
    WorkflowThreadEventPort,
    WorkflowWaitEventPort,
    WorkflowWorkspaceResolverPort,
    WorkflowScriptPlacementPort,
    WorkflowScriptExecutorPort,
    WorkflowHttpExecutorPort,
    WorkflowToolExecutorPort,
    WorkflowAgentStepPort,
    WorkflowDecisionStepPort,
    WorkflowLlmStepPort,
    WorkflowEventLogService,
    WorkflowActorResolver,
    WorkflowRunLauncher,
    WorkflowPlanLoader,
    WorkflowAuditService,
    WorkflowArtifactService,
    WorkflowRunSettlementService,
    WorkflowThreadEventBridge,
    WorkflowRunCanceller,
    WorkflowNotificationService,
    WorkflowHumanTaskService,
    StartWorkflowRunUseCase,
    StartIssueWorkflowRunUseCase,
    ListWorkflowRunsUseCase,
    GetWorkflowRunUseCase,
    GetWorkflowAgentStepExecutionUseCase,
    GetWorkflowLlmStepExecutionUseCase,
    ControlWorkflowRunUseCase,
    RetryWorkflowStepUseCase,
    RetryWorkflowRunUseCase,
    CreateWorkflowAmendmentUseCase,
    ListWorkflowAmendmentsUseCase,
    SaveAmendmentAsVersionUseCase,
    ListWorkflowHumanTasksUseCase,
    RespondWorkflowHumanTaskUseCase,
    WorkflowRunTickerService,
    WorkflowRunCoordinator,
    WorkflowBoardStartAdapter,
    WorkflowTriggerStartAdapter,
  ],
})
export class WorkflowRuntimeModule {}

export type {
  ActorDirectoryPort,
  NotificationService,
  OrgAudit,
  OrgMachineStore,
  RunCancellationService,
  SendThreadRunUseCase,
  ThreadMemberRepositoryPort,
  ThreadRepositoryPort,
  WorkflowExecutionSession,
  WorkflowExpressionPort,
  WorkflowIssueOperations,
  WorkflowNotificationSink,
};
