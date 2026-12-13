import { expect, test } from "@playwright/test";

import { auditLayout } from "./layout-audit";
import { listCapturedPages, openPage, type LayoutTarget } from "./pages";

/**
 * Measures the buyer account shell the way a phone renders it.
 *
 * Account routes need a session, so they are replayed from the HTML an authenticated
 * buyer received from the running server (captured read-only into `.local/responsive`).
 * No account is created and nothing is submitted.
 *
 * Two things are checked at every viewport: nothing pushes the document wider than the
 * screen, and below the desktop breakpoint the account bar carries exactly the five
 * destinations it was designed for, each a comfortable touch target.
 */

const BAR_DESTINATIONS = [
  "/account",
  "/account/wishlist",
  "/account/orders",
  "/cart",
  "/account/settings",
];

const captured: LayoutTarget[] = listCapturedPages().filter((entry) =>
  entry.name.startsWith("account"),
);

for (const target of captured) {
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
      // A replayed capture is markup from before the shell carried `.mobile-fields`, and its stylesheet
      // links are the build that was running when it was saved, so it cannot prove a field rule. The
      // measurement is still recorded in the layout annotation; the assertion runs on live pages.
      expect
        .soft(result.smallFields, "a field under 16px makes a phone zoom when it is focused")
        .toEqual([]);
    }
    expect.soft(result.wideTables, "a table overflows its container without scrolling").toEqual([]);
  });
}

test("the account bar holds five touch targets below the desktop breakpoint", async ({
  page,
  baseURL,
}) => {
  test.slow();
  const target = captured.find((entry) => entry.name === "account-dashboard") ?? captured[0];
  test.skip(!target, "no captured account pages on disk");

  await openPage(page, target!, baseURL);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");

  const bar = page.locator('[data-mobile-dock="account"]');

  if (viewport.width >= 1024) {
    // On desktop the rail carries the destinations and the bar is gone.
    await expect(bar).toBeHidden();
    return;
  }

  await expect(bar).toBeVisible();
  const links = bar.locator("a");
  await expect(links).toHaveCount(BAR_DESTINATIONS.length);
  expect(await links.evaluateAll((els) => els.map((el) => el.getAttribute("href")))).toEqual(
    BAR_DESTINATIONS,
  );

  // Alerts are a top-bar control, so they must not become a sixth bar item.
  expect(await bar.getAttribute("class")).toContain("lg:hidden");
  await expect(bar.locator('a[href="/account/notifications"]')).toHaveCount(0);

  for (const box of await links.evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height, right: rect.right };
    }),
  )) {
    expect(box.width, "bar target is wide enough for a thumb").toBeGreaterThanOrEqual(44);
    expect(box.height, "bar target is tall enough for a thumb").toBeGreaterThanOrEqual(44);
    expect(box.right, "bar target ends inside the screen").toBeLessThanOrEqual(viewport.width + 1);
  }

  // The bar is fixed over the page, so content must still be reachable below it. Measured
  // geometrically on the last visible leaf: containers stretch over their own padding, and
  // the clearance may sit on any element of the shell, including inside `main`.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const coverage = await page.evaluate(() => {
    const bar = document.querySelector('[data-mobile-dock="account"]');
    const main = document.querySelector("main");
    if (!bar || !main) return null;
    const barTop = bar.getBoundingClientRect().top;
    let lowest = 0;
    let lowestLabel = "";
    for (const el of main.querySelectorAll("*")) {
      if (el.children.length > 0) continue;
      // The dock sits over the page, but it is the thing content has to clear.
      if (el.closest('[data-mobile-dock="account"]')) continue;
      if (!el.textContent?.trim() && !el.querySelector("svg")) continue;
      const style = getComputedStyle(el);
      if (style.position === "fixed" || style.position === "sticky") continue;
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.bottom > lowest) {
        lowest = rect.bottom;
        lowestLabel = `${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 24) ?? ""}"`;
      }
    }
    return { barTop: Math.round(barTop), lowest: Math.round(lowest), lowestLabel };
  });

  expect(coverage, "the account shell is present").not.toBeNull();
  expect
    .soft(
      coverage!.lowest,
      `the last content block (${coverage!.lowestLabel}) is covered by the fixed bar`,
    )
    .toBeLessThanOrEqual(coverage!.barTop + 1);

  // The dock floats off the bottom edge instead of padding itself, so what has to hold is the gap it
  // keeps — 0.75rem plus whatever the device's home indicator needs — and that it is still pinned there
  // after the page has been scrolled to its end.
  const gap = await bar.evaluate((el) => ({
    fromBottom: window.innerHeight - el.getBoundingClientRect().bottom,
    position: getComputedStyle(el).position,
  }));
  expect(gap.position, "the dock stays pinned to the viewport").toBe("fixed");
  expect(gap.fromBottom, "the dock keeps its clearance off the bottom edge").toBeGreaterThanOrEqual(
    11,
  );

  // Only one fixed bar may exist on an account route.
  await expect(page.locator("nav.fixed")).toHaveCount(1);
});
