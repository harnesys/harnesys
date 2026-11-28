import type { AddonContext, ToolHandler } from '@harnesys/sdk';
import { AddonError } from '@harnesys/sdk';
import {
  BATCH_MAX_OPERATIONS,
  batchOutcomeResult,
  parseOperationList,
  runBatch,
  stopOnErrorOf,
} from './batch.ts';
import { requireAgent } from './call.ts';
import {
  appendGrantAudit,
  grantOperations,
  hasGrant,
  listGrants,
  revokeGrantFor,
} from './store-grants.ts';
import {
  optionalLimit,
  optionalText,
  requiredText,
  requireOperation,
  requireProject,
} from './tools.ts';
import type { ProjectRow } from './types.ts';

const GRANTS_LIMIT_DEFAULT = 100;
const GRANTS_LIMIT_MAX = 500;

interface ResolvedAgent {
  id: string;
  name: string;
}

export const grantsList: ToolHandler = async (input, ctx) => {
  requireAgent(ctx);
  const project = optionalText(input, 'project');
  const agentKey = optionalText(input, 'agent');
  const limit = optionalLimit(input.limit, GRANTS_LIMIT_DEFAULT, GRANTS_LIMIT_MAX);
  const agent = agentKey === undefined ? undefined : await requireAgentByIdOrName(ctx, agentKey);
  const rows = await listGrants(ctx, {
    ...(project === undefined ? {} : { projectKey: project }),
    ...(agent === undefined ? {} : { agentId: agent.id }),
  });
  const names = await agentNames(ctx);
  return {
    total: rows.length,
    grants: rows.slice(0, limit).map((row) => ({
      agent: row.agentId,
      agentName: names.get(row.agentId) ?? row.agentId,
      project: row.project,
      operation: row.operationId,
      method: row.method,
      path: row.pathTemplate,
      summary: row.summary,
      grantedAt: row.grantedAt,
    })),
  };
};

interface GrantContext {
  actorId: string;
  target: ResolvedAgent;
  project: ProjectRow;
}

export const grantsGrant: ToolHandler = async (input, ctx) => {
  const gc: GrantContext = {
    actorId: requireAgent(ctx),
    target: await requireAgentByIdOrName(ctx, requiredText(input, 'agent')),
    project: await requireProject(ctx, input),
  };
  const operations = parseOperationList(input, 'operations', BATCH_MAX_OPERATIONS);
  if (operations === null) {
    return grantOne(ctx, gc, requiredText(input, 'operation'));
  }
  const outcome = await runBatch(
    operations,
    { stopOnError: stopOnErrorOf(input) },
    (id) => id,
    (id, index) => grantOne(ctx, gc, id, index),
  );
  await ctx.log.info('grant changed', {
    actor: gc.actorId,
    action: 'grant',
    agent: gc.target.id,
    project: gc.project.name,
    batch: true,
    done: outcome.done,
    failed: outcome.failed.length,
  });
  return batchOutcomeResult(outcome, {
    agent: { id: gc.target.id, name: gc.target.name },
    project: gc.project.name,
  });
};

async function grantOne(
  ctx: AddonContext,
  gc: GrantContext,
  operationId: string,
  index?: number,
): Promise<unknown> {
  const operation = await requireOperation(ctx, gc.project, { operation: operationId });
  const already = await hasGrant(ctx, gc.target.id, gc.project.id, operation.operationId);
  if (!already) {
    await grantOperations(ctx, gc.target.id, gc.project.id, [operation.operationId]);
  }
  await appendGrantAudit(ctx, {
    actorAgentId: gc.actorId,
    action: 'grant',
    agentId: gc.target.id,
    projectId: gc.project.id,
    operationId: operation.operationId,
    result: already ? 'already_granted' : 'granted',
  });
  if (index === undefined) {
    await ctx.log.info('grant changed', {
      actor: gc.actorId,
      action: 'grant',
      agent: gc.target.id,
      project: gc.project.name,
      operation: operation.operationId,
      result: already ? 'already_granted' : 'granted',
    });
    return {
      agent: { id: gc.target.id, name: gc.target.name },
      project: gc.project.name,
      operation: operation.operationId,
      already,
    };
  }
  return { index, operation: operation.operationId, already };
}

export const grantsRevoke: ToolHandler = async (input, ctx) => {
  const gc: GrantContext = {
    actorId: requireAgent(ctx),
    target: await requireAgentByIdOrName(ctx, requiredText(input, 'agent')),
    project: await requireProject(ctx, input),
  };
  const operations = parseOperationList(input, 'operations', BATCH_MAX_OPERATIONS);
  if (operations === null) {
    return revokeOne(ctx, gc, requiredText(input, 'operation'));
  }
  const outcome = await runBatch(
    operations,
    { stopOnError: stopOnErrorOf(input) },
    (id) => id,
    (id, index) => revokeOne(ctx, gc, id, index),
  );
  await ctx.log.info('grant changed', {
    actor: gc.actorId,
    action: 'revoke',
    agent: gc.target.id,
    project: gc.project.name,
    batch: true,
    done: outcome.done,
    failed: outcome.failed.length,
  });
  return batchOutcomeResult(outcome, {
    agent: { id: gc.target.id, name: gc.target.name },
    project: gc.project.name,
  });
};

async function revokeOne(
  ctx: AddonContext,
  gc: GrantContext,
  operationId: string,
  index?: number,
): Promise<unknown> {
  const operation = await requireOperation(ctx, gc.project, { operation: operationId });
  const existed = await hasGrant(ctx, gc.target.id, gc.project.id, operation.operationId);
  if (existed) {
    await revokeGrantFor(ctx, gc.target.id, gc.project.id, operation.operationId);
  }
  await appendGrantAudit(ctx, {
    actorAgentId: gc.actorId,
    action: 'revoke',
    agentId: gc.target.id,
    projectId: gc.project.id,
    operationId: operation.operationId,
    result: existed ? 'revoked' : 'not_granted',
  });
  if (index === undefined) {
    await ctx.log.info('grant changed', {
      actor: gc.actorId,
      action: 'revoke',
      agent: gc.target.id,
      project: gc.project.name,
      operation: operation.operationId,
      result: existed ? 'revoked' : 'not_granted',
    });
    return {
      agent: { id: gc.target.id, name: gc.target.name },
      project: gc.project.name,
      operation: operation.operationId,
      revoked: existed,
    };
  }
  return { index, operation: operation.operationId, revoked: existed };
}

async function requireAgentByIdOrName(ctx: AddonContext, key: string): Promise<ResolvedAgent> {
  const agents = await ctx.agents.list();
  const match =
    agents.find((agent) => agent.id === key) ?? agents.find((agent) => agent.name === key);
  if (match === undefined) {
    throw new AddonError('not_found', {
      detail: `agent '${key}' does not exist; check the agent id or exact name`,
    });
  }
  return { id: match.id, name: match.name };
}

async function agentNames(ctx: AddonContext): Promise<Map<string, string>> {
  const agents = await ctx.agents.list();
  return new Map(agents.map((agent) => [agent.id, agent.name]));
}
