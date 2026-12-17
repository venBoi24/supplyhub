// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { navigateDocument, fetchMock } = vi.hoisted(() => ({
  navigateDocument: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("@/components/auth/navigate-document", () => ({
  navigateDocument,
  reloadDocument: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/account",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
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

function jsonResponse(body: unknown, status = 200): Response {
  return {
    type: "basic",
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** The verifiable answer the route gives a hydrated caller. */
function endedSession() {
  return jsonResponse({ ok: true, redirectTo: "/" });
}

beforeEach(() => {
  navigateDocument.mockReset();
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
          <SignOutMenuItem pendingLabel="Signing out…" errorLabel="Sign out failed">
            Sign out
          </SignOutMenuItem>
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

    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe(ENDPOINT);
    expect(form.querySelector('input[name="next"]')).not.toBeNull();
  });

  it("ends the session once and replaces the document when the row is selected", async () => {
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
    expect(new Headers(init.headers).get("accept")).toBe("application/json");
    expect(String(init.body)).toContain("next=%2F");

    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/"));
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

    expect(screen.getByRole("menuitem", { name: "Signing out…" })).toBeTruthy();
    expect(navigateDocument).not.toHaveBeenCalled();

    release?.(endedSession());
    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/"));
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
    expect(navigateDocument).not.toHaveBeenCalled();

    release?.(endedSession());
    await waitFor(() => expect(navigateDocument).toHaveBeenCalledTimes(1));
  });

  it("hands the control back and names the failure when revocation is not proven", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const { item } = renderRow();

    fireEvent.click(item);

    await waitFor(() => expect(item.textContent).toBe("Sign out failed"));
    expect(item.getAttribute("aria-live")).toBe("assertive");
    expect(navigateDocument).not.toHaveBeenCalled();
    expect(screen.getByRole("menuitem", { name: "Sign out failed" })).toBeTruthy();
  });
});

describe("the sign-out row inside each real menu", () => {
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
    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/"));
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
    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/"));
  });
});
