// @vitest-environment jsdom

import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The indicator reads its words from the i18n context, and the provider reads the route.
vi.mock("next/navigation", () => ({
  usePathname: () => "/vendor/onboarding/company",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import {
  DraftSaveIndicator,
  useOnboardingDraft,
  type OnboardingDraft,
} from "@/features/vendors/draft-autosave";
import { I18nProvider } from "@/i18n/client";

type FetchCall = { body: string; keepalive?: boolean };

let calls: FetchCall[] = [];
let respond: () => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}> = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });

/**
 * A plain mutable box stands in for the form: the hook reads whatever it holds at the moment a
 * save runs, which is what a live `<form>` does with the values a seller has typed.
 */
function harness(values: Record<string, unknown>) {
  const box = { values };
  const view = renderHook(() => useOnboardingDraft("company", () => box.values));
  return Object.assign(view, { box });
}

async function runTimers(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  calls = [];
  respond = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });

  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown, init: RequestInit) => {
      calls.push({ body: String(init.body), keepalive: init.keepalive });
      return respond();
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setOnline(true);
});

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value });
}

describe("onboarding draft auto-save", () => {
  it("waits for a pause in typing, then posts the whole form once", async () => {
    const view = harness({ companyName: "Amina Foods" });

    act(() => view.result.current.markDirty());
    await runTimers(600);
    expect(calls).toHaveLength(0);

    await runTimers(800);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body)).toEqual({
      step: "company",
      values: { companyName: "Amina Foods" },
    });
  });

  it("does not write the same content a second time", async () => {
    const view = harness({ companyName: "Amina Foods" });

    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    act(() => view.result.current.markDirty());
    await runTimers(1_500);

    expect(calls).toHaveLength(1);
  });

  it("saves the newest text after a save that is still running", async () => {
    let release: (() => void) | null = null;
    respond = () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      });

    const values: Record<string, unknown> = { companyName: "Ami" };
    const view = harness(values);

    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    expect(calls).toHaveLength(1);

    // Typing while the first request is in flight queues one trailing write, and it carries the
    // newest words rather than the ones that were sent.
    values.companyName = "Amina Foods Ltd";
    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    expect(calls).toHaveLength(1);

    await act(async () => {
      release?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await runTimers(10);

    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[1]!.body)).toEqual({
      step: "company",
      values: { companyName: "Amina Foods Ltd" },
    });
  });

  it("retries a save the network refused, and says it is retrying", async () => {
    respond = async () => {
      throw new TypeError("Failed to fetch");
    };

    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    expect(calls).toHaveLength(1);
    expect(view.result.current.status).toBe("failed");

    await runTimers(1_200);
    expect(calls).toHaveLength(2);

    await runTimers(2_500);
    expect(calls).toHaveLength(3);
  });

  it("keeps the field message when the server rejects a value", async () => {
    respond = async () => ({
      ok: false,
      status: 422,
      json: async () => ({
        ok: false,
        reason: "invalid",
        fieldErrors: { companyName: "validation.maxCharacters" },
      }),
    });

    const view = harness({ companyName: "too long" });
    act(() => view.result.current.markDirty());
    await runTimers(1_500);

    expect(view.result.current.fieldErrors).toEqual({
      companyName: "validation.maxCharacters",
    });

    // Identical text fails identically, so the retry clock is not started under it.
    await runTimers(60_000);
    expect(calls).toHaveLength(1);
  });

  it("stops retrying a save the server refuses for a reason a keystroke cannot fix", async () => {
    respond = async () => ({
      ok: false,
      status: 401,
      json: async () => ({ ok: false, reason: "unauthenticated" }),
    });

    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    await runTimers(60_000);

    expect(calls).toHaveLength(1);
    expect(view.result.current.status).toBe("failed");
  });

  it("flushes pending typing with keepalive when the page goes away", async () => {
    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());
    expect(calls).toHaveLength(0);

    act(() => view.result.current.flush());
    await runTimers(10);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.keepalive).toBe(true);
  });

  it("sends what was typed when the form unmounts mid-debounce", async () => {
    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());

    view.unmount();
    await runTimers(10);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.keepalive).toBe(true);
  });

  it("says the draft is waiting for a connection instead of claiming a save", async () => {
    setOnline(false);

    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());
    expect(view.result.current.status).toBe("offline");
    expect(calls).toHaveLength(0);

    // Coming back online is what runs the queue; a seller should never have to remember to save.
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await runTimers(10);

    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body)).toEqual({
      step: "company",
      values: { companyName: "Amina Foods" },
    });
  });

  it("does not lose the last typed burst when the form leaves the page mid-request", async () => {
    let release: (() => void) | null = null;
    respond = () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      });

    // A real form cannot be read once it is unmounted: React detaches refs before the passive
    // cleanup runs. This collector goes blank on unmount, which is what the DOM does.
    let detached = false;
    const values: Record<string, unknown> = { companyName: "Ami" };
    const view = renderHook(() => useOnboardingDraft("company", () => (detached ? {} : values)));

    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    expect(calls).toHaveLength(1);

    values.companyName = "Amina Foods Ltd";
    act(() => view.result.current.markDirty());
    detached = true;
    act(() => view.unmount());

    await act(async () => {
      release?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await runTimers(10);

    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[1]!.body)).toEqual({
      step: "company",
      values: { companyName: "Amina Foods Ltd" },
    });
    expect(calls[1]!.keepalive).toBe(true);
  });

  it("stops retrying when the answer is an error page instead of a reason", async () => {
    // A proxy or a cold server can answer a dead session with HTML, so the status code has to be
    // enough. Retrying a 401 once a second would never fix it.
    respond = async () => ({
      ok: false,
      status: 401,
      json: async () => {
        throw new TypeError("Unexpected token < in JSON");
      },
    });

    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    await runTimers(60_000);

    expect(calls).toHaveLength(1);
    expect(view.result.current.status).toBe("failed");
  });

  it("says the draft is waiting for a connection while it backs off", async () => {
    respond = async () => {
      throw new TypeError("Failed to fetch");
    };

    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    expect(view.result.current.status).toBe("failed");

    setOnline(false);
    await runTimers(1_200);

    expect(calls).toHaveLength(2);
    expect(view.result.current.status).toBe("offline");
  });

  it("waits out a rate limit and skips a save the server already has", async () => {
    let attempt = 0;
    respond = async () => {
      attempt += 1;
      if (attempt === 1) {
        return {
          ok: false,
          status: 429,
          json: async () => ({ ok: false, reason: "rate_limited" }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };

    const view = harness({ companyName: "Amina Foods" });
    act(() => view.result.current.markDirty());
    await runTimers(1_500);
    expect(calls).toHaveLength(1);
    expect(view.result.current.status).toBe("failed");

    // A rate limit is a wait, not a fast retry: the backoff jumps to the long delay.
    await runTimers(10_000);
    expect(calls).toHaveLength(1);

    // The connection event lands the text while that timer is still counting.
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await runTimers(10);
    expect(calls).toHaveLength(2);

    // When the old timer fires there is nothing left to send, so it must not write again.
    await runTimers(30_000);
    expect(calls).toHaveLength(2);
  });
});

function renderIndicator(status: OnboardingDraft["status"]) {
  const draft: OnboardingDraft = { status, fieldErrors: {}, markDirty: () => {}, flush: () => {} };
  return render(
    <I18nProvider>
      <DraftSaveIndicator draft={draft} />
    </I18nProvider>,
  );
}

describe("onboarding draft indicator", () => {
  it("says what the save is doing, in words, and stays quiet when there is nothing to report", () => {
    const idle = renderIndicator("idle");
    expect(idle.container).toBeEmptyDOMElement();
    idle.unmount();

    const saving = renderIndicator("saving");
    expect(saving.getByRole("status")).toHaveTextContent("Saving…");
    saving.unmount();

    const saved = renderIndicator("saved");
    expect(saved.getByRole("status")).toHaveTextContent("All changes saved");
    saved.unmount();

    const failed = renderIndicator("failed");
    expect(failed.getByRole("status")).toHaveTextContent("Save failed — retrying");
    failed.unmount();

    const offline = renderIndicator("offline");
    expect(offline.getByRole("status")).toHaveTextContent("You are offline");
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  });
});
