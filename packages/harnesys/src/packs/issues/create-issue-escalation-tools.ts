import type { EscalationEventKind } from '@harnesys/contracts';
import { EscalationEventKindSchema } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export const ISSUE_ESCALATION_EVENT_KINDS = EscalationEventKindSchema.options.filter((kind) =>
  kind.startsWith('issue.'),
);

export interface CreateIssueEscalationToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

interface IssueEscalateToolInput {
  issueId?: string;
  fire?: boolean;
  confirm?: boolean;
  event?: string;
}

interface ParsedIssueEscalate {
  issueId: string;
  confirm: boolean;
  event?: EscalationEventKind;
}

function isIssueEscalationEventKind(value: string): value is EscalationEventKind {
  return ISSUE_ESCALATION_EVENT_KINDS.some((kind) => kind === value);
}

function parseIssueEscalateInput(raw: unknown): ParsedIssueEscalate {
  const input = raw as IssueEscalateToolInput;
  if (input.issueId === undefined || input.issueId.trim().length === 0) {
    throw new Error('issue_escalate requires issueId');
  }
  const rawEvent = input.event;
  if (rawEvent !== undefined && !isIssueEscalationEventKind(rawEvent)) {
    throw new Error(
      `issue_escalate event must be one of ${ISSUE_ESCALATION_EVENT_KINDS.join(', ')}; approval.pending does not apply to an issue`,
    );
  }
  if (input.fire === true && input.confirm !== true) {
    throw new Error(
      'issue_escalate fire requires confirm=true; call without fire to preview the next step',
    );
  }
  if (input.fire === false && input.confirm === true) {
    throw new Error(
      'issue_escalate fire=false conflicts with confirm=true; omit fire to preview or set fire=true to fire',
    );
  }
  return {
    issueId: input.issueId,
    confirm: input.confirm === true,
    ...(rawEvent === undefined ? {} : { event: rawEvent }),
  };
}

export function createIssueEscalationTools(
  deps: CreateIssueEscalationToolsParams,
): ToolDefinition[] {
  return [
    tool('issue_escalate', {
      group: 'issues',
      description:
        'Preview the escalation policy and next step that apply to an issue; nothing fires by default. The preview names the event, policy, anchor, step, resolved targets and an actionable reason when no step is pending (reassign with issue_assign or wait for new activity). To fire the first pending step, pass fire=true together with confirm=true (confirm=true alone also fires); fire without confirm is refused. Fire uses the same claim path as the scheduled escalation sweep, so a step fires once per anchor. event overrides the detected event and accepts issue.unassigned, issue.stalled or issue.overdue; an event that does not apply to the issue is rejected. A no-pending-step result carries { reason, options } and never reports a fired event.',
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          fire: {
            type: 'boolean',
            description:
              'Request firing the next pending step. Requires confirm=true; omit or false for a preview.',
          },
          confirm: {
            type: 'boolean',
            description: 'Explicit confirmation to fire; without it the call only previews.',
          },
          event: {
            type: 'string',
            enum: ISSUE_ESCALATION_EVENT_KINDS,
            description:
              'Manual event override; must apply to the issue (for example issue.overdue needs a due date).',
          },
        },
        required: ['issueId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = parseIssueEscalateInput(raw);
          const scope = deps.resolveScope();
          if (input.confirm) {
            return await deps.issues.fireEscalation(scope, input.issueId, {
              confirm: true,
              ...(input.event === undefined ? {} : { event: input.event }),
            });
          }
          const preview = await deps.issues.previewEscalation(scope, input.issueId, {
            ...(input.event === undefined ? {} : { event: input.event }),
          });
          return { fired: false, preview };
        }),
    }),
  ];
}
