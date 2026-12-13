import type { IssueVerdict } from '@harnesys/contracts';
import { IssueVerdictBodySchema } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateIssueVerdictToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

interface IssueVerdictToolInput {
  issueId: string;
  verdict: IssueVerdict;
  note?: string;
}

function verdictBody(input: IssueVerdictToolInput) {
  const note = input.note?.trim();
  return IssueVerdictBodySchema.parse({
    issueId: input.issueId,
    verdict: input.verdict,
    ...(note === undefined || note.length === 0 ? {} : { note }),
  });
}

export function createIssueVerdictTools(deps: CreateIssueVerdictToolsParams): ToolDefinition[] {
  return [
    tool('issue_verdict', {
      group: 'issues',
      description: `Record the business result of the current run on its card: approved, rejected, won, lost or any other lowercase token that matches ^[a-z0-9][a-z0-9_-]{0,38}$ (examples, not a closed vocabulary). The card does not move — a run_settled board rule that lists verdicts moves it on settle. One call per run; a later call in the same run replaces the earlier verdict. A settled run is final: its verdict cannot be changed. The optional note is posted as a normal comment by this agent. Works only for this run's own active card: no active run of this agent, another agent's run, or an already settled run returns a typed error.`,
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          verdict: {
            type: 'string',
            pattern: '^[a-z0-9][a-z0-9_-]{0,38}$',
            description:
              'The business result of this run (lowercase token with digits, _ or -; up to 39 characters).',
          },
          note: {
            type: 'string',
            description: 'Optional comment explaining the verdict; posted as this agent.',
          },
        },
        required: ['issueId', 'verdict'],
      },
      execute: async (raw, ctx) =>
        runGuard(async () => {
          if (ctx.runId === undefined || ctx.runId.length === 0) {
            throw new Error(
              'issue_verdict requires an active run context: it records the result of the current run and has no run id',
            );
          }
          const scope = deps.resolveScope();
          const body = verdictBody(raw as IssueVerdictToolInput);
          return await deps.issues.recordVerdict(scope, body.issueId, {
            runId: ctx.runId,
            verdict: body.verdict,
            ...(body.note === undefined ? {} : { note: body.note }),
          });
        }),
    }),
  ];
}
