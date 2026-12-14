import type { BoardRulePreview, BoardStatus } from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import { CheckIcon, CircleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { ActorAvatar } from '@/entities/actor';
import { cn } from '@/shared/lib/utils';

export function RulePreviewSummary({
  pending,
  error,
  preview,
  issueStatusKey,
  statuses,
  labels,
}: {
  pending: boolean;
  error: boolean;
  preview: BoardRulePreview | undefined;
  issueStatusKey: string;
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
}) {
  if (pending) {
    return <p className="mt-2 text-muted-foreground text-xs">Testing...</p>;
  }
  if (error || !preview) {
    return <p className="mt-2 text-destructive text-xs">Could not run the test.</p>;
  }
  const status = statuses.find((item) => item.key === preview.finalStatusKey);
  const moves = status && preview.finalStatusKey !== issueStatusKey ? status : undefined;
  const labelTitles = (ids: string[]): string =>
    ids.map((id) => labels.find((item) => item.id === id)?.title ?? 'label').join(', ');
  const matched = preview.matchedRuleIds.length;
  return (
    <div
      className="mt-2 space-y-1.5 rounded-md border bg-background p-2.5"
      data-testid="board-rule-preview-result"
    >
      <ResultRow label="Assignee">
        {preview.assignee ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <ActorAvatar actor={preview.assignee} size="xs" />
            {preview.assignee.displayName}
          </span>
        ) : (
          <span className="text-muted-foreground">No one</span>
        )}
      </ResultRow>
      {moves ? <ResultRow label="Moves to">{moves.label}</ResultRow> : null}
      {preview.addLabelIds.length > 0 ? (
        <ResultRow label="Adds label">{labelTitles(preview.addLabelIds)}</ResultRow>
      ) : null}
      {preview.removeLabelIds.length > 0 ? (
        <ResultRow label="Removes label">{labelTitles(preview.removeLabelIds)}</ResultRow>
      ) : null}
      {preview.unassign ? <ResultRow label="Assignee">Cleared</ResultRow> : null}
      {preview.notifications.map((notification, index) => (
        <ResultRow key={`${notification.text}-${index}`} label="Notifies">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span>{notification.text}</span>
            <span className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
              {notification.targets.length === 0
                ? 'No target resolves'
                : notification.targets.map((actor) => actor.displayName).join(', ')}
            </span>
          </span>
        </ResultRow>
      ))}
      <div
        className={cn(
          'flex items-center gap-1.5 border-t pt-1.5 text-muted-foreground',
          matched === 0 && 'text-status-warn',
        )}
      >
        {matched === 0 ? (
          <CircleAlertIcon className="size-3.5 shrink-0" />
        ) : (
          <CheckIcon className="size-3.5 shrink-0" />
        )}
        <span>
          {matched === 0
            ? 'No rule matches this issue.'
            : `${matched} ${matched === 1 ? 'rule' : 'rules'} matched.`}
          {preview.skippedRules.length > 0
            ? ` ${preview.skippedRules.length} skipped (${preview.skippedRules
                .map((rule) => rule.reason)
                .join(', ')}).`
            : ''}
          {preview.stopped ? ' Processing stopped here.' : ''}
        </span>
      </div>
    </div>
  );
}

function ResultRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 text-xs">
      <span className="w-24 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}
