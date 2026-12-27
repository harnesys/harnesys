import { useMutation, useQueryClient } from '@tanstack/react-query';
import { SquareTerminalIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { deskTerminalsKey, useOrgTerminals } from '@/features/desk';
import { useIdeStore, useOpenTerminalTab } from '@/features/ide';
import {
  deleteOrgTerminal,
  deleteTerminal,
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
import { toast } from '@/shared/ui/toast';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { TerminalCreateMenu } from './terminal-create-menu';
import { TerminalRow } from './terminal-row';

function isOrgLevelTerminal(session: TerminalSessionRecord): boolean {
  return session.origin === 'agent' || session.projectId === '';
}

function isTerminalArchived(session: TerminalSessionRecord): boolean {
  return (
    ((session as TerminalSessionRecord & { archivedAt?: string | null }).archivedAt ?? null) !==
    null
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
  const archiveView = useArchiveView('terminal');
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
      <div className="flex flex-col gap-0.5">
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
      </div>
    </SidebarCategory>
  );
}
