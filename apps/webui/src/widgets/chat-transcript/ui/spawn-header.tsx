import { BotIcon } from 'lucide-react';
import { type Agent, AgentRecordAvatar, type AgentStatus } from '@/entities/agent';
import type { SpawnInfo, SpawnStatus } from '@/entities/session';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { agentFallbackName } from '../model/agent-label';

const STATUS: Record<SpawnStatus, { label: string; className: string; avatar: AgentStatus }> = {
  running: {
    label: 'Running',
    className: 'border-live/30 bg-live/10 text-live',
    avatar: 'running',
  },
  done: {
    label: 'Done',
    className: 'text-muted-foreground',
    avatar: 'idle',
  },
  failed: {
    label: 'Error',
    className: 'border-destructive/30 bg-destructive/10 text-destructive',
    avatar: 'error',
  },
};

export interface SpawnHeaderProps {
  spawn: SpawnInfo;
  agent: Agent | null;
  task?: string;
  entries: number;
}

export function SpawnHeader({ spawn, agent, task, entries }: SpawnHeaderProps) {
  const status = STATUS[spawn.status];
  const name = agent?.name ?? spawn.agentName ?? agentFallbackName(spawn.agentId);
  const taskText = task ?? spawn.taskText;
  const title = headerTitle(taskText) ?? name;
  const updatedAt = spawn.lastSeenAt ?? spawn.spawnedAt;
  const subtitleParts = [name, `${entries} ${entries === 1 ? 'entry' : 'entries'}`];
  if (updatedAt !== undefined) {
    subtitleParts.push(`Updated ${relativeTimeText(updatedAt)}`);
  }
  return (
    <div data-testid="spawn-header">
      <PageHeader
        nowrap
        icon={
          agent ? (
            <AgentRecordAvatar
              agent={agent}
              title={agent.name}
              state={status.avatar}
              animated
              className="size-7 rounded-lg text-[11px]"
            />
          ) : (
            <PageHeaderIcon>
              <BotIcon className="size-4" />
            </PageHeaderIcon>
          )
        }
        title={<span title={taskText ?? name}>{title}</span>}
        badge={
          <span className="flex shrink-0 items-center gap-1.5">
            <Badge
              variant="outline"
              size="sm"
              className={status.className}
              data-testid="spawn-dock-status"
            >
              {status.label}
            </Badge>
            <Badge
              variant="outline"
              size="sm"
              className="text-muted-foreground"
              data-testid="thread-read-only"
            >
              Read-only
            </Badge>
          </span>
        }
        subtitle={subtitleParts.join(' · ')}
      />
    </div>
  );
}

function headerTitle(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const line = raw
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  if (!line) {
    return undefined;
  }
  return line.replace(/\s+/g, ' ');
}
