import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { WorkflowExpressionPort } from 'harnesys';
import { NotificationService } from '../../../application/notifications/notification.service.ts';
import { CreateRepositoryWorktreeUseCase } from '../../../application/source/create-repository-worktree.use-case.ts';
import { DeleteRepositoryWorktreeUseCase } from '../../../application/source/delete-repository-worktree.use-case.ts';
import { RunCancellationService } from '../../../application/threads/run-cancellation.service.ts';
import { SendThreadRunUseCase } from '../../../application/threads/send-thread-run.use-case.ts';
import { ThreadWorkspaceService } from '../../../application/threads/thread-workspace.service.ts';
import { WorkflowRunKicker } from '../../../application/workflows/runs/workflow-run-kicker.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import { IssueRepositoryPort } from '../../../domain/issue/issue-repository.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { ModelGateFactoryPort } from '../../../domain/model-quota/model-gate.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { RepositoryWorktreePort } from '../../../domain/source/repository-worktree.port.ts';
import { SourceLocationPort } from '../../../domain/source/source-location.port.ts';
import { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadEventsPort } from '../../../domain/thread/thread-events.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { WorkflowArtifactStorePort } from '../../../domain/workflow/run/workflow-artifact-store.port.ts';
import {
  SystemWorkflowClock,
  WorkflowClockPort,
} from '../../../domain/workflow/run/workflow-clock.port.ts';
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
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import {
  WORKFLOW_EXPRESSION_PORT,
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
import { OrgMemorySettingsStore } from '../../memory/org-memory-settings.store.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { recordModelCall } from '../../usage/record-model-call.ts';
import { costOfUsage } from '../../usage/usage-cost.ts';
import { createWorkflowAgentStepRunner, WorkflowAgentStepRunner } from '../agent-step-runner.ts';
import { HostFsWorkflowArtifactStore } from '../artifacts/host-fs-workflow-artifact.store.ts';
import { WorkflowDecisionStepAdapter } from './decision/workflow-decision.adapter.ts';
import { EventBusWorkflowWaitAdapter } from './event-bus-workflow-wait.adapter.ts';
import {
  WORKFLOW_LLM_STEP_PROVIDER,
  WorkflowLlmStepFactoryDeps,
} from './llm/workflow-llm.provider.ts';
import { LocalWorkflowHttpExecutor } from './local-workflow-http.executor.ts';
import { HybridWorkflowScriptExecutor } from './local-workflow-script.executor.ts';
import { LocalWorkflowThreadEventAdapter } from './local-workflow-thread-event.adapter.ts';
import { LocalWorkflowToolExecutor } from './local-workflow-tool.executor.ts';
import { InProcessWorkflowRuntimeEvents } from './memory/in-process-workflow-events.ts';
import { OrgSettingsWorkflowRuntimeSettings } from './org-settings.runtime-settings.adapter.ts';
import { WorkflowAmendmentSqlRepository } from './sql/workflow-amendment.sql.repository.ts';
import { WorkflowArtifactSqlRepository } from './sql/workflow-artifact.sql.repository.ts';
import { WorkflowEventSqlRepository } from './sql/workflow-event.sql.repository.ts';
import { WorkflowHumanTaskSqlRepository } from './sql/workflow-human.sql.repository.ts';
import { WorkflowRunSqlRepository } from './sql/workflow-run.sql.repository.ts';
import { WorkflowStepSqlRepository } from './sql/workflow-step.sql.repository.ts';
import { WorkflowAgentStepAdapter } from './workflow-agent-step.adapter.ts';
import { WorkflowDefinitionReaderAdapter } from './workflow-definition-reader.adapter.ts';
import { createWorkflowExpressionPort } from './workflow-expression.adapter.ts';
import { WorkflowVersionWriterAdapter } from './workflow-version-writer.adapter.ts';
import { WorkflowWorkspaceResolverAdapter } from './workflow-workspace.resolver.ts';

@Injectable()
class WorkflowWorkspaceResolverFactoryDeps {
  constructor(
    readonly machineConfig: MachineConfigPort,
    readonly layout: HostFsLayoutPort,
    readonly issues: IssueRepositoryPort,
    readonly sources: SourceRegistryPort,
    readonly materializations: SourceMaterializationPort,
    readonly worktrees: RepositoryWorktreePort,
    readonly sourceLocation: SourceLocationPort,
    readonly threadWorkspace: ThreadWorkspaceService,
    readonly createWorktree: CreateRepositoryWorktreeUseCase,
    readonly deleteWorktree: DeleteRepositoryWorktreeUseCase,
    readonly nodes: NodeRepository,
    readonly threads: ThreadRepositoryPort,
    readonly runs: WorkflowRunRepositoryPort,
  ) {}
}

@Injectable()
class WorkflowAgentStepRunnerFactoryDeps {
  constructor(
    readonly threads: ThreadRepositoryPort,
    readonly members: ThreadMemberRepositoryPort,
    readonly actors: ActorDirectoryPort,
    readonly agents: AgentRegistryPort,
    readonly executor: LocalExecutorPort,
    readonly sendThreadRun: SendThreadRunUseCase,
    readonly cancelRun: RunCancellationService,
  ) {}
}

@Injectable()
class WorkflowDecisionStepFactoryDeps {
  constructor(
    readonly providers: LlmProviderPort,
    readonly models: LlmModelPort,
    readonly secrets: SecretStorePort,
    readonly persistence: PersistenceProvider,
    readonly gateFactory: ModelGateFactoryPort,
    @Inject(Logger) readonly logger: Logger,
  ) {}
}

export const WORKFLOW_RUNTIME_INFRA_PROVIDERS = [
  {
    provide: WorkflowRunRepositoryPort,
    useFactory: (provider: PersistenceProvider, transactions: OrgTransactionPort) =>
      new WorkflowRunSqlRepository(provider, transactions),
    inject: [PersistenceProvider, OrgTransactionPort],
  },
  {
    provide: WorkflowStepRepositoryPort,
    useFactory: (
      provider: PersistenceProvider,
      transactions: OrgTransactionPort,
      orgs: OrgMachineStore,
    ) => new WorkflowStepSqlRepository(provider, transactions, orgs),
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
    useFactory: (
      provider: PersistenceProvider,
      transactions: OrgTransactionPort,
      orgs: OrgMachineStore,
    ) => new WorkflowArtifactSqlRepository(provider, transactions, orgs),
    inject: [PersistenceProvider, OrgTransactionPort, OrgMachineStore],
  },
  {
    provide: WorkflowEventRepositoryPort,
    useFactory: (
      provider: PersistenceProvider,
      transactions: OrgTransactionPort,
      orgs: OrgMachineStore,
    ) => new WorkflowEventSqlRepository(provider, transactions, orgs),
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
    useFactory: (
      repository: WorkflowDefinitionRepositoryPort,
      validator: WorkflowSpecValidatorPort,
    ) => new WorkflowVersionWriterAdapter(repository, validator),
    inject: [WorkflowDefinitionRepositoryPort, WorkflowSpecValidatorPort],
  },
  { provide: WorkflowArtifactStorePort, useClass: HostFsWorkflowArtifactStore },
  {
    provide: WorkflowThreadEventPort,
    useFactory: (
      threads: ThreadRepositoryPort,
      transactions: OrgTransactionPort,
      persistence: PersistenceProvider,
      threadEvents: ThreadEventsPort,
      executor: LocalExecutorPort,
    ) =>
      new LocalWorkflowThreadEventAdapter(
        threads,
        transactions,
        persistence,
        threadEvents,
        executor,
      ),
    inject: [
      ThreadRepositoryPort,
      OrgTransactionPort,
      PersistenceProvider,
      ThreadEventsPort,
      LocalExecutorPort,
    ],
  },
  { provide: WorkflowWaitEventPort, useClass: EventBusWorkflowWaitAdapter },
  WorkflowWorkspaceResolverFactoryDeps,
  {
    provide: WorkflowWorkspaceResolverAdapter,
    useFactory: (deps: WorkflowWorkspaceResolverFactoryDeps) =>
      new WorkflowWorkspaceResolverAdapter(
        deps.machineConfig,
        deps.layout,
        deps.issues,
        deps.sources,
        deps.materializations,
        deps.worktrees,
        deps.sourceLocation,
        deps.threadWorkspace,
        deps.createWorktree,
        deps.deleteWorktree,
        deps.nodes,
        deps.threads,
        deps.runs,
      ),
    inject: [WorkflowWorkspaceResolverFactoryDeps],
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
    provide: WorkflowHttpExecutorPort,
    useFactory: () => new LocalWorkflowHttpExecutor(),
  },
  {
    provide: WorkflowToolExecutorPort,
    useFactory: (executor: LocalExecutorPort) => new LocalWorkflowToolExecutor(executor),
    inject: [LocalExecutorPort],
  },
  WorkflowAgentStepRunnerFactoryDeps,
  {
    provide: WorkflowAgentStepRunner,
    useFactory: (deps: WorkflowAgentStepRunnerFactoryDeps) =>
      createWorkflowAgentStepRunner({
        threads: deps.threads,
        members: deps.members,
        actors: deps.actors,
        agents: deps.agents,
        executor: deps.executor,
        sendThreadRun: deps.sendThreadRun,
        cancelRun: deps.cancelRun,
      }),
    inject: [WorkflowAgentStepRunnerFactoryDeps],
  },
  { provide: WorkflowAgentStepPort, useClass: WorkflowAgentStepAdapter },
  WorkflowDecisionStepFactoryDeps,
  {
    provide: WorkflowDecisionStepPort,
    useFactory: (deps: WorkflowDecisionStepFactoryDeps) => {
      const settings = new OrgMemorySettingsStore(deps.persistence);
      return new WorkflowDecisionStepAdapter({
        providers: deps.providers,
        models: deps.models,
        secrets: deps.secrets,
        gateFactory: deps.gateFactory,
        decisionModelId: (orgId) => settings.decisionModelId(orgId),
        record: (orgId, entry) =>
          recordModelCall({ provider: deps.persistence, logger: deps.logger }, orgId, entry),
        resolveCost: async (orgId, input) => {
          try {
            const session = await deps.persistence.openOrg(orgId);
            return await costOfUsage(session.kyselyReader, { orgId, ...input });
          } catch {
            return { costUsd: 0, pricingSource: 'none', providerCostUsd: null, prices: null };
          }
        },
      });
    },
    inject: [WorkflowDecisionStepFactoryDeps],
  },
  WorkflowLlmStepFactoryDeps,
  WORKFLOW_LLM_STEP_PROVIDER,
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
