import type { CapabilityScope } from '../../domain/pack.ts';
import type { EvalLabToolsPort } from '../../ports/eval-lab-tools.ts';
import type {
  ManagerObservationPort,
  ManagerUsageGroupBy,
} from '../../ports/manager-observation.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { createEvalLabTools } from './create-eval-lab-tools.ts';
import { runToolGuard } from './manager-tool-guard.ts';
export interface CreateManagerToolsParams {
  observation: ManagerObservationPort;
  evalLab?: EvalLabToolsPort;
  resolveScope: () => CapabilityScope;
}
interface ManagerUsageToolInput {
  from?: string;
  to?: string;
  groupBy?: ManagerUsageGroupBy;
  limit?: number;
  offset?: number;
}
interface ManagerIssueExportToolInput {
  boardId?: string;
  from?: string;
  to?: string;
  statusKey?: string;
  limit?: number;
  offset?: number;
}
const USAGE_GROUP_BYS: ManagerUsageGroupBy[] = ['day', 'agent', 'issue', 'run', 'workflow'];
export function createManagerTools(deps: CreateManagerToolsParams): ToolDefinition[] {
  const base: ToolDefinition[] = [
    tool('manager_pulse', {
      sideEffect: 'read',
      group: 'manager',
      description:
        'Read-only org snapshot: agents with today spend vs daily budget, failed threads, pending approvals, open issues and total spend today. Start here for any "how is the org doing" question.',
      input: { type: 'object' },
      execute: async () =>
        runToolGuard(async () => {
          return await deps.observation.pulse(deps.resolveScope());
        }),
    }),
    tool('usage_report', {
      sideEffect: 'read',
      group: 'manager',
      description:
        'Token and cost usage aggregated by day or by agent (groupBy day|agent) over an optional from/to window, or grouped per issue (groupBy issue: key = issueId, name = issue title) per run (groupBy run: key = runId, each row also carries statusKey, nodeId, outcome and stopReason of that run), or per workflow (groupBy workflow: key = workflow definition id, name = workflow name; includes workflow llm/decision steps and agent steps run inside workflows). Rows carry input/output tokens, cost in USD and run count; by agent they also carry name (a deleted agent reads "(deleted agent <id-prefix>)") and level. unpriced counts usage rows with no price match: costUsd 0 together with unpriced > 0 means "not priced", not "free". zeroPriced counts usage rows matched to a confirmed zero rate: costUsd 0 with unpriced 0 and zeroPriced > 0 means every row was priced and genuinely free (local, free-tier or subscription). Paginated: rows are capped to limit (default 100, max 500) starting at offset (default 0). For compatibility the metadata fields count, total, offset, limit and nextOffset are included only when limit/offset were supplied or rows were truncated; nextOffset appears when more rows remain.',
      input: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          groupBy: { type: 'string', enum: USAGE_GROUP_BYS },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 500,
            description: 'Maximum rows to return (default 100, max 500)',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'Number of rows to skip (default 0)',
          },
        },
        additionalProperties: false,
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as ManagerUsageToolInput;
          const result = await deps.observation.usage(deps.resolveScope(), {
            from: input.from,
            to: input.to,
            groupBy: input.groupBy,
          });
          const limit = input.limit ?? 100;
          const offset = input.offset ?? 0;
          const rows = result.rows.slice(offset, offset + limit);
          const total = result.rows.length;
          const paginated =
            input.limit !== undefined || input.offset !== undefined || total > limit;
          if (!paginated) {
            return { ...result, rows };
          }
          return {
            ...result,
            rows,
            count: rows.length,
            total,
            offset,
            limit,
            ...(offset + rows.length < total ? { nextOffset: offset + rows.length } : {}),
          };
        }),
    }),
    tool('issue_export', {
      sideEffect: 'read',
      group: 'manager',
      description:
        'Export full issue chains for one board over a required date window (from/to bound issues by creation time; window is mandatory — there is no whole-board export). Returns issues with fireTrail, comments, attachments, runs (agent, requestedStatus, outcome, stopReason, settledAt, per-run costUsd) and total issue costUsd. Paginated: default limit 50, max 200, response carries rowsTotal — page through with offset until offset >= rowsTotal. Optional statusKey filters by current issue status; archived issues are included.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string', description: 'Board id from issue_board_list.' },
          from: { type: 'string', description: 'ISO date: window start on issue createdAt.' },
          to: { type: 'string', description: 'ISO date: window end on issue createdAt.' },
          statusKey: { type: 'string' },
          limit: { type: 'number' },
          offset: { type: 'number' },
        },
        required: ['boardId', 'from', 'to'],
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as ManagerIssueExportToolInput;
          if (!input.boardId || !input.from || !input.to) {
            return { error: 'boardId, from and to are required for issue_export' };
          }
          return await deps.observation.exportIssues(deps.resolveScope(), {
            boardId: input.boardId,
            from: input.from,
            to: input.to,
            ...(input.statusKey === undefined ? {} : { statusKey: input.statusKey }),
            ...(input.limit === undefined ? {} : { limit: input.limit }),
            ...(input.offset === undefined ? {} : { offset: input.offset }),
          });
        }),
    }),
  ];
  if (deps.evalLab === undefined) {
    return base;
  }
  return [...base, ...createEvalLabTools(deps.evalLab, deps.resolveScope)];
}
