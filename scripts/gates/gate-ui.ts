export type LiveStatus = 'pending' | 'running' | 'passed' | 'failed' | 'fresh' | 'cancelled';

export interface LiveGate {
  readonly id: string;
  readonly group: string;
  readonly status: LiveStatus;
  readonly startedAt?: number;
  readonly durationMs?: number;
  readonly finishedAt?: number;
}

export interface LiveUiState {
  readonly gates: readonly LiveGate[];
  readonly skippedBySelector: number;
  readonly skippedByAffected?: number;
  readonly startedAt: number;
  readonly now: number;
  readonly frame: number;
  readonly width: number;
  readonly height: number;
}

export type FrameTone = 'title' | 'ok' | 'run' | 'fail' | 'warn' | 'dim';

export interface FrameLine {
  readonly text: string;
  readonly tone?: FrameTone;
}

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

const fitLine = (text: string, width: number): string => {
  const chars = Array.from(text);
  if (chars.length <= width) {
    return text;
  }
  if (width <= 1) {
    return chars.slice(0, Math.max(0, width)).join('');
  }
  return `${chars.slice(0, width - 1).join('')}…`;
};

const progressBar = (fraction: number, width: number): string => {
  const clamped = Math.max(0, Math.min(1, fraction));
  let filled = Math.round(clamped * width);
  if (clamped > 0 && filled === 0) {
    filled = 1;
  }
  if (clamped < 1 && filled === width) {
    filled = width - 1;
  }
  return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, width - filled))}`;
};

const formatDuration = (ms: number): string => {
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  const totalSeconds = Math.floor(ms / 1000);
  return `${Math.floor(totalSeconds / 60)}m ${String(totalSeconds % 60).padStart(2, '0')}s`;
};

const formatElapsed = (ms: number): string => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

const symbolOf = (status: LiveStatus, frame: number): string => {
  switch (status) {
    case 'pending':
      return '○';
    case 'running':
      return SPINNER[frame % SPINNER.length] ?? '▶';
    case 'passed':
      return '✓';
    case 'failed':
      return '✗';
    case 'fresh':
      return '↷';
    case 'cancelled':
      return '−';
  }
};

const toneOf = (status: LiveStatus): FrameTone => {
  switch (status) {
    case 'pending':
      return 'dim';
    case 'running':
      return 'run';
    case 'passed':
      return 'ok';
    case 'failed':
      return 'fail';
    case 'fresh':
      return 'warn';
    case 'cancelled':
      return 'dim';
  }
};

interface GroupStats {
  readonly group: string;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly fresh: number;
  readonly running: number;
  readonly pending: number;
  readonly cancelled: number;
}

const groupStats = (gates: readonly LiveGate[]): GroupStats[] => {
  const map = new Map<string, Omit<GroupStats, 'group'>>();
  for (const gate of gates) {
    let stats = map.get(gate.group);
    if (!stats) {
      stats = {
        total: 0,
        passed: 0,
        failed: 0,
        fresh: 0,
        running: 0,
        pending: 0,
        cancelled: 0,
      };
      map.set(gate.group, stats);
    }
    map.set(gate.group, {
      ...stats,
      total: stats.total + 1,
      passed: stats.passed + (gate.status === 'passed' ? 1 : 0),
      failed: stats.failed + (gate.status === 'failed' ? 1 : 0),
      fresh: stats.fresh + (gate.status === 'fresh' ? 1 : 0),
      running: stats.running + (gate.status === 'running' ? 1 : 0),
      pending: stats.pending + (gate.status === 'pending' ? 1 : 0),
      cancelled: stats.cancelled + (gate.status === 'cancelled' ? 1 : 0),
    });
  }
  return [...map.entries()].map(([group, stats]) => ({ group, ...stats }));
};

const gateLineText = (gate: LiveGate, state: LiveUiState, idWidth: number): string => {
  const symbol = symbolOf(gate.status, state.frame);
  const elapsed =
    gate.status === 'running'
      ? `${formatDuration(state.now - (gate.startedAt ?? state.now))}`
      : gate.status === 'pending'
        ? 'waiting'
        : formatDuration(gate.durationMs ?? 0);
  return `${symbol} ${gate.id.padEnd(idWidth)}  ${elapsed}`;
};

const groupStatus = (stats: GroupStats): LiveStatus => {
  if (stats.failed > 0) {
    return 'failed';
  }
  if (stats.running > 0) {
    return 'running';
  }
  if (stats.cancelled > 0) {
    return 'cancelled';
  }
  if (stats.pending > 0) {
    return 'pending';
  }
  return 'passed';
};

export const renderLiveFrame = (state: LiveUiState): FrameLine[] => {
  const width = Math.max(36, state.width);
  const maxLines = Math.max(6, state.height - 1);
  const total = state.gates.length;
  const passed = state.gates.filter((gate) => gate.status === 'passed').length;
  const failed = state.gates.filter((gate) => gate.status === 'failed').length;
  const fresh = state.gates.filter((gate) => gate.status === 'fresh').length;
  const running = state.gates.filter((gate) => gate.status === 'running').length;
  const pending = state.gates.filter((gate) => gate.status === 'pending').length;
  const cancelled = state.gates.filter((gate) => gate.status === 'cancelled').length;
  const completed = passed + failed + fresh + cancelled;
  const percent = total === 0 ? 100 : Math.round((completed / total) * 100);

  const lines: FrameLine[] = [];
  const headerBarWidth = Math.max(8, Math.min(28, width - 42));
  const headerText = `Gates  [${progressBar(total === 0 ? 1 : completed / total, headerBarWidth)}]  ${completed}/${total} ${percent}%  elapsed ${formatElapsed(state.now - state.startedAt)}`;
  lines.push({ text: fitLine(headerText, width), tone: 'title' });

  const countsText =
    `✓ ${passed} done  ▶ ${running} running  ○ ${pending} waiting  ✗ ${failed} failed  ↷ ${fresh} fresh` +
    (cancelled > 0 ? `  − ${cancelled} cancelled` : '') +
    (state.skippedBySelector > 0 ? `  − ${state.skippedBySelector} skipped` : '') +
    ((state.skippedByAffected ?? 0) > 0 ? `  − ${state.skippedByAffected} unaffected` : '');
  lines.push({ text: fitLine(countsText, width), tone: failed > 0 ? 'fail' : 'dim' });

  const groups = groupStats(state.gates);
  const groupBarWidth = Math.max(6, Math.min(16, width - 54));
  for (const stats of groups) {
    const status = groupStatus(stats);
    const done = stats.passed + stats.failed + stats.fresh + stats.cancelled;
    const icon = symbolOf(status, state.frame);
    const text =
      `${icon} ${stats.group.padEnd(9)} [${progressBar(stats.total === 0 ? 1 : done / stats.total, groupBarWidth)}] ` +
      `done ${String(done).padStart(2)}/${String(stats.total).padEnd(2)}  ` +
      `run ${String(stats.running).padStart(2)}  left ${String(stats.pending).padStart(2)}  ` +
      `fail ${String(stats.failed).padStart(2)}`;
    lines.push({ text: fitLine(text, width), tone: toneOf(status) });
  }

  const remaining = maxLines - lines.length;
  if (remaining < 2) {
    return lines.slice(0, maxLines);
  }

  const idWidth = Math.min(
    Math.max(14, ...state.gates.map((gate) => gate.id.length)),
    Math.max(14, width - 20),
  );

  const allFit = state.gates.length + 1 <= remaining;
  if (allFit) {
    lines.push({ text: fitLine('Checklist', width), tone: 'dim' });
    for (const gate of state.gates) {
      lines.push({
        text: fitLine(gateLineText(gate, state, idWidth), width),
        tone: toneOf(gate.status),
      });
    }
    return lines;
  }

  const availableGateLines = remaining - 1;
  const failedGates = state.gates.filter((gate) => gate.status === 'failed');
  const runningGates = state.gates
    .filter((gate) => gate.status === 'running')
    .sort((left, right) => (left.startedAt ?? 0) - (right.startedAt ?? 0));
  const recentGates = state.gates
    .filter((gate) => gate.status === 'passed' || gate.status === 'fresh')
    .sort((left, right) => (right.finishedAt ?? 0) - (left.finishedAt ?? 0));
  const pendingGates = state.gates.filter((gate) => gate.status === 'pending');

  const priority = [...failedGates, ...runningGates, ...recentGates, ...pendingGates];
  const visible = priority.slice(0, availableGateLines);
  const hidden = state.gates.length - visible.length;
  lines.push({
    text: fitLine(
      hidden > 0 ? `Gates  (${hidden} more; run "bun run gates list")` : 'Gates',
      width,
    ),
    tone: 'dim',
  });
  for (const gate of visible) {
    lines.push({
      text: fitLine(gateLineText(gate, state, idWidth), width),
      tone: toneOf(gate.status),
    });
  }
  return lines;
};
