import type { Thread } from '@/entities/thread';
import { sortThreadsByActivity } from './thread-order';

export type AllThreadKind = 'agents' | 'evals' | 'groups' | 'issues' | 'people' | 'runs';

export const ALL_THREAD_KINDS: readonly AllThreadKind[] = [
  'agents',
  'evals',
  'groups',
  'issues',
  'people',
  'runs',
];

export const ALL_KIND_LABELS: Record<AllThreadKind, string> = {
  agents: 'Agents',
  evals: 'Evals',
  groups: 'Groups',
  issues: 'Issues',
  people: 'People',
  runs: 'Runs',
};

export type AllView = 'all' | 'active' | 'inactive';

export type ThreadsDisplayMode = 'flat' | 'agent' | 'issue' | 'eval';

export type FoldableThreadKind = 'agents' | 'evals' | 'issues' | 'runs';

export interface DisplayOption {
  id: ThreadsDisplayMode;
  label: string;
}

const AGENT_DISPLAY_OPTIONS: readonly DisplayOption[] = [
  { id: 'flat', label: 'Flat' },
  { id: 'agent', label: 'By agent' },
];

const ISSUE_DISPLAY_OPTIONS: readonly DisplayOption[] = [
  ...AGENT_DISPLAY_OPTIONS,
  { id: 'issue', label: 'By issue' },
];

const EVAL_DISPLAY_OPTIONS: readonly DisplayOption[] = [
  { id: 'eval', label: 'By eval' },
  { id: 'flat', label: 'Flat' },
];

export const DISPLAY_OPTIONS_BY_KIND: Record<FoldableThreadKind, readonly DisplayOption[]> = {
  agents: AGENT_DISPLAY_OPTIONS,
  evals: EVAL_DISPLAY_OPTIONS,
  issues: ISSUE_DISPLAY_OPTIONS,
  runs: AGENT_DISPLAY_OPTIONS,
};

export const DEFAULT_DISPLAY_MODES: Record<FoldableThreadKind, ThreadsDisplayMode> = {
  agents: 'agent',
  evals: 'eval',
  issues: 'issue',
  runs: 'agent',
};

export type DisplayModes = Record<FoldableThreadKind, ThreadsDisplayMode>;

export function isFoldableThreadKind(kind: AllThreadKind): kind is FoldableThreadKind {
  return kind === 'agents' || kind === 'evals' || kind === 'issues' || kind === 'runs';
}

export function displayModeForKind(
  kind: AllThreadKind,
  modes: Readonly<DisplayModes>,
): ThreadsDisplayMode {
  return isFoldableThreadKind(kind) ? modes[kind] : 'flat';
}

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

export function allKindOf(thread: Thread): AllThreadKind {
  if (thread.origin === 'eval') {
    return 'evals';
  }
  if (thread.kind === 'issue') {
    return 'issues';
  }
  if (thread.kind === 'direct') {
    return 'people';
  }
  if (thread.kind === 'group') {
    return 'groups';
  }
  if (thread.origin === 'automation') {
    return 'runs';
  }
  return 'agents';
}

export interface AllAgentGroup {
  agentId: string | null;
  threads: Thread[];
}

export interface AllIssueGroup {
  issueId: string | null;
  threads: Thread[];
}

export interface AllEvalGroup {
  evalBenchId: string | null;
  evalBenchTitle: string | null;
  threads: Thread[];
}

export interface AllKindGroup {
  kind: AllThreadKind;
  threads: Thread[];
  agentGroups: AllAgentGroup[];
  issueGroups: AllIssueGroup[];
  evalGroups: AllEvalGroup[];
}

export interface AllThreadsViewInput {
  threads: readonly Thread[];
  viewerActorId: string | null;
  departmentsOf: (thread: Thread) => readonly string[];
  unitScopes: readonly string[];
  views: readonly AllView[];
  query: string;
  kindOrder: readonly AllThreadKind[];
  hiddenKinds: readonly AllThreadKind[];
  showArchived: boolean;
  isArchived?: (thread: Thread) => boolean;
  isActive: (thread: Thread) => boolean;
  displayModes: Readonly<DisplayModes>;
  archivedDisplayModes?: Readonly<DisplayModes>;
  flatSort: AllFlatSort;
  agentNameOf: (thread: Thread) => string | null;
  issueThreadVisible: (thread: Thread) => boolean;
}

export interface AllThreadsView {
  kindGroups: AllKindGroup[];
  archivedKindGroups: AllKindGroup[];
  total: number;
  archivedTotal: number;
}

export function allThreadsView(input: AllThreadsViewInput): AllThreadsView {
  const visibleKinds = input.kindOrder.filter((kind) => !input.hiddenKinds.includes(kind));
  const allStates = input.views.length === 0 || input.views.includes('all');
  const showActive = allStates || input.views.includes('active');
  const showInactive = allStates || input.views.includes('inactive');
  const isArchived = input.isArchived ?? ((thread: Thread) => (thread.archivedAt ?? null) !== null);
  const filtered = input.threads.filter((thread) => {
    const kind = allKindOf(thread);
    if (!visibleKinds.includes(kind)) {
      return false;
    }
    if (!matchesScopes(thread, input.unitScopes, input.departmentsOf, input.viewerActorId)) {
      return false;
    }
    if (!input.showArchived && isArchived(thread)) {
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
  const activeThreads = filtered.filter((thread) => !isArchived(thread));
  const archivedThreads = filtered.filter(isArchived);
  const archivedModes = input.archivedDisplayModes ?? input.displayModes;
  const kindGroups = buildKindGroups(activeThreads, visibleKinds, input, input.displayModes);
  const archivedKindGroups = buildKindGroups(archivedThreads, visibleKinds, input, archivedModes);
  return {
    kindGroups,
    archivedKindGroups,
    total: activeThreads.length,
    archivedTotal: archivedThreads.length,
  };
}

function buildKindGroups(
  threads: readonly Thread[],
  visibleKinds: readonly AllThreadKind[],
  input: AllThreadsViewInput,
  displayModes: Readonly<DisplayModes>,
): AllKindGroup[] {
  const kindGroups: AllKindGroup[] = [];
  for (const kind of visibleKinds) {
    const group = threads.filter((thread) => allKindOf(thread) === kind);
    if (group.length > 0) {
      const mode = displayModeForKind(kind, displayModes);
      const ordered =
        mode === 'flat'
          ? sortFlatThreads(group, input.flatSort, input.agentNameOf)
          : sortThreadsByActivity(group, input.isActive);
      kindGroups.push({
        kind,
        threads: ordered,
        agentGroups: agentFolded(mode, kind) ? groupThreadsByAgent(ordered) : [],
        issueGroups: issueFolded(mode, kind) ? groupThreadsByIssue(ordered) : [],
        evalGroups: evalFolded(mode, kind) ? groupThreadsByEval(ordered) : [],
      });
    }
  }
  return kindGroups;
}

function agentThreads(kind: AllThreadKind): boolean {
  return kind === 'agents' || kind === 'issues' || kind === 'runs';
}

function agentFolded(mode: ThreadsDisplayMode, kind: AllThreadKind): boolean {
  if (!agentThreads(kind)) {
    return false;
  }
  return kind === 'issues' ? mode === 'agent' : mode !== 'flat';
}

function issueFolded(mode: ThreadsDisplayMode, kind: AllThreadKind): boolean {
  return mode === 'issue' && kind === 'issues';
}

function evalFolded(mode: ThreadsDisplayMode, kind: AllThreadKind): boolean {
  return mode === 'eval' && kind === 'evals';
}

export function threadAgentId(thread: Thread): string | null {
  return (
    thread.agentId ??
    thread.members.find((member) => member.actor.kind === 'agent')?.actor.id ??
    null
  );
}

export function groupThreadsByAgent(threads: readonly Thread[]): AllAgentGroup[] {
  const byAgent = new Map<string | null, Thread[]>();
  for (const thread of threads) {
    const agentId = threadAgentId(thread);
    const group = byAgent.get(agentId) ?? [];
    group.push(thread);
    byAgent.set(agentId, group);
  }
  return [...byAgent.entries()].map(([agentId, group]) => ({ agentId, threads: group }));
}

export function groupThreadsByIssue(threads: readonly Thread[]): AllIssueGroup[] {
  const byIssue = new Map<string | null, Thread[]>();
  for (const thread of threads) {
    const issueId = thread.issueId ?? null;
    const group = byIssue.get(issueId) ?? [];
    group.push(thread);
    byIssue.set(issueId, group);
  }
  return [...byIssue.entries()].map(([issueId, group]) => ({ issueId, threads: group }));
}

export function groupThreadsByEval(threads: readonly Thread[]): AllEvalGroup[] {
  const byEval = new Map<string, AllEvalGroup>();
  for (const thread of threads) {
    const evalBenchId = thread.evalBenchId ?? null;
    const key = evalBenchId ?? `title:${thread.evalBenchTitle ?? thread.title}`;
    const group = byEval.get(key);
    if (group) {
      group.threads.push(thread);
      group.evalBenchTitle ??= thread.evalBenchTitle ?? null;
    } else {
      byEval.set(key, {
        evalBenchId,
        evalBenchTitle: thread.evalBenchTitle ?? null,
        threads: [thread],
      });
    }
  }
  return [...byEval.values()];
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
