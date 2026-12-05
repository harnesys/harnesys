import type { PackCatalogEntry } from '@harnesys/contracts';
import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import {
  explainIndex,
  isToolAllowlistMode,
  packState,
  type ToolAllowlistPack,
  type ToolAllowlistRow,
} from './agent-tool-allowlist';
import { hasGrantedEntry } from './agent-tool-allowlist-loose';
import { type AgentToolsDraft } from './agent-tools-payload';
import {
  CORE_SOURCE,
  overrideOfAssignment,
  type PackAssignmentMap,
  toggleDisabledTool,
} from './draft-overrides';

export function seedToolAllowlist(input: {
  catalog: readonly PackCatalogEntry[];
  capabilities: PackAssignmentMap;
  effective?: readonly string[];
}): string[] {
  const tools: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    if (seen.has(name)) {
      return;
    }
    seen.add(name);
    tools.push(name);
  };
  const coreTools = new Set(
    input.catalog
      .filter((pack) => pack.name === CORE_SOURCE)
      .flatMap((pack) => pack.tools.map((tool) => tool.name)),
  );
  for (const name of input.effective ?? []) {
    if (!coreTools.has(name)) {
      add(name);
    }
  }
  if (input.effective !== undefined) {
    return tools;
  }
  for (const pack of input.catalog) {
    if (pack.name === CORE_SOURCE) {
      continue;
    }
    const state = packState(pack.name, input.capabilities);
    if (!state.granted) {
      continue;
    }
    const disabled = new Set(
      overrideOfAssignment(input.capabilities[pack.name]).disabledTools ?? [],
    );
    for (const tool of pack.tools) {
      if (!disabled.has(tool.name)) {
        add(tool.name);
      }
    }
  }
  return tools;
}

export function materializeInferredGrants(input: {
  catalog: readonly PackCatalogEntry[];
  capabilities: PackAssignmentMap;
  view?: AgentCapabilitiesView;
}): PackAssignmentMap {
  const index = explainIndex(input.view);
  let next: PackAssignmentMap | null = null;
  for (const pack of input.catalog) {
    if (Object.hasOwn(input.capabilities, pack.name)) {
      continue;
    }
    const source = `pack:${pack.name}`;
    const inferred =
      index.registrySources.has(source) || hasGrantedEntry(index.toolEntriesByPack.get(source));
    if (!inferred) {
      continue;
    }
    next = { ...(next ?? input.capabilities), [pack.name]: {} };
  }
  return next ?? input.capabilities;
}

export function toggleToolInAllowlist(
  current: readonly string[],
  name: string,
  enable: boolean,
): string[] {
  if (enable) {
    return current.includes(name) ? [...current] : [...current, name];
  }
  return current.filter((item) => item !== name);
}

export function checkedToolNames(groups: readonly ToolAllowlistPack[]): string[] {
  return groups.flatMap((group) =>
    group.tools.filter((row) => row.checked && !row.exempt).map((row) => row.name),
  );
}

export interface ToolCallableDraft {
  tools: AgentToolsDraft;
  capabilities: PackAssignmentMap;
}

/** Turns one tool on or off for the agent; off always narrows the explicit tool list. */
export function setToolCallable(input: {
  row: ToolAllowlistRow;
  group: string;
  on: boolean;
  tools: AgentToolsDraft;
  capabilities: PackAssignmentMap;
  catalog: readonly PackCatalogEntry[];
  view: AgentCapabilitiesView | undefined;
  checked: readonly string[];
}): ToolCallableDraft {
  const name = input.row.name;
  if (input.on) {
    const capabilities = input.row.overrideDisabled
      ? toggleDisabledTool(input.capabilities, input.group, name, false)
      : input.capabilities;
    const tools = isToolAllowlistMode(input.tools)
      ? toggleToolInAllowlist(input.tools, name, true)
      : input.tools;
    return { capabilities, tools };
  }
  const current = input.tools;
  if (isToolAllowlistMode(current)) {
    return { capabilities: input.capabilities, tools: current.filter((item) => item !== name) };
  }
  const capabilities = materializeInferredGrants({
    catalog: input.catalog,
    capabilities: input.capabilities,
    view: input.view,
  });
  const seeded = seedToolAllowlist({
    catalog: input.catalog,
    capabilities,
    effective: input.checked,
  });
  return { capabilities, tools: seeded.filter((item) => item !== name) };
}
