import type { Thread } from '@/entities/thread';
import { matchesThreadTitle } from './all-threads-query';
import { matchesScopes } from './all-threads-scopes';

export { ALL_SCOPE_MINE, ALL_SCOPE_ORG } from './all-threads-scopes';

export type AllThreadKind =
  | 'agents'
  | 'evals'
  | 'groups'
  | 'issues'
  | 'people'
  | 'runs'
  | 'workflows';

export const ALL_THREAD_KINDS: readonly AllThreadKind[] = [
  'agents',
  'evals',
  'groups',
  'issues',
  'people',
  'runs',
  'workflows',
];
export const DEFAULT_HIDDEN_KINDS: readonly AllThreadKind[] = ['workflows'];
export const ALL_KIND_LABELS: Record<AllThreadKind, string> = {
  agents: 'Agents',
  evals: 'Experiments',
  groups: 'Groups',
  issues: 'Issues',
  people: 'People',
  runs: 'Runs',
  workflows: 'Workflows',
};
export type AllView = 'all' | 'active' | 'inactive';
export type ThreadsDisplayMode = 'flat' | 'agent' | 'issue' | 'eval';
export type FoldableThreadKind = 'agents' | 'evals' | 'issues' | 'runs' | 'workflows';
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
  workflows: AGENT_DISPLAY_OPTIONS,
};

export const DEFAULT_DISPLAY_MODES: Record<FoldableThreadKind, ThreadsDisplayMode> = {
  agents: 'agent',
  evals: 'eval',
  issues: 'issue',
  runs: 'agent',
  workflows: 'flat',
};

export type DisplayModes = Record<FoldableThreadKind, ThreadsDisplayMode>;

export function isFoldableThreadKind(kind: AllThreadKind): kind is FoldableThreadKind {
  return (
    kind === 'agents' ||
    kind === 'evals' ||
    kind === 'issues' ||
    kind === 'runs' ||
    kind === 'workflows'
  );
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

export const ALL_VIEW_OPTIONS: readonly { id: AllView; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
];

const THREAD_KIND_TO_ALL_KIND: Record<string, AllThreadKind | undefined> = {
  workflow: 'workflows',
  issue: 'issues',
  direct: 'people',
  group: 'groups',
};

export function allKindOf(thread: Thread): AllThreadKind {
  if (thread.kind === 'workflow') {
    return 'workflows';
  }
  if (thread.origin === 'eval') {
    return 'evals';
  }
  return (
    THREAD_KIND_TO_ALL_KIND[thread.kind] ?? (thread.origin === 'automation' ? 'runs' : 'agents')
  );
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
  archivedView: boolean;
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
  const hiddenSet = new Set(input.hiddenKinds);
  const visibleKinds = input.kindOrder.filter((kind) => !hiddenSet.has(kind));
  const visibleKindSet = new Set(visibleKinds);
  const allStates = input.views.length === 0 || input.views.includes('all');
  const showActive = allStates || input.views.includes('active');
  const showInactive = allStates || input.views.includes('inactive');
  const isArchived = input.isArchived ?? ((thread: Thread) => (thread.archivedAt ?? null) !== null);
  const activeIds = new Set<string>();
  const filtered = input.threads.filter((thread) => {
    const kind = allKindOf(thread);
    if (
      !visibleKindSet.has(kind) ||
      !matchesScopes(thread, input.unitScopes, input.departmentsOf, input.viewerActorId) ||
      (input.archivedView ? !isArchived(thread) : isArchived(thread)) ||
      !matchesThreadTitle(thread, input.query) ||
      (kind === 'issues' && !input.issueThreadVisible(thread))
    ) {
      return false;
    }
    const active = input.isActive(thread);
    if (active) {
      activeIds.add(thread.id);
    }
    return active ? showActive : showInactive;
  });
  const activeThreads = input.archivedView ? [] : filtered;
  const archivedThreads = input.archivedView ? filtered : [];
  const archivedModes = input.archivedDisplayModes ?? input.displayModes;
  return {
    kindGroups: buildKindGroups(activeThreads, visibleKinds, input, input.displayModes, activeIds),
    archivedKindGroups: buildKindGroups(
      archivedThreads,
      visibleKinds,
      input,
      archivedModes,
      activeIds,
    ),
    total: activeThreads.length,
    archivedTotal: archivedThreads.length,
  };
}

function buildKindGroups(
  threads: readonly Thread[],
  visibleKinds: readonly AllThreadKind[],
  input: AllThreadsViewInput,
  displayModes: Readonly<DisplayModes>,
  activeIds: ReadonlySet<string>,
): AllKindGroup[] {
  const kindGroups: AllKindGroup[] = [];
  for (const kind of visibleKinds) {
    const group = threads.filter((thread) => allKindOf(thread) === kind);
    if (group.length > 0) {
      const mode = displayModeForKind(kind, displayModes);
      const ordered =
        mode === 'flat'
          ? sortFlatThreads(group, input.flatSort, input.agentNameOf)
          : sortActivityThreads(group, activeIds);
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
  return kind === 'agents' || kind === 'issues' || kind === 'runs' || kind === 'workflows';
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

function compareUpdatedAtDesc(a: Thread, b: Thread): number {
  if (b.updatedAt < a.updatedAt) {
    return -1;
  }
  return b.updatedAt > a.updatedAt ? 1 : 0;
}

function sortActivityThreads(threads: readonly Thread[], activeIds: ReadonlySet<string>): Thread[] {
  return [...threads].sort((a, b) => {
    const activeDelta = Number(activeIds.has(b.id)) - Number(activeIds.has(a.id));
    if (activeDelta !== 0) {
      return activeDelta;
    }
    const pinDelta = Number(b.pinned === true) - Number(a.pinned === true);
    return pinDelta !== 0 ? pinDelta : compareUpdatedAtDesc(a, b);
  });
}

function sortFlatThreads(
  threads: readonly Thread[],
  sort: AllFlatSort,
  agentNameOf: (thread: Thread) => string | null,
): Thread[] {
  if (sort === 'time') {
    return [...threads].sort(compareUpdatedAtDesc);
  }
  return [...threads].sort((a, b) => {
    const nameDelta = compareAgentNames(agentNameOf(a), agentNameOf(b));
    return nameDelta !== 0 ? nameDelta : compareUpdatedAtDesc(a, b);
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
