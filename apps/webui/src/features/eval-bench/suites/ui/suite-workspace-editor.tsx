import { BracesIcon, FolderIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import type { EditableCase, EditableWorkspaceKind } from '../model/suite-draft-types';
import { FieldLabel } from './suite-field-label';
import { SuiteFixtureFilesEditor } from './suite-fixture-files-editor';

const WORKSPACE_OPTIONS: Array<{ value: EditableWorkspaceKind; label: string }> = [
  { value: 'none', label: 'No workspace' },
  { value: 'fixture', label: 'Fixture files in this suite' },
  { value: 'workspaceRef', label: 'Existing folder' },
];

interface FolderRefDraft {
  kind?: unknown;
  path?: unknown;
  hostId?: unknown;
}

function parseFolderRef(raw: string): {
  ref: FolderRefDraft | null;
  error: string | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ref: null, error: 'Workspace reference must be valid JSON.' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ref: null, error: 'Workspace reference must be a JSON object.' };
  }
  const ref = parsed as FolderRefDraft;
  if (ref.kind !== 'folder') {
    return {
      ref,
      error: 'Only folder workspace references are supported in this version.',
    };
  }
  if (typeof ref.path !== 'string') {
    return { ref, error: 'Folder path is required.' };
  }
  if (ref.hostId !== undefined && typeof ref.hostId !== 'string') {
    return { ref, error: 'Host id must be a string.' };
  }
  return { ref, error: null };
}

function serializeFolderRef(ref: FolderRefDraft): string {
  const path = typeof ref.path === 'string' ? ref.path : '';
  const hostId =
    typeof ref.hostId === 'string' && ref.hostId.trim().length > 0 ? ref.hostId : undefined;
  return JSON.stringify({ kind: 'folder', ...(hostId ? { hostId } : {}), path }, null, 2);
}

export function SuiteWorkspaceEditor({
  caseDraft,
  onChange,
}: {
  caseDraft: EditableCase;
  onChange: (patch: Partial<EditableCase>) => void;
}) {
  const baseId = useId();
  const [jsonMode, setJsonMode] = useState(false);
  const parsed = parseFolderRef(caseDraft.workspaceRefJson);
  const canUseForm = parsed.error === null && parsed.ref !== null;
  const showJson = jsonMode || !canUseForm;
  const folderPath = typeof parsed.ref?.path === 'string' ? parsed.ref.path : '';
  const hostId = typeof parsed.ref?.hostId === 'string' ? parsed.ref.hostId : '';

  const updateFolder = (patch: Partial<FolderRefDraft>) => {
    onChange({
      workspaceRefJson: serializeFolderRef({
        ...(parsed.ref ?? { kind: 'folder', path: '' }),
        ...patch,
      }),
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={`${baseId}-kind`} className="flex max-w-sm flex-col gap-1.5 text-sm">
        <FieldLabel>Workspace</FieldLabel>
        <Select
          items={WORKSPACE_OPTIONS}
          value={caseDraft.workspaceKind}
          onValueChange={(value) => {
            if (value === 'none' || value === 'fixture' || value === 'workspaceRef') {
              onChange({ workspaceKind: value });
              if (value === 'workspaceRef') {
                setJsonMode(false);
              }
            }
          }}
        >
          <SelectTrigger id={`${baseId}-kind`} className="w-full" aria-label="Case workspace kind">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            {WORKSPACE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>

      {caseDraft.workspaceKind === 'none' ? (
        <p className="text-muted-foreground text-xs">
          The case runs without a prepared workspace. Use this for plain prompt and reply checks.
        </p>
      ) : null}

      {caseDraft.workspaceKind === 'fixture' ? (
        <SuiteFixtureFilesEditor
          files={caseDraft.fixtureFiles}
          onChange={(fixtureFiles) => onChange({ fixtureFiles })}
        />
      ) : null}

      {caseDraft.workspaceKind === 'workspaceRef' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
              <FolderIcon className="size-3.5" />
              Copies regular files from this folder into a fresh trial workspace.
            </span>
            {canUseForm ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setJsonMode((value) => !value)}
              >
                <BracesIcon />
                {jsonMode ? 'Use folder fields' : 'Edit as JSON'}
              </Button>
            ) : null}
          </div>
          {showJson ? (
            <label htmlFor={`${baseId}-ref`} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Workspace ref JSON</FieldLabel>
              <Textarea
                id={`${baseId}-ref`}
                value={caseDraft.workspaceRefJson}
                onChange={(event) => onChange({ workspaceRefJson: event.target.value })}
                className="max-h-40 min-h-24 font-mono text-xs"
                spellCheck={false}
                aria-invalid={parsed.error !== null}
              />
              {parsed.error ? (
                <span className="text-destructive text-xs" role="alert">
                  {parsed.error}
                </span>
              ) : (
                <span className="text-muted-foreground text-xs">
                  Source and worktree references are not supported here; only folder refs with a
                  path can be used.
                </span>
              )}
            </label>
          ) : (
            <div className="grid gap-3 md:grid-cols-[1fr_220px]">
              <label htmlFor={`${baseId}-path`} className="flex flex-col gap-1.5 text-sm">
                <FieldLabel>Folder path</FieldLabel>
                <Input
                  id={`${baseId}-path`}
                  value={folderPath}
                  onChange={(event) => updateFolder({ path: event.target.value })}
                  placeholder="/path/to/project"
                  className="font-mono text-xs"
                  aria-invalid={folderPath.trim().length === 0}
                />
                {folderPath.trim().length === 0 ? (
                  <span className="text-muted-foreground text-xs">
                    Enter the folder path on the host that will run the trials.
                  </span>
                ) : null}
              </label>
              <label htmlFor={`${baseId}-host`} className="flex flex-col gap-1.5 text-sm">
                <FieldLabel>Host id (optional)</FieldLabel>
                <Input
                  id={`${baseId}-host`}
                  value={hostId}
                  onChange={(event) => updateFolder({ hostId: event.target.value })}
                  placeholder="Local host"
                  className="font-mono text-xs"
                />
                <span className="text-muted-foreground text-xs">
                  Leave empty to use the local runner host.
                </span>
              </label>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
