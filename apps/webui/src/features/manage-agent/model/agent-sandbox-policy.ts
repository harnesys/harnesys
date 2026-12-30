import type { SandboxPolicy } from '@harnesys/contracts';

export const AGENT_SANDBOX_POLICY_MODES = ['inherit', 'off', 'os'] as const;
export type AgentSandboxPolicyMode = (typeof AGENT_SANDBOX_POLICY_MODES)[number];

export function sandboxPolicyModeOf(
  policy: SandboxPolicy | null | undefined,
): AgentSandboxPolicyMode {
  if (policy?.mode === 'off' || policy?.mode === 'os') {
    return policy.mode;
  }
  return 'inherit';
}

export function sandboxPolicyDraftOf(mode: AgentSandboxPolicyMode): SandboxPolicy | null {
  if (mode === 'inherit') {
    return null;
  }
  return { mode };
}

export function agentSandboxPolicyHint(
  mode: AgentSandboxPolicyMode,
  profile:
    | {
        isolation: 'host' | 'container';
        sandboxPolicy?: SandboxPolicy | null;
      }
    | undefined,
): string {
  if (profile?.isolation === 'container') {
    return 'OS sandbox does not apply in containers.';
  }
  if (mode === 'os') {
    return 'Effective: OS sandbox.';
  }
  if (mode === 'off') {
    return 'Effective: Unrestricted.';
  }
  if (profile?.sandboxPolicy?.mode === 'os') {
    return 'Effective: OS sandbox (from the profile).';
  }
  return 'Effective: Unrestricted (from the profile).';
}
