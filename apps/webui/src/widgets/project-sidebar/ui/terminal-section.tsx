import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SquareTerminalIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useProjects } from '@/entities/project';
import { deskTerminalsKey, useOrgTerminals } from '@/features/desk';
import { useIdeStore, useOpenNewTerminal, useOpenTerminalTab } from '@/features/ide';
import { useOpenHostTerminal } from '@/features/ide/model/open-ide';
import { connectionStatusLabel, connectionStatusTone } from '@/features/manage-hosts/host-status';
import { hostsQuery } from '@/shared/api/hosts';
import {
  deleteOrgTerminal,
  deleteTerminal,
  isHostTerminalError,
  renameOrgTerminal,
  renameTerminal,
  setOrgTerminalArchived,
  setTerminalArchived,
  stopOrgTerminal,
  stopTerminal,
  type TerminalSessionRecord,
} from '@/shared/api/terminals';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { StatusDot } from '@/shared/ui/status-dot';
import { toast } from '@/shared/ui/toast';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { TerminalRow } from './terminal-row';

function showCreateError(error: unknown, openHosts: () => void): void {
  const description = error instanceof Error ? error.message : undefined;
  if (isHostTerminalError(error)) {
    toast.add({
      type: 'error',
      title: 'Failed to create terminal',
      description,
      actionProps: { children: 'Open Hosts', onClick: openHosts },
      data: { onClick: openHosts },
    });
    return;
  }
  toast.add({ type: 'error', title: 'Failed to create terminal', description });
}

function isOrgLevelTerminal(session: TerminalSessionRecord): boolean {
  return session.origin === 'agent' || session.projectId === '';
}

function isTerminalArchived(session: TerminalSessionRecord): boolean {
  return (
    ((session as TerminalSessionRecord & { archivedAt?: string | null }).archivedAt ?? null) !==
    null
  );
}

function TerminalCreateMenuItems({ onCreated }: { onCreated?: () => void }) {
  const orgId = useOrgId() ?? '';
  const openNewTerminal = useOpenNewTerminal();
  const openHostTerminal = useOpenHostTerminal();
  const { openHosts } = useStudioNavigation();
  const projects = useProjects().data ?? [];
  const hosts = (useQuery(hostsQuery(orgId)).data ?? []).flatMap((host) =>
    host.kind === 'ssh' && host.connection !== undefined
      ? [{ id: host.id, name: host.name, connection: host.connection }]
      : [],
  );
  const run = (open: () => Promise<unknown>) => {
    void open().catch((error: unknown) => showCreateError(error, openHosts));
    onCreated?.();
  };
  return (
    <>
      {projects.length === 0 && hosts.length === 0 ? (
        <DropdownMenuItem disabled>Open a shell in one of your sources or hosts.</DropdownMenuItem>
      ) : null}
      {projects.length > 0 ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sources</DropdownMenuLabel>
          {projects.map((project) => (
            <DropdownMenuItem
              key={project.id}
              data-testid={`terminals-create-${project.id}`}
              onClick={() => run(() => openNewTerminal(project.id))}
            >
              <SquareTerminalIcon className="size-3.5" />
              <span className="truncate">{project.name}</span>
              {project.driver === 'ssh' ? (
                <span className="ml-auto flex">
                  <RowChip>SSH</RowChip>
                </span>
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ) : null}
      {projects.length > 0 && hosts.length > 0 ? <DropdownMenuSeparator /> : null}
      {hosts.length > 0 ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel>Hosts</DropdownMenuLabel>
          {hosts.map((host) => (
            <DropdownMenuItem
              key={host.id}
              data-testid={`terminals-create-host-${host.connection.id}`}
              onClick={() => run(() => openHostTerminal(orgId, host.connection.id))}
            >
              <StatusDot
                tone={connectionStatusTone(host.connection.status.state)}
                label={connectionStatusLabel(host.connection.status.state)}
              />
              <span className="truncate">{host.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ) : null}
    </>
  );
}

function TerminalCreateMenu({
  trigger,
  onCreated,
}: {
  trigger: React.ReactElement;
  onCreated?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align="start" className="min-w-48">
        <TerminalCreateMenuItems onCreated={onCreated} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TerminalSectionActions({ onCreated }: { onCreated?: () => void }) {
  return (
    <SectionMenu
      label="Terminal actions"
      contentClassName="min-w-48"
      testId="terminal-section-menu"
    >
      <SectionSearchToggle section="terminal" />
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>New terminal</DropdownMenuLabel>
      </DropdownMenuGroup>
      <TerminalCreateMenuItems onCreated={onCreated} />
    </SectionMenu>
  );
}
export function TerminalSection({
  activeSessionId,
  onSelectDone,
}: {
  activeSessionId: string | null;
  onSelectDone?: () => void;
}) {
  const { openDesk } = useStudioNavigation();
  const openTerminalTab = useOpenTerminalTab();
  const queryClient = useQueryClient();
  const routeOrgId = useOrgId();
  const archiveView = useArchiveView((state) => state.view);
  const archivedView = archiveView === 'archived';
  const sessions = useOrgTerminals(archivedView);
  const rows = sessions
    .filter((session) => matchesArchiveView(archiveView, isTerminalArchived(session)))
    .map((session) => ({
      projectId: session.projectId || routeOrgId || '',
      session,
    }));
  const query = useSectionSearchStore((state) => state.queries.terminal);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const remove = useMutation({
    mutationFn: ({
      projectId,
      sessionId,
      orgLevel,
    }: {
      projectId: string;
      sessionId: string;
      orgLevel: boolean;
    }) => (orgLevel ? deleteOrgTerminal(sessionId) : deleteTerminal(projectId, sessionId)),
    onSuccess: (_void, variables) => {
      useIdeStore.getState().closeByEntity(variables.projectId, 'terminal', variables.sessionId);
      void queryClient.invalidateQueries({ queryKey: deskTerminalsKey });
      if (activeSessionId === variables.sessionId) {
        openDesk();
      }
    },
    onError: (error) => {
      toast.add({
        title: 'Failed to delete terminal',
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });
  const stop = useMutation({
    mutationFn: ({
      projectId,
      sessionId,
      orgLevel,
    }: {
      projectId: string;
      sessionId: string;
      orgLevel: boolean;
    }) => (orgLevel ? stopOrgTerminal(sessionId) : stopTerminal(projectId, sessionId)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: deskTerminalsKey });
    },
    onError: (error) => {
      toast.add({
        title: 'Failed to stop terminal',
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });
  const toggleArchive = useMutation({
    mutationFn: ({
      projectId,
      sessionId,
      orgLevel,
      archived,
    }: {
      projectId: string;
      sessionId: string;
      orgLevel: boolean;
      archived: boolean;
    }) =>
      orgLevel
        ? setOrgTerminalArchived(sessionId, archived)
        : setTerminalArchived(projectId, sessionId, archived),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: deskTerminalsKey });
    },
    onError: (error, variables) => {
      toast.add({
        title: variables.archived ? 'Failed to archive terminal' : 'Failed to restore terminal',
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });
  const rename = useMutation({
    mutationFn: ({
      projectId,
      sessionId,
      orgLevel,
      title,
    }: {
      projectId: string;
      sessionId: string;
      orgLevel: boolean;
      title: string;
    }) =>
      orgLevel ? renameOrgTerminal(sessionId, title) : renameTerminal(projectId, sessionId, title),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: deskTerminalsKey });
    },
    onError: (error) => {
      toast.add({
        title: 'Failed to rename terminal',
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });
  const visibleRows = rows.filter(({ session }) =>
    matchesSectionSearch(query, session.title, session.name),
  );
  let emptyContent: ReactNode = null;
  if (rows.length === 0) {
    if (archivedView) {
      emptyContent = (
        <SidebarEmpty
          title="No archived terminals"
          hint="Archived terminals are kept here."
          icon={SquareTerminalIcon}
          testId="terminals-archived-empty"
        />
      );
    } else {
      emptyContent = (
        <TerminalCreateMenu
          onCreated={onSelectDone}
          trigger={
            <SidebarEmpty
              title="No terminals"
              hint="Open a shell in one of your sources or hosts."
              icon={SquareTerminalIcon}
              actionLabel="New terminal"
              interactive
              testId="terminals-empty"
            />
          }
        />
      );
    }
  }
  return (
    <SidebarCategory testId="terminal-section">
      <SectionSearch
        section="terminal"
        value={query}
        onValueChange={(value) => setQuery('terminal', value)}
        label="Search terminals"
        testId="terminals-search"
      />
      {emptyContent}
      {isSearchableQuery(query) && rows.length > 0 && visibleRows.length === 0 ? (
        <SectionSearchEmpty
          onClear={() => setQuery('terminal', '')}
          testId="terminals-search-empty"
        />
      ) : null}
      {visibleRows.map(({ projectId, session }) => (
        <TerminalRow
          key={session.id}
          session={session}
          selected={activeSessionId === session.id}
          onSelect={() => {
            openTerminalTab(projectId, session.id);
            onSelectDone?.();
          }}
          onStop={() =>
            stop.mutate({
              projectId,
              sessionId: session.id,
              orgLevel: isOrgLevelTerminal(session),
            })
          }
          onDelete={() =>
            remove.mutate({
              projectId,
              sessionId: session.id,
              orgLevel: isOrgLevelTerminal(session),
            })
          }
          onRename={(title) =>
            rename.mutate({
              projectId,
              sessionId: session.id,
              orgLevel: isOrgLevelTerminal(session),
              title,
            })
          }
          archived={archivedView}
          onToggleArchive={() =>
            toggleArchive.mutate({
              projectId,
              sessionId: session.id,
              orgLevel: isOrgLevelTerminal(session),
              archived: !archivedView,
            })
          }
        />
      ))}
    </SidebarCategory>
  );
}
