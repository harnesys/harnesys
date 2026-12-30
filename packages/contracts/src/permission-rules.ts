import { z } from 'zod';
import { netHostPatternIssue } from './net-host.ts';
import { OrgIdSchema } from './org-machine.ts';

export const PermissionRuleKindSchema = z.enum([
  'fs-path',
  'shell-cmd',
  'op',
  'ssh-host',
  'net-host',
]);
export type PermissionRuleKind = z.infer<typeof PermissionRuleKindSchema>;

export const PermissionRuleEffectSchema = z.enum(['allow', 'deny']);
export type PermissionRuleEffect = z.infer<typeof PermissionRuleEffectSchema>;

export const PermissionRulePublicSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  agentId: z.string().uuid().nullable(),
  hostId: z.string().uuid().nullable(),
  kind: PermissionRuleKindSchema,
  pattern: z.string().min(1),
  action: z.enum(['read', 'edit']).nullable(),
  effect: PermissionRuleEffectSchema,
  decidedBy: z.string().nullable(),
  createdAt: z.string().min(1),
});
export type PermissionRulePublic = z.infer<typeof PermissionRulePublicSchema>;

export const ListPermissionRulesQuerySchema = z.object({
  agentId: z.string().uuid().optional(),
  kind: PermissionRuleKindSchema.optional(),
});
export type ListPermissionRulesQuery = z.infer<typeof ListPermissionRulesQuerySchema>;

export const ListPermissionRulesResponseSchema = z.object({
  items: z.array(PermissionRulePublicSchema),
});
export type ListPermissionRulesResponse = z.infer<typeof ListPermissionRulesResponseSchema>;

export function fileRulePatternIssue(pattern: string): string | undefined {
  if (pattern.startsWith('/')) {
    return undefined;
  }
  return 'File path rules must be absolute: start the pattern with "/" (for example /Users/me/Projects/**)';
}

export const CreatePermissionRuleBodySchema = z
  .object({
    agentId: z.string().uuid().nullable().optional(),
    hostId: z.string().uuid().nullable().optional(),
    kind: z.enum(['fs-path', 'shell-cmd', 'net-host']),
    pattern: z.string().trim().min(1),
    action: z.enum(['read', 'edit']).optional(),
    effect: PermissionRuleEffectSchema,
  })
  .superRefine((body, ctx) => {
    const issue = createPatternIssue(body.kind, body.pattern);
    if (issue === undefined) {
      return;
    }
    ctx.addIssue({ code: 'custom', path: ['pattern'], message: issue });
  });
export type CreatePermissionRuleBody = z.infer<typeof CreatePermissionRuleBodySchema>;

function createPatternIssue(
  kind: 'fs-path' | 'shell-cmd' | 'net-host',
  pattern: string,
): string | undefined {
  if (kind === 'fs-path') {
    return fileRulePatternIssue(pattern);
  }
  if (kind === 'net-host') {
    return netHostPatternIssue(pattern);
  }
  return undefined;
}
