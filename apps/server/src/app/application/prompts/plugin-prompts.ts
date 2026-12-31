import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Prompt } from '@harnesys/contracts';
import type { PluginComponent } from 'harnesys';
import {
  expandPluginVars,
  parseCommandPromptMarkdown,
  substituteUserConfigContent,
} from 'harnesys';
import type { LoadedOrgPlugin } from '../../domain/plugin/plugin-runtime.port.ts';
import { effectivePlugins } from '../plugins/effective-plugins.ts';
import { derivePromptSummary } from './prompt-summary.ts';

const CLAUDE_SKILL_DIR_VAR = '$' + '{CLAUDE_SKILL_DIR}';

export function buildPluginPrompts(
  entries: readonly LoadedOrgPlugin[],
  enabledPlugins: Record<string, boolean> | undefined,
): Prompt[] {
  const prompts: Prompt[] = [];
  const seen = new Set<string>();
  for (const entry of effectivePlugins(entries, enabledPlugins)) {
    for (const component of entry.ir.components) {
      const prompt = pluginPromptOf(entry, component, seen);
      if (prompt !== undefined) {
        prompts.push(prompt);
      }
    }
  }
  return prompts;
}

function pluginPromptOf(
  entry: LoadedOrgPlugin,
  component: PluginComponent,
  seen: Set<string>,
): Prompt | undefined {
  if (component.kind !== 'command' || component.status !== 'native') {
    return undefined;
  }
  const spec = component.spec;
  if (!('file' in spec) || !('name' in spec)) {
    return undefined;
  }
  const content = readCommandFile(spec.file);
  if (content === undefined) {
    return undefined;
  }
  const parsed = parseCommandPromptMarkdown(content);
  if (parsed.body.length === 0) {
    return undefined;
  }
  const name = `${entry.record.name}:${spec.name}`;
  if (seen.has(name)) {
    return undefined;
  }
  seen.add(name);
  const transform = (value: string): string => transformCommandText(value, entry, spec.file);
  const description = transform(parsed.body);
  const summary = transform(parsed.description ?? '') || derivePromptSummary(description);
  return {
    id: `plugin:${entry.record.name}:${spec.name}`,
    name,
    description,
    summary,
    skills: [],
    origin: { kind: 'plugin', pluginName: entry.record.name },
    canEdit: false,
    canDelete: false,
  };
}

function readCommandFile(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

function transformCommandText(value: string, entry: LoadedOrgPlugin, file: string): string {
  const expanded = expandPluginVars(value, {
    pluginRoot: entry.record.path,
    pluginData: entry.record.dataPath,
  }).replaceAll(CLAUDE_SKILL_DIR_VAR, dirname(file));
  return substituteUserConfigContent(expanded, entry.userConfig);
}
