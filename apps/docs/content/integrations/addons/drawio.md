---
title: "Draw.io add-on"
order: 13
description: "Embedded draw.io editing for .drawio files in projects: enabling the add-on, creating diagrams, viewer protocol, file saving, routes and browser requirements."
---

## Enabling

`harnesys.drawio` version 0.1.0 is a lazy add-on with no permissions, no connections, no configuration, no data directory or migrations. It declares one viewer contribution and two organization routes:

- viewer `drawio`: title **Draw.io diagram**, extensions `[".drawio"]`, route `/viewer`, mode `edit`, `create: true`, `createLabel: "New Draw.io"`, icon `assets/icon.svg`.
- `GET /viewer` (member role): returns the editor HTML document (`text/html; charset=utf-8`).
- `GET /template` (member role): returns `{ content: "<mxfile …>" }` containing the starter diagram XML.

The add-on is enabled per organization from **Settings → Agent setup → Add-ons**. It appears as a **System** package with runtime profile **Trusted (unsandboxed)** and has no page sections of its own beyond the standard status/capabilities/permissions blocks; enabling requires no consent dialog rights (no declared permissions). Because it is lazy, the process starts when the viewer or template route is requested and can stop after the idle timeout when no other reason to live exists.

## Editing diagrams

Open any project file with the `.drawio` extension from the sources tree. The file pane resolves add-on viewers by file extension (`/api/orgs/:orgId/addon-viewers` returns currently enabled viewers) and mounts the viewer in an `<iframe>` with `sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"`. The viewer HTML is fetched through the authenticated route proxy and loaded as a blob URL, not directly from the add-on origin. The viewer page itself contains the toolbar (**file path**, status text, **Save** button) and an inner iframe pointing at the hosted draw.io embed editor:

```
https://embed.diagrams.net/?embed=1&proto=json&spin=1&libraries=1&noExitBtn=1&ui=min&dark=<0|1>
```

The inner editor is loaded in the browser; the host does not proxy diagram editing traffic. The outer viewer speaks draw.io's JSON postMessage protocol to load the initial XML (`action: "load"`, `autosave: 1`) and receives `init`, `save` and `autosave` events. A background refresh requests the file content once, waits for both `viewer.ready` from the viewer and the file read, and sends `viewer.init` with `{ path, content, theme }`. Theme changes in the desk are sent via `viewer.theme`; the viewer recreates the embed iframe with the matching `dark` parameter when the dark/light state changes. The active theme CSS variables are copied into the viewer document so its toolbar matches the app.

Editing behavior:

- Every editor `autosave` message carrying XML updates the local content, marks the diagram dirty and schedules a save after an 800 ms debounce. An explicit editor `save` event sends the XML immediately.
- Saving posts `{ type: "viewer.save", content: "<xml>" }` to the parent. The file pane writes the file into the project source via the standard `writeProjectFileContent` API, updates the file-content query cache, clears the IDE dirty marker and replies with `{ type: "viewer.saved", ok: true }`; on failure it replies `{ type: "viewer.saved", ok: false, error }` and the viewer status shows **Save failed: <error>** while re-enabling the Save button. The viewer also posts `viewer.dirty` so the IDE tab shows unsaved changes.
- The viewer's own **Save** button is enabled only when the content differs from the last loaded/saved XML and saving is idle; its status reads `Loading editor…`, `Unsaved changes`, `Saving...`, `Saved`, or the failure text.
- The editor page is drawn by `embed.diagrams.net`; there is no local draw.io bundle in this package, so diagram editing requires the user's browser to reach `https://embed.diagrams.net`. The add-on process itself only serves the HTML shell and template XML and needs no outbound network permission. The viewer's embedded editor receives the entire diagram XML in the browser and can load draw.io libraries from the embed service; do not open confidential diagrams on a browser or network that cannot be trusted with that traffic.

## Files

The viewer works on files inside the project workspace (project sources tree). The add-on's capability is edit-only for that extension: it reads the file through the host file API and writes changes back to the same path; it does not create a clipboard, version history or separate storage. The file is ordinary XML (`mxfile`/`mxGraphModel`) stored in the project source, so git status, diffs and normal file operations treat it as any other text file. The starter XML returned by `/template` is:

```xml
<mxfile host="harnesys">
  <diagram id="page-1" name="Page-1">
    <mxGraphModel dx="800" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

## Views

The add-on contributes no custom view page sections (no tables, forms or settings) — it is a viewer/editor contribution plus its routes. Its visible UI effects are:

- **Project sources tree**: files ending in `.drawio` receive the draw.io icon (viewer `icon` applies per extension, from `/api/orgs/:orgId/addon-viewers`); opening one selects the `AddonViewerFrame` for `harnesys.drawio` in the IDE file tab instead of the text editor or generic preview.
- **Folder menus**: the project root menu and folder/file row menus add **New Draw.io** (the viewer's `createLabel`, shown only when the viewer is enabled and `create` is true). Choosing it opens the IDE create-file draft with the `.drawio` extension and the label; confirming fetches the template from the add-on route `/template` and creates the new file with that content before opening it in the viewer.
- **Add-on detail page**: standard sections only — status/capabilities/permissions (no permissions), plus the runtime facts in the page header.

Routes are served at `/api/orgs/:orgId/addons/harnesys.drawio/r/viewer` and `/r/template` through the authenticated organization route proxy (`member` role). The viewer HTML is returned as raw HTML by the add-on route response mapper because string bodies pass through with the add-on's `Content-Type` header. The viewer contribution conflicts with any other enabled add-on claiming `.drawio`; the second registration is rejected at enable time.
