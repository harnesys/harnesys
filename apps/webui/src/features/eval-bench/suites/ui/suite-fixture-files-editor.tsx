import {
  EVAL_MAX_FIXTURE_BYTES,
  EVAL_MAX_FIXTURE_FILES,
  EVAL_WORKSPACE_OWNER_MARKER,
} from '@harnesys/contracts';
import { FileUpIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { newFixtureFile } from '../model/suite-draft-factories';
import type { EditableFixtureFile } from '../model/suite-draft-types';

function fixtureBytes(files: readonly EditableFixtureFile[]): number {
  return files.reduce((total, file) => total + new TextEncoder().encode(file.content).length, 0);
}

export function SuiteFixtureFilesEditor({
  files,
  onChange,
}: {
  files: EditableFixtureFile[];
  onChange: (next: EditableFixtureFile[]) => void;
}) {
  const uploadId = useId();
  const bytes = fixtureBytes(files);
  const seen = new Set<string>();
  const pathErrors = new Map<string, string>();
  for (const file of files) {
    const path = file.path.trim();
    if (path.length === 0) {
      continue;
    }
    if (path.split('/').includes(EVAL_WORKSPACE_OWNER_MARKER)) {
      pathErrors.set(file.key, 'This path is reserved by the runner.');
    } else if (seen.has(path)) {
      pathErrors.set(file.key, 'Duplicate path.');
    }
    seen.add(path);
  }
  const updateFile = (key: string, patch: Partial<EditableFixtureFile>) => {
    onChange(files.map((file) => (file.key === key ? { ...file, ...patch } : file)));
  };

  const importFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      return;
    }
    const remaining = EVAL_MAX_FIXTURE_FILES - files.length;
    const selected = Array.from(fileList).slice(0, Math.max(0, remaining));
    const imported: EditableFixtureFile[] = [];
    for (const file of selected) {
      try {
        imported.push({
          ...newFixtureFile(),
          path: file.name,
          content: await file.text(),
        });
      } catch {
        // Skip files the browser could not read.
      }
    }
    if (imported.length > 0) {
      onChange([...files, ...imported]);
    }
  };

  return (
    <div className="flex flex-col gap-2" data-testid="suite-fixture-files-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs">
          {files.length}/{EVAL_MAX_FIXTURE_FILES} files · {bytes}/{EVAL_MAX_FIXTURE_BYTES} bytes
        </span>
        <div className="flex items-center gap-2">
          <input
            id={uploadId}
            type="file"
            multiple
            className="sr-only"
            onChange={(event) => {
              void importFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={files.length >= EVAL_MAX_FIXTURE_FILES}
            onClick={() => {
              const input = document.getElementById(uploadId);
              if (input instanceof HTMLInputElement) {
                input.click();
              }
            }}
          >
            <FileUpIcon />
            Upload files
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={files.length >= EVAL_MAX_FIXTURE_FILES}
            onClick={() => onChange([...files, newFixtureFile()])}
          >
            <PlusIcon />
            Add file
          </Button>
        </div>
      </div>
      {bytes > EVAL_MAX_FIXTURE_BYTES ? (
        <p className="text-destructive text-xs" role="alert">
          Fixture content exceeds the {EVAL_MAX_FIXTURE_BYTES} byte limit by{' '}
          {bytes - EVAL_MAX_FIXTURE_BYTES} bytes.
        </p>
      ) : null}
      {files.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-muted-foreground text-xs">
          No fixture files yet. Add relative paths and their starting contents, or upload files from
          disk.
        </p>
      ) : null}
      {files.map((file, index) => (
        <div key={file.key} className="flex flex-col gap-2 rounded-lg border bg-muted/10 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={file.path}
              onChange={(event) => updateFile(file.key, { path: event.target.value })}
              placeholder="src/index.js"
              aria-label={`Fixture file ${index + 1} path`}
              aria-invalid={pathErrors.has(file.key)}
              className="min-w-48 flex-1 font-mono text-xs"
            />
            <div className="flex items-center gap-1.5 text-xs">
              <Checkbox
                checked={file.executable}
                onCheckedChange={(value) => updateFile(file.key, { executable: value === true })}
                aria-label={`Fixture file ${index + 1} executable`}
              />
              Executable
            </div>
            <Button
              type="button"
              variant="destructive"
              size="icon-xs"
              title="Remove fixture file"
              aria-label={`Remove fixture file ${index + 1}`}
              onClick={() => onChange(files.filter((item) => item.key !== file.key))}
            >
              <Trash2Icon />
            </Button>
          </div>
          {pathErrors.has(file.key) ? (
            <p className="text-destructive text-xs">{pathErrors.get(file.key)}</p>
          ) : null}
          <Textarea
            value={file.content}
            onChange={(event) => updateFile(file.key, { content: event.target.value })}
            className="max-h-48 min-h-20 font-mono text-xs"
            aria-label={`Fixture file ${index + 1} content`}
            placeholder="Initial file content"
          />
        </div>
      ))}
    </div>
  );
}
