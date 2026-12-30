import type { AgentBudget, AgentDefinition, BudgetExtension } from '../domain/agent-definition.ts';
import { codedRunError } from '../domain/errors.ts';
import type { Expr } from '../domain/expr.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { bindCapabilitySetTools, capabilityNoteProviders } from './agent-identity.ts';
import {
  type BudgetState,
  effectiveDeadlineAt,
  effectiveSteps,
  effectiveTokens,
} from './budget.ts';
import type { CapabilitySet, CapabilityUniverse } from './capability-set.ts';
import { projectToolRegistry, resolveCapabilitySet } from './capability-set.ts';
import { compileOrThrow, type Plan } from './compile.ts';
import { evalExpr } from './expr-eval.ts';
import type { GraphOpts } from './graph.ts';
import { inheritedCapabilityUniverse } from './graph-spawn.ts';
import type { LlmNoteProvider } from './llm-notes.ts';
import type { PackRunMap } from './packs/pack-run.ts';
import { createLoadToolsTool } from './tools/create-load-tools-tool.ts';
import { LOAD_TOOLS_NAME } from './tools/exposure.ts';

export const MAX_HANDOFF_HOPS = 16;
export const STATE_HANDOFF_HOPS_KEY = '$handoffHops';

export interface HandoffNodeSpec {
  type: 'control:handoff';
  agentId: string | Expr;
  input: Expr | Record<string, Expr | unknown>;
}
export interface HandoffSlots {
  input: unknown;
  state: Record<string, unknown>;
  output: unknown;
  resume: unknown;
}
export interface HandoffEmission {
  type: 'agent.handoff';
  metadata: {
    agentId: string;
    handoff: true;
  };
}
export interface MergedHandoffBudget {
  budget: AgentBudget | undefined;
  extend: BudgetExtension | undefined;
  deadlineAt: number | undefined;
}
export interface HandoffPrepareResult {
  agent: AgentDefinition;
  plan: Plan;
  input: unknown;
  toolRegistry: Map<string, ToolDefinition>;
  packOutputs: PackRunMap;
  capabilitySet: CapabilitySet;
  universe: CapabilityUniverse;
  capabilityNotes: LlmNoteProvider[];
  startNodeId: string;
  emission: HandoffEmission;
  extend?: BudgetExtension;
  deadlineAt?: number;
  nextHops: number;
}

function stricterLimit(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) {
    return b;
  }
  if (b === undefined) {
    return a;
  }
  return Math.min(a, b);
}

/**
 * Merges the active parent budget with a handoff target's budget, keeping the
 * stricter limit for steps, tokens, and deadline so handoffs can never drop or
 * widen an active budget.
 */
export function mergeHandoffBudget(
  parentState: BudgetState,
  targetBudget: AgentBudget | undefined,
): MergedHandoffBudget {
  const parentSteps = effectiveSteps(parentState);
  const parentTokens = effectiveTokens(parentState);
  const parentDeadlineAt = effectiveDeadlineAt(parentState);
  const targetDeadlineAt =
    targetBudget?.deadlineMs === undefined
      ? undefined
      : parentState.startedAt + targetBudget.deadlineMs;

  const maxSteps = stricterLimit(parentSteps, targetBudget?.maxSteps);
  const maxTokens = stricterLimit(parentTokens, targetBudget?.maxTokens);
  const deadlineAt = stricterLimit(parentDeadlineAt, targetDeadlineAt);
  const deadlineMs =
    deadlineAt === undefined ? undefined : Math.max(1, deadlineAt - parentState.startedAt);

  if (
    parentState.budget === undefined &&
    targetBudget === undefined &&
    maxSteps === undefined &&
    maxTokens === undefined &&
    deadlineMs === undefined
  ) {
    return { budget: undefined, extend: undefined, deadlineAt: undefined };
  }

  const base = { ...(parentState.budget ?? {}), ...(targetBudget ?? {}) };
  const budget: AgentBudget = {
    ...base,
    ...(maxSteps === undefined ? {} : { maxSteps }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
    ...(deadlineMs === undefined ? {} : { deadlineMs }),
  };
  if (maxSteps === undefined) {
    delete budget.maxSteps;
  }
  if (maxTokens === undefined) {
    delete budget.maxTokens;
  }
  if (deadlineMs === undefined) {
    delete budget.deadlineMs;
  }
  return {
    budget,
    extend: undefined,
    deadlineAt,
  };
}

function evalHandoffValue(v: unknown, slots: HandoffSlots): unknown {
  if (typeof v === 'string' && v.trim().startsWith('$')) {
    return evalExpr(v, slots);
  }
  return v;
}
function evalHandoffInput(
  raw: Expr | Record<string, Expr | unknown>,
  slots: HandoffSlots,
): unknown {
  if (typeof raw === 'string') {
    return evalHandoffValue(raw, slots);
  }
  if (!raw || typeof raw !== 'object') {
    return raw;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    out[k] = evalHandoffValue(v, slots);
  }
  return out;
}
function resolveAgentId(raw: string | Expr, slots: HandoffSlots): string {
  const val = evalHandoffValue(raw, slots);
  if (typeof val !== 'string' || !val) {
    throw codedRunError('handoff_target', `handoff agentId must be string, got ${String(val)}`);
  }
  return val;
}
export function prepareHandoff(
  node: HandoffNodeSpec,
  parent: GraphOpts,
  slots: HandoffSlots,
  parentBudgetState?: BudgetState,
): HandoffPrepareResult {
  if (parent.headless) {
    throw codedRunError('handoff_in_headless', 'handoff is not allowed in a headless child run');
  }
  const rawHops = slots.state[STATE_HANDOFF_HOPS_KEY];
  const currentHops =
    typeof rawHops === 'number' && Number.isInteger(rawHops) && rawHops >= 0 ? rawHops : 0;
  if (currentHops >= MAX_HANDOFF_HOPS) {
    throw codedRunError(
      'handoff_limit_exceeded',
      `handoff hop limit of ${MAX_HANDOFF_HOPS} reached`,
    );
  }
  const agentId = resolveAgentId(node.agentId, slots);
  if (agentId === parent.agent.id) {
    throw codedRunError('handoff_self', 'handoff onto the current speaker is not allowed');
  }
  const entry = parent.agents.list?.(parent.agent)?.find((e) => e.id === agentId);
  if (entry?.parentId != null) {
    if (entry.parentId !== parent.agent.id) {
      throw codedRunError('handoff_target', `handoff target "${agentId}" not found`);
    }
    throw codedRunError('handoff_target', `handoff onto a delegate is not allowed: ${agentId}`);
  }
  const def = parent.agents.resolve(agentId, parent.agent);
  if (!def) {
    throw codedRunError('handoff_target', `handoff target "${agentId}" not found`);
  }
  if (!def.model && !def.models) {
    throw codedRunError(
      'handoff_model_unresolved',
      `"${agentId}" has no model configured; handoff would strand the thread. Set its model in the project UI first.`,
    );
  }
  const effectiveParentState: BudgetState = parentBudgetState ?? {
    budget: parent.agent.budget,
    steps: 0,
    tokens: 0,
    startedAt: Date.now(),
  };
  const mergedBudget = mergeHandoffBudget(effectiveParentState, def.budget);
  const effectiveAgent: AgentDefinition =
    mergedBudget.budget === undefined
      ? def
      : {
          ...def,
          budget: mergedBudget.budget,
        };
  const plan = compileOrThrow(effectiveAgent, parent.logger);
  const startNodeId = Object.entries(plan.nodes).find(([, n]) => n.type === 'core:start')?.[0];
  if (!startNodeId) {
    throw codedRunError('start_count', `handoff target "${agentId}" missing start`);
  }
  const universe =
    parent.universe !== undefined
      ? { ...parent.universe, mode: effectiveAgent.mode }
      : inheritedCapabilityUniverse(parent, effectiveAgent, {
          hostTools: 'all',
          ...(parent.permissions !== undefined ? { permissions: parent.permissions } : {}),
        });
  const capabilitySet = resolveCapabilitySet(effectiveAgent, universe);
  if (capabilitySet.fatal.length > 0) {
    parent.logger?.warn(`[capabilities] handoff ${agentId}: ${capabilitySet.fatal.join('; ')}`);
  }
  const toolRegistry = projectToolRegistry(capabilitySet.registry);
  if (parent.universe === undefined && !toolRegistry.has(LOAD_TOOLS_NAME)) {
    toolRegistry.set(LOAD_TOOLS_NAME, createLoadToolsTool(toolRegistry));
  }
  bindCapabilitySetTools(effectiveAgent, capabilitySet, toolRegistry, parent.skills);
  return {
    agent: effectiveAgent,
    plan,
    input: evalHandoffInput(node.input, slots),
    toolRegistry,
    packOutputs: capabilitySet.packOutputs,
    capabilitySet,
    universe,
    capabilityNotes: capabilityNoteProviders(capabilitySet),
    startNodeId,
    emission: {
      type: 'agent.handoff',
      metadata: { agentId: effectiveAgent.id, handoff: true },
    },
    ...(mergedBudget.extend === undefined ? {} : { extend: mergedBudget.extend }),
    ...(mergedBudget.deadlineAt === undefined ? {} : { deadlineAt: mergedBudget.deadlineAt }),
    nextHops: currentHops + 1,
  };
}
