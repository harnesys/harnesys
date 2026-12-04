import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export function FactRow({
  label,
  children,
  mono,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex min-h-6 items-baseline justify-between gap-3 px-1.5 text-[11px] leading-5">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span
        className={cn(
          'min-w-0 truncate text-right',
          mono ? 'font-mono text-[10px] text-foreground/80 tabular-nums' : 'font-medium',
        )}
      >
        {children}
      </span>
    </div>
  );
}
