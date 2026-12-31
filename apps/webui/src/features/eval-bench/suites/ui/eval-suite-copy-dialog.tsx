import type { EvalSuiteDefinition, EvalSuiteView } from '@harnesys/contracts';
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
import { useCreateEvalSuite, useDuplicateEvalSuite } from '../model/use-eval-suites';

export type EvalSuiteCopySource =
  | { kind: 'suite'; suiteId: string; sourceName: string }
  | {
      kind: 'draft';
      definition: EvalSuiteDefinition;
      description: string;
      sourceName: string;
    };

export function EvalSuiteCopyDialog({
  orgId,
  source,
  onClose,
  onCreated,
}: {
  orgId: string;
  source: EvalSuiteCopySource;
  onClose: () => void;
  onCreated: (suite: EvalSuiteView) => void;
}) {
  const duplicateSuite = useDuplicateEvalSuite(orgId);
  const createSuite = useCreateEvalSuite(orgId);
  const [name, setName] = useState(`Copy of ${source.sourceName || 'suite'}`);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const busy = duplicateSuite.isPending || createSuite.isPending;
  let submitLabel = 'Save as new suite';
  if (busy) {
    submitLabel = 'Saving…';
  } else if (source.kind === 'suite') {
    submitLabel = 'Duplicate suite';
  }

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError('Suite name is required');
      return;
    }
    setError(null);
    if (source.kind === 'suite') {
      duplicateSuite.mutate(
        { suiteId: source.suiteId, name: trimmed },
        {
          onSuccess: (created) => {
            toast.add({
              title: 'Suite duplicated',
              description: `${created.name} · v${created.latestVersion}`,
            });
            onCreated(created);
          },
          onError: (caught: unknown) => {
            setError(suiteErrorMessage(caught, 'Could not duplicate suite'));
          },
        },
      );
      return;
    }
    createSuite.mutate(
      {
        name: trimmed,
        description: source.description,
        definition: { ...source.definition, name: trimmed },
      },
      {
        onSuccess: (created) => {
          toast.add({
            title: 'Suite saved as a copy',
            description: `${created.name} · v${created.latestVersion}`,
          });
          onCreated(created);
        },
        onError: (caught: unknown) => {
          setError(suiteErrorMessage(caught, 'Could not save suite copy'));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-testid="eval-suite-copy-dialog">
        <DialogHeader>
          <DialogTitle>
            {source.kind === 'suite' ? 'Duplicate suite' : 'Save changes as a new suite'}
          </DialogTitle>
          <DialogDescription>
            {source.kind === 'suite'
              ? `Creates an editable custom copy of “${source.sourceName}” with its latest version.`
              : `Saves your current draft as a new custom suite. “${source.sourceName}” stays unchanged.`}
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
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={submit}>
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
