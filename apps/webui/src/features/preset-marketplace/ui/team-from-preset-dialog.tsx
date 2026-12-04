import type { CreateTeamResponse, TeamPresetDetail } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toClientAgentFromPublic, useAgentStore } from '@/entities/agent';
import { createTeam } from '@/shared/api';
import { orgActorsQueryKey } from '@/shared/api/actors';
import { orgDepartmentsQueryKey } from '@/shared/api/departments';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';

export interface TeamFromPresetData {
  orgId: string;
  detail: TeamPresetDetail;
}

export function openTeamFromPresetDialog(
  orgId: string,
  detail: TeamPresetDetail,
): Promise<CreateTeamResponse | null> {
  return dialog.open(TeamFromPresetDialog, {
    title: 'New team',
    description: 'Agents, a board and rules from the preset.',
    className: 'sm:max-h-[74vh] sm:max-w-xl',
    testId: 'team-from-preset-dialog',
    data: { orgId, detail },
  });
}

function TeamFromPresetDialog({
  onResolve,
  data,
}: DialogComponentProps<CreateTeamResponse | null, TeamFromPresetData>) {
  const orgId = data?.orgId ?? '';
  const detail = data?.detail;
  const queryClient = useQueryClient();
  const [name, setName] = useState(detail?.name ?? '');
  const [digestCron, setDigestCron] = useState(detail?.body.digest.cronDefault ?? '');
  const [submitting, setSubmitting] = useState(false);

  if (!detail) {
    return null;
  }

  const roles = detail.body.roles;
  const canSubmit = name.trim().length > 0 && !submitting;

  const submit = async () => {
    if (!canSubmit) {
      return;
    }
    setSubmitting(true);
    try {
      const result = await createTeam(orgId, {
        presetId: detail.id,
        name: name.trim(),
        ...(digestCron.trim() ? { digestCron: digestCron.trim() } : {}),
      });
      for (const record of result.agents) {
        useAgentStore.getState().upsert(toClientAgentFromPublic(record));
      }
      await queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) });
      await queryClient.invalidateQueries({ queryKey: orgDepartmentsQueryKey(orgId) });
      toast.add({ title: `Team created — ${result.agents.length} agents` });
      onResolve?.(result);
    } catch (error) {
      toast.add({ title: error instanceof Error ? error.message : 'Could not create team' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        <Field>
          <FieldLabel htmlFor="team-name">Team name</FieldLabel>
          <Input
            id="team-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="team-digest">
            Digest cron{' '}
            <span className="text-muted-foreground/60">(clear to skip the schedule)</span>
          </FieldLabel>
          <Input
            id="team-digest"
            value={digestCron}
            onChange={(event) => setDigestCron(event.target.value)}
            className="font-mono"
          />
        </Field>
        <Collapsible>
          <CollapsibleTrigger className="text-muted-foreground text-xs">Preview</CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2 pt-2">
            {roles.map((role) => (
              <div key={role.roleKey} className="flex items-baseline justify-between gap-3">
                <span className="truncate text-xs">{role.name}</span>
                <span className="truncate font-mono text-[10px] text-muted-foreground">
                  {role.agentRef}
                </span>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-muted-foreground text-xs">Board</span>
              <span className="truncate font-mono text-[10px] text-muted-foreground">
                {detail.body.board.name ?? detail.name} · {detail.body.board.statuses.length}{' '}
                statuses
              </span>
            </div>
            {detail.body.board.rules.map((rule, index) => (
              <div
                key={`${rule.trigger.type}-${index}`}
                className="flex items-baseline justify-between gap-3"
              >
                <span className="text-muted-foreground text-xs">
                  {rule.trigger.type === 'status_entered' ? rule.trigger.statusKey : 'rule'}
                </span>
                <span className="truncate font-mono text-[10px] text-muted-foreground">
                  {rule.actions
                    .map((action) => (action.type === 'assign_role' ? action.roleKey : action.type))
                    .join(', ')}
                </span>
              </div>
            ))}
          </CollapsibleContent>
        </Collapsible>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!canSubmit}
          data-testid="team-from-preset-create"
          onClick={() => {
            void submit();
          }}
        >
          {submitting ? 'Creating…' : 'Create team'}
        </Button>
      </DialogFooter>
    </div>
  );
}
