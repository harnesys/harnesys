import type { BoardTransferBoard } from '@harnesys/contracts';
import { validateStatuses } from '../../domain/issue/board-validation.ts';
import { unknownRuleStatusRef } from '../../domain/issue/rule-status-refs.ts';
import { PresetValidationException } from '../../domain/presets/preset.error.ts';
import { collectBoardRuleReferenceIds } from '../issues/board-transfer-mapper.ts';

export function validateBoardPresetBody(body: BoardTransferBoard): void {
  const issues = validateStatuses(body.statuses);
  if (issues.length > 0) {
    throw new PresetValidationException('preset board has invalid statuses', issues);
  }
  const statusKeys = new Set(body.statuses.map((status) => status.key));
  for (const rule of body.rules) {
    const unknown = unknownRuleStatusRef(statusKeys, rule);
    if (unknown !== null) {
      throw new PresetValidationException(
        `preset rule references unknown status: ${unknown.statusKey}`,
        unknown,
      );
    }
  }
  const used = collectBoardRuleReferenceIds(body.rules);
  assertReferencesPresent(
    'actor',
    used.actors,
    body.references.actors.map((ref) => ref.id),
  );
  assertReferencesPresent(
    'agent',
    used.agents,
    body.references.agents.map((ref) => ref.id),
  );
  assertReferencesPresent(
    'label',
    used.labels,
    body.references.labels.map((ref) => ref.id),
  );
  assertReferencesPresent(
    'unit',
    used.departments,
    body.references.departments.map((ref) => ref.id),
  );
  assertReferencesPresent(
    'execution profile',
    used.executionProfiles,
    body.references.executionProfiles.map((ref) => ref.id),
  );
}

function assertReferencesPresent(kind: string, used: string[], declared: string[]): void {
  const known = new Set(declared);
  const missing = used.filter((id) => !known.has(id));
  if (missing.length > 0) {
    throw new PresetValidationException(
      `preset board is missing ${kind} references: ${missing.join(', ')}`,
      { kind, missing },
    );
  }
}
