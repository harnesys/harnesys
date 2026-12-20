import { describe, expect, test } from 'bun:test';
import {
  artifactContentUrl,
  artifactDownloadName,
  artifactLabel,
  artifactMeta,
  classifyArtifactError,
} from './run-artifacts';
import { ORG_ID } from './run-test-fixtures';

const ARTIFACT_ID = '99999999-9999-4999-8999-999999999999';

describe('run artifacts model', () => {
  test('prefers the org-scoped content endpoint for artifact ids', () => {
    const url = artifactContentUrl(ORG_ID, {
      id: ARTIFACT_ID,
      storageRef: 'workflows/artifacts/local-file',
    });
    expect(url).not.toBeNull();
    expect(url).toContain(`/api/orgs/${ORG_ID}/workflow-artifacts/${ARTIFACT_ID}/content`);

    const custom = artifactContentUrl(
      ORG_ID,
      { id: 'artifact/1', storageRef: 'ignored' },
      (orgId, artifactId) => `/custom/${orgId}/${artifactId}`,
    );
    expect(custom).toBe('/custom/44444444-4444-4444-8444-444444444444/artifact/1');
  });

  test('falls back to URL-like storage refs only without an artifact id', () => {
    expect(
      artifactContentUrl(ORG_ID, {
        id: '',
        storageRef: '/api/orgs/x/workflow-artifacts/y/content',
      }),
    ).toBe('/api/orgs/x/workflow-artifacts/y/content');
    expect(artifactContentUrl(ORG_ID, { id: '', storageRef: 'https://example.test/a.json' })).toBe(
      'https://example.test/a.json',
    );
    expect(
      artifactContentUrl(ORG_ID, { id: '', storageRef: 'workflows/artifacts/local.json' }),
    ).toBeNull();
  });

  test('formats labels, download names and metadata', () => {
    expect(artifactLabel({ id: ARTIFACT_ID, name: ' output.json ' })).toBe('output.json');
    expect(artifactLabel({ id: ARTIFACT_ID })).toBe('Artifact 99999999');

    expect(
      artifactDownloadName({ id: ARTIFACT_ID, name: 'output', contentType: 'application/json' }),
    ).toBe('output.json');
    expect(
      artifactDownloadName({ id: ARTIFACT_ID, name: 'notes', contentType: 'text/plain' }),
    ).toBe('notes.txt');
    expect(
      artifactDownloadName({
        id: ARTIFACT_ID,
        name: 'report.json',
        contentType: 'application/json',
      }),
    ).toBe('report.json');
    expect(
      artifactDownloadName({
        id: ARTIFACT_ID,
        name: 'a/b:c',
        contentType: 'application/octet-stream',
      }),
    ).toBe('a-b-c');

    expect(artifactMeta({ contentType: 'application/json', bytes: 2048, retention: '30d' })).toBe(
      'application/json · 2.0 KB · 30d',
    );
  });

  test('maps artifact 404/403 failures to clear messages', () => {
    expect(classifyArtifactError({ status: 404, message: 'Not Found' })).toMatchObject({
      kind: 'not_found',
      title: 'Artifact not found',
    });
    expect(classifyArtifactError({ status: 403, message: 'Forbidden' })).toMatchObject({
      kind: 'forbidden',
      title: 'Not allowed',
    });
    expect(classifyArtifactError({ status: 500, message: 'Storage unavailable' })).toMatchObject({
      kind: 'other',
      title: 'Could not load artifact',
      description: 'Storage unavailable',
    });
  });
});
