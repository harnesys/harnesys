import { z } from 'zod';
import { EntityColorOrHexSchema } from './entity-colors.ts';

export const OrgIdSchema = z.string().uuid();
export type OrgId = z.infer<typeof OrgIdSchema>;

export const MachineOrgRoleSchema = z.enum(['relay', 'worker']);
export type MachineOrgRole = z.infer<typeof MachineOrgRoleSchema>;

export const MachineOrgEntrySchema = z.object({
  orgId: OrgIdSchema,
  name: z.string().min(1),
  description: z.string().max(500).default(''),
  color: EntityColorOrHexSchema.nullable().optional(),
  role: MachineOrgRoleSchema,
  relayUrl: z.string().min(1).nullable().optional(),
});
export type MachineOrgEntry = z.infer<typeof MachineOrgEntrySchema>;

export const CreateOrgBodySchema = z.object({
  name: z.string().min(1),
  workspacePath: z.string().min(1).optional(),
});
export type CreateOrgBody = z.infer<typeof CreateOrgBodySchema>;

export const UpdateOrgBodySchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().max(500).optional(),
    color: EntityColorOrHexSchema.nullable().optional(),
  })
  .refine(
    (body) => body.name !== undefined || body.description !== undefined || body.color !== undefined,
    {
      message: 'at least one of name, description or color is required',
    },
  );
export type UpdateOrgBody = z.infer<typeof UpdateOrgBodySchema>;

export const OrgMachineFileSchema = z.object({
  version: z.literal(1),
  orgs: z.array(MachineOrgEntrySchema),
  activeOrgId: OrgIdSchema.nullable(),
});
export type OrgMachineFile = z.infer<typeof OrgMachineFileSchema>;

export const ORG_BACKUP_FORMAT = 'harnesys-org-backup';
export const ORG_BACKUP_VERSION = 2;

export const SourceBackupKindSchema = z.enum(['git', 'folder', 'cloud']);
export type SourceBackupKind = z.infer<typeof SourceBackupKindSchema>;

export const OrgBackupFileDigestSchema = z.object({
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().length(64),
});
export type OrgBackupFileDigest = z.infer<typeof OrgBackupFileDigestSchema>;

export const OrgBackupSourceWorktreeSchema = z.object({
  id: z.string().uuid(),
  path: z.string().min(1),
});
export type OrgBackupSourceWorktree = z.infer<typeof OrgBackupSourceWorktreeSchema>;

export const OrgBackupSourceEntrySchema = z.object({
  sourceId: z.string().uuid(),
  name: z.string().min(1),
  hostId: z.string().uuid(),
  path: z.string().min(1),
  kind: SourceBackupKindSchema,
  include: z.literal(true),
  worktrees: z.array(OrgBackupSourceWorktreeSchema),
});
export type OrgBackupSourceEntry = z.infer<typeof OrgBackupSourceEntrySchema>;

export const OrgBackupManifestSchema = z.object({
  format: z.literal(ORG_BACKUP_FORMAT),
  version: z.literal(ORG_BACKUP_VERSION),
  createdAt: z.string().datetime(),
  orgId: OrgIdSchema,
  orgName: z.string().min(1),
  originHostId: z.string().uuid(),
  originDataDir: z.string().min(1),
  orgDb: OrgBackupFileDigestSchema,
  data: OrgBackupFileDigestSchema.nullable(),
  sources: z.array(OrgBackupSourceEntrySchema),
});
export type OrgBackupManifest = z.infer<typeof OrgBackupManifestSchema>;

export const OrgsListResponseSchema = z.object({
  orgs: z.array(MachineOrgEntrySchema),
  activeOrgId: OrgIdSchema.nullable(),
});
export type OrgsListResponse = z.infer<typeof OrgsListResponseSchema>;
