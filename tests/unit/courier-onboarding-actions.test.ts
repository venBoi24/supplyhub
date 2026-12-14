// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";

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
  reviewAccess: vi.fn(),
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
  requireCourierReviewAccess: state.reviewAccess,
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
  courierLicenceDetailsAction,
  courierReviewStepAction,
  courierServiceStepAction,
  courierVehicleStepAction,
  skipCourierVerificationAction,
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
    licenceNumber: "TZ-88991",
    licenceClass: "A",
    documentTypes: [
      "NATIONAL_ID",
      "SELFIE",
      "DRIVING_LICENCE",
      "VEHICLE_PHOTO",
      "VEHICLE_REGISTRATION",
    ],
    vehicleCount: 1,
    vehicle: {
      type: "MOTORCYCLE",
      make: "Honda",
      model: "CB500F",
      plateNumber: "TQ123ABC",
      capacityKg: "80",
      countryCode: "TZ",
      ownerType: "SELF",
      ownerName: null,
    },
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
  state.onboardingAccess.mockImplementation(async () => ({ actor: state.actor, row: state.row }));
  state.reviewAccess.mockImplementation(async () => ({ actor: state.actor, row: state.row }));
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
    auditLog: { create: vi.fn(async () => ({})) },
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
    deliveryVehicle: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: "vehicle-1" })),
      update: vi.fn(async () => ({})),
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

describe("courierLicenceDetailsAction", () => {
  function licenceForm(overrides: Record<string, string> = {}) {
    const formData = new FormData();
    formData.set("nationalIdNumber", "1234567890");
    formData.set("drivingLicenceNumber", "TZ-88991");
    formData.set("licenceClass", "A");
    for (const [key, value] of Object.entries(overrides)) formData.set(key, value);
    return formData;
  }

  it("stores the licence pair on the profile row, never on the application", async () => {
    await expect(courierLicenceDetailsAction({ status: "idle" }, licenceForm())).rejects.toThrow(
      "redirect:/courier/register/verification?saved=1",
    );

    expect(state.db.courierProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1" },
        data: expect.objectContaining({
          nationalIdNumber: "1234567890",
          licenceNumber: "TZ-88991",
          licenceClass: "A",
        }),
      }),
    );
    expect(state.uploadDocument).not.toHaveBeenCalled();
  });

  it("keeps an over-long licence answer out of the row", async () => {
    const result = await courierLicenceDetailsAction(
      { status: "idle" },
      licenceForm({ licenceClass: "C".repeat(40) }),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.licenceClass).toBe("validation.maxCharacters");
    expect(state.db.courierProfile.update).not.toHaveBeenCalled();
  });

  it("clears an answer the courier deliberately removed", async () => {
    await expect(
      courierLicenceDetailsAction(
        { status: "idle" },
        licenceForm({ nationalIdNumber: "", drivingLicenceNumber: "", licenceClass: "" }),
      ),
    ).rejects.toThrow("redirect:/courier/register/verification?saved=1");

    expect(state.db.courierProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          nationalIdNumber: null,
          licenceNumber: null,
          licenceClass: null,
        }),
      }),
    );
  });
});

describe("courierVehicleStepAction", () => {
  function vehicleForm(overrides: Record<string, string> = {}) {
    const formData = new FormData();
    formData.set("vehicleType", "MOTORCYCLE");
    formData.set("vehicleMake", "Honda");
    formData.set("vehicleModel", "CB500F");
    formData.set("vehiclePlateNumber", "tq123abc");
    formData.set("vehicleCountryCode", "TZ");
    formData.set("vehicleCapacityKg", "80");
    formData.set("vehicleOwnerType", "SELF");
    for (const [key, value] of Object.entries(overrides)) formData.set(key, value);
    return formData;
  }

  it("stops a blank make or plate at the field before touching the vehicle row", async () => {
    const result = await courierVehicleStepAction(
      { status: "idle" },
      vehicleForm({ vehicleMake: "", vehiclePlateNumber: "" }),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.vehicleMake).toBe("validation.minCharacters");
    expect(result.fieldErrors?.vehiclePlateNumber).toBe("validation.plateRequired");
    expect(state.db.deliveryVehicle.create).not.toHaveBeenCalled();
  });

  it("refuses a borrowed vehicle that does not name its owner", async () => {
    const result = await courierVehicleStepAction(
      { status: "idle" },
      vehicleForm({ vehicleOwnerType: "OTHER_COMPANY" }),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.vehicleOwnerName).toBe("validation.ownerNameRequired");
    expect(state.db.deliveryVehicle.create).not.toHaveBeenCalled();
  });

  it("refuses an owner name on the courier's own vehicle", async () => {
    const result = await courierVehicleStepAction(
      { status: "idle" },
      vehicleForm({ vehicleOwnerName: "Mama Ntilie Enterprises" }),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.vehicleOwnerName).toBe("validation.ownerNameNotAllowed");
    expect(state.db.deliveryVehicle.create).not.toHaveBeenCalled();
  });

  it("stores the vehicle with its ownership declaration, without any document upload", async () => {
    await expect(courierVehicleStepAction({ status: "idle" }, vehicleForm())).rejects.toThrow(
      "redirect:/courier/register/verification?saved=1",
    );

    expect(state.db.deliveryVehicle.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          make: "Honda",
          model: "CB500F",
          plateNumber: "TQ123ABC",
          ownerType: "SELF",
          ownerName: null,
          courierId: "courier-1",
          active: true,
        }),
      }),
    );
    expect(state.uploadDocument).not.toHaveBeenCalled();
  });

  it("stores the named owner beside a borrowed vehicle", async () => {
    await expect(
      courierVehicleStepAction(
        { status: "idle" },
        vehicleForm({
          vehicleOwnerType: "OTHER_PERSON",
          vehicleOwnerName: "Juma Mwakalinga",
        }),
      ),
    ).rejects.toThrow("redirect:/courier/register/verification?saved=1");

    expect(state.db.deliveryVehicle.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ownerType: "OTHER_PERSON", ownerName: "Juma Mwakalinga" }),
      }),
    );
  });

  it("replaces the live vehicle row instead of stacking a second one", async () => {
    state.db.deliveryVehicle.findFirst = vi.fn(async () => ({ id: "vehicle-1" }));

    await expect(courierVehicleStepAction({ status: "idle" }, vehicleForm())).rejects.toThrow(
      "redirect:/courier/register/verification?saved=1",
    );

    expect(state.db.deliveryVehicle.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "vehicle-1" } }),
    );
    expect(state.db.deliveryVehicle.create).not.toHaveBeenCalled();
  });

  it("reports a plate another courier already claimed without losing the answers", async () => {
    state.db.deliveryVehicle.create = vi.fn(async () => {
      throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "7.10.1",
      });
    });

    const result = await courierVehicleStepAction({ status: "idle" }, vehicleForm());

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.vehiclePlateNumber).toBe(
      "delivery.courierOnboarding.errors.plateTaken",
    );
    expect(result.values?.vehicleMake).toBe("Honda");
  });
});

describe("courierReviewStepAction", () => {
  function reviewForm(consent: string | null) {
    const formData = new FormData();
    if (consent) formData.set("consent", consent);
    return formData;
  }

  it("asks for the confirmation instead of bouncing the applicant somewhere else", async () => {
    state.row = draftRow({ serviceAreaCount: 2 });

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
    expect(result.fieldErrors?.["/courier/register/verification"]).toBe(
      "delivery.courierOnboarding.errors.stepIncompleteShort",
    );
    expect(result.values?.consent).toBe("true");
    expect(state.submitApplication).not.toHaveBeenCalled();
    // The step gate that bounces a page is exactly what used to swallow this answer: the action
    // must stay readable from the review page and explain the gap in place.
    expect(state.onboardingAccess).not.toHaveBeenCalled();
  });

  it("accepts an explicitly deferred selfie instead of deadlocking the application", async () => {
    state.row = draftRow({
      documentTypes: ["NATIONAL_ID", "DRIVING_LICENCE", "VEHICLE_PHOTO", "VEHICLE_REGISTRATION"],
      verificationSkippedAt: new Date("2026-12-13T09:00:00.000Z"),
      serviceAreaCount: 2,
    });

    await expect(courierReviewStepAction({ status: "idle" }, reviewForm("true"))).rejects.toThrow(
      "redirect:/courier/register/review?submitted=1",
    );

    expect(state.submitApplication).toHaveBeenCalledWith(
      "courier-1",
      expect.objectContaining({ actorId: "user-1" }),
    );
  });

  it("submits the application and promotes the account to a courier", async () => {
    state.row = draftRow({ serviceAreaCount: 2 });

    await expect(courierReviewStepAction({ status: "idle" }, reviewForm("true"))).rejects.toThrow(
      "redirect:/courier/register/review?submitted=1",
    );

    expect(state.submitApplication).toHaveBeenCalledWith(
      "courier-1",
      expect.objectContaining({ actorId: "user-1", affirmed: false }),
    );
    // The role is granted inside the service's own transaction, beside the application row and any
    // acceptance, so a handed-in application can never exist without the capacity it was made in.
    // courier-registration-service.test.ts asserts that write; here it must not happen twice.
    expect(state.db.user.update).not.toHaveBeenCalled();
  });

  const liveDocuments = (overrides: Record<string, string> = {}) =>
    ["NATIONAL_ID", "SELFIE", "DRIVING_LICENCE", "VEHICLE_PHOTO", "VEHICLE_REGISTRATION"].map(
      (type) => ({
        id: `document-${type}`,
        type,
        status: overrides[type] ?? "PENDING",
        contentType: "image/jpeg",
        byteSize: 2048,
      }),
    );

  it("refuses to hand in while a required capture has been rejected", async () => {
    state.row = draftRow({
      serviceAreaCount: 2,
      documents: liveDocuments({ SELFIE: "REJECTED" }),
    });

    const result = await courierReviewStepAction({ status: "idle" }, reviewForm("true"));

    expect(result.status).toBe("error");
    expect(result.message).toBe("delivery.courierOnboarding.errors.documentsRejected");
    expect(result.fieldErrors?.["/courier/register/verification"]).toBe(
      "delivery.courierOnboarding.errors.documentsRejectedShort",
    );
    expect(result.values?.consent).toBe("true");
    expect(state.submitApplication).not.toHaveBeenCalled();
  });

  it("hands in a draft when every required capture is live", async () => {
    state.row = draftRow({ serviceAreaCount: 2, documents: liveDocuments() });

    await expect(courierReviewStepAction({ status: "idle" }, reviewForm("true"))).rejects.toThrow(
      "redirect:/courier/register/review?submitted=1",
    );

    expect(state.submitApplication).toHaveBeenCalledTimes(1);
  });

  it("shows the submitted view when a second tab races the first submit", async () => {
    state.row = draftRow({ serviceAreaCount: 2, documents: liveDocuments() });
    state.submitApplication.mockResolvedValueOnce({ ok: false, error: "already_submitted" });

    await expect(courierReviewStepAction({ status: "idle" }, reviewForm("true"))).rejects.toThrow(
      "redirect:/courier/register/review?submitted=1",
    );

    expect(state.notifyUser).not.toHaveBeenCalled();
  });
});

describe("skipCourierVerificationAction", () => {
  it("records the skip on the profile, audits it, and says so on the page", async () => {
    state.row = draftRow({
      documentTypes: ["NATIONAL_ID", "DRIVING_LICENCE", "VEHICLE_PHOTO", "VEHICLE_REGISTRATION"],
    });

    await expect(skipCourierVerificationAction({ status: "idle" }, new FormData())).rejects.toThrow(
      "redirect:/courier/register/verification?skipped=1",
    );

    expect(state.tx.courierProfile.update).toHaveBeenCalledWith({
      where: { id: "courier-1" },
      data: { verificationSkippedAt: expect.any(Date) },
    });
    expect(state.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "USER_UPDATED",
          targetType: "courier",
          targetId: "courier-1",
          metadata: expect.objectContaining({ event: "courier_verification_skipped" }),
        }),
      }),
    );
  });

  it("refuses the skip for a seller-managed driver, whose seller decides the selfie", async () => {
    state.row = draftRow({
      registrationSource: "SELLER_MANAGED",
      documentTypes: ["NATIONAL_ID"],
    });

    const result = await skipCourierVerificationAction({ status: "idle" }, new FormData());

    expect(result.status).toBe("error");
    expect(result.message).toBe("delivery.courierOnboarding.errors.skipUnavailable");
    expect(state.transaction).not.toHaveBeenCalled();
  });

  it("does nothing once the capture has landed", async () => {
    state.row = draftRow();

    await expect(skipCourierVerificationAction({ status: "idle" }, new FormData())).rejects.toThrow(
      "redirect:/courier/register/verification",
    );

    expect(state.transaction).not.toHaveBeenCalled();
  });

  it("closes the step to an application already out of draft", async () => {
    state.row = draftRow({
      applicationStatus: "PENDING_REVIEW",
      documentTypes: ["NATIONAL_ID", "VEHICLE_PHOTO"],
    });

    await expect(skipCourierVerificationAction({ status: "idle" }, new FormData())).rejects.toThrow(
      "redirect:/courier/register/review",
    );

    expect(state.transaction).not.toHaveBeenCalled();
  });
});
