import type { Agent } from '@/entities/agent';
import { AgentAvatar, AgentRecordAvatar, initialsFromName } from '@/entities/agent';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';

export function AgentTurnHeading({
  agent,
  name,
  at,
}: {
  agent: Agent | undefined;
  name: string | undefined;
  at: number | undefined;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <div className="mb-2 flex items-center gap-1.5">
      <AgentTurnAvatar agent={agent} name={name} />
      {name ? (
        <span className="truncate font-medium text-muted-foreground text-xs">{name}</span>
      ) : null}
      {at !== undefined ? (
        <span className="text-[11px] text-muted-foreground/70 tabular-nums">
          {formatDayTime(at, timeZone)}
        </span>
      ) : null}
    </div>
  );
}

function AgentTurnAvatar({ agent, name }: { agent: Agent | undefined; name: string | undefined }) {
  if (agent) {
    return (
      <AgentRecordAvatar agent={agent} size="sm" title={agent.name} className="size-5 text-[9px]" />
    );
  }
  if (!name) {
    return null;
  }
  return (
    <AgentAvatar
      initials={initialsFromName(name)}
      color={null}
      title={name}
      size="sm"
      className="size-5 text-[9px]"
    />
  );
}
