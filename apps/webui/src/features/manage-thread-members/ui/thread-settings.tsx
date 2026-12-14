import { useQuery } from '@tanstack/react-query';
import { CheckIcon, LogOutIcon, Settings2Icon, Trash2Icon } from 'lucide-react';
import { useId, useState } from 'react';
import { useSessionStore } from '@/entities/session';
import type { Thread } from '@/entities/thread';
import { useThreadStore } from '@/entities/thread';
import { useIdeStore } from '@/features/ide';
import {
  closeThread,
  confirmDeleteThread,
  deleteThreadLinkedResources,
} from '@/features/switch-thread';
import {
  leaveThread,
  myActorQuery,
  updateThreadMeta,
  updateThreadReadState,
  updateThreadVisibility,
} from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { currentUserQuery } from '@/shared/api/sessions';
import { useStudioNavigation } from '@/shared/config/navigation';
import { Button } from '@/shared/ui/button';
import { ColorPicker, HEX_COLOR_PALETTE } from '@/shared/ui/color-picker';
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from '@/shared/ui/field';
import { IconPicker } from '@/shared/ui/icon-picker';
import { Input } from '@/shared/ui/input';
import { InputGroupButton } from '@/shared/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import { THREAD_ICON_SUGGESTIONS } from '../model/thread-icons';
import { mutateThread } from '../model/thread-members-mutation';
import { DownloadThreadDiagnostics } from './download-thread-diagnostics';
import { ThreadContextFiles } from './thread-context-files';
import { ThreadMemberList } from './thread-member-list';
import {
  AutoReplyAgentField,
  HistoryAnchorField,
  HistoryModeField,
  MentionGatingField,
  ResponderModeField,
} from './thread-settings-fields';

export function ThreadSettings({ thread, className }: { thread: Thread; className?: string }) {
  const isGroup = thread.kind === 'group';
  const isDirect = thread.kind === 'direct';
  const isConversation = isGroup || thread.kind === 'chat' || isDirect;
  const hasAgentMember = thread.members.some((member) => member.actor.kind === 'agent');
  const canDelete = thread.kind === 'chat' || isGroup || thread.kind === 'issue';
  return (
    <Popover>
      <PopoverTrigger
        render={
          <InputGroupButton
            size="icon-xs"
            variant="ghost"
            aria-label="Thread settings"
            title="Thread settings"
            className={className}
          />
        }
      >
        <Settings2Icon />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        className="max-h-[90vh] w-96 space-y-4 overflow-y-auto p-3"
      >
        <p className="font-medium text-sm">Thread settings</p>
        <TitleField thread={thread} />
        {isConversation ? (
          <section className="space-y-2">
            <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              Members
            </p>
            <ThreadMemberList thread={thread} />
          </section>
        ) : null}
        {isGroup ? <AppearanceField thread={thread} /> : null}
        {isConversation ? <VisibilityField thread={thread} /> : null}
        {hasAgentMember ? (
          <>
            <ThreadContextFiles thread={thread} />
            <HistoryModeField thread={thread} />
            <HistoryAnchorField thread={thread} />
            <ResponderModeField thread={thread} />
          </>
        ) : null}
        {isGroup && hasAgentMember ? <AutoReplyAgentField thread={thread} /> : null}
        {isGroup && hasAgentMember ? <MentionGatingField thread={thread} /> : null}
        {isConversation ? <MuteField thread={thread} /> : null}
        <DownloadThreadDiagnostics thread={thread} />
        {isConversation && !isDirect ? <LeaveThreadButton thread={thread} /> : null}
        {canDelete ? <DeleteThreadButton thread={thread} isGroup={isGroup} /> : null}
      </PopoverContent>
    </Popover>
  );
}

function TitleField({ thread }: { thread: Thread }) {
  const titleFieldId = useId();
  const [title, setTitle] = useState(thread.title);
  const trimmedTitle = title.trim();
  const titleChanged = trimmedTitle.length > 0 && trimmedTitle !== thread.title;
  const saveTitle = () => {
    if (!titleChanged) {
      return;
    }
    void mutateThread(() => updateThreadMeta(thread.id, { title: trimmedTitle }));
  };
  return (
    <Field>
      <FieldLabel htmlFor={titleFieldId}>Title</FieldLabel>
      <div className="flex items-center gap-1.5">
        <Input
          id={titleFieldId}
          type="text"
          className="h-7 text-xs"
          value={title}
          maxLength={120}
          placeholder="Thread title"
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              saveTitle();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="icon-xs"
          className="size-7"
          aria-label="Save title"
          title="Save title"
          disabled={!titleChanged}
          data-testid="thread-title-save"
          onClick={saveTitle}
        >
          <CheckIcon className="size-3" />
        </Button>
      </div>
    </Field>
  );
}

function useThreadViewer(thread: Thread) {
  const orgId = getActiveOrgId() ?? '';
  const myActor = useQuery(myActorQuery(orgId));
  const me = useQuery(currentUserQuery());
  const myActorId = myActor.data?.id ?? null;
  const viewer = thread.members.find((member) => member.actor.id === myActorId) ?? null;
  const canManage =
    viewer?.role === 'owner' || me.data?.capabilities.includes('member.manage') === true;
  return { viewer, canManage, myActorId };
}

function VisibilityField({ thread }: { thread: Thread }) {
  const { canManage } = useThreadViewer(thread);
  if (!canManage || (thread.kind !== 'chat' && thread.kind !== 'group')) {
    return null;
  }
  const shared = thread.visibility !== 'members';
  return (
    <Field orientation="horizontal" className="items-start justify-between gap-3">
      <FieldContent>
        <FieldTitle>Share with org</FieldTitle>
        <FieldDescription>
          {shared
            ? 'Anyone in the org can read this thread.'
            : 'Only thread members can read this thread.'}
        </FieldDescription>
      </FieldContent>
      <Switch
        aria-label="Share with org"
        checked={shared}
        data-testid="thread-visibility"
        onCheckedChange={(checked) =>
          void mutateThread(() => updateThreadVisibility(thread.id, checked ? 'org' : 'members'))
        }
      />
    </Field>
  );
}

function MuteField({ thread }: { thread: Thread }) {
  const { myActorId } = useThreadViewer(thread);
  if (!myActorId) {
    return null;
  }
  const muted = thread.mutedAt !== null && thread.mutedAt !== undefined;
  return (
    <Field orientation="horizontal" className="items-start justify-between gap-3">
      <FieldContent>
        <FieldTitle>Mute conversation</FieldTitle>
        <FieldDescription>
          Muted threads do not show unread badges or toasts. Direct mentions still notify you.
        </FieldDescription>
      </FieldContent>
      <Switch
        aria-label="Mute conversation"
        checked={muted}
        data-testid="thread-muted"
        onCheckedChange={(checked) =>
          void mutateThread(() => updateThreadReadState(thread.id, { muted: checked }))
        }
      />
    </Field>
  );
}

function AppearanceField({ thread }: { thread: Thread }) {
  return (
    <section className="space-y-2">
      <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        Appearance
      </p>
      <div className="space-y-2">
        <IconPicker
          value={thread.icon ?? null}
          onChange={(icon) => void mutateThread(() => updateThreadMeta(thread.id, { icon }))}
          suggestions={THREAD_ICON_SUGGESTIONS}
          allowNone
          ariaLabel="Channel icon"
          testIdPrefix="thread-icon"
        />
        <ColorPicker
          size="sm"
          items={HEX_COLOR_PALETTE}
          allowDefault
          allowCustom
          value={thread.color ?? null}
          onChange={(color) => void mutateThread(() => updateThreadMeta(thread.id, { color }))}
          testIdPrefix="thread-color"
        />
      </div>
    </section>
  );
}

function LeaveThreadButton({ thread }: { thread: Thread }) {
  const { viewer } = useThreadViewer(thread);
  const { openDesk } = useStudioNavigation();
  const ownerCount = thread.members.filter((member) => member.role === 'owner').length;
  if (!viewer || (viewer.role === 'owner' && ownerCount <= 1)) {
    return null;
  }
  const leave = () => {
    void leaveThread(thread.id)
      .then(() => {
        useSessionStore.getState().removeForThreads([thread.id]);
        useThreadStore.getState().remove(thread.id);
        const orgId = thread.orgId;
        if (orgId) {
          useIdeStore.getState().closeByEntity(orgId, 'thread', thread.id);
        }
        openDesk();
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not leave conversation',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      });
  };
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="w-full"
      data-testid="thread-leave"
      onClick={leave}
    >
      <LogOutIcon className="size-3" />
      Leave conversation
    </Button>
  );
}

function DeleteThreadButton({ thread, isGroup }: { thread: Thread; isGroup: boolean }) {
  const { openDesk, openThread } = useStudioNavigation();
  const removeThread = () => {
    void confirmDeleteThread(thread).then(async (confirmed) => {
      if (!confirmed) {
        return;
      }
      const projectId = thread.orgId;
      try {
        const next = await closeThread(thread.id);
        try {
          await deleteThreadLinkedResources(confirmed);
        } catch (error) {
          toast.add({
            title: 'Could not delete linked issue or automations',
            description: error instanceof Error ? error.message : 'Request failed',
          });
        }
        if (!projectId) {
          return;
        }
        useIdeStore.getState().closeByEntity(projectId, 'thread', thread.id);
        if (next && useThreadStore.getState().byId(next)) {
          openThread(projectId, next);
        } else {
          openDesk();
        }
      } catch (error) {
        toast.add({
          title: 'Could not delete thread',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      }
    });
  };
  return (
    <Button
      type="button"
      variant="destructive"
      size="sm"
      aria-label={isGroup ? 'Delete group thread' : 'Delete thread'}
      title={isGroup ? 'Delete group thread' : 'Delete thread'}
      onClick={removeThread}
      className="w-full"
    >
      <Trash2Icon className="size-3" />
      {isGroup ? 'Delete Group' : 'Delete thread'}
    </Button>
  );
}
