import type { FieldSpec, FieldValue } from '@harnesys/contracts';
import { useNavigate } from 'react-router';
import type { NotificationChannelView } from '@/shared/api/notifications';
import { studioPath } from '@/shared/config/routes';
import { FieldsRenderer } from '@/shared/descriptor-forms';
import { Badge } from '@/shared/ui/badge';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import type { AddonTriggerTargetKind } from '../model/addon-trigger';
import type { SubscriptionNotifyReadiness } from '../model/subscription';
import { subscriptionNotifyReadiness } from '../model/subscription';
import { ConnectionMissingBanner } from './trigger-standard-blocks';

const TARGET_ITEMS: Array<{ value: AddonTriggerTargetKind; label: string }> = [
  { value: 'thread', label: 'Wake a thread' },
  { value: 'notify', label: 'Send a notification' },
];

/** Target-kind picker for triggers whose delivery may be a notification instead of a thread. */
export function SubscriptionTargetKindSelect({
  value,
  onChange,
}: {
  value: AddonTriggerTargetKind;
  onChange: (kind: AddonTriggerTargetKind) => void;
}) {
  return (
    <Field>
      <FieldLabel>Target</FieldLabel>
      <Select
        items={TARGET_ITEMS}
        value={value}
        onValueChange={(next) => {
          if (next === 'thread' || next === 'notify') {
            onChange(next);
          }
        }}
        aria-label="Subscription target kind"
      >
        <SelectTrigger className="w-full" data-testid="subscription-target-kind">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start" className="w-full">
          <SelectGroup>
            {TARGET_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Notify delivery fields: channel select, connection gate, and recipient descriptor form. */
export function SubscriptionNotifyTargetFields({
  orgId,
  channels,
  channel,
  recipient,
  onChannel,
  onRecipient,
}: {
  orgId: string;
  channels: readonly NotificationChannelView[];
  channel: string;
  recipient: Record<string, FieldValue>;
  onChannel: (channel: string) => void;
  onRecipient: (key: string, value: FieldValue) => void;
}) {
  const navigate = useNavigate();
  const readiness = subscriptionNotifyReadiness({ channel, recipient }, channels);
  const selected = readiness.channel;
  const recipientFields = selected?.configFields ?? [];
  return (
    <div className="flex flex-col gap-3">
      <Select
        items={channels.map((entry) => ({ value: entry.kind, label: entry.title }))}
        value={channel || null}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            onChannel(value);
          }
        }}
        aria-label="Notification channel"
      >
        <SelectTrigger className="w-full" data-testid="subscription-channel">
          <SelectValue placeholder="Select channel" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {channels.map((entry) => (
              <SelectItem key={entry.kind} value={entry.kind}>
                {entry.title}
                {entry.connection.required && !entry.connection.connected ? ' · needs setup' : ''}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {selected?.description ? (
        <p className="text-muted-foreground text-xs">{selected.description}</p>
      ) : null}
      {readiness.missingConnection ? (
        <ConnectionMissingBanner
          label={selected?.connection.label ?? selected?.title ?? 'channel'}
          onOpen={() => {
            if (selected?.addonId) {
              void navigate(studioPath.addon(orgId, selected.addonId));
            }
          }}
        />
      ) : null}
      {renderNotifyBody({
        recipientFields,
        readiness,
        selected,
        recipient,
        orgId,
        onRecipient,
      })}
    </div>
  );
}

interface NotifyBodyArgs {
  recipientFields: FieldSpec[];
  readiness: SubscriptionNotifyReadiness;
  selected: NotificationChannelView | undefined;
  recipient: Record<string, FieldValue>;
  orgId: string;
  onRecipient: (key: string, value: FieldValue) => void;
}

function renderNotifyBody(args: NotifyBodyArgs) {
  if (args.recipientFields.length > 0) {
    return (
      <FieldsRenderer
        fields={args.recipientFields}
        values={args.recipient}
        errors={args.readiness.recipientErrors}
        addon={{ orgId: args.orgId, addonId: args.selected?.addonId ?? '', connections: [] }}
        onChange={args.onRecipient}
      />
    );
  }
  if (args.selected) {
    return (
      <Badge variant="outline" className="self-start">
        No recipient fields for this channel
      </Badge>
    );
  }
  return <FieldDescription>Loading channels…</FieldDescription>;
}
