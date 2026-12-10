import type {
  IssueBoardWindowPage,
  IssueBoardWindowQuery,
  IssueInsert,
  IssuePatch,
  IssueRecord,
} from './issue.ts';

export abstract class IssueRepositoryPort {
  abstract listByOrg(orgId: string): Promise<IssueRecord[]>;
  abstract listByBoardWindow(
    orgId: string,
    input: IssueBoardWindowQuery,
  ): Promise<IssueBoardWindowPage>;
  abstract findById(orgId: string, id: string): Promise<IssueRecord | undefined>;
  abstract findByBoardAndClientKey(
    orgId: string,
    boardId: string,
    clientKey: string,
  ): Promise<IssueRecord | undefined>;
  abstract listChildren(orgId: string, parentIssueId: string): Promise<IssueRecord[]>;
  abstract insert(rec: IssueInsert): Promise<IssueRecord>;
  abstract update(orgId: string, id: string, patch: IssuePatch): Promise<IssueRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
  abstract clearLabelFromAll(orgId: string, labelId: string): Promise<void>;
}
