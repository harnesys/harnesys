import {
  WORKFLOW_SUBFLOW_MAX_DEPTH,
  type WorkflowEstimate,
  type WorkflowLimits,
  type WorkflowPhase,
  type WorkflowPreflightResponse,
  type WorkflowPreflightScript,
  type WorkflowPreflightWarning,
  type WorkflowSpec,
} from '@harnesys/contracts';
import { preflightWorkflow } from 'harnesys';
import {
  collectWorkflowSubflowRefs,
  type WorkflowSubflowRef,
} from '../../../domain/workflow/definition/workflow-export.ts';
import { addEstimates } from '../../../domain/workflow/definition/workflow-preflight.ts';
import { preflightWarning, warningKey } from './workflow-preflight-warnings.ts';

export { dedupeWorkflowPreflightWarnings } from './workflow-preflight-warnings.ts';

export type WorkflowSubflowResolution =
  | { ok: true; spec: WorkflowSpec }
  | { ok: false; missing: 'workflow' | 'version' };

export type WorkflowSubflowResolver = (
  workflowId: string,
  versionId?: string,
) => Promise<WorkflowSubflowResolution>;

export interface ExpandWorkflowPreflightInput {
  spec: WorkflowSpec;
  inputs?: Record<string, unknown>;
  limits?: Partial<WorkflowLimits>;
  resolveSubflow: WorkflowSubflowResolver;
  /** Workflow id of the root target (spec/version preflight) used to preserve self-reference handling. */
  currentWorkflowId?: string;
  /** Root workflow identity used to detect direct cycles back to the root. */
  rootWorkflow?: { workflowId?: string; versionId?: string };
  maxDepth?: number;
}

export interface ExpandedWorkflowPreflight {
  preflight: WorkflowPreflightResponse;
  /** Parent spec plus every resolved child spec. */
  expandedSpecs: WorkflowSpec[];
}

interface PreflightAccumulator {
  phases: WorkflowPhase[];
  limits: WorkflowLimits;
  steps: WorkflowEstimate;
  agentCalls: WorkflowEstimate;
  costUsd: WorkflowEstimate;
  agents: Map<string, { nodeIds: Set<string>; calls: WorkflowEstimate }>;
  scripts: Map<string, WorkflowPreflightScript>;
  warnings: WorkflowPreflightWarning[];
  warningKeys: Set<string>;
  confirmationRequired: boolean;
  expandedSpecs: WorkflowSpec[];
  expandedSpecSet: Set<WorkflowSpec>;
}

interface ExpansionContext {
  limits: Partial<WorkflowLimits>;
  maxDepth: number;
  resolveSubflow: WorkflowSubflowResolver;
}

type RefResolution =
  | { kind: 'skip' }
  | { kind: 'warning'; warning: WorkflowPreflightWarning }
  | { kind: 'child'; spec: WorkflowSpec; key: string };

function addWarning(accumulator: PreflightAccumulator, warning: WorkflowPreflightWarning): void {
  const key = warningKey(warning);
  if (accumulator.warningKeys.has(key)) {
    return;
  }
  accumulator.warningKeys.add(key);
  accumulator.warnings.push(warning);
}

function addScript(accumulator: PreflightAccumulator, script: WorkflowPreflightScript): void {
  const key = `${script.nodeId}\0${script.command}`;
  if (accumulator.scripts.has(key)) {
    return;
  }
  accumulator.scripts.set(key, script);
}

function addAgent(
  accumulator: PreflightAccumulator,
  agentId: string,
  agent: { nodeIds: Iterable<string>; calls: WorkflowEstimate },
): void {
  const existing = accumulator.agents.get(agentId) ?? {
    nodeIds: new Set<string>(),
    calls: { kind: 'exact', value: 0 },
  };
  for (const nodeId of agent.nodeIds) {
    existing.nodeIds.add(nodeId);
  }
  existing.calls = addEstimates(existing.calls, agent.calls);
  accumulator.agents.set(agentId, existing);
}

function addExpandedSpec(accumulator: PreflightAccumulator, spec: WorkflowSpec): void {
  if (accumulator.expandedSpecSet.has(spec)) {
    return;
  }
  accumulator.expandedSpecSet.add(spec);
  accumulator.expandedSpecs.push(spec);
}

function missingWarning(
  nodeId: string,
  workflowId: string,
  versionId: string | undefined,
  missing: 'workflow' | 'version',
): WorkflowPreflightWarning {
  if (missing === 'workflow') {
    return preflightWarning(
      'subflow_dependency_missing',
      `subflow "${nodeId}" references missing or unpublished workflow ${workflowId}`,
      nodeId,
    );
  }
  const message =
    versionId === undefined
      ? `subflow "${nodeId}" references workflow ${workflowId} with no available version`
      : `subflow "${nodeId}" references missing or unpublished version ${versionId}`;
  return preflightWarning('subflow_version_missing', message, nodeId);
}

function createAccumulator(
  base: WorkflowPreflightResponse,
  spec: WorkflowSpec,
): PreflightAccumulator {
  const accumulator: PreflightAccumulator = {
    phases: [...base.phases],
    limits: base.limits,
    steps: base.steps,
    agentCalls: base.agentCalls,
    costUsd: base.costUsd,
    agents: new Map(),
    scripts: new Map(),
    warnings: [],
    warningKeys: new Set(),
    confirmationRequired: base.confirmationRequired,
    expandedSpecs: [],
    expandedSpecSet: new Set(),
  };
  for (const agent of base.agents) {
    addAgent(accumulator, agent.agentId, agent);
  }
  for (const script of base.scripts) {
    addScript(accumulator, script);
  }
  for (const warning of base.warnings) {
    addWarning(accumulator, warning);
  }
  addExpandedSpec(accumulator, spec);
  return accumulator;
}

function mergeChild(accumulator: PreflightAccumulator, child: PreflightAccumulator): void {
  accumulator.steps = addEstimates(accumulator.steps, child.steps);
  accumulator.agentCalls = addEstimates(accumulator.agentCalls, child.agentCalls);
  accumulator.costUsd = addEstimates(accumulator.costUsd, child.costUsd);
  accumulator.confirmationRequired = accumulator.confirmationRequired || child.confirmationRequired;
  for (const [agentId, entry] of child.agents) {
    addAgent(accumulator, agentId, entry);
  }
  for (const script of child.scripts.values()) {
    addScript(accumulator, script);
  }
  for (const warning of child.warnings) {
    if (warning.code === 'invalid_inputs') {
      continue;
    }
    addWarning(accumulator, warning);
  }
  for (const expanded of child.expandedSpecs) {
    addExpandedSpec(accumulator, expanded);
  }
}

async function resolveRef(
  context: ExpansionContext,
  ref: WorkflowSubflowRef,
  depth: number,
  path: ReadonlySet<string>,
  currentWorkflowId: string | undefined,
): Promise<RefResolution> {
  if (depth + 1 > context.maxDepth) {
    return {
      kind: 'warning',
      warning: preflightWarning(
        'subflow_depth_exceeded',
        `subflow "${ref.nodeId}" exceeds maximum subflow depth ${context.maxDepth}`,
        ref.nodeId,
      ),
    };
  }
  let resolution: WorkflowSubflowResolution;
  try {
    resolution = await context.resolveSubflow(ref.workflowId, ref.versionId);
  } catch (error) {
    return {
      kind: 'warning',
      warning: preflightWarning(
        'subflow_dependency_missing',
        `subflow "${ref.nodeId}" could not resolve workflow ${ref.workflowId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        ref.nodeId,
      ),
    };
  }
  if (!resolution.ok) {
    if (resolution.missing === 'workflow' && ref.workflowId === currentWorkflowId) {
      return { kind: 'skip' };
    }
    return {
      kind: 'warning',
      warning: missingWarning(ref.nodeId, ref.workflowId, ref.versionId, resolution.missing),
    };
  }
  const key = `${ref.workflowId}:${ref.versionId ?? ''}`;
  if (path.has(key)) {
    return {
      kind: 'warning',
      warning: preflightWarning(
        'subflow_cycle',
        `subflow "${ref.nodeId}" creates a cycle referencing workflow ${ref.workflowId}`,
        ref.nodeId,
      ),
    };
  }
  return { kind: 'child', spec: resolution.spec, key };
}

interface ExpandSpecInput {
  context: ExpansionContext;
  spec: WorkflowSpec;
  inputs: Record<string, unknown>;
  depth: number;
  path: ReadonlySet<string>;
  currentWorkflowId: string | undefined;
}

async function expandSpec(input: ExpandSpecInput): Promise<PreflightAccumulator> {
  const { context, spec, inputs, depth, path, currentWorkflowId } = input;
  const base = preflightWorkflow(spec, inputs, { limits: context.limits });
  const accumulator = createAccumulator(base, spec);
  for (const ref of collectWorkflowSubflowRefs(spec)) {
    const resolved = await resolveRef(context, ref, depth, path, currentWorkflowId);
    if (resolved.kind === 'warning') {
      addWarning(accumulator, resolved.warning);
      continue;
    }
    if (resolved.kind === 'skip') {
      continue;
    }
    const nextPath = new Set(path);
    nextPath.add(resolved.key);
    try {
      const child = await expandSpec({
        context,
        spec: resolved.spec,
        inputs: {},
        depth: depth + 1,
        path: nextPath,
        currentWorkflowId: undefined,
      });
      mergeChild(accumulator, child);
    } catch (error) {
      addWarning(
        accumulator,
        preflightWarning(
          'subflow_spec_invalid',
          `subflow "${ref.nodeId}" references an invalid workflow spec: ${
            error instanceof Error ? error.message : String(error)
          }`,
          ref.nodeId,
        ),
      );
    }
  }
  return accumulator;
}

/**
 * Builds a workflow preflight with subflows recursively expanded so that nested
 * scripts, agents, estimates, warnings, and `confirmationRequired` are reflected.
 */
export async function expandWorkflowPreflight(
  input: ExpandWorkflowPreflightInput,
): Promise<ExpandedWorkflowPreflight> {
  const context: ExpansionContext = {
    limits: input.limits ?? {},
    maxDepth: input.maxDepth ?? WORKFLOW_SUBFLOW_MAX_DEPTH,
    resolveSubflow: input.resolveSubflow,
  };
  const rootPath = new Set<string>();
  if (input.rootWorkflow?.workflowId !== undefined) {
    rootPath.add(`${input.rootWorkflow.workflowId}:`);
    if (input.rootWorkflow.versionId !== undefined) {
      rootPath.add(`${input.rootWorkflow.workflowId}:${input.rootWorkflow.versionId}`);
    }
  }
  const root = await expandSpec({
    context,
    spec: input.spec,
    inputs: input.inputs ?? {},
    depth: 0,
    path: rootPath,
    currentWorkflowId: input.currentWorkflowId,
  });
  const preflight: WorkflowPreflightResponse = {
    phases: root.phases,
    steps: root.steps,
    agentCalls: root.agentCalls,
    costUsd: root.costUsd,
    agents: [...root.agents.entries()].map(([agentId, entry]) => ({
      agentId,
      nodeIds: [...entry.nodeIds],
      calls: entry.calls,
    })),
    scripts: [...root.scripts.values()],
    warnings: root.warnings,
    limits: root.limits,
    confirmationRequired: root.confirmationRequired,
  };
  return { preflight, expandedSpecs: root.expandedSpecs };
}
