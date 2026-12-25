import {
  DEFAULT_WORKFLOW_LIMITS,
  type WorkflowEstimate,
  type WorkflowLimits,
  type WorkflowPhase,
  type WorkflowPreflightAgent,
  type WorkflowPreflightResponse,
  type WorkflowPreflightScript,
  type WorkflowPreflightWarning,
  type WorkflowSpec,
  type WorkflowValidationIssue,
} from '@harnesys/contracts';
import { type CompiledWorkflowPlan, compileWorkflow } from './compile.ts';
import {
  type EstimateState,
  estimateGraph,
  toEstimate,
  type WorkflowDryRunStep,
} from './estimate.ts';
import type { WorkflowSchemaValidationResult, WorkflowValidationOptions } from './types.ts';
import {
  WORKFLOW_MAX_GRAPH_NESTING,
  WORKFLOW_MAX_TOTAL_NODES,
  WORKFLOW_PREFLIGHT_WARNING_CODES,
  WorkflowValidationError,
} from './types.ts';
import { validateWorkflowInputs, validateWorkflowSpec } from './validate-spec.ts';

export interface WorkflowDryRunPlan {
  plan: CompiledWorkflowPlan;
  steps: WorkflowDryRunStep[];
  phases: readonly WorkflowPhase[];
  warnings: WorkflowPreflightWarning[];
  inputValidation: WorkflowSchemaValidationResult;
  preflight: WorkflowPreflightResponse;
}

export interface WorkflowDryRunOptions {
  inputs?: Record<string, unknown>;
  limits?: Partial<WorkflowLimits>;
  validationOptions?: WorkflowValidationOptions;
  costPerAgentCallUsd?: number;
  largeFanoutThreshold?: number;
  confirmationStepThreshold?: number;
  requireConfirmation?: boolean;
}

const PREFLIGHT_WARNING_CODE_BY_ISSUE_CODE: Record<string, string> = {
  limit_max_items: WORKFLOW_PREFLIGHT_WARNING_CODES.foreachItemsExceedMax,
  limit_max_agent_calls: WORKFLOW_PREFLIGHT_WARNING_CODES.agentCallsExceedLimit,
};

function issuesToWarnings(issues: readonly WorkflowValidationIssue[]): WorkflowPreflightWarning[] {
  return issues.map((issue) => {
    const warning: WorkflowPreflightWarning = {
      code: PREFLIGHT_WARNING_CODE_BY_ISSUE_CODE[issue.code] ?? issue.code,
      message: issue.message,
      severity: issue.severity,
    };
    if (issue.nodeId !== undefined) {
      warning.nodeId = issue.nodeId;
    }
    return warning;
  });
}

export function buildWorkflowDryRun(
  spec: WorkflowSpec,
  options?: WorkflowDryRunOptions,
): WorkflowDryRunPlan {
  const limits: WorkflowLimits = { ...DEFAULT_WORKFLOW_LIMITS, ...options?.limits };
  const validation = validateWorkflowSpec(spec, {
    ...options?.validationOptions,
    limits: { ...options?.validationOptions?.limits, ...options?.limits },
    maxGraphNesting: options?.validationOptions?.maxGraphNesting ?? WORKFLOW_MAX_GRAPH_NESTING,
    maxTotalNodes: options?.validationOptions?.maxTotalNodes ?? WORKFLOW_MAX_TOTAL_NODES,
  });
  if (!validation.valid || validation.spec === undefined) {
    throw new WorkflowValidationError(
      validation.issues.filter((issue) => issue.severity === 'error'),
    );
  }
  const normalized = validation.spec;
  const plan = compileWorkflow(normalized, { validate: false });
  const inputs = options?.inputs ?? {};
  const state: EstimateState = {
    steps: { min: 0, max: 0 },
    agentCalls: { min: 0, max: 0 },
    decisionCalls: { min: 0, max: 0 },
    llmCalls: { min: 0, max: 0 },
    drySteps: [],
    agents: new Map(),
    scripts: new Map(),
    warnings: issuesToWarnings(validation.issues),
    limits,
    inputs,
    largeFanoutThreshold: options?.largeFanoutThreshold ?? 100,
    plan,
  };
  estimateGraph(plan.graph, plan.graph.pathPrefix, { min: 1, max: 1 }, 0, state);
  if (state.agentCalls.max > limits.maxAgentCalls) {
    state.warnings.push({
      code: WORKFLOW_PREFLIGHT_WARNING_CODES.agentCallsExceedLimit,
      severity: 'error',
      message: `estimated agent calls (${state.agentCalls.max}) exceed maxAgentCalls limit ${limits.maxAgentCalls}`,
    });
  }
  let costUsd: WorkflowEstimate = { kind: 'exact', value: 0 };
  if (state.llmCalls.max > 0) {
    costUsd = { kind: 'unknown' };
    state.warnings.push({
      code: WORKFLOW_PREFLIGHT_WARNING_CODES.costEstimateUnknown,
      severity: 'warning',
      message: 'cost estimate is unknown because llm model token usage is not statically known',
    });
  } else if (state.decisionCalls.max > 0) {
    costUsd = { kind: 'unknown' };
    state.warnings.push({
      code: WORKFLOW_PREFLIGHT_WARNING_CODES.costEstimateUnknown,
      severity: 'warning',
      message:
        'cost estimate is unknown because decision model token usage is not statically known',
    });
  } else if (state.agentCalls.max > 0) {
    if (options?.costPerAgentCallUsd !== undefined) {
      const rate = options.costPerAgentCallUsd;
      costUsd = toEstimate({
        min: state.agentCalls.min * rate,
        max: state.agentCalls.max * rate,
      });
    } else {
      costUsd = { kind: 'unknown' };
      state.warnings.push({
        code: WORKFLOW_PREFLIGHT_WARNING_CODES.costEstimateUnknown,
        severity: 'warning',
        message: 'cost estimate is unknown because agent pricing is not provided',
      });
    }
  }
  const agents: WorkflowPreflightAgent[] = [...state.agents.entries()].map(([agentId, stat]) => ({
    agentId,
    nodeIds: [...stat.nodeIds],
    calls: toEstimate(stat.calls),
  }));
  const scripts: WorkflowPreflightScript[] = [...state.scripts.values()];
  const inputValidation = validateWorkflowInputs(normalized, inputs);
  const confirmationRequired =
    options?.requireConfirmation ??
    (state.agentCalls.max > 0 ||
      state.decisionCalls.max > 0 ||
      state.llmCalls.max > 0 ||
      scripts.length > 0 ||
      state.steps.max > (options?.confirmationStepThreshold ?? 50));
  const preflight: WorkflowPreflightResponse = {
    phases: [...plan.phases],
    steps: toEstimate(state.steps),
    agentCalls: toEstimate(state.agentCalls),
    costUsd,
    agents,
    scripts,
    warnings: state.warnings,
    limits,
    confirmationRequired,
  };
  return {
    plan,
    steps: state.drySteps,
    phases: plan.phases,
    warnings: state.warnings,
    inputValidation,
    preflight,
  };
}

export function preflightWorkflow(
  spec: WorkflowSpec,
  inputs: Record<string, unknown> = {},
  options?: Omit<WorkflowDryRunOptions, 'inputs'>,
): WorkflowPreflightResponse {
  const dryRun = buildWorkflowDryRun(spec, { ...options, inputs });
  if (dryRun.inputValidation.ok) {
    return dryRun.preflight;
  }
  const inputWarnings: WorkflowPreflightWarning[] = dryRun.inputValidation.errors.map((error) => ({
    code: WORKFLOW_PREFLIGHT_WARNING_CODES.invalidInputs,
    severity: 'error' as const,
    message: `inputs.${error.path.join('.') || '$'}: ${error.message}`,
  }));
  return {
    ...dryRun.preflight,
    warnings: [...dryRun.preflight.warnings, ...inputWarnings],
  };
}
