import type { RejectRunBody, RespondRunBody } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { userActingActor } from '../identity/acting-actor.ts';
import type { RejectRunRequest, RespondRunRequest } from './respond-run.use-case.ts';

export interface RespondRunTarget {
  orgId: string;
  threadId: string;
  runId: string;
}

export function webRespondRunRequest(
  target: RespondRunTarget,
  body: RespondRunBody,
  principal: Principal,
): RespondRunRequest {
  return { ...target, body, acting: userActingActor(principal), surface: 'web', principal };
}

export function webRejectRunRequest(
  target: RespondRunTarget,
  body: RejectRunBody,
  principal: Principal,
): RejectRunRequest {
  return { ...target, body, acting: userActingActor(principal), surface: 'web', principal };
}
