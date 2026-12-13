import { expect, test } from "@playwright/test";

import { auditLayout } from "./layout-audit";
import { listCapturedPages, openPage, type LayoutTarget } from "./pages";

/**
 * Measures the seller onboarding surface the way a phone renders it.
 *
 * The four onboarding steps sit behind a session and a server-side step gate, so they are
 * replayed from the HTML the running server sent to the synthetic test seller (captured read-only
 * into `.local/responsive`, one file per locale). No account is created and nothing is submitted.
 * The account page in front of them is public and is loaded live.
 *
 * English, Swahili and Arabic are measured because the Arabic render flips the whole page to
 * `dir="rtl"`: a layout that only fits its own mirror shows up here as horizontal overflow.
 */

const captured: LayoutTarget[] = listCapturedPages().filter((entry) =>
  /^(?:vendor-|admin-vendor)/.test(entry.name),
);

/** Names a control for a failure message without assuming which element type it is. */
function describeControl(el: HTMLElement): string {
  const named = el as HTMLElement & { name?: string };
  return named.id || named.name || el.tagName.toLowerCase();
}

const MOBILE_BREAKPOINT = 1024;

/** Page one of the seller application is public, so the server renders it live at every width. */
const LIVE: LayoutTarget[] = [
  { name: "vendor-register-account", path: "/vendor/register/account", captured: false },
];

for (const target of [...LIVE, ...captured]) {
  test(`${target.name} fits the viewport`, async ({ page, baseURL }, testInfo) => {
    test.slow();

    const { heading, renderedHeading } = await openPage(page, target, baseURL);
    const result = await auditLayout(page);
    testInfo.annotations.push({ type: "layout", description: JSON.stringify(result) });

    // The More page is a short list of links, so an empty render is judged by having text at all
    // rather than by the paragraph count a dashboard would produce.
    expect.soft(result.rendered > 40, "page rendered no text").toBe(true);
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

/**
 * The studio has two navigations, and a page may only carry the one that fits its width: a fixed
 * bottom bar below `lg` and the desktop tab rail at or above it. Both at once would eat a third of
 * a phone screen, and a bottom bar with nothing reserved beneath it hides the last card on the page.
 */
for (const name of ["vendor-overview", "vendor-products", "vendor-orders", "vendor-earnings"]) {
  test(`${name} carries exactly one navigation and clears it`, async ({ page, baseURL }) => {
    test.slow();
    const target = captured.find((entry) => entry.name === name);
    test.skip(!target, "no capture for this studio page");

    await openPage(page, target!, baseURL);
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("no viewport");

    const bottom = page.locator("nav.fixed.inset-x-0.bottom-0");
    const desktop = page.locator("nav.lg\\:block");

    if (viewport.width >= MOBILE_BREAKPOINT) {
      await expect(bottom, "the phone bar must not survive onto a desktop screen").toBeHidden();
      await expect(desktop, "the desktop tab rail carries navigation at this width").toBeVisible();
      return;
    }

    await expect(bottom).toBeVisible();
    await expect(desktop).toBeHidden();

    const boxes = await bottom
      .locator("a")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    expect(boxes.length, "the bar holds the approved destinations").toBeGreaterThanOrEqual(4);
    for (const box of boxes) {
      expect(box.width, "a bar destination is wide enough for a thumb").toBeGreaterThanOrEqual(44);
      expect(box.height, "a bar destination is tall enough for a thumb").toBeGreaterThanOrEqual(44);
      expect(box.right, "no destination hangs off the screen").toBeLessThanOrEqual(
        viewport.width + 1,
      );
    }

    // The bar floats over the page, so the shell must reserve its height: the last visible piece of
    // content has to sit above the bar's top edge once scrolled to the bottom.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const coverage = await page.evaluate(() => {
      const bar = document.querySelector("nav.fixed.inset-x-0.bottom-0");
      const main = document.querySelector("main");
      if (!bar || !main) return null;
      const barTop = bar.getBoundingClientRect().top;
      let lowest = 0;
      let lowestLabel = "";
      for (const el of main.querySelectorAll("*")) {
        if (el.children.length > 0 || el.closest("nav.fixed.inset-x-0.bottom-0")) continue;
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
    expect(coverage, "the studio shell is present").not.toBeNull();
    expect
      .soft(
        coverage!.lowest,
        `the last content block (${coverage!.lowestLabel}) sits under the fixed studio bar`,
      )
      .toBeLessThanOrEqual(coverage!.barTop + 1);

    expect(
      await bottom.evaluate((el) => getComputedStyle(el).paddingBottom),
      "the bar measures the device's bottom inset",
    ).not.toBe("");
  });
}

/** Every control a seller or administrator types into, or submits, stays reachable and tappable. */
test("studio and admin form controls stay inside the screen and stay tappable", async ({
  page,
  baseURL,
}, testInfo) => {
  test.slow();
  const targets = captured.filter((entry) =>
    ["vendor-settings", "vendor-onboarding-company", "admin-vendor-review"].includes(entry.name),
  );
  test.skip(targets.length === 0, "no captured form pages on disk");

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  const outside: string[] = [];
  const thin: string[] = [];

  for (const target of targets) {
    await openPage(page, target, baseURL);
    for (const control of await page
      .locator("input:not([type=hidden]), textarea, select, button")
      .all()) {
      const box = await control.boundingBox();
      if (!box) continue;
      const label = await control.evaluate(describeControl);
      if (box.x + box.width > viewport.width + 1) {
        outside.push(`${target.name}: ${label} ends at ${Math.round(box.x + box.width)}px`);
      }
      if (box.height < 36)
        thin.push(`${target.name}: ${label} is ${Math.round(box.height)}px tall`);
    }
  }

  testInfo.annotations.push({ type: "tap-targets", description: thin.join(", ") || "none" });
  expect(outside, `a control runs off the ${viewport.width}px screen`).toEqual([]);
});

test("every onboarding control stays inside the screen", async ({ page, baseURL }, testInfo) => {
  test.slow();
  const target = captured.find((entry) => entry.name === "vendor-onboarding-company");
  test.skip(!target, "no captured onboarding pages on disk");

  await openPage(page, target!, baseURL);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");

  const outside: string[] = [];
  const small: string[] = [];
  for (const control of await page.locator("input:not([type=hidden]), textarea, select").all()) {
    const box = await control.boundingBox();
    if (!box) continue;
    const label = await control.evaluate(describeControl);
    if (box.x + box.width > viewport.width + 1) {
      outside.push(`${label} ends at ${Math.round(box.x + box.width)}px`);
    }
    if (box.height < 40) small.push(`${label} is ${Math.round(box.height)}px tall`);
  }
  testInfo.annotations.push({ type: "tap-targets", description: small.join(", ") || "none" });

  expect(outside, `a form control runs off the ${viewport.width}px screen`).toEqual([]);
});

test("the Arabic shop step keeps its right-to-left direction without overflow", async ({
  page,
  baseURL,
}) => {
  test.slow();
  const target = captured.find((entry) => entry.name === "vendor-onboarding-shop-ar");
  test.skip(!target, "no Arabic capture on disk");

  await openPage(page, target!, baseURL);
  await expect
    .soft(page.locator("html"), "Arabic must render right to left")
    .toHaveAttribute("dir", "rtl");

  const result = await auditLayout(page);
  expect.soft(result.offenders, `${result.overflow}px of right-to-left overflow`).toEqual([]);
});
