import { useQuery } from '@tanstack/react-query';
import type { PermissionMap } from 'harnesys';
import { SearchIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useAgentStore } from '@/entities/agent';
import { packLabels } from '@/entities/tool-catalog';
import { orgAgentCapabilitiesQuery, orgCapabilitiesQuery } from '@/shared/api/org-capabilities';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import { RowList } from '@/shared/ui/capability-rows';
import { Input } from '@/shared/ui/input';
import {
  setToolActionPolicy,
  setToolPolicy,
  toolDefaultGateOf,
  toolEffectiveGate,
} from '../model/agent-tool-actions';
import {
  buildToolAllowlist,
  isToolAllowlistMode,
  missingRequestedToolNames,
  type ToolAllowlistRow,
  toolAllowlistViewState,
} from '../model/agent-tool-allowlist';
import { checkedToolNames, setToolCallable } from '../model/agent-tool-selection';
import type { AgentToolsDraft } from '../model/agent-tools-payload';
import { configIssues, type PackAssignmentMap } from '../model/draft-overrides';
import { ToolSourceGroup } from './agent-tool-source-group';
import { ConfigIssuesBanner } from './config-issues-banner';

export function AgentToolsPane({
  orgId,
  agentId,
  isDelegate,
  capabilities,
  permissions,
  tools,
  onCapabilitiesChange,
  onPermissionsChange,
  selfAdministrationEnabled,
  onSelfAdministrationEnabledChange,
  onChange,
}: {
  orgId: string;
  agentId: string | null;
  isDelegate: boolean;
  capabilities: PackAssignmentMap;
  permissions: PermissionMap | null | undefined;
  tools: AgentToolsDraft;
  onCapabilitiesChange: (next: PackAssignmentMap) => void;
  onPermissionsChange: (next: PermissionMap) => void;
  selfAdministrationEnabled: boolean;
  onSelfAdministrationEnabledChange: (next: boolean) => void;
  onChange: (next: AgentToolsDraft) => void;
}) {
  const [search, setSearch] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);
  const packsQuery = useQuery({
    ...orgCapabilitiesQuery(orgId),
    enabled: Boolean(orgId),
  });
  const explainQuery = useQuery(orgAgentCapabilitiesQuery(orgId, agentId));
  const saved = useAgentStore((state) => (agentId ? state.byId(agentId) : null))?.capabilities;
  const viewState = toolAllowlistViewState({
    agentId,
    pending: explainQuery.isPending,
    error: explainQuery.isError,
    hasView: explainQuery.data !== undefined,
  });
  const catalog = (packsQuery.data?.capabilities ?? []).filter(
    (pack) => !(isDelegate && pack.name === 'agents'),
  );
  const groups = buildToolAllowlist({
    catalog,
    capabilities,
    tools,
    view: explainQuery.data,
  });
  const catalogByName = new Map(catalog.map((pack) => [pack.name, pack]));
  const shellTool = catalog.flatMap((pack) => pack.tools).find((tool) => tool.name === 'shell');
  const shellGate = toolEffectiveGate({
    toolName: 'shell',
    permissions,
    defaultGate: shellTool === undefined ? 'allow' : toolDefaultGateOf(shellTool),
  });
  const explicit = isToolAllowlistMode(tools);
  const labels = packLabels(catalog.map((pack) => pack.name));
  const issues = configIssues(explainQuery.data);
  const viewUnavailable = viewState === 'unavailable';
  const missing =
    explicit && !viewUnavailable
      ? missingRequestedToolNames({
          requested: tools,
          groups,
          catalog,
          view: explainQuery.data,
        })
      : [];
  const pending = packsQuery.isPending || viewState === 'pending';
  const available = groups.reduce((sum, group) => sum + group.allowed, 0);
  const total = groups.reduce((sum, group) => sum + group.total, 0);
  const query = search.trim().toLowerCase();
  const visibleGroups = groups
    .map((group) => ({
      group,
      tools: query === '' ? group.tools : group.tools.filter((tool) => matches(tool, query)),
    }))
    .filter((entry) => query === '' || entry.tools.length > 0);
  const toggleTool = (row: ToolAllowlistRow, groupName: string, on: boolean) => {
    const next = setToolCallable({
      row,
      group: groupName,
      on,
      tools,
      capabilities,
      catalog,
      view: explainQuery.data,
      checked: checkedToolNames(groups),
    });
    if (next.capabilities !== capabilities) {
      onCapabilitiesChange(next.capabilities);
    }
    onChange(next.tools);
  };
  const removeMissing = () => {
    const drop = new Set(missing);
    onChange((tools ?? []).filter((name) => !drop.has(name)));
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        className="flex flex-wrap items-start justify-between gap-2 rounded-lg border px-3 py-2.5"
        data-testid="tool-allowlist-mode"
      >
        <div className="min-w-0">
          <p className="font-medium text-sm">{explicit ? 'Selected tools' : 'All granted tools'}</p>
          <p className="max-w-prose text-muted-foreground text-xs leading-snug">
            {explicit
              ? 'Only tools switched on below can be called. Tools added by pack upgrades stay off until you switch them on.'
              : 'Every tool from the granted packs, host and connected servers is available. Switch a tool off to move to a selected list.'}
          </p>
          <p className="pt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
            {`${available} of ${total} tools on`}
          </p>
        </div>
        {explicit ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="tool-allowlist-use-all"
            onClick={() => setConfirmAll(true)}
          >
            Use all tools
          </Button>
        ) : null}
      </div>
      {viewState === 'new' ? (
        <p className="rounded-md border border-dashed px-2 py-1.5 text-muted-foreground text-xs leading-snug">
          Save the agent once to see host, MCP and plugin tools and the status of every tool.
        </p>
      ) : null}
      {viewUnavailable ? (
        <div
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-status-warn/40 bg-status-warn/5 px-3 py-2"
          data-testid="tool-allowlist-view-error"
        >
          <div className="min-w-0">
            <p className="font-medium text-status-warn text-xs">Tools view unavailable</p>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Could not load this agent&apos;s capabilities. Tool statuses and cleanup stay disabled
              until the view loads.
            </p>
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={explainQuery.isFetching}
            onClick={() => void explainQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      <ConfigIssuesBanner issues={issues} labels={labels} />
      {!pending && missing.length > 0 ? (
        <div
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-status-warn/40 bg-status-warn/5 px-3 py-2"
          data-testid="tool-allowlist-missing"
        >
          <div className="min-w-0">
            <p className="font-medium text-status-warn text-xs">Requested tools unavailable</p>
            <p className="wrap-anywhere font-mono text-[11px] text-muted-foreground leading-snug">
              {missing.join(', ')}
            </p>
            <p className="text-[11px] text-muted-foreground leading-snug">
              They stay requested but cannot be called. Only unknown names and unavailable pack,
              host or MCP tools are listed; valid host and MCP tools stay selected.
            </p>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={removeMissing}>
            Remove unavailable
          </Button>
        </div>
      ) : null}
      <div className="relative min-w-0">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pr-8 pl-8 font-mono text-sm"
          placeholder="Search tools"
          aria-label="Search tools"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          data-testid="tool-allowlist-search"
        />
        {search ? (
          <button
            type="button"
            aria-label="Clear search"
            className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            onClick={() => setSearch('')}
          >
            <XIcon className="size-3.5" />
          </button>
        ) : null}
      </div>
      {pending ? (
        <p className="py-6 text-center text-muted-foreground text-sm">Loading tools…</p>
      ) : null}
      {!pending && groups.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground text-sm">No tools available.</p>
      ) : null}
      {pending ? null : (
        <RowList>
          {visibleGroups.map((entry) => (
            <ToolSourceGroup
              key={entry.group.name}
              group={entry.group}
              tools={entry.tools}
              pack={catalogByName.get(entry.group.name)}
              packTitle={labels.get(entry.group.name)?.title}
              searchActive={query !== ''}
              editable={!viewUnavailable}
              permissions={permissions}
              selfAdministrationEnabled={selfAdministrationEnabled}
              onSelfAdministrationEnabledChange={onSelfAdministrationEnabledChange}
              packControls={{
                capabilities,
                saved: saved ?? {},
                shellGate,
                onCapabilitiesChange,
              }}
              onToggle={(tool, on) => toggleTool(tool, entry.group.name, on)}
              onToolPolicyChange={(toolName, gate) =>
                onPermissionsChange(setToolPolicy(permissions, toolName, gate))
              }
              onActionPolicyChange={(toolName, action, gate) =>
                onPermissionsChange(setToolActionPolicy(permissions, toolName, action, gate))
              }
            />
          ))}
          {visibleGroups.length === 0 && groups.length > 0 ? (
            <p className="py-6 text-center text-muted-foreground text-sm">No matching tools.</p>
          ) : null}
        </RowList>
      )}
      <AlertDialog open={confirmAll} onOpenChange={setConfirmAll}>
        <AlertDialogContent size="sm" data-testid="tool-allowlist-use-all-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Use all granted tools?</AlertDialogTitle>
            <AlertDialogDescription>
              This clears the selected tool list. Pack grants stay as they are, so the agent can
              call every tool its grants and host provide again, including tools added by future
              pack upgrades.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmAll(false);
                onChange(null);
              }}
            >
              Use all tools
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function matches(tool: ToolAllowlistRow, query: string): boolean {
  return tool.name.toLowerCase().includes(query) || tool.description.toLowerCase().includes(query);
}
