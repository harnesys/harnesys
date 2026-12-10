import type { ManagerThreadTailItem } from 'harnesys';
import { ManagerTailPort } from '../../../domain/manager/manager-tail.port.ts';

export class FakeTail extends ManagerTailPort {
  calls: Array<{ orgId: string; threadId: string; limit: number }> = [];

  async tail(orgId: string, threadId: string, limit: number): Promise<ManagerThreadTailItem[]> {
    this.calls.push({ orgId, threadId, limit });
    return [
      { seq: 2, runId: 'r1', kind: 'text-delta', at: '2026-10-18T12:00:02.000Z', preview: 'b' },
      { seq: 1, runId: 'r1', kind: 'user', at: '2026-10-18T12:00:01.000Z', preview: 'a' },
    ];
  }
}
