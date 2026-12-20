import { type TriggerScripts, TriggerScriptsSchema, type WorkspaceRef } from '@harnesys/contracts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import {
  type NotifyTriggerTarget,
  type ScriptTriggerTarget,
  TriggerTargetUnionSchema,
  type WorkflowTriggerTarget,
} from './trigger-target.schema.ts';

export interface FireTarget {
  kind?: string;
  agentId?: string;
  threadId?: string;
  modeId?: string;
  workspace?: WorkspaceRef;
  scripts?: unknown;
  workflowId?: string;
  workflowVersion?: string;
  args?: Record<string, unknown>;
}

function parseTargetObject(instance: TriggerInstanceRow): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(instance.targetJson);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function fireTargetOf(instance: TriggerInstanceRow): FireTarget {
  return parseTargetObject(instance) as FireTarget;
}

export function notifyTargetOf(instance: TriggerInstanceRow): NotifyTriggerTarget | null {
  const parsed = TriggerTargetUnionSchema.safeParse(parseTargetObject(instance));
  return parsed.success && parsed.data.kind === 'notify' ? parsed.data : null;
}

export function scriptTargetOf(instance: TriggerInstanceRow): ScriptTriggerTarget | null {
  const parsed = TriggerTargetUnionSchema.safeParse(parseTargetObject(instance));
  return parsed.success && parsed.data.kind === 'script' ? parsed.data : null;
}

export function workflowTargetOf(instance: TriggerInstanceRow): WorkflowTriggerTarget | null {
  const parsed = TriggerTargetUnionSchema.safeParse(parseTargetObject(instance));
  return parsed.success && parsed.data.kind === 'workflow' ? parsed.data : null;
}

export function fireScriptsOf(
  value: unknown,
  onRejected?: (reason: 'invalid' | 'unacknowledged') => void,
): TriggerScripts | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = TriggerScriptsSchema.safeParse(value);
  if (!parsed.success) {
    onRejected?.('invalid');
    return undefined;
  }
  const scripts = parsed.data;
  if (!scripts.acknowledged && (scripts.pre !== undefined || scripts.post !== undefined)) {
    onRejected?.('unacknowledged');
    return undefined;
  }
  return scripts;
}
