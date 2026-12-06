import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ZapIcon } from 'lucide-react';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { type ClientAutomation, toClientAutomation } from '@/entities/automation';
import { deskAutomationsQueryKey, useAutomationsInProjects } from '@/features/desk';
import { useAutomationConfig } from '@/features/manage-automations';
import { restoreOrgAddonTrigger } from '@/shared/api/addon-triggers';
import {
  archivedAutomationsQuery,
  archivedAutomationsQueryKey,
  automationKindsQuery,
} from '@/shared/api/automations';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { Input } from '@/shared/ui/input';
import { automationKindKey, useAutomationsFilter } from '../model/automations-filter.store';
import {
  AutomationsSectionCreateButton,
  useCreateAutomation,
} from './automation-create-picker-dialog';
import { AutomationRow } from './automation-row';
import { AutomationsFilterMenu } from './automations-filter-menu';
import { SidebarEmpty } from './sidebar-empty';

export function AutomationsSectionActions({
  agents,
  onDone,
}: {
  agents: Agent[];
  onDone?: () => void;
}) {
  return (
    <>
      <AutomationsFilterMenu />
      <AutomationsSectionCreateButton agents={agents} onDone={onDone} />
    </>
  );
}

export interface AutomationsSectionProps {
  agents: Agent[];
  onSelectDone: () => void;
}

export function AutomationsSection({ agents, onSelectDone }: AutomationsSectionProps) {
  const orgId = useOrgId() ?? '';
  const automations = useAutomationsInProjects(orgId ? [orgId] : []);
  const hiddenKinds = useAutomationsFilter((state) => state.hiddenKinds);
  const onlyActive = useAutomationsFilter((state) => state.onlyActive);
  const showArchived = useAutomationsFilter((state) => state.showArchived);
  const query = useAutomationsFilter((state) => state.query);
  const setQuery = useAutomationsFilter((state) => state.setQuery);
  const reset = useAutomationsFilter((state) => state.reset);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const archivedResult = useQuery({
    ...archivedAutomationsQuery(orgId),
    enabled: Boolean(orgId) && showArchived,
  });
  const kinds = useQuery({ ...automationKindsQuery(orgId), enabled: Boolean(orgId) });
  const kindByKey = new Map(
    (kinds.data ?? []).map((kind) => [`${kind.integrationId}:${kind.kind}`, kind] as const),
  );
  const { openThread } = useStudioNavigation();
  const configure = useAutomationConfig();
  const createAutomation = useCreateAutomation(agents, onSelectDone);
  const archived = showArchived ? (archivedResult.data ?? []).map(toClientAutomation) : [];
  const rows = [...automations, ...archived];
  const needle = query.trim().toLowerCase();
  const searchActive = needle.length > 0;
  const visible = rows.filter((item) => {
    if (onlyActive && item.status !== 'active') {
      return false;
    }
    if (hiddenKinds.includes(automationKindKey(item))) {
      return false;
    }
    return !searchActive || item.label.toLowerCase().includes(needle);
  });
  const noMatches = visible.length === 0 && rows.length > 0;
  const loadingArchived = rows.length === 0 && showArchived && archivedResult.isPending;
  const clearFilters = () => {
    reset();
    setQuery('');
  };

  const restore = async (item: ClientAutomation) => {
    setError(null);
    try {
      await restoreOrgAddonTrigger(orgId, item.integrationId, item.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: archivedAutomationsQueryKey(orgId) }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-0.5 group-data-[collapsible=icon]:items-center">
      <div className="sticky top-0 z-10 bg-sidebar px-1 pt-0.5 pb-1">
        <Input
          className="min-w-0 flex-1 px-2 text-xs"
          placeholder="Search"
          aria-label="Search automations"
          data-testid="automations-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {error ? (
        <p className="px-2 pb-1 text-[11px] text-destructive" data-testid="automations-error">
          {error}
        </p>
      ) : null}
      {showArchived && archivedResult.isError ? (
        <p className="px-3 py-2 text-[11px] text-destructive">
          {archivedResult.error instanceof Error
            ? archivedResult.error.message
            : 'Archived automations are unavailable.'}
        </p>
      ) : null}
      {visible.map((item) => {
        const kind = kindByKey.get(`${item.integrationId}:${item.kind}`);
        return (
          <AutomationRow
            key={`${item.integrationId}:${item.kind}:${item.id}`}
            automation={item}
            icon={kind?.icon ?? 'zap'}
            color={kind?.color || null}
            selected={false}
            onSelect={() => {
              if (!item.threadId) {
                return;
              }
              openThread(item.projectId, item.threadId);
              onSelectDone();
            }}
            onSettings={() => {
              void configure({
                integrationId: item.integrationId,
                kind: item.kind,
                source: item.source,
                scopeId: orgId,
                agents,
                automation: item,
              });
            }}
            onRestore={() => void restore(item)}
          />
        );
      })}
      {noMatches ? (
        <p className="px-3 py-2 text-[11px] text-muted-foreground">
          {searchActive ? 'No automations match the search.' : 'No automations match the filters.'}
          <button
            type="button"
            className="ml-1 text-sidebar-foreground underline-offset-2 hover:underline"
            onClick={clearFilters}
            data-testid="automations-filter-reset-inline"
          >
            Reset
          </button>
        </p>
      ) : null}
      {loadingArchived ? (
        <p className="px-3 py-2 text-[11px] text-muted-foreground">Loading archived automations…</p>
      ) : null}
      {visible.length === 0 && rows.length === 0 && !loadingArchived ? (
        <SidebarEmpty
          title="No automations yet"
          hint="Schedule recurring work and let an agent run it."
          icon={ZapIcon}
          actionLabel="New automation"
          onAction={createAutomation}
          testId="automations-empty"
        />
      ) : null}
    </div>
  );
}
