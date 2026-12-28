import type { SessionEvent } from 'harnesys';
import { finishByStatus, mapSessionEvent } from './ag-ui.mapper.events.ts';
import { ensureStarted } from './ag-ui.mapper.finish.ts';
import { type AgUiMapperOptions, createMapperState } from './ag-ui.mapper.state.ts';
import type { AgUiEvent, AgUiJsonPatchOperation } from './ag-ui.types.ts';

export type { AgUiFinishOptions } from './ag-ui.mapper.events.ts';
export type { AgUiMapperOptions } from './ag-ui.mapper.state.ts';

export interface AgUiMapper {
  start(): AgUiEvent[];
  map(event: SessionEvent): AgUiEvent[];
  finishForStatus(
    status: string | null | undefined,
    options?: { message?: string; interruptId?: string },
  ): AgUiEvent[];
  stateSnapshot(snapshot: unknown): AgUiEvent[];
  stateDelta(delta: AgUiJsonPatchOperation[]): AgUiEvent[];
  isClosed(): boolean;
}

export function createAgUiMapper(options: AgUiMapperOptions): AgUiMapper {
  const state = createMapperState(options);
  return {
    start() {
      const out: AgUiEvent[] = [];
      if (!state.closed) {
        ensureStarted(state, out);
      }
      return out;
    },
    map(event) {
      if (state.closed) {
        return [];
      }
      return mapSessionEvent(state, event);
    },
    finishForStatus(status, finishOptions = {}) {
      return finishByStatus(state, status, finishOptions);
    },
    stateSnapshot(snapshot) {
      const out: AgUiEvent[] = [];
      if (!state.closed) {
        ensureStarted(state, out);
        out.push({ type: 'STATE_SNAPSHOT', snapshot });
      }
      return out;
    },
    stateDelta(delta) {
      const out: AgUiEvent[] = [];
      if (!state.closed) {
        ensureStarted(state, out);
        out.push({ type: 'STATE_DELTA', delta });
      }
      return out;
    },
    isClosed() {
      return state.closed;
    },
  };
}
