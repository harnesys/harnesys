import {
  AGENT_PRESET_FORMAT_VERSION,
  AGENT_PRESET_KIND,
  AGENT_PRESET_MAX_ARCHIVE_BYTES,
  AGENT_PRESET_MAX_BYTES,
  AGENT_PRESET_MAX_SKILL_FILES,
  type AgentBundleSkill,
  type AgentBundleSkillFile,
  type AgentPresetBody,
  AgentPresetBodySchema,
  type AgentPresetManifest,
  AgentPresetManifestSchema,
  type AgentPresetSkillMeta,
  PRESET_SLUG_PATTERN,
} from '@harnesys/contracts';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { PresetValidationException } from './preset.error.ts';
import type { PresetRecord } from './preset-library.port.ts';

const SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_ARCHIVE_ENTRIES = 1000;

export interface ParsedAgentPreset {
  slug: string;
  version: string;
  name: string;
  description: string | null;
  author: string | null;
  tags: string[];
  body: AgentPresetBody;
}

export interface ParsedAgentPresetArchive extends ParsedAgentPreset {
  manifest: AgentPresetManifest;
}

export function presetSlugOfId(id: string): string {
  const separator = id.indexOf('/');
  return separator === -1 ? id : id.slice(separator + 1);
}

export function agentPresetManifestOf(record: PresetRecord): AgentPresetManifest {
  if (record.kind !== 'agent') {
    throw new PresetValidationException('only agent presets can be exported as archives', {
      id: record.id,
      kind: record.kind,
    });
  }
  const body = AgentPresetBodySchema.parse(record.body);
  const slug = presetSlugOfId(record.id);
  assertSlug(slug);
  return AgentPresetManifestSchema.parse({
    formatVersion: AGENT_PRESET_FORMAT_VERSION,
    kind: AGENT_PRESET_KIND,
    slug,
    version: record.version,
    ...(record.description !== null ? { description: record.description } : {}),
    ...(record.author !== null ? { author: record.author } : {}),
    tags: record.tags,
    exportedAt: new Date().toISOString(),
    agent: body.agent,
    skills: body.skills.map(skillMetaOf),
    mcpServers: body.mcpServers,
  });
}

export function serializeAgentPresetArchive(record: PresetRecord): Uint8Array {
  const manifest = agentPresetManifestOf(record);
  const body = AgentPresetBodySchema.parse(record.body);
  assertAgentPresetSize(body);
  const root = manifest.slug;
  const entries: Record<string, Uint8Array> = {};
  entries[`${root}/preset.json`] = strToU8(`${JSON.stringify(manifest, null, 2)}\n`);
  for (const skill of body.skills) {
    assertSkillName(skill.name);
    for (const file of skill.files) {
      entries[`${root}/skills/${skill.name}/${file.path}`] = strToU8(file.content);
    }
  }
  return zipSync(entries, { level: 6 });
}

export function parseAgentPresetArchive(bytes: Uint8Array): ParsedAgentPresetArchive {
  if (bytes.byteLength > AGENT_PRESET_MAX_ARCHIVE_BYTES) {
    throw new PresetValidationException('agent preset archive exceeds the size limit', {
      bytes: bytes.byteLength,
      limit: AGENT_PRESET_MAX_ARCHIVE_BYTES,
    });
  }
  const entries = unzipPresetEntries(bytes);
  const names = Object.keys(entries).filter((name) => !isIgnoredEntry(name));
  const root = singleRootOf(names);
  const manifest = readManifest(entries, root);
  const filesBySkill = collectSkillFiles(entries, names, root, manifest);
  const body = buildAgentPresetBody(manifest, filesBySkill);
  return {
    slug: manifest.slug,
    version: manifest.version,
    name: manifest.agent.name,
    description: manifest.description ?? null,
    author: manifest.author ?? null,
    tags: manifest.tags,
    body,
    manifest,
  };
}

function unzipPresetEntries(bytes: Uint8Array): Record<string, Uint8Array> {
  try {
    let declaredTotal = 0;
    let declaredEntries = 0;
    return unzipSync(bytes, {
      filter: (file) => {
        if (isUnsafeArchivePath(file.name)) {
          throw new Error(`unsafe archive entry: ${file.name}`);
        }
        if (file.name.endsWith('/') || isIgnoredEntry(file.name)) {
          return false;
        }
        declaredEntries += 1;
        if (declaredEntries > MAX_ARCHIVE_ENTRIES) {
          throw new Error(`archive has too many entries: ${declaredEntries}`);
        }
        declaredTotal += file.originalSize;
        if (declaredTotal > AGENT_PRESET_MAX_BYTES) {
          throw new Error('archive decompressed size exceeds the limit');
        }
        return true;
      },
    });
  } catch (error) {
    throw new PresetValidationException(
      'agent preset archive is not a valid zip file',
      error instanceof Error ? error.message : String(error),
    );
  }
}

function readManifest(entries: Record<string, Uint8Array>, root: string): AgentPresetManifest {
  const manifestPath = `${root}/preset.json`;
  const manifestBytes = entries[manifestPath];
  if (manifestBytes === undefined) {
    throw new PresetValidationException(`agent preset archive is missing ${manifestPath}`);
  }
  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(strFromU8(manifestBytes));
  } catch (error) {
    throw new PresetValidationException(
      'agent preset manifest is not valid JSON',
      error instanceof Error ? error.message : String(error),
    );
  }
  const parsed = AgentPresetManifestSchema.safeParse(rawManifest);
  if (!parsed.success) {
    throw new PresetValidationException('agent preset manifest is invalid', parsed.error.issues);
  }
  if (parsed.data.slug !== root) {
    throw new PresetValidationException(
      `agent preset folder "${root}" does not match manifest slug "${parsed.data.slug}"`,
      { folder: root, slug: parsed.data.slug },
    );
  }
  return parsed.data;
}

function collectSkillFiles(
  entries: Record<string, Uint8Array>,
  names: readonly string[],
  root: string,
  manifest: AgentPresetManifest,
): Map<string, AgentBundleSkillFile[]> {
  const filesBySkill = new Map<string, AgentBundleSkillFile[]>();
  const manifestPath = `${root}/preset.json`;
  const skillsPrefix = `${root}/skills/`;
  for (const name of names) {
    if (name === manifestPath) {
      continue;
    }
    if (!name.startsWith(skillsPrefix)) {
      throw new PresetValidationException(`unexpected file in agent preset archive: ${name}`);
    }
    const rest = name.slice(skillsPrefix.length);
    const slash = rest.indexOf('/');
    if (slash <= 0) {
      throw new PresetValidationException(
        `invalid skill file path in agent preset archive: ${name}`,
      );
    }
    const skillName = rest.slice(0, slash);
    if (!SKILL_NAME_PATTERN.test(skillName)) {
      throw new PresetValidationException(
        `invalid skill name in agent preset archive: ${skillName}`,
      );
    }
    if (!manifest.skills.some((skill) => skill.name === skillName)) {
      throw new PresetValidationException(
        `skill files found for "${skillName}" but it is not listed in preset.json skills`,
      );
    }
    const data = entries[name];
    if (data === undefined) {
      continue;
    }
    const files = filesBySkill.get(skillName) ?? [];
    files.push({ path: rest.slice(slash + 1), content: strFromU8(data) });
    filesBySkill.set(skillName, files);
  }
  return filesBySkill;
}

export function buildAgentPresetBody(
  manifest: AgentPresetManifest,
  filesBySkill: ReadonlyMap<string, readonly AgentBundleSkillFile[]>,
): AgentPresetBody {
  const metadataNames = new Set<string>();
  const skills: AgentBundleSkill[] = [];
  for (const meta of manifest.skills) {
    assertSkillName(meta.name);
    if (metadataNames.has(meta.name)) {
      throw new PresetValidationException(`duplicate skill metadata: ${meta.name}`);
    }
    metadataNames.add(meta.name);
    const files = filesBySkill.get(meta.name);
    if (files === undefined || files.length === 0) {
      throw new PresetValidationException(
        `agent preset manifest lists skill "${meta.name}" but no files were found under skills/${meta.name}`,
      );
    }
    skills.push({ ...meta, files: [...files] });
  }
  for (const name of filesBySkill.keys()) {
    if (!metadataNames.has(name)) {
      throw new PresetValidationException(
        `skill files found for "${name}" but it is not listed in preset.json skills`,
      );
    }
  }
  const parsed = AgentPresetBodySchema.safeParse({
    agent: manifest.agent,
    skills,
    mcpServers: manifest.mcpServers,
  });
  if (!parsed.success) {
    throw new PresetValidationException('agent preset body is invalid', parsed.error.issues);
  }
  assertAgentPresetSize(parsed.data);
  return parsed.data;
}

export function skillMetaOf(skill: AgentBundleSkill): AgentPresetSkillMeta {
  return {
    name: skill.name,
    ...(skill.description !== undefined ? { description: skill.description } : {}),
    ...(skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {}),
    ...(skill.sidecar !== undefined ? { sidecar: skill.sidecar } : {}),
  };
}

export function assertAgentPresetSize(body: AgentPresetBody): void {
  const bytes = JSON.stringify(body).length;
  if (bytes > AGENT_PRESET_MAX_BYTES) {
    throw new PresetValidationException('agent preset exceeds the size limit', {
      bytes,
      limit: AGENT_PRESET_MAX_BYTES,
    });
  }
  let totalFiles = 0;
  for (const skill of body.skills) {
    totalFiles += skill.files.length;
  }
  if (totalFiles > AGENT_PRESET_MAX_SKILL_FILES) {
    throw new PresetValidationException('agent preset has too many skill files', {
      files: totalFiles,
      limit: AGENT_PRESET_MAX_SKILL_FILES,
    });
  }
}

export function assertSlug(slug: string): void {
  if (!PRESET_SLUG_PATTERN.test(slug)) {
    throw new PresetValidationException(`invalid preset slug: ${slug}`);
  }
}

function assertSkillName(name: string): void {
  if (!SKILL_NAME_PATTERN.test(name)) {
    throw new PresetValidationException(`invalid skill name in agent preset: ${name}`);
  }
}

function singleRootOf(names: readonly string[]): string {
  const roots = new Set<string>();
  for (const name of names) {
    const slash = name.indexOf('/');
    if (slash <= 0) {
      throw new PresetValidationException(
        `agent preset archive entries must live inside one preset folder: ${name}`,
      );
    }
    roots.add(name.slice(0, slash));
  }
  if (roots.size !== 1) {
    throw new PresetValidationException(
      'agent preset archive must contain exactly one top-level preset folder',
      { folders: [...roots] },
    );
  }
  const root = [...roots][0];
  if (root === undefined) {
    throw new PresetValidationException('agent preset archive is empty');
  }
  assertSlug(root);
  return root;
}

function isUnsafeArchivePath(name: string): boolean {
  if (name.startsWith('/') || name.includes('\\') || name.includes('\0')) {
    return true;
  }
  const drive = name.slice(0, 2);
  if (drive[1] === ':' && /^[a-zA-Z]$/.test(drive[0] ?? '')) {
    return true;
  }
  return name.split(/[\\/]/).some((part) => part === '..');
}

function isIgnoredEntry(name: string): boolean {
  return name.split('/').some((part) => part === '.DS_Store' || part === '__MACOSX');
}
