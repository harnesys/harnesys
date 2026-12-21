import { useQuery } from '@tanstack/react-query';
import {
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
} from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { type Agent, AgentRecordAvatar, AgentRefAvatar } from '@/entities/agent';
import type { Thread } from '@/entities/thread';
import { getAgentDirectory } from '@/features/desktop-shell';
import { isMacDesktopShell } from '@/features/pwa/model/pwa';
import { cn } from '@/shared/lib/utils';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function AssistantWindowHeader({
  orgId,
  orgName,
  agentId,
  agent,
  threads,
  selectedThread,
  alwaysOnTop,
  onToggleAlwaysOnTop,
  onCreateThread,
  onSelectThread,
  onSelectAgent,
  onOpenInMain,
}: {
  orgId: string;
  orgName: string | null;
  agentId: string;
  agent: Agent | null;
  threads: Thread[];
  selectedThread: Thread | null;
  alwaysOnTop: boolean;
  onToggleAlwaysOnTop: () => void;
  onCreateThread: () => void;
  onSelectThread: (threadId: string) => void;
  onSelectAgent?: (orgId: string, agentId: string) => void;
  onOpenInMain: () => void;
}) {
  const mac = isMacDesktopShell();
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const directoryQuery = useQuery({
    queryKey: ['desktop-agent-window', 'directory'],
    queryFn: getAgentDirectory,
    staleTime: 10_000,
  });
  const directoryOrgs = useMemo(() => {
    const base = (directoryQuery.data?.orgs ?? []).map((entry) => ({
      ...entry,
      agents: [...entry.agents],
    }));
    const hasCurrent = base.some((entry) =>
      entry.orgId === orgId ? entry.agents.some((item) => item.agentId === agentId) : false,
    );
    if (!hasCurrent && agent) {
      const currentAgent = {
        agentId: agent.id,
        name: agent.name,
        role: agent.role,
        color: agent.color,
        avatar: agent.avatar,
        avatarMode: agent.avatarMode,
        avatarEmoji: agent.avatarEmoji,
      };
      const existing = base.find((entry) => entry.orgId === orgId);
      if (existing) {
        existing.agents = [currentAgent, ...existing.agents];
      } else {
        base.unshift({
          orgId,
          name: orgName ?? orgId,
          agents: [currentAgent],
        });
      }
    }
    return base.filter((entry) => entry.agents.length > 0);
  }, [directoryQuery.data, orgId, agentId, agent, orgName]);

  return (
    <header
      className={cn(
        'relative z-10 flex h-11 shrink-0 items-center gap-1 border-b bg-muted/40 pr-2',
        mac ? 'pl-[78px]' : 'pl-3',
      )}
      data-testid="assistant-window-header"
      data-window-drag-region=""
    >
      <div className="flex min-w-0 flex-1 items-center">
        <DropdownMenu
          open={agentMenuOpen}
          onOpenChange={(open) => {
            setAgentMenuOpen(open);
            if (open) {
              void directoryQuery.refetch();
            }
          }}
        >
          <DropdownMenuTrigger
            disabled={!agent}
            title={agent ? [orgName ?? orgId, agent.role].filter(Boolean).join(' · ') : undefined}
            aria-label={agent ? `Agent: ${agent.name}` : 'Agent'}
            className="group/agent flex h-8 min-w-0 max-w-full cursor-pointer appearance-none items-center gap-2 rounded-md border-0 bg-transparent px-1 text-left text-foreground text-inherit outline-none disabled:opacity-50"
            data-testid="assistant-window-agent"
          >
            {agent ? (
              <AgentRecordAvatar agent={agent} size="md" className="size-[22px] text-[9px]" />
            ) : null}
            <span className="min-w-0 truncate font-semibold text-[13px] leading-none tracking-[-0.025em]">
              {agent?.name ?? 'Agent'}
            </span>
            <ChevronDownIcon
              aria-hidden
              className={cn(
                'size-3 shrink-0 text-muted-foreground opacity-70 transition-transform',
                agentMenuOpen && 'rotate-180',
              )}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="bottom"
            sideOffset={8}
            className="max-h-[70vh] min-w-64 overflow-y-auto"
          >
            {directoryOrgs.length === 0 ? (
              <DropdownMenuLabel className="normal-case">
                {directoryQuery.isFetching ? 'Loading agents…' : 'No agents'}
              </DropdownMenuLabel>
            ) : null}
            {directoryOrgs.map((entry, index) => (
              <Fragment key={entry.orgId}>
                {index > 0 ? <DropdownMenuSeparator /> : null}
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="normal-case">{entry.name}</DropdownMenuLabel>
                  {entry.agents.map((item) => {
                    const isActive = entry.orgId === orgId && item.agentId === agentId;
                    return (
                      <DropdownMenuCheckboxItem
                        key={`${entry.orgId}:${item.agentId}`}
                        checked={isActive}
                        onCheckedChange={(checked) => {
                          if (checked && !isActive) {
                            onSelectAgent?.(entry.orgId, item.agentId);
                          }
                        }}
                      >
                        <AgentRefAvatar
                          agentId={item.agentId}
                          name={item.name}
                          color={item.color ?? null}
                          avatar={item.avatar ?? null}
                          mode={item.avatarMode ?? null}
                          emoji={item.avatarEmoji ?? null}
                          size="sm"
                          className="size-4"
                        />
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        {item.role ? (
                          <span className="max-w-24 truncate text-[11px] text-muted-foreground">
                            {item.role}
                          </span>
                        ) : null}
                      </DropdownMenuCheckboxItem>
                    );
                  })}
                </DropdownMenuGroup>
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex min-w-0 shrink items-center gap-1">
        {selectedThread ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex min-w-0 max-w-32 items-center rounded-md px-2 py-1 text-muted-foreground text-xs outline-none hover:bg-muted/60"
              title={selectedThread.title}
              aria-label="Switch thread"
              data-testid="assistant-window-thread"
            >
              <span className="truncate">{selectedThread.title}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="bottom" className="max-w-64">
              <DropdownMenuItem
                className="gap-2"
                data-testid="assistant-window-new-thread"
                onClick={onCreateThread}
              >
                <PlusIcon className="size-3.5" />
                <span className="min-w-0 flex-1 truncate">New chat</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {threads.map((item) => (
                <DropdownMenuItem
                  key={item.id}
                  className="gap-2"
                  onClick={() => onSelectThread(item.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  {item.id === selectedThread.id ? <CheckIcon className="size-3.5" /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <button
          type="button"
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted/60 hover:text-foreground',
            alwaysOnTop && 'bg-muted text-foreground',
          )}
          title={alwaysOnTop ? 'Disable always on top' : 'Always on top'}
          aria-label={alwaysOnTop ? 'Disable always on top' : 'Always on top'}
          aria-pressed={alwaysOnTop}
          data-testid="assistant-window-pin"
          onClick={onToggleAlwaysOnTop}
        >
          {alwaysOnTop ? <PinIcon className="size-4" /> : <PinOffIcon className="size-4" />}
        </button>
        <button
          type="button"
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted/60 hover:text-foreground"
          title="Open in main window"
          aria-label="Open in main window"
          data-testid="assistant-window-open-main"
          onClick={onOpenInMain}
        >
          <ExternalLinkIcon className="size-4" />
        </button>
      </div>
    </header>
  );
}
