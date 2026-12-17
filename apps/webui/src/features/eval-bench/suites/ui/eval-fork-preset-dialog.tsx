import type { EvalPresetView } from '@harnesys/contracts';
import { useId, useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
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
            title: 'Suite forked',
            description: `${trimmed} · v${created.latestVersion}`,
          });
          onClose();
          onOpenSuite(created.id);
        },
        onError: (caught: unknown) => {
          setError(caught instanceof Error ? caught.message : 'Could not fork preset');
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
          <DialogTitle>Fork {preset.name} to a custom suite</DialogTitle>
          <DialogDescription>
            Copies the read-only bundled preset ({preset.caseCount} cases) into your org as an
            editable custom suite, version 1.
          </DialogDescription>
        </DialogHeader>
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
        <DialogFooter>
          <Button type="button" variant="outline" disabled={forkPreset.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={forkPreset.isPending} onClick={submit}>
            {forkPreset.isPending ? 'Forking…' : 'Fork preset'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
