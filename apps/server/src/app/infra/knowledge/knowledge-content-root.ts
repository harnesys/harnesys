import { existsSync } from 'node:fs';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  LegacyLayoutUnsupportedException,
  SourceMaterializationAbsentException,
  SourceMaterializationFailedException,
  SourcePathMissingException,
} from '../../domain/source/source.error.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { resolveContentRoot as resolveExistingContentRoot } from '../content/content-root.ts';

export async function resolveKnowledgeContentRoot(
  machine: MachineConfigPort,
  materializations: SourceMaterializationPort,
  orgId: string,
  sourceId: string,
): Promise<string> {
  const hostId = machine.get().id;
  const materialization = await materializations.find(orgId, sourceId, hostId);
  if (materialization === null) {
    throw new SourceMaterializationAbsentException(sourceId, hostId);
  }
  if (materialization.layoutVersion !== 2) {
    throw new LegacyLayoutUnsupportedException(`source ${sourceId} on host ${hostId}`);
  }
  if (materialization.state === 'failed') {
    throw new SourceMaterializationFailedException(
      sourceId,
      hostId,
      materialization.lastError ?? 'materialization failed',
    );
  }
  if (materialization.state !== 'ready') {
    throw new SourceMaterializationAbsentException(sourceId, hostId);
  }
  if (materialization.localPath === null || materialization.localPath.length === 0) {
    throw new SourcePathMissingException(materialization.localPath ?? '');
  }
  if (!existsSync(materialization.localPath)) {
    throw new SourcePathMissingException(materialization.localPath);
  }
  return resolveExistingContentRoot(materialization.localPath);
}
