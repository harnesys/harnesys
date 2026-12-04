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
      description: `${ROOT_TRUST} Set or clear an agent's accountable owner by agentId and ownerActorId. The owner must be an active person actor (not an agent, not departed or inactive); ownerActorId=null clears ownership. Ownership drives the approval target and the escalation assignee resolution; it does not transfer when the owner departs. Returns { agentId, ownerActorId, owner } where owner is null after clearing. Resolve the agent id with the agents pack and the person actor id with org_directory first.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'Agent id from agents_list.' },
          ownerActorId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Active person actor id from org_directory, or null to clear ownership.',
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
      description: `${ROOT_TRUST} Set or clear a board's owning unit by boardId and departmentId. The unit must exist; departmentId=null clears the owner. The owning unit is where issue escalation starts before walking ancestors; without one escalation falls back to the assignee's primary unit. Existing board rules, statuses and issues are not rewritten. Returns the board with its departmentId. Resolve boardId with issue_board_list and departmentId with org_directory first.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string', description: 'Board id from issue_board_list.' },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Owning unit id from org_directory, or null to clear it.',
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
