export interface DetachSourceTarget {
  id: string;
  name: string;
  managed: boolean;
  path: string | null;
  pathKind: 'local' | 'remote' | null;
  distributionKind: 'host-bound' | 'addon-cloud' | 'ssh';
  addonId?: string;
}
