import type { BoardRule as BoardRuleRecord, BoardStatus } from '@harnesys/contracts';

export interface IssueLabelRecord {
  id: string;
  title: string;
  color: string;
  createdAt: string;
  updatedAt: string;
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
}

export interface IssueBoardUpdateInput {
  name?: string;
  description?: string;
  color?: string;
  icon?: string;
  departmentId?: string | null;
}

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
  statuses: BoardStatus[];
  rules: BoardRuleRecord[];
}
