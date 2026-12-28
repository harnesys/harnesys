// biome-ignore-all lint/style/noExcessiveLinesPerFile: driver descriptors and built-in tool catalogs stay together
import type {
  HarnessBuiltinTool,
  HarnessBuiltinToolControl,
  HarnessDriverMode,
  HarnessDriverOptionField,
} from '@harnesys/contracts';
import type { HarnessDriver } from './driver.ts';
import { AcpDriver } from './drivers/acp-driver.ts';

export interface DriverDescriptor {
  supportsEffort: boolean;
  modes?: HarnessDriverMode[];
  options: HarnessDriverOptionField[];
  modelsSupported: boolean;
  modelsUnavailableReason?: string;
  hint?: string;
  builtinToolControl?: HarnessBuiltinToolControl;
  builtinTools?: HarnessBuiltinTool[];
  builtinToolNote?: string;
}

const COMMON_MCP_OPTIONS: HarnessDriverOptionField[] = [
  {
    key: 'mcpToolsMode',
    label: 'Harnesys MCP tools',
    type: 'select',
    description:
      'Choose whether this harness sees the agent effective tools, only the selected list, or no Harnesys MCP tools.',
    choices: [
      {
        value: 'agent',
        label: 'Agent effective tools',
        description: "Expose the tools granted by the agent's capabilities and tools list.",
      },
      {
        value: 'selected',
        label: 'Only selected tools',
        description:
          'Expose only the tools picked below; useful to trim schemas or replace native tools.',
      },
      {
        value: 'none',
        label: 'Disabled (native tools only)',
        description: 'Do not connect the Harnesys MCP server for this harness.',
      },
    ],
    defaultValue: 'agent',
  },
  {
    key: 'mcpTools',
    label: 'MCP tool allowlist',
    type: 'string-list',
    description:
      "Exact Harnesys MCP tool names to expose for this run. Used when Harnesys MCP tools mode is 'Only selected tools'; listing exact names restores named deferred tools.",
    placeholder: 'read_file, write_file',
  },
  {
    key: 'mcpDenyTools',
    label: 'MCP tools to deny',
    type: 'string-list',
    description:
      "Harnesys MCP tool names to hide from this run. Deny wins over the allowlist and the agent's effective tool scope.",
    placeholder: 'shell_exec',
  },
];

const OPENCODE_BUILTINS: HarnessBuiltinTool[] = [
  {
    id: 'read',
    label: 'read',
    description: 'Read files from the workspace.',
    overlaps: ['read_file', 'file_read_image', 'extract_file_text'],
  },
  {
    id: 'edit',
    label: 'edit',
    description: 'Create, edit, write and patch files.',
    overlaps: ['write_file', 'edit_file', 'delete_file', 'move_file'],
  },
  {
    id: 'glob',
    label: 'glob',
    description: 'Find files by glob pattern.',
    overlaps: ['glob', 'list_dir'],
  },
  { id: 'grep', label: 'grep', description: 'Search file contents.', overlaps: ['grep'] },
  {
    id: 'shell',
    label: 'shell',
    description: 'Run shell commands.',
    overlaps: ['shell', 'shell_check', 'terminal'],
  },
  {
    id: 'subagent',
    label: 'subagent',
    description: 'Delegate work to subagents.',
    overlaps: ['agents_spawn'],
  },
  { id: 'skill', label: 'skill', description: 'Load OpenCode skills.' },
  {
    id: 'question',
    label: 'question',
    description: 'Ask the human a question.',
    overlaps: ['ask_user'],
  },
  { id: 'webfetch', label: 'webfetch', description: 'Fetch a URL.', overlaps: ['fetch'] },
  { id: 'websearch', label: 'websearch', description: 'Search the web.', overlaps: ['web_search'] },
  { id: 'generate_image', label: 'generate_image', description: 'Generate images.' },
  {
    id: 'external_directory',
    label: 'external_directory',
    description: 'Access directories outside the workspace.',
  },
  {
    id: 'execute',
    label: 'execute',
    description: 'Code Mode tool execution.',
  },
];

const CLAUDE_BUILTINS: HarnessBuiltinTool[] = [
  {
    id: 'Bash',
    label: 'Bash',
    description: 'Run shell commands.',
    overlaps: ['shell', 'shell_check', 'terminal'],
  },
  {
    id: 'BashOutput',
    label: 'BashOutput',
    description: 'Read background shell output.',
    overlaps: ['terminal'],
  },
  {
    id: 'KillShell',
    label: 'KillShell',
    description: 'Stop a background shell.',
    overlaps: ['terminal'],
  },
  {
    id: 'Read',
    label: 'Read',
    description: 'Read files.',
    overlaps: ['read_file', 'file_read_image', 'extract_file_text'],
  },
  {
    id: 'Write',
    label: 'Write',
    description: 'Write files.',
    overlaps: ['write_file', 'edit_file'],
  },
  { id: 'Edit', label: 'Edit', description: 'Edit files.', overlaps: ['edit_file', 'write_file'] },
  {
    id: 'MultiEdit',
    label: 'MultiEdit',
    description: 'Apply multiple file edits.',
    overlaps: ['edit_file', 'write_file'],
  },
  {
    id: 'NotebookEdit',
    label: 'NotebookEdit',
    description: 'Edit notebooks.',
    overlaps: ['write_file', 'edit_file'],
  },
  {
    id: 'Glob',
    label: 'Glob',
    description: 'Find files by pattern.',
    overlaps: ['glob', 'list_dir'],
  },
  { id: 'Grep', label: 'Grep', description: 'Search file contents.', overlaps: ['grep'] },
  { id: 'WebFetch', label: 'WebFetch', description: 'Fetch a URL.', overlaps: ['fetch'] },
  { id: 'WebSearch', label: 'WebSearch', description: 'Search the web.', overlaps: ['web_search'] },
  { id: 'Task', label: 'Task', description: 'Spawn a subagent.', overlaps: ['agents_spawn'] },
  {
    id: 'AskUserQuestion',
    label: 'AskUserQuestion',
    description: 'Ask the human a question.',
    overlaps: ['ask_user'],
  },
  { id: 'TodoWrite', label: 'TodoWrite', description: 'Manage the todo list.' },
  { id: 'Skill', label: 'Skill', description: 'Load Claude skills.' },
];

const CODEX_BUILTINS: HarnessBuiltinTool[] = [
  {
    id: 'web_search',
    label: 'Web search',
    description: 'Native Responses web search tool; can be disabled in Codex config.',
    overlaps: ['web_search', 'fetch'],
    toggleable: true,
  },
  {
    id: 'shell',
    label: 'Shell / command execution',
    description: 'Native command execution; Codex does not expose a config switch to disable it.',
    overlaps: ['shell', 'shell_check', 'terminal'],
    toggleable: false,
  },
  {
    id: 'apply_patch',
    label: 'apply_patch',
    description: 'Native file patching; Codex does not expose a config switch to disable it.',
    overlaps: ['write_file', 'edit_file', 'delete_file', 'move_file'],
    toggleable: false,
  },
  {
    id: 'view_image',
    label: 'view_image',
    description: 'Native image viewing; Codex does not expose a config switch to disable it.',
    overlaps: ['file_read_image'],
    toggleable: false,
  },
];
const OPENCODE_DESCRIPTOR: DriverDescriptor = {
  supportsEffort: true,
  modes: [
    {
      id: 'build',
      label: 'Build',
      description: 'Default agent that can edit files and run tools.',
    },
    {
      id: 'plan',
      label: 'Plan',
      description: 'Read-only agent for exploring the codebase and planning changes.',
    },
  ],
  options: COMMON_MCP_OPTIONS,
  modelsSupported: true,
  hint: 'Choose an OpenCode model and reasoning effort.',
  builtinToolControl: 'full',
  builtinTools: OPENCODE_BUILTINS,
  builtinToolNote:
    'OpenCode permissions are set per session. Selecting or disabling built-ins keeps Harnesys MCP tools available.',
};

const CLAUDE_MODES: HarnessDriverMode[] = [
  {
    id: 'manual',
    label: 'Manual',
    description: 'Ask before each tool or edit action.',
  },
  {
    id: 'acceptEdits',
    label: 'Accept edits',
    description: 'Automatically accept file edits while other tools may still ask.',
  },
  {
    id: 'auto',
    label: 'Auto',
    description: 'Let Claude Code choose when to ask based on the action.',
  },
  {
    id: 'dontAsk',
    label: "Don't ask",
    description: 'Run without interactive permission prompts; disallowed actions fail.',
  },
  {
    id: 'bypassPermissions',
    label: 'Bypass permissions',
    description: 'Skip permission checks entirely. Use only in a trusted sandbox.',
  },
  {
    id: 'plan',
    label: 'Plan',
    description: 'Plan changes without editing files.',
  },
];

const CLAUDE_OPTIONS: HarnessDriverOptionField[] = [
  {
    key: 'allowedTools',
    label: 'Allowed tools',
    type: 'string-list',
    description: 'Tool names that may run without permission prompts.',
    placeholder: 'Bash(git status), Read',
  },
  {
    key: 'disallowedTools',
    label: 'Disallowed tools',
    type: 'string-list',
    description: 'Tool names that are denied for this agent.',
    placeholder: 'Write, Edit',
  },
  {
    key: 'fallbackModel',
    label: 'Fallback model',
    type: 'text',
    description: 'Model or comma-separated models to try when the primary model is unavailable.',
    placeholder: 'sonnet',
  },
  {
    key: 'bare',
    label: 'Bare mode',
    type: 'boolean',
    description: 'Skip hooks, plugins, memory and CLAUDE.md discovery for minimal startup.',
    defaultValue: false,
  },
  {
    key: 'addDirs',
    label: 'Additional directories',
    type: 'string-list',
    description: 'Extra directories Claude may read or edit.',
    placeholder: '/path/to/repo',
  },
];

const CLAUDE_DESCRIPTOR: DriverDescriptor = {
  supportsEffort: true,
  modes: CLAUDE_MODES,
  options: [...CLAUDE_OPTIONS, ...COMMON_MCP_OPTIONS],
  modelsSupported: true,
  hint: 'Claude models report their own effort levels; mode maps to --permission-mode.',
  builtinToolControl: 'full',
  builtinTools: CLAUDE_BUILTINS,
  builtinToolNote:
    'Claude built-ins map to --tools; MCP tools stay available when built-ins are disabled or narrowed.',
};

const CODEX_OPTIONS: HarnessDriverOptionField[] = [
  {
    key: 'approvalPolicy',
    label: 'Approval policy',
    type: 'select',
    description: 'When Codex asks for approval before executing commands.',
    choices: [
      {
        value: 'on-request',
        label: 'On request',
        description: 'The model decides when to request approval.',
      },
      {
        value: 'untrusted',
        label: 'Untrusted',
        description: 'Ask for approval before untrusted commands or edits.',
      },
      {
        value: 'never',
        label: 'Never',
        description: 'Never ask for approval; failures are returned to the model.',
      },
    ],
    defaultValue: 'on-request',
  },
  {
    key: 'sandbox',
    label: 'Sandbox',
    type: 'select',
    description: 'Filesystem and command sandbox policy for Codex turns.',
    choices: [
      {
        value: 'workspace-write',
        label: 'Workspace write',
        description: 'Allow writes in the workspace while protecting the rest of the system.',
      },
      {
        value: 'read-only',
        label: 'Read only',
        description: 'Allow reading files but block writes and commands that change files.',
      },
      {
        value: 'danger-full-access',
        label: 'Full access',
        description: 'Disable sandbox protections. Use only in a trusted environment.',
      },
    ],
    defaultValue: 'workspace-write',
  },
];

const CODEX_DESCRIPTOR: DriverDescriptor = {
  supportsEffort: true,
  options: [...CODEX_OPTIONS, ...COMMON_MCP_OPTIONS],
  modelsSupported: true,
  hint: 'Effort is sent on each turn; approval policy and sandbox apply to the Codex thread.',
  builtinToolControl: 'partial',
  builtinTools: CODEX_BUILTINS,
  builtinToolNote:
    'Codex can disable web_search via config. Native shell, apply_patch and view_image stay on; exclude overlapping Harnesys tools in the MCP allowlist to avoid duplicates.',
};

const ACP_OPTIONS: HarnessDriverOptionField[] = [
  {
    key: 'command',
    label: 'Launch command',
    type: 'text',
    description: 'Command line used to launch the ACP agent process.',
    placeholder: 'opencode acp',
    defaultValue: 'opencode acp',
  },
];

const ACP_DESCRIPTOR: DriverDescriptor = {
  supportsEffort: false,
  options: [...ACP_OPTIONS, ...COMMON_MCP_OPTIONS],
  modelsSupported: false,
  modelsUnavailableReason:
    'ACP agents do not expose a standard model catalog; enter a model id manually.',
  hint: 'Works with any Agent Client Protocol compatible agent.',
  builtinToolControl: 'none',
  builtinToolNote:
    'ACP agents own their built-in tools and do not expose a standard switch. Use the Harnesys MCP allowlist to avoid duplicate tools.',
};

export function driverDescriptorFor(driver: HarnessDriver): DriverDescriptor {
  if (driver instanceof AcpDriver || driver.id === 'acp') {
    return ACP_DESCRIPTOR;
  }
  if (driver.id === 'opencode') {
    return OPENCODE_DESCRIPTOR;
  }
  if (driver.id === 'claude') {
    return CLAUDE_DESCRIPTOR;
  }
  if (driver.id === 'codex') {
    return CODEX_DESCRIPTOR;
  }
  return {
    supportsEffort: false,
    options: COMMON_MCP_OPTIONS,
    modelsSupported: driver.listModels !== undefined,
    ...(driver.listModels === undefined
      ? { modelsUnavailableReason: `${driver.label} does not expose a model catalog.` }
      : {}),
    builtinToolControl: 'none',
    builtinToolNote: 'This driver does not expose native tool controls.',
  };
}
