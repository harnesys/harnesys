# Config fields

`automation_kind_list` returns `configFields` per kind. The host validates
`config` against them; the same schema drives the UI form.

## Shape

```json
{
  "key": "auth",
  "type": "select",
  "label": "Auth",
  "required": true,
  "default": "none",
  "help": "…",
  "options": [{ "value": "none", "label": "None" }],
  "visibleWhen": { "key": "mode", "equals": "custom" },
  "pattern": { "regex": "^[a-z]+$", "hint": "lowercase only" }
}
```

| Field | Meaning |
| --- | --- |
| `key` | property name in `config` |
| `type` | text, textarea, number, boolean, select, group |
| `required` | value must be present and non-empty |
| `default` | applied on create and update before validation |
| `options` | allowed values for `select`; `multi: true` means a comma-separated list |
| `optionsFrom` | dynamic options (e.g. `addonRoute/connections`); still a string field |
| `pattern` | regex + human hint |
| `visibleWhen` | `{ key, equals }` or `{ key, oneOf }`; hidden fields are not validated |
| `fields` | nested fields of a `group` |

## Validation

- numbers may arrive as numeric strings and are coerced; booleans may be
  `true`/`false`;
- groups are presentation: send their children nested under the group key
  (`{"payload":{"textPath":"issue.title"}}`) or flat (`{"textPath":"issue.title"}`);
  the host stores the flat form, so `automation_get` returns flat keys, and required
  children are reported with a dotted path (`payload.textPath: required`);
- an empty string counts as missing, so `required` fields need a value;
- errors are joined into one message: `config rejected: auth: must be one of none,
  hmac, apiKey; payload.textPath: required`. Fix exactly what the path names.

## Update semantics

`automation_update` merges `config` over the stored config, so pass only the
fields you change. Defaults not present in either stay as declared. A hidden
field keeps its stored value but stops being validated. Send `null` for a field
to remove it (for a group, `{"payload": null}` clears every child).

## Limits and connection

`limits` (when present) are add-on-owned: bursts, burst windows, per-minute caps.
They are enforced by the add-on on its own ingress path and cannot be changed
through these tools. `connection` names the account store a kind needs; create fails
until an account is connected in the add-on UI.

## Platform subscription config

The `subscription` kind has no add-on: `automation_create` without `addonId`/`kind`
stores it. Its two fields:

```json
{
  "events": "platform:issues:*, platform:runs:failed",
  "filters": "{\"issue.id\": \"…\", \"change\": [\"status\", \"closed\"]}"
}
```

- `events` (required): comma-separated glob patterns over full event names
  `namespace:domain:event`. `platform:*` are host events, `<addonId>:*` are declared
  by add-ons (`automation_logs` with `action: "events"` is the catalog, availability included). A pattern
  matching no catalog event fails with 422 and the nearest names. `automation_logs`
  with `action: "events"` and `name` returns that entry's `payload` — the JSON Schema of the event payload —
  to read before writing filter dot-paths.
- `filters` (optional): a JSON string of dot-path matchers over the event payload —
  equality (`{"change": "status"}`), a value list (`{"change": ["status","closed"]}`)
  or a glob (`{"fileKind": {"glob": "*.md"}}`), all paths ANDed. Invalid JSON, a
  non-object value, or double-encoded JSON is rejected at save (422).

Source file watcher: `platform:sources:changed` fires for registry changes and for files
inside a locally materialized source (`kind: "fs"`, `fileKind: create|change|delete`,
`changedPath` relative to the source root). Watch one pattern, not the whole worktree:

```json
{
  "events": "platform:sources:changed",
  "filters": "{\"kind\": \"fs\", \"changedPath\": {\"glob\": \"runs/*/manifest.json\"}}"
}
```

Writes made by the same run that consumes the trigger also fire this event — guard the
target thread against loops, and mind the `perDay` limit on large batches.

Limits are platform-owned here: `{ perDay: 200, throttleSec: 1 }` default. Dedup runs
per instance on the identity from the event declaration (`dedup.fields` dot-paths, else
one fire per occurrence), inside the 7-day fire journal window.

## Examples

Scheduler (`harnesys.scheduler`/`scheduler.cron`): `{ "cron": "0 9 * * 1-5",
"miss_policy": "skip" }`. Cron is evaluated in the organization timezone
(`automation_kind_list` returns it under `org.timezone`); there is no per-instance
`timezone` field.

Webhook (`harnesys.webhook`/`webhook.http`): start from `{ "auth": "hmac",
"signatureHeader": "x-hub-signature-256" }` and add `payload`/`noise`/`response`
groups only when needed — `visibleWhen` hides the irrelevant ones.

Platform subscription (create without `addonId`/`kind`): `{ "events":
"platform:issues:*, harnesys.scheduler:schedules:missed", "filters":
"{\"issue.priority\": \"high\"}" }`; the target is a thread or a notification channel.
