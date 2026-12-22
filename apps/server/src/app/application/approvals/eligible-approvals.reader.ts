import { Injectable } from '@harnesys/brix';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import {
  APPROVAL_LIST_MAX_LIMIT,
  type ApprovalListCursor,
  type ApprovalListFilter,
  type ApprovalRecord,
} from '../../domain/approval/approval.ts';
import {
  type ApprovalEligibilitySnapshot,
  canDecideIn,
} from '../../domain/approval/approval-eligibility.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';

export const ELIGIBLE_APPROVAL_SCAN_PAGE = APPROVAL_LIST_MAX_LIMIT;
export const ELIGIBLE_APPROVAL_SCAN_MAX = ELIGIBLE_APPROVAL_SCAN_PAGE * 20;

export interface EligibleApprovalsQuery {
  orgId: string;
  snapshot: ApprovalEligibilitySnapshot;
  actor: ActorRecord;
  filter?: Pick<ApprovalListFilter, 'status' | 'statuses' | 'archived' | 'includeArchived'>;
  limit: number;
  cursor?: ApprovalListCursor;
}

type ScanQuery = Omit<EligibleApprovalsQuery, 'limit' | 'cursor'> & {
  limit?: number;
  cursor?: ApprovalListCursor;
};

@Injectable()
export class EligibleApprovalsReader {
  constructor(private readonly store: ApprovalStorePort) {}

  async list(query: EligibleApprovalsQuery): Promise<ApprovalRecord[]> {
    const rows: ApprovalRecord[] = [];
    await this.scan(query, (row) => {
      rows.push(row);
      return rows.length < query.limit;
    });
    return rows;
  }

  async count(query: Omit<EligibleApprovalsQuery, 'limit' | 'cursor'>): Promise<number> {
    let count = 0;
    await this.scan(query, () => {
      count += 1;
      return true;
    });
    return count;
  }

  private async scan(query: ScanQuery, visit: (row: ApprovalRecord) => boolean): Promise<void> {
    let cursor = query.cursor;
    let scanned = 0;
    while (scanned < ELIGIBLE_APPROVAL_SCAN_MAX) {
      const rows = await this.fetch(query, cursor);
      if (rows.length === 0) {
        return;
      }
      scanned += rows.length;
      if (!this.visitRows(query, rows, visit)) {
        return;
      }
      if (rows.length < ELIGIBLE_APPROVAL_SCAN_PAGE) {
        return;
      }
      cursor = cursorAfter(rows);
    }
  }

  private async fetch(
    query: ScanQuery,
    cursor: ApprovalListCursor | undefined,
  ): Promise<ApprovalRecord[]> {
    return await this.store.list(query.orgId, {
      ...(query.filter?.status === undefined ? {} : { status: query.filter.status }),
      ...(query.filter?.statuses === undefined ? {} : { statuses: query.filter.statuses }),
      ...(query.filter?.archived === undefined ? {} : { archived: query.filter.archived }),
      ...(query.filter?.includeArchived === undefined
        ? {}
        : { includeArchived: query.filter.includeArchived }),
      limit: ELIGIBLE_APPROVAL_SCAN_PAGE,
      ...(cursor === undefined ? {} : { before: cursor }),
    });
  }

  private visitRows(
    query: ScanQuery,
    rows: readonly ApprovalRecord[],
    visit: (row: ApprovalRecord) => boolean,
  ): boolean {
    for (const row of rows) {
      if (canDecideIn(query.snapshot, query.actor, row) && !visit(row)) {
        return false;
      }
    }
    return true;
  }
}

function cursorAfter(rows: readonly ApprovalRecord[]): ApprovalListCursor | undefined {
  const last = rows.at(-1);
  return last === undefined ? undefined : { createdAt: last.createdAt, id: last.id };
}
