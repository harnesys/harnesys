export const LSP_CLIENT_CAPABILITIES = {
  textDocument: {
    synchronization: { didSave: true },
    hover: { contentFormat: ['markdown', 'plaintext'] },
    definition: { linkSupport: true },
    references: {},
    completion: {
      completionItem: {
        snippetSupport: true,
        commitCharactersSupport: true,
        documentationFormat: ['markdown', 'plaintext'],
        deprecatedSupport: true,
        preselectSupport: true,
        insertReplaceSupport: true,
        labelDetailsSupport: true,
        resolveSupport: {
          properties: ['documentation', 'detail', 'additionalTextEdits'],
        },
        insertTextModeSupport: { valueSet: [1, 2] },
      },
    },
    publishDiagnostics: {},
    diagnostic: {},
  },
  workspace: { configuration: true, workspaceFolders: true },
  project: { projectFolders: true },
};
