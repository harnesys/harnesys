import type { FieldSpec, FieldValue } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { Agent } from '@/entities/agent';
import {
  type NotificationChannelView,
  notificationChannelsQuery,
} from '@/shared/api/notifications';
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
import type {
  SubscriptionDraft,
  SubscriptionNotifyReadiness,
  SubscriptionTargetKind,
} from '../model/subscription';
import { subscriptionNotifyReadiness } from '../model/subscription';
import { ConnectionMissingBanner } from './trigger-standard-blocks';
import { TriggerTargetField } from './trigger-target-field';

const TARGET_ITEMS: Array<{ value: SubscriptionTargetKind; label: string }> = [
  { value: 'thread', label: 'Wake a thread' },
  { value: 'notify', label: 'Send a notification' },
];

export function SubscriptionTargetField({
  orgId,
  agents,
  draft,
  onChange,
}: {
  orgId: string;
  agents: Agent[];
  draft: SubscriptionDraft;
  onChange: (patch: Partial<SubscriptionDraft>) => void;
}) {
  const channels = useQuery(notificationChannelsQuery(orgId));
  const setKind = (kind: SubscriptionTargetKind) => {
    onChange({ targetKind: kind });
  };
  return (
    <Field>
      <FieldLabel>Target</FieldLabel>
      <div className="flex flex-col gap-3">
        <Select
          items={TARGET_ITEMS}
          value={draft.targetKind}
          onValueChange={(next) => {
            if (next === 'thread' || next === 'notify') {
              setKind(next);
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
        {draft.targetKind === 'thread' ? (
          <ThreadTarget orgId={orgId} agents={agents} draft={draft} onChange={onChange} />
        ) : (
          <NotifyTarget
            orgId={orgId}
            channels={channels.data?.items ?? []}
            draft={draft}
            onChange={onChange}
          />
        )}
      </div>
    </Field>
  );
}

function ThreadTarget({
  orgId,
  agents,
  draft,
  onChange,
}: {
  orgId: string;
  agents: Agent[];
  draft: SubscriptionDraft;
  onChange: (patch: Partial<SubscriptionDraft>) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-[11px] text-muted-foreground">Agent</span>
        <Select
          items={agents.map((agent) => ({ value: agent.id, label: agent.name }))}
          value={draft.agentId || null}
          onValueChange={(value) => {
            if (typeof value === 'string') {
              onChange({ agentId: value, threadId: '' });
            }
          }}
          aria-label="Target agent"
        >
          <SelectTrigger
            id="subscription-agent"
            className="w-full"
            data-testid="subscription-agent"
          >
            <SelectValue placeholder="Select agent" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {agents.map((agent) => (
                <SelectItem key={agent.id} value={agent.id}>
                  {agent.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <TriggerTargetField
        orgId={orgId}
        agentId={draft.agentId}
        value={draft.threadId}
        onChange={(threadId) => onChange({ threadId })}
        workspace={draft.workspace}
        onWorkspace={(ref) => onChange({ workspace: ref })}
      />
    </div>
  );
}

function NotifyTarget({
  orgId,
  channels,
  draft,
  onChange,
}: {
  orgId: string;
  channels: NotificationChannelView[];
  draft: SubscriptionDraft;
  onChange: (patch: Partial<SubscriptionDraft>) => void;
}) {
  const navigate = useNavigate();
  const readiness = subscriptionNotifyReadiness(draft, channels);
  const selected = readiness.channel;
  const recipientFields = selected?.configFields ?? [];
  const setRecipient = (key: string, value: FieldValue) => {
    onChange({ recipient: { ...draft.recipient, [key]: value } });
  };
  return (
    <div className="flex flex-col gap-3">
      <Select
        items={channels.map((channel) => ({ value: channel.kind, label: channel.title }))}
        value={draft.channel || null}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            onChange({ channel: value, recipient: {} });
          }
        }}
        aria-label="Notification channel"
      >
        <SelectTrigger className="w-full" data-testid="subscription-channel">
          <SelectValue placeholder="Select channel" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {channels.map((channel) => (
              <SelectItem key={channel.kind} value={channel.kind}>
                {channel.title}
                {channel.connection.required && !channel.connection.connected
                  ? ' · needs setup'
                  : ''}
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
        draft,
        setRecipient,
        orgId,
      })}
    </div>
  );
}

interface NotifyBodyArgs {
  recipientFields: FieldSpec[];
  readiness: SubscriptionNotifyReadiness;
  selected: NotificationChannelView | undefined;
  draft: SubscriptionDraft;
  setRecipient: (key: string, value: FieldValue) => void;
  orgId: string;
}

function renderNotifyBody(args: NotifyBodyArgs) {
  if (args.recipientFields.length > 0) {
    return (
      <FieldsRenderer
        fields={args.recipientFields}
        values={args.draft.recipient}
        errors={args.readiness.recipientErrors}
        addon={{ orgId: args.orgId, addonId: args.selected?.addonId ?? '', connections: [] }}
        onChange={args.setRecipient}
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
