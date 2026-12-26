import type { AgentDefinition } from '../domain/agent-definition.ts';
import { codedRunError } from '../domain/errors.ts';
import type { Expr } from '../domain/expr.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { bindCapabilitySetTools, capabilityNoteProviders } from './agent-identity.ts';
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
): HandoffPrepareResult {
  if (parent.sandbox) {
    throw codedRunError('handoff_in_sandbox', 'handoff is not allowed in a sandboxed run');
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
  const plan = compileOrThrow(def, parent.logger);
  const startNodeId = Object.entries(plan.nodes).find(([, n]) => n.type === 'core:start')?.[0];
  if (!startNodeId) {
    throw codedRunError('start_count', `handoff target "${agentId}" missing start`);
  }
  const universe =
    parent.universe !== undefined
      ? { ...parent.universe, mode: def.mode }
      : inheritedCapabilityUniverse(parent, def, {
          hostTools: 'all',
          ...(parent.permissions !== undefined ? { permissions: parent.permissions } : {}),
        });
  const capabilitySet = resolveCapabilitySet(def, universe);
  if (capabilitySet.fatal.length > 0) {
    parent.logger?.warn(`[capabilities] handoff ${agentId}: ${capabilitySet.fatal.join('; ')}`);
  }
  const toolRegistry = projectToolRegistry(capabilitySet.registry);
  if (parent.universe === undefined && !toolRegistry.has(LOAD_TOOLS_NAME)) {
    toolRegistry.set(LOAD_TOOLS_NAME, createLoadToolsTool(toolRegistry));
  }
  bindCapabilitySetTools(def, capabilitySet, toolRegistry, parent.skills);
  return {
    agent: def,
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
      metadata: { agentId: def.id, handoff: true },
    },
  };
}
