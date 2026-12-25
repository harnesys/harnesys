import type { ModeOpGate, ModePreset } from '@harnesys/studio-shared';
import { toolPermissionsOf } from '@/shared/lib/tool-policy';

export interface ModePresetDraft {
  id: string;
  name: string;
  description?: string;
  instructions?: string;
  skills?: string[];
  tools?: string[] | null;
  /** Tool and tool:action policy keys only. */
  permissions: Record<string, ModeOpGate>;
  installedByDefault: boolean;
}

export interface ModePresetFormState {
  id: string;
  name: string;
  description: string;
  instructions: string;
  skills: string[];
  tools: string[] | null;
  permissions: Record<string, ModeOpGate>;
  installedByDefault: boolean;
}

export const BLANK_MODE_PRESET_FORM: ModePresetFormState = {
  id: '',
  name: '',
  description: '',
  instructions: '',
  skills: [],
  tools: null,
  permissions: {},
  installedByDefault: false,
};

export function presetToForm(preset: ModePreset): ModePresetFormState {
  return {
    id: preset.id,
    name: preset.name,
    description: preset.description ?? '',
    instructions: preset.instructions ?? '',
    skills: [...(preset.skills ?? [])],
    tools: preset.tools === undefined ? null : [...preset.tools],
    permissions: toolPermissionsOf(preset.permissions),
    installedByDefault: preset.installedByDefault,
  };
}

export function formToDraft(state: ModePresetFormState): ModePresetDraft {
  const description = state.description.trim();
  const instructions = state.instructions.trim();
  return {
    id: state.id.trim(),
    name: state.name.trim(),
    ...(description ? { description } : {}),
    ...(instructions ? { instructions } : {}),
    ...(state.skills.length ? { skills: state.skills } : {}),
    tools: state.tools,
    permissions: { ...state.permissions },
    installedByDefault: state.installedByDefault,
  };
}
