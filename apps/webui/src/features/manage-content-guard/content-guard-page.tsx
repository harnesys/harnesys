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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { GuardChecksEditor } from './ui/guard-checks-editor';
import { GuardFindingsPanel } from './ui/guard-findings-panel';
import { GuardReleasesPanel } from './ui/guard-releases-panel';
import { AdvancedSection, LimitsSection } from './ui/limits-sections';
import { ScopedOverridesSection } from './ui/scoped-overrides-section';
import { ModelSection, ScreeningSection } from './ui/screening-sections';
import { ToolsSection } from './ui/tools-section';

type GuardTab = 'screening' | 'scopes' | 'checks' | 'limits' | 'findings';

const GUARD_TABS: readonly { id: GuardTab; label: string }[] = [
  { id: 'screening', label: 'Screening' },
  { id: 'scopes', label: 'Scopes' },
  { id: 'checks', label: 'Checks' },
  { id: 'limits', label: 'Limits' },
  { id: 'findings', label: 'Findings' },
];

const isGuardTab = (value: string): value is GuardTab => GUARD_TABS.some((tab) => tab.id === value);

export function ContentGuardPage({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<GuardTab>('screening');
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
        actions={
          <SettingsSave
            dirty={dirty}
            pending={save.isPending}
            invalid={!parsed.success}
            onSave={() => save.mutate(policy)}
            onDiscard={() => setDraft(saved ?? parseGuardPolicy(undefined))}
            testId="content-guard-save"
          />
        }
      />
      {status.isError ? <SettingsErrorBanner message={status.error.message} /> : null}
      {save.isError ? <SettingsErrorBanner message={save.error.message} /> : null}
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

      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (isGuardTab(value)) {
            setTab(value);
          }
        }}
        className="gap-4"
        data-testid="content-guard-tabs"
      >
        <TabsList aria-label="Content guard sections" className="w-full">
          {GUARD_TABS.map((item) => (
            <TabsTrigger key={item.id} value={item.id} data-testid={`content-guard-tab-${item.id}`}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="screening" className="flex flex-col gap-6">
          <ScreeningSection policy={policy} update={update} />
          <ModelSection policy={policy} update={update} providers={providers.data ?? []} />
        </TabsContent>

        <TabsContent value="scopes" className="flex flex-col gap-6">
          <ToolsSection
            policy={policy}
            update={update}
            tools={tools.data?.tools ?? []}
            sources={sources.data?.sources ?? []}
          />
          <ScopedOverridesSection
            orgId={orgId}
            policy={policy}
            update={update}
            tools={tools.data?.tools ?? []}
          />
        </TabsContent>

        <TabsContent value="checks" className="flex flex-col gap-6">
          {status.data === undefined ? null : (
            <GuardChecksEditor policy={policy} update={update} checks={status.data.checks} />
          )}
        </TabsContent>

        <TabsContent value="limits" className="flex flex-col gap-6">
          <LimitsSection policy={policy} update={update} />
          <AdvancedSection policy={policy} update={update} />
        </TabsContent>

        <TabsContent value="findings" className="flex flex-col gap-6">
          <GuardFindingsPanel
            orgId={orgId}
            enabled={
              policy.enabled || policy.overrides.some((override) => override.patch.enabled === true)
            }
            hasDecisionModel={status.data !== undefined && status.data.decisionModel !== null}
          />
          <GuardReleasesPanel orgId={orgId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
