// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory mocks; no database or mail server is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: { id: "user-seller", email: "seller@example.com", role: "VENDOR" },
  vendorId: "vendor-1",
  vendor: { name: "Synthetic Shop", companyName: "Synthetic Shop Ltd" } as any,
  createAccount: vi.fn(),
  resendActivation: vi.fn(),
  cancelAccount: vi.fn(),
  deliverEmail: vi.fn(),
  redirects: [] as string[],
  revalidated: [] as string[],
  warnings: [] as any[],
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    state.redirects.push(url);
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn((path: string) => {
    state.revalidated.push(path);
  }),
}));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({ t: (key: string) => key }),
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn((event: string, data: any) => state.warnings.push({ event, data })),
    error: vi.fn(),
  },
}));

vi.mock("@/server/auth/guards", () => ({
  requireAdmin: vi.fn(),
  requireApprovedCourier: vi.fn(),
  requireApprovedVendor: vi.fn(async () => ({ actor: state.actor, vendorId: state.vendorId })),
  requireCourier: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    vendor: { findUnique: async () => state.vendor },
  }),
}));

vi.mock("@/server/email/account-email", () => ({ deliverAccountEmail: state.deliverEmail }));

vi.mock("@/server/delivery/seller-couriers", () => ({
  activateDriverAccount: vi.fn(),
  cancelManagedDriverAccount: state.cancelAccount,
  confirmDriverIdentityDetails: vi.fn(),
  createManagedDriverAccount: state.createAccount,
  removeManagedCourierAssociation: vi.fn(),
  resendDriverActivation: state.resendActivation,
  setManagedCourierAvailability: vi.fn(),
  setManagedCourierStatus: vi.fn(),
  updateManagedDriverDetails: vi.fn(),
  updateManagedCourierServiceArea: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ getSessionActor: vi.fn() }));
vi.mock("@/server/security/auth-rate-limits", () => ({ AUTH_RATE_LIMITS: {} }));
vi.mock("@/server/security/rate-limit", () => ({ consumeRateLimits: vi.fn() }));
vi.mock("@/server/delivery/viewer", () => ({ buildViewerContext: vi.fn() }));
vi.mock("@/server/delivery/access", () => ({
  canManageShipment: vi.fn(),
  canReadPrivateDocument: vi.fn(),
}));
vi.mock("@/server/delivery/assignments", () => ({
  acceptAssignment: vi.fn(),
  declineAssignment: vi.fn(),
  offerAssignment: vi.fn(),
  reassignShipment: vi.fn(),
}));
vi.mock("@/server/delivery/shipments", () => ({
  cancelShipment: vi.fn(),
  expireDueAssignments: vi.fn(),
  getShipmentAccessResource: vi.fn(),
  transitionShipment: vi.fn(),
  withdrawAssignment: vi.fn(),
}));
vi.mock("@/server/delivery/matching", () => ({
  startMatching: vi.fn(),
  tickShipmentMatching: vi.fn(),
}));
vi.mock("@/server/delivery/couriers", () => ({
  resubmitCourierApplication: vi.fn(),
  setCourierAvailability: vi.fn(),
  updateCourierProfile: vi.fn(),
  reviewCourierApplication: vi.fn(),
}));
vi.mock("@/server/auth/password", () => ({ hashPassword: vi.fn() }));
vi.mock("@/server/delivery/proofs", () => ({
  verifyOtp: vi.fn(),
  requestCompletionOtp: vi.fn(),
}));
vi.mock("@/server/delivery/fees", () => ({
  FEE_AMOUNT_PATTERN: /^\d+$/,
  confirmDeliveryFeeWithProof: vi.fn(),
  normalizeFeeCollectionMethods: vi.fn(),
  recordDeliveryFee: vi.fn(),
  setFeeCollectionMethods: vi.fn(),
}));
vi.mock("@/server/delivery/pickup", () => ({ confirmPickup: vi.fn() }));
vi.mock("@/server/delivery/disputes", () => ({
  openShipmentDispute: vi.fn(),
  resolveShipmentDispute: vi.fn(),
}));
vi.mock("@/server/delivery/pricing", () => ({ computeQuote: vi.fn() }));
vi.mock("@/server/delivery/documents", () => ({
  uploadDocument: vi.fn(),
  reviewDocument: vi.fn(),
}));
vi.mock("@/server/delivery/identity", () => ({ submitIdentityVerification: vi.fn() }));
vi.mock("@/server/delivery/queries", () => ({ getDocumentAccess: vi.fn() }));

import {
  createManagedDriverAction,
  resendDriverActivationAction,
} from "@/features/delivery/actions";

const COURIER_ID = "11111111-1111-4111-8111-111111111111";

function createForm() {
  const formData = new FormData();
  formData.set("email", "driver@example.com");
  formData.set("name", "Synthetic Driver");
  formData.set("phone", "+255714000123");
  formData.set("legalName", "Synthetic Legal Driver");
  formData.set("nationalIdNumber", "19900101-12345-00001-12");
  formData.set("region", "Dar es Salaam");
  formData.set("district", "Ilala");
  formData.set(
    "selfie",
    new File([new Uint8Array([0xff, 0xd8, 0xff])], "selfie.jpg", { type: "image/jpeg" }),
  );
  formData.set(
    "nationalId",
    new File([new Uint8Array([0xff, 0xd8, 0xff])], "nida.jpg", { type: "image/jpeg" }),
  );
  return formData;
}

function resendForm() {
  const formData = new FormData();
  formData.set("courierId", COURIER_ID);
  return formData;
}

const createdAccount = {
  ok: true as const,
  userId: "user-driver",
  courierId: COURIER_ID,
  linkId: "link-1",
  token: "activation-token-1",
  email: "driver@example.com",
};

const resentActivation = {
  ok: true as const,
  token: "activation-token-2",
  email: "driver@example.com",
  driverName: "Synthetic Legal Driver",
};

beforeEach(() => {
  vi.clearAllMocks();
  state.redirects = [];
  state.revalidated = [];
  state.warnings = [];
  state.createAccount.mockResolvedValue(createdAccount);
  state.resendActivation.mockResolvedValue(resentActivation);
  state.cancelAccount.mockResolvedValue({ ok: true });
  state.deliverEmail.mockResolvedValue(true);
});

describe("createManagedDriverAction activation email", () => {
  it("redirects to My Drivers only after the activation email is delivered", async () => {
    await expect(createManagedDriverAction({ status: "idle" }, createForm())).rejects.toThrow(
      "redirect:/vendor/couriers",
    );

    expect(state.createAccount).toHaveBeenCalledTimes(1);
    expect(state.deliverEmail).toHaveBeenCalledWith({
      purpose: "driver-activation",
      to: "driver@example.com",
      token: "activation-token-1",
      sellerName: "Synthetic Shop Ltd",
      driverName: "Synthetic Legal Driver",
    });
    expect(state.redirects).toEqual(["/vendor/couriers"]);
    expect(state.warnings).toHaveLength(0);
  });

  it("returns a clear error when the provider reports false and keeps the pending invitation", async () => {
    state.deliverEmail.mockResolvedValue(false);

    const result = await createManagedDriverAction({ status: "idle" }, createForm());

    expect(result).toEqual({
      status: "error",
      message: "delivery.errors.activationEmailFailed",
    });
    expect(state.redirects).toEqual([]);
    expect(state.createAccount).toHaveBeenCalledTimes(1);
    expect(state.cancelAccount).not.toHaveBeenCalled();
    expect(state.revalidated).toContain("/vendor/couriers");
    expect(state.warnings[0]).toMatchObject({
      event: "seller.courier.activation_email_failed",
      data: { vendorId: "vendor-1", courierId: COURIER_ID, stage: "create" },
    });
  });

  it("treats a thrown mail error as failed delivery rather than success", async () => {
    state.deliverEmail.mockRejectedValue(new Error("SMTP exploded"));

    const result = await createManagedDriverAction({ status: "idle" }, createForm());

    expect(result.status).toBe("error");
    expect(state.redirects).toEqual([]);
    expect(state.cancelAccount).not.toHaveBeenCalled();
  });

  it("does not create a duplicate account when the seller retries after failure", async () => {
    state.deliverEmail.mockResolvedValueOnce(false);
    const first = await createManagedDriverAction({ status: "idle" }, createForm());
    expect(first.status).toBe("error");

    state.createAccount.mockResolvedValue({ ok: false, error: "already_exists" });
    const second = await createManagedDriverAction({ status: "idle" }, createForm());

    expect(second).toEqual({ status: "error", message: "delivery.errors.already_exists" });
    expect(state.createAccount).toHaveBeenCalledTimes(2);
    expect(state.cancelAccount).not.toHaveBeenCalled();
    expect(state.deliverEmail).toHaveBeenCalledTimes(1);
  });
});

describe("resendDriverActivationAction activation email", () => {
  it("reports success and preserves the single-use token when delivery succeeds", async () => {
    const result = await resendDriverActivationAction({ status: "idle" }, resendForm());

    expect(result).toEqual({
      status: "success",
      message: "delivery.messages.activationResent",
    });
    expect(state.resendActivation).toHaveBeenCalledWith("vendor-1", "user-seller", COURIER_ID);
    expect(state.deliverEmail).toHaveBeenCalledWith({
      purpose: "driver-activation",
      to: "driver@example.com",
      token: "activation-token-2",
      sellerName: "Synthetic Shop Ltd",
      driverName: "Synthetic Legal Driver",
    });
    expect(state.revalidated).toContain("/vendor/couriers");
  });

  it("returns a clear error when provider delivery returns false", async () => {
    state.deliverEmail.mockResolvedValue(false);

    const result = await resendDriverActivationAction({ status: "idle" }, resendForm());

    expect(result).toEqual({
      status: "error",
      message: "delivery.errors.activationEmailResendFailed",
    });
    expect(state.resendActivation).toHaveBeenCalledTimes(1);
    expect(state.cancelAccount).not.toHaveBeenCalled();
    expect(state.revalidated).toContain("/vendor/couriers");
    expect(state.warnings[0]).toMatchObject({
      event: "seller.courier.activation_email_failed",
      data: { vendorId: "vendor-1", courierId: COURIER_ID, stage: "resend" },
    });
  });

  it("allows retrying a resend after failed delivery", async () => {
    state.deliverEmail.mockResolvedValueOnce(false);
    const failed = await resendDriverActivationAction({ status: "idle" }, resendForm());
    expect(failed.status).toBe("error");

    state.resendActivation.mockResolvedValueOnce({
      ...resentActivation,
      token: "activation-token-3",
    });
    state.deliverEmail.mockResolvedValueOnce(true);
    const retried = await resendDriverActivationAction({ status: "idle" }, resendForm());

    expect(retried).toEqual({
      status: "success",
      message: "delivery.messages.activationResent",
    });
    expect(state.resendActivation).toHaveBeenCalledTimes(2);
    expect(state.deliverEmail).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ token: "activation-token-3" }),
    );
    expect(state.cancelAccount).not.toHaveBeenCalled();
  });
});
