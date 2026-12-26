import { useEffect, useState } from 'react';
import { useSessionStore } from '@/entities/session';
import type { Thread } from '@/entities/thread';
import {
  THREAD_DESK_SLICES,
  useAgentThreads,
  useDeskReady,
  useDeskStore,
  useSelectedAgent,
  useSelectedThread,
} from '@/features/desk';
import { MAX_MOUNTED_THREADS } from '@/shared/config/constants';
import {
  studioFocusProjectId,
  studioFocusThreadId,
  useStudioLocation,
} from '@/shared/config/location';
import { TabPauseBoundary } from '@/shared/lib/tab-pause';
import { cn } from '@/shared/lib/utils';
import { useThreadHistoryPrefetch } from '../model/thread-sync';
import { ChatSkeleton } from './chat-skeleton';
import { NoThreads } from './no-threads';
import { ThreadPanel } from './thread-panel';

const MOUNTED_KEY_SEPARATOR = '\u0000';

export function ChatTranscript() {
  const { focus } = useStudioLocation();
  const projectId = studioFocusProjectId(focus);
  const routeThreadId = studioFocusThreadId(focus);
  const deskReady = useDeskReady(projectId, THREAD_DESK_SLICES);
  const isHydrating = Boolean(projectId) && !deskReady;
  useThreadHistoryPrefetch(routeThreadId);
  const agent = useSelectedAgent();
  const thread = useSelectedThread();
  const threads = useAgentThreads(agent?.id ?? null);
  const mountedIds = useMountedThreadIds(agent?.id ?? null, thread?.id ?? null, threads);
  const focusedThreadId = useDeskStore((state) => state.focusedThreadId);
  const mountedKey = mountedIds.join(MOUNTED_KEY_SEPARATOR);
  useEffect(() => {
    useSessionStore
      .getState()
      .setMountedThreads(mountedKey === '' ? [] : mountedKey.split(MOUNTED_KEY_SEPARATOR));
  }, [mountedKey]);
  useEffect(() => {
    useSessionStore.getState().setFocusedThread(focusedThreadId ?? thread?.id ?? null);
  }, [focusedThreadId, thread?.id]);
  if (!agent) {
    return isHydrating ? <ChatSkeleton /> : null;
  }
  if (!thread) {
    return isHydrating ? <ChatSkeleton /> : <NoThreads agent={agent} />;
  }
  return (
    <div className="relative h-full min-h-0" data-testid="chat-transcript-stack">
      {mountedIds.map((threadId) => {
        const active = threadId === thread.id;
        return (
          <div
            key={threadId}
            data-testid={active ? 'chat-transcript' : undefined}
            className={cn(
              'absolute inset-0 min-h-0 transition-opacity duration-150 ease-out',
              active ? 'z-10 opacity-100' : 'pointer-events-none z-0 opacity-0',
            )}
            aria-hidden={!active}
          >
            <TabPauseBoundary paused={!active}>
              <ThreadPanel threadId={threadId} agent={agent} active={active} />
            </TabPauseBoundary>
          </div>
        );
      })}
    </div>
  );
}
function sameIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((id, index) => id === b[index]);
}
function useMountedThreadIds(
  agentId: string | null,
  activeId: string | null,
  threads: Thread[],
): string[] {
  const [prevAgent, setPrevAgent] = useState(agentId);
  const [mounted, setMounted] = useState<string[]>(() => preferThreadIds(threads, activeId));
  if (prevAgent !== agentId) {
    setPrevAgent(agentId);
    setMounted(preferThreadIds(threads, activeId));
  }
  const existing = new Set(threads.map((item) => item.id));
  let desired = mounted.filter((id) => existing.has(id));
  if (activeId && existing.has(activeId)) {
    desired = desired.includes(activeId)
      ? [activeId, ...desired.filter((id) => id !== activeId)]
      : [activeId, ...desired].slice(0, MAX_MOUNTED_THREADS);
  } else if (desired.length === 0 && threads.length > 0) {
    desired = preferThreadIds(threads, activeId);
  }
  if (!sameIds(desired, mounted)) {
    setMounted(desired);
  }
  return desired;
}
function preferThreadIds(threads: Thread[], activeId: string | null): string[] {
  const ranked = [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const ids = ranked.map((item) => item.id);
  if (activeId && ids.includes(activeId)) {
    return [activeId, ...ids.filter((id) => id !== activeId)].slice(0, MAX_MOUNTED_THREADS);
  }
  return ids.slice(0, MAX_MOUNTED_THREADS);
}
