import type { WorkflowAmendment, WorkflowValidationIssue } from '@harnesys/contracts';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { ErrorNotice } from '@/shared/ui/error-notice';
import type { SpecNodeEntry } from '../model/run-amendment-spec';
import type { AmendmentLocks } from '../model/run-amendments';

function issueText(issue: WorkflowValidationIssue): string {
  const path = issue.path.length === 0 ? 'spec' : issue.path.map(String).join('.');
  return `${path}: ${issue.message}`;
}

export function AmendmentHistoryItem({
  amendment,
  current,
}: {
  amendment: WorkflowAmendment;
  current: boolean;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <li
      className="flex min-w-0 flex-col gap-0.5 rounded border p-1.5 text-[11px]"
      data-testid="run-amendment-item"
      data-amendment-id={amendment.id}
      data-current={current ? 'true' : 'false'}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono">{amendment.id.slice(0, 8)}…</span>
        {current ? (
          <span className="rounded bg-primary/10 px-1 text-[10px] text-primary">current</span>
        ) : null}
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">
          {amendment.patch.length} ops
        </span>
      </div>
      <span className="text-muted-foreground">{formatDateTime(amendment.createdAt, timeZone)}</span>
      {amendment.reason === undefined || amendment.reason.length === 0 ? null : (
        <span className="break-words text-muted-foreground">{amendment.reason}</span>
      )}
    </li>
  );
}

export function AmendmentValidationIssues({
  localIssues,
  serverIssues,
}: {
  localIssues: readonly WorkflowValidationIssue[];
  serverIssues: readonly WorkflowValidationIssue[];
}) {
  const issues = [...localIssues, ...serverIssues];
  if (issues.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5" data-testid="run-amendment-error">
      {issues.map((issue, index) => (
        <ErrorNotice
          key={`${issue.code}:${issue.path.join('.')}:${index}`}
          title={issue.severity === 'error' ? 'Validation error' : 'Warning'}
          message={issueText(issue)}
          testId={`run-amendment-issue-${index}`}
        />
      ))}
    </div>
  );
}

export function initialAmendmentSelection(
  entries: readonly SpecNodeEntry[],
  locks: AmendmentLocks,
): string | null {
  const unlocked = entries.find((entry) => !locks.lockedNodeIds.includes(entry.node.id));
  return unlocked?.key ?? entries[0]?.key ?? null;
}
