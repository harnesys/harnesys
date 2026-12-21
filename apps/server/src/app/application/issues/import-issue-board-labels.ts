import type {
  BoardImportLabelMapping,
  BoardTransferLabelRef,
  ImportIssueBoardBody,
} from '@harnesys/contracts';
import { BoardImportValidationException } from '../../domain/issue/board.error.ts';
import type { IssueLabelInsert, IssueLabelRecord } from '../../domain/issue/label.ts';
import type { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { collectBoardRuleReferenceIds } from './board-transfer-mapper.ts';
import { resolveLabelColor } from './label-color.ts';

export interface ResolvedLabels {
  ids: Map<string, string>;
  toCreate: IssueLabelInsert[];
}

interface LabelResolutionContext {
  orgId: string;
  existing: IssueLabelRecord[];
  refs: Map<string, BoardTransferLabelRef>;
  ids: Map<string, string>;
  toCreate: IssueLabelInsert[];
  now: string;
}

export async function resolveImportLabels(
  labels: IssueLabelRepositoryPort,
  orgId: string,
  body: ImportIssueBoardBody,
): Promise<ResolvedLabels> {
  const used = collectBoardRuleReferenceIds(body.board.rules);
  if (used.labels.length === 0) {
    return { ids: new Map(), toCreate: [] };
  }
  const context: LabelResolutionContext = {
    orgId,
    existing: await labels.listByOrg(orgId),
    refs: new Map(body.board.references.labels.map((ref) => [ref.id, ref])),
    ids: new Map(),
    toCreate: [],
    now: new Date().toISOString(),
  };
  for (const sourceId of used.labels) {
    resolveLabel(sourceId, body.mapping.labels[sourceId], context);
  }
  return { ids: context.ids, toCreate: context.toCreate };
}

function resolveLabel(
  sourceId: string,
  entry: BoardImportLabelMapping | undefined,
  context: LabelResolutionContext,
): void {
  const ref = context.refs.get(sourceId);
  if (entry === undefined) {
    throw new BoardImportValidationException(
      `label "${ref?.title ?? sourceId}" has no mapping — choose an existing label or create it from the export`,
    );
  }
  if (entry.mode === 'existing') {
    resolveExistingLabel(sourceId, ref?.title, entry.labelId, context);
    return;
  }
  resolveCreatedLabel(sourceId, ref, context);
}

function resolveExistingLabel(
  sourceId: string,
  title: string | undefined,
  labelId: string,
  context: LabelResolutionContext,
): void {
  const target = context.existing.find((label) => label.id === labelId);
  if (!target) {
    throw new BoardImportValidationException(
      `label "${title ?? sourceId}" maps to an unknown label: ${labelId}`,
    );
  }
  context.ids.set(sourceId, target.id);
}

function resolveCreatedLabel(
  sourceId: string,
  ref: BoardTransferLabelRef | undefined,
  context: LabelResolutionContext,
): void {
  if (ref === undefined) {
    throw new BoardImportValidationException(
      `label "${sourceId}" cannot be created because the export has no label metadata for it`,
    );
  }
  const title = ref.title.trim();
  if (title === '') {
    throw new BoardImportValidationException(
      `label "${sourceId}" cannot be created because its exported title is empty`,
    );
  }
  const duplicate =
    context.existing.find((label) => label.title.toLowerCase() === title.toLowerCase()) ??
    context.toCreate.find((label) => label.title.toLowerCase() === title.toLowerCase());
  if (duplicate) {
    context.ids.set(sourceId, duplicate.id);
    return;
  }
  const label: IssueLabelRecord = {
    id: crypto.randomUUID(),
    orgId: context.orgId,
    title,
    color: resolveLabelColor(ref.color),
    createdAt: context.now,
    updatedAt: context.now,
  };
  context.toCreate.push(label);
  context.ids.set(sourceId, label.id);
}
