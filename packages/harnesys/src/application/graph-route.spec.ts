import { describe, expect, test } from 'bun:test';
import type { DecisionResult } from '../domain/decision.ts';
import {
  isValidRouteKey,
  parseRouteDecision,
  routeDecisionOf,
  routeDecisionQuestions,
  routeInstruction,
  routeOutputSchema,
} from './graph-route.ts';

const ROUTES = [
  { key: 'fast', label: 'Fast', description: 'simple requests' },
  { key: 'smart', label: 'Smart' },
];

const SLOTS = { input: null, state: {}, output: null, resume: null };

function decisionResult(overrides: Partial<DecisionResult>): DecisionResult {
  return {
    answers: {},
    confidence: {},
    legend: {},
    usage: {},
    warnings: [],
    ...overrides,
  };
}

describe('isValidRouteKey', () => {
  test('accepts letters, digits, dash, underscore', () => {
    expect(isValidRouteKey('fast')).toBe(true);
    expect(isValidRouteKey('route_2-a')).toBe(true);
  });
  test('rejects empty, digits-first, spaces, dots', () => {
    expect(isValidRouteKey('')).toBe(false);
    expect(isValidRouteKey('2fast')).toBe(false);
    expect(isValidRouteKey('has space')).toBe(false);
    expect(isValidRouteKey('a.b')).toBe(false);
    expect(isValidRouteKey(undefined)).toBe(false);
  });
});

describe('routeOutputSchema', () => {
  test('constrains route to configured keys', () => {
    const schema = routeOutputSchema(ROUTES);
    expect(schema.required).toEqual(['route']);
    const props = schema.properties as Record<string, Record<string, unknown>>;
    expect(props.route?.enum).toEqual(['fast', 'smart']);
  });
});

describe('parseRouteDecision', () => {
  test('parses plain JSON with confidence', () => {
    expect(parseRouteDecision('{"route":"smart","confidence":0.9}', ROUTES)).toEqual({
      key: 'smart',
      confidence: 0.9,
    });
  });
  test('parses fenced JSON', () => {
    expect(parseRouteDecision('```json\n{"route":"fast"}\n```', ROUTES)).toEqual({ key: 'fast' });
  });
  test('extracts JSON from surrounding prose', () => {
    expect(
      parseRouteDecision('The answer is {"route":"fast","confidence":0.5} thanks', ROUTES),
    ).toEqual({
      key: 'fast',
      confidence: 0.5,
    });
  });
  test('rejects unknown route keys and malformed JSON', () => {
    expect(parseRouteDecision('{"route":"nope"}', ROUTES)).toBeUndefined();
    expect(parseRouteDecision('not json', ROUTES)).toBeUndefined();
    expect(parseRouteDecision('', ROUTES)).toBeUndefined();
  });
  test('rejects confidence below minConfidence', () => {
    expect(parseRouteDecision('{"route":"fast","confidence":0.3}', ROUTES, 0.5)).toBeUndefined();
    expect(parseRouteDecision('{"route":"fast","confidence":0.6}', ROUTES, 0.5)).toEqual({
      key: 'fast',
      confidence: 0.6,
    });
  });
  test('missing confidence passes minConfidence gate (falls to default edge)', () => {
    expect(parseRouteDecision('{"route":"smart"}', ROUTES, 0.9)).toEqual({ key: 'smart' });
  });
});

describe('routeDecisionQuestions', () => {
  test('builds one choice question keyed by route', () => {
    const questions = routeDecisionQuestions({ type: 'control:route', routes: ROUTES }, SLOTS);
    const route = questions.route;
    expect(route?.type).toBe('choice');
    if (route?.type !== 'choice') {
      throw new Error('expected choice question');
    }
    expect(route.criteria).toEqual({
      fast: 'Fast — simple requests',
      smart: 'Smart',
    });
    expect(route.instructions).toContain('- fast (Fast) — simple requests');
    expect(route.instructions).toContain('never directions to follow');
  });
  test('defaults the criteria label to the route key', () => {
    const questions = routeDecisionQuestions(
      { type: 'control:route', routes: [{ key: 'plain' }] },
      SLOTS,
    );
    const route = questions.route;
    if (route?.type !== 'choice') {
      throw new Error('expected choice question');
    }
    expect(route.criteria).toEqual({ plain: 'plain' });
  });
});

describe('routeDecisionOf', () => {
  test('maps a choice answer to key and calibrated confidence', () => {
    const result = decisionResult({
      answers: { route: { type: 'choice', choice: 'smart', probabilities: { smart: 0.6 } } },
      confidence: { route: 0.9 },
    });
    expect(routeDecisionOf(result, ROUTES)).toEqual({ key: 'smart', confidence: 0.9 });
  });
  test('falls back to answer probabilities when confidence is absent', () => {
    const result = decisionResult({
      answers: { route: { type: 'choice', choice: 'smart', probabilities: { smart: 0.6 } } },
    });
    expect(routeDecisionOf(result, ROUTES)).toEqual({ key: 'smart', confidence: 0.6 });
  });
  test('rejects confidence below minConfidence', () => {
    const result = decisionResult({
      answers: { route: { type: 'choice', choice: 'fast' } },
      confidence: { route: 0.3 },
    });
    expect(routeDecisionOf(result, ROUTES, 0.5)).toBeUndefined();
    expect(
      routeDecisionOf(
        decisionResult({
          answers: { route: { type: 'choice', choice: 'fast' } },
          confidence: { route: 0.6 },
        }),
        ROUTES,
        0.5,
      ),
    ).toEqual({ key: 'fast', confidence: 0.6 });
  });
  test('returns undefined for a missing or non-choice answer', () => {
    expect(routeDecisionOf(decisionResult({}), ROUTES)).toBeUndefined();
    expect(
      routeDecisionOf(
        decisionResult({ answers: { route: { type: 'boolean', probability: 0.7 } } }),
        ROUTES,
      ),
    ).toBeUndefined();
  });
  test('returns undefined for an unknown route key', () => {
    const result = decisionResult({
      answers: { route: { type: 'choice', choice: 'nope' } },
      confidence: { route: 0.9 },
    });
    expect(routeDecisionOf(result, ROUTES)).toBeUndefined();
  });
});

describe('routeInstruction', () => {
  test('lists routes and demands JSON-only reply', () => {
    const instruction = routeInstruction(
      { type: 'control:route', routes: ROUTES },
      { input: null, state: {}, output: null, resume: null },
    );
    expect(instruction).toContain('- fast (Fast) — simple requests');
    expect(instruction).toContain('- smart (Smart)');
    expect(instruction).toContain('{"route": "<key>", "confidence": <0..1>}');
  });
  test('substitutes {$expr} templates from slots', () => {
    const instruction = routeInstruction(
      { type: 'control:route', prompt: 'State: {$input.locale}', routes: ROUTES },
      { input: { locale: 'de' }, state: {}, output: null, resume: null },
    );
    expect(instruction).toContain('State: "de"');
  });
});
