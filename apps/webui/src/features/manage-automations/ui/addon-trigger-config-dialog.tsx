import { useQuery } from '@tanstack/react-query';
import { topLevelAgents } from '@/entities/agent';
import { triggerDescriptorsFromDetail } from '@/features/manage-addons/lib/view-sections';
import { CronComposer } from '@/features/manage-automations/ui/cron-composer';
import { orgAddonTriggersQuery } from '@/shared/api/addon-triggers';
import { orgAddonDetailQuery } from '@/shared/api/addons';
import { type FormWidgetProps, registerFormWidget } from '@/shared/descriptor-forms';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import type { AddonTriggerDialogData, AddonTriggerDialogResult } from '../model/addon-trigger';
import { AddonTriggerForm } from './addon-trigger-form';
import { EventFiltersField, EventPatternsField } from './subscription-widgets';

function CronField({ value, onChange }: FormWidgetProps) {
  return (
    <CronComposer
      value={typeof value === 'string' ? value : ''}
      onChange={(cron) => onChange(cron)}
    />
  );
}

registerFormWidget('cron', CronField);
registerFormWidget('event-patterns', EventPatternsField);
registerFormWidget('event-filters', EventFiltersField);

export function openAddonTriggerConfigDialog(
  data: AddonTriggerDialogData,
): Promise<AddonTriggerDialogResult | null> {
  return dialog.open(AddonTriggerConfigDialog, {
    title: data.automation ? 'Edit automation' : 'New automation',
    className: 'sm:max-w-2xl',
    data,
  });
}

export function AddonTriggerConfigDialog({
  data,
  onResolve,
}: DialogComponentProps<AddonTriggerDialogResult, AddonTriggerDialogData>) {
  const archived = data?.automation?.archivedAt != null;
  const detail = useQuery(orgAddonDetailQuery(data?.orgId ?? '', data?.addonId ?? ''));
  const instances = useQuery(
    orgAddonTriggersQuery(data?.orgId ?? '', data?.addonId ?? '', archived),
  );
  const agents = topLevelAgents(data?.agents ?? []);
  if (!data) {
    return null;
  }
  if (detail.isPending || instances.isPending) {
    return <RowListSkeleton rows={3} testId="addon-trigger-loading" />;
  }
  if (detail.isError || !detail.data) {
    return (
      <SettingsErrorBanner
        message={
          detail.error instanceof Error ? detail.error.message : 'Add-on details are unavailable.'
        }
      />
    );
  }
  const descriptor = triggerDescriptorsFromDetail(detail.data).find(
    (entry) => `${data.addonId}.${entry.kind}` === data.kind || entry.kind === data.kind,
  );
  if (!descriptor) {
    return <SettingsErrorBanner message="This add-on no longer declares the selected trigger." />;
  }
  const instance = data.automation
    ? (instances.data?.items.find((entry) => entry.instanceId === data.automation?.id) ?? null)
    : null;
  return (
    <AddonTriggerForm
      orgId={data.orgId}
      addonId={data.addonId}
      agents={agents}
      automation={data.automation}
      instance={instance}
      descriptor={descriptor}
      detail={detail.data}
      onResolve={onResolve}
    />
  );
}
