import { MemorySettingsBodySchema, PROMOTE_TRIAGE_GUARD } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  memoryStatusQuery,
  memoryStatusQueryKey,
  type SaveMemorySettingsBody,
  saveMemorySettings,
} from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { SettingsErrorBanner, SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';

export function MemoryTriageRubricSection({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const status = useQuery(memoryStatusQuery(orgId));
  const [draft, setDraft] = useState<string | null>(null);
  const triage = status.data?.triage;
  const savedRubric = triage?.rubric ?? '';
  const values = draft ?? savedRubric;
  const dirty = draft !== null && draft !== savedRubric;
  const parsed = MemorySettingsBodySchema.safeParse({ triageRubric: values });
  const invalid = dirty && !parsed.success;
  const save = useMutation({
    mutationFn: (body: SaveMemorySettingsBody) => saveMemorySettings(orgId, body),
    onSuccess: async () => {
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: memoryStatusQueryKey(orgId) });
    },
  });
  return (
    <SettingsSection
      label="Promotion triage"
      description="The rubric is sent verbatim with every candidate to the decision model. The exact assembled prompt behind each verdict is visible in the agent's thread inspector → Memory → Triage."
      testId="org-memory-triage"
    >
      {status.isPending || !triage ? null : (
        <div className="flex flex-col gap-2">
          <Field>
            <FieldLabel htmlFor="org-memory-triage-rubric">
              <span className="flex items-center gap-2">
                Triage rubric
                <span className="text-muted-foreground">
                  ({triage.pinned ? 'pinned' : 'default'})
                </span>
              </span>
            </FieldLabel>
            <Textarea
              id="org-memory-triage-rubric"
              value={values}
              disabled={save.isPending}
              aria-invalid={invalid || undefined}
              className="min-h-32 resize-y font-mono text-xs leading-relaxed"
              data-testid="org-memory-triage-rubric"
              onChange={(event) => setDraft(event.target.value)}
            />
            {invalid ? (
              <p className="text-destructive text-xs leading-snug">
                {parsed.error.issues[0]?.message ?? 'The rubric is not valid.'}
              </p>
            ) : (
              <FieldDescription className="text-[11px] leading-snug">
                Plain instructions the decision model follows when judging promotion candidates.
              </FieldDescription>
            )}
          </Field>
          <div className="flex items-center gap-1">
            {triage.pinned ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={save.isPending}
                data-testid="org-memory-triage-reset"
                onClick={() => {
                  setDraft(null);
                  save.mutate({ triageRubric: null });
                }}
              >
                Reset to default
              </Button>
            ) : null}
            <SettingsSave
              dirty={dirty}
              pending={save.isPending}
              invalid={invalid}
              onSave={() => save.mutate({ triageRubric: values })}
              onDiscard={() => setDraft(null)}
              testId="org-memory-triage-save"
            />
          </div>
          {save.isError ? (
            <SettingsErrorBanner
              testId="org-memory-triage-error"
              message={
                save.error instanceof Error ? save.error.message : 'Could not save the rubric'
              }
            />
          ) : null}
          <div
            className="flex flex-col gap-1 rounded-lg border bg-muted/30 px-3 py-2"
            data-testid="org-memory-triage-guard"
          >
            <p className="text-[11px] text-muted-foreground leading-snug">
              Safety guard — always appended after the rubric, not editable.
            </p>
            <p className="whitespace-pre-wrap font-mono text-[11px] text-muted-foreground leading-snug">
              {PROMOTE_TRIAGE_GUARD}
            </p>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}
