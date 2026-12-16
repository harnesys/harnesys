export interface PushSubscriptionRecord {
  orgId: string;
  id: string;
  actorId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  expirationTime: number | null;
  deviceLabel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PushSubscriptionUpsertInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  expirationTime: number | null;
  deviceLabel: string | null;
}
