import { z } from 'zod';
import { PluginDiagnosticSchema } from './plugins.ts';

export const LspServerStatusSchema = z.enum(['live', 'off', 'error']);
export type LspServerStatus = z.infer<typeof LspServerStatusSchema>;

export const LspServerRoleSchema = z.enum(['intelligence', 'lint']);
export type LspServerRole = z.infer<typeof LspServerRoleSchema>;

export const LspRuntimeSettingsSchema = z.object({
  idleTimeoutMinutes: z.number().int().min(0).max(240),
  maxSessions: z.number().int().min(1).max(32),
});
export type LspRuntimeSettings = z.infer<typeof LspRuntimeSettingsSchema>;

export const OrgLspEntrySchema = z.object({
  serverId: z.string().min(1),
  origin: z.string().min(1),
  role: LspServerRoleSchema,
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  extensionToLanguage: z.record(z.string(), z.string()),
  disabled: z.boolean(),
  granted: z.boolean(),
  binaryOk: z.boolean(),
  status: LspServerStatusSchema,
  lastError: z.string().optional(),
});
export type OrgLspEntry = z.infer<typeof OrgLspEntrySchema>;

export const LspCatalogEntrySchema = z.object({
  serverId: z.string().min(1),
  label: z.string().min(1),
  description: z.string().min(1),
  role: LspServerRoleSchema,
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  extensionToLanguage: z.record(z.string(), z.string()),
  install: z.string().min(1),
  installable: z.boolean(),
  installed: z.boolean(),
  binaryOk: z.boolean(),
});
export type LspCatalogEntry = z.infer<typeof LspCatalogEntrySchema>;

export const OrgLspListResponseSchema = z.object({
  servers: z.array(OrgLspEntrySchema),
  diagnostics: z.array(PluginDiagnosticSchema),
  runtime: LspRuntimeSettingsSchema,
  catalog: z.array(LspCatalogEntrySchema).optional(),
  raw: z.unknown().optional(),
});
export type OrgLspListResponse = z.infer<typeof OrgLspListResponseSchema>;

export const PutOrgLspBodySchema = z.unknown();
export type PutOrgLspBody = z.infer<typeof PutOrgLspBodySchema>;

export const PutOrgLspRuntimeBodySchema = LspRuntimeSettingsSchema;
export type PutOrgLspRuntimeBody = z.infer<typeof PutOrgLspRuntimeBodySchema>;

export const UpsertOrgLspServerBodySchema = z.object({
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  extensionToLanguage: z.record(z.string(), z.string()).optional(),
  role: LspServerRoleSchema.optional(),
});
export type UpsertOrgLspServerBody = z.infer<typeof UpsertOrgLspServerBodySchema>;
