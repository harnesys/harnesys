import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import { useProjects } from '@/entities/project';
import { useSessionStore } from '@/entities/session';
import { type Thread, useThreadStore, viewerMutedIn } from '@/entities/thread';
import {
  useAutomationsInProjects,
  useErroredThreads,
  useOrgTerminals,
  useWaitingThreads,
} from '@/features/desk';
import { feedsQuery } from '@/features/feeds/feeds-queries';
import { useInboxUnread } from '@/features/manage-inbox';
import { gitDirtyFileCount, useGitChanges } from '@/features/source-control';
import { evalBenchesQuery } from '@/shared/api/eval-bench';
import { workflowRunsQuery } from '@/shared/api/workflows';
import { useOrgId } from '@/shared/config/location';
import type { SidebarSectionId } from '../ui/sections-meta';

export interface SectionSignal {
  live: boolean;
  attention: number;
  critical: boolean;
  unit?: string;
}

export type SectionSignals = Partial<Record<SidebarSectionId, SectionSignal>>;

const NO_SIGNAL: SectionSignal = { live: false, attention: 0, critical: false };

function totalFeedUnread(
  feeds: readonly { unreadCount: number; subscribed: boolean }[] | undefined,
): number {
  return (feeds ?? [])
    .filter((feed) => feed.subscribed)
    .reduce((total, feed) => total + feed.unreadCount, 0);
}

function hasSignal(signal: SectionSignal | undefined): boolean {
  return Boolean(signal && (signal.live || signal.attention > 0));
}

export function useSectionSignals(enabledSections?: readonly SidebarSectionId[]): SectionSignals {
  const orgId = useOrgId();
  const isEnabled = (id: SidebarSectionId): boolean =>
    enabledSections === undefined || enabledSections.includes(id);
  const inboxUnread = useInboxUnread(orgId ?? '').data?.unread ?? 0;
  const projectIds = (useProjects().data ?? []).map((project) => project.id);
  const scopeIds = orgId ? [...projectIds, orgId] : projectIds;
  const threads = useThreadStore(
    useShallow((state) =>
      state.items.filter(
        (item) => scopeIds.includes(item.orgId ?? '') && (item.archivedAt ?? null) === null,
      ),
    ),
  );
  const runningIds = useSessionStore(useShallow((state) => Object.keys(state.activeRuns)));
  const waiting = useWaitingThreads(scopeIds);
  const errored = useErroredThreads(scopeIds);
  const terminals = useOrgTerminals();
  const automations = useAutomationsInProjects(orgId ? [orgId] : []);
  const gitChanges = useGitChanges({ includeWorktrees: false });
  const evalBenches =
    useQuery({
      ...evalBenchesQuery(orgId ?? ''),
      enabled: Boolean(orgId) && isEnabled('evals'),
    }).data?.items ?? [];
  const workflowRuns =
    useQuery({
      ...workflowRunsQuery(orgId ?? ''),
      enabled: Boolean(orgId) && isEnabled('workflows'),
    }).data ?? [];
  const feeds = useQuery({
    ...feedsQuery(orgId ?? ''),
    enabled: Boolean(orgId) && isEnabled('feeds'),
  }).data;

  const running = new Set(runningIds);
  const isLive = (thread: Thread) =>
    running.has(thread.id) ||
    thread.activeRun?.status === 'running' ||
    thread.activeRun?.status === 'queued';

  const attentionIds = new Set<string>();
  for (const thread of threads) {
    if (thread.unread && !viewerMutedIn(thread)) {
      attentionIds.add(thread.id);
    }
  }
  for (const thread of waiting) {
    attentionIds.add(thread.id);
  }
  for (const thread of errored) {
    attentionIds.add(thread.id);
  }

  const summarize = (subset: Thread[]): SectionSignal => {
    if (subset.length === 0) {
      return NO_SIGNAL;
    }
    let live = false;
    let attention = 0;
    let critical = false;
    for (const thread of subset) {
      if (attentionIds.has(thread.id)) {
        attention += 1;
      }
      if (thread.lastError) {
        critical = true;
      }
      if (isLive(thread)) {
        live = true;
      }
    }
    return { live, attention, critical };
  };

  const threadsById = new Map(threads.map((thread) => [thread.id, thread]));
  const automationThreadIds = new Set<string>();
  let failedAutomations = 0;
  for (const automation of automations) {
    if (automation.status === 'failed') {
      failedAutomations += 1;
    }
    if (automation.threadId) {
      automationThreadIds.add(automation.threadId);
    }
  }
  const automationThreads = [...automationThreadIds]
    .map((id) => threadsById.get(id))
    .filter((thread): thread is Thread => thread !== undefined);
  const automationSignal = summarize(automationThreads);
  const inboxThreadIds = new Set([...waiting, ...errored].map((thread) => thread.id));
  const exitedTerminals = terminals.filter((session) => session.exited).length;

  return {
    inbox: {
      live: false,
      attention: inboxThreadIds.size + inboxUnread,
      critical: errored.length > 0,
    },
    threads: summarize(threads),
    issues: summarize(threads.filter((thread) => thread.issueId != null)),
    feeds: {
      live: false,
      attention: totalFeedUnread(feeds),
      critical: false,
      unit: 'unread',
    },
    automations: {
      live: automationSignal.live,
      attention: automationSignal.attention + failedAutomations,
      critical: automationSignal.critical || failedAutomations > 0,
    },
    evals: {
      live: evalBenches.some((bench) => bench.status === 'running'),
      attention: 0,
      critical: false,
    },
    workflows: {
      live: workflowRuns.some((run) => run.status === 'running' || run.status === 'queued'),
      attention: workflowRuns.filter(
        (run) =>
          run.status === 'waiting' || run.status === 'waiting_capacity' || run.status === 'paused',
      ).length,
      critical: workflowRuns.some((run) => run.status === 'failed'),
    },
    terminal: {
      live: terminals.length > exitedTerminals,
      attention: exitedTerminals,
      critical: false,
    },
    git: {
      live: false,
      attention: gitDirtyFileCount(gitChanges),
      critical: false,
      unit: 'changed',
    },
  };
}

export function hasHiddenSignal(
  sections: SidebarSectionId[],
  hidden: Partial<Record<SidebarSectionId, boolean>>,
  signals: SectionSignals,
): boolean {
  return sections.some((id) => hidden[id] === true && hasSignal(signals[id]));
}
