// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ScrubHandoffNext } from "@/components/auth/scrub-handoff-next";

/**
 * The auth pages keep a QR token out of the phone's history.
 *
 * The entry these tests defend is `/sign-in?next=%2F…%3Fhandoff%3DTOKEN`: the server render needs the
 * value, the history should not keep it once the form holds it. Anything that is not a handoff is
 * another role's return path and must survive untouched.
 */

const TOKEN = "Zm9vYmFyYmF6MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3OA";
const HANDOFF = `/courier/register/verification/handoff?handoff=${TOKEN}`;

const at = (search: string) => {
  window.history.replaceState(null, "", `/sign-in${search}`);
};

afterEach(() => {
  at("");
});

describe("ScrubHandoffNext", () => {
  it("drops a next that carries a handoff token", () => {
    at(`?next=${encodeURIComponent(HANDOFF)}`);

    render(<ScrubHandoffNext />);

    expect(window.location.search).toBe("");
  });

  it("drops one that carries the token doubly encoded", () => {
    at(`?next=${encodeURIComponent(encodeURIComponent(`/x?handoff=${TOKEN}`))}`);

    render(<ScrubHandoffNext />);

    expect(window.location.search).toBe("");
  });

  it("leaves every ordinary return path in the URL", () => {
    at(`?next=${encodeURIComponent("/checkout")}`);

    render(<ScrubHandoffNext />);

    expect(new URLSearchParams(window.location.search).get("next")).toBe("/checkout");
  });

  it("leaves a page that never carried a next alone", () => {
    at("?error=social-failed");

    render(<ScrubHandoffNext />);

    expect(window.location.search).toBe("?error=social-failed");
  });
});
