// biome-ignore-all lint/style/noExcessiveLinesPerFile: session event union is a single contract
import type { MessageQuote, UsageKind, UsagePurpose } from '@harnesys/contracts';
import type { Attachment } from '../domain/attachment.ts';
import type { JsonSchema } from '../domain/json-schema.ts';
import type { AskBudget, ToolAskSubject } from '../domain/tool-subject.ts';
import type { RequestPlan } from './llm-plan.ts';
import type { ModelUsage } from './model-usage.ts';
import type { ContextSessionEvent, SessionEventScope } from './session-event-types.ts';
import type { AgentSessionEvents } from './session-events-agent.ts';
import type { GraphTraceSessionEvent } from './session-events-graph-trace.ts';
import type { MemorySessionEvent } from './session-events-memory.ts';
import type { SideEffect } from './tools.ts';

export type { ModelUsage } from './model-usage.ts';
export type { SessionEventScope, SessionEventType } from './session-event-types.ts';
export type { AgentSessionEvents } from './session-events-agent.ts';
export type { GraphTraceSessionEvent } from './session-events-graph-trace.ts';

export type SessionEvent = SessionEventScope &
  (
    | {
        type: 'user';
        text: string;
        attachments?: Attachment[];
        origin?: string;
        quote?: MessageQuote;
        clientEventId?: string;
        correlationId?: string;
        triggerInstanceId?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'text-delta';
        text: string;
        id?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'reasoning-delta';
        text: string;
        id?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'reasoning-start';
        id: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'reasoning-end';
        id: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'tool';
        phase: 'streaming' | 'requested' | 'completed' | 'failed' | 'skipped';
        toolCallId: string;
        name: string;
        input?: unknown;
        output?: unknown;
        outputTruncated?: boolean;
        sideEffect?: SideEffect;
        message?: string;
        delta?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'source';
        source: unknown;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'file';
        file: unknown;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'ask';
        askId: string;
        schema: JsonSchema;
        source: 'permission' | 'approve' | 'interrupt' | 'ask_user' | 'budget' | 'agent_change';
        prompt?: string;
        budget?: AskBudget;
        tool?: {
          name: string;
          input: unknown;
          toolCallId: string;
          subject?: ToolAskSubject;
          operation?: string;
        };
        seq?: number;
        runId?: string;
      }
    | {
        type: 'hitl.answer';
        interruptId: string;
        payload?: unknown;
        rejected?: boolean;
        note?: string;
        clientEventId?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'run.started';
        attempt: number;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'model.usage';
        usage: ModelUsage;
        agentId?: string;
        costUsd?: number;
        pricingSource?: 'provider' | 'manual' | 'catalog' | 'none';
        kind?: UsageKind;
        purpose?: UsagePurpose;
        text?: string;
        reasoning?: string;
        toolCalls?: Array<{ id: string; name: string; args?: unknown }>;
        sources?: unknown[];
        files?: unknown[];
        finishReason?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'model.stats';
        tools: number;
        deferredPending: number;
        systemChars: number;
        notesChars: number;
        notesErrors: string[];
        promptCacheKey?: string;
        toolSetDigest?: string;
        plan?: RequestPlan;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'model.retry';
        attempt: number;
        maxRetries: number;
        delayMs: number;
        resumeAt?: number;
        message: string;
        code?: string;
        issues?: Array<Record<string, unknown>>;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'model.throttle';
        reason: 'rpm' | 'rpd' | 'tpm' | 'tpd';
        delayMs: number;
        resumeAt?: number;
        message: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'compaction';
        id: string;
        reason: 'threshold' | 'manual';
        coveredFrom: number;
        coveredUntil: number;
        tokensBefore: number;
        tokensAfter: number;
        summary?: string;
        coveredUntilRunId?: string;
        coveredUntilSeq?: number;
        /** Thread-cursor boundary: last covered event's threadSeq. Null = resolved-unavailable (keep everything). */
        coveredUntilThreadSeq?: number | null;
        /** Message list length at compaction time; guards cursor resolution. */
        coveredTotal?: number;
        coveredUntilEngSeq?: number;
        coveredKind?: 'assistant' | 'user' | 'tool';
        coveredToolCallId?: string;
        durable?: boolean;
        unresolvedReason?: string;
        seq?: number;
        runId?: string;
        clientEventId?: string;
      }
    | ContextSessionEvent
    | {
        type: 'compaction.progress';
        /** Anchor id this progress belongs to; the anchor event closes the card. */
        id: string;
        phase: 'started' | 'failed' | 'cancelled';
        reason?: 'threshold' | 'manual';
        coveredFrom?: number;
        coveredUntil?: number;
        message?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'run.completed';
        text?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'run.cancelled';
        reason: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'run.failed';
        message: string;
        code?: string;
        text?: string;
        seq?: number;
        runId?: string;
      }
    | { type: 'run.resumed'; message: string; seq?: number; runId?: string }
    | { type: 'run.notice'; code: string; message: string; seq?: number; runId?: string }
    | {
        type: 'hook';
        hookId: string;
        event: string;
        status: string;
        handlerType: string;
        summary?: string;
        durationMs: number;
        seq?: number;
        runId?: string;
      }
    | { type: 'done'; text?: string; seq?: number; runId?: string }
    | {
        type: 'guard';
        seam: 'tool_output' | 'external_event' | 'trigger_event' | 'memory_fact' | 'skill';
        action: 'pass' | 'tag' | 'quarantine' | 'block';
        findingId?: string;
        tool?: string;
        origin?: string;
        score?: number;
        label?: string;
        signals?: string[];
        skipped?: string;
        /** Redacted preview of the content that was screened (capped for transcript storage). */
        excerpt?: string;
        excerptTruncated?: boolean;
        contentChars?: number;
        /** Heuristic rule hits collected before the Decision call. */
        hits?: Array<{ id: string; label: string; line: number; match: string }>;
        threshold?: number;
        mode?: 'dry_run' | 'enforce';
        /** Planned action when a dry-run verdict crosses the threshold. */
        plannedAction?: 'tag' | 'quarantine' | 'block';
        seq?: number;
        runId?: string;
      }
    | {
        type: 'error';
        code: string;
        message: string;
        seq?: number;
        runId?: string;
      }
    | AgentSessionEvents
    | GraphTraceSessionEvent
    | MemorySessionEvent
    | {
        type: 'map.started';
        nodeId: string;
        count: number;
        concurrency?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'map.item.started';
        nodeId: string;
        index: number;
        workerId: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'map.item.completed';
        nodeId: string;
        index: number;
        workerId: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'map.item.failed';
        nodeId: string;
        index: number;
        workerId: string;
        code?: string;
        message?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'map.completed';
        nodeId: string;
        ok: number;
        failed: number;
        timedOut?: boolean;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'wait.started';
        askId: string;
        mode: 'sleep' | 'gate' | 'await';
        fireAt?: number;
        source: 'timer' | 'wait';
        onTimeout?: 'fail' | 'continue' | 'interrupt';
        wakeKey?: string;
        schema?: JsonSchema;
        prompt?: string;
        seq?: number;
        runId?: string;
      }
    | {
        type: 'wait.resumed';
        nodeId: string;
        timedOut: boolean;
        source: 'timer' | 'respond' | 'signal' | 'message';
        seq?: number;
        runId?: string;
      }
    | {
        type: 'placement.decided';
        profileId: string;
        profileSource: 'thread' | 'agent' | 'organization' | 'issue-rule';
        selectedNodeId?: string;
        unavailableReason?: string;
        requiredSources: Array<{ sourceId: string; access: 'read' | 'write' }>;
        candidates: Array<{
          nodeId: string;
          eligible: boolean;
          reasons: string[];
          activeClaims: number;
        }>;
        summary: string;
        seq?: number;
        runId?: string;
      }
  );
