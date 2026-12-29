import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { WorkflowIssueOperations } from '@harnesys/contracts';
import type { WorkflowExpressionPort } from 'harnesys';
import { WorkflowRunCanceller } from '../../../application/workflows/control/workflow-run-canceller.ts';
import { WorkflowHumanTaskService } from '../../../application/workflows/human/workflow-human-task.service.ts';
import { WorkflowNotificationService } from '../../../application/workflows/notifications/workflow-notification.service.ts';
import { WorkflowArtifactService } from '../../../application/workflows/runs/workflow-artifact.service.ts';
import { WorkflowAuditService } from '../../../application/workflows/runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../../../application/workflows/runs/workflow-event-log.service.ts';
import { WorkflowGraphRunner } from '../../../application/workflows/runs/workflow-graph-runner.ts';
import { WorkflowNodeExecutor } from '../../../application/workflows/runs/workflow-node-executor.ts';
import { WorkflowPlanLoader } from '../../../application/workflows/runs/workflow-plan-loader.ts';
import { WorkflowRunCoordinator } from '../../../application/workflows/runs/workflow-run-coordinator.ts';
import { WorkflowRunLauncher } from '../../../application/workflows/runs/workflow-run-launcher.ts';
import { WorkflowRunSettlementService } from '../../../application/workflows/runs/workflow-run-settlement.service.ts';
import { WorkflowStepLifecycle } from '../../../application/workflows/runs/workflow-step.lifecycle.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { AgentStepAdmissionPort } from '../../../domain/fleet/agent-step-admission.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowDecisionStepPort } from '../../../domain/workflow/run/workflow-decision.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import {
  WorkflowHttpExecutorPort,
  WorkflowToolExecutorPort,
} from '../../../domain/workflow/run/workflow-integration.port.ts';
import { WorkflowLlmStepPort } from '../../../domain/workflow/run/workflow-llm.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import {
  WORKFLOW_EXPRESSION_PORT,
  WORKFLOW_ISSUE_OPERATIONS,
} from '../../../domain/workflow/run/workflow-runtime.tokens.ts';
import { WorkflowRuntimeSettingsPort } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import { WorkflowScriptExecutorPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';

@Injectable()
class WorkflowNodeExecutorFactoryDeps {
  constructor(
    readonly lifecycle: WorkflowStepLifecycle,
    @Inject(WORKFLOW_EXPRESSION_PORT) readonly expressions: WorkflowExpressionPort,
    readonly agents: AgentRegistryPort,
    readonly admission: AgentStepAdmissionPort,
    readonly agentSteps: WorkflowAgentStepPort,
    readonly decisionSteps: WorkflowDecisionStepPort,
    readonly llmSteps: WorkflowLlmStepPort,
    readonly scripts: WorkflowScriptExecutorPort,
    readonly http: WorkflowHttpExecutorPort,
    readonly tools: WorkflowToolExecutorPort,
    readonly secrets: SecretStorePort,
    readonly humanTasks: WorkflowHumanTaskRepositoryPort,
    readonly humanTaskService: WorkflowHumanTaskService,
    readonly waitEvents: WorkflowWaitEventPort,
    readonly runs: WorkflowRunRepositoryPort,
    readonly subflowLauncher: WorkflowRunLauncher,
    @Inject(WORKFLOW_ISSUE_OPERATIONS) readonly issueOperations: WorkflowIssueOperations,
    readonly notifications: WorkflowNotificationService,
    readonly workspaces: WorkflowWorkspaceResolverPort,
  ) {}
}

@Injectable()
class WorkflowRunCoordinatorFactoryDeps {
  constructor(
    readonly runs: WorkflowRunRepositoryPort,
    readonly steps: WorkflowStepRepositoryPort,
    readonly humanTasks: WorkflowHumanTaskRepositoryPort,
    readonly humanTaskService: WorkflowHumanTaskService,
    readonly events: WorkflowEventLogService,
    readonly settlement: WorkflowRunSettlementService,
    readonly plans: WorkflowPlanLoader,
    readonly settings: WorkflowRuntimeSettingsPort,
    readonly graphRunner: WorkflowGraphRunner,
    readonly kicker: WorkflowRunKickPort,
    readonly clock: WorkflowClockPort,
    readonly canceller: WorkflowRunCanceller,
    @Inject(Logger) readonly logger: Logger,
  ) {}
}

export const WORKFLOW_RUNTIME_FACTORY_PROVIDERS = [
  {
    provide: WorkflowStepLifecycle,
    useFactory: (artifacts: WorkflowArtifactService, audit: WorkflowAuditService) =>
      new WorkflowStepLifecycle({ artifacts, audit }),
    inject: [WorkflowArtifactService, WorkflowAuditService],
  },
  WorkflowNodeExecutorFactoryDeps,
  {
    provide: WorkflowNodeExecutor,
    useFactory: (deps: WorkflowNodeExecutorFactoryDeps) =>
      new WorkflowNodeExecutor({
        lifecycle: deps.lifecycle,
        expressions: deps.expressions,
        agents: deps.agents,
        admission: deps.admission,
        agentSteps: deps.agentSteps,
        decisionSteps: deps.decisionSteps,
        llmSteps: deps.llmSteps,
        scripts: deps.scripts,
        http: deps.http,
        tools: deps.tools,
        secrets: deps.secrets,
        humanTasks: deps.humanTasks,
        humanTaskService: deps.humanTaskService,
        waitEvents: deps.waitEvents,
        runs: deps.runs,
        subflowLauncher: deps.subflowLauncher,
        issueOperations: deps.issueOperations,
        notifications: deps.notifications,
        workspaces: deps.workspaces,
      }),
    inject: [WorkflowNodeExecutorFactoryDeps],
  },
  {
    provide: WorkflowGraphRunner,
    useFactory: (
      nodeExecutor: WorkflowNodeExecutor,
      expressions: WorkflowExpressionPort,
      canceller: WorkflowRunCanceller,
      workspaces: WorkflowWorkspaceResolverPort,
    ) =>
      new WorkflowGraphRunner({
        nodeExecutor,
        containerDeps: { expressions, canceller, workspaces },
      }),
    inject: [
      WorkflowNodeExecutor,
      WORKFLOW_EXPRESSION_PORT,
      WorkflowRunCanceller,
      WorkflowWorkspaceResolverPort,
    ],
  },
  WorkflowRunCoordinatorFactoryDeps,
  {
    provide: WorkflowRunCoordinator,
    useFactory: (deps: WorkflowRunCoordinatorFactoryDeps) =>
      new WorkflowRunCoordinator(
        {
          runs: deps.runs,
          steps: deps.steps,
          humanTasks: deps.humanTasks,
          humanTaskService: deps.humanTaskService,
          events: deps.events,
          settlement: deps.settlement,
          plans: deps.plans,
          settings: deps.settings,
          graphRunner: deps.graphRunner,
          kicker: deps.kicker,
          clock: deps.clock,
          canceller: deps.canceller,
        },
        deps.logger,
      ),
    inject: [WorkflowRunCoordinatorFactoryDeps],
  },
];
