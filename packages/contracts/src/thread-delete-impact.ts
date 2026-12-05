import { z } from 'zod';

export const ThreadAutomationImpactSchema = z.object({
  instanceId: z.string().min(1),
  label: z.string().min(1),
  addonId: z.string().min(1),
  triggerId: z.string().min(1),
});
export type ThreadAutomationImpact = z.infer<typeof ThreadAutomationImpactSchema>;

export const ThreadDeleteImpactSchema = z.object({
  automations: z.array(ThreadAutomationImpactSchema).default([]),
});
export type ThreadDeleteImpact = z.infer<typeof ThreadDeleteImpactSchema>;
