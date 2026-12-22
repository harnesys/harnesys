import path from 'node:path';
import { resolveToolOutputSettings } from '../../domain/tool-output.ts';
import type { ToolContext } from '../../ports/tools.ts';

export interface OutputBudget {
  maxChars: number;
  headChars: number;
  tailChars: number;
}

export function jobOutputDir(ctx: ToolContext): string {
  const threadDir = ctx.paths.threadDir;
  if (threadDir !== undefined && threadDir !== '') {
    return path.join(threadDir, 'tool-outputs');
  }
  return path.join(ctx.cwd, '.harnesys', 'job-outputs');
}

export function outputBudgetOf(ctx: ToolContext): OutputBudget {
  const settings = resolveToolOutputSettings(ctx.toolOutput);
  return {
    maxChars: settings.maxChars,
    headChars: settings.headChars,
    tailChars: settings.tailChars,
  };
}

export interface StreamSnapshot {
  head: string;
  tail: string;
  total: number;
}

export function streamSnapshotOf(text: string): StreamSnapshot {
  return { head: text, tail: text, total: text.length };
}

export function streamSnapshot(input: {
  head?: string;
  tail: string;
  total?: number;
}): StreamSnapshot {
  const total = input.total ?? input.tail.length;
  if (total <= input.tail.length) {
    return { head: input.tail, tail: input.tail, total };
  }
  return { head: input.head ?? '', tail: input.tail, total };
}

export interface ClipTextInput {
  text: string;
  jsonBudget: number;
  budget: OutputBudget;
  marker: (omittedStart: number, omittedChars: number) => string;
}

export interface ClippedText {
  text: string;
  clipped: boolean;
  omittedStart: number;
  omittedChars: number;
}

interface ClipPartsInput {
  head: string;
  tail: string;
  total: number;
  jsonBudget: number;
  budget: OutputBudget;
  marker: (omittedStart: number, omittedChars: number) => string;
}

function clipPartsToJsonBudget(input: ClipPartsInput): ClippedText {
  const { head, tail, total, budget, marker } = input;
  const complete = head.length >= total && tail.length >= total;
  if (complete && JSON.stringify(head).length <= input.jsonBudget) {
    return { text: head, clipped: false, omittedStart: 0, omittedChars: 0 };
  }
  const totalKept = budget.headChars + budget.tailChars;
  const headRatio = totalKept > 0 ? budget.headChars / totalKept : 0.5;
  const candidateAt = (
    rawKeep: number,
  ): { text: string; omittedStart: number; omittedChars: number } => {
    let headLen = Math.max(0, Math.floor(rawKeep * headRatio));
    let tailLen = Math.max(0, rawKeep - headLen);
    if (headLen > head.length) {
      headLen = head.length;
    }
    if (tailLen > tail.length) {
      tailLen = tail.length;
    }
    const kept = headLen + tailLen;
    const omittedChars = Math.max(0, total - kept);
    const candidate = `${head.slice(0, headLen)}${marker(headLen, omittedChars)}${tailLen > 0 ? tail.slice(-tailLen) : ''}`;
    return { text: candidate, omittedStart: headLen, omittedChars };
  };
  let best: { text: string; omittedStart: number; omittedChars: number } | null = null;
  if (JSON.stringify(candidateAt(0).text).length <= input.jsonBudget) {
    best = candidateAt(0);
  }
  let low = 1;
  let high = Math.min(Math.max(0, total - 1), head.length + tail.length);
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = candidateAt(mid);
    if (JSON.stringify(candidate.text).length <= input.jsonBudget) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (best !== null) {
    return {
      text: best.text,
      clipped: true,
      omittedStart: best.omittedStart,
      omittedChars: best.omittedChars,
    };
  }
  return {
    text: marker(0, total),
    clipped: true,
    omittedStart: 0,
    omittedChars: total,
  };
}

export function clipTextToJsonBudget(input: ClipTextInput): ClippedText {
  return clipPartsToJsonBudget({
    head: input.text,
    tail: input.text,
    total: input.text.length,
    jsonBudget: input.jsonBudget,
    budget: input.budget,
    marker: input.marker,
  });
}

export interface ClippedStreams {
  stdout: string;
  stderr: string;
  truncated: boolean;
}

function allocateBudgets(outSize: number, errSize: number, total: number): [number, number] {
  if (outSize === 0) {
    return [0, total];
  }
  if (errSize === 0) {
    return [total, 0];
  }
  const rawOut = Math.floor((total * outSize) / (outSize + errSize));
  const minShare = Math.min(160, Math.floor(total / 2));
  const out = Math.max(minShare, Math.min(total - minShare, rawOut));
  return [out, total - out];
}

function isComplete(stream: StreamSnapshot): boolean {
  return stream.head.length >= stream.total && stream.tail.length >= stream.total;
}

function estimateJsonSize(stream: StreamSnapshot, complete: boolean): number {
  if (stream.total === 0) {
    return 0;
  }
  return complete ? JSON.stringify(stream.head).length : stream.total;
}

export function clipStreamsForBudget(
  stdoutStream: StreamSnapshot,
  stderrStream: StreamSnapshot,
  ctx: ToolContext,
  markerFor: (stream: 'stdout' | 'stderr') => (start: number, omitted: number) => string,
): ClippedStreams {
  const budget = outputBudgetOf(ctx);
  const totalBudget = Math.max(300, budget.maxChars - 600);
  const outComplete = isComplete(stdoutStream);
  const errComplete = isComplete(stderrStream);
  const outSize = estimateJsonSize(stdoutStream, outComplete);
  const errSize = estimateJsonSize(stderrStream, errComplete);
  if (outComplete && errComplete && outSize + errSize <= totalBudget) {
    return { stdout: stdoutStream.tail, stderr: stderrStream.tail, truncated: false };
  }
  const [outBudget, errBudget] = allocateBudgets(outSize, errSize, totalBudget);
  const stdoutClip =
    !outComplete || outSize > outBudget
      ? clipPartsToJsonBudget({
          head: stdoutStream.head,
          tail: stdoutStream.tail,
          total: stdoutStream.total,
          jsonBudget: outBudget,
          budget,
          marker: markerFor('stdout'),
        })
      : { text: stdoutStream.tail, clipped: false, omittedStart: 0, omittedChars: 0 };
  const stderrClip =
    !errComplete || errSize > errBudget
      ? clipPartsToJsonBudget({
          head: stderrStream.head,
          tail: stderrStream.tail,
          total: stderrStream.total,
          jsonBudget: errBudget,
          budget,
          marker: markerFor('stderr'),
        })
      : { text: stderrStream.tail, clipped: false, omittedStart: 0, omittedChars: 0 };
  return {
    stdout: stdoutClip.text,
    stderr: stderrClip.text,
    truncated: stdoutClip.clipped || stderrClip.clipped,
  };
}

export function clipTerminalReadOutput(
  output: string,
  since: number,
  ctx: ToolContext,
  outputFile?: string,
): { output: string; clipped: boolean } {
  const budget = outputBudgetOf(ctx);
  const jsonBudget = Math.max(300, budget.maxChars - 900);
  const clipped = clipTextToJsonBudget({
    text: output,
    jsonBudget,
    budget,
    marker: (start, omitted) =>
      `\n… [${omitted} chars omitted; continue with since=${since + start}${outputFile === undefined ? '' : `; full output: ${outputFile}`}] …\n`,
  });
  return { output: clipped.text, clipped: clipped.clipped };
}
