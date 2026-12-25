import type { ThreadSummary } from '@harnesys/contracts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { ThreadBroadcastNotifier } from '../../threads/thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from '../../threads/thread-summary.assembler.ts';
import { CreateWorkflowAmendmentUseCase } from '../amendments/create-workflow-amendment.use-case.ts';
import { ListWorkflowAmendmentsUseCase } from '../amendments/list-workflow-amendments.use-case.ts';
import { SaveAmendmentAsVersionUseCase } from '../amendments/save-amendment-as-version.use-case.ts';
import { WorkflowArchiveCascadeService } from '../archive/workflow-archive-cascade.service.ts';
import { ControlWorkflowRunUseCase } from '../control/control-workflow-run.use-case.ts';
import { RetryWorkflowRunUseCase } from '../control/retry-workflow-run.use-case.ts';
import { RetryWorkflowStepUseCase } from '../control/retry-workflow-step.use-case.ts';
import { SetWorkflowRunArchiveUseCase } from '../control/set-workflow-run-archive.use-case.ts';
import { ListWorkflowHumanTasksUseCase } from '../human/list-workflow-human-tasks.use-case.ts';
import { RespondWorkflowHumanTaskUseCase } from '../human/respond-workflow-human-task.use-case.ts';
import { GetWorkflowAgentStepExecutionUseCase } from './get-workflow-agent-step-execution.use-case.ts';
import { GetWorkflowLlmStepExecutionUseCase } from './get-workflow-llm-step-execution.use-case.ts';
import { GetWorkflowRunUseCase } from './get-workflow-run.use-case.ts';
import { ListWorkflowRunsUseCase } from './list-workflow-runs.use-case.ts';
import { StartIssueWorkflowRunUseCase } from './start-issue-workflow-run.use-case.ts';
import { StartWorkflowRunUseCase } from './start-workflow-run.use-case.ts';
import { WorkflowAuditService } from './workflow-audit.service.ts';
import { WorkflowGraphRunner } from './workflow-graph-runner.ts';
import { WorkflowNodeExecutor } from './workflow-node-executor.ts';
import { WorkflowRunCoordinator } from './workflow-run-coordinator.ts';
import { createRuntimeHarnessMocks } from './workflow-runtime.harness-mocks.ts';
import { WorkflowStepLifecycle } from './workflow-step.lifecycle.ts';

export interface RuntimeHarnessOptions {
  workspaces?: WorkflowWorkspaceResolverPort;
}

export function createRuntimeServices(
  orgId: string,
  userId: string,
  options: RuntimeHarnessOptions = {},
) {
  const mocks = createRuntimeHarnessMocks(orgId, userId);
  const {
    admission,
    agentSteps,
    agents,
    amendments,
    artifactService,
    artifacts,
    audit,
    canceller,
    clock,
    decisionSteps,
    llmSteps,
    definitionEvents,
    definitions,
    eventRepo,
    events,
    executor,
    expressions,
    http,
    humanTaskRepo,
    humanTaskService,
    issueOperations,
    kicker,
    launcher,
    logger,
    notifications,
    plans,
    runs,
    scripts,
    secrets,
    settings,
    settlement,
    steps,
    threads,
    tools,
    versionWriter,
    waitEvents,
    actorsResolver,
  } = mocks;
  const auditService = new WorkflowAuditService(audit, clock, logger);
  const lifecycle = new WorkflowStepLifecycle({ artifacts: artifactService, audit: auditService });
  const nodeExecutor = new WorkflowNodeExecutor({
    lifecycle,
    expressions,
    agents,
    admission,
    agentSteps,
    decisionSteps,
    llmSteps,
    scripts,
    http,
    tools,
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
  const getRun = new GetWorkflowRunUseCase(
    runs,
    steps,
    humanTaskRepo,
    amendments,
    artifacts,
    eventRepo,
  );
  const getAgentStepExecution = new GetWorkflowAgentStepExecutionUseCase(
    runs,
    steps,
    definitions,
    agents,
    threads,
    executor,
  );
  const getLlmStepExecution = new GetWorkflowLlmStepExecutionUseCase(
    runs,
    steps,
    definitions,
    eventRepo,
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
  const threadAssembler: ThreadSummaryAssembler = Object.assign(
    Object.create(ThreadSummaryAssembler.prototype),
    {
      execute: async ({
        orgId,
        thread,
      }: {
        orgId: string;
        thread: ThreadRecord;
      }): Promise<ThreadSummary> =>
        ({ id: thread.id, orgId, archivedAt: thread.archivedAt }) as ThreadSummary,
    },
  );
  const threadNotifier: ThreadBroadcastNotifier = Object.assign(
    Object.create(ThreadBroadcastNotifier.prototype),
    {
      publishSummary: async () => {},
    },
  );
  const archiveCascade = new WorkflowArchiveCascadeService(
    runs,
    threads,
    threadAssembler,
    threadNotifier,
    canceller,
    steps,
  );
  const setRunArchive = new SetWorkflowRunArchiveUseCase(
    runs,
    archiveCascade,
    events,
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
  return {
    ...mocks,
    orgId,
    userId,
    coordinator,
    startRun,
    startIssueRun,
    listRuns,
    getRun,
    getAgentStepExecution,
    getLlmStepExecution,
    controlRun,
    setRunArchive,
    archiveCascade,
    retryStep,
    retryRun,
    createAmendment,
    listAmendments,
    saveAmendmentAsVersion,
    listHumanTasks,
    respondHumanTask,
    workspaces: options.workspaces,
  };
}
