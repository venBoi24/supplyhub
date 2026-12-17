// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { navigateDocument, fetchMock } = vi.hoisted(() => ({
  navigateDocument: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("@/components/auth/navigate-document", () => ({
  navigateDocument,
  reloadDocument: vi.fn(),
}));

import { SignOutButton } from "@/components/auth/sign-out-button";

function renderButton(props: Partial<React.ComponentProps<typeof SignOutButton>> = {}) {
  render(
    <SignOutButton
      label="Sign out"
      pendingLabel="Signing out…"
      errorLabel="Sign out failed"
      icon={<span data-testid="icon" />}
      {...props}
    />,
  );
  const button = screen.getByRole("button", { name: "Sign out" });
  const form = button.closest("form") as HTMLFormElement;
  return { button, form };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    type: "basic",
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

beforeEach(() => {
  navigateDocument.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(jsonResponse({ ok: true, redirectTo: "/" }));
  vi.stubGlobal("fetch", fetchMock);
});

describe("SignOutButton", () => {
  it("is a browser-level form first, so the control works before hydration decides anything", () => {
    const { form } = renderButton();

    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe("/api/auth/sign-out");
    expect(form.querySelector('input[name="next"]')?.getAttribute("value")).toBe("/");
  });

  it("asks the server to prove revocation, then replaces the document and reads busy meanwhile", async () => {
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
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(navigateDocument).not.toHaveBeenCalled();

    release?.(jsonResponse({ ok: true, redirectTo: "/" }));
    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth/sign-out");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).get("accept")).toBe("application/json");
    expect(new Headers(init.headers).get("content-type")).toBe("application/x-www-form-urlencoded");
  });

  it("follows the destination the server proved, not the one the page guessed", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, redirectTo: "/sign-in?signout=all" }));
    const { button } = renderButton({ next: "/vendor", everywhere: true });

    fireEvent.click(button);

    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/sign-in?signout=all"));
    const body = String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body);
    expect(body).toContain("next=%2Fvendor");
    expect(body).toContain("everywhere=1");
    expect(button.closest("form")?.querySelector('input[name="everywhere"]')).not.toBeNull();
  });

  it.each([
    ["an opaque redirect", { type: "opaqueredirect", ok: false, status: 0 } as Response],
    ["a 503 failure", jsonResponse({ ok: false, reason: "revocation_failed" }, 503)],
    ["a malformed success", jsonResponse({ ok: true, redirectTo: "//evil.example" })],
    ["a not-revoked answer", jsonResponse({ ok: false, reason: "not_revoked" })],
  ])("keeps the session and shows the failure for %s", async (_label, response) => {
    fetchMock.mockResolvedValue(response);
    const { button } = renderButton();

    fireEvent.click(button);

    await waitFor(() => expect(button.textContent).toBe("Sign out failed"));
    expect(button).toBeEnabled();
    expect(button.getAttribute("aria-live")).toBe("assertive");
    expect(navigateDocument).not.toHaveBeenCalled();
  });

  it("re-arms after a network failure instead of pretending the user signed out", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    const { button } = renderButton();

    fireEvent.click(button);
    await waitFor(() => expect(button.textContent).toBe("Sign out failed"));
    expect(navigateDocument).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, redirectTo: "/" }));
    fireEvent.click(button);

    await waitFor(() => expect(navigateDocument).toHaveBeenCalledWith("/"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ignores a double press", async () => {
    let release: ((value: Response) => void) | undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    const { button } = renderButton();

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    release?.(jsonResponse({ ok: true, redirectTo: "/" }));
    await waitFor(() => expect(navigateDocument).toHaveBeenCalledTimes(1));
  });
});
