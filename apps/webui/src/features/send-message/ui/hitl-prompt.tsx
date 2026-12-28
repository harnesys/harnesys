import type { AskPayload, SessionEvent } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { approvalsQuery, pendingAgentChangeOf } from '@/entities/approval';
import { useSessionStore } from '@/entities/session';
import { notifyApprovalRequested, useSelectedThread } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { InputGroupAddon, InputGroupTextarea } from '@/shared/ui/input-group';
import { Label } from '@/shared/ui/label';
import { Markdown } from '@/shared/ui/markdown';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { toast } from '@/shared/ui/toast';
import { budgetUnit, defaultBudgetAmount, extendPayloadOf } from '../model/budget-extend';
import { rejectAsk, respondToAsk } from '../model/hitl-actions';
import { type PendingHitl, pendingHitl } from '../model/pending-hitl';
import { AgentChangePromptCard } from './agent-change-prompt-card';
import { BrowserLoginCard } from './browser-login-card';
import { DelegatedApprovalCards, delegatedApprovalsOf } from './delegated-approval-cards';
import { ConfirmCard } from './hitl-confirm-card';
import { HitlShell } from './hitl-shell';
import { FileConfirmCard, isFileToolAsk, ShellConfirmCard } from './hitl-shell-confirm';

const EMPTY_EVENTS: SessionEvent[] = [];

export function HitlPrompt({ threadId: boundThreadId }: { threadId?: string } = {}) {
  const thread = useSelectedThread();
  const threadId = boundThreadId ?? thread?.id ?? '';
  const pending = useSessionStore((state) =>
    threadId ? pendingHitl(state.events[threadId] ?? EMPTY_EVENTS) : null,
  );
  const orgId = useOrgId() ?? '';
  const approvals = useQuery(approvalsQuery(orgId)).data?.items;
  const pendingChange = pendingAgentChangeOf(approvals, threadId);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const askId = pending?.askId;
  useEffect(() => {
    if (!askId) {
      return;
    }
    notifyApprovalRequested(`hitl-${askId}`);
    shellRef.current?.querySelector('textarea')?.focus();
  }, [askId]);
  if (pendingChange !== null) {
    return (
      <div ref={shellRef} className="mx-auto w-full max-w-3xl px-4 pb-2" data-testid="hitl-prompt">
        <AgentChangePromptCard approval={pendingChange} />
      </div>
    );
  }
  if (!pending) {
    const delegated = delegatedApprovalsOf(approvals ?? [], threadId);
    if (delegated.length === 0) {
      return null;
    }
    return (
      <div ref={shellRef} className="mx-auto w-full max-w-3xl px-4 pb-2" data-testid="hitl-prompt">
        <DelegatedApprovalCards approvals={delegated} />
      </div>
    );
  }
  if (pending.source === 'budget') {
    return (
      <div ref={shellRef} className="mx-auto w-full max-w-3xl px-4 pb-2" data-testid="hitl-prompt">
        <BudgetCard key={pending.askId} pending={pending} threadId={threadId} />
      </div>
    );
  }
  const isConfirm = pending.source === 'permission' || pending.source === 'approve';
  let card = <AskCard key={pending.askId} pending={pending} threadId={threadId} />;
  if (pending.tool?.name === 'browser_login' && pending.source === 'ask_user') {
    card = <BrowserLoginCard key={pending.askId} pending={pending} threadId={threadId} />;
  } else if (isConfirm && pending.tool?.name === 'shell') {
    card = <ShellConfirmCard key={pending.askId} pending={pending} threadId={threadId} />;
  } else if (isConfirm && isFileToolAsk(pending.tool?.name)) {
    card = <FileConfirmCard key={pending.askId} pending={pending} threadId={threadId} />;
  } else if (isConfirm) {
    card = <ConfirmCard key={pending.askId} pending={pending} threadId={threadId} />;
  }
  return (
    <div ref={shellRef} className="mx-auto w-full max-w-3xl px-4 pb-2" data-testid="hitl-prompt">
      {card}
    </div>
  );
}

function BudgetCard({ pending, threadId }: { pending: PendingHitl; threadId: string }) {
  const budget = pending.budget;
  const unit = budget ? budgetUnit(budget.kind) : 'steps';
  const [amount, setAmount] = useState(() => (budget ? String(defaultBudgetAmount(budget)) : '1'));
  const [busy, setBusy] = useState(false);
  const payload = budget ? extendPayloadOf(budget, amount) : { approved: true };
  const canContinue = payload !== null;
  const decide = async (continueRun: boolean) => {
    if (busy || (continueRun && payload === null)) {
      return;
    }
    setBusy(true);
    try {
      if (continueRun && payload !== null) {
        await respondToAsk(threadId, pending, payload);
      } else {
        await rejectAsk(threadId, pending);
      }
    } catch (error) {
      toast.add({
        title: continueRun ? 'Could not continue' : 'Could not stop',
        description: error instanceof Error ? error.message : 'Budget confirm failed',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <HitlShell>
      <div className="flex flex-col gap-1 px-3 pt-2.5">
        <p className="font-medium text-sm">Budget limit reached</p>
        {pending.prompt ? (
          <Markdown text={pending.prompt} className="px-0 text-[11px] text-muted-foreground" />
        ) : null}
        {budget ? (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted-foreground">
            <span>
              used {budget.used} of {budget.limit} {unit}
            </span>
            <label htmlFor={`budget-extend-${pending.askId}`} className="ml-1">
              Extend by
            </label>
            <Input
              id={`budget-extend-${pending.askId}`}
              value={amount}
              inputMode="numeric"
              disabled={busy}
              onChange={(event) => {
                setAmount(event.target.value);
              }}
              className="h-7 w-20 rounded-lg border-border/70 bg-background text-xs tabular-nums"
              data-testid="budget-extend"
            />
            <span>{unit}</span>
          </div>
        ) : null}
      </div>
      <InputGroupAddon align="block-end" className="justify-end gap-1.5 px-2 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          className="h-7 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => void decide(false)}
        >
          Stop
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || !canContinue}
          className="h-7"
          onClick={() => void decide(true)}
        >
          Continue
        </Button>
      </InputGroupAddon>
    </HitlShell>
  );
}
function AskCard({ pending, threadId }: { pending: PendingHitl; threadId: string }) {
  const schema = pending.schema as Record<string, unknown> | undefined;
  const options =
    (schema?.options as Array<{
      id: string;
      label: string;
    }>) ?? [];
  const multi = Boolean(schema?.multi);
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) => {
    setSelected((prev) => {
      if (multi) {
        return prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      }
      return prev.includes(id) ? [] : [id];
    });
  };
  const submit = async () => {
    if (busy) {
      return;
    }
    const trimmed = text.trim();
    const payload: AskPayload = {};
    if (selected.length > 0) {
      payload.optionIds = selected;
    }
    if (trimmed) {
      payload.text = trimmed;
    }
    if (!payload.optionIds && !payload.text) {
      return;
    }
    setBusy(true);
    try {
      await respondToAsk(threadId, pending, payload);
    } catch (error) {
      toast.add({
        title: 'Could not answer',
        description: error instanceof Error ? error.message : 'Answer failed',
      });
    } finally {
      setBusy(false);
    }
  };
  const canSubmit = selected.length > 0 || text.trim().length > 0;
  const cancel = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await rejectAsk(threadId, pending);
    } catch (error) {
      toast.add({
        title: 'Could not cancel',
        description: error instanceof Error ? error.message : 'Cancel failed',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <HitlShell>
      <div className="flex flex-col gap-1 px-3 pt-2.5">
        {pending.prompt ? <Markdown text={pending.prompt} className="px-0 text-sm" /> : null}
        {options.length > 0 &&
          (multi ? (
            <div className="flex flex-col gap-0.5 py-0.5">
              {options.map((option) => {
                const active = selected.includes(option.id);
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={busy}
                    onClick={() => toggle(option.id)}
                    className={cn(
                      'flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm transition-colors',
                      active ? 'bg-muted text-foreground' : 'hover:bg-muted/60',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-3.5 shrink-0 items-center justify-center rounded-sm border text-[9px]',
                        active ? 'border-foreground bg-foreground text-background' : 'border-input',
                      )}
                    >
                      {active ? '✓' : null}
                    </span>
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <RadioGroup
              value={selected[0] ?? ''}
              disabled={busy}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  setSelected(value ? [value] : []);
                }
              }}
              className="gap-0.5 py-0.5"
            >
              {options.map((option) => (
                <Label
                  key={option.id}
                  htmlFor={`hitl-opt-${option.id}`}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 font-normal transition-colors',
                    selected[0] === option.id ? 'bg-muted' : 'hover:bg-muted/60',
                  )}
                >
                  <RadioGroupItem
                    id={`hitl-opt-${option.id}`}
                    value={option.id}
                    className="data-checked:border-live data-checked:bg-live data-checked:text-white dark:data-checked:bg-live"
                  />
                  <span className="text-sm">{option.label}</span>
                </Label>
              ))}
            </RadioGroup>
          ))}
      </div>

      <InputGroupTextarea
        id="hitl-ask-custom"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={options.length > 0 ? 'Or type your own answer…' : 'Your answer…'}
        disabled={busy}
        rows={1}
        className="min-h-0 py-1.5 text-sm"
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && canSubmit) {
            event.preventDefault();
            void submit();
          }
        }}
      />

      <InputGroupAddon align="block-end" className="justify-end gap-1.5 px-2 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          className="h-7 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => void cancel()}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || !canSubmit}
          className="h-7"
          onClick={() => void submit()}
        >
          Submit
        </Button>
      </InputGroupAddon>
    </HitlShell>
  );
}
