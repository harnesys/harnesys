import type { SessionEvent } from '@harnesys/studio-shared';

export type GraphTraceEvent = Extract<SessionEvent, { type: 'graph.trace' }>;
type ModelUsageEvent = Extract<SessionEvent, { type: 'model.usage' }>;

export interface GraphTraceUsage {
  model: string;
  promptTokens: number;
  generatedTokens: number;
  costUsd?: number;
  purpose?: string;
}

export interface GraphTraceEdge {
  toNodeId: string;
  when?: string;
  jump?: boolean;
}

export interface GraphTraceStep {
  step: number;
  nodeId: string;
  nodeType: string;
  status: 'running' | 'ok' | 'waiting' | 'error';
  durationMs?: number;
  route?: string | null;
  confidence?: number;
  fallback?: boolean;
  error?: string;
  model?: string;
  usage: GraphTraceUsage[];
  edge?: GraphTraceEdge;
}

export interface GraphTraceRun {
  runId: string;
  steps: GraphTraceStep[];
  completed: boolean;
  failed?: string;
}

function findStep(run: GraphTraceRun, nodeId: string | undefined): GraphTraceStep | undefined {
  for (let index = run.steps.length - 1; index >= 0; index -= 1) {
    const step = run.steps[index];
    if (step && step.nodeId === nodeId && step.status === 'running') {
      return step;
    }
  }
  for (let index = run.steps.length - 1; index >= 0; index -= 1) {
    const step = run.steps[index];
    if (step && step.nodeId === nodeId) {
      return step;
    }
  }
  return run.steps[run.steps.length - 1];
}

function applyNodeStarted(run: GraphTraceRun, event: GraphTraceEvent): void {
  for (const previous of run.steps) {
    if (previous.status === 'running') {
      previous.status = 'ok';
    }
  }
  run.steps.push({
    step: run.steps.length + 1,
    nodeId: event.nodeId ?? '?',
    nodeType: event.nodeType ?? '',
    status: 'running',
    usage: [],
  });
}

function applyNodeCompleted(run: GraphTraceRun, event: GraphTraceEvent): void {
  const step = findStep(run, event.nodeId);
  if (!step) {
    return;
  }
  step.status = event.status === 'waiting' || event.status === 'error' ? event.status : 'ok';
  if (event.durationMs !== undefined) {
    step.durationMs = event.durationMs;
  }
  if (event.route !== undefined) {
    step.route = event.route;
  }
  if (event.confidence !== undefined) {
    step.confidence = event.confidence;
  }
  if (event.fallback === true) {
    step.fallback = true;
  }
  if (event.error !== undefined) {
    step.error = event.error;
  }
  if (event.model !== undefined) {
    step.model = event.model;
  }
}

function applyEdgeEvent(run: GraphTraceRun, event: GraphTraceEvent): void {
  if (event.toNodeId === undefined) {
    return;
  }
  const step =
    [...run.steps].reverse().find((item) => item.nodeId === event.fromNodeId) ??
    run.steps[run.steps.length - 1];
  if (!step) {
    return;
  }
  step.edge = {
    toNodeId: event.toNodeId,
    ...(event.when !== undefined ? { when: event.when } : {}),
    ...(event.jump === true ? { jump: true } : {}),
  };
}

function applyTraceEvent(run: GraphTraceRun, event: GraphTraceEvent): void {
  if (event.phase === 'node.started') {
    applyNodeStarted(run, event);
  } else if (event.phase === 'node.completed') {
    applyNodeCompleted(run, event);
  } else {
    applyEdgeEvent(run, event);
  }
}

function applyUsageEvent(run: GraphTraceRun, event: ModelUsageEvent): void {
  if (event.purpose?.startsWith('memory.')) {
    return;
  }
  let step: GraphTraceStep | undefined;
  for (let index = run.steps.length - 1; index >= 0; index -= 1) {
    const candidate = run.steps[index];
    if (candidate && candidate.status === 'running') {
      step = candidate;
      break;
    }
  }
  if (!step) {
    return;
  }
  step.usage.push({
    model: event.usage.model,
    promptTokens: event.usage.promptTokens,
    generatedTokens: event.usage.generatedTokens,
    ...(event.costUsd !== undefined ? { costUsd: event.costUsd } : {}),
    ...(event.purpose !== undefined ? { purpose: event.purpose } : {}),
  });
}

function finalizeRun(run: GraphTraceRun): void {
  for (const step of run.steps) {
    if (step.status !== 'running') {
      continue;
    }
    if (run.failed !== undefined) {
      step.status = 'error';
      step.error ??= run.failed;
    } else if (run.completed) {
      step.status = 'ok';
    }
  }
}

function applyRunEvent(run: GraphTraceRun, event: SessionEvent): void {
  if (event.type === 'graph.trace') {
    applyTraceEvent(run, event);
    return;
  }
  if (event.type === 'model.usage') {
    applyUsageEvent(run, event);
    return;
  }
  if (event.type === 'run.completed') {
    run.completed = true;
    return;
  }
  if (event.type === 'run.failed') {
    run.failed = event.message;
    return;
  }
  if (event.type === 'run.cancelled') {
    run.failed = event.reason;
    return;
  }
  if (event.type === 'error') {
    run.failed = event.code === 'cancelled' ? 'cancelled' : event.message;
  }
}

export function activeStepOf(
  run: GraphTraceRun,
  selectedStep: number | null,
): GraphTraceStep | undefined {
  if (selectedStep !== null) {
    const chosen = run.steps.find((step) => step.step === selectedStep);
    if (chosen) {
      return chosen;
    }
  }
  for (let index = run.steps.length - 1; index >= 0; index -= 1) {
    const step = run.steps[index];
    if (step?.status === 'running') {
      return step;
    }
  }
  return run.steps[run.steps.length - 1];
}

export function collectGraphTraceRuns(events: readonly SessionEvent[]): GraphTraceRun[] {
  const runIds = new Set<string>();
  for (const event of events) {
    if (event.type === 'graph.trace' && event.runId) {
      runIds.add(event.runId);
    }
  }
  if (runIds.size === 0) {
    return [];
  }
  const runs = new Map<string, GraphTraceRun>();
  for (const runId of runIds) {
    runs.set(runId, { runId, steps: [], completed: false });
  }
  for (const event of events) {
    const run = event.runId === undefined ? undefined : runs.get(event.runId);
    if (run) {
      applyRunEvent(run, event);
    }
  }
  for (const run of runs.values()) {
    finalizeRun(run);
  }
  return [...runs.values()];
}
