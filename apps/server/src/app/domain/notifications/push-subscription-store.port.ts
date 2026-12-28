import type {
  PushSubscriptionRecord,
  PushSubscriptionRotateInput,
  PushSubscriptionUpsertInput,
} from './push-subscription.ts';

export abstract class PushSubscriptionStorePort {
  abstract upsert(
    orgId: string,
    actorId: string,
    input: PushSubscriptionUpsertInput,
  ): Promise<PushSubscriptionRecord>;

  abstract listForActor(orgId: string, actorId: string): Promise<PushSubscriptionRecord[]>;

  abstract deleteByEndpoint(orgId: string, actorId: string, endpoint: string): Promise<boolean>;

  abstract deleteByIds(orgId: string, ids: readonly string[]): Promise<number>;

  abstract deleteByActor(orgId: string, actorId: string): Promise<number>;

  abstract rotateByTokenHash(
    orgId: string,
    oldHash: string,
    input: PushSubscriptionRotateInput,
  ): Promise<PushSubscriptionRecord | null>;
}
