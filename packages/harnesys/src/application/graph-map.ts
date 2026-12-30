import {
  CHARS_PER_TOKEN_ESTIMATE,
  MAP_ITEM_LIMIT,
  RUN_TERMINAL_EVENT_TYPES,
  STATE_HANDOFF_AGENT_ID_KEY,
  STATE_MAP_INSTRUCTION_KEY,
  STATE_MAP_ITEMS_KEY,
  STATE_MAP_MAX_TOKENS_KEY,
  STATE_SPAWNS_KEY,
} from '../constants.ts';
import type {
  AgentDefinition,
  AgentGraph,
  MapInstruction,
  MapMaxTokensPerItem,
  Node,
} from '../domain/agent-definition.ts';
import { codedRunError } from '../domain/errors.ts';
import type { Expr } from '../domain/expr.ts';
import type { Event, Snapshot } from '../domain/snapshot.ts';
import type { RuntimeState } from '../ports/runtime-state.ts';
import type { Plan } from './compile.ts';
import { compileOrThrow } from './compile.ts';
import { evalExpr } from './expr-eval.ts';
import type { GraphOpts } from './graph.ts';
import { mkSnap, type SnapCtx } from './graph-snap.ts';
import { childFailureEvent } from './graph-spawn.ts';
import type { LlmNoteProvider } from './llm-notes.ts';
import type { PackRunMap } from './packs/pack-run.ts';
export interface MapNodeSpec {
  type: 'control:map';
  items: Expr;
  enter: string;
  body: string[];
  concurrency: Expr | 'parallel' | 'sequential';
  barrier?: {
    policy: 'all';
  };
  timeoutMs?: number;
  onTimeout?: 'fail' | 'partial';
  instruction?: MapInstruction;
  maxTokensPerItem?: MapMaxTokensPerItem;
}
export interface MapResultItem {
  index: number;
  item: unknown;
  output: unknown | null;
  error?: {
    code: string;
    message: string;
  };
}
export interface MapEmission {
  type: 'map.item.started' | 'map.item.completed' | 'map.item.failed';
  metadata: {
    nodeId: string;
    index: number;
    workerId: string;
    code?: string;
    message?: string;
  };
}
export interface MapNodeOutcome {
  results: MapResultItem[];
  emissions: MapEmission[];
  timedOut: boolean;
  tokens: number;
}
export interface MapSlots {
  input: unknown;
  state: Record<string, unknown>;
  output: unknown;
  resume: unknown;
}
const MAP_START_ID = '__map_start';
function resolveConcurrency(
  c: Expr | 'parallel' | 'sequential',
  slots: MapSlots,
): 'parallel' | 'sequential' {
  if (c === 'parallel' || c === 'sequential') {
    return c;
  }
  if (typeof c === 'string' && c.trim().startsWith('$')) {
    const val = evalExpr(c, slots);
    if (val === 'parallel' || val === 'sequential') {
      return val;
    }
    throw codedRunError('concurrency_invalid', `invalid concurrency ${String(val)}`);
  }
  throw codedRunError('concurrency_invalid', `invalid concurrency ${String(c)}`);
}
function buildWorkerGraph(parent: AgentGraph, enter: string, body: string[]): AgentGraph {
  const bodySet = new Set(body);
  const nodes: Record<string, Node> = {
    [MAP_START_ID]: { type: 'core:start' },
  };
  for (const id of body) {
    const n = parent.nodes[id];
    if (!n) {
      throw codedRunError('map_body_unknown', `map body id "${id}" not in nodes`);
    }
    if (n.type === 'control:yield') {
      nodes[id] = {
        type: 'core:end',
        ...(n.value !== undefined ? { output: n.value } : {}),
      };
    } else {
      nodes[id] = n;
    }
  }
  const edges = [
    { from: MAP_START_ID, to: enter },
    ...parent.edges.filter((e) => bodySet.has(e.from) && bodySet.has(e.to)),
  ];
  return { nodes, edges };
}
function workerOutputFromState(state: Record<string, unknown>, snap: Snapshot | null): unknown {
  if (snap?.status === 'completed') {
    const msgs = state.messages;
    if (Array.isArray(msgs) && msgs.length > 0) {
      return msgs[msgs.length - 1];
    }
    return state;
  }
  return null;
}
function validateWorkerOutput(out: unknown): {
  code: string;
  message: string;
} | null {
  const rec = out && typeof out === 'object' ? (out as Record<string, unknown>) : null;
  if (!rec) {
    return { code: 'map_item_empty', message: 'map worker produced no output' };
  }
  const hasToolCalls = Array.isArray(rec.toolCalls) && rec.toolCalls.length > 0;
  if (rec.finishReason === 'tool-calls' || hasToolCalls) {
    return {
      code: 'map_item_tool_call',
      message: 'map worker ended with a tool call; map body cannot execute tools',
    };
  }
  if (typeof rec.content !== 'string' || !rec.content.trim()) {
    return { code: 'map_item_empty', message: 'map worker returned empty output' };
  }
  return null;
}
function errorCodeOf(err: unknown): string {
  if (err && typeof err === 'object' && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return 'map_worker_failed';
}

function errorMessageOf(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'map worker failed';
}

function workerTokensOf(snap: Snapshot | null): number {
  const budgetTokens = snap?.cursor?.budget?.tokens;
  if (typeof budgetTokens === 'number' && Number.isFinite(budgetTokens) && budgetTokens > 0) {
    return budgetTokens;
  }
  const usageTokens = (snap as { usage?: { tokens?: unknown } } | null)?.usage?.tokens;
  if (typeof usageTokens === 'number' && Number.isFinite(usageTokens) && usageTokens > 0) {
    return usageTokens;
  }
  return 0;
}

interface OneWorkerOutcome {
  result: MapResultItem;
  tokens: number;
}

interface SeedWorkerArgs {
  child: RuntimeState;
  parentState: Record<string, unknown>;
  parentOpts: GraphOpts;
  runId: string;
  item: unknown;
  index: number;
  instruction?: MapInstruction;
}
const WORKER_STATE_DROP_KEYS = [
  STATE_SPAWNS_KEY,
  STATE_HANDOFF_AGENT_ID_KEY,
  STATE_MAP_ITEMS_KEY,
  STATE_MAP_INSTRUCTION_KEY,
  STATE_MAP_MAX_TOKENS_KEY,
  '$resume',
];
const mapWorkerNote: LlmNoteProvider = () => [
  {
    tag: 'map_worker',
    text: 'You are a map worker handling one item of a fan-out. Tools are not available in this run: never emit a tool call (map included). Answer with plain text for the current Map item only.',
  },
];
function renderMapInstruction(template: MapInstruction, itemText: string, index: number): string {
  return template.split('$index').join(String(index)).split('$item').join(itemText);
}
function mapItemInput(
  index: number,
  item: unknown,
  instruction?: MapInstruction,
): {
  text: string;
} {
  const itemText = typeof item === 'string' ? item : JSON.stringify(item, null, 2);
  if (instruction && instruction.trim().length > 0) {
    return {
      text: `${renderMapInstruction(instruction, itemText, index)}\n\nMap item [${index}]:\n${itemText}`,
    };
  }
  return {
    text: `Map item [${index}]:\n${itemText}\n\nRespond with the result for this item only.`,
  };
}
function truncateToMaxTokens(content: string, maxTokens: MapMaxTokensPerItem): string {
  return content.slice(0, maxTokens * CHARS_PER_TOKEN_ESTIMATE);
}
async function seedWorkerState(args: SeedWorkerArgs): Promise<void> {
  const { child, parentState, parentOpts, runId, item, index, instruction } = args;
  const parentSnap = await parentOpts.state.load();
  const state = structuredClone(parentState) as Record<string, unknown>;
  for (const key of WORKER_STATE_DROP_KEYS) {
    delete state[key];
  }
  const input = mapItemInput(index, item, instruction);
  state.messages = [];
  const ctx: SnapCtx = {
    sessionId: child.sessionId,
    runId,
    seq: 0,
    agentJson: JSON.stringify(parentOpts.agent),
    orderJson: JSON.stringify(parentOpts.plan.order),
    input,
    state,
    cur: MAP_START_ID,
    steps: 0,
    tokens: 0,
    startedAt: Date.now(),
    nodeStep: 0,
    stops: 0,
  };
  const snap = mkSnap(ctx, 'running');
  if (parentSnap?.definitionHash) {
    snap.definitionHash = parentSnap.definitionHash;
  }
  if (parentSnap?.planHash) {
    snap.planHash = parentSnap.planHash;
  }
  await child.commit(snap, [], { kind: 'recorded', sequence: 0 });
}
type ChildRunner = (opts: GraphOpts) => AsyncIterable<Event>;
interface RunWorkerArgs {
  parent: GraphOpts;
  index: number;
  item: unknown;
  workerId: string;
  workerDef: AgentDefinition;
  workerPlan: Plan;
  parentState: Record<string, unknown>;
  runChild: ChildRunner;
  signal: AbortSignal;
  instruction?: MapInstruction;
  maxTokensPerItem?: MapMaxTokensPerItem;
}
async function runOneWorker(args: RunWorkerArgs): Promise<OneWorkerOutcome> {
  const {
    parent,
    index,
    item,
    workerId,
    workerDef,
    workerPlan,
    parentState,
    runChild,
    signal,
    instruction,
    maxTokensPerItem,
  } = args;
  const child = parent.state.child(workerId);
  const runId = workerId;
  let terminalEventSeen = false;
  const failChild = (error: { code: string; message: string }): void => {
    if (terminalEventSeen) {
      return;
    }
    terminalEventSeen = true;
    parent.childJournal?.(
      workerId,
      childFailureEvent({
        spawnId: workerId,
        agentId: workerDef.id,
        sessionId: child.sessionId,
        code: error.code,
        message: error.message,
      }),
    );
  };
  try {
    await parent.ensureChildRun?.(workerId, workerDef.id, workerDef.name);
    await seedWorkerState({
      child,
      parentState,
      parentOpts: parent,
      runId,
      item,
      index,
      instruction,
    });
  } catch (err) {
    const error = { code: errorCodeOf(err), message: errorMessageOf(err) };
    failChild(error);
    return {
      result: {
        index,
        item,
        output: null,
        error,
      },
      tokens: 0,
    };
  }
  const workerPackOutputs: PackRunMap = new Map(
    [...(parent.packOutputs ?? new Map())].map(([name, output]) => [
      name,
      { ...output, tools: [], skills: [], notes: [], instructions: '' },
    ]),
  );
  const childOpts: GraphOpts = {
    agent: workerDef,
    input: mapItemInput(index, item, instruction),
    inputRecorded: true,
    state: child,
    runId: workerId,
    permissions: parent.permissions,
    paths: parent.paths,
    process: parent.process,
    models: parent.models,
    ...(parent.modelGate !== undefined ? { modelGate: parent.modelGate } : {}),
    fileAccess: parent.fileAccess,
    toolRegistry: new Map(),
    plan: workerPlan,
    toolMessages: parent.toolMessages,
    mergeState: parent.mergeState,
    signal,
    notes: [...(parent.notes ?? []), mapWorkerNote],
    contextNote: parent.contextNote,
    contextEntries: parent.contextEntries,
    packOutputs: workerPackOutputs,
    universe: parent.universe,
    skills: undefined,
    agents: parent.agents,
    stream: parent.stream,
    childJournal: parent.childJournal,
    ensureChildRun: parent.ensureChildRun,
    logger: parent.logger,
    headless: true,
    ...(parent.osSandbox !== undefined ? { osSandbox: parent.osSandbox } : {}),
    mapContext: { item, index },
  };
  try {
    for await (const ev of runChild(childOpts)) {
      if (RUN_TERMINAL_EVENT_TYPES.has(ev.type)) {
        terminalEventSeen = true;
      }
      parent.childJournal?.(workerId, ev);
    }
  } catch (err) {
    const error = { code: errorCodeOf(err), message: errorMessageOf(err) };
    failChild(error);
    const failedSnap = await Promise.resolve(child.load()).catch(() => null);
    return {
      result: {
        index,
        item,
        output: null,
        error,
      },
      tokens: workerTokensOf(failedSnap),
    };
  }
  const snap = await child.load();
  const tokens = workerTokensOf(snap);
  const rec = (snap?.state as Record<string, unknown>) ?? {};
  const status = snap?.status ?? 'failed';
  if (status === 'completed') {
    const out = workerOutputFromState(rec, snap);
    const invalid = validateWorkerOutput(out);
    if (invalid) {
      failChild(invalid);
      return { result: { index, item, output: null, error: invalid }, tokens };
    }
    if (maxTokensPerItem !== undefined) {
      const recOut = out as Record<string, unknown>;
      const content = recOut.content as string;
      return {
        result: {
          index,
          item,
          output: { ...recOut, content: truncateToMaxTokens(content, maxTokensPerItem) },
        },
        tokens,
      };
    }
    return { result: { index, item, output: out }, tokens };
  }
  if (status === 'cancelled' || signal.aborted) {
    const error = { code: 'timeout', message: 'map worker aborted' };
    failChild(error);
    return {
      result: {
        index,
        item,
        output: null,
        error,
      },
      tokens,
    };
  }
  const error = { code: status, message: `map worker ended with status ${status}` };
  failChild(error);
  return {
    result: {
      index,
      item,
      output: null,
      error,
    },
    tokens,
  };
}
export interface PreparedMap {
  items: unknown[];
  concurrency: 'parallel' | 'sequential';
  workerDef: AgentDefinition;
  workerPlan: Plan;
  timeoutMs?: number;
  onTimeout: 'fail' | 'partial';
  nodeId: string;
  instruction?: MapInstruction;
  maxTokensPerItem?: MapMaxTokensPerItem;
}
export function prepareMap(
  node: MapNodeSpec,
  parent: GraphOpts,
  slots: MapSlots,
  nodeId: string,
  remainingTokens?: number,
): PreparedMap {
  if (node.barrier !== undefined && node.barrier.policy !== 'all') {
    throw codedRunError('barrier_policy', 'barrier.policy must be "all"');
  }
  const raw = evalExpr(node.items, slots);
  if (!Array.isArray(raw)) {
    throw codedRunError('map_items_shape', 'map items must be an array');
  }
  if (raw.length > MAP_ITEM_LIMIT) {
    throw codedRunError('map_item_limit', `map items exceed limit ${MAP_ITEM_LIMIT}`);
  }
  const concurrency = resolveConcurrency(node.concurrency, slots);
  const stateInstruction = slots.state[STATE_MAP_INSTRUCTION_KEY];
  const instruction =
    typeof stateInstruction === 'string' && stateInstruction.trim().length > 0
      ? stateInstruction
      : node.instruction;
  const stateMaxTokens = slots.state[STATE_MAP_MAX_TOKENS_KEY];
  const maxTokensPerItem =
    typeof stateMaxTokens === 'number' && Number.isInteger(stateMaxTokens) && stateMaxTokens >= 1
      ? stateMaxTokens
      : node.maxTokensPerItem;
  const graph = buildWorkerGraph(parent.agent.graph, node.enter, node.body);
  const cappedMaxTokens =
    remainingTokens !== undefined && Number.isFinite(remainingTokens)
      ? Math.max(1, Math.floor(remainingTokens))
      : parent.agent.budget?.maxTokens;
  const workerBudget = parent.agent.budget
    ? {
        ...parent.agent.budget,
        ...(cappedMaxTokens === undefined ? {} : { maxTokens: cappedMaxTokens }),
        policy: 'error' as const,
      }
    : {
        maxSteps: 50,
        ...(cappedMaxTokens === undefined ? {} : { maxTokens: cappedMaxTokens }),
        policy: 'error' as const,
      };
  const workerDef: AgentDefinition = {
    ...parent.agent,
    graph,
    budget: workerBudget,
  };
  const workerPlan = compileOrThrow(workerDef, parent.logger);
  const onTimeout = node.onTimeout ?? 'fail';
  return {
    items: raw,
    concurrency,
    workerDef,
    workerPlan,
    timeoutMs: node.timeoutMs,
    onTimeout,
    nodeId,
    ...(instruction !== undefined ? { instruction } : {}),
    ...(maxTokensPerItem !== undefined ? { maxTokensPerItem } : {}),
  };
}
export async function* executeMap(
  prepared: PreparedMap,
  parent: GraphOpts,
  parentState: Record<string, unknown>,
  runChild: ChildRunner,
  onWorkerTokens?: (delta: number) => void,
): AsyncGenerator<MapEmission, MapNodeOutcome, void> {
  const {
    items,
    concurrency,
    workerDef,
    workerPlan,
    timeoutMs,
    onTimeout,
    nodeId,
    instruction,
    maxTokensPerItem,
  } = prepared;
  const results: MapResultItem[] = new Array(items.length);
  if (items.length === 0) {
    return { results: [], emissions: [], timedOut: false, tokens: 0 };
  }
  const workerIds = items.map(() => crypto.randomUUID());
  for (let i = 0; i < items.length; i += 1) {
    yield {
      type: 'map.item.started',
      metadata: { nodeId, index: i, workerId: workerIds[i] as string },
    };
  }
  const ac = new AbortController();
  const onParentAbort = (): void => ac.abort(parent.signal?.reason);
  parent.signal?.addEventListener('abort', onParentAbort, { once: true });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs !== undefined) {
    timer = setTimeout(() => {
      timedOut = true;
      ac.abort('map_timeout');
    }, timeoutMs);
  }
  let totalTokens = 0;
  const recordTokens = (delta: number): void => {
    if (delta > 0) {
      totalTokens += delta;
      onWorkerTokens?.(delta);
    }
  };
  const runIdx = (index: number): Promise<OneWorkerOutcome> =>
    runOneWorker({
      parent,
      index,
      item: items[index],
      workerId: workerIds[index] as string,
      workerDef,
      workerPlan,
      parentState,
      runChild,
      signal: ac.signal,
      ...(instruction !== undefined ? { instruction } : {}),
      ...(maxTokensPerItem !== undefined ? { maxTokensPerItem } : {}),
    });
  const emissionOf = (item: MapResultItem): MapEmission => {
    const workerId = workerIds[item.index] as string;
    if (item.error) {
      return {
        type: 'map.item.failed',
        metadata: {
          nodeId,
          index: item.index,
          workerId,
          code: item.error.code,
          message: item.error.message,
        },
      };
    }
    return {
      type: 'map.item.completed',
      metadata: { nodeId, index: item.index, workerId },
    };
  };
  const emissions: MapEmission[] = [];
  try {
    if (concurrency === 'sequential') {
      for (let i = 0; i < items.length; i += 1) {
        if (ac.signal.aborted) {
          for (let j = i; j < items.length; j += 1) {
            results[j] = {
              index: j,
              item: items[j],
              output: null,
              error: { code: 'timeout', message: 'map timed out' },
            };
            const emission = emissionOf(results[j] as MapResultItem);
            emissions.push(emission);
            yield emission;
          }
          break;
        }
        const workerOutcome = await runIdx(i);
        recordTokens(workerOutcome.tokens);
        results[i] = workerOutcome.result;
        const emission = emissionOf(workerOutcome.result);
        emissions.push(emission);
        yield emission;
      }
    } else {
      const pending = new Map(
        items.map((_, i) => [
          i,
          runIdx(i).then((workerOutcome) => {
            recordTokens(workerOutcome.tokens);
            results[i] = workerOutcome.result;
            return workerOutcome.result;
          }),
        ]),
      );
      while (pending.size > 0) {
        const settled = await Promise.race(
          [...pending.entries()].map(([index, promise]) =>
            promise.then((result) => ({ index, result })),
          ),
        );
        pending.delete(settled.index);
        const emission = emissionOf(settled.result);
        emissions.push(emission);
        yield emission;
      }
    }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    parent.signal?.removeEventListener('abort', onParentAbort);
  }
  if (timedOut && onTimeout === 'fail') {
    throw codedRunError('map_timeout', `map timed out after ${timeoutMs}ms`);
  }
  return { results: results.filter(Boolean), emissions, timedOut, tokens: totalTokens };
}
