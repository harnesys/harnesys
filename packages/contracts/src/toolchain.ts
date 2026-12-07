import { z } from 'zod';
import type { ToolchainSettings } from './org-settings.ts';
import { ToolchainModeSchema } from './org-settings.ts';

export const ToolchainShellKindSchema = z.enum(['zsh', 'bash', 'fish', 'sh']);
export type ToolchainShellKind = z.infer<typeof ToolchainShellKindSchema>;

export const ToolchainShellSchema = z.object({
  path: z.string(),
  kind: ToolchainShellKindSchema,
});
export type ToolchainShell = z.infer<typeof ToolchainShellSchema>;

export const TOOLCHAIN_LANGUAGES = ['node', 'python', 'rust', 'go'] as const;
export const ToolchainLanguageSchema = z.enum(TOOLCHAIN_LANGUAGES);
export type ToolchainLanguage = z.infer<typeof ToolchainLanguageSchema>;

export const TOOLCHAIN_RUNTIME_SETTING_KEY = {
  node: 'node',
  python: 'python',
  rust: 'rust',
  go: 'go',
} as const satisfies Record<ToolchainLanguage, keyof ToolchainSettings>;

export const ToolchainInstallerSchema = z.enum(['bundled', 'uv', 'pyenv', 'rustup']);
export type ToolchainInstaller = z.infer<typeof ToolchainInstallerSchema>;

export const ToolchainInstallersSchema = z.object({
  node: ToolchainInstallerSchema,
  python: ToolchainInstallerSchema.nullable(),
  rust: ToolchainInstallerSchema.nullable(),
  go: ToolchainInstallerSchema,
});
export type ToolchainInstallers = z.infer<typeof ToolchainInstallersSchema>;

export const ToolchainRuntimeActionSchema = z.enum(['update', 'reinstall', 'remove']);
export type ToolchainRuntimeAction = z.infer<typeof ToolchainRuntimeActionSchema>;

export const ToolchainRuntimeVersionSchema = z.object({
  id: z.string(),
  language: ToolchainLanguageSchema,
  manager: z.string(),
  version: z.string(),
  binDir: z.string(),
  actions: z.array(ToolchainRuntimeActionSchema),
});
export type ToolchainRuntimeVersion = z.infer<typeof ToolchainRuntimeVersionSchema>;

export const ToolchainActiveRuntimesSchema = z.object({
  node: z.string().nullable(),
  python: z.string().nullable(),
  rust: z.string().nullable(),
  go: z.string().nullable(),
});
export type ToolchainActiveRuntimes = z.infer<typeof ToolchainActiveRuntimesSchema>;

export const ToolchainCommandSourceSchema = z.enum(['override', 'path', 'missing']);
export type ToolchainCommandSource = z.infer<typeof ToolchainCommandSourceSchema>;

export const ToolchainCommandStatusSchema = z.object({
  command: z.string(),
  serverId: z.string().optional(),
  resolvedPath: z.string().nullable(),
  source: ToolchainCommandSourceSchema,
});
export type ToolchainCommandStatus = z.infer<typeof ToolchainCommandStatusSchema>;

export const ToolchainDiscoverySchema = z.object({
  shells: z.array(ToolchainShellSchema),
  runtimes: z.array(ToolchainRuntimeVersionSchema),
  activeRuntimes: ToolchainActiveRuntimesSchema,
  installers: ToolchainInstallersSchema,
  effectiveDirs: z.array(z.string()),
  commands: z.array(ToolchainCommandStatusSchema),
  mode: ToolchainModeSchema,
});
export type ToolchainDiscovery = z.infer<typeof ToolchainDiscoverySchema>;

export const ToolchainRuntimeMutationResponseSchema = z.object({
  runtime: ToolchainRuntimeVersionSchema,
  discovery: ToolchainDiscoverySchema,
  changed: z.boolean(),
});
export type ToolchainRuntimeMutationResponse = z.infer<
  typeof ToolchainRuntimeMutationResponseSchema
>;

export const ToolchainRuntimeInstallBodySchema = z.object({
  language: ToolchainLanguageSchema,
  version: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/, 'use a version like 24, 24.11.0, or 3.12'),
});
export type ToolchainRuntimeInstallBody = z.infer<typeof ToolchainRuntimeInstallBodySchema>;
