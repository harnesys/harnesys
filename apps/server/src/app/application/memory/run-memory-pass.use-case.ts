import { Injectable } from '@harnesys/brix';
import type { MemoryPassAgentRow, MemoryPassResult } from '@harnesys/contracts';
import { MemoryCrawlerPort } from '../../domain/agent/memory-crawler.port.ts';

@Injectable()
export class RunMemoryPassUseCase {
  constructor(private readonly crawler: MemoryCrawlerPort) {}

  execute(
    orgId: string,
    onAgentDone?: (row: MemoryPassAgentRow) => void,
    onPassStart?: (total: number) => void,
  ): Promise<MemoryPassResult> {
    return this.crawler.runNow(orgId, onAgentDone, onPassStart);
  }
}
