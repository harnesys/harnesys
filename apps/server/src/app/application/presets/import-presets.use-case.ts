import { Injectable } from '@harnesys/brix';
import {
  type BoardPresetExport,
  BoardPresetExportSchema,
  type CatalogItem,
  PresetSlugSchema,
} from '@harnesys/contracts';
import {
  type ParsedAgentPresetArchive,
  parseAgentPresetArchive,
  presetSlugOfId,
} from '../../domain/presets/agent-preset-format.ts';
import {
  PresetConflictException,
  PresetValidationException,
} from '../../domain/presets/preset.error.ts';
import { PresetLibraryPort } from '../../domain/presets/preset-library.port.ts';
import { toCatalogItem } from '../../domain/presets/preset-view.ts';
import { ownerOf } from './preset-path.ts';
import { comparePresetVersions } from './preset-versioning.ts';
import { validateBoardPresetBody } from './validate-board-preset.ts';

export interface ImportPresetsRequest {
  bytes: Uint8Array;
  fileName?: string;
}

const RESERVED_OWNER = 'harnesys';
const LOCAL_OWNER = 'local';

@Injectable()
export class ImportPresetsUseCase {
  constructor(private readonly library: PresetLibraryPort) {}

  async execute(request: ImportPresetsRequest): Promise<{ items: CatalogItem[] }> {
    if (isZipArchive(request.bytes)) {
      return this.importAgentArchive(parseAgentPresetArchive(request.bytes));
    }
    return this.importBoardDocument(parseBoardDocument(request.bytes));
  }

  private async importAgentArchive(parsed: ParsedAgentPresetArchive): Promise<{
    items: CatalogItem[];
  }> {
    const id = `${LOCAL_OWNER}/${parsed.slug}`;
    await this.assertImportable(id, 'agent', parsed.version);
    const existing = await this.library.findAnyById(id);
    const record = await this.library.save({
      id,
      kind: 'agent',
      origin: 'user',
      version: parsed.version,
      name: parsed.name,
      description: parsed.description,
      author: existing?.author ?? parsed.author,
      installedFrom: 'file',
      tags: parsed.tags,
      body: parsed.body,
    });
    return { items: [toCatalogItem(record)] };
  }

  private async importBoardDocument(
    document: BoardPresetExport,
  ): Promise<{ items: CatalogItem[] }> {
    validateBoardPresetBody(document.body);
    const id =
      ownerOf(document.id) === RESERVED_OWNER
        ? `${LOCAL_OWNER}/${presetSlugOfId(document.id)}`
        : document.id;
    await this.assertImportable(id, 'board', document.version);
    const existing = await this.library.findAnyById(id);
    const record = await this.library.save({
      id,
      kind: 'board',
      origin: 'user',
      version: document.version,
      name: document.name,
      description: document.description ?? null,
      author: existing?.author ?? document.author ?? null,
      installedFrom: 'file',
      tags: document.tags,
      body: document.body,
    });
    return { items: [toCatalogItem(record)] };
  }

  private async assertImportable(
    id: string,
    kind: 'agent' | 'board',
    version: string,
  ): Promise<void> {
    const existing = await this.library.findAnyById(id);
    if (existing === null) {
      return;
    }
    if (existing.kind !== kind) {
      throw new PresetConflictException(`preset id is taken by another kind: ${id}`, { id });
    }
    if (existing.origin === 'system') {
      throw new PresetConflictException(`system presets are immutable: ${id}`, { id });
    }
    if (comparePresetVersions(existing.version, version) > 0) {
      throw new PresetConflictException(
        `preset version is older than the stored one: ${version} < ${existing.version}`,
        { id, current: existing.version, incoming: version },
      );
    }
  }
}

function isZipArchive(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function parseBoardDocument(bytes: Uint8Array): BoardPresetExport {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    throw new PresetValidationException(
      'preset file is not a valid agent preset archive or board preset JSON',
      error instanceof Error ? error.message : String(error),
    );
  }
  const parsed = BoardPresetExportSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PresetValidationException('board preset file is invalid', parsed.error.issues);
  }
  return parsed.data;
}

export function localPresetIdForSlug(slug: string): string {
  const parsed = PresetSlugSchema.safeParse(slug);
  if (!parsed.success) {
    throw new PresetValidationException(`invalid preset slug: ${slug}`, parsed.error.issues);
  }
  return `${LOCAL_OWNER}/${parsed.data}`;
}
