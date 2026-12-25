import type {
  WorkflowAgentExecutionModel,
  WorkflowAgentLlmCall,
  WorkflowAgentToolCall,
} from '@harnesys/contracts';
import {
  formatCacheTokens,
  formatCompactCount,
  formatRunDuration,
  formatWorkflowUsd,
} from './run-format';

export type AgentToolCallStatus = 'requested' | 'running' | 'completed' | 'failed' | 'skipped';

export interface AgentExecutionUsage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export function formatAgentModel(model: WorkflowAgentExecutionModel | null): string {
  if (model === null) {
    return 'default';
  }
  const provider = model.provider?.trim() ?? '';
  const name = model.model?.trim() ?? '';
  let label: string;
  if (provider.length > 0 && name.length > 0) {
    label = `${provider}/${name}`;
  } else if (name.length > 0) {
    label = name;
  } else if (provider.length > 0) {
    label = provider;
  } else {
    label = 'default';
  }
  const effort = model.effort?.trim() ?? '';
  if (effort.length > 0) {
    label = `${label} · effort ${effort}`;
  }
  return label;
}

export function formatAgentUsage(usage: AgentExecutionUsage): string {
  const tokens = usage.inputTokens + usage.outputTokens;
  return `${usage.modelCalls} LLM calls · ${formatCompactCount(tokens)} tokens · ${formatWorkflowUsd(usage.costUsd)}`;
}

export function formatLlmCallSummary(call: WorkflowAgentLlmCall): string {
  const parts = [
    `LLM #${call.index + 1}`,
    call.model ?? 'default',
    `${formatCompactCount(call.promptTokens)}→${formatCompactCount(call.outputTokens)} tok`,
  ];
  if (call.cacheReadTokens > 0 || call.cacheWriteTokens > 0) {
    parts.push(`cache ${formatCacheTokens(call.cacheReadTokens, call.cacheWriteTokens)}`);
  }
  if (call.durationMs !== null) {
    parts.push(formatRunDuration(call.durationMs));
  }
  if (call.costUsd !== null) {
    parts.push(formatWorkflowUsd(call.costUsd));
  }
  if (call.status === 'failed') {
    parts.push('failed');
  } else if (call.status === 'running') {
    parts.push('running');
  }
  const finishReason = call.finishReason?.trim() ?? '';
  if (finishReason.length > 0) {
    parts.push(finishReason);
  }
  return parts.join(' · ');
}

export function formatTimelineLlmCall(call: WorkflowAgentLlmCall): string {
  const parts = [
    `LLM #${call.index + 1}`,
    call.model ?? 'default',
    `${formatCompactCount(call.promptTokens)}→${formatCompactCount(call.outputTokens)} tok`,
  ];
  if (call.durationMs !== null) {
    parts.push(formatRunDuration(call.durationMs));
  }
  if (call.costUsd !== null) {
    parts.push(formatWorkflowUsd(call.costUsd));
  }
  if (call.status === 'failed') {
    parts.push('failed');
  }
  return parts.join(' · ');
}

export function formatToolCallSummary(call: WorkflowAgentToolCall): string {
  const parts = [call.name, call.status];
  if (call.durationMs !== null) {
    parts.push(formatRunDuration(call.durationMs));
  }
  return parts.join(' · ');
}

export function toolCallStatusClass(status: AgentToolCallStatus): string {
  switch (status) {
    case 'failed':
      return 'text-destructive';
    case 'completed':
      return 'text-status-ok';
    case 'running':
      return 'text-live';
    default:
      return 'text-muted-foreground';
  }
}

export function agentInitial(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? '';
  if (trimmed.length === 0) {
    return '?';
  }
  return trimmed.slice(0, 1).toUpperCase();
}

export function toolListDiffers(
  declared: readonly string[],
  effective: readonly string[],
): boolean {
  if (declared.length !== effective.length) {
    return true;
  }
  const effectiveSet = new Set(effective);
  const declaredSet = new Set(declared);
  if (effectiveSet.size !== declaredSet.size) {
    return true;
  }
  for (const tool of declaredSet) {
    if (!effectiveSet.has(tool)) {
      return true;
    }
  }
  return false;
}
