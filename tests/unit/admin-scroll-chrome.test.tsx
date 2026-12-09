// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ path: "/admin" }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { AdminBottomNav } from "@/components/admin/admin-bottom-nav";
import { AdminHeader } from "@/components/admin/admin-header";
import { I18nProvider } from "@/i18n/client";
import {
  CHROME_MIN_DOWN_PX,
  CHROME_SHOWN,
  CHROME_TOP_PX,
  decideChromeScroll,
  scrollDirection,
  syncChromeScroll,
} from "@/features/admin/scroll-chrome";

/**
 * The auto-hiding admin chrome.
 *
 * Two bars are pinned to the viewport below `lg`, and the behaviour under test is when they get out of
 * the way: away from the top on the way down, still out of the way on the way up, and back at the top.
 * The decision is asserted as a pure function first, because that is where the thresholds live, and
 * then against the real bars, because a decision nobody paints is not a behaviour.
 */

function renderShell() {
  return render(
    <I18nProvider>
      <AdminHeader adminName="Collins Okoth" adminEmail="admin@example.test" />
      <AdminBottomNav />
    </I18nProvider>,
  );
}

/** jsdom reports no media queries, so the viewport this suite is pretending to be has to be supplied. */
function pretendViewport(mobile: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn(() => ({
      matches: mobile,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

let offset = 0;

function pretendScrollable() {
  offset = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => offset });
}

/** Scrolls to an offset and lets the frame the store sampled on run. */
async function scrollTo(y: number) {
  offset = y;
  await act(async () => {
    fireEventScroll();
    await new Promise((resolveFrame) => setTimeout(resolveFrame, 32));
  });
}

function fireEventScroll() {
  window.dispatchEvent(new Event("scroll"));
}

const hidden = (el: Element | null) => el?.getAttribute("data-chrome") === "hidden";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("chrome scroll decision", () => {
  it("reads the direction out of two samples", () => {
    expect(scrollDirection(200, 100)).toBe("down");
    expect(scrollDirection(100, 200)).toBe("up");
    expect(scrollDirection(100, 100)).toBe("still");
  });

  it("shows the chrome at the top and nowhere near it", () => {
    expect(syncChromeScroll(0).hidden).toBe(false);
    expect(syncChromeScroll(CHROME_TOP_PX).hidden).toBe(false);
    expect(syncChromeScroll(CHROME_TOP_PX + 1).hidden).toBe(true);
  });

  it("hides on a downward run past the dead zone, not on a twitch inside it", () => {
    const twitch = decideChromeScroll(CHROME_SHOWN, {
      y: CHROME_TOP_PX + 1,
      previousY: CHROME_TOP_PX,
    });
    expect(twitch.hidden).toBe(false);
    expect(twitch.downward).toBeLessThan(CHROME_MIN_DOWN_PX);

    // A slow drag banks its travel, so it hides on the movement rather than on the speed of one frame.
    let state = twitch;
    for (let y = CHROME_TOP_PX + 2; y <= CHROME_TOP_PX + CHROME_MIN_DOWN_PX + 2; y += 1) {
      state = decideChromeScroll(state, { y, previousY: y - 1 });
    }
    expect(state.hidden).toBe(true);
  });

  it("keeps both bars away while the page travels up, and reveals only at the top", () => {
    let state = syncChromeScroll(1_200);
    expect(state.hidden).toBe(true);

    for (let y = 1_100; y > CHROME_TOP_PX; y -= 100) {
      state = decideChromeScroll(state, { y, previousY: y + 100 });
      expect(state.hidden, `scrolled up to ${y}`).toBe(true);
    }

    state = decideChromeScroll(state, { y: 0, previousY: CHROME_TOP_PX });
    expect(state).toEqual(CHROME_SHOWN);
  });

  it("empties the bank on an upward move so a bounce at the top cannot hide the chrome", () => {
    let state = decideChromeScroll(CHROME_SHOWN, {
      y: CHROME_TOP_PX + 5,
      previousY: CHROME_TOP_PX,
    });
    state = decideChromeScroll(state, { y: CHROME_TOP_PX + 2, previousY: CHROME_TOP_PX + 5 });
    expect(state.downward).toBe(0);
    state = decideChromeScroll(state, { y: CHROME_TOP_PX + 6, previousY: CHROME_TOP_PX + 2 });
    expect(state.hidden).toBe(false);
  });
});

describe("admin chrome on a phone", () => {
  afterEach(() => {
    pretendViewport(true);
  });

  it("starts with both bars showing", async () => {
    pretendViewport(true);
    pretendScrollable();
    renderShell();

    expect(hidden(document.querySelector("header"))).toBe(false);
    expect(hidden(document.querySelector("nav"))).toBe(false);
  });

  it("steps both bars aside on the way down", async () => {
    pretendViewport(true);
    pretendScrollable();
    renderShell();

    await scrollTo(600);

    expect(hidden(document.querySelector("header"))).toBe(true);
    expect(hidden(document.querySelector("nav"))).toBe(true);
  });

  it("stays out of the way scrolling up, and comes back at the top", async () => {
    pretendViewport(true);
    pretendScrollable();
    renderShell();

    await scrollTo(1_200);
    await scrollTo(400);
    expect(hidden(document.querySelector("header"))).toBe(true);
    expect(hidden(document.querySelector("nav"))).toBe(true);

    await scrollTo(0);
    expect(hidden(document.querySelector("header"))).toBe(false);
    expect(hidden(document.querySelector("nav"))).toBe(false);
  });

  it("ignores a couple of pixels of jitter at the top", async () => {
    pretendViewport(true);
    pretendScrollable();
    renderShell();

    await scrollTo(3);
    expect(hidden(document.querySelector("header"))).toBe(false);
  });

  it("keeps every control in the page while it is hidden", async () => {
    pretendViewport(true);
    pretendScrollable();
    renderShell();

    await scrollTo(800);

    expect(screen.getByRole("link", { name: /SupplyHub/ })).not.toBeNull();
    expect(screen.getByRole("searchbox", { name: "Search" })).not.toBeNull();
    expect(screen.getByRole("link", { name: "Audit log" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Choose language" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "Administration" })).not.toBeNull();
    expect(screen.getAllByRole("link", { name: "Orders" })).toHaveLength(1);
  });

  it("answers a page that opens already scrolled, and one that arrives at the top", async () => {
    pretendViewport(true);
    pretendScrollable();
    offset = 900;
    const { unmount } = renderShell();

    await act(async () => {
      await new Promise((done) => setTimeout(done, 32));
    });
    expect(hidden(document.querySelector("header"))).toBe(true);

    unmount();

    offset = 0;
    route.path = "/admin/orders";
    renderShell();
    await act(async () => {
      await new Promise((done) => setTimeout(done, 32));
    });
    expect(hidden(document.querySelector("header"))).toBe(false);
  });
});

describe("admin chrome on a desktop", () => {
  it("never asks the page where it is, and never hides anything", async () => {
    pretendViewport(false);
    pretendScrollable();
    renderShell();

    await scrollTo(900);

    expect(hidden(document.querySelector("header"))).toBe(false);
    expect(hidden(document.querySelector("nav"))).toBe(false);
  });
});

describe("chrome scroll listener lifecycle", () => {
  it("puts one listener on the page and takes it off again", async () => {
    pretendViewport(true);
    pretendScrollable();
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");

    const { unmount } = renderShell();
    await act(async () => {
      await new Promise((done) => setTimeout(done, 32));
    });

    // Both bars share one store, so the page gets one scroll handler, and it is a passive one.
    const scrolls = add.mock.calls.filter(([type]) => type === "scroll");
    expect(scrolls).toHaveLength(1);
    expect(scrolls[0]?.[2]).toEqual({ passive: true });

    await scrollTo(500);
    unmount();

    expect(remove.mock.calls.filter(([type]) => type === "scroll")).toHaveLength(1);
    expect(hidden(document.querySelector("header"))).toBe(false);
  });
});

/**
 * The paint. jsdom resolves no stylesheet, so the rules that actually move the bars are read out of the
 * shipped CSS — the same way the pinned-bar suite reads the clearance blocks.
 */
describe("chrome hide styling", () => {
  const globals = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");

  /** The body of the rule whose selector is exactly this one, written on a single line. */
  function ruleBody(selector: string) {
    const start = globals.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    const open = start + selector.length + 1;
    return globals.slice(open + 1, globals.indexOf("}", open));
  }

  /** The body of the rule this selector opens, skipping the shared rule it also appears in. */
  function translateRule(selector: string) {
    let at = globals.indexOf(selector);
    while (at !== -1) {
      const open = globals.indexOf("{", at);
      const body = globals.slice(open + 1, globals.indexOf("}", open));
      if (body.includes("translate: 0")) return body;
      at = globals.indexOf(selector, at + selector.length);
    }
    expect.fail(`no translate rule for ${selector}`);
  }

  it("moves each bar out of the viewport, past its own inset and safe area", () => {
    expect(translateRule('.admin-top-chrome[data-chrome="hidden"] .admin-chrome-panel')).toContain(
      "translate: 0 calc(-100% - 0.75rem - env(safe-area-inset-top))",
    );
    expect(
      translateRule('.admin-bottom-chrome[data-chrome="hidden"] .admin-chrome-panel'),
    ).toContain("translate: 0 calc(100% + 0.75rem + env(safe-area-inset-bottom))");
  });

  it("takes the bars out of the tab order once they are out of sight", () => {
    expect(globals).toMatch(
      /\.admin-top-chrome\[data-chrome="hidden"\] \.admin-chrome-panel,\s*\.admin-bottom-chrome\[data-chrome="hidden"\] \.admin-chrome-panel\s*\{[^}]*visibility: hidden/,
    );
  });

  it("animates the move over a couple of hundred milliseconds", () => {
    const duration = ruleBody(".admin-chrome-panel").match(/translate (\d+)ms/);
    expect(Number(duration?.[1])).toBeGreaterThanOrEqual(200);
    expect(Number(duration?.[1])).toBeLessThanOrEqual(300);
    expect(globals).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.admin-chrome-panel/);
  });

  it("moves the panel inside each bar, never the pinned box", () => {
    // A rule aimed at the `fixed` element itself is how a pinned bar ends up riding the scroll, so
    // every hide selector has to end at the panel inside it.
    expect(globals).not.toMatch(/\.admin-(top|bottom)-chrome\[data-chrome="hidden"\]\s*\{/);
  });

  it("keeps the whole behaviour below the width where the bars stop being pinned", () => {
    const start = globals.indexOf(".admin-chrome-panel {");
    const end = globals.indexOf("Clearance for the pinned mobile admin chrome");
    expect(end).toBeGreaterThan(start);
    const chrome = globals.slice(start, end);
    const medias = [...chrome.matchAll(/@media\s*\(([^)]*)\)/g)].map(
      (match) => match[1]?.trim() ?? "",
    );
    expect(medias).toContain("width < 64rem");
    for (const media of medias) {
      expect(media, media).toMatch(/^width < 64rem$|^prefers-reduced-motion: reduce$/);
    }
  });

  it("never animates a clearance, which is what would jump the layout", () => {
    expect(globals).not.toMatch(/data-chrome="hidden"[^}]*padding/s);
  });
});
