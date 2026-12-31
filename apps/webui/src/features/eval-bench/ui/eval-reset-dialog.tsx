import { RotateCcwIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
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
      setError(caught instanceof Error ? caught.message : 'Could not clear runs');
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
          <DialogTitle>Clear runs?</DialogTitle>
          <DialogDescription>
            This removes all run history, transcripts, scores, trials, and artifacts for “
            {benchTitle}
            ”. Participants, settings, and the prompt are kept, and the eval returns to Draft.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <DialogBody>
            <p
              className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive text-sm"
              role="alert"
            >
              {error}
            </p>
          </DialogBody>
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
            {resetting ? 'Clearing…' : 'Clear runs'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
