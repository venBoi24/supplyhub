import { expect, test } from "@playwright/test";

import { auditLayout } from "./layout-audit";
import { openPage, type LayoutTarget } from "./pages";

/**
 * Text-only enlargement to 200% (WCAG 1.4.4): the layout must reflow without
 * horizontal scrolling and without cutting off its text.
 */

const PAGES: LayoutTarget[] = [
  { name: "courier-sign-up-wizard", path: "/sign-up?accountType=COURIER", captured: false },
  { name: "vendor-register-account", path: "/vendor/register/account", captured: false },
  { name: "courier-dashboard", path: "/courier", captured: true },
  { name: "admin-delivery", path: "/admin/delivery", captured: true },
];

for (const target of PAGES) {
  test(`${target.name} reflows at 200% text size`, async ({ page, baseURL }, testInfo) => {
    test.slow();
    await openPage(page, target, baseURL);

    // Browser text-only zoom enlarges fonts, including rem-based ones, while
    // boxes sized in rem keep their size. Reproduce that by doubling each
    // element's computed font size. Every size is read before any is written,
    // so an inherited size is not doubled through its parent as well.
    await page.evaluate(() => {
      const elements = [...document.querySelectorAll<HTMLElement>("body *")];
      const sizes = elements.map((element) => getComputedStyle(element).fontSize);
      elements.forEach((element, index) => {
        const size = Number.parseFloat(sizes[index] ?? "0");
        if (Number.isFinite(size) && size > 0) element.style.fontSize = `${size * 2}px`;
      });
    });
    await page.waitForTimeout(500);

    const result = await auditLayout(page);
    testInfo.annotations.push({ type: "layout", description: JSON.stringify(result) });

    expect.soft(result.clipped, "text no longer fits its own box").toEqual([]);
    expect
      .soft(result.offenders, `${result.overflow}px wider than the ${result.viewport}px viewport`)
      .toEqual([]);
  });
}
