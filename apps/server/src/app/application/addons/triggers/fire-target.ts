import { type TriggerScripts, TriggerScriptsSchema, type WorkspaceRef } from '@harnesys/contracts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';

export interface FireTarget {
  agentId?: string;
  threadId?: string;
  modeId?: string;
  workspace?: WorkspaceRef;
  scripts?: unknown;
}

export function fireTargetOf(instance: TriggerInstanceRow): FireTarget {
  try {
    const parsed: unknown = JSON.parse(instance.targetJson);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as FireTarget)
      : {};
  } catch {
    return {};
  }
}

export function fireScriptsOf(value: unknown): TriggerScripts | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = TriggerScriptsSchema.safeParse(value);
  if (!parsed.success) {
    return undefined;
  }
  const scripts = parsed.data;
  if (!scripts.acknowledged && (scripts.pre !== undefined || scripts.post !== undefined)) {
    return undefined;
  }
  return scripts;
}
