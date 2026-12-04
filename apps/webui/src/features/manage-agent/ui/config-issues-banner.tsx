import type { AgentCapabilityIssue } from '@harnesys/studio-shared';
import { AlertTriangleIcon } from 'lucide-react';
import type { PackLabel } from '@/entities/tool-catalog';

export function ConfigIssuesBanner({
  issues,
  labels,
}: {
  issues: readonly AgentCapabilityIssue[];
  labels?: Map<string, PackLabel>;
}) {
  if (issues.length === 0) {
    return null;
  }
  return (
    <div
      className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2"
      data-testid="capability-config-issues"
    >
      <p className="flex items-center gap-1.5 font-medium text-destructive text-xs">
        <AlertTriangleIcon className="size-3.5 shrink-0" />
        Configuration invalid
      </p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {issues.map((issue) => (
          <li
            key={`${issue.pack ?? 'packs'}:${issue.reason}`}
            className="wrap-anywhere text-[11px] text-muted-foreground leading-snug"
          >
            <span className="font-mono">
              {issue.pack === null ? 'packs' : (labels?.get(issue.pack)?.title ?? issue.pack)}
            </span>
            : {issue.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}
