import { Injectable } from '@harnesys/brix';
import {
  BOARD_PRESET_FORMAT_VERSION,
  BOARD_PRESET_KIND,
  type BoardPresetBody,
  BoardPresetExportSchema,
} from '@harnesys/contracts';
import {
  presetSlugOfId,
  serializeAgentPresetArchive,
} from '../../domain/presets/agent-preset-format.ts';
import { PresetNotFoundException } from '../../domain/presets/preset.error.ts';
import { PresetLibraryPort } from '../../domain/presets/preset-library.port.ts';
import { type PresetPathInput, parsePresetPath } from './preset-path.ts';

export interface ExportedPreset {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}

@Injectable()
export class ExportPresetUseCase {
  constructor(private readonly library: PresetLibraryPort) {}

  async execute(input: PresetPathInput): Promise<ExportedPreset> {
    const path = parsePresetPath(input);
    const record = await this.library.findById(path.kind, path.id);
    if (record === null) {
      throw new PresetNotFoundException(path.id);
    }
    const slug = presetSlugOfId(record.id);
    if (record.kind === 'agent') {
      return {
        fileName: `${slug}.agent-preset.zip`,
        contentType: 'application/zip',
        bytes: serializeAgentPresetArchive(record),
      };
    }
    const document = BoardPresetExportSchema.parse({
      formatVersion: BOARD_PRESET_FORMAT_VERSION,
      kind: BOARD_PRESET_KIND,
      id: record.id,
      version: record.version,
      name: record.name,
      ...(record.description !== null ? { description: record.description } : {}),
      ...(record.author !== null ? { author: record.author } : {}),
      tags: record.tags,
      body: record.body as BoardPresetBody,
    });
    return {
      fileName: `${slug}.board-preset.json`,
      contentType: 'application/json',
      bytes: new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`),
    };
  }
}
