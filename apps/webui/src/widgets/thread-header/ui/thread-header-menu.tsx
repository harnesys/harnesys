import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BellIcon,
  BellOffIcon,
  CogIcon,
  LinkIcon,
  RefreshCwIcon,
  ScrollTextIcon,
  Settings2Icon,
  SparklesIcon,
  ThumbsUpIcon,
  Trash2Icon,
} from 'lucide-react';
import type { Agent } from '@/entities/agent';
import type { PageHeaderAction } from '@/shared/ui/page-header';

export interface ThreadHeaderActionsInput {
  agent: Agent | null;
  archived: boolean;
  muted: boolean;
  feedbackContext: boolean;
  readOnly: boolean;
  isConversation: boolean;
  canDelete: boolean;
  refreshing: boolean;
  onOpenSettings: () => void;
  onOpenAgentConfig: () => void;
  onNewPrompt: () => void;
  onImproveSkill?: () => void;
  onCopyLink: () => void;
  onRefresh: () => void;
  onToggleMute: () => void;
  onToggleFeedbackContext: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}

export function threadHeaderActions(input: ThreadHeaderActionsInput): PageHeaderAction[] {
  return [...primaryActions(input), ...secondaryActions(input), ...dangerActions(input)];
}

function primaryActions({
  agent,
  readOnly,
  onOpenSettings,
  onOpenAgentConfig,
  onNewPrompt,
  onImproveSkill,
}: ThreadHeaderActionsInput): PageHeaderAction[] {
  const items: PageHeaderAction[] = [];
  if (!readOnly) {
    items.push({
      id: 'settings',
      label: 'Thread settings',
      icon: <CogIcon className="size-3.5" />,
      testId: 'thread-settings-open',
      section: 'primary',
      onClick: onOpenSettings,
    });
  }
  if (agent) {
    items.push({
      id: 'agent-config',
      label: 'Agent config',
      icon: <Settings2Icon className="size-3.5" />,
      testId: 'thread-agent-config',
      section: 'primary',
      onClick: onOpenAgentConfig,
    });
  }
  if (!readOnly) {
    items.push({
      id: 'new-prompt',
      label: 'New prompt',
      icon: <ScrollTextIcon className="size-3.5" />,
      testId: 'thread-new-prompt',
      section: 'primary',
      onClick: onNewPrompt,
    });
  }
  if (!readOnly && onImproveSkill) {
    items.push({
      id: 'improve-skill',
      label: 'Improve skill…',
      icon: <SparklesIcon className="size-3.5" />,
      testId: 'thread-improve-skill',
      section: 'primary',
      onClick: onImproveSkill,
    });
  }
  return items;
}

function secondaryActions({
  archived,
  muted,
  feedbackContext,
  readOnly,
  isConversation,
  refreshing,
  onCopyLink,
  onRefresh,
  onToggleMute,
  onToggleFeedbackContext,
  onToggleArchive,
}: ThreadHeaderActionsInput): PageHeaderAction[] {
  const items: PageHeaderAction[] = [
    {
      id: 'copy-link',
      label: 'Copy link',
      icon: <LinkIcon className="size-3.5" />,
      testId: 'thread-copy-link',
      section: 'secondary',
      onClick: onCopyLink,
    },
    {
      id: 'refresh',
      label: refreshing ? 'Refreshing…' : 'Refresh',
      icon: <RefreshCwIcon className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />,
      testId: 'thread-refresh',
      section: 'secondary',
      disabled: refreshing,
      onClick: onRefresh,
    },
  ];
  if (!readOnly) {
    items.push({
      id: 'archive',
      label: archived ? 'Restore thread' : 'Archive thread',
      icon: archived ? (
        <ArchiveRestoreIcon className="size-3.5" />
      ) : (
        <ArchiveIcon className="size-3.5" />
      ),
      testId: archived ? 'thread-restore' : 'thread-archive',
      section: 'secondary',
      onClick: onToggleArchive,
    });
  }
  if (isConversation && !readOnly) {
    items.push(
      {
        id: 'mute',
        label: muted ? 'Unmute conversation' : 'Mute conversation',
        icon: muted ? <BellIcon className="size-3.5" /> : <BellOffIcon className="size-3.5" />,
        testId: 'thread-mute',
        section: 'secondary',
        onClick: onToggleMute,
      },
      {
        id: 'feedback-context',
        label: 'Feedback in context',
        icon: <ThumbsUpIcon className="size-3.5" />,
        testId: 'thread-message-feedback-toggle',
        section: 'secondary',
        checked: feedbackContext,
        onCheckedChange: () => {
          onToggleFeedbackContext();
        },
      },
    );
  }
  return items;
}

function dangerActions({ canDelete, onDelete }: ThreadHeaderActionsInput): PageHeaderAction[] {
  if (!canDelete) {
    return [];
  }
  return [
    {
      id: 'delete',
      label: 'Delete thread…',
      icon: <Trash2Icon className="size-3.5" />,
      testId: 'thread-delete-open',
      section: 'danger',
      onClick: onDelete,
    },
  ];
}
