import { TeamBootstrapToolBodySchema } from '@harnesys/contracts';
import { z } from 'zod';
import type { JsonSchema } from '../../domain/json-schema.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type CreateOrgAdminToolsParams,
  issuesOf,
  ORG_ADMIN_GROUP,
  ROOT_TRUST,
  runGuard,
} from './shared.ts';

const INPUT_SCHEMA = z.toJSONSchema(TeamBootstrapToolBodySchema, { io: 'input' }) as JsonSchema;

export function createOrgTeamTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_team_bootstrap', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Bootstrap a whole org team in one idempotent call: up to 20 units and 20 agents, one board, up to 10 unit-scoped escalation policies. Units are created parent-first. Agents take a presetId or explicit name/role/instructions. Board rule assign_role and assign_agent roleKey values reference agent keys from this call. Policies are unit-scoped only; org policies are refused (create those separately). Same idempotencyKey (8-128 characters) = replay of the stored result, no duplicate writes. Duplicate or unknown unit, agent or policy keys, unknown parents, owners, sources or presets are refused before any write; one transaction, so a failure leaves nothing behind. It does not send approvals, invitations or credentials, and does not install integrations. Returns units, agents with actorId, board, policies, warnings, teamName, mode applied|replayed.`,
      operations: ['write'],
      sideEffect: 'write',
      input: INPUT_SCHEMA,
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = TeamBootstrapToolBodySchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.teamBootstrap(deps.resolveScope(), parsed.data);
        }),
    }),
  ];
}
