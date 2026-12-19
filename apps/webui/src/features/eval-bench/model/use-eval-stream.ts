import { isTerminalEvalStreamEvent } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useReducer, useRef, useState } from 'react';
import {
  evalBenchesQueryKey,
  evalBenchQuery,
  evalBenchQueryKey,
  evalResultQueryKey,
  evalStreamUrl,
} from '@/shared/api/eval-bench';
import { evalBenchScoresQueryKey } from '@/shared/api/eval-lab';
import { evalBenchReportQueryKey, evalBenchTraceRootQueryKey } from '@/shared/api/eval-lab-report';
import { watchEventSource } from '@/shared/api/sse';
import {
  createEvalStreamState,
  type EvalStreamStatus,
  evalStreamReducer,
  parseEvalChange,
  parseEvalFrame,
} from './eval-stream-state';

export type {
  EvalNoticeItem,
  EvalReasoningItem,
  EvalRunTranscript,
  EvalStreamAction,
  EvalStreamState,
  EvalStreamStatus,
  EvalTextItem,
  EvalToolItem,
  EvalToolStatus,
  EvalTranscriptItem,
} from './eval-stream-state';
export { createEvalStreamState } from './eval-stream-state';

const MAX_STREAM_RECOVERY_ATTEMPTS = 3;

export function useEvalStream(orgId: string, benchId: string) {
  const [streamStart, setStreamStart] = useState(() => ({ seq: 0, nonce: 0 }));
  const [state, dispatch] = useReducer(evalStreamReducer, 0, createEvalStreamState);
  const [status, setStatus] = useState<EvalStreamStatus>('connecting');
  const [protocolError, setProtocolError] = useState(false);
  const recoveryAttempts = useRef(0);
  const recovering = useRef(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!orgId || !benchId) {
      return;
    }
    let cancelled = false;
    const url = evalStreamUrl(orgId, benchId, streamStart.seq, streamStart.nonce);
    const invalidateSnapshot = () => {
      void queryClient.invalidateQueries({ queryKey: evalBenchQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchScoresQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalResultQueryKey(orgId, benchId) });
    };
    const invalidateExperimentData = () => {
      void queryClient.invalidateQueries({ queryKey: evalBenchReportQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchTraceRootQueryKey(orgId, benchId) });
    };
    let invalidationTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleInvalidation = () => {
      if (invalidationTimer !== undefined) {
        return;
      }
      invalidationTimer = setTimeout(() => {
        invalidationTimer = undefined;
        invalidateSnapshot();
        invalidateExperimentData();
      }, 100);
    };
    const recoverFromSnapshot = () => {
      if (cancelled || recovering.current) {
        return;
      }
      if (recoveryAttempts.current >= MAX_STREAM_RECOVERY_ATTEMPTS) {
        return;
      }
      recovering.current = true;
      recoveryAttempts.current += 1;
      void queryClient
        .fetchQuery({ ...evalBenchQuery(orgId, benchId), staleTime: 0 })
        .then((snapshot) => {
          if (cancelled) {
            return;
          }
          dispatch({ type: 'resync', seq: snapshot.lastEventSeq });
          setStatus('connecting');
          setStreamStart((current) => ({ seq: snapshot.lastEventSeq, nonce: current.nonce + 1 }));
        })
        .catch(() => {
          if (!cancelled) {
            setStatus('error');
          }
        })
        .finally(() => {
          recovering.current = false;
        });
    };
    const unsubscribe = watchEventSource(
      url,
      'eval.event',
      (raw) => {
        const frame = parseEvalFrame(raw);
        if (!frame) {
          setProtocolError(true);
          recoverFromSnapshot();
          return;
        }
        recoveryAttempts.current = 0;
        setProtocolError(false);
        dispatch({ type: 'frame', frame });
        if (frame.event.type === 'run.started' || isTerminalEvalStreamEvent(frame.event)) {
          scheduleInvalidation();
        }
      },
      {
        orgId,
        onOpen: () => {
          setStatus('open');
          invalidateSnapshot();
          invalidateExperimentData();
        },
        onError: () => {
          setStatus('error');
        },
      },
    );
    const unsubscribeChanges = watchEventSource(
      url,
      'eval.change',
      (raw) => {
        const change = parseEvalChange(raw);
        if (!change) {
          setProtocolError(true);
          scheduleInvalidation();
          return;
        }
        recoveryAttempts.current = 0;
        setProtocolError(false);
        if (change.kind === 'bench.reset') {
          recovering.current = false;
          dispatch({ type: 'reset', seq: 0 });
          setStreamStart((current) => ({ seq: 0, nonce: current.nonce + 1 }));
          invalidateSnapshot();
          invalidateExperimentData();
          return;
        }
        scheduleInvalidation();
      },
      { orgId },
    );
    return () => {
      cancelled = true;
      if (invalidationTimer !== undefined) {
        clearTimeout(invalidationTimer);
      }
      unsubscribe();
      unsubscribeChanges();
    };
  }, [orgId, benchId, streamStart, queryClient]);

  const reset = () => {
    recoveryAttempts.current = 0;
    recovering.current = false;
    setProtocolError(false);
    setStatus('connecting');
    dispatch({ type: 'reset', seq: 0 });
    setStreamStart((current) => ({ seq: 0, nonce: current.nonce + 1 }));
  };

  return { state, status, protocolError, reset };
}
