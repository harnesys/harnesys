import {
  DEFAULT_WORKFLOW_LIMITS,
  WORKFLOW_SUBFLOW_MAX_DEPTH,
  type WorkflowGraph,
  type WorkflowJsonSchema,
  type WorkflowLimits,
  type WorkflowNode,
  type WorkflowSpec,
  WorkflowSpecSchema,
  type WorkflowValidationIssue,
} from '@harnesys/contracts';
import {
  collectAllStepIds,
  countGraphNodes,
  type GraphValidationContext,
} from './graph-analysis.ts';
import { validateJsonSchemaDefinition, validateJsonSchemaValue } from './json-schema.ts';
import {
  WORKFLOW_MAX_GRAPH_NESTING,
  WORKFLOW_MAX_TOTAL_NODES,
  type WorkflowSchemaValidationResult,
  WorkflowValidationError,
  type WorkflowValidationOptions,
  type WorkflowValidationResult,
} from './types.ts';
import { validateSpecGraph } from './validate-graph.ts';
import { collectRawStructureIssues, mapZodPathToNodeId } from './validate-structure.ts';
import {
  actionForValidationIssue,
  addValidationIssue,
  type IssuePath,
  isRecord,
  schemaInvalidActionFor,
} from './validation-utils.ts';

interface ResolvedValidationOptions {
  limits: WorkflowLimits;
  maxGraphNesting: number;
  maxTotalNodes: number;
  subflowDepth: number;
  maxSubflowDepth: number;
  knownWorkflowIds?: ReadonlySet<string>;
}

function resolveOptions(options: WorkflowValidationOptions | undefined): ResolvedValidationOptions {
  const resolved: ResolvedValidationOptions = {
    limits: { ...DEFAULT_WORKFLOW_LIMITS, ...options?.limits },
    maxGraphNesting: options?.maxGraphNesting ?? WORKFLOW_MAX_GRAPH_NESTING,
    maxTotalNodes: options?.maxTotalNodes ?? WORKFLOW_MAX_TOTAL_NODES,
    subflowDepth: options?.subflowDepth ?? 0,
    maxSubflowDepth: options?.maxSubflowDepth ?? WORKFLOW_SUBFLOW_MAX_DEPTH,
  };
  if (options?.knownWorkflowIds !== undefined) {
    resolved.knownWorkflowIds = options.knownWorkflowIds;
  }
  return resolved;
}

interface ZodIssueLike {
  path: PropertyKey[];
  code: string;
  message: string;
  expected?: string;
  received?: string;
  errors?: ZodIssueLike[][];
}

interface FlatZodIssue {
  path: PropertyKey[];
  issue: ZodIssueLike;
}

function unionBranchScore(branch: readonly ZodIssueLike[]): number {
  let score = branch.length;
  for (const issue of branch) {
    const last = issue.path[issue.path.length - 1];
    // A node-type discriminator mismatch is never the useful explanation of a union failure.
    if (issue.code === 'invalid_value' && last === 'type') {
      score += 1000;
    }
  }
  return score;
}

function selectUnionBranch(
  branches: readonly (readonly ZodIssueLike[])[],
): readonly ZodIssueLike[] {
  let best: readonly ZodIssueLike[] = [];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const branch of branches) {
    if (branch.length === 0) {
      continue;
    }
    const score = unionBranchScore(branch);
    if (score < bestScore) {
      best = branch;
      bestScore = score;
    }
  }
  return best;
}

function flattenZodIssue(issue: ZodIssueLike): FlatZodIssue[] {
  if (issue.code === 'invalid_union' && Array.isArray(issue.errors) && issue.errors.length > 0) {
    const branch = selectUnionBranch(issue.errors);
    if (branch.length > 0) {
      return branch.flatMap((child) =>
        flattenZodIssue({ ...child, path: [...issue.path, ...child.path] }),
      );
    }
  }
  return [{ path: issue.path, issue }];
}

function formatZodIssueMessage(issue: ZodIssueLike, path: IssuePath): string {
  if (issue.code === 'invalid_type') {
    const label = path.length === 0 ? 'spec' : String(path[path.length - 1]);
    const expected = issue.expected ?? 'a valid value';
    const received = issue.received ?? /received ([a-z]+)/.exec(issue.message)?.[1];
    if (received === 'undefined') {
      return `${label}: required (expected ${expected})`;
    }
    if (received !== undefined) {
      return `${label}: expected ${expected}, received ${received}`;
    }
  }
  return issue.message;
}

function nonObjectSpecIssue(input: unknown): WorkflowValidationIssue {
  let received: string = typeof input;
  if (input === null) {
    received = 'null';
  } else if (Array.isArray(input)) {
    received = 'array';
  }
  const message =
    typeof input === 'string'
      ? 'spec is a JSON string, but a WorkflowSpec object is required (do not stringify spec)'
      : `spec must be a WorkflowSpec object, received ${received}`;
  return {
    path: [],
    code: 'schema_invalid',
    message,
    severity: 'error',
    action: schemaInvalidActionFor([], message),
  };
}

function mapZodIssues(input: unknown, issues: readonly ZodIssueLike[]): WorkflowValidationIssue[] {
  return issues
    .flatMap((issue) => flattenZodIssue(issue))
    .map(({ path: rawPath, issue }) => {
      const path: IssuePath = rawPath.map((part): string | number =>
        typeof part === 'number' ? part : String(part),
      );
      const message = formatZodIssueMessage(issue, path);
      const mapped: WorkflowValidationIssue = {
        path,
        code: 'schema_invalid',
        message,
        severity: 'error',
        action: actionForValidationIssue({
          code: 'schema_invalid',
          path,
          message,
          severity: 'error',
        }),
      };
      const nodeId = mapZodPathToNodeId(input, path);
      if (nodeId !== undefined) {
        mapped.nodeId = nodeId;
      } else {
        const mentioned = /node "([^"]+)"/.exec(issue.message);
        if (mentioned?.[1] !== undefined) {
          mapped.nodeId = mentioned[1];
        }
      }
      return mapped;
    });
}

function validateTopLevelSchemas(spec: WorkflowSpec, issues: WorkflowValidationIssue[]): void {
  const schemas: Array<[string, unknown]> = [
    ['inputs', spec.inputs],
    ['outputs', spec.outputs],
  ];
  for (const [field, schema] of schemas) {
    for (const issue of validateJsonSchemaDefinition(schema)) {
      addValidationIssue(issues, {
        path: [field, ...issue.path],
        code: issue.code,
        message: `${field}: ${issue.message}`,
      });
    }
  }
}

function countAgentNodes(spec: WorkflowSpec): number {
  let count = 0;
  const walk = (graph: WorkflowGraph): void => {
    for (const node of graph.nodes) {
      if (node.type === 'agent') {
        count += 1;
      }
      if (node.type === 'parallel') {
        for (const branch of node.branches) {
          walk(branch.graph);
        }
      } else if (node.type === 'foreach' || node.type === 'loop') {
        walk(node.body);
      }
    }
  };
  walk(spec.graph);
  return count;
}

export function validateWorkflowSpec(
  input: unknown,
  options?: WorkflowValidationOptions,
): WorkflowValidationResult {
  const rawIssues = collectRawStructureIssues(input);
  if (rawIssues.length > 0) {
    return { valid: false, issues: rawIssues };
  }
  if (!isRecord(input)) {
    return { valid: false, issues: [nonObjectSpecIssue(input)] };
  }
  const parsed = WorkflowSpecSchema.safeParse(input);
  if (!parsed.success) {
    const issues = mapZodIssues(input, parsed.error.issues);
    return { valid: false, issues };
  }
  const spec = parsed.data;
  const resolved = resolveOptions(options);
  const issues: WorkflowValidationIssue[] = [];
  if (resolved.subflowDepth > resolved.maxSubflowDepth) {
    addValidationIssue(issues, {
      path: [],
      code: 'subflow_depth_exceeded',
      message: `subflow depth ${resolved.subflowDepth} exceeds limit ${resolved.maxSubflowDepth}`,
    });
  }
  validateTopLevelSchemas(spec, issues);
  const totalNodes = countGraphNodes(spec.graph);
  if (totalNodes > resolved.maxTotalNodes) {
    addValidationIssue(issues, {
      path: ['graph', 'nodes'],
      code: 'limit_total_nodes',
      message: `workflow has ${totalNodes} nodes across nested graphs; the limit is ${resolved.maxTotalNodes}`,
    });
  }
  const agentNodes = countAgentNodes(spec);
  if (agentNodes > resolved.limits.maxAgentCalls) {
    addValidationIssue(issues, {
      path: ['graph', 'nodes'],
      code: 'limit_max_agent_calls',
      message: `workflow declares ${agentNodes} agent nodes; maxAgentCalls limit is ${resolved.limits.maxAgentCalls}`,
    });
  }
  const phaseIds = new Set(spec.phases.map((phase) => phase.id));
  const ctx: GraphValidationContext = {
    issues,
    limits: resolved.limits,
    maxGraphNesting: resolved.maxGraphNesting,
    subflowDepth: resolved.subflowDepth,
    maxSubflowDepth: resolved.maxSubflowDepth,
    phaseIds,
    allStepIds: collectAllStepIds(spec.graph),
  };
  if (resolved.knownWorkflowIds !== undefined) {
    ctx.knownWorkflowIds = resolved.knownWorkflowIds;
  }
  validateSpecGraph(spec.graph, ctx);
  const valid = !issues.some((issue) => issue.severity === 'error');
  return { valid, issues, spec };
}

export function parseWorkflowSpec(
  input: unknown,
  options?: WorkflowValidationOptions,
): WorkflowSpec {
  const result = validateWorkflowSpec(input, options);
  if (!result.valid || result.spec === undefined) {
    const errors = result.issues.filter((issue) => issue.severity === 'error');
    throw new WorkflowValidationError(errors.length > 0 ? errors : result.issues);
  }
  return result.spec;
}

export function formatWorkflowValidationIssues(issues: readonly WorkflowValidationIssue[]): string {
  return issues
    .map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join('.') : 'spec';
      const node = issue.nodeId !== undefined ? ` [node ${issue.nodeId}]` : '';
      return `${issue.severity} ${issue.code}${node} at ${location}: ${issue.message}`;
    })
    .join('\n');
}

export function validateWorkflowInputs(
  spec: Pick<WorkflowSpec, 'inputs'>,
  inputs: unknown,
): WorkflowSchemaValidationResult {
  return validateJsonSchemaValue(spec.inputs, inputs);
}

export function validateWorkflowOutputs(
  spec: Pick<WorkflowSpec, 'outputs'>,
  outputs: unknown,
): WorkflowSchemaValidationResult {
  return validateJsonSchemaValue(spec.outputs, outputs);
}

export function validateNodeOutput(
  node: WorkflowNode,
  value: unknown,
): WorkflowSchemaValidationResult {
  let schema: WorkflowJsonSchema | undefined;
  if (node.type === 'agent' || node.type === 'script' || node.type === 'transform') {
    schema = node.outputSchema;
  }
  if (schema === undefined) {
    return { ok: true, errors: [] };
  }
  return validateJsonSchemaValue(schema, value);
}
