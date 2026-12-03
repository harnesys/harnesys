import { Injectable } from '@harnesys/brix';
import type { CreateIssueLabelBody, CreateIssueLabelResponse } from '@harnesys/contracts';
import { IssueValidationException } from '../../domain/issue/issue.error.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueLabelRecord } from '../../domain/issue/label.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { toLabelPublic } from './issue-mappers.ts';
import { resolveLabelColor } from './label-color.ts';

export interface CreateIssueLabelRequest {
  orgId: string;
  body: CreateIssueLabelBody;
}

@Injectable()
export class CreateIssueLabelUseCase {
  constructor(
    private readonly labels: IssueLabelRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async execute(request: CreateIssueLabelRequest): Promise<CreateIssueLabelResponse> {
    return this.transactions.runInTransaction(request.orgId, async () => {
      const title = request.body.title;
      const existing = await this.labels.listByOrg(request.orgId);
      const duplicate = existing.some((label) => label.title.toLowerCase() === title.toLowerCase());
      if (duplicate) {
        throw new IssueValidationException(`label already exists: ${title}`);
      }
      const color = resolveLabelColor(request.body.color);
      const now = new Date().toISOString();
      const record: IssueLabelRecord = {
        id: crypto.randomUUID(),
        orgId: request.orgId,
        title,
        color,
        createdAt: now,
        updatedAt: now,
      };
      const created = await this.labels.insert(record);
      this.events.emit(request.orgId, { type: 'label', label: created });
      return {
        items: (await this.labels.listByOrg(request.orgId)).map(toLabelPublic),
        label: toLabelPublic(created),
      };
    });
  }
}
