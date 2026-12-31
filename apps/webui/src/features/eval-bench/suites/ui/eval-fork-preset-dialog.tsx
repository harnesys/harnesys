import type { EvalPresetView } from '@harnesys/contracts';
import { useId, useState } from 'react';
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
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
import { suiteErrorMessage } from '../model/suite-artifact';
import { useForkEvalPreset } from '../model/use-eval-suites';

export function EvalForkPresetDialog({
  orgId,
  preset,
  onClose,
  onOpenSuite,
}: {
  orgId: string;
  preset: EvalPresetView;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
}) {
  const forkPreset = useForkEvalPreset(orgId);
  const [name, setName] = useState(`Copy of ${preset.name}`);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError('Suite name is required');
      return;
    }
    setError(null);
    forkPreset.mutate(
      { presetKey: preset.key, name: trimmed },
      {
        onSuccess: (created) => {
          toast.add({
            title: 'Editable copy created',
            description: `${created.name} · v${created.latestVersion}`,
          });
          onClose();
          onOpenSuite(created.id);
        },
        onError: (caught: unknown) => {
          setError(suiteErrorMessage(caught, 'Could not copy preset'));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !forkPreset.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-testid="eval-fork-preset-dialog">
        <DialogHeader>
          <DialogTitle>Duplicate {preset.name}</DialogTitle>
          <DialogDescription>
            Creates an editable copy of this bundled preset ({preset.caseCount}{' '}
            {preset.caseCount === 1 ? 'case' : 'cases'}) in your suites, version 1. The preset
            itself stays read-only.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <label htmlFor={nameId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
              New suite name
            </span>
            <Input
              id={nameId}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              autoFocus
            />
          </label>
          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={forkPreset.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={forkPreset.isPending} onClick={submit}>
            {forkPreset.isPending ? 'Creating…' : 'Create editable copy'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
