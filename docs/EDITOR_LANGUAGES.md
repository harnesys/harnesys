# Editor language support

Language support is split into two layers.

1. `apps/webui/src/shared/lib/editor-languages.ts` — the canonical language catalog. It owns language ids, labels, Monaco language ids, extensions, aliases, and status-bar options. `detectLanguage`, `monacoLanguageId`, and `editorLanguageOptions` read only from this catalog.
2. `apps/webui/src/widgets/file-pane/model/languages/` — per-language Monaco feature packs. A feature pack owns optional language behavior:
   - `links` (`LanguageLinkSupport`): finds navigable tokens in a line and resolves a token to a project path. The editor uses it for Cmd/Ctrl-hover highlighting, Cmd/Ctrl+click opening, F12 definitions, hover peek, and link clicks.
   - `semanticTokens` (`LanguageSemanticTokensSupport`): supplies semantic token data for Monaco.
   - additional capabilities are added to `LanguageFeaturePack` when a real language needs them.

`model/languages/registry.ts` maps canonical languages to Monaco language ids and is the only lookup used by the UI bindings. UI modules are language-agnostic: `ui/monaco-language-features.ts` registers definition and semantic-token providers, `ui/monaco-language-links.ts` handles link clicks, and `ui/monaco-navigation-link.ts` handles Cmd/Ctrl-hover highlighting. `ui/monaco-project-context.ts` holds the active project/file context shared by those bindings.

## Adding a language

1. Add an entry to `EDITOR_LANGUAGES` in `shared/lib/editor-languages.ts` (id, label, extensions, optional `monacoId`, aliases, badge).
2. If the language needs editor behavior, create a folder in `model/languages/<language>/` with its implementations and an `index.ts` exporting a `LanguageFeaturePack`.
3. Add the pack to `FEATURE_PACKS` in `model/languages/registry.ts`.
4. Reuse `model/languages/path-utils.ts` for path resolution; keep language-specific syntax and resolution rules inside the language folder.

No language checks belong in `ui/monaco-*` files; new languages plug in through the registry.
