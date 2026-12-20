import type { FieldSpec, FieldValue } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  ActorPicker,
  type ActorPickerEntry,
  type ActorPickerGroup,
  actorPickerGroups,
} from '@/entities/actor';
import { orgActorsQuery, orgDepartmentsQuery } from '@/shared/api';
import type { NotificationChannelView } from '@/shared/api/notifications';
import { studioPath } from '@/shared/config/routes';
import { FieldsRenderer } from '@/shared/descriptor-forms';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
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
import type { InboxRecipientKind, SubscriptionNotifyReadiness } from '../model/subscription';
import {
  INBOX_CHANNEL,
  inboxRecipientKindOf,
  subscriptionNotifyReadiness,
} from '../model/subscription';
import { ConnectionMissingBanner } from './trigger-standard-blocks';

const TARGET_ITEMS: Array<{ value: AddonTriggerTargetKind; label: string }> = [
  { value: 'thread', label: 'Run an agent' },
  { value: 'script', label: 'Run scripts only' },
  { value: 'notify', label: 'Send a notification' },
  { value: 'workflow', label: 'Run a workflow' },
];

/** Target-kind picker: agent thread, script-only job, notification or workflow where supported. */
export function SubscriptionTargetKindSelect({
  value,
  supportsNotify,
  supportsScript,
  supportsWorkflow,
  onChange,
}: {
  value: AddonTriggerTargetKind;
  supportsNotify: boolean;
  supportsScript: boolean;
  supportsWorkflow: boolean;
  onChange: (kind: AddonTriggerTargetKind) => void;
}) {
  const items = TARGET_ITEMS.filter(
    (item) =>
      (item.value !== 'notify' || supportsNotify) &&
      (item.value !== 'script' || supportsScript) &&
      (item.value !== 'workflow' || supportsWorkflow),
  );
  return (
    <Field>
      <FieldLabel>What runs</FieldLabel>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next === 'thread' || next === 'script' || next === 'notify' || next === 'workflow') {
            onChange(next);
          }
        }}
        aria-label="Trigger target kind"
      >
        <SelectTrigger className="w-full" data-testid="subscription-target-kind">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start" className="w-full">
          <SelectGroup>
            {items.map((item) => (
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
  onRecipientReplace,
}: {
  orgId: string;
  channels: readonly NotificationChannelView[];
  channel: string;
  recipient: Record<string, FieldValue>;
  onChannel: (channel: string) => void;
  onRecipient: (key: string, value: FieldValue) => void;
  onRecipientReplace: (recipient: Record<string, FieldValue>) => void;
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
      {selected?.kind === INBOX_CHANNEL ? (
        <InboxNotifyTargetFields
          orgId={orgId}
          recipient={recipient}
          error={readiness.inboxError}
          onRecipientReplace={onRecipientReplace}
        />
      ) : (
        renderNotifyBody({
          recipientFields,
          readiness,
          selected,
          recipient,
          orgId,
          onRecipient,
        })
      )}
    </div>
  );
}

const INBOX_RECIPIENT_ITEMS: Array<{ value: InboxRecipientKind; label: string }> = [
  { value: 'org-notice', label: 'Everyone in the org (notice)' },
  { value: 'actor', label: 'One teammate' },
  { value: 'department-lead', label: 'A unit lead' },
  { value: 'department-members', label: 'A unit’s members' },
  { value: 'org-role', label: 'An org role' },
];

const ORG_ROLE_ITEMS = [
  { value: 'owner', label: 'Owners' },
  { value: 'admin', label: 'Admins' },
];

function inboxRecipientFor(
  kind: InboxRecipientKind,
  recipient: Record<string, FieldValue>,
): Record<string, string> {
  if (kind === 'actor') {
    return { actorId: typeof recipient.actorId === 'string' ? recipient.actorId : '' };
  }
  if (kind === 'department-lead' || kind === 'department-members') {
    return {
      departmentId: typeof recipient.departmentId === 'string' ? recipient.departmentId : '',
      targetKind: kind,
    };
  }
  if (kind === 'org-role') {
    return {
      targetKind: 'org-role',
      role: recipient.role === 'admin' ? 'admin' : 'owner',
    };
  }
  return {};
}

/** Inbox recipient editor: org notice, one actor, a unit lead/members, or an org role. */
function InboxNotifyTargetFields({
  orgId,
  recipient,
  error,
  onRecipientReplace,
}: {
  orgId: string;
  recipient: Record<string, FieldValue>;
  error: string | null;
  onRecipientReplace: (recipient: Record<string, FieldValue>) => void;
}) {
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));
  const actors = actorsQuery.data?.items ?? [];
  const departments = departmentsQuery.data?.items ?? [];
  const kind = inboxRecipientKindOf(recipient) ?? 'org-notice';
  const selectedActor = actors.find((actor) => actor.id === recipient.actorId) ?? null;
  const selectedUnit =
    departments.find((department) => department.id === recipient.departmentId) ?? null;
  const actorGroups = actorPickerGroups(actors.filter((actor) => actor.status === 'active'));
  const unitGroups: ActorPickerGroup[] = actorPickerGroups(
    [],
    departments.map((department) => ({
      id: department.id,
      name: department.name,
      departmentKind: department.kind,
      leadName: department.lead?.displayName ?? null,
    })),
  );
  return (
    <div className="flex flex-col gap-2" data-testid="inbox-notify-target">
      <Select
        items={INBOX_RECIPIENT_ITEMS}
        value={kind}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onRecipientReplace(inboxRecipientFor(next as InboxRecipientKind, recipient));
          }
        }}
        aria-label="Inbox recipient kind"
      >
        <SelectTrigger className="w-full" data-testid="inbox-recipient-kind">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {INBOX_RECIPIENT_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {kind === 'actor' ? (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ActorPicker
              groups={actorGroups}
              value={selectedActor}
              placeholder="Pick a teammate"
              searchPlaceholder="Search people and agents"
              testId="inbox-recipient-actor"
              onSelect={(entry: ActorPickerEntry) => {
                if (entry.kind === 'actor') {
                  onRecipientReplace({ actorId: entry.actor.id });
                }
              }}
            />
          </div>
          {selectedActor ? <ClearRecipient onClear={() => onRecipientReplace({})} /> : null}
        </div>
      ) : null}
      {kind === 'department-lead' || kind === 'department-members' ? (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ActorPicker
              groups={unitGroups}
              placeholder={selectedUnit?.name ?? 'Pick a unit'}
              searchPlaceholder="Search units"
              emptyText="No units yet — create one in Settings → Structure"
              testId="inbox-recipient-unit"
              onSelect={(entry: ActorPickerEntry) => {
                if (entry.kind === 'unit') {
                  onRecipientReplace({
                    departmentId: entry.id,
                    targetKind: kind,
                  });
                }
              }}
            />
          </div>
          {selectedUnit ? <ClearRecipient onClear={() => onRecipientReplace({})} /> : null}
        </div>
      ) : null}
      {kind === 'org-role' ? (
        <Select
          items={ORG_ROLE_ITEMS}
          value={typeof recipient.role === 'string' ? recipient.role : 'owner'}
          onValueChange={(next) => {
            if (next === 'owner' || next === 'admin') {
              onRecipientReplace({ targetKind: 'org-role', role: next });
            }
          }}
          aria-label="Notification org role"
        >
          <SelectTrigger className="w-full" data-testid="inbox-recipient-role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {ORG_ROLE_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      <FieldDescription>
        Everyone in the org sees a notice read-only in the inbox. Personal targets resolve at save
        again at fire; a departed actor or deleted unit stops the save with the fix named.
      </FieldDescription>
    </div>
  );
}

function ClearRecipient({ onClear }: { onClear: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={onClear}>
      Clear
    </Button>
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
