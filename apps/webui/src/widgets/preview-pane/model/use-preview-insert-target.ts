import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { type Agent, topLevelAgents, useAgentStore } from '@/entities/agent';
import { type Thread, useThreadStore } from '@/entities/thread';
import { useDeskStore } from '@/features/desk';

const EMPTY_AGENTS: Agent[] = [];
const EMPTY_THREADS: Thread[] = [];

interface PreviewInsertSelection {
  selectedAgent: Agent | null;
  selectedThread: Thread | null;
}

export interface PreviewInsertThreadGroup {
  agent: Agent;
  threads: Thread[];
}

function newestFirst(threads: Thread[]): Thread[] {
  return [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function groupThreadsByAgent(agents: Agent[], threads: Thread[]): Map<string, Thread[]> {
  const agentIds = new Set(agents.map((agent) => agent.id));
  const grouped = new Map<string, Thread[]>();
  for (const thread of threads) {
    if (!thread.agentId || !agentIds.has(thread.agentId)) {
      continue;
    }
    const list = grouped.get(thread.agentId);
    if (list) {
      list.push(thread);
    } else {
      grouped.set(thread.agentId, [thread]);
    }
  }
  return grouped;
}

function buildThreadGroups(
  agents: Agent[],
  threadsByAgent: Map<string, Thread[]>,
): PreviewInsertThreadGroup[] {
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const groups: PreviewInsertThreadGroup[] = [];
  for (const [agentId, threads] of threadsByAgent) {
    const agent = agentById.get(agentId);
    if (agent) {
      groups.push({ agent, threads });
    }
  }
  return groups;
}

function resolveSelection({
  agents,
  threads,
  threadsByAgent,
  focusedThreadId,
  agentChoice,
  threadChoice,
}: {
  agents: Agent[];
  threads: Thread[];
  threadsByAgent: Map<string, Thread[]>;
  focusedThreadId: string | null;
  agentChoice: string | null;
  threadChoice: string | null;
}): PreviewInsertSelection {
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const chosenThread = threadChoice
    ? threads.find((thread) => thread.id === threadChoice)
    : undefined;
  if (chosenThread?.agentId) {
    const chosenThreadAgent = agentById.get(chosenThread.agentId);
    if (chosenThreadAgent) {
      return { selectedAgent: chosenThreadAgent, selectedThread: chosenThread };
    }
  }
  if (agentChoice) {
    const chosenAgent = agentById.get(agentChoice);
    if (chosenAgent) {
      return {
        selectedAgent: chosenAgent,
        selectedThread: threadsByAgent.get(chosenAgent.id)?.[0] ?? null,
      };
    }
  }
  const focusedThread = focusedThreadId
    ? threads.find((thread) => thread.id === focusedThreadId)
    : undefined;
  if (focusedThread?.agentId) {
    const focusedAgent = agentById.get(focusedThread.agentId);
    if (focusedAgent) {
      return { selectedAgent: focusedAgent, selectedThread: focusedThread };
    }
  }
  for (const thread of threads) {
    if (!thread.agentId) {
      continue;
    }
    const threadAgent = agentById.get(thread.agentId);
    if (threadAgent) {
      return { selectedAgent: threadAgent, selectedThread: thread };
    }
  }
  return { selectedAgent: agents[0] ?? null, selectedThread: null };
}

export function usePreviewInsertTarget(orgId: string | null) {
  const agents = useAgentStore(
    useShallow((state) =>
      orgId ? topLevelAgents(state.items.filter((item) => item.orgId === orgId)) : EMPTY_AGENTS,
    ),
  );
  const orgThreads = useThreadStore(
    useShallow((state) =>
      orgId ? state.items.filter((item) => item.orgId === orgId) : EMPTY_THREADS,
    ),
  );
  const focusedThreadId = useDeskStore((state) => state.focusedThreadId);
  const [agentChoice, setAgentChoice] = useState<string | null>(null);
  const [threadChoice, setThreadChoice] = useState<string | null>(null);

  const threads = newestFirst(orgThreads);
  const threadsByAgent = groupThreadsByAgent(agents, threads);
  const threadGroups = buildThreadGroups(agents, threadsByAgent);
  const { selectedAgent, selectedThread } = resolveSelection({
    agents,
    threads,
    threadsByAgent,
    focusedThreadId,
    agentChoice,
    threadChoice,
  });

  const setThread = (threadId: string) => {
    const thread = threads.find((item) => item.id === threadId);
    if (!thread?.agentId || !agents.some((agent) => agent.id === thread.agentId)) {
      return;
    }
    setAgentChoice(thread.agentId);
    setThreadChoice(thread.id);
  };

  return {
    threadGroups,
    selectedAgent,
    selectedAgentId: selectedAgent?.id ?? null,
    selectedThreadId: selectedThread?.id ?? null,
    selectedAgentName: selectedAgent?.name ?? null,
    selectedThreadTitle: selectedThread?.title ?? null,
    setThread,
  };
}
