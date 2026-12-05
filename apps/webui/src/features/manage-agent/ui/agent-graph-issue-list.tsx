import type { Diagnostic } from 'harnesys';
import { CircleAlertIcon, TriangleAlertIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';

export function IssueList({ issues, className }: { issues: Diagnostic[]; className?: string }) {
  if (issues.length === 0) {
    return null;
  }
  return (
    <ul className={cn('flex flex-col gap-1', className)} data-testid="graph-issue-list">
      {issues.map((issue) => (
        <li
          key={`${issue.code}:${issue.path ?? ''}:${issue.message}`}
          className={cn(
            'flex items-start gap-1.5 text-[11px] leading-snug',
            issue.severity === 'error' ? 'text-destructive' : 'text-amber-400',
          )}
        >
          {issue.severity === 'error' ? (
            <CircleAlertIcon className="mt-px size-3 shrink-0" />
          ) : (
            <TriangleAlertIcon className="mt-px size-3 shrink-0" />
          )}
          <span>{issue.message}</span>
        </li>
      ))}
    </ul>
  );
}
