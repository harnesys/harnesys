import { useState } from 'react';
import {
  ApprovalButtons,
  alwaysAllowLabelOf,
  defaultFileScope,
  defaultShellScope,
  FileScopeCrumbs,
  type FileScopeOption,
  RememberPanel,
  ruleOf,
  ShellCommandBlock,
  shellCommandOf,
  shellScopeHint,
  shellScopeOptions,
} from '@/entities/approval';
import { InputGroupAddon, InputGroupTextarea } from '@/shared/ui/input-group';
import { toast } from '@/shared/ui/toast';
import { respondToAsk } from '../model/hitl-actions';
import type { PendingHitl } from '../model/pending-hitl';
import { HitlShell } from './hitl-shell';

export type AskDecision = (payload: Record<string, unknown>, title: string) => Promise<void>;

export function ShellConfirmCard({
  pending,
  threadId,
  decide,
}: {
  pending: PendingHitl;
  threadId: string;
  decide?: AskDecision;
}) {
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const view = shellCommandOf(pending.tool?.input);
  const selected = defaultShellScope(shellScopeOptions(view.command));
  const scopeHint = shellScopeHint(selected);
  const scoped = pending.source === 'permission';
  const send = async (payload: Record<string, unknown>, title: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      if (decide !== undefined) {
        await decide(payload, title);
      } else {
        await respondToAsk(threadId, pending, payload);
      }
    } catch (error) {
      toast.add({
        title,
        description: error instanceof Error ? error.message : 'Confirm failed',
      });
    } finally {
      setBusy(false);
    }
  };
  const allow = (scope?: 'once' | 'run' | 'always') => {
    const rule = scope === 'always' && selected ? ruleOf(selected, 'agent') : undefined;
    void send(
      scoped
        ? { approved: true, ...(scope ? { scope } : {}), ...(rule ? { rule } : {}) }
        : { approved: true, ...(rule ? { rule } : {}) },
      'Could not allow',
    );
  };
  return (
    <HitlShell>
      <div className="flex flex-col gap-1.5 px-3 pt-2.5">
        <p className="font-medium text-sm">Run this command?</p>
        {pending.agentName ? (
          <p className="text-[11px] text-muted-foreground">Subagent · {pending.agentName}</p>
        ) : null}
        <ShellCommandBlock view={view} />
        {scopeHint ? (
          <p className="font-mono text-[11px] text-muted-foreground">{scopeHint}</p>
        ) : null}
      </div>
      <InputGroupTextarea
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Deny reason (optional)"
        disabled={busy}
        rows={1}
        className="min-h-0 py-1.5 text-sm"
      />
      <InputGroupAddon align="block-end" className="px-2 pb-2">
        <ApprovalButtons
          busy={busy}
          onDeny={() => {
            void send({ approved: false, reason: reason.trim() || undefined }, 'Could not deny');
          }}
          onAllowOnce={() => allow('once')}
          onAllowRun={scoped ? () => allow('run') : undefined}
          onAlwaysAllow={() => allow('always')}
          alwaysAllowDisabled={selected === null}
          alwaysAllowReason={view.command ? undefined : 'No command captured'}
        />
      </InputGroupAddon>
    </HitlShell>
  );
}

const FILE_TOOL_QUESTIONS: Record<string, string> = {
  read_file: 'Read this file?',
  list_dir: 'List this folder?',
  glob: 'Find files in this folder?',
  grep: 'Search this folder?',
  write_file: 'Write this file?',
  edit_file: 'Edit this file?',
  delete_file: 'Delete this file?',
  move_file: 'Move this file?',
};

export function isFileToolAsk(name: string | undefined): boolean {
  return name !== undefined && Object.hasOwn(FILE_TOOL_QUESTIONS, name);
}

function fileAskTitle(toolName: string | undefined): string {
  return (toolName !== undefined ? FILE_TOOL_QUESTIONS[toolName] : undefined) ?? 'Read this file?';
}

export function FileConfirmCard({
  pending,
  threadId,
  decide,
}: {
  pending: PendingHitl;
  threadId: string;
  decide?: AskDecision;
}) {
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [choice, setChoice] = useState<FileScopeOption | null>(null);
  const toolName = pending.tool?.name;
  const subject = pending.tool?.subject?.file ?? null;
  const requestedPath = requestedPathOf(pending.tool?.input);
  const canonical = subject?.path ?? (requestedPath?.startsWith('/') ? requestedPath : null);
  const selected = choice ?? (canonical ? defaultFileScope(canonical, toolName) : null);
  const scoped = pending.source === 'permission';
  const alwaysAllowLabel = alwaysAllowLabelOf(selected, scoped);
  const send = async (payload: Record<string, unknown>, title: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      if (decide !== undefined) {
        await decide(payload, title);
      } else {
        await respondToAsk(threadId, pending, payload);
      }
    } catch (error) {
      toast.add({
        title,
        description: error instanceof Error ? error.message : 'Confirm failed',
      });
    } finally {
      setBusy(false);
    }
  };
  const allow = (scope?: 'once' | 'run' | 'always') => {
    const rule = scope === 'always' && selected ? ruleOf(selected, 'agent') : undefined;
    void send(
      scoped
        ? { approved: true, ...(scope ? { scope } : {}), ...(rule ? { rule } : {}) }
        : { approved: true, ...(rule ? { rule } : {}) },
      'Could not allow',
    );
  };
  return (
    <HitlShell>
      <div className="flex flex-col gap-1.5 px-3 pt-2.5">
        <p className="font-medium text-sm">{fileAskTitle(toolName)}</p>
        {pending.agentName ? (
          <p className="text-[11px] text-muted-foreground">Subagent · {pending.agentName}</p>
        ) : null}
        {subject ? (
          <p className="text-[11px] text-muted-foreground">This path needs explicit approval.</p>
        ) : null}
        <p
          className="truncate font-mono text-[11px] text-muted-foreground"
          title={canonical ?? requestedPath ?? undefined}
        >
          {canonical ?? requestedPath}
        </p>
        {canonical !== null ? (
          <RememberPanel>
            <FileScopeCrumbs
              path={canonical}
              toolName={toolName}
              selectedPattern={selected?.pattern ?? ''}
              onSelect={setChoice}
              disabled={busy}
            />
          </RememberPanel>
        ) : null}
      </div>
      <InputGroupTextarea
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Deny reason (optional)"
        disabled={busy}
        rows={1}
        className="min-h-0 py-1.5 text-sm"
      />
      <InputGroupAddon align="block-end" className="px-2 pb-2">
        <ApprovalButtons
          busy={busy}
          onDeny={() => {
            void send({ approved: false, reason: reason.trim() || undefined }, 'Could not deny');
          }}
          onAllowOnce={() => allow('once')}
          onAllowRun={scoped ? () => allow('run') : undefined}
          onAlwaysAllow={() => allow('always')}
          alwaysAllowDisabled={selected === null}
          alwaysAllowReason={
            canonical ? undefined : 'Only relative path in the ask — allow once instead'
          }
          alwaysAllowLabel={alwaysAllowLabel}
        />
      </InputGroupAddon>
    </HitlShell>
  );
}

function requestedPathOf(input: unknown): string | null {
  if (input !== null && typeof input === 'object') {
    for (const key of ['path', 'from']) {
      const value = (input as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.length > 0) {
        return value;
      }
    }
  }
  return null;
}
