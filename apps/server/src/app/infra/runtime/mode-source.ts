import { DEFAULT_MODE_ID } from '@harnesys/studio-shared';
import type { ModeSource } from 'harnesys';

/**
 * Layers the runtime composition binds a run's mode from. `'run'` is runtime-internal: it comes
 * from `options.mode`, so no read model built on `AgentsCatalogPort` can ever observe it.
 */
export type RuntimeModeSource = 'run' | ModeSource;

/** Layers a read model may attribute a run's mode to: the same chain without the run layer. */
export interface BoundModeSourceInput {
  threadMode?: string | null;
  agentDefaultModeId?: string | null;
}

export interface ModeSourceInput extends BoundModeSourceInput {
  runMode?: string | null;
}

export interface ResolvedModeSource {
  modeId: string | null;
  source: RuntimeModeSource;
}

/** Attribution a read model emits: the mode the run gets, plus the layer that binds it. */
export interface ActiveModeSource {
  modeId: string | null;
  source: ModeSource;
}

/**
 * `true`: the id names a mode the run gets. `false`: it names none. `undefined`: the host cannot
 * confirm, so no attribution may be claimed.
 */
export type ModeExistence = (modeId: string) => boolean | undefined;

/**
 * The binding the runtime hands to mode resolution: the first layer that binds an id, verbatim.
 * A non-null binding suppresses the layers below it — `modeOf` in `prepare-org-target.presets.ts`
 * early-returns for `DEFAULT_MODE_ID` and for ids that are neither an agent-local mode nor an org
 * preset, so a dangling binding leaves the run with no mode rather than with the next layer.
 */
export function resolveModeSource(input: ModeSourceInput): ResolvedModeSource {
  if (input.runMode != null) {
    return { modeId: input.runMode, source: 'run' };
  }
  const bound = boundOf(input);
  return bound === undefined ? { modeId: null, source: 'none' } : bound;
}

/**
 * The same precedence normalized to what the run actually gets, for a read model that names it.
 * A binding that resolves to nothing is reported as none instead of as the id the run never
 * receives; a binding the host cannot confirm returns undefined so the caller omits the
 * attribution rather than guessing.
 */
export function resolveActiveModeSource(
  input: BoundModeSourceInput,
  modeExists: ModeExistence,
): ActiveModeSource | undefined {
  const bound = boundOf(input);
  if (bound === undefined || bound.modeId === DEFAULT_MODE_ID) {
    return { modeId: null, source: 'none' };
  }
  const exists = modeExists(bound.modeId);
  if (exists === undefined) {
    return undefined;
  }
  return exists ? bound : { modeId: null, source: 'none' };
}

function boundOf(input: BoundModeSourceInput): { modeId: string; source: ModeSource } | undefined {
  if (input.threadMode != null) {
    return { modeId: input.threadMode, source: 'thread' };
  }
  if (input.agentDefaultModeId != null) {
    return { modeId: input.agentDefaultModeId, source: 'agent-default' };
  }
  return undefined;
}
