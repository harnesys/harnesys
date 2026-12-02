import type { ModePresetInsert, ModePresetPatch, ModePresetRecord } from './mode-preset.ts';

export abstract class ModePresetRegistryPort {
  abstract list(orgId: string): Promise<ModePresetRecord[]>;
  abstract findById(orgId: string, id: string): Promise<ModePresetRecord | undefined>;
  abstract insert(rec: ModePresetInsert): Promise<ModePresetRecord>;
  abstract update(orgId: string, id: string, patch: ModePresetPatch): Promise<ModePresetRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
  abstract ensureSeeded(orgId: string): Promise<void>;
}
