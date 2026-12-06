// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The board and the heart both read the device store through context, and next/link pulls in
// a router that jsdom never provides, so the route hooks are stubbed before the imports.
vi.mock("next/navigation", () => ({
  usePathname: () => "/account/wishlist",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const STORAGE_KEY = "supplyhub-experience-v1";

const STOOL = {
  slug: "karanga-stool",
  name: "Karanga stool",
  priceCents: 4500000,
  inventory: 3,
  image: "https://example.test/stool.jpg",
  currency: "TZS",
};

/** The payload the buyer-protection sandbox used to write, with its demo slices still present. */
const LEGACY_PAYLOAD = {
  wishlist: [STOOL.slug],
  watch: { [STOOL.slug]: STOOL },
  orders: [{ id: "ord-1", number: "SH-1" }],
  notifications: [{ id: "nt-1", read: false }],
  chats: {},
  addresses: [],
  security: { twoFactorEnabled: true },
  reviews: {},
  guestEmail: "shopsample@example.test",
};

/**
 * The store keeps its snapshot at module level, so each case remounts a fresh copy of it
 * against the localStorage state the test is describing.
 */
async function mountBoard(payload: unknown) {
  vi.resetModules();
  window.localStorage.clear();
  if (payload !== undefined) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  const [{ WishlistProvider }, { WishlistBoard }, { WishlistButton }, { I18nProvider }] =
    await Promise.all([
      import("@/features/wishlist/store"),
      import("@/components/account/wishlist-board"),
      import("@/components/storefront/wishlist-button"),
      import("@/i18n/client"),
    ]);

  return render(
    <I18nProvider>
      <WishlistProvider>
        <WishlistBoard />
        <WishlistButton item={STOOL} />
      </WishlistProvider>
    </I18nProvider>,
  );
}

function stored(): { wishlist: string[] } {
  return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{"wishlist":[]}');
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("WishlistBoard", () => {
  it("shows a listing saved under the key the old sandbox used", async () => {
    await mountBoard(LEGACY_PAYLOAD);

    expect(await screen.findByText("Karanga stool")).toBeTruthy();
    expect(screen.getByText("Saved on this device")).toBeTruthy();
    expect(screen.getByText(/45,000/)).toBeTruthy();
  });

  it("keeps the product-card heart in sync with the saved listing", async () => {
    await mountBoard(LEGACY_PAYLOAD);

    const heart = await screen.findByRole("button", { name: "Remove Karanga stool from wishlist" });

    expect(heart.getAttribute("aria-pressed")).toBe("true");
  });

  it("rewrites storage without the dead sandbox slices when a listing is removed", async () => {
    await mountBoard(LEGACY_PAYLOAD);
    await screen.findByText("Karanga stool");

    fireEvent.click(screen.getByRole("button", { name: "Remove Karanga stool from your wishlist" }));

    expect(await screen.findByText("Nothing saved yet")).toBeTruthy();
    const written = stored();
    expect(written.wishlist).toEqual([]);
    expect(Object.keys(written)).toEqual(["wishlist", "watch"]);
  });

  it("saves a new listing from the product-card heart", async () => {
    await mountBoard({ wishlist: [], watch: {} });

    const heart = await screen.findByRole("button", { name: "Save Karanga stool to wishlist" });
    fireEvent.click(heart);

    expect(await screen.findByText("Karanga stool")).toBeTruthy();
    expect(stored().wishlist).toEqual([STOOL.slug]);
  });

  it.each([
    ["a value that is not JSON", "not json at all"],
    ["a wishlist that is not a list", { wishlist: "karanga-stool", watch: {} }],
    ["snapshots that are not listings", { wishlist: ["karanga-stool"], watch: { x: 1 } }],
  ])("falls back to an empty board for %s", async (_label, raw) => {
    vi.resetModules();
    window.localStorage.clear();
    window.localStorage.setItem(
      STORAGE_KEY,
      typeof raw === "string" ? raw : JSON.stringify(raw),
    );

    const [{ WishlistProvider }, { WishlistBoard }, { I18nProvider }] = await Promise.all([
      import("@/features/wishlist/store"),
      import("@/components/account/wishlist-board"),
      import("@/i18n/client"),
    ]);

    render(
      <I18nProvider>
        <WishlistProvider>
          <WishlistBoard />
        </WishlistProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText("Nothing saved yet")).toBeTruthy();
  });
});
