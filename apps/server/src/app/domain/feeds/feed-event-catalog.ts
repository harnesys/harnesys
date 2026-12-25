// biome-ignore-all lint/style/noExcessiveLinesPerFile: event catalog is a data table
import type {
  FeedEventCategory,
  FeedEventDescriptor,
  FeedRule,
  FeedRuleMatcher,
  FeedTemplate,
} from '@harnesys/contracts';
import { emptyFeedRule } from './feed-rules.ts';

export const FEED_EVENT_CATEGORIES: readonly FeedEventCategory[] = [
  {
    id: 'issues',
    title: 'Issues',
    description: 'Issue board activity, comments and agent execution results.',
  },
  {
    id: 'workflows',
    title: 'Workflows',
    description: 'Workflow run outcomes and human input requests.',
  },
  {
    id: 'agents',
    title: 'Agent reports',
    description: 'Summaries and updates posted by agents.',
  },
  {
    id: 'posts',
    title: 'Posts & notes',
    description: 'Manual notes and announcements from people.',
  },
  {
    id: 'approvals',
    title: 'Approvals',
    description: 'Approval requests, decisions and cancellations.',
  },
  {
    id: 'escalations',
    title: 'Escalations',
    description: 'Escalation policy steps fired for issues and pending approvals.',
  },
  {
    id: 'evals',
    title: 'Eval lab',
    description: 'Eval bench runs, verdicts and bench lifecycle changes.',
  },
  {
    id: 'health',
    title: 'System health',
    description: 'Host connection and fleet node availability changes.',
  },
  {
    id: 'digests',
    title: 'Daily digest',
    description: 'Scheduled summaries of open work and recent activity.',
  },
];

export const FEED_EVENT_CATALOG: readonly FeedEventDescriptor[] = [
  {
    type: 'issue.created',
    title: 'Issue created',
    description: 'A new issue was added to a board.',
    category: 'issues',
    severity: 'info',
  },
  {
    type: 'issue.status_changed',
    title: 'Issue status changed',
    description: 'An issue moved to another status.',
    category: 'issues',
    severity: 'info',
  },
  {
    type: 'issue.closed',
    title: 'Issue closed',
    description: 'An issue reached a finished status.',
    category: 'issues',
    severity: 'success',
  },
  {
    type: 'issue.reopened',
    title: 'Issue reopened',
    description: 'A closed issue returned to an active status.',
    category: 'issues',
    severity: 'warning',
  },
  {
    type: 'issue.commented',
    title: 'Issue comment',
    description: 'A comment was added to an issue.',
    category: 'issues',
    severity: 'info',
  },
  {
    type: 'issue.assigned',
    title: 'Issue assignment changed',
    description: 'An issue was assigned or unassigned.',
    category: 'issues',
    severity: 'info',
  },
  {
    type: 'issue.attachment_added',
    title: 'Issue attachment added',
    description: 'A file or source attachment was added to an issue.',
    category: 'issues',
    severity: 'info',
  },
  {
    type: 'issue.updated',
    title: 'Issue updated',
    description: 'An issue was updated without a more specific event type.',
    category: 'issues',
    severity: 'info',
  },
  {
    type: 'issue.deleted',
    title: 'Issue deleted',
    description: 'An issue was removed from a board.',
    category: 'issues',
    severity: 'warning',
  },
  {
    type: 'issue.execution_settled',
    title: 'Issue execution finished',
    description: 'An agent finished working an issue with an outcome and optional report.',
    category: 'issues',
    severity: 'info',
  },
  {
    type: 'workflow.run_settled',
    title: 'Workflow run finished',
    description: 'A workflow run settled as completed, failed, cancelled or timed out.',
    category: 'workflows',
    severity: 'info',
  },
  {
    type: 'workflow.human_requested',
    title: 'Workflow needs human input',
    description: 'A running workflow asked a person for a decision or data.',
    category: 'workflows',
    severity: 'warning',
  },
  {
    type: 'workflow.human_responded',
    title: 'Workflow human input answered',
    description: 'A person responded to a workflow human task.',
    category: 'workflows',
    severity: 'success',
  },
  {
    type: 'agent.post',
    title: 'Agent report',
    description: 'An agent posted a summary, finding or update.',
    category: 'agents',
    severity: 'info',
  },
  {
    type: 'user.post',
    title: 'Manual post',
    description: 'A person posted a note or announcement.',
    category: 'posts',
    severity: 'info',
  },
  {
    type: 'approval.requested',
    title: 'Approval requested',
    description: 'An agent run asked a person to approve, deny or answer something.',
    category: 'approvals',
    severity: 'warning',
  },
  {
    type: 'approval.decided',
    title: 'Approval decided',
    description: 'A pending approval was approved, denied or closed.',
    category: 'approvals',
    severity: 'success',
  },
  {
    type: 'approval.cancelled',
    title: 'Approval cancelled',
    description: 'A pending approval was cancelled or expired before a decision.',
    category: 'approvals',
    severity: 'warning',
  },
  {
    type: 'escalation.fired',
    title: 'Escalation fired',
    description: 'An escalation policy step ran for an issue or pending approval.',
    category: 'escalations',
    severity: 'warning',
  },
  {
    type: 'eval.run_settled',
    title: 'Eval run finished',
    description: 'An eval bench run settled as completed, failed, cancelled or timed out.',
    category: 'evals',
    severity: 'info',
  },
  {
    type: 'eval.verdict_updated',
    title: 'Eval verdict updated',
    description: 'An eval bench verdict was set or changed.',
    category: 'evals',
    severity: 'info',
  },
  {
    type: 'eval.bench_deleted',
    title: 'Eval bench deleted',
    description: 'An eval bench and its runs were removed.',
    category: 'evals',
    severity: 'warning',
  },
  {
    type: 'system.host_status_changed',
    title: 'Host status changed',
    description: 'A host connection changed state between connected, error and idle.',
    category: 'health',
    severity: 'info',
  },
  {
    type: 'system.node_status_changed',
    title: 'Fleet node status changed',
    description: 'A fleet worker node changed availability between online, draining and offline.',
    category: 'health',
    severity: 'info',
  },
  {
    type: 'digest.daily',
    title: 'Daily digest',
    description:
      'Summarizes open issues, pending approvals, failed and completed work from the last 24h.',
    category: 'digests',
    severity: 'info',
  },
];

const DESCRIPTOR_BY_TYPE = new Map(FEED_EVENT_CATALOG.map((entry) => [entry.type, entry]));
const CATEGORY_BY_ID = new Map(FEED_EVENT_CATEGORIES.map((entry) => [entry.id, entry]));

export function feedEventDescriptor(type: string): FeedEventDescriptor | undefined {
  return DESCRIPTOR_BY_TYPE.get(type);
}

export function feedEventCategory(id: string): FeedEventCategory | undefined {
  return CATEGORY_BY_ID.get(id);
}

function rule(patch: {
  include?: Partial<FeedRuleMatcher>;
  exclude?: Partial<FeedRuleMatcher>;
}): FeedRule {
  const base = emptyFeedRule();
  return {
    include: { ...base.include, ...patch.include },
    exclude: { ...base.exclude, ...patch.exclude },
  };
}

export const FEED_TEMPLATES: readonly FeedTemplate[] = [
  {
    id: 'daily',
    title: 'Daily overview',
    description: 'Completed issues and workflows, agent reports and requests that need attention.',
    icon: 'newspaper',
    rules: rule({
      include: {
        eventTypes: [
          'issue.created',
          'issue.closed',
          'issue.execution_settled',
          'workflow.run_settled',
          'workflow.human_requested',
          'approval.requested',
          'approval.decided',
          'escalation.fired',
          'eval.run_settled',
          'agent.post',
        ],
      },
    }),
  },
  {
    id: 'agent-reports',
    title: 'Agent reports',
    description: 'Only summaries posted by agents.',
    icon: 'bot',
    rules: rule({ include: { eventTypes: ['agent.post'] } }),
  },
  {
    id: 'workflows',
    title: 'Workflows & CI',
    description: 'Workflow runs, human input requests and issue execution results.',
    icon: 'workflow',
    rules: rule({
      include: {
        eventTypes: [
          'workflow.run_settled',
          'workflow.human_requested',
          'workflow.human_responded',
          'issue.execution_settled',
        ],
      },
    }),
  },
  {
    id: 'issues',
    title: 'Issues board',
    description: 'All issue activity: new issues, statuses, comments and assignments.',
    icon: 'square-kanban',
    rules: rule({ include: { categories: ['issues'] } }),
  },
  {
    id: 'needs-attention',
    title: 'Needs attention',
    description:
      'Warnings and failures from issues, workflows, approvals, evals and system health.',
    icon: 'circle-alert',
    rules: rule({
      include: {
        eventTypes: [
          'issue.execution_settled',
          'workflow.run_settled',
          'workflow.human_requested',
          'approval.requested',
          'escalation.fired',
          'eval.run_settled',
          'system.host_status_changed',
          'system.node_status_changed',
        ],
        severities: ['warning', 'error'],
      },
    }),
  },
  {
    id: 'approvals',
    title: 'Approvals & escalations',
    description: 'Approval requests and decisions, plus escalation policy steps that fired.',
    icon: 'shield-check',
    rules: rule({ include: { categories: ['approvals', 'escalations'] } }),
  },
  {
    id: 'eval-lab',
    title: 'Eval lab',
    description: 'Eval bench runs, verdicts and deletions.',
    icon: 'flask-conical',
    rules: rule({ include: { categories: ['evals'] } }),
  },
  {
    id: 'system-health',
    title: 'System health',
    description: 'Host and fleet node connectivity changes.',
    icon: 'activity',
    rules: rule({ include: { categories: ['health'] } }),
  },
  {
    id: 'daily-digest',
    title: 'Daily digest',
    description: 'Scheduled daily summaries of open work, failures, completions and approvals.',
    icon: 'newspaper',
    rules: rule({ include: { eventTypes: ['digest.daily'] } }),
  },
];
