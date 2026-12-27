export interface RelocateSourceTarget {
  id: string;
  name: string;
  path: string | null;
  pathKind: 'local' | 'remote' | null;
  distributionKind: 'host-bound' | 'addon-cloud' | 'ssh';
  hostId?: string;
  connectionId?: string;
  hasGit: boolean;
}
