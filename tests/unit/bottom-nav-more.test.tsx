// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router, route, fetchMock, navigateDocument, reloadDocument } = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() },
  route: { path: "/products" },
  fetchMock: vi.fn(),
  navigateDocument: vi.fn(),
  reloadDocument: vi.fn(),
}));

// The bar reads the route through usePathname and its labels through the i18n context, and the
// Sign out row posts to the sign-out route. Stub the router and fetch so the test stays in jsdom.
vi.mock("next/navigation", () => ({
  usePathname: () => route.path,
  useRouter: () => router,
}));
vi.mock("@/components/auth/navigate-document", () => ({
  navigateDocument,
  reloadDocument,
}));

import { BottomNavView } from "@/components/storefront/bottom-nav-view";
import { I18nProvider } from "@/i18n/client";

function renderBar(overrides: Partial<React.ComponentProps<typeof BottomNavView>> = {}) {
  const ui: ReactElement = (
    <BottomNavView
      cartCount={2}
      accountHref="/account"
      accountLabel="Account"
      signedIn
      {...overrides}
    />
  );

  return render(<I18nProvider>{ui}</I18nProvider>);
}

function openMore() {
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  return screen.getByRole("dialog");
}

beforeEach(() => {
  router.replace.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    type: "basic",
    ok: true,
    status: 200,
    json: async () => ({ ok: true, redirectTo: "/" }),
  } as Response);
  navigateDocument.mockReset();
  reloadDocument.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  route.path = "/products";
});

describe("storefront bottom bar", () => {
  it("keeps four tabs and hands the fifth slot to More", () => {
    renderBar();

    const nav = screen.getByRole("navigation", { name: "Quick navigation" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/", "/vendors", "/cart", "/account"]);
    expect(within(nav).getByRole("button", { name: "More" })).toBeInTheDocument();
  });

  it("drops the Shop tab so the catalog is no longer duplicated in the bar", () => {
    renderBar();

    const nav = screen.getByRole("navigation", { name: "Quick navigation" });
    const hrefs = within(nav)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).not.toContain("/products");
    expect(within(nav).queryByRole("link", { name: /shop/i })).toBeNull();
  });

  it("stays a phone surface: hidden from the lg breakpoint up, where the header nav rules", () => {
    renderBar();

    const classes = screen
      .getByRole("navigation", { name: "Quick navigation" })
      .className.split(" ");
    expect(classes).toContain("lg:hidden");
    expect(classes).not.toContain("md:hidden");
  });

  it("keeps the cart badge on the bar", () => {
    renderBar({ cartCount: 7 });

    expect(screen.getByRole("link", { name: /cart/i })).toHaveTextContent("7");
  });

  it("stands down on account routes, which bring their own bar", () => {
    route.path = "/account/orders";
    renderBar();

    expect(screen.queryByRole("navigation", { name: "Quick navigation" })).toBeNull();
  });
});

describe("the More sheet", () => {
  it("opens from the bar and lists every account destination", () => {
    renderBar();

    const dialog = openMore();
    for (const [name, href] of [
      ["Account", "/account"],
      ["Wishlist", "/account/wishlist"],
      ["Notifications", "/account/notifications"],
      ["Deliveries", "/account/deliveries"],
      ["Settings", "/account/settings"],
    ]) {
      expect(within(dialog).getByRole("link", { name })).toHaveAttribute("href", href);
    }
  });

  it("offers Sign out to someone who is signed in", async () => {
    renderBar();

    const dialog = openMore();
    expect(within(dialog).queryByRole("link", { name: "Sign in" })).toBeNull();

    const button = within(dialog).getByRole("button", { name: "Sign out" });
    // A real form aimed at the sign-out route, not a fire-and-forget action call: an imperative call
    // can clear the cookie and still leave the address bar on the page it was on, which is what
    // "sign-out is hanging" looks like to the person pressing it. The form is also what still works on
    // a page that never finished hydrating, and the sheet has to stay mounted while the request runs.
    expect(button).toHaveAttribute("type", "submit");
    const form = button.closest("form");
    expect(form).toBeInstanceOf(HTMLFormElement);
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe("/api/auth/sign-out");

    fireEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/"));
  });

  it("keeps the sheet open and shows an error when sign-out cannot be proven", async () => {
    fetchMock.mockResolvedValueOnce({ type: "opaqueredirect", ok: false, status: 0 } as Response);
    renderBar();

    const dialog = openMore();
    const button = within(dialog).getByRole("button", { name: "Sign out" });
    fireEvent.click(button);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Sign out failed. Please try again." }),
      ).toBeEnabled(),
    );
    expect(navigateDocument).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("sends a guest to sign-in and remembers where they were headed", () => {
    renderBar({ signedIn: false, accountHref: "/sign-in", accountLabel: "Sign in" });

    const dialog = openMore();
    expect(within(dialog).getByRole("link", { name: "Wishlist" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Faccount%2Fwishlist",
    );
    expect(within(dialog).getByRole("link", { name: "Deliveries" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Faccount%2Fdeliveries",
    );
    expect(within(dialog).getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
    expect(within(dialog).queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("closes on Escape", () => {
    renderBar();

    fireEvent.keyDown(openMore(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes when the backdrop is pressed", async () => {
    renderBar();
    openMore();
    // Radix only attaches its outside-pointer listener on the next macrotask.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const overlay = document.querySelector(".dialog-overlay");
    expect(overlay, "the sheet dims the page behind it").not.toBeNull();

    fireEvent.pointerDown(overlay!, { button: 0 });
    fireEvent.click(overlay!, { button: 0 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes when a destination is chosen, so navigation is not trapped behind an open sheet", () => {
    renderBar();

    fireEvent.click(within(openMore()).getByRole("link", { name: "Settings" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives every row and the bar a 44px touch target", () => {
    renderBar();

    const dialog = openMore();
    for (const row of within(dialog).getAllByRole("link")) {
      expect(row.className).toMatch(/min-h-11/);
    }
  });
});
