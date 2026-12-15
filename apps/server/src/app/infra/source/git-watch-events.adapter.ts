import { Injectable } from '@harnesys/brix';
import type {
  EventsWatchGitFileStatusFrame,
  EventsWatchGitSummaryFrame,
  GitFileStatusResponse,
  GitSourceSummary,
} from '@harnesys/studio-shared';
import { GIT_WATCH_COALESCE_MS } from '../../../const.ts';
import { GetGitFileStatusUseCase } from '../../application/source/get-git-file-status.use-case.ts';
import { GetGitSourceSummaryUseCase } from '../../application/source/get-git-source-summary.use-case.ts';
import { RefreshGitFileStatusUseCase } from '../../application/source/refresh-git-file-status.use-case.ts';
import { GitWatchEventsPort } from '../../domain/source/git-watch-events.port.ts';
import { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';
import { trace } from '../../libs/trace.ts';

interface SourceWatchState {
  orgId: string;
  sourceId: string;
  paths: Set<string>;
  needFullStatus: boolean;
  needSummary: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
}

interface WatchBatch {
  fullStatus: boolean;
  summary: boolean;
  paths: string[];
}

@Injectable()
export class GitWatchEventsAdapter extends GitWatchEventsPort {
  private readonly summaryListeners = new Set<(frame: EventsWatchGitSummaryFrame) => void>();
  private readonly fileStatusListeners = new Set<(frame: EventsWatchGitFileStatusFrame) => void>();
  private readonly states = new Map<string, SourceWatchState>();

  constructor(
    private readonly sourceWatchEvents: SourceWatchEventsPort,
    private readonly getGitFileStatus: GetGitFileStatusUseCase,
    private readonly refreshGitFileStatus: RefreshGitFileStatusUseCase,
    private readonly getGitSourceSummary: GetGitSourceSummaryUseCase,
  ) {
    super();
    this.sourceWatchEvents.subscribe((frame) => {
      const state = this.stateFor(frame.orgId, frame.sourceId);
      if (frame.event.kind === 'git') {
        state.needFullStatus = true;
        state.needSummary = true;
      } else if (frame.event.kind === 'fs') {
        this.applyFsEvent(state, frame.event.changedPath);
      } else {
        return;
      }
      this.schedule(state);
    });
  }

  subscribe(listener: (frame: EventsWatchGitSummaryFrame) => void): () => void {
    this.summaryListeners.add(listener);
    return () => this.summaryListeners.delete(listener);
  }

  publish(orgId: string, summary: GitSourceSummary): void {
    const frame: EventsWatchGitSummaryFrame = { orgId, summary };
    for (const listener of [...this.summaryListeners]) {
      try {
        listener(frame);
      } catch (err) {
        trace('git-watch-events', 'summary listener error', { error: String(err) });
      }
    }
  }

  subscribeFileStatus(listener: (frame: EventsWatchGitFileStatusFrame) => void): () => void {
    this.fileStatusListeners.add(listener);
    return () => this.fileStatusListeners.delete(listener);
  }

  publishFileStatus(frame: EventsWatchGitFileStatusFrame): void {
    for (const listener of [...this.fileStatusListeners]) {
      try {
        listener(frame);
      } catch (err) {
        trace('git-watch-events', 'file-status listener error', { error: String(err) });
      }
    }
  }

  private applyFsEvent(state: SourceWatchState, changedPath: string | undefined): void {
    if (!changedPath) {
      state.needFullStatus = true;
      return;
    }
    if (isIgnoreFile(changedPath)) {
      state.needFullStatus = true;
      return;
    }
    state.paths.add(changedPath);
  }

  private stateFor(orgId: string, sourceId: string): SourceWatchState {
    const key = `${orgId}\0${sourceId}`;
    const existing = this.states.get(key);
    if (existing) {
      return existing;
    }
    const state: SourceWatchState = {
      orgId,
      sourceId,
      paths: new Set(),
      needFullStatus: false,
      needSummary: false,
      timer: null,
      running: false,
    };
    this.states.set(key, state);
    return state;
  }

  private schedule(state: SourceWatchState): void {
    if (state.timer || state.running) {
      return;
    }
    state.timer = setTimeout(() => {
      state.timer = null;
      void this.flush(state);
    }, GIT_WATCH_COALESCE_MS);
  }

  private takeBatch(state: SourceWatchState): WatchBatch | null {
    const fullStatus = state.needFullStatus;
    const summary = state.needSummary;
    const paths = fullStatus ? [] : [...state.paths];
    state.needFullStatus = false;
    state.needSummary = false;
    state.paths.clear();
    if (!fullStatus && !summary && paths.length === 0) {
      return null;
    }
    return { fullStatus, summary, paths };
  }

  private hasPending(state: SourceWatchState): boolean {
    return state.needFullStatus || state.needSummary || state.paths.size > 0;
  }

  private async flush(state: SourceWatchState): Promise<void> {
    if (state.running) {
      return;
    }
    const batch = this.takeBatch(state);
    if (!batch) {
      return;
    }
    state.running = true;
    try {
      await this.applyBatch(state, batch);
    } catch (err) {
      trace('git-watch-events', 'flush failed', {
        orgId: state.orgId,
        sourceId: state.sourceId,
        error: String(err),
      });
    } finally {
      state.running = false;
      if (this.hasPending(state)) {
        this.schedule(state);
      }
    }
  }

  private async applyBatch(state: SourceWatchState, batch: WatchBatch): Promise<void> {
    if (batch.fullStatus) {
      const [status, sourceSummary] = await Promise.all([
        this.getGitFileStatus.execute({ orgId: state.orgId, sourceId: state.sourceId }),
        batch.summary
          ? this.getGitSourceSummary.execute({ orgId: state.orgId, sourceId: state.sourceId })
          : null,
      ]);
      this.publishFileStatus(frameFromStatus(state.orgId, state.sourceId, status));
      if (sourceSummary) {
        this.publish(state.orgId, sourceSummary);
      }
      return;
    }
    if (batch.summary) {
      this.publish(
        state.orgId,
        await this.getGitSourceSummary.execute({
          orgId: state.orgId,
          sourceId: state.sourceId,
        }),
      );
      return;
    }
    const status = await this.refreshGitFileStatus.execute({
      orgId: state.orgId,
      sourceId: state.sourceId,
      changedPaths: batch.paths,
    });
    if (status) {
      this.publishFileStatus(frameFromStatus(state.orgId, state.sourceId, status));
    }
  }
}

function frameFromStatus(
  orgId: string,
  sourceId: string,
  status: GitFileStatusResponse,
): EventsWatchGitFileStatusFrame {
  return {
    orgId,
    sourceId,
    map: status.map,
    stagedPaths: status.stagedPaths,
    unstagedPaths: status.unstagedPaths,
  };
}

function isIgnoreFile(path: string): boolean {
  return path === '.gitignore' || path.endsWith('/.gitignore');
}
