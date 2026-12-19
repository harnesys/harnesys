import { threadsForAgent } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useAgentStore } from '@/entities/agent';
import { type Thread, useThreadStore } from '@/entities/thread';
import { useAssistantWindowSync } from '@/features/desk';
import { closeCurrentDesktopWindow, openAgentInMain } from '@/features/desktop-shell';
import { HitlPrompt } from '@/features/send-message';
import { openNewThread } from '@/features/switch-thread';
import { getActiveOrgId, setCurrentOrgId } from '@/shared/api/active-org';
import { listOrgs } from '@/shared/api/orgs';
import { env } from '@/shared/config/env';
import { AppBackground } from '@/shared/ui/app-background';
import { useTheme } from '@/shared/ui/theme-provider';
import { toast } from '@/shared/ui/toast';
import { ChatComposer } from '@/widgets/chat-composer';
import { ThreadPanel } from '@/widgets/chat-transcript';
import {
  readAssistantWindowGeometry,
  readAssistantWindowPreferences,
  writeAssistantWindowGeometry,
  writeAssistantWindowPreferences,
} from '../model/assistant-window-prefs';
import { AssistantWindowHeader } from './assistant-window-header';

function byUpdatedAt(left: Thread, right: Thread): number {
  return right.updatedAt.localeCompare(left.updatedAt);
}

export function AssistantWindowPage({
  orgId,
  agentId,
  onSelectAgent,
}: {
  orgId: string;
  agentId: string;
  onSelectAgent?: (orgId: string, agentId: string) => void;
}) {
  if (getActiveOrgId() !== orgId) {
    setCurrentOrgId(orgId);
  }
  const { background } = useTheme();
  const ready = useAssistantWindowSync(orgId);
  const agent = useAgentStore(
    (state) => state.items.find((item) => item.id === agentId && item.orgId === orgId) ?? null,
  );
  const threadItems = useThreadStore((state) => state.items);
  const threads = useMemo(() => {
    if (!agent) {
      return [];
    }
    return threadsForAgent(threadItems, agent.id)
      .filter((thread) => thread.kind === 'chat')
      .sort(byUpdatedAt);
  }, [agent, threadItems]);
  const initialPreferences = useMemo(
    () => readAssistantWindowPreferences(orgId, agentId),
    [orgId, agentId],
  );
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(
    initialPreferences.threadId,
  );
  const [alwaysOnTop, setAlwaysOnTop] = useState(initialPreferences.alwaysOnTop);
  const creatingRef = useRef(false);
  const orgsQuery = useQuery({
    queryKey: ['desktop-agent-window', 'orgs'],
    queryFn: listOrgs,
    staleTime: 60_000,
  });
  const org = orgsQuery.data?.orgs.find((item) => item.orgId === orgId) ?? null;
  const selectedThread =
    threads.find((thread) => thread.id === selectedThreadId) ?? threads[0] ?? null;

  useEffect(() => {
    if (!selectedThread || selectedThread.id === selectedThreadId) {
      return;
    }
    setSelectedThreadId(selectedThread.id);
    writeAssistantWindowPreferences(orgId, agentId, {
      threadId: selectedThread.id,
      alwaysOnTop,
    });
  }, [selectedThread, selectedThreadId, orgId, agentId, alwaysOnTop]);

  useEffect(() => {
    if (!ready || !agent || threads.length > 0 || creatingRef.current) {
      return;
    }
    creatingRef.current = true;
    void openNewThread(agent.id, orgId)
      .then((threadId) => {
        if (threadId) {
          setSelectedThreadId(threadId);
          writeAssistantWindowPreferences(orgId, agentId, {
            threadId,
            alwaysOnTop,
          });
        }
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not start chat',
          description: error instanceof Error ? error.message : undefined,
        });
      })
      .finally(() => {
        creatingRef.current = false;
      });
  }, [ready, agent, threads.length, orgId, agentId, alwaysOnTop]);

  useEffect(() => {
    if (!env.isTauri) {
      return;
    }
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setAlwaysOnTop(alwaysOnTop))
      .catch(() => undefined);
  }, [alwaysOnTop]);

  useEffect(() => {
    if (!env.isTauri) {
      return;
    }
    let cancelled = false;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let cleanups: Array<() => void> = [];
    void (async () => {
      const { getCurrentWindow, PhysicalPosition, PhysicalSize } = await import(
        '@tauri-apps/api/window'
      );
      const appWindow = getCurrentWindow();
      if (cancelled) {
        return;
      }
      const geometry = readAssistantWindowGeometry(orgId, agentId);
      if (geometry) {
        try {
          await appWindow.setSize(new PhysicalSize(geometry.width, geometry.height));
          await appWindow.setPosition(new PhysicalPosition(geometry.x, geometry.y));
        } catch {
          // Keep the centered default when restoring fails.
        }
      }
      const schedulePersist = () => {
        if (saveTimer) {
          clearTimeout(saveTimer);
        }
        saveTimer = setTimeout(() => {
          void Promise.all([appWindow.innerSize(), appWindow.outerPosition()])
            .then(([size, position]) => {
              writeAssistantWindowGeometry(orgId, agentId, {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
              });
            })
            .catch(() => undefined);
        }, 250);
      };
      const unlistenMoved = await appWindow.onMoved(schedulePersist);
      const unlistenResized = await appWindow.onResized(schedulePersist);
      if (cancelled) {
        unlistenMoved();
        unlistenResized();
        return;
      }
      cleanups = [unlistenMoved, unlistenResized];
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      if (saveTimer) {
        clearTimeout(saveTimer);
      }
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [orgId, agentId]);

  function selectThread(threadId: string) {
    setSelectedThreadId(threadId);
    writeAssistantWindowPreferences(orgId, agentId, {
      threadId,
      alwaysOnTop,
    });
  }

  function toggleAlwaysOnTop() {
    setAlwaysOnTop((current) => {
      const next = !current;
      writeAssistantWindowPreferences(orgId, agentId, {
        threadId: selectedThread?.id ?? selectedThreadId,
        alwaysOnTop: next,
      });
      return next;
    });
  }

  function createThread() {
    if (!agent) {
      return;
    }
    void openNewThread(agent.id, orgId)
      .then((threadId) => {
        if (threadId) {
          selectThread(threadId);
        }
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not start chat',
          description: error instanceof Error ? error.message : undefined,
        });
      });
  }

  function openInMain() {
    if (!agent) {
      return;
    }
    void openAgentInMain(orgId, agent.id, selectedThread?.id ?? null)
      .then(() => closeCurrentDesktopWindow())
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not open in main window',
          description: error instanceof Error ? error.message : undefined,
        });
      });
  }

  let body: ReactNode;
  if (!ready) {
    body = (
      <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
        Loading...
      </div>
    );
  } else if (!agent) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="font-medium">Agent unavailable</p>
        <p className="text-muted-foreground text-sm">
          This agent was not found in the selected organization.
        </p>
      </div>
    );
  } else if (!selectedThread) {
    body = (
      <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
        Starting chat...
      </div>
    );
  } else {
    body = (
      <>
        <div className="min-h-0 flex-1">
          <ThreadPanel threadId={selectedThread.id} agent={agent} active assistant />
        </div>
        <HitlPrompt threadId={selectedThread.id} />
        <ChatComposer key={selectedThread.id} thread={selectedThread} agent={agent} />
      </>
    );
  }

  return (
    <div
      className="relative flex h-svh w-full flex-col overflow-hidden bg-background"
      data-testid="assistant-window"
      data-org-id={orgId}
      data-agent-id={agentId}
    >
      <AppBackground variant={background} />
      <AssistantWindowHeader
        orgId={orgId}
        orgName={org?.name ?? null}
        agentId={agentId}
        agent={agent}
        threads={threads}
        selectedThread={selectedThread}
        alwaysOnTop={alwaysOnTop}
        onToggleAlwaysOnTop={toggleAlwaysOnTop}
        onCreateThread={createThread}
        onSelectThread={selectThread}
        onSelectAgent={onSelectAgent}
        onOpenInMain={openInMain}
      />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">{body}</div>
    </div>
  );
}
