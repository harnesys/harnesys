const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const UNITS = ['harnesys-host.service', 'harnesys-web.service'] as const;

export function validateUpdateRepo(repo: string): string {
  const trimmed = repo.trim();
  if (!REPO_PATTERN.test(trimmed)) {
    throw new Error(
      `invalid update repository "${repo}": expected "<owner>/<repo>" using alphanumeric, ".", "_", or "-"`,
    );
  }
  const [owner, name] = trimmed.split('/');
  if (owner === '.' || owner === '..' || name === '.' || name === '..') {
    throw new Error(`invalid update repository "${repo}"`);
  }
  return trimmed;
}

export function assertHttpsDownloadUrl(rawUrl: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`invalid download URL for ${label}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`refusing non-HTTPS download URL for ${label}: ${parsed.protocol}`);
  }
  return parsed.toString();
}

function isUnitActive(unit: string): boolean {
  if (process.platform !== 'linux' || !Bun.which('systemctl')) {
    return false;
  }
  const probe = Bun.spawnSync(['systemctl', '--user', 'is-active', unit], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
  });
  return probe.exitCode === 0 && probe.stdout.toString().trim() === 'active';
}

export function restartActiveSystemdUnits(fail: (message: string) => never): string[] {
  const restarted: string[] = [];
  for (const unit of UNITS) {
    if (!isUnitActive(unit)) {
      continue;
    }
    const run = Bun.spawnSync(['systemctl', '--user', 'restart', unit], {
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    if (run.exitCode !== 0) {
      fail(`systemctl --user restart ${unit} failed — restart it manually`);
    }
    restarted.push(unit);
  }
  return restarted;
}
