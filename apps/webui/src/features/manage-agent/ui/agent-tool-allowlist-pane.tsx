import { useQuery } from '@tanstack/react-query';
import { PackageIcon, PlugIcon, SearchIcon, WrenchIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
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
import { Row, RowChip } from '@/shared/ui/capability-rows';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import {
  buildToolAllowlist,
  canToggleTool,
  isToolAllowlistMode,
  materializeInferredGrants,
  missingRequestedToolNames,
  seedToolAllowlist,
  type ToolAllowlistPack,
  type ToolAllowlistRow,
  toggleToolInAllowlist,
  toolAllowlistViewState,
} from '../model/agent-tool-allowlist';
import type { PackAssignmentMap } from '../model/draft-overrides';
import { configIssues } from '../model/draft-overrides';
import { ConfigIssuesBanner } from './config-issues-banner';

export function AgentToolAllowlistPane({
  orgId,
  agentId,
  isDelegate,
  capabilities,
  tools,
  onCapabilitiesChange,
  onChange,
}: {
  orgId: string;
  agentId: string | null;
  isDelegate: boolean;
  capabilities: PackAssignmentMap;
  tools: string[] | null | undefined;
  onCapabilitiesChange: (next: PackAssignmentMap) => void;
  onChange: (next: string[] | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);
  const packsQuery = useQuery({
    ...orgCapabilitiesQuery(orgId),
    enabled: Boolean(orgId),
  });
  const explainQuery = useQuery(orgAgentCapabilitiesQuery(orgId, agentId));
  const viewState = toolAllowlistViewState({
    agentId,
    pending: explainQuery.isPending,
    error: explainQuery.isError,
    hasView: explainQuery.data !== undefined,
  });
  const viewUnavailable = viewState === 'unavailable';
  const canSeed = viewState === 'new' || viewState === 'ready';
  const catalog = (packsQuery.data?.capabilities ?? []).filter(
    (pack) => !(isDelegate && pack.name === 'agents'),
  );
  const groups = buildToolAllowlist({
    catalog,
    capabilities,
    tools,
    view: explainQuery.data,
  });
  const explicit = isToolAllowlistMode(tools);
  const labels = packLabels(catalog.map((pack) => pack.name));
  const issues = configIssues(explainQuery.data);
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
  const editable = explicit && !viewUnavailable;
  const query = search.trim().toLowerCase();
  const visibleGroups = groups
    .map((group) => ({
      group,
      tools: query === '' ? group.tools : group.tools.filter((tool) => matches(tool, query)),
    }))
    .filter((entry) => query === '' || entry.tools.length > 0);
  const chooseTools = () => {
    if (!canSeed) {
      return;
    }
    const view = explainQuery.data;
    const grants = materializeInferredGrants({ catalog, capabilities, view });
    if (grants !== capabilities) {
      onCapabilitiesChange(grants);
    }
    const effective = view
      ? [...new Set([...view.registry.map((entry) => entry.name), ...(view.tools?.granted ?? [])])]
      : undefined;
    onChange(seedToolAllowlist({ catalog, capabilities: grants, effective }));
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
              ? 'Only checked tools can be called. Pack grants stay as they are; unused tools cost tokens and invite wrong calls.'
              : 'Every tool the granted packs and host provide is available. Switch to a selected list to trim it without changing pack grants.'}
          </p>
          {explicit ? (
            <p className="pt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              {tools.length} selected
            </p>
          ) : null}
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
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending || !canSeed}
            data-testid="tool-allowlist-choose"
            onClick={chooseTools}
          >
            Choose tools
          </Button>
        )}
      </div>
      {viewUnavailable ? (
        <div
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-status-warn/40 bg-status-warn/5 px-3 py-2"
          data-testid="tool-allowlist-view-error"
        >
          <div className="min-w-0">
            <p className="font-medium text-status-warn text-xs">Tools view unavailable</p>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Could not load this agent&apos;s capabilities. Choose tools, tool switches and
              unavailable cleanup stay disabled until the view loads.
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
        <div className="flex min-w-0 flex-col gap-1">
          {visibleGroups.map((entry) => (
            <ToolPackCard
              key={entry.group.name}
              group={entry.group}
              tools={entry.tools}
              packTitle={labels.get(entry.group.name)?.title}
              searchActive={query !== ''}
              editable={editable}
              onToggle={(name, enabled) => {
                if (!Array.isArray(tools)) {
                  return;
                }
                onChange(toggleToolInAllowlist(tools, name, enabled));
              }}
            />
          ))}
          {visibleGroups.length === 0 && groups.length > 0 ? (
            <p className="py-6 text-center text-muted-foreground text-sm">No matching tools.</p>
          ) : null}
        </div>
      )}
      <AlertDialog open={confirmAll} onOpenChange={setConfirmAll}>
        <AlertDialogContent size="sm" data-testid="tool-allowlist-use-all-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Use all granted tools?</AlertDialogTitle>
            <AlertDialogDescription>
              This clears the selected tool list. Pack grants stay as they are, so the agent can
              call every tool its current grants and host provide again. Unused tools cost tokens
              and invite wrong calls.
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

function ToolPackCard({
  group,
  tools,
  packTitle,
  searchActive,
  editable,
  onToggle,
}: {
  group: ToolAllowlistPack;
  tools: ToolAllowlistRow[];
  packTitle: string | undefined;
  searchActive: boolean;
  editable: boolean;
  onToggle: (name: string, enabled: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const open = searchActive || expanded;
  let chip = null;
  if (group.misconfigured) {
    chip = <RowChip tone="danger">config invalid</RowChip>;
  } else if (group.runtimeUnavailable) {
    chip = <RowChip tone="warn">host missing</RowChip>;
  } else if (group.ownerDisabled) {
    chip = <RowChip tone="danger">owner off</RowChip>;
  } else if (!group.granted) {
    chip = <RowChip>{group.kind === 'pack' ? 'not granted' : 'unavailable'}</RowChip>;
  }
  return (
    <Row
      testId={
        group.kind === 'pack'
          ? `tool-allowlist-pack-${group.name}`
          : `tool-allowlist-group-${group.name}`
      }
      icon={groupIcon(group)}
      title={groupTitle(group, packTitle)}
      meta={group.kind}
      muted={!group.granted}
      chips={chip}
      summary={`${group.allowed} of ${group.total} tools allowed`}
      onToggle={() => setExpanded((current) => !current)}
      expanded={open}
    >
      <div className="flex flex-col gap-0.5">
        {group.misconfigured && group.configReason ? (
          <p
            className="wrap-anywhere px-1 pb-1 text-[11px] text-destructive leading-snug"
            data-testid={`tool-allowlist-config-invalid-${group.name}`}
          >
            {group.configReason}
          </p>
        ) : null}
        {tools.map((tool) => (
          <ToolAllowlistToolRow
            key={tool.name}
            tool={tool}
            editable={editable && !group.misconfigured}
            onToggle={onToggle}
          />
        ))}
      </div>
    </Row>
  );
}

function groupIcon(group: ToolAllowlistPack) {
  if (group.kind === 'pack') {
    return <PackageIcon />;
  }
  return group.kind === 'host' ? <WrenchIcon /> : <PlugIcon />;
}

function groupTitle(group: ToolAllowlistPack, packTitle: string | undefined): string {
  if (group.kind === 'pack') {
    return packTitle ?? group.name;
  }
  if (group.name === 'host') {
    return 'Host tools';
  }
  if (group.kind === 'mcp') {
    return `MCP · ${group.name.slice('mcp:'.length)}`;
  }
  if (group.kind === 'plugin') {
    return `Plugin · ${group.name.slice('plugin:'.length)}`;
  }
  return group.name;
}

function ToolAllowlistToolRow({
  tool,
  editable,
  onToggle,
}: {
  tool: ToolAllowlistRow;
  editable: boolean;
  onToggle: (name: string, enabled: boolean) => void;
}) {
  return (
    <div
      className="flex items-start gap-2 rounded-md px-1 py-1"
      data-testid={`tool-allowlist-tool-${tool.name}`}
    >
      <Switch
        size="sm"
        checked={tool.checked}
        disabled={!editable || !canToggleTool(tool)}
        onCheckedChange={(value) => onToggle(tool.name, Boolean(value))}
        aria-label={`Tool ${tool.name}`}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <p className="min-w-0 truncate font-mono text-[12px] leading-snug">{tool.name}</p>
          {tool.deferred ? <RowChip tone="info">deferred</RowChip> : null}
          {tool.exempt ? <RowChip tone="accent">core</RowChip> : null}
          {tool.requested && !tool.checked ? <RowChip tone="warn">requested</RowChip> : null}
          {tool.locked && !tool.exempt && !tool.requested ? (
            <RowChip tone="danger">locked</RowChip>
          ) : null}
        </div>
        <p className="line-clamp-2 text-[11px] text-muted-foreground leading-snug">
          {tool.reason ?? tool.description}
        </p>
      </div>
    </div>
  );
}

function matches(tool: ToolAllowlistRow, query: string): boolean {
  return tool.name.toLowerCase().includes(query) || tool.description.toLowerCase().includes(query);
}
