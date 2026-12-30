import { RUN_TERMINAL_EVENT_TYPES } from '../../constants.ts';
import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { PermissionMap } from '../../ports/permissions.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { bindCapabilitySetTools, capabilityNoteProviders } from '../agent-identity.ts';
import type { CapabilitySet, CapabilityUniverse } from '../capability-set.ts';
import { headlessUniverse, projectToolRegistry, resolveCapabilitySet } from '../capability-set.ts';
import { compileOrThrow } from '../compile.ts';
import type { GraphOpts } from '../graph.ts';
import {
  type ChildRunner,
  childFailureEvent,
  inheritedCapabilityUniverse,
} from '../graph-spawn.ts';
import type { PackRunMap } from '../packs/pack-run.ts';
import { intersectPermissions } from '../permissions.ts';

export interface HookDelegationResult {
  text: string;
  error?: string;
}

export async function delegateHookAgent(input: {
  parent: GraphOpts;
  def: AgentDefinition;
  prompt: string;
  runChild: ChildRunner;
}): Promise<HookDelegationResult> {
  const { parent, def, prompt, runChild } = input;
  const spawnId = crypto.randomUUID();
  const childDef: AgentDefinition = { ...def, hooks: undefined };
  const plan = compileOrThrow(childDef, parent.logger);
  const childState = parent.state.child(spawnId);
  const permissions = intersectPermissions(def.permissions ?? {}, parent.permissions ?? {});
  const { registry, packOutputs, capabilitySet, universe } = childRegistry(
    parent,
    childDef,
    permissions,
  );
  const delegatedAccess = await parent.delegatedAccessFor?.({ agent: childDef });
  for (const warning of delegatedAccess?.warnings ?? []) {
    parent.logger?.warn(`[delegated-access] ${warning}`);
  }
  const childOpts: GraphOpts = {
    agent: childDef,
    input: prompt,
    state: childState,
    permissions,
    paths: delegatedAccess?.paths ?? parent.paths,
    process: delegatedAccess?.process ?? parent.process,
    models: parent.models,
    fileAccess: delegatedAccess?.fileAccess ?? parent.fileAccess,
    ...(delegatedAccess?.runtime !== undefined ? { runtime: delegatedAccess.runtime } : {}),
    toolRegistry: registry,
    plan,
    toolMessages: parent.toolMessages,
    mergeState: parent.mergeState,
    signal: parent.signal,
    notes: parent.notes,
    capabilitySet,
    liveCapabilities: parent.liveCapabilities,
    capabilityNotes: capabilityNoteProviders(capabilitySet),
    contextNote: parent.contextNote,
    contextEntries: parent.contextEntries,
    packOutputs,
    universe,
    skills: parent.skills,
    env: parent.env,
    agents: parent.agents,
    stream: parent.stream,
    childJournal: parent.childJournal,
    ensureChildRun: parent.ensureChildRun,
    logger: parent.logger,
    headless: true,
    ...(parent.osSandbox !== undefined ? { osSandbox: parent.osSandbox } : {}),
  };
  let terminalEventSeen = false;
  const failChild = (code: string, message: string): void => {
    if (terminalEventSeen) {
      return;
    }
    terminalEventSeen = true;
    parent.childJournal?.(
      spawnId,
      childFailureEvent({
        spawnId,
        agentId: childDef.id,
        sessionId: childState.sessionId,
        code,
        message,
      }),
    );
  };
  const runtimeOnly = (parent.agents.list?.(parent.agent) ?? []).some(
    (entry) => entry.id === childDef.id && entry.plugin !== undefined,
  );
  try {
    await parent.ensureChildRun?.(spawnId, childDef.id, childDef.name, runtimeOnly);
    for await (const ev of runChild(childOpts)) {
      if (RUN_TERMINAL_EVENT_TYPES.has(ev.type)) {
        terminalEventSeen = true;
      }
      parent.childJournal?.(spawnId, ev);
    }
  } catch (error) {
    const message = errorMessage(error);
    failChild(errorCode(error), message);
    return { text: '', error: message };
  }
  const snap = await childState.load();
  const rec = (snap?.state as Record<string, unknown>) ?? {};
  const text = textOfOutput(lastMessage(rec));
  if (snap?.status !== 'completed') {
    const message = `delegated agent ended with status ${snap?.status ?? 'failed'}`;
    failChild(snap?.status ?? 'failed', message);
    return { text, error: message };
  }
  return { text };
}

interface ChildRegistry {
  registry: Map<string, ToolDefinition>;
  packOutputs: PackRunMap;
  capabilitySet: CapabilitySet;
  universe: CapabilityUniverse;
}

function childRegistry(
  parent: GraphOpts,
  childDef: AgentDefinition,
  permissions: PermissionMap,
): ChildRegistry {
  const universe =
    parent.universe !== undefined
      ? { ...headlessUniverse(parent.universe, permissions), mode: childDef.mode }
      : inheritedCapabilityUniverse(parent, childDef, {
          headless: true,
          permissions,
          hostTools: 'all',
        });
  const capabilitySet = resolveCapabilitySet(childDef, universe);
  if (capabilitySet.fatal.length > 0) {
    parent.logger?.warn(
      `[capabilities] hook delegate ${childDef.id}: ${capabilitySet.fatal.join('; ')}`,
    );
  }
  const registry = projectToolRegistry(capabilitySet.registry);
  bindCapabilitySetTools(childDef, capabilitySet, registry, parent.skills);
  return { registry, packOutputs: capabilitySet.packOutputs, capabilitySet, universe };
}

function lastMessage(state: Record<string, unknown>): unknown {
  const messages = state.messages;
  if (Array.isArray(messages) && messages.length > 0) {
    return messages[messages.length - 1];
  }
  return undefined;
}

function textOfOutput(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value && typeof value === 'object') {
    const content = (value as { content?: unknown }).content;
    if (typeof content === 'string') {
      return content;
    }
    const text = (value as { text?: unknown }).text;
    if (typeof text === 'string') {
      return text;
    }
  }
  return '';
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
  }
  return 'hook_delegate_failed';
}
