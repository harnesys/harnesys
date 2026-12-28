---
title: "Markdown showcase"
description: "Every markdown element supported by the docs, rendered with the same styles as the Harnesys desk."
order: 2
---

# Markdown showcase

This page exists so we can verify that the docs render every markdown element the same way the desk does. Content below is sample text about Harnesys.

## Headings

### Third-level heading

#### Fourth-level heading

##### Fifth-level heading stays compact

## Text and inline formatting

Regular paragraph with **bold text**, *italic text*, ***bold italic***, ~~strikethrough~~, `inline code`, and a [link to the quick start](/start/quickstart/). An external link goes to [GitHub](https://github.com/harnesys/harnesys) and opens in a new tab.

You can also use a hard line break  
inside a paragraph, or write a footnote reference.[^1]

[^1]: Footnotes are rendered at the bottom of the page.

## Lists

Unordered list:

- First item
- Second item with `inline code`
- Third item
  - Nested item
  - Another nested item
    - Deeply nested item

Ordered list:

1. Install Harnesys
2. Create an organization
3. Connect a model
   1. Add a provider
   2. Pick a default model
4. Start a thread

Task list:

- [x] Write the documentation skeleton
- [x] Wire the static docs build
- [ ] Fill every section from the codebase
- [ ] Add documentation freshness guards

## Tables

| Element | Status | Notes |
|---|---|---|
| Headings | Ready | H2–H4 get anchors and appear in the table of contents |
| Code blocks | Ready | Highlighted, with a copy button |
| Tables | Ready | Wrap horizontally on narrow screens |
| Math | Ready | Inline and display formulas via KaTeX |
| Mermaid | Ready | Flowcharts, sequence diagrams, and more |

| Left aligned | Center aligned | Right aligned |
|:---|:---:|---:|
| `allow` | `ask` | `deny` |
| Read files | Write files | Shell commands |

## Code

Inline code looks like `harnesys host doctor`. A fenced TypeScript block:

```ts
interface AgentBudget {
  maxSteps: number;
  maxTokens: number;
  deadlineSec: number;
  dailyUsd?: number;
}

export function remainingSteps(budget: AgentBudget, used: number): number {
  return Math.max(0, budget.maxSteps - used);
}
```

A shell block:

```bash
docker compose -f deploy/docker-compose.yml up -d
curl -sf https://harnesys.example.com/healthz
harnesys host enroll https://harnesys.example.com <code> --org <orgId> --name worker-1
```

A JSON block:

```json
{
  "name": "triage",
  "model": "org-decision",
  "tools": ["read_file", "issue_list", "issue_comment"]
}
```

A block without a language:

```
plain text block
  with preserved indentation
```

## Blockquotes

> Agents do the work. You keep the controls.
>
> Sensitive steps wait for your decision: allow once, for the run, or always.

## Math

Inline math such as $E = mc^2$ and a display formula for token budget headroom:

$$
\text{headroom} = \text{limit} - \sum_{i=1}^{n} \text{inFlight}_i
$$

## Mermaid diagrams

Click a diagram to open it in an enlarged pan-and-zoom view; the hover actions and modal toolbar copy the Mermaid source.

```mermaid
flowchart LR
  User[You] --> Desk[Desk UI]
  Desk --> Relay[Relay host]
  Relay --> Worker1[Worker A]
  Relay --> Worker2[Worker B]
  Relay --> DB[(SQLite)]
  Worker1 --> Tools[Tools and skills]
  Tools --> Gate{Approval gate}
  Gate -->|allow| Run[Run continues]
  Gate -->|ask| User
```

```mermaid
sequenceDiagram
  participant U as You
  participant D as Desk
  participant H as Host
  participant A as Agent
  U->>D: Give an agent a task
  D->>H: Start run
  H->>A: Step with tools
  A->>H: Request shell command
  H->>D: Approval card
  D->>U: Ask for a decision
  U->>D: Allow for this run
  D->>H: Resume run
  H->>A: Tool result
  A-->>D: Final answer
```

## Images

![Harnesys agent graph editor](/assets/showcase.png)

*Caption text under an image.*

Remote image URLs and inline base64 `data:image/png`, `data:image/jpeg`, `data:image/gif`, `data:image/webp`, and `data:image/svg+xml` images render in Markdown, including hover cards.

## Horizontal rule

---

## Summary

Every element above is rendered through the same markdown pipeline and stylesheet as chat transcripts in the Harnesys desk, so documentation and the app stay visually consistent.
