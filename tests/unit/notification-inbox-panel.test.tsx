// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// next/link needs a router during render, which jsdom never provides.
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import {
  NotificationInboxDropdown,
  type NotificationInboxItem,
  type NotificationInboxLabels,
} from "@/components/notifications/notification-inbox-dropdown";

const LABELS: NotificationInboxLabels = {
  aria: "Inbox",
  heading: "Recent",
  emptyTitle: "Nothing has arrived yet",
  emptyBody: "Seller decisions land here.",
  viewAll: "Open inbox",
  markAll: "Mark all as read",
  openAria: "Open notification",
};

const ROWS: NotificationInboxItem[] = [
  {
    id: "n-1",
    title: "A delivery ran out of drivers",
    body: "SHP-104 has no driver yet.",
    when: "10:04",
    unread: true,
    group: "deliveries",
    groupLabel: "Deliveries",
    href: "/admin/notifications/n-1",
  },
  {
    id: "n-2",
    title: "A studio submitted a product",
    body: null,
    when: "09:12",
    unread: false,
    group: "catalog",
    groupLabel: "Catalog",
    href: "/admin/notifications/n-2",
  },
];

function renderPanel(
  props: { readEndpoint?: string; unread?: number; items?: NotificationInboxItem[] } = {},
) {
  render(
    <NotificationInboxDropdown
      items={props.items ?? ROWS}
      unread={props.unread ?? 1}
      labels={LABELS}
      readEndpoint={props.readEndpoint}
      viewAllHref="/admin/notifications"
    />,
  );

  // The trigger opens on Enter for a keyboard and pointerdown for a mouse; a bare click does nothing.
  fireEvent.keyDown(screen.getByRole("button", { name: LABELS.aria }), { key: "Enter" });
  return screen.getByRole("menu");
}

describe("NotificationInboxDropdown", () => {
  it("keeps the seller's row a real POST form aimed at the caller's endpoint", () => {
    const menu = renderPanel({ readEndpoint: "/api/vendor/notifications/read" });
    const item = within(menu).getByRole("menuitem", {
      name: `${LABELS.openAria}: A delivery ran out of drivers`,
    });

    const form = item.closest("form");
    expect(
      form,
      "a menu row cannot rely on the click default, so it owns the form it submits",
    ).toBeInstanceOf(HTMLFormElement);
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe("/api/vendor/notifications/read");
    expect(form?.querySelector('input[name="id"]')?.getAttribute("value")).toBe("n-1");

    const submits: HTMLFormElement[] = [];
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      submits.push(form);
    });
    fireEvent.click(item);
    expect(submits, "selecting the row has to leave the browser as a request").toHaveLength(1);
  });

  it("leaves a row that is already read a plain link, because nothing is left to write", () => {
    const menu = renderPanel({ readEndpoint: "/api/vendor/notifications/read" });
    const item = within(menu).getByRole("menuitem", {
      name: /A studio submitted a product/,
    });

    expect(item.tagName).toBe("A");
    expect(item.getAttribute("href")).toBe("/admin/notifications/n-2");
    expect(item.closest("form")).toBeNull();
  });

  it("writes nothing at all when the caller has no read endpoint", () => {
    // The admin inbox is the first caller without one: its notice settles itself when the page opens,
    // so a panel that posted a read would be writing something the role's route does not offer yet.
    const menu = renderPanel();

    expect(menu.querySelectorAll("form")).toHaveLength(0);
    for (const row of ROWS) {
      const item = within(menu).getByRole("menuitem", { name: new RegExp(row.title) });
      expect(item.tagName).toBe("A");
      expect(item.getAttribute("href")).toBe(row.href);
    }
    expect(within(menu).queryByRole("button", { name: LABELS.markAll })).toBeNull();
  });

  it("offers mark-all when the caller has an endpoint and something unread", () => {
    const menu = renderPanel({ readEndpoint: "/api/vendor/notifications/read", unread: 3 });
    const form = within(menu).getByRole("button", { name: LABELS.markAll }).closest("form");
    expect(form?.getAttribute("action")).toBe("/api/vendor/notifications/read");
    expect(form?.querySelector('input[name="all"]')).not.toBeNull();
  });

  it("hides mark-all once the inbox is clear", () => {
    const menu = renderPanel({
      readEndpoint: "/api/vendor/notifications/read",
      unread: 0,
      items: [ROWS[1] as NotificationInboxItem],
    });
    expect(within(menu).queryByRole("button", { name: LABELS.markAll })).toBeNull();
  });

  it("caps the badge rather than pushing the header wider", () => {
    render(
      <NotificationInboxDropdown
        items={ROWS}
        unread={100}
        labels={LABELS}
        viewAllHref="/admin/notifications"
      />,
    );

    expect(screen.getByRole("button", { name: LABELS.aria }).textContent).toContain("99+");
  });

  it("says so when the inbox is empty and still leads to it", () => {
    const menu = renderPanel({ unread: 0, items: [] });

    expect(within(menu).getByText(LABELS.emptyTitle)).toBeTruthy();
    expect(within(menu).getByText(LABELS.emptyBody)).toBeTruthy();
    expect(within(menu).getByRole("link", { name: LABELS.viewAll }).getAttribute("href")).toBe(
      "/admin/notifications",
    );
  });
});
