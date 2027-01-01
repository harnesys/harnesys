import {
  isUsageKind,
  isUsagePurpose,
  type WorkspaceRef,
  WorkspaceRefSchema,
} from '@harnesys/contracts';
import { EVENT_TYPES } from '../constants.ts';
import type { Attachment } from '../domain/attachment.ts';
import type { Event } from '../domain/snapshot.ts';
import type { RequestPlan, RequestSection, RequestSectionId } from '../ports/llm-plan.ts';
import type { PendingSessionEvent } from '../ports/run-event-store.ts';
import type { ModelUsage, SessionEvent } from '../ports/session.ts';
import { isContextEventKind } from '../ports/session-event-types.ts';
import { isSideEffect } from '../ports/tools.ts';

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
function sectionOut(raw: unknown): RequestSection | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const s = raw as Record<string, unknown>;
  const chars = num(s.chars) ?? 0;
  const estTokens = num(s.estTokens) ?? 0;
  if (typeof s.id !== 'string' || !s.id) {
    return undefined;
  }
  const children = Array.isArray(s.children)
    ? s.children.map(sectionOut).filter((x): x is RequestSection => x !== undefined)
    : [];
  const id = s.id as RequestSectionId;
  return children.length > 0 ? { id, chars, estTokens, children } : { id, chars, estTokens };
}
function planOut(raw: unknown): RequestPlan | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const p = raw as Record<string, unknown>;
  const sections = Array.isArray(p.sections)
    ? p.sections.map(sectionOut).filter((x): x is RequestSection => x !== undefined)
    : [];
  if (sections.length === 0) {
    return undefined;
  }
  return {
    sections,
    totalChars: num(p.totalChars) ?? 0,
    totalEstTokens: num(p.totalEstTokens) ?? 0,
  };
}
export function normalizeModelUsage(
  raw: unknown,
  meta?: Record<string, unknown>,
): ModelUsage | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const u = raw as Record<string, unknown>;
  const inputDetails = u.inputTokenDetails as Record<string, unknown> | undefined;
  const outputDetails = u.outputTokenDetails as Record<string, unknown> | undefined;
  const detailSum =
    (num(inputDetails?.noCacheTokens) ?? 0) +
    (num(inputDetails?.cacheReadTokens) ?? 0) +
    (num(inputDetails?.cacheWriteTokens) ?? 0);
  const promptTokens =
    num(u.inputTokens) ??
    num(u.input) ??
    num(u.promptTokens) ??
    num(u.prompt_tokens) ??
    (detailSum > 0 ? detailSum : undefined);
  const generatedTokens =
    num(u.outputTokens) ?? num(u.output) ?? num(u.generatedTokens) ?? num(u.completion_tokens);
  const images = num(u.images) ?? num(u.image_count);
  if (promptTokens === undefined && generatedTokens === undefined && images === undefined) {
    return null;
  }
  const model = typeof meta?.model === 'string' && meta.model ? meta.model : '';
  const modelId = typeof meta?.modelId === 'string' && meta.modelId ? meta.modelId : undefined;
  const usage: ModelUsage = {
    model,
    promptTokens: promptTokens ?? 0,
    generatedTokens: generatedTokens ?? 0,
    ...(modelId ? { modelId } : {}),
  };
  const total = num(u.totalTokens) ?? num(u.total_tokens);
  if (total !== undefined) {
    usage.totalTokens = total;
  }
  const reasoning =
    num(outputDetails?.reasoningTokens) ?? num(u.reasoningTokens) ?? num(u.reasoning);
  if (reasoning !== undefined) {
    usage.reasoningTokens = reasoning;
  }
  const cacheRead =
    num(inputDetails?.cacheReadTokens) ?? num(u.cacheRead) ?? num(u.cachedInputTokens);
  if (cacheRead !== undefined) {
    usage.cacheReadTokens = cacheRead;
  }
  const cacheWrite = num(inputDetails?.cacheWriteTokens) ?? num(u.cacheWrite);
  if (cacheWrite !== undefined) {
    usage.cacheWriteTokens = cacheWrite;
  }
  if (images !== undefined && images > 0) {
    usage.images = images;
  }
  const durationMs = num(meta?.durationMs) ?? num(meta?.ms);
  if (durationMs !== undefined) {
    usage.durationMs = durationMs;
    usage.startedAt = new Date(Date.now() - durationMs).toISOString();
  }
  const providerCostUsd =
    num(u.providerCostUsd) ?? num(u.cost_usd) ?? num(u.costUSD) ?? num(u.total_cost) ?? num(u.cost);
  if (providerCostUsd !== undefined) {
    usage.providerCostUsd = providerCostUsd;
  }
  return usage;
}
function modelUsageSessionEvent(
  m: Record<string, unknown> | undefined,
  usage: ModelUsage,
): SessionEvent {
  const body: Record<string, unknown> = {};
  if (typeof m?.agentId === 'string' && m.agentId) {
    body.agentId = m.agentId;
  }
  const costUsd = num(m?.costUsd);
  if (costUsd !== undefined) {
    body.costUsd = costUsd;
  }
  if (typeof m?.text === 'string') {
    body.text = m.text;
  }
  if (typeof m?.reasoning === 'string') {
    body.reasoning = m.reasoning;
  }
  if (Array.isArray(m?.toolCalls)) {
    body.toolCalls = m.toolCalls;
  }
  if (Array.isArray(m?.sources)) {
    body.sources = m.sources;
  }
  if (Array.isArray(m?.files)) {
    body.files = m.files;
  }
  if (typeof m?.finishReason === 'string') {
    body.finishReason = m.finishReason;
  }
  if (isUsageKind(m?.kind)) {
    body.kind = m.kind;
  }
  if (isUsagePurpose(m?.purpose)) {
    body.purpose = m.purpose;
  }
  return { type: 'model.usage', usage, ...body } as SessionEvent;
}
function workspaceRefOf(raw: unknown): WorkspaceRef | undefined {
  const parsed = WorkspaceRefSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}
export function engineSeqOf(event: Event): number | undefined {
  const value = (event.metadata as Record<string, unknown> | undefined)?.engSeq;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
export function eventToSessionEvent(ev: Event): SessionEvent | null {
  const t = ev.type;
  if (t === 'user.message') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const raw = m?.text as string | undefined;
    const atts = m?.attachments as Attachment[] | undefined;
    const origin = typeof m?.origin === 'string' ? m.origin : undefined;
    const text = typeof raw === 'string' ? raw : '';
    if (!text && (!atts || atts.length === 0)) {
      return null;
    }
    return {
      type: 'user',
      text,
      attachments: Array.isArray(atts) && atts.length > 0 ? atts : undefined,
      origin,
      clientEventId: typeof m?.clientEventId === 'string' ? m.clientEventId : undefined,
    };
  }
  if (t === EVENT_TYPES.CONTEXT) {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const kind = m?.kind;
    const text = m?.text;
    const hash = m?.hash;
    if (isContextEventKind(kind) && typeof text === 'string' && typeof hash === 'string') {
      return {
        type: 'context',
        kind,
        text,
        hash,
        ...(m?.supersedes === true ? { supersedes: true } : {}),
      };
    }
    return null;
  }
  if (t === 'model.delta') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const raw = m?.text;
    const id = typeof m?.id === 'string' ? m.id : undefined;
    if (typeof raw === 'string' && raw) {
      return { type: 'text-delta', text: raw, id };
    }
    return null;
  }
  if (t === 'model.reasoning') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const raw = m?.text ?? m?.delta;
    const id = typeof m?.id === 'string' ? m.id : undefined;
    if (typeof raw === 'string' && raw) {
      return { type: 'reasoning-delta', text: raw, id };
    }
    return null;
  }
  if (t === 'model.reasoning-start') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return { type: 'reasoning-start', id: String(m?.id ?? '') };
  }
  if (t === 'model.reasoning-end') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return { type: 'reasoning-end', id: String(m?.id ?? '') };
  }
  if (t === 'model.tool-input-start') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'tool',
      phase: 'streaming',
      toolCallId: String(m?.id ?? m?.toolCallId ?? ''),
      name: String(m?.toolName ?? m?.name ?? ''),
      delta: '',
    };
  }
  if (t === 'model.tool-input-delta' || t === 'model.tool-input-end') {
    return null;
  }
  if (t === 'model.tool-call') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'tool',
      phase: 'requested',
      toolCallId: String(m?.id ?? m?.toolCallId ?? ''),
      name: String(m?.name ?? m?.toolName ?? ''),
      input: m?.args ?? m?.input,
    };
  }
  if (t === 'model.source') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return { type: 'source', source: m?.source ?? m };
  }
  if (t === 'model.file') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return { type: 'file', file: m?.file ?? m };
  }
  if (t === 'model.completed' || t === 'model.usage') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const usage = normalizeModelUsage(m?.usage, m) ?? {
      model: typeof m?.model === 'string' ? m.model : '',
      promptTokens: 0,
      generatedTokens: 0,
      ...(num(m?.durationMs) !== undefined ? { durationMs: num(m?.durationMs) } : {}),
    };
    return modelUsageSessionEvent(m, usage);
  }
  if (t === 'model.stats') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const errs = Array.isArray(m?.notesErrors) ? m.notesErrors : [];
    const plan = planOut(m?.plan);
    return {
      type: 'model.stats',
      tools: num(m?.tools) ?? 0,
      deferredPending: num(m?.deferredPending) ?? 0,
      systemChars: num(m?.systemChars) ?? 0,
      notesChars: num(m?.notesChars) ?? 0,
      notesErrors: errs.filter((x): x is string => typeof x === 'string'),
      ...(typeof m?.promptCacheKey === 'string' ? { promptCacheKey: m.promptCacheKey } : {}),
      ...(typeof m?.toolSetDigest === 'string' ? { toolSetDigest: m.toolSetDigest } : {}),
      ...(plan ? { plan } : {}),
    };
  }
  if (t === 'model.retry') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const delayMs = num(m?.delayMs) ?? 0;
    const issues = Array.isArray(m?.issues)
      ? m.issues.filter(
          (item): item is Record<string, unknown> =>
            item !== null && typeof item === 'object' && !Array.isArray(item),
        )
      : undefined;
    return {
      type: 'model.retry',
      attempt: num(m?.attempt) ?? 1,
      maxRetries: num(m?.maxRetries) ?? 0,
      delayMs,
      resumeAt: Date.now() + delayMs,
      message: typeof m?.message === 'string' ? m.message : 'model retry',
      ...(typeof m?.code === 'string' ? { code: m.code } : {}),
      ...(issues !== undefined && issues.length > 0 ? { issues } : {}),
    };
  }
  if (t === 'model.throttle') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const delayMs = num(m?.delayMs) ?? 0;
    const reason = m?.reason;
    return {
      type: 'model.throttle',
      reason: reason === 'rpd' || reason === 'tpm' || reason === 'tpd' ? reason : ('rpm' as const),
      delayMs,
      resumeAt: Date.now() + delayMs,
      message: typeof m?.message === 'string' ? m.message : 'model quota wait',
    };
  }
  if (t === 'compaction.completed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const id = typeof m?.id === 'string' ? m.id : '';
    if (!id) {
      return null;
    }
    const reason = m?.reason === 'manual' ? ('manual' as const) : ('threshold' as const);
    const kind = m?.coveredKind;
    const coveredKind: 'assistant' | 'user' | 'tool' | undefined =
      kind === 'assistant' || kind === 'user' || kind === 'tool' ? kind : undefined;
    const covered = {
      type: 'compaction' as const,
      id,
      reason,
      coveredFrom: num(m?.coveredFrom) ?? 0,
      coveredUntil: num(m?.coveredUntil) ?? 0,
      tokensBefore: num(m?.tokensBefore) ?? 0,
      tokensAfter: num(m?.tokensAfter) ?? 0,
      ...(num(m?.coveredUntilEngSeq) !== undefined
        ? { coveredUntilEngSeq: num(m?.coveredUntilEngSeq) }
        : {}),
      ...(coveredKind !== undefined ? { coveredKind } : {}),
      ...(typeof m?.coveredToolCallId === 'string'
        ? { coveredToolCallId: m.coveredToolCallId }
        : {}),
      ...(typeof m?.coveredUntilRunId === 'string'
        ? { coveredUntilRunId: m.coveredUntilRunId }
        : {}),
      ...(num(m?.coveredUntilSeq) !== undefined
        ? { coveredUntilSeq: num(m?.coveredUntilSeq) }
        : {}),
      ...(m?.durable === false ? { durable: false } : {}),
      ...(typeof m?.unresolvedReason === 'string' ? { unresolvedReason: m.unresolvedReason } : {}),
    };
    const total = num(m?.messageCount);
    const stamped = total === undefined ? covered : { ...covered, coveredTotal: total };
    return typeof m?.summary === 'string' && m.summary
      ? { ...stamped, summary: m.summary }
      : stamped;
  }
  if (t === 'compaction.started' || t === 'compaction.failed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const id = typeof m?.id === 'string' ? m.id : '';
    if (!id) {
      return null;
    }
    if (t === 'compaction.started') {
      return {
        type: 'compaction.progress' as const,
        id,
        phase: 'started' as const,
        reason: m?.reason === 'manual' ? ('manual' as const) : ('threshold' as const),
        coveredFrom: num(m?.coveredFrom) ?? 0,
        coveredUntil: num(m?.coveredUntil) ?? 0,
      };
    }
    return {
      type: 'compaction.progress' as const,
      id,
      phase: 'failed' as const,
      message: typeof m?.error === 'string' ? m.error : 'compaction failed',
    };
  }
  if (t === 'tool.completed' || t === 'tool.intent') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const tool = {
      type: 'tool' as const,
      phase: t === 'tool.intent' ? ('requested' as const) : ('completed' as const),
      toolCallId: String(m?.toolCallId ?? ''),
      name: String(m?.name ?? ''),
      input: m?.input,
      output: m?.output,
      ...(isSideEffect(m?.sideEffect) ? { sideEffect: m.sideEffect } : {}),
    };
    return typeof m?.message === 'string' ? { ...tool, message: m.message } : tool;
  }
  if (t === 'tool.failed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const tool = {
      type: 'tool' as const,
      phase: 'failed' as const,
      toolCallId: String(m?.toolCallId ?? ''),
      name: String(m?.name ?? ''),
      input: m?.input,
      output: m?.output,
      ...(isSideEffect(m?.sideEffect) ? { sideEffect: m.sideEffect } : {}),
    };
    return typeof m?.message === 'string' ? { ...tool, message: m.message } : tool;
  }
  if (t === 'tool.skipped') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'tool',
      phase: 'skipped',
      toolCallId: String(m?.toolCallId ?? ''),
      name: String(m?.name ?? ''),
      input: m?.input,
      output: m?.output,
    };
  }
  if (t === EVENT_TYPES.INTERRUPT_TRIGGERED) {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const baseSchema = (m?.resumeSchema as Record<string, unknown>) ?? {};
    const schema: Record<string, unknown> = { ...baseSchema };
    if (m?.options) {
      schema.options = m.options;
    }
    if (m?.multi !== undefined) {
      schema.multi = m.multi;
    }
    const rawKind = m?.kind;
    const kind: 'steps' | 'tokens' | 'deadline' | undefined =
      rawKind === 'steps' || rawKind === 'tokens' || rawKind === 'deadline' ? rawKind : undefined;
    const budget =
      kind === undefined
        ? undefined
        : {
            kind,
            limit: Number(m?.limit ?? 0),
            used: Number(m?.used ?? 0),
            defaultExtend: Number(m?.extendDefault ?? 1),
          };
    return {
      type: 'ask',
      askId: String(m?.interruptId ?? ''),
      schema,
      source:
        (m?.source as
          | 'permission'
          | 'approve'
          | 'interrupt'
          | 'ask_user'
          | 'budget'
          | 'agent_change') ?? 'interrupt',
      prompt: typeof m?.reason === 'string' ? m.reason : undefined,
      ...(budget === undefined ? {} : { budget }),
      tool: m?.tool as
        | {
            name: string;
            input: unknown;
            toolCallId: string;
            subject?: {
              file?: {
                path: string;
                action: 'read' | 'edit';
              };
            };
          }
        | undefined,
    };
  }
  if (t === 'wait.started') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const mode = m?.mode === 'gate' || m?.mode === 'await' ? m.mode : 'sleep';
    return {
      type: 'wait.started',
      askId: String(m?.interruptId ?? ''),
      mode,
      fireAt: typeof m?.fireAt === 'number' ? m.fireAt : undefined,
      source: m?.source === 'timer' ? 'timer' : 'wait',
      ...(m?.onTimeout === 'fail' || m?.onTimeout === 'continue' || m?.onTimeout === 'interrupt'
        ? { onTimeout: m.onTimeout }
        : {}),
      ...(typeof m?.wakeKey === 'string' ? { wakeKey: m.wakeKey } : {}),
      schema: (m?.resumeSchema as Record<string, unknown>) ?? undefined,
      prompt: typeof m?.reason === 'string' ? m.reason : undefined,
    };
  }
  if (t === 'wait.resumed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const source =
      m?.source === 'timer' || m?.source === 'signal' || m?.source === 'message'
        ? m.source
        : 'respond';
    return {
      type: 'wait.resumed',
      nodeId: String(m?.nodeId ?? ''),
      timedOut: m?.timedOut === true,
      source,
    };
  }
  if (t === 'map.started') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'map.started',
      nodeId: String(m?.nodeId ?? ''),
      count: typeof m?.count === 'number' ? m.count : 0,
      concurrency: typeof m?.concurrency === 'string' ? m.concurrency : undefined,
    };
  }
  if (t === 'map.item.started' || t === 'map.item.completed' || t === 'map.item.failed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const workerId = typeof m?.workerId === 'string' ? m.workerId : '';
    if (!workerId) {
      return null;
    }
    const index = typeof m?.index === 'number' ? m.index : 0;
    const nodeId = String(m?.nodeId ?? '');
    if (t === 'map.item.failed') {
      return {
        type: 'map.item.failed',
        nodeId,
        index,
        workerId,
        code: typeof m?.code === 'string' ? m.code : undefined,
        message: typeof m?.message === 'string' ? m.message : undefined,
      };
    }
    return { type: t, nodeId, index, workerId };
  }
  if (t === 'map.completed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'map.completed',
      nodeId: String(m?.nodeId ?? ''),
      ok: typeof m?.ok === 'number' ? m.ok : 0,
      failed: typeof m?.failed === 'number' ? m.failed : 0,
      timedOut: m?.timedOut === true ? true : undefined,
    };
  }
  if (t === 'run.completed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'done',
      text: typeof m?.text === 'string' ? m.text : undefined,
    };
  }
  if (t === 'loop.exceeded') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const tool = String(m?.tool ?? '?');
    const repeats = String(m?.repeats ?? '?');
    if (m?.reason === 'same_failure') {
      const preview =
        typeof m?.errorPreview === 'string' && m.errorPreview.length > 0
          ? `: ${m.errorPreview}`
          : '';
      return {
        type: 'error',
        code: 'loop_exceeded',
        message: `tool "${tool}" failed with the same error ${repeats} times in a row${preview}`,
      };
    }
    return {
      type: 'error',
      code: 'loop_exceeded',
      message: `tool "${tool}" was called identically ${repeats} times in a row`,
    };
  }
  if (t === 'run.failed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'error',
      code: String(m?.code ?? 'run_failed'),
      message: String(m?.message ?? 'run failed'),
    };
  }
  if (t === 'run.cancelled') {
    return { type: 'error', code: 'cancelled', message: 'run cancelled' };
  }
  if (t === 'run.started') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const attempt = typeof m?.attempt === 'number' ? m.attempt : 0;
    return { type: 'run.started', attempt };
  }
  if (t === 'hitl.answer') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    return {
      type: 'hitl.answer',
      interruptId: String(m?.interruptId ?? ''),
      payload: m?.payload,
      rejected: m?.rejected === true ? true : undefined,
      note: typeof m?.note === 'string' ? m.note : undefined,
      clientEventId: typeof m?.clientEventId === 'string' ? m.clientEventId : undefined,
    };
  }
  if (t === 'agent.handoff') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const fromMeta = typeof m?.agentId === 'string' ? m.agentId : '';
    const agentId = fromMeta || ev.agentId;
    if (!agentId) {
      return null;
    }
    return { type: 'agent.handoff', agentId };
  }
  if (t === EVENT_TYPES.GRAPH_TRACE) {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const phase = m?.phase;
    if (phase !== 'node.started' && phase !== 'node.completed' && phase !== 'edge') {
      return null;
    }
    const rawStatus = m?.status;
    let status: 'ok' | 'waiting' | 'error' | 'skipped' | undefined;
    if (rawStatus === 'waiting' || rawStatus === 'error' || rawStatus === 'skipped') {
      status = rawStatus;
    } else if (phase === 'node.completed') {
      status = 'ok';
    }
    let route: string | null | undefined;
    if (m?.route === null) {
      route = null;
    } else if (typeof m?.route === 'string') {
      route = m.route;
    }
    return {
      type: 'graph.trace',
      phase,
      ...(typeof m?.nodeId === 'string' ? { nodeId: m.nodeId } : {}),
      ...(typeof m?.nodeType === 'string' ? { nodeType: m.nodeType } : {}),
      ...(typeof m?.fromNodeId === 'string' ? { fromNodeId: m.fromNodeId } : {}),
      ...(typeof m?.toNodeId === 'string' ? { toNodeId: m.toNodeId } : {}),
      ...(typeof m?.when === 'string' ? { when: m.when } : {}),
      ...(m?.jump === true ? { jump: true } : {}),
      ...(route !== undefined ? { route } : {}),
      ...(typeof m?.confidence === 'number' ? { confidence: m.confidence } : {}),
      ...(m?.fallback === true ? { fallback: true } : {}),
      ...(typeof m?.model === 'string' ? { model: m.model } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(typeof m?.durationMs === 'number' ? { durationMs: m.durationMs } : {}),
      ...(typeof m?.error === 'string' ? { error: m.error } : {}),
    };
  }
  if (t === EVENT_TYPES.HOOK_STOP_EXHAUSTED) {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const reason = typeof m?.reason === 'string' ? m.reason : 'stop hook blocked completion';
    const attempts = typeof m?.attempts === 'number' ? m.attempts : undefined;
    const max = typeof m?.maxStopAttempts === 'number' ? m.maxStopAttempts : undefined;
    const limit =
      attempts !== undefined && max !== undefined ? ` after ${attempts} of ${max} retries` : '';
    return {
      type: 'run.notice',
      code: 'hook.stop_exhausted',
      message: `Stop hook limit exhausted${limit}: ${reason}`,
    };
  }
  if (t === 'agent.spawned' || t === 'agent.completed' || t === 'agent.failed') {
    const m = ev.metadata as Record<string, unknown> | undefined;
    const agentId = typeof m?.agentId === 'string' ? m.agentId : ev.agentId;
    const spawnId = typeof m?.spawnId === 'string' ? m.spawnId : '';
    if (!spawnId) {
      return null;
    }
    const agentName = typeof m?.agentName === 'string' ? m.agentName : undefined;
    if (t === 'agent.spawned') {
      const workspace = workspaceRefOf(m?.workspace);
      const quotaSteps = num(m?.quotaSteps);
      const quotaTokens = num(m?.quotaTokens);
      return {
        type: 'agent.spawned',
        agentId,
        ...(agentName !== undefined ? { agentName } : {}),
        spawnId,
        ...(m?.taskInput !== undefined ? { taskInput: m.taskInput } : {}),
        ...(quotaSteps === undefined ? {} : { quotaSteps }),
        ...(quotaTokens === undefined ? {} : { quotaTokens }),
        ...(workspace === undefined ? {} : { workspace }),
      };
    }
    if (t === 'agent.completed') {
      return {
        type: 'agent.completed',
        agentId,
        spawnId,
        ...(agentName !== undefined ? { agentName } : {}),
      };
    }
    return {
      type: 'agent.failed',
      agentId,
      spawnId,
      ...(agentName !== undefined ? { agentName } : {}),
      ...(typeof m?.code === 'string' ? { code: m.code } : {}),
      ...(typeof m?.message === 'string' ? { message: m.message } : {}),
    };
  }
  return null;
}
export function runStartedEvent(attempt: number): PendingSessionEvent {
  return { type: 'run.started', attempt } as PendingSessionEvent;
}
export function runCompletedEvent(text?: string): PendingSessionEvent {
  return { type: 'run.completed', text } as PendingSessionEvent;
}
export function runCancelledEvent(reason: string): PendingSessionEvent {
  return { type: 'run.cancelled', reason } as PendingSessionEvent;
}
export function runFailedEvent(message: string, code?: string, text?: string): PendingSessionEvent {
  return {
    type: 'run.failed',
    message,
    ...(code === undefined ? {} : { code }),
    ...(text === undefined ? {} : { text }),
  } as PendingSessionEvent;
}
export function agentHandoffEvent(agentId: string): PendingSessionEvent {
  return { type: 'agent.handoff', agentId } as PendingSessionEvent;
}
