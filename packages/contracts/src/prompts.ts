import { z } from 'zod';
import { OrgIdSchema } from './org-machine.ts';

export const PROMPT_NAME_MAX = 80;
export const PROMPT_DESCRIPTION_MAX = 20000;
export const PROMPT_AGENTS_MAX = 100;
export const PROMPT_SKILLS_MAX = 10;
export const PROMPT_ENHANCE_INPUT_MAX = 20000;

const PromptSkillNameSchema = z.string().regex(/^[A-Za-z0-9:_-]{1,120}$/);
const PromptSkillsSchema = z.array(PromptSkillNameSchema).max(PROMPT_SKILLS_MAX);

const PromptNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(PROMPT_NAME_MAX)
  .refine((value) => !/[/\\:\n\r]/.test(value), {
    message: 'prompt name cannot contain slashes, colons or newlines',
  });

export const PromptScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('org') }),
  z.object({
    kind: z.literal('agents'),
    agentIds: z.array(z.string().min(1)).min(1).max(PROMPT_AGENTS_MAX),
  }),
]);
export type PromptScope = z.infer<typeof PromptScopeSchema>;

export const PromptOriginSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('custom') }),
  z.object({ kind: z.literal('plugin'), pluginName: z.string().min(1) }),
]);
export type PromptOrigin = z.infer<typeof PromptOriginSchema>;

export const PromptSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  summary: z.string(),
  scope: PromptScopeSchema.optional(),
  skills: PromptSkillsSchema.default([]),
  origin: PromptOriginSchema,
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type Prompt = z.infer<typeof PromptSchema>;

export const ListPromptsQuerySchema = z.object({
  agentId: z.string().min(1).optional(),
});
export type ListPromptsQuery = z.infer<typeof ListPromptsQuerySchema>;

export const ListPromptsResponseSchema = z.object({
  prompts: z.array(PromptSchema),
});
export type ListPromptsResponse = z.infer<typeof ListPromptsResponseSchema>;

export const CreatePromptBodySchema = z.object({
  name: PromptNameSchema,
  description: z.string().trim().min(1).max(PROMPT_DESCRIPTION_MAX),
  scope: PromptScopeSchema.default({ kind: 'org' }),
  skills: PromptSkillsSchema.default([]),
});
export type CreatePromptBody = z.infer<typeof CreatePromptBodySchema>;

export const UpdatePromptBodySchema = z
  .object({
    name: PromptNameSchema.optional(),
    description: z.string().trim().min(1).max(PROMPT_DESCRIPTION_MAX).optional(),
    scope: PromptScopeSchema.optional(),
    skills: PromptSkillsSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'update requires at least one field',
  });
export type UpdatePromptBody = z.infer<typeof UpdatePromptBodySchema>;

export const PromptParamsSchema = z.object({
  orgId: OrgIdSchema,
});
export type PromptParams = z.infer<typeof PromptParamsSchema>;

export const EnhancePromptBodySchema = z.object({
  text: z.string().trim().min(1).max(PROMPT_ENHANCE_INPUT_MAX),
});
export type EnhancePromptBody = z.infer<typeof EnhancePromptBodySchema>;
