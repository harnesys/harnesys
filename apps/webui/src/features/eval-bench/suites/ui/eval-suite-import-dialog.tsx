import { FileUpIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { EvalLabSuitePreview } from '../../lab/ui/eval-lab-suite-preview';
import { suiteErrorMessage, validateSuiteArtifactJson } from '../model/suite-artifact';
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
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const fileId = useId();
  const jsonId = useId();

  const validation = useMemo(
    () => (raw.trim().length > 0 ? validateSuiteArtifactJson(raw) : null),
    [raw],
  );

  const loadFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      setRaw(text);
      setFileName(file.name);
      setFileError(null);
      setServerError(null);
    } catch {
      setFileError('Could not read the selected file.');
    }
  };

  const submit = () => {
    setServerError(null);
    const artifact = validation?.artifact;
    if (!artifact) {
      return;
    }
    importSuite.mutate(artifact, {
      onSuccess: (created) => {
        toast.add({
          title: 'Suite imported',
          description: `${created.name} · v${created.latestVersion}`,
        });
        onClose();
        onOpenSuite(created.id);
      },
      onError: (caught: unknown) => {
        setServerError(suiteErrorMessage(caught, 'Could not import suite'));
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
      <DialogContent
        className="flex max-h-[88vh] flex-col sm:max-w-3xl"
        data-testid="eval-suite-import-dialog"
      >
        <DialogHeader>
          <DialogTitle>Import suite JSON</DialogTitle>
          <DialogDescription>
            Paste or choose a Harnesys eval suite file (<code>kind: harnesys.eval-suite</code>).
            Imported suites are validated before and after upload and cannot contain command checks.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={fileId}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(event) => {
                void loadFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const input = document.getElementById(fileId);
                if (input instanceof HTMLInputElement) {
                  input.click();
                }
              }}
            >
              <FileUpIcon />
              Choose JSON file
            </Button>
            {fileName ? (
              <span className="text-muted-foreground text-xs">Loaded {fileName}</span>
            ) : (
              <span className="text-muted-foreground text-xs">or paste the artifact below</span>
            )}
          </div>
          {fileError ? (
            <p className="text-destructive text-xs" role="alert">
              {fileError}
            </p>
          ) : null}
          <label htmlFor={jsonId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
              Suite artifact JSON
            </span>
            <Textarea
              id={jsonId}
              value={raw}
              onChange={(event) => {
                setRaw(event.target.value);
                setFileName(null);
                setServerError(null);
              }}
              className="max-h-56 min-h-36 font-mono text-xs"
              placeholder='{"schemaVersion":1,"kind":"harnesys.eval-suite",...}'
              spellCheck={false}
            />
          </label>
          {validation && validation.errors.length > 0 ? (
            <div
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5"
              role="alert"
            >
              <p className="font-medium text-destructive text-sm">Validation errors</p>
              <ul className="mt-1 list-inside list-disc text-destructive text-xs">
                {validation.errors.map((message, index) => (
                  <li key={`${message}-${index}`}>{message}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {validation?.artifact ? (
            <div className="flex flex-col gap-2 rounded-lg border bg-muted/10 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm">Ready to import</span>
                <span className="text-muted-foreground text-sm">
                  {validation.artifact.definition.name}
                </span>
                <Badge variant="outline">
                  {validation.artifact.definition.cases.length}{' '}
                  {validation.artifact.definition.cases.length === 1 ? 'case' : 'cases'}
                </Badge>
                <Badge variant="outline" className="text-muted-foreground">
                  will be saved as Imported
                </Badge>
              </div>
              <EvalLabSuitePreview definition={validation.artifact.definition} hideHeader />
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
          <Button
            type="button"
            disabled={importSuite.isPending || !validation?.artifact}
            onClick={submit}
          >
            {importSuite.isPending ? 'Importing…' : 'Import suite'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
