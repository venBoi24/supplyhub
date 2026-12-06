import { render, screen } from "@testing-library/react";
import { useContext, type Context } from "react";
import { describe, expect, it, vi } from "vitest";

import { createRealmContext } from "@/lib/react/realm-context";

interface Sample {
  greeting: string;
}

function readContext(context: Context<Sample | null>): Sample | null {
  let seen: Sample | null | undefined;
  function Probe() {
    seen = useContext(context);
    return null;
  }
  render(<Probe />);
  return seen ?? null;
}

describe("createRealmContext", () => {
  it("gives every copy of the module the same context", async () => {
    const first = await import("@/lib/react/realm-context");
    const mine = first.createRealmContext<Sample>("test.realm-context.shared");

    vi.resetModules();
    const again = await import("@/lib/react/realm-context");

    expect(again).not.toBe(first);
    expect(again.createRealmContext<Sample>("test.realm-context.shared")).toBe(mine);
  });

  it("keeps distinct names apart instead of collapsing every context into one", () => {
    const one = createRealmContext<Sample>("test.realm-context.one");
    const two = createRealmContext<Sample>("test.realm-context.two");

    expect(one).not.toBe(two);
  });

  it("reads as missing outside a provider, so a guard hook can still throw", () => {
    expect(readContext(createRealmContext<Sample>("test.realm-context.empty"))).toBeNull();
  });

  it("reads through a provider from another copy of the module", async () => {
    const host = await import("@/lib/react/realm-context");
    vi.resetModules();
    const guest = await import("@/lib/react/realm-context");

    const context = host.createRealmContext<Sample>("test.realm-context.crossed");
    const other = guest.createRealmContext<Sample>("test.realm-context.crossed");

    function Probe() {
      return <p data-testid="seen">{useContext(other)?.greeting ?? "missing"}</p>;
    }

    render(
      <context.Provider value={{ greeting: "habari" }}>
        <Probe />
      </context.Provider>,
    );

    expect(screen.getByTestId("seen").textContent).toBe("habari");
  });
});
