import { z } from 'zod';

export const ThreadAutomationImpactSchema = z.object({
  instanceId: z.string().min(1),
  label: z.string().min(1),
  addonId: z.string().min(1),
  triggerId: z.string().min(1),
});
export type ThreadAutomationImpact = z.infer<typeof ThreadAutomationImpactSchema>;

export const ThreadLinkedIssueImpactSchema = z.object({
  issueId: z.string().min(1),
  title: z.string().min(1),
});
export type ThreadLinkedIssueImpact = z.infer<typeof ThreadLinkedIssueImpactSchema>;

export const ThreadDeleteImpactSchema = z.object({
  issue: ThreadLinkedIssueImpactSchema.nullable().default(null),
  automations: z.array(ThreadAutomationImpactSchema).default([]),
});
export type ThreadDeleteImpact = z.infer<typeof ThreadDeleteImpactSchema>;
