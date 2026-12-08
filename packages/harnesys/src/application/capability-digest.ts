import type { ExplainEntry, ExplainStatus } from './capability-explain.ts';
import { PACK_PREFIX, packNameOf } from './capability-explain.ts';
import type { LlmNote, LlmNoteProvider } from './llm-notes.ts';

const DIGEST_MAX_LINES = 12;
const ABSENT_STATUSES: readonly ExplainStatus[] = [
  'deferred',
  'runtime-unavailable',
  'denied-by-universe',
  'denied-by-permission',
];

function sourceLabel(source: string): string {
  return packNameOf(source) ?? source;
}

function renderReason(reason: string): string {
  return reason.split(PACK_PREFIX).join('');
}

export function capabilityDigest(explain: ExplainEntry[], present?: ReadonlySet<string>): string[] {
  const emitted = new Set<string>();
  const deferredLines: string[] = [];
  const otherEntries: ExplainEntry[] = [];
  for (const entry of explain) {
    if (entry.kind !== 'tool' || !ABSENT_STATUSES.includes(entry.status)) {
      continue;
    }
    if (entry.status !== 'deferred' && present?.has(entry.item) === true) {
      continue;
    }
    if (entry.status === 'deferred') {
      if (emitted.has(entry.item)) {
        continue;
      }
      emitted.add(entry.item);
      deferredLines.push(`${entry.item} — ${renderReason(entry.reason)}`);
      continue;
    }
    otherEntries.push(entry);
  }
  const groupCounts = new Map<string, number>();
  for (const entry of otherEntries) {
    const key = `${entry.source} ${entry.reason}`;
    groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
  }
  const otherLines: string[] = [];
  for (const entry of otherEntries) {
    const key = `${entry.source} ${entry.reason}`;
    const groupSize = groupCounts.get(key) ?? 1;
    if (groupSize >= 3) {
      if (emitted.has(key)) {
        continue;
      }
      emitted.add(key);
      otherLines.push(
        `${sourceLabel(entry.source)} — ${groupSize} tools: ${renderReason(entry.reason)}`,
      );
      continue;
    }
    const line = `${entry.item} — ${renderReason(entry.reason)}`;
    if (emitted.has(line)) {
      continue;
    }
    emitted.add(line);
    otherLines.push(line);
  }
  const overflow = otherLines.length - DIGEST_MAX_LINES;
  return [
    ...deferredLines,
    ...otherLines.slice(0, DIGEST_MAX_LINES),
    ...(overflow > 0 ? [`… +${overflow} more unavailable capabilities`] : []),
  ];
}

export function capabilityNote(digest: string[]): LlmNote | null {
  if (digest.length === 0) {
    return null;
  }
  return {
    tag: 'capabilities',
    text:
      'Tools listed below are not available in this run; each line names the reason. A deferred tool loads with load_tools under its exact name. For every other listed tool the run simply cannot use it: do not retry it, work around it, or report it as a bug. If a task needs one, deliver the partial result and state the exact blocker instead:\n' +
      digest.map((line) => `- ${line}`).join('\n'),
  };
}

export function createCapabilityLinesProvider(lines: string[]): LlmNoteProvider {
  return () => {
    const note = capabilityNote(lines);
    return note === null ? [] : [note];
  };
}

export function createCapabilityNoteProvider(
  explain: ExplainEntry[],
  present?: ReadonlySet<string>,
): LlmNoteProvider {
  return createCapabilityLinesProvider(capabilityDigest(explain, present));
}
