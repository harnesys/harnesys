import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export function SidebarCategory({
  testId,
  fill = false,
  children,
}: {
  testId?: string;
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-2 pb-1', fill && 'min-h-0 flex-1')}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
