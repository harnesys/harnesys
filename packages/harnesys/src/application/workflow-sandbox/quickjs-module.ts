import variant from '@jitl/quickjs-singlefile-cjs-release-sync';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';

let modulePromise: Promise<QuickJSWASMModule> | undefined;

export function getSandboxQuickJS(): Promise<QuickJSWASMModule> {
  if (modulePromise === undefined) {
    modulePromise = newQuickJSWASMModuleFromVariant(variant).catch((error: unknown) => {
      modulePromise = undefined;
      throw error;
    });
  }
  return modulePromise;
}
