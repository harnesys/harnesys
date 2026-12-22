import type { Thread } from '@/entities/thread';

export function combineSectionThreads(input: {
  stored: readonly Thread[];
  archived?: readonly Thread[];
  workflows?: readonly Thread[];
  archivedView: boolean;
}): Thread[] {
  const byId = new Map<string, Thread>();
  const primary = input.archivedView ? (input.archived ?? []) : input.stored;
  for (const thread of primary) {
    byId.set(thread.id, thread);
  }
  for (const thread of input.workflows ?? []) {
    if (thread.kind === 'workflow' && !byId.has(thread.id)) {
      byId.set(thread.id, thread);
    }
  }
  return [...byId.values()];
}
