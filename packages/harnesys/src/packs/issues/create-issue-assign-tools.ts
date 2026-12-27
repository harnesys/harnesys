import type { AssignmentTarget } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueAssignInput, IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateIssueAssignToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

interface IssueAssignToolInput {
  issueId: string;
  target: AssignmentTarget;
  note?: string;
  stopActiveRun?: boolean;
}

export function createIssueAssignTools(deps: CreateIssueAssignToolsParams): ToolDefinition[] {
  return [
    tool('issue_assign', {
      sideEffect: 'write',
      group: 'issues',
      description:
        'Assign an issue to a person, an agent, or a unit lead. target: {kind:"actor", actorId} from org_directory (people and agents share actors), {kind:"department-lead", departmentId} for the unit lead, or {kind:"assignee-department-lead"} for the current assignee\'s unit lead. The result carries assignee {id, kind, displayName} and dispatch state: a person has dispatch.kind="human" and never starts a run; an agent in a started column starts a run. As an explicit action it lifts the per-status run cap once; a settled failed script gate can be bypassed explicitly, while a running/unhandled gate blocks dispatch with blockedReason. Reassigning over an active run fails unless stopActiveRun=true, which stops the run first. A departed or inactive target fails with an actionable error.',
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          target: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['actor', 'department-lead', 'assignee-department-lead'],
              },
              actorId: { type: 'string', description: 'Actor id from org_directory.' },
              departmentId: { type: 'string', description: 'Unit id from org_directory.' },
            },
            required: ['kind'],
          },
          note: { type: 'string' },
          stopActiveRun: {
            type: 'boolean',
            description: 'Stop the active run before reassigning.',
          },
        },
        required: ['issueId', 'target'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueAssignToolInput;
          const assignment: IssueAssignInput = {
            target: input.target,
            ...(input.note !== undefined ? { note: input.note } : {}),
            ...(input.stopActiveRun === true ? { stopActiveRun: true } : {}),
          };
          return await deps.issues.assign(scope, input.issueId, assignment);
        }),
    }),
  ];
}
