import type { SandboxPolicy } from '@harnesys/contracts';
import { hostnameFromUrl, type NetHostDecision } from '@harnesys/contracts';
import type { ToolCallGate, ToolGateContext } from '../../ports/tools.ts';

export type NetHostGate = (input: {
  host: string;
  allowlistForced: boolean;
}) => NetHostDecision | Promise<NetHostDecision>;

export function allowlistForcedOf(policy: SandboxPolicy | undefined): boolean {
  return policy?.mode === 'os' && policy.network !== 'allow';
}

export async function netHostToolGate(
  host: string | undefined,
  netHost: NetHostGate | undefined,
  scope: ToolGateContext | undefined,
): Promise<ToolCallGate | undefined> {
  if (host === undefined) {
    return undefined;
  }
  const allowlistForced = allowlistForcedOf(scope?.osSandbox);
  const decision = await resolveNetHostDecision(host, netHost, allowlistForced);
  if (decision === 'allow') {
    return { decision: 'allow' };
  }
  if (decision === 'deny') {
    return { decision: 'deny', reason: `network denied: ${host}` };
  }
  if (decision === 'ask') {
    return { decision: 'ask', subject: { network: { host } } };
  }
  return undefined;
}

async function resolveNetHostDecision(
  host: string,
  netHost: NetHostGate | undefined,
  allowlistForced: boolean,
): Promise<NetHostDecision> {
  if (netHost !== undefined) {
    return netHost({ host, allowlistForced });
  }
  return allowlistForced ? 'ask' : 'pass';
}

export function hostFromUrlInput(input: unknown): string | undefined {
  if (input === null || typeof input !== 'object') {
    return undefined;
  }
  const url = (input as { url?: unknown }).url;
  return typeof url === 'string' ? hostnameFromUrl(url) : undefined;
}

export function hostFromBrowserInput(input: unknown): string | undefined {
  if (input === null || typeof input !== 'object') {
    return undefined;
  }
  const parsed = input as { command?: unknown; args?: unknown };
  const tokens: string[] = [];
  if (typeof parsed.command === 'string') {
    tokens.push(...parsed.command.split(/\s+/));
  }
  if (Array.isArray(parsed.args)) {
    for (const arg of parsed.args) {
      if (typeof arg === 'string') {
        tokens.push(arg);
      }
    }
  }
  for (const token of tokens) {
    const host = hostnameFromUrl(token);
    if (host !== undefined) {
      return host;
    }
  }
  return undefined;
}
