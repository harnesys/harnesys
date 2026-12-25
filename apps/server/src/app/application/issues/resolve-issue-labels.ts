import { IssueValidationException } from '../../domain/issue/issue.error.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';

export async function resolveIssueLabels(
  labels: IssueLabelRepositoryPort,
  orgId: string,
  entries: string[],
): Promise<string[]> {
  if (entries.length === 0) {
    return [];
  }
  const all = await labels.listByOrg(orgId);
  const byId = new Map(all.map((label) => [label.id, label]));
  return entries.map((entry) => {
    if (byId.has(entry)) {
      return entry;
    }
    const byTitle = all.find((label) => label.title === entry);
    if (byTitle !== undefined) {
      return byTitle.id;
    }
    throw new IssueValidationException(
      `unknown label: ${entry} (no label with this id or title; create it first with label action "create")`,
    );
  });
}
