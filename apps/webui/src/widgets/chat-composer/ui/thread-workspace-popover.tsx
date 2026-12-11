import type { WorkspaceRef } from '@harnesys/contracts';
import { useState } from 'react';
import {
  isAbsoluteDirectoryPath,
  loadRecentDirectories,
  rememberRecentDirectory,
} from '@/entities/thread/model/thread-binding';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { FolderBrowser } from '@/widgets/folder-browser';
import {
  type DirSource,
  isSubpathRef,
  type SubpathRef,
  WorkspaceOptions,
  withoutSubpath,
} from './thread-binding-parts';

export function WorkspacePopoverBody({
  orgId,
  workspaceRef,
  dirSources,
  currentValue,
  onPatch,
  onClose,
}: {
  orgId: string | null;
  workspaceRef: WorkspaceRef | null;
  dirSources: DirSource[];
  currentValue: string;
  onPatch: (ref: WorkspaceRef | null) => void;
  onClose: () => void;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const [customPath, setCustomPath] = useState('');
  const [recents, setRecents] = useState<string[]>(() =>
    orgId ? loadRecentDirectories(orgId) : [],
  );
  const subpathRef = workspaceRef && isSubpathRef(workspaceRef) ? workspaceRef : null;
  const [subpathDraft, setSubpathDraft] = useState(subpathRef?.subpath ?? '');
  const subpathInvalid = subpathDraft.trim().startsWith('/');
  const pickFolder = (path: string) => {
    onPatch({ kind: 'folder', path });
    if (orgId) {
      setRecents(rememberRecentDirectory(orgId, path));
    }
    onClose();
  };
  const applySubpath = () => {
    if (!subpathRef) {
      return;
    }
    const trimmed = subpathDraft.trim();
    if (trimmed.startsWith('/')) {
      return;
    }
    onPatch(trimmed === '' ? withoutSubpath(subpathRef) : { ...subpathRef, subpath: trimmed });
  };
  if (customOpen) {
    return (
      <CustomFolderPicker
        orgId={orgId}
        path={customPath}
        onChange={setCustomPath}
        onCancel={() => setCustomOpen(false)}
        onSelect={(path) => {
          pickFolder(path);
          setCustomOpen(false);
        }}
      />
    );
  }
  return (
    <div className="flex flex-col">
      <WorkspaceOptions
        dirSources={dirSources}
        recents={recents}
        currentValue={currentValue}
        onInherit={() => {
          onPatch(null);
          onClose();
        }}
        onThreadMode={() => {
          onPatch({ kind: 'thread' });
          onClose();
        }}
        onSource={(sourceId) => {
          onPatch(sourceRefWithSubpath(subpathRef, sourceId));
          onClose();
        }}
        onFolder={pickFolder}
        onCustom={() => {
          setCustomPath('');
          setCustomOpen(true);
        }}
      />
      {subpathRef ? (
        <SubpathEditor
          value={subpathDraft}
          invalid={subpathInvalid}
          onChange={setSubpathDraft}
          onApply={applySubpath}
        />
      ) : null}
      {workspaceRef?.kind === 'folder' ? (
        <p className="mt-1 border-t pt-2 text-[11px] text-muted-foreground">
          Location only — file reads and edits still follow this agent's file access rules.
        </p>
      ) : null}
    </div>
  );
}

function sourceRefWithSubpath(subpathRef: SubpathRef | null, sourceId: string): WorkspaceRef {
  const subpath =
    subpathRef !== null && subpathRef.sourceId === sourceId ? subpathRef.subpath : undefined;
  return { kind: 'source', sourceId, ...(subpath ? { subpath } : {}) };
}

function SubpathEditor({
  value,
  invalid,
  onChange,
  onApply,
}: {
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
  onApply: () => void;
}) {
  return (
    <div className="mt-1 flex flex-col gap-1 border-t pt-2">
      <div className="flex items-center gap-1.5">
        <Input
          className="h-7 min-w-0 flex-1 font-mono text-xs"
          placeholder="subfolder"
          aria-label="Workspace subfolder"
          aria-invalid={invalid || undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onApply();
            }
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={invalid} onClick={onApply}>
          Apply
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {invalid
          ? 'Subfolder must not start with a slash'
          : 'Relative to the workspace root. Leave empty for the root.'}
      </p>
    </div>
  );
}

function CustomFolderPicker({
  orgId,
  path,
  onChange,
  onCancel,
  onSelect,
}: {
  orgId: string | null;
  path: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSelect: (path: string) => void;
}) {
  const trimmed = path.trim();
  return (
    <div className="flex flex-col gap-2">
      <FolderBrowser orgId={orgId ?? undefined} autoFocus onChange={onChange} />
      <div className="flex items-center justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!isAbsoluteDirectoryPath(trimmed)}
          onClick={() => {
            if (isAbsoluteDirectoryPath(trimmed)) {
              onSelect(trimmed);
            }
          }}
        >
          Select
        </Button>
      </div>
    </div>
  );
}
