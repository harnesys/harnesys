export type SourceLocationPathKind = 'source' | 'worktree';

export interface ResolveSourceLocationInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId?: string;
}

export interface ResolvedSourceLocation {
  sourceId: string;
  hostId: string;
  absoluteRoot: string;
  pathKind: SourceLocationPathKind;
  worktreeId: string | null;
}

export abstract class SourceLocationPort {
  abstract resolve(input: ResolveSourceLocationInput): Promise<ResolvedSourceLocation>;
}
