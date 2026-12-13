import type { BoardRule as BoardRuleRecord, BoardStatus } from '@harnesys/contracts';

export interface IssueLabelRecord {
  id: string;
  title: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface IssueCommentRecord {
  id: string;
  issueId: string;
  authorType: 'human' | 'agent';
  authorAgentId: string | null;
  body: string;
  createdAt: string;
}

export type IssueDependencyType = 'blocks' | 'relates' | 'duplicate';

export interface IssueDependencyRecord {
  issueId: string;
  dependsOnIssueId: string;
  type: IssueDependencyType;
  createdAt: string;
}

export interface IssueAttachmentRecord {
  id: string;
  issueId: string;
  kind: 'file' | 'source';
  name: string;
  mediaType: string;
  kindMedia: 'image' | 'audio' | 'video' | 'file';
  sizeBytes: number;
  sourceRoot: string | null;
  sourcePath: string | null;
  createdAt: string;
}

export interface IssueLabelCreateInput {
  title: string;
  color?: string;
}

export type BoardTemplateKey = 'dev' | 'simple' | 'crm' | 'blank';

export interface IssueBoardCreateInput {
  name: string;
  description?: string;
  color?: string;
  icon?: string;
  template: BoardTemplateKey;
  maxRunsPerStatus?: number;
  maxConcurrentRuns?: number | null;
}

export interface IssueBoardUpdateInput {
  name?: string;
  description?: string;
  color?: string;
  icon?: string;
  departmentId?: string | null;
  maxRunsPerStatus?: number | null;
  maxConcurrentRuns?: number | null;
}

export type IssueBoardStatusRecord = BoardStatus & { attempts?: number };

export interface IssueBoardRecord {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  departmentId: string | null;
  status: 'active' | 'archived';
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  statuses: IssueBoardStatusRecord[];
  rules: BoardRuleRecord[];
  maxRunsPerStatus?: number;
  maxConcurrentRuns?: number | null;
}
