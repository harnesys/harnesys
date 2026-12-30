export interface SkillsCreateSkillInput {
  orgId: string;
  actor: string;
  scope?: 'personal';
  body: {
    name: string;
    description: string;
    whenToUse: string;
    instructions: string;
  };
}

export interface SkillsGetSkillInput {
  orgId: string;
  name: string;
  scope?: 'personal';
}

export interface SkillsGetSkillResult {
  name: string;
  description: string;
  whenToUse?: string;
  instructions: string;
  files: { path: string; content: string }[];
  version: number;
}

export interface SkillsUpdateSkillInput {
  orgId: string;
  actor: string;
  scope?: 'personal';
  name: string;
  description?: string;
  whenToUse?: string;
  instructions?: string;
  files?: { path: string; content: string }[];
  note?: string;
}

export interface SkillsUpdateSkillResult {
  name: string;
  version: number;
  warnings?: string[];
}

export interface SkillsHistoryVersion {
  version: number;
  createdAt: string;
  author: string;
  source: string;
  description: string;
  whenToUse?: string;
  note?: string;
  instructionsChars: number;
  fileCount: number;
}

export interface SkillsHistoryProposal {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  rationale: string;
  author: string;
  authorKind: 'agent' | 'user' | 'system';
  createdAt: string;
  baseVersion: number | null;
  appliedVersion: number | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decidedNote: string | null;
  threadId: string | null;
  changedFields: string[];
}

export interface SkillsGetHistoryInput {
  orgId: string;
  name: string;
}

export interface SkillsGetHistoryResult {
  skillName: string;
  versions: SkillsHistoryVersion[];
  proposals: SkillsHistoryProposal[];
}

export interface SkillsProposeUpdateInput {
  orgId: string;
  actor: string;
  agentId?: string;
  threadId?: string;
  name: string;
  rationale: string;
  description?: string;
  whenToUse?: string;
  instructions?: string;
  files?: { path: string; content: string }[];
}

export interface SkillsProposeUpdateResult {
  proposalId: string;
  skillName: string;
  baseVersion: number | null;
}

export interface SkillsInstallSkillInput {
  orgId: string;
  actor: string;
  source: string;
  ref?: string;
  skill?: string;
  all?: boolean;
}

export interface SkillsSearchResult {
  results: unknown[];
  more?: number;
  degraded?: boolean;
  hint?: string;
}

export type SkillsListOrigin =
  | { kind: 'org' }
  | { kind: 'system' }
  | { kind: 'host' }
  | { kind: 'personal' }
  | {
      kind: 'source';
      sourceName: string;
      sourcePath: string;
      relativePath: string;
    }
  | { kind: 'plugin'; pluginName: string };

export interface SkillsListEntry {
  name: string;
  origin: SkillsListOrigin;
  installedFrom?: string;
  updateAvailable?: boolean;
}

export interface SkillsDeleteSkillInput {
  orgId: string;
  name: string;
  scope?: 'personal';
}

export interface SkillsPackPorts {
  createSkill(input: SkillsCreateSkillInput): Promise<{ name: string }>;
  listSkills(orgId: string): Promise<{ skills: SkillsListEntry[] }>;
  getSkill(input: SkillsGetSkillInput): Promise<SkillsGetSkillResult>;
  getSkillHistory(input: SkillsGetHistoryInput): Promise<SkillsGetHistoryResult>;
  updateSkill(input: SkillsUpdateSkillInput): Promise<SkillsUpdateSkillResult>;
  proposeSkillUpdate(input: SkillsProposeUpdateInput): Promise<SkillsProposeUpdateResult>;
  deleteSkill(input: SkillsDeleteSkillInput): Promise<void>;
  installSkill(input: SkillsInstallSkillInput): Promise<{
    installed: string[];
    candidates?: string[];
  }>;
  searchSkills(query: string): Promise<SkillsSearchResult>;
  resolveOrgId(): string | undefined;
}
