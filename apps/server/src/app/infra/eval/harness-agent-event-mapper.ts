import type { SessionEvent } from 'harnesys';
import type { EvalCostBasis, EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import { sanitizeCliErrorText, sanitizeCliToolValue } from './cli-text-redaction.ts';

type UsageSessionEvent = Extract<SessionEvent, { type: 'model.usage' }>;
type ToolSessionEvent = Extract<SessionEvent, { type: 'tool' }>;

interface EvalUsageCost {
  costUsd: number | null;
  costBasis: EvalCostBasis;
}

export class AgentSessionEventMapper {
  private readonly startedToolIds = new Set<string>();
  private readonly recordedToolInputIds = new Set<string>();
  private sawTextDeltaSinceUsage = false;
  private sawReasoningDeltaSinceUsage = false;
  private accumulatedText = '';

  map(event: SessionEvent): EvalStreamEvent[] {
    switch (event.type) {
      case 'text-delta':
        this.sawTextDeltaSinceUsage = true;
        return this.textDeltaEvent(event.text);
      case 'reasoning-delta':
        this.sawReasoningDeltaSinceUsage = true;
        return [{ type: 'reasoning.delta', text: event.text }];
      case 'tool':
        return this.mapTool(event);
      case 'context':
        return [
          {
            type: 'context',
            kind: event.kind,
            text: event.text,
            hash: event.hash,
            ...(event.supersedes === true ? { supersedes: true } : {}),
          },
        ];
      case 'model.usage':
        return this.mapUsage(event);
      case 'ask':
        return [
          {
            type: 'run.notice',
            code: 'input_required',
            message: event.prompt ?? `Run is waiting for input (${event.source})`,
          },
        ];
      case 'run.completed':
      case 'done':
        return [{ type: 'run.completed', finalText: event.text ?? this.accumulatedText }];
      case 'run.failed':
      case 'error': {
        const events: EvalStreamEvent[] = [];
        const failedText = event.type === 'run.failed' ? event.text : undefined;
        if (
          failedText !== undefined &&
          failedText.length > 0 &&
          !this.accumulatedText.includes(failedText)
        ) {
          events.push(...this.textDeltaEvent(failedText));
        }
        events.push({
          type: 'run.failed',
          code: nonEmptyCode(event.code, 'agent_failed'),
          message: sanitizeCliErrorText(event.message),
        });
        return events;
      }
      case 'run.cancelled':
        return [{ type: 'run.cancelled', reason: event.reason }];
      case 'model.retry':
        return [
          { type: 'run.notice', code: 'model.retry', message: sanitizeCliErrorText(event.message) },
        ];
      case 'model.throttle':
        return [
          {
            type: 'run.notice',
            code: 'model.throttle',
            message: sanitizeCliErrorText(event.message),
          },
        ];
      case 'run.resumed':
        return [
          { type: 'run.notice', code: 'run.resumed', message: sanitizeCliErrorText(event.message) },
        ];
      case 'run.notice':
        return [
          {
            type: 'run.notice',
            code: nonEmptyCode(event.code, 'notice'),
            message: sanitizeCliErrorText(event.message),
          },
        ];
      default:
        return [];
    }
  }

  private textDeltaEvent(text: string): EvalStreamEvent[] {
    this.accumulatedText += text;
    return [{ type: 'text.delta', text }];
  }

  private toolStartedEvent(toolCallId: string, name: string, input: unknown): EvalStreamEvent {
    return {
      type: 'tool.started',
      toolCallId,
      name,
      ...(input === undefined ? {} : { input }),
    };
  }

  private startOrUpdateTool(
    toolCallId: string,
    name: string,
    input: unknown,
  ): EvalStreamEvent | null {
    if (!this.startedToolIds.has(toolCallId)) {
      this.startedToolIds.add(toolCallId);
      if (input !== undefined) {
        this.recordedToolInputIds.add(toolCallId);
      }
      return this.toolStartedEvent(toolCallId, name, input);
    }
    if (input === undefined || this.recordedToolInputIds.has(toolCallId)) {
      return null;
    }
    this.recordedToolInputIds.add(toolCallId);
    return this.toolStartedEvent(toolCallId, name, input);
  }

  private toolCompletedEvent(
    toolCallId: string,
    name: string,
    rawOutput: unknown,
    message: string | undefined,
    ok: boolean,
  ): EvalStreamEvent {
    const output = rawOutput === undefined ? undefined : sanitizeCliToolValue(rawOutput);
    if (ok) {
      return {
        type: 'tool.completed',
        toolCallId,
        name,
        ok: true,
        ...(output === undefined ? {} : { output }),
      };
    }
    const error = sanitizeCliErrorText(message ?? '') || 'tool failed';
    return {
      type: 'tool.completed',
      toolCallId,
      name,
      ok: false,
      ...(output === undefined ? {} : { output }),
      error,
    };
  }

  private skippedNoticeEvent(name: string, message: string | undefined): EvalStreamEvent {
    const raw = message !== undefined && message.length > 0 ? message : `Tool ${name} was skipped`;
    return {
      type: 'run.notice',
      code: 'tool_skipped',
      message: sanitizeCliErrorText(raw) || `Tool ${name} was skipped`,
    };
  }

  private mapTool(event: ToolSessionEvent): EvalStreamEvent[] {
    const toolCallId = event.toolCallId.trim();
    if (toolCallId.length === 0) {
      return [];
    }
    const name = event.name.trim().length > 0 ? event.name.trim() : 'tool';
    const input = event.input === undefined ? undefined : sanitizeCliToolValue(event.input);
    const started = this.startOrUpdateTool(toolCallId, name, input);
    const events: EvalStreamEvent[] = started === null ? [] : [started];
    if (event.phase === 'streaming' || event.phase === 'requested') {
      return events;
    }
    if (event.phase === 'completed') {
      events.push(this.toolCompletedEvent(toolCallId, name, event.output, undefined, true));
      return events;
    }
    if (event.phase === 'failed') {
      events.push(this.toolCompletedEvent(toolCallId, name, event.output, event.message, false));
      return events;
    }
    events.push(this.skippedNoticeEvent(name, event.message));
    return events;
  }

  private usageToolEvents(
    toolCalls: Array<{ id: string; name: string; args?: unknown }>,
  ): EvalStreamEvent[] {
    const events: EvalStreamEvent[] = [];
    for (const toolCall of toolCalls) {
      const toolCallId = toolCall.id.trim();
      if (toolCallId.length === 0) {
        continue;
      }
      const name = toolCall.name.trim().length > 0 ? toolCall.name.trim() : 'tool';
      const input = toolCall.args === undefined ? undefined : sanitizeCliToolValue(toolCall.args);
      const started = this.startOrUpdateTool(toolCallId, name, input);
      if (started !== null) {
        events.push(started);
      }
    }
    return events;
  }

  private mapUsage(event: UsageSessionEvent): EvalStreamEvent[] {
    const cost = resolveUsageCost(event);
    const events: EvalStreamEvent[] = [
      {
        type: 'usage',
        inputTokens: finiteNumber(event.usage.promptTokens),
        outputTokens: finiteNumber(event.usage.generatedTokens),
        cacheReadTokens: finiteNumber(event.usage.cacheReadTokens),
        cacheWriteTokens: finiteNumber(event.usage.cacheWriteTokens),
        reasoningTokens: finiteNumber(event.usage.reasoningTokens),
        costUsd: cost.costUsd,
        costBasis: cost.costBasis,
      },
    ];
    if (!this.sawTextDeltaSinceUsage && event.text !== undefined && event.text.length > 0) {
      events.push(...this.textDeltaEvent(event.text));
    }
    if (
      !this.sawReasoningDeltaSinceUsage &&
      event.reasoning !== undefined &&
      event.reasoning.length > 0
    ) {
      events.push({ type: 'reasoning.delta', text: event.reasoning });
    }
    events.push(...this.usageToolEvents(event.toolCalls ?? []));
    this.sawTextDeltaSinceUsage = false;
    this.sawReasoningDeltaSinceUsage = false;
    return events;
  }
}

function resolveUsageCost(event: UsageSessionEvent): EvalUsageCost {
  const reported = finiteNumber(event.costUsd);
  const source = event.pricingSource;
  if (source === 'provider') {
    return reported === null ? unavailableCost() : { costUsd: reported, costBasis: 'actual' };
  }
  if (source === 'catalog' || source === 'manual') {
    return reported === null ? unavailableCost() : { costUsd: reported, costBasis: 'notional' };
  }
  if (source === 'none') {
    return unavailableCost();
  }
  const providerCost = finiteNumber(event.usage.providerCostUsd);
  if (source === undefined && providerCost !== null) {
    return { costUsd: providerCost, costBasis: 'actual' };
  }
  return unavailableCost();
}

function finiteNumber(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function unavailableCost(): EvalUsageCost {
  return { costUsd: null, costBasis: 'unavailable' };
}

function nonEmptyCode(code: string | undefined, fallback: string): string {
  return code !== undefined && code.length > 0 ? code : fallback;
}
