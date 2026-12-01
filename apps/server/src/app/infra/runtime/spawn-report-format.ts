import type { SpawnEffectsJournal } from 'harnesys';

const REPORT_EFFECTS_MAX_LINES = 16;
const REPORT_EFFECT_LINE_MAX_CHARS = 100;

function clipNote(note: string): string {
  const flat = note.replace(/\s+/g, ' ').trim();
  return flat.length > REPORT_EFFECT_LINE_MAX_CHARS
    ? `${flat.slice(0, REPORT_EFFECT_LINE_MAX_CHARS)}…`
    : flat;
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
