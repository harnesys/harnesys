import type { PromptScope } from '@harnesys/contracts';

export interface PromptRecord {
  orgId: string;
  id: string;
  name: string;
  description: string;
  scope: PromptScope;
  skills: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PromptPatch {
  name?: string;
  description?: string;
  scope?: PromptScope;
  skills?: string[];
  updatedAt: string;
}
