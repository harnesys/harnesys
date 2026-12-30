import {
  type ContentGuardStatus,
  type GuardPolicy,
  parseGuardPolicy,
  UpdateContentGuardBodySchema,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  contentGuardStatusQuery,
  contentGuardStatusQueryKey,
  orgToolsQuery,
  providersQuery,
  saveContentGuardPolicy,
} from '@/shared/api';
import { listSourcesQuery } from '@/shared/api/sources';
import { SettingsErrorBanner, SettingsSave, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { GuardChecksEditor } from './ui/guard-checks-editor';
import { GuardFindingsPanel } from './ui/guard-findings-panel';
import { GuardReleasesPanel } from './ui/guard-releases-panel';
import { AdvancedSection, LimitsSection } from './ui/limits-sections';
import { ScopedOverridesSection } from './ui/scoped-overrides-section';
import { ModelSection, ScreeningSection } from './ui/screening-sections';
import { ToolsSection } from './ui/tools-section';

export function ContentGuardPage({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const status = useQuery(contentGuardStatusQuery(orgId));
  const providers = useQuery(providersQuery(orgId));
  const tools = useQuery(orgToolsQuery(orgId));
  const sources = useQuery(listSourcesQuery(orgId));
  const saved = status.data?.policy;
  const [draft, setDraft] = useState<GuardPolicy | null>(null);
  useEffect(() => {
    if (saved !== undefined) {
      setDraft(saved);
    }
  }, [saved]);
  const policy = draft ?? saved ?? parseGuardPolicy(undefined);
  const parsed = UpdateContentGuardBodySchema.safeParse(policy);
  const seededTrust = useRef(false);
  useEffect(() => {
    if (seededTrust.current || draft === null || sources.data === undefined) {
      return;
    }
    seededTrust.current = true;
    if (draft.trustedPathsInitialized) {
      return;
    }
    const paths = sources.data.sources.flatMap((source) =>
      source.path === null ? [] : [source.path],
    );
    const merged = [...new Set([...draft.trustedPaths, ...paths])];
    if (merged.length !== draft.trustedPaths.length) {
      setDraft({ ...draft, trustedPaths: merged });
    }
  }, [draft, sources.data]);
  const save = useMutation({
    mutationFn: (body: GuardPolicy) => saveContentGuardPolicy(orgId, body),
    onSuccess: async (next: ContentGuardStatus) => {
      setDraft(next.policy);
      await queryClient.invalidateQueries({ queryKey: contentGuardStatusQueryKey(orgId) });
    },
  });
  const dirty = saved !== undefined && JSON.stringify(policy) !== JSON.stringify(saved);
  const update = (patch: Partial<GuardPolicy>): void => {
    setDraft({ ...policy, ...patch });
  };

  return (
    <div className="flex w-full flex-col gap-6" data-testid="content-guard-settings-page">
      <SettingsPageHead
        title="Content guard"
        description="Screens untrusted content with a decision model before an agent reads it."
      />
      {status.isError ? <SettingsErrorBanner message={status.error.message} /> : null}
      {status.data !== undefined && status.data.decisionModel === null ? (
        <SettingsWarnBanner title="Screening is inactive: no Decision-kind model">
          Attach a model of kind Decision in Settings → Integrations → Providers. Until then every
          scan is skipped and recorded with reason no_model.
        </SettingsWarnBanner>
      ) : null}
      {status.data !== undefined ? (
        <p className="text-muted-foreground text-xs" data-testid="content-guard-spend">
          Today: {status.data.spendToday.calls} guard calls, $
          {status.data.spendToday.usd.toFixed(4)}
          {status.data.decisionModel === null
            ? ''
            : ` · ${status.data.decisionModel.provider} / ${status.data.decisionModel.model}`}
        </p>
      ) : null}

      <ScreeningSection policy={policy} update={update} />
      <ScopedOverridesSection
        orgId={orgId}
        policy={policy}
        update={update}
        tools={tools.data?.tools ?? []}
      />
      <ModelSection policy={policy} update={update} providers={providers.data ?? []} />
      <LimitsSection policy={policy} update={update} />
      <ToolsSection
        policy={policy}
        update={update}
        tools={tools.data?.tools ?? []}
        sources={sources.data?.sources ?? []}
      />
      <AdvancedSection policy={policy} update={update} />
      {status.data === undefined ? null : (
        <GuardChecksEditor policy={policy} update={update} checks={status.data.checks} />
      )}

      <SettingsSave
        dirty={dirty}
        pending={save.isPending}
        invalid={!parsed.success}
        onSave={() => save.mutate(policy)}
        onDiscard={() => setDraft(saved ?? parseGuardPolicy(undefined))}
        testId="content-guard-save"
      />
      {save.isError ? <SettingsErrorBanner message={save.error.message} /> : null}

      <GuardFindingsPanel
        orgId={orgId}
        enabled={policy.enabled}
        hasDecisionModel={status.data !== undefined && status.data.decisionModel !== null}
      />

      <GuardReleasesPanel orgId={orgId} />
    </div>
  );
}
