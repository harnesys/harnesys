export type ModeSource = 'run' | 'thread' | 'agent-default' | 'none';

export interface ModeSourceInput {
  runMode?: string | null;
  threadMode?: string | null;
  agentDefaultModeId?: string | null;
}

export interface ResolvedModeSource {
  modeId: string | null;
  source: ModeSource;
}

export function resolveModeSource(input: ModeSourceInput): ResolvedModeSource {
  if (input.runMode != null) {
    return { modeId: input.runMode, source: 'run' };
  }
  if (input.threadMode != null) {
    return { modeId: input.threadMode, source: 'thread' };
  }
  if (input.agentDefaultModeId != null) {
    return { modeId: input.agentDefaultModeId, source: 'agent-default' };
  }
  return { modeId: null, source: 'none' };
}
