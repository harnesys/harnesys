import { CircleAlertIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatFullDate } from '@/shared/lib/format-clock';

export function IssueBlockedNotice({
  issueId,
  blockedReason,
  retryAt,
}: {
  issueId: string;
  blockedReason: string;
  retryAt: string | null;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <div
      className="flex items-start gap-1.5 rounded-md border border-destructive/35 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
      data-testid={`issue-blocked-${issueId}`}
    >
      <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 break-words">
        {blockedReason}
        {retryAt ? ` · retry ${formatFullDate(retryAt, timeZone)}` : ''}
      </span>
    </div>
  );
}
