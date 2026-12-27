import { BoardWatchdogSetBodySchema } from '@harnesys/contracts';
import { z } from 'zod';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { BoardWatchdogPort } from '../../ports/board-watchdog.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateBoardWatchdogToolsParams {
  watchdog: BoardWatchdogPort;
  resolveScope: () => CapabilityScope;
}

const WATCHDOG_STEP_SCHEMA = {
  type: 'object',
  properties: {
    afterMinutes: {
      type: 'integer',
      description: 'Minutes after the card entered the watched status (anchor is statusEnteredAt).',
    },
    target: {
      type: 'object',
      description:
        'Extra fields per kind: department-lead and department-members → departmentId; lead-chain → optional departmentId; org-role → role; actor → actorId.',
      properties: {
        kind: {
          type: 'string',
          enum: [
            'subject-lead',
            'assignee',
            'assignee-department-lead',
            'department-lead',
            'lead-chain',
            'org-role',
            'department-members',
            'actor',
          ],
        },
        departmentId: { type: 'string', description: 'Unit id where the target kind needs one.' },
        role: { type: 'string', enum: ['owner', 'admin'] },
        actorId: { type: 'string' },
      },
      required: ['kind'],
    },
    action: {
      type: 'object',
      description:
        'notify fans out (cap 50); assign needs exactly one active actor; set_status + statusKey moves the issue.',
      properties: {
        kind: { type: 'string', enum: ['notify', 'assign', 'set_status'] },
        statusKey: { type: 'string' },
      },
      required: ['kind'],
    },
  },
  required: ['afterMinutes', 'target', 'action'],
};

const BoardWatchdogToolInputSchema = BoardWatchdogSetBodySchema.extend({
  boardId: z.string().uuid(),
  policyId: z.string().uuid().optional(),
});

export function createBoardWatchdogTools(deps: CreateBoardWatchdogToolsParams): ToolDefinition[] {
  return [
    tool('board_watchdog_set', {
      sideEffect: 'write',
      group: 'issues',
      description:
        'Create or update the board watchdog: a board-scope issue.status_aged escalation policy for one board you manage. statuses is the watched column set (1-N, no overlap with other watchdogs in the same scope); each step fires afterMinutes after the card entered its current status, with a notify / assign / set_status action (assign fires the agent in a started column). Omit policyId to create; pass policyId to edit an existing watchdog of the same board. Overlapping status sets are refused with the conflicting policy id. Unit-level and org-level escalation policies stay org-admin surface and cannot be created here.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string', description: 'The board this watchdog watches.' },
          policyId: {
            type: 'string',
            description: 'Omit to create; pass to update the existing watchdog of this board.',
          },
          name: { type: 'string', description: 'Policy name; defaults to the status set.' },
          statuses: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            description: 'Board status keys the watchdog watches.',
          },
          enabled: { type: 'boolean', description: 'Default true.' },
          steps: {
            type: 'array',
            items: WATCHDOG_STEP_SCHEMA,
            description: 'Ordered, 1-10. Any step edit or enabled=true re-arms the watchdog.',
          },
        },
        required: ['boardId', 'statuses', 'steps'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = BoardWatchdogToolInputSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            const issue = parsed.error.issues[0];
            throw new Error(
              `board_watchdog_set input invalid at ${issue?.path.join('.') ?? 'input'}: ${issue?.message ?? 'unknown'}`,
            );
          }
          const { boardId, policyId, ...body } = parsed.data;
          const policy = await deps.watchdog.setBoardWatchdog(
            deps.resolveScope(),
            boardId,
            {
              ...(body.name === undefined ? {} : { name: body.name }),
              statuses: body.statuses,
              ...(body.enabled === undefined ? {} : { enabled: body.enabled }),
              steps: body.steps,
            },
            policyId,
          );
          return { boardId, policy };
        }),
    }),
  ];
}
