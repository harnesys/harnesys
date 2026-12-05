import type { Thread } from '@/entities/thread';
import { sortThreadsByActivity } from './thread-order';

export type AllThreadKind = 'agents' | 'groups' | 'issues' | 'people' | 'runs';

export const ALL_THREAD_KINDS: readonly AllThreadKind[] = [
  'agents',
  'groups',
  'issues',
  'people',
  'runs',
];

export const ALL_KIND_LABELS: Record<AllThreadKind, string> = {
  agents: 'Agents',
  groups: 'Groups',
  issues: 'Issues',
  people: 'People',
  runs: 'Runs',
};

export type AllView = 'all' | 'active' | 'inactive';

export type AllFlatSort = 'time' | 'agent';

export const ALL_FLAT_SORT_OPTIONS: readonly { id: AllFlatSort; label: string }[] = [
  { id: 'time', label: 'Time' },
  { id: 'agent', label: 'Agent' },
];

export const ALL_SCOPE_ORG = 'org';
export const ALL_SCOPE_MINE = 'mine';

export const ALL_VIEW_OPTIONS: readonly { id: AllView; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
];

export function allKindOf(thread: Thread, triggerThreadIds: ReadonlySet<string>): AllThreadKind {
  if (thread.kind === 'issue') {
    return 'issues';
  }
  if (thread.kind === 'direct') {
    return 'people';
  }
  if (thread.kind === 'group') {
    return 'groups';
  }
  if (thread.kind === 'schedule' || thread.kind === 'webhook' || triggerThreadIds.has(thread.id)) {
    return 'runs';
  }
  return 'agents';
}

export interface AllAgentGroup {
  agentId: string | null;
  threads: Thread[];
}

export interface AllKindGroup {
  kind: AllThreadKind;
  threads: Thread[];
  agentGroups: AllAgentGroup[];
}

export interface AllThreadsViewInput {
  threads: readonly Thread[];
  triggerThreadIds: ReadonlySet<string>;
  viewerActorId: string | null;
  departmentsOf: (thread: Thread) => readonly string[];
  unitScopes: readonly string[];
  views: readonly AllView[];
  query: string;
  kindOrder: readonly AllThreadKind[];
  hiddenKinds: readonly AllThreadKind[];
  isActive: (thread: Thread) => boolean;
  flatSort: AllFlatSort | null;
  agentNameOf: (thread: Thread) => string | null;
  issueThreadVisible: (thread: Thread) => boolean;
}

export interface AllThreadsView {
  kindGroups: AllKindGroup[];
  total: number;
}

export function allThreadsView(input: AllThreadsViewInput): AllThreadsView {
  const visibleKinds = input.kindOrder.filter((kind) => !input.hiddenKinds.includes(kind));
  const allStates = input.views.length === 0 || input.views.includes('all');
  const showActive = allStates || input.views.includes('active');
  const showInactive = allStates || input.views.includes('inactive');
  const filtered = input.threads.filter((thread) => {
    const kind = allKindOf(thread, input.triggerThreadIds);
    if (!visibleKinds.includes(kind)) {
      return false;
    }
    if (!matchesScopes(thread, input.unitScopes, input.departmentsOf, input.viewerActorId)) {
      return false;
    }
    if (!matchesQuery(thread, input.query)) {
      return false;
    }
    if (kind === 'issues' && !input.issueThreadVisible(thread)) {
      return false;
    }
    const active = input.isActive(thread);
    return active ? showActive : showInactive;
  });
  const kindGroups: AllKindGroup[] = [];
  for (const kind of visibleKinds) {
    const group = filtered.filter((thread) => allKindOf(thread, input.triggerThreadIds) === kind);
    if (group.length > 0) {
      const threads = input.flatSort
        ? sortFlatThreads(group, input.flatSort, input.agentNameOf)
        : sortThreadsByActivity(group, input.isActive);
      kindGroups.push({
        kind,
        threads,
        agentGroups: agentThreads(kind) ? groupByAgent(threads) : [],
      });
    }
  }
  return { kindGroups, total: filtered.length };
}

function agentThreads(kind: AllThreadKind): boolean {
  return kind === 'agents' || kind === 'issues' || kind === 'runs';
}

export function threadAgentId(thread: Thread): string | null {
  return (
    thread.agentId ??
    thread.members.find((member) => member.actor.kind === 'agent')?.actor.id ??
    null
  );
}

function groupByAgent(threads: readonly Thread[]): AllAgentGroup[] {
  const byAgent = new Map<string | null, Thread[]>();
  for (const thread of threads) {
    const agentId = threadAgentId(thread);
    const group = byAgent.get(agentId) ?? [];
    group.push(thread);
    byAgent.set(agentId, group);
  }
  return [...byAgent.entries()].map(([agentId, group]) => ({ agentId, threads: group }));
}

function sortFlatThreads(
  threads: readonly Thread[],
  sort: AllFlatSort,
  agentNameOf: (thread: Thread) => string | null,
): Thread[] {
  const byTime = (a: Thread, b: Thread): number => b.updatedAt.localeCompare(a.updatedAt);
  if (sort === 'time') {
    return [...threads].sort(byTime);
  }
  return [...threads].sort((a, b) => {
    const nameDelta = compareAgentNames(agentNameOf(a), agentNameOf(b));
    return nameDelta !== 0 ? nameDelta : byTime(a, b);
  });
}

function compareAgentNames(a: string | null, b: string | null): number {
  if (a === null) {
    return b === null ? 0 : 1;
  }
  if (b === null) {
    return -1;
  }
  return a.localeCompare(b);
}

function matchesScopes(
  thread: Thread,
  scopes: readonly string[],
  departmentsOf: (thread: Thread) => readonly string[],
  viewerActorId: string | null,
): boolean {
  if (scopes.length === 0 || scopes.includes(ALL_SCOPE_ORG)) {
    return true;
  }
  if (
    scopes.includes(ALL_SCOPE_MINE) &&
    viewerActorId !== null &&
    thread.members.some((member) => member.actor.id === viewerActorId)
  ) {
    return true;
  }
  const departments = departmentsOf(thread);
  return scopes.some((scope) => scope !== ALL_SCOPE_MINE && departments.includes(scope));
}

function matchesQuery(thread: Thread, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  return thread.title.toLowerCase().includes(needle);
}
