import {
  AUTO_MODE_MODEL_KINDS,
  AUTO_MODE_PROMPT_MAX,
  type AutoModeSettings,
  DEFAULT_AUTO_MODE_PROMPT,
  DEFAULT_AUTO_MODE_SETTINGS,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ModelSelect } from '@/features/manage-agent';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import {
  SettingsErrorBanner,
  SettingsField,
  SettingsSave,
  SettingsSection,
  SettingsToggle,
} from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export function AutoModePage({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const [draft, setDraft] = useState<AutoModeSettings | null>(null);
  const saved = settingsQuery.data?.autoMode ?? DEFAULT_AUTO_MODE_SETTINGS;
  const current = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const save = useMutation({
    mutationFn: () => patchOrgSettings(orgId, { autoMode: current }),
    onSuccess: (next) => {
      setDraft(null);
      queryClient.setQueryData(orgSettingsQueryKey(orgId), next);
      toast.add({ title: 'Auto mode settings saved' });
    },
    onError: (error) => {
      toast.add({ title: 'Save failed', description: errorMessage(error) });
    },
  });
  function patchDraft(patch: Partial<AutoModeSettings>): void {
    setDraft({ ...current, ...patch });
  }
  return (
    <div className="flex w-full flex-col gap-6" data-testid="auto-mode-settings-page">
      <SettingsPageHead
        title="Auto mode"
        description="A classifier reviews pending permission prompts: ordinary asks run automatically, irreversible actions are denied, and uncertain requests still go to a person."
      />
      <SettingsSection
        label="Classifier"
        description="Agent settings inherit these values and can override the mode, model, and policy prompt per agent."
        testId="auto-mode-classifier"
        actions={
          <SettingsSave
            dirty={dirty}
            pending={save.isPending}
            onSave={() => save.mutate()}
            onDiscard={() => setDraft(null)}
            testId="auto-mode-save"
          />
        }
      >
        <SettingsToggle
          id="auto-mode-enabled"
          testId="auto-mode-enabled"
          label="Enable auto mode for this organization"
          description="Off means every ask permission prompt still waits for a person. Deny policies and hard gates always apply."
          checked={current.enabled}
          onCheckedChange={(enabled) => patchDraft({ enabled })}
        />
        <SettingsField
          label="Classifier model"
          description="Decision-kind models are preferred; chat models are called with reasoning disabled when the model allows it. Automatic picks the first decision model, then the organization default chat model."
          testId="auto-mode-model"
        >
          <ModelSelect
            orgId={orgId}
            value={current.modelId || null}
            onChange={(next) => patchDraft({ modelId: next ?? '' })}
            kinds={AUTO_MODE_MODEL_KINDS}
            emptyLabel="Automatic (decision model, else default chat)"
            placeholder="Select classifier model"
            triggerClassName="w-72"
            size="sm"
          />
        </SettingsField>
        <SettingsField
          label="Policy prompt"
          description={`Overrides the built-in policy prompt. Leave empty to use the built-in prompt. Limit ${AUTO_MODE_PROMPT_MAX} characters; the verdict contract (allow / ask / deny) stays fixed.`}
          testId="auto-mode-prompt"
          wide
        >
          <div className="flex w-full flex-col gap-2">
            <Textarea
              value={current.prompt}
              onChange={(event) => patchDraft({ prompt: event.target.value })}
              maxLength={AUTO_MODE_PROMPT_MAX}
              rows={7}
              placeholder={DEFAULT_AUTO_MODE_PROMPT}
              className="min-h-[140px] w-full resize-y font-mono text-xs"
              data-testid="auto-mode-prompt-input"
            />
            {current.prompt.trim() !== '' ? (
              <button
                type="button"
                className="self-start text-muted-foreground text-xs underline-offset-2 hover:underline"
                onClick={() => patchDraft({ prompt: '' })}
              >
                Use built-in prompt
              </button>
            ) : (
              <details className="text-muted-foreground text-xs">
                <summary className="cursor-pointer">Show built-in prompt</summary>
                <pre className="mt-1 whitespace-pre-wrap rounded-md border border-border/60 bg-muted/40 p-2 font-mono text-[11px]">
                  {DEFAULT_AUTO_MODE_PROMPT}
                </pre>
              </details>
            )}
          </div>
        </SettingsField>
      </SettingsSection>
      {save.isError ? <SettingsErrorBanner message={save.error.message} /> : null}
    </div>
  );
}
