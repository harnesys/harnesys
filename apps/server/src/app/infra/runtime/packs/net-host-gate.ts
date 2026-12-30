import { netHostDecision } from '@harnesys/contracts';
import type { NetHostGate } from 'harnesys';
import { PermissionRuleStorePort } from '../../../domain/permissions/permission-rule-store.port.ts';

export function netHostGateOf(
  rules: PermissionRuleStorePort | undefined,
  orgId: string,
  agentIdOf: () => string | undefined,
): NetHostGate | undefined {
  if (rules === undefined) {
    return undefined;
  }
  return async (input): Promise<ReturnType<typeof netHostDecision>> => {
    const agentId = agentIdOf();
    const candidates = (await rules.list(orgId, { kind: 'net-host' })).filter(
      (rule) => rule.agentId === null || rule.agentId === agentId,
    );
    return netHostDecision({
      host: input.host,
      rules: candidates.map((rule) => ({ pattern: rule.pattern, effect: rule.effect })),
      allowlistForced: input.allowlistForced,
    });
  };
}
