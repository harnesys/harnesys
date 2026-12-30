import type { ApprovalDecisionScope, ApprovalOption, ApprovalRule } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { GlobeIcon, TerminalIcon } from 'lucide-react';
import {
  ApprovalButtons,
  defaultShellScope,
  type InboxApprovalRecord,
  ruleOf,
  ShellCommandBlock,
  shellCommandOf,
  shellScopeHint,
  shellScopeOptions,
} from '@/entities/approval';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import { useOrgId } from '@/shared/config/location';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import {
  APPROVAL_KIND_ICONS,
  isOldPendingAction,
  PRIMARY_DECISION_BUTTONS,
} from '../model/approval-presentation';
import { useApprovalDecision } from '../model/use-approval-decision';
import { AgentChangeCard } from './agent-change-card';
import { FileInboxCard } from './file-inbox-card';
import {
  AgeBadge,
  ApprovalFooter,
  ApprovalKindBadge,
  ApprovalTargetLine,
  approvalCardClassName,
  approvalDetailBlockClassName,
  DecisionDeadline,
  StaleWarning,
  StatusBadge,
} from './inbox-card-badges';
import { InboxStopRunButton } from './inbox-stop-run-button';
import { SpendInboxCard } from './spend-inbox-card';

export function InboxCard({ approval }: { approval: InboxApprovalRecord }) {
  const orgId = useOrgId() ?? '';
  const { data: agents } = useQuery(orgScopedAgentsQuery(orgId));
  const { note, setNote, busy, decideWith } = useApprovalDecision(approval);
  const agentName = agents?.items.find((agent) => agent.id === approval.agentId)?.name;
  const pending = approval.status === 'pending';
  const staleAction = isOldPendingAction(approval);
  const tool = approval.context.tool;
  const KindIcon = APPROVAL_KIND_ICONS[approval.kind];
  if (approval.context.network?.host) {
    return (
      <NetworkInboxCard
        approval={approval}
        agentName={agentName}
        pending={pending}
        staleAction={staleAction}
        note={note}
        setNote={setNote}
        busy={busy}
        onDecide={decideWith}
      />
    );
  }
  if (tool?.name === 'shell') {
    return (
      <ShellInboxCard
        approval={approval}
        agentName={agentName}
        pending={pending}
        staleAction={staleAction}
        note={note}
        setNote={setNote}
        busy={busy}
        onDecide={decideWith}
      />
    );
  }
  if (approval.kind === 'file_access' && approval.context.file) {
    return (
      <FileInboxCard
        approval={approval}
        file={approval.context.file}
        agentName={agentName}
        pending={pending}
        note={note}
        setNote={setNote}
        busy={busy}
        onDecide={decideWith}
      />
    );
  }
  if (approval.kind === 'agent_change') {
    return <AgentChangeCard approval={approval} />;
  }
  if (approval.kind === 'spend') {
    return (
      <SpendInboxCard
        approval={approval}
        agentName={agentName}
        pending={pending}
        staleAction={staleAction}
        note={note}
        setNote={setNote}
        busy={busy}
        onDecide={decideWith}
      />
    );
  }
  return (
    <article className={approvalCardClassName(approval.kind, pending)} data-testid="inbox-card">
      <header className="flex items-center gap-2.5">
        <ApprovalKindBadge kind={approval.kind} icon={KindIcon} />
        <span className="min-w-0 truncate text-muted-foreground text-xs">
          {agentName ?? `${approval.agentId.slice(0, 8)}…`}
        </span>
        {pending ? (
          <AgeBadge createdAt={approval.createdAt} />
        ) : (
          <StatusBadge status={approval.status} />
        )}
      </header>
      <p className="text-sm leading-snug">{approval.question}</p>
      <ApprovalTargetLine approval={approval} />
      {tool ? (
        <div className={approvalDetailBlockClassName(approval.kind)}>
          <TerminalIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-mono text-xs">{tool.name}</span>
          {tool.inputPreview ? (
            <span className="min-w-0 truncate font-mono text-muted-foreground text-xs">
              {tool.inputPreview}
            </span>
          ) : null}
        </div>
      ) : null}
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
      {pending ? (
        <div className="flex items-center gap-2 border-t pt-3">
          <Input
            value={note}
            placeholder="Note (optional)"
            onChange={(event) => {
              setNote(event.target.value);
            }}
            className="h-8 min-w-0 flex-1 text-xs"
            data-testid="inbox-note"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <InboxStopRunButton approval={approval} />
            {PRIMARY_DECISION_BUTTONS.filter((button) =>
              approval.options.includes(button.option),
            ).map((button) => (
              <Button
                key={
                  button.scope === undefined ? button.option : `${button.option}-${button.scope}`
                }
                variant={
                  button.option === 'approve' && button.scope === undefined ? 'default' : 'outline'
                }
                size="sm"
                className={button.option === 'deny' ? 'text-destructive' : undefined}
                disabled={busy}
                onClick={() => {
                  void decideWith(button.option, undefined, undefined, button.scope);
                }}
                data-testid={`inbox-${button.option}${button.scope ? `-${button.scope}` : ''}`}
              >
                <button.icon data-icon="inline-start" />
                {button.label}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <ApprovalFooter approval={approval} />
      )}
    </article>
  );
}

function NetworkInboxCard({
  approval,
  agentName,
  pending,
  staleAction,
  note,
  setNote,
  busy,
  onDecide,
}: {
  approval: InboxApprovalRecord;
  agentName: string | undefined;
  pending: boolean;
  staleAction: boolean;
  note: string;
  setNote: (value: string) => void;
  busy: boolean;
  onDecide: (
    decision: ApprovalOption,
    rule?: ApprovalRule,
    extend?: number,
    scope?: ApprovalDecisionScope,
  ) => void;
}) {
  const host = approval.context.network?.host ?? '';
  const canOnce = approval.options.includes('approve_once');
  const canRule = approval.options.includes('approve');
  const canDeny = approval.options.includes('deny');
  return (
    <article className={approvalCardClassName('tool', pending)} data-testid="inbox-card">
      <header className="flex items-center gap-2.5">
        <ApprovalKindBadge kind="tool" icon={GlobeIcon} label="Network" />
        <span className="min-w-0 truncate text-muted-foreground text-xs">
          {agentName ?? `${approval.agentId.slice(0, 8)}…`}
        </span>
        {pending ? (
          <AgeBadge createdAt={approval.createdAt} />
        ) : (
          <StatusBadge status={approval.status} />
        )}
      </header>
      <p className="text-sm leading-snug">{approval.question}</p>
      <ApprovalTargetLine approval={approval} />
      <div className={approvalDetailBlockClassName('tool')}>
        <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-mono text-xs">{host}</span>
      </div>
      <p className="font-mono text-[11px] text-muted-foreground">
        Always allow remembers this host ({host})
      </p>
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
      {pending ? (
        <div className="flex items-center gap-2 border-t pt-3">
          <Input
            value={note}
            placeholder="Note (optional)"
            onChange={(event) => {
              setNote(event.target.value);
            }}
            className="h-8 min-w-0 flex-1 text-xs"
            data-testid="inbox-note"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <InboxStopRunButton approval={approval} />
            <ApprovalButtons
              busy={busy}
              onDeny={canDeny ? () => onDecide('deny') : undefined}
              onAllowOnce={canOnce ? () => onDecide('approve_once') : undefined}
              onAllowRun={
                canRule ? () => onDecide('approve', undefined, undefined, 'run') : undefined
              }
              onAlwaysAllow={() => onDecide('approve', undefined, undefined, 'always')}
              alwaysAllowDisabled={!canRule || host.length === 0}
              alwaysAllowLabel="Always allow this host"
            />
          </div>
        </div>
      ) : (
        <ApprovalFooter approval={approval} />
      )}
    </article>
  );
}

function ShellInboxCard({
  approval,
  agentName,
  pending,
  staleAction,
  note,
  setNote,
  busy,
  onDecide,
}: {
  approval: InboxApprovalRecord;
  agentName: string | undefined;
  pending: boolean;
  staleAction: boolean;
  note: string;
  setNote: (value: string) => void;
  busy: boolean;
  onDecide: (
    decision: ApprovalOption,
    rule?: ApprovalRule,
    extend?: number,
    scope?: ApprovalDecisionScope,
  ) => void;
}) {
  const contextTool = approval.context.tool;
  const view = shellCommandOf(
    contextTool?.command !== undefined ? { command: contextTool.command } : undefined,
    contextTool?.inputPreview,
  );
  const selected = defaultShellScope(shellScopeOptions(view.command));
  const scopeHint = shellScopeHint(selected);
  const canOnce = approval.options.includes('approve_once');
  const canRule = approval.options.includes('approve');
  const canDeny = approval.options.includes('deny');
  const truncated = contextTool?.truncated === true && contextTool.command === undefined;
  return (
    <article className={approvalCardClassName('tool', pending)} data-testid="inbox-card">
      <header className="flex items-center gap-2.5">
        <ApprovalKindBadge kind="tool" icon={TerminalIcon} label="Shell" />
        <span className="min-w-0 truncate text-muted-foreground text-xs">
          {agentName ?? `${approval.agentId.slice(0, 8)}…`}
        </span>
        {pending ? (
          <AgeBadge createdAt={approval.createdAt} />
        ) : (
          <StatusBadge status={approval.status} />
        )}
      </header>
      <p className="text-sm leading-snug">{approval.question}</p>
      <ApprovalTargetLine approval={approval} />
      <ShellCommandBlock view={view} />
      {scopeHint ? (
        <p className="font-mono text-[11px] text-muted-foreground">{scopeHint}</p>
      ) : null}
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
      {pending ? (
        <div className="flex items-center gap-2 border-t pt-3">
          <Input
            value={note}
            placeholder="Note (optional)"
            onChange={(event) => {
              setNote(event.target.value);
            }}
            className="h-8 min-w-0 flex-1 text-xs"
            data-testid="inbox-note"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <InboxStopRunButton approval={approval} />
            <ApprovalButtons
              busy={busy}
              onDeny={canDeny ? () => onDecide('deny') : undefined}
              onAllowOnce={
                canOnce
                  ? () => {
                      onDecide('approve_once');
                    }
                  : undefined
              }
              onAllowRun={
                canRule
                  ? () => {
                      onDecide('approve', undefined, undefined, 'run');
                    }
                  : undefined
              }
              onAlwaysAllow={() => {
                if (!selected) {
                  return;
                }
                onDecide('approve', ruleOf(selected, 'agent'));
              }}
              alwaysAllowDisabled={!canRule || truncated || selected === null}
              alwaysAllowReason={truncated ? 'Command preview is truncated' : undefined}
            />
          </div>
        </div>
      ) : (
        <ApprovalFooter approval={approval} />
      )}
    </article>
  );
}
