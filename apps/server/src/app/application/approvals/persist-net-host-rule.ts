import { netHostPatternIssue, normalizeNetHost } from '@harnesys/contracts';
import { ApprovalValidationException } from '../../domain/approval/approval.error.ts';
import { PermissionRuleStorePort } from '../../domain/permissions/permission-rule-store.port.ts';

export async function persistNetHostRule(
  rules: PermissionRuleStorePort,
  input: {
    orgId: string;
    agentId: string;
    host: string;
    effect: 'allow' | 'deny';
    decidedBy?: string;
  },
): Promise<void> {
  const pattern = normalizeNetHost(input.host);
  const issue = netHostPatternIssue(pattern);
  if (issue !== undefined) {
    throw new ApprovalValidationException(issue);
  }
  await rules.record(input.orgId, {
    kind: 'net-host',
    pattern,
    effect: input.effect,
    agentId: input.agentId,
    ...(input.decidedBy === undefined ? {} : { decidedBy: input.decidedBy }),
  });
}
