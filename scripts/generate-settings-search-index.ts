import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'apps/webui/src');
const FEATURES = join(SRC, 'features');
const OUT = join(SRC, 'widgets/settings-nav/settings-search-index.generated.ts');

const SKIP_ATTRS = new Set([
  'className',
  'id',
  'testId',
  'data-testid',
  'href',
  'to',
  'key',
  'type',
  'variant',
  'size',
  'value',
  'name',
  'role',
  'htmlFor',
  'aria-controls',
  'aria-labelledby',
  'aria-describedby',
  'htmlFor',
  'defaultValue',
  'autoComplete',
  'inputMode',
]);

const ENTRIES: Record<string, string[]> = {
  account: ['features/manage-account/account-pane.tsx'],
  structure: ['features/manage-structure/org-structure-pane.tsx'],
  members: ['features/manage-members/people-pane.tsx'],
  escalations: ['features/manage-structure/escalation-policies-page.tsx'],
  usage: ['features/manage-usage/ui/usage-pane.tsx'],
  limits: ['features/manage-limits/limits-pane.tsx'],
  audit: ['features/manage-audit/audit-pane.tsx'],
  general: ['features/manage-org-general/org-general-pane.tsx'],
  skills: ['features/manage-org-skills/org-skills-pane.tsx'],
  mcp: ['features/manage-org-mcp/org-mcp-pane.tsx'],
  modes: ['features/manage-org-mode-presets/org-mode-presets-pane.tsx'],
  memory: ['features/manage-org-memory/memory-settings-page.tsx'],
  guard: ['features/manage-content-guard/content-guard-page.tsx'],
  packages: ['features/manage-org-packages/org-packages-pane.tsx'],
  addons: ['features/manage-addons/manage-addons-pane.tsx', 'features/manage-addons/addon-detail-page.tsx'],
  plugins: ['features/manage-org-plugins/org-plugins-pane.tsx'],
  lsp: ['features/manage-org-lsp/org-lsp-pane.tsx'],
  toolchain: ['features/manage-org-toolchain/org-toolchain-pane.tsx'],
  browser: ['features/manage-org-browser/org-browser-pane.tsx'],
  providers: ['features/manage-project-settings/ui/models-pane.tsx'],
  apps: ['features/manage-apps/ui/apps-pane.tsx', 'features/manage-apps/ui/provider-page.tsx'],
  secrets: ['features/manage-vault/vault-pane.tsx'],
  hosts: ['features/manage-hosts/hosts-page.tsx'],
  profiles: ['features/manage-fleet/profiles-pane.tsx'],
  appearance: ['features/appearance/appearance-pane.tsx'],
  chat: ['features/manage-chat-settings/ui/chat-settings-pane.tsx'],
  editor: ['features/manage-editor-settings/ui/editor-settings-pane.tsx'],
  vcs: ['features/manage-vcs/ui/vcs-pane.tsx'],
  notifications: ['features/manage-notification-settings/ui/notification-settings-pane.tsx'],
  updates: ['features/app-update/ui/update-pane.tsx'],
  install: ['features/pwa/ui/install-pane.tsx'],
  support: ['features/support/ui/support-pane.tsx'],
};

const IMPORT_RE = /(?:from\s+|import\(\s*)['"]([^'"]+)['"]/g;

function resolveLocalImport(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) {
    base = join(SRC, specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    base = resolve(fromFile, '..', specifier);
  } else {
    return null;
  }
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile() && !candidate.endsWith('.d.ts')) {
      return candidate;
    }
  }
  return null;
}

function featureRoot(file: string): string {
  const rel = relative(FEATURES, file);
  const first = rel.split(/[\\/]/)[0] ?? '';
  return join(FEATURES, first);
}

function collectFiles(entryPaths: string[]): string[] {
  const seen = new Set<string>();
  const stack = entryPaths.map((path) => join(SRC, path));
  const files: string[] = [];
  const allowedRoots = new Set(stack.map(featureRoot));
  while (stack.length > 0) {
    const file = stack.pop();
    if (!file || seen.has(file) || !existsSync(file)) {
      continue;
    }
    seen.add(file);
    if (!file.startsWith(FEATURES)) {
      continue;
    }
    if (!allowedRoots.has(featureRoot(file))) {
      continue;
    }
    if (/\.(?:spec|test)\.(?:ts|tsx)$/.test(file)) {
      continue;
    }
    files.push(file);
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(IMPORT_RE)) {
      const specifier = match[1] ?? '';
      const resolved = resolveLocalImport(file, specifier);
      if (resolved && resolved.startsWith(FEATURES) && allowedRoots.has(featureRoot(resolved))) {
        stack.push(resolved);
      }
    }
  }
  return files.sort();
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function looksHuman(value: string): boolean {
  const text = cleanText(value);
  if (text.length < 2 || text.length > 400) {
    return false;
  }
  if (!/\p{L}/u.test(text)) {
    return false;
  }
  if (/^[a-z0-9_.:/@#-]+$/.test(text)) {
    return false;
  }
  if (/^[a-z][A-Za-z0-9]*$/.test(text)) {
    return false;
  }
  if (!/\s/.test(text) && (text.includes('/') || text.includes(',') || text.includes('.'))) {
    return false;
  }
  if (/^[A-Z0-9_]+$/.test(text)) {
    return false;
  }
  if (text.startsWith('/') || text.startsWith('http') || text.includes('://')) {
    return false;
  }
  if (/^[a-z0-9-]+(?:\s+[a-z0-9-]+)+$/.test(text)) {
    return false;
  }
  if (/\[&|(?:^|\s)(?:rounded-|size-|gap-|items-center|justify-|flex-|grid-)/.test(text)) {
    return false;
  }
  if (/^(?:bg|text|flex|grid|border|rounded|px|py|p|m|mx|my|mt|mb|ml|mr|gap|w|h|size|min|max|font|items|justify|overflow|opacity|hover|focus|disabled|aria)-/.test(text)) {
    return false;
  }
  return true;
}

function extractStrings(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const push = (value: string) => {
    const text = cleanText(value);
    if (looksHuman(text)) {
      found.push(text);
    }
  };
  const walk = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isImportEqualsDeclaration(node) ||
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    ) {
      return;
    }
    if (ts.isJsxText(node)) {
      push(node.getText(sf));
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent;
      if (ts.isJsxAttribute(parent)) {
        const attr = parent.name.getText(sf);
        if (!SKIP_ATTRS.has(attr) && !attr.startsWith('data-') && !attr.startsWith('aria-')) {
          push(node.text);
        }
        return;
      }
      if (ts.isLiteralTypeNode(parent)) {
        return;
      }
      push(node.text);
      return;
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return found;
}

function main() {
  const catalog: Record<string, string[]> = {};
  for (const [category, entries] of Object.entries(ENTRIES)) {
    const seen = new Set<string>();
    const strings: string[] = [];
    for (const file of collectFiles(entries)) {
      for (const text of extractStrings(file)) {
        const key = text.toLowerCase();
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        strings.push(text);
      }
    }
    catalog[category] = strings;
  }
  const body = JSON.stringify(catalog, null, 2);
  const content = `// biome-ignore-all lint/style/noExcessiveLinesPerFile: generated settings search corpus
// Regenerate with: bun run settings:search-index
export const SETTINGS_STATIC_SEARCH_DOCS: Readonly<Record<string, readonly string[]>> = ${body};
`;
  writeFileSync(OUT, content);
  const total = Object.values(catalog).reduce((sum, list) => sum + list.length, 0);
  console.log(
    `settings search index: ${total} strings across ${Object.keys(catalog).length} categories (${relative(ROOT, OUT)})`,
  );
}

main();
