import { type RunRecord, type SessionEvent, validateToolInput } from 'harnesys';
import {
  cancelReasonOf,
  EMPTY_USAGE,
  failureOf,
  finalTextOf,
  interruptOf,
  parseOutputText,
} from './agent-step-runner.helpers.ts';
import { hasPendingThreadWork, inspectThreadWork } from './agent-step-runner.thread.ts';
import type {
  WorkflowAgentStepError,
  WorkflowAgentStepInspectInput,
  WorkflowAgentStepRunnerDeps,
  WorkflowAgentStepState,
  WorkflowAgentStepUsage,
} from './agent-step-runner.types.ts';

interface InspectBase {
  threadId: string;
  runId: string;
  usage: WorkflowAgentStepUsage;
  startedAt?: string;
  completedAt?: string;
}

function terminalBase(base: InspectBase, record: RunRecord): InspectBase {
  return {
    ...base,
    ...(record.startedAt === undefined ? {} : { startedAt: record.startedAt }),
    completedAt: record.updatedAt,
  };
}

function failedState(base: InspectBase, error: WorkflowAgentStepError): WorkflowAgentStepState {
  return { status: 'failed', ...base, error };
}

function invalidStructuredOutput(
  base: InspectBase,
  message: string,
  details: Record<string, unknown>,
): WorkflowAgentStepState {
  return failedState(base, { code: 'invalid_structured_output', message, details });
}

function completedWithoutSchema(
  base: InspectBase,
  text: string | undefined,
): WorkflowAgentStepState {
  return {
    status: 'completed',
    ...base,
    output: text ?? null,
    ...(text === undefined ? {} : { text }),
  };
}

function completedWithSchema(
  base: InspectBase,
  text: string | undefined,
  outputSchema: Record<string, unknown>,
): WorkflowAgentStepState {
  const parsed = parseOutputText(text ?? '');
  if (!parsed.ok) {
    return invalidStructuredOutput(base, parsed.error ?? 'agent returned no structured output', {
      rawText: text ?? null,
    });
  }
  const validation = validateToolInput(outputSchema, parsed.value);
  if (!validation.ok) {
    return invalidStructuredOutput(
      base,
      `agent output did not match the schema: ${validation.errors ?? 'invalid'}`,
      { rawText: text ?? null, errors: validation.errors ?? null },
    );
  }
  return {
    status: 'completed',
    ...base,
    output: parsed.value,
    structured: parsed.value,
    ...(text === undefined ? {} : { text }),
  };
}

function completedState(
  base: InspectBase,
  events: readonly SessionEvent[],
  outputSchema: Record<string, unknown> | undefined,
): WorkflowAgentStepState {
  const text = finalTextOf(events);
  if (outputSchema === undefined) {
    return completedWithoutSchema(base, text);
  }
  return completedWithSchema(base, text, outputSchema);
}

function waitingState(record: RunRecord, base: InspectBase): WorkflowAgentStepState {
  return {
    status: 'waiting',
    ...base,
    ...(record.wakeKey === undefined ? {} : { wakeKey: record.wakeKey }),
    ...(record.waitFireAt === undefined ? {} : { fireAt: record.waitFireAt }),
  };
}

function cancelledState(
  base: InspectBase,
  events: readonly SessionEvent[],
): WorkflowAgentStepState {
  const reason = cancelReasonOf(events);
  return { status: 'cancelled', ...base, ...(reason === undefined ? {} : { reason }) };
}

function stateOfRecord(
  record: RunRecord,
  events: readonly SessionEvent[],
  base: InspectBase,
  outputSchema: Record<string, unknown> | undefined,
): WorkflowAgentStepState {
  switch (record.status) {
    case 'completed':
      return completedState(terminalBase(base, record), events, outputSchema);
    case 'failed':
      return failedState(
        terminalBase(base, record),
        failureOf(events) ?? { code: 'run_failed', message: 'workflow agent run failed' },
      );
    case 'cancelled':
      return cancelledState(terminalBase(base, record), events);
    case 'dead_lettered':
      return failedState(
        terminalBase(base, record),
        failureOf(events) ?? {
          code: 'dead_lettered',
          message: 'workflow agent run was dead-lettered',
        },
      );
    case 'needs_input':
      return { status: 'needs_input', ...base, interrupt: interruptOf(events, record.interruptId) };
    case 'waiting':
      return waitingState(record, base);
    default:
      return { status: record.status, ...base };
  }
}

export async function inspectAgentStep(
  deps: WorkflowAgentStepRunnerDeps,
  input: WorkflowAgentStepInspectInput,
): Promise<WorkflowAgentStepState> {
  const lifecycle = await deps.executor.lifecycle(input.orgId);
  const record = await lifecycle.get(input.runId);
  const threadId = input.threadId ?? record?.threadId ?? '';
  if (record === null) {
    return { status: 'unknown', threadId, runId: input.runId, usage: { ...EMPTY_USAGE } };
  }
  const inspected = await inspectThreadWork(deps, input.orgId, threadId, record, input.runId);
  const latest = inspected.snapshots[inspected.snapshots.length - 1];
  if (latest === undefined) {
    return { status: 'unknown', threadId, runId: input.runId, usage: inspected.usage };
  }
  const base: InspectBase = {
    threadId,
    runId: latest.runId,
    usage: inspected.usage,
    ...(latest.record.startedAt === undefined ? {} : { startedAt: latest.record.startedAt }),
  };
  if (latest.record.status === 'completed') {
    if (hasPendingThreadWork(inspected.workState)) {
      return { status: 'running', ...base };
    }
    return completedState(terminalBase(base, latest.record), latest.events, input.outputSchema);
  }
  return stateOfRecord(latest.record, latest.events, base, input.outputSchema);
}
