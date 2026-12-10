import type { WorkerOrgOperation } from '@harnesys/contracts';
import type { IssueLabelRecord } from 'harnesys';

type PostOperation = (operation: WorkerOrgOperation) => Promise<unknown>;

export class RelayLabelPort {
  constructor(private readonly post: PostOperation) {}

  async list(): Promise<IssueLabelRecord[]> {
    const res = (await this.post({ kind: 'issue.listLabels' })) as { items: IssueLabelRecord[] };
    return res.items;
  }

  async create(input: { title: string; color?: string }): Promise<IssueLabelRecord> {
    const res = (await this.post({
      kind: 'issue.createLabel',
      body: { title: input.title, ...(input.color ? { color: input.color } : {}) },
    })) as { label: IssueLabelRecord };
    return res.label;
  }

  async delete(labelId: string): Promise<void> {
    await this.post({ kind: 'issue.deleteLabel', labelId });
  }
}
