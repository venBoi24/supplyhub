// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What the desktop sees when the handoff link cannot be minted.
 *
 * The `vendor_verification_handoffs` table arrives with a migration that has not been applied to the
 * live database yet, and a seller on a laptop must not meet an unhandled server error for that. The
 * action answers with a reason instead, and the wizard's own message tells them to use the file
 * picker. The same path covers a dropped connection and a scripted caller.
 */

const state = vi.hoisted(() => ({ issue: "ok" as "ok" | "throws" | "refused" }));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => ({
    id: "user-seller-1",
    name: "Seller",
    email: "seller@example.com",
    role: "VENDOR",
    status: "ACTIVE",
    vendor: { id: "vendor-1", status: "ONBOARDING", verificationStatus: "NOT_SUBMITTED" },
  }),
  getPendingSignIn: async () => null,
}));

vi.mock("@/server/security/request-origin", () => ({
  scannableOrigin: () => "https://supplyhub.example",
  isSameOriginWrite: () => true,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {} }),
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/server/vendors/verification-handoff", () => ({
  VERIFICATION_HANDOFF_LIFETIME_MS: 600_000,
  VERIFICATION_HANDOFF_MAX_ATTEMPTS: 5,
  hashVerificationHandoffToken: (token: string) => token,
  issueVerificationHandoff: async () => {
    if (state.issue === "throws")
      throw new Error("table vendor_verification_handoffs does not exist");
    if (state.issue === "refused") return { ok: false, reason: "rate_limited" };
    return { ok: true as const, token: "a".repeat(43), expiresAt: new Date(Date.now() + 600_000) };
  },
  redeemVerificationHandoff: async () => ({ status: "invalid" }),
}));

import { createVerificationHandoffAction } from "@/features/vendors/onboarding-actions";
import { logger } from "@/lib/logging/logger";

beforeEach(() => {
  state.issue = "ok";
  vi.mocked(logger.error).mockClear();
});

describe("createVerificationHandoffAction", () => {
  it("answers with a QR payload the panel can draw", async () => {
    const result = await createVerificationHandoffAction();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.href).toContain("/vendor/onboarding/verification/selfie?handoff=");
    expect(result.viewBox).toMatch(/^0 0 \d+ \d+$/);
    expect(result.darkPath).toContain("M");
    expect(Number.isNaN(Date.parse(result.expiresAt))).toBe(false);
  });

  it("reports an unreasoned failure instead of throwing when the table is missing", async () => {
    state.issue = "throws";

    await expect(createVerificationHandoffAction()).resolves.toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(logger.error).toHaveBeenCalledWith(
      "vendor.verification_handoff_unavailable",
      expect.objectContaining({ actorId: "user-seller-1" }),
    );
  });

  it("passes a refusal through unchanged", async () => {
    state.issue = "refused";

    await expect(createVerificationHandoffAction()).resolves.toEqual({
      ok: false,
      reason: "rate_limited",
    });
    expect(logger.error).not.toHaveBeenCalled();
  });
});
