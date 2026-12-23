import { z } from 'zod';

export const MINIMAL_SPEC_EXAMPLE =
  '{"meta":{"name":"Example"},"graph":{"nodes":[{"id":"start","type":"start"},{"id":"done","type":"end"}],"edges":[{"id":"e1","from":"start","fromHandle":"out","to":"done"}]}}';

export const SPEC_FIELD = z
  .record(z.string(), z.unknown())
  .describe(
    `WorkflowSpec as a JSON object (never a JSON string): schemaVersion 1, meta { name }, graph { nodes, edges }, optional inputs/outputs JSON Schema, phases, budget. Minimal valid spec: ${MINIMAL_SPEC_EXAMPLE}. See workflow-authoring skill references/spec-reference.md; validated before writing with issues[] carrying path/nodeId/action.`,
  );
