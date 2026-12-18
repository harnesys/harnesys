import { Injectable } from '@harnesys/brix';
import { EVAL_MAX_TITLE_CHARS, type EvalBenchSnapshot } from '@harnesys/contracts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface DuplicateEvalBenchRequest {
  orgId: string;
  benchId: string;
  principal: UserPrincipal;
}

function duplicateTitle(title: string): string {
  const candidate = `Copy of ${title}`;
  if (candidate.length <= EVAL_MAX_TITLE_CHARS) {
    return candidate;
  }
  return `${candidate.slice(0, EVAL_MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

@Injectable()
export class DuplicateEvalBenchUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: DuplicateEvalBenchRequest): Promise<EvalBenchSnapshot> {
    const source = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const benchId = crypto.randomUUID();
    const now = new Date().toISOString();
    let aggregate = await this.repository.createBench(request.orgId, {
      id: benchId,
      title: duplicateTitle(source.bench.title),
      prompt: source.bench.prompt,
      createdByUserId: request.principal.userId,
      createdAt: now,
      repeatCount: source.bench.repeatCount,
      suite: source.bench.suite,
      options: source.bench.options,
      budget: source.bench.budget,
      origin: { kind: 'user', agentId: null, threadId: null, runId: null },
      iterationOfBenchId: null,
    });
    try {
      const participants = [...source.participants].sort(
        (left, right) => left.position - right.position,
      );
      for (const participant of participants) {
        aggregate = await this.repository.addParticipant(request.orgId, benchId, {
          id: crypto.randomUUID(),
          target: participant.target,
          label: participant.label,
          createdAt: new Date().toISOString(),
        });
      }
    } catch (error) {
      try {
        await this.repository.deleteBench(request.orgId, benchId);
      } catch {
        // Best-effort cleanup; the source eval is unaffected.
      }
      throw error;
    }
    return toEvalBenchSnapshot(aggregate);
  }
}
