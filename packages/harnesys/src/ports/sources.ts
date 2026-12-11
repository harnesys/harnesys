import { z } from 'zod';
import type { CapabilityScope } from '../domain/pack.ts';

export type SourcesUiVisibility = 'org' | 'host';

export type SourcesPathKind = 'local' | 'remote';

export type SourcesPathUnavailable = 'ssh' | 'other-host' | 'not-materialized' | 'legacy';

export type SourcesKind = 'git' | 'folder';

export interface SourcesSummary {
  name: string;
  path: string | null;
  pathKind: SourcesPathKind | null;
  pathUnavailable: SourcesPathUnavailable | null;
  kind: SourcesKind;
  host: string | null;
  connection: string | null;
  hostUnavailable: boolean;
  isDefault: boolean;
  uiVisibility: SourcesUiVisibility;
  vcs: 'git' | null;
  defaultBranch: string | null;
}

export interface SourcesAttachFolderInput {
  absolutePath: string;
  name?: string;
  host?: string;
  uiVisibility?: SourcesUiVisibility;
  operationId?: string;
}

export interface SourcesAttachGitInput {
  url: string;
  destinationPath?: string;
  name?: string;
  host?: string;
  branch?: string;
  credRef?: string;
  operationId?: string;
  uiVisibility?: SourcesUiVisibility;
}

export interface SourcesUpdateInput {
  path: string;
  name?: string;
  uiVisibility?: SourcesUiVisibility;
}

const AgentWorkspacePathSchema = z.object({
  kind: z.enum(['source', 'worktree', 'folder']),
  path: z
    .string()
    .min(1)
    .refine((value) => value.startsWith('/'), { message: 'path must be an absolute posix path' }),
  subpath: z.string().min(1).optional(),
});

export const AgentWorkspaceInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inherit') }),
  z.object({ kind: z.literal('thread') }),
  AgentWorkspacePathSchema,
]);
export type AgentWorkspaceInput = z.infer<typeof AgentWorkspaceInputSchema>;

export interface SourcesPort {
  list(scope: CapabilityScope): Promise<SourcesSummary[]>;
  attachFolder(scope: CapabilityScope, input: SourcesAttachFolderInput): Promise<SourcesSummary>;
  attachGit(scope: CapabilityScope, input: SourcesAttachGitInput): Promise<SourcesSummary>;
  update(scope: CapabilityScope, input: SourcesUpdateInput): Promise<SourcesSummary>;
}

export type SourcePathAllow = 'source' | 'source-or-worktree';

export interface SourcePathResolveRequest {
  orgId: string;
  hostId: string | null;
  path: string;
  allow: SourcePathAllow;
}

export interface ResolvedSourceWorktreeRef {
  id: string;
  path: string;
  branch: string | null;
}

export interface ResolvedSourcePathRef {
  kind: 'source' | 'worktree';
  sourceId: string;
  sourceName: string;
  sourcePath: string;
  worktree: ResolvedSourceWorktreeRef | null;
}

export interface AgentSourceView {
  name: string;
  path: string | null;
  pathUnavailable: SourcesPathUnavailable | null;
}

export interface AgentSourceViewRequest {
  orgId: string;
  hostId: string | null;
  sourceId: string;
}

export interface AgentSourcePathPort {
  resolvePath(input: SourcePathResolveRequest): Promise<ResolvedSourcePathRef>;
  sourceView(input: AgentSourceViewRequest): Promise<AgentSourceView | null>;
}
