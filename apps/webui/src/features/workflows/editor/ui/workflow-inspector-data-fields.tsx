import {
  type WorkflowJsonSchema,
  WorkflowJsonSchemaSchema,
  type WorkflowWorkspaceRef,
} from '@harnesys/contracts';
import { useState } from 'react';
import { formatJsonText, parseJsonText } from '@/features/workflows/common';
import { FieldError } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import {
  InspectorField,
  SelectInspectorField,
  type SelectOption,
  TextInspectorField,
} from './workflow-inspector-fields';

function parseJsonValue(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const parsed = parseJsonText(text);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  if (parsed.value === undefined) {
    return { ok: false, error: 'Value is required' };
  }
  return { ok: true, value: parsed.value };
}

export function JsonInspectorField({
  id,
  label,
  value,
  onChange,
  rows = 4,
  description,
  validate,
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (value: unknown) => void;
  rows?: number;
  description?: string;
  validate?: (value: unknown) => string | null;
}) {
  const [text, setText] = useState(() => formatJsonText(value));
  const [error, setError] = useState<string | null>(null);
  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      <Textarea
        id={id}
        rows={rows}
        className="font-mono text-xs"
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = parseJsonValue(next);
          if (!parsed.ok) {
            setError(parsed.error);
            return;
          }
          const validation = validate?.(parsed.value) ?? null;
          if (validation !== null) {
            setError(validation);
            return;
          }
          setError(null);
          onChange(parsed.value);
        }}
        data-testid={id}
      />
      {error === null ? null : <FieldError className="text-[10px]">{error}</FieldError>}
    </InspectorField>
  );
}

export function SchemaInspectorField({
  id,
  label,
  value,
  onChange,
  description,
}: {
  id: string;
  label: string;
  value: WorkflowJsonSchema | undefined;
  onChange: (value: WorkflowJsonSchema | undefined) => void;
  description?: string;
}) {
  return (
    <JsonInspectorField
      id={id}
      label={label}
      value={value}
      rows={5}
      description={description ?? 'JSON Schema draft 2020-12. Leave empty for an untyped value.'}
      validate={(parsed) => {
        const result = WorkflowJsonSchemaSchema.safeParse(parsed);
        if (result.success) {
          return null;
        }
        const issue = result.error.issues[0];
        return issue ? issue.message : 'Invalid JSON Schema';
      }}
      onChange={(parsed) => {
        if (typeof parsed === 'boolean' || (parsed !== null && typeof parsed === 'object')) {
          onChange(parsed as WorkflowJsonSchema);
        }
      }}
    />
  );
}

const WORKSPACE_KINDS = [
  'inherit',
  'thread',
  'issue',
  'source',
  'worktree',
  'folder',
  'worktree-per-item',
] as const;

type WorkspaceKind = (typeof WORKSPACE_KINDS)[number];

const WORKSPACE_ITEMS: readonly SelectOption[] = [
  { value: 'unset', label: 'Not set' },
  { value: 'inherit', label: 'Inherit' },
  { value: 'thread', label: 'Thread workspace' },
  { value: 'issue', label: 'Issue snapshot' },
  { value: 'source', label: 'Source' },
  { value: 'worktree', label: 'Worktree' },
  { value: 'folder', label: 'Folder' },
  { value: 'worktree-per-item', label: 'Worktree per item' },
];

function asWorkspaceKind(kind: string | undefined): WorkspaceKind | 'unset' {
  if (kind === undefined) {
    return 'unset';
  }
  return (WORKSPACE_KINDS as readonly string[]).includes(kind) ? (kind as WorkspaceKind) : 'unset';
}

function workspaceForKind(kind: string): WorkflowWorkspaceRef | undefined {
  switch (kind) {
    case 'inherit':
      return { kind: 'inherit' };
    case 'thread':
      return { kind: 'thread' };
    case 'issue':
      return { kind: 'issue' };
    case 'worktree-per-item':
      return { kind: 'worktree-per-item' };
    case 'source':
      return { kind: 'source', sourceId: '' };
    case 'worktree':
      return { kind: 'worktree', sourceId: '', worktreeId: '' };
    case 'folder':
      return { kind: 'folder', path: '' };
    default:
      return undefined;
  }
}

function updateWorkspaceField(
  value: WorkflowWorkspaceRef | undefined,
  field: string,
  next: string,
): WorkflowWorkspaceRef | undefined {
  if (value === undefined) {
    return value;
  }
  if (value.kind === 'source') {
    if (field === 'sourceId') {
      return { ...value, sourceId: next };
    }
    if (field === 'subpath') {
      return next.length === 0
        ? { kind: 'source', sourceId: value.sourceId }
        : { ...value, subpath: next };
    }
  }
  if (value.kind === 'worktree') {
    if (field === 'sourceId') {
      return { ...value, sourceId: next };
    }
    if (field === 'worktreeId') {
      return { ...value, worktreeId: next };
    }
    if (field === 'subpath') {
      return next.length === 0
        ? { kind: 'worktree', sourceId: value.sourceId, worktreeId: value.worktreeId }
        : { ...value, subpath: next };
    }
  }
  if (value.kind === 'folder') {
    if (field === 'path') {
      return { ...value, path: next };
    }
    if (field === 'hostId') {
      return next.length === 0 ? { kind: 'folder', path: value.path } : { ...value, hostId: next };
    }
  }
  return value;
}

export function WorkspaceInspectorField({
  value,
  onChange,
}: {
  value: WorkflowWorkspaceRef | undefined;
  onChange: (value: WorkflowWorkspaceRef | undefined) => void;
}) {
  const idPrefix = 'workflow-node-workspace';
  const kind = asWorkspaceKind(value?.kind);
  const stringField = (field: string): string => {
    if (value === undefined) {
      return '';
    }
    if (value.kind === 'source' && field === 'sourceId') {
      return value.sourceId;
    }
    if (value.kind === 'source' && field === 'subpath') {
      return value.subpath ?? '';
    }
    if (value.kind === 'worktree' && field === 'sourceId') {
      return value.sourceId;
    }
    if (value.kind === 'worktree' && field === 'worktreeId') {
      return value.worktreeId;
    }
    if (value.kind === 'worktree' && field === 'subpath') {
      return value.subpath ?? '';
    }
    if (value.kind === 'folder' && field === 'path') {
      return value.path;
    }
    if (value.kind === 'folder' && field === 'hostId') {
      return value.hostId ?? '';
    }
    return '';
  };
  const setField = (field: string) => (next: string) => {
    onChange(updateWorkspaceField(value, field, next));
  };
  return (
    <div className="flex flex-col gap-2">
      <SelectInspectorField
        id={`${idPrefix}-kind`}
        label="Workspace"
        value={kind === 'unset' ? 'unset' : kind}
        items={WORKSPACE_ITEMS}
        onChange={(next) => onChange(workspaceForKind(next))}
      />
      {kind === 'source' ? (
        <>
          <TextInspectorField
            id={`${idPrefix}-source`}
            label="Source id"
            value={stringField('sourceId')}
            onChange={setField('sourceId')}
            mono
          />
          <TextInspectorField
            id={`${idPrefix}-subpath`}
            label="Subpath"
            value={stringField('subpath')}
            onChange={setField('subpath')}
            mono
          />
        </>
      ) : null}
      {kind === 'worktree' ? (
        <>
          <TextInspectorField
            id={`${idPrefix}-source`}
            label="Source id"
            value={stringField('sourceId')}
            onChange={setField('sourceId')}
            mono
          />
          <TextInspectorField
            id={`${idPrefix}-worktree`}
            label="Worktree id"
            value={stringField('worktreeId')}
            onChange={setField('worktreeId')}
            mono
          />
          <TextInspectorField
            id={`${idPrefix}-subpath`}
            label="Subpath"
            value={stringField('subpath')}
            onChange={setField('subpath')}
            mono
          />
        </>
      ) : null}
      {kind === 'folder' ? (
        <>
          <TextInspectorField
            id={`${idPrefix}-host`}
            label="Host id"
            value={stringField('hostId')}
            onChange={setField('hostId')}
            mono
          />
          <TextInspectorField
            id={`${idPrefix}-path`}
            label="Path"
            value={stringField('path')}
            onChange={setField('path')}
            mono
          />
        </>
      ) : null}
    </div>
  );
}
