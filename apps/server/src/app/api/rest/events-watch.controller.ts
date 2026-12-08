import type { BrixContext } from '@harnesys/brix';
import { Controller, Ctx, Get, Inject, Logger, UseGuards } from '@harnesys/brix';
import { SSE_KEEP_ALIVE_MS } from '@harnesys/studio-shared';
import { ActorDirectory } from '../../application/actors/actor-directory.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { EventsWatchFrame } from '../../domain/events-watch/events-watch-frame.ts';
import { KEEP_ALIVE_FRAME, serializeFrame } from '../../domain/events-watch/events-watch-frame.ts';
import type { EventsWatchSubscription } from '../../domain/events-watch/events-watch-hub.port.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { PresencePort } from '../../domain/presence/presence.port.ts';
import { SourceWatchGatePort } from '../../domain/source/source-watch-gate.port.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { OrgIdHeader } from '../org-id.ts';

@UseGuards(OrgAccessGuard)
@Controller()
export class EventsWatchController {
  private readonly logger: Logger;

  constructor(
    private readonly hub: EventsWatchHubPort,
    private readonly sourceWatchGate: SourceWatchGatePort,
    private readonly actors: ActorDirectory,
    private readonly actorDirectory: ActorDirectoryPort,
    private readonly presence: PresencePort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('events-watch');
  }

  @Get('events/watch')
  async watch(
    @OrgIdHeader() orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    const actorId = await this.resolveActorId(orgId, principal.userId);
    const fromSeq = parseCursor(ctx);
    const connectionId = crypto.randomUUID();
    const hub = this.hub;
    const sourceWatchGate = this.sourceWatchGate;
    const presence = this.presence;
    let keepAlive: ReturnType<typeof setInterval> | undefined;
    let subscription: EventsWatchSubscription | undefined;
    let releaseSourceWatches: (() => void) | undefined;
    let closed = false;
    const cleanup = () => {
      if (closed) {
        return;
      }
      closed = true;
      if (keepAlive) {
        clearInterval(keepAlive);
      }
      subscription?.close();
      releaseSourceWatches?.();
      if (actorId !== null) {
        presence.disconnect(connectionId);
      }
    };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        const terminate = () => {
          cleanup();
          try {
            controller.close();
          } catch {}
        };
        const write = (frame: EventsWatchFrame) => {
          if (closed) {
            return;
          }
          try {
            controller.enqueue(encoder.encode(serializeFrame(frame)));
          } catch {
            terminate();
          }
        };
        const flush = () => {
          for (const frame of subscription?.drain() ?? []) {
            write(frame);
          }
        };
        subscription = hub.subscribe(orgId, actorId, fromSeq, flush);
        if (actorId !== null) {
          presence.connect({ orgId, actorId, connectionId });
        }
        releaseSourceWatches = sourceWatchGate.acquire(orgId);
        flush();
        if (closed) {
          return;
        }
        keepAlive = setInterval(() => {
          if (closed) {
            return;
          }
          try {
            controller.enqueue(encoder.encode(KEEP_ALIVE_FRAME));
          } catch {
            terminate();
          }
        }, SSE_KEEP_ALIVE_MS);
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }

  private async resolveActorId(orgId: string, userId: string): Promise<string | null> {
    try {
      await this.actors.afterSessionCreated(userId, orgId);
    } catch (error) {
      this.logger.warn(
        { orgId, userId, error: error instanceof Error ? error.message : String(error) },
        'events watch actor sync failed',
      );
    }
    try {
      const actor = await this.actorDirectory.findByRef(orgId, 'user', userId);
      if (actor !== null) {
        return actor.id;
      }
    } catch (error) {
      this.logger.warn(
        { orgId, userId, error: error instanceof Error ? error.message : String(error) },
        'events watch actor lookup failed',
      );
    }
    this.logger.warn(
      { orgId, userId },
      'events watch subscribed without an actor; actor-scoped frames are hidden',
    );
    return null;
  }
}

function parseCursor(ctx: BrixContext): number | undefined {
  const header = ctx.req.header('Last-Event-ID')?.trim() ?? '';
  const query = new URL(ctx.req.url).searchParams.get('fromSeq')?.trim() ?? '';
  const raw = header || query;
  if (!raw) {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    return undefined;
  }
  return value;
}
