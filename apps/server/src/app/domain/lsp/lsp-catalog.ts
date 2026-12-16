import type { LspServerRole } from '@harnesys/contracts';

export type LspInstallPlan =
  | { kind: 'npm'; packages: string[] }
  | { kind: 'shell'; command: string; requires: string }
  | { kind: 'manual'; hint: string };

export interface LspCatalogSpec {
  serverId: string;
  label: string;
  description: string;
  role: LspServerRole;
  command: string;
  args?: string[];
  extensionToLanguage: Record<string, string>;
  plan: LspInstallPlan;
}

export const LSP_CATALOG: LspCatalogSpec[] = [
  {
    serverId: 'typescript',
    label: 'TypeScript / JavaScript (typescript-language-server)',
    description: 'Diagnostics, hover, references for TS and JS projects.',
    role: 'intelligence',
    command: 'typescript-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.ts': 'typescript',
      '.tsx': 'typescriptreact',
      '.js': 'javascript',
      '.jsx': 'javascriptreact',
    },
    plan: { kind: 'npm', packages: ['typescript-language-server', 'typescript'] },
  },
  {
    serverId: 'typescript-vtsls',
    label: 'TypeScript / JavaScript (Vtsls)',
    description: 'VSCode TypeScript server wrapper with richer hover, navigation and refactorings.',
    role: 'intelligence',
    command: 'vtsls',
    args: ['--stdio'],
    extensionToLanguage: {
      '.ts': 'typescript',
      '.tsx': 'typescriptreact',
      '.js': 'javascript',
      '.jsx': 'javascriptreact',
    },
    plan: { kind: 'npm', packages: ['@vtsls/language-server', 'typescript'] },
  },
  {
    serverId: 'typescript-tsgo',
    label: 'TypeScript / JavaScript (tsgo preview)',
    description: 'Native Go TypeScript 7 language server preview with fast startup and hover.',
    role: 'intelligence',
    command: 'tsgo',
    args: ['--lsp', '--stdio'],
    extensionToLanguage: {
      '.ts': 'typescript',
      '.tsx': 'typescriptreact',
      '.js': 'javascript',
      '.jsx': 'javascriptreact',
    },
    plan: { kind: 'npm', packages: ['@typescript/native-preview'] },
  },
  {
    serverId: 'typescript-deno',
    label: 'TypeScript / JavaScript (Deno)',
    description: 'Deno language server for Deno-style TS and JS resolution, hover and diagnostics.',
    role: 'intelligence',
    command: 'deno',
    args: ['lsp'],
    extensionToLanguage: {
      '.ts': 'typescript',
      '.tsx': 'typescriptreact',
      '.js': 'javascript',
      '.jsx': 'javascriptreact',
    },
    plan: { kind: 'npm', packages: ['deno'] },
  },
  {
    serverId: 'python',
    label: 'Python (Pyright)',
    description: 'Diagnostics and symbols for Python via Pyright.',
    role: 'intelligence',
    command: 'pyright-langserver',
    args: ['--stdio'],
    extensionToLanguage: {
      '.py': 'python',
      '.pyi': 'python',
    },
    plan: { kind: 'npm', packages: ['pyright'] },
  },
  {
    serverId: 'go',
    label: 'Go (gopls)',
    description: 'Diagnostics, hover and navigation for Go.',
    role: 'intelligence',
    command: 'gopls',
    extensionToLanguage: {
      '.go': 'go',
    },
    plan: {
      kind: 'shell',
      command: 'go install golang.org/x/tools/gopls@latest',
      requires: 'go',
    },
  },
  {
    serverId: 'rust',
    label: 'Rust (rust-analyzer)',
    description: 'Diagnostics, hover and navigation for Rust.',
    role: 'intelligence',
    command: 'rust-analyzer',
    extensionToLanguage: {
      '.rs': 'rust',
    },
    plan: {
      kind: 'shell',
      command: 'rustup component add rust-analyzer',
      requires: 'rustup',
    },
  },
  {
    serverId: 'css',
    label: 'CSS',
    description: 'Diagnostics and completions for CSS (vscode-langservers-extracted).',
    role: 'intelligence',
    command: 'vscode-css-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.css': 'css',
    },
    plan: { kind: 'npm', packages: ['vscode-langservers-extracted'] },
  },
  {
    serverId: 'html',
    label: 'HTML',
    description: 'Diagnostics and completions for HTML (vscode-langservers-extracted).',
    role: 'intelligence',
    command: 'vscode-html-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.html': 'html',
    },
    plan: { kind: 'npm', packages: ['vscode-langservers-extracted'] },
  },
  {
    serverId: 'stylelint',
    label: 'CSS (Stylelint)',
    description:
      'Full stylelint diagnostics for CSS/LESS/SCSS, including property values. Requires a stylelint config in the project (.stylelintrc).',
    role: 'lint',
    command: 'stylelint-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.css': 'css',
      '.less': 'less',
      '.scss': 'scss',
    },
    plan: { kind: 'npm', packages: ['@stylelint/language-server', 'stylelint'] },
  },
  {
    serverId: 'markuplint',
    label: 'HTML (Markuplint)',
    description:
      'Real markuplint diagnostics for HTML, including unclosed and misnested tags. Requires a markuplint config for custom rules; default rules apply otherwise.',
    role: 'lint',
    command: 'markuplint-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.html': 'html',
    },
    plan: { kind: 'npm', packages: ['@markuplint/language-server', 'markuplint'] },
  },
  {
    serverId: 'json',
    label: 'JSON',
    description: 'Diagnostics and completions for JSON (vscode-langservers-extracted).',
    role: 'intelligence',
    command: 'vscode-json-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.json': 'json',
    },
    plan: { kind: 'npm', packages: ['vscode-langservers-extracted'] },
  },
  {
    serverId: 'bash',
    label: 'Bash',
    description: 'Diagnostics and symbols for shell scripts.',
    role: 'intelligence',
    command: 'bash-language-server',
    args: ['start'],
    extensionToLanguage: {
      '.sh': 'shellscript',
      '.bash': 'shellscript',
    },
    plan: { kind: 'npm', packages: ['bash-language-server'] },
  },
  {
    serverId: 'yaml',
    label: 'YAML',
    description: 'Diagnostics and schema validation for YAML.',
    role: 'intelligence',
    command: 'yaml-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.yaml': 'yaml',
      '.yml': 'yaml',
    },
    plan: { kind: 'npm', packages: ['yaml-language-server'] },
  },
  {
    serverId: 'basedpyright',
    label: 'Python (BasedPyright)',
    description:
      'Open-source Pyright fork: strict type checking, hover, navigation and references for Python.',
    role: 'intelligence',
    command: 'basedpyright-langserver',
    args: ['--stdio'],
    extensionToLanguage: {
      '.py': 'python',
      '.pyi': 'python',
    },
    plan: {
      kind: 'manual',
      hint: 'Install BasedPyright (pip/uv: basedpyright) so basedpyright-langserver is on PATH',
    },
  },
  {
    serverId: 'java',
    label: 'Java (Eclipse JDT LS)',
    description: 'Diagnostics, hover, navigation and references for Java via Eclipse JDT LS.',
    role: 'intelligence',
    command: 'jdtls',
    extensionToLanguage: {
      '.java': 'java',
    },
    plan: {
      kind: 'manual',
      hint: 'Install a JDK 21+ and Eclipse JDT LS so jdtls is on PATH',
    },
  },
  {
    serverId: 'clangd',
    label: 'C / C++ (clangd)',
    description: 'Diagnostics, hover, navigation and references for C and C++ via clangd.',
    role: 'intelligence',
    command: 'clangd',
    extensionToLanguage: {
      '.c': 'c',
      '.h': 'c',
      '.cc': 'cpp',
      '.cpp': 'cpp',
      '.cxx': 'cpp',
      '.hpp': 'cpp',
      '.hh': 'cpp',
      '.hxx': 'cpp',
    },
    plan: {
      kind: 'manual',
      hint: 'Install LLVM clangd so clangd is on PATH',
    },
  },
  {
    serverId: 'ruff',
    label: 'Python (Ruff)',
    description:
      'Fast Python linter and formatter language server for diagnostics and quick fixes.',
    role: 'lint',
    command: 'ruff',
    args: ['server'],
    extensionToLanguage: {
      '.py': 'python',
      '.pyi': 'python',
    },
    plan: {
      kind: 'manual',
      hint: 'Install Ruff (uv tool install ruff or pipx install ruff) so ruff is on PATH',
    },
  },
  {
    serverId: 'biome',
    label: 'JS / TS (Biome)',
    description: 'Fast linter and formatter language server for JS, TS, JSON and CSS.',
    role: 'lint',
    command: 'biome',
    args: ['lsp-proxy'],
    extensionToLanguage: {
      '.ts': 'typescript',
      '.tsx': 'typescript',
      '.js': 'javascript',
      '.jsx': 'javascript',
      '.json': 'json',
      '.jsonc': 'json',
      '.css': 'css',
    },
    plan: { kind: 'npm', packages: ['@biomejs/biome'] },
  },
  {
    serverId: 'eslint',
    label: 'JS / TS (ESLint)',
    description:
      'ESLint diagnostics for JS/TS using the ESLint library installed in the project (flat config or eslintrc).',
    role: 'lint',
    command: 'vscode-eslint-language-server',
    args: ['--stdio'],
    extensionToLanguage: {
      '.ts': 'typescript',
      '.tsx': 'typescriptreact',
      '.js': 'javascript',
      '.jsx': 'javascriptreact',
      '.mjs': 'javascript',
      '.cjs': 'javascript',
    },
    plan: { kind: 'npm', packages: ['vscode-langservers-extracted'] },
  },
];

const PLAN_BY_COMMAND = new Map<string, LspInstallPlan>(
  LSP_CATALOG.map((entry) => [entry.command, entry.plan]),
);

export function planForCommand(command: string): LspInstallPlan | undefined {
  return PLAN_BY_COMMAND.get(command);
}

export function installDisplay(plan: LspInstallPlan): string {
  if (plan.kind === 'shell') {
    return plan.command;
  }
  if (plan.kind === 'manual') {
    return plan.hint;
  }
  return `npm i -g ${plan.packages.join(' ')}`;
}

export function catalogSpecById(serverId: string): LspCatalogSpec | undefined {
  return LSP_CATALOG.find((entry) => entry.serverId === serverId);
}

export interface LspInstallSpec {
  command: string;
  plan: LspInstallPlan;
}

export function lspInstallSpecForCommand(command: string): LspInstallSpec | undefined {
  const plan = planForCommand(command);
  return plan === undefined ? undefined : { command, plan };
}
