export interface EditorLanguageDefinition {
  readonly id: string;
  readonly label: string;
  readonly monacoId?: string;
  readonly extensions: readonly string[];
  readonly aliases?: readonly string[];
  readonly badge?: string;
}

export const EDITOR_LANGUAGES = [
  { id: 'plaintext', label: 'Plain Text', extensions: [] },
  {
    id: 'typescript',
    label: 'TypeScript',
    badge: 'TS',
    extensions: ['ts', 'tsx', 'cts', 'mts'],
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    badge: 'JS',
    extensions: ['js', 'jsx', 'mjs', 'cjs'],
  },
  { id: 'json', label: 'JSON', extensions: ['json', 'jsonc'] },
  { id: 'markdown', label: 'Markdown', extensions: ['md', 'mdx', 'markdown'] },
  { id: 'css', label: 'CSS', extensions: ['css'] },
  { id: 'scss', label: 'SCSS', extensions: ['scss'] },
  { id: 'less', label: 'Less', extensions: ['less'] },
  { id: 'html', label: 'HTML', extensions: ['html'] },
  { id: 'xml', label: 'XML', extensions: ['xml', 'svg'] },
  {
    id: 'bash',
    label: 'Shell',
    monacoId: 'shell',
    extensions: ['sh', 'bash', 'zsh'],
    aliases: ['zsh', 'shell', 'shellscript'],
  },
  { id: 'python', label: 'Python', extensions: ['py'] },
  { id: 'rust', label: 'Rust', extensions: ['rs'] },
  { id: 'go', label: 'Go', extensions: ['go'] },
  { id: 'java', label: 'Java', extensions: ['java'] },
  { id: 'c', label: 'C', monacoId: 'c', extensions: ['c', 'h'] },
  {
    id: 'cpp',
    label: 'C++',
    monacoId: 'cpp',
    extensions: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'],
  },
  { id: 'sql', label: 'SQL', extensions: ['sql'] },
  { id: 'yaml', label: 'YAML', extensions: ['yaml', 'yml'] },
  { id: 'toml', label: 'TOML', extensions: ['toml'] },
  { id: 'dockerfile', label: 'Dockerfile', extensions: ['dockerfile'] },
  { id: 'ini', label: 'INI', extensions: ['ini'] },
] as const satisfies readonly EditorLanguageDefinition[];

export interface EditorLanguageOption {
  id: string;
  label: string;
}

const BY_ID = new Map<string, EditorLanguageDefinition>();
const BY_EXTENSION = new Map<string, EditorLanguageDefinition>();
for (const language of EDITOR_LANGUAGES as readonly EditorLanguageDefinition[]) {
  BY_ID.set(language.id, language);
  for (const alias of language.aliases ?? []) {
    BY_ID.set(alias, language);
  }
  for (const extension of language.extensions) {
    BY_EXTENSION.set(extension, language);
  }
}

function extensionOf(path: string): string | undefined {
  const base = path.replaceAll('\\', '/').split('/').pop() ?? path;
  const dot = base.lastIndexOf('.');
  if (dot <= 0) {
    return undefined;
  }
  return base.slice(dot + 1).toLowerCase();
}

export function detectLanguage(filepath: string): string | undefined {
  const extension = extensionOf(filepath);
  if (!extension) {
    return undefined;
  }
  return BY_EXTENSION.get(extension)?.id;
}

export function editorLanguageDefinition(language: string): EditorLanguageDefinition | undefined {
  return BY_ID.get(language);
}

export function monacoLanguageId(language: string): string {
  const definition = editorLanguageDefinition(language);
  if (!definition) {
    return language;
  }
  return definition.monacoId ?? definition.id;
}

export function editorLanguageLabel(language: string): string | undefined {
  return editorLanguageDefinition(language)?.label;
}

export function editorLanguageOptions(): readonly EditorLanguageOption[] {
  return EDITOR_LANGUAGES.map((language) => ({ id: language.id, label: language.label }));
}
