import {
  DEFAULT_WORKFLOW_LIMITS,
  WORKFLOW_ERROR_CODES,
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
  knownWorkflowVersions?: ReadonlyMap<string, ReadonlySet<string>>;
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
  if (options?.knownWorkflowVersions !== undefined) {
    resolved.knownWorkflowVersions = options.knownWorkflowVersions;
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
  keys?: string[];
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

const SPEC_KEYS = ['schemaVersion', 'meta', 'inputs', 'outputs', 'phases', 'graph', 'budget'];
const META_KEYS = ['name', 'description', 'tags', 'icon', 'color'];
const GRAPH_KEYS = ['nodes', 'edges', 'layout'];
const EDGE_KEYS = ['id', 'from', 'fromHandle', 'to', 'label'];
const PHASE_KEYS = ['id', 'title'];
const RETRY_KEYS = ['maxAttempts', 'backoffMs', 'backoffMultiplier', 'maxBackoffMs', 'retryOn'];
const BUDGET_KEYS = [
  'maxAgentCalls',
  'maxSteps',
  'maxTokens',
  'maxCostUsd',
  'deadlineMs',
  'onExhaustion',
];
const NODE_BASE_KEYS = [
  'id',
  'phase',
  'label',
  'retry',
  'timeoutMs',
  'onError',
  'worktreePolicy',
  'type',
];
const NODE_KEYS: Record<string, string[]> = {
  start: [],
  end: ['output'],
  agent: [
    'prompt',
    'agentId',
    'modeId',
    'skills',
    'outputSchema',
    'workspace',
    'model',
    'effort',
    'tools',
    'budget',
    'permissions',
    'stallMs',
  ],
  llm: ['prompt', 'model', 'effort', 'generation', 'tools', 'outputSchema', 'maxToolSteps'],
  decision: ['state', 'images', 'model', 'questions'],
  script: [
    'command',
    'args',
    'shell',
    'env',
    'cwd',
    'workspace',
    'input',
    'inputSchema',
    'outputSchema',
    'timeoutS',
    'verdict',
  ],
  transform: ['code', 'when', 'seed', 'inputSchema', 'outputSchema', 'limits'],
  http: ['method', 'url', 'headers', 'query', 'body', 'auth', 'outputSchema'],
  tool: ['name', 'input', 'outputSchema'],
  branch: ['cases', 'default'],
  parallel: ['branches', 'errorMode'],
  foreach: [
    'items',
    'itemKey',
    'concurrency',
    'body',
    'maxItems',
    'errorMode',
    'streaming',
    'workspace',
  ],
  loop: ['body', 'until', 'while', 'maxIterations', 'errorMode'],
  subflow: ['workflowId', 'versionId', 'inputs'],
  human: [
    'kind',
    'title',
    'prompt',
    'schema',
    'options',
    'allowAttachments',
    'assignee',
    'onTimeout',
  ],
  wait: ['waitFor'],
  issueOp: ['operation', 'input'],
  notify: ['title', 'text', 'targets'],
  note: ['text', 'level'],
  fail: ['code', 'message', 'details'],
};

function valueAtPath(root: unknown, path: readonly (string | number)[]): unknown {
  let current = root;
  for (const segment of path) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    if (typeof segment === 'number') {
      if (!Array.isArray(current)) {
        return undefined;
      }
      current = current[segment];
    } else {
      if (Array.isArray(current)) {
        return undefined;
      }
      current = (current as Record<string, unknown>)[segment];
    }
  }
  return current;
}

function knownKeysForPath(
  input: unknown,
  path: readonly (string | number)[],
): string[] | undefined {
  if (path.length === 0) {
    return SPEC_KEYS;
  }
  const last = path[path.length - 1];
  const raw = valueAtPath(input, path);
  if (isRecord(raw) && typeof raw.type === 'string') {
    const typeKeys = NODE_KEYS[raw.type];
    if (typeKeys !== undefined) {
      return [...NODE_BASE_KEYS, ...typeKeys];
    }
  }
  if (last === 'meta') {
    return META_KEYS;
  }
  if (last === 'graph' || (isRecord(raw) && Array.isArray(raw.nodes) && Array.isArray(raw.edges))) {
    return GRAPH_KEYS;
  }
  if (isRecord(raw) && 'from' in raw && 'to' in raw && 'fromHandle' in raw) {
    return EDGE_KEYS;
  }
  if (isRecord(raw) && 'worktreePolicy' in raw) {
    return NODE_BASE_KEYS;
  }
  if (isRecord(raw) && typeof raw.kind === 'string' && path.includes('workspace')) {
    switch (raw.kind) {
      case 'inherit':
      case 'thread':
      case 'issue':
      case 'worktree-per-item':
        return ['kind'];
      case 'source':
        return ['kind', 'sourceId', 'subpath'];
      case 'worktree':
        return ['kind', 'sourceId', 'worktreeId', 'subpath'];
      case 'folder':
        return ['kind', 'hostId', 'path'];
      default:
        return ['kind'];
    }
  }
  if (last === 'retry') {
    return RETRY_KEYS;
  }
  if (last === 'budget' && isRecord(raw)) {
    return BUDGET_KEYS;
  }
  if (isRecord(raw) && 'maxIterations' in raw && 'errorMode' in raw) {
    return [...NODE_BASE_KEYS, ...(NODE_KEYS.loop ?? [])];
  }
  if (path.includes('cases') && typeof last === 'number') {
    return ['id', 'when', 'label'];
  }
  if (path.includes('phases') && typeof last === 'number') {
    return PHASE_KEYS;
  }
  if (path.includes('branches') && typeof last === 'number') {
    return ['id', 'label', 'graph'];
  }
  if (isRecord(raw) && typeof raw.title === 'string' && 'options' in raw) {
    return NODE_KEYS.human;
  }
  return undefined;
}

function editDistance(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0] ?? 0;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = previous[j] ?? 0;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      previous[j] = Math.min((previous[j] ?? 0) + 1, (previous[j - 1] ?? 0) + 1, diagonal + cost);
      diagonal = saved;
    }
  }
  return previous[b.length] ?? Math.max(a.length, b.length);
}

function suggestKey(key: string, known: readonly string[] | undefined): string | undefined {
  if (known === undefined || known.length === 0) {
    return undefined;
  }
  let best: { key: string; distance: number } | undefined;
  for (const candidate of known) {
    const distance = editDistance(key, candidate);
    if (best === undefined || distance < best.distance) {
      best = { key: candidate, distance };
    }
  }
  if (best === undefined) {
    return undefined;
  }
  const threshold = Math.max(2, Math.floor(key.length / 3));
  return best.distance <= threshold ? best.key : undefined;
}

function unknownFieldIssue(input: unknown, path: IssuePath, key: string): WorkflowValidationIssue {
  const known = knownKeysForPath(input, path);
  const suggestion = suggestKey(key, known);
  const message =
    suggestion === undefined
      ? `unknown field "${key}"`
      : `unknown field "${key}"; did you mean "${suggestion}"?`;
  const mapped: WorkflowValidationIssue = {
    path: [...path, key],
    code: 'unknown_field',
    message,
    severity: 'error',
    action:
      suggestion === undefined
        ? `Remove unknown field "${key}" or check the WorkflowSpec contract for allowed fields.`
        : `Rename "${key}" to "${suggestion}" (or remove it).`,
  };
  const nodeId = mapZodPathToNodeId(input, [...path, key]);
  if (nodeId !== undefined) {
    mapped.nodeId = nodeId;
  }
  return mapped;
}

function failNodeCodeIssue(
  input: unknown,
  path: IssuePath,
  issue: ZodIssueLike,
): WorkflowValidationIssue | undefined {
  if (path[path.length - 1] !== 'code' || !issue.message.includes('lowercase slug')) {
    return undefined;
  }
  const node = valueAtPath(input, path.slice(0, -1));
  if (!isRecord(node) || node.type !== 'fail') {
    return undefined;
  }
  const raw = valueAtPath(input, path);
  const received = typeof raw === 'string' ? `"${raw}"` : JSON.stringify(raw);
  const issueNodeId = mapZodPathToNodeId(input, path);
  return {
    path,
    code: 'schema_invalid',
    message: `fail.code must be a known WORKFLOW_ERROR_CODES value or a lowercase kebab-case slug (a-z, 0-9, -); received ${received}`,
    severity: 'error',
    action: `Use hyphens instead of underscores (e.g. "loop-exhausted", not "loop_exhausted"). Known codes: ${WORKFLOW_ERROR_CODES.join(', ')}; or choose a custom lowercase kebab-case slug.`,
    ...(issueNodeId === undefined ? {} : { nodeId: issueNodeId }),
  };
}

function mapZodIssues(input: unknown, issues: readonly ZodIssueLike[]): WorkflowValidationIssue[] {
  return issues
    .flatMap((issue) => flattenZodIssue(issue))
    .flatMap(({ path: rawPath, issue }) => {
      const path: IssuePath = rawPath.map((part): string | number =>
        typeof part === 'number' ? part : String(part),
      );
      const failCode = failNodeCodeIssue(input, path, issue);
      if (failCode !== undefined) {
        return [failCode];
      }
      if (issue.code === 'unrecognized_keys') {
        const keys = issue.keys ?? [];
        if (keys.length > 0) {
          return keys.map((key) => unknownFieldIssue(input, path, key));
        }
        const message = formatZodIssueMessage(issue, path);
        return [
          {
            path,
            code: 'unknown_field',
            message,
            severity: 'error' as const,
            action: 'Remove the unknown field(s) or use the correct contract field names.',
          },
        ];
      }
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
      return [mapped];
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
  if (resolved.knownWorkflowVersions !== undefined) {
    ctx.knownWorkflowVersions = resolved.knownWorkflowVersions;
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
  if (
    node.type === 'agent' ||
    node.type === 'llm' ||
    node.type === 'script' ||
    node.type === 'transform' ||
    node.type === 'http' ||
    node.type === 'tool'
  ) {
    schema = node.outputSchema;
  }
  if (schema === undefined) {
    return { ok: true, errors: [] };
  }
  return validateJsonSchemaValue(schema, value);
}
