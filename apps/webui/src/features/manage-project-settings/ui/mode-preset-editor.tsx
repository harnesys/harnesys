import {
  DEFAULT_MODE_ID,
  MODE_ID_RE,
  type ModeOpGate,
  type ModePreset,
} from '@harnesys/studio-shared';
import { useState } from 'react';
import { packLabels } from '@/entities/tool-catalog';
import { ModeChecklist, ToolPackageGrid, type ToolPackageGroup } from '@/features/manage-agent';
import { Button } from '@/shared/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { ModePresetDraft } from './mode-preset-draft';

type PresetGateName = 'permWrite' | 'permProcess' | 'permNetwork' | 'permMcp' | 'permAgents';
interface PresetFormState {
  id: string;
  name: string;
  description: string;
  instructions: string;
  skills: string[];
  tools: string[] | null;
  permWrite: ModeOpGate;
  permProcess: ModeOpGate;
  permNetwork: ModeOpGate;
  permMcp: ModeOpGate;
  permAgents: ModeOpGate;
  installedByDefault: boolean;
}
const GATES: {
  name: PresetGateName;
  label: string;
}[] = [
  { name: 'permWrite', label: 'File writes' },
  { name: 'permProcess', label: 'Shell' },
  { name: 'permNetwork', label: 'Network' },
  { name: 'permMcp', label: 'MCP tools' },
  { name: 'permAgents', label: 'Create agents' },
];
const FALLBACK_GATE: ModeOpGate = 'ask';
const DESCRIPTION_MAX = 200;
const INSTRUCTIONS_MAX = 6000;
function presetToForm(preset: ModePreset): PresetFormState {
  return {
    id: preset.id,
    name: preset.name,
    description: preset.description ?? '',
    instructions: preset.instructions ?? '',
    skills: [...(preset.skills ?? [])],
    tools: preset.tools === undefined ? null : [...preset.tools],
    permWrite: preset.permissions?.['fs.write'] ?? FALLBACK_GATE,
    permProcess: preset.permissions?.process ?? FALLBACK_GATE,
    permNetwork: preset.permissions?.network ?? FALLBACK_GATE,
    permMcp: preset.permissions?.mcp ?? FALLBACK_GATE,
    permAgents: preset.permissions?.agents ?? FALLBACK_GATE,
    installedByDefault: preset.installedByDefault,
  };
}
const BLANK_FORM: PresetFormState = {
  id: '',
  name: '',
  description: '',
  instructions: '',
  skills: [],
  tools: null,
  permWrite: FALLBACK_GATE,
  permProcess: FALLBACK_GATE,
  permNetwork: FALLBACK_GATE,
  permMcp: FALLBACK_GATE,
  permAgents: FALLBACK_GATE,
  installedByDefault: false,
};
function formToDraft(state: PresetFormState): ModePresetDraft {
  const description = state.description.trim();
  const instructions = state.instructions.trim();
  return {
    id: state.id.trim(),
    name: state.name.trim(),
    ...(description ? { description } : {}),
    ...(instructions ? { instructions } : {}),
    ...(state.skills.length ? { skills: state.skills } : {}),
    tools: state.tools,
    permissions: {
      'fs.write': state.permWrite,
      process: state.permProcess,
      network: state.permNetwork,
      mcp: state.permMcp,
      agents: state.permAgents,
    },
    installedByDefault: state.installedByDefault,
  };
}
function isGate(value: string): value is ModeOpGate {
  return value === 'allow' || value === 'ask' || value === 'deny';
}
function mergeNames(available: string[], selected: string[]): string[] {
  return [...new Set([...selected, ...available])].sort((a, b) => a.localeCompare(b));
}
export interface PresetToolPack {
  name: string;
  tools: string[];
}
function buildPresetToolGroups(
  toolPacks: PresetToolPack[] | undefined,
  toolNames: string[],
  selectedTools: string[],
): ToolPackageGroup[] {
  const packs =
    toolPacks && toolPacks.length > 0 ? toolPacks : [{ name: 'tools', tools: toolNames }];
  const labels = packLabels(packs.map((pack) => pack.name));
  const groups: ToolPackageGroup[] = packs.map((pack) => {
    const label = labels.get(pack.name);
    const groupLabel = (() => {
      if (label === undefined) {
        return pack.name;
      }
      return label.addon ? `${label.title} · ${label.addon}` : label.title;
    })();
    return {
      key: `pack:${pack.name}`,
      label: groupLabel,
      tools: [...new Set(pack.tools)].sort((a, b) => a.localeCompare(b)),
    };
  });
  const available = new Set(packs.flatMap((pack) => pack.tools));
  const outsideTools = selectedTools.filter((name) => !available.has(name)).sort();
  if (outsideTools.length > 0) {
    groups.push({
      key: 'outside',
      label: 'Outside catalog',
      tools: outsideTools,
      outside: true,
    });
  }
  return groups
    .filter((group) => group.tools.length > 0)
    .sort((a, b) => {
      if (Boolean(a.outside) !== Boolean(b.outside)) {
        return a.outside ? 1 : -1;
      }
      return a.label.localeCompare(b.label);
    });
}
interface ModePresetEditorProps {
  preset: ModePreset | null;
  skillNames: string[];
  toolNames: string[];
  toolPacks?: PresetToolPack[];
  busy?: boolean;
  onSave: (draft: ModePresetDraft) => void;
  onCancel: () => void;
}
export function ModePresetEditor({
  preset,
  skillNames,
  toolNames,
  toolPacks,
  busy = false,
  onSave,
  onCancel,
}: ModePresetEditorProps) {
  const contentLocked = preset?.builtin === true;
  const idLocked = preset !== null;
  const [state, setState] = useState<PresetFormState>(() =>
    preset ? presetToForm(preset) : BLANK_FORM,
  );
  const idTrimmed = state.id.trim();
  const idValid = MODE_ID_RE.test(idTrimmed) && idTrimmed !== DEFAULT_MODE_ID;
  const descriptionOver = state.description.trim().length > DESCRIPTION_MAX;
  const instructionsOver = state.instructions.length > INSTRUCTIONS_MAX;
  const canSave =
    state.name.trim().length > 0 && (idLocked || idValid) && !descriptionOver && !instructionsOver;
  function patch(next: Partial<PresetFormState>) {
    setState((current) => ({ ...current, ...next }));
  }
  function toggleSkill(name: string) {
    setState((current) => ({
      ...current,
      skills: current.skills.includes(name)
        ? current.skills.filter((item) => item !== name)
        : [...current.skills, name],
    }));
  }
  const availableTools = [
    ...new Set(
      (toolPacks && toolPacks.length > 0 ? toolPacks.flatMap((pack) => pack.tools) : toolNames).map(
        (name) => name,
      ),
    ),
  ].sort();
  const selectedTools = state.tools === null ? availableTools : state.tools;
  const toolGroups = buildPresetToolGroups(toolPacks, toolNames, selectedTools);
  function toggleTool(name: string) {
    setState((current) => {
      const selected = current.tools === null ? availableTools : current.tools;
      return {
        ...current,
        tools: selected.includes(name)
          ? selected.filter((item) => item !== name)
          : [...selected, name],
      };
    });
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="mode-preset-editor">
      <div className="flex items-center justify-between gap-3 py-2">
        <span className="min-w-0">
          <span className="block text-sm">Install by default</span>
          <span className="block text-[11px] text-muted-foreground">
            Adds this preset to new agents out of the box.
          </span>
        </span>
        <Switch
          checked={state.installedByDefault}
          onCheckedChange={(checked) => patch({ installedByDefault: Boolean(checked) })}
          aria-label={`Install by default: ${state.name.trim() || state.id.trim() || 'new preset'}`}
        />
      </div>
      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="mode-preset-name">Name</FieldLabel>
            <Input
              id="mode-preset-name"
              value={state.name}
              disabled={contentLocked}
              onChange={(event) => patch({ name: event.target.value })}
            />
          </Field>
          <Field data-invalid={!idLocked && !idValid ? true : undefined}>
            <FieldLabel htmlFor="mode-preset-id">Id</FieldLabel>
            <Input
              id="mode-preset-id"
              className="font-mono text-xs"
              value={state.id}
              disabled={idLocked || contentLocked}
              onChange={(event) => patch({ id: event.target.value })}
            />
          </Field>
        </div>
        <Field data-invalid={descriptionOver ? true : undefined}>
          <FieldLabel htmlFor="mode-preset-description">
            Description · {state.description.trim().length}/{DESCRIPTION_MAX}
          </FieldLabel>
          <Input
            id="mode-preset-description"
            value={state.description}
            disabled={contentLocked}
            onChange={(event) => patch({ description: event.target.value })}
          />
          {descriptionOver ? (
            <p className="text-[11px] text-destructive">Max {DESCRIPTION_MAX} characters</p>
          ) : null}
        </Field>
        <Field data-invalid={instructionsOver ? true : undefined}>
          <FieldLabel htmlFor="mode-preset-instructions">
            Instructions · {state.instructions.length}/{INSTRUCTIONS_MAX}
          </FieldLabel>
          <Textarea
            id="mode-preset-instructions"
            className="field-sizing-fixed h-24 resize-none text-xs leading-relaxed"
            value={state.instructions}
            disabled={contentLocked}
            onChange={(event) => patch({ instructions: event.target.value })}
          />
          {instructionsOver ? (
            <p className="text-[11px] text-destructive">Max {INSTRUCTIONS_MAX} characters</p>
          ) : null}
        </Field>
        <ModeChecklist
          title="Skills"
          emptyHint={skillNames.length === 0 ? 'No skills in `.harnesys/skills`.' : null}
          items={mergeNames(skillNames, state.skills)}
          selected={state.skills}
          outside={(name) => !skillNames.includes(name)}
          outsideLabel="outside catalog"
          disabled={contentLocked}
          onToggle={toggleSkill}
        />
        <section className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              Tools
            </p>
            {state.tools === null ? null : (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={contentLocked}
                onClick={() => patch({ tools: null })}
              >
                Use all agent tools
              </Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground leading-snug">
            {state.tools === null
              ? 'Inherit: the preset keeps each agent tool selection unchanged.'
              : 'Strict subset: an agent that installs this preset only sees these tools.'}
          </p>
          {availableTools.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No tools in this project catalog.</p>
          ) : (
            <ToolPackageGrid
              groups={toolGroups}
              selected={selectedTools}
              ariaPrefix="Mode preset tools"
              outsideLabel="outside catalog"
              disabled={contentLocked}
              onToggle={toggleTool}
            />
          )}
        </section>
        <div className="grid grid-cols-2 gap-3">
          {GATES.map((gate) => (
            <Field key={gate.name}>
              <FieldLabel>{gate.label}</FieldLabel>
              <ToggleGroup
                variant="segment"
                value={[state[gate.name]]}
                disabled={contentLocked}
                onValueChange={(value) => {
                  const next = value[0];
                  if (isGate(next)) {
                    patch({ [gate.name]: next });
                  }
                }}
              >
                <ToggleGroupItem value="allow">Allow</ToggleGroupItem>
                <ToggleGroupItem value="ask">Ask</ToggleGroupItem>
                <ToggleGroupItem value="deny">Deny</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          ))}
        </div>
        {contentLocked ? (
          <p className="text-[11px] text-muted-foreground">
            Built-in preset: content is read-only. Only the default-install switch can change.
          </p>
        ) : null}
      </FieldGroup>
      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={!canSave || busy} onClick={() => onSave(formToDraft(state))}>
          {preset ? 'Save' : 'Create preset'}
        </Button>
      </div>
    </div>
  );
}
