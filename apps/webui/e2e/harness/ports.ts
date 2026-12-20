export const DEFAULT_E2E_SERVER_PORT = 47801;
export const DEFAULT_E2E_WEBUI_PORT = 47802;

export interface E2ePorts {
  apiPort: number;
  uiPort: number;
}

function readPort(raw: string | undefined, fallback: number): number {
  const value = Number(raw ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    return fallback;
  }
  return value;
}

export function resolveE2ePorts(env: Record<string, string | undefined> = process.env): E2ePorts {
  const apiPort = readPort(env.E2E_SERVER_PORT, DEFAULT_E2E_SERVER_PORT);
  let uiPort = readPort(env.E2E_WEBUI_PORT, DEFAULT_E2E_WEBUI_PORT);
  if (uiPort === apiPort) {
    uiPort = apiPort === 65535 ? apiPort - 1 : apiPort + 1;
  }
  return { apiPort, uiPort };
}

export function apiUrlOf(ports: E2ePorts): string {
  return `http://127.0.0.1:${ports.apiPort}`;
}

export function uiUrlOf(ports: E2ePorts): string {
  return `http://127.0.0.1:${ports.uiPort}`;
}
