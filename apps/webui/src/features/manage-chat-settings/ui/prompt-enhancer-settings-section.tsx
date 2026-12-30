import type { PromptEnhancerSettings } from '@harnesys/contracts';
import {
  DEFAULT_PROMPT_ENHANCER_SETTINGS,
  PROMPT_ENHANCER_INSTRUCTIONS_MAX,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ModelSelect } from '@/features/manage-agent';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import { useStudioLocation } from '@/shared/config/location';
import {
  RowListSkeleton,
  SettingsErrorBanner,
  SettingsField,
  SettingsSave,
  SettingsSection,
} from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export function PromptEnhancerSettingsSection() {
  const { orgId } = useStudioLocation();
  if (!orgId) {
    return null;
  }
  return <PromptEnhancerSectionInner key={orgId} orgId={orgId} />;
}

function PromptEnhancerSectionInner({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const [draft, setDraft] = useState<PromptEnhancerSettings | null>(null);
  const saved = settingsQuery.data?.promptEnhancer ?? DEFAULT_PROMPT_ENHANCER_SETTINGS;
  const current = draft ?? saved;
  const dirty =
    draft !== null &&
    (draft.modelId !== saved.modelId || draft.instructions !== saved.instructions);

  const save = useMutation({
    mutationFn: () => patchOrgSettings(orgId, { promptEnhancer: current }),
    onSuccess: (next) => {
      setDraft(null);
      queryClient.setQueryData(orgSettingsQueryKey(orgId), next);
      toast.add({ title: 'Prompt enhancer settings saved' });
    },
    onError: (error) => {
      toast.add({ title: 'Save failed', description: errorMessage(error) });
    },
  });

  function patchDraft(patch: Partial<PromptEnhancerSettings>): void {
    setDraft({ ...current, ...patch });
  }

  return (
    <SettingsSection
      label="Prompt enhancer"
      description="The model and instructions used by the improve button in the chat composer. Reasoning is disabled for this call."
      testId="chat-prompt-enhancer"
      actions={
        <SettingsSave
          dirty={dirty}
          pending={save.isPending}
          onSave={() => save.mutate()}
          onDiscard={() => setDraft(null)}
          testId="chat-prompt-enhancer-save"
        />
      }
    >
      {settingsQuery.isLoading ? (
        <RowListSkeleton rows={2} testId="chat-prompt-enhancer-loading" />
      ) : null}
      {settingsQuery.isError ? (
        <SettingsErrorBanner message={errorMessage(settingsQuery.error)} />
      ) : null}
      {!settingsQuery.isLoading && !settingsQuery.isError ? (
        <>
          <SettingsField
            label="Model"
            description="Leave on automatic to use the first enabled chat model."
            testId="chat-prompt-enhancer-model"
          >
            <ModelSelect
              orgId={orgId}
              value={current.modelId || null}
              onChange={(next) => patchDraft({ modelId: next ?? '' })}
              emptyLabel="Automatic (first chat model)"
              placeholder="Select model"
              triggerClassName="w-64"
              size="sm"
            />
          </SettingsField>
          <SettingsField
            label="Instructions"
            description="Format, tone, and language rules the model must follow while cleaning up and structuring the dictation."
            testId="chat-prompt-enhancer-instructions"
          >
            <Textarea
              value={current.instructions}
              onChange={(event) => patchDraft({ instructions: event.target.value })}
              maxLength={PROMPT_ENHANCER_INSTRUCTIONS_MAX}
              rows={6}
              placeholder="e.g. Keep the user's language and technical terms. Use bullet points for multi-step requests."
              className="min-h-[120px] w-full resize-y font-mono text-xs"
            />
          </SettingsField>
        </>
      ) : null}
    </SettingsSection>
  );
}
