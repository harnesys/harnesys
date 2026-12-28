import { z } from 'zod';
import {
  AgentConfigSchema,
  type AgentHook,
  AgentHooksSchema,
  AgentPublicSchema,
  AgentSourceLevelSchema,
} from './domains-agents.ts';
import { McpTransportKindSchema } from './mcp.ts';
import { PresetSlugSchema, SemverSchema } from './preset-id.ts';
import { SkillSidecarSchema } from './skills.ts';
import { WorkspaceRefSchema } from './workspace-ref.ts';

export const AGENT_PRESET_KIND = 'harnesys.agent-preset';
export const AGENT_PRESET_FORMAT_VERSION = 1;
export const AGENT_PRESET_ARCHIVE_EXTENSION = '.agent-preset.zip';
export const AGENT_PRESET_MAX_ARCHIVE_BYTES = 8 * 1024 * 1024;
export const AGENT_PRESET_MAX_BYTES = 8 * 1024 * 1024;
export const AGENT_PRESET_MAX_AGENTS = 64;
export const AGENT_PRESET_MAX_DEPTH = 6;
export const AGENT_PRESET_MAX_SKILL_FILES = 200;
export const AGENT_PRESET_MAX_SKILL_FILE_BYTES = 512 * 1024;

/** Kept as aliases for callers that still share the agent dependency limits. */
export const AGENT_BUNDLE_MAX_BYTES = AGENT_PRESET_MAX_BYTES;
export const AGENT_BUNDLE_MAX_AGENTS = AGENT_PRESET_MAX_AGENTS;
export const AGENT_BUNDLE_MAX_DEPTH = AGENT_PRESET_MAX_DEPTH;
export const AGENT_BUNDLE_MAX_SKILL_FILES = AGENT_PRESET_MAX_SKILL_FILES;
export const AGENT_BUNDLE_MAX_SKILL_FILE_BYTES = AGENT_PRESET_MAX_SKILL_FILE_BYTES;

const RelativePathSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (value) =>
      !value.startsWith('/') &&
      !value.includes('\\') &&
      !value.includes('\0') &&
      value.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..'),
    'file path must be a safe relative path',
  );

export const AgentBundleSkillFileSchema = z.object({
  path: RelativePathSchema,
  content: z.string().max(AGENT_BUNDLE_MAX_SKILL_FILE_BYTES),
});
export type AgentBundleSkillFile = z.infer<typeof AgentBundleSkillFileSchema>;

export const AgentBundleSkillSchema = z
  .object({
    name: z.string().min(1).max(128),
    description: z.string().optional(),
    whenToUse: z.string().optional(),
    files: z.array(AgentBundleSkillFileSchema).min(1).max(AGENT_BUNDLE_MAX_SKILL_FILES),
    sidecar: SkillSidecarSchema.optional(),
  })
  .superRefine((skill, ctx) => {
    const paths = new Set<string>();
    for (const file of skill.files) {
      if (paths.has(file.path)) {
        ctx.addIssue({
          code: 'custom',
          path: ['files'],
          message: `duplicate skill file path: ${file.path}`,
        });
      }
      paths.add(file.path);
    }
    if (!paths.has('SKILL.md')) {
      ctx.addIssue({
        code: 'custom',
        path: ['files'],
        message: 'bundled skill must include SKILL.md',
      });
    }
  });
export type AgentBundleSkill = z.infer<typeof AgentBundleSkillSchema>;

export const AgentPresetSkillMetaSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().optional(),
  whenToUse: z.string().optional(),
  sidecar: SkillSidecarSchema.optional(),
});
export type AgentPresetSkillMeta = z.infer<typeof AgentPresetSkillMetaSchema>;

export const AgentBundleMcpServerSchema = z
  .object({
    serverId: z.string().min(1),
    enabled: z.boolean().optional(),
    transport: McpTransportKindSchema,
    command: z.string().min(1).optional(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    url: z.string().min(1).optional(),
    headers: z.record(z.string(), z.string()).optional(),
  })
  .superRefine((server, ctx) => {
    if (
      server.transport === 'stdio' &&
      (server.command === undefined || server.command.length === 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['command'],
        message: 'stdio transport requires command',
      });
    }
    if (server.transport !== 'stdio' && (server.url === undefined || server.url.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: `${server.transport} transport requires url`,
      });
    }
  });
export type AgentBundleMcpServer = z.infer<typeof AgentBundleMcpServerSchema>;

export const AgentBundleSourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullable(),
  shared: z.boolean(),
  level: AgentSourceLevelSchema.optional(),
});
export type AgentBundleSource = z.infer<typeof AgentBundleSourceSchema>;

export const AgentBundleExecutionProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullable(),
});
export type AgentBundleExecutionProfile = z.infer<typeof AgentBundleExecutionProfileSchema>;

export interface AgentBundleAgent {
  name: string;
  role: string;
  instructions: string;
  budgetUsdDaily?: number | null;
  config: Record<string, unknown>;
  hooks: AgentHook[];
  skills: string[];
  mcpServers: string[];
  enabledPlugins: Record<string, boolean>;
  defaultModeId?: string | null;
  defaultWorkspaceRef?: z.infer<typeof WorkspaceRefSchema> | null;
  sources: AgentBundleSource[];
  secretNames: string[];
  executionProfile?: AgentBundleExecutionProfile | null;
  departmentName?: string | null;
  sourceAgentId?: string;
  subagents: AgentBundleAgent[];
}

export const AgentBundleAgentSchema: z.ZodType<AgentBundleAgent> = z.lazy(() =>
  z.object({
    name: z.string().trim().min(1),
    role: z.string().trim().min(1),
    instructions: z.string(),
    budgetUsdDaily: z.number().finite().nonnegative().nullable().optional(),
    config: AgentConfigSchema.default({}),
    hooks: AgentHooksSchema.default([]),
    skills: z.array(z.string()).default([]),
    mcpServers: z.array(z.string()).default([]),
    enabledPlugins: z.record(z.string(), z.boolean()).default({}),
    defaultModeId: z.string().nullable().optional(),
    defaultWorkspaceRef: WorkspaceRefSchema.nullable().optional(),
    sources: z.array(AgentBundleSourceSchema).default([]),
    secretNames: z.array(z.string()).default([]),
    executionProfile: AgentBundleExecutionProfileSchema.nullable().optional(),
    departmentName: z.string().nullable().optional(),
    sourceAgentId: z.string().min(1).optional(),
    subagents: z.array(AgentBundleAgentSchema).default([]),
  }),
);

/** The complete portable agent payload stored by every agent preset. */
export const AgentPresetBodySchema = z.object({
  agent: AgentBundleAgentSchema,
  skills: z.array(AgentBundleSkillSchema).default([]),
  mcpServers: z.array(AgentBundleMcpServerSchema).default([]),
});
export type AgentPresetBody = z.infer<typeof AgentPresetBodySchema>;

/**
 * On-disk `preset.json` inside an agent preset archive (or unpacked system
 * preset directory). Skill file contents live under `skills/<name>/...` as
 * regular files next to this manifest.
 */
export const AgentPresetManifestSchema = z.object({
  formatVersion: z.literal(AGENT_PRESET_FORMAT_VERSION),
  kind: z.literal(AGENT_PRESET_KIND),
  slug: PresetSlugSchema,
  version: SemverSchema,
  description: z.string().optional(),
  author: z.string().optional(),
  tags: z.array(z.string()).default([]),
  exportedAt: z.string().optional(),
  source: z
    .object({
      appVersion: z.string().optional(),
      orgId: z.string().optional(),
      agentId: z.string().optional(),
    })
    .optional(),
  agent: AgentBundleAgentSchema,
  skills: z.array(AgentPresetSkillMetaSchema).default([]),
  mcpServers: z.array(AgentBundleMcpServerSchema).default([]),
});
export type AgentPresetManifest = z.infer<typeof AgentPresetManifestSchema>;

export const AgentBundleDependencyKindSchema = z.enum([
  'skill',
  'mcp',
  'plugin',
  'secret',
  'source',
  'mode',
  'executionProfile',
  'department',
  'workspace',
]);
export type AgentBundleDependencyKind = z.infer<typeof AgentBundleDependencyKindSchema>;

export const AgentBundleDependencyStatusSchema = z.enum([
  'ready',
  'bundled',
  'missing',
  'conflict',
]);
export type AgentBundleDependencyStatus = z.infer<typeof AgentBundleDependencyStatusSchema>;

export const AgentBundleDependencyActionSchema = z.enum([
  'none',
  'install-bundled',
  'resolve-skill-conflict',
  'search-skill',
  'configure-mcp',
  'install-plugin',
  'provide-secret',
  'attach-source',
  'create-mode',
  'create-execution-profile',
  'assign-department',
  'provide-workspace',
]);
export type AgentBundleDependencyAction = z.infer<typeof AgentBundleDependencyActionSchema>;

export const AgentBundleDependencySchema = z.object({
  kind: AgentBundleDependencyKindSchema,
  name: z.string().min(1),
  status: AgentBundleDependencyStatusSchema,
  action: AgentBundleDependencyActionSchema,
  requiredBy: z.array(z.string()),
  detail: z.string().optional(),
  mcpServer: AgentBundleMcpServerSchema.optional(),
});
export type AgentBundleDependency = z.infer<typeof AgentBundleDependencySchema>;

export const AgentBundleSummarySchema = z.object({
  name: z.string().min(1),
  role: z.string().min(1),
  agentCount: z.number().int().positive(),
  subagentCount: z.number().int().nonnegative(),
  bundledSkillCount: z.number().int().nonnegative(),
  mcpDefinitionCount: z.number().int().nonnegative(),
  hookCount: z.number().int().nonnegative(),
});
export type AgentBundleSummary = z.infer<typeof AgentBundleSummarySchema>;

export const AgentBundleAnalysisSchema = z.object({
  bundle: AgentBundleSummarySchema,
  dependencies: z.array(AgentBundleDependencySchema),
  warnings: z.array(z.string()),
  canImport: z.boolean(),
});
export type AgentBundleAnalysis = z.infer<typeof AgentBundleAnalysisSchema>;

export const ImportAgentPresetResponseSchema = z.object({
  rootAgentId: z.string().uuid(),
  agents: z.array(AgentPublicSchema),
  installedSkills: z.array(z.string()),
  dependencies: z.array(AgentBundleDependencySchema),
  warnings: z.array(z.string()),
});
export type ImportAgentPresetResponse = z.infer<typeof ImportAgentPresetResponseSchema>;
