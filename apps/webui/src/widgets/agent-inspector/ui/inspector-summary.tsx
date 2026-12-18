import { AwardIcon, FlaskConicalIcon, Settings2Icon } from 'lucide-react';
import { Link } from 'react-router';
import { type Agent, AgentRecordAvatar } from '@/entities/agent';
import type { Thread } from '@/entities/thread';
import {
  openAgentConfigDialog,
  updateAgent,
  updateAgentCapabilities,
} from '@/features/manage-agent';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { studioPath } from '@/shared/config/routes';
import { formatDayTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import { toast } from '@/shared/ui/toast';

interface InspectorSummaryProps {
  agent: Agent;
  thread: Thread | null;
  entries: number;
  streaming: boolean;
  waiting: boolean;
}

interface ThreadStatus {
  tone: StatusDotTone;
  label: string;
}

export function InspectorSummary({
  agent,
  thread,
  entries,
  streaming,
  waiting,
}: InspectorSummaryProps) {
  const timeZone = useOrgTimeZone();
  const status = threadStatus(streaming, waiting, Boolean(thread?.lastError));
  const openSettings = () => {
    void openAgentConfigDialog(agent, agent.orgId).then(async (result) => {
      if (!result || result.deleted) {
        return;
      }
      try {
        await updateAgent(agent.orgId, agent.id, result.fields);
        await updateAgentCapabilities(agent.orgId, agent.id, result.capabilities);
      } catch (error) {
        toast.add({
          title: error instanceof Error ? error.message : 'Could not save agent',
        });
      }
    });
  };
  return (
    <div className="flex flex-col gap-1.5" data-testid="inspector-summary">
      <div className="flex gap-2.5 px-1.5">
        <AgentRecordAvatar agent={agent} className="size-7 rounded-lg text-[10px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate font-medium text-[13px] leading-tight">{agent.name}</p>
            <span className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground leading-4">
              <StatusDot tone={status.tone} label={status.label} />
              {status.label}
            </span>
          </div>
          <p className="truncate text-[11px] text-muted-foreground leading-tight">
            {thread ? thread.title || 'Untitled thread' : agent.role}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title="Evaluate agent in Evals"
          aria-label="Evaluate agent in Evals"
          data-testid="inspector-agent-lab"
          nativeButton={false}
          render={<Link to={studioPath.evalNew(agent.orgId, agent.id)} />}
        >
          <FlaskConicalIcon className="size-3.5 text-muted-foreground" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title="Agent settings"
          aria-label="Agent settings"
          data-testid="inspector-agent-settings"
          onClick={openSettings}
        >
          <Settings2Icon className="size-3.5 text-muted-foreground" />
        </Button>
      </div>
      {thread ? (
        <div className="flex items-center gap-1.5 pl-[38px] font-mono text-[10px] text-muted-foreground/70 tabular-nums">
          <span>
            {entries} {entries === 1 ? 'entry' : 'entries'}
          </span>
          <span className="text-muted-foreground/40">·</span>
          <span>{formatDayTime(thread.updatedAt, timeZone)}</span>
        </div>
      ) : null}
      <Link
        to={studioPath.evalScorecards(agent.orgId, { agentId: agent.id })}
        className="flex items-center gap-1.5 pl-[38px] text-[10px] text-muted-foreground/70 hover:text-foreground"
        data-testid="inspector-agent-scorecards-link"
      >
        <AwardIcon className="size-3 shrink-0" />
        <span>Benchmark scorecards</span>
      </Link>
    </div>
  );
}

function threadStatus(streaming: boolean, waiting: boolean, failed: boolean): ThreadStatus {
  if (waiting) {
    return { tone: 'wait', label: 'Waiting' };
  }
  if (streaming) {
    return { tone: 'live', label: 'Running' };
  }
  if (failed) {
    return { tone: 'danger', label: 'Error' };
  }
  return { tone: 'idle', label: 'Idle' };
}
