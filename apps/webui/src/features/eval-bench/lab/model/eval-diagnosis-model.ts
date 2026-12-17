import type { EvalDiagnosisHint, EvalFailureTaxonomy } from '@harnesys/contracts';

export function taxonomyLabel(code: EvalFailureTaxonomy): string {
  if (code === 'run_failed') {
    return 'Run failed';
  }
  if (code === 'timed_out') {
    return 'Timed out';
  }
  if (code === 'cancelled') {
    return 'Cancelled';
  }
  if (code === 'no_final_text') {
    return 'No final text';
  }
  if (code === 'missed_check') {
    return 'Missed check';
  }
  if (code === 'wrong_tool') {
    return 'Wrong tool';
  }
  if (code === 'tool_loop') {
    return 'Tool loop';
  }
  if (code === 'tool_errors') {
    return 'Tool errors';
  }
  if (code === 'context_blowup') {
    return 'Context blow-up';
  }
  if (code === 'artifact_missing') {
    return 'Artifact missing';
  }
  if (code === 'artifact_mismatch') {
    return 'Artifact mismatch';
  }
  return 'Low judge score';
}

export function hintLabel(hint: EvalDiagnosisHint): string {
  if (hint.kind === 'task_gap') {
    return 'Task gap';
  }
  if (hint.kind === 'variant_instability') {
    return 'Variant instability';
  }
  return 'Environment or grader signal';
}

export function taxonomyBadgeClass(code: EvalFailureTaxonomy): string {
  if (code === 'missed_check' || code === 'artifact_mismatch' || code === 'artifact_missing') {
    return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
  }
  if (code === 'low_judge_score') {
    return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
  }
  if (code === 'wrong_tool' || code === 'tool_loop' || code === 'tool_errors') {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  return 'border-destructive/30 bg-destructive/10 text-destructive';
}

export function warningLabel(code: string): string {
  if (code === 'cost_cap_unverified') {
    return 'Cost cap unverified: some settled runs report unavailable cost.';
  }
  if (code === 'shared_agent_isolation') {
    return 'Base-agent participants share agent memory across repeats.';
  }
  return code;
}
