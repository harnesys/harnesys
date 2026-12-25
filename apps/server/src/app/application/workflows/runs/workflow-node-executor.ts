import type { WorkflowIssueOperations, WorkflowNode } from '@harnesys/contracts';
import type {
  CompiledWorkflowGraph,
  WorkflowExpressionContext,
  WorkflowExpressionPort,
} from 'harnesys';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { AgentStepAdmissionPort } from '../../../domain/fleet/agent-step-admission.port.ts';
import type { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import type { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import type { WorkflowDecisionStepPort } from '../../../domain/workflow/run/workflow-decision.port.ts';
import type { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type {
  WorkflowHttpExecutorPort,
  WorkflowToolExecutorPort,
} from '../../../domain/workflow/run/workflow-integration.port.ts';
import type { WorkflowLlmStepPort } from '../../../domain/workflow/run/workflow-llm.port.ts';
import type { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import type { WorkflowScriptExecutorPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import type { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import type { WorkflowNotificationService } from '../notifications/workflow-notification.service.ts';
import {
  type ActionHandlerDeps,
  executeFailAttempt,
  executeIssueOpAttempt,
  executeNoteAttempt,
  executeNotifyAttempt,
} from './workflow-action.handlers.ts';
import { executeAgentAttempt } from './workflow-agent.handler.ts';
import { type AgentHandlerDeps, agentPreAttempt } from './workflow-agent-admission.ts';
import { type DecisionHandlerDeps, executeDecisionAttempt } from './workflow-decision.handler.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import { executeHttpAttempt } from './workflow-http.handler.ts';
import { executeHumanAttempt, executeWaitAttempt } from './workflow-human-wait.handler.ts';
import type { IntegrationHandlerDeps } from './workflow-integration.shared.ts';
import { executeLlmAttempt, type LlmHandlerDeps } from './workflow-llm.handler.ts';
import type {
  AttemptContext,
  AttemptOutcome,
  LeafStepResult,
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';
import type { WorkflowRunLauncher } from './workflow-run-launcher.ts';
import {
  executeScriptAttempt,
  type ScriptHandlerDeps,
  scriptPreAttempt,
} from './workflow-script.handler.ts';
import type { WorkflowStepLifecycle } from './workflow-step.lifecycle.ts';
import { executeSubflowAttempt } from './workflow-subflow.handler.ts';
import { executeToolAttempt } from './workflow-tool.handler.ts';
import { executeBranchAttempt, executeTransformAttempt } from './workflow-transform.handler.ts';

export interface WorkflowNodeExecutorDeps {
  lifecycle: WorkflowStepLifecycle;
  expressions: WorkflowExpressionPort;
  agents: AgentRegistryPort;
  admission?: AgentStepAdmissionPort;
  agentSteps: WorkflowAgentStepPort;
  decisionSteps: WorkflowDecisionStepPort;
  llmSteps: WorkflowLlmStepPort;
  scripts: WorkflowScriptExecutorPort;
  http: WorkflowHttpExecutorPort;
  tools: WorkflowToolExecutorPort;
  secrets: SecretStorePort;
  humanTasks: WorkflowHumanTaskRepositoryPort;
  humanTaskService: WorkflowHumanTaskService;
  waitEvents: WorkflowWaitEventPort;
  runs: WorkflowRunRepositoryPort;
  subflowLauncher: WorkflowRunLauncher;
  issueOperations: WorkflowIssueOperations;
  notifications: WorkflowNotificationService;
  workspaces?: WorkflowWorkspaceResolverPort;
}

export interface RunLeafInput {
  session: WorkflowExecutionSession;
  graph: CompiledWorkflowGraph;
  node: WorkflowNode;
  pathKey: string;
  scopePrefix: string;
  expressionContext: WorkflowExpressionContext;
}

export class WorkflowNodeExecutor {
  private readonly agentDeps: AgentHandlerDeps;
  private readonly decisionDeps: DecisionHandlerDeps;
  private readonly llmDeps: LlmHandlerDeps;
  private readonly scriptDeps: ScriptHandlerDeps;
  private readonly integrationDeps: IntegrationHandlerDeps;
  private readonly actionDeps: ActionHandlerDeps;

  constructor(private readonly deps: WorkflowNodeExecutorDeps) {
    this.agentDeps = {
      agents: deps.agents,
      ...(deps.admission === undefined ? {} : { admission: deps.admission }),
      stepRunner: deps.agentSteps,
      ...(deps.workspaces === undefined ? {} : { workspaces: deps.workspaces }),
    };
    this.decisionDeps = {
      port: deps.decisionSteps,
    };
    this.llmDeps = {
      port: deps.llmSteps,
    };
    this.scriptDeps = {
      executor: deps.scripts,
      secrets: deps.secrets,
      ...(deps.workspaces === undefined ? {} : { workspaces: deps.workspaces }),
    };
    this.integrationDeps = {
      http: deps.http,
      tools: deps.tools,
      secrets: deps.secrets,
    };
    this.actionDeps = {
      issueOperations: deps.issueOperations,
      notifications: deps.notifications,
    };
  }

  async runLeaf(input: RunLeafInput): Promise<LeafStepResult> {
    const node = input.node;
    const preAttempt = this.preAttemptOf(input);
    const execute = (ctx: AttemptContext): Promise<AttemptOutcome> => this.executeOf(input, ctx);
    return await this.deps.lifecycle.runLeaf({
      session: input.session,
      graph: input.graph,
      node,
      pathKey: input.pathKey,
      scopePrefix: input.scopePrefix,
      expressionContext: input.expressionContext,
      ...(preAttempt === undefined ? {} : { preAttempt }),
      execute,
    });
  }

  private preAttemptOf(
    input: RunLeafInput,
  ):
    | ((attempt: number) => Promise<PreAttemptResult | PreAttemptDecline | PreAttemptFailure>)
    | undefined {
    const { node, session, pathKey } = input;
    if (node.type === 'agent') {
      return async (attempt) =>
        await agentPreAttempt({
          session,
          node,
          pathKey,
          attempt,
          deps: this.agentDeps,
        });
    }
    if (node.type === 'script') {
      return async () =>
        await scriptPreAttempt({
          session,
          node,
          pathKey,
          expressionContext: input.expressionContext,
          deps: this.scriptDeps,
        });
    }
    return undefined;
  }

  private async executeOf(input: RunLeafInput, ctx: AttemptContext): Promise<AttemptOutcome> {
    const node = input.node;
    switch (node.type) {
      case 'agent':
        return await executeAgentAttempt(ctx, this.agentDeps);
      case 'decision':
        return await executeDecisionAttempt(ctx, this.decisionDeps);
      case 'llm':
        return await executeLlmAttempt(ctx, this.llmDeps);
      case 'script':
        return await executeScriptAttempt(ctx, this.scriptDeps);
      case 'http':
        return await executeHttpAttempt(ctx, this.integrationDeps);
      case 'tool':
        return await executeToolAttempt(ctx, this.integrationDeps);
      case 'transform':
        return await executeTransformAttempt(ctx, { expressions: this.deps.expressions });
      case 'branch':
        return await executeBranchAttempt(ctx, { expressions: this.deps.expressions });
      case 'human':
        return await executeHumanAttempt(ctx, {
          tasks: this.deps.humanTasks,
          service: this.deps.humanTaskService,
        });
      case 'wait':
        return await executeWaitAttempt(ctx, { waitEvents: this.deps.waitEvents });
      case 'subflow':
        return await executeSubflowAttempt(ctx, {
          runs: this.deps.runs,
          launcher: this.deps.subflowLauncher,
        });
      case 'issueOp':
        return await executeIssueOpAttempt(ctx, this.actionDeps);
      case 'notify':
        return await executeNotifyAttempt(ctx, this.actionDeps);
      case 'note':
        return await executeNoteAttempt(ctx);
      case 'fail':
        return await executeFailAttempt(ctx);
      default:
        return {
          kind: 'failed',
          error: {
            code: 'internal_error',
            message: `unsupported workflow leaf node type: ${node.type}`,
            nodeId: node.id,
            pathKey: ctx.pathKey,
          },
          failureKind: 'failed',
        };
    }
  }
}
