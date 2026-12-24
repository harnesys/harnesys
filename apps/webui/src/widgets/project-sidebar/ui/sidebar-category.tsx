import type { ReactNode } from 'react';

export function SidebarCategory({ testId, children }: { testId?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 pb-1" data-testid={testId}>
      {children}
    </div>
  );
}
