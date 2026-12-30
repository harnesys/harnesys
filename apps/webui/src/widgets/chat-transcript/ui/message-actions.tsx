import type { ThreadMessageRatingValue } from '@harnesys/contracts';
import {
  AnchorIcon,
  BookmarkPlusIcon,
  CopyIcon,
  GitBranchIcon,
  PencilIcon,
  ReplyIcon,
  RotateCcwIcon,
  SparklesIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  Trash2Icon,
} from 'lucide-react';
import { useChatPreferences } from '@/shared/lib/chat-preferences';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { messageActionsVisibilityClass } from '../model/message-actions-visibility';
import { toggleMessageRating } from '../model/message-rating';
import { SpeakButton } from './speak-button';

interface MessageActionsProps {
  entryId: string;
  align?: 'start' | 'end';
  inherited?: boolean;
  speakText?: string;
  rating?: ThreadMessageRatingValue | null;
  ratingBusy?: boolean;
  onRate?: (value: ThreadMessageRatingValue | null) => void;
  anchored?: boolean;
  onToggleAnchor?: () => void;
  onCopy: () => void;
  onReply?: () => void;
  onSaveAsPrompt?: () => void;
  onTeach?: () => void;
  onEdit?: () => void;
  onBranch?: () => void;
  onRetry?: () => void;
  onDelete?: () => void;
}
export function MessageActions({
  entryId,
  align = 'start',
  inherited = false,
  speakText,
  rating = null,
  ratingBusy = false,
  onRate,
  anchored = false,
  onToggleAnchor,
  onCopy,
  onReply,
  onSaveAsPrompt,
  onTeach,
  onEdit,
  onBranch,
  onRetry,
  onDelete,
}: MessageActionsProps) {
  const alwaysShowMessageActions = useChatPreferences((state) => state.alwaysShowMessageActions);
  if (inherited) {
    return null;
  }
  return (
    <div
      data-slot="message-actions"
      data-testid={`message-actions-${entryId}`}
      className={cn(
        'flex items-center gap-0.5',
        messageActionsVisibilityClass(alwaysShowMessageActions),
        align === 'end' && 'self-end',
      )}
    >
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground hover:bg-transparent hover:text-foreground"
        onClick={onCopy}
        aria-label="Copy"
      >
        <CopyIcon />
      </Button>
      {onRate ? (
        <>
          <Button
            variant="ghost"
            size="icon-xs"
            className={cn(
              'text-muted-foreground hover:bg-transparent hover:text-foreground',
              rating === 1 && 'text-emerald-500 hover:text-emerald-500',
            )}
            onClick={() => onRate(toggleMessageRating(rating, 1))}
            disabled={ratingBusy}
            aria-label="Like"
            aria-pressed={rating === 1}
            title={rating === 1 ? 'Remove like' : 'Like'}
          >
            <ThumbsUpIcon className={cn(rating === 1 && 'fill-current')} />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={cn(
              'text-muted-foreground hover:bg-transparent hover:text-foreground',
              rating === 0 && 'text-destructive hover:text-destructive',
            )}
            onClick={() => onRate(toggleMessageRating(rating, 0))}
            disabled={ratingBusy}
            aria-label="Dislike"
            aria-pressed={rating === 0}
            title={rating === 0 ? 'Remove dislike' : 'Dislike'}
          >
            <ThumbsDownIcon className={cn(rating === 0 && 'fill-current')} />
          </Button>
        </>
      ) : null}
      {onReply ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={onReply}
          aria-label="Reply"
          title="Reply with quote"
        >
          <ReplyIcon />
        </Button>
      ) : null}
      {onToggleAnchor ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn(
            'text-muted-foreground hover:bg-transparent hover:text-foreground',
            anchored && 'text-live hover:text-live',
          )}
          onClick={onToggleAnchor}
          aria-label={anchored ? 'Remove history anchor' : 'Set history anchor'}
          title={anchored ? 'Remove history anchor' : 'Set history anchor'}
        >
          <AnchorIcon />
        </Button>
      ) : null}
      {onSaveAsPrompt ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={onSaveAsPrompt}
          aria-label="Save as prompt"
          title="Save as prompt"
        >
          <BookmarkPlusIcon />
        </Button>
      ) : null}
      {onTeach ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={onTeach}
          aria-label="Teach: improve skill from this conversation"
          title="Teach: improve skill from this conversation"
          data-testid={`message-teach-${entryId}`}
        >
          <SparklesIcon />
        </Button>
      ) : null}
      {speakText ? <SpeakButton text={speakText} /> : null}
      {onEdit ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={onEdit}
          aria-label="Edit"
        >
          <PencilIcon />
        </Button>
      ) : null}
      {onBranch ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={onBranch}
          aria-label="Branch from here"
          title="Branch from here"
        >
          <GitBranchIcon />
        </Button>
      ) : null}
      {onRetry ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={onRetry}
          aria-label="Retry"
          title="Retry"
        >
          <RotateCcwIcon />
        </Button>
      ) : null}
      {onDelete ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={onDelete}
          aria-label="Delete"
        >
          <Trash2Icon />
        </Button>
      ) : null}
    </div>
  );
}
