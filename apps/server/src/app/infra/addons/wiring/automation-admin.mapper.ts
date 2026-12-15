import { automationTargetKindOf } from '@harnesys/contracts';
import type { L10n, TriggerDescriptor } from '@harnesys/sdk';
import { resolveL10n } from '@harnesys/sdk';
import type {
  AutomationActionDescriptor,
  AutomationInstance,
  AutomationTriggerKind,
} from 'harnesys';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';

export function kindOf(
  addonId: string,
  addonTitle: string,
  descriptor: TriggerDescriptor,
): AutomationTriggerKind {
  const actions = actionsOf(descriptor);
  return {
    addonId,
    addonTitle,
    kind: descriptor.kind,
    title: textOf(descriptor.title, descriptor.kind),
    ...(descriptor.description === undefined
      ? {}
      : { description: textOf(descriptor.description, '') }),
    configFields: descriptor.configFields,
    ...(descriptor.connection === undefined ? {} : { connection: descriptor.connection }),
    ...(descriptor.standard === undefined ? {} : { standard: descriptor.standard }),
    ...(descriptor.limits === undefined ? {} : { limits: descriptor.limits }),
    ...(actions.length === 0 ? {} : { actions }),
  };
}

export function actionsOf(descriptor: TriggerDescriptor): AutomationActionDescriptor[] {
  return (descriptor.actions ?? []).map((action) => ({
    id: action.id,
    title: textOf(action.title, action.id),
    ...(action.description === undefined ? {} : { description: textOf(action.description, '') }),
    ...(action.inputSchema === undefined ? {} : { inputSchema: { ...action.inputSchema } }),
  }));
}

export function toInstance(row: TriggerInstanceRow): AutomationInstance {
  const target = parseObject(row.targetJson);
  return {
    instanceId: row.id,
    addonId: row.addonId,
    kind: row.triggerId,
    label: row.label,
    enabled: row.enabled,
    once: row.once,
    archivedAt: row.archivedAt,
    instructions: row.instructions,
    config: parseObject(row.configJson) ?? {},
    target,
    targetKind: automationTargetKindOf(target?.kind),
    channel: typeof target?.channel === 'string' ? target.channel : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function parseObject(json: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function textOf(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    return resolveL10n(value, { locale: 'en' });
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return resolveL10n(value as L10n, { locale: 'en' });
  }
  return fallback;
}
