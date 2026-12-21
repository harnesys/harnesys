import { AgentAvatarModeSchema } from '@harnesys/contracts';
import type { ActorPatch, ActorRecord, ActorSyncInput } from '../../domain/actor/actor.ts';
import { type AgentRecord, isEphemeralLabAgent } from '../../domain/agent/agent.ts';
import type { UserRecord } from '../../domain/identity/user-repository.port.ts';
import { mentionSlug } from '../../domain/thread/responder-policy.ts';

export function agentActorInput(orgId: string, agent: AgentRecord): ActorSyncInput {
  return {
    orgId,
    kind: 'agent',
    refId: agent.id,
    displayName: agent.name,
    handle: handleOf(agent.name),
    avatar: agentActorAvatarOf(agent.config),
    color: typeof agent.config.color === 'string' ? agent.config.color : null,
    status: agent.status === 'archived' ? 'inactive' : 'active',
    listed: agent.parentId === null && !isEphemeralLabAgent(agent),
  };
}

function agentActorAvatarOf(config: Record<string, unknown>): string | null {
  const mode = AgentAvatarModeSchema.safeParse(config.avatarMode);
  if (mode.success && mode.data !== 'image') {
    return null;
  }
  return typeof config.avatar === 'string' && config.avatar.length > 0 ? config.avatar : null;
}

export function userActorInput(orgId: string, user: UserRecord): ActorSyncInput {
  return {
    orgId,
    kind: 'user',
    refId: user.id,
    displayName: user.name,
    handle: handleOf(user.login),
    avatar: user.avatar,
    color: user.color,
    status: 'active',
    listed: true,
  };
}

export function changedActorFields(actor: ActorRecord, input: ActorSyncInput): ActorPatch | null {
  const patch: ActorPatch = {};
  if (actor.displayName !== input.displayName) {
    patch.displayName = input.displayName;
  }
  if (actor.handle !== input.handle) {
    patch.handle = input.handle;
  }
  if (actor.avatar !== input.avatar) {
    patch.avatar = input.avatar;
  }
  if (actor.color !== input.color) {
    patch.color = input.color;
  }
  if (actor.status !== input.status) {
    patch.status = input.status;
  }
  if (actor.listed !== input.listed) {
    patch.listed = input.listed;
  }
  return Object.keys(patch).length === 0 ? null : patch;
}

function handleOf(raw: string): string | null {
  const slug = mentionSlug(raw);
  return slug.length === 0 ? null : slug;
}
