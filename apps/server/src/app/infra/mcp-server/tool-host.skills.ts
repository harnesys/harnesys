import type { SkillDocument, SkillRegistry, SkillSummary } from 'harnesys';
import type { McpSkillDescriptor, McpSkillResource } from './tool-host.types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mimeTypeOf(relPath: string | undefined): string {
  if (relPath === undefined) {
    return 'text/markdown';
  }
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return 'text/markdown';
  }
  if (lower.endsWith('.json')) {
    return 'application/json';
  }
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) {
    return 'text/yaml';
  }
  return 'text/plain';
}

export async function listRegistrySkills(
  registry: SkillRegistry | undefined,
): Promise<McpSkillDescriptor[]> {
  if (registry === undefined) {
    return [];
  }
  let summaries: SkillSummary[];
  try {
    summaries = await registry.list();
  } catch {
    return [];
  }
  return summaries
    .filter((summary) => summary.disableModelInvocation !== true)
    .map((summary) => ({
      id: summary.name,
      name: summary.name,
      description: summary.description,
      ...(summary.whenToUse === undefined ? {} : { whenToUse: summary.whenToUse }),
      ...(summary.origin === undefined ? {} : { origin: summary.origin }),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function documentContent(doc: SkillDocument): string {
  const parts = [doc.instructions.trim()];
  const files = doc.files ?? [];
  if (files.length > 0) {
    parts.push('', `Files: ${files.join(', ')}`);
  }
  return parts.join('\n').trim();
}

function contentFromLoaded(id: string, loaded: unknown): string | null {
  if (typeof loaded === 'string') {
    return loaded;
  }
  if (!isRecord(loaded)) {
    return null;
  }
  if (loaded.disableModelInvocation === true) {
    return null;
  }
  if (typeof loaded.instructions === 'string') {
    const doc: SkillDocument = {
      name: typeof loaded.name === 'string' ? loaded.name : id,
      description: typeof loaded.description === 'string' ? loaded.description : '',
      instructions: loaded.instructions,
      ...(typeof loaded.whenToUse === 'string' ? { whenToUse: loaded.whenToUse } : {}),
      ...(Array.isArray(loaded.files)
        ? {
            files: loaded.files.filter((entry): entry is string => typeof entry === 'string'),
          }
        : {}),
    };
    return documentContent(doc);
  }
  return null;
}

export async function readRegistrySkill(
  registry: SkillRegistry | undefined,
  id: string,
  relPath?: string,
): Promise<McpSkillResource | null> {
  if (registry === undefined || id.trim().length === 0) {
    return null;
  }
  try {
    if (relPath !== undefined && relPath.trim().length > 0) {
      const file = await registry.loadFile(id, relPath);
      return {
        id,
        path: file.path || relPath,
        content: file.content,
        mimeType: mimeTypeOf(relPath),
      };
    }
    const loaded = await registry.load(id);
    const content = contentFromLoaded(id, loaded);
    if (content === null) {
      return null;
    }
    return { id, content, mimeType: 'text/markdown' };
  } catch {
    return null;
  }
}
