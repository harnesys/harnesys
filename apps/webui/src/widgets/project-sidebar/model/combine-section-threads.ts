import type { Thread } from '@/entities/thread';

export function combineSectionThreads(input: {
  stored: readonly Thread[];
  archived?: readonly Thread[];
  workflows?: readonly Thread[];
  showArchived: boolean;
}): Thread[] {
  const byId = new Map<string, Thread>();
  for (const thread of input.stored) {
    byId.set(thread.id, thread);
  }
  if (input.showArchived) {
    for (const thread of input.archived ?? []) {
      if (!byId.has(thread.id)) {
        byId.set(thread.id, thread);
      }
    }
  }
  for (const thread of input.workflows ?? []) {
    if (thread.kind === 'workflow' && !byId.has(thread.id)) {
      byId.set(thread.id, thread);
    }
  }
  return [...byId.values()];
}
