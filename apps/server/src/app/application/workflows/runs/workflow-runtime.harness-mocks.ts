import type { SessionEvent } from 'harnesys';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import type { WorkflowDefinitionEvent } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import type { WorkflowRuntimeEvent } from '../../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import {
  StubMemorySettings,
  StubModels,
  StubProviders,
} from '../definitions/workflow-test.model-stubs.ts';
import { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';
import { WorkflowPlanLoader } from './workflow-plan-loader.ts';
import { WorkflowRunKicker } from './workflow-run-kicker.ts';
import { WorkflowRunLauncher } from './workflow-run-launcher.ts';
import { WorkflowRunSettlementService } from './workflow-run-settlement.service.ts';
import { createRuntimeActorMocks } from './workflow-runtime.actor-fakes.ts';
import { FakeLocalExecutor, FakeThreadRepository } from './workflow-runtime.environment-fakes.ts';
import {
  expressionsForTests,
  FakeAdmission,
  FakeAgentSteps,
  FakeAgents,
  FakeAudit,
  FakeDecisionSteps,
  FakeDefinitions,
  FakeHttpExecutor,
  FakeLlmSteps,
  FakeScriptExecutor,
  FakeSecrets,
  FakeToolExecutor,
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
import {
  MemoryWorkflowAmendmentRepository,
  MemoryWorkflowArtifactRepository,
  MemoryWorkflowHumanTaskRepository,
} from './workflow-runtime.memory-aux.ts';
import { MemoryWorkflowRunRepository } from './workflow-runtime.memory-run.ts';
import { MemoryWorkflowStepRepository } from './workflow-runtime.memory-step.ts';
import {
  InProcessWorkflowDefinitionEvents,
  InProcessWorkflowRuntimeEvents,
  MemoryWorkflowEventRepository,
  MemoryWorkflowStore,
} from './workflow-runtime.memory-store.ts';
import { WorkflowThreadEventBridge } from './workflow-thread-event.bridge.ts';

export function createRuntimeHarnessMocks(orgId: string, userId: string) {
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
  const emitted: WorkflowRuntimeEvent[] = [];
  runtimeEvents.subscribe((event) => emitted.push(event));
  const threadEvents = new RecordingWorkflowThreadEventPort();
  const threadEventBridge = new WorkflowThreadEventBridge(runtimeEvents, threadEvents, logger);
  threadEventBridge.onModuleInit();
  const definitionEvents = new InProcessWorkflowDefinitionEvents();
  const definitionEmitted: WorkflowDefinitionEvent[] = [];
  definitionEvents.subscribe((event) => definitionEmitted.push(event));
  const definitions = new FakeDefinitions();
  const versionWriter = new FakeVersionWriter();
  const settings = new StaticSettings();
  const kicker = new WorkflowRunKicker();
  const events = new WorkflowEventLogService(eventRepo, runtimeEvents, clock);
  const agents = new FakeAgents();
  const threadRecords = new Map<string, ThreadRecord>();
  const threads = new FakeThreadRepository(threadRecords);
  const agentEvents = new Map<string, SessionEvent[]>();
  const executor = new FakeLocalExecutor(agentEvents);
  const admission = new FakeAdmission();
  const agentSteps = new FakeAgentSteps();
  const decisionSteps = new FakeDecisionSteps();
  const llmSteps = new FakeLlmSteps();
  const scripts = new FakeScriptExecutor();
  const http = new FakeHttpExecutor();
  const tools = new FakeToolExecutor();
  const secrets = new FakeSecrets();
  const providers = new StubProviders();
  const models = new StubModels();
  const memorySettings = new StubMemorySettings();
  const defaultProvider = providers.add(orgId, { name: 'openrouter', driver: 'openrouter' });
  models.add(orgId, { providerId: defaultProvider.id, name: 'decider', kind: 'decision' });
  models.add(orgId, { providerId: defaultProvider.id, name: 'chatty', kind: 'chat' });
  models.add(orgId, { providerId: defaultProvider.id, name: 'org-decider', kind: 'decision' });
  const alibaba = providers.add(orgId, { name: 'Alibaba', driver: 'alibaba' });
  models.add(orgId, { providerId: alibaba.id, name: 'qwen-vl', kind: 'decision' });
  const waitEvents = new FakeWaitEvents();
  const expressions = expressionsForTests();
  const audit = new FakeAudit();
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
  const { actor, actorRef, actorsResolver, sinkCalls, notifications } = createRuntimeActorMocks(
    orgId,
    userId,
  );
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
    secrets,
    providers,
    models,
    memorySettings,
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
  return {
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
    llmSteps,
    scripts,
    http,
    tools,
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
    actor,
    actorRef,
    actorsResolver,
    notifications,
    sinkCalls,
    humanTaskService,
    launcher,
    plans,
    canceller,
    issueOperations,
  };
}
