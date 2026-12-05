import { z } from 'zod';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type CreateOrgAdminToolsParams,
  issuesOf,
  ORG_ADMIN_GROUP,
  ROOT_TRUST,
  runGuard,
} from './shared.ts';

const agentOwnerSchema = z.object({
  agentId: z.string().uuid(),
  ownerActorId: z.string().uuid().nullable(),
});

const boardUnitSchema = z.object({
  boardId: z.string().uuid(),
  departmentId: z.string().uuid().nullable(),
});

export function createOrgAgentTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_agent_owner_set', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Set or clear an agent's accountable owner. Ownership drives the approval target and escalation assignee resolution; it does not transfer when the owner departs. Returns { agentId, ownerActorId, owner } (owner null after clearing). Resolve the agent id via the agents tools and the person actor id via org_directory.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'Agent id from agents_list.' },
          ownerActorId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description:
              'Active person actor id (not an agent, not departed/inactive); null clears ownership.',
          },
        },
        required: ['agentId', 'ownerActorId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = agentOwnerSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.agentOwnerSet(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_board_unit_set', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Set or clear a board's owning unit. Issue escalation starts at the owning unit, then walks ancestors; without one it falls back to the assignee's primary unit. Existing rules, statuses and issues are not rewritten. Returns the board with its departmentId. Resolve boardId via issue_board_list and departmentId via org_directory.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string', description: 'Board id from issue_board_list.' },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Existing unit id; null clears the owning unit.',
          },
        },
        required: ['boardId', 'departmentId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = boardUnitSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.boardUnitSet(deps.resolveScope(), parsed.data);
        }),
    }),
  ];
}
