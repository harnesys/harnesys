import {
  MessagesSquareIcon,
  SquareKanbanIcon,
  UserRoundIcon,
  WorkflowIcon,
  ZapIcon,
} from 'lucide-react';
import { useState } from 'react';
import { type Agent, AgentRecordAvatar, type AgentStatus } from '@/entities/agent';
import { useAutomationStore } from '@/entities/automation';
import { useSessionStore } from '@/entities/session';
import { otherPersonOf, type Thread, useThreadStore, viewerMutedIn } from '@/entities/thread';
import { useAgentAnecdote } from '@/features/agent-anecdote';
import { refreshThread, useDeskStore, useThreadWaiting } from '@/features/desk';
import { openAgentConfigDialog, updateAgent } from '@/features/manage-agent';
import { proposeSkillImprovement } from '@/features/manage-org-skills/model/improve-skill-flow';
import { openImproveSkillDialog } from '@/features/manage-org-skills/model/skill-editor-dialogs';
import { openPromptEditor } from '@/features/manage-prompts';
import { mutateThread, useThreadArchiveAction } from '@/features/manage-thread-members';
import { useRunPhase } from '@/features/send-message';
import { canDeleteThread, useThreadDeleteAction } from '@/features/switch-thread';
import { ThreadSearchControl } from '@/features/thread-search';
import { updateThreadPolicy, updateThreadReadState } from '@/shared/api';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { ContentGuardShield } from '@/shared/ui/content-guard-shield';
import { ChannelIcon } from '@/shared/ui/icon';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { toast } from '@/shared/ui/toast';
import { UserAvatar } from '@/shared/ui/user-avatar';
import {
  threadHeaderAvatarStatus,
  threadHeaderStatus,
  threadHeaderSubtitle,
} from '../model/thread-header';
import { threadHeaderActions } from './thread-header-menu';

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
  const isMobile = useIsMobile();
  const phase = useRunPhase(thread.id);
  const waiting = useThreadWaiting(thread.id);
  const entries = useSessionStore((state) => state.events[thread.id]?.length ?? 0);
  const muted = viewerMutedIn(thread);
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const automations = useAutomationStore((state) => state.items);
  const linkedAutomations = automations.filter(
    (automation) =>
      automation.projectId === (thread.orgId ?? routeOrgId) && automation.threadId === thread.id,
  );
  const { openAutomation } = useStudioNavigation();
  const [refreshing, setRefreshing] = useState(false);
  const deleteThread = useThreadDeleteAction();
  const toggleArchive = useThreadArchiveAction();
  const archived = (thread.archivedAt ?? null) !== null;
  const hasError = thread.lastError !== null && thread.lastError !== undefined;
  const status = threadHeaderStatus({
    phase,
    waiting,
    hasError,
  });
  const avatarState = threadHeaderAvatarStatus({ phase, waiting, hasError });
  const subtitle = threadHeaderSubtitle({
    thread,
    agentName: agent?.name ?? null,
    entries,
  });
  const readOnly = thread.kind === 'workflow';
  const onAgentAvatarClick = useAgentAnecdote({
    agentId: agent?.id ?? null,
    threadId: thread.id,
    disabled: readOnly,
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
        await updateAgent(agentOrgId, agent.id, result.fields, result.capabilities);
        toast.add({ title: 'Agent updated', description: agent.name });
      } catch (error) {
        toast.add({
          title: error instanceof Error ? error.message : 'Could not save agent',
        });
      }
    });
  };
  const openNewPrompt = () => {
    const orgId = agent?.orgId || thread.orgId || routeOrgId;
    void openPromptEditor({ orgId, ...(agent ? { initialAgentId: agent.id } : {}) });
  };
  const improveSkill = () => {
    const skillOrgId = agent?.orgId || thread.orgId || routeOrgId;
    void openImproveSkillDialog(skillOrgId).then(async (skillName) => {
      if (!skillName) {
        return;
      }
      try {
        await proposeSkillImprovement(thread.id, skillName);
      } catch (error) {
        toast.add({
          title: 'Could not start skill update',
          description: error instanceof Error ? error.message : 'Request failed',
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
  const feedbackContext = thread.policy?.messageFeedback !== false;
  const toggleFeedbackContext = () => {
    void mutateThread(() => updateThreadPolicy(thread.id, { messageFeedback: !feedbackContext }));
  };
  const isConversation = thread.kind !== 'issue';
  const canDelete = !readOnly && canDeleteThread(thread);
  const statusBadges = (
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
      {readOnly ? (
        <Badge variant="outline" className="text-muted-foreground" data-testid="thread-read-only">
          Read-only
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
  );
  return (
    <PageHeader
      nowrap
      icon={
        <ThreadHeaderIcon
          thread={thread}
          agent={agent}
          viewerActorId={viewerActorId}
          avatarState={avatarState}
          onAgentAvatarClick={onAgentAvatarClick}
        />
      }
      title={thread.title || 'Untitled thread'}
      badge={isMobile ? null : statusBadges}
      actions={
        <>
          <ThreadSearchControl threadId={thread.id} />
          {linkedAutomations.length === 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Open trigger"
              aria-label="Open trigger"
              data-testid="thread-open-trigger"
              className="text-muted-foreground"
              onClick={() => openAutomation(linkedAutomations[0].id)}
            >
              <ZapIcon />
            </Button>
          ) : null}
        </>
      }
      subtitle={isMobile ? undefined : subtitle}
      subtitleRow={
        isMobile ? (
          <div className="flex min-w-0 items-center gap-1.5">
            {statusBadges}
            <span className="truncate text-[11px] text-muted-foreground leading-4">{subtitle}</span>
          </div>
        ) : undefined
      }
      menu={threadHeaderActions({
        agent,
        linkedAutomations,
        archived,
        muted,
        feedbackContext,
        readOnly,
        isConversation,
        canDelete,
        refreshing,
        onOpenAutomation: openAutomation,
        onOpenSettings: openSettings,
        onOpenAgentConfig: openAgentConfig,
        onNewPrompt: openNewPrompt,
        ...(agent && !readOnly ? { onImproveSkill: improveSkill } : {}),
        onCopyLink: copyLink,
        onRefresh: refresh,
        onToggleMute: toggleMute,
        onToggleFeedbackContext: toggleFeedbackContext,
        onToggleArchive: () => toggleArchive(thread),
        onDelete: () => deleteThread(thread),
      })}
    />
  );
}

function ThreadHeaderIcon({
  thread,
  agent,
  viewerActorId,
  avatarState,
  onAgentAvatarClick,
}: {
  thread: Thread;
  agent: Agent | null;
  viewerActorId: string | null;
  avatarState: AgentStatus;
  onAgentAvatarClick: () => void;
}) {
  const shield = (
    <ContentGuardShield
      orgId={thread.orgId}
      target={{ kind: 'thread', threadId: thread.id }}
      className="absolute -top-1 -right-1 z-10"
    />
  );
  if (thread.kind === 'group') {
    return (
      <span className="relative inline-flex shrink-0">
        <PageHeaderIcon
          className={entityColorTintClass(thread.color ?? null)}
          style={entityColorTintStyle(thread.color ?? null)}
        >
          <ChannelIcon icon={thread.icon} color={thread.color ?? null} className="size-4" />
        </PageHeaderIcon>
        {shield}
      </span>
    );
  }
  if (thread.kind === 'direct') {
    const other = otherPersonOf(thread, viewerActorId);
    if (other) {
      return (
        <span className="relative inline-flex shrink-0">
          <UserAvatar
            name={other.actor.displayName}
            seed={other.actor.id}
            src={other.actor.avatar}
            color={other.actor.color}
            className="size-7 rounded-lg text-[11px]"
            title={other.actor.displayName}
          />
          {shield}
        </span>
      );
    }
    return (
      <span className="relative inline-flex shrink-0">
        <PageHeaderIcon>
          <UserRoundIcon className="size-4" />
        </PageHeaderIcon>
        {shield}
      </span>
    );
  }
  if (agent) {
    return (
      <span className="relative inline-flex shrink-0">
        <button
          type="button"
          className="shrink-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`${agent.name} avatar`}
          data-testid="thread-header-agent-avatar"
          disabled={thread.kind === 'workflow'}
          onClick={onAgentAvatarClick}
        >
          <AgentRecordAvatar
            agent={agent}
            title={agent.name}
            state={avatarState}
            animated
            className="size-7 rounded-lg text-[11px]"
          />
        </button>
        {shield}
      </span>
    );
  }
  if (thread.kind === 'workflow') {
    return (
      <span className="relative inline-flex shrink-0">
        <PageHeaderIcon>
          <WorkflowIcon className="size-4" />
        </PageHeaderIcon>
        {shield}
      </span>
    );
  }
  return (
    <span className="relative inline-flex shrink-0">
      <PageHeaderIcon>
        {thread.kind === 'issue' ? (
          <SquareKanbanIcon className="size-4" />
        ) : (
          <MessagesSquareIcon className="size-4" />
        )}
      </PageHeaderIcon>
      {shield}
    </span>
  );
}
