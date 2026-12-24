import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { SidebarGroupHeader } from './sidebar-group-header';

export function SidebarGroup({
  testId,
  bodyTestId,
  fill = false,
  expanded,
  onToggle,
  icon,
  label,
  count,
  unread = false,
  meta,
  toggleTestId,
  actions,
  children,
}: {
  testId?: string;
  bodyTestId?: string;
  fill?: boolean;
  expanded: boolean;
  onToggle: () => void;
  icon?: ReactNode;
  label: ReactNode;
  count?: number;
  unread?: boolean;
  meta?: ReactNode;
  toggleTestId?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-0.5', fill && 'min-h-0 flex-1')}
      data-testid={testId}
    >
      <SidebarGroupHeader
        expanded={expanded}
        onToggle={onToggle}
        icon={icon}
        label={label}
        count={count}
        unread={unread}
        meta={meta}
        toggleTestId={toggleTestId}
        actions={actions}
      />
      {expanded ? (
        <div
          className={cn('flex flex-col gap-0.5', fill && 'flex min-h-0 flex-1 flex-col')}
          data-testid={bodyTestId}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
