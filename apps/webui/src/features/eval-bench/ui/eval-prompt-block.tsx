import type { EvalBench } from '@harnesys/contracts';
import { LockIcon, PencilIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';

function promptLockReasonFor(bench: EvalBench): string | null {
  if ((bench.archivedAt ?? null) !== null) {
    return 'This eval is archived. Restore it to edit the prompt.';
  }
  if (bench.suite !== null) {
    return 'Prompts come from suite cases for this eval.';
  }
  if (bench.status !== 'draft' || bench.startedAt !== null) {
    return 'The prompt is locked after runs start.';
  }
  return null;
}

function promptIsLong(prompt: string): boolean {
  return prompt.length > 180 || prompt.includes('\n');
}

export function EvalPromptBlock({
  bench,
  onEditPrompt,
}: {
  bench: EvalBench;
  onEditPrompt: () => void;
}) {
  const [promptExpanded, setPromptExpanded] = useState(false);
  const promptLocked = promptLockReasonFor(bench) !== null;
  const promptLockReason = promptLockReasonFor(bench);

  return (
    <section
      className="flex shrink-0 items-start gap-2 border-border/40 border-b bg-muted/20 px-3 py-2"
      data-testid="eval-prompt-block"
    >
      {bench.suite !== null ? (
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Suite
          </span>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium text-foreground/90">{bench.suite.definition.name}</span>
            <Badge variant="outline" className="text-[10px]">
              {bench.suite.definition.cases.length} case
              {bench.suite.definition.cases.length === 1 ? '' : 's'}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {bench.repeatCount} repeat{bench.repeatCount === 1 ? '' : 's'}
            </Badge>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <LockIcon className="size-3" />
            Prompts come from suite cases. Rename this eval from the ⋯ menu.
          </span>
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Prompt
          </span>
          <p
            className={
              promptExpanded
                ? 'max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-foreground/90 text-xs leading-relaxed'
                : 'line-clamp-2 whitespace-pre-wrap break-words text-foreground/90 text-xs leading-relaxed'
            }
          >
            {bench.prompt}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {promptIsLong(bench.prompt) ? (
              <button
                type="button"
                className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                onClick={() => setPromptExpanded((value) => !value)}
              >
                {promptExpanded ? 'Show less' : 'Show more'}
              </button>
            ) : null}
            {promptLocked && promptLockReason ? (
              <span
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                data-testid="eval-prompt-lock-reason"
              >
                <LockIcon className="size-3" />
                {promptLockReason}
              </span>
            ) : null}
          </div>
        </div>
      )}
      {bench.suite === null ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={promptLocked}
          title={promptLocked ? (promptLockReason ?? 'Prompt is locked') : 'Edit prompt'}
          aria-label="Edit prompt"
          data-testid="eval-prompt-edit"
          onClick={onEditPrompt}
        >
          <PencilIcon className="size-3.5" />
        </Button>
      ) : null}
    </section>
  );
}
