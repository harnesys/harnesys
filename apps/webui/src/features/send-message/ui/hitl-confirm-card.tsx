import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { InputGroupAddon, InputGroupTextarea } from '@/shared/ui/input-group';
import { toast } from '@/shared/ui/toast';
import { respondToAsk } from '../model/hitl-actions';
import type { PendingHitl } from '../model/pending-hitl';
import { summarizeToolInput } from '../model/tool-input-summary';
import { HitlPreview } from './hitl-preview';
import { HitlShell } from './hitl-shell';
import type { AskDecision } from './hitl-shell-confirm';

export function ConfirmCard({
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
  const name = pending.tool?.name ?? 'tool';
  let inputStr = '';
  if (pending.tool?.input != null) {
    inputStr =
      typeof pending.tool.input === 'string'
        ? pending.tool.input
        : JSON.stringify(pending.tool.input);
  }
  const summary = summarizeToolInput(name, inputStr);
  const pathLine = summary.lines.find((line) => line.label === 'path')?.value;
  const detailLines = summary.lines.filter((line) => line.label !== 'path');
  const scoped = pending.source === 'permission';
  const promptLine = pending.prompt ? truncateText(pending.prompt, 200) : null;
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
    void send(
      scoped ? { approved: true, ...(scope ? { scope } : {}) } : { approved: true },
      'Could not allow',
    );
  };
  return (
    <HitlShell>
      <div className="flex flex-col gap-1 px-3 pt-2.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <p className="shrink-0 font-medium text-sm">Allow {summary.title}?</p>
          {pathLine ? (
            <p className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
              {pathLine}
            </p>
          ) : null}
        </div>
        {pending.agentName ? (
          <p className="text-[11px] text-muted-foreground">Subagent · {pending.agentName}</p>
        ) : null}
        {promptLine ? (
          <p className="whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground">
            {promptLine}
          </p>
        ) : null}
        {detailLines.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-0.5">
            {detailLines.map((line, index) => (
              <p
                key={`${line.label}-${index}`}
                className="truncate font-mono text-[11px] text-muted-foreground"
              >
                {line.label} {line.value}
              </p>
            ))}
          </div>
        ) : null}
        {summary.preview ? <HitlPreview preview={summary.preview} /> : null}
        {!pathLine && !promptLine && detailLines.length === 0 && !summary.preview ? (
          <p className="text-[11px] text-muted-foreground">No input parameters.</p>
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

      <InputGroupAddon align="block-end" className="justify-end gap-1.5 px-2 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          className="h-7 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() =>
            void send({ approved: false, reason: reason.trim() || undefined }, 'Could not deny')
          }
        >
          Deny
        </Button>
        {scoped ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              className="h-7"
              onClick={() => allow('once')}
            >
              Allow once
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              className="h-7"
              onClick={() => allow('run')}
            >
              Allow this run
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          size="sm"
          disabled={busy}
          className="h-7"
          onClick={() => allow('always')}
        >
          {scoped ? 'Always allow' : 'Allow'}
        </Button>
      </InputGroupAddon>
    </HitlShell>
  );
}

export function truncateText(text: string, max: number): string {
  const compact = text.trim();
  if (compact.length <= max) {
    return compact;
  }
  return `${compact.slice(0, Math.max(0, max - 1))}…`;
}
