# @ogbon/protect

Ogbon Agent protection for the browser. It tells people apart from bots, automated browsers and AI agents on your
sign-ups, logins, password resets and payments, and gives your server a one-time token to check with Ogbon.

- Docs: https://docs.ogbon.com/sdks/web
- Server SDKs: [Node.js](https://github.com/ogbonhq/ogbon-node), [Python](https://github.com/ogbonhq/ogbon-python), [Go](https://github.com/ogbonhq/ogbon-go), [PHP](https://github.com/ogbonhq/ogbon-php)

## Install

```bash
npm install @ogbon/protect
```

The package is a small typed loader. The detection runtime itself loads from `https://cdn.ogbon.com/protect.js`, so
your app gets Ogbon's detection updates without a new release. Prefer a script tag? See
[Script tag](https://docs.ogbon.com/sdks/web#script-tag).

## Start it once

```ts
import { Protect } from "@ogbon/protect";

Protect.start({ publicKey: "ogb_pub_live_..." });
```

Your public key is in the Ogbon dashboard under **Agent protection > Keys and SDK**. It is safe to ship in your
frontend. Never put your secret key (`ogb_sec_...`) in the browser.

## Check before a sensitive request

```ts
import { getProtectToken } from "@ogbon/protect";

async function onSubmit(form: HTMLFormElement, email: string) {
  const check = await getProtectToken("signup", { email, form });

  // Stop early if Ogbon already knows this is a bot. Never use the browser verdict to let a request through.
  if (check?.verdict === "block") return;

  await fetch("/api/signup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(check ? { "X-Ogbon-Token": check.token } : {}),
    },
    body: JSON.stringify({ email }),
  });
}
```

Your server then sends the token to Ogbon with your secret key and gets `allow`, `challenge` or `block`. Each token
works once, for two minutes.

`getProtectToken` never throws. It returns `null` when the SDK isn't started or no token could be made (for example
when an ad blocker or your Content Security Policy blocked the script), and your server decides what to do with a
request that has no token.

## React

```tsx
import { OgbonProvider, useOgbon } from "@ogbon/protect/react";

export function App() {
  return (
    <OgbonProvider publicKey={import.meta.env.VITE_OGBON_PUBLIC_KEY}>
      <SignupForm />
    </OgbonProvider>
  );
}

function SignupForm() {
  const { getToken } = useOgbon();
  // const check = await getToken("signup", { email });
}
```

## Content Security Policy

If your site sends a CSP, allow:

```
script-src  https://cdn.ogbon.com 'wasm-unsafe-eval'
connect-src https://api.ogbon.com
worker-src  'self' blob:
```

## API

| Call | What it does |
| --- | --- |
| `Protect.start(options)` | Loads the runtime and starts it. Call once. Returns a `ProtectClient`. |
| `Protect.check(action?, options?)` | Makes a token. Never throws because of the network: check `live`. |
| `getProtectToken(action?, options?)` | Makes a token, or returns `null`. |
| `Protect.proveIntent(action, { params })` | Asks the person to confirm with a passkey or device biometric. |
| `Protect.challenge({ sessionId, kind, onVerify, onOutcome })` | Shows Ogbon's one-time code, passkey or proof-of-work challenge. |
| `Protect.showBlocked()` / `Protect.hideBlocked()` | Shows or hides Ogbon's block screen. |
| `Protect.destroy()` | Stops the SDK. |

Start options: `publicKey`, `src`, `timeoutMs` (1800), `loadTimeoutMs` (10000), `autoCheck` (true),
`autoAttachForms` (false), `showBlockModal` (true), `captureEmailDomain` (true), `nonce`, `debug`, `onDebug`.

## Licence

MIT
