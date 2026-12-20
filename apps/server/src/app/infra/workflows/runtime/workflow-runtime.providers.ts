import type { WorkflowIssueOperations } from '@harnesys/contracts';
import type { WorkflowExpressionPort } from 'harnesys';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { NotificationService } from '../../../application/notifications/notification.service.ts';
import { CreateRepositoryWorktreeUseCase } from '../../../application/source/create-repository-worktree.use-case.ts';
import { DeleteRepositoryWorktreeUseCase } from '../../../application/source/delete-repository-worktree.use-case.ts';
import { RunCancellationService } from '../../../application/threads/run-cancellation.service.ts';
import { SendThreadRunUseCase } from '../../../application/threads/send-thread-run.use-case.ts';
import { ThreadWorkspaceService } from '../../../application/threads/thread-workspace.service.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import { IssueRepositoryPort } from '../../../domain/issue/issue-repository.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { RepositoryWorktreePort } from '../../../domain/source/repository-worktree.port.ts';
import { SourceLocationPort } from '../../../domain/source/source-location.port.ts';
import { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { WorkflowArtifactStorePort } from '../../../domain/workflow/run/workflow-artifact-store.port.ts';
import { SystemWorkflowClock, WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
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
import { InProcessWorkflowRuntimeEvents } from './memory/in-process-workflow-events.ts';
import { WorkflowRuntimeEventsPort } from '../../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowRuntimeSettingsPort } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import {
  WORKFLOW_EXPRESSION_PORT,
  WORKFLOW_ISSUE_OPERATIONS,
  WORKFLOW_NOTIFICATION_SINK,
} from '../../../domain/workflow/run/workflow-runtime.tokens.ts';
import { WorkflowScriptExecutorPort, WorkflowScriptPlacementPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { WorkflowRunKicker } from '../../../application/workflows/runs/workflow-run-kicker.ts';
import { HostFsWorkflowArtifactStore } from '../artifacts/host-fs-workflow-artifact.store.ts';
import { createWorkflowAgentStepRunner, WorkflowAgentStepRunner } from '../agent-step-runner.ts';
import { EventBusWorkflowWaitAdapter } from './event-bus-workflow-wait.adapter.ts';
import { HybridWorkflowScriptExecutor } from './local-workflow-script.executor.ts';
import { WorkflowRunSqlRepository } from './sql/workflow-run.sql.repository.ts';
import { WorkflowStepSqlRepository } from './sql/workflow-step.sql.repository.ts';
import { WorkflowAmendmentSqlRepository } from './sql/workflow-amendment.sql.repository.ts';
import { WorkflowHumanTaskSqlRepository } from './sql/workflow-human.sql.repository.ts';
import { WorkflowArtifactSqlRepository } from './sql/workflow-artifact.sql.repository.ts';
import { WorkflowEventSqlRepository } from './sql/workflow-event.sql.repository.ts';
import { WorkflowDefinitionReaderAdapter } from './workflow-definition-reader.adapter.ts';
import { WorkflowVersionWriterAdapter } from './workflow-version-writer.adapter.ts';
import { OrgSettingsWorkflowRuntimeSettings } from './org-settings.runtime-settings.adapter.ts';
import { UnavailableWorkflowIssueOperations } from './unavailable-workflow-adapters.ts';
import { WorkflowAgentStepAdapter } from './workflow-agent-step.adapter.ts';
import { createWorkflowExpressionPort } from './workflow-expression.adapter.ts';
import { WorkflowWorkspaceResolverAdapter } from './workflow-workspace.resolver.ts';

export const WORKFLOW_RUNTIME_INFRA_PROVIDERS = [
  {
    provide: WorkflowRunRepositoryPort,
    useFactory: (provider: PersistenceProvider, transactions: OrgTransactionPort) =>
      new WorkflowRunSqlRepository(provider, transactions),
    inject: [PersistenceProvider, OrgTransactionPort],
  },
  {
    provide: WorkflowStepRepositoryPort,
    useFactory: (provider: PersistenceProvider, transactions: OrgTransactionPort, orgs: OrgMachineStore) =>
      new WorkflowStepSqlRepository(provider, transactions, orgs),
    inject: [PersistenceProvider, OrgTransactionPort, OrgMachineStore],
  },
  {
    provide: WorkflowAmendmentRepositoryPort,
    useFactory: (
      provider: PersistenceProvider,
      transactions: OrgTransactionPort,
      actors: WorkflowActorRefPort,
      orgs: OrgMachineStore,
    ) => new WorkflowAmendmentSqlRepository(provider, transactions, actors, orgs),
    inject: [PersistenceProvider, OrgTransactionPort, WorkflowActorRefPort, OrgMachineStore],
  },
  {
    provide: WorkflowHumanTaskRepositoryPort,
    useFactory: (
      provider: PersistenceProvider,
      transactions: OrgTransactionPort,
      actors: WorkflowActorRefPort,
      orgs: OrgMachineStore,
    ) => new WorkflowHumanTaskSqlRepository(provider, transactions, actors, orgs),
    inject: [PersistenceProvider, OrgTransactionPort, WorkflowActorRefPort, OrgMachineStore],
  },
  {
    provide: WorkflowArtifactRepositoryPort,
    useFactory: (provider: PersistenceProvider, transactions: OrgTransactionPort, orgs: OrgMachineStore) =>
      new WorkflowArtifactSqlRepository(provider, transactions, orgs),
    inject: [PersistenceProvider, OrgTransactionPort, OrgMachineStore],
  },
  {
    provide: WorkflowEventRepositoryPort,
    useFactory: (provider: PersistenceProvider, transactions: OrgTransactionPort, orgs: OrgMachineStore) =>
      new WorkflowEventSqlRepository(provider, transactions, orgs),
    inject: [PersistenceProvider, OrgTransactionPort, OrgMachineStore],
  },
  { provide: WorkflowClockPort, useFactory: () => new SystemWorkflowClock() },
  { provide: WorkflowRuntimeEventsPort, useFactory: () => new InProcessWorkflowRuntimeEvents() },
  { provide: WorkflowRunKickPort, useFactory: () => new WorkflowRunKicker() },
  { provide: WorkflowRuntimeSettingsPort, useClass: OrgSettingsWorkflowRuntimeSettings },
  {
    provide: WorkflowDefinitionReaderPort,
    useFactory: (repository: WorkflowDefinitionRepositoryPort) =>
      new WorkflowDefinitionReaderAdapter(repository),
    inject: [WorkflowDefinitionRepositoryPort],
  },
  {
    provide: WorkflowVersionWriterPort,
    useFactory: (repository: WorkflowDefinitionRepositoryPort, validator: WorkflowSpecValidatorPort) =>
      new WorkflowVersionWriterAdapter(repository, validator),
    inject: [WorkflowDefinitionRepositoryPort, WorkflowSpecValidatorPort],
  },
  { provide: WORKFLOW_ISSUE_OPERATIONS, useFactory: (): WorkflowIssueOperations => new UnavailableWorkflowIssueOperations() },
  { provide: WorkflowIssueActorsPort, useFactory: () => new NoopWorkflowIssueActors() },
  { provide: WorkflowRunSettlementHookPort, useFactory: () => new NoopWorkflowRunSettlementHook() },
  { provide: WorkflowArtifactStorePort, useClass: HostFsWorkflowArtifactStore },
  { provide: WorkflowWaitEventPort, useClass: EventBusWorkflowWaitAdapter },
  {
    provide: WorkflowWorkspaceResolverAdapter,
    useFactory: (
      machineConfig: MachineConfigPort,
      layout: HostFsLayoutPort,
      issues: IssueRepositoryPort,
      sources: SourceRegistryPort,
      materializations: SourceMaterializationPort,
      worktrees: RepositoryWorktreePort,
      sourceLocation: SourceLocationPort,
      threadWorkspace: ThreadWorkspaceService,
      createWorktree: CreateRepositoryWorktreeUseCase,
      deleteWorktree: DeleteRepositoryWorktreeUseCase,
      nodes: NodeRepository,
      threads: ThreadRepositoryPort,
      runs: WorkflowRunRepositoryPort,
    ) =>
      new WorkflowWorkspaceResolverAdapter(
        machineConfig,
        layout,
        issues,
        sources,
        materializations,
        worktrees,
        sourceLocation,
        threadWorkspace,
        createWorktree,
        deleteWorktree,
        nodes,
        threads,
        runs,
      ),
    inject: [
      MachineConfigPort,
      HostFsLayoutPort,
      IssueRepositoryPort,
      SourceRegistryPort,
      SourceMaterializationPort,
      RepositoryWorktreePort,
      SourceLocationPort,
      ThreadWorkspaceService,
      CreateRepositoryWorktreeUseCase,
      DeleteRepositoryWorktreeUseCase,
      NodeRepository,
      ThreadRepositoryPort,
      WorkflowRunRepositoryPort,
    ],
  },
  {
    provide: WorkflowWorkspaceResolverPort,
    useFactory: (resolver: WorkflowWorkspaceResolverAdapter) => resolver,
    inject: [WorkflowWorkspaceResolverAdapter],
  },
  {
    provide: WorkflowScriptPlacementPort,
    useFactory: (resolver: WorkflowWorkspaceResolverAdapter) => resolver,
    inject: [WorkflowWorkspaceResolverAdapter],
  },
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
    useFactory: (service: NotificationService) => service,
    inject: [NotificationService],
  },
  {
    provide: WORKFLOW_EXPRESSION_PORT,
    useFactory: (): WorkflowExpressionPort => createWorkflowExpressionPort(),
  },
];
