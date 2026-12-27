import type { ToolCallRecord } from '../adapters/ai-llm-stream-parts.ts';
import { RUN_STOP_CANCEL_REASON } from '../constants.ts';
import type { CompactionMessage } from '../domain/compaction.ts';
import { quoteBlockText } from '../domain/message-quote.ts';
import type { SessionEvent } from '../ports/session.ts';
import { contextMessageOf } from './context-events.ts';
import type { MessageSource } from './message-source.ts';
import { sourceOfEvent } from './message-source.ts';
import {
  buildToolMessage,
  SYNTHETIC_TOOL_RESULT_ABANDONED,
  SYNTHETIC_TOOL_RESULT_AWAITING_DECISION,
  SYNTHETIC_TOOL_RESULT_CANCELLED,
  serializeToolResult,
} from './tool-message.ts';

export interface ReplayThreadHistoryOpts {
  activeRunId?: string | null;

  messageSources?: number[];

  messageSrcCoords?: MessageSource[];

  speakerAttribution?: boolean;
}

interface PendingCall {
  name: string;
  args: unknown;
  assistantEmitted: boolean;
  resolved: boolean;
}

interface RunBuffer {
  deltas: string[];
  calls: Map<string, PendingCall>;
  bodyCallIds: Set<string>;
}

function emptyBuffer(): RunBuffer {
  return { deltas: [], calls: new Map(), bodyCallIds: new Set() };
}

function hasConversationBody(event: Extract<SessionEvent, { type: 'model.usage' }>): boolean {
  return (
    typeof event.text === 'string' || (Array.isArray(event.toolCalls) && event.toolCalls.length > 0)
  );
}

export function rebuildThreadMessages(
  events: SessionEvent[],
  opts?: ReplayThreadHistoryOpts,
): unknown[] {
  const activeRunId = opts?.activeRunId ?? null;
  const externalSources = opts?.messageSources;
  const externalCoords = opts?.messageSrcCoords;
  const attribution = opts?.speakerAttribution === true;
  const agentNames = new Map<string, string>();
  const out: unknown[] = [];
  const sources: number[] = [];
  const emit = (message: unknown): void => {
    out.push(message);
    sources.push(eventIndex);
  };
  const boundaries = new Map<string, number>();
  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    const runId = event?.runId ?? '';
    if (runId && typeof event?.seq === 'number') {
      boundaries.set(`${runId}:${event.seq}`, index);
    }
  }
  const excluded = new Set<string>();
  let eventIndex = -1;
  for (const event of events) {
    const marked =
      event.type === 'agent.spawned' && event.spawnId
        ? event.spawnId
        : (event.type === 'map.item.started' ||
            event.type === 'map.item.completed' ||
            event.type === 'map.item.failed') &&
          event.workerId;
    if (marked) {
      excluded.add(marked);
    }
  }
  const buffers = new Map<string, RunBuffer>();
  const cancelledRuns = new Set<string>();
  const approvalParkedRuns = new Set<string>();
  let heldUser: Extract<SessionEvent, { type: 'user' }> | null = null;
  const bufferOf = (runId: string): RunBuffer => {
    let buffer = buffers.get(runId);
    if (!buffer) {
      buffer = emptyBuffer();
      buffers.set(runId, buffer);
    }
    return buffer;
  };
  const flushHeldUser = (): void => {
    if (heldUser) {
      emit(toUserMessage(heldUser, attribution));
      heldUser = null;
    }
  };
  const flushDeltas = (runId: string): void => {
    const buffer = buffers.get(runId);
    if (!buffer || buffer.deltas.length === 0) {
      return;
    }
    const text = buffer.deltas.join('');
    buffer.deltas = [];
    if (runId === activeRunId) {
      flushHeldUser();
    }
    if (text) {
      emit({
        role: 'assistant',
        content: withSpeaker(attribution, agentNames.get(runId) ?? null, text),
      });
    }
  };
  const emitAssistantCall = (runId: string, toolCallId: string, call: PendingCall): void => {
    if (call.assistantEmitted) {
      return;
    }
    flushDeltas(runId);
    const toolCalls: ToolCallRecord[] = [{ id: toolCallId, name: call.name, args: call.args }];
    emit({ role: 'assistant', content: '', toolCalls });
    call.assistantEmitted = true;
  };
  const markBodyCalls = (runId: string, toolCalls: Array<{ id: string }> | undefined): void => {
    if (!toolCalls || !runId) {
      return;
    }
    const buffer = bufferOf(runId);
    for (const call of toolCalls) {
      buffer.bodyCallIds.add(call.id);
      const pending = buffer.calls.get(call.id);
      if (pending) {
        pending.assistantEmitted = true;
      }
    }
  };
  const anchorPass: AnchorPass = { out, sources, boundaries, events, activeRunId };
  for (eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
    const event = events[eventIndex];
    if (!event) {
      continue;
    }
    const runId = event.runId ?? '';
    if (runId && event.agentName) {
      agentNames.set(runId, event.agentName);
    }
    if (runId && excluded.has(runId)) {
      continue;
    }
    if (event.type === 'run.cancelled') {
      if (runId && event.reason === RUN_STOP_CANCEL_REASON) {
        cancelledRuns.add(runId);
      }
      continue;
    }
    if (event.type === 'ask' && event.source === 'agent_change' && runId) {
      approvalParkedRuns.add(runId);
    }
    if (event.type === 'context') {
      flushDeltasOfOthers(buffers, emit, runId);
      const contextMessage = contextMessageOf({
        kind: event.kind,
        text: event.text,
        hash: event.hash,
        supersedes: event.supersedes === true,
      });
      emit({
        role: 'user',
        content: contextMessage.content,
        kind: 'context',
        contextKind: event.kind,
        contextHash: event.hash,
        ...(event.supersedes === true ? { contextSupersedes: true } : {}),
      });
      continue;
    }
    if (event.type === 'compaction') {
      if (event.durable === false) {
        continue;
      }
      if (!event.summary) {
        continue;
      }
      const { dropped, preserved } = applyCompactionAnchor(event, anchorPass);
      buffers.clear();
      emit(toAnchorMessage(event, dropped));
      for (const entry of preserved) {
        out.push(entry.message);
        sources.push(entry.source);
      }
      continue;
    }
    if (event.type === 'user') {
      if (runId !== '' && runId === activeRunId) {
        flushDeltasOfOthers(buffers, emit, runId);
        if (!heldUser && (event.text || (event.attachments?.length ?? 0) > 0)) {
          heldUser = event;
        }
        continue;
      }
      flushDeltasOfOthers(buffers, emit, runId);
      emit(toUserMessage(event, attribution));
      continue;
    }
    if (event.type === 'text-delta') {
      if (runId) {
        bufferOf(runId).deltas.push(event.text);
      }
      continue;
    }
    if (event.type === 'model.usage') {
      if (!hasConversationBody(event)) {
        continue;
      }
      if (runId === activeRunId) {
        flushHeldUser();
      } else {
        flushDeltasOfOthers(buffers, emit, runId);
      }
      const buffer = runId ? bufferOf(runId) : emptyBuffer();
      buffer.deltas = [];
      emit(toAssistantMessage(event, attribution, agentNames.get(runId) ?? null));
      markBodyCalls(runId, event.toolCalls);
      continue;
    }
    if (event.type === 'tool') {
      if (!runId || !event.toolCallId) {
        continue;
      }
      const buffer = bufferOf(runId);
      if (event.phase === 'requested' || event.phase === 'streaming') {
        if (event.phase === 'requested' && !buffer.calls.has(event.toolCallId)) {
          buffer.calls.set(event.toolCallId, {
            name: event.name,
            args: event.input ?? {},
            assistantEmitted: buffer.bodyCallIds.has(event.toolCallId),
            resolved: false,
          });
        }
        continue;
      }
      if (event.phase === 'completed' || event.phase === 'failed' || event.phase === 'skipped') {
        let call = buffer.calls.get(event.toolCallId);
        if (!call) {
          call = {
            name: event.name,
            args: {},
            assistantEmitted: buffer.bodyCallIds.has(event.toolCallId),
            resolved: false,
          };
          buffer.calls.set(event.toolCallId, call);
        }
        emitAssistantCall(runId, event.toolCallId, call);
        const content =
          typeof event.message === 'string' ? event.message : serializeToolResult(event.output);
        emit(buildToolMessage({ toolCallId: event.toolCallId, name: call.name, content }));
        call.resolved = true;
      }
    }
  }
  eventIndex = Math.max(0, events.length - 1);
  for (const [runId, buffer] of buffers) {
    if (buffer.deltas.length > 0) {
      flushDeltas(runId);
    }
  }
  repairOrphanCalls(out, sources, events, cancelledRuns, approvalParkedRuns);
  if (externalSources) {
    externalSources.length = 0;
    externalSources.push(...sources);
  }
  if (externalCoords) {
    externalCoords.length = 0;
    for (let index = 0; index < out.length; index += 1) {
      const source = sources[index] ?? -1;
      const event = source >= 0 ? events[source] : undefined;
      externalCoords.push(event ? sourceOfEvent(event) : {});
    }
  }
  return out;
}

function flushDeltasOfOthers(
  buffers: Map<string, RunBuffer>,
  emit: (message: unknown) => void,
  currentRunId: string,
): void {
  for (const [runId, buffer] of buffers) {
    if (runId !== currentRunId && buffer.deltas.length > 0) {
      const text = buffer.deltas.join('');
      buffer.deltas = [];
      if (text) {
        emit({ role: 'assistant', content: text });
      }
    }
  }
}

function toUserMessage(
  event: Extract<SessionEvent, { type: 'user' }>,
  attribution = false,
): unknown {
  const message: Record<string, unknown> = { role: 'user', content: event.text ?? '' };
  if (attribution && event.author?.displayName) {
    message.content = `${event.author.displayName}: ${message.content}`;
  }
  if (event.quote) {
    message.content = `${quoteBlockText(event.quote)}${message.content}`;
  }
  if (event.attachments && event.attachments.length > 0) {
    message.attachments = event.attachments;
  }
  if (event.origin) {
    message.origin = event.origin;
  }
  return message;
}

function withSpeaker(attribution: boolean, speaker: string | null, content: string): string {
  return attribution && speaker && content ? `${speaker}: ${content}` : content;
}

function toAssistantMessage(
  event: Extract<SessionEvent, { type: 'model.usage' }>,
  attribution = false,
  speaker: string | null = null,
): unknown {
  return {
    role: 'assistant',
    content: withSpeaker(attribution, speaker, event.text ?? ''),
    reasoning: event.reasoning,
    toolCalls: event.toolCalls,
    finishReason: event.finishReason,
    sources: event.sources,
    files: event.files,
    usage: event.usage,
  };
}

interface AnchorPass {
  out: unknown[];
  sources: number[];
  boundaries: Map<string, number>;
  events: SessionEvent[];
  activeRunId: string | null;
}

interface PreservedContext {
  message: unknown;
  source: number;
}

function contextKindOf(message: unknown): string | undefined {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return undefined;
  }
  const rec = message as Record<string, unknown>;
  return rec.kind === 'context' && typeof rec.contextKind === 'string'
    ? rec.contextKind
    : undefined;
}

function preservedContextsOf(
  entries: ReadonlyArray<{ message: unknown; source: number }>,
  retainedMessages: ReadonlyArray<unknown> = [],
): PreservedContext[] {
  const retainedKinds = new Set<string>();
  for (const message of retainedMessages) {
    const kind = contextKindOf(message);
    if (kind !== undefined) {
      retainedKinds.add(kind);
    }
  }
  const latest = new Map<string, PreservedContext>();
  for (const entry of entries) {
    const kind = contextKindOf(entry.message);
    if (kind === undefined || retainedKinds.has(kind)) {
      continue;
    }
    latest.set(kind, {
      message: { ...(entry.message as Record<string, unknown>) },
      source: entry.source,
    });
  }
  return [...latest.values()];
}

function applyCompactionAnchor(
  event: Extract<SessionEvent, { type: 'compaction' }>,
  pass: AnchorPass,
): { dropped: number; preserved: PreservedContext[] } {
  const { out, sources, boundaries } = pass;
  if (typeof event.coveredUntilThreadSeq === 'number') {
    return dropCoveredByCursor(event.coveredUntilThreadSeq, pass);
  }
  if (event.coveredUntilThreadSeq === null) {
    return { dropped: 0, preserved: [] };
  }
  const key =
    typeof event.coveredUntilRunId === 'string' && typeof event.coveredUntilSeq === 'number'
      ? `${event.coveredUntilRunId}:${event.coveredUntilSeq}`
      : null;
  const boundaryIndex = key !== null ? (boundaries.get(key) ?? -1) : -1;
  if (boundaryIndex < 0) {
    const preserved = preservedContextsOf(
      out.map((message, index) => ({ message, source: sources[index] ?? -1 })),
    );
    const dropped = out.length;
    out.length = 0;
    sources.length = 0;
    return { dropped, preserved };
  }
  const droppedEntries: Array<{ message: unknown; source: number }> = [];
  let write = 0;
  for (let index = 0; index < out.length; index++) {
    const source = sources[index] ?? -1;
    if (source > boundaryIndex) {
      out[write] = out[index];
      sources[write] = source;
      write += 1;
    } else {
      droppedEntries.push({ message: out[index], source });
    }
  }
  out.length = write;
  sources.length = write;
  return {
    dropped: droppedEntries.length,
    preserved: preservedContextsOf(droppedEntries, out),
  };
}

/**
 * Cursor semantics: the summary replaces every message whose source event sits
 * at or before the covered-until thread cursor. Messages of the active run are
 * exempt (they are the working set the slice already forced through).
 */
function dropCoveredByCursor(
  cursor: number,
  pass: AnchorPass,
): { dropped: number; preserved: PreservedContext[] } {
  const { out, sources, events, activeRunId } = pass;
  const droppedEntries: Array<{ message: unknown; source: number }> = [];
  let write = 0;
  for (let index = 0; index < out.length; index++) {
    const source = sources[index] ?? -1;
    const src = source >= 0 && source < events.length ? events[source] : undefined;
    const covered =
      src !== undefined &&
      src.runId !== activeRunId &&
      typeof src.threadSeq === 'number' &&
      src.threadSeq <= cursor;
    if (covered) {
      droppedEntries.push({ message: out[index], source });
      continue;
    }
    out[write] = out[index];
    sources[write] = source;
    write += 1;
  }
  out.length = write;
  sources.length = write;
  return {
    dropped: droppedEntries.length,
    preserved: preservedContextsOf(droppedEntries, out),
  };
}

function toAnchorMessage(
  event: Extract<SessionEvent, { type: 'compaction' }>,
  dropped: number,
): CompactionMessage {
  return {
    role: 'assistant',
    kind: 'compaction',
    id: event.id,
    content: event.summary ?? '',
    coveredFrom: 0,
    coveredUntil: 0,
    reason: event.reason,
    stats: { tokensBefore: 0, tokensAfter: 0, coveredCount: dropped },
    createdAt: new Date().toISOString(),
  };
}

function orphanRepairContent(
  index: number,
  sources: number[] | undefined,
  events: SessionEvent[],
  cancelledRuns: Set<string>,
  approvalParkedRuns: Set<string>,
): string {
  const source = sources?.[index];
  const runId = source === undefined ? undefined : events[source]?.runId;
  if (runId === undefined) {
    return SYNTHETIC_TOOL_RESULT_ABANDONED;
  }
  if (cancelledRuns.has(runId)) {
    return SYNTHETIC_TOOL_RESULT_CANCELLED;
  }
  return approvalParkedRuns.has(runId)
    ? SYNTHETIC_TOOL_RESULT_AWAITING_DECISION
    : SYNTHETIC_TOOL_RESULT_ABANDONED;
}

function repairOrphanCalls(
  messages: unknown[],
  sources: number[] | undefined,
  events: SessionEvent[],
  cancelledRuns: Set<string>,
  approvalParkedRuns: Set<string>,
): void {
  const answered = new Set<string>();
  for (const item of messages) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (rec.role === 'tool' && typeof rec.toolCallId === 'string' && rec.toolCallId) {
      answered.add(rec.toolCallId);
    }
  }
  const out: unknown[] = [];
  const outSources: number[] | undefined = sources ? [] : undefined;
  const push = (item: unknown, sourceIndex: number | undefined): void => {
    out.push(item);
    if (outSources) {
      outSources.push(sourceIndex ?? -1);
    }
  };
  for (let index = 0; index < messages.length; index += 1) {
    const item = messages[index];
    push(item, sources?.[index]);
    const rec = item as Record<string, unknown>;
    if (rec?.role !== 'assistant' || !Array.isArray(rec.toolCalls)) {
      continue;
    }
    for (const raw of rec.toolCalls) {
      if (!raw || typeof raw !== 'object') {
        continue;
      }
      const call = raw as Record<string, unknown>;
      const toolCallId = typeof call.id === 'string' ? call.id : '';
      if (!toolCallId || answered.has(toolCallId)) {
        continue;
      }
      push(
        buildToolMessage({
          toolCallId,
          name: typeof call.name === 'string' ? call.name : 'tool',
          content: orphanRepairContent(index, sources, events, cancelledRuns, approvalParkedRuns),
        }),
        sources?.[index],
      );
      answered.add(toolCallId);
    }
  }
  messages.length = 0;
  messages.push(...out);
  if (sources && outSources) {
    sources.length = 0;
    sources.push(...outSources);
  }
}
