import { ArchiveIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { SidebarGroupHeader } from './sidebar-group-header';

export function ArchivedSidebarSection({
  count,
  testId,
  nested = false,
  children,
}: {
  count: number;
  testId: string;
  nested?: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  if (count === 0) {
    return null;
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-testid={testId}>
      <SidebarGroupHeader
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        icon={<ArchiveIcon />}
        label="Archived"
        count={count}
        toggleTestId={`${testId}-toggle`}
      />
      {expanded ? (
        <div
          className={cn('relative flex flex-col', nested ? 'ml-[21px] gap-2' : 'gap-0.5')}
          data-testid={`${testId}-list`}
        >
          {nested ? (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 -left-[6px] w-px -translate-x-1/2 bg-border/50"
            />
          ) : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}
