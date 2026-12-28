import { SIDEBAR_FILE_ROW_HEIGHT, SIDEBAR_ROW_INDENT } from '@/shared/ui/sidebar-row';
import { Spinner } from '@/shared/ui/spinner';
import type { FlatTreeRow } from '../model/file-tree-index';
import type { WorktreeDraft } from '../model/use-worktree-file-actions';
import { FileTreeWindow } from './file-tree-window';
import { InlineCreateInput } from './inline-create-input';

export function WorktreeTreeContent({
  worktreeId,
  depthOffset,
  pending,
  draft,
  rows,
  renderRow,
  onCreateFinish,
}: {
  worktreeId: string;
  depthOffset: number;
  pending: boolean;
  draft: WorktreeDraft | null;
  rows: FlatTreeRow[];
  renderRow: (row: FlatTreeRow) => React.ReactNode;
  onCreateFinish: (name: string) => void;
}) {
  return (
    <div className="flex min-h-full flex-col gap-0.5">
      {pending ? (
        <div
          className="flex items-center gap-1.5 text-muted-foreground"
          style={{
            paddingLeft: `${(depthOffset + 1) * SIDEBAR_ROW_INDENT + 22}px`,
            height: SIDEBAR_FILE_ROW_HEIGHT,
          }}
        >
          <Spinner className="size-4" />
          <span className="text-[11px]">Loading tree…</span>
        </div>
      ) : null}
      {draft && draft.parentPath === '' ? (
        <InlineCreateInput kind={draft.kind} onFinish={onCreateFinish} depth={depthOffset + 1} />
      ) : null}
      <FileTreeWindow rows={rows} renderRow={renderRow} testId={`explorer-rows-${worktreeId}`} />
      {!pending && rows.length === 0 ? (
        <p
          className="flex items-center text-[11px] text-muted-foreground"
          style={{
            paddingLeft: `${(depthOffset + 1) * SIDEBAR_ROW_INDENT + 6}px`,
            height: SIDEBAR_FILE_ROW_HEIGHT,
          }}
        >
          Empty worktree.
        </p>
      ) : null}
    </div>
  );
}
