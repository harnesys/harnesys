import { RotateCcwIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';

export function EvalResetDialog({
  benchTitle,
  onClose,
  onConfirm,
}: {
  benchTitle: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setResetting(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reset test');
    } finally {
      setResetting(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !resetting) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-testid="eval-reset-dialog">
        <DialogHeader>
          <DialogTitle>Reset test?</DialogTitle>
          <DialogDescription>
            This clears all run history, transcripts, scores, trials, and artifacts for “
            {benchTitle}
            ”. Columns, settings, and the prompt are kept, and the test returns to Draft so Start
            all works again.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p
            className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive text-sm"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" disabled={resetting} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={resetting}
            onClick={() => void confirm()}
          >
            <RotateCcwIcon />
            {resetting ? 'Resetting…' : 'Reset test'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
