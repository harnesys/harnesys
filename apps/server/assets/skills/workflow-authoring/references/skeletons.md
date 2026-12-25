# Copy-paste WorkflowSpec skeletons

Copy the closest skeleton below, replace ids/inputs/prompts/agentIds, then validate with
`workflow_def` action `validate` with `{ "spec": { ... } }` before action `create`/`update` and
`workflow_def` action `publish`. For standard scenarios prefer bundled templates (`workflow_template` actions
`list` + `instantiate` with `specOverride`) instead of writing a large spec from scratch.

Every JSON block is a complete, valid `WorkflowSpec` (`schemaVersion: 1`) that passes CORE
validation. Agent placeholder ids `11111111-1111-4111-8111-111111111101` must be replaced with a
real id from `agents_list`. Keep schemas strict (`type: "object"`, `properties`, `required`,
`additionalProperties: false`) and ask agent steps for JSON only.

## 1. Minimal (`start -> note -> end`)

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Minimal note workflow", "tags": ["minimal"] },
  "inputs": {
    "type": "object",
    "properties": { "target": { "type": "string" } },
    "required": ["target"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": { "summary": { "type": "string" } },
    "required": ["summary"],
    "additionalProperties": false
  },
  "phases": [{ "id": "main", "title": "Main" }],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      { "id": "note", "type": "note", "phase": "main", "text": "Preparing {{ inputs.target }}" },
      { "id": "done", "type": "end", "output": { "summary": "Completed for {{ inputs.target }}" } }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "note" },
      { "id": "e2", "from": "note", "fromHandle": "out", "to": "done" }
    ]
  }
}
```

## 2. Agent step with strict `outputSchema`

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Agent step workflow", "tags": ["agent"] },
  "inputs": {
    "type": "object",
    "properties": { "task": { "type": "string" } },
    "required": ["task"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": { "ok": { "type": "boolean" }, "summary": { "type": "string" } },
    "required": ["ok", "summary"],
    "additionalProperties": false
  },
  "phases": [{ "id": "analyze", "title": "Analyze" }],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "agent",
        "type": "agent",
        "phase": "analyze",
        "label": "Analyze task",
        "agentId": "11111111-1111-4111-8111-111111111101",
        "prompt": "Task: {{ inputs.task }}\nReturn ONLY JSON {\"ok\":true|false,\"summary\":\"...\"}.",
        "outputSchema": {
          "type": "object",
          "properties": { "ok": { "type": "boolean" }, "summary": { "type": "string" } },
          "required": ["ok", "summary"],
          "additionalProperties": false
        }
      },
      {
        "id": "done",
        "type": "end",
        "output": {
          "ok": "{{ steps.agent.output.ok }}",
          "summary": "{{ steps.agent.output.summary }}"
        }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "agent_failed",
        "message": "Agent step failed for task {{ inputs.task }}"
      }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "agent" },
      { "id": "e2", "from": "agent", "fromHandle": "out", "to": "done" },
      { "id": "e3", "from": "agent", "fromHandle": "error", "to": "failed" }
    ]
  }
}
```

## 3. Branch with cases, default edge and fail

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Branch workflow", "tags": ["branch"] },
  "inputs": {
    "type": "object",
    "properties": { "count": { "type": "integer" } },
    "required": ["count"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": { "result": { "type": "string" } },
    "required": ["result"],
    "additionalProperties": false
  },
  "phases": [{ "id": "route", "title": "Route" }],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "route",
        "type": "branch",
        "phase": "route",
        "cases": [
          { "id": "positive", "when": "inputs.count > 0", "label": "Positive count" },
          { "id": "negative", "when": "inputs.count < 0", "label": "Negative count" }
        ],
        "default": { "label": "Zero count" }
      },
      {
        "id": "done",
        "type": "end",
        "output": { "result": "Positive count {{ inputs.count }}" }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "rejected",
        "message": "Count must be greater than zero, got {{ inputs.count }}"
      }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "route" },
      { "id": "e2", "from": "route", "fromHandle": "case:positive", "to": "done" },
      { "id": "e3", "from": "route", "fromHandle": "case:negative", "to": "failed" },
      { "id": "e4", "from": "route", "fromHandle": "default", "to": "failed" }
    ]
  }
}
```

## 4. Foreach fan-out (`done` / `empty` / `error` handles)

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Foreach fan-out workflow", "tags": ["foreach", "fan-out"] },
  "inputs": {
    "type": "object",
    "properties": {
      "items": { "type": "array", "items": { "type": "string" } },
      "concurrency": { "type": "integer", "minimum": 1, "maximum": 16 }
    },
    "required": ["items"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": {
      "rows": {
        "type": "array",
        "items": {
          "type": "object",
          "properties": { "item": { "type": "string" }, "result": { "type": "string" } },
          "required": ["item", "result"],
          "additionalProperties": false
        }
      }
    },
    "required": ["rows"],
    "additionalProperties": false
  },
  "phases": [
    { "id": "fan", "title": "Fan out" },
    { "id": "report", "title": "Collect" }
  ],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "fan",
        "type": "foreach",
        "phase": "fan",
        "label": "Process each item",
        "items": "inputs.items",
        "itemKey": "item",
        "concurrency": "inputs.concurrency",
        "maxItems": 200,
        "errorMode": "fail-fast",
        "body": {
          "nodes": [
            { "id": "body-start", "type": "start" },
            {
              "id": "work",
              "type": "agent",
              "label": "Process item",
              "agentId": "11111111-1111-4111-8111-111111111101",
              "prompt": "Process item {{ item }} (index {{ index }}).\nReturn ONLY JSON {\"summary\":\"...\"}.",
              "outputSchema": {
                "type": "object",
                "properties": { "summary": { "type": "string" } },
                "required": ["summary"],
                "additionalProperties": false
              }
            },
            {
              "id": "body-end",
              "type": "end",
              "output": {
                "item": "{{ item }}",
                "result": "{{ steps.work.output.summary }}"
              }
            }
          ],
          "edges": [
            { "id": "b1", "from": "body-start", "fromHandle": "out", "to": "work" },
            { "id": "b2", "from": "work", "fromHandle": "out", "to": "body-end" }
          ]
        }
      },
      {
        "id": "collect",
        "type": "transform",
        "phase": "report",
        "label": "Normalize fan-out results",
        "code": "const raw = ctx.steps.fan.output;\nconst source = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.values) ? raw.values : []);\nconst rows = source.map((row) => ({ item: String(row && row.item !== undefined ? row.item : ''), result: String(row && row.result !== undefined ? row.result : '') }));\nreturn { rows };",
        "outputSchema": {
          "type": "object",
          "properties": {
            "rows": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": { "item": { "type": "string" }, "result": { "type": "string" } },
                "required": ["item", "result"],
                "additionalProperties": false
              }
            }
          },
          "required": ["rows"],
          "additionalProperties": false
        }
      },
      {
        "id": "done",
        "type": "end",
        "output": { "rows": "{{ steps.collect.output.rows }}" }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "agent_failed",
        "message": "Fan-out failed while processing items"
      }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "fan" },
      { "id": "e2", "from": "fan", "fromHandle": "done", "to": "collect" },
      { "id": "e3", "from": "fan", "fromHandle": "empty", "to": "collect" },
      { "id": "e4", "from": "fan", "fromHandle": "error", "to": "failed" },
      { "id": "e5", "from": "collect", "fromHandle": "out", "to": "done" },
      { "id": "e6", "from": "collect", "fromHandle": "error", "to": "failed" }
    ]
  }
}
```

## 5. Loop (`done` / `exhausted` / `error` edges)

```json
{
  "schemaVersion": 1,
  "meta": {
    "name": "Loop until done workflow",
    "tags": [
      "loop"
    ]
  },
  "inputs": {
    "type": "object",
    "properties": {
      "goal": {
        "type": "string"
      },
      "maxRounds": {
        "type": "integer",
        "minimum": 1,
        "maximum": 20
      }
    },
    "required": [
      "goal",
      "maxRounds"
    ],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": {
      "passed": {
        "type": "boolean"
      },
      "summary": {
        "type": "string"
      }
    },
    "required": [
      "passed",
      "summary"
    ],
    "additionalProperties": false
  },
  "phases": [
    {
      "id": "work",
      "title": "Work"
    }
  ],
  "graph": {
    "nodes": [
      {
        "id": "start",
        "type": "start"
      },
      {
        "id": "fix_loop",
        "type": "loop",
        "phase": "work",
        "label": "Repeat until done",
        "maxIterations": 20,
        "until": "steps.check.output.passed || iteration + 1 >= inputs.maxRounds",
        "errorMode": "fail-fast",
        "body": {
          "nodes": [
            {
              "id": "body-start",
              "type": "start"
            },
            {
              "id": "work",
              "type": "agent",
              "label": "Make progress",
              "agentId": "11111111-1111-4111-8111-111111111111",
              "prompt": "Goal: {{ inputs.goal }}\nRound {{ iteration }}.\nMake progress and report whether the goal is complete. Return ONLY JSON {\"summary\":\"...\",\"done\":true|false}.",
              "outputSchema": {
                "type": "object",
                "properties": {
                  "summary": {
                    "type": "string"
                  },
                  "done": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "summary",
                  "done"
                ],
                "additionalProperties": false
              }
            },
            {
              "id": "check",
              "type": "transform",
              "label": "Normalize round result",
              "code": "const work = ctx.steps.work.output || {};\nreturn { passed: work.done === true, summary: typeof work.summary === 'string' ? work.summary : '' };",
              "outputSchema": {
                "type": "object",
                "properties": {
                  "passed": {
                    "type": "boolean"
                  },
                  "summary": {
                    "type": "string"
                  }
                },
                "required": [
                  "passed",
                  "summary"
                ],
                "additionalProperties": false
              }
            },
            {
              "id": "body-end",
              "type": "end",
              "output": {
                "passed": "{{ steps.check.output.passed }}",
                "summary": "{{ steps.check.output.summary }}"
              }
            }
          ],
          "edges": [
            {
              "id": "b1",
              "from": "body-start",
              "fromHandle": "out",
              "to": "work"
            },
            {
              "id": "b2",
              "from": "work",
              "fromHandle": "out",
              "to": "check"
            },
            {
              "id": "b3",
              "from": "check",
              "fromHandle": "out",
              "to": "body-end"
            }
          ]
        }
      },
      {
        "id": "loop_result",
        "type": "transform",
        "phase": "work",
        "label": "Summarize final round",
        "code": "const out = ctx.steps.fix_loop.output || {};\nconst rounds = Array.isArray(out.iterations) ? out.iterations : [];\nconst last = rounds[rounds.length - 1] || {};\nreturn { passed: last.passed === true, summary: typeof last.summary === 'string' ? last.summary : '', exhausted: out.exhausted === true };",
        "outputSchema": {
          "type": "object",
          "properties": {
            "passed": {
              "type": "boolean"
            },
            "summary": {
              "type": "string"
            },
            "exhausted": {
              "type": "boolean"
            }
          },
          "required": [
            "passed",
            "summary",
            "exhausted"
          ],
          "additionalProperties": false
        }
      },
      {
        "id": "after",
        "type": "branch",
        "phase": "work",
        "label": "Check outcome",
        "cases": [
          {
            "id": "passed",
            "when": "steps.loop_result.output.passed === true",
            "label": "Passed"
          }
        ],
        "default": {
          "label": "Not done"
        }
      },
      {
        "id": "done",
        "type": "end",
        "output": {
          "passed": "{{ steps.loop_result.output.passed }}",
          "summary": "{{ steps.loop_result.output.summary }}"
        }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "loop-failed",
        "message": "Loop did not complete within {{ inputs.maxRounds }} rounds for {{ inputs.goal }}"
      }
    ],
    "edges": [
      {
        "id": "e1",
        "from": "start",
        "fromHandle": "out",
        "to": "fix_loop"
      },
      {
        "id": "e2",
        "from": "fix_loop",
        "fromHandle": "done",
        "to": "loop_result"
      },
      {
        "id": "e3",
        "from": "fix_loop",
        "fromHandle": "exhausted",
        "to": "loop_result"
      },
      {
        "id": "e4",
        "from": "fix_loop",
        "fromHandle": "error",
        "to": "failed"
      },
      {
        "id": "e5",
        "from": "loop_result",
        "fromHandle": "out",
        "to": "after"
      },
      {
        "id": "e6",
        "from": "after",
        "fromHandle": "case:passed",
        "to": "done"
      },
      {
        "id": "e7",
        "from": "after",
        "fromHandle": "default",
        "to": "failed"
      }
    ]
  }
}
```

## 6. Human approval gate + branch

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Human approval gate workflow", "tags": ["human", "approval"] },
  "inputs": {
    "type": "object",
    "properties": { "title": { "type": "string" }, "summary": { "type": "string" } },
    "required": ["title", "summary"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": { "decision": { "type": "string", "enum": ["approved", "denied"] } },
    "required": ["decision"],
    "additionalProperties": false
  },
  "phases": [
    { "id": "gate", "title": "Human gate" },
    { "id": "route", "title": "Route decision" }
  ],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "gate",
        "type": "human",
        "phase": "gate",
        "label": "Approval gate",
        "kind": "approval",
        "title": "{{ inputs.title }}",
        "prompt": "{{ inputs.summary }}",
        "assignee": { "initiator": true },
        "timeoutMs": 86400000,
        "onTimeout": "cancel"
      },
      {
        "id": "route",
        "type": "branch",
        "phase": "route",
        "cases": [
          { "id": "approved", "when": "steps.gate.output.decision === 'approved'", "label": "Approved" },
          { "id": "denied", "when": "steps.gate.output.decision === 'denied'", "label": "Denied" }
        ],
        "default": { "label": "Unexpected decision" }
      },
      {
        "id": "done",
        "type": "end",
        "output": { "decision": "{{ steps.gate.output.decision }}" }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "internal_error",
        "message": "Unexpected human decision for {{ inputs.title }}"
      }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "gate" },
      { "id": "e2", "from": "gate", "fromHandle": "out", "to": "route" },
      { "id": "e3", "from": "gate", "fromHandle": "error", "to": "failed" },
      { "id": "e4", "from": "route", "fromHandle": "case:approved", "to": "done" },
      { "id": "e5", "from": "route", "fromHandle": "case:denied", "to": "done" },
      { "id": "e6", "from": "route", "fromHandle": "default", "to": "failed" }
    ]
  }
}
```

## 7. Script with Vault references in `env`

`secret:NAME` / `${secret:NAME}` resolve from the org Vault and are redacted; `var:NAME` /
`${var:NAME}` resolve non-secret variables. Never put secret literals in the spec; add missing keys
in the Vault or the step fails preflight with `vault_secret_missing`.

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Script with Vault refs workflow", "tags": ["script", "vault"] },
  "inputs": {
    "type": "object",
    "properties": { "target": { "type": "string" } },
    "required": ["target"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": { "ok": { "type": "boolean" } },
    "required": ["ok"],
    "additionalProperties": false
  },
  "phases": [{ "id": "run", "title": "Run script" }],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "call",
        "type": "script",
        "phase": "run",
        "label": "Call API with Vault credentials",
        "command": "bun",
        "args": ["-e", "console.log(JSON.stringify({ ok: true }))"],
        "env": {
          "API_TOKEN": "secret:API_TOKEN",
          "API_URL": "https://${var:HOST}"
        },
        "timeoutS": 60,
        "onError": "error-edge",
        "outputSchema": {
          "type": "object",
          "properties": { "ok": { "type": "boolean" } },
          "required": ["ok"],
          "additionalProperties": false
        }
      },
      {
        "id": "done",
        "type": "end",
        "output": { "ok": "{{ steps.call.output.ok }}" }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "script_failed",
        "message": "Script failed for {{ inputs.target }}"
      }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "call" },
      { "id": "e2", "from": "call", "fromHandle": "out", "to": "done" },
      { "id": "e3", "from": "call", "fromHandle": "error", "to": "failed" }
    ]
  }
}
```

## 8. Decision gate (choice / boolean / score) + branch

A `decision` node has no `agentId`, `prompt`, `tools` or `permissions`; it returns calibrated
answers in `steps.<id>.output.answers.<qid>.*` and confidence in `steps.<id>.output.confidence.<qid>`.

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Decision gate workflow", "tags": ["decision", "triage"] },
  "inputs": {
    "type": "object",
    "properties": { "request": { "type": "string" } },
    "required": ["request"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": {
      "route": { "type": "string", "enum": ["urgent", "normal", "ignore"] },
      "confidence": { "type": "number", "minimum": 0, "maximum": 1 },
      "summary": { "type": "string" }
    },
    "required": ["route", "confidence", "summary"],
    "additionalProperties": false
  },
  "phases": [
    { "id": "triage", "title": "Triage" },
    { "id": "route", "title": "Route" }
  ],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "triage",
        "type": "decision",
        "phase": "triage",
        "label": "Classify request",
        "state": { "request": "{{ inputs.request }}" },
        "questions": {
          "route": {
            "type": "choice",
            "instructions": "Choose how to handle the request.",
            "criteria": {
              "urgent": "Blocks production or needs immediate action.",
              "normal": "Routine work that can wait.",
              "ignore": "Spam, duplicate or off-topic."
            }
          },
          "needs_review": {
            "type": "boolean",
            "instructions": "Should a human review this decision?",
            "criteria": {
              "true": "Ambiguous or high risk.",
              "false": "Clear and low risk."
            }
          },
          "risk": {
            "type": "score",
            "instructions": "Rate the risk of mishandling.",
            "criteria": ["low", "medium", "high"]
          }
        }
      },
      {
        "id": "route",
        "type": "branch",
        "phase": "route",
        "cases": [
          {
            "id": "urgent",
            "when": "steps.triage.output.answers.route.choice === 'urgent' && steps.triage.output.confidence.route >= 0.7 && steps.triage.output.answers.needs_review.probability <= 0.5",
            "label": "Confident urgent"
          },
          {
            "id": "ignore",
            "when": "steps.triage.output.answers.route.choice === 'ignore' && steps.triage.output.confidence.route >= 0.7 && steps.triage.output.answers.risk.score < 1",
            "label": "Confident ignore"
          }
        ],
        "default": { "label": "Low confidence or normal" }
      },
      {
        "id": "done",
        "type": "end",
        "output": {
          "route": "{{ steps.triage.output.answers.route.choice }}",
          "confidence": "{{ steps.triage.output.confidence.route }}",
          "summary": "Routed by decision gate: {{ steps.triage.output.answers.route.choice }}"
        }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "decision_failed",
        "message": "Decision gate did not classify the request confidently"
      }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "triage" },
      { "id": "e2", "from": "triage", "fromHandle": "out", "to": "route" },
      { "id": "e3", "from": "triage", "fromHandle": "error", "to": "failed" },
      { "id": "e4", "from": "route", "fromHandle": "case:urgent", "to": "done" },
      { "id": "e5", "from": "route", "fromHandle": "case:ignore", "to": "done" },
      { "id": "e6", "from": "route", "fromHandle": "default", "to": "failed" }
    ]
  }
}
```

## 9. Parallel branches (`done` / `error` handles)

Each parallel branch is a full graph with its own `start`/`end`; branches cannot reference each
other's steps. Results arrive at `done` keyed by branch id.

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Parallel probes workflow", "tags": ["parallel"] },
  "inputs": {
    "type": "object",
    "properties": { "target": { "type": "string" } },
    "required": ["target"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": { "left": { "type": "string" }, "right": { "type": "string" } },
    "required": ["left", "right"],
    "additionalProperties": false
  },
  "phases": [{ "id": "run", "title": "Run probes" }],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "both",
        "type": "parallel",
        "phase": "run",
        "label": "Run both probes",
        "branches": [
          {
            "id": "left",
            "label": "Left probe",
            "graph": {
              "nodes": [
                { "id": "left-start", "type": "start" },
                {
                  "id": "left_probe",
                  "type": "transform",
                  "code": "return { probe: String(ctx.inputs.target) + ':left' };",
                  "outputSchema": {
                    "type": "object",
                    "properties": { "probe": { "type": "string" } },
                    "required": ["probe"],
                    "additionalProperties": false
                  }
                },
                {
                  "id": "left-end",
                  "type": "end",
                  "output": { "probe": "{{ steps.left_probe.output.probe }}" }
                }
              ],
              "edges": [
                { "id": "l1", "from": "left-start", "fromHandle": "out", "to": "left_probe" },
                { "id": "l2", "from": "left_probe", "fromHandle": "out", "to": "left-end" }
              ]
            }
          },
          {
            "id": "right",
            "label": "Right probe",
            "graph": {
              "nodes": [
                { "id": "right-start", "type": "start" },
                {
                  "id": "right_probe",
                  "type": "transform",
                  "code": "return { probe: String(ctx.inputs.target) + ':right' };",
                  "outputSchema": {
                    "type": "object",
                    "properties": { "probe": { "type": "string" } },
                    "required": ["probe"],
                    "additionalProperties": false
                  }
                },
                {
                  "id": "right-end",
                  "type": "end",
                  "output": { "probe": "{{ steps.right_probe.output.probe }}" }
                }
              ],
              "edges": [
                { "id": "r1", "from": "right-start", "fromHandle": "out", "to": "right_probe" },
                { "id": "r2", "from": "right_probe", "fromHandle": "out", "to": "right-end" }
              ]
            }
          }
        ]
      },
      {
        "id": "done",
        "type": "end",
        "output": {
          "left": "{{ steps.both.output.left.probe }}",
          "right": "{{ steps.both.output.right.probe }}"
        }
      },
      {
        "id": "failed",
        "type": "fail",
        "code": "internal_error",
        "message": "Parallel probes failed for {{ inputs.target }}"
      }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "both" },
      { "id": "e2", "from": "both", "fromHandle": "done", "to": "done" },
      { "id": "e3", "from": "both", "fromHandle": "error", "to": "failed" }
    ]
  }
}
```
