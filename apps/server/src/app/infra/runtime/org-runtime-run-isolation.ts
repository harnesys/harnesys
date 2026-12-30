import {
  AGENT_SANDBOX_POLICY_CONFIG_KEY,
  optionalSandboxPolicy,
  type RunEnvironment,
  resolveSandboxPolicy,
  type SandboxPolicy,
} from '@harnesys/contracts';
import { DEFAULT_WORKSPACE_IMAGE, type RunIsolation } from '../../domain/fleet/placement.ts';

export function isolationOf(environment: RunEnvironment | undefined): RunIsolation | undefined {
  if (environment?.isolation?.mode === 'container') {
    return { mode: 'container', image: environment.isolation.image ?? DEFAULT_WORKSPACE_IMAGE };
  }
  if (environment?.isolation?.mode === 'host') {
    return {
      mode: 'host',
      ...(environment.isolation.sandboxPolicy !== undefined
        ? { sandboxPolicy: environment.isolation.sandboxPolicy }
        : {}),
    };
  }
  return undefined;
}

export function osSandboxOf(input: {
  isolation: RunIsolation | undefined;
  agentConfig?: Record<string, unknown>;
}): SandboxPolicy {
  const isolation = input.isolation?.mode === 'container' ? 'container' : 'host';
  const profile = input.isolation?.mode === 'host' ? input.isolation.sandboxPolicy : undefined;
  return resolveSandboxPolicy({
    isolation,
    profile,
    agent: optionalSandboxPolicy(input.agentConfig?.[AGENT_SANDBOX_POLICY_CONFIG_KEY]),
  });
}
