// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router, fetchMock } = vi.hoisted(() => ({
  router: { replace: vi.fn(), push: vi.fn(), refresh: vi.fn() },
  fetchMock: vi.fn(),
}));

// The client router is what the hook moves after the session ends, and the only request a sign-out
// makes is the one that deletes the cookie.
vi.mock("next/navigation", () => ({
  usePathname: () => "/account",
  useRouter: () => router,
}));

import { SignOutMenuItem } from "@/components/auth/sign-out-menu-item";
import { StudioAccountMenu } from "@/components/vendor/studio-account-menu";
import { AccountMenuView } from "@/components/storefront/account-menu-view";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { I18nProvider } from "@/i18n/client";
import { UserRole, UserStatus } from "@/generated/prisma/enums";

const ENDPOINT = "/api/auth/sign-out";
const buyer = {
  id: "user_1",
  name: "Asha Mwakalinga",
  email: "asha@example.test",
  role: UserRole.CUSTOMER,
  status: UserStatus.ACTIVE,
  vendor: null,
};

function submitCount(form: HTMLFormElement) {
  const events: SubmitEvent[] = [];
  form.addEventListener("submit", (event) => events.push(event));
  return () => events;
}

/** The reply the route gives a fetch that asked not to follow it. */
function endedSession() {
  return { type: "opaqueredirect", ok: false, status: 0 } as Response;
}

beforeEach(() => {
  router.replace.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(endedSession());
  vi.stubGlobal("fetch", fetchMock);
});

describe("SignOutMenuItem", () => {
  function renderRow() {
    render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <SignOutMenuItem pendingLabel="Signing out…">Sign out</SignOutMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const item = screen.getByRole("menuitem", { name: "Sign out" });
    const form = item.closest("form");
    expect(form, "the row must sit in a real form").toBeInstanceOf(HTMLFormElement);
    return { item, form: form as HTMLFormElement };
  }

  it("stays a menu item instead of a submit button, so the row keeps menu semantics", () => {
    const { item } = renderRow();
    expect(item.tagName).not.toBe("BUTTON");
  });

  it("is a plain POST form first, so a device that never hydrated can still sign out", () => {
    const { form } = renderRow();

    // Not a React action: a function action leaves a `javascript:throw` placeholder on the form, which
    // is exactly nothing for a browser that has no hydration. A real action URL signs out either way.
    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe(ENDPOINT);
    expect(form.querySelector('input[name="next"]')).not.toBeNull();
  });

  it("ends the session once and moves the page when the row is selected", async () => {
    const { item, form } = renderRow();
    const submits = submitCount(form);

    fireEvent.click(item);

    expect(submits(), "the sign-out request must actually leave the browser").toHaveLength(1);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("same-origin");
    expect(String(init.body)).toContain("next=%2F");

    // The navigation is the client router's, not a rendered redirect: a redirect inside the response
    // would hold this page unchanged for as long as the destination takes to render.
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("submits for Enter on the keyboard too", async () => {
    const { item, form } = renderRow();
    const submits = submitCount(form);

    fireEvent.keyDown(item, { key: "Enter" });
    fireEvent.keyUp(item, { key: "Enter" });

    expect(submits()).toHaveLength(1);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it("stays open and says what it is doing while the request is in flight", async () => {
    let release: ((value: Response) => void) | undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    const { item } = renderRow();

    fireEvent.click(item);
    await waitFor(() => expect(item.textContent).toBe("Signing out…"));

    // A closed menu over an unchanged page is how a working logout looks when it is not, so the row
    // keeps its own pending copy until the page actually moves.
    expect(screen.getByRole("menuitem", { name: "Signing out…" })).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();

    release?.(endedSession());
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("refuses to queue a second logout behind the first", async () => {
    let release: ((value: Response) => void) | undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    const { item } = renderRow();

    fireEvent.click(item);
    fireEvent.click(item);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(router.replace).not.toHaveBeenCalled();

    release?.(endedSession());
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
  });

  it("hands the control back when the request fails, because the session is still live", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const { item } = renderRow();

    fireEvent.click(item);

    await waitFor(() => expect(item.textContent).toBe("Sign out"));
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("the sign-out row inside each real menu", () => {
  // The trigger opens on pointerdown for a mouse and on Enter for a keyboard; a bare click does
  // nothing, which is exactly how a real menu behaves.
  function openMenu(triggerName: RegExp) {
    fireEvent.keyDown(screen.getByRole("button", { name: triggerName }), { key: "Enter" });
    return screen.getByRole("menu");
  }

  it("studio header: the seller's Sign out row reaches the server", async () => {
    render(
      <I18nProvider>
        <StudioAccountMenu name="Venture Boy" slug="venture-boy" />
      </I18nProvider>,
    );

    const item = within(openMenu(/^Account menu$/)).getByRole("menuitem", {
      name: "Sign out",
    });
    const form = item.closest("form");
    expect(
      form,
      "a menu row cannot rely on the click default, so it has to own the form it submits",
    ).toBeInstanceOf(HTMLFormElement);
    expect(form?.getAttribute("action")).toBe(ENDPOINT);
    const submits = submitCount(form as HTMLFormElement);

    fireEvent.click(item);

    expect(submits()).toHaveLength(1);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("storefront header: a buyer's Sign out row reaches the server", async () => {
    render(
      <I18nProvider>
        <AccountMenuView actor={buyer} />
      </I18nProvider>,
    );

    const item = within(openMenu(/Account menu: Asha Mwakalinga/)).getByRole("menuitem", {
      name: "Sign out",
    });
    const form = item.closest("form");
    expect(form).toBeInstanceOf(HTMLFormElement);
    const submits = submitCount(form as HTMLFormElement);

    fireEvent.click(item);

    expect(submits()).toHaveLength(1);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).toContain(
      "everywhere=0",
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });
});
