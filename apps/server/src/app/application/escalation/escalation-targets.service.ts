import { Injectable } from '@harnesys/brix';
import type { ActorRef, EscalationAction, EscalationTarget } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import type { EscalationSubjectCandidate } from '../../domain/escalation/escalation.ts';
import {
  type EscalationDirectorySnapshot,
  type EscalationTargetResolution,
  resolveEscalationTargets,
} from '../../domain/escalation/escalation-target-resolver.ts';
import { EscalationDirectoryService } from './escalation-directory.service.ts';

@Injectable()
export class EscalationTargetsService {
  constructor(private readonly directory: EscalationDirectoryService) {}

  async snapshot(orgId: string): Promise<EscalationDirectorySnapshot> {
    return await this.directory.snapshot(orgId);
  }

  resolveWithSnapshot(input: {
    snapshot: EscalationDirectorySnapshot;
    target: EscalationTarget;
    action: EscalationAction;
    subject: EscalationSubjectCandidate;
  }): EscalationTargetResolution {
    if (input.action.kind === 'set_status') {
      return { actors: [], reason: null };
    }
    const resolution = resolveEscalationTargets({
      snapshot: input.snapshot,
      target: input.target,
      subject: input.subject,
      mode: input.action.kind === 'assign' ? 'any' : 'accountable',
    });
    return input.action.kind === 'assign'
      ? { actors: resolution.actors.slice(0, 1), reason: resolution.reason }
      : resolution;
  }

  async resolve(input: {
    orgId: string;
    target: EscalationTarget;
    action: EscalationAction;
    subject: EscalationSubjectCandidate;
  }): Promise<EscalationTargetResolution> {
    return this.resolveWithSnapshot({
      snapshot: await this.snapshot(input.orgId),
      target: input.target,
      action: input.action,
      subject: input.subject,
    });
  }

  refs(resolution: EscalationTargetResolution): ActorRef[] {
    return resolution.actors.map(toActorRef);
  }
}
