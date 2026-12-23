/**
 * Where the engine gets its binary assets (fonts and the HarfBuzz subsetter).
 * The browser worker fetches them from /pdf-fonts and /pdf-engine and caches
 * them; unit tests read them from disk.
 */
export interface AssetSource {
  /** A font file from public/pdf-fonts. */
  loadFont(file: string): Promise<Uint8Array>;
  /** A WebAssembly module from public/pdf-engine. */
  loadWasm(file: string): Promise<Uint8Array>;
}

export class AssetLoadError extends Error {
  constructor(public readonly asset: string, cause?: unknown) {
    super(`The PDF engine could not load ${asset}.`, { cause });
    this.name = "AssetLoadError";
  }
}

/**
 * Bump when a file in public/pdf-fonts or public/pdf-engine changes; older
 * caches are deleted the next time the engine starts.
 */
const CACHE_PREFIX = "a11y-pdf-engine-";
const CACHE_NAME = `${CACHE_PREFIX}v1`;

let pruned: Promise<void> | undefined;
function pruneOldCaches() {
  pruned ??= caches
    .keys()
    .then((names) =>
      Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name))),
    )
    .then(() => undefined, () => undefined);
  return pruned;
}

/**
 * Fetches assets from the app's own origin and keeps them in the Cache API
 * (when available) so later previews do not download them again. Nothing is
 * requested from third parties.
 */
export class BrowserAssetSource implements AssetSource {
  private memory = new Map<string, Promise<Uint8Array>>();

  constructor(private readonly baseUrl: string) {}

  loadFont(file: string) {
    return this.load(`pdf-fonts/${file}`);
  }

  loadWasm(file: string) {
    return this.load(`pdf-engine/${file}`);
  }

  private load(path: string): Promise<Uint8Array> {
    let pending = this.memory.get(path);
    if (!pending) {
      pending = this.fetchCached(new URL(path, this.baseUrl).toString()).catch((error) => {
        this.memory.delete(path);
        throw new AssetLoadError(path, error);
      });
      this.memory.set(path, pending);
    }
    return pending;
  }

  private async fetchCached(url: string): Promise<Uint8Array> {
    if (typeof caches !== "undefined") await pruneOldCaches();
    const cache = typeof caches !== "undefined" ? await caches.open(CACHE_NAME).catch(() => undefined) : undefined;
    const cached = await cache?.match(url);
    if (cached) return new Uint8Array(await cached.arrayBuffer());
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    if (cache) await cache.put(url, response.clone()).catch(() => undefined);
    return new Uint8Array(await response.arrayBuffer());
  }
}
