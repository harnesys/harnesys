---
title: "Dashboards"
order: 8
description: "Org-scoped boards of live widgets built from a JSON widget document, org API or external sources, validated expressions, and agent-authored drafts approved in the UI."
---

## What dashboards are

A dashboard is an org-scoped board of widgets. Each widget has a pixel rectangle (`x`, `y`, `w`, `h` snapped to 8 px) and a `WidgetDoc` JSON document describing its title, icon, sources, state, derived expressions, and primitives arranged in an inner grid. Widgets render live org data, call org APIs or external HTTP endpoints through actions, and keep per-widget state, optionally persisted on the server.

Dashboards live in the project sidebar under **Dashboards**. Rows show a widget count; opening one adds a studio tab with an inspector panel. Archived dashboards appear in the sidebar's archived view. There is no per-user dashboard sharing or visibility switch.

## Creating a dashboard

1. In the sidebar **Dashboards** section use **New dashboard** (or the section menu action). Set **Name** (trimmed, 1–120 chars, required), optional **Color**, and **Icon** (`layout-dashboard` default; picks include activity, bar-chart, line-chart, pie-chart, workflow, server, boxes, zap, target, rocket). **Create dashboard** saves and opens it.
2. The page header shows the name, widget count, last-updated time, a **Draft widgets** badge when any widget is `draft`, and toolbar icon buttons for adding a widget and editing.
3. **Add widget** opens the template gallery. Picking a template creates a widget, substitutes `:orgId` in source paths, places it below existing widgets, and selects it.
4. **Edit** enters edit mode: drag a widget header to move, drag edges to resize, drag inner primitive boxes in composite widgets. **Done** leaves edit mode and flushes every dirty draft to the server (**Dashboard saved** toast; failures show **Some widgets failed to save**).
5. **Dashboard settings** in the overflow menu renames, recolors, re-icons, saves, or deletes the dashboard (delete confirms that the dashboard and all widgets are permanently removed). The sidebar row action toggles **Archive dashboard** / **Restore dashboard**.

Edit mode is required for selection, drag/resize, and the per-widget **+** primitive menu. Switching widgets with unsaved edits opens **Unsaved changes** (**Keep editing**, **Discard changes**, **Save and switch**). Closing the tab with dirty drafts triggers the browser unload warning. Selection resets on unmount; buffered drafts survive tab switches. Layout changes persist in one batch call.

## Widget catalog

Widgets compose **primitives** from the contracts registry. Composite docs store primitives in `items`; a legacy doc with no items uses the single `primitive`/`config`/`transform` form. The palette hides legacy `actions` and `custom`, which remain editable in the item switcher and inspector.

| Primitive | Category | Events | Notable props / defaults |
| --- | --- | --- | --- |
| `metric` | Metrics | — | `value`, `label`, `delta`, `deltaLabel`, `format` (`number` default, `percent`, `currency`, `compact`), `digits`, `sparkline` |
| `gauge` | Metrics | — | `value`, `min` (0), `max` (100), `label` |
| `progress` | Metrics | — | `value`, `max` (100, positive), `label` |
| `chart` | Charts | `pointClick {point,index}` | `data` rows, `kind` (`line` default, `bar`, `area`, `pie`), `xKey` (default `name`), `yKey`, `yKeys`, `colors` |
| `table` | Data | `rowClick {row,index}` | `rows`, `columns` (`text`, `number`, `date`, `badge`, `link`), `sortable` (true), `maxRows` (1–5000, default 100), row bindings |
| `list` | Data | `itemClick`, `itemDismiss` | `items`, `primaryText` (`title`), `secondaryText`, `badgeKey`, `markdown`, `dismissible`, row bindings |
| `kv` | Data | — | `pairs` of `{label,value}` scalars |
| `badge` | Content | — | `value`, `tone` (`neutral`, `success`, `warning`, `danger`, `info`) |
| `markdown` | Content | — | `text` |
| `text` | Content | — | `text`, `label` |
| `link` | Content | — | `label`, `to` (app route or http(s)), `external` |
| `divider` | Layout | — | — |
| `button` | Interaction | `click` | `label` (`Button`), `variant` (`default`, `outline`, `secondary`, `ghost`, `destructive`, `link`), `disabled` |
| `input` | Interaction | `change {value}` | `stateKey` (default `value`, required), `label`, `placeholder` |
| `select` | Interaction | `change {value}` | `stateKey`, `value`, `options [{label,value}]`, `label`, `placeholder` |
| `switch` | Interaction | `change {checked}` | `stateKey`, `checked` (false), `label` |
| `actions` (legacy) | Interaction | — | legacy button list calling org API/external sources |
| `custom` (legacy) | Transform | — | node tree produced by a transform |

Starter templates are **Blank**, **Click counter**, **KPI: threads**, **Approvals queue**, **Agent roster**, **Proactive pulse**, **Spend chart**, and **Notes**, plus any templates contributed by enabled add-ons. `GET /orgs/:orgId/dashboards/templates` returns core and add-on templates together (add-on ids are `<addonId>:<templateId>`), and the gallery appends them to the built-in list. The **Proactive pulse** template combines personal inbox unread, pending approvals, active automations, unread feed counts and the unread inbox queue from the core `inbox`, `approvals`, `automations` and `feeds` catalog entries. The widget card menu offers **Review and approve** (draft only), **Duplicate**, **Export JSON** (`<slug>.json`), **Import JSON** (validated with `WidgetDocSchema` before applying), **Refresh** (refetches all sources, toast **Refreshing widget sources**), and **Remove**.

## Inspector

Selecting a widget in edit mode fills the right-hand inspector (`DashboardInspector`). Its header shows title, **draft** and **unsaved** badges, and buttons: **Undo**/**Redo** (50 steps), **Edit JSON**, **Review and approve** (draft only, disabled while dirty), **Save changes**, **Discard unsaved edits**, **Delete widget**, **Deselect widget**. Save sends `baseUpdatedAt`; a 409 opens **Widget changed on the server** with **Reload** (discard draft and refetch) or **Overwrite**.

- **Title** and **Icon** (clearable).
- **Sources** (`n/10`). **Org API** or **External** adds a card with editable id, test button, and remove. Org API cards pick a catalog resource or **Custom path** under `/orgs/<orgId>`, showing path, sensitive-prefix risk badge, description, response fields, and query fields from the catalog schema. External cards edit URL, headers, and `secretRefs` (`{{vault:name}}`). Refresh selector: **On mount**, **Manual**, **On event**, plus **Interval** for external; on-event accepts comma-separated topics.
- **State**: key/value pairs (parsed as JSON or kept as text), **Add key**, and per-key **Persist state key** writing `persistedState` (listed as **Persisted: ...**).
- **Primitives** (`n/30`): primitive type, box name, static **Props**, **Bindings** (one expression per prop), event handlers (e.g. **On click**) as action lists, and legacy action. Legacy single-primitive widgets show **Transform (legacy)** Monaco editor instead.
- **Custom widget JSON** edits the full doc in Monaco, validates against `WidgetDocSchema` with dot-path errors, and applies to the draft on save.

## Data model

`WidgetDoc` (schema version `1`, max 256 KB serialized) has `title` (1–120), optional `icon`, `state` (JSON defaults), `persistedState` (up to 100 keys), `sources` (max 10), `derived` (named expressions), `items` (max 30) with optional `visibleWhen`, and legacy `primitive` (`custom` default), `config`, and `transform` (max 32,000 chars). Item ids are unique; `props` are static JSON validated by the primitive descriptor, `bindings` map prop names to expressions, and `on` maps declared event names to action(s).

**Expressions** are JSON-only: plain values/objects/arrays, or marker objects `{ref}`, `{tpl}`, `{fn,args}`, `{lit}`. References use dotted paths with numeric indexes over roots `state`, `sources`, `status`, `derived`, `event`, `row`, and `org` (`org.id`). Function names (arity-checked) include aggregates (`count`, `sum`, `avg`, `min`, `max`, `first`, `last`, `pluck`, `filter`, `where`, `sort`, `limit`, `groupCount`), strings (`concat`, `join`, `format`, `length`, `pick`), arithmetic (`add`, `sub`, `mul`, `div`), time (`now`, `dateAdd`, `startOf`, `endOf`), logic (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `and`, `or`, `not`, `if`, `coalesce`). Template tokens `{{path}}` must be reference paths. Derived definitions are topologically evaluated and cycles are rejected.

**Sources** are `orgApi` (`method` GET/POST/PUT/PATCH, `path` under `/orgs/<orgId>`, optional `query`, `body`, `refresh`) or `external` (`url`, `headers`, optional `query`, `body`, `secretRefs`, `cacheTtlSeconds`, `refresh`). Org API paths pass a structural guard (no traversal, encoded slashes, whitespace, query/hash, or control characters) and must match the widget's org. The web client executes org API calls with the viewer session; the server executes external sources, resolving `{{vault:name}}` from vault variables/secrets (see [Vault](/security/vault/)), applying the egress guard, a 10 s timeout, 2 MB response cap, and a TTL cache (default 60 s; `cacheTtlSeconds` 0–3600). `{{param:name}}` placeholders are scalar widget-state parameters valid only in external `query`/`body` and are substituted server-side.

**Refresh** defaults to `onMount`. `manual` fetches only on demand; `interval` (external only, 30–3600 s, default 60) polls; `onEvent` subscribes to org `events/watch` topics (up to 20) with a 1 s debounce. Param or state changes refetch only sources whose resolved signature changed (300 ms debounce). **Status** is exposed to bindings as `status.<sourceId>`.

**Actions** can be a single action or a list: `setState`, `incrementState`, `toggleState`, `callApi` (method, path, query, body, `confirm`, `resultTo`, `successMessage`, `onSuccess`/`onError` up to 20 each), `refetchSource`, `invokeExternal` (external only), `navigate` (app route inside the org root), `notify`, and `sequence` (1–50). `callApi` paths must be literal or `tpl` with a literal `/orgs/<orgId>` prefix; `ref`/`fn` paths are rejected. Non-GET calls require confirmation unless `confirm: false`; GET calls do not confirm unless `confirm` is set. `navigate` rejects URLs, host-relative paths, whitespace, backslashes, and `..` segments.

Server-side `validateWidgetDoc` runs the same `checkWidgetDoc` used by the agent tool: schema parse, props against descriptors, event names, binding roots and prop names, derived cycles, source param placement, and `callApi`/source org checks, returning `issues: [{ path, message }]`.

## Sharing

There is no dashboard ACL, public link, or sharing dialog. Routes live under `/orgs/:orgId/dashboards` behind `OrgAccessGuard`; access follows org membership and desk guards, and agents act with the org principal's capabilities. Archiving only hides a dashboard from the default sidebar view; data stays stored. No per-dashboard owner is enforced beyond org scope.

## Dashboards and agents

The `dashboards` pack exposes `dashboard`, `dashboard_catalog_get`, `dashboard_template`, and `dashboard_widget`, plus the `dashboards-widget-authoring` pointer skill that tells agents to load the bundled `widget-creator` skill for the full contract.

- `dashboard`: `list`, `get` (widgets with rects, docs, status), `create`, `update` (rename), `delete` (destructive, removes widgets). `list`/`get` are reads.
- `dashboard_catalog_get`: org API catalog entries (method, path template, query/response JSON Schema, `invalidatedBy` topics) with `id`, `compact`, `fields`, `limit` 1–200 (default 100), `offset`. Core entries cover threads, approvals, agents, automations, inbox, feeds, boards, issues, issue-escalation, sources, terminals, members, dashboards, usage, usage-runs, workflows, workflow-runs. Enabled add-ons add their own entries at read time with id `<addonId>:<entryId>` and path `/orgs/:orgId/addons/<addonId>/r/<route>`; the core catalog never names a concrete add-on, and disabling the add-on removes its entries and templates.
- `dashboard_template`: `list` with suggested rect/counts, or `get` returning the materialized doc; core and enabled add-on templates are listed together (add-on ids `<addonId>:<templateId>`).
- `dashboard_widget`: `create` (rect + doc; stored `draft` with `createdBy: agent`), `update`, `validate` (dry run `{ok, issues}`), `delete`, `move` (batch rects on the 8 px grid), `test` (external sources are fetched; org API sources are checked against the path guard and catalog, returning `{validated: 'path+catalog', catalogId}`).

Agent-created widgets are drafts. A human selects the widget and chooses **Review and approve** in the widget menu or inspector. The **Approve widget** dialog lists every effect grouped as **Data source**, **API call**, **External invocation**, and **Vault entry**, flags risky org resource families (vault, members, providers, accounts, permission rules/grants, addons, mcp, connect, secrets, fleet) as **risky**, warns that the widget runs with the viewer's session, and requires checking "I reviewed every call above and approve this widget" before **Approve widget** activates it. Editing the doc of an active agent-created widget returns it to `draft`; rect-only edits and human-authored widgets keep their status.

Server changes broadcast `platform:dashboards:changed` SSE frames (`widget.created`, `widget.updated`, `widget.deleted`, `widget.activated`, `widget.state`, `dashboard.updated`, `dashboard.deleted`). Persisted widget state is read/written per widget via `/state` endpoints and filtered to `persistedState` keys.
