---
title: "File tools"
order: 8
description: "Reference for the files pack: reading, writing, editing, deleting, moving, searching and attaching files."
---

# File tools

All file tools live in the `files` pack, group `files`. Path parameters resolve relative to the run working directory (`cwd`, named by the `<working-directory>` context note) and accept absolute paths elsewhere when file access allows them. Every file tool runs the file access gate (`read` or `edit`) before execution; denial aborts the call (and for batch file calls, aborts the whole batch before anything is written). Blocklisted paths are rejected with `Path is blocked (<pattern>): <path>` by tools that open a specific path, and filtered from `list_dir`/`glob`/`grep` results; by default `read_file` blocks only the hard VCS/build blocklist (sensitive text files ask for approval and return masked values), while the other file tools use `DEFAULT_PATH_BLOCKLIST` (sensitive paths plus VCS/build directories). Paths inside `.harnesys/threads/<id>/attachments` and `tool-outputs` are read-only and `.runtime` is denied by derived rules.

| Tool | Operations | Side effect | Default gate | Gated action |
| --- | --- | --- | --- | --- |
| `read_file` | `fs.read` | read | allow | read |
| `file_read_image` | `fs.read` | read | allow | read |
| `extract_file_text` | `fs.read` | read | allow | read |
| `list_dir` | `fs.read` | read | allow | read |
| `glob` | `fs.read` | read | allow | read |
| `grep` | `fs.read` | read | allow | read |
| `attach_file` | `fs.read` | write | allow | read |
| `write_file` | `fs.write` | write | ask | edit |
| `write_xlsx` | `fs.write` | write | ask | edit |
| `write_docx` | `fs.write` | write | ask | edit |
| `edit_file` | `fs.write` | write | ask | edit |
| `delete_file` | `fs.write` | destructive | ask | edit (no-follow) |
| `move_file` | `fs.write` | write | ask | edit |

Policy keys are `tool:<name>`; there are no action parameters.

## `read_file`

Reads a text file with numbered lines `N: <text>`; the prefix is reference-only. Input: `path` (string, required), `offset` (integer ≥ 1, 1-based start line), `limit` (integer ≥ 1, capped at 2,000 lines). Omitting `offset`/`limit` returns the whole file when it fits within 64,000 characters (`DEFAULT_MAX_READ_CHARS`), otherwise the first 2,000 lines. Each line is clipped at 2,000 chars with a `… (line clipped)` marker; a trailing `\r` of CRLF lines is not shown; a leading UTF-8 BOM stays in line 1.

Returns `{ content, totalLines, truncated }`. `truncated: true` means more lines or a clipped line remain. `offset` past the end of a non-empty file is an error. Errors: missing file (`File not found`), directory (`Is a directory: ... Use list_dir`), non-regular file, binary file (`Binary file: ...`), blocked path. Secret files (`.env*`, private keys, credential files matching `SENSITIVE_PATH_PATTERNS`) need user approval on first read (`ask` from the file gate even if the path is otherwise allowed) and are returned with secret values masked: env lines with secret-looking keys/URL credentials show `[REDACTED]`, other secret files are fully masked as `[REDACTED]` (blank lines preserved), and secret-like patterns are redacted.

## `write_file`

Writes or creates text files. Input: one of (a) `path` (non-empty string) + `content` (string) + optional `overwrite` boolean, or (b) `files` (non-empty array of `{ path, content, overwrite? }`); sending both forms is rejected (`Provide either path/content or files, not both`). `content` is written verbatim; `read_file` line prefixes must be stripped before writing it back. Existing files are replaced unless `overwrite: false` (`File exists and overwrite is false: <path>`). Parent directories are created. Returns `{ path, bytes, created }` for a single write, or `{ written, failed: [{ path, error }] }` for a batch (failed entries do not discard successful ones). Writes to secret/blocked paths are refused.

## `edit_file`

Exact string replacement in a file. Input: either `path`, `old_string`, `new_string` (optional, defaults to `''`), `replace_all` boolean, or `edits` array of `{ path, old_string, new_string, replace_all? }`; mixing forms is rejected. `old_string` must not be empty (`old_string must not be empty. Use write_file ...`) and must differ from `new_string` (`No changes to apply: old_string and new_string are identical.`).

Matching is exact first, then tolerates Unicode quote/dash/space variants and trailing whitespace; line endings are preserved per matched region; a leading BOM is preserved. A string difference only in `\r` is treated as an explicit line-ending change. If `old_string` matches more than once and `replace_all` is false, the error says `old_string matched N times; set replace_all or narrow context`. A missing match uses `notFoundError` guidance based on file content. Single edit returns `{ path, replacements, diff }` where `diff` is a unified diff capped at 50 lines (`... N more diff lines omitted`); batch returns `{ applied, results: [{ path, replacements }], failed: [{ path, error }] }`.

## `delete_file`

Deletes files by `path`, a `paths` array, or a `pattern` glob — exactly one mode is required (`Provide exactly one of path, paths, or pattern (got: N)`). Optional `recursive` boolean and `dry_run` boolean.

- Pattern deletes are dry-run unless `dry_run: false`: default returns `{ pattern, matches, deleted: 0, dry_run: true, next: "Dry run — ..." }`. With `dry_run: false`, matches without write access are skipped and `failed` lists errors.
- Direct delete refuses the run workdir itself, refuses directories unless `recursive: true` (`Is a directory: <path>; pass recursive: true ...`), refuses blocked paths, and deletes a symlink itself without following it. `dry_run: true` reports the entry kind without deleting.
- Results: single `{ path, kind, deleted, dry_run, next? }`; batch `{ paths, deleted, failed, dry_run, next? }`; pattern `{ pattern, matches, deleted, failed, dry_run }`.

## `move_file`

Moves or renames by `from`/`to` pair or `moves` array of `{ from, to }`, with optional `overwrite` boolean; mixing forms is rejected. Creates the target parent directory; refuses to move a path into itself; refuses an existing target unless `overwrite: true`; refuses a target of a different kind (file vs directory); refuses the run workdir root. Single returns `{ from, to, moved: 1 }`; batch returns `{ moved, failed: [{ from, to, error }] }`.

## `write_xlsx`

Creates an `.xlsx` workbook atomically. Input: `path`, `overwrite` boolean, `sheets` non-empty array of `{ name, rows, columnWidths?, boldHeader? }`. `rows` is a 2D array of strings/numbers/booleans/null; the first row is bold unless `boldHeader: false`; `columnWidths` sets widths in characters. Requires at least one sheet; refuses existing file with `overwrite: false`; returns `{ path, bytes, sheets, created }` (and writes via a temp file then replaces).

## `write_docx`

Creates a `.docx` document from ordered `blocks` (non-empty required) and `path` (+ optional `overwrite`). Block types: `heading` (`text`, `level` 1–6), `paragraph` (`text`, optional `bold`), `bullet` (`text`), `table` (`rows` 2D string array, optional `headerRow` default true, optional `columnWidths` numbers), `pageBreak`. Requires at least one block; same overwrite rules; returns `{ path, bytes, blocks, created }`.

## `file_read_image`

Reads a PNG, JPEG or WebP image and attaches it to the conversation so the model sees it in the next turn. Input: `path` (required). Returns `{ ok: true, path, mediaType, kind: 'image' }`. Files over `MAX_IMAGE_BYTES` (3,670,016 bytes) or with a long side over `MAX_IMAGE_DIMENSION` (1,568 px) are downscaled to JPEG (80% quality, repeated 0.7× downscale until within caps or the shorter side would drop below 256 px; failure `Image too large even after downscale (...)`). Files outside the thread directory are copied into `read-image/` under the thread dir; inside-thread files are attached in place. Errors: unsupported extension (`Unsupported image type (png, jpeg, webp are supported): ...`), missing thread directory, missing file, blocked path. Uses read file access.

## `extract_file_text`

Extracts plain text/Markdown from a document. Input: `path` (required). Supported formats are detected by MIME and extension: PDF (`.pdf`, requires a text layer; scanned PDFs error `PDF has no text layer ... OCR is required`), Word (`.docx`; legacy `.doc` is unsupported with a clear error), Excel (`.xlsx`, `.xls`; every sheet rendered as a Markdown table), CSV (`.csv`; large CSVs row-limited with a clear note). Returns `{ fileName, format, content, truncated }`; extraction is capped at 200,000 characters (`MAX_TEXT_CHARS`). Unsupported formats suggest `read_file` or `file_read_image`.

## `list_dir`

Lists directory entries under the workdir. Input: optional `path` (default `.`), optional `depth` (integer ≥ 1, default 1). Returns `{ path, entries: [{ name, type, size }], truncated }`: `type` is `file` (size bytes), `dir` (size null), or `symlink` (never followed or recursed into); hidden/blocked entries filtered by the search filter (gitignore and blocklist; `.harnesys` metadata is visible only when not blocked). Capped at `DEFAULT_LIST_DIR_LIMIT` (500) entries; `truncated` is true at the cap. Errors: `Directory not found`, `Not a directory`.

## `glob`

Finds files by glob pattern. Input: `pattern` (required), optional `path` directory to scan (relative to the workdir, or an absolute path inside an attached source root that file access allows). Scans recursively, respects the blocklist and .gitignore, does not match symlinks, and returns `{ pattern, matches }` with matches relative to the workdir as forward-slash paths. Path access is checked on the scan root (`path` or `.`).

## `grep`

Searches file contents with a regular expression. Input: `pattern` (required), optional `path` (file or directory to search, default `.`), optional `glob` filter, optional `maxResults` (integer ≥ 1, default 100). Uses ripgrep when available (with a pure-JS fallback), respects `.gitignore` and the pack blocklist, includes hidden files, and excludes `.harnesys`. Returns `{ pattern, matches: [{ file, line, text }], truncated, errors? }`: `file` is workdir-relative, `line` 1-based, lines over 2,000 chars are clipped with `… (line clipped)` and secret-matching lines are masked. `truncated: true` means more matches exist or a line was clipped; unreadable files are skipped and reported in `errors`. A 30-second timeout with no rows throws `grep timed out after 30000ms. Narrow the search ...`. Invalid regex throws from `compilePattern`.

## `attach_file`

Attaches a file to the agent reply so the user can open it from the chat. Input: `path` (required; relative to the working directory, or absolute for files outside it), optional `sourcePath` (absolute source root for `mode: "link"` when the file lives in a source), `worktreePath` (absolute worktree path for link), optional `name` display override, optional `mode` (`copy` default, or `link`). Gated by read access. `mode: "copy"` snapshots bytes as a thread attachment (use for generated deliverables); returns the attachment tool result with path relative to the thread dir or run root. `mode: "link"` references an existing thread-dir or connected-source file in place and returns `{ ok: true, path, name, mediaType, kind, sizeBytes, link: { source: 'thread' | 'project', ... } }`; it follows the file, so moving or deleting it breaks the chip. Files elsewhere are not linkable. Uses `source_list`/`sources` to find source roots.
