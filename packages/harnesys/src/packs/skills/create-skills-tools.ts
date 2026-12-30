import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { SkillsPackPorts } from './skills-ports.ts';
import {
  errorMessage,
  hasAction,
  invalidActionError,
  operationsForAction,
  SKILL_ACTIONS,
  SKILL_TIERS,
  type SkillAction,
  type SkillsToolInput,
  sideEffectForAction,
} from './skills-tool-input.ts';
import { runCreate, runDelete, runInstall, runList, runSearch } from './skills-tool-runners.ts';
import { runGet, runHistory, runProposeUpdate, runUpdate } from './skills-update-runners.ts';

export function createSkillsTools(ports: SkillsPackPorts): ToolDefinition[] {
  return [
    tool('skills', {
      group: 'skills',
      description:
        'Manage and discover organization skills by action. ' +
        'action="list" (read) lists visible skills across tiers (personal, org, system, host, sources, plugins) as compact entries: name, origin, installedFrom, updateAvailable; no bodies — use load_skill for full text. Filter with tier (personal|org|system|host|source|plugin) and query (case-insensitive over name and origin), paginate with limit (default 100, max 200) and offset (default 0); returns { skills, count, total, offset, limit, nextOffset? }. ' +
        'action="search" (read, network) searches the public skills.sh registry for query (at least 2 characters); ranked hits with install counts and repository URLs, limit default 10 max 50, trimmed results add `more`, plus optional `degraded`/`hint`; feed a hit into action="install". ' +
        'action="create" (fs.write) creates a skill from name (kebab-case), description, required whenToUse (primary discovery trigger) and markdown instructions; default scope is org, pass scope "personal" to create a skill visible only to the signed-in user who started the run; returns { name, warnings? }. ' +
        'action="get" (read) returns a skill full text: name, description, whenToUse, instructions and supporting files with their content; call it before updating so the new body keeps everything still valid. ' +
        'action="history" (read) returns version history and all update proposals for an org skill by name: versions (version, createdAt, author, source, note, sizes) and proposals (id, status pending|approved|rejected, rationale, author, createdAt, baseVersion, appliedVersion, decidedAt, decidedBy, decidedNote, threadId, changedFields). Use it to see whether a proposal is still pending, was approved/applied, or was rejected with an owner comment. ' +
        'action="update" (fs.write) edits an org skill by name plus any changed fields: description, whenToUse, instructions, files (full supporting file list as [{ path, content }]) and optional note; saves a new version; returns { name, version, warnings? }. ' +
        'action="propose_update" (fs.write) creates a skill update proposal for owner review instead of applying it: name, rationale, and any changed fields (description, whenToUse, instructions, files). The proposal appears in the owner Inbox with a diff; approve applies a new version. Returns { proposalId, skillName, baseVersion }. ' +
        'action="delete" (fs.write) deletes an org-owned skill by name exactly as returned by action="list"; other tiers are refused and the error names the tier (e.g. "skill is managed outside the organization: system"). ' +
        'action="install" (network, fs.write) installs skills into the org from source: a git repository URL or GitHub owner/repo shorthand, optional ref and optional selection: skill (name or full subPath from the candidate list), all: true, or omit both when the repo has one skill; with several candidates and no selection it returns the candidate list instead of installing.',
      operations: ['network', 'fs.write'],
      operationsFor: (input) => operationsForAction((input as SkillsToolInput | undefined)?.action),
      sideEffect: 'write',
      sideEffectFor: (input) => sideEffectForAction((input as SkillsToolInput | undefined)?.action),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...SKILL_ACTIONS],
            description:
              'create = add an org skill; list = list visible skills; get = read one skill full text; history = read versions and proposals for one skill; update = edit an org skill (new version); propose_update = draft an update for owner review; delete = remove an org-owned skill; install = install from a git repo; search = search the skills.sh registry.',
          },
          name: {
            type: 'string',
            description:
              'create: kebab-case skill name, e.g. "release-checklist". get/update/propose_update/delete: skill name exactly as returned by action="list".',
          },
          description: {
            type: 'string',
            description:
              'create: one-sentence description of what the skill does. update/propose_update: replacement description.',
          },
          whenToUse: {
            type: 'string',
            description:
              'create (required): concrete trigger guidance — situations, keywords or task types that should match this skill. update/propose_update: replacement trigger guidance.',
          },
          instructions: {
            type: 'string',
            description:
              'create: markdown body of SKILL.md. update/propose_update: replacement markdown body of SKILL.md.',
          },
          rationale: {
            type: 'string',
            description:
              'propose_update (required): why this change improves the skill, based on the conversation and feedback.',
          },
          files: {
            type: 'array',
            description:
              'update/propose_update: full list of supporting files under the skill directory (relative paths, not SKILL.md). Omit to keep existing supporting files unchanged.',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                content: { type: 'string' },
              },
              required: ['path', 'content'],
            },
          },
          note: {
            type: 'string',
            description: 'update: optional short change note recorded with the new version.',
          },
          scope: {
            type: 'string',
            enum: ['org', 'personal'],
            description:
              'create/update/delete/get: org (default) manages organization skills; personal manages skills visible only to the signed-in user who started the run. Proposals and history are org-only.',
          },
          tier: {
            type: 'string',
            enum: [...SKILL_TIERS],
            description:
              'list: only return skills from this origin tier: personal, org, system, host, source or plugin.',
          },
          query: {
            type: 'string',
            description:
              'list: case-insensitive substring over skill name and origin kind/sourceName/pluginName. search: skills.sh search query, at least 2 characters.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 200,
            description:
              'list: maximum skills to return (default 100, max 200). search: maximum hits to return (default 10, max 50).',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'list: number of matching skills to skip (default 0).',
          },
          source: {
            type: 'string',
            description: 'install: repository URL or GitHub owner/repo shorthand.',
          },
          ref: {
            type: 'string',
            description: 'install: optional branch, tag, or commit.',
          },
          skill: {
            type: 'string',
            description:
              'install: skill from a multi-skill repo — its name or full subPath exactly as listed in the candidate list (e.g. ".agents/skills/market-research"). If several candidates share a name, pass the full subPath of the one you want.',
          },
          all: {
            type: 'boolean',
            description: 'install: install every candidate skill found in the repo.',
          },
        },
        required: ['action'],
      },
      async execute(input, ctx) {
        const parsed = (input ?? {}) as SkillsToolInput;
        try {
          const action = parsed.action;
          if (!hasAction(action)) {
            return { error: invalidActionError(action) };
          }
          const handlers: Record<
            SkillAction,
            (
              input: SkillsToolInput,
              context: { agentId?: string; threadId?: string },
            ) => Promise<unknown>
          > = {
            create: (item, context) => runCreate(ports, item, context),
            list: (item) => runList(ports, item),
            get: (item) => runGet(ports, item),
            history: (item) => runHistory(ports, item),
            update: (item, context) => runUpdate(ports, item, context),
            propose_update: (item, context) => runProposeUpdate(ports, item, context),
            delete: (item) => runDelete(ports, item),
            install: (item, context) => runInstall(ports, item, context),
            search: (item) => runSearch(ports, item),
          };
          return await handlers[action](parsed, ctx);
        } catch (err) {
          return { error: errorMessage(err) };
        }
      },
    }),
  ];
}
