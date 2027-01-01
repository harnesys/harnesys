import { z } from 'zod';
import {
  type GuardRuleFields,
  guardRuleIssueOf,
  type ToolGuardRule,
} from '@/shared/lib/tool-guards';

export const guardRuleFieldsSchema = z.object({
  id: z.string(),
  tool: z.string(),
  path: z.string(),
  decision: z.enum(['allow', 'deny']),
  reason: z.string(),
});

export const agentGuardsSchema = z.array(guardRuleFieldsSchema).superRefine((rules, ctx) => {
  const issue = guardRuleIssueOf(rules);
  if (issue !== null) {
    ctx.addIssue({ code: 'custom', path: [issue.index, issue.field], message: issue.message });
  }
});
export type AgentGuardsFields = z.infer<typeof agentGuardsSchema>;

export type { GuardRuleFields, ToolGuardRule };
