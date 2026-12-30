import type {
  RuntimePromptContainer,
  RuntimePromptContainerPeer,
  RuntimePromptDockerStatus,
  RuntimePromptHost,
  RuntimePromptInfo,
  RuntimePromptIsolation,
} from '../ports/runtime-prompt.ts';

const PEER_LIMIT = 12;

export function environmentLinesOf(runtime: RuntimePromptInfo): string[] {
  const lines = [isolationLineOf(runtime)];
  const host = runtime.host;
  if (host === undefined) {
    return lines;
  }
  lines.push(`- Machine: ${machineSummary(host)}.`);
  lines.push(`- Harnesys: ${serverOrigin(host)}`);
  lines.push(dockerLine(host.docker));
  if (host.container !== null) {
    lines.push(...containerLinesOf(host.container, runtime.environment));
  } else if (runtime.environment === 'container') {
    lines.push(
      '- Network topology was not discovered for this container: an empty /etc/hosts or unset environment variables do not mean there are no services. Probe names with `getent hosts <name>`, `nslookup <name>` or `cat /etc/resolv.conf` before ruling services out.',
    );
  }
  if (host.remoteHost !== null) {
    lines.push(
      `- Run scope: commands execute on fleet host "${host.remoteHost}", not on the machine described above.`,
    );
  }
  return lines;
}

function isolationLineOf(runtime: RuntimePromptInfo): string {
  if (runtime.environment === 'container') {
    return '- Isolation: container workspace (files live in the container, not on the host).';
  }
  if (runtime.osSandbox !== undefined) {
    const network =
      runtime.osSandbox.network === 'allow'
        ? 'subprocess network is allowed'
        : 'subprocess network is blocked; fetch, web_search, and browser still run through Harnesys and ask for unknown hosts';
    return (
      `- Isolation: OS sandbox — shell writes stay in the workspace and temp; ${network}. ` +
      'Host files are still readable. This is not a container.'
    );
  }
  return '- Isolation: none — this run reads and writes the machine filesystem directly.';
}

function machineSummary(host: RuntimePromptHost): string {
  const parts = [`${host.os} (${host.arch})`, `host "${host.hostname}"`];
  if (host.user !== null) {
    parts.push(`user ${host.user}`);
  }
  if (host.shell !== null) {
    parts.push(`shell ${host.shell}`);
  }
  if (host.addresses.length > 0) {
    parts.push(`addresses ${host.addresses.join(', ')}`);
  }
  return parts.join(', ');
}

function serverOrigin(host: RuntimePromptHost): string {
  if (host.desktop) {
    return 'desktop app — the server runs on this same machine.';
  }
  if (host.container !== null) {
    return 'self-hosted server — runs inside the container described below.';
  }
  return 'self-hosted server on this machine.';
}

function dockerLine(docker: RuntimePromptDockerStatus): string {
  if (docker === 'available') {
    return '- Docker: available — containers can be started from this run.';
  }
  if (docker === 'unavailable') {
    return '- Docker: unavailable from this run — do not try to start containers here.';
  }
  return '- Docker: not probed on this machine yet.';
}

function containerLinesOf(
  container: RuntimePromptContainer,
  environment: RuntimePromptIsolation,
): string[] {
  const image = container.image === null ? '' : ` from image \`${container.image}\``;
  const origin =
    environment === 'container'
      ? 'the isolated workspace container for this run'
      : 'the container that runs the Harnesys server and this process';
  const lines = [`- Container: ${container.name}${image} — ${origin}.`];
  const network = container.network;
  if (network !== undefined) {
    const self = network.address === null ? '' : `, this container is ${network.address}`;
    lines.push(`- Docker network \`${network.name}\`${self}.`);
    lines.push(peersLine(network.peers));
    lines.push(
      '- Docker embedded DNS (127.0.0.11) resolves those names; /etc/hosts lists only this container, so an empty hosts file does not mean there are no services.',
    );
    return lines;
  }
  if (container.dockerDns) {
    lines.push(
      "- Docker embedded DNS (127.0.0.11) is present, so sibling container names and aliases resolve, but this network's containers were not listed: an empty /etc/hosts or unset environment variables do not mean there are no services. Probe names with `getent hosts <name>` or `nslookup <name>` before ruling services out.",
    );
    return lines;
  }
  lines.push(
    '- Docker network topology was not discovered for this container: an empty /etc/hosts or unset environment variables do not mean there are no services. Probe names with `getent hosts <name>`, `nslookup <name>` or `cat /etc/resolv.conf` before ruling services out.',
  );
  return lines;
}

function peersLine(peers: RuntimePromptContainerPeer[]): string {
  if (peers.length === 0) {
    return '- No other containers are attached to this network right now.';
  }
  const listed = peers.slice(0, PEER_LIMIT).map(peerLine);
  const rest = peers.length - PEER_LIMIT;
  const more = rest > 0 ? ` and ${rest} more` : '';
  return `- Sibling containers reachable by name and alias: ${listed.join(', ')}${more}.`;
}

function peerLine(peer: RuntimePromptContainerPeer): string {
  const names = [peer.name, ...peer.aliases].join(' / ');
  return peer.address === null ? names : `${names} (${peer.address})`;
}
