import type { WorkflowSpec } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { InProcessWorkflowDefinitionEvents } from '../../../infra/workflows/definitions/in-process-workflow-definition-events.ts';
import {
  InProcessWorkflowRuntimeEvents,
  MemoryWorkflowAmendmentRepository,
  MemoryWorkflowArtifactRepository,
  MemoryWorkflowEventRepository,
  MemoryWorkflowHumanTaskRepository,
  MemoryWorkflowRunRepository,
  MemoryWorkflowStepRepository,
  MemoryWorkflowStore,
} from '../../../infra/workflows/runtime/memory/index.ts';
import { CreateWorkflowAmendmentUseCase } from '../amendments/create-workflow-amendment.use-case.ts';
import { ListWorkflowAmendmentsUseCase } from '../amendments/list-workflow-amendments.use-case.ts';
import { SaveAmendmentAsVersionUseCase } from '../amendments/save-amendment-as-version.use-case.ts';
import { ControlWorkflowRunUseCase } from '../control/control-workflow-run.use-case.ts';
import { RetryWorkflowRunUseCase } from '../control/retry-workflow-run.use-case.ts';
import { RetryWorkflowStepUseCase } from '../control/retry-workflow-step.use-case.ts';
import { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import {
  StubMemorySettings,
  StubModels,
  StubProviders,
} from '../definitions/workflow-test.model-stubs.ts';
import { ListWorkflowHumanTasksUseCase } from '../human/list-workflow-human-tasks.use-case.ts';
import { RespondWorkflowHumanTaskUseCase } from '../human/respond-workflow-human-task.use-case.ts';
import { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import { GetWorkflowAgentStepExecutionUseCase } from './get-workflow-agent-step-execution.use-case.ts';
import { GetWorkflowRunUseCase } from './get-workflow-run.use-case.ts';
import { ListWorkflowRunsUseCase } from './list-workflow-runs.use-case.ts';
import { StartIssueWorkflowRunUseCase } from './start-issue-workflow-run.use-case.ts';
import { StartWorkflowRunUseCase } from './start-workflow-run.use-case.ts';
import { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { WorkflowAuditService } from './workflow-audit.service.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';
import { WorkflowGraphRunner } from './workflow-graph-runner.ts';
import { WorkflowNodeExecutor } from './workflow-node-executor.ts';
import { WorkflowPlanLoader } from './workflow-plan-loader.ts';
import { WorkflowRunCoordinator } from './workflow-run-coordinator.ts';
import { WorkflowRunKicker } from './workflow-run-kicker.ts';
import { WorkflowRunLauncher } from './workflow-run-launcher.ts';
import { WorkflowRunSettlementService } from './workflow-run-settlement.service.ts';
import { createRuntimeActorMocks } from './workflow-runtime.actor-fakes.ts';
import {
  expressionsForTests,
  FakeAdmission,
  FakeAgentSteps,
  FakeAgents,
  FakeAudit,
  FakeDecisionSteps,
  FakeDefinitions,
  FakeScriptExecutor,
  FakeSecrets,
  FakeVersionWriter,
  FakeWaitEvents,
  fakeIssueOperations,
  ManualClock,
  MemoryArtifactStore,
  nullLogger,
  RecordingSettlementHook,
  RecordingWorkflowThreadEventPort,
  StaticSettings,
} from './workflow-runtime.fakes.ts';
import { WorkflowStepLifecycle } from './workflow-step.lifecycle.ts';

const ORG_ID = 'org-1';
const USER_ID = 'user-1';
const ACTOR_ID = 'actor-user-1';
export function createRuntimeHarness(
  options: {
    workspaces?: import('../../../domain/workflow/run/workflow-workspace.port.ts').WorkflowWorkspaceResolverPort;
  } = {},
) {
  const clock = new ManualClock();
  const logger = nullLogger();
  const store = new MemoryWorkflowStore();
  const runs = new MemoryWorkflowRunRepository(store);
  const steps = new MemoryWorkflowStepRepository(store);
  const amendments = new MemoryWorkflowAmendmentRepository(store);
  const humanTaskRepo = new MemoryWorkflowHumanTaskRepository(store);
  const artifacts = new MemoryWorkflowArtifactRepository(store);
  const eventRepo = new MemoryWorkflowEventRepository(store);
  const runtimeEvents = new InProcessWorkflowRuntimeEvents();
  const emitted: Array<Parameters<InProcessWorkflowRuntimeEvents['emit']>[0]> = [];
  runtimeEvents.subscribe((event) => emitted.push(event));
  const definitionEvents = new InProcessWorkflowDefinitionEvents();
  const definitionEmitted: Array<Parameters<InProcessWorkflowDefinitionEvents['emit']>[0]> = [];
  definitionEvents.subscribe((event) => definitionEmitted.push(event));
  const definitions = new FakeDefinitions();
  const versionWriter = new FakeVersionWriter();
  const settings = new StaticSettings();
  const threadEvents = new RecordingWorkflowThreadEventPort();
  const kicker = new WorkflowRunKicker();
  const events = new WorkflowEventLogService(eventRepo, runtimeEvents, clock);
  const agents = new FakeAgents();
  const threadRecords = new Map<string, ThreadRecord>();
  const threads = {
    findById: async (_orgId: string, id: string) => threadRecords.get(id),
  } as unknown as ThreadRepositoryPort;
  const agentEvents = new Map<string, SessionEvent[]>();
  const executor = {
    events: async (_orgId: string) => ({
      listByRun: async (runId: string) => agentEvents.get(runId) ?? [],
    }),
  } as unknown as LocalExecutorPort;
  const admission = new FakeAdmission();
  const agentSteps = new FakeAgentSteps();
  const decisionSteps = new FakeDecisionSteps();
  const scripts = new FakeScriptExecutor();
  const secrets = new FakeSecrets();
  const providers = new StubProviders();
  const models = new StubModels();
  const memorySettings = new StubMemorySettings();
  const defaultProvider = providers.add(ORG_ID, { name: 'openrouter', driver: 'openrouter' });
  models.add(ORG_ID, { providerId: defaultProvider.id, name: 'decider', kind: 'decision' });
  models.add(ORG_ID, { providerId: defaultProvider.id, name: 'org-decider', kind: 'decision' });
  const alibaba = providers.add(ORG_ID, { name: 'Alibaba', driver: 'alibaba' });
  models.add(ORG_ID, { providerId: alibaba.id, name: 'qwen-vl', kind: 'decision' });
  const waitEvents = new FakeWaitEvents();
  const expressions = expressionsForTests();
  const audit = new FakeAudit();
  const auditService = new WorkflowAuditService(audit, clock, logger);
  const artifactStore = new MemoryArtifactStore();
  const artifactService = new WorkflowArtifactService(
    artifacts,
    artifactStore,
    events,
    settings,
    clock,
  );
  const settlementHook = new RecordingSettlementHook();
  const settlement = new WorkflowRunSettlementService(
    runs,
    events,
    settlementHook,
    kicker,
    clock,
    logger,
  );
  const { actor, actorRef, actorPort, actorsResolver, sinkCalls, notifications } =
    createRuntimeActorMocks(ORG_ID, USER_ID);
  const humanTaskService = new WorkflowHumanTaskService(
    humanTaskRepo,
    runs,
    events,
    notifications,
    kicker,
    clock,
    logger,
  );
  const launcher = new WorkflowRunLauncher(
    definitions,
    runs,
    events,
    kicker,
    settings,
    clock,
    threadEvents,
    secrets,
    providers,
    models,
    memorySettings,
    logger,
  );
  const plans = new WorkflowPlanLoader(definitions, amendments);
  const canceller = new WorkflowRunCanceller(
    runs,
    steps,
    humanTaskRepo,
    agentSteps,
    scripts,
    waitEvents,
    events,
    settlement,
    clock,
    logger,
  );
  const issueOperations = fakeIssueOperations();
  const lifecycle = new WorkflowStepLifecycle({ artifacts: artifactService, audit: auditService });
  const nodeExecutor = new WorkflowNodeExecutor({
    lifecycle,
    expressions,
    agents,
    admission,
    agentSteps,
    decisionSteps,
    scripts,
    secrets,
    humanTasks: humanTaskRepo,
    humanTaskService,
    waitEvents,
    runs,
    subflowLauncher: launcher,
    issueOperations,
    notifications,
    ...(options.workspaces === undefined ? {} : { workspaces: options.workspaces }),
  });
  const graphRunner = new WorkflowGraphRunner({
    nodeExecutor,
    containerDeps: {
      expressions,
      canceller,
      ...(options.workspaces === undefined ? {} : { workspaces: options.workspaces }),
    },
  });
  const coordinator = new WorkflowRunCoordinator(
    {
      runs,
      steps,
      humanTasks: humanTaskRepo,
      humanTaskService,
      events,
      settlement,
      plans,
      settings,
      graphRunner,
      kicker,
      clock,
      canceller,
    },
    logger,
  );
  const startRun = new StartWorkflowRunUseCase(launcher, actorsResolver);
  const startIssueRun = new StartIssueWorkflowRunUseCase(launcher, actorsResolver);
  const listRuns = new ListWorkflowRunsUseCase(runs);
  const getRun = new GetWorkflowRunUseCase(runs, steps, humanTaskRepo, amendments, artifacts);
  const getAgentStepExecution = new GetWorkflowAgentStepExecutionUseCase(
    runs,
    steps,
    definitions,
    agents,
    threads,
    executor,
  );
  const controlRun = new ControlWorkflowRunUseCase(
    runs,
    canceller,
    events,
    kicker,
    actorsResolver,
    auditService,
    clock,
  );
  const retryStep = new RetryWorkflowStepUseCase(
    runs,
    steps,
    plans,
    canceller,
    events,
    kicker,
    actorsResolver,
    auditService,
    clock,
  );
  const retryRun = new RetryWorkflowRunUseCase(
    runs,
    steps,
    plans,
    retryStep,
    events,
    kicker,
    actorsResolver,
    auditService,
    clock,
  );
  const createAmendment = new CreateWorkflowAmendmentUseCase(
    runs,
    steps,
    amendments,
    definitions,
    actorsResolver,
    events,
    kicker,
    clock,
  );
  const listAmendments = new ListWorkflowAmendmentsUseCase(runs, amendments);
  const saveAmendmentAsVersion = new SaveAmendmentAsVersionUseCase(
    runs,
    amendments,
    versionWriter,
    actorsResolver,
    auditService,
    definitionEvents,
  );
  const listHumanTasks = new ListWorkflowHumanTasksUseCase(humanTaskRepo, runs, definitions);
  const respondHumanTask = new RespondWorkflowHumanTaskUseCase(
    humanTaskRepo,
    runs,
    actorsResolver,
    events,
    kicker,
    clock,
  );
  async function tick(advanceMs = 0): Promise<void> {
    if (advanceMs !== 0) {
      clock.advance(advanceMs);
    }
    const processed = await kicker.idle();
    if (processed === 0) {
      await coordinator.tickOrg(ORG_ID);
    }
    await kicker.idle();
  }
  async function driveUntil(
    predicate: () => Promise<boolean> | boolean,
    options: { maxTicks?: number; advanceMs?: number } = {},
  ): Promise<boolean> {
    const maxTicks = options.maxTicks ?? 30;
    for (let index = 0; index < maxTicks; index += 1) {
      if (await predicate()) {
        return true;
      }
      await tick(options.advanceMs ?? 0);
    }
    return await predicate();
  }
  return {
    orgId: ORG_ID,
    userId: USER_ID,
    actor,
    actorRef,
    actorsResolver,
    clock,
    logger,
    store,
    runs,
    steps,
    amendments,
    humanTaskRepo,
    artifacts,
    artifactStore,
    eventRepo,
    runtimeEvents,
    emitted,
    definitionEvents,
    definitionEmitted,
    definitions,
    versionWriter,
    settings,
    threadEvents,
    kicker,
    events,
    agents,
    threadRecords,
    threads,
    agentEvents,
    executor,
    admission,
    agentSteps,
    decisionSteps,
    scripts,
    secrets,
    providers,
    models,
    memorySettings,
    waitEvents,
    expressions,
    audit,
    artifactService,
    settlementHook,
    settlement,
    notifications,
    sinkCalls,
    humanTaskService,
    launcher,
    plans,
    canceller,
    issueOperations,
    workspaces: options.workspaces,
    coordinator,
    startRun,
    startIssueRun,
    listRuns,
    getRun,
    getAgentStepExecution,
    controlRun,
    retryStep,
    retryRun,
    createAmendment,
    listAmendments,
    saveAmendmentAsVersion,
    listHumanTasks,
    respondHumanTask,
    tick,
    driveUntil,
    registerWorkflow(
      workflowId: string,
      spec: WorkflowSpec,
      options: { versionId?: string; active?: boolean; versionNumber?: number } = {},
    ) {
      return definitions.registerWorkflow({
        orgId: ORG_ID,
        workflowId,
        spec,
        ...options,
      });
    },
    async start(
      workflowId: string,
      inputs: Record<string, unknown> = {},
      options: {
        idempotencyKey?: string;
        origin?: import('@harnesys/contracts').WorkflowRunOrigin;
        originRef?: import('@harnesys/contracts').WorkflowRunOriginRef;
        budget?: import('@harnesys/contracts').WorkflowBudget;
        versionId?: string;
        parentRunId?: string;
        parentStepPath?: string;
        confirm?: boolean;
      } = {},
    ) {
      return await launcher.launch({
        orgId: ORG_ID,
        workflowId,
        inputs,
        origin: options.origin ?? 'api',
        ...(options.originRef === undefined ? {} : { originRef: options.originRef }),
        initiator: actorRef,
        ...(options.idempotencyKey === undefined ? {} : { idempotencyKey: options.idempotencyKey }),
        ...(options.budget === undefined ? {} : { budget: options.budget }),
        ...(options.versionId === undefined ? {} : { versionId: options.versionId }),
        ...(options.parentRunId === undefined ? {} : { parentRunId: options.parentRunId }),
        ...(options.parentStepPath === undefined ? {} : { parentStepPath: options.parentStepPath }),
        confirm: options.confirm ?? true,
      });
    },
    async run(runId: string) {
      const record = await runs.find(ORG_ID, runId);
      if (record === undefined) {
        throw new Error(`run not found: ${runId}`);
      }
      return record;
    },
    async step(runId: string, pathKey: string) {
      const record = await steps.find(runId, pathKey);
      if (record === undefined) {
        throw new Error(`step not found: ${pathKey}`);
      }
      return record;
    },
    async runEvents(runId: string) {
      return await eventRepo.list(runId);
    },
    async tasks(runId: string) {
      return await humanTaskRepo.listByRun(ORG_ID, runId);
    },
    async artifactsOf(runId: string) {
      return await artifacts.listByRun(ORG_ID, runId);
    },
  };
}
export type RuntimeHarness = ReturnType<typeof createRuntimeHarness>;
