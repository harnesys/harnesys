import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BellIcon,
  BellOffIcon,
  CogIcon,
  LinkIcon,
  MessagesSquareIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  Settings2Icon,
  SquareKanbanIcon,
  Trash2Icon,
  UserRoundIcon,
} from 'lucide-react';
import { useState } from 'react';
import { type Agent, AgentRecordAvatar } from '@/entities/agent';
import { useSessionStore } from '@/entities/session';
import { otherPersonOf, type Thread, useThreadStore, viewerMutedIn } from '@/entities/thread';
import { refreshThread, useDeskStore, useThreadWaiting } from '@/features/desk';
import {
  openAgentConfigDialog,
  updateAgent,
  updateAgentCapabilities,
} from '@/features/manage-agent';
import { mutateThread, useThreadArchiveAction } from '@/features/manage-thread-members';
import { useRunPhase } from '@/features/send-message';
import { canDeleteThread, useThreadDeleteAction } from '@/features/switch-thread';
import { updateThreadReadState } from '@/shared/api';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { ChannelIcon } from '@/shared/ui/icon';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { toast } from '@/shared/ui/toast';
import { UserAvatar } from '@/shared/ui/user-avatar';
import { threadHeaderStatus, threadHeaderSubtitle } from '../model/thread-header';

export function ThreadHeader({
  thread,
  agent,
  projectId,
}: {
  thread: Thread;
  agent: Agent | null;
  projectId: string;
}) {
  const routeOrgId = useOrgId() ?? projectId;
  const phase = useRunPhase(thread.id);
  const waiting = useThreadWaiting(thread.id);
  const entries = useSessionStore((state) => state.events[thread.id]?.length ?? 0);
  const muted = viewerMutedIn(thread);
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const [refreshing, setRefreshing] = useState(false);
  const deleteThread = useThreadDeleteAction();
  const toggleArchive = useThreadArchiveAction();
  const archived = (thread.archivedAt ?? null) !== null;
  const status = threadHeaderStatus({
    phase,
    waiting,
    hasError: thread.lastError !== null && thread.lastError !== undefined,
  });
  const subtitle = threadHeaderSubtitle({
    thread,
    agentName: agent?.name ?? null,
    entries,
  });
  const openSettings = () => {
    useDeskStore.getState().setInspectorTab('settings');
    useDeskStore.getState().setInspectorOpen(true);
  };
  const openAgentConfig = () => {
    if (!agent) {
      return;
    }
    const agentOrgId = agent.orgId || routeOrgId;
    void openAgentConfigDialog(agent, agentOrgId).then(async (result) => {
      if (!result || result.deleted) {
        return;
      }
      try {
        await updateAgent(agentOrgId, agent.id, result.fields);
        await updateAgentCapabilities(agentOrgId, agent.id, result.capabilities);
        toast.add({ title: 'Agent updated', description: agent.name });
      } catch (error) {
        toast.add({
          title: error instanceof Error ? error.message : 'Could not save agent',
        });
      }
    });
  };
  const copyLink = () => {
    const project = thread.orgId ?? projectId;
    const url = new URL(studioPath.thread(routeOrgId, project, thread.id), window.location.origin);
    void navigator.clipboard
      .writeText(url.toString())
      .then(() => toast.add({ title: 'Thread link copied' }))
      .catch((caught: unknown) => {
        toast.add({
          title: 'Could not copy link',
          description: caught instanceof Error ? caught.message : 'Clipboard unavailable',
        });
      });
  };
  const refresh = () => {
    if (refreshing) {
      return;
    }
    setRefreshing(true);
    void refreshThread(thread.id, { force: true })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not refresh thread',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      })
      .finally(() => setRefreshing(false));
  };
  const toggleMute = () => {
    void mutateThread(() => updateThreadReadState(thread.id, { muted: !muted }));
  };
  const isConversation = thread.kind !== 'issue';
  const canDelete = canDeleteThread(thread);
  return (
    <PageHeader
      nowrap
      icon={<ThreadHeaderIcon thread={thread} agent={agent} viewerActorId={viewerActorId} />}
      title={thread.title || 'Untitled thread'}
      badge={
        <span className="flex shrink-0 items-center gap-1.5">
          <Badge variant="outline" className={status.className} data-testid="thread-header-status">
            {status.label}
          </Badge>
          {thread.origin === 'automation' ? (
            <Badge variant="outline" className="text-muted-foreground">
              Automation
            </Badge>
          ) : null}
          {thread.origin === 'eval' ? (
            <Badge variant="outline" className="text-muted-foreground">
              Eval
            </Badge>
          ) : null}
          {archived ? (
            <Badge
              variant="outline"
              className="text-muted-foreground"
              data-testid="thread-archived-badge"
            >
              Archived
            </Badge>
          ) : null}
        </span>
      }
      subtitle={subtitle}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                title="Thread actions"
                aria-label="Thread actions"
                data-testid="thread-header-menu"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={openSettings} data-testid="thread-settings-open">
              <CogIcon className="size-3.5" />
              Thread settings
            </DropdownMenuItem>
            {agent ? (
              <DropdownMenuItem onClick={openAgentConfig} data-testid="thread-agent-config">
                <Settings2Icon className="size-3.5" />
                Agent config
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={copyLink} data-testid="thread-copy-link">
              <LinkIcon className="size-3.5" />
              Copy link
            </DropdownMenuItem>
            <DropdownMenuItem disabled={refreshing} onClick={refresh} data-testid="thread-refresh">
              <RefreshCwIcon className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </DropdownMenuItem>
            <DropdownMenuItem
              data-testid={archived ? 'thread-restore' : 'thread-archive'}
              onClick={() => toggleArchive(thread)}
            >
              {archived ? (
                <ArchiveRestoreIcon className="size-3.5" />
              ) : (
                <ArchiveIcon className="size-3.5" />
              )}
              {archived ? 'Restore thread' : 'Archive thread'}
            </DropdownMenuItem>
            {isConversation ? (
              <DropdownMenuItem onClick={toggleMute} data-testid="thread-mute">
                {muted ? <BellIcon className="size-3.5" /> : <BellOffIcon className="size-3.5" />}
                {muted ? 'Unmute conversation' : 'Mute conversation'}
              </DropdownMenuItem>
            ) : null}
            {canDelete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  data-testid="thread-delete-open"
                  onClick={() => deleteThread(thread)}
                >
                  <Trash2Icon className="size-3.5" />
                  Delete thread…
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
}

function ThreadHeaderIcon({
  thread,
  agent,
  viewerActorId,
}: {
  thread: Thread;
  agent: Agent | null;
  viewerActorId: string | null;
}) {
  if (thread.kind === 'group') {
    return (
      <PageHeaderIcon
        className={entityColorTintClass(thread.color ?? null)}
        style={entityColorTintStyle(thread.color ?? null)}
      >
        <ChannelIcon icon={thread.icon} color={thread.color ?? null} className="size-4" />
      </PageHeaderIcon>
    );
  }
  if (thread.kind === 'direct') {
    const other = otherPersonOf(thread, viewerActorId);
    if (other) {
      return (
        <UserAvatar
          name={other.actor.displayName}
          seed={other.actor.id}
          src={other.actor.avatar}
          color={other.actor.color}
          className="size-7 rounded-lg text-[11px]"
          title={other.actor.displayName}
        />
      );
    }
    return (
      <PageHeaderIcon>
        <UserRoundIcon className="size-4" />
      </PageHeaderIcon>
    );
  }
  if (agent) {
    return (
      <AgentRecordAvatar
        agent={agent}
        title={agent.name}
        className="size-7 rounded-lg text-[11px]"
      />
    );
  }
  return (
    <PageHeaderIcon>
      {thread.kind === 'issue' ? (
        <SquareKanbanIcon className="size-4" />
      ) : (
        <MessagesSquareIcon className="size-4" />
      )}
    </PageHeaderIcon>
  );
}
