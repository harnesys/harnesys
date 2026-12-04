import type { ExplainEntry, ExplainStatus } from './capability-explain.ts';
import type { LlmNote, LlmNoteProvider } from './llm-notes.ts';

const DIGEST_MAX_LINES = 12;
const ABSENT_STATUSES: readonly ExplainStatus[] = [
  'disabled',
  'misconfigured',
  'runtime-unavailable',
  'dropped-by-mode',
  'denied-by-universe',
  'denied-by-permission',
];

export function capabilityDigest(explain: ExplainEntry[], present?: ReadonlySet<string>): string[] {
  const lines: string[] = [];
  const emitted = new Set<string>();
  const absent = explain.filter((entry) => {
    if (entry.kind === 'pack') {
      return (
        entry.status === 'disabled' ||
        entry.status === 'misconfigured' ||
        entry.status === 'runtime-unavailable' ||
        entry.status === 'denied-by-universe'
      );
    }
    return (
      entry.kind === 'tool' &&
      ABSENT_STATUSES.includes(entry.status) &&
      present?.has(entry.item) !== true
    );
  });
  const groupCounts = new Map<string, number>();
  for (const entry of absent) {
    const key = `${entry.source} ${entry.reason}`;
    groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
  }
  for (const entry of absent) {
    const key = `${entry.source} ${entry.reason}`;
    const groupSize = groupCounts.get(key) ?? 1;
    if (groupSize >= 3) {
      if (emitted.has(key)) {
        continue;
      }
      emitted.add(key);
      lines.push(`${entry.source} — ${groupSize} tools: ${entry.reason}`);
      continue;
    }
    const line = `${entry.item} — ${entry.reason}`;
    if (emitted.has(line)) {
      continue;
    }
    emitted.add(line);
    lines.push(line);
  }
  const overflow = lines.length - DIGEST_MAX_LINES;
  if (overflow > 0) {
    return [...lines.slice(0, DIGEST_MAX_LINES), `… +${overflow} more unavailable capabilities`];
  }
  return lines;
}

export function capabilityNote(digest: string[]): LlmNote | null {
  if (digest.length === 0) {
    return null;
  }
  return {
    tag: 'capabilities',
    text:
      'Capabilities unavailable to this run — each line names the cause. Owner-disabled and not-granted entries are intentional owner decisions: ask the owner to change them. Misconfigured entries mean the stored pack configuration value is invalid: ask the owner to fix the pack value in the project UI; this is not an owner-disabled decision. Runtime-unavailable entries are host/fleet limitations: move the agent to a host with the pack or remove the pack. Permission-denied entries are permission policy. Deferred tools load with load_tools. Do not report these as bugs, retry, or work around them. If a task needs one, deliver the partial result and state the exact blocker instead of retrying:\n' +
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
