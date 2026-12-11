import type { Source } from '@harnesys/contracts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';

export type PublicSourceView = Omit<Source, 'capabilities'>;

export interface PublicSourcePath {
  path: string | null;
  pathKind: 'local' | 'remote' | null;
}

export function toPublicSource(
  row: SourceRecord,
  updatedAt?: string,
  sourcePath?: PublicSourcePath | null,
): PublicSourceView {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    description: null,
    distribution: row.distribution,
    uiVisibility: row.uiVisibility,
    isDefault: row.isDefault,
    vcs: row.vcs,
    availability: row.availability,
    path: sourcePath?.path ?? null,
    pathKind: sourcePath?.pathKind ?? null,
    createdAt: row.createdAt,
    updatedAt: updatedAt ?? row.updatedAt,
  };
}
