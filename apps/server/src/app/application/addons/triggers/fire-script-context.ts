import type { TriggerScripts } from '@harnesys/contracts';
import { type ThreadEventNote, threadEventText } from '@harnesys/studio-shared';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { FireTarget } from './fire-target.ts';
import type { FireTriggerInput } from './fire-trigger.use-case.ts';
import type { TriggerScriptContext } from './run-trigger-scripts.use-case.ts';

export interface FireScriptContext {
  input: FireTriggerInput;
  instance: TriggerInstanceRow;
  target: FireTarget;
  threadId: string;
  scripts: TriggerScripts | undefined;
  firedAt: string;
  now: number;
}

export function scriptContextOf(context: FireScriptContext): TriggerScriptContext {
  const { input, instance, target, firedAt } = context;
  return {
    orgId: input.orgId,
    addonId: input.addonId,
    instanceId: input.instanceId,
    triggerId: instance.triggerId,
    label: instance.label,
    threadId: context.threadId,
    agentId: target.agentId ?? '',
    ...(input.payload === undefined ? {} : { payload: input.payload }),
    firedAt,
  };
}

export function fireTaskText(
  input: FireTriggerInput,
  instance: TriggerInstanceRow,
  firedAt: string,
  note?: ThreadEventNote,
): string {
  return threadEventText({
    kind: 'trigger',
    source: input.addonId,
    code: instance.triggerId,
    badge: instance.label,
    at: firedAt,
    title: input.title ?? instance.label,
    fields: input.fields ?? [],
    body: input.text,
    instructions: instance.instructions,
    ...(note === undefined ? {} : { notes: [note] }),
  });
}
