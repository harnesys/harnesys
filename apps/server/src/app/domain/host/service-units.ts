import { posix } from 'node:path';
import type { HostServiceManager } from '@harnesys/contracts';

const SERVICE_NAME = 'harnesys-host';
const SERVICE_UNIT_FILE = 'harnesys-host.service';
const LAUNCHD_LABEL = 'com.harnesys.host';
const DATA_HOME_DIR = '.harnesys';

export interface ServiceUnitInput {
  manager: HostServiceManager;
  prefix: string;
  home: string;
  env: Record<string, string>;
  sudo: boolean;
}

export interface ServiceUnit {
  manager: HostServiceManager;
  path: string;
  content: string;
  installScript: string;
  removeScript?: string;
  restartScript: string;
  logsScript: string;
}

export function hostDataHome(home: string): string {
  return posix.join(home, DATA_HOME_DIR);
}

export function hostEnvFile(home: string): string {
  return posix.join(hostDataHome(home), 'host.env');
}

function hostLogFile(home: string): string {
  return posix.join(hostDataHome(home), 'logs', 'host.log');
}

function hostBinary(prefix: string): string {
  return posix.join(prefix, SERVICE_NAME);
}

function shQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function envPrefix(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([key, value]) => `${key}=${shQuote(value)}`)
    .join(' ');
}

function systemdValue(value: string): string {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('%', '%%')
    .replaceAll('$', '$$');
  return `"${escaped}"`;
}

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function renderSystemdUnit(input: ServiceUnitInput, scope: 'system' | 'user'): string {
  const wantedBy = scope === 'system' ? 'multi-user.target' : 'default.target';
  return [
    '[Unit]',
    'Description=Harnesys host worker',
    'After=network-online.target',
    'Wants=network-online.target',
    '',
    '[Service]',
    'Type=simple',
    `EnvironmentFile=${systemdValue(hostEnvFile(input.home))}`,
    `ExecStart=${systemdValue(hostBinary(input.prefix))}`,
    `WorkingDirectory=${systemdValue(input.prefix)}`,
    'Restart=on-failure',
    'RestartSec=3',
    'KillSignal=SIGTERM',
    'TimeoutStopSec=20',
    'StandardOutput=journal',
    'StandardError=journal',
    '',
    '[Install]',
    `WantedBy=${wantedBy}`,
    '',
  ].join('\n');
}

function heredocBlock(command: string, marker: string, content: string): string[] {
  return [`${command} <<'${marker}'`, content.trimEnd(), marker];
}

function systemdSystemUnit(input: ServiceUnitInput): ServiceUnit {
  const run = input.sudo ? 'sudo -n ' : '';
  const path = `/etc/systemd/system/${SERVICE_UNIT_FILE}`;
  const installScript = [
    `${run}mkdir -p /etc/systemd/system`,
    ...heredocBlock(
      `${run}tee ${shQuote(path)} >/dev/null`,
      'HARNESYS_UNIT',
      renderSystemdUnit(input, 'system'),
    ),
    `${run}systemctl daemon-reload`,
    `${run}systemctl enable ${SERVICE_UNIT_FILE}`,
    `${run}systemctl restart ${SERVICE_UNIT_FILE}`,
  ].join('\n');
  const removeScript = [
    `${run}systemctl disable --now ${SERVICE_UNIT_FILE} >/dev/null 2>&1 || true`,
    `${run}rm -f ${shQuote(path)}`,
    `${run}systemctl daemon-reload`,
  ].join('\n');
  return {
    manager: 'systemd-system',
    path,
    content: renderSystemdUnit(input, 'system'),
    installScript,
    removeScript,
    restartScript: `${run}systemctl restart ${SERVICE_UNIT_FILE}`,
    logsScript: `${run}journalctl -fu ${SERVICE_UNIT_FILE}`,
  };
}

function systemdUserUnit(input: ServiceUnitInput): ServiceUnit {
  const dir = posix.join(input.home, '.config', 'systemd', 'user');
  const path = posix.join(dir, SERVICE_UNIT_FILE);
  const xdg = `export XDG_RUNTIME_DIR="\${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"`;
  const installScript = [
    `mkdir -p ${shQuote(dir)}`,
    ...heredocBlock(`cat > ${shQuote(path)}`, 'HARNESYS_UNIT', renderSystemdUnit(input, 'user')),
    xdg,
    'systemctl --user daemon-reload',
    `systemctl --user enable ${SERVICE_UNIT_FILE}`,
    `systemctl --user restart ${SERVICE_UNIT_FILE}`,
    ...(input.sudo ? ['sudo -n loginctl enable-linger "$(id -un)"'] : []),
  ].join('\n');
  const removeScript = [
    xdg,
    `systemctl --user disable --now ${SERVICE_UNIT_FILE} >/dev/null 2>&1 || true`,
    `rm -f ${shQuote(path)}`,
    'systemctl --user daemon-reload',
  ].join('\n');
  return {
    manager: 'systemd-user',
    path,
    content: renderSystemdUnit(input, 'user'),
    installScript,
    removeScript,
    restartScript: `${xdg}\nsystemctl --user restart ${SERVICE_UNIT_FILE}`,
    logsScript: `${xdg}\njournalctl --user -fu ${SERVICE_UNIT_FILE}`,
  };
}

function renderLaunchdPlist(input: ServiceUnitInput): string {
  const log = hostLogFile(input.home);
  const envEntries = Object.entries(input.env).flatMap(([key, value]) => [
    `    <key>${xmlEscape(key)}</key>`,
    `    <string>${xmlEscape(value)}</string>`,
  ]);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${LAUNCHD_LABEL}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    `    <string>${xmlEscape(hostBinary(input.prefix))}</string>`,
    '  </array>',
    '  <key>WorkingDirectory</key>',
    `  <string>${xmlEscape(input.prefix)}</string>`,
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    ...envEntries,
    '  </dict>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <dict>',
    '    <key>SuccessfulExit</key>',
    '    <false/>',
    '  </dict>',
    '  <key>ThrottleInterval</key>',
    '  <integer>5</integer>',
    '  <key>ProcessType</key>',
    '  <string>Background</string>',
    '  <key>StandardOutPath</key>',
    `  <string>${xmlEscape(log)}</string>`,
    '  <key>StandardErrorPath</key>',
    `  <string>${xmlEscape(log)}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

function launchdUnit(input: ServiceUnitInput): ServiceUnit {
  const dir = posix.join(input.home, 'Library', 'LaunchAgents');
  const path = posix.join(dir, `${LAUNCHD_LABEL}.plist`);
  const domain = '"gui/$(id -u)"';
  const target = `"gui/$(id -u)/${LAUNCHD_LABEL}"`;
  const installScript = [
    `mkdir -p ${shQuote(posix.join(hostDataHome(input.home), 'logs'))}`,
    `mkdir -p ${shQuote(dir)}`,
    ...heredocBlock(`cat > ${shQuote(path)}`, 'HARNESYS_PLIST', renderLaunchdPlist(input)),
    `launchctl bootout ${target} >/dev/null 2>&1 || true`,
    `launchctl bootstrap ${domain} ${shQuote(path)}`,
    `launchctl kickstart -k ${target}`,
  ].join('\n');
  const removeScript = [
    `launchctl bootout ${target} >/dev/null 2>&1 || true`,
    `rm -f ${shQuote(path)}`,
  ].join('\n');
  return {
    manager: 'launchd',
    path,
    content: renderLaunchdPlist(input),
    installScript,
    removeScript,
    restartScript: `launchctl kickstart -k ${target}`,
    logsScript: `tail -f ${shQuote(hostLogFile(input.home))}`,
  };
}

function manualUnit(input: ServiceUnitInput): ServiceUnit {
  const command = [
    envPrefix(input.env),
    shQuote(hostBinary(input.prefix)),
    '>>',
    shQuote(hostLogFile(input.home)),
    '2>&1',
  ].join(' ');
  return {
    manager: 'manual',
    path: '',
    content: command,
    installScript: `mkdir -p ${shQuote(posix.join(hostDataHome(input.home), 'logs'))}\n${command}`,
    restartScript: command,
    logsScript: `tail -f ${shQuote(hostLogFile(input.home))}`,
  };
}

export function serviceUnit(input: ServiceUnitInput): ServiceUnit {
  switch (input.manager) {
    case 'systemd-system':
      return systemdSystemUnit(input);
    case 'systemd-user':
      return systemdUserUnit(input);
    case 'launchd':
      return launchdUnit(input);
    case 'manual':
      return manualUnit(input);
  }
}
