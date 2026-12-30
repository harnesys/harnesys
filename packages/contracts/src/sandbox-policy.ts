import { z } from 'zod';

export const SANDBOX_PATHS_MAX = 64;
export const SANDBOX_PATH_MAX_LEN = 1024;

export const SandboxPolicyModeSchema = z.enum(['off', 'os']);
export type SandboxPolicyMode = z.infer<typeof SandboxPolicyModeSchema>;

export const SandboxBackendSchema = z.enum(['auto', 'seatbelt', 'bubblewrap']);
export type SandboxBackend = z.infer<typeof SandboxBackendSchema>;

export const SandboxNetworkSchema = z.enum(['deny', 'allow']);
export type SandboxNetwork = z.infer<typeof SandboxNetworkSchema>;

export const SandboxEnvModeSchema = z.enum(['whitelist', 'inherit']);
export type SandboxEnvMode = z.infer<typeof SandboxEnvModeSchema>;

const SandboxPathSchema = z.string().min(1).max(SANDBOX_PATH_MAX_LEN);

export const OsSandboxPolicySchema = z
  .object({
    mode: z.literal('os'),
    backend: SandboxBackendSchema.optional(),
    network: SandboxNetworkSchema.optional(),
    writePaths: z.array(SandboxPathSchema).max(SANDBOX_PATHS_MAX).optional(),
    readPaths: z.array(SandboxPathSchema).max(SANDBOX_PATHS_MAX).optional(),
    env: SandboxEnvModeSchema.optional(),
    allowFallback: z.boolean().optional(),
  })
  .strict();
export type OsSandboxPolicy = z.infer<typeof OsSandboxPolicySchema>;

export const OffSandboxPolicySchema = z.object({ mode: z.literal('off') }).strict();
export type OffSandboxPolicy = z.infer<typeof OffSandboxPolicySchema>;

export const SandboxPolicySchema = z.discriminatedUnion('mode', [
  OffSandboxPolicySchema,
  OsSandboxPolicySchema,
]);
export type SandboxPolicy = z.infer<typeof SandboxPolicySchema>;

export const DEFAULT_SANDBOX_POLICY: SandboxPolicy = { mode: 'off' };

export const HostSandboxModeSchema = z.enum(['off', 'os']);
export type HostSandboxMode = z.infer<typeof HostSandboxModeSchema>;

export const DEFAULT_HOST_SANDBOX_MODE: HostSandboxMode = 'off';

export const SetDefaultHostSandboxModeBodySchema = z.object({
  mode: HostSandboxModeSchema,
});
export type SetDefaultHostSandboxModeBody = z.infer<typeof SetDefaultHostSandboxModeBodySchema>;

export function defaultSandboxPolicyForMode(mode: HostSandboxMode): SandboxPolicy {
  return mode === 'os' ? { mode: 'os' } : DEFAULT_SANDBOX_POLICY;
}

export function parseSandboxPolicy(value: unknown): SandboxPolicy {
  const parsed = SandboxPolicySchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_SANDBOX_POLICY;
}

/** Missing config means inherit. Invalid values become unrestricted. */
export function optionalSandboxPolicy(value: unknown): SandboxPolicy | null {
  if (value === undefined || value === null) {
    return null;
  }
  return parseSandboxPolicy(value);
}

export function sandboxPolicyApplies(
  isolation: 'host' | 'container',
  policy: SandboxPolicy,
): boolean {
  return isolation === 'host' && policy.mode === 'os';
}

export function resolveSandboxPolicy(input: {
  isolation: 'host' | 'container';
  profile?: SandboxPolicy | null;
  agent?: SandboxPolicy | null;
}): SandboxPolicy {
  if (input.isolation === 'container') {
    return DEFAULT_SANDBOX_POLICY;
  }
  return input.agent ?? input.profile ?? DEFAULT_SANDBOX_POLICY;
}
