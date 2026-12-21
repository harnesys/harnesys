import type {
  EvalVariantView,
  PromoteEvalVariantBody,
  PromoteEvalVariantResponse,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { CheckIcon, ExternalLinkIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { topLevelAgents } from '@/entities/agent';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import { orgDepartmentsQuery } from '@/shared/api/departments';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { toast } from '@/shared/ui/toast';
import { usePromoteEvalVariant } from '../model/use-eval-lab';
import { EvalPromoteExistingPreview } from './eval-promote-diff';
import {
  EvalPromoteExistingPicker,
  EvalPromoteNewFields,
  type PromoteNewAgentValues,
  type SelectOption,
} from './eval-promote-fields';

function buildTargetBody(
  targetKind: 'existing' | 'new',
  targetAgentId: string,
  newAgent: PromoteNewAgentValues,
): PromoteEvalVariantBody {
  if (targetKind === 'existing') {
    return { target: { kind: 'existing', agentId: targetAgentId }, confirm: true };
  }
  const trimmedRole = newAgent.role.trim();
  return {
    target: {
      kind: 'new',
      name: newAgent.name.trim(),
      ...(trimmedRole.length > 0 ? { role: trimmedRole } : {}),
      level: newAgent.level,
      ...(newAgent.departmentId === 'none' ? {} : { departmentId: newAgent.departmentId }),
    },
    confirm: true,
  };
}

function PromotionResult({
  orgId,
  result,
  onClose,
}: {
  orgId: string;
  result: PromoteEvalVariantResponse;
  onClose: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-status-ok/30 bg-status-ok/5 p-3">
      <div className="flex items-center gap-2 font-medium text-sm text-status-ok">
        <CheckIcon className="size-4" />
        Promotion complete
      </div>
      <div className="flex flex-col gap-1 text-muted-foreground text-xs">
        <span>
          Agent <span className="font-mono">{result.agentId}</span>
        </span>
        <span>
          Promotion <span className="font-mono">{result.promotionId}</span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<Link to={studioPath.evalNew(orgId, result.agentId)} />}
        >
          <ExternalLinkIcon />
          Open agent in eval setup
        </Button>
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

function TargetKindSwitcher({
  targetKind,
  onSelect,
}: {
  targetKind: 'existing' | 'new';
  onSelect: (kind: 'existing' | 'new') => void;
}) {
  return (
    <div className="flex gap-1.5">
      <Button
        type="button"
        size="sm"
        variant={targetKind === 'existing' ? 'default' : 'outline'}
        onClick={() => onSelect('existing')}
      >
        Existing agent
      </Button>
      <Button
        type="button"
        size="sm"
        variant={targetKind === 'new' ? 'default' : 'outline'}
        onClick={() => onSelect('new')}
      >
        New agent
      </Button>
    </div>
  );
}

function PromotionConfirm({
  targetKind,
  variantName,
  confirmed,
  error,
  pending,
  canSubmit,
  onConfirmedChange,
  onSubmit,
  onClose,
}: {
  targetKind: 'existing' | 'new';
  variantName: string;
  confirmed: boolean;
  error: string | null;
  pending: boolean;
  canSubmit: boolean;
  onConfirmedChange: (value: boolean) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const confirmId = useId();
  const action =
    targetKind === 'existing' ? 'updates the selected agent' : 'creates a new production agent';
  return (
    <>
      <label
        htmlFor={confirmId}
        className="flex items-start gap-2 rounded-lg border border-status-warn/30 bg-status-warn/5 px-2.5 py-2 text-sm"
      >
        <Checkbox
          id={confirmId}
          checked={confirmed}
          onCheckedChange={(value) => onConfirmedChange(value === true)}
        />
        <span>
          I confirm this promotion {action} from variant “{variantName}”.
        </span>
      </label>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={!canSubmit} onClick={onSubmit}>
          {pending ? 'Promoting…' : 'Confirm promotion'}
        </Button>
      </DialogFooter>
    </>
  );
}

export function EvalPromoteDialog({
  orgId,
  variant,
  onClose,
}: {
  orgId: string;
  variant: EvalVariantView;
  onClose: () => void;
}) {
  const agentsQuery = useQuery(orgScopedAgentsQuery(orgId));
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));
  const promote = usePromoteEvalVariant(orgId, variant.id);
  const [targetKind, setTargetKind] = useState<'existing' | 'new'>('existing');
  const [targetAgentId, setTargetAgentId] = useState('');
  const [newAgent, setNewAgent] = useState<PromoteNewAgentValues>({
    name: variant.name,
    role: variant.snapshot.role,
    level: variant.snapshot.level,
    departmentId: 'none',
  });
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PromoteEvalVariantResponse | null>(null);

  const agents = topLevelAgents(
    (agentsQuery.data?.items ?? []).filter((agent) => agent.status === 'active'),
  );
  const agentItems: SelectOption[] = agents.map((agent) => ({
    value: agent.id,
    label: `${agent.name} · ${agent.role}`,
  }));
  const departmentItems: SelectOption[] = [
    { value: 'none', label: 'No department' },
    ...(departmentsQuery.data?.items ?? []).map((department) => ({
      value: department.id,
      label: department.name,
    })),
  ];
  const selectedAgent = agents.find((agent) => agent.id === targetAgentId) ?? null;
  const targetValid =
    targetKind === 'existing' ? targetAgentId.length > 0 : newAgent.name.trim().length > 0;
  const canSubmit = confirmed && targetValid && !promote.isPending && result === null;

  const selectTargetKind = (kind: 'existing' | 'new') => {
    setTargetKind(kind);
    setConfirmed(false);
    setError(null);
  };

  const submit = () => {
    if (!canSubmit) {
      return;
    }
    setError(null);
    promote.mutate(buildTargetBody(targetKind, targetAgentId, newAgent), {
      onSuccess: (response) => {
        setResult(response);
        toast.add({
          title: 'Variant promoted',
          description: `Promotion ${response.promotionId.slice(0, 8)}… recorded.`,
        });
      },
      onError: (caught: unknown) => {
        setError(
          caught instanceof Error ? caught.message : 'Could not promote participant settings',
        );
      },
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !promote.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="max-h-[88vh] overflow-y-auto sm:max-w-2xl"
        data-testid="eval-promote-dialog"
      >
        <DialogHeader>
          <DialogTitle>Promote participant settings: {variant.name}</DialogTitle>
          <DialogDescription>
            Copy this participant&apos;s settings to an existing agent or create a new agent.
            Nothing changes until you confirm.
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <PromotionResult orgId={orgId} result={result} onClose={onClose} />
        ) : (
          <div className="flex flex-col gap-3">
            <TargetKindSwitcher targetKind={targetKind} onSelect={selectTargetKind} />
            {targetKind === 'existing' ? (
              <div className="flex flex-col gap-2">
                <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  Target agent
                </span>
                <EvalPromoteExistingPicker
                  pending={agentsQuery.isPending}
                  errorMessage={agentsQuery.isError ? agentsQuery.error.message : null}
                  agentItems={agentItems}
                  value={targetAgentId}
                  onChange={(next) => {
                    setTargetAgentId(next);
                    setConfirmed(false);
                  }}
                />
                {selectedAgent ? (
                  <EvalPromoteExistingPreview agent={selectedAgent} variant={variant} />
                ) : null}
              </div>
            ) : (
              <EvalPromoteNewFields
                values={newAgent}
                departmentItems={departmentItems}
                departmentsError={departmentsQuery.isError ? departmentsQuery.error.message : null}
                onChange={(patch) => {
                  setNewAgent((current) => ({ ...current, ...patch }));
                  setConfirmed(false);
                }}
              />
            )}
            <PromotionConfirm
              targetKind={targetKind}
              variantName={variant.name}
              confirmed={confirmed}
              error={error}
              pending={promote.isPending}
              canSubmit={canSubmit}
              onConfirmedChange={setConfirmed}
              onSubmit={submit}
              onClose={onClose}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
