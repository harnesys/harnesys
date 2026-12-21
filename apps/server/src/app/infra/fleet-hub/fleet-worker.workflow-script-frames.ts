import type { WSContext } from 'hono/ws';
import {
  parseWorkflowScriptEventPayload,
  WORKFLOW_SCRIPT_EVENT_TYPE,
  WorkflowScriptRunPort,
  workflowScriptRunIdOf,
} from '../../domain/fleet/workflow-script-run.port.ts';

export interface ScriptPeerLink {
  get(): { orgId: string; nodeId: string } | null;
}

export function isWorkflowScriptEventFrame(frame: Record<string, unknown>): boolean {
  if (frame.kind !== 'RUN_EVENT' || !Array.isArray(frame.events)) {
    return false;
  }
  return frame.events.some(
    (item) =>
      item !== null &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      (item as Record<string, unknown>).type === WORKFLOW_SCRIPT_EVENT_TYPE,
  );
}

export async function handleWorkflowScriptRunEvent(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: ScriptPeerLink,
  scriptRuns: WorkflowScriptRunPort,
): Promise<void> {
  const current = link.get();
  if (current === null) {
    ws.close(1008, 'connect first');
    return;
  }
  if (typeof frame.runId !== 'string' || !Array.isArray(frame.events)) {
    return;
  }
  const payloads = frame.events
    .map(parseWorkflowScriptEventPayload)
    .filter((item): item is NonNullable<typeof item> => item !== null);
  if (payloads.length === 0) {
    return;
  }
  const scriptId = payloads[0]?.scriptId ?? '';
  if (workflowScriptRunIdOf(scriptId) !== frame.runId) {
    return;
  }
  if (payloads.some((item) => item.scriptId !== scriptId)) {
    return;
  }
  const result = await scriptRuns.record({
    orgId: current.orgId,
    nodeId: current.nodeId,
    events: payloads,
  });
  try {
    ws.send(
      JSON.stringify({
        kind: 'RUN_EVENT_ACK',
        runId: frame.runId,
        accepted: result.accepted,
        lastSeq: result.lastSeq,
      }),
    );
  } catch {
    // ignore closed socket; worker will replay pending events
  }
}
