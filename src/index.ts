import { loadRuntime, OgbonProtectError } from "./loader";
import type {
  Action,
  ChallengeOptions,
  ChallengeOutcome,
  CheckOptions,
  CheckResult,
  ProveIntentOptions,
  ProveIntentResult,
  RuntimeClient,
  RuntimeGlobal,
  ShowBlockedOptions,
  StartOptions,
} from "./types";

export * from "./types";
export { OgbonProtectError, loadRuntime, DEFAULT_SRC } from "./loader";

export const VERSION = "1.0.0";

const AUTO_CHECK_DELAY_MS = 120;

function fallbackResult(startedAt: number): CheckResult {
  return { token: "", live: false, expiresIn: 0, elapsedMs: Math.max(0, Math.round(now() - startedAt)) };
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * A started SDK. Methods wait for the runtime script to load, so you can call them straight after `start()`.
 */
export class ProtectClient {
  readonly publicKey: string;
  /** Resolves to true once the SDK is running, or false if the runtime script couldn't load. */
  readonly ready: Promise<boolean>;
  private runtime: RuntimeClient | null = null;
  private global: RuntimeGlobal | null = null;
  private destroyed = false;
  private loadError: unknown = null;

  constructor(options: StartOptions) {
    const publicKey = String(options?.publicKey ?? "").trim();
    if (!publicKey.startsWith("ogb_pub_")) {
      throw new OgbonProtectError(
        "invalid_public_key",
        "Protect.start({ publicKey }) needs your Ogbon public key, which starts with 'ogb_pub_'.",
      );
    }
    this.publicKey = publicKey;

    if (typeof window === "undefined") {
      this.ready = Promise.resolve(false);
      return;
    }

    const { src, nonce, loadTimeoutMs, autoCheck, ...runtimeOptions } = options;
    this.ready = loadRuntime({ src, nonce, timeoutMs: loadTimeoutMs }).then(
      (global) => {
        if (this.destroyed) return false;
        this.global = global;
        this.runtime = global.start({ ...runtimeOptions, publicKey });
        if (autoCheck !== false) {
          setTimeout(() => {
            const rt = this.runtime;
            if (rt && !rt._ogbChecked && !rt.destroyed && !this.destroyed) rt.check("request").catch(() => {});
          }, AUTO_CHECK_DELAY_MS);
        }
        return true;
      },
      (error) => {
        this.loadError = error;
        if (options.debug || options.onDebug) {
          const log = options.onDebug ?? ((event: string, data?: unknown) => console.warn(`[ogbon/protect] ${event}`, data));
          log("load_failed", error);
        }
        return false;
      },
    );
  }

  /** The error from loading the runtime script, if it failed. */
  get error(): unknown {
    return this.loadError;
  }

  /**
   * Makes a one-time token for the action about to happen. Send `token` to your server in the `X-Ogbon-Token`
   * header. Never throws because of the network: if no token can be made, `live` is false and `token` is empty.
   */
  async check(action?: Action | CheckOptions, options?: CheckOptions): Promise<CheckResult> {
    const startedAt = now();
    this.assertAlive();
    if (!(await this.ready) || !this.runtime) return fallbackResult(startedAt);
    try {
      return await this.runtime.check(action, options);
    } catch (error) {
      if (error instanceof Error && (error as OgbonProtectError).code === "client_destroyed") throw error;
      return fallbackResult(startedAt);
    }
  }

  /**
   * Asks the person to confirm an action with their passkey or device biometric, so your server can tell a
   * person approved it and not an AI agent acting alone.
   */
  async proveIntent(action: Action, options?: ProveIntentOptions): Promise<ProveIntentResult> {
    this.assertAlive();
    if (!(await this.ready) || !this.runtime) {
      return { ok: false, uvVerified: false, errorCode: "not_loaded", errorMessage: "Ogbon Protect did not load." };
    }
    return this.runtime.proveIntent(action, options);
  }

  /** Shows Ogbon's challenge screen: a one-time code, a passkey or an invisible proof of work. */
  async challenge(options: ChallengeOptions): Promise<ChallengeOutcome> {
    this.assertAlive();
    if (!(await this.ready) || !this.global) {
      throw new OgbonProtectError("not_loaded", "Ogbon Protect did not load, so it can't show a challenge.");
    }
    return this.global.challenge(options);
  }

  /**
   * Protects a form on submit: makes a token, puts it in a hidden field (`ogbonToken` by default) and submits the
   * form. Returns a function that removes the protection.
   */
  async attachForm(
    form: HTMLFormElement,
    action?: Action,
    options?: { fieldName?: string; checkOptions?: CheckOptions },
  ): Promise<() => void> {
    this.assertAlive();
    if (!(await this.ready) || !this.runtime) return () => {};
    return this.runtime.attachForm(form, action, options);
  }

  /** Stops the SDK and removes its listeners. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.runtime) {
      const global = this.global;
      if (global && global.current() === this.runtime) global.destroy();
      else this.runtime.destroy();
    }
    this.runtime = null;
    if (current === this) current = null;
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  private assertAlive(): void {
    if (this.destroyed) throw new OgbonProtectError("client_destroyed", "This Ogbon Protect client has been destroyed.");
  }
}

let current: ProtectClient | null = null;

function requireCurrent(method: string): ProtectClient {
  if (!current) {
    throw new OgbonProtectError("not_started", `Call Protect.start({ publicKey }) before calling Protect.${method}().`);
  }
  return current;
}

export const Protect = {
  /** Starts the SDK. Call it once, when your app loads. Starting again replaces the earlier client. */
  start(options: StartOptions): ProtectClient {
    const client = new ProtectClient(options);
    current?.destroy();
    current = client;
    return client;
  },
  /** The running client, or null before `start()`. */
  current(): ProtectClient | null {
    return current;
  },
  check(action?: Action | CheckOptions, options?: CheckOptions): Promise<CheckResult> {
    return requireCurrent("check").check(action, options);
  },
  proveIntent(action: Action, options?: ProveIntentOptions): Promise<ProveIntentResult> {
    return requireCurrent("proveIntent").proveIntent(action, options);
  },
  challenge(options: ChallengeOptions): Promise<ChallengeOutcome> {
    return requireCurrent("challenge").challenge(options);
  },
  /** Shows Ogbon's block screen yourself, for example after your server got a `block` verdict. */
  async showBlocked(options?: ShowBlockedOptions): Promise<void> {
    const client = requireCurrent("showBlocked");
    if (await client.ready) window.OgbonProtect?.showBlocked(options);
  },
  hideBlocked(): void {
    if (typeof window !== "undefined") window.OgbonProtect?.hideBlocked();
  },
  destroy(): void {
    current?.destroy();
    current = null;
  },
};

/**
 * Makes a token for an action and never throws. Works whether the SDK was started with `Protect.start()` or by the
 * script tag. Returns null when the SDK isn't started or no token could be made, so the caller can send the
 * request without the header and let the server decide.
 */
export async function getProtectToken(action?: Action, options?: CheckOptions): Promise<CheckResult | null> {
  try {
    let result: CheckResult;
    if (current && !current.isDestroyed) {
      result = await current.check(action, options);
    } else {
      // Started by the script tag (data-public-key) instead of Protect.start()
      const runtime = typeof window !== "undefined" ? window.OgbonProtect?.current() : null;
      if (!runtime || runtime.destroyed) return null;
      result = await runtime.check(action, options);
    }
    return result.live && result.token ? result : null;
  } catch {
    return null;
  }
}

export const OGBON_TOKEN_HEADER = "X-Ogbon-Token";

export default Protect;
