import type { RuntimeGlobal } from "./types";

export const DEFAULT_SRC = "https://cdn.ogbon.com/protect.js";

export class OgbonProtectError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "OgbonProtectError";
    this.code = code;
  }
}

let pending: { src: string; promise: Promise<RuntimeGlobal> } | null = null;

export interface LoadOptions {
  src?: string;
  nonce?: string;
  timeoutMs?: number;
}

/**
 * Loads Ogbon's runtime script once and resolves with `window.OgbonProtect`. The script is added without a
 * `data-public-key` attribute, so it waits for `Protect.start()` instead of starting itself.
 */
export function loadRuntime(options: LoadOptions = {}): Promise<RuntimeGlobal> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new OgbonProtectError("no_browser", "Ogbon Protect runs in the browser only."));
  }
  if (window.OgbonProtect) return Promise.resolve(window.OgbonProtect);

  const src = options.src || DEFAULT_SRC;
  if (pending && pending.src === src) return pending.promise;

  const promise = new Promise<RuntimeGlobal>((resolve, reject) => {
    const timeoutMs = options.timeoutMs ?? 10_000;
    let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    const created = !script;

    const done = (error?: OgbonProtectError) => {
      clearTimeout(timer);
      script?.removeEventListener("load", onLoad);
      script?.removeEventListener("error", onError);
      if (error) {
        if (created) script?.remove();
        pending = null;
        reject(error);
      } else if (window.OgbonProtect) {
        resolve(window.OgbonProtect);
      } else {
        pending = null;
        reject(new OgbonProtectError("load_failed", `The script at ${src} loaded but did not set up Ogbon Protect.`));
      }
    };
    const onLoad = () => done();
    const onError = () =>
      done(new OgbonProtectError("load_failed", `Could not load ${src}. Check your Content Security Policy and ad blockers.`));
    const timer = setTimeout(
      () => done(new OgbonProtectError("load_timeout", `${src} did not load within ${timeoutMs} ms.`)),
      timeoutMs,
    );

    if (!script) {
      script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.crossOrigin = "anonymous";
      if (options.nonce) script.nonce = options.nonce;
      script.setAttribute("data-ogbon-loader", "npm");
    }
    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);
    if (created) document.head.appendChild(script);
  });

  pending = { src, promise };
  return promise;
}

/** For tests: forget the cached load. */
export function resetLoader(): void {
  pending = null;
}
