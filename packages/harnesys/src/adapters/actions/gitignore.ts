import path from 'node:path';
export interface GitIgnore {
  ignores(absolutePath: string): boolean;
}
interface Rule {
  negated: boolean;
  dirOnly: boolean;
  rooted: boolean;
  pattern: string;
  matcher: Bun.Glob;
  dirMatcher?: Bun.Glob;
}
export async function loadGitignore(workdir: string): Promise<GitIgnore> {
  const text = await Bun.file(path.join(workdir, '.gitignore'))
    .text()
    .catch(() => '');
  const rules = parseGitignore(text);
  const cache = new Map<string, boolean>();
  const ignoresRelative = (relative: string): boolean => {
    const cached = cache.get(relative);
    if (cached !== undefined) {
      return cached;
    }
    let ignored = false;
    for (const rule of rules) {
      if (ruleMatches(rule, relative)) {
        ignored = !rule.negated;
      }
    }
    if (!ignored) {
      const parent = parentOf(relative);
      if (parent !== undefined) {
        ignored = ignoresRelative(parent);
      }
    }
    cache.set(relative, ignored);
    return ignored;
  };
  return {
    ignores(absolutePath) {
      const relative = toPosix(path.relative(workdir, absolutePath));
      if (relative.length === 0 || relative.startsWith('..') || path.isAbsolute(relative)) {
        return false;
      }
      return ignoresRelative(relative);
    },
  };
}
function parseGitignore(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith('#')) {
      continue;
    }
    let pattern = line;
    let negated = false;
    if (pattern.startsWith('!')) {
      negated = true;
      pattern = pattern.slice(1);
    }
    let dirOnly = false;
    if (pattern.endsWith('/')) {
      dirOnly = true;
      pattern = pattern.slice(0, -1);
    }
    let rooted = false;
    if (pattern.startsWith('/')) {
      rooted = true;
      pattern = pattern.slice(1);
    }
    if (pattern.length === 0) {
      continue;
    }
    rules.push({
      negated,
      dirOnly,
      rooted,
      pattern,
      matcher: new Bun.Glob(pattern),
      ...(dirOnly ? { dirMatcher: new Bun.Glob(`${pattern}/**`) } : {}),
    });
  }
  return rules;
}
function ruleMatches(rule: Rule, relative: string): boolean {
  const targets =
    rule.rooted || rule.pattern.includes('/')
      ? [relative]
      : [relative, path.posix.basename(relative)];
  for (const target of targets) {
    if (rule.matcher.match(target)) {
      return true;
    }
    if (rule.dirMatcher?.match(target) === true) {
      return true;
    }
  }
  return false;
}
function parentOf(relative: string): string | undefined {
  const index = relative.lastIndexOf('/');
  return index > 0 ? relative.slice(0, index) : undefined;
}
function toPosix(value: string): string {
  return value.split(path.sep).join('/');
}
