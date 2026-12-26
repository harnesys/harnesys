import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BellIcon,
  BellOffIcon,
  CogIcon,
  LinkIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  ScrollTextIcon,
  Settings2Icon,
  ThumbsUpIcon,
  Trash2Icon,
} from 'lucide-react';
import type { Agent } from '@/entities/agent';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function ThreadHeaderMenu({
  agent,
  archived,
  muted,
  feedbackContext,
  readOnly,
  isConversation,
  canDelete,
  refreshing,
  onOpenSettings,
  onOpenAgentConfig,
  onNewPrompt,
  onCopyLink,
  onRefresh,
  onToggleMute,
  onToggleFeedbackContext,
  onToggleArchive,
  onDelete,
}: {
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
  onCopyLink: () => void;
  onRefresh: () => void;
  onToggleMute: () => void;
  onToggleFeedbackContext: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}) {
  return (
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
      <DropdownMenuContent align="end" className="w-56">
        {readOnly ? null : (
          <DropdownMenuItem onClick={onOpenSettings} data-testid="thread-settings-open">
            <CogIcon className="size-3.5" />
            Thread settings
          </DropdownMenuItem>
        )}
        {agent ? (
          <DropdownMenuItem onClick={onOpenAgentConfig} data-testid="thread-agent-config">
            <Settings2Icon className="size-3.5" />
            Agent config
          </DropdownMenuItem>
        ) : null}
        {readOnly ? null : (
          <DropdownMenuItem onClick={onNewPrompt} data-testid="thread-new-prompt">
            <ScrollTextIcon className="size-3.5" />
            New prompt
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onCopyLink} data-testid="thread-copy-link">
          <LinkIcon className="size-3.5" />
          Copy link
        </DropdownMenuItem>
        <DropdownMenuItem disabled={refreshing} onClick={onRefresh} data-testid="thread-refresh">
          <RefreshCwIcon className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </DropdownMenuItem>
        {readOnly ? null : (
          <DropdownMenuItem
            data-testid={archived ? 'thread-restore' : 'thread-archive'}
            onClick={onToggleArchive}
          >
            {archived ? (
              <ArchiveRestoreIcon className="size-3.5" />
            ) : (
              <ArchiveIcon className="size-3.5" />
            )}
            {archived ? 'Restore thread' : 'Archive thread'}
          </DropdownMenuItem>
        )}
        {isConversation && !readOnly ? (
          <DropdownMenuItem onClick={onToggleMute} data-testid="thread-mute">
            {muted ? <BellIcon className="size-3.5" /> : <BellOffIcon className="size-3.5" />}
            {muted ? 'Unmute conversation' : 'Mute conversation'}
          </DropdownMenuItem>
        ) : null}
        {isConversation && !readOnly ? (
          <DropdownMenuSwitchItem
            checked={feedbackContext}
            onCheckedChange={onToggleFeedbackContext}
            data-testid="thread-message-feedback-toggle"
          >
            <ThumbsUpIcon className="size-3.5" />
            Feedback in context
          </DropdownMenuSwitchItem>
        ) : null}
        {canDelete ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              data-testid="thread-delete-open"
              onClick={onDelete}
            >
              <Trash2Icon className="size-3.5" />
              Delete thread…
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
