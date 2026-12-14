import { act, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Protect } from "../src/index";
import { resetLoader } from "../src/loader";
import { OgbonProvider, useOgbon } from "../src/react";
import type { RuntimeGlobal } from "../src/types";

const KEY = "ogb_pub_test_abcdefghijklmnop";

function installRuntime() {
  const clients: { destroyed: boolean }[] = [];
  const global = {
    start: vi.fn(() => {
      const c = {
        destroyed: false,
        _ogbChecked: true,
        check: vi.fn(async () => ({ token: "otk_react", live: true, expiresIn: 120, elapsedMs: 10 })),
        proveIntent: vi.fn(),
        challenge: vi.fn(),
        attachForm: vi.fn(),
        destroy: vi.fn(() => {
          c.destroyed = true;
        }),
      };
      clients.push(c);
      return c;
    }),
    current: () => null,
    destroy: vi.fn(),
    showBlocked: vi.fn(),
    hideBlocked: vi.fn(),
  } as unknown as RuntimeGlobal;
  window.OgbonProtect = global;
  return { global, clients };
}

function SignupButton() {
  const { ready, getToken } = useOgbon();
  const [token, setToken] = useState("");
  return (
    <div>
      <span>{ready ? "ready" : "loading"}</span>
      <button onClick={async () => setToken((await getToken("signup"))?.token ?? "none")}>Sign up</button>
      <output>{token}</output>
    </div>
  );
}

beforeEach(() => {
  Protect.destroy();
  resetLoader();
  delete window.OgbonProtect;
});

describe("OgbonProvider", () => {
  it("starts the SDK and gives components a token", async () => {
    installRuntime();
    render(
      <OgbonProvider publicKey={KEY} autoCheck={false}>
        <SignupButton />
      </OgbonProvider>,
    );
    await screen.findByText("ready");
    await act(async () => screen.getByRole("button").click());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("otk_react"));
  });

  it("leaves one running client under StrictMode and stops it on unmount", async () => {
    const { clients } = installRuntime();
    const view = render(
      <StrictMode>
        <OgbonProvider publicKey={KEY} autoCheck={false}>
          <SignupButton />
        </OgbonProvider>
      </StrictMode>,
    );
    await screen.findByText("ready");
    expect(clients.filter((c) => !c.destroyed)).toHaveLength(1);
    view.unmount();
    expect(clients.every((c) => c.destroyed)).toBe(true);
  });

  it("useOgbon outside the provider throws", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<SignupButton />)).toThrow(/OgbonProvider/);
    spy.mockRestore();
  });
});
