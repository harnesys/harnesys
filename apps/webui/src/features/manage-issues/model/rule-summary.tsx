import type {
  ActorPublic,
  AssigneeKind,
  BoardRule,
  BoardStatus,
  RuleAction,
  RuleAttemptsOp,
  RuleAttemptsScope,
  RuleCondition,
  RuleTrigger,
} from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { ISSUE_PRIORITY_META, ISSUE_TYPE_LABELS } from './issue-meta';
import { assignTargetLabel, notificationTargetLabel } from './rule-targets';
import { runSettledOutcomeLabel } from './run-settled-outcomes';

export interface RuleSummaryInput {
  rule: BoardRule;
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  showTrigger: boolean;
}

function Value({ children }: { children: ReactNode }) {
  return <span className="font-medium text-foreground">{children}</span>;
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>;
}

function joinNodes(nodes: ReactNode[], separator: string): ReactNode[] {
  const out: ReactNode[] = [];
  nodes.forEach((node, index) => {
    if (index > 0) {
      out.push(<Muted key={`sep-${index}`}>{separator}</Muted>);
    }
    out.push(node);
  });
  return out;
}

function labelTitle(labelId: string, labels: IssueLabelRecord[]): string {
  return labels.find((label) => label.id === labelId)?.title ?? 'label';
}

function statusTitle(statusKey: string, statuses: BoardStatus[]): string {
  return statuses.find((status) => status.key === statusKey)?.label ?? statusKey;
}

function agentName(agentId: string, agents: Agent[]): string {
  return agents.find((agent) => agent.id === agentId)?.name ?? 'agent';
}

function describeTrigger(trigger: RuleTrigger, statuses: BoardStatus[]): ReactNode {
  if (trigger.type === 'issue_created') {
    return <>When created</>;
  }
  if (trigger.type === 'run_settled') {
    const outcomes = trigger.outcomes
      .map((outcome) => runSettledOutcomeLabel(outcome).toLowerCase())
      .join(', ');
    return (
      <>
        When a run settles <Muted>({outcomes})</Muted>
      </>
    );
  }
  if (trigger.type === 'script_settled') {
    const outcomes = trigger.outcomes
      .map((outcome) => runSettledOutcomeLabel(outcome).toLowerCase())
      .join(', ');
    return (
      <>
        When script <Value>{trigger.step}</Value> settles <Muted>({outcomes})</Muted>
      </>
    );
  }
  if (trigger.type === 'workflow_settled') {
    const outcomes = trigger.outcomes
      .map((outcome) => runSettledOutcomeLabel(outcome).toLowerCase())
      .join(', ');
    return (
      <>
        When workflow <Value>{trigger.step}</Value> settles <Muted>({outcomes})</Muted>
      </>
    );
  }
  return (
    <>
      When entering <Value>{statusTitle(trigger.statusKey, statuses)}</Value>
    </>
  );
}

export function describeCondition(condition: RuleCondition, labels: IssueLabelRecord[]): ReactNode {
  switch (condition.type) {
    case 'has_label':
      return (
        <>
          Label is <Value>{labelTitle(condition.labelId, labels)}</Value>
        </>
      );
    case 'has_not_label':
      return (
        <>
          Label isn&apos;t <Value>{labelTitle(condition.labelId, labels)}</Value>
        </>
      );
    case 'has_priority':
      return (
        <>
          Priority is <Value>{ISSUE_PRIORITY_META[condition.priority]?.label ?? 'Medium'}</Value>
        </>
      );
    case 'has_type':
      return (
        <>
          Type is <Value>{ISSUE_TYPE_LABELS[condition.issueType]}</Value>
        </>
      );
    case 'has_open_blockers':
      return <>{condition.value ? 'Has open blockers' : 'No open blockers'}</>;
    case 'assignee_kind':
      return (
        <>
          Assignee kind is <Value>{assigneeKindText(condition.value)}</Value>
        </>
      );
    case 'attempts':
      return (
        <>
          Runs {ATTEMPTS_SCOPE_TEXT[condition.scope]}: {ATTEMPTS_OP_TEXT[condition.op]}{' '}
          <Value>{condition.value}</Value>
        </>
      );
    default:
      return null;
  }
}

export interface ActionContext {
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
}

export function describeAction(action: RuleAction, context: ActionContext): ReactNode {
  const { agents, actors, departments, statuses, labels } = context;
  switch (action.type) {
    case 'assign':
      return (
        <>
          Assign to <Value>{assignTargetLabel(action.target, actors, departments)}</Value>
        </>
      );
    case 'wake_agent':
      return (
        <>
          Wake <Value>{agentName(action.agentId, agents)}</Value>
        </>
      );
    case 'set_status':
      return (
        <>
          Move to <Value>{statusTitle(action.statusKey, statuses)}</Value>
        </>
      );
    case 'add_label':
      return (
        <>
          Add label <Value>{labelTitle(action.labelId, labels)}</Value>
        </>
      );
    case 'remove_label':
      return (
        <>
          Remove label <Value>{labelTitle(action.labelId, labels)}</Value>
        </>
      );
    case 'unassign':
      return <>Clear assignee</>;
    case 'notify':
      return (
        <>
          Notify{' '}
          <Value>
            {action.targets
              .map((target) => notificationTargetLabel(target, actors, departments))
              .join(', ')}
          </Value>
        </>
      );
    case 'stop':
      return <>Stop here</>;
    case 'redispatch':
      return action.agentId ? (
        <>
          Redispatch to <Value>{agentName(action.agentId, agents)}</Value>
        </>
      ) : (
        <>Redispatch to the current assignee</>
      );
    case 'run_script': {
      const verdicts = action.verdicts ?? [];
      return (
        <>
          Run script <Value>{action.step}</Value>{' '}
          <Muted>({action.phase === 'effect' ? 'side effect' : 'gate'})</Muted>
          {' — '}
          <code className="font-mono text-[11px]">{commandSummary(action.script.command)}</code>
          {verdicts.length > 0 ? (
            <>
              {' · '}
              <Muted>verdicts</Muted> <Value>{verdicts.join(', ')}</Value>
            </>
          ) : null}
        </>
      );
    }
    case 'run_workflow': {
      const verdicts = action.verdicts ?? [];
      const version = action.workflowVersion === undefined ? '' : ` v${action.workflowVersion}`;
      return (
        <>
          Run workflow <Value>{action.step}</Value>{' '}
          <Muted>({action.phase === 'effect' ? 'side effect' : 'gate'})</Muted>
          {' — '}
          <code className="font-mono text-[11px]">
            {action.workflowId.slice(0, 8)}
            {version}
          </code>
          {verdicts.length > 0 ? (
            <>
              {' · '}
              <Muted>verdicts</Muted> <Value>{verdicts.join(', ')}</Value>
            </>
          ) : null}
        </>
      );
    }
    default:
      return null;
  }
}

function commandSummary(command: string): string {
  const singleLine = command.replace(/\s+/g, ' ').trim();
  return singleLine.length > 60 ? `${singleLine.slice(0, 57)}…` : singleLine;
}

const ATTEMPTS_SCOPE_TEXT: Record<RuleAttemptsScope, string> = {
  status: 'in this status',
  assignee: 'for the assignee',
  rule: 'from this rule',
};

const ATTEMPTS_OP_TEXT: Record<RuleAttemptsOp, string> = {
  gte: 'at least',
  eq: 'exactly',
  lt: 'fewer than',
};

function assigneeKindText(kind: AssigneeKind): string {
  if (kind === 'user') {
    return 'person';
  }
  return kind === 'agent' ? 'agent' : 'none';
}

export function ruleSummary(input: RuleSummaryInput): ReactNode {
  const { rule, agents, actors, departments, statuses, labels, showTrigger } = input;
  const parts: ReactNode[] = [];
  if (showTrigger) {
    parts.push(<span key="trigger">{describeTrigger(rule.trigger, statuses)}</span>);
  }
  if (rule.conditions.length > 0) {
    parts.push(
      <span key="conditions">
        {showTrigger ? <Muted> and </Muted> : null}
        <Muted>if </Muted>
        {joinNodes(
          rule.conditions.map((condition, index) => (
            <span key={`condition-${index}`}>{describeCondition(condition, labels)}</span>
          )),
          ' and ',
        )}
      </span>,
    );
  }
  if ((showTrigger || rule.conditions.length > 0) && rule.actions.length > 0) {
    parts.push(<Muted key="arrow">{' → '}</Muted>);
  }
  parts.push(
    ...joinNodes(
      rule.actions.map((action, index) => (
        <span key={`action-${index}`}>
          {describeAction(action, { agents, actors, departments, statuses, labels })}
        </span>
      )),
      ', ',
    ),
  );
  return parts;
}
