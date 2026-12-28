// biome-ignore-all lint/style/noExcessiveLinesPerFile: tool composition controls, presets and overlap handling stay together
import type { HarnessDriverInfo } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlertIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import { orgAgentCapabilitiesQuery, orgCapabilitiesQuery } from '@/shared/api/org-capabilities';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { buildToolAllowlist } from '../model/agent-tool-allowlist';
import type { AgentToolsDraft } from '../model/agent-tools-payload';
import type { PackAssignmentMap } from '../model/draft-overrides';
import {
  activeHarnessBuiltinTools,
  activeHarnessMcpTools,
  HARNESS_TOOL_POLICY_OPTION_KEYS,
  type HarnessBuiltinToolsMode,
  type HarnessMcpToolsMode,
  harnessBuiltinToolsMode,
  harnessMcpToolsMode,
  harnessToolList,
  harnessToolOverlaps,
} from '../model/harness-engine';
import { HarnessToolMultiselect, type HarnessToolOption } from './harness-tool-multiselect';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

export interface HarnessToolPolicyFieldsProps {
  form: AgentFieldsForm;
  orgId: string;
  agentId: string | null;
  capabilities: PackAssignmentMap;
  tools: AgentToolsDraft;
  driver: HarnessDriverInfo | null;
}

const MCP_MODE_OPTIONS: Array<{ value: HarnessMcpToolsMode; label: string }> = [
  { value: 'agent', label: 'Agent tools (effective)' },
  { value: 'selected', label: 'Selected tools only' },
  { value: 'none', label: 'Off (native tools only)' },
];

function builtinModeOptions(
  partial: boolean,
): Array<{ value: HarnessBuiltinToolsMode; label: string }> {
  return [
    { value: 'default', label: 'Driver defaults' },
    {
      value: 'selected',
      label: partial ? 'Selected toggleable built-ins' : 'Only selected built-ins',
    },
    { value: 'none', label: partial ? 'Disable toggleable built-ins' : 'Disable built-ins' },
  ];
}

function mcpModeHint(mode: HarnessMcpToolsMode, activeCount: number): string {
  if (mode === 'agent') {
    return `Expose the agent effective tool scope (${activeCount} tools).`;
  }
  if (mode === 'selected') {
    return `Expose only the selected tools (${activeCount} active). Empty selection disconnects Harnesys MCP.`;
  }
  return 'Do not connect the Harnesys MCP server for this harness; only native CLI tools are used.';
}

function builtinModeHint(
  mode: HarnessBuiltinToolsMode,
  control: string,
  selectedCount: number,
): string {
  if (mode === 'default') {
    return 'Keep the CLI default built-in tool set.';
  }
  if (mode === 'selected') {
    return `Enable only selected built-ins (${selectedCount} selected; always-on tools stay on).`;
  }
  if (control === 'partial') {
    return 'Disable toggleable built-ins (for Codex this disables web_search only).';
  }
  return 'Disable native built-in tools; Harnesys MCP tools remain available.';
}

function ModeSelect({
  id,
  label,
  hint,
  value,
  options,
  testId,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  testId?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={options}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} data-testid={testId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription className="text-xs">{hint}</FieldDescription>
    </Field>
  );
}

export function HarnessToolPolicyFields({
  form,
  orgId,
  agentId,
  capabilities,
  tools,
  driver,
}: HarnessToolPolicyFieldsProps) {
  const options = useWatch({ control: form.control, name: 'engineOptions' }) ?? {};
  const packsQuery = useQuery({
    ...orgCapabilitiesQuery(orgId),
    enabled: Boolean(orgId),
  });
  const explainQuery = useQuery(orgAgentCapabilitiesQuery(orgId, agentId));
  const catalog = useMemo(
    () => packsQuery.data?.capabilities ?? [],
    [packsQuery.data?.capabilities],
  );
  const mcpOptions = useMemo<HarnessToolOption[]>(() => {
    if (catalog.length === 0) {
      return [];
    }
    const groups = buildToolAllowlist({
      catalog,
      capabilities,
      tools,
      view: explainQuery.data,
    });
    const byName = new Map<string, HarnessToolOption>();
    for (const group of groups) {
      for (const row of group.tools) {
        if (!row.checked || byName.has(row.name)) {
          continue;
        }
        byName.set(row.name, {
          id: row.name,
          description: row.description,
          group: group.name,
          ...(row.deferred ? { deferred: true, badge: 'deferred' } : {}),
        });
      }
    }
    return [...byName.values()].sort((left, right) => left.id.localeCompare(right.id));
  }, [catalog, capabilities, tools, explainQuery.data]);
  const mcpToolIds = useMemo(() => mcpOptions.map((option) => option.id), [mcpOptions]);
  const mcpMode = harnessMcpToolsMode(options);
  const selectedMcp = harnessToolList(options.mcpTools);
  const deniedMcp = harnessToolList(options.mcpDenyTools);
  const effectiveMcp = activeHarnessMcpTools(options, mcpToolIds);
  const overlaps = useMemo(
    () => harnessToolOverlaps(driver, options, mcpToolIds),
    [driver, options, mcpToolIds],
  );
  const overlappingNativeIds = new Set(
    overlaps.filter((entry) => entry.builtin.toggleable !== false).map((entry) => entry.builtin.id),
  );
  const overlappingToolNames = new Set(overlaps.flatMap((entry) => entry.tools));
  const activeNative = activeHarnessBuiltinTools(driver, options);
  const primaryNative =
    overlaps.length === 0
      ? null
      : overlaps
          .map((entry) => `${entry.builtin.label ?? entry.builtin.id} ↔ ${entry.tools.join(', ')}`)
          .join('; ');

  const updateOption = (key: string, value: unknown) => {
    const current = form.getValues('engineOptions') ?? {};
    const next: Record<string, unknown> = { ...current };
    if (value === undefined) {
      delete next[key];
    } else {
      next[key] = value;
    }
    form.setValue('engineOptions', next, { shouldDirty: true });
  };
  const setMcpMode = (next: string) => {
    updateOption('mcpToolsMode', next);
  };
  const setBuiltinMode = (next: string) => {
    const mode = next as HarnessBuiltinToolsMode;
    if (
      mode === 'selected' &&
      harnessToolList(options.builtinTools).length === 0 &&
      harnessBuiltinToolsMode(options) === 'default'
    ) {
      updateOption(
        'builtinTools',
        (driver?.builtinTools ?? [])
          .filter((tool) => tool.toggleable !== false)
          .map((tool) => tool.id),
      );
    }
    updateOption('builtinToolsMode', mode);
  };
  const applyPreset = (preset: 'native' | 'combined' | 'harnesys' | 'clear') => {
    const current = form.getValues('engineOptions') ?? {};
    const next: Record<string, unknown> = { ...current };
    if (preset === 'clear') {
      for (const key of HARNESS_TOOL_POLICY_OPTION_KEYS) {
        delete next[key];
      }
    } else if (preset === 'native') {
      next.mcpToolsMode = 'none';
      next.builtinToolsMode = 'default';
      delete next.mcpTools;
      delete next.mcpDenyTools;
      delete next.builtinTools;
    } else if (preset === 'combined') {
      next.mcpToolsMode = 'agent';
      next.builtinToolsMode = 'default';
      delete next.mcpTools;
      delete next.mcpDenyTools;
      delete next.builtinTools;
    } else {
      next.mcpToolsMode = 'agent';
      delete next.mcpTools;
      delete next.mcpDenyTools;
      if (driver?.builtinToolControl !== 'none') {
        next.builtinToolsMode = 'none';
        delete next.builtinTools;
      }
    }
    form.setValue('engineOptions', next, { shouldDirty: true });
  };
  const disableOverlappingNative = () => {
    const all = driver?.builtinTools ?? [];
    const kept = activeNative
      .filter((tool) => tool.toggleable !== false && !overlappingNativeIds.has(tool.id))
      .map((tool) => tool.id);
    const hasAlwaysOn = all.some((tool) => tool.toggleable === false);
    if (kept.length === 0 && !hasAlwaysOn) {
      updateOption('builtinToolsMode', 'none');
      updateOption('builtinTools', undefined);
      return;
    }
    updateOption('builtinToolsMode', 'selected');
    updateOption('builtinTools', kept);
  };
  const hideOverlappingMcp = () => {
    if (mcpMode === 'selected') {
      updateOption(
        'mcpTools',
        selectedMcp.filter((name) => !overlappingToolNames.has(name)),
      );
      return;
    }
    const nextDeny = [...new Set([...deniedMcp, ...overlappingToolNames])];
    updateOption('mcpDenyTools', nextDeny);
  };
  const builtinControl = driver?.builtinToolControl ?? 'none';
  const builtinTools = driver?.builtinTools ?? [];
  const builtinMode = harnessBuiltinToolsMode(options);
  const selectedBuiltin = harnessToolList(options.builtinTools);
  const builtinOptions: HarnessToolOption[] = builtinTools.map((tool) => {
    const overlap = overlaps.find((entry) => entry.builtin.id === tool.id);
    return {
      id: tool.id,
      label: tool.label ?? tool.id,
      description: tool.description,
      disabled: tool.toggleable === false,
      ...(tool.toggleable === false ? { badge: 'always on' } : {}),
      ...(overlap ? { warning: `overlaps ${overlap.tools.join(', ')}` } : {}),
    };
  });
  const mcpOptionsWithWarnings: HarnessToolOption[] = useMemo(() => {
    const activeMcp = new Set(effectiveMcp);
    return mcpOptions.map((option) => {
      if (!activeMcp.has(option.id)) {
        return option;
      }
      const nativeLabels = activeNative
        .filter((tool) => tool.overlaps?.includes(option.id) === true || tool.id === option.id)
        .map((tool) => tool.label ?? tool.id);
      return nativeLabels.length > 0
        ? { ...option, warning: `replaces native ${nativeLabels.join(', ')}` }
        : option;
    });
  }, [mcpOptions, effectiveMcp, activeNative]);
  const toolHint =
    mcpOptions.length === 0 && !packsQuery.isLoading && !explainQuery.isLoading
      ? 'No tools are enabled in Capabilities → Tools for this agent (or save the agent first to load its tool scope).'
      : 'Only tools enabled in Capabilities → Tools are listed here.';
  let builtinSection: ReactNode = null;
  if (builtinControl !== 'none') {
    builtinSection = (
      <>
        <ModeSelect
          id="harness-builtin-tools-mode"
          label="Native CLI built-in tools"
          hint={builtinModeHint(builtinMode, builtinControl, selectedBuiltin.length)}
          value={builtinMode}
          options={builtinModeOptions(builtinControl === 'partial')}
          testId="harness-builtin-tools-mode"
          onChange={setBuiltinMode}
        />
        {builtinMode === 'selected' ? (
          <Field className="gap-1">
            <FieldLabel>Enabled native built-in tools</FieldLabel>
            <HarnessToolMultiselect
              options={builtinOptions}
              value={selectedBuiltin}
              onChange={(next) => updateOption('builtinTools', next)}
              hint="Non-toggleable built-ins are marked always on."
              disabled={false}
              testId="harness-builtin-tools-list"
              ariaLabel="Native built-in tools"
            />
          </Field>
        ) : null}
        {driver?.builtinToolNote ? (
          <p className="text-muted-foreground text-xs leading-snug">{driver.builtinToolNote}</p>
        ) : null}
      </>
    );
  } else if (driver?.builtinToolNote) {
    builtinSection = (
      <p className="rounded-md border border-dashed px-2 py-1.5 text-muted-foreground text-xs leading-snug">
        {driver.builtinToolNote}
      </p>
    );
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-border/60 p-3"
      data-testid="harness-tool-policy"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-xs">Tool composition</p>
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="outline" size="xs" onClick={() => applyPreset('native')}>
            Native only
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => applyPreset('combined')}>
            Combined
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => applyPreset('harnesys')}>
            Harnesys only
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => applyPreset('clear')}>
            Reset
          </Button>
        </div>
      </div>
      <p className="text-muted-foreground text-xs leading-snug">
        Mix native CLI tools with Harnesys MCP tools. Use presets or pick exact tools below;
        overlapping pairs are highlighted so you can keep one side or swap which tool provides a
        capability.
      </p>
      <ModeSelect
        id="harness-mcp-tools-mode"
        label="Harnesys MCP tools"
        hint={mcpModeHint(mcpMode, effectiveMcp.length)}
        value={mcpMode}
        options={MCP_MODE_OPTIONS}
        testId="harness-mcp-tools-mode"
        onChange={setMcpMode}
      />
      {mcpMode !== 'none' ? (
        <>
          {mcpMode === 'selected' ? (
            <Field className="gap-1">
              <FieldLabel>Allowed Harnesys MCP tools</FieldLabel>
              <HarnessToolMultiselect
                options={mcpOptionsWithWarnings}
                value={selectedMcp}
                onChange={(next) => updateOption('mcpTools', next)}
                hint={toolHint}
                emptyHint="Enable tools in Capabilities → Tools first."
                disabled={packsQuery.isLoading || explainQuery.isLoading}
                testId="harness-mcp-tools-allowlist"
                ariaLabel="Allowed Harnesys MCP tools"
              />
            </Field>
          ) : null}
          <Field className="gap-1">
            <FieldLabel>Denied Harnesys MCP tools</FieldLabel>
            <HarnessToolMultiselect
              options={mcpOptionsWithWarnings}
              value={deniedMcp}
              onChange={(next) => updateOption('mcpDenyTools', next)}
              hint="Deny always wins over the allowlist and the agent tool scope."
              emptyHint="Enable tools in Capabilities → Tools first."
              disabled={packsQuery.isLoading || explainQuery.isLoading}
              testId="harness-mcp-tools-deny"
              ariaLabel="Denied Harnesys MCP tools"
            />
          </Field>
        </>
      ) : null}
      {builtinSection}
      {overlaps.length > 0 && primaryNative ? (
        <div
          className="flex flex-col gap-1.5 rounded-md border border-status-warn/40 bg-status-warn/5 px-2.5 py-2"
          data-testid="harness-tool-overlap-warning"
        >
          <p className="flex items-start gap-1.5 text-status-warn text-xs leading-snug">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>Duplicate capabilities are active: {primaryNative}.</span>
          </p>
          <p className="text-[11px] text-muted-foreground leading-snug">
            The model sees both tool schemas and can pick either. Disable one side to reduce token
            load and make behavior deterministic.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {overlappingNativeIds.size > 0 ? (
              <Button type="button" variant="outline" size="xs" onClick={disableOverlappingNative}>
                Disable overlapping native
              </Button>
            ) : null}
            <Button type="button" variant="outline" size="xs" onClick={hideOverlappingMcp}>
              Hide overlapping Harnesys tools
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
