// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthError } from "next-auth";

import { Prisma } from "@/generated/prisma/client";

const state = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  signIn: vi.fn(),
  signOut: vi.fn(),
  getDatabase: vi.fn(),
  userCreate: vi.fn(),
  createCourierAccount: vi.fn(),
  createSellerAccount: vi.fn(),
  storeDocument: vi.fn(),
  deleteDocument: vi.fn(),
  notifyUser: vi.fn(),
  mergeCart: vi.fn(),
  issueToken: vi.fn(),
  deliverEmail: vi.fn(),
  hashPassword: vi.fn(),
  consumeRateLimits: vi.fn(),
  getClientAddress: vi.fn(),
  getServerI18n: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: state.redirect }));

vi.mock("next-auth", () => ({
  AuthError: class AuthError extends Error {},
}));

vi.mock("@/server/auth/config", () => ({
  signIn: state.signIn,
  signOut: state.signOut,
}));

vi.mock("@/server/auth/password", () => ({ hashPassword: state.hashPassword }));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: vi.fn(),
  getPendingSignIn: vi.fn(async () => null),
}));

vi.mock("@/server/auth/account-tokens", () => ({
  issueAccountToken: state.issueToken,
  consumeAccountToken: vi.fn(),
}));

vi.mock("@/server/email/account-email", () => ({ deliverAccountEmail: state.deliverEmail }));

vi.mock("@/features/cart/service", () => ({ mergeGuestCartIntoUserCart: state.mergeCart }));

vi.mock("@/server/db/client", () => ({ getDatabase: state.getDatabase }));

vi.mock("@/server/delivery/couriers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/delivery/couriers")>();
  return { ...actual, createCourierAccount: state.createCourierAccount };
});

vi.mock("@/server/vendors/registration", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/vendors/registration")>();
  return { ...actual, createSellerAccount: state.createSellerAccount };
});

vi.mock("@/server/delivery/notifications", () => ({ notifyUser: state.notifyUser }));

vi.mock("@/server/delivery/documents", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/delivery/documents")>();

  return {
    ...actual,
    storePreparedCourierDocument: state.storeDocument,
    deletePreparedCourierDocument: state.deleteDocument,
  };
});

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: state.consumeRateLimits,
  getClientAddress: state.getClientAddress,
}));

vi.mock("@/i18n/server", () => ({ getServerI18n: state.getServerI18n }));

import { signUpAction } from "@/features/identity/actions";

const baseFields: Record<string, string> = {
  name: "Amina Juma",
  email: "amina@example.com",
  phone: "+255 754 123 456",
  accountType: "COURIER",
  password: "twelve-characters",
  confirmPassword: "twelve-characters",
  legalName: "Amina Juma",
  dateOfBirth: "1990-01-01",
  residentialAddress: "12 Market Street",
  region: "Dar es Salaam",
  district: "Kinondoni",
  drivingLicenceNumber: "DL-123",
  availabilityPreference: "WEEKDAYS",
  serviceAreas: "Dar es Salaam, Kinondoni\nArusha",
  emergencyContactName: "Juma Amina",
  emergencyContactPhone: "+255 754 999 888",
  nationalIdNumber: "NIDA-9933",
  licenceClass: "B1",
  vehicleCapacityKg: "80",
  experienceNote: "Five years of courier work",
  vehicleType: "MOTORCYCLE",
  vehicleMake: "Honda",
  vehicleModel: "CG 125",
  vehiclePlateNumber: "abc 123",
  vehicleCountryCode: "TZ",
};

function buildForm(
  overrides: Record<string, string> = {},
  documents: Record<string, File> = {
    nationalId: new File(["%PDF-1.7 national id"], "national-id.pdf", {
      type: "application/pdf",
    }),
  },
): FormData {
  const formData = new FormData();

  for (const [key, value] of Object.entries({ ...baseFields, ...overrides })) {
    formData.set(key, value);
  }
  for (const [key, file] of Object.entries(documents)) {
    formData.set(key, file);
  }

  return formData;
}

function duplicateEmailError(): Error {
  const error = Object.create(Prisma.PrismaClientKnownRequestError.prototype) as Error & {
    code?: string;
  };
  error.code = "P2002";
  return error;
}

beforeEach(() => {
  vi.clearAllMocks();

  state.getServerI18n.mockResolvedValue({
    t: (key: string) => key,
    formatDate: (value: Date) => value.toISOString(),
  });
  state.getDatabase.mockReturnValue({ user: { create: state.userCreate } });
  state.userCreate.mockResolvedValue({ id: "buyer-1", email: "amina@example.com" });
  state.signIn.mockResolvedValue(undefined);
  state.signOut.mockResolvedValue(undefined);
  state.hashPassword.mockResolvedValue("hashed-password");
  state.issueToken.mockResolvedValue("a".repeat(43));
  state.deliverEmail.mockResolvedValue(undefined);
  state.mergeCart.mockResolvedValue(undefined);
  state.createCourierAccount.mockResolvedValue({
    userId: "courier-user-1",
    courierId: "courier-1",
    applicationId: "application-1",
  });
  state.createSellerAccount.mockResolvedValue({
    userId: "seller-user-1",
    vendorId: "vendor-1",
    slug: "amina-juma",
  });
  state.storeDocument.mockResolvedValue(undefined);
  state.deleteDocument.mockResolvedValue(undefined);
  state.notifyUser.mockResolvedValue(undefined);
  state.consumeRateLimits.mockReturnValue(true);
  state.getClientAddress.mockResolvedValue("127.0.0.1");
});

describe("courier sign-up action", () => {
  it("creates a pending courier account and hands off to sign-in without a session", async () => {
    const formData = buildForm();

    await expect(signUpAction({ status: "idle" }, formData)).rejects.toThrow(
      "redirect:/sign-in?created=1",
    );

    expect(state.createCourierAccount).toHaveBeenCalledTimes(1);
    expect(state.createCourierAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Amina Juma",
        email: "amina@example.com",
        phone: "+255754123456",
        passwordHash: "hashed-password",
        legalName: "Amina Juma",
        residentialAddress: "12 Market Street",
        region: "Dar es Salaam",
        district: "Kinondoni",
        vehicle: {
          type: "MOTORCYCLE",
          make: "Honda",
          model: "CG 125",
          plateNumber: "ABC 123",
          capacityKg: 80,
          countryCode: "TZ",
        },
      }),
    );

    const input = state.createCourierAccount.mock.calls[0]?.[0];
    expect(input).toBeDefined();
    if (!input) throw new Error("createCourierAccount was not called");

    // Structured values must land in their own fields, never folded into the
    // free-form experience note (docs/delivery/README.md §4.3).
    expect(input.experienceNote).toBe("Five years of courier work");
    expect(input.licenceNumber).toBe("DL-123");
    expect(input.licenceClass).toBe("B1");
    expect(input.availabilityPreference).toBe("WEEKDAYS");
    expect(input.emergencyContactName).toBe("Juma Amina");
    expect(input.emergencyContactPhone).toBe("+255 754 999 888");
    expect(input.nationalIdNumber).toBe("NIDA-9933");
    expect(input.serviceAreas).toEqual([
      { region: "Dar es Salaam", district: "Kinondoni" },
      { region: "Arusha", district: null },
    ]);
    expect(input.documents).toHaveLength(1);

    const document = input.documents[0];
    expect(document).toBeDefined();
    if (!document) throw new Error("No courier document was stored");
    expect(document).toMatchObject({ type: "NATIONAL_ID" });
    expect(document.storageKey).toMatch(/^courier-documents\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/);
    // The private storage prefix must be the same application id the action hands
    // to createCourierAccount, so it resolves to the row that gets persisted.
    expect(input.applicationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(document.storageKey.split("/")[1]).toBe(input.applicationId);
    expect(state.storeDocument).toHaveBeenCalledTimes(1);
    expect(state.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "courier-user-1",
        type: "courier_application_submitted",
        dedupeKey: "courier-application:application-1:submitted",
      }),
    );
    // Registration must never open a session: courier access waits on approval,
    // and the applicant signs in deliberately from the notice on /sign-in.
    expect(state.signIn).not.toHaveBeenCalled();
    expect(state.deliverEmail).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "verification", to: "amina@example.com" }),
    );
    expect(state.mergeCart).toHaveBeenCalledWith("courier-user-1");
  });

  it("rejects a courier registration without the required national ID file", async () => {
    const result = await signUpAction({ status: "idle" }, buildForm({}, {}));

    expect(result).toEqual({
      status: "error",
      fieldErrors: { nationalId: "validation.fileRequired" },
    });
    expect(state.storeDocument).not.toHaveBeenCalled();
    expect(state.createCourierAccount).not.toHaveBeenCalled();
  });

  it("rejects courier details before writing any account or document", async () => {
    const result = await signUpAction({ status: "idle" }, buildForm({ region: "", district: "" }));

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.region).toBe("validation.regionRequired");
    expect(result.fieldErrors?.district).toBe("validation.districtRequired");
    expect(state.storeDocument).not.toHaveBeenCalled();
    expect(state.createCourierAccount).not.toHaveBeenCalled();
  });

  it("accepts only the three supported account types", async () => {
    const result = await signUpAction(
      { status: "idle" },
      buildForm({ accountType: "DELIVERY_COMPANY" }, {}),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.accountType).toBe("validation.chooseAccountType");
    expect(state.createCourierAccount).not.toHaveBeenCalled();
  });

  it("handles a duplicate courier registration and removes stored documents", async () => {
    state.createCourierAccount.mockRejectedValueOnce(duplicateEmailError());

    const result = await signUpAction({ status: "idle" }, buildForm());

    expect(result).toEqual({
      status: "error",
      message: "auth.errors.courierSignUpFailed",
    });
    expect(state.storeDocument).toHaveBeenCalledTimes(1);
    expect(state.deleteDocument).toHaveBeenCalledTimes(1);
    expect(state.notifyUser).not.toHaveBeenCalled();
    expect(state.signIn).not.toHaveBeenCalled();
  });

  it("keeps buyer registration on the sign-in hand-off", async () => {
    await expect(
      signUpAction({ status: "idle" }, buildForm({ accountType: "BUYER", phone: "" }, {})),
    ).rejects.toThrow("redirect:/sign-in?created=1");

    expect(state.userCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: "amina@example.com" }),
      }),
    );
    expect(state.signIn).not.toHaveBeenCalled();
    expect(state.createCourierAccount).not.toHaveBeenCalled();
  });

  it("continues seller registration into onboarding with an open session", async () => {
    await expect(
      signUpAction({ status: "idle" }, buildForm({ accountType: "SELLER", phone: "" }, {})),
    ).rejects.toThrow("redirect:/vendor/onboarding");

    expect(state.createSellerAccount).toHaveBeenCalledWith({
      name: "Amina Juma",
      email: "amina@example.com",
      phone: null,
      passwordHash: "hashed-password",
    });
    expect(state.userCreate).not.toHaveBeenCalled();
    expect(state.signIn).toHaveBeenCalledWith(
      "credentials",
      expect.objectContaining({ email: "amina@example.com", redirect: false }),
    );
    expect(state.createCourierAccount).not.toHaveBeenCalled();
  });

  it("keeps the seller account when the automatic session cannot open", async () => {
    state.signIn.mockRejectedValueOnce(new AuthError("Access denied"));

    await expect(
      signUpAction({ status: "idle" }, buildForm({ accountType: "SELLER", phone: "" }, {})),
    ).rejects.toThrow("redirect:/sign-in?created=1");

    expect(state.createSellerAccount).toHaveBeenCalledTimes(1);
  });

  it("reports a duplicate seller email without opening a session", async () => {
    state.createSellerAccount.mockRejectedValueOnce(duplicateEmailError());

    const result = await signUpAction(
      { status: "idle" },
      buildForm({ accountType: "SELLER", phone: "" }, {}),
    );

    expect(result).toEqual({ status: "error", message: "auth.errors.signUpFailed" });
    expect(state.signIn).not.toHaveBeenCalled();
  });
});
