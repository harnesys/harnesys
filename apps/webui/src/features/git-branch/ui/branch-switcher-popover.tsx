import type { ReactNode } from 'react';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { BranchSwitcherContent } from './branch-switcher-content';

export interface BranchSwitcherPopoverProps {
  sourceId: string;
  worktreeId?: string;
  currentBranch?: string | null;
  initialBranch?: string;
  sourceName?: string;
  onCommit?: () => void;
  onHistory?: () => void;
  className?: string;
  children: ReactNode;
}

export function BranchSwitcherPopover({
  sourceId,
  worktreeId,
  currentBranch,
  initialBranch,
  sourceName,
  onCommit,
  onHistory,
  className,
  children,
}: BranchSwitcherPopoverProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title="Switch branch"
            className={cn(
              'h-7 min-w-0 flex-1 justify-start gap-1.5 px-2 hover:bg-sidebar-accent/60 dark:hover:bg-sidebar-accent/60',
              className,
            )}
          />
        }
      >
        {children}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={6}
        className="flex max-h-(--available-height) w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden p-0"
      >
        <BranchSwitcherContent
          sourceId={sourceId}
          worktreeId={worktreeId}
          currentBranch={currentBranch}
          initialBranch={initialBranch}
          {...(sourceName ? { sourceName } : {})}
          {...(onCommit ? { onCommit } : {})}
          {...(onHistory ? { onHistory } : {})}
          onDone={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
