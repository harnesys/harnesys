import { createHash } from 'node:crypto';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { SkillDocument, SkillSummary } from '../domain/skill.ts';
import type { RuntimePromptPrimaryKind } from '../ports/runtime-prompt.ts';
import type { ContextEventKind } from '../ports/session-event-types.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import type { LlmNote } from './llm-notes.ts';
import {
  formatClearedDeferredToolsContext,
  formatClearedModeContext,
  formatClearedRecommendedContext,
  formatModeDirective,
  formatRecommendedSkills,
} from './mode-directive.ts';
import { formatDeferredSummary, resolveProgressiveTools } from './tools/exposure.ts';

export type { ContextEventKind } from '../ports/session-event-types.ts';

export interface ContextSnapshot {
  kind: ContextEventKind;
  text: string;
  hash: string;
}

export interface ContextNoteSnapshot {
  kind: ContextEventKind;
  notes: readonly LlmNote[];
}

export interface ContextEventChange {
  kind: ContextEventKind;
  text: string;
  hash: string;
  supersedes: boolean;
}

export interface ContextEventMessage {
  role: 'user';
  content: string;
  kind: 'context';
  contextKind: ContextEventKind;
  contextHash: string;
  contextSupersedes?: true;
}

const SUPERSEDES_LABEL: Record<ContextEventKind, string> = {
  working_directory: 'Supersedes earlier working directory context.',
  mode_directive: 'Supersedes earlier mode context.',
  recommended_skills: 'Supersedes earlier recommended skills context.',
  deferred_tools: 'Supersedes earlier deferred tools context.',
  team: 'Supersedes earlier team context.',
  memory_semantic: 'Supersedes earlier memory context.',
  memory_pin: 'Supersedes earlier pinned rules context.',
  message_feedback: 'Supersedes earlier message feedback context.',
  capabilities: 'Supersedes earlier unavailable capabilities context.',
  channel: 'Supersedes earlier channel context.',
  hooks: 'Supersedes earlier hook context.',
  budget_policy: 'Supersedes earlier budget policy context.',
};

export function hashContext(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export function isContextMessage(value: unknown): value is ContextEventMessage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  return rec.kind === 'context' && typeof rec.contextKind === 'string';
}

export function latestContextHashes(messages: readonly unknown[]): Map<ContextEventKind, string> {
  const out = new Map<ContextEventKind, string>();
  for (const message of messages) {
    if (!isContextMessage(message)) {
      continue;
    }
    out.set(message.contextKind, message.contextHash);
  }
  return out;
}

export function contextMessageOf(change: ContextEventChange): ContextEventMessage {
  const body = change.supersedes ? `${SUPERSEDES_LABEL[change.kind]}\n${change.text}` : change.text;
  return {
    role: 'user',
    content: body,
    kind: 'context',
    contextKind: change.kind,
    contextHash: change.hash,
    ...(change.supersedes ? { contextSupersedes: true as const } : {}),
  };
}

function clearedContextNote(tag: string, message: string): string {
  return [`<${tag}>`, message, `</${tag}>`].join('\n');
}

const CLEARED_TEXT: Record<ContextEventKind, string> = {
  working_directory: clearedContextNote(
    'working-directory',
    'No working directory is set for this run.',
  ),
  mode_directive: formatClearedModeContext(),
  recommended_skills: formatClearedRecommendedContext(),
  deferred_tools: formatClearedDeferredToolsContext(),
  team: clearedContextNote('team', 'No team card is available in this context.'),
  memory_semantic: clearedContextNote(
    'memory-semantic',
    'No semantic memory facts are currently projected.',
  ),
  memory_pin: clearedContextNote('memory-pin', 'No pinned rules are currently projected.'),
  message_feedback: clearedContextNote(
    'message-feedback',
    'No message feedback is currently projected.',
  ),
  capabilities: clearedContextNote('capabilities', 'No tools are unavailable in this run.'),
  channel: clearedContextNote('channel', 'No channel facts are available in this context.'),
  hooks: clearedContextNote('hooks', 'No hook context is available in this run.'),
  budget_policy: clearedContextNote('budget', 'No run budget policy is set.'),
};

/** Kinds emitted only when there is something to say; going empty emits nothing. */
const ONE_SHOT_CONTEXT_KINDS: ReadonlySet<ContextEventKind> = new Set(['message_feedback']);

export function diffContextSnapshots(
  messages: readonly unknown[],
  snapshots: readonly (ContextSnapshot | undefined)[],
): ContextEventChange[] {
  const latest = latestContextHashes(messages);
  const changes: ContextEventChange[] = [];
  for (const snapshot of snapshots) {
    if (snapshot === undefined) {
      continue;
    }
    const previous = latest.get(snapshot.kind);
    if (previous === snapshot.hash) {
      continue;
    }
    const empty = snapshot.text.length === 0;
    if (empty && (previous === undefined || ONE_SHOT_CONTEXT_KINDS.has(snapshot.kind))) {
      continue;
    }
    changes.push({
      kind: snapshot.kind,
      text: empty ? CLEARED_TEXT[snapshot.kind] : snapshot.text,
      hash: snapshot.hash,
      supersedes: previous !== undefined,
    });
  }
  return changes;
}

function directiveSkillOf(
  summary: SkillSummary,
  doc: SkillDocument,
): {
  name: string;
  origin: string;
  description: string;
  whenToUse?: string;
  files: string[];
  instructions: string;
} {
  return {
    name: summary.name,
    origin: doc.origin ?? summary.origin ?? 'org',
    description: doc.description ?? summary.description,
    ...(doc.whenToUse !== undefined || summary.whenToUse !== undefined
      ? { whenToUse: doc.whenToUse ?? summary.whenToUse }
      : {}),
    files: doc.files ?? [],
    instructions: doc.instructions,
  };
}

async function loadDirectiveSkills(
  registry: SkillRegistry | undefined,
  names: readonly string[],
): Promise<{
  loaded: Array<{
    name: string;
    origin: string;
    description: string;
    whenToUse?: string;
    files: string[];
    instructions: string;
  }>;
  missing: string[];
}> {
  const loaded: Array<{
    name: string;
    origin: string;
    description: string;
    whenToUse?: string;
    files: string[];
    instructions: string;
  }> = [];
  const missing: string[] = [];
  if (registry === undefined) {
    return { loaded, missing: [...names] };
  }
  let summaries: SkillSummary[];
  try {
    summaries = await registry.list();
  } catch {
    return { loaded, missing: [...names] };
  }
  for (const requested of names) {
    const matches = summaries.filter(
      (summary) => summary.name === requested || summary.name.endsWith(`:${requested}`),
    );
    const distinct = [...new Set(matches.map((match) => match.name))];
    if (distinct.length !== 1) {
      missing.push(requested);
      continue;
    }
    const id = distinct[0] ?? requested;
    const summary = matches.find((match) => match.name === id);
    try {
      const doc = (await registry.load(id)) as SkillDocument;
      loaded.push(directiveSkillOf(summary ?? { name: id, description: doc.description }, doc));
    } catch {
      missing.push(requested);
    }
  }
  return { loaded, missing };
}

function formatContextNote(note: LlmNote): string {
  return [`<${note.tag}>`, note.text, `</${note.tag}>`].join('\n');
}

export function contextNoteSnapshot(
  kind: ContextEventKind,
  notes: readonly LlmNote[],
): ContextSnapshot {
  const active = notes.filter((note) => note.text.length > 0);
  const text = active.map(formatContextNote).join('\n');
  const hashInput = active
    .map((note) =>
      note.revision === undefined
        ? formatContextNote(note)
        : `${note.revision}\n${formatContextNote(note)}`,
    )
    .join('\n');
  return {
    kind,
    text,
    hash: hashContext(text.length > 0 ? hashInput : `${kind}:none`),
  };
}

export function formatWorkingDirectoryContext(
  directory: string,
  kind?: RuntimePromptPrimaryKind,
): string {
  if (directory.trim().length === 0) {
    return '';
  }
  const kindSuffix = kind === undefined ? '' : ` (${kind})`;
  return [
    '<working-directory>',
    `You are working inside \`${directory}\`${kindSuffix}. This is the working directory (cwd) of your tools: shell, terminal and file tools start here and resolve relative paths from it, so there is no need to \`cd\` into it.`,
    '</working-directory>',
  ].join('\n');
}

export async function buildContextSnapshots(input: {
  agent: AgentDefinition;
  state: Record<string, unknown>;
  skills?: SkillRegistry;
  skillsEnabled?: boolean;
  toolRegistry: Map<string, ToolDefinition>;
  contextNotes?: readonly ContextNoteSnapshot[];
  workingDirectory?: { path: string; kind?: RuntimePromptPrimaryKind };
}): Promise<ContextSnapshot[]> {
  const { agent, state, skills, toolRegistry } = input;
  const skillsEnabled = input.skillsEnabled !== false;
  const snapshots: ContextSnapshot[] = [];
  const workingDirectoryText = input.workingDirectory
    ? formatWorkingDirectoryContext(input.workingDirectory.path, input.workingDirectory.kind)
    : '';
  snapshots.push({
    kind: 'working_directory',
    text: workingDirectoryText,
    hash: hashContext(
      workingDirectoryText.length > 0 ? workingDirectoryText : 'working-directory:none',
    ),
  });
  const forced = skillsEnabled ? (agent.modeSkills ?? []) : [];
  const modeSkills = await loadDirectiveSkills(skills, forced);
  const modeText = formatModeDirective(
    agent.modePrompt,
    modeSkills.loaded.map((skill) => ({ ...skill })),
  );
  snapshots.push({
    kind: 'mode_directive',
    text: modeText,
    hash: hashContext(modeText.length > 0 ? modeText : 'mode:none'),
  });
  const forcedNames = new Set(agent.modeSkills ?? []);
  const recommendedNames = (agent.skills ?? []).filter((name) => !forcedNames.has(name));
  const recommended = skillsEnabled
    ? await loadDirectiveSkills(skills, recommendedNames)
    : { loaded: [], missing: [] };
  const recommendedText =
    recommended.loaded.length > 0
      ? formatRecommendedSkills(recommended.loaded.map((skill) => ({ ...skill })))
      : '';
  snapshots.push({
    kind: 'recommended_skills',
    text: recommendedText,
    hash: hashContext(recommendedText.length > 0 ? recommendedText : 'recommended:none'),
  });
  const loadedTools = Array.isArray(state.loadedTools)
    ? (state.loadedTools as unknown[]).filter((name): name is string => typeof name === 'string')
    : [];
  const resolved = agent.tools ?? [...toolRegistry.keys()];
  const progressive = resolveProgressiveTools(resolved, toolRegistry, loadedTools);
  const deferredText = formatDeferredSummary(progressive.deferredPending, toolRegistry).replace(
    'not loaded in this run',
    'not loaded at context snapshot',
  );
  snapshots.push({
    kind: 'deferred_tools',
    text: deferredText,
    hash: hashContext(deferredText.length > 0 ? deferredText : 'deferred:none'),
  });
  const contextNotesByKind = new Map<ContextEventKind, LlmNote[]>();
  for (const entry of input.contextNotes ?? []) {
    const notes = contextNotesByKind.get(entry.kind) ?? [];
    notes.push(...entry.notes);
    contextNotesByKind.set(entry.kind, notes);
  }
  for (const [kind, notes] of contextNotesByKind) {
    snapshots.push(contextNoteSnapshot(kind, notes));
  }
  return snapshots;
}
