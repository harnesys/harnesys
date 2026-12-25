import { threadEventText } from '@harnesys/studio-shared';
import type { SpawnEffectsJournal } from 'harnesys';

const REPORT_EFFECTS_MAX_LINES = 16;
const REPORT_EFFECT_LINE_MAX_CHARS = 100;
const REPORT_OUTPUT_MAX_CHARS = 4000;

export interface BackgroundBudgetHit {
  kind: 'steps' | 'tokens' | 'deadline';
  limit: number;
  used: number;
  closingStep: boolean;
}

export interface BackgroundQuota {
  maxSteps?: number;
  maxTokens?: number;
  deadlineMs?: number;
}

export interface BackgroundUsage {
  steps: number;
  tokens: number;
}

export interface BackgroundReportTextInput {
  spawnId: string;
  agentName?: string;
  agentId: string;
  output?: unknown;
  error?: { code: string; message: string };
  blocked?: Array<{ tool: string; reason: string }>;
  budget?: BackgroundBudgetHit;
  quota?: BackgroundQuota;
  usage?: BackgroundUsage;
  effects?: SpawnEffectsJournal;
  caps?: string[];
  toolUse?: { total: number; used: string[]; unused: string[] };
}

function clipNote(note: string): string {
  const flat = note.replace(/\s+/g, ' ').trim();
  return flat.length > REPORT_EFFECT_LINE_MAX_CHARS
    ? `${flat.slice(0, REPORT_EFFECT_LINE_MAX_CHARS)}…`
    : flat;
}

function clipOutput(text: string): string {
  return text.length > REPORT_OUTPUT_MAX_CHARS
    ? `${text.slice(0, REPORT_OUTPUT_MAX_CHARS)}...`
    : text;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function assistantContentOf(rec: Record<string, unknown>): string | null {
  if (rec.role !== undefined && rec.role !== 'assistant') {
    return null;
  }
  const content = rec.content;
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return null;
  }
  const parts: string[] = [];
  for (const part of content) {
    const row = recordOf(part);
    if (row !== null && typeof row.text === 'string' && row.text) {
      parts.push(row.text);
    }
  }
  return parts.length > 0 ? parts.join('\n') : null;
}

function safeJsonOf(output: unknown): string {
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

function outputTextOf(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  if (output === null || output === undefined) {
    return '';
  }
  const rec = recordOf(output);
  const text = rec === null ? null : assistantContentOf(rec);
  return text ?? safeJsonOf(output);
}

export function blockedTextOf(
  blocked: Array<{ tool: string; reason: string }> | undefined,
): string | null {
  if (blocked === undefined || blocked.length === 0) {
    return null;
  }
  const shown = blocked.slice(0, REPORT_EFFECTS_MAX_LINES);
  const lines = shown.map((entry) => `- \`${entry.tool}\`: ${clipNote(entry.reason)}`);
  const hidden = blocked.length - shown.length;
  if (hidden > 0) {
    lines.push(`… +${hidden} more blocked calls not shown`);
  }
  return `Blocked tool calls (${blocked.length}):\n${lines.join('\n')}`;
}

export function effectsTextOf(journal: SpawnEffectsJournal | undefined): string | null {
  if (journal === undefined || journal.entries.length === 0) {
    return null;
  }
  const shown = journal.entries.slice(0, REPORT_EFFECTS_MAX_LINES);
  const lines = shown.map((entry) => {
    const note = entry.note === undefined ? '' : ` ${clipNote(entry.note)}`;
    return entry.ok ? `- \`${entry.tool}\`${note}` : `- \`${entry.tool}\` → FAILED${note}`;
  });
  const hidden = journal.entries.length - shown.length + journal.omitted;
  if (hidden > 0) {
    lines.push(`… +${hidden} more write operations not shown`);
  }
  const total = journal.entries.length + journal.omitted;
  return `Write effects performed (${total}):\n${lines.join('\n')}`;
}

export function budgetTextOf(
  budget: BackgroundBudgetHit | undefined,
  usage: BackgroundUsage | undefined,
): string | null {
  const lines: string[] = [];
  if (budget !== undefined) {
    const closing = budget.closingStep ? 'closing report composed' : 'no closing report composed';
    lines.push(
      `Budget exhausted: ${budget.kind} limit ${budget.limit}, used ${budget.used} (${closing})`,
    );
  }
  if (usage !== undefined) {
    lines.push(`Usage: ${usage.steps} steps, ${usage.tokens} tokens`);
  }
  return lines.length === 0 ? null : lines.join('\n');
}

export function capsTextOf(caps: string[] | undefined): string | null {
  if (caps === undefined || caps.length === 0) {
    return null;
  }
  const shown = caps.slice(0, REPORT_EFFECTS_MAX_LINES);
  const lines = shown.map((line) => `- ${line}`);
  const hidden = caps.length - shown.length;
  if (hidden > 0) {
    lines.push(`… +${hidden} more`);
  }
  return `Capabilities unavailable for this agent:\n${lines.join('\n')}`;
}

export function toolUseTextOf(
  toolUse: { total: number; used: string[]; unused: string[] } | undefined,
): string | null {
  if (toolUse === undefined) {
    return null;
  }
  const lines = [
    `Tools used (${toolUse.used.length}/${toolUse.total}): ${toolUse.used.length > 0 ? toolUse.used.join(', ') : '(none)'}`,
  ];
  if (toolUse.unused.length > 0) {
    const shown = toolUse.unused.slice(0, REPORT_EFFECTS_MAX_LINES);
    const hidden = toolUse.unused.length - shown.length;
    lines.push(`Unused tools: ${shown.join(', ')}${hidden > 0 ? ` … +${hidden} more` : ''}`);
  }
  return lines.join('\n');
}

function joinBodyParts(...parts: string[]): string {
  return parts.filter((part) => part.trim() !== '').join('\n\n');
}

export function backgroundReportTextOf(input: BackgroundReportTextInput): string {
  const base = {
    kind: 'background' as const,
    source: input.agentName ?? input.agentId,
    code: input.spawnId,
    at: new Date().toISOString(),
  };
  if (input.error !== undefined) {
    const closing = clipOutput(outputTextOf(input.output));
    const extras = [
      budgetTextOf(input.budget, input.usage),
      blockedTextOf(input.blocked),
      effectsTextOf(input.effects),
      capsTextOf(input.caps),
      toolUseTextOf(input.toolUse),
      closing === '' ? null : `Closing report:\n${closing}`,
    ]
      .filter((part): part is string => part !== null)
      .join('\n\n');
    if (input.error.code === 'spawn_aborted') {
      return threadEventText({ ...base, status: 'stopped', body: extras });
    }
    const failure = `\`${input.error.code}\`: ${input.error.message}`;
    return threadEventText({ ...base, status: 'failed', body: joinBodyParts(failure, extras) });
  }
  const trimmed = clipOutput(outputTextOf(input.output));
  const tools = toolUseTextOf(input.toolUse);
  return threadEventText({
    ...base,
    status: 'finished',
    body: tools === null ? trimmed : joinBodyParts(trimmed, tools),
    instructions: `Use \`agents_run\` action \`status\` with spawnId \`${input.spawnId}\` and \`output: true\` for the full output.`,
  });
}
