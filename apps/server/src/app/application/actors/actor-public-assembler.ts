import { Injectable } from '@harnesys/brix';
import type { ActorPublic, ActorRef, ActorUnitRef } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import { PresencePort } from '../../domain/presence/presence.port.ts';
import { resolveActorPresence } from '../../domain/presence/presence.ts';

@Injectable()
export class ActorPublicAssembler {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly assignments: IssueAssignmentPort,
    private readonly presence: PresencePort,
  ) {}

  async assembleOne(orgId: string, actor: ActorRecord): Promise<ActorPublic> {
    const [assembled] = await this.assembleMany(orgId, [actor]);
    if (assembled === undefined) {
      throw new Error(`actor ${actor.id} could not be assembled`);
    }
    return assembled;
  }

  async assembleMany(orgId: string, rows: readonly ActorRecord[]): Promise<ActorPublic[]> {
    if (rows.length === 0) {
      return [];
    }
    const agentRefIds = rows.flatMap((actor) => (actor.kind === 'agent' ? [actor.refId] : []));
    const actorIds = rows.map((actor) => actor.id);
    const presence = this.presence.snapshot(orgId);
    const [unitRows, ownerRows, assignmentCounts] = await Promise.all([
      this.actors.listUnitsByActorIds(orgId, actorIds),
      agentRefIds.length === 0
        ? Promise.resolve([])
        : this.actors.listAgentOwners(orgId, agentRefIds),
      this.assignments.countOpenAssignments(orgId, actorIds),
    ]);
    const openAssignments = new Map(assignmentCounts.map((row) => [row.actorId, row.count]));
    const unitsByActor = new Map<string, ActorUnitRef[]>();
    for (const unit of unitRows) {
      const units = unitsByActor.get(unit.actorId) ?? [];
      units.push({
        id: unit.unitId,
        name: unit.unitName,
        role: unit.role,
        isPrimary: unit.isPrimary,
      });
      unitsByActor.set(unit.actorId, units);
    }
    for (const units of unitsByActor.values()) {
      units.sort(
        (left, right) =>
          Number(right.isPrimary) - Number(left.isPrimary) || left.name.localeCompare(right.name),
      );
    }
    const ownerByAgent = new Map<string, ActorRef>();
    for (const link of ownerRows) {
      if (link.owner !== null) {
        ownerByAgent.set(link.agentId, toActorRef(link.owner));
      }
    }
    return rows.map((actor) => ({
      ...toActorRef(actor),
      presence: resolveActorPresence(actor, presence),
      lastSeenAt: actor.lastSeenAt ?? null,
      assignable: actor.status === 'active',
      units: unitsByActor.get(actor.id) ?? [],
      openAssignments: openAssignments.get(actor.id) ?? 0,
      owner: actor.kind === 'agent' ? (ownerByAgent.get(actor.refId) ?? null) : null,
      agentId: actor.kind === 'agent' ? actor.refId : null,
    }));
  }
}
