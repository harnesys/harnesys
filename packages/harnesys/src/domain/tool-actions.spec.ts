import { describe, expect, test } from 'bun:test';
import {
  isToolActionPermissionKey,
  isToolPolicyKey,
  parseToolActionPermissionKey,
  parseToolPolicyKey,
  toolActionNames,
  toolActionOf,
  toolActionPermissionKey,
  toolActionSchemaIsDynamic,
  toolPermissionKey,
} from './tool-actions.ts';

const SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['read', 'write', 3, ''] },
    value: { type: 'string' },
  },
  required: ['action'],
};

describe('tool action schema helpers', () => {
  test('reads string values from a flat action enum', () => {
    expect(toolActionNames(SCHEMA)).toEqual(['read', 'write']);
    expect(toolActionNames({ type: 'object', properties: { action: { type: 'string' } } })).toEqual(
      [],
    );
    expect(toolActionNames(undefined)).toEqual([]);
  });

  test('accepts only declared action values from object input', () => {
    expect(toolActionOf(SCHEMA, { action: 'read' })).toBe('read');
    expect(toolActionOf(SCHEMA, { action: 'delete' })).toBeUndefined();
    expect(toolActionOf(SCHEMA, 'read')).toBeUndefined();
    expect(toolActionOf(SCHEMA, { value: 'read' })).toBeUndefined();
  });

  test('detects free-form action schemas and accepts non-empty action strings', () => {
    const dynamic = {
      type: 'object',
      properties: {
        instanceId: { type: 'string' },
        action: { type: 'string', minLength: 1 },
      },
      required: ['action'],
    };
    expect(toolActionSchemaIsDynamic(dynamic)).toBe(true);
    expect(toolActionSchemaIsDynamic(SCHEMA)).toBe(false);
    expect(toolActionSchemaIsDynamic({ type: 'object', properties: { action: {} } })).toBe(false);
    expect(toolActionNames(dynamic)).toEqual([]);
    expect(toolActionOf(dynamic, { action: 'rotate_secret' })).toBe('rotate_secret');
    expect(toolActionOf(dynamic, { action: '' })).toBeUndefined();
    expect(toolActionOf(dynamic, { action: 3 })).toBeUndefined();
    expect(toolActionOf(dynamic, {})).toBeUndefined();
  });

  test('an enum schema never matches undeclared actions or falls back to dynamic', () => {
    const invalidEnum = {
      type: 'object',
      properties: { action: { type: 'string', enum: [3, ''] } },
    };
    expect(toolActionSchemaIsDynamic(invalidEnum)).toBe(false);
    expect(toolActionOf(invalidEnum, { action: 'read' })).toBeUndefined();
  });

  test('builds and parses namespaced per-action permission keys', () => {
    const key = toolActionPermissionKey('terminal', 'spawn');
    expect(key).toBe('tool:terminal:spawn');
    expect(parseToolActionPermissionKey(key)).toEqual({ tool: 'terminal', action: 'spawn' });
    expect(isToolActionPermissionKey(key)).toBe(true);
    expect(isToolActionPermissionKey('process')).toBe(false);
    expect(isToolActionPermissionKey('tool:missing-action')).toBe(false);
  });

  test('builds and parses tool-level policy keys distinct from action keys', () => {
    const toolKey = toolPermissionKey('shell');
    expect(toolKey).toBe('tool:shell');
    expect(parseToolPolicyKey(toolKey)).toEqual({ kind: 'tool', tool: 'shell' });
    expect(parseToolPolicyKey('tool:terminal:spawn')).toEqual({
      kind: 'action',
      tool: 'terminal',
      action: 'spawn',
    });
    expect(isToolPolicyKey(toolKey)).toBe(true);
    expect(isToolPolicyKey('tool:terminal:spawn')).toBe(true);
    expect(isToolPolicyKey('process')).toBe(false);
    expect(isToolPolicyKey('tool:')).toBe(false);
    expect(isToolPolicyKey('tool:terminal:')).toBe(false);
  });
});
