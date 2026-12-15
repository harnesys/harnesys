declare module 'monaco-editor/editor/standalone/browser/standaloneServices.js' {
  export const StandaloneServices: {
    get<T>(service: new () => T): T;
  };
}
declare module 'monaco-editor/platform/configuration/common/configuration.js' {
  interface IConfigurationService {
    updateValues(values: Array<[string, unknown]>): boolean;
  }
  export const IConfigurationService: {
    new (): IConfigurationService;
  };
}
declare module 'monaco-editor/editor/common/services/languageFeatures.js' {
  import type { editor, languages } from 'monaco-editor';

  interface LanguageFeatureRegistry<T> {
    ordered(model: editor.ITextModel, recursive?: boolean): T[];
  }
  interface LanguageFeaturesService {
    definitionProvider: LanguageFeatureRegistry<languages.DefinitionProvider>;
    hoverProvider: LanguageFeatureRegistry<languages.HoverProvider>;
    referenceProvider: LanguageFeatureRegistry<languages.ReferenceProvider>;
  }
  export const ILanguageFeaturesService: {
    new (): LanguageFeaturesService;
  };
}
declare module 'monaco-editor/platform/keybinding/common/keybinding.js' {
  interface ResolvedKeybinding {
    getLabel(): string | null;
  }
  interface KeybindingService {
    lookupKeybinding(commandId: string): ResolvedKeybinding | undefined;
  }
  export const IKeybindingService: {
    new (): KeybindingService;
  };
}
