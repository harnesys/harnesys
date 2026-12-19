export interface AssistantWindowPreferences {
  threadId: string | null;
  alwaysOnTop: boolean;
}

export interface AssistantWindowGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_PREFERENCES: AssistantWindowPreferences = {
  threadId: null,
  alwaysOnTop: false,
};

function preferencesKey(orgId: string, agentId: string): string {
  return `harnesys.assistant-window.v1.${encodeURIComponent(orgId)}.${encodeURIComponent(agentId)}`;
}

function geometryKey(orgId: string, agentId: string): string {
  return `harnesys.assistant-window.geometry.v1.${encodeURIComponent(orgId)}.${encodeURIComponent(agentId)}`;
}

export function readAssistantWindowPreferences(
  orgId: string,
  agentId: string,
): AssistantWindowPreferences {
  try {
    const raw = localStorage.getItem(preferencesKey(orgId, agentId));
    if (!raw) {
      return { ...DEFAULT_PREFERENCES };
    }
    const parsed = JSON.parse(raw) as Partial<AssistantWindowPreferences>;
    return {
      threadId: typeof parsed.threadId === 'string' && parsed.threadId ? parsed.threadId : null,
      alwaysOnTop: parsed.alwaysOnTop === true,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function writeAssistantWindowPreferences(
  orgId: string,
  agentId: string,
  preferences: AssistantWindowPreferences,
): void {
  try {
    localStorage.setItem(preferencesKey(orgId, agentId), JSON.stringify(preferences));
  } catch {
    // preferences are best-effort
  }
}

export function readAssistantWindowGeometry(
  orgId: string,
  agentId: string,
): AssistantWindowGeometry | null {
  try {
    const raw = localStorage.getItem(geometryKey(orgId, agentId));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<AssistantWindowGeometry>;
    if (
      typeof parsed.x !== 'number' ||
      typeof parsed.y !== 'number' ||
      typeof parsed.width !== 'number' ||
      typeof parsed.height !== 'number' ||
      !Number.isFinite(parsed.x) ||
      !Number.isFinite(parsed.y) ||
      !Number.isFinite(parsed.width) ||
      !Number.isFinite(parsed.height)
    ) {
      return null;
    }
    return {
      x: parsed.x,
      y: parsed.y,
      width: Math.max(320, parsed.width),
      height: Math.max(380, parsed.height),
    };
  } catch {
    return null;
  }
}

export function writeAssistantWindowGeometry(
  orgId: string,
  agentId: string,
  geometry: AssistantWindowGeometry,
): void {
  try {
    localStorage.setItem(geometryKey(orgId, agentId), JSON.stringify(geometry));
  } catch {
    // geometry is best-effort
  }
}
