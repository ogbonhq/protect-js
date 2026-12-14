import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Protect, type ProtectClient } from "./index";
import type {
  Action,
  ChallengeOptions,
  ChallengeOutcome,
  CheckOptions,
  CheckResult,
  ProveIntentOptions,
  ProveIntentResult,
  StartOptions,
} from "./types";

interface OgbonContextValue {
  client: ProtectClient | null;
  ready: boolean;
}

const OgbonContext = createContext<OgbonContextValue | null>(null);

export interface OgbonProviderProps extends StartOptions {
  children?: ReactNode;
}

/**
 * Starts Ogbon Protect in the browser when it mounts and stops it when it unmounts. Put it near the top of your
 * app. It renders nothing on the server.
 */
export function OgbonProvider({ children, ...options }: OgbonProviderProps) {
  const [client, setClient] = useState<ProtectClient | null>(null);
  const [ready, setReady] = useState(false);
  const { publicKey, src, endpoint } = options;

  useEffect(() => {
    if (!publicKey) return;
    let active = true;
    const started = Protect.start(options);
    setClient(started);
    started.ready.then((ok) => {
      if (active) setReady(ok);
    });
    return () => {
      active = false;
      setReady(false);
      setClient(null);
      started.destroy();
    };
    // Restart only when the key or where the SDK talks to changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey, src, endpoint]);

  const value = useMemo(() => ({ client, ready }), [client, ready]);
  return <OgbonContext.Provider value={value}>{children}</OgbonContext.Provider>;
}

export interface UseOgbon {
  /** True once the runtime script has loaded and the SDK is running. */
  ready: boolean;
  client: ProtectClient | null;
  /** Makes a token for an action. Never throws because of the network: check `live` before sending it. */
  check: (action?: Action | CheckOptions, options?: CheckOptions) => Promise<CheckResult>;
  /** Makes a token and returns null if none could be made. */
  getToken: (action?: Action, options?: CheckOptions) => Promise<CheckResult | null>;
  proveIntent: (action: Action, options?: ProveIntentOptions) => Promise<ProveIntentResult>;
  challenge: (options: ChallengeOptions) => Promise<ChallengeOutcome>;
}

/** Use Ogbon Protect inside an `OgbonProvider`. */
export function useOgbon(): UseOgbon {
  const ctx = useContext(OgbonContext);
  if (!ctx) throw new Error("useOgbon() must be used inside <OgbonProvider>.");
  const { client, ready } = ctx;

  const check = useCallback(
    async (action?: Action | CheckOptions, options?: CheckOptions): Promise<CheckResult> => {
      if (!client) return { token: "", live: false, expiresIn: 0, elapsedMs: 0 };
      return client.check(action, options);
    },
    [client],
  );

  const getToken = useCallback(
    async (action?: Action, options?: CheckOptions): Promise<CheckResult | null> => {
      if (!client) return null;
      try {
        const result = await client.check(action, options);
        return result.live && result.token ? result : null;
      } catch {
        return null;
      }
    },
    [client],
  );

  const proveIntent = useCallback(
    async (action: Action, options?: ProveIntentOptions): Promise<ProveIntentResult> => {
      if (!client) return { ok: false, uvVerified: false, errorCode: "not_started" };
      return client.proveIntent(action, options);
    },
    [client],
  );

  const challenge = useCallback(
    async (options: ChallengeOptions): Promise<ChallengeOutcome> => {
      if (!client) throw new Error("Ogbon Protect hasn't started yet.");
      return client.challenge(options);
    },
    [client],
  );

  return { ready, client, check, getToken, proveIntent, challenge };
}
