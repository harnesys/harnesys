import { Inject, Injectable, Logger } from '@harnesys/brix';
import { type EventsWatchPresenceFrame, PRESENCE_WATCH_TOPIC } from '@harnesys/studio-shared';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { type PresenceConnectInput, PresencePort } from '../../domain/presence/presence.port.ts';
import { EMPTY_PRESENCE_SNAPSHOT, type PresenceSnapshot } from '../../domain/presence/presence.ts';

interface OrgLivePresence {
  counts: Map<string, number>;
}

interface PresenceConnection {
  orgId: string;
  actorId: string;
}

@Injectable()
export class InMemoryPresenceAdapter extends PresencePort {
  private readonly orgs = new Map<string, OrgLivePresence>();
  private readonly connections = new Map<string, PresenceConnection>();
  private readonly logger: Logger;

  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly machines: OrgMachineStore,
    private readonly hub: EventsWatchHubPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('presence');
  }

  connect(input: PresenceConnectInput): void {
    if (!this.available(input.orgId) || this.connections.has(input.connectionId)) {
      return;
    }
    const state = this.stateOf(input.orgId);
    const count = (state.counts.get(input.actorId) ?? 0) + 1;
    state.counts.set(input.actorId, count);
    this.connections.set(input.connectionId, {
      orgId: input.orgId,
      actorId: input.actorId,
    });
    const at = new Date().toISOString();
    this.publish(input.orgId, at);
    if (count === 1) {
      this.recordSeen(input.orgId, input.actorId, at);
    }
  }

  disconnect(connectionId: string): void {
    const connection = this.connections.get(connectionId);
    if (connection === undefined) {
      return;
    }
    this.connections.delete(connectionId);
    const state = this.orgs.get(connection.orgId);
    if (state === undefined) {
      return;
    }
    const count = (state.counts.get(connection.actorId) ?? 1) - 1;
    if (count > 0) {
      state.counts.set(connection.actorId, count);
      return;
    }
    state.counts.delete(connection.actorId);
    if (state.counts.size === 0) {
      this.orgs.delete(connection.orgId);
    }
    if (!this.available(connection.orgId)) {
      return;
    }
    const at = new Date().toISOString();
    this.publish(connection.orgId, at);
    this.recordSeen(connection.orgId, connection.actorId, at);
  }

  snapshot(orgId: string): PresenceSnapshot {
    if (!this.available(orgId)) {
      return EMPTY_PRESENCE_SNAPSHOT;
    }
    const state = this.orgs.get(orgId);
    return {
      available: true,
      onlineActorIds: new Set(state?.counts.keys() ?? []),
    };
  }

  private available(orgId: string): boolean {
    return this.machines.get(orgId)?.role === 'relay';
  }

  private stateOf(orgId: string): OrgLivePresence {
    let state = this.orgs.get(orgId);
    if (state === undefined) {
      state = { counts: new Map() };
      this.orgs.set(orgId, state);
    }
    return state;
  }

  private publish(orgId: string, at: string): void {
    const frame: EventsWatchPresenceFrame = {
      orgId,
      onlineActorIds: [...(this.orgs.get(orgId)?.counts.keys() ?? [])],
      at,
    };
    this.hub.publish(orgId, PRESENCE_WATCH_TOPIC, frame);
  }

  private recordSeen(orgId: string, actorId: string, seenAt: string): void {
    void this.actors.markSeen(orgId, actorId, seenAt).catch((error: unknown) => {
      this.logger.warn(
        { orgId, actorId, error: error instanceof Error ? error.message : String(error) },
        'actor last seen write failed',
      );
    });
  }
}
