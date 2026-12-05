import type { PackCatalogEntry } from '@harnesys/contracts';
import type { PermissionGate, ToolExposure } from 'harnesys';
import { PackageIcon, PlugIcon, WrenchIcon } from 'lucide-react';
import { useState } from 'react';
import { Row, RowChip, RowSection } from '@/shared/ui/capability-rows';
import { Switch } from '@/shared/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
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
  packControls,
  onToggle,
}: {
  group: ToolAllowlistPack;
  tools: ToolAllowlistRow[];
  pack: PackCatalogEntry | undefined;
  packTitle: string | undefined;
  searchActive: boolean;
  editable: boolean;
  packControls: PackControls;
  onToggle: (tool: ToolAllowlistRow, on: boolean) => void;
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
            onToggle={onToggle}
            onExposure={(exposure) =>
              packControls.onCapabilitiesChange(
                setToolExposure(packControls.capabilities, group.name, tool.name, exposure),
              )
            }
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
  onToggle,
  onExposure,
}: {
  tool: ToolAllowlistRow;
  group: ToolAllowlistPack;
  editable: boolean;
  onToggle: (tool: ToolAllowlistRow, on: boolean) => void;
  onExposure: (exposure: ToolExposure) => void;
}) {
  const exposureEditable =
    group.kind === 'pack' && group.granted && !group.misconfigured && editable;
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
          {tool.deferred ? <RowChip tone="info">deferred</RowChip> : null}
          {tool.exempt ? <RowChip tone="accent">core</RowChip> : null}
          {tool.requested && !tool.checked ? <RowChip tone="warn">requested</RowChip> : null}
          {tool.locked && !tool.exempt && !tool.requested ? (
            <RowChip tone="danger">locked</RowChip>
          ) : null}
          {exposureEditable && !tool.locked ? (
            <ToggleGroup
              className="ml-auto shrink-0"
              variant="segment"
              value={[tool.exposure]}
              onValueChange={(value) => {
                const next = value[0];
                if (next === 'direct' || next === 'deferred') {
                  onExposure(next);
                }
              }}
            >
              <ToggleGroupItem value="direct">Direct</ToggleGroupItem>
              <ToggleGroupItem value="deferred">Deferred</ToggleGroupItem>
            </ToggleGroup>
          ) : null}
        </div>
      </div>
      <p className="line-clamp-2 pl-8 text-[11px] text-muted-foreground leading-snug">
        {tool.reason ?? tool.description}
      </p>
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
