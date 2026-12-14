import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SRC, getProtectToken, OgbonProtectError, Protect } from "../src/index";
import { resetLoader } from "../src/loader";
import type { RuntimeClient, RuntimeGlobal } from "../src/types";

const KEY = "ogb_pub_test_abcdefghijklmnop";

function fakeRuntime() {
  let current: RuntimeClient | null = null;
  const started: Record<string, unknown>[] = [];
  const makeClient = (): RuntimeClient => {
    const client: RuntimeClient = {
      _ogbChecked: false,
      destroyed: false,
      check: vi.fn(async () => {
        client._ogbChecked = true;
        return { token: "otk_123", live: true, expiresIn: 120, elapsedMs: 40, verdict: "allow" as const, who: "person" as const, sessionId: "ses_1" };
      }),
      proveIntent: vi.fn(async () => ({ ok: true, uvVerified: true })),
      challenge: vi.fn(),
      attachForm: vi.fn(() => () => {}),
      destroy: vi.fn(() => {
        client.destroyed = true;
      }),
    };
    return client;
  };
  const global: RuntimeGlobal = {
    start: vi.fn((options) => {
      started.push(options);
      current?.destroy();
      current = makeClient();
      return current;
    }),
    current: () => current,
    check: vi.fn(),
    proveIntent: vi.fn(),
    challenge: vi.fn(async (o) => ({ sessionId: o.sessionId, kind: o.kind, status: "passed" as const, outcome: "Passed", attempts: 1, elapsedMs: 5 })),
    showBlocked: vi.fn(),
    hideBlocked: vi.fn(),
    destroy: vi.fn(() => {
      current?.destroy();
      current = null;
    }),
  };
  return { global, started, current: () => current };
}

beforeEach(() => {
  Protect.destroy();
  resetLoader();
  delete window.OgbonProtect;
  document.head.innerHTML = "";
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Protect.start", () => {
  it("rejects a key that is not a public key", () => {
    expect(() => Protect.start({ publicKey: "ogb_sec_live_nope" })).toThrowError(OgbonProtectError);
    expect(() => Protect.start({ publicKey: "" })).toThrowError(/ogb_pub_/);
  });

  it("adds the CDN script once, without a data-public-key, and starts the runtime when it loads", async () => {
    const rt = fakeRuntime();
    const client = Protect.start({ publicKey: KEY, autoCheck: false, debug: true });
    const scripts = document.querySelectorAll(`script[src="${DEFAULT_SRC}"]`);
    expect(scripts).toHaveLength(1);
    expect(scripts[0].hasAttribute("data-public-key")).toBe(false);

    window.OgbonProtect = rt.global;
    scripts[0].dispatchEvent(new Event("load"));
    await expect(client.ready).resolves.toBe(true);

    expect(rt.global.start).toHaveBeenCalledTimes(1);
    expect(rt.started[0]).toMatchObject({ publicKey: KEY, debug: true });
    expect(rt.started[0]).not.toHaveProperty("autoCheck");
    expect(rt.started[0]).not.toHaveProperty("src");
  });

  it("uses a runtime that is already on the page", async () => {
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    const client = Protect.start({ publicKey: KEY, autoCheck: false });
    await expect(client.ready).resolves.toBe(true);
    expect(document.querySelectorAll("script")).toHaveLength(0);
  });

  it("runs one background check after starting unless autoCheck is false", async () => {
    vi.useFakeTimers();
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    const client = Protect.start({ publicKey: KEY });
    await client.ready;
    await vi.advanceTimersByTimeAsync(200);
    expect(rt.current()!.check).toHaveBeenCalledWith("request");
  });

  it("starting again destroys the earlier client", async () => {
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    const first = Protect.start({ publicKey: KEY, autoCheck: false });
    await first.ready;
    const second = Protect.start({ publicKey: KEY, autoCheck: false });
    await second.ready;
    expect(first.isDestroyed).toBe(true);
    expect(Protect.current()).toBe(second);
    await expect(first.check("login")).rejects.toMatchObject({ code: "client_destroyed" });
  });
});

describe("check", () => {
  it("returns the runtime's token", async () => {
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    Protect.start({ publicKey: KEY, autoCheck: false });
    const result = await Protect.check("signup", { email: "ada@example.com" });
    expect(result).toMatchObject({ token: "otk_123", live: true, verdict: "allow" });
    expect(rt.current()!.check).toHaveBeenCalledWith("signup", { email: "ada@example.com" });
  });

  it("returns a result that is not live when the script can't load", async () => {
    const client = Protect.start({ publicKey: KEY, autoCheck: false });
    document.querySelector("script")!.dispatchEvent(new Event("error"));
    await expect(client.ready).resolves.toBe(false);
    expect(client.error).toBeInstanceOf(OgbonProtectError);
    await expect(client.check("login")).resolves.toMatchObject({ token: "", live: false });
  });

  it("gives up waiting for the script after loadTimeoutMs", async () => {
    vi.useFakeTimers();
    const client = Protect.start({ publicKey: KEY, autoCheck: false, loadTimeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(600);
    await expect(client.ready).resolves.toBe(false);
    expect((client.error as OgbonProtectError).code).toBe("load_timeout");
  });

  it("turns a runtime error into a result that is not live", async () => {
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    const client = Protect.start({ publicKey: KEY, autoCheck: false });
    await client.ready;
    vi.mocked(rt.current()!.check).mockRejectedValueOnce(new Error("network down"));
    await expect(client.check("payment")).resolves.toMatchObject({ live: false, token: "" });
  });

  it("throws not_started before start()", async () => {
    expect(() => Protect.check("login")).toThrowError(/Protect.start/);
  });
});

describe("getProtectToken", () => {
  it("is null before start and when no token was made", async () => {
    await expect(getProtectToken("login")).resolves.toBeNull();
    const client = Protect.start({ publicKey: KEY, autoCheck: false });
    document.querySelector("script")!.dispatchEvent(new Event("error"));
    await client.ready;
    await expect(getProtectToken("login")).resolves.toBeNull();
  });

  it("uses a runtime the script tag started", async () => {
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    rt.global.start({ publicKey: KEY });
    await expect(getProtectToken("login")).resolves.toMatchObject({ token: "otk_123" });
    expect(rt.current()!.check).toHaveBeenCalledWith("login", undefined);
  });

  it("returns the result when a token was made", async () => {
    window.OgbonProtect = fakeRuntime().global;
    Protect.start({ publicKey: KEY, autoCheck: false });
    await expect(getProtectToken("login")).resolves.toMatchObject({ token: "otk_123" });
  });
});

describe("challenge and blocked screen", () => {
  it("passes challenges to the runtime", async () => {
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    Protect.start({ publicKey: KEY, autoCheck: false });
    const onVerify = vi.fn(async () => ({ ok: true }));
    const outcome = await Protect.challenge({ sessionId: "ses_1", kind: "email_otp", onVerify });
    expect(outcome.status).toBe("passed");
    expect(rt.global.challenge).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "ses_1", kind: "email_otp" }));
  });

  it("shows and hides the block screen", async () => {
    const rt = fakeRuntime();
    window.OgbonProtect = rt.global;
    Protect.start({ publicKey: KEY, autoCheck: false });
    await Protect.showBlocked({ sessionId: "ses_1" });
    Protect.hideBlocked();
    expect(rt.global.showBlocked).toHaveBeenCalledWith({ sessionId: "ses_1" });
    expect(rt.global.hideBlocked).toHaveBeenCalled();
  });
});
