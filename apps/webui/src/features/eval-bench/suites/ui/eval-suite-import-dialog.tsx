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
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { validateSuiteArtifactJson } from '../model/suite-artifact';
import { useImportEvalSuite } from '../model/use-eval-suites';

export function EvalSuiteImportDialog({
  orgId,
  onClose,
  onOpenSuite,
}: {
  orgId: string;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
}) {
  const importSuite = useImportEvalSuite(orgId);
  const [raw, setRaw] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const fileId = useId();
  const jsonId = useId();

  const loadFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    const text = await file.text();
    setRaw(text);
    setErrors([]);
    setServerError(null);
  };

  const submit = () => {
    setServerError(null);
    const validation = validateSuiteArtifactJson(raw);
    setErrors(validation.errors);
    if (!validation.artifact) {
      return;
    }
    importSuite.mutate(validation.artifact, {
      onSuccess: (created) => {
        toast.add({
          title: 'Suite imported',
          description: `${created.name} · v${created.latestVersion}`,
        });
        onClose();
        onOpenSuite(created.id);
      },
      onError: (caught: unknown) => {
        setServerError(caught instanceof Error ? caught.message : 'Could not import suite');
      },
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !importSuite.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-2xl" data-testid="eval-suite-import-dialog">
        <DialogHeader>
          <DialogTitle>Import suite JSON</DialogTitle>
          <DialogDescription>
            Paste or choose a Harnesys eval suite artifact (<code>kind: harnesys.eval-suite</code>).
            Imported suites are validated strictly and must not contain command criteria.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <label htmlFor={fileId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
              JSON file
            </span>
            <Input
              id={fileId}
              type="file"
              accept=".json,application/json"
              onChange={(event) => void loadFile(event.target.files?.[0])}
            />
          </label>
          <label htmlFor={jsonId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
              Suite artifact JSON
            </span>
            <Textarea
              id={jsonId}
              value={raw}
              onChange={(event) => setRaw(event.target.value)}
              className="max-h-64 min-h-40 font-mono text-xs"
              placeholder='{"schemaVersion":1,"kind":"harnesys.eval-suite",...}'
              spellCheck={false}
            />
          </label>
          {errors.length > 0 ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5">
              <p className="font-medium text-destructive text-sm">Validation errors</p>
              <ul className="mt-1 list-inside list-disc text-destructive text-xs">
                {errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {serverError ? (
            <p className="text-destructive text-sm" role="alert">
              {serverError}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={importSuite.isPending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="button" disabled={importSuite.isPending} onClick={submit}>
            {importSuite.isPending ? 'Importing…' : 'Import suite'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
