import { expect, test } from "@playwright/test";

import { auditLayout } from "./layout-audit";
import { listCapturedPages, openPage, type LayoutTarget } from "./pages";

/**
 * Measures the layout a real browser renders for every delivery page, at every
 * viewport in `playwright.responsive.config.ts`.
 *
 * Two page sources:
 *  - Public routes are loaded live from the running server.
 *  - Signed-in routes are the exact HTML an authenticated administrator and
 *    courier received from the server (captured read-only into
 *    `.local/responsive`), replayed at the same URL. No account is created and
 *    nothing is submitted.
 *
 * A page passes only when it has rendered its real content (its heading is
 * still on screen after hydration) and nothing pushes the document wider than
 * the viewport.
 */

const LIVE: LayoutTarget[] = [
  { name: "courier-sign-up-wizard", path: "/sign-up?accountType=COURIER", captured: false },
];

for (const target of [...LIVE, ...listCapturedPages()]) {
  test(`${target.name} fits the viewport`, async ({ page, baseURL }, testInfo) => {
    test.slow();

    const { heading, renderedHeading } = await openPage(page, target, baseURL);
    const result = await auditLayout(page);
    testInfo.annotations.push({ type: "layout", description: JSON.stringify(result) });

    expect
      .soft(
        result.rendered > 200,
        target.captured
          ? `${target.name} was saved before its streamed content arrived — re-capture it`
          : "page is still showing its loading state",
      )
      .toBe(true);
    if (target.captured) {
      expect
        .soft(renderedHeading, "page was replaced during hydration (expected its captured heading)")
        .toBe(heading);
    }
    expect
      .soft(result.offenders, `${result.overflow}px wider than the ${result.viewport}px viewport`)
      .toEqual([]);
    expect.soft(result.clipped, "content does not fit its box").toEqual([]);
    if (!target.captured) {
      // A replayed capture predates the shell's `.mobile-fields` hook and links the stylesheet build it
      // was saved against, so it cannot prove a field-size rule. It stays in the annotation; the
      // assertion runs on pages the server renders now.
      expect
        .soft(result.smallFields, "a field under 16px makes a phone zoom when it is focused")
        .toEqual([]);
    }
    expect.soft(result.wideTables, "a table overflows its container without scrolling").toEqual([]);
  });
}
