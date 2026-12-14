import {
  type AgentPresetBody,
  AgentPresetBodySchema,
  type BoardPresetBody,
  BoardPresetBodySchema,
  type PresetKind,
  PresetKindSchema,
  PresetOriginSchema,
  type TeamPresetBody,
  TeamPresetBodySchema,
} from '@harnesys/contracts';
import { PresetValidationException } from '../../domain/presets/preset.error.ts';
import type { PresetRecord } from '../../domain/presets/preset-library.port.ts';
import type { PresetsTable } from '../persistence/schema/machine-db.ts';

export function toPresetRecord(row: PresetsTable): PresetRecord {
  const kind = PresetKindSchema.safeParse(row.kind);
  if (!kind.success) {
    throw new PresetValidationException(`unknown preset kind: ${row.kind}`, kind.error.issues);
  }
  const origin = PresetOriginSchema.safeParse(row.origin);
  if (!origin.success) {
    throw new PresetValidationException(
      `unknown preset origin: ${row.origin}`,
      origin.error.issues,
    );
  }
  return {
    id: row.id,
    kind: kind.data,
    origin: origin.data,
    version: row.version,
    name: row.name,
    description: row.description,
    body: parsePresetBody(kind.data, row.body),
    author: row.author,
    installedFrom: row.installed_from,
    tags: parsePresetTags(row.tags),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPresetValues(record: PresetRecord): PresetsTable {
  return {
    id: record.id,
    kind: record.kind,
    origin: record.origin,
    version: record.version,
    name: record.name,
    description: record.description,
    body: JSON.stringify(record.body),
    author: record.author,
    installed_from: record.installedFrom,
    tags: JSON.stringify(record.tags),
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  };
}

export function parsePresetBody(
  kind: PresetKind,
  raw: string,
): AgentPresetBody | TeamPresetBody | BoardPresetBody {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new PresetValidationException(
      `invalid preset body JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (kind === 'team') {
    const result = TeamPresetBodySchema.safeParse(parsed);
    if (!result.success) {
      throw new PresetValidationException('invalid preset body', result.error.issues);
    }
    return result.data;
  }
  if (kind === 'board') {
    const result = BoardPresetBodySchema.safeParse(parsed);
    if (!result.success) {
      throw new PresetValidationException('invalid preset body', result.error.issues);
    }
    return result.data;
  }
  const result = AgentPresetBodySchema.safeParse(parsed);
  if (!result.success) {
    throw new PresetValidationException('invalid preset body', result.error.issues);
  }
  return result.data;
}

export function parsePresetTags(raw: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new PresetValidationException(
      `invalid preset tags JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!Array.isArray(parsed) || parsed.some((tag) => typeof tag !== 'string')) {
    throw new PresetValidationException('invalid preset tags', parsed);
  }
  return parsed as string[];
}
