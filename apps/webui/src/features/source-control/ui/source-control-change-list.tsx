import type { GitFileStatus } from '@harnesys/studio-shared';
import {
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  MoreHorizontalIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { gitStatusColorClass, useGitStatusColors } from '@/shared/lib/git-status-colors';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { RowListSkeleton } from '@/shared/ui/settings-kit';
import { SIDEBAR_SELECTED_ROW } from '@/shared/ui/sidebar-row';
import { type FileEntry, statusLabel } from '../model/source-control';

interface SourceControlChangeListProps {
  files: FileEntry[];
  selectedPaths: Set<string>;
  checkedPaths: Set<string>;
  isLoading?: boolean;
  onSelect: (path: string, event: MouseEvent) => void;
  onToggleChecked: (path: string) => void;
  onToggleAll: (checked: boolean) => void;
  onStage: (paths: string[]) => void;
  onUnstage: (paths: string[]) => void;
  onDiscard: (entries: FileEntry[]) => void;
  onClearSelection: () => void;
}

const COMPACT_CHECKBOX = 'size-3.5 rounded-[3px] [&_[data-slot=checkbox-indicator]>svg]:size-3';

export function SourceControlChangeList({
  files,
  selectedPaths,
  checkedPaths,
  isLoading,
  onSelect,
  onToggleChecked,
  onToggleAll,
  onStage,
  onUnstage,
  onDiscard,
  onClearSelection,
}: SourceControlChangeListProps) {
  if (isLoading) {
    return <RowListSkeleton rows={5} testId="source-control-files-loading" />;
  }
  if (files.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center px-3 py-6 text-center text-muted-foreground text-xs">
        No changes to commit
      </div>
    );
  }
  const allChecked = files.every((file) => checkedPaths.has(file.path));
  const hasStaged = files.some((file) => file.staged);
  const hasUnstaged = files.some((file) => file.unstaged);
  const selectedEntries = files.filter((file) => selectedPaths.has(file.path));
  const discardTargets = selectedEntries.length > 0 ? selectedEntries : files;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 overflow-y-auto py-0.5">
      <div className="flex min-w-0 items-center gap-2 px-2 py-0.5">
        <Checkbox
          checked={allChecked}
          onCheckedChange={(value) => onToggleAll(value === true)}
          aria-label="Include all changes in the commit"
          data-testid="git-commit-select-all"
          className={COMPACT_CHECKBOX}
        />
        <span className="min-w-0 truncate text-[11px] text-sidebar-foreground/80">Select all</span>
        <span className="ml-auto shrink-0 text-[10px] text-muted-foreground tabular-nums">
          {checkedPaths.size} of {files.length}
        </span>
      </div>
      <div className="flex h-6 min-w-0 items-center gap-2 px-2">
        <span className="min-w-0 truncate text-[11px] text-sidebar-foreground/70">Changes</span>
        <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
          {files.length}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {hasUnstaged ? (
            <ButtonRowAction onClick={() => onStage([])}>Stage all</ButtonRowAction>
          ) : null}
          {hasStaged ? (
            <ButtonRowAction onClick={() => onUnstage([])}>Unstage all</ButtonRowAction>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-5 rounded-md text-muted-foreground hover:bg-sidebar-accent"
                  aria-label="More change actions"
                  title="More change actions"
                />
              }
            >
              <MoreHorizontalIcon className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                data-testid="git-clear-selection"
                disabled={selectedPaths.size === 0}
                onClick={onClearSelection}
              >
                <XIcon />
                Clear
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                data-testid="git-revert-selected"
                onClick={() => onDiscard(discardTargets)}
              >
                <Trash2Icon />
                Discard all…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <ul className="flex flex-col">
        {files.map((file) => (
          <FileRow
            key={file.path}
            file={file}
            active={selectedPaths.has(file.path)}
            checked={checkedPaths.has(file.path)}
            onSelect={onSelect}
            onToggleChecked={onToggleChecked}
            onStage={onStage}
            onUnstage={onUnstage}
            onDiscard={onDiscard}
          />
        ))}
      </ul>
    </div>
  );
}

function FileRow({
  file,
  active,
  checked,
  onSelect,
  onToggleChecked,
  onStage,
  onUnstage,
  onDiscard,
}: {
  file: FileEntry;
  active: boolean;
  checked: boolean;
  onSelect: (path: string, event: MouseEvent) => void;
  onToggleChecked: (path: string) => void;
  onStage: (paths: string[]) => void;
  onUnstage: (paths: string[]) => void;
  onDiscard: (entries: FileEntry[]) => void;
}) {
  const { dir, name } = splitPath(file.path);
  return (
    <li
      className={cn(
        'group/row relative flex min-h-7 min-w-0 items-center gap-1.5 pr-1.5 pl-2 transition-colors hover:bg-sidebar-accent/40',
        active && SIDEBAR_SELECTED_ROW,
      )}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={() => onToggleChecked(file.path)}
        aria-label={`Include ${file.path} in the commit`}
        data-testid={`git-commit-check-${file.path}`}
        className={COMPACT_CHECKBOX}
      />
      <button
        type="button"
        onClick={(event) => onSelect(file.path, event)}
        className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <StatusLetter status={file.status} />
        <span className="flex min-w-0 flex-1 items-baseline truncate font-mono text-[12px] leading-4">
          {dir ? <span className="min-w-0 truncate text-muted-foreground">{dir}</span> : null}
          <span className={cn('shrink-0 text-sidebar-foreground/85', !checked && 'opacity-55')}>
            {name}
          </span>
        </span>
      </button>
      <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-sidebar/95 p-0.5 opacity-0 shadow-sm transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        {file.unstaged ? (
          <IconAction
            label={`Stage ${file.path}`}
            onClick={() => onStage([file.path])}
            icon={<ArrowUpFromLineIcon />}
          />
        ) : null}
        {file.staged ? (
          <IconAction
            label={`Unstage ${file.path}`}
            onClick={() => onUnstage([file.path])}
            icon={<ArrowDownToLineIcon />}
          />
        ) : null}
        <IconAction
          label={`Discard ${file.path}`}
          onClick={() => onDiscard([file])}
          icon={<Trash2Icon />}
          destructive
        />
      </div>
    </li>
  );
}

function StatusLetter({ status }: { status: GitFileStatus }) {
  const colors = useGitStatusColors((state) => state.colors);
  return (
    <span
      className={cn(
        'w-3 shrink-0 text-center font-mono font-semibold text-[10px] uppercase',
        gitStatusColorClass(status),
      )}
      style={{ color: colors[status] }}
      title={status}
    >
      {statusLabel(status)}
    </span>
  );
}

function splitPath(path: string): { dir: string; name: string } {
  const index = path.lastIndexOf('/');
  if (index === -1) {
    return { dir: '', name: path };
  }
  return { dir: path.slice(0, index + 1), name: path.slice(index + 1) };
}

function ButtonRowAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="h-5 px-1 text-[10px] text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function IconAction({
  label,
  onClick,
  icon,
  destructive,
}: {
  label: string;
  onClick: () => void;
  icon: ReactNode;
  destructive?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className={cn(
        'size-5 rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground',
        destructive && 'text-destructive hover:bg-destructive/10 hover:text-destructive',
      )}
      onClick={onClick}
      title={label}
      aria-label={label}
    >
      {icon}
    </Button>
  );
}
