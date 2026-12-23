import type { PromptPatch, PromptRecord } from './prompt.ts';

export abstract class OrgPromptsPort {
  abstract list(orgId: string): Promise<PromptRecord[]>;
  abstract findById(orgId: string, id: string): Promise<PromptRecord | undefined>;
  abstract insert(record: PromptRecord): Promise<PromptRecord>;
  abstract update(orgId: string, id: string, patch: PromptPatch): Promise<PromptRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
}
