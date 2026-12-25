import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import { packLabels } from '@/entities/tool-catalog';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { MODE_INSTRUCTIONS_MAX } from '../model/agent-mode-fields';
import type { ToolActionInfo } from '../model/agent-tool-actions';
import { ToolActionPolicyList } from './tool-action-policy-list';
import { ToolPackageGrid, type ToolPackageGroup } from './tool-package-grid';

interface AgentModeEditorProps {
  form: UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;
  index: number;
  skillNames: string[];
  capabilitiesView: AgentCapabilitiesView | undefined;
  toolActions: ReadonlyMap<string, ToolActionInfo>;
  isDefault: boolean;
  onSetDefault: (next: boolean) => void;
}
export function AgentModeEditor({
  form,
  index,
  skillNames,
  capabilitiesView,
  toolActions,
  isDefault,
  onSetDefault,
}: AgentModeEditorProps) {
  const mode = useWatch({ control: form.control, name: `modes.${index}` });
  const selectedSkills = mode?.skills ?? [];
  const instructions = form.watch(`modes.${index}.instructions`) ?? '';
  const instructionsError = form.formState.errors.modes?.[index]?.instructions?.message;
  const availableTools = (capabilitiesView?.registry ?? []).map((entry) => entry.name).sort();
  const toolsInherited = mode?.tools === null || mode?.tools === undefined;
  const selectedTools = toolsInherited ? availableTools : (mode?.tools ?? []);
  const toolsEmptyHint = toolsHintOf(capabilitiesView, availableTools);
  const toolGroups = buildToolGroups(capabilitiesView, availableTools, selectedTools);
  const policyTools = selectedTools.map((name) => {
    const info = toolActions.get(name);
    return info === undefined
      ? { name, actions: [], dynamicActions: false, defaultGate: 'allow' as const }
      : { name, ...info };
  });
  const modePermissions = mode?.permissions ?? {};
  function toggleSkills(skillName: string) {
    const next = selectedSkills.includes(skillName)
      ? selectedSkills.filter((item) => item !== skillName)
      : [...selectedSkills, skillName];
    form.setValue(`modes.${index}.skills`, next, { shouldDirty: true });
  }
  function setTools(next: string[] | null) {
    form.setValue(`modes.${index}.tools`, next, { shouldDirty: true });
  }
  function toggleTool(tool: string) {
    const next = selectedTools.includes(tool)
      ? selectedTools.filter((item) => item !== tool)
      : [...selectedTools, tool];
    setTools(next);
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="agent-mode-editor">
      <div className="flex items-center justify-between gap-3 py-2">
        <span className="min-w-0">
          <span className="block text-sm">Make Default</span>
          <span className="block text-[11px] text-muted-foreground">
            Runs when a thread starts without a chosen mode.
          </span>
        </span>
        <Switch
          checked={isDefault}
          onCheckedChange={(value) => onSetDefault(Boolean(value))}
          aria-label={`Make default: ${mode?.name || mode?.id || `mode ${index + 1}`}`}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor={`mode-name-${index}`}>Name</FieldLabel>
          <Input id={`mode-name-${index}`} {...form.register(`modes.${index}.name`)} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`mode-id-${index}`}>Id</FieldLabel>
          <Input
            id={`mode-id-${index}`}
            className="font-mono text-xs"
            {...form.register(`modes.${index}.id`)}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`mode-description-${index}`}>Description</FieldLabel>
        <Input id={`mode-description-${index}`} {...form.register(`modes.${index}.description`)} />
      </Field>
      <Field data-invalid={instructionsError ? true : undefined}>
        <FieldLabel htmlFor={`mode-instructions-${index}`}>
          Instructions · {instructions.length}/{MODE_INSTRUCTIONS_MAX}
        </FieldLabel>
        <Textarea
          id={`mode-instructions-${index}`}
          className="field-sizing-fixed h-24 resize-none text-xs leading-relaxed"
          {...form.register(`modes.${index}.instructions`)}
        />
        {instructionsError ? (
          <p className="text-[11px] text-destructive">{instructionsError}</p>
        ) : null}
      </Field>
      <Checklist
        title="Skills · force-loaded in this mode"
        emptyHint={skillNames.length === 0 ? 'No skills in the org catalog.' : null}
        items={mergeNames(skillNames, selectedSkills)}
        selected={selectedSkills}
        outside={() => false}
        outsideLabel="outside agent allowlist"
        onToggle={toggleSkills}
      />
      <section className="flex flex-col gap-1" data-testid="mode-tools">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Tools
          </p>
          {toolsInherited ? null : (
            <Button type="button" variant="ghost" size="xs" onClick={() => setTools(null)}>
              Use all agent tools
            </Button>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground leading-snug">
          {toolsInherited
            ? 'Every tool the agent can use; uncheck one to switch this mode to an explicit tool list.'
            : 'Only the checked tools are available in this mode; the list is a strict subset of the agent tools.'}
        </p>
        {toolsEmptyHint ? (
          <p className="text-[11px] text-muted-foreground">{toolsEmptyHint}</p>
        ) : null}
        {toolGroups.length > 0 ? (
          <ToolPackageGrid
            groups={toolGroups}
            selected={selectedTools}
            outsideLabel="outside agent tools"
            onToggle={toggleTool}
          />
        ) : null}
        <ToolActionPolicyList
          tools={policyTools}
          permissions={modePermissions}
          testIdPrefix="mode"
          onChange={(next) => {
            form.setValue(`modes.${index}.permissions`, next, { shouldDirty: true });
          }}
        />
      </section>
    </div>
  );
}
function mergeNames(available: string[], selected: string[]): string[] {
  return [...new Set([...selected, ...available])].sort((a, b) => a.localeCompare(b));
}
function buildToolGroups(
  view: AgentCapabilitiesView | undefined,
  availableTools: string[],
  selectedTools: string[],
): ToolPackageGroup[] {
  const sourceByName = new Map((view?.registry ?? []).map((entry) => [entry.name, entry.source]));
  const packNames = [...sourceByName.values()]
    .filter((source) => source.startsWith('pack:'))
    .map((source) => source.slice('pack:'.length));
  const labels = packLabels(packNames);
  const buckets = new Map<string, { label: string; outside: boolean; tools: Set<string> }>();
  for (const name of availableTools) {
    const source = sourceByName.get(name) ?? 'agent';
    const bucket = buckets.get(source) ?? {
      label: toolSourceLabel(source, labels),
      outside: false,
      tools: new Set<string>(),
    };
    bucket.tools.add(name);
    buckets.set(source, bucket);
  }
  const outsideTools = selectedTools.filter((name) => !availableTools.includes(name));
  if (outsideTools.length > 0) {
    buckets.set('outside', {
      label: 'Outside agent tools',
      outside: true,
      tools: new Set(outsideTools),
    });
  }
  return [...buckets.entries()]
    .map(([key, bucket]) => ({
      key,
      label: bucket.label,
      outside: bucket.outside,
      tools: [...bucket.tools].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => {
      if (a.outside !== b.outside) {
        return a.outside ? 1 : -1;
      }
      return a.label.localeCompare(b.label);
    });
}
function toolSourceLabel(source: string, labels: ReturnType<typeof packLabels>): string {
  if (source.startsWith('pack:')) {
    const pack = source.slice('pack:'.length);
    const label = labels.get(pack);
    if (!label) {
      return pack;
    }
    return label.addon ? `${label.title} · ${label.addon}` : label.title;
  }
  if (source.startsWith('mcp:')) {
    return `MCP · ${source.slice('mcp:'.length)}`;
  }
  if (source.startsWith('plugin:')) {
    return `Plugin · ${source.slice('plugin:'.length)}`;
  }
  if (source === 'host') {
    return 'Host';
  }
  return source;
}
function toolsHintOf(
  view: AgentCapabilitiesView | undefined,
  availableTools: string[],
): string | null {
  if (view === undefined) {
    return 'Save the agent once to see its tools.';
  }
  return availableTools.length === 0 ? 'This agent has no granted tools.' : null;
}
function Checklist({
  title,
  emptyHint,
  items,
  selected,
  outside,
  outsideLabel,
  disabled = false,
  onToggle,
}: {
  title: string;
  emptyHint: string | null;
  items: string[];
  selected: string[];
  outside: (name: string) => boolean;
  outsideLabel: string;
  disabled?: boolean;
  onToggle: (name: string) => void;
}) {
  return (
    <section className="flex flex-col gap-1">
      <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {title}
      </p>
      {emptyHint ? <p className="text-[11px] text-muted-foreground">{emptyHint}</p> : null}
      {items.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-3 gap-y-0.5">
          {items.map((name) => {
            const isOutside = outside(name);
            return (
              <div key={name} className="flex items-center gap-2 py-0.5">
                <Checkbox
                  checked={selected.includes(name)}
                  disabled={disabled}
                  onCheckedChange={() => onToggle(name)}
                  aria-label={`Mode ${title.toLowerCase()}: ${name}`}
                />
                <span className="min-w-0 truncate text-sm">{name}</span>
                {isOutside ? (
                  <span className="shrink-0 rounded border border-border/60 px-1 text-[10px] text-muted-foreground">
                    {outsideLabel}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

export { Checklist as ModeChecklist };
