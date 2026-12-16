import type { GitFileStatus } from '../../domain/source/git-vcs.types.ts';

export interface CommitPromptFile {
  path: string;
  status: GitFileStatus;
}

export interface CommitPromptInput {
  files: CommitPromptFile[];
  diff: string;
  instructions: string;
  recentMessages: string[];
}

export interface CommitPrompt {
  system: string;
  prompt: string;
}

export const COMMIT_DIFF_BUDGET_CHARS = 20_000;
export const COMMIT_MAX_FILES = 200;
export const COMMIT_RECENT_MESSAGES = 3;
const MAX_DIFF_LINE_CHARS = 256;

const LOCKFILES = new Set([
  'bun.lock',
  'bun.lockb',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'cargo.lock',
  'composer.lock',
  'poetry.lock',
  'gemfile.lock',
  'go.sum',
  'uv.lock',
]);

const NOISY_SEGMENTS = new Set([
  'dist',
  'build',
  'out',
  'coverage',
  'node_modules',
  'vendor',
  'target',
  '__snapshots__',
]);

const BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'icns',
  'pdf',
  'zip',
  'gz',
  'tar',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'mp3',
  'mp4',
  'mov',
  'wasm',
]);

const COMMIT_SYSTEM_PROMPT = `Write one git commit message for the listed changes.

Output rules:
- Plain text only: no quotes, code fences, markdown, or preamble.
- Subject: imperative mood, lowercase after the type, at most 72 characters, no trailing period.
- Optional body: blank line, short lines under 72 characters, only for non-trivial changes.
- Describe intent, not diff mechanics. Never invent files.
- The file list is complete; diffs may be truncated or omitted for noise files.`;

const STATUS_LETTERS: Record<GitFileStatus, string> = {
  added: 'A',
  staged: 'S',
  modified: 'M',
  untracked: 'U',
  deleted: 'D',
  renamed: 'R',
  conflicted: 'C',
  ignored: 'I',
};

export function isNoisyCommitPath(path: string): boolean {
  const lower = path.toLowerCase();
  const segments = lower.split('/');
  const name = segments[segments.length - 1] ?? lower;
  if (LOCKFILES.has(name)) {
    return true;
  }
  if (lower.includes('.min.') || name.endsWith('.map')) {
    return true;
  }
  if (segments.some((segment) => NOISY_SEGMENTS.has(segment))) {
    return true;
  }
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  return BINARY_EXTENSIONS.has(extension);
}

export function buildCommitPrompt(input: CommitPromptInput): CommitPrompt {
  const sections: string[] = [];
  const trimmedInstructions = input.instructions.trim();
  if (trimmedInstructions) {
    sections.push(
      `The user has provided the following instructions for writing commit messages:\n<commit_message_instructions>\n${trimmedInstructions}\n</commit_message_instructions>`,
    );
  }
  const recent = input.recentMessages
    .map((message) => message.trim())
    .filter((message) => message.length > 0);
  if (recent.length > 0) {
    const examples = recent
      .map((message, index) => `Commit ${index + 1}:\n${message}`)
      .join('\n\n---\n\n');
    sections.push(
      `Use the following recent commit messages only as style examples. Keep the generated message consistent with them:\n<recent_commit_messages>\n${examples}\n</recent_commit_messages>`,
    );
  }
  sections.push(fileListSection(input.files));
  const diff = compressCommitDiff(input.diff, COMMIT_DIFF_BUDGET_CHARS);
  if (diff.length > 0) {
    sections.push(`Here are the changes in this commit:\n${diff}`);
  }
  return { system: COMMIT_SYSTEM_PROMPT, prompt: sections.join('\n\n') };
}

function fileListSection(files: CommitPromptFile[]): string {
  const listed = files.slice(0, COMMIT_MAX_FILES);
  const lines: string[] = [`Changed files (${listed.length}):`];
  for (const file of listed) {
    lines.push(`  ${STATUS_LETTERS[file.status]} ${file.path}`);
  }
  if (files.length > listed.length) {
    lines.push(`  … ${files.length - listed.length} more files not listed`);
  }
  return lines.join('\n');
}

export function compressCommitDiff(diff: string, budget: number): string {
  if (diff.length <= budget) {
    return diff;
  }
  const clamped = diff
    .split('\n')
    .map((line) =>
      line.length > MAX_DIFF_LINE_CHARS
        ? `${line.slice(0, MAX_DIFF_LINE_CHARS)}...[truncated]`
        : line,
    )
    .join('\n');
  if (clamped.length <= budget) {
    return clamped;
  }
  const marker = '\n… diff truncated';
  const room = Math.max(0, budget - marker.length);
  const cut = clamped.slice(0, room);
  const lastNewline = cut.lastIndexOf('\n');
  const body = lastNewline > 0 ? cut.slice(0, lastNewline) : cut;
  return `${body}${marker}`;
}

export function cleanCommitMessage(raw: string): string {
  let text = raw.trim();
  const fence = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/.exec(text);
  if (fence) {
    text = fence[1]?.trim() ?? '';
  }
  text = text.replace(/^(?:here(?:'s| is) (?:your |the )?)?commit message\s*:\s*/i, '');
  text = text.replace(/^[#>*\-\s]+/, '').trim();
  for (const quote of ['"', "'", '`']) {
    while (text.length >= 2 && text.startsWith(quote) && text.endsWith(quote)) {
      text = text.slice(1, -1).trim();
    }
  }
  text = text.replace(/^\*\*|\*\*$/g, '').trim();
  return text
    .replace(/\n{3,}/g, '\n\n')
    .slice(0, 2000)
    .trim();
}
