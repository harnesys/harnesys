import { z } from 'zod';

export const PackCatalogToolActionSchema = z.object({
  name: z.string().min(1),
  operations: z.array(z.string()).optional(),
  defaultGate: z.enum(['allow', 'ask', 'deny']).optional(),
});
export type PackCatalogToolAction = z.infer<typeof PackCatalogToolActionSchema>;

export const PackCatalogToolSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  actions: z.array(PackCatalogToolActionSchema).optional(),
  defaultGate: z.enum(['allow', 'ask', 'deny']).optional(),
});
export type PackCatalogTool = z.infer<typeof PackCatalogToolSchema>;

export const PackCatalogEntrySchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string(),
  icon: z.string().optional(),
  hasSettings: z.boolean(),
  tools: z.array(PackCatalogToolSchema),
  skills: z.array(z.string()),
});
export type PackCatalogEntry = z.infer<typeof PackCatalogEntrySchema>;

export const ListOrgCapabilitiesResponseSchema = z.object({
  capabilities: z.array(PackCatalogEntrySchema),
});
export type ListOrgCapabilitiesResponse = z.infer<typeof ListOrgCapabilitiesResponseSchema>;

export const OrgToolSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  group: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
});
export type OrgTool = z.infer<typeof OrgToolSchema>;

export const ListOrgToolsResponseSchema = z.object({
  tools: z.array(OrgToolSchema),
});
export type ListOrgToolsResponse = z.infer<typeof ListOrgToolsResponseSchema>;

export const ExplainKindSchema = z.enum([
  'tool',
  'pack',
  'skill',
  'mcp',
  'hook',
  'subagent',
  'note',
  'path',
]);
export type ExplainKind = z.infer<typeof ExplainKindSchema>;

export const ExplainStatusSchema = z.enum([
  'granted',
  'deferred',
  'disabled',
  'misconfigured',
  'runtime-unavailable',
  'dropped-by-mode',
  'denied-by-universe',
  'denied-by-permission',
  'overrode-host',
]);
export type ExplainStatus = z.infer<typeof ExplainStatusSchema>;

export const ExplainEntrySchema = z.object({
  item: z.string().min(1),
  kind: ExplainKindSchema,
  source: z.string().min(1),
  status: ExplainStatusSchema,
  reason: z.string(),
});
export type ExplainEntry = z.infer<typeof ExplainEntrySchema>;

export const AgentCapabilityRegistryEntrySchema = z.object({
  name: z.string().min(1),
  exposure: z.enum(['direct', 'deferred']),
  source: z.string().min(1),
  defaultGate: z.enum(['allow', 'ask', 'deny']).optional(),
});
export type AgentCapabilityRegistryEntry = z.infer<typeof AgentCapabilityRegistryEntrySchema>;

export const AgentRosterEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  parentId: z.string().nullable().optional(),
});
export type AgentRosterEntry = z.infer<typeof AgentRosterEntrySchema>;

export const AgentCapabilityIssueSchema = z.object({
  pack: z.string().nullable(),
  reason: z.string(),
});
export type AgentCapabilityIssue = z.infer<typeof AgentCapabilityIssueSchema>;

export const AgentCapabilitiesViewSchema = z.object({
  explain: z.array(ExplainEntrySchema),
  registry: z.array(AgentCapabilityRegistryEntrySchema),
  subagents: z.array(AgentRosterEntrySchema),
  issues: z.array(AgentCapabilityIssueSchema).optional(),
  tools: z
    .object({
      requested: z.array(z.string()),
      granted: z.array(z.string()),
      missing: z.array(z.string()),
    })
    .optional(),
});
export type AgentCapabilitiesView = z.infer<typeof AgentCapabilitiesViewSchema>;
