import { z } from 'zod';
import { OrgSkillSchema } from './skills.ts';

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

export const OrgSkillDetailSchema = z.object({
  skill: OrgSkillSchema,
  instructions: z.string(),
  files: z.array(SkillFileContentSchema),
  version: z.number().int().positive(),
});
export type OrgSkillDetail = z.infer<typeof OrgSkillDetailSchema>;

export const GetOrgSkillResponseSchema = OrgSkillDetailSchema;
export type GetOrgSkillResponse = z.infer<typeof GetOrgSkillResponseSchema>;

export const UpdateOrgSkillBodySchema = z
  .object({
    description: z.string().trim().min(1).max(2000).optional(),
    whenToUse: z.string().trim().min(1).max(500).optional(),
    instructions: z.string().trim().min(1).optional(),
    files: z.array(SkillFileContentSchema).max(200).optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .refine(
    (value) =>
      value.description !== undefined ||
      value.whenToUse !== undefined ||
      value.instructions !== undefined ||
      value.files !== undefined,
    'at least one of description, whenToUse, instructions or files is required',
  );
export type UpdateOrgSkillBody = z.infer<typeof UpdateOrgSkillBodySchema>;

export const UpdateOrgSkillResponseSchema = OrgSkillDetailSchema;
export type UpdateOrgSkillResponse = z.infer<typeof UpdateOrgSkillResponseSchema>;

export const OrgSkillVersionSourceSchema = z.enum([
  'create',
  'manual',
  'agent',
  'proposal',
  'rollback',
  'baseline',
]);
export type OrgSkillVersionSource = z.infer<typeof OrgSkillVersionSourceSchema>;

export const OrgSkillVersionSummarySchema = z.object({
  version: z.number().int().positive(),
  createdAt: z.string().min(1),
  author: z.string().min(1),
  source: OrgSkillVersionSourceSchema,
  description: z.string(),
  whenToUse: z.string().optional(),
  note: z.string().optional(),
  instructionsChars: z.number().int().nonnegative(),
  fileCount: z.number().int().nonnegative(),
});
export type OrgSkillVersionSummary = z.infer<typeof OrgSkillVersionSummarySchema>;

export const OrgSkillVersionSchema = OrgSkillVersionSummarySchema.extend({
  instructions: z.string(),
  files: z.array(SkillFileContentSchema),
});
export type OrgSkillVersion = z.infer<typeof OrgSkillVersionSchema>;

export const ListOrgSkillVersionsResponseSchema = z.object({
  versions: z.array(OrgSkillVersionSummarySchema),
});
export type ListOrgSkillVersionsResponse = z.infer<typeof ListOrgSkillVersionsResponseSchema>;

export const GetOrgSkillVersionResponseSchema = z.object({
  version: OrgSkillVersionSchema,
});
export type GetOrgSkillVersionResponse = z.infer<typeof GetOrgSkillVersionResponseSchema>;

export const RollbackOrgSkillBodySchema = z.object({
  version: z.number().int().positive(),
  note: z.string().trim().max(2000).optional(),
});
export type RollbackOrgSkillBody = z.infer<typeof RollbackOrgSkillBodySchema>;

export const OrgSkillDiffQuerySchema = z.object({
  from: z.coerce.number().int().positive(),
  to: z.coerce.number().int().positive(),
});
export type OrgSkillDiffQuery = z.infer<typeof OrgSkillDiffQuerySchema>;

export const OrgSkillDiffEntrySchema = z.object({
  path: z.string().min(1),
  before: z.string().nullable(),
  after: z.string().nullable(),
});
export type OrgSkillDiffEntry = z.infer<typeof OrgSkillDiffEntrySchema>;

export const OrgSkillDiffResponseSchema = z.object({
  from: z.number().int().positive(),
  to: z.number().int().positive(),
  entries: z.array(OrgSkillDiffEntrySchema),
});
export type OrgSkillDiffResponse = z.infer<typeof OrgSkillDiffResponseSchema>;

export const SkillProposalStatusSchema = z.enum(['pending', 'approved', 'rejected']);
export type SkillProposalStatus = z.infer<typeof SkillProposalStatusSchema>;

export const SkillProposalAuthorKindSchema = z.enum(['agent', 'user', 'system']);
export type SkillProposalAuthorKind = z.infer<typeof SkillProposalAuthorKindSchema>;

export const SkillProposalContentSchema = z.object({
  description: z.string().trim().min(1).optional(),
  whenToUse: z.string().trim().min(1).max(500).optional(),
  instructions: z.string().trim().min(1).optional(),
  files: z.array(SkillFileContentSchema).optional(),
});
export type SkillProposalContent = z.infer<typeof SkillProposalContentSchema>;

export const SkillProposalBaseSchema = z.object({
  description: z.string(),
  whenToUse: z.string().optional(),
  instructions: z.string(),
  files: z.array(SkillFileContentSchema),
});
export type SkillProposalBase = z.infer<typeof SkillProposalBaseSchema>;

export const SkillProposalSchema = z.object({
  id: z.string().min(1),
  skillName: z.string().min(1),
  baseVersion: z.number().int().positive().nullable(),
  rationale: z.string(),
  author: z.string().min(1),
  authorKind: SkillProposalAuthorKindSchema,
  threadId: z.string().nullable(),
  createdAt: z.string().min(1),
  base: SkillProposalBaseSchema,
  proposed: SkillProposalContentSchema,
  status: SkillProposalStatusSchema,
  decidedAt: z.string().min(1).nullable(),
  decidedBy: z.string().nullable(),
  decidedNote: z.string().nullable(),
  appliedVersion: z.number().int().positive().nullable(),
});
export type SkillProposal = z.infer<typeof SkillProposalSchema>;

export const ListSkillProposalsQuerySchema = z.object({
  status: SkillProposalStatusSchema.optional(),
  skillName: z.string().min(1).optional(),
});
export type ListSkillProposalsQuery = z.infer<typeof ListSkillProposalsQuerySchema>;

export const ListSkillProposalsResponseSchema = z.object({
  proposals: z.array(SkillProposalSchema),
});
export type ListSkillProposalsResponse = z.infer<typeof ListSkillProposalsResponseSchema>;

export const GetSkillProposalResponseSchema = z.object({
  proposal: SkillProposalSchema,
});
export type GetSkillProposalResponse = z.infer<typeof GetSkillProposalResponseSchema>;

export const RejectSkillProposalBodySchema = z.object({
  note: z.string().trim().max(2000).optional(),
});
export type RejectSkillProposalBody = z.infer<typeof RejectSkillProposalBodySchema>;
