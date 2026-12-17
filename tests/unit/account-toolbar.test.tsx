// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

// The toolbar is a server component, so its translator comes from the server context.
// next/link pulls in the router during render, which jsdom never provides.
vi.mock("next/navigation", () => ({
  usePathname: () => "/account",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({
    locale: "en",
    dir: "ltr",
    t: defaultTranslator,
    formatDate: (value: unknown) => String(value),
    formatTime: (value: unknown) => String(value),
    formatNumber: (value: unknown) => String(value),
    formatCurrency: (value: unknown) => String(value),
  }),
}));

import { AccountToolbar } from "@/components/account/account-toolbar";
import { I18nProvider } from "@/i18n/client";

const profile = { name: "Amina Mkwava", email: "amina@example.com" };

async function renderToolbar(unreadCount: number) {
  return render(<I18nProvider>{await AccountToolbar({ profile, unreadCount })}</I18nProvider>);
}

describe("AccountToolbar", () => {
  it("collapses below the desktop breakpoint so the rail is not repeated", async () => {
    await renderToolbar(0);

    const region = screen.getByRole("region", { name: "My account" });

    expect(region.className).toContain("lg:hidden");
    expect(region).toHaveTextContent("amina@example.com");
  });

  it("links alerts, the one destination the bottom bar cannot hold", async () => {
    await renderToolbar(0);

    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute(
      "href",
      "/account/notifications",
    );
    // Deliveries is a bar tab of its own now, so the toolbar does not repeat it.
    expect(screen.queryByRole("link", { name: "Deliveries" })).toBeNull();
  });

  it.each([
    [0, null],
    [3, "3"],
    [12, "9+"],
  ] as const)("shows the unread badge as %i", async (count, expected) => {
    await renderToolbar(count);

    // The announced name keeps the true count; only the small visual badge is capped.
    const bell = screen.getByRole("link", {
      name: count > 0 ? `${count} unread` : "Notifications",
    });

    expect(bell).toBeInTheDocument();

    if (expected === null) {
      expect(screen.queryByText("0")).not.toBeInTheDocument();
    } else {
      expect(bell).toHaveTextContent(expected);
    }
  });
});
