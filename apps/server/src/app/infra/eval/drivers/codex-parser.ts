import type { EvalStreamEvent } from '../../../domain/eval/eval-events.ts';
import {
  type CliTextRedaction,
  classifyCliFailureText,
  sanitizeCliErrorText,
} from '../cli-text-redaction.ts';
import { type CodexParserState, parseCodexItemEvent } from './codex-item-parser.ts';
import { isRecord, numberOrNull, sanitizedMessage } from './parser-utils.ts';

export type { CodexParserState } from './codex-item-parser.ts';

const CODEX_AUTH_MESSAGE = 'Codex authentication required. Run `codex login` and retry.';

export function createCodexParserState(redaction: CliTextRedaction = {}): CodexParserState {
  return { lastAgentMessage: '', redaction };
}

export function codexAuthRequiredEvent(): EvalStreamEvent {
  return { type: 'run.failed', code: 'runner_auth_required', message: CODEX_AUTH_MESSAGE };
}

export function codexExitFailure(
  stderr: string,
  redaction: CliTextRedaction = {},
): EvalStreamEvent {
  const kind = classifyCliFailureText(stderr, redaction);
  if (kind === 'auth') {
    return codexAuthRequiredEvent();
  }
  const detail = sanitizeCliErrorText(stderr, 300, redaction);
  if (kind === 'config') {
    return {
      type: 'run.failed',
      code: 'runner_config_required',
      message:
        detail.length > 0
          ? `Codex configuration required: ${detail}`
          : 'Codex configuration required. Check the Codex model/provider configuration and retry.',
    };
  }
  return {
    type: 'run.failed',
    code: 'runner_failed',
    message: detail.length > 0 ? `Codex failed: ${detail}` : 'Codex exited without completing.',
  };
}

function parseUsage(value: unknown): EvalStreamEvent | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    type: 'usage',
    inputTokens: numberOrNull(value.input_tokens),
    outputTokens: numberOrNull(value.output_tokens),
    cacheReadTokens: numberOrNull(value.cached_input_tokens),
    cacheWriteTokens: numberOrNull(value.cache_write_input_tokens),
    reasoningTokens: numberOrNull(value.reasoning_output_tokens),
    costUsd: null,
    costBasis: 'unavailable',
  };
}

function parseTurnCompleted(
  record: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  const events: EvalStreamEvent[] = [];
  const usage = parseUsage(record.usage);
  if (usage !== null) {
    events.push(usage);
  }
  events.push({ type: 'run.completed', finalText: state.lastAgentMessage });
  return events;
}

export function parseCodexLine(line: string, state: CodexParserState): EvalStreamEvent[] {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || typeof parsed.type !== 'string') {
    return [];
  }
  switch (parsed.type) {
    case 'error': {
      const message =
        sanitizedMessage(parsed.message, state.redaction) ??
        sanitizedMessage(parsed.error, state.redaction) ??
        'Codex reported an error';
      return [{ type: 'run.notice', code: 'runner_retry', message }];
    }
    case 'item.started':
      return parseCodexItemEvent('started', parsed.item, state);
    case 'item.updated':
      return parseCodexItemEvent('updated', parsed.item, state);
    case 'item.completed':
      return parseCodexItemEvent('completed', parsed.item, state);
    case 'turn.completed':
      return parseTurnCompleted(parsed, state);
    case 'turn.failed': {
      const message = sanitizedMessage(parsed.error, state.redaction) ?? 'Codex turn failed';
      return [{ type: 'run.failed', code: 'runner_failed', message }];
    }
    default:
      return [];
  }
}

export function parseCodexJsonl(
  jsonl: string,
  state: CodexParserState = createCodexParserState(),
): EvalStreamEvent[] {
  const events: EvalStreamEvent[] = [];
  for (const line of jsonl.split('\n')) {
    events.push(...parseCodexLine(line, state));
  }
  return events;
}
