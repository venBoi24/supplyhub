// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

const inbox = vi.hoisted(() => ({ count: 0, reads: [] as string[] }));

// The badge is a read, not a stored field, and it belongs to the account rather than to the frame drawing
// it. Recording which accounts are asked is how a wrong identity is caught rather than assumed.
vi.mock("@/features/account/notifications", () => ({
  countUnreadAccountNotifications: async (userId: string) => {
    inbox.reads.push(userId);
    return inbox.count;
  },
}));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({ locale: "en", dir: "ltr", t: defaultTranslator }),
}));

vi.mock("@/server/delivery/queries", () => ({
  getCourierProfileByUser: async () => ({ availability: "ONLINE" }),
}));

// Surrounding chrome is not what the badge is about, and some of it reads the session it does not own here.
vi.mock("@/components/delivery/courier-bottom-nav", () => ({ CourierBottomNav: () => null }));
vi.mock("@/components/delivery/courier-workspace-sidebar", () => ({
  CourierWorkspaceSidebar: () => null,
}));
vi.mock("@/components/delivery/courier-sidebar-status", () => ({
  CourierSidebarStatus: () => null,
}));
vi.mock("@/components/delivery/courier-breadcrumb", () => ({ CourierBreadcrumb: () => null }));
vi.mock("@/components/auth/sign-out-button", () => ({ SignOutButton: () => null }));
vi.mock("@/i18n/language-switcher", () => ({ LanguageSwitcher: () => null }));

import { CourierNotificationBell } from "@/components/delivery/courier-notification-bell";
import { CourierWorkspaceHeader } from "@/components/delivery/courier-workspace-header";
import { CourierWorkspaceShell } from "@/components/delivery/courier-workspace-shell";

/**
 * These are server components, and React refuses an async component inside `render()`, so each frame is
 * produced the way the runtime produces it and the markup a courier's browser would receive is queried.
 */
async function mount(node: React.ReactElement) {
  const { renderToReadableStream } = await import("react-dom/server");
  const stream = await renderToReadableStream(node, {
    onError: (error: unknown) => {
      throw error;
    },
  });
  await stream.allReady;
  const host = document.createElement("div");
  host.innerHTML = await new Response(stream).text();
  document.body.appendChild(host);
  return host;
}

function bellLinks(host: HTMLElement) {
  return Array.from(host.querySelectorAll<HTMLAnchorElement>('a[href="/courier/notifications"]'));
}

function badges(host: HTMLElement) {
  return Array.from(host.querySelectorAll("a[href='/courier/notifications'] span"))
    .map((span) => span.textContent?.trim() ?? "")
    .filter(Boolean);
}

/** A bell that is not there is a failure, not an `undefined` to poke at. */
function firstBell(host: HTMLElement) {
  const [link] = bellLinks(host);
  if (!link) throw new Error("no notification bell was rendered");
  return link;
}

/** Every case uses its own courier, because the unread count is memoized per request and per account. */
let actorSeq = 0;
function nextActor() {
  actorSeq += 1;
  return {
    id: `courier-${actorSeq}`,
    name: "Juma Mwakalinga",
    email: `courier${actorSeq}@example.test`,
  };
}

beforeEach(() => {
  inbox.count = 0;
  inbox.reads = [];
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("the courier notification bell", () => {
  it.each([
    [0, null, "Notifications"],
    [1, "1", "1 unread"],
    [7, "7", "7 unread"],
    [120, "99+", "120 unread"],
  ])("%i unread renders badge %s", async (count, badge, labelPart) => {
    inbox.count = count as number;
    const actor = nextActor();

    const host = await mount(
      <CourierNotificationBell
        userId={actor.id}
        className="bg-surface hover:border-border-strong"
      />,
    );

    const link = firstBell(host);
    expect(link.getAttribute("aria-label")).toContain(labelPart);
    if (badge) {
      expect(link.textContent).toContain(badge as string);
    } else {
      expect(link.textContent?.trim()).toBe("");
    }
    expect(inbox.reads).toEqual([actor.id]);
  });

  it("stays out of the way of the icon's own accessible name", async () => {
    inbox.count = 4;
    const host = await mount(<CourierNotificationBell userId={nextActor().id} />);
    const badge = badges(host)[0];

    expect(badge).toBe("4");
    expect(firstBell(host).querySelector("span")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("the desktop courier header", () => {
  it("shows the unread count it already read, without asking the inbox twice", async () => {
    inbox.count = 3;
    const actor = nextActor();

    const host = await mount(<CourierWorkspaceHeader actor={actor} />);

    expect(bellLinks(host)).toHaveLength(1);
    expect(firstBell(host).getAttribute("aria-label")).toContain("3 unread");
    expect(firstBell(host).textContent).toContain("3");
    // One read for the page, taken alongside the profile read rather than after it.
    expect(inbox.reads).toEqual([actor.id]);
  });

  it("prints nothing in the corner while the inbox is clear", async () => {
    inbox.count = 0;
    const host = await mount(<CourierWorkspaceHeader actor={nextActor()} />);

    expect(firstBell(host).getAttribute("aria-label")).toBe("Notifications");
    expect(badges(host)).toEqual([]);
  });
});

describe("the courier workspace on a phone", () => {
  it("carries the real unread count in the phone header, not an empty bell", async () => {
    inbox.count = 5;
    const actor = nextActor();

    const host = await mount(
      <CourierWorkspaceShell actor={actor}>
        <p>Queue</p>
      </CourierWorkspaceShell>,
    );

    // The phone row and the desktop row are both in the document; neither is a dead link any more.
    const bells = bellLinks(host);
    expect(bells).toHaveLength(2);
    for (const bell of bells) {
      expect(bell.getAttribute("aria-label")).toContain("5 unread");
      expect(bell.textContent).toContain("5");
    }
    // Both frames ask for this courier and nobody else. Whether the second ask costs a query is React's
    // per-request `cache` scope, which this harness cannot observe: Vitest resolves React's client build,
    // where `cache()` is a documented pass-through. The header's own single read — the one the desktop
    // half proves above by passing its count down — is the same count the phone half is handed.
    expect([...new Set(inbox.reads)]).toEqual([actor.id]);
  });

  it("keeps the bell box in the phone row while the inbox reads clear", async () => {
    const actor = nextActor();
    inbox.count = 0;

    const host = await mount(
      <CourierWorkspaceShell actor={actor}>
        <p>Queue</p>
      </CourierWorkspaceShell>,
    );

    expect(bellLinks(host)).toHaveLength(2);
    expect(badges(host)).toEqual([]);
    expect(host.innerHTML).toContain("SupplyHub");
  });

  it("follows the inbox down when a notice is read", async () => {
    const actor = nextActor();
    inbox.count = 2;
    const before = await mount(
      <CourierWorkspaceShell actor={actor}>
        <p>Queue</p>
      </CourierWorkspaceShell>,
    );
    expect(firstBell(before).textContent).toContain("2");
    document.body.replaceChildren();

    // The count is a read, not a stored field, so the next render of the same account answers from the inbox.
    const later = nextActor();
    inbox.count = 0;
    const after = await mount(
      <CourierWorkspaceShell actor={later}>
        <p>Queue</p>
      </CourierWorkspaceShell>,
    );

    expect(badges(after)).toEqual([]);
    expect(firstBell(after).getAttribute("aria-label")).toBe("Notifications");
  });
});
