// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router, fetchMock } = vi.hoisted(() => ({
  router: { replace: vi.fn(), push: vi.fn(), refresh: vi.fn() },
  fetchMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/account",
  useRouter: () => router,
}));

import { SignOutButton } from "@/components/auth/sign-out-button";

function renderButton(props: Partial<React.ComponentProps<typeof SignOutButton>> = {}) {
  render(
    <SignOutButton
      label="Sign out"
      pendingLabel="Signing out…"
      icon={<span data-testid="icon" />}
      {...props}
    />,
  );
  const button = screen.getByRole("button", { name: "Sign out" });
  const form = button.closest("form") as HTMLFormElement;
  return { button, form };
}

beforeEach(() => {
  router.replace.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ type: "opaqueredirect", ok: false, status: 0 } as Response);
  vi.stubGlobal("fetch", fetchMock);
});

describe("SignOutButton", () => {
  it("is a browser-level form first, so the control works before hydration decides anything", () => {
    const { form } = renderButton();

    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe("/api/auth/sign-out");
    expect(form.querySelector('input[name="next"]')?.getAttribute("value")).toBe("/");
  });

  it("ends the session, then moves the page, and reads as busy while it does", async () => {
    let release: ((value: Response) => void) | undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    const { button } = renderButton();

    fireEvent.click(button);

    expect(button.textContent).toBe("Signing out…");
    expect(button).toBeDisabled();
    expect(router.replace).not.toHaveBeenCalled();

    release?.({ type: "opaqueredirect", ok: false, status: 0 } as Response);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends the land-on page and the every-device flag as form fields", async () => {
    const { button } = renderButton({ next: "/vendor", everywhere: true });

    fireEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const body = String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body);
    expect(body).toContain("next=%2Fvendor");
    expect(body).toContain("everywhere=1");
    expect(button.closest("form")?.querySelector('input[name="everywhere"]')).not.toBeNull();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/vendor"));
  });

  it("keeps the session when the route refuses the request, and hands the control back", async () => {
    fetchMock.mockResolvedValue({ type: "basic", ok: false, status: 403 } as Response);
    const { button } = renderButton();

    fireEvent.click(button);

    await waitFor(() => expect(button.textContent).toBe("Sign out"));
    expect(button).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("ignores a double press", async () => {
    const { button } = renderButton();

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
