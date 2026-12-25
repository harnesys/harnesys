import type { PackCatalogEntry } from '@harnesys/contracts';
import type { PermissionGate, PermissionMap, ToolExposure } from 'harnesys';
import { PackageIcon, PlugIcon, WrenchIcon, ZapIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Row, RowChip, RowSection } from '@/shared/ui/capability-rows';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { toolActionPolicyRows } from '../model/agent-tool-actions';
import type {
  ToolAllowlistGroupKind,
  ToolAllowlistPack,
  ToolAllowlistRow,
} from '../model/agent-tool-allowlist';
import {
  overrideOfAssignment,
  type PackAssignmentMap,
  setSourceGrant,
  setToolExposure,
} from '../model/draft-overrides';
import { PackSettingsFields, packHasSettings } from './pack-settings';

export interface PackControls {
  capabilities: PackAssignmentMap;
  saved: PackAssignmentMap;
  processGate: PermissionGate;
  onCapabilitiesChange: (next: PackAssignmentMap) => void;
}

export function ToolSourceGroup({
  group,
  tools,
  pack,
  packTitle,
  searchActive,
  editable,
  permissions,
  selfAdministrationEnabled,
  onSelfAdministrationEnabledChange,
  packControls,
  onToggle,
  onActionPolicyChange,
}: {
  group: ToolAllowlistPack;
  tools: ToolAllowlistRow[];
  pack: PackCatalogEntry | undefined;
  packTitle: string | undefined;
  searchActive: boolean;
  editable: boolean;
  permissions: PermissionMap | null | undefined;
  selfAdministrationEnabled: boolean;
  onSelfAdministrationEnabledChange: (next: boolean) => void;
  packControls: PackControls;
  onToggle: (tool: ToolAllowlistRow, on: boolean) => void;
  onActionPolicyChange: (toolName: string, action: string, gate: PermissionGate) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const open = searchActive || expanded;
  const settingsAvailable =
    pack !== undefined &&
    group.granted &&
    !group.misconfigured &&
    packHasSettings(pack.name, pack.hasSettings);
  return (
    <Row
      testId={`tool-group-${group.name}`}
      icon={groupIcon(group.kind)}
      title={groupTitle(group, packTitle)}
      meta={group.kind}
      muted={!group.granted}
      chips={groupChip(group)}
      summary={`${group.allowed} of ${group.total} tools on`}
      onToggle={() => setExpanded((current) => !current)}
      expanded={open}
      actions={
        pack ? (
          <Switch
            size="sm"
            checked={group.granted}
            disabled={group.misconfigured}
            onCheckedChange={(next) =>
              packControls.onCapabilitiesChange(
                setSourceGrant(
                  packControls.capabilities,
                  group.name,
                  Boolean(next),
                  packControls.saved,
                ),
              )
            }
            aria-label={`Pack ${packTitle ?? group.name}`}
          />
        ) : undefined
      }
      alwaysShowActions={pack !== undefined}
    >
      {group.misconfigured && group.configReason ? (
        <p
          className="wrap-anywhere px-1 pb-1 text-[11px] text-destructive leading-snug"
          data-testid={`tool-group-config-invalid-${group.name}`}
        >
          {group.configReason}
        </p>
      ) : null}
      {settingsAvailable ? (
        <RowSection label="Settings">
          <PackSettingsFields
            packName={group.name}
            config={{ spec: overrideOfAssignment(packControls.capabilities[group.name]).spec }}
            processGate={packControls.processGate}
            selfAdministrationEnabled={selfAdministrationEnabled}
            onSelfAdministrationEnabledChange={onSelfAdministrationEnabledChange}
            onChange={(next) =>
              packControls.onCapabilitiesChange({
                ...packControls.capabilities,
                [group.name]: {
                  ...overrideOfAssignment(packControls.capabilities[group.name]),
                  spec: next.spec,
                },
              })
            }
          />
        </RowSection>
      ) : null}
      <RowSection label="Tools" count={group.tools.length}>
        {tools.map((tool) => (
          <ToolRow
            key={tool.name}
            tool={tool}
            group={group}
            editable={editable}
            permissions={permissions}
            onToggle={onToggle}
            onExposure={(exposure) =>
              packControls.onCapabilitiesChange(
                setToolExposure(packControls.capabilities, group.name, tool.name, exposure),
              )
            }
            onActionPolicyChange={(action, gate) => onActionPolicyChange(tool.name, action, gate)}
          />
        ))}
      </RowSection>
    </Row>
  );
}

function ToolRow({
  tool,
  group,
  editable,
  permissions,
  onToggle,
  onExposure,
  onActionPolicyChange,
}: {
  tool: ToolAllowlistRow;
  group: ToolAllowlistPack;
  editable: boolean;
  permissions: PermissionMap | null | undefined;
  onToggle: (tool: ToolAllowlistRow, on: boolean) => void;
  onExposure: (exposure: ToolExposure) => void;
  onActionPolicyChange: (action: string, gate: PermissionGate) => void;
}) {
  const exposureEditable =
    group.kind === 'pack' && group.granted && !group.misconfigured && editable;
  const actionsEditable =
    editable && group.granted && !group.misconfigured && (!tool.locked || tool.exempt);
  const [draftAction, setDraftAction] = useState('');
  const actionRows = toolActionPolicyRows({
    toolName: tool.name,
    actions: tool.actions,
    permissions,
    dynamic: tool.dynamicActions,
  });
  const addAction = () => {
    const name = draftAction.trim();
    if (!actionsEditable || name === '') {
      return;
    }
    onActionPolicyChange(name, 'ask');
    setDraftAction('');
  };
  return (
    <div className="rounded-md px-1 py-1" data-testid={`tool-allowlist-tool-${tool.name}`}>
      <div className="flex min-w-0 items-center gap-2">
        <Switch
          size="sm"
          checked={tool.checked}
          disabled={!editable || tool.locked}
          onCheckedChange={(value) => onToggle(tool, Boolean(value))}
          aria-label={`Tool ${tool.name}`}
        />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <p className="min-w-0 truncate font-mono text-[12px] leading-snug">{tool.name}</p>
          {tool.exempt ? <RowChip tone="accent">core</RowChip> : null}
          {tool.requested && !tool.checked ? <RowChip tone="warn">requested</RowChip> : null}
          {tool.locked && !tool.exempt && !tool.requested ? (
            <RowChip tone="danger">locked</RowChip>
          ) : null}
          {exposureEditable && !tool.locked ? (
            <button
              type="button"
              aria-pressed={tool.exposure === 'deferred'}
              aria-label={`Deferred tool ${tool.name}`}
              className={cn(
                'ml-auto flex shrink-0 cursor-pointer items-center gap-1 rounded px-1 font-mono text-[9px] leading-4 tracking-wide transition-colors',
                tool.exposure === 'deferred'
                  ? 'bg-status-info/15 text-status-info'
                  : 'bg-muted text-muted-foreground hover:bg-muted/70',
              )}
              onClick={() => onExposure(tool.exposure === 'deferred' ? 'direct' : 'deferred')}
            >
              {tool.exposure === 'deferred' ? 'Deferred On' : 'Deferred Off'}
            </button>
          ) : null}
          {!exposureEditable ? (
            <span
              className={cn(
                'ml-auto flex shrink-0 items-center gap-1 rounded px-1 font-mono text-[9px] leading-4 tracking-wide',
                tool.deferred
                  ? 'bg-status-info/15 text-status-info'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {tool.deferred ? 'Deferred On' : 'Deferred Off'}
            </span>
          ) : null}
        </div>
      </div>
      <p className="line-clamp-2 pl-8 text-[11px] text-muted-foreground leading-snug">
        {tool.reason ?? tool.description}
      </p>
      {actionRows.length > 0 || tool.dynamicActions ? (
        <div className="mt-1 flex flex-col gap-0.5 pl-8" data-testid={`tool-actions-${tool.name}`}>
          <p className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Actions
          </p>
          {actionRows.length === 0 && tool.dynamicActions ? (
            <p className="text-[11px] text-muted-foreground leading-snug">
              No explicit action policies. Add an action name to gate it.
            </p>
          ) : null}
          {actionRows.map((action) => (
            <div
              key={action.name}
              className="flex min-w-0 flex-wrap items-center gap-2"
              data-testid={`tool-action-${tool.name}-${action.name}`}
              data-policy={action.derived ? 'derived' : 'explicit'}
            >
              <span className="flex min-w-0 flex-1 items-center">
                <span
                  className="inline-flex min-w-0 items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] leading-4"
                  title={action.policyKey}
                >
                  <ZapIcon aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{action.name}</span>
                </span>
              </span>
              {action.derived ? <RowChip tone="neutral">default</RowChip> : null}
              <ToggleGroup
                className="ml-auto shrink-0"
                variant="segment"
                size="sm"
                value={[action.effective]}
                disabled={!actionsEditable}
                onValueChange={(value) => {
                  const next = value[0];
                  if (next === 'allow' || next === 'ask' || next === 'deny') {
                    onActionPolicyChange(action.name, next);
                  }
                }}
              >
                {(['allow', 'ask', 'deny'] as const).map((gate) => (
                  <ToggleGroupItem
                    key={gate}
                    value={gate}
                    disabled={!actionsEditable}
                    data-testid={`tool-action-${tool.name}-${action.name}-${gate}`}
                  >
                    {gate[0].toUpperCase() + gate.slice(1)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          ))}
          {tool.dynamicActions ? (
            <form
              className="flex flex-wrap items-center gap-1.5 pt-1"
              onSubmit={(event) => {
                event.preventDefault();
                addAction();
              }}
            >
              <Input
                className="h-7 max-w-[180px] font-mono text-[11px]"
                placeholder="Action name"
                aria-label={`Action name for ${tool.name}`}
                value={draftAction}
                disabled={!actionsEditable}
                onChange={(event) => setDraftAction(event.target.value)}
                data-testid={`tool-action-add-input-${tool.name}`}
              />
              <Button
                type="submit"
                size="xs"
                variant="outline"
                disabled={!actionsEditable || draftAction.trim() === ''}
                data-testid={`tool-action-add-button-${tool.name}`}
              >
                Add
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function groupChip(group: ToolAllowlistPack) {
  if (group.misconfigured) {
    return <RowChip tone="danger">config invalid</RowChip>;
  }
  if (group.runtimeUnavailable) {
    return <RowChip tone="warn">host missing</RowChip>;
  }
  if (group.ownerDisabled) {
    return <RowChip tone="danger">off</RowChip>;
  }
  if (!group.granted) {
    return <RowChip>{group.kind === 'pack' ? 'not granted' : 'unavailable'}</RowChip>;
  }
  return undefined;
}

function groupIcon(kind: ToolAllowlistGroupKind) {
  if (kind === 'pack') {
    return <PackageIcon />;
  }
  return kind === 'host' ? <WrenchIcon /> : <PlugIcon />;
}

function groupTitle(group: ToolAllowlistPack, packTitle: string | undefined): string {
  if (group.kind === 'pack') {
    return packTitle ?? group.name;
  }
  if (group.kind === 'host') {
    return 'Host tools';
  }
  if (group.kind === 'mcp') {
    return `MCP · ${group.name.slice('mcp:'.length)}`;
  }
  return `Plugin · ${group.name.slice('plugin:'.length)}`;
}
