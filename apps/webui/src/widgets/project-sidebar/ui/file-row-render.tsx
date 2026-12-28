import type { GitFileStatusMap, ProjectFileEntry } from '@harnesys/studio-shared';
import { SIDEBAR_FILE_ROW_HEIGHT, SIDEBAR_ROW_INDENT } from '@/shared/ui/sidebar-row';
import { Spinner } from '@/shared/ui/spinner';
import type { FlatTreeRow } from '../model/file-tree-index';
import { FileRow } from './file-row';
import { InlineCreateInput } from './inline-create-input';

export interface FileTreeRowHandlers {
  projectId: string;
  worktreeId?: string;
  worktreeHostId?: string;
  expandedDirs: Set<string>;
  renamePath: string | null;
  gitMap?: GitFileStatusMap;
  gitEnabled?: boolean;
  gitDecorationsEnabled?: boolean;
  gitStagedPaths?: Set<string>;
  onToggle: (fullPath: string) => void;
  onSelect: (fullPath: string, event?: React.MouseEvent, isDir?: boolean) => void;
  onOpen: (fullPath: string) => void;
  onStartCreate: (kind: 'file' | 'dir', parentPath: string) => void;
  onStartRename: (fullPath: string) => void;
  onRenameFinish: (fullPath: string, name: string) => void;
  onMoveInto: (targetDir: string, paths: string[]) => void;
  onDelete: (fullPath: string) => void;
  onCreateFinish: (name: string) => void;
  onPrefetch?: (fullPath: string) => void;
  resolveAddonIcon?: (name: string) => string | undefined;
}

export function renderFileTreeRow(row: FlatTreeRow, h: FileTreeRowHandlers): React.ReactNode {
  if (row.kind === 'loading') {
    return (
      <div
        className="flex items-center gap-1.5 text-muted-foreground"
        style={{
          paddingLeft: `${row.depth * SIDEBAR_ROW_INDENT + 22}px`,
          height: SIDEBAR_FILE_ROW_HEIGHT,
        }}
        data-testid={`file-${row.fullPath}-loading`}
      >
        <Spinner className="size-4" />
        <span className="text-[11px]">Loading…</span>
      </div>
    );
  }
  if (row.kind === 'create') {
    return (
      <InlineCreateInput
        kind={row.createKind ?? 'file'}
        onFinish={h.onCreateFinish}
        depth={row.depth}
      />
    );
  }
  const entry: ProjectFileEntry | undefined = row.entry;
  if (!entry) {
    return null;
  }
  return (
    <FileRow
      entry={entry}
      fullPath={row.fullPath}
      depth={row.depth}
      projectId={h.projectId}
      worktreeId={h.worktreeId}
      worktreeHostId={h.worktreeHostId}
      isExpanded={h.expandedDirs.has(row.fullPath)}
      renamePath={h.renamePath}
      gitMap={h.gitMap}
      gitEnabled={h.gitEnabled}
      gitDecorationsEnabled={h.gitDecorationsEnabled}
      gitStagedPaths={h.gitStagedPaths}
      onToggle={h.onToggle}
      onSelect={h.onSelect}
      onOpen={h.onOpen}
      onStartCreate={h.onStartCreate}
      onStartRename={h.onStartRename}
      onRenameFinish={h.onRenameFinish}
      onMoveInto={h.onMoveInto}
      onDelete={h.onDelete}
      onPrefetch={h.onPrefetch}
      addonIcon={h.resolveAddonIcon?.(entry.name)}
    />
  );
}
