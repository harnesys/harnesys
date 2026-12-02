import type { MemoryPassAgentRow, MemoryPassResult } from '@harnesys/contracts';

export abstract class MemoryCrawlerPort {
  abstract runNow(
    orgId: string,
    onAgentDone?: (row: MemoryPassAgentRow) => void,
    onPassStart?: (total: number) => void,
  ): Promise<MemoryPassResult>;
  abstract crawledAgentIds(orgId: string): Promise<string[]>;
}
