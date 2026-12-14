import { createHash } from 'node:crypto';
import type { GuardPolicy } from '@harnesys/contracts';

export function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function isTrustedTarget(
  trustedPaths: readonly string[],
  target: string | undefined,
): boolean {
  if (target === undefined) {
    return false;
  }
  return trustedPaths.some((prefix) => {
    const root = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
    return root.length > 0 && (target === root || target.startsWith(`${root}/`));
  });
}

export function scansTool(policy: GuardPolicy, tool: string | undefined): boolean {
  if (tool === undefined || policy.tools.mode === 'all') {
    return true;
  }
  const listed = policy.tools.names.includes(tool);
  return policy.tools.mode === 'only' ? listed : !listed;
}
