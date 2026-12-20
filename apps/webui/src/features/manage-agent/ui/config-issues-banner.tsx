import type { AgentCapabilityIssue } from '@harnesys/studio-shared';
import type { PackLabel } from '@/entities/tool-catalog';
import { ErrorNotice } from '@/shared/ui/error-notice';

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
    <ErrorNotice title="Configuration invalid" testId="capability-config-issues">
      <ul className="flex flex-col gap-0.5">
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
    </ErrorNotice>
  );
}
