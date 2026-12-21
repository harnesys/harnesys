import type { WorkspaceRef } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ThreadBindingSelects, useThreadStore, WorkspaceRefSelect } from '@/entities/thread';
import { createThreadRecord, listThreads } from '@/shared/api';
import { cn } from '@/shared/lib/utils';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';

export const NEW_TRIGGER_THREAD_VALUE = 'new';

function targetDescription(
  linkedThread: TriggerThreadOption | undefined,
  allowed: boolean,
): string {
  if (linkedThread === undefined) {
    return 'Creates a new thread dedicated to this trigger; its runs and your own messages there execute in the selected folder. You may reuse an existing thread instead: a thread can hold several triggers, they must share its workspace, and their runs execute one at a time.';
  }
  if (!allowed) {
    return 'Profile applies to the thread. This thread keeps its own location, so a trigger workspace is not available.';
  }
  return 'Profile applies to the thread. The folder becomes the thread working directory: trigger runs and your own messages there execute in it. This thread can hold several triggers; their runs share one queue and execute one at a time. A trigger re-applies its workspace on every fire and overrides manual location changes.';
}

export async function resolveTriggerThread(input: {
  agentId: string;
  threadId: string;
  label: string;
}): Promise<string> {
  if (input.threadId) {
    return input.threadId;
  }
  const thread = await createThreadRecord({
    agentId: input.agentId,
    kind: 'chat',
    title: input.label,
    origin: 'automation',
    policy: { historyMode: 'none' },
  });
  return thread.id;
}

interface TriggerThreadOption {
  id: string;
  agentId: string | null;
  title: string;
  kind?: string;
  runProfileId?: string | null;
  workspaceRef?: WorkspaceRef | null;
  bindingLocked?: boolean;
}

export function ScriptTargetField({
  orgId,
  workspace,
  onWorkspace,
}: {
  orgId: string;
  workspace: WorkspaceRef | null;
  onWorkspace: (ref: WorkspaceRef | null) => void;
}) {
  return (
    <Field>
      <FieldLabel>Working folder</FieldLabel>
      <div className="grid items-start gap-1.5">
        <WorkspaceRefSelect
          orgId={orgId}
          value={workspace}
          onChange={onWorkspace}
          inheritLabel="Choose a folder"
          label="Folder or source"
          testId="trigger-script-workspace"
          allowInherit={false}
          allowThread={false}
        />
      </div>
      <FieldDescription>
        Scripts run on this host with your user permissions in this folder. No agent or thread is
        created.
      </FieldDescription>
    </Field>
  );
}

export function TriggerTargetField({
  orgId,
  agentId,
  value,
  onChange,
  currentThreadId,
  workspace,
  onWorkspace,
}: {
  orgId: string;
  agentId: string;
  value: string;
  onChange: (threadId: string) => void;
  currentThreadId?: string;
  workspace: WorkspaceRef | null;
  onWorkspace: (ref: WorkspaceRef | null) => void;
}) {
  const storeThreads = useThreadStore((state) => state.items);
  const orgThreads = useQuery({
    queryKey: ['trigger-target-threads', orgId],
    queryFn: () => listThreads(orgId),
    enabled: orgId.length > 0,
    gcTime: 0,
    staleTime: 0,
  });
  const byId = new Map<string, TriggerThreadOption>();
  for (const thread of storeThreads) {
    if (thread.kind === 'workflow') {
      continue;
    }
    byId.set(thread.id, {
      id: thread.id,
      agentId: thread.agentId,
      title: thread.title,
      kind: thread.kind,
      runProfileId: thread.runProfileId,
      workspaceRef: thread.workspaceRef,
      bindingLocked: thread.bindingLocked,
    });
  }
  for (const thread of orgThreads.data ?? []) {
    if (!byId.has(thread.id)) {
      byId.set(thread.id, {
        id: thread.id,
        agentId: thread.agentId,
        title: thread.title,
        kind: thread.kind,
        runProfileId: thread.runProfileId,
        workspaceRef: thread.workspaceRef,
        bindingLocked: thread.bindingLocked,
      });
    }
  }
  const linkedThread = value ? byId.get(value) : undefined;
  const workspaceAllowed =
    linkedThread === undefined || (linkedThread.kind !== 'issue' && linkedThread.kind !== 'group');
  useEffect(() => {
    if (!workspaceAllowed && workspace !== null) {
      onWorkspace(null);
    }
  }, [onWorkspace, workspace, workspaceAllowed]);
  const description = targetDescription(linkedThread, workspaceAllowed);
  const threadsForAgent = [...byId.values()].filter((thread) => thread.agentId === agentId);
  const items = [
    { value: NEW_TRIGGER_THREAD_VALUE, label: 'New dedicated thread' },
    ...threadsForAgent.map((thread) => ({
      value: thread.id,
      label: thread.title.trim() || 'Untitled',
    })),
    ...(currentThreadId && !threadsForAgent.some((thread) => thread.id === currentThreadId)
      ? [{ value: currentThreadId, label: 'Current thread' }]
      : []),
  ];
  return (
    <Field>
      <FieldLabel>Wake thread</FieldLabel>
      <div
        className={cn(
          'grid items-start gap-1.5',
          linkedThread
            ? 'sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.5fr)]'
            : 'sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)]',
        )}
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">Thread</span>
          <Select
            aria-label="Wake thread"
            items={items}
            value={value || NEW_TRIGGER_THREAD_VALUE}
            onValueChange={(next) => {
              if (typeof next === 'string') {
                onChange(next === NEW_TRIGGER_THREAD_VALUE ? '' : next);
              }
            }}
          >
            <SelectTrigger id="trigger-thread" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {items.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        {linkedThread ? (
          <ThreadBindingSelects
            orgId={orgId}
            threadId={linkedThread.id}
            runProfileId={linkedThread.runProfileId ?? null}
            workspaceRef={linkedThread.workspaceRef ?? null}
            bindingLocked={linkedThread.bindingLocked ?? false}
            showWorkspace={false}
          />
        ) : null}
        {workspaceAllowed ? (
          <WorkspaceRefSelect
            orgId={orgId}
            value={workspace ?? linkedThread?.workspaceRef ?? null}
            onChange={onWorkspace}
            inheritLabel="Use agent default"
            testId="trigger-workspace"
          />
        ) : (
          <p className="text-muted-foreground text-xs" data-testid="trigger-workspace-managed">
            {linkedThread?.kind === 'issue'
              ? 'Issue threads keep the issue location; change it in the issue card.'
              : 'Group threads keep their own location; a trigger workspace is not available.'}
          </p>
        )}
      </div>
      <FieldDescription>{description}</FieldDescription>
    </Field>
  );
}
