// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  tx: {} as any,
  actor: null as any,
  row: null as any,
  transaction: vi.fn(),
  createProfile: vi.fn(),
  submitApplication: vi.fn(),
  uploadDocument: vi.fn(),
  signIn: vi.fn(),
  hashPassword: vi.fn(),
  issueToken: vi.fn(),
  deliverEmail: vi.fn(),
  notifyUser: vi.fn(),
  onboardingAccess: vi.fn(),
  requireActor: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("next-auth", () => ({
  AuthError: class AuthError extends Error {},
}));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({ t: (key: string) => key }),
}));

vi.mock("@/server/auth/config", () => ({ signIn: state.signIn, signOut: vi.fn() }));
vi.mock("@/server/auth/password", () => ({ hashPassword: state.hashPassword }));
vi.mock("@/server/auth/account-tokens", () => ({
  issueAccountToken: state.issueToken,
  consumeAccountToken: vi.fn(),
}));
vi.mock("@/server/email/account-email", () => ({ deliverAccountEmail: state.deliverEmail }));
vi.mock("@/server/delivery/notifications", () => ({ notifyUser: state.notifyUser }));
vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

vi.mock("@/server/auth/guards", () => ({
  requireActor: state.requireActor,
  requireCourierOnboardingAccess: state.onboardingAccess,
}));

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: () => true,
  getClientAddress: async () => "127.0.0.1",
}));

vi.mock("@/server/delivery/couriers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/delivery/couriers")>();

  return {
    ...actual,
    createCourierProfile: state.createProfile,
    submitCourierApplication: state.submitApplication,
  };
});

vi.mock("@/server/delivery/documents", () => ({ uploadDocument: state.uploadDocument }));

vi.mock("@/server/delivery/courier-onboarding-row", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/delivery/courier-onboarding-row")>();

  return { ...actual, loadCourierOnboardingRow: async () => state.row };
});

import {
  courierAccountStepAction,
  courierReviewStepAction,
  courierServiceStepAction,
} from "@/features/delivery/courier-onboarding-actions";

/**
 * The rules that decide whether an applicant keeps their answers, and whether a secret ever comes
 * back out of the server.
 *
 * A rejected step used to redraw the page with every box empty, which is how "fix one field, lose
 * the whole form" reached a courier four pages into registration. The action response is serialised
 * into the page, so the other half of the rule is that credentials never travel back with it.
 */

function accountForm(password: string) {
  const formData = new FormData();
  formData.set("name", "Juma Mtesti");
  formData.set("legalName", "Synthetic Test Courier");
  formData.set("email", "delivery.test@supplyhub.local");
  formData.set("phone", "+255714000123");
  formData.set("region", "Dar es Salaam");
  formData.set("district", "Ilala");
  formData.set("password", password);
  formData.set("confirmPassword", password);
  return formData;
}

function draftRow(overrides: Record<string, unknown> = {}) {
  return {
    courierId: "courier-1",
    applicationId: "application-1",
    userId: "user-1",
    email: "delivery.test@supplyhub.local",
    legalName: "Synthetic Test Courier",
    phone: "+255714000123",
    region: "Dar es Salaam",
    district: "Ilala",
    residentialAddress: "1422 Morogoro Road, Ilala",
    applicationStatus: "DRAFT",
    documentTypes: ["NATIONAL_ID"],
    vehicleCount: 1,
    serviceAreaCount: 0,
    serviceAreas: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.actor = { id: "user-1", email: "delivery.test@supplyhub.local", role: "CUSTOMER" };
  state.row = draftRow();
  state.requireActor.mockResolvedValue(state.actor);
  state.onboardingAccess.mockResolvedValue({ actor: state.actor, row: state.row });
  state.createProfile.mockResolvedValue({ ok: true });
  state.submitApplication.mockResolvedValue({ ok: true });
  state.hashPassword.mockResolvedValue("argon2-digest");
  state.signIn.mockResolvedValue(undefined);
  state.issueToken.mockResolvedValue("token");
  state.deliverEmail.mockResolvedValue(undefined);
  state.notifyUser.mockResolvedValue(undefined);
  state.uploadDocument.mockResolvedValue({ ok: true });
  state.transaction.mockImplementation(async (work: any) => work(state.tx));
  state.tx = {
    user: { create: vi.fn(async () => ({ id: "user-1" })) },
    courierProfile: {
      create: vi.fn(async () => ({ id: "courier-1" })),
      update: vi.fn(async () => ({})),
    },
    courierApplication: { create: vi.fn(async () => ({})) },
    courierServiceArea: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
  };
  state.db = {
    $transaction: state.transaction,
    user: {
      findUnique: vi.fn(async () => null),
      findUniqueOrThrow: vi.fn(async () => ({ id: "user-1" })),
      update: vi.fn(async () => ({})),
    },
    courierProfile: {
      findUnique: vi.fn(async () => ({ id: "courier-1" })),
      update: vi.fn(async () => ({})),
    },
    courierServiceArea: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
  };
});

describe("courierAccountStepAction", () => {
  it("rejects a short password on the account page and hands every answer back except the credentials", async () => {
    const result = await courierAccountStepAction({ status: "idle" }, accountForm("shortpass9"));

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.password).toBe("validation.minCharacters");
    expect(result.values).toMatchObject({
      name: "Juma Mtesti",
      legalName: "Synthetic Test Courier",
      email: "delivery.test@supplyhub.local",
      phone: "+255714000123",
      region: "Dar es Salaam",
      district: "Ilala",
    });
    expect(result.values).not.toHaveProperty("password");
    expect(result.values).not.toHaveProperty("confirmPassword");
    expect(state.hashPassword).not.toHaveBeenCalled();
    expect(state.transaction).not.toHaveBeenCalled();
  });

  it("refuses an email that already belongs to an account without creating a second one", async () => {
    state.db.user.findUnique = vi.fn(async () => ({ id: "existing-user" }));

    const result = await courierAccountStepAction(
      { status: "idle" },
      accountForm("Supplyhub#Test2026"),
    );

    expect(result.status).toBe("error");
    expect(result.message).toBe("auth.errors.signUpFailed");
    expect(result.values?.name).toBe("Juma Mtesti");
    expect(result.values).not.toHaveProperty("password");
    expect(state.hashPassword).not.toHaveBeenCalled();
    expect(state.transaction).not.toHaveBeenCalled();
    expect(state.signIn).not.toHaveBeenCalled();
  });

  it("stores only a digest, opens the courier file as a draft, and sends the applicant to page two", async () => {
    await expect(
      courierAccountStepAction({ status: "idle" }, accountForm("Supplyhub#Test2026")),
    ).rejects.toThrow("redirect:/courier/register/personal?saved=1");

    expect(state.hashPassword).toHaveBeenCalledWith("Supplyhub#Test2026");
    expect(state.tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: "CUSTOMER", passwordHash: "argon2-digest" }),
      }),
    );
    const userData = state.tx.user.create.mock.calls[0][0].data;
    expect(userData).not.toHaveProperty("password");
    expect(JSON.stringify(userData)).not.toContain("Supplyhub#Test2026");
    expect(state.tx.courierProfile.create.mock.calls[0][0].data.status).toBe("PENDING");
    expect(state.tx.courierApplication.create.mock.calls[0][0].data.status).toBe("DRAFT");
  });
});

describe("courierServiceStepAction", () => {
  it("keeps the typed coverage list when it is longer than the rule allows", async () => {
    const formData = new FormData();
    formData.set("region", "Dar es Salaam");
    formData.set("district", "Ilala");
    formData.set("availabilityPreference", "WEEKDAYS");
    formData.set("experienceNote", "Five years intra-city.");
    formData.set("serviceAreas", Array.from({ length: 11 }, (_, i) => `Region ${i}`).join("\n"));

    const result = await courierServiceStepAction({ status: "idle" }, formData);

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.serviceAreas).toBe("validation.courierServiceAreasTooMany");
    expect(result.values?.serviceAreas).toContain("Region 10");
    expect(result.values?.experienceNote).toBe("Five years intra-city.");
    expect(state.tx.courierServiceArea.deleteMany).not.toHaveBeenCalled();
  });

  it("saves coverage and moves to the review page", async () => {
    const formData = new FormData();
    formData.set("region", "Dar es Salaam");
    formData.set("district", "Ilala");
    formData.set("availabilityPreference", "WEEKDAYS");
    formData.set("experienceNote", "");
    formData.set("serviceAreas", "Arusha");

    await expect(courierServiceStepAction({ status: "idle" }, formData)).rejects.toThrow(
      "redirect:/courier/register/review?saved=1",
    );

    expect(state.tx.courierServiceArea.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ region: "Dar es Salaam", district: "Ilala" }),
          expect.objectContaining({ region: "Arusha" }),
        ]),
      }),
    );
  });
});

describe("courierReviewStepAction", () => {
  function reviewForm(consent: string | null) {
    const formData = new FormData();
    if (consent) formData.set("consent", consent);
    return formData;
  }

  it("asks for the confirmation instead of bouncing the applicant somewhere else", async () => {
    const result = await courierReviewStepAction({ status: "idle" }, reviewForm(null));

    expect(result.status).toBe("error");
    expect(result.message).toBe("delivery.courierOnboarding.errors.consentRequired");
    expect(result.values?.consent).toBe("");
    expect(state.submitApplication).not.toHaveBeenCalled();
  });

  it("leaves the tick in place when a step is what is missing", async () => {
    state.row = draftRow({ documentTypes: [] });

    const result = await courierReviewStepAction({ status: "idle" }, reviewForm("true"));

    expect(result.status).toBe("error");
    expect(result.message).toBe("delivery.courierOnboarding.errors.stepIncomplete");
    expect(result.values?.consent).toBe("true");
    expect(state.submitApplication).not.toHaveBeenCalled();
  });

  it("submits the application and promotes the account to a courier", async () => {
    state.row = draftRow({ serviceAreaCount: 2 });

    await expect(courierReviewStepAction({ status: "idle" }, reviewForm("true"))).rejects.toThrow(
      "redirect:/courier/register/review?submitted=1",
    );

    expect(state.submitApplication).toHaveBeenCalledWith("courier-1");
    expect(state.db.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { role: "COURIER" } }),
    );
  });
});
