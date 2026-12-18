import type { EvalExperimentOrigin } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { BotIcon, ExternalLinkIcon, MessageSquareIcon } from 'lucide-react';
import { Link } from 'react-router';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';

export function EvalOriginBanner({
  orgId,
  origin,
}: {
  orgId: string;
  origin: EvalExperimentOrigin | null;
}) {
  const agentId = origin?.kind === 'agent' ? origin.agentId : null;
  const agentsQuery = useQuery({
    ...orgScopedAgentsQuery(orgId),
    enabled: Boolean(orgId && agentId),
  });
  if (origin?.kind !== 'agent') {
    return null;
  }
  const agent = agentId
    ? (agentsQuery.data?.items.find((item) => item.id === agentId) ?? null)
    : null;
  const agentLabel = agent?.name ?? (agentId ? agentId.slice(0, 8) : 'unknown agent');
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-live/30 bg-live/5 px-3 py-1.5 text-xs"
      data-testid="eval-origin-banner"
    >
      <BotIcon className="size-3.5 shrink-0 text-live" />
      <span>
        Created by agent <span className="font-medium">{agentLabel}</span>
      </span>
      {origin.runId ? (
        <span className="font-mono text-[10px] text-muted-foreground" title={origin.runId}>
          run {origin.runId.slice(0, 8)}…
        </span>
      ) : null}
      <span className="min-w-0 flex-1" />
      {agentId ? (
        <Button
          variant="ghost"
          size="xs"
          nativeButton={false}
          render={<Link to={studioPath.evalNew(orgId, agentId)} />}
          title="Open eval setup for this agent"
        >
          <ExternalLinkIcon />
          Agent
        </Button>
      ) : null}
      {origin.threadId ? (
        <Button
          variant="ghost"
          size="xs"
          nativeButton={false}
          render={<Link to={studioPath.thread(orgId, orgId, origin.threadId)} />}
          title="Open the origin thread"
        >
          <MessageSquareIcon />
          Origin thread
        </Button>
      ) : null}
    </div>
  );
}
