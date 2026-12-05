import { CheckIcon } from 'lucide-react';
import type { PermissionRulePublic } from '@/entities/permission-rule/api/permission-rule';
import { Button } from '@/shared/ui/button';
import { Row, RowHeader, RowList } from '@/shared/ui/capability-rows';
import { isKnownOperation, operationLabel } from '../model/operation-labels';

interface RuleOperationsSectionProps {
  rules: PermissionRulePublic[];
  emptyText: string;
  onRevoke: (ruleId: string) => void;
}

export function RuleOperationsSection({ rules, emptyText, onRevoke }: RuleOperationsSectionProps) {
  return (
    <section className="flex flex-col gap-2" data-testid="rule-operations-section">
      <RowHeader
        label="Always allowed without asking"
        count={rules.length}
        description="These run without a prompt, regardless of the mode's Ask setting."
      />
      {rules.length === 0 ? (
        <p className="px-1 text-muted-foreground text-sm">{emptyText}</p>
      ) : (
        <RowList>
          {rules.map((rule) => {
            const { label, description } = operationLabel(rule.pattern);
            return (
              <Row
                key={rule.id}
                chevron="none"
                mono={!isKnownOperation(rule.pattern)}
                icon={<CheckIcon className="text-status-ok" />}
                title={label}
                summary={description}
                meta={`${rule.decidedBy ?? 'user'} · ${new Date(rule.createdAt).toLocaleDateString()}`}
                actions={
                  <Button variant="ghost" size="xs" onClick={() => onRevoke(rule.id)}>
                    Revoke
                  </Button>
                }
                alwaysShowActions
                testId="rule-op-row"
              />
            );
          })}
        </RowList>
      )}
    </section>
  );
}
