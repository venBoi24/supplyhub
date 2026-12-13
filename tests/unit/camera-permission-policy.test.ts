import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

/**
 * The camera is a capability, not a style.
 *
 * Every page the site serves is sent `Permissions-Policy: camera=()`, and only the capture pages in
 * `CAMERA_ROUTES` are given `camera=(self)`. Get that split
 * wrong in the other direction and the live selfie silently dies — the browser refuses
 * `getUserMedia` before any application code runs, so the seller sees "camera blocked" no matter
 * how well the capture panel is written. Both halves are therefore asserted here from the shipped
 * config, for the paths the verification flows actually open.
 */

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

const rules = (await nextConfig.headers!()) as HeaderRule[];

/** The patterns here are plain path globs with a negative lookahead, which JavaScript reads the same way. */
function ruleMatches(source: string, pathname: string): boolean {
  return new RegExp(`^${source}$`).test(pathname);
}

function permissionPolicy(pathname: string): string {
  const matched = rules
    .filter((rule) => ruleMatches(rule.source, pathname))
    .flatMap((rule) => rule.headers.filter((header) => header.key === "Permissions-Policy"))
    .map((header) => header.value);

  expect(matched, `no Permissions-Policy reached ${pathname}`).toHaveLength(1);
  return matched[0] ?? "";
}

describe("camera permission policy", () => {
  it.each([
    "/courier/identity",
    "/courier/register/verification",
    "/courier/register/verification/handoff",
    "/vendor/onboarding/verification/selfie",
  ])("opens the camera to its own origin on %s", (pathname) => {
    expect(permissionPolicy(pathname)).toContain("camera=(self)");
  });

  it.each([
    "/",
    "/account",
    "/vendor",
    "/vendor/products",
    "/vendor/orders",
    "/admin/vendors",
    "/checkout",
    "/courier",
    "/courier/identity/history",
    "/courier/register",
    "/courier/register/verification/review",
    "/courier/register/verification/handoff/extra",
    "/vendor/onboarding/shop",
    "/vendor/onboarding/verification",
    "/vendor/onboarding/verification/nida",
    "/vendor/onboarding/verification/licence",
    "/vendor/onboarding/verification/summary",
    "/vendor/onboarding/review",
  ])("keeps the camera closed on %s", (pathname) => {
    expect(permissionPolicy(pathname)).toContain("camera=()");
  });

  it("never mixes an open and a closed policy onto the same response", () => {
    for (const pathname of [
      "/courier/identity",
      "/courier/register/verification",
      "/courier/register/verification/handoff",
      "/vendor/onboarding/verification/selfie",
      "/account",
      "/admin/vendors",
    ]) {
      const count = rules
        .filter((rule) => ruleMatches(rule.source, pathname))
        .flatMap((rule) =>
          rule.headers.filter((header) => header.key === "Permissions-Policy"),
        ).length;

      expect(count, `${pathname} would receive ${count} camera policies`).toBe(1);
    }
  });
});
