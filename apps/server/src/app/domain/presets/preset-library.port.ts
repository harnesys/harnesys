import type {
  AgentPresetBody,
  BoardPresetBody,
  PresetKind,
  PresetOrigin,
  TeamPresetBody,
} from '@harnesys/contracts';

export interface PresetRecord {
  id: string;
  kind: PresetKind;
  origin: PresetOrigin;
  version: string;
  name: string;
  description: string | null;
  body: AgentPresetBody | TeamPresetBody | BoardPresetBody;
  author: string | null;
  installedFrom: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PresetSaveInput {
  id: string;
  kind: PresetKind;
  origin: PresetOrigin;
  version: string;
  name: string;
  description?: string | null;
  author?: string | null;
  installedFrom?: string | null;
  tags?: string[];
  body: AgentPresetBody | TeamPresetBody | BoardPresetBody;
}

export abstract class PresetLibraryPort {
  abstract findAnyById(id: string): Promise<PresetRecord | null>;
  abstract findById(kind: PresetKind, id: string): Promise<PresetRecord | null>;
  abstract save(input: PresetSaveInput): Promise<PresetRecord>;
  abstract delete(kind: PresetKind, id: string): Promise<void>;
  abstract listByOrigin(origin: PresetOrigin): Promise<PresetRecord[]>;
  abstract deleteSystemRowsExcept(ids: string[]): Promise<void>;
}
