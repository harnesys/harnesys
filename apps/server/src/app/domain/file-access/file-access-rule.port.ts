import type { FileRuleInsert, FileRuleRecord } from './file-access-rule.ts';

export abstract class FileAccessRulePort {
  abstract list(orgId: string): Promise<FileRuleRecord[]>;
  abstract listForAgent(orgId: string, agentId: string): Promise<FileRuleRecord[]>;
  abstract insert(rule: FileRuleInsert): Promise<FileRuleRecord>;
  abstract remove(orgId: string, ruleId: string): Promise<void>;
}
