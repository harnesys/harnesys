import { EVAL_MAX_FIXTURE_BYTES, EVAL_MAX_FIXTURE_FILES } from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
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
  const bytes = fixtureBytes(files);
  const updateFile = (key: string, patch: Partial<EditableFixtureFile>) => {
    onChange(files.map((file) => (file.key === key ? { ...file, ...patch } : file)));
  };
  return (
    <div className="flex flex-col gap-2" data-testid="suite-fixture-files-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-sm">
          Fixture files ({files.length}/{EVAL_MAX_FIXTURE_FILES} · {bytes}/{EVAL_MAX_FIXTURE_BYTES}{' '}
          bytes)
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={files.length >= EVAL_MAX_FIXTURE_FILES}
          onClick={() => onChange([...files, newFixtureFile()])}
        >
          <PlusIcon />
          Add fixture file
        </Button>
      </div>
      {bytes > EVAL_MAX_FIXTURE_BYTES ? (
        <p className="text-destructive text-xs">Fixture content exceeds the byte cap.</p>
      ) : null}
      {files.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No fixture files yet. Add relative paths and their initial contents.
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
              variant="ghost"
              size="icon-sm"
              title="Remove fixture file"
              aria-label={`Remove fixture file ${index + 1}`}
              onClick={() => onChange(files.filter((item) => item.key !== file.key))}
            >
              <Trash2Icon />
            </Button>
          </div>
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
