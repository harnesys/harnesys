# impact

Change-radius analysis for a TypeScript repository.

It answers one question: **after editing this, what else can change behavior?**

The same analysis powers three jobs:

1. plan-time research — declare what you are about to touch, get the blast radius
2. post-edit triage — read `git diff`, weigh every change, list the tests to run
3. proof — replay past commits and measure how many of the specs they touched were selected

Works on any git + TypeScript repo. Nothing is hardcoded to a specific layout: the root comes from
`git rev-parse --show-toplevel`, packages come from their `package.json`, aliases come from any
`tsconfig*.json`.

## Install in another repo

Copy the `scripts/impact/` folder and add scripts to `package.json`:

```json
{
  "scripts": {
    "impact": "bun run scripts/impact/impact.ts",
    "impact:diff": "bun run scripts/impact/impact-diff.ts",
    "impact:check": "bun run scripts/impact/impact-diff.ts --agent",
    "impact:backtest": "bun run scripts/impact/impact-backtest.ts"
  }
}
```

Requires Bun and a `typescript` package resolvable from the repo root. No other dependencies.

## Commands

### `impact` — planned change

```
bun run impact 'src/features/desk/model/sync-threads.ts#listThreads'
bun run impact 'src/domain/thread/attachment.ts#sanitizeFileName:internal'
bun run impact --scope apps/webui 'src/shared/api/threads.ts'
```

Input is `path[#Symbol][:internal]`. `surface` (default) means the contract or behavior changes, so the
full reverse closure is reported. `internal` means only the implementation changed, so the report stops
at direct consumers and the symbol's own spec. A symbol that is declared but not exported is still
analysable: the report says so and matches consumers at module level.

Output: direct consumers, `implementors` for ports and abstract classes, transitive files by depth,
tests split into `close (depth <= 2)` and `structural (depth > 2)`. An unknown file or a symbol that is
neither exported nor declared is an error with exit code 1 and the list of exports of that module.

Two consumer lists are reported because an import is not a use:

- `direct` — a declaration in the file references the symbol (checked through the AST)
- `unconfirmed` — the file imports the module (often `import * as ns`) but never references the symbol

### `impact:diff` — actual change

```
bun run impact:diff                # full report
bun run impact:diff --agent        # compact, exits 1 on a blocking change
bun run impact:diff --full         # everything down to score 0
bun run impact:diff --scope apps/webui
```

Reads `git diff HEAD`, parses the old and new AST of every touched file, and classifies each changed
declaration. Comments, formatting and pure import changes produce no finding.

| change | weight |
|---|---|
| signature of an exported declaration | 1.00 |
| removal of an export | 0.90 |
| class or method signature | 0.70 |
| function or method body | 0.60 |
| constant value | 0.60 |
| interface member type | 0.50 |
| `*.module.ts` provider wiring | 0.50 |
| module-scope statement change (catch-all) | 0.50 |
| class constructor signature (DI builds it from metadata) | 0.45 |
| added interface member (implementors may break) | 0.25 |
| added export, added class member, added field | 0.00 |
| added key to an object literal or Zod schema (`.optional()` or data field) | 0.00 |
| added **required** key to a type literal (props, DTO contracts) | signature weight |
| symbol moved to another file (removal + addition in the same diff) | 0.00 |
| non-exported symbol (weight halved, then seeded at file level) | x 0.50 |

Weights propagate backwards over the dependency graph with `score * 0.5` per hop, floor `0.05`, depth
limit 5. A file reached by several changes keeps the highest score.

Every row carries how the edge was established:

- `symbol` — a declaration inside the file references the changed symbol, including through a
  re-export chain (barrel → module → symbol)
- `import` — the file references the module (another member of it) but not this symbol, so the score is
  multiplied by `0.35`. A namespace import that never touches the module produces no edge at all
- `fallback` — the changed symbol is internal or has no consumers; the file itself seeds the walk

The report ends with `manual check`: changes of weight `>= 0.5` with no test within one hop.
The threshold includes body changes (`0.60`), so an untested implementation edit cannot pass silently. Excluded
from the gate because another check already covers them:

- removals and moves — the compiler catches dangling imports
- constructors — the DI container builds them from metadata, boot proves or breaks the wiring
- `*.module.ts` wiring — boot proves the container
- non-exported symbols — not part of the public contract
- signature changes whose every consumer is itself in the diff — the compiler proves it, a test adds nothing

A spec counts as coverage only when its reference to the changed symbol is confirmed (`symbol`
confidence). A spec that merely imports the module, or reaches it through another function, does not
clear the gate: it does not call what changed. References are collected through the whole statement
tree, so calls inside `describe(...)`/`test(...)` bodies count.

Changes in `.tsx` files are reported as `advisory` instead of blocking: presentation is verified by a
hand pass or a boot, not by a unit spec.

In `--agent` mode a non-empty list exits with code 1 and states the action: add a test or say why
manual verification is enough. That is the hook contract.

### `impact:backtest` — proof on history

```
bun run impact:backtest --commits 20 --cutoff 0.25
bun run impact:backtest --commits 10 --scope apps/webui --verbose
```

Replays the last N commits read-only: file contents come from `git ls-tree` + `git cat-file --batch`,
nothing is checked out, the working tree and index are untouched. For each commit it builds the graph
from the parent tree, runs the same classifier and propagation, then compares the predicted test
selection with the specs the commit actually had to change.

- `spec recall` — share of the spec files the commit changed that the radius selected
- `hit` — predicted specs the commit actually changed (precision proxy)
- `tests selected` — the cost: how many specs the tool asks you to run

Baseline on the Harnesys repo (10 commits, cutoff 0.25): spec recall 0.87, ~80 of 950 specs selected.

## Scope

The tool's own folder (`scripts/impact/`) is always excluded from the diff, so testing the tool does not
pollute the report.

`--scope` is repeatable and works on all three commands. It limits what is scanned and reported;
changed files outside it are counted in a `note:` line so a too-narrow scope is visible. Scanning one
app instead of the whole repo takes the run from ~4.5s to ~1.5s.

## Graph

Edges are built from:

- resolved relative imports and re-exports (barrels are traversed, not counted as consumers)
- `tsconfig` `paths` aliases (`@/*`, …)
- workspace packages resolved through their `package.json` (`name`, `exports`, `module`, `main`, `types`)
- `provide`/`useClass` pairs in `*.module.ts`: a port consumer depends on the adapter wired to it

## Known limits

Printed by the tool on every run instead of hidden:

- EventBus topic strings, `dynamic import()`, route and command ids are not edges
- move detection works inside one diff (removal here + addition there); a rename across commits looks
  like a removal
- unresolvable relative specifiers and provider pairs are counted and reported
- class members are traced at file granularity: changing a method marks every consumer of the class
- `this.member` is only visible inside the declaring file

## Performance

Full scan of ~6.5k modules: 4-5s, single process, no watcher. Scoped to one app: ~1.5s. Reference
refinement parses only the files inside the radius, so it adds under 200ms. A parse cache keyed by blob
sha is reused by the backtest, so replaying a commit costs only the files it touched.
