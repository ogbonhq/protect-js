/** What Ogbon decided about a request. */
export type Verdict = "allow" | "challenge" | "block";

/** Who Ogbon thinks is behind the request. */
export type Who = "person" | "bot" | "ai_agent" | "verified_agent";

/**
 * The action being protected. Ogbon has rules for the named actions, and any other short tag works too.
 * Leave it out and Ogbon works it out from the page path.
 */
export type Action =
  | "signup"
  | "login"
  | "payment"
  | "otp"
  | "promo"
  | "loan"
  | "forgot_password"
  | "reset_password"
  | "request"
  | (string & {});

export interface Signal {
  key: string;
  level: "high" | "medium" | "low" | "good" | (string & {});
}

export interface MatchedRule {
  id: string;
  name: string;
}

export interface StartOptions {
  /** Your public key, from Keys and SDK in the Ogbon dashboard. Starts with `ogb_pub_`. */
  publicKey: string;
  /** Where the runtime script is loaded from. Change it only if you host the script yourself. */
  src?: string;
  /** Ogbon's API address. Leave it out unless Ogbon support gives you another one. */
  endpoint?: string;
  /** How long `check()` waits for a token before giving up, in milliseconds. Default 1800. */
  timeoutMs?: number;
  /** How long to wait for the runtime script to load, in milliseconds. Default 10000. */
  loadTimeoutMs?: number;
  /** Run a background check for the page as soon as the SDK starts. Default true. */
  autoCheck?: boolean;
  /**
   * Find forms with a `data-ogbon-action` attribute and protect them on submit. The token goes into a hidden
   * `ogbonToken` field. Default false.
   */
  autoAttachForms?: boolean;
  /** Show Ogbon's block screen when a check comes back `block`. Default true. */
  showBlockModal?: boolean;
  /** Read the email domain (never the full address) from the form passed to `check()`. Default true. */
  captureEmailDomain?: boolean;
  /** A CSP nonce for the script tag, if your Content Security Policy uses nonces. */
  nonce?: string;
  /** Log what the SDK does to the console. */
  debug?: boolean;
  /** Receive the SDK's debug events instead of logging them. */
  onDebug?: (event: string, data?: unknown) => void;
  /** A fetch implementation to use instead of the global one. */
  fetch?: typeof fetch;
}

export interface CheckOptions {
  /** The email address typed into the form. Ogbon uses it to spot throwaway and newly registered domains. */
  email?: string;
  /** The email domain alone, if you'd rather not send the address. */
  emailDomain?: string;
  /** The form being submitted. Ogbon reads how it was filled in, and the email domain if one is typed in it. */
  form?: HTMLFormElement | null;
  /** A short description of what is being done, such as a path or a promo code. Shown in the dashboard. */
  detail?: string;
  /** Overrides `timeoutMs` from `start()` for this check. */
  timeoutMs?: number;
  /** Overrides `showBlockModal` from `start()` for this check. */
  showBlockModal?: boolean;
}

export interface CheckResult {
  /** The one-time token. Send it to your server in the `X-Ogbon-Token` header. It works once, for two minutes. */
  token: string;
  /** False when no token could be made, for example because the script was blocked or Ogbon didn't answer. */
  live: boolean;
  /** Seconds until the token expires. */
  expiresIn: number;
  /** How long the check took, in milliseconds. */
  elapsedMs: number;
  /**
   * Ogbon's early verdict. Use it to stop a blocked request in the browser, never to let one through: only the
   * verdict your server gets from Ogbon counts.
   */
  verdict?: Verdict;
  who?: Who;
  sessionId?: string;
  deviceId?: string;
  rule?: MatchedRule | null;
  signals?: Signal[];
}

export interface ProveIntentOptions {
  /** The details of what the person is approving, such as `{ amount: 50000, to: "0123456789" }`. */
  params?: unknown;
  /** The WebAuthn relying party ID. Defaults to the page's host name. */
  rpId?: string;
}

export interface ProveIntentResult {
  ok: boolean;
  /** True when the person confirmed with a passkey or device biometric. */
  uvVerified: boolean;
  provenance?: string;
  hardwareKeyId?: string;
  credentialId?: string;
  paramsHash?: string;
  intentProofToken?: string;
  intentReceipt?: string;
  intentChain?: unknown;
  /** Why it failed: `webauthn_unsupported`, `user_cancelled`, `challenge_failed`, `verify_failed` and so on. */
  errorCode?: string;
  errorMessage?: string;
}

export type ChallengeKind = "email_otp" | "sms_otp" | "passkey" | "pow";

export interface ChallengeVerifyInput {
  sessionId: string;
  kind: ChallengeKind;
  /** The code the person typed, for `email_otp` and `sms_otp`. */
  code?: string;
  /** The passkey assertion, for `passkey`. */
  credential?: Record<string, unknown>;
  /** The solved proof of work, for `pow`. */
  pow?: { challenge: string; difficulty: number; nonce: number | string; hash: string; elapsedMs: number };
}

export interface ChallengeOutcome {
  sessionId: string;
  kind: ChallengeKind;
  status: "passed" | "failed" | "abandoned";
  /** A sentence for the dashboard, such as "Passed with an email code". */
  outcome: string;
  attempts: number;
  elapsedMs: number;
}

export interface ChallengeOptions {
  /** The `session_id` from the verdict your server got. */
  sessionId: string;
  kind: ChallengeKind;
  /** Check the code or proof on your server and return whether it was right. */
  onVerify: (input: ChallengeVerifyInput) => Promise<{ ok: boolean; error?: string }>;
  /** Called once the challenge ends. Send it to your server so it can report the outcome to Ogbon. */
  onOutcome?: (outcome: ChallengeOutcome) => void | Promise<void>;
  /** Where to show the challenge. Defaults to `document.body`. */
  container?: HTMLElement;
  /** How many digits the code has. Default 6. */
  codeLength?: number;
  /** Where the code was sent, shown to the person, such as "a•••@gmail.com". */
  targetHint?: string;
  /** Proof-of-work difficulty for `pow`, from 10 to 20. Default 15. */
  powDifficulty?: number;
}

export interface ShowBlockedOptions {
  sessionId?: string;
  deviceId?: string;
  ruleName?: string;
  signals?: Signal[];
  container?: HTMLElement;
}

/** The runtime client the CDN script creates. */
export interface RuntimeClient {
  check(action?: Action | CheckOptions, options?: CheckOptions): Promise<CheckResult>;
  proveIntent(action: Action, options?: ProveIntentOptions): Promise<ProveIntentResult>;
  challenge(options: ChallengeOptions): Promise<ChallengeOutcome>;
  attachForm(form: HTMLFormElement, action?: Action, options?: { fieldName?: string; checkOptions?: CheckOptions }): () => void;
  destroy(): void;
  destroyed?: boolean;
  _ogbChecked?: boolean;
}

/** `window.OgbonProtect`, set by https://cdn.ogbon.com/protect.js. */
export interface RuntimeGlobal {
  start(options: Record<string, unknown>): RuntimeClient;
  current(): RuntimeClient | null;
  check(action?: Action | CheckOptions, options?: CheckOptions): Promise<CheckResult>;
  proveIntent(action: Action, options?: ProveIntentOptions): Promise<ProveIntentResult>;
  challenge(options: ChallengeOptions): Promise<ChallengeOutcome>;
  showBlocked(options?: ShowBlockedOptions): unknown;
  hideBlocked(): void;
  destroy(): void;
}

declare global {
  interface Window {
    OgbonProtect?: RuntimeGlobal;
  }
}
