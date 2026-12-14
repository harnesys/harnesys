import { Injectable } from '@harnesys/brix';
import type {
  CatalogItem,
  EnvelopePreset,
  PresetEnvelope,
  TeamPresetBody,
} from '@harnesys/contracts';
import {
  PresetConflictException,
  PresetValidationException,
} from '../../domain/presets/preset.error.ts';
import { duplicateEnvelopeIds } from '../../domain/presets/preset-envelope.ts';
import { PresetLibraryPort } from '../../domain/presets/preset-library.port.ts';
import { toCatalogItem } from '../../domain/presets/preset-view.ts';
import { ownerOf } from './preset-path.ts';
import { comparePresetVersions } from './preset-versioning.ts';
import { validateTeamBody } from './save-preset.use-case.ts';
import { validateBoardPresetBody } from './validate-board-preset.ts';

export interface ImportPresetsRequest {
  envelope: PresetEnvelope;
}

const RESERVED_OWNER = 'harnesys';

@Injectable()
export class ImportPresetsUseCase {
  constructor(private readonly library: PresetLibraryPort) {}

  async execute(request: ImportPresetsRequest): Promise<{ items: CatalogItem[] }> {
    const { envelope } = request;
    const duplicates = duplicateEnvelopeIds(envelope);
    if (duplicates.length > 0) {
      throw new PresetValidationException(
        `duplicate preset ids in envelope: ${duplicates.join(', ')}`,
        duplicates,
      );
    }
    await this.assertImportable(envelope);
    const items: CatalogItem[] = [];
    for (const preset of envelope.presets) {
      const existing = await this.library.findAnyById(preset.id);
      const record = await this.library.save({
        id: preset.id,
        kind: preset.kind,
        origin: 'user',
        version: preset.version,
        name: preset.name,
        description: preset.description ?? null,
        author: existing?.author ?? manifestAuthor(envelope, preset.id),
        installedFrom: 'file',
        tags: preset.tags ?? [],
        body: preset.body,
      });
      items.push(toCatalogItem(record));
    }
    return { items };
  }

  private async assertImportable(envelope: PresetEnvelope): Promise<void> {
    const storedAgentRefs = await this.storedAgentRefs(envelope);
    for (const preset of envelope.presets) {
      await this.assertImportablePreset(preset, envelope, storedAgentRefs);
    }
  }

  private async storedAgentRefs(envelope: PresetEnvelope): Promise<Set<string>> {
    const refs = new Set<string>();
    for (const preset of envelope.presets) {
      if (preset.kind === 'team') {
        for (const role of (preset.body as TeamPresetBody).roles) {
          refs.add(role.agentRef);
        }
      }
    }
    const stored = new Set<string>();
    for (const ref of refs) {
      if ((await this.library.findById('agent', ref)) !== null) {
        stored.add(ref);
      }
    }
    return stored;
  }

  private async assertImportablePreset(
    preset: EnvelopePreset,
    envelope: PresetEnvelope,
    storedAgentRefs: Set<string>,
  ): Promise<void> {
    if (ownerOf(preset.id) === RESERVED_OWNER) {
      throw new PresetValidationException(
        `the harnesys namespace is reserved for system presets: ${preset.id}`,
        { id: preset.id },
      );
    }
    const existing = await this.library.findAnyById(preset.id);
    if (existing !== null && existing.kind !== preset.kind) {
      throw new PresetConflictException(`preset id is taken by another kind: ${preset.id}`, {
        id: preset.id,
      });
    }
    if (existing !== null && comparePresetVersions(existing.version, preset.version) > 0) {
      throw new PresetConflictException(
        `preset version is older than the stored one: ${preset.version} < ${existing.version}`,
        { id: preset.id, current: existing.version, incoming: preset.version },
      );
    }
    if (preset.kind === 'team') {
      validateTeamBody(preset.body, (ref) => this.agentExists(ref, envelope, storedAgentRefs));
    } else if (preset.kind === 'board') {
      validateBoardPresetBody(preset.body);
    }
  }

  private agentExists(
    ref: string,
    envelope: PresetEnvelope,
    storedAgentRefs: Set<string>,
  ): boolean {
    if (storedAgentRefs.has(ref)) {
      return true;
    }
    return envelope.presets.some((preset) => preset.kind === 'agent' && preset.id === ref);
  }
}

function manifestAuthor(envelope: PresetEnvelope, id: string): string | null {
  if (envelope.manifest.id !== id) {
    return null;
  }
  return envelope.manifest.author?.name ?? null;
}
