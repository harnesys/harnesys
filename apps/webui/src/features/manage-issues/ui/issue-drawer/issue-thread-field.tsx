import type { IssueRecord } from '@harnesys/studio-shared';
import { PlusIcon, SquareKanbanIcon, UnlinkIcon, UserRoundIcon } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Agent } from '@/entities/agent';
import { AgentRecordAvatar } from '@/entities/agent';
import { useSessionStore } from '@/entities/session';
import type { Thread } from '@/entities/thread';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { createThreadRecord, updateThreadIssue } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { toast } from '@/shared/ui/toast';
import { useOpenIssueThread } from '../../model/use-open-issue-thread';

interface AgentThreadGroup {
  agentId: string;
  thread: Thread;
}

export function IssueThreadField({
  issue,
  assigneeAgentId,
  agents,
  readOnly,
  onOpened,
}: {
  issue: IssueRecord;
  assigneeAgentId: string;
  agents: Agent[];
  readOnly: boolean;
  onOpened: () => void;
}) {
  const threads = useThreadStore(
    useShallow((state) => state.items.filter((thread) => thread.issueId === issue.id)),
  );
  const openIssueThread = useOpenIssueThread();
  const [creating, setCreating] = useState(false);
  const [pinnedAgentId, setPinnedAgentId] = useState<string | null>(null);
  const groups: AgentThreadGroup[] = [];
  for (const thread of [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    if (!groups.some((group) => group.agentId === thread.agentId)) {
      groups.push({ agentId: thread.agentId, thread });
    }
  }
  const active =
    groups.find((group) => group.agentId === pinnedAgentId) ??
    groups.find((group) => group.agentId === assigneeAgentId) ??
    groups[0] ??
    null;
  const agentLabel = (agentId: string): string =>
    agents.find((agent) => agent.id === agentId)?.name ?? 'agent';
  const create = (): void => {
    setCreating(true);
    void createThreadRecord({
      agentId: assigneeAgentId,
      kind: 'issue',
      issueId: issue.id,
      title: `Issue: ${issue.title}`.slice(0, 80),
    })
      .then((record) => {
        useThreadStore.getState().upsert(toClientThread(record));
        useSessionStore.getState().replaceEvents(record.id, record.events);
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Thread creation failed',
          description: error instanceof Error ? error.message : 'Could not create the thread',
          type: 'error',
        });
      })
      .finally(() => setCreating(false));
  };
  const unlink = (): void => {
    if (!active) {
      return;
    }
    void updateThreadIssue(active.thread.id, null)
      .then((summary) => {
        useThreadStore.getState().upsert(toClientThread(summary));
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Unlink failed',
          description: error instanceof Error ? error.message : 'Could not unlink the thread',
          type: 'error',
        });
      });
  };
  const showCreate =
    !readOnly &&
    Boolean(assigneeAgentId) &&
    !groups.some((group) => group.agentId === assigneeAgentId);
  if (!active && !showCreate) {
    return null;
  }
  return (
    <div className="space-y-1.5">
      <Label className="font-medium text-muted-foreground text-xs">
        {groups.length > 1 ? 'Agent Threads' : 'Agent Thread'}
      </Label>
      {active ? (
        <>
          {groups.length > 1 ? (
            <Select
              items={groups.map((group) => ({
                value: group.agentId,
                label: agentLabel(group.agentId),
              }))}
              value={active.agentId}
              onValueChange={(value) => value && setPinnedAgentId(String(value))}
            >
              <SelectTrigger className="w-full" data-testid={`issue-thread-switch-${issue.id}`}>
                <SelectValue>
                  {(value: unknown) => {
                    const agent = agents.find((item) => item.id === value);
                    return (
                      <span className="flex min-w-0 items-center gap-2">
                        <SwitchMark agent={agent ?? null} />
                        <span className="truncate">{agent?.name ?? String(value)}</span>
                      </span>
                    );
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {groups.map((group) => (
                  <SelectItem key={group.agentId} value={group.agentId}>
                    <span className="flex items-center gap-2">
                      <SwitchMark
                        agent={agents.find((item) => item.id === group.agentId) ?? null}
                      />
                      {agentLabel(group.agentId)}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="xs"
              className="min-w-0 flex-1 justify-start gap-1.5 font-normal text-xs"
              title="Open working thread"
              data-testid={`issue-thread-open-${issue.id}`}
              onClick={() => {
                openIssueThread(active.thread.id, active.thread.agentId);
                onOpened();
              }}
            >
              <SquareKanbanIcon className="size-3.5 shrink-0 text-status-warn/90" />
              <span className="truncate">Open thread</span>
            </Button>
            {!readOnly ? (
              <Button
                variant="ghost"
                size="icon-xs"
                className="shrink-0 text-muted-foreground hover:text-destructive"
                title="Unlink thread from issue"
                aria-label="Unlink thread from issue"
                data-testid={`issue-thread-unlink-${issue.id}`}
                onClick={unlink}
              >
                <UnlinkIcon className="size-3.5" />
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
      {showCreate ? (
        <Button
          variant="ghost"
          size="xs"
          className="w-full justify-start gap-1.5 font-normal text-xs"
          disabled={creating}
          data-testid={`issue-thread-create-${issue.id}`}
          onClick={create}
        >
          <PlusIcon className="size-3.5 shrink-0" />
          {creating ? 'Creating…' : 'Create thread'}
        </Button>
      ) : null}
    </div>
  );
}

function SwitchMark({ agent }: { agent: Agent | null }) {
  if (!agent) {
    return <UserRoundIcon className="size-4 shrink-0 text-muted-foreground/40" />;
  }
  return <AgentRecordAvatar agent={agent} />;
}
