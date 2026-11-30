import { isAbsolute, join } from 'node:path';
import type { ImportedSshHost } from '@harnesys/contracts';

export interface SshConfigParseOptions {
  homeDir: string;
  readFile?: (path: string) => string | null;
  followInclude?: boolean;
}

interface HostBlock {
  aliases: string[];
  hostName?: string;
  port?: number;
  username?: string;
  identityFile?: string;
  proxyJump?: string;
}

interface Directive {
  keyword: string;
  value: string;
}

const DIRECTIVE_PATTERN = /^([A-Za-z][A-Za-z0-9]*)(?:\s*=\s*|\s+)(.*)$/;

export function parseSshConfig(content: string, options: SshConfigParseOptions): ImportedSshHost[] {
  const hosts = new Map<string, ImportedSshHost>();
  parseContent(content, options, 0, hosts);
  return [...hosts.values()];
}

function parseContent(
  content: string,
  options: SshConfigParseOptions,
  depth: number,
  hosts: Map<string, ImportedSshHost>,
): void {
  let block: HostBlock | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const directive = readDirective(rawLine);
    if (directive === null) {
      continue;
    }
    if (directive.keyword === 'host') {
      flushBlock(block, hosts);
      block = { aliases: splitValue(directive.value) };
      continue;
    }
    if (directive.keyword === 'match') {
      flushBlock(block, hosts);
      block = null;
      continue;
    }
    if (directive.keyword === 'include') {
      if (depth === 0 && options.followInclude !== false && options.readFile !== undefined) {
        parseIncludes(directive.value, options, hosts);
      }
      continue;
    }
    if (block !== null) {
      applyDirective(block, directive, options.homeDir);
    }
  }
  flushBlock(block, hosts);
}

function parseIncludes(
  value: string,
  options: SshConfigParseOptions,
  hosts: Map<string, ImportedSshHost>,
): void {
  for (const token of splitValue(value)) {
    const path = resolveSshPath(token, options.homeDir);
    const included = options.readFile?.(path) ?? null;
    if (included !== null) {
      parseContent(included, options, 1, hosts);
    }
  }
}

function readDirective(rawLine: string): Directive | null {
  const trimmed = stripComment(rawLine).trim();
  if (trimmed === '') {
    return null;
  }
  const match = DIRECTIVE_PATTERN.exec(trimmed);
  if (match === null) {
    return null;
  }
  return { keyword: (match[1] ?? '').toLowerCase(), value: unquote(match[2] ?? '') };
}

function stripComment(line: string): string {
  const match = /\s+#.*$/.exec(line);
  return match === null ? line : line.slice(0, match.index);
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function splitValue(value: string): string[] {
  return value.split(/\s+/).filter((part) => part !== '');
}

function applyDirective(block: HostBlock, directive: Directive, homeDir: string): void {
  const value = directive.value.trim();
  if (value === '') {
    return;
  }
  if (directive.keyword === 'hostname') {
    block.hostName ??= value;
    return;
  }
  if (directive.keyword === 'user') {
    block.username ??= value;
    return;
  }
  if (directive.keyword === 'port') {
    if (block.port === undefined) {
      const port = Number.parseInt(value, 10);
      if (Number.isInteger(port) && port >= 1 && port <= 65535) {
        block.port = port;
      }
    }
    return;
  }
  if (directive.keyword === 'identityfile') {
    block.identityFile ??= resolveSshPath(value, homeDir);
    return;
  }
  if (directive.keyword === 'proxyjump' && value.toLowerCase() !== 'none') {
    block.proxyJump ??= value;
  }
}

function isConcreteAlias(alias: string): boolean {
  return !alias.includes('*') && !alias.includes('?') && !alias.includes('!');
}

function toImportedHost(alias: string, block: HostBlock): ImportedSshHost {
  return {
    alias,
    hostName: block.hostName ?? alias,
    ...(block.port === undefined ? {} : { port: block.port }),
    ...(block.username === undefined ? {} : { username: block.username }),
    ...(block.identityFile === undefined ? {} : { identityFile: block.identityFile }),
    ...(block.proxyJump === undefined ? {} : { proxyJump: block.proxyJump }),
  };
}

function flushBlock(block: HostBlock | null, hosts: Map<string, ImportedSshHost>): void {
  if (block === null) {
    return;
  }
  for (const alias of block.aliases) {
    if (!isConcreteAlias(alias) || hosts.has(alias)) {
      continue;
    }
    hosts.set(alias, toImportedHost(alias, block));
  }
}

function resolveSshPath(value: string, homeDir: string): string {
  if (value === '~') {
    return homeDir;
  }
  if (value.startsWith('~/')) {
    return join(homeDir, value.slice(2));
  }
  return isAbsolute(value) ? value : join(homeDir, '.ssh', value);
}
