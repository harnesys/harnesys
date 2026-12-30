import { z } from 'zod';
import { OrgIdSchema } from './org-machine.ts';

export const SkillSidecarSchema = z.object({
  url: z.string().min(1),
  ref: z.string().optional(),
  subPath: z.string().min(1),
  revision: z.string().min(1),
  installedAt: z.string().min(1),
});
export type SkillSidecar = z.infer<typeof SkillSidecarSchema>;

export const SkillOriginSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('org') }),
  z.object({ kind: z.literal('system') }),
  z.object({ kind: z.literal('host') }),
  z.object({ kind: z.literal('personal') }),
  z.object({
    kind: z.literal('source'),
    sourcePath: z.string().min(1),
    sourceName: z.string(),
    relativePath: z.string(),
    outsideContainer: z.boolean(),
  }),
  z.object({
    kind: z.literal('plugin'),
    pluginName: z.string().min(1),
    status: z.string().optional(),
    inertReason: z.string().optional(),
  }),
]);
export type SkillOrigin = z.infer<typeof SkillOriginSchema>;

export const OrgSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  whenToUse: z.string().optional(),
  origin: SkillOriginSchema,
  path: z.string().optional(),
  installedFrom: z.string().optional(),
  canDelete: z.boolean(),
  canUpdate: z.boolean(),
  loadable: z.boolean(),
  updateAvailable: z.boolean().optional(),
  lintWarnings: z.array(z.string()).optional(),
});
export type OrgSkill = z.infer<typeof OrgSkillSchema>;

export const EffectiveSkillSchema = OrgSkillSchema.extend({
  granted: z.boolean(),
});
export type EffectiveSkill = z.infer<typeof EffectiveSkillSchema>;

export const ListEffectiveSkillsResponseSchema = z.object({
  skills: z.array(EffectiveSkillSchema),
});
export type ListEffectiveSkillsResponse = z.infer<typeof ListEffectiveSkillsResponseSchema>;

export const DiscoverSkillsBodySchema = z.object({
  url: z.string().min(3),
  ref: z.string().min(1).max(128).optional(),
});
export type DiscoverSkillsBody = z.infer<typeof DiscoverSkillsBodySchema>;

export const SkillCandidateSchema = z.object({
  name: z.string(),
  description: z.string(),
  subPath: z.string(),
  outsideContainer: z.boolean(),
  invalidReason: z.string().optional(),
});
export type SkillCandidate = z.infer<typeof SkillCandidateSchema>;

export const DiscoverSkillsResponseSchema = z.object({
  revision: z.string(),
  candidates: z.array(SkillCandidateSchema),
  diagnostics: z.array(z.object({ subPath: z.string(), reason: z.string() })),
});
export type DiscoverSkillsResponse = z.infer<typeof DiscoverSkillsResponseSchema>;

export const InstallSkillsBodySchema = z.object({
  url: z.string().min(3),
  ref: z.string().min(1).max(128).optional(),
  revision: z.string().min(1),
  selections: z.array(z.string().min(1)).min(1).max(50),
});
export type InstallSkillsBody = z.infer<typeof InstallSkillsBodySchema>;

export const InstallSkillsResponseSchema = z.object({
  installed: z.array(OrgSkillSchema),
  conflicts: z.array(z.string()),
});
export type InstallSkillsResponse = z.infer<typeof InstallSkillsResponseSchema>;

export const SkillSearchHitSchema = z.object({
  id: z.string(),
  source: z.string(),
  skillId: z.string(),
  name: z.string(),
  installs: z.number(),
  installUrl: z.string(),
  isDuplicate: z.boolean().optional(),
});
export type SkillSearchHit = z.infer<typeof SkillSearchHitSchema>;

export const SkillSearchResponseSchema = z.object({
  results: z.array(SkillSearchHitSchema),
  degraded: z.boolean().optional(),
  hint: z.string().optional(),
});
export type SkillSearchResponse = z.infer<typeof SkillSearchResponseSchema>;

export const ListOrgSkillsResponseSchema = z.object({
  skills: z.array(OrgSkillSchema),
});
export type ListOrgSkillsResponse = z.infer<typeof ListOrgSkillsResponseSchema>;

export const SkillFileContentSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .refine((value) => {
      if (
        value.length === 0 ||
        value.startsWith('/') ||
        value.includes('\\') ||
        value.includes('\0')
      ) {
        return false;
      }
      const parts = value.split('/');
      if (parts.some((part) => part.length === 0 || part === '.' || part === '..')) {
        return false;
      }
      if (parts.some((part) => part.startsWith('.'))) {
        return false;
      }
      return value !== 'SKILL.md';
    }, 'file path must be a relative path under the skill directory (not SKILL.md or a dotfile)'),
  content: z.string(),
});
export type SkillFileContent = z.infer<typeof SkillFileContentSchema>;

export const CreateOrgSkillBodySchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'skill name must be kebab-case ([a-z0-9][a-z0-9-]*)'),
  description: z.string().trim().min(1),
  whenToUse: z.string().trim().min(1).max(500),
  instructions: z.string().trim().min(1),
  files: z.array(SkillFileContentSchema).max(200).optional(),
});
export type CreateOrgSkillBody = z.infer<typeof CreateOrgSkillBodySchema>;

export const CreateOrgSkillResponseSchema = z.object({
  skill: OrgSkillSchema,
});
export type CreateOrgSkillResponse = z.infer<typeof CreateOrgSkillResponseSchema>;

export const OrgSkillsParamsSchema = z.object({
  orgId: OrgIdSchema,
});
export type OrgSkillsParams = z.infer<typeof OrgSkillsParamsSchema>;

export const EffectiveSkillsQuerySchema = z.object({
  agentId: z.string().min(1),
});
export type EffectiveSkillsQuery = z.infer<typeof EffectiveSkillsQuerySchema>;
