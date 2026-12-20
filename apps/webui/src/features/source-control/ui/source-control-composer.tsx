import { Loader2Icon, SparklesIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Resizer } from '@/shared/ui/resizer';
import { Textarea } from '@/shared/ui/textarea';
import { useCommitMessageHeight } from '../model/use-commit-message-height';

interface SourceControlComposerProps {
  message: string;
  onMessageChange: (value: string) => void;
  onGenerate: () => void;
  generatePending: boolean;
  amend: boolean;
  amendPending?: boolean;
  onAmendChange: (value: boolean) => void;
  headSha: string | null;
  checkedCount: number;
  totalCount: number;
  canCommit: boolean;
  commitPending: boolean;
  onCommit: () => void;
  canPush: boolean;
  pushPending: boolean;
  onCommitPush: () => void;
  focusSignal?: number;
  amendId?: string;
  branchBar?: ReactNode;
}

export function SourceControlComposer({
  message,
  onMessageChange,
  onGenerate,
  generatePending,
  amend,
  amendPending = false,
  onAmendChange,
  headSha,
  checkedCount,
  totalCount,
  canCommit,
  commitPending,
  onCommit,
  canPush,
  pushPending,
  onCommitPush,
  focusSignal = 0,
  amendId = 'source-control-amend',
  branchBar,
}: SourceControlComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messageHeight = useCommitMessageHeight();
  useEffect(() => {
    if (focusSignal > 0) {
      textareaRef.current?.focus();
    }
  }, [focusSignal]);
  const commitDisabled = !canCommit || commitPending || pushPending;
  return (
    <div className="mt-auto flex min-w-0 shrink-0 flex-col">
      {branchBar ? (
        <>
          <div className="shrink-0">{branchBar}</div>
          <Resizer
            label="Resize commit message"
            testId="git-commit-message-resize"
            orientation="vertical"
            dragging={messageHeight.dragging}
            onResizeStart={messageHeight.onResizeStart}
          />
        </>
      ) : null}
      <div className="relative px-2 pt-1.5">
        <Textarea
          ref={textareaRef}
          value={message}
          onChange={(event) => onMessageChange(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !commitDisabled) {
              event.preventDefault();
              onCommit();
            }
          }}
          placeholder={totalCount > 0 || amend ? 'Commit message' : 'No changes to commit'}
          style={{ height: messageHeight.height }}
          className="field-sizing-fixed resize-none border-0 bg-transparent p-0 pr-7 text-[13px] shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent"
          aria-label="Commit message"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute top-1 right-1 size-6 text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
          disabled={checkedCount === 0 || generatePending}
          onClick={onGenerate}
          title="Generate commit message"
          aria-label="Generate commit message"
          data-testid="git-commit-generate"
        >
          {generatePending ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <SparklesIcon className="size-3.5" />
          )}
        </Button>
      </div>
      <div className="flex min-w-0 items-center gap-1 pt-1 pb-1.5 pl-1">
        <label
          htmlFor={amendId}
          className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground"
        >
          <Checkbox
            id={amendId}
            checked={amend}
            disabled={!headSha}
            onCheckedChange={(value) => onAmendChange(value === true)}
            aria-label="Amend HEAD commit"
            className="size-3.5 rounded-[3px] [&_[data-slot=checkbox-indicator]>svg]:size-3"
          />
          <span className="truncate">Amend {amend && headSha ? headSha.slice(0, 7) : 'HEAD'}</span>
          {amendPending ? <Loader2Icon className="size-3 animate-spin" /> : null}
        </label>
        <span
          className="ml-auto shrink-0 text-[10px] text-muted-foreground tabular-nums"
          title={`${checkedCount} of ${totalCount} files selected`}
        >
          {checkedCount}/{totalCount}
        </span>
        <Button
          type="button"
          variant="secondary"
          disabled={commitDisabled}
          onClick={onCommit}
          title="Commit (⌘↵)"
          data-testid="git-commit"
        >
          {commitPending ? <Loader2Icon className="size-3 animate-spin" /> : null}
          Commit{checkedCount > 0 ? ` · ${checkedCount}` : ''}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={commitDisabled || !canPush}
          onClick={onCommitPush}
          title={!canPush ? 'No remote configured' : 'Commit and push to remote'}
          data-testid="git-commit-push"
        >
          {pushPending ? <Loader2Icon className="size-3 animate-spin" /> : null}
          Commit & Push
        </Button>
      </div>
    </div>
  );
}
