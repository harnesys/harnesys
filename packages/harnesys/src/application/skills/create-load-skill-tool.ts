import { createHash } from 'node:crypto';
import type { SkillDocument, SkillSummary } from '../../domain/skill.ts';
import { CONSOLE_LOGGER, type Logger } from '../../ports/logger.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { CapabilityBoundaries } from '../tool-availability.ts';
import { unavailableSkill } from '../tool-availability.ts';

export interface LoadSkillToolOptions {
  /** Full installed registry, used to explain a skill missing from this run's registry. */
  installed?: SkillRegistry;
  /** Why a skill that is not in this run's registry is missing. */
  boundaries?: CapabilityBoundaries;
  /**
   * Names the run is allowed to invoke without asking. Hidden skills
   * (`disable-model-invocation: true`) are only loadable when their canonical id
   * is in this set (mode forced + recommended pinned + requested skills).
   * Undefined preserves legacy access for non-v2 callers.
   */
  sanctioned?: ReadonlySet<string> | (() => ReadonlySet<string>);
  logger?: Logger;
  audit?: (entry: {
    skill: string;
    origin: string;
    version: string;
    runId?: string;
    ok: boolean;
    code?: string;
  }) => void;
}

interface ResolvedEntry {
  summary?: SkillSummary;
  id: string;
}

function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function docVersion(doc: SkillDocument): string {
  return hashText(
    JSON.stringify({
      name: doc.name,
      description: doc.description,
      whenToUse: doc.whenToUse,
      instructions: doc.instructions,
      files: doc.files ?? [],
    }),
  );
}

function errorCodeOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : String(error);
}

function isAmbiguous(error: unknown): boolean {
  return /^ambiguous skill name/i.test(errorCodeOf(error) ?? '');
}

function isUnknown(error: unknown): boolean {
  return /^unknown skill/i.test(errorCodeOf(error) ?? '');
}

async function resolveEntry(
  registry: SkillRegistry,
  requested: string,
): Promise<
  | { ok: true; entry: ResolvedEntry }
  | { ok: false; code: 'AMBIGUOUS_SKILL' | 'NOT_FOUND'; message: string }
> {
  let summaries: SkillSummary[];
  try {
    summaries = await registry.list();
  } catch {
    return { ok: false, code: 'NOT_FOUND', message: `unknown skill: ${requested}` };
  }
  const matches = summaries.filter(
    (summary) => summary.name === requested || summary.name.endsWith(`:${requested}`),
  );
  const distinct = [...new Set(matches.map((match) => match.name))].sort();
  if (distinct.length > 1) {
    return {
      ok: false,
      code: 'AMBIGUOUS_SKILL',
      message: `ambiguous skill name: ${requested} matches ${distinct.join(', ')}`,
    };
  }
  const id = distinct[0];
  if (id === undefined) {
    return { ok: false, code: 'NOT_FOUND', message: `unknown skill: ${requested}` };
  }
  return { ok: true, entry: { summary: matches.find((m) => m.name === id), id } };
}

function sanctionedSetOf(
  option: ReadonlySet<string> | (() => ReadonlySet<string>) | undefined,
): ReadonlySet<string> | undefined {
  if (option === undefined) {
    return undefined;
  }
  return typeof option === 'function' ? option() : option;
}

function isSanctioned(
  set: ReadonlySet<string> | undefined,
  requested: string,
  id: string,
  doc: SkillDocument,
): boolean {
  if (set === undefined) {
    return true;
  }
  if (set.has(requested) || set.has(id) || set.has(doc.name)) {
    return true;
  }
  // Allow a sanctioned short name to match a qualified plugin/source id.
  for (const name of set) {
    if (id.endsWith(`:${name}`) || id === name) {
      return true;
    }
  }
  return false;
}

export function createLoadSkillTool(
  registry: SkillRegistry,
  options?: LoadSkillToolOptions,
): ToolDefinition {
  const pinnedDocs = new Map<string, string>();
  const pinnedFiles = new Map<string, string>();
  const logger = options?.logger ?? CONSOLE_LOGGER;
  const audit = (entry: {
    skill: string;
    origin: string;
    version: string;
    runId?: string;
    ok: boolean;
    code?: string;
  }): void => {
    options?.audit?.(entry);
    logger.info('[skills] load_skill', entry);
  };
  const toolDef = tool('load_skill', {
    group: 'skills',
    description:
      'Load full skill instructions by name from the live skill registry. ' +
      '{name} returns the instructions plus skill metadata and supporting-file list; ' +
      '{name, file} reads one supporting file from that list (relative path from the skill directory).',
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: { name: { type: 'string' }, file: { type: 'string' } },
      required: ['name'],
    },
    async execute(input, ctx) {
      const { name, file } = input as {
        name: string;
        file?: string;
      };
      try {
        await registry.reload();
      } catch {}
      const resolveFailure = async (error: unknown) => {
        if (isAmbiguous(error)) {
          return {
            error: true,
            code: 'AMBIGUOUS_SKILL',
            message: errorCodeOf(error),
          };
        }
        const installed = options?.installed;
        if (installed !== undefined && isUnknown(error)) {
          try {
            await installed.reload();
          } catch {}
          const installedEntries = await resolveEntry(installed, name);
          if (installedEntries.ok) {
            return {
              error: true,
              code: 'NOT_FOUND',
              message: `skill "${name}" is not available in this run; call skills_list`,
            };
          }
        }
        const unavailable = unavailableSkill(name, options?.boundaries);
        if (unavailable !== null) {
          const sourceDisconnected =
            unavailable.code === 'SKILL_RUNTIME_UNAVAILABLE' || /source/i.test(unavailable.message);
          return {
            error: true,
            code: sourceDisconnected ? 'SOURCE_NOT_CONNECTED' : 'NOT_FOUND',
            message: unavailable.message,
          };
        }
        return {
          error: true,
          code: 'NOT_FOUND',
          message: `${errorCodeOf(error)}; call skills_list to see available skills`,
        };
      };

      const resolved = await resolveEntry(registry, name);
      let entryId: string;
      let originHint: string | undefined;
      if (!resolved.ok) {
        if (resolved.code === 'AMBIGUOUS_SKILL') {
          audit({
            skill: name,
            origin: 'unknown',
            version: '',
            ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
            ok: false,
            code: resolved.code,
          });
          return { error: true, code: resolved.code, message: resolved.message };
        }
        entryId = name;
      } else {
        entryId = resolved.entry.id;
        originHint = resolved.entry.summary?.origin;
      }
      let doc: SkillDocument;
      try {
        doc = (await registry.load(entryId)) as SkillDocument;
      } catch (error) {
        return resolveFailure(error);
      }
      return await serve(doc, entryId, file, originHint);

      async function serve(
        doc: SkillDocument,
        id: string,
        file: string | undefined,
        originHint: string | undefined,
      ) {
        const origin = doc.origin ?? originHint ?? 'org';
        const sanctioned = sanctionedSetOf(options?.sanctioned);
        if (doc.disableModelInvocation === true && !isSanctioned(sanctioned, name, id, doc)) {
          audit({
            skill: id,
            origin,
            version: docVersion(doc),
            ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
            ok: false,
            code: 'NOT_SANCTIONED',
          });
          return {
            error: true,
            code: 'NOT_SANCTIONED',
            message: `skill "${id}" cannot be invoked by the model in this run; it must be explicitly requested, pinned as recommended, or forced by the active mode`,
          };
        }
        const version = docVersion(doc);
        const pinned = pinnedDocs.get(id);
        if (pinned !== undefined && pinned !== version) {
          audit({
            skill: id,
            origin,
            version,
            ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
            ok: false,
            code: 'SKILL_CHANGED',
          });
          return {
            error: true,
            code: 'SKILL_CHANGED',
            message: `skill "${id}" changed during this run; start a new turn to load the updated version`,
          };
        }
        if (pinned === undefined) {
          pinnedDocs.set(id, version);
        }
        if (file === undefined || file === '') {
          audit({
            skill: id,
            origin,
            version,
            ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
            ok: true,
          });
          return {
            name: doc.name,
            description: doc.description,
            ...(doc.whenToUse !== undefined ? { whenToUse: doc.whenToUse } : {}),
            origin,
            instructions: doc.instructions,
            files: doc.files ?? [],
          };
        }
        const manifest = doc.files ?? [];
        if (!manifest.includes(file)) {
          audit({
            skill: id,
            origin,
            version,
            ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
            ok: false,
            code: 'NOT_FOUND',
          });
          return {
            error: true,
            code: 'NOT_FOUND',
            message: `unknown skill file: ${id}/${file}; available files: ${manifest.join(', ') || '(none)'}`,
          };
        }
        try {
          const skillFile = await registry.loadFile(id, file);
          const fileHash = hashText(skillFile.content);
          const fileKey = `${id}:${file}`;
          const pinnedFile = pinnedFiles.get(fileKey);
          if (pinnedFile !== undefined && pinnedFile !== fileHash) {
            audit({
              skill: id,
              origin,
              version,
              ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
              ok: false,
              code: 'SKILL_CHANGED',
            });
            return {
              error: true,
              code: 'SKILL_CHANGED',
              message: `skill file "${id}/${file}" changed during this run; start a new turn to read the updated version`,
            };
          }
          if (pinnedFile === undefined) {
            pinnedFiles.set(fileKey, fileHash);
          }
          audit({
            skill: id,
            origin,
            version,
            ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
            ok: true,
          });
          return { file: skillFile.path, content: skillFile.content };
        } catch (error) {
          return {
            error: true,
            code: 'NOT_FOUND',
            message: errorCodeOf(error),
          };
        }
      }
    },
  });
  return toolDef;
}
