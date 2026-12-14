import type {
  BoardRuleRecord,
  BoardRuleWrite,
  BoardStatus,
  BoardStatusInput,
  IssueBoardInsert,
  IssueBoardPatch,
  IssueBoardRecord,
  SavedBoardRule,
} from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type {
  IssueLabelInsert,
  IssueLabelPatch,
  IssueLabelRecord,
} from '../../domain/issue/label.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';

export class FakeBoards extends IssueBoardRepositoryPort {
  readonly items = new Map<string, IssueBoardRecord>();
  readonly rules = new Map<string, BoardRuleRecord[]>();
  failInsert = false;

  async listByOrg(orgId: string): Promise<IssueBoardRecord[]> {
    return [...this.items.values()].filter((board) => board.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<IssueBoardRecord | undefined> {
    return (await this.listByOrg(orgId)).find((board) => board.id === id);
  }

  async insert(rec: IssueBoardInsert): Promise<IssueBoardRecord> {
    if (this.failInsert) {
      throw new Error('board insert failed');
    }
    const record: IssueBoardRecord = { ...rec, rules: [] };
    this.items.set(rec.id, record);
    return { ...record };
  }

  async update(orgId: string, id: string, patch: IssueBoardPatch): Promise<IssueBoardRecord> {
    const current = await this.findById(orgId, id);
    if (!current) {
      throw new Error('board not found');
    }
    const { maxRunsPerStatus, ...rest } = patch;
    const next: IssueBoardRecord = {
      ...current,
      ...rest,
      ...(maxRunsPerStatus !== undefined ? { maxRunsPerStatus: maxRunsPerStatus ?? 10 } : {}),
    };
    this.items.set(id, next);
    return next;
  }

  async delete(_orgId: string, id: string): Promise<void> {
    this.items.delete(id);
    this.rules.delete(id);
  }

  async addStatus(_orgId: string, boardId: string, input: BoardStatusInput): Promise<BoardStatus> {
    const board = this.items.get(boardId);
    if (!board) {
      throw new Error('board not found');
    }
    const status: BoardStatus = {
      key: input.key ?? `status-${board.statuses.length}`,
      label: input.label ?? input.key ?? 'Status',
      category: input.category ?? 'backlog',
      order: input.order ?? board.statuses.length,
      ...(input.color !== undefined ? { color: input.color } : {}),
      isEntry: input.isEntry ?? false,
    };
    board.statuses = [...board.statuses, status];
    return status;
  }

  async updateStatus(
    _orgId: string,
    boardId: string,
    key: string,
    input: BoardStatusInput,
  ): Promise<BoardStatus> {
    const board = this.items.get(boardId);
    if (!board) {
      throw new Error('board not found');
    }
    const existing = board.statuses.find((status) => status.key === key);
    if (!existing) {
      throw new Error(`status not found: ${key}`);
    }
    const merged: BoardStatus = {
      key: existing.key,
      label: input.label ?? existing.label,
      category: input.category ?? existing.category,
      order: input.order ?? existing.order,
      color: input.color ?? existing.color,
      isEntry: input.isEntry ?? existing.isEntry,
    };
    board.statuses = board.statuses.map((status) => (status.key === key ? merged : status));
    return merged;
  }

  async removeStatus(_orgId: string, boardId: string, key: string): Promise<void> {
    const board = this.items.get(boardId);
    if (!board) {
      throw new Error('board not found');
    }
    board.statuses = board.statuses.filter((status) => status.key !== key);
  }

  async reorderStatuses(_orgId: string, boardId: string, order: string[]): Promise<void> {
    const board = this.items.get(boardId);
    if (!board) {
      throw new Error('board not found');
    }
    board.statuses = order.map((key, index) => {
      const status = board.statuses.find((item) => item.key === key);
      if (!status) {
        throw new Error(`status not found: ${key}`);
      }
      return { ...status, order: index };
    });
  }

  async saveRule(_orgId: string, boardId: string, input: BoardRuleWrite): Promise<SavedBoardRule> {
    const current = this.rules.get(boardId) ?? [];
    const record: BoardRuleRecord = {
      id: input.id ?? crypto.randomUUID(),
      trigger: input.trigger,
      conditions: input.conditions,
      guards: input.guards,
      actions: input.actions,
      position: input.position,
      enabled: input.enabled,
      createdByUserId: input.createdByUserId ?? null,
      createdByActorId: input.createdByActorId ?? null,
      createdAt: new Date().toISOString(),
    };
    const next = input.id
      ? current.map((rule) => (rule.id === input.id ? record : rule))
      : [...current, record];
    this.rules.set(boardId, next);
    const board = this.items.get(boardId);
    if (!board) {
      throw new Error(`board not found: ${boardId}`);
    }
    board.rules = next;
    return { rule: record, board };
  }

  async removeRule(_orgId: string, boardId: string, ruleId: string): Promise<void> {
    const board = this.items.get(boardId);
    const next = (this.rules.get(boardId) ?? []).filter((rule) => rule.id !== ruleId);
    this.rules.set(boardId, next);
    if (board) {
      board.rules = next;
    }
  }

  async reorderRules(_orgId: string, boardId: string, order: string[]): Promise<void> {
    const current = this.rules.get(boardId) ?? [];
    const next = order.map((id, index) => {
      const rule = current.find((item) => item.id === id);
      if (!rule) {
        throw new Error(`rule not found: ${id}`);
      }
      return { ...rule, position: index };
    });
    this.rules.set(boardId, next);
    const board = this.items.get(boardId);
    if (board) {
      board.rules = next;
    }
  }
}

export class FakeLabels extends IssueLabelRepositoryPort {
  async listByOrg(): Promise<IssueLabelRecord[]> {
    return [];
  }

  async findById(): Promise<IssueLabelRecord | undefined> {
    return undefined;
  }

  insert(_rec: IssueLabelInsert): never {
    throw new Error('not implemented');
  }

  update(_orgId: string, _id: string, _patch: IssueLabelPatch): never {
    throw new Error('not implemented');
  }

  async delete(): Promise<void> {}
}

export class FakeEvents extends IssueEventsPort {
  subscribe(): () => void {
    return () => {};
  }

  emit(): void {}
}
