/**
 * Browser stand-in for Node's "module" builtin. HarfBuzz's Emscripten loader
 * imports it only when it runs in Node, which never happens in the browser,
 * but the bundler still has to resolve the import (see next.config.ts).
 */
export function createRequire(): never {
  throw new Error("createRequire is not available in the browser.");
}
