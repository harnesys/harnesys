import type { ActorPublic, EscalationEventKind, EscalationPolicyPublic } from '@harnesys/contracts';
import { BellRingIcon } from 'lucide-react';
import type { Department } from '@/entities/department';
import { escalationEventLabel } from '@/entities/escalation';
import { RowChip } from '@/shared/ui/capability-rows';
import { DetailSheetBody, DetailSheetContent, DetailSheetHeader } from '@/shared/ui/detail-sheet';
import { EntityMark } from '@/shared/ui/entity-tile';
import { Sheet } from '@/shared/ui/sheet';
import { PolicyFields, PolicyFormFooter } from './escalation-policy-editor';
import { useEscalationPolicyForm } from './escalation-policy-form';

export interface EscalationPolicyTarget {
  event: EscalationEventKind;
  policyId: string | null;
}

interface EscalationPolicySheetProps {
  orgId: string;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  actorsError: unknown;
  target: EscalationPolicyTarget | null;
  policy: EscalationPolicyPublic | null;
  departmentId: string | null;
  canManage: boolean;
  onClose: () => void;
  onSaved: (policy: EscalationPolicyPublic) => void;
  onDeleted: () => void;
}

export function EscalationPolicySheet({
  orgId,
  departments,
  actors,
  actorsError,
  target,
  policy,
  departmentId,
  canManage,
  onClose,
  onSaved,
  onDeleted,
}: EscalationPolicySheetProps) {
  const unit = departmentId === null ? null : departments.find((item) => item.id === departmentId);
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DetailSheetContent className="sm:max-w-xl" testId="escalation-policy-sheet">
        {target ? (
          <>
            <DetailSheetHeader
              icon={
                <EntityMark
                  size="lg"
                  color="#F59E0B"
                  className="[&_svg]:size-6"
                  icon={<BellRingIcon />}
                />
              }
              title={escalationEventLabel(target.event)}
              badges={
                <>
                  {policy ? (
                    <RowChip tone={policy.enabled ? 'ok' : 'neutral'}>
                      {policy.enabled ? 'Enabled' : 'Paused'}
                    </RowChip>
                  ) : (
                    <RowChip tone="neutral">New policy</RowChip>
                  )}
                  {departmentId !== null ? <RowChip tone="neutral">Local</RowChip> : null}
                </>
              }
              description={
                <>
                  <span className="truncate">{policy ? policy.name : 'No policy saved yet'}</span>
                  <span>·</span>
                  <span>{unit ? unit.name : 'Organization'}</span>
                </>
              }
            />
            <PolicySheetForm
              key={`${target.event}:${target.policyId ?? 'new'}`}
              orgId={orgId}
              departments={departments}
              actors={actors}
              actorsError={actorsError}
              policy={policy}
              event={target.event}
              departmentId={departmentId}
              canManage={canManage}
              onClose={onClose}
              onSaved={onSaved}
              onDeleted={onDeleted}
            />
          </>
        ) : null}
      </DetailSheetContent>
    </Sheet>
  );
}

function PolicySheetForm({
  orgId,
  departments,
  actors,
  actorsError,
  policy,
  event,
  departmentId,
  canManage,
  onClose,
  onSaved,
  onDeleted,
}: {
  orgId: string;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  actorsError: unknown;
  policy: EscalationPolicyPublic | null;
  event: EscalationEventKind;
  departmentId: string | null;
  canManage: boolean;
  onClose: () => void;
  onSaved: (policy: EscalationPolicyPublic) => void;
  onDeleted: () => void;
}) {
  const form = useEscalationPolicyForm({
    orgId,
    policy,
    event,
    departmentId,
    onSaved,
    onDeleted,
  });
  return (
    <>
      <DetailSheetBody className="px-5 py-4">
        <PolicyFields
          form={form}
          orgId={orgId}
          departments={departments}
          actors={actors}
          actorsError={actorsError}
          departmentId={departmentId}
          canManage={canManage}
        />
      </DetailSheetBody>
      <PolicyFormFooter form={form} canManage={canManage} onClose={onClose} />
    </>
  );
}
