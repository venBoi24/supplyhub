// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

// next/link needs a router during render, which jsdom never provides.
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

let currentActor: { id: string } | null = { id: "user-1" };
let unreadCount = 0;

vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => currentActor,
}));

// The bell reads the same inbox count the account shell does, never device state.
vi.mock("@/features/account/notifications", () => ({
  countUnreadAccountNotifications: async () => unreadCount,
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

import { NotificationsBellContent } from "@/components/storefront/notifications-bell";

// The wrapper only streams a skeleton until the session resolves, so the cases below render
// the awaited content the way the header does once it arrives.
async function renderBell() {
  return render(await NotificationsBellContent());
}

describe("NotificationsBell", () => {
  it("links to the real inbox the account shell shows", async () => {
    currentActor = { id: "user-1" };
    unreadCount = 0;
    await renderBell();

    const bell = screen.getByRole("link", { name: "Notifications" });

    expect(bell).toHaveAttribute("href", "/account/notifications");
    // The account pages carry their own bell, which this attribute lets the shell hide.
    expect(bell.getAttribute("data-notifications-bell")).not.toBeNull();
  });

  it.each([
    [0, null, "Notifications"],
    [3, "3", "3 unread"],
    [12, "9+", "12 unread"],
  ])("shows %i unread as badge %s", async (count, badge, label) => {
    currentActor = { id: "user-1" };
    unreadCount = count as number;
    await renderBell();

    expect(screen.getByRole("link", { name: label as string })).toBeTruthy();
    if (badge) {
      expect(screen.getByText(badge as string)).toBeTruthy();
    }
  });

  it("is absent for a visitor with no session", async () => {
    currentActor = null;
    unreadCount = 0;
    const { container } = await renderBell();

    expect(container.innerHTML).toBe("");
    expect(screen.queryByRole("link", { name: "Notifications" })).toBeNull();
  });
});
