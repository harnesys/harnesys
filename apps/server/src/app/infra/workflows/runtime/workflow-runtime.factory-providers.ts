import { Logger } from '@harnesys/brix';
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

export const WORKFLOW_RUNTIME_FACTORY_PROVIDERS = [
  {
    provide: WorkflowStepLifecycle,
    useFactory: (artifacts: WorkflowArtifactService, audit: WorkflowAuditService) =>
      new WorkflowStepLifecycle({ artifacts, audit }),
    inject: [WorkflowArtifactService, WorkflowAuditService],
  },
  {
    provide: WorkflowNodeExecutor,
    useFactory: (
      lifecycle: WorkflowStepLifecycle,
      expressions: WorkflowExpressionPort,
      agents: AgentRegistryPort,
      admission: AgentStepAdmissionPort,
      agentSteps: WorkflowAgentStepPort,
      decisionSteps: WorkflowDecisionStepPort,
      llmSteps: WorkflowLlmStepPort,
      scripts: WorkflowScriptExecutorPort,
      http: WorkflowHttpExecutorPort,
      tools: WorkflowToolExecutorPort,
      secrets: SecretStorePort,
      humanTasks: WorkflowHumanTaskRepositoryPort,
      humanTaskService: WorkflowHumanTaskService,
      waitEvents: WorkflowWaitEventPort,
      runs: WorkflowRunRepositoryPort,
      subflowLauncher: WorkflowRunLauncher,
      issueOperations: WorkflowIssueOperations,
      notifications: WorkflowNotificationService,
      workspaces: WorkflowWorkspaceResolverPort,
    ) =>
      new WorkflowNodeExecutor({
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
        humanTasks,
        humanTaskService,
        waitEvents,
        runs,
        subflowLauncher,
        issueOperations,
        notifications,
        workspaces,
      }),
    inject: [
      WorkflowStepLifecycle,
      WORKFLOW_EXPRESSION_PORT,
      AgentRegistryPort,
      AgentStepAdmissionPort,
      WorkflowAgentStepPort,
      WorkflowDecisionStepPort,
      WorkflowLlmStepPort,
      WorkflowScriptExecutorPort,
      WorkflowHttpExecutorPort,
      WorkflowToolExecutorPort,
      SecretStorePort,
      WorkflowHumanTaskRepositoryPort,
      WorkflowHumanTaskService,
      WorkflowWaitEventPort,
      WorkflowRunRepositoryPort,
      WorkflowRunLauncher,
      WORKFLOW_ISSUE_OPERATIONS,
      WorkflowNotificationService,
      WorkflowWorkspaceResolverPort,
    ],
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
  {
    provide: WorkflowRunCoordinator,
    useFactory: (
      runs: WorkflowRunRepositoryPort,
      steps: WorkflowStepRepositoryPort,
      humanTasks: WorkflowHumanTaskRepositoryPort,
      humanTaskService: WorkflowHumanTaskService,
      events: WorkflowEventLogService,
      settlement: WorkflowRunSettlementService,
      plans: WorkflowPlanLoader,
      settings: WorkflowRuntimeSettingsPort,
      graphRunner: WorkflowGraphRunner,
      kicker: WorkflowRunKickPort,
      clock: WorkflowClockPort,
      canceller: WorkflowRunCanceller,
      logger: Logger,
    ) =>
      new WorkflowRunCoordinator(
        {
          runs,
          steps,
          humanTasks,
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
      ),
    inject: [
      WorkflowRunRepositoryPort,
      WorkflowStepRepositoryPort,
      WorkflowHumanTaskRepositoryPort,
      WorkflowHumanTaskService,
      WorkflowEventLogService,
      WorkflowRunSettlementService,
      WorkflowPlanLoader,
      WorkflowRuntimeSettingsPort,
      WorkflowGraphRunner,
      WorkflowRunKickPort,
      WorkflowClockPort,
      WorkflowRunCanceller,
      Logger,
    ],
  },
];
