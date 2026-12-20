import { Module } from '@harnesys/brix';
import type { WorkflowIssueOperations } from '@harnesys/contracts';
import type { WorkflowExpressionPort } from 'harnesys';
import { ActorUseCaseModule } from '../../../application/actors/actor.use-case.module.ts';
import { FleetUseCaseModule } from '../../../application/fleet/fleet.use-case.module.ts';
import { NotificationsUseCaseModule } from '../../../application/notifications/notifications-use-case.module.ts';
import { NotificationService } from '../../../application/notifications/notification.service.ts';
import { ThreadUseCaseModule } from '../../../application/threads/thread.use-case.module.ts';
import { SendThreadRunUseCase } from '../../../application/threads/send-thread-run.use-case.ts';
import { RunCancellationService } from '../../../application/threads/run-cancellation.service.ts';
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
import { WorkflowRecipientResolver } from '../../../application/workflows/notifications/workflow-recipient-resolver.ts';
import type { WorkflowNotificationSink } from '../../../application/workflows/notifications/workflow-notification.sink.ts';
import { GetWorkflowRunUseCase } from '../../../application/workflows/runs/get-workflow-run.use-case.ts';
import { ListWorkflowRunsUseCase } from '../../../application/workflows/runs/list-workflow-runs.use-case.ts';
import { StartIssueWorkflowRunUseCase } from '../../../application/workflows/runs/start-issue-workflow-run.use-case.ts';
import { StartWorkflowRunUseCase } from '../../../application/workflows/runs/start-workflow-run.use-case.ts';
import { WorkflowActorResolver } from '../../../application/workflows/runs/workflow-actor.resolver.ts';
import { WorkflowArtifactService } from '../../../application/workflows/runs/workflow-artifact.service.ts';
import { WorkflowAuditService } from '../../../application/workflows/runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../../../application/workflows/runs/workflow-event-log.service.ts';
import { WorkflowExecutionSession } from '../../../application/workflows/runs/workflow-execution.session.ts';
import { WorkflowGraphRunner } from '../../../application/workflows/runs/workflow-graph-runner.ts';
import { WorkflowNodeExecutor } from '../../../application/workflows/runs/workflow-node-executor.ts';
import { WorkflowPlanLoader } from '../../../application/workflows/runs/workflow-plan-loader.ts';
import { WorkflowRunCoordinator } from '../../../application/workflows/runs/workflow-run-coordinator.ts';
import { WorkflowRunKicker } from '../../../application/workflows/runs/workflow-run-kicker.ts';
import { WorkflowRunLauncher } from '../../../application/workflows/runs/workflow-run-launcher.ts';
import { WorkflowRunSettlementService } from '../../../application/workflows/runs/workflow-run-settlement.service.ts';
import { WorkflowRunTickerService } from '../../../application/workflows/runs/workflow-run-ticker.service.ts';
import { WorkflowStepLifecycle } from '../../../application/workflows/runs/workflow-step.lifecycle.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { AgentStepAdmissionPort } from '../../../domain/fleet/agent-step-admission.port.ts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import { WorkflowScriptRunPort } from '../../../domain/fleet/workflow-script-run.port.ts';
import { MembershipRepository } from '../../../domain/identity/membership-repository.port.ts';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { WorkflowArtifactStorePort } from '../../../domain/workflow/run/workflow-artifact-store.port.ts';
import { WorkflowClockPort, SystemWorkflowClock } from '../../../domain/workflow/run/workflow-clock.port.ts';
import {
  WorkflowDefinitionReaderPort,
  WorkflowVersionWriterPort,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowEventRepositoryPort } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import {
  NoopWorkflowIssueActors,
  WorkflowIssueActorsPort,
} from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import {
  NoopWorkflowRunSettlementHook,
  WorkflowRunSettlementHookPort,
} from '../../../domain/workflow/run/workflow-run-settlement-hook.port.ts';
import { WorkflowRuntimeEventsPort } from '../../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowRuntimeSettingsPort } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import {
  WORKFLOW_EXPRESSION_PORT,
  WORKFLOW_ISSUE_OPERATIONS,
  WORKFLOW_NOTIFICATION_SINK,
} from '../../../domain/workflow/run/workflow-runtime.tokens.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowScriptExecutorPort, WorkflowScriptPlacementPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { IdentitySqliteModule } from '../../identity-sqlite/identity-sqlite.module.ts';
import { RuntimeModule } from '../../runtime/runtime.module.ts';
import { createWorkflowAgentStepRunner, WorkflowAgentStepRunner } from '../agent-step-runner.ts';
import { HostFsWorkflowArtifactStore } from '../artifacts/host-fs-workflow-artifact.store.ts';
import { EventBusWorkflowWaitAdapter } from './event-bus-workflow-wait.adapter.ts';
import { HybridWorkflowScriptExecutor } from './local-workflow-script.executor.ts';
import {
  MemoryWorkflowAmendmentRepository,
  MemoryWorkflowArtifactRepository,
  MemoryWorkflowEventRepository,
  MemoryWorkflowHumanTaskRepository,
  MemoryWorkflowRunRepository,
  MemoryWorkflowStepRepository,
  MemoryWorkflowStore,
  InProcessWorkflowRuntimeEvents,
} from './memory/index.ts';
import { OrgSettingsWorkflowRuntimeSettings } from './org-settings.runtime-settings.adapter.ts';
import {
  UnavailableWorkflowDefinitionReader,
  UnavailableWorkflowIssueOperations,
  UnavailableWorkflowVersionWriter,
} from './unavailable-workflow-adapters.ts';
import { WorkflowAgentStepAdapter } from './workflow-agent-step.adapter.ts';
import { createWorkflowExpressionPort } from './workflow-expression.adapter.ts';
import { DefaultWorkflowScriptPlacementAdapter } from './workflow-workspace.placement.ts';
import { WorkflowTriggerStartAdapter } from './workflow-trigger-start.adapter.ts';
import { WORKFLOW_RUNTIME_FACTORY_PROVIDERS } from './workflow-runtime.factory-providers.ts';

@Module({
  global: true,
  imports: [
    IdentitySqliteModule,
    ActorUseCaseModule,
    ThreadUseCaseModule,
    FleetUseCaseModule,
    NotificationsUseCaseModule,
    RuntimeModule,
  ],
  providers: [
    { provide: MemoryWorkflowStore, useFactory: () => new MemoryWorkflowStore() },
    {
      provide: WorkflowRunRepositoryPort,
      useFactory: (store: MemoryWorkflowStore) => new MemoryWorkflowRunRepository(store),
      inject: [MemoryWorkflowStore],
    },
    {
      provide: WorkflowStepRepositoryPort,
      useFactory: (store: MemoryWorkflowStore) => new MemoryWorkflowStepRepository(store),
      inject: [MemoryWorkflowStore],
    },
    {
      provide: WorkflowAmendmentRepositoryPort,
      useFactory: (store: MemoryWorkflowStore) => new MemoryWorkflowAmendmentRepository(store),
      inject: [MemoryWorkflowStore],
    },
    {
      provide: WorkflowHumanTaskRepositoryPort,
      useFactory: (store: MemoryWorkflowStore) => new MemoryWorkflowHumanTaskRepository(store),
      inject: [MemoryWorkflowStore],
    },
    {
      provide: WorkflowArtifactRepositoryPort,
      useFactory: (store: MemoryWorkflowStore) => new MemoryWorkflowArtifactRepository(store),
      inject: [MemoryWorkflowStore],
    },
    {
      provide: WorkflowEventRepositoryPort,
      useFactory: (store: MemoryWorkflowStore) => new MemoryWorkflowEventRepository(store),
      inject: [MemoryWorkflowStore],
    },
    { provide: WorkflowClockPort, useFactory: () => new SystemWorkflowClock() },
    { provide: WorkflowRuntimeEventsPort, useFactory: () => new InProcessWorkflowRuntimeEvents() },
    { provide: WorkflowRunKickPort, useFactory: () => new WorkflowRunKicker() },
    { provide: WorkflowRuntimeSettingsPort, useClass: OrgSettingsWorkflowRuntimeSettings },
    {
      provide: WorkflowDefinitionReaderPort,
      useFactory: () => new UnavailableWorkflowDefinitionReader(),
    },
    {
      provide: WorkflowVersionWriterPort,
      useFactory: () => new UnavailableWorkflowVersionWriter(),
    },
    {
      provide: WORKFLOW_ISSUE_OPERATIONS,
      useFactory: () => new UnavailableWorkflowIssueOperations(),
    },
    { provide: WorkflowIssueActorsPort, useFactory: () => new NoopWorkflowIssueActors() },
    {
      provide: WorkflowRunSettlementHookPort,
      useFactory: () => new NoopWorkflowRunSettlementHook(),
    },
    { provide: WorkflowArtifactStorePort, useClass: HostFsWorkflowArtifactStore },
    { provide: WorkflowWaitEventPort, useClass: EventBusWorkflowWaitAdapter },
    { provide: WorkflowScriptPlacementPort, useClass: DefaultWorkflowScriptPlacementAdapter },
    { provide: WorkflowScriptExecutorPort, useClass: HybridWorkflowScriptExecutor },
    {
      provide: WorkflowAgentStepRunner,
      useFactory: (
        threads: ThreadRepositoryPort,
        members: ThreadMemberRepositoryPort,
        actors: ActorDirectoryPort,
        agents: AgentRegistryPort,
        executor: LocalExecutorPort,
        sendThreadRun: SendThreadRunUseCase,
        cancelRun: RunCancellationService,
      ) =>
        createWorkflowAgentStepRunner({
          threads,
          members,
          actors,
          agents,
          executor,
          sendThreadRun,
          cancelRun,
        }),
      inject: [
        ThreadRepositoryPort,
        ThreadMemberRepositoryPort,
        ActorDirectoryPort,
        AgentRegistryPort,
        LocalExecutorPort,
        SendThreadRunUseCase,
        RunCancellationService,
      ],
    },
    { provide: WorkflowAgentStepPort, useClass: WorkflowAgentStepAdapter },
    {
      provide: WORKFLOW_NOTIFICATION_SINK,
      useFactory: (service: NotificationService): WorkflowNotificationSink => service,
      inject: [NotificationService],
    },
    {
      provide: WORKFLOW_EXPRESSION_PORT,
      useFactory: (): WorkflowExpressionPort => createWorkflowExpressionPort(),
    },
    WorkflowEventLogService,
    WorkflowActorResolver,
    WorkflowRunLauncher,
    WorkflowPlanLoader,
    WorkflowAuditService,
    WorkflowArtifactService,
    WorkflowRunSettlementService,
    WorkflowRunCanceller,
    WorkflowRecipientResolver,
    WorkflowNotificationService,
    WorkflowHumanTaskService,
    StartWorkflowRunUseCase,
    StartIssueWorkflowRunUseCase,
    ListWorkflowRunsUseCase,
    GetWorkflowRunUseCase,
    ControlWorkflowRunUseCase,
    RetryWorkflowStepUseCase,
    RetryWorkflowRunUseCase,
    CreateWorkflowAmendmentUseCase,
    ListWorkflowAmendmentsUseCase,
    SaveAmendmentAsVersionUseCase,
    ListWorkflowHumanTasksUseCase,
    RespondWorkflowHumanTaskUseCase,
    WorkflowRunTickerService,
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
    WorkflowWaitEventPort,
    WorkflowScriptPlacementPort,
    WorkflowScriptExecutorPort,
    WorkflowAgentStepPort,
    WorkflowEventLogService,
    WorkflowActorResolver,
    WorkflowRunLauncher,
    WorkflowPlanLoader,
    WorkflowAuditService,
    WorkflowArtifactService,
    WorkflowRunSettlementService,
    WorkflowRunCanceller,
    WorkflowNotificationService,
    WorkflowHumanTaskService,
    StartWorkflowRunUseCase,
    StartIssueWorkflowRunUseCase,
    ListWorkflowRunsUseCase,
    GetWorkflowRunUseCase,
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
    WorkflowTriggerStartAdapter,
  ],
})
export class WorkflowRuntimeModule {}

export type { OrgAudit, OrgMachineStore, WorkflowExecutionSession };
