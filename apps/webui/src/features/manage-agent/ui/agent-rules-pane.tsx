import type { CreatePermissionRuleBody } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  createPermissionRule,
  permissionRulesQuery,
  permissionRulesQueryKey,
  revokePermissionRule,
} from '@/entities/permission-rule/api/permission-rule';
import { fleetNodesQuery } from '@/shared/api';
import { toast } from '@/shared/ui/toast';
import { RuleAddDialog } from './rule-add-dialog';
import { RuleOperationsSection } from './rule-operations-section';
import { RulePathsSection } from './rule-paths-section';

interface AgentRulesPaneProps {
  orgId: string;
  agentId: string | null;
}

export function AgentRulesPane({ orgId, agentId }: AgentRulesPaneProps) {
  const queryClient = useQueryClient();
  const { data: nodes = [] } = useQuery(fleetNodesQuery);
  const nodeNames = Object.fromEntries(nodes.map((node) => [node.id, node.name]));
  const rulesQuery = useQuery(permissionRulesQuery(orgId));
  const rules = rulesQuery.data?.items ?? [];
  const visible = rules.filter(
    (rule) => rule.agentId === null || (agentId !== null && rule.agentId === agentId),
  );
  const [adding, setAdding] = useState(false);

  function invalidate(): Promise<void> {
    return queryClient.invalidateQueries({
      queryKey: [...permissionRulesQueryKey, orgId],
    });
  }

  const createMutation = useMutation({
    mutationFn: (body: CreatePermissionRuleBody) => createPermissionRule(orgId, body),
    onSuccess: () => {
      setAdding(false);
      void invalidate();
      toast.add({ title: 'Rule added' });
    },
    onError: (error) => {
      toast.add({ title: 'Could not add rule', description: String(error) });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (ruleId: string) => revokePermissionRule(orgId, ruleId),
    onSuccess: () => void invalidate(),
    onError: (error) => {
      toast.add({ title: 'Could not delete rule', description: String(error) });
    },
  });

  const opRules =
    agentId === null
      ? []
      : visible.filter((rule) => rule.kind === 'op' && rule.agentId === agentId);
  const revoke = (ruleId: string) => revokeMutation.mutate(ruleId);

  return (
    <div className="flex flex-col gap-4" data-testid="agent-rules-pane">
      <RuleOperationsSection
        rules={opRules}
        emptyText={
          agentId === null
            ? 'Save the agent to see its always-allowed operations.'
            : 'Nothing is always allowed yet. Choose “Always allow” on a prompt to add it here.'
        }
        onRevoke={revoke}
      />
      <RulePathsSection
        rules={visible}
        nodeNames={nodeNames}
        onAdd={() => setAdding(true)}
        onRevoke={revoke}
      />
      {adding ? (
        <RuleAddDialog
          agentId={agentId}
          isPending={createMutation.isPending}
          onClose={() => setAdding(false)}
          onSubmit={(body) => createMutation.mutate(body)}
        />
      ) : null}
    </div>
  );
}
