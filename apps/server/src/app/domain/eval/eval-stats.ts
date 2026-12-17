import type { EvalCostBasis, EvalRunStats, EvalStreamEvent } from '@harnesys/contracts';

export function emptyEvalRunStats(): EvalRunStats {
  return {
    wallTimeMs: 0,
    steps: 0,
    toolCalls: 0,
    toolErrors: 0,
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    reasoningTokens: null,
    costUsd: null,
    costBasis: 'unavailable',
  };
}

export class EvalRunStatsAccumulator {
  private readonly seenToolCallIds = new Set<string>();
  private readonly erroredToolCallIds = new Set<string>();
  private steps = 0;
  private toolCalls = 0;
  private toolErrors = 0;
  private inputTokens: number | null = null;
  private outputTokens: number | null = null;
  private cacheReadTokens: number | null = null;
  private cacheWriteTokens: number | null = null;
  private reasoningTokens: number | null = null;
  private usageCount = 0;
  private costKnown = true;
  private costSum = 0;
  private sawNotional = false;
  private sawActual = false;
  private accumulatedText = '';

  constructor(private readonly startedAt: string | null) {}

  apply(event: EvalStreamEvent, nowMs: number): EvalRunStats {
    switch (event.type) {
      case 'text.delta':
        this.accumulatedText += event.text;
        break;
      case 'tool.started':
        this.recordToolCall(event.toolCallId);
        break;
      case 'tool.completed':
        this.recordToolCall(event.toolCallId);
        if (!event.ok) {
          this.recordToolError(event.toolCallId);
        }
        break;
      case 'usage':
        this.applyUsage(event);
        break;
      default:
        break;
    }
    return this.snapshot(nowMs);
  }

  snapshot(nowMs: number): EvalRunStats {
    const wallTimeMs = this.startedAt === null ? 0 : nowMs - Date.parse(this.startedAt);
    const costUsd = this.usageCount === 0 || !this.costKnown ? null : this.costSum;
    let costBasis: EvalCostBasis = 'unavailable';
    if (costUsd !== null) {
      if (this.sawNotional) {
        costBasis = 'notional';
      } else if (this.sawActual) {
        costBasis = 'actual';
      }
    }
    return {
      wallTimeMs,
      steps: this.steps,
      toolCalls: this.toolCalls,
      toolErrors: this.toolErrors,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      cacheReadTokens: this.cacheReadTokens,
      cacheWriteTokens: this.cacheWriteTokens,
      reasoningTokens: this.reasoningTokens,
      costUsd,
      costBasis,
    };
  }

  resolveFinalText(terminalEvent: EvalStreamEvent | null): string | null {
    const terminalText = terminalEvent?.type === 'run.completed' ? terminalEvent.finalText : '';
    if (terminalText.length > 0) {
      return terminalText;
    }
    return this.accumulatedText.length > 0 ? this.accumulatedText : null;
  }

  private recordToolCall(toolCallId: string): void {
    if (this.seenToolCallIds.has(toolCallId)) {
      return;
    }
    this.seenToolCallIds.add(toolCallId);
    this.toolCalls += 1;
  }

  private recordToolError(toolCallId: string): void {
    if (this.erroredToolCallIds.has(toolCallId)) {
      return;
    }
    this.erroredToolCallIds.add(toolCallId);
    this.toolErrors += 1;
  }

  private applyUsage(event: Extract<EvalStreamEvent, { type: 'usage' }>): void {
    this.steps += 1;
    this.usageCount += 1;
    if (event.inputTokens !== null) {
      this.inputTokens = (this.inputTokens ?? 0) + event.inputTokens;
    }
    if (event.outputTokens !== null) {
      this.outputTokens = (this.outputTokens ?? 0) + event.outputTokens;
    }
    if (event.cacheReadTokens !== null) {
      this.cacheReadTokens = (this.cacheReadTokens ?? 0) + event.cacheReadTokens;
    }
    if (event.cacheWriteTokens !== null) {
      this.cacheWriteTokens = (this.cacheWriteTokens ?? 0) + event.cacheWriteTokens;
    }
    if (event.reasoningTokens !== null) {
      this.reasoningTokens = (this.reasoningTokens ?? 0) + event.reasoningTokens;
    }
    if (event.costUsd === null || event.costBasis === 'unavailable') {
      this.costKnown = false;
      return;
    }
    this.costSum += event.costUsd;
    if (event.costBasis === 'actual') {
      this.sawActual = true;
    } else {
      this.sawNotional = true;
    }
  }
}
