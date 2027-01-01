import type { HookEffect, HookEventName, HookPayload } from '../../domain/hook.ts';
import type { HookBus, HookOutcome } from './bus.ts';
export interface HookEmitCtx {
  bus: HookBus;
  sessionId: string;
  runId: string;
  agentId: string;
  threadId: string;
  cwd: string;
  permissionMode: string;
}
export type HookEmitFields = Omit<
  HookPayload,
  'event' | 'session_id' | 'run_id' | 'agent_id' | 'thread_id' | 'cwd' | 'permission_mode'
>;
export function emitHook(
  ctx: HookEmitCtx | undefined,
  event: HookEventName,
  fields: HookEmitFields,
): Promise<HookOutcome | undefined> {
  if (!ctx || ctx.bus.bindings().length === 0) {
    return Promise.resolve(undefined);
  }
  const payload: HookPayload = {
    event,
    session_id: ctx.sessionId,
    run_id: ctx.runId,
    agent_id: ctx.agentId,
    thread_id: ctx.threadId,
    cwd: ctx.cwd,
    permission_mode: ctx.permissionMode,
    ...fields,
  };
  return ctx.bus.emit(event, payload);
}
export function resolveHookCtx(
  base: HookEmitCtx | undefined,
  ids: {
    sessionId: string;
    runId: string;
    agentId: string;
    threadId: string;
    cwd: string;
  },
): HookEmitCtx | undefined {
  return base ? { ...base, ...ids } : undefined;
}
export function hookBlockedReason(outcome: HookOutcome | undefined): string | undefined {
  return outcome?.blocked?.reason;
}

export function hookBlockEffect(
  outcome: HookOutcome | undefined,
): Extract<HookEffect, { kind: 'block' }> | undefined {
  for (const eff of outcome?.effects ?? []) {
    if (eff.kind === 'block') {
      return eff;
    }
  }
  return undefined;
}

export function stopHookBlockMessage(
  reason: string,
  attempt: number,
  maxStopAttempts: number,
): string {
  const remaining = Math.max(0, maxStopAttempts - attempt);
  return (
    `[stop-hook]\n${reason}\n\n` +
    'The stop hook blocked completion; the run is not finished. Continue working and address the reason above before finishing. ' +
    `Attempt ${attempt} of ${maxStopAttempts} (${remaining} remaining).`
  );
}
export function hookContextText(outcome: HookOutcome | undefined): string | undefined {
  for (const eff of outcome?.effects ?? []) {
    if (eff.kind === 'context') {
      return eff.text;
    }
  }
  return undefined;
}
export function hookUpdateInputOf(outcome: HookOutcome | undefined): unknown {
  for (const eff of outcome?.effects ?? []) {
    if (eff.kind === 'update_input') {
      return eff.input;
    }
  }
  return undefined;
}
export function hookUpdateOutputOf(outcome: HookOutcome | undefined): unknown {
  for (const eff of outcome?.effects ?? []) {
    if (eff.kind === 'update_output') {
      return eff.output;
    }
  }
  return undefined;
}

export function hookAskReason(outcome: HookOutcome | undefined): string | undefined {
  for (const eff of outcome?.effects ?? []) {
    if (eff.kind === 'ask') {
      return eff.reason;
    }
  }
  return undefined;
}

export function hookStopEffect(
  outcome: HookOutcome | undefined,
): Extract<HookEffect, { kind: 'stop' }> | undefined {
  for (const eff of outcome?.effects ?? []) {
    if (eff.kind === 'stop') {
      return eff;
    }
  }
  return undefined;
}

export function hookRemindEffect(
  outcome: HookOutcome | undefined,
): Extract<HookEffect, { kind: 'remind' }> | undefined {
  for (const eff of outcome?.effects ?? []) {
    if (eff.kind === 'remind') {
      return eff;
    }
  }
  return undefined;
}
export function withHookContextPrefix(input: unknown, text: string | undefined): unknown {
  if (text === undefined) {
    return input;
  }
  const prefix = `[hooks]\n${text}\n\n`;
  if (typeof input === 'string') {
    return `${prefix}${input}`;
  }
  if (
    input &&
    typeof input === 'object' &&
    typeof (
      input as {
        text?: unknown;
      }
    ).text === 'string'
  ) {
    return {
      ...input,
      text: `${prefix}${
        (
          input as {
            text: string;
          }
        ).text
      }`,
    };
  }
  return input;
}
