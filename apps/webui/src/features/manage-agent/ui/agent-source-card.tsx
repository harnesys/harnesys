import type { ToolExposure } from 'harnesys';
import { PackageIcon, PuzzleIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { PackLabel } from '@/entities/tool-catalog';
import { cn } from '@/shared/lib/utils';
import { Row, RowChip, RowItem, RowList, RowSection } from '@/shared/ui/capability-rows';
import { Switch } from '@/shared/ui/switch';
import type { SourceCardSection, SourceCardTool } from '../model/draft-overrides';
export interface AgentSourceCardProps {
  kind: 'pack' | 'plugin';
  name: string;
  label?: PackLabel;
  description?: string;
  granted: boolean;
  locked?: boolean;
  lockLabel?: string;
  invalidReason?: string;
  onToggleGrant: (next: boolean) => void;
  tools?: SourceCardTool[];
  toolsHint?: string | null;
  onToggleTool?: (tool: string, disable: boolean) => void;
  onExposure?: (tool: string, exposure: ToolExposure) => void;
  sections?: SourceCardSection[];
  sectionsEmptyHint?: string;
  settings?: ReactNode;
}
export function AgentSourceCard({
  kind,
  name,
  label,
  description,
  granted,
  locked = false,
  lockLabel,
  invalidReason,
  onToggleGrant,
  tools = [],
  toolsHint,
  onToggleTool,
  onExposure,
  sections = [],
  sectionsEmptyHint,
  settings,
}: AgentSourceCardProps) {
  const [expanded, setExpanded] = useState(false);
  const grantChecked = locked ? true : granted;
  const invalid = invalidReason !== undefined;
  return (
    <Row
      testId={`draft-source-${name}`}
      icon={kind === 'pack' ? <PackageIcon /> : <PuzzleIcon />}
      title={label?.title ?? name}
      meta={kind}
      muted={!grantChecked || invalid}
      chips={
        <>
          {label?.addon ? <RowChip>{label.addon}</RowChip> : null}
          {invalid ? <RowChip tone="danger">config invalid</RowChip> : null}
          {locked && lockLabel ? <RowChip tone="accent">{lockLabel}</RowChip> : null}
        </>
      }
      summary={description}
      onToggle={() => setExpanded((current) => !current)}
      expanded={expanded}
      actions={
        <Switch
          size="sm"
          checked={grantChecked}
          disabled={locked || invalid}
          onCheckedChange={(next) => onToggleGrant(Boolean(next))}
          aria-label={`${kind} ${label?.title ?? name}${locked && lockLabel ? ` (${lockLabel})` : ''}${invalid ? ' (config invalid)' : ''}`}
        />
      }
      alwaysShowActions
    >
      {invalid ? (
        <p
          className="wrap-anywhere px-1 pb-1 text-destructive text-xs leading-snug"
          data-testid={`draft-source-${name}-config-invalid`}
        >
          Invalid pack configuration: {invalidReason}
        </p>
      ) : null}
      {kind === 'pack' ? (
        <RowSection label="Tools" count={tools.length}>
          {tools.length === 0 ? (
            <p className="px-1 text-muted-foreground text-xs leading-snug">
              {toolsHint ?? 'No tools from this source in the saved effective set.'}
            </p>
          ) : (
            tools.map((tool) => (
              <SourceToolRow
                key={tool.name}
                tool={tool}
                editable={granted && !invalid}
                onToggleTool={onToggleTool}
                onExposure={onExposure}
              />
            ))
          )}
        </RowSection>
      ) : null}
      {sections.map((section) => (
        <RowSection key={section.kind} label={section.label} count={section.items.length}>
          <RowList>
            {section.items.map((item) => (
              <RowItem
                key={item}
                title={item}
                testId={`draft-source-${name}-${section.kind}-${item}`}
              />
            ))}
          </RowList>
        </RowSection>
      ))}
      {kind === 'plugin' && sections.length === 0 ? (
        <RowSection label="Granted">
          <p className="px-1 text-muted-foreground text-xs leading-snug">
            {granted
              ? (sectionsEmptyHint ?? 'No skills, servers or hooks from this plugin.')
              : 'Off — nothing is granted from this plugin.'}
          </p>
        </RowSection>
      ) : null}
      {settings ? <RowSection label="Settings">{settings}</RowSection> : null}
    </Row>
  );
}
function SourceToolRow({
  tool,
  editable,
  onToggleTool,
  onExposure,
}: {
  tool: SourceCardTool;
  editable: boolean;
  onToggleTool?: (tool: string, disable: boolean) => void;
  onExposure?: (tool: string, exposure: ToolExposure) => void;
}) {
  return (
    <div
      className="flex items-center gap-2 rounded-md px-1 py-1"
      data-testid={`draft-source-tool-${tool.name}`}
    >
      <Switch
        size="sm"
        checked={!tool.disabled}
        disabled={!editable}
        onCheckedChange={(value) => onToggleTool?.(tool.name, !value)}
        aria-label={`Tool ${tool.name}`}
      />
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <p
          className="min-w-0 truncate font-mono text-[12px] leading-snug"
          title={`${tool.provenance} · ${tool.status} — ${tool.reason}`}
        >
          {tool.name}
        </p>
        {tool.overridden ? <RowChip tone="accent">override</RowChip> : null}
        {onExposure ? (
          <button
            type="button"
            aria-pressed={tool.exposure === 'deferred'}
            aria-label={`Deferred tool ${tool.name}`}
            disabled={!editable || tool.disabled}
            className={cn(
              'ml-auto flex shrink-0 cursor-pointer items-center gap-1 rounded px-1 font-mono text-[9px] leading-4 tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              tool.exposure === 'deferred'
                ? 'bg-status-info/15 text-status-info'
                : 'bg-muted text-muted-foreground hover:bg-muted/70',
            )}
            onClick={() =>
              onExposure(tool.name, tool.exposure === 'deferred' ? 'direct' : 'deferred')
            }
          >
            {tool.exposure === 'deferred' ? 'Deferred On' : 'Deferred Off'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
