import type { PromptScope } from '@harnesys/contracts';

export interface PromptRecord {
  orgId: string;
  id: string;
  name: string;
  description: string;
  scope: PromptScope;
  createdAt: string;
  updatedAt: string;
}

export interface PromptPatch {
  name?: string;
  description?: string;
  scope?: PromptScope;
  updatedAt: string;
}
