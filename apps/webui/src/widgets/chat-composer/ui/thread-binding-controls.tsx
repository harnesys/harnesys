import type { WorkspaceRef } from '@harnesys/contracts';
import {
  ChevronDownIcon,
  FolderGit2Icon,
  FolderIcon,
  GitBranchIcon,
  MonitorIcon,
} from 'lucide-react';
import type { Source } from '@/shared/api/sources';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { GitRepoMenuItems } from '@/widgets/project-sidebar/ui/git-menu';
import { type DirSource, LockedBadge } from './thread-binding-parts';
import { WorkspacePopoverBody } from './thread-workspace-popover';

export const CHIP_TRIGGER_CLASS =
  'inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 text-sm outline-none hover:bg-muted disabled:pointer-events-none disabled:opacity-50';

export function ProfileControl({
  runProfileId,
  profileLocked,
  threadReady,
  disabled,
  profiles,
  onSelect,
}: {
  runProfileId: string | null;
  profileLocked: boolean;
  threadReady: boolean;
  disabled?: boolean;
  profiles: Array<{ id: string; name: string }>;
  onSelect: (profileId: string | null) => void;
}) {
  const active = profiles.find((profile) => profile.id === runProfileId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled || profileLocked || !threadReady}
        className={cn(CHIP_TRIGGER_CLASS, 'max-w-36 shrink-0')}
        aria-label="Execution profile"
        data-testid="thread-binding-profile"
      >
        <MonitorIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{active?.name ?? 'Inherit'}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-52">
        <DropdownMenuRadioGroup
          value={runProfileId ?? ''}
          onValueChange={(value) => onSelect(value === '' ? null : value)}
        >
          <DropdownMenuRadioItem value="">Inherit</DropdownMenuRadioItem>
          {profiles.map((profile) => (
            <DropdownMenuRadioItem key={profile.id} value={profile.id}>
              {profile.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface WorkspaceControlProps {
  orgId: string | null;
  issueWorkspace: boolean;
  issueId: string | null;
  threadReady: boolean;
  chipLabel: string;
  provenanceLabel: string | null;
  gitSource: Source | undefined;
  disabled?: boolean;
  workspaceLocked: boolean;
  directoryOpen: boolean;
  onDirectoryOpenChange: (open: boolean) => void;
  workspaceRef: WorkspaceRef | null;
  dirSources: DirSource[];
  currentValue: string;
  onPatch: (ref: WorkspaceRef | null) => void;
  onOpenIssue: () => void;
}

export function WorkspaceControl(input: WorkspaceControlProps) {
  if (input.issueWorkspace) {
    return (
      <Button
        type="button"
        variant="ghost"
        className={cn(CHIP_TRIGGER_CLASS, 'min-w-0 flex-1 shrink')}
        aria-label="Issue workspace"
        data-testid="thread-binding-directory"
        disabled={input.disabled || !input.threadReady || input.issueId === null}
        onClick={input.onOpenIssue}
      >
        <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-left">{input.chipLabel}</span>
        <span className="shrink-0 text-muted-foreground text-xs">issue</span>
      </Button>
    );
  }
  return (
    <Popover open={input.directoryOpen} onOpenChange={input.onDirectoryOpenChange}>
      <PopoverTrigger
        disabled={input.disabled || input.workspaceLocked || !input.threadReady}
        className={cn(CHIP_TRIGGER_CLASS, 'min-w-0 flex-1')}
        aria-label="Workspace"
        data-testid="thread-binding-directory"
      >
        {input.gitSource ? (
          <FolderGit2Icon className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{input.chipLabel}</span>
        {input.provenanceLabel ? (
          <span className="shrink-0 text-muted-foreground text-xs">{input.provenanceLabel}</span>
        ) : null}
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(24rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] p-2"
      >
        <WorkspacePopoverBody
          orgId={input.orgId}
          workspaceRef={input.workspaceRef}
          dirSources={input.dirSources}
          currentValue={input.currentValue}
          onPatch={input.onPatch}
          onClose={() => input.onDirectoryOpenChange(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

export function BranchControl({
  gitSource,
  profileLocked,
  disabled,
  branchLabel,
}: {
  gitSource: Source | undefined;
  profileLocked: boolean;
  disabled?: boolean;
  branchLabel: string;
}) {
  if (!gitSource) {
    return null;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled || profileLocked}
        className={cn(CHIP_TRIGGER_CLASS, 'max-w-32 shrink-0')}
        aria-label="Source git actions"
        data-testid="thread-binding-branch"
      >
        <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="max-w-40 truncate">{branchLabel}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <GitRepoMenuItems projectId={gitSource.id} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function BindingLockBadge({
  workspaceLocked,
  profileLocked,
  workspaceText,
}: {
  workspaceLocked: boolean;
  profileLocked: boolean;
  workspaceText: string;
}) {
  if (workspaceLocked) {
    return <LockedBadge text={workspaceText} />;
  }
  return profileLocked ? <LockedBadge text="Profile is locked after the first run" /> : null;
}
