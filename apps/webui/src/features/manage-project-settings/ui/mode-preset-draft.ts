import type { ModeOpPermissions } from '@harnesys/studio-shared';
export interface ModePresetDraft {
  id: string;
  name: string;
  description?: string;
  instructions?: string;
  skills?: string[];
  tools?: string[] | null;
  permissions: ModeOpPermissions;
  installedByDefault: boolean;
}
