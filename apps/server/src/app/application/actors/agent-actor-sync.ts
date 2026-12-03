import type { ActorRecord, ActorSyncInput } from '../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { agentActorInput, changedActorFields } from './actor-sync.targets.ts';

export type ActorSyncOutcome = 'created' | 'updated' | 'unchanged';

export interface ActorSyncResult {
  actor: ActorRecord;
  outcome: ActorSyncOutcome;
}

export async function syncAgentActor(
  actors: ActorDirectoryPort,
  orgId: string,
  agent: AgentRecord,
  existing?: ActorRecord | null,
): Promise<ActorSyncResult> {
  const current =
    existing === undefined ? await actors.findByRef(orgId, 'agent', agent.id) : existing;
  return await applyActorSync(actors, current, agentActorInput(orgId, agent));
}

export async function applyActorSync(
  actors: ActorDirectoryPort,
  existing: ActorRecord | null,
  input: ActorSyncInput,
): Promise<ActorSyncResult> {
  if (existing === null) {
    return { actor: await actors.create(input), outcome: 'created' };
  }
  const patch = changedActorFields(existing, input);
  if (patch === null) {
    return { actor: existing, outcome: 'unchanged' };
  }
  const actor = await actors.update(input.orgId, existing.id, patch);
  return actor === null ? { actor: existing, outcome: 'unchanged' } : { actor, outcome: 'updated' };
}

export async function departActor(
  actors: ActorDirectoryPort,
  actor: ActorRecord,
): Promise<boolean> {
  if (actor.status === 'departed') {
    return false;
  }
  return (await actors.update(actor.orgId, actor.id, { status: 'departed' })) !== null;
}

export async function departAgentActor(
  actors: ActorDirectoryPort,
  orgId: string,
  agentId: string,
): Promise<boolean> {
  const actor = await actors.findByRef(orgId, 'agent', agentId);
  return actor === null ? false : await departActor(actors, actor);
}
