// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The summary reads the device store through context, and next/link pulls in a router
// that jsdom never provides, so the route hooks are stubbed before the imports.
vi.mock("next/navigation", () => ({
  usePathname: () => "/account",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const STORAGE_KEY = "supplyhub-experience-v1";

/**
 * The store keeps its snapshot at module level, so each case remounts a fresh copy of it
 * against the localStorage state the test is describing.
 */
async function mountSummary(payload: unknown) {
  vi.resetModules();
  window.localStorage.clear();
  if (payload !== undefined) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  const [{ WishlistProvider }, { WishlistSummary, WishlistStatTile }, { I18nProvider }] =
    await Promise.all([
      import("@/features/wishlist/store"),
      import("@/components/account/wishlist-summary"),
      import("@/i18n/client"),
    ]);

  return render(
    <I18nProvider>
      <WishlistProvider>
        <WishlistSummary />
        <WishlistStatTile />
      </WishlistProvider>
    </I18nProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("WishlistSummary", () => {
  it("offers the catalogue when nothing is saved yet", async () => {
    await mountSummary({ wishlist: [], watch: {} });

    expect(
      await screen.findByText("Nothing saved yet. Use the heart on any product to keep it here."),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse the catalog" })).toHaveAttribute(
      "href",
      "/products",
    );
  });

  it("counts the saved items and links to the board when there are some", async () => {
    await mountSummary({ wishlist: ["karanga-stool", "basket"], watch: {} });

    expect(await screen.findByText("2 saved items")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Your wishlist" })).toHaveAttribute(
      "href",
      "/account/wishlist",
    );
  });
});

describe("WishlistStatTile", () => {
  it("shows the saved count from the device", async () => {
    await mountSummary({ wishlist: ["karanga-stool"], watch: {} });

    const tile = await screen.findByRole("link", { name: /Saved items/ });

    expect(tile).toHaveAttribute("href", "/account/wishlist");
    expect(tile).toHaveTextContent("1");
  });
});
