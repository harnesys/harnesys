import type { JsonObject } from '@harnesys/sdk';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';

export interface CreateTriggerInstanceInput {
  orgId: string;
  addonId: string;
  triggerId: string;
  label: string;
  config: JsonObject;
  instructions?: string;
  target?: unknown;
  enabled?: boolean;
  once?: boolean;
  originThreadId?: string;
  clientKey?: string;
  actor: { kind: 'user' | 'system' | 'host'; id: string };
  actorUserId?: string | null;
}

export type TriggerInstanceCreateResult = TriggerInstanceRow & { deduplicated?: boolean };

export interface TriggerInstanceActionInput {
  orgId: string;
  instanceId: string;
}
