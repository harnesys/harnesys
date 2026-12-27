---
title: "Appearance and accessibility"
order: 8
description: "Theme, sidebar layout, background, accent color, UI scale, chat text size, and motion/blur controls stored on this device."
---

## Appearance pane

The Appearance pane in Settings controls how the whole app looks on this machine. Its header reads: "Theme, background, sidebar layout, accent, and text size for the whole app on this machine." All choices are saved in browser local storage under `harnesys.appearance` and apply across organizations on the same device. They are not organization settings and are not synchronized to other devices.

## Light and dark theme

Choose between **Dark**, **Light**, and **System** using the three large theme cards. The default is **Dark**.

- **Dark** and **Light** apply the selected palette immediately.
- **System** resolves through the operating system's `prefers-color-scheme` query and listens for changes, switching the app while it is open.
- `D` toggles between dark and light without opening Settings. From **System**, it switches to the opposite of the current resolved system theme. The shortcut is ignored while typing in an input, textarea, select, contenteditable, or editor.
- The browser theme color meta tag is updated to match the resolved theme (`#0f1114` in dark, `#f4f5f6` in light).

Transitions are suppressed temporarily while the theme changes to avoid a flash between palettes.

## Sidebar layout

The **Sidebar** section picks how the rail is drawn:

- **Compact** (default) — "Icon bar with one section docked." The section panel opens beside the icon rail.
- **Labeled** — "Icon bar with section names under the icons." The rail uses wider buttons with the section name under each icon, and the docked section panel remains beside it.

Changing this setting updates the shell immediately and keeps your current tabs and section state.

## Accent color

**Interface → Accent** selects the highlight color used for live state, focus rings, and charts. It is a row of color swatches plus a custom color picker. The default accent is **orange**.

The named options are the shared entity colors: red, orange, yellow, green, blue, purple, magenta, cyan, pink, and azure. Named accents map to theme-aware light and dark variants; the custom picker accepts a six-digit hex color (`#rrggbb`). The accent controls the `--live`, `--ring`, `--sidebar-ring`, `--chart-1`, and `--chart-5` CSS variables.

## UI scale

**Interface → Scale** sets overall UI text size. The choices are **Small**, **Middle**, **Large**, and **Extra**, with **Middle** as the default. They set the root font size to 87.5%, 100%, 112.5%, and 125% respectively, so the scale applies throughout the desk, settings, and panels rather than only to chat text.

Chat message text has its own independent control in Settings → Chat: font size **Small**, **Medium** (default, 14 px), **Large**, or **XL** (17 px). The chat font setting is stored separately in `studio-chat-preferences`.

## Backgrounds

**Background** selects the backdrop shown behind empty screens, onboarding, and home surfaces, including the desk home and thread/file tab backgrounds. Ten options are available:

| Background | Description |
| --- | --- |
| Dots | Precision dot matrix with a single accent focus. (Default) |
| Void | Absolute surface, edge vignette only. |
| Grid | Engineering coordinate grid fading to the center. |
| Lattice | Isometric diamond mesh dissolving outward. |
| Traces | Circuit traces and nodes along the edges. |
| Bus | Ribbon bus traces bending around the corners. |
| Pads | Surface-mount pads and stubs along the edges. |
| Die | A chip die fanning traces into the margins. |
| Horizon | A stark horizon line with a cold glow beneath. |
| Gradient | A barely-there cold wash in quiet dark tones. |

Each option previews the pattern in the picker. The selection is stored with the appearance settings; older stored values `static` and legacy sidebar layouts (`rail`, `classic`) are migrated on load.

## Motion and legibility

- **Blur modal backgrounds** (default on) adds a frosted-glass effect behind dialogs, sheets, and alert dialogs. Turning it off removes the blur to save GPU on slower machines.
- The system `prefers-reduced-motion: reduce` setting is honored: pulsing live dots and thinking indicators stop animating, tab enter animations are disabled, streaming markdown cursors are still, and scroll-to-message jumps use instant scrolling instead of smooth scrolling.
- In-article code blocks use highlighted text with a copy button; tables scroll horizontally instead of breaking the layout.
- On mobile widths, the desktop shell switches to a compact top bar, bottom sheets for tabs and pages, and a drawer for the sidebar and inspector. See [Navigation and layout](/desk/navigation/).
