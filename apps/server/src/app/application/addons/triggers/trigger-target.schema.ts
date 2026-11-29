import { hasTriggerScripts, TriggerScriptsSchema, WorkspaceRefSchema } from '@harnesys/contracts';
import { z } from 'zod';

export const TriggerTargetSchema = z
  .object({
    kind: z.literal('thread').optional(),
    threadId: z.string().uuid(),
    agentId: z.string().uuid(),
    modeId: z.string().trim().min(1).max(48).optional(),
    workspace: WorkspaceRefSchema.optional(),
    scripts: TriggerScriptsSchema.optional(),
  })
  .superRefine((target, ctx) => {
    if (target.scripts && hasTriggerScripts(target.scripts) && !target.scripts.acknowledged) {
      ctx.addIssue({
        code: 'custom',
        path: ['scripts', 'acknowledged'],
        message: 'trigger scripts must be acknowledged before saving',
      });
    }
  });

export const NotifyTriggerTargetSchema = z
  .object({
    kind: z.literal('notify'),
    channel: z.string().min(1),
    recipient: z.record(z.string(), z.string()),
    scripts: z.unknown().optional(),
  })
  .superRefine((target, ctx) => {
    if (target.scripts !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['scripts'],
        message: 'notification targets do not support scripts: remove scripts or target a thread',
      });
    }
  });

function defaultThreadKind(value: unknown): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !('kind' in value)
    ? { kind: 'thread', ...value }
    : value;
}

export const TriggerTargetUnionSchema = z.preprocess(
  defaultThreadKind,
  z.discriminatedUnion('kind', [TriggerTargetSchema, NotifyTriggerTargetSchema]),
);

export type TriggerTarget = z.infer<typeof TriggerTargetSchema>;
export type NotifyTriggerTarget = z.infer<typeof NotifyTriggerTargetSchema>;
export type TriggerTargetUnion = z.infer<typeof TriggerTargetUnionSchema>;

export function scriptsIssueMessages(error: z.ZodError): string[] {
  return error.issues
    .filter((issue) => issue.path[0] === 'scripts')
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}
