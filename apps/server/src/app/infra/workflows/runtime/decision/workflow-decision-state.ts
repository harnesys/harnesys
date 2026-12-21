import type { Experimental_DecisionStatePart, JSONValue } from 'ai';
import { DECISION_IMAGE_MEDIA_TYPES, type DecisionState } from 'harnesys';
import { WorkflowDecisionStepError } from '../../../../domain/workflow/run/workflow-decision.port.ts';

export interface DecodedDecisionImage {
  mediaType: (typeof DECISION_IMAGE_MEDIA_TYPES)[number];
  bytes: Uint8Array;
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export function decodeDecisionImageDataUrl(entry: string): DecodedDecisionImage {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(entry);
  const mediaType = match?.[1];
  const payload = match?.[2];
  if (mediaType === undefined || payload === undefined) {
    throw new WorkflowDecisionStepError(
      'decision_failed',
      'decision image must be a base64 data URL: data:image/png;base64,<payload> or data:image/jpeg;base64,<payload>',
    );
  }
  const normalized = mediaType.toLowerCase();
  if (!(DECISION_IMAGE_MEDIA_TYPES as readonly string[]).includes(normalized)) {
    throw new WorkflowDecisionStepError(
      'decision_failed',
      `unsupported decision image type ${mediaType}: decisions accept ${DECISION_IMAGE_MEDIA_TYPES.join(' or ')}`,
      { mediaType },
    );
  }
  if (!BASE64_PATTERN.test(payload)) {
    throw new WorkflowDecisionStepError(
      'decision_failed',
      `decision image data URL payload is not valid base64 (${normalized})`,
      { mediaType: normalized },
    );
  }
  return {
    mediaType: normalized as DecodedDecisionImage['mediaType'],
    bytes: new Uint8Array(Buffer.from(payload, 'base64')),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Builds the decision state parts expected by `evaluateDecision`.
 * File state parts carry decoded bytes: the SDK/provider adapters require binary data,
 * while workflow definitions carry base64 data URLs.
 */
export function buildWorkflowDecisionState(
  state: string | Record<string, unknown>,
  images?: string[],
): DecisionState {
  const decodedImages = (images ?? []).map((image) => clonePartOfImage(image));
  if (decodedImages.length === 0 && (typeof state === 'string' || isPlainObject(state))) {
    return state as unknown as DecisionState;
  }
  const parts: Experimental_DecisionStatePart[] = [];
  if (typeof state === 'string') {
    parts.push({ type: 'text', text: state });
  } else {
    parts.push({ type: 'json', value: state as JSONValue });
  }
  parts.push(...decodedImages);
  return parts as unknown as DecisionState;
}

function clonePartOfImage(image: string): Experimental_DecisionStatePart {
  const decoded = decodeDecisionImageDataUrl(image);
  return {
    type: 'file',
    mediaType: decoded.mediaType,
    data: decoded.bytes,
  } as Experimental_DecisionStatePart;
}
