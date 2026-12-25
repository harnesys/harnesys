import type {
  WorkflowErrorCode,
  WorkflowLimits,
  WorkflowNode,
  WorkflowPathKey,
  WorkflowRunError,
  WorkflowSandboxLimits,
  WorkflowSpec,
  WorkflowStepStatus,
  WorkflowValidationIssue,
} from '@harnesys/contracts';

export const WORKFLOW_ROOT_PATH_KEY = 'root';
export const WORKFLOW_MAX_GRAPH_NESTING = 16;
export const WORKFLOW_MAX_TOTAL_NODES = 4096;
/** Script env keys with this prefix are provided by the harness and may not be overridden. */
export const WORKFLOW_RESERVED_ENV_PREFIX = 'HARNESYS_';

export function isReservedWorkflowEnvKey(key: string): boolean {
  return key.startsWith(WORKFLOW_RESERVED_ENV_PREFIX);
}

/**
 * Canonical machine codes for CORE preflight/dry-run warnings (`WorkflowPreflightWarning.code`).
 * Validation issue codes stay distinct; dry-run maps limit validation issues to these codes.
 */
export const WORKFLOW_PREFLIGHT_WARNING_CODES = {
  dynamicFanout: 'dynamic_fanout',
  largeFanout: 'large_fanout',
  foreachItemsExceedMax: 'foreach_items_exceed_max',
  agentCallsExceedLimit: 'agent_calls_exceed_limit',
  costEstimateUnknown: 'cost_estimate_unknown',
  decisionModelDefault: 'decision_model_default',
  llmModelDefault: 'llm_model_default',
  invalidInputs: 'invalid_inputs',
} as const;
export type WorkflowPreflightWarningCode =
  (typeof WORKFLOW_PREFLIGHT_WARNING_CODES)[keyof typeof WORKFLOW_PREFLIGHT_WARNING_CODES];
export const WORKFLOW_RETRY_DEFAULT_ON = [
  'failed',
  'timeout',
  'stalled',
  'invalid-output',
] as const;

export const EFFECT_NODE_TYPES = [
  'agent',
  'llm',
  'script',
  'http',
  'tool',
  'issueOp',
  'notify',
] as const;
export type WorkflowEffectNodeType = (typeof EFFECT_NODE_TYPES)[number];

export interface WorkflowStepContextValue {
  output?: unknown;
  status?: WorkflowStepStatus;
  error?: WorkflowRunError | null;
}

export interface WorkflowExpressionContext {
  inputs: Record<string, unknown>;
  steps: Record<string, WorkflowStepContextValue>;
  item?: unknown;
  index?: number;
  items?: readonly unknown[];
  iteration?: number;
}

export interface WorkflowExpressionOptions {
  now?: number;
  randomSeed?: number | string;
  limits?: WorkflowSandboxLimits;
  signal?: AbortSignal;
}

/** Pure evaluation boundary: CORE builds contexts, SR-RUN adapts this to the sandbox module. */
export interface WorkflowExpressionPort {
  evaluateExpression(
    expression: string,
    context: WorkflowExpressionContext,
    options?: WorkflowExpressionOptions,
  ): Promise<unknown>;
  evaluateTransform?(
    source: string,
    context: WorkflowExpressionContext,
    options?: WorkflowExpressionOptions & { seed?: number },
  ): Promise<unknown>;
}

export interface WorkflowValidationOptions {
  limits?: Partial<
    Pick<
      WorkflowLimits,
      | 'fanoutMaxItems'
      | 'maxAgentCalls'
      | 'agentConcurrencyMin'
      | 'agentConcurrencyMax'
      | 'agentConcurrencyDefault'
    >
  >;
  maxGraphNesting?: number;
  maxTotalNodes?: number;
  /** Subflow depth of the calling run; root runs use 0 (default). */
  subflowDepth?: number;
  maxSubflowDepth?: number;
  /** Optional static link check for subflow nodes. */
  knownWorkflowIds?: ReadonlySet<string>;
  /** Optional static version check for pinned subflow versionId references. */
  knownWorkflowVersions?: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface WorkflowValidationResult {
  valid: boolean;
  issues: WorkflowValidationIssue[];
  spec?: WorkflowSpec;
}

export class WorkflowValidationError extends Error {
  readonly issues: WorkflowValidationIssue[];

  constructor(issues: WorkflowValidationIssue[]) {
    const summary = issues
      .slice(0, 5)
      .map((issue) => `${issue.code}: ${issue.message}`)
      .join('; ');
    const more = issues.length > 5 ? `; +${issues.length - 5} more` : '';
    super(`workflow validation failed: ${summary}${more}`);
    this.name = 'WorkflowValidationError';
    this.issues = issues;
  }
}

export class WorkflowSemanticError extends Error {
  readonly code: WorkflowErrorCode;
  readonly nodeId?: string;
  readonly pathKey?: WorkflowPathKey;
  readonly details?: unknown;

  constructor(input: {
    code: WorkflowErrorCode;
    message: string;
    nodeId?: string;
    pathKey?: WorkflowPathKey;
    details?: unknown;
  }) {
    super(input.message);
    this.name = 'WorkflowSemanticError';
    this.code = input.code;
    this.nodeId = input.nodeId;
    this.pathKey = input.pathKey;
    this.details = input.details;
  }
}

export interface WorkflowSchemaValidationError {
  path: Array<string | number>;
  message: string;
}

export interface WorkflowSchemaValidationResult {
  ok: boolean;
  errors: WorkflowSchemaValidationError[];
}

export interface WorkflowSchemaIssue {
  path: Array<string | number>;
  code: string;
  message: string;
  action?: string;
}

export function isWorkflowEffectNode(node: WorkflowNode): boolean {
  return (EFFECT_NODE_TYPES as readonly string[]).includes(node.type);
}
