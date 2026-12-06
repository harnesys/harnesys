import type { JsonObject } from '@harnesys/sdk';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';

export function configOf(instance: TriggerInstanceRow): JsonObject {
  try {
    const parsed: unknown = JSON.parse(instance.configJson);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as JsonObject)
      : {};
  } catch {
    return {};
  }
}

export function targetOf(instance: TriggerInstanceRow): unknown {
  try {
    return JSON.parse(instance.targetJson) as unknown;
  } catch {
    return null;
  }
}

export function parseTarget(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}
