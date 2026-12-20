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
export const WORKFLOW_RETRY_DEFAULT_ON = [
  'failed',
  'timeout',
  'stalled',
  'invalid-output',
] as const;

export const EFFECT_NODE_TYPES = ['agent', 'script', 'issueOp', 'notify'] as const;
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
}

export function isWorkflowEffectNode(node: WorkflowNode): boolean {
  return (EFFECT_NODE_TYPES as readonly string[]).includes(node.type);
}
