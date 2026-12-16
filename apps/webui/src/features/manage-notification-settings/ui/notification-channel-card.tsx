import type {
  FieldSpec,
  NotificationKind,
  UpdateUserNotificationChannelBody,
  UserNotificationChannel,
} from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  applyNotificationChannelUpdate,
  notificationSettingsQueryKey,
  updateNotificationChannel,
} from '@/shared/api/notification-settings';
import { studioPath } from '@/shared/config/routes';
import { buildValidator } from '@/shared/descriptor-forms';
import { Badge } from '@/shared/ui/badge';
import {
  SettingsErrorBanner,
  SettingsSave,
  SettingsSection,
  SettingsWarnBanner,
} from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import {
  errorMessage,
  sameNotificationKinds,
  toggleNotificationKind,
} from '../model/notification-kinds';
import { CategoryMatrix } from './category-matrix';
import { ChannelConfigFields } from './channel-config-fields';

function initialConfig(channel: UserNotificationChannel, fields: readonly FieldSpec[]) {
  const output: Record<string, string> = {};
  for (const field of fields) {
    const configured = channel.config[field.key];
    const fallback = field.default === undefined ? '' : String(field.default);
    let value = configured !== undefined ? configured : fallback;
    if (field.type === 'boolean' && value === '') {
      value = 'false';
    }
    output[field.key] = value;
  }
  return output;
}

export function NotificationChannelCard({
  orgId,
  channel,
}: {
  orgId: string;
  channel: UserNotificationChannel;
}) {
  const queryClient = useQueryClient();
  const fields = channel.configFields;
  const [kinds, setKinds] = useState<NotificationKind[]>(() => [...channel.enabledKinds]);
  const [config, setConfig] = useState<Record<string, string>>(() =>
    initialConfig(channel, fields),
  );
  const baselineConfig = initialConfig(channel, fields);
  const validation = buildValidator(fields)(config, {});
  const invalid = Object.keys(validation).length > 0;
  const configDirty = fields.some((field) => config[field.key] !== baselineConfig[field.key]);
  const dirty = !sameNotificationKinds(kinds, channel.enabledKinds) || configDirty;

  const save = useMutation({
    mutationFn: () => {
      const body: UpdateUserNotificationChannelBody = { enabledKinds: kinds };
      if (fields.length > 0) {
        body.config = config;
      }
      return updateNotificationChannel(orgId, channel.kind, body);
    },
    onSuccess: (response) => {
      const next = applyNotificationChannelUpdate(queryClient, orgId, channel.kind, response);
      if (next) {
        setKinds([...next.enabledKinds]);
        setConfig(initialConfig(next, next.configFields));
      }
      void queryClient.invalidateQueries({ queryKey: notificationSettingsQueryKey(orgId) });
      toast.add({ title: `${channel.title} saved`, type: 'success' });
    },
    onError: (err) => {
      toast.add({
        title: 'Could not save channel',
        description: errorMessage(err),
        type: 'error',
      });
    },
  });

  const needsConnection = channel.connection.required && !channel.connection.connected;
  const addonLink = channel.addonId === null ? null : studioPath.addon(orgId, channel.addonId);

  return (
    <SettingsSection
      label={channel.title}
      description={channel.description}
      testId={`notification-channel-${channel.kind}`}
      actions={
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px]">
            Add-on
          </Badge>
          <SettingsSave
            dirty={dirty}
            pending={save.isPending}
            invalid={invalid}
            onSave={() => {
              if (!save.isPending) {
                save.mutate();
              }
            }}
            onDiscard={() => {
              setKinds([...channel.enabledKinds]);
              setConfig(initialConfig(channel, fields));
            }}
            testId={`notification-channel-${channel.kind}-save`}
          />
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        {needsConnection ? (
          <SettingsWarnBanner
            title={channel.connection.label ?? 'Connection required'}
            testId={`notification-channel-${channel.kind}-connection-warning`}
          >
            <p>
              Connect this add-on before notifications can be delivered through this channel.
              {addonLink ? (
                <>
                  {' '}
                  <Link to={addonLink} className="text-primary underline underline-offset-4">
                    Open add-on settings
                  </Link>
                </>
              ) : null}
            </p>
          </SettingsWarnBanner>
        ) : null}
        <ChannelConfigFields
          channelKind={channel.kind}
          fields={fields}
          values={config}
          errors={validation}
          disabled={save.isPending}
          onChange={(key, value) => setConfig((current) => ({ ...current, [key]: value }))}
        />
        <div className="flex flex-col gap-1.5 border-border/40 border-t pt-2">
          <p className="font-medium text-sm leading-5">Categories</p>
          <CategoryMatrix
            enabledKinds={kinds}
            disabled={save.isPending}
            onToggle={(kind, enabled) =>
              setKinds((current) => toggleNotificationKind(current, kind, enabled))
            }
            testIdPrefix={`channel-category-${channel.kind}`}
          />
        </div>
        {save.isError ? (
          <SettingsErrorBanner
            message={errorMessage(save.error)}
            testId={`notification-channel-${channel.kind}-error`}
          />
        ) : null}
      </div>
    </SettingsSection>
  );
}
