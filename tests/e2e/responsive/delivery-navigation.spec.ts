import { expect, test, type Page } from "@playwright/test";

import { listCapturedPages, openPage, type LayoutTarget } from "./pages";

/**
 * Opens the mobile navigation drawers for real: they must appear, fit inside
 * a phone screen, and close with the keyboard. Runs at phone, tablet and
 * small-desktop widths, where the admin drawer is the only way to reach the
 * delivery sections and the storefront drawer carries the catalog links.
 */

const captured = listCapturedPages();
const adminDelivery = captured.find((entry) => entry.name === "admin-delivery");
const storefront: LayoutTarget = {
  name: "storefront-home",
  path: "/",
  captured: false,
};

async function expectDrawerToWork(
  page: Page,
  triggerLabel: string,
  expectedLink: RegExp,
) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");

  const trigger = page.getByRole("button", { name: triggerLabel }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();

  const dialog = page.getByRole("dialog").first();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: expectedLink }).first()).toBeVisible();

  // The panel slides in; measure where it comes to rest, not where it starts.
  await dialog.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );

  // Every drawer surface must sit inside the screen, on phones especially.
  for (const box of [
    await dialog.boundingBox(),
    await page.getByRole("button", { name: "Close menu" }).first().boundingBox(),
  ]) {
    if (!box) continue;
    expect(box.x, "drawer starts inside the screen").toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, "drawer ends inside the screen").toBeLessThanOrEqual(
      viewport.width + 1,
    );
  }
  expect(
    await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    "drawer content does not need sideways scrolling",
  ).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

test.describe("mobile navigation drawers", () => {
  test.skip(adminDelivery === undefined, "no captured admin pages on disk");

  test("admin drawer opens, fits and closes", async ({ page, baseURL }) => {
    await openPage(page, adminDelivery!, baseURL);
    const viewport = page.viewportSize();
    if (viewport && viewport.width >= 1024) {
      // From the laptop breakpoint the full section list is always on screen,
      // so there is no drawer to open; Delivery must be one click away.
      await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeHidden();
      await expect(
        page.getByRole("complementary").getByRole("link", { name: /deliver/i }),
      ).toBeVisible();
      return;
    }
    await expectDrawerToWork(page, "Open navigation menu", /deliver/i);
  });

  test("storefront drawer opens, fits and closes", async ({ page, baseURL }) => {
    await openPage(page, storefront, baseURL);
    await expectDrawerToWork(page, "Open navigation menu", /shop all|studios/i);
  });

  test("courier tabs stay inside the screen", async ({ page, baseURL }) => {
    const target = captured.find((entry) => entry.name === "courier-dashboard");
    test.skip(target === undefined, "no captured courier pages on disk");
    await openPage(page, target!, baseURL);

    const nav = page.getByRole("navigation", { name: "Delivery navigation" });
    await expect(nav).toBeVisible();
    const box = await nav.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error("no layout");
    expect(box.x + box.width, "courier tabs end inside the screen").toBeLessThanOrEqual(
      viewport.width + 1,
    );
    for (const tab of await nav.getByRole("link").all()) {
      const tabBox = await tab.boundingBox();
      if (!tabBox) continue;
      expect(tabBox.x + tabBox.width, "each courier tab is fully on screen").toBeLessThanOrEqual(
        viewport.width + 1,
      );
    }
  });
});
