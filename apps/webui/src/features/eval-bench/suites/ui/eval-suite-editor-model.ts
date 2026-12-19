import type { EvalSuiteVersion, EvalSuiteView } from '@harnesys/contracts';
import type { EditableSuiteDraft } from '../model/suite-draft-types';

export interface SuiteEditorInitial {
  suite: EvalSuiteView;
  version: EvalSuiteVersion;
}

export type EditorTab = 'basics' | 'scoring' | 'requirements' | 'cases' | 'history';

function withoutKey<T extends { key: string }>(value: T): Omit<T, 'key'> {
  const clone = { ...value } as Record<string, unknown>;
  delete clone.key;
  return clone as Omit<T, 'key'>;
}

export function fingerprintDraft(draft: EditableSuiteDraft): string {
  return JSON.stringify({
    ...draft,
    cases: draft.cases.map((item) => ({
      ...withoutKey(item),
      fixtureFiles: item.fixtureFiles.map((file) => withoutKey(file)),
      criteria: item.criteria.map((criterion) => withoutKey(criterion)),
    })),
  });
}

export function locateError(message: string): { tab: EditorTab; caseIndex?: number } {
  const caseMatch = /^Case (\d+)/.exec(message);
  if (caseMatch?.[1]) {
    return { tab: 'cases', caseIndex: Number(caseMatch[1]) - 1 };
  }
  if (message.startsWith('Scoring')) {
    return { tab: 'scoring' };
  }
  if (message.startsWith('Requirements')) {
    return { tab: 'requirements' };
  }
  if (message.startsWith('Add at least one case') || message.startsWith('A suite can have')) {
    return { tab: 'cases' };
  }
  return { tab: 'basics' };
}

export function countIssuesByTab(messages: readonly string[]): Partial<Record<EditorTab, number>> {
  const counts: Partial<Record<EditorTab, number>> = {};
  for (const message of messages) {
    const target = locateError(message);
    counts[target.tab] = (counts[target.tab] ?? 0) + 1;
  }
  return counts;
}

export function editorTabs(
  draft: EditableSuiteDraft,
  hasSuiteId: boolean,
): Array<{ id: EditorTab; label: string }> {
  return [
    { id: 'basics', label: 'Basics' },
    { id: 'scoring', label: 'Scoring' },
    { id: 'requirements', label: 'Requirements' },
    { id: 'cases', label: `Cases (${draft.cases.length})` },
    ...(hasSuiteId ? [{ id: 'history' as const, label: 'History' }] : []),
  ];
}
