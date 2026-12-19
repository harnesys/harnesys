import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { assertCanArchiveBench } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';
import { EvalThreadLifecycleService } from './eval-thread-lifecycle.service.ts';

export interface SetEvalArchiveRequest {
  orgId: string;
  benchId: string;
  archived: boolean;
}

@Injectable()
export class SetEvalArchiveUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly lifecycle: EvalThreadLifecycleService,
  ) {}

  async execute(request: SetEvalArchiveRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const currentlyArchived = (aggregate.bench.archivedAt ?? null) !== null;
    if (request.archived && !currentlyArchived) {
      assertCanArchiveBench(aggregate.bench);
    }
    const updated = await this.repository.setBenchArchived(
      request.orgId,
      request.benchId,
      request.archived,
    );
    const threadIds = updated.runs.flatMap((run) => (run.threadId === null ? [] : [run.threadId]));
    await this.lifecycle.archiveBenchThreads(
      request.orgId,
      request.benchId,
      request.archived,
      threadIds,
    );
    return toEvalBenchSnapshot(updated);
  }
}
