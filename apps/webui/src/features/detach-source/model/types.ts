export interface DetachSourceTarget {
  id: string;
  name: string;
  isDefault: boolean;
  path: string | null;
  pathKind: 'local' | 'remote' | null;
  distributionKind: 'host-bound' | 'addon-cloud' | 'ssh';
  hasGit?: boolean;
  addonId?: string;
}
