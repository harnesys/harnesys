import { useQuery } from '@tanstack/react-query';
import { orgAddonTriggerFiresQuery } from '@/shared/api/addon-trigger-fires';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';

const OUTCOME_INK: Record<string, string> = {
  fired: 'text-live',
  queued: 'text-live',
  notified: 'text-live',
  'script-running': 'text-live',
  'script-only': 'text-muted-foreground',
  busy: 'text-muted-foreground',
  suppressed: 'text-muted-foreground',
  failed: 'text-destructive',
};

export function fireOutcomeInk(outcome: string | null): string {
  if (outcome === null) {
    return 'text-muted-foreground';
  }
  return OUTCOME_INK[outcome] ?? 'text-muted-foreground';
}

/** Fire journal tail for a trigger instance; legacy rows carry a NULL outcome. */
export function TriggerFiresList({
  orgId,
  addonId,
  instanceId,
}: {
  orgId: string;
  addonId: string;
  instanceId: string;
}) {
  const fires = useQuery(orgAddonTriggerFiresQuery(orgId, addonId, instanceId));
  const items = fires.data?.items ?? [];
  if (items.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5" data-testid="trigger-fires">
      <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        Recent fires
      </p>
      {items.map((fire) => (
        <div
          key={fire.runKey}
          className="flex items-center gap-2 text-xs"
          data-testid={`trigger-fire-${fire.runKey}`}
        >
          <Badge variant="outline" className={fireOutcomeInk(fire.outcome)}>
            {fire.outcome ?? '—'}
          </Badge>
          {fire.reason ? (
            <span className="min-w-0 truncate text-muted-foreground" title={fire.reason}>
              {fire.reason}
            </span>
          ) : null}
          {fire.runId ? (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              {fire.runId.slice(0, 8)}
            </span>
          ) : null}
          <span className="ml-auto shrink-0 text-muted-foreground">
            {relativeTimeText(fire.firedAt)}
          </span>
        </div>
      ))}
    </div>
  );
}
