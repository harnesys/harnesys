import type { GitFileStatus } from '@harnesys/studio-shared';
import {
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  MoreHorizontalIcon,
  Trash2Icon,
} from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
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
import { type FileEntry, type FileGroups, statusColor, statusLabel } from '../model/source-control';

interface SourceControlChangeListProps {
  groups: FileGroups;
  selectedPaths: Set<string>;
  checkedPaths: Set<string>;
  isLoading?: boolean;
  onSelect: (path: string, event: MouseEvent) => void;
  onToggleChecked: (path: string) => void;
  onToggleAll: (checked: boolean) => void;
  onStage: (paths: string[]) => void;
  onUnstage: (paths: string[]) => void;
  onDiscard: (entries: FileEntry[]) => void;
}

const COMPACT_CHECKBOX = 'size-3.5 rounded-[3px] [&_[data-slot=checkbox-indicator]>svg]:size-3';

export function SourceControlChangeList({
  groups,
  selectedPaths,
  checkedPaths,
  isLoading,
  onSelect,
  onToggleChecked,
  onToggleAll,
  onStage,
  onUnstage,
  onDiscard,
}: SourceControlChangeListProps) {
  if (isLoading) {
    return <RowListSkeleton rows={5} testId="source-control-files-loading" />;
  }
  if (groups.files.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center px-3 py-6 text-center text-muted-foreground text-xs">
        No changes to commit
      </div>
    );
  }
  const allChecked = groups.files.every((file) => checkedPaths.has(file.path));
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
          {checkedPaths.size} of {groups.files.length}
        </span>
      </div>
      {groups.staged.length > 0 ? (
        <FileGroup
          label="Staged"
          staged
          files={groups.staged}
          selectedPaths={selectedPaths}
          checkedPaths={checkedPaths}
          onSelect={onSelect}
          onToggleChecked={onToggleChecked}
          action={<ButtonRowAction onClick={() => onUnstage([])}>Unstage all</ButtonRowAction>}
          onStage={onStage}
          onUnstage={onUnstage}
          onDiscard={onDiscard}
        />
      ) : null}
      {groups.unstaged.length > 0 ? (
        <FileGroup
          label="Changes"
          staged={false}
          files={groups.unstaged}
          selectedPaths={selectedPaths}
          checkedPaths={checkedPaths}
          onSelect={onSelect}
          onToggleChecked={onToggleChecked}
          action={
            <div className="flex items-center gap-0.5">
              <ButtonRowAction onClick={() => onStage([])}>Stage all</ButtonRowAction>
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
                    variant="destructive"
                    onClick={() => onDiscard(groups.unstaged)}
                  >
                    <Trash2Icon />
                    Discard all…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          }
          onStage={onStage}
          onUnstage={onUnstage}
          onDiscard={onDiscard}
        />
      ) : null}
    </div>
  );
}

function FileGroup({
  label,
  staged,
  files,
  selectedPaths,
  checkedPaths,
  action,
  onSelect,
  onToggleChecked,
  onStage,
  onUnstage,
  onDiscard,
}: {
  label: string;
  staged: boolean;
  files: FileEntry[];
  selectedPaths: Set<string>;
  checkedPaths: Set<string>;
  action: ReactNode;
  onSelect: (path: string, event: MouseEvent) => void;
  onToggleChecked: (path: string) => void;
  onStage: (paths: string[]) => void;
  onUnstage: (paths: string[]) => void;
  onDiscard: (entries: FileEntry[]) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex h-6 min-w-0 items-center gap-2 px-2">
        <span className="min-w-0 truncate text-[11px] text-sidebar-foreground/70">{label}</span>
        <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
          {files.length}
        </span>
        <div className="ml-auto shrink-0">{action}</div>
      </div>
      <ul className="flex flex-col">
        {files.map((file) => (
          <FileRow
            key={file.path}
            file={file}
            staged={staged}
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
  staged,
  active,
  checked,
  onSelect,
  onToggleChecked,
  onStage,
  onUnstage,
  onDiscard,
}: {
  file: FileEntry;
  staged: boolean;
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
        active && 'bg-sidebar-accent/55',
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
        {staged ? (
          <IconAction
            label={`Unstage ${file.path}`}
            onClick={() => onUnstage([file.path])}
            icon={<ArrowDownToLineIcon />}
          />
        ) : (
          <IconAction
            label={`Stage ${file.path}`}
            onClick={() => onStage([file.path])}
            icon={<ArrowUpFromLineIcon />}
          />
        )}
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
  return (
    <span
      className={cn(
        'w-3 shrink-0 text-center font-mono font-semibold text-[10px] uppercase',
        statusColor(status),
      )}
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
