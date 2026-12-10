import type { IssueReason } from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { type ReasonSeverity, reasonSeverity } from '../model/issue-reasons';

const SEVERITY_CLASS: Record<ReasonSeverity, string> = {
  success: 'bg-status-ok/10 text-status-ok',
  warning: 'bg-status-warn/10 text-status-warn',
  attention: 'bg-destructive/10 text-destructive',
  active: 'bg-live/10 text-live',
  neutral: 'bg-muted text-muted-foreground',
};

export function IssueReasonBadge({ reason }: { reason: IssueReason | null }) {
  if (!reason) {
    return null;
  }
  const badge = (
    <Badge
      variant="outline"
      className={`rounded-md border-none px-1.5 py-0 font-mono text-[10px] ${SEVERITY_CLASS[reasonSeverity(reason.code)]}`}
      data-testid={`issue-reason-${reason.code}`}
    >
      {reason.code}
    </Badge>
  );
  if (!reason.detail) {
    return badge;
  }
  return (
    <Tooltip>
      <TooltipTrigger render={badge} />
      <TooltipContent className="max-w-60 text-left">{reason.detail}</TooltipContent>
    </Tooltip>
  );
}
