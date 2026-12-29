import type { WorkflowStep } from '@harnesys/contracts';
import { useState } from 'react';
import { formatJsonText, parseJsonText } from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Spinner } from '@/shared/ui/spinner';
import { Textarea } from '@/shared/ui/textarea';

export interface RetryInputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  step: WorkflowStep | null;
  pending: boolean;
  onSubmit: (input: unknown) => void;
}

export function RetryInputDialog({
  open,
  onOpenChange,
  step,
  pending,
  onSubmit,
}: RetryInputDialogProps) {
  const initialText = step === null ? '' : formatJsonText(step.input ?? {});
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);
  const [loadedStepId, setLoadedStepId] = useState(step?.id ?? '');
  if ((step?.id ?? '') !== loadedStepId) {
    setLoadedStepId(step?.id ?? '');
    setText(initialText);
    setError(null);
  }
  const handleSubmit = (): void => {
    const parsed = parseJsonText(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (parsed.value === undefined) {
      setError('Enter the input JSON for the new attempt');
      return;
    }
    setError(null);
    onSubmit(parsed.value);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col overflow-hidden sm:max-w-xl"
        data-testid="run-retry-input-dialog"
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>Retry with modified input</DialogTitle>
          <DialogDescription>
            Starts a new attempt for{' '}
            <span className="font-mono">{step?.pathKey ?? 'this step'}</span>. The previous attempt
            stays in the history. Downstream steps may be invalidated by the new input.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
          <Textarea
            rows={12}
            className="max-h-[50dvh] min-h-48 overflow-y-auto font-mono text-xs"
            value={text}
            aria-label="Step input JSON"
            aria-invalid={error === null ? undefined : true}
            disabled={pending}
            data-testid="run-retry-input-editor"
            onChange={(event) => setText(event.target.value)}
          />
          {error === null ? null : (
            <ErrorNotice title="Invalid JSON" message={error} testId="run-retry-input-error" />
          )}
        </div>
        <DialogFooter className="shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            data-testid="run-retry-input-cancel"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={pending}
            data-testid="run-retry-input-submit"
            onClick={handleSubmit}
          >
            {pending ? <Spinner className="size-3.5" /> : null}
            Retry step
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
