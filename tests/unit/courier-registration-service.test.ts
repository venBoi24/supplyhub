// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  audit: [] as any[],
  notifications: [] as any[],
  adminNotifications: [] as any[],
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: async (input: any) => {
    state.notifications.push(input);
  },
  notifyMany: async (inputs: any[]) => {
    for (const input of inputs) state.notifications.push(input);
  },
  notifyAdmins: async (input: any) => {
    state.adminNotifications.push(input);
  },
}));

vi.mock("@/server/audit/audit-log", () => ({
  recordAuditEvent: async (_client: unknown, input: any) => {
    state.audit.push(input);
  },
}));

import {
  createCourierAccount,
  resubmitCourierApplication,
  reviewCourierApplication,
  setCourierAvailability,
  submitCourierApplication,
} from "@/server/delivery/couriers";

function makeDb() {
  const db: any = {
    user: {
      create: vi.fn(async ({ data }: any) => ({ id: data.id })),
      update: vi.fn(async ({ data }: any) => ({ id: "courier-user-1", ...data })),
    },
    courierProfile: {
      create: vi.fn(async ({ data }: any) => ({ id: "courier-1", ...data })),
      findUnique: vi.fn(async () => state.db.profile),
      update: vi.fn(async ({ data }: any) => ({ id: "courier-1", ...data })),
    },
    courierApplication: {
      create: vi.fn(async ({ data }: any) => ({ id: "application-1", ...data })),
      findUnique: vi.fn(async () => state.db.application),
      findFirst: vi.fn(async () => state.db.application),
      update: vi.fn(async ({ data }: any) => ({ id: "application-1", ...data })),
    },
    deliveryVehicle: {
      create: vi.fn(async ({ data }: any) => ({ id: "vehicle-1", ...data })),
    },
    courierDocument: {
      createMany: vi.fn(async ({ data }: any) => ({ count: data.length })),
    },
    $transaction: vi.fn(async (callback: any) => callback(db)),
  };

  return db;
}

const input = {
  userId: "user-1",
  applicationId: "application-1",
  name: "Amina Juma",
  email: "amina@example.com",
  phone: "+255754123456",
  passwordHash: "hashed-password",
  legalName: "Amina Juma",
  dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
  residentialAddress: "12 Market Street",
  region: "Dar es Salaam",
  district: "Kinondoni",
  experienceNote: "Five years of courier work",
  vehicle: {
    type: "MOTORCYCLE" as const,
    make: "Honda",
    model: "CG 125",
    plateNumber: "ABC 123",
    countryCode: "TZ",
  },
  documents: [
    {
      type: "NATIONAL_ID" as const,
      storageKey:
        "courier-documents/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf",
      contentType: "application/pdf",
      byteSize: 20,
      contentHash: "a".repeat(64),
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    },
  ],
};

beforeEach(() => {
  state.audit = [];
  state.notifications = [];
  state.adminNotifications = [];
  state.db = makeDb();
});

describe("createCourierAccount", () => {
  it("creates a pending application, profile, vehicle and private documents transactionally", async () => {
    const result = await createCourierAccount(input);

    expect(result).toEqual({
      userId: "user-1",
      courierId: "courier-1",
      applicationId: "application-1",
    });

    expect(state.db.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: "user-1",
          email: "amina@example.com",
          role: "COURIER",
        }),
      }),
    );

    const profileData = state.db.courierProfile.create.mock.calls[0][0].data;
    expect(profileData).toMatchObject({
      userId: "user-1",
      legalName: "Amina Juma",
      residentialAddress: "12 Market Street",
      region: "Dar es Salaam",
      district: "Kinondoni",
      status: "PENDING",
      availability: "OFFLINE",
      vendorId: null,
    });
    expect(profileData).not.toHaveProperty("approvedAt");
    expect(profileData).not.toHaveProperty("suspendedAt");

    const applicationData = state.db.courierApplication.create.mock.calls[0][0].data;
    expect(applicationData).toMatchObject({
      id: "application-1",
      courierId: "courier-1",
      status: "PENDING_REVIEW",
      resubmissionCount: 0,
    });
    expect(applicationData.submittedAt).toBeInstanceOf(Date);
    expect(applicationData).not.toHaveProperty("reviewedById");

    expect(state.db.deliveryVehicle.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          courierId: "courier-1",
          type: "MOTORCYCLE",
          plateNumber: "ABC 123",
          countryCode: "TZ",
          active: true,
        }),
      }),
    );

    const documents = state.db.courierDocument.createMany.mock.calls[0][0].data;
    expect(documents).toEqual([
      expect.objectContaining({
        courierApplicationId: "application-1",
        companyId: null,
        type: "NATIONAL_ID",
        status: "PENDING",
      }),
    ]);

    expect(state.audit).toEqual([
      expect.objectContaining({
        actorId: "user-1",
        action: "COURIER_APPLICATION_SUBMITTED",
        targetType: "courier",
        targetId: "courier-1",
        metadata: expect.objectContaining({
          applicationId: "application-1",
          source: "sign_up",
          documentCount: 1,
        }),
      }),
    ]);

    expect(state.adminNotifications).toEqual([
      expect.objectContaining({
        type: "courier_application_needs_review",
        titleKey: "delivery.notifications.courierApplicationNeedsReview.title",
        bodyKey: "delivery.notifications.courierApplicationNeedsReview.body",
        data: { applicationId: "application-1", courierId: "courier-1" },
      }),
    ]);

    // The admin alert is deduped on the same instant the application was stamped,
    // so a genuine later submission reaches reviewers again.
    expect(state.adminNotifications[0]?.dedupeKey).toBe(
      `courier-application:application-1:needs-review:${applicationData.submittedAt.getTime()}`,
    );
  });

  it("does not alert administrators when the account transaction fails", async () => {
    state.db.user.create.mockRejectedValueOnce(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );

    await expect(createCourierAccount(input)).rejects.toThrow("Unique constraint failed");
    expect(state.adminNotifications).toEqual([]);
  });

  it("addresses private documents with the application id that is actually persisted", async () => {
    const applicationId = "3f2a6c1d-9b4e-4f7a-a1c2-8d5e6f708192";
    const documentId = "7b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";

    await createCourierAccount({
      ...input,
      applicationId,
      documents: [
        {
          type: "NATIONAL_ID" as const,
          storageKey: `courier-documents/${applicationId}/${documentId}.pdf`,
          contentType: "application/pdf" as const,
          byteSize: 20,
          contentHash: "b".repeat(64),
          bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        },
      ],
    });

    const persistedApplicationId = state.db.courierApplication.create.mock.calls[0][0].data.id;
    const storedKey = state.db.courierDocument.createMany.mock.calls[0][0].data[0]
      .storageKey as string;

    expect(persistedApplicationId).toBe(applicationId);
    expect(storedKey.split("/")[1]).toBe(persistedApplicationId);
  });

  it("stops before creating a profile when the user email is already registered", async () => {
    state.db.user.create.mockRejectedValueOnce(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );

    await expect(createCourierAccount(input)).rejects.toThrow("Unique constraint failed");

    expect(state.db.courierProfile.create).not.toHaveBeenCalled();
    expect(state.db.courierApplication.create).not.toHaveBeenCalled();
    expect(state.audit).toHaveLength(0);
  });
});

describe("courier application review", () => {
  const approvedDocuments = [
    { type: "NATIONAL_ID", status: "APPROVED" },
    { type: "SELFIE", status: "APPROVED" },
    { type: "DRIVING_LICENCE", status: "APPROVED" },
    { type: "VEHICLE_REGISTRATION", status: "APPROVED" },
  ];

  beforeEach(() => {
    state.db.profile = {
      id: "courier-1",
      userId: "courier-user-1",
      status: "PENDING",
      approvedAt: null,
    };
    state.db.application = {
      id: "application-1",
      courierId: "courier-1",
      status: "PENDING_REVIEW",
      courier: { userId: "courier-user-1", vehicles: [{ type: "MOTORCYCLE" }] },
      documents: approvedDocuments.map((document) => ({ ...document })),
      reviewNote: null,
      rejectionReason: null,
    };
  });

  it("prevents a courier from approving their own application", async () => {
    const result = await reviewCourierApplication("application-1", "courier-user-1", "APPROVED");

    expect(result).toEqual({ ok: false, error: "self_approval_forbidden" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
    expect(state.db.courierApplication.update).not.toHaveBeenCalled();
    expect(state.db.courierProfile.update).not.toHaveBeenCalled();
    expect(state.notifications).toEqual([]);
    expect(state.adminNotifications).toEqual([]);
  });

  it("lets a different administrator approve the application", async () => {
    const result = await reviewCourierApplication(
      "application-1",
      "admin-user-1",
      "APPROVED",
      undefined,
      { confirmed: true },
    );

    expect(result).toEqual({ ok: true });
    expect(state.db.courierApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "APPROVED",
          reviewedById: "admin-user-1",
        }),
      }),
    );
    expect(state.db.courierProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "APPROVED" }),
      }),
    );
    expect(state.audit[0]).toMatchObject({ action: "COURIER_APPROVED" });
  });

  it.each([
    ["APPROVED", "courierApplicationApproved"],
    ["REJECTED", "courierApplicationRejected"],
    ["SUSPENDED", "courierApplicationSuspended"],
    ["RESUBMISSION_REQUIRED", "courierApplicationResubmissionRequired"],
  ] as const)("notifies the courier in words when the decision is %s", async (decision, key) => {
    await reviewCourierApplication("application-1", "admin-user-1", decision, "reviewer words", {
      confirmed: true,
    });

    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]).toMatchObject({
      userId: "courier-user-1",
      type: `courier_application_${decision.toLowerCase()}`,
      titleKey: `delivery.notifications.${key}.title`,
      bodyKey: `delivery.notifications.${key}.body`,
      data: { applicationId: "application-1", note: "reviewer words" },
    });
    expect(state.notifications[0]?.dedupeKey).toMatch(
      new RegExp(`^courier-application:application-1:${decision}:\\d+$`),
    );
  });

  it("keeps a later decision audible instead of deduping it away", async () => {
    await reviewCourierApplication("application-1", "admin-user-1", "APPROVED", undefined, {
      confirmed: true,
    });
    await reviewCourierApplication("application-1", "admin-user-1", "SUSPENDED", "abuse report");

    // A dedupe key scoped only to the application would drop the second alert,
    // so the decision is part of the key.
    expect(state.notifications).toHaveLength(2);
    expect(state.notifications[0]?.type).toBe("courier_application_approved");
    expect(state.notifications[1]?.type).toBe("courier_application_suspended");
    expect(state.notifications[1]?.data).toEqual({
      applicationId: "application-1",
      note: "abuse report",
    });
  });

  it("refuses to approve while the National ID is absent", async () => {
    state.db.application.documents = state.db.application.documents.filter(
      (document: any) => document.type !== "NATIONAL_ID",
    );

    const result = await reviewCourierApplication("application-1", "admin-user-1", "APPROVED");

    expect(result).toMatchObject({
      ok: false,
      error: "approval_documents_not_approved",
      blocking: [
        expect.objectContaining({ type: "NATIONAL_ID", outcome: "MISSING", status: null }),
      ],
    });
    expect(state.db.$transaction).not.toHaveBeenCalled();
    expect(state.db.courierProfile.update).not.toHaveBeenCalled();
    expect(state.notifications).toEqual([]);
    expect(state.adminNotifications).toEqual([]);
  });

  it.each([
    ["PENDING", "PENDING"],
    ["REJECTED", "REJECTED"],
    ["EXPIRED", "EXPIRED"],
    ["RESUBMISSION_REQUIRED", "RESUBMISSION_REQUIRED"],
  ] as const)("refuses to approve while the National ID is %s", async (status, outcome) => {
    state.db.application.documents = [
      { type: "NATIONAL_ID", status },
      { type: "SELFIE", status: "APPROVED" },
      { type: "DRIVING_LICENCE", status: "APPROVED" },
      { type: "VEHICLE_REGISTRATION", status: "APPROVED" },
    ];

    const result = await reviewCourierApplication("application-1", "admin-user-1", "APPROVED");

    expect(result).toMatchObject({
      ok: false,
      error: "approval_documents_not_approved",
      blocking: [expect.objectContaining({ type: "NATIONAL_ID", outcome })],
    });
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });

  it.each(["REJECTED", "RESUBMISSION_REQUIRED", "SUSPENDED"] as const)(
    "still allows %s while the National ID is unreviewed",
    async (decision) => {
      state.db.application.documents = [{ type: "NATIONAL_ID", status: "PENDING" }];

      const result = await reviewCourierApplication(
        "application-1",
        "admin-user-1",
        decision,
        "identity file unreadable",
      );

      expect(result).toEqual({ ok: true });
      expect(state.db.courierApplication.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: decision }) }),
      );
    },
  );

  it.each(["PENDING", "REJECTED", "RESUBMISSION_REQUIRED"] as const)(
    "refuses to approve while the selfie on file is %s",
    async (status) => {
      state.db.application.documents = state.db.application.documents.map((document: any) =>
        document.type === "SELFIE" ? { ...document, status } : document,
      );

      const result = await reviewCourierApplication("application-1", "admin-user-1", "APPROVED");

      expect(result).toMatchObject({
        ok: false,
        error: "approval_documents_not_approved",
        blocking: [expect.objectContaining({ type: "SELFIE", outcome: status })],
      });
      expect(state.db.$transaction).not.toHaveBeenCalled();
      expect(state.notifications).toEqual([]);
    },
  );

  it("refuses to approve when no selfie was ever captured", async () => {
    state.db.application.documents = state.db.application.documents.filter(
      (document: any) => document.type !== "SELFIE",
    );

    const result = await reviewCourierApplication("application-1", "admin-user-1", "APPROVED");

    expect(result).toMatchObject({
      ok: false,
      error: "approval_documents_not_approved",
      blocking: [expect.objectContaining({ type: "SELFIE", outcome: "MISSING", status: null })],
    });
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });

  it("lets the administrator decide when the selfie was explicitly deferred", async () => {
    state.db.application.courier.verificationSkippedAt = new Date("2026-12-13T09:00:00.000Z");
    state.db.application.documents = state.db.application.documents.filter(
      (document: any) => document.type !== "SELFIE",
    );

    const result = await reviewCourierApplication(
      "application-1",
      "admin-user-1",
      "APPROVED",
      undefined,
      { confirmed: true },
    );

    // The deferral was recorded by the applicant and audited; the slot reports SKIPPED, and the
    // administrator still makes the decision — this is not an automatic approval.
    expect(result).toEqual({ ok: true });
    expect(state.db.courierProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "APPROVED" }) }),
    );
  });

  it("still refuses a deferred-selfie application whose other captures are unapproved", async () => {
    state.db.application.courier.verificationSkippedAt = new Date("2026-12-13T09:00:00.000Z");
    state.db.application.documents = [
      { type: "NATIONAL_ID", status: "APPROVED" },
      { type: "DRIVING_LICENCE", status: "PENDING" },
      { type: "VEHICLE_REGISTRATION", status: "APPROVED" },
    ];

    const result = await reviewCourierApplication("application-1", "admin-user-1", "APPROVED");

    expect(result).toMatchObject({ ok: false, error: "approval_documents_not_approved" });
    expect((result as { blocking?: unknown }).blocking).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "DRIVING_LICENCE", outcome: "PENDING" }),
      ]),
    );
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });

  it("does not demand a licence from a cyclist", async () => {
    state.db.application.courier.vehicles = [{ type: "BICYCLE" }];
    state.db.application.documents = [
      { type: "NATIONAL_ID", status: "APPROVED" },
      { type: "SELFIE", status: "APPROVED" },
    ];

    const result = await reviewCourierApplication(
      "application-1",
      "admin-user-1",
      "APPROVED",
      undefined,
      { confirmed: true },
    );

    expect(result).toEqual({ ok: true });
  });

  it("demands licence and registration from a motorised vehicle", async () => {
    state.db.application.documents = [
      { type: "NATIONAL_ID", status: "APPROVED" },
      { type: "SELFIE", status: "APPROVED" },
    ];

    const result = await reviewCourierApplication("application-1", "admin-user-1", "APPROVED");

    expect(result).toMatchObject({
      ok: false,
      blocking: [
        expect.objectContaining({ type: "DRIVING_LICENCE", outcome: "MISSING" }),
        expect.objectContaining({ type: "VEHICLE_REGISTRATION", outcome: "MISSING" }),
      ],
    });
  });

  it("accepts an approved replacement over an older rejected copy", async () => {
    state.db.application.documents = [
      { type: "NATIONAL_ID", status: "REJECTED" },
      { type: "NATIONAL_ID", status: "APPROVED" },
      { type: "SELFIE", status: "REJECTED" },
      { type: "SELFIE", status: "APPROVED" },
      { type: "DRIVING_LICENCE", status: "PENDING" },
      { type: "DRIVING_LICENCE", status: "APPROVED" },
      { type: "VEHICLE_REGISTRATION", status: "APPROVED" },
    ];

    const result = await reviewCourierApplication(
      "application-1",
      "admin-user-1",
      "APPROVED",
      undefined,
      { confirmed: true },
    );

    expect(result).toEqual({ ok: true });
  });
});

describe("courier resubmission", () => {
  beforeEach(() => {
    state.db.profile = {
      id: "courier-1",
      userId: "courier-user-1",
      status: "REJECTED",
    };
    state.db.application = {
      id: "application-1",
      courierId: "courier-1",
      status: "REJECTED",
      reviewNote: "National ID was unreadable.",
      rejectionReason: "National ID was unreadable.",
    };
  });

  it("reopens a rejected application for review without approving it", async () => {
    const result = await resubmitCourierApplication("courier-1", "courier-user-1");

    expect(result).toEqual({ ok: true });
    expect(state.db.courierApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "PENDING_REVIEW",
          resubmissionCount: { increment: 1 },
          reviewedById: null,
          rejectionReason: null,
        }),
      }),
    );
    expect(state.db.courierProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "PENDING" } }),
    );
    expect(state.audit[0]).toMatchObject({
      action: "COURIER_APPLICATION_SUBMITTED",
      metadata: expect.objectContaining({ source: "resubmission" }),
    });
    expect(state.notifications).toEqual([
      expect.objectContaining({
        userId: "courier-user-1",
        type: "courier_application_resubmitted",
        titleKey: "delivery.notifications.courierApplicationResubmitted.title",
        bodyKey: "delivery.notifications.courierApplicationResubmitted.body",
        data: { applicationId: "application-1" },
      }),
    ]);
    expect(state.adminNotifications).toEqual([
      expect.objectContaining({
        type: "courier_application_needs_review",
        data: { applicationId: "application-1", courierId: "courier-1" },
      }),
    ]);
  });

  it("does not notify anyone when resubmission is refused", async () => {
    state.db.application.status = "PENDING_REVIEW";

    await resubmitCourierApplication("courier-1", "courier-user-1");

    expect(state.notifications).toEqual([]);
    expect(state.adminNotifications).toEqual([]);
  });

  it("rejects resubmission by a different user", async () => {
    const result = await resubmitCourierApplication("courier-1", "someone-else");

    expect(result).toEqual({ ok: false, error: "forbidden" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects resubmission unless the application is rejected or needs changes", async () => {
    state.db.application.status = "PENDING_REVIEW";

    const result = await resubmitCourierApplication("courier-1", "courier-user-1");

    expect(result).toEqual({ ok: false, error: "invalid_state" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });
});

const submission = { actorId: "courier-user-1", locale: "en", affirmed: true };

describe("courier draft submission", () => {
  it("alerts administrators when a drafted application is submitted", async () => {
    state.db.application = { id: "application-9", courierId: "courier-1", status: "DRAFT" };
    state.db.profile = { id: "courier-1", userId: "courier-user-1", vendorId: null };

    const result = await submitCourierApplication("courier-1", submission);

    expect(result).toEqual({ ok: true });
    expect(state.adminNotifications).toEqual([
      expect.objectContaining({
        type: "courier_application_needs_review",
        data: { applicationId: "application-9", courierId: "courier-1" },
      }),
    ]);
  });

  it("hands in the application and grants the role in one write", async () => {
    state.db.application = { id: "application-9", courierId: "courier-1", status: "DRAFT" };
    state.db.profile = { id: "courier-1", userId: "courier-user-1", vendorId: null };

    await submitCourierApplication("courier-1", submission);

    // Split across two requests, either half could land without the other: a courier role whose
    // application is still a draft, or a queued application belonging to a customer.
    expect(state.db.$transaction).toHaveBeenCalledTimes(1);
    expect(state.db.courierApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "application-9", status: "DRAFT" },
        data: expect.objectContaining({ status: "PENDING_REVIEW" }),
      }),
    );
    expect(state.db.user.update).toHaveBeenCalledWith({
      where: { id: "courier-user-1" },
      data: { role: "COURIER" },
    });
  });

  it("writes nothing for an applicant who does not own the profile", async () => {
    state.db.application = { id: "application-9", courierId: "courier-1", status: "DRAFT" };
    state.db.profile = { id: "courier-1", userId: "courier-user-1", vendorId: null };

    await expect(
      submitCourierApplication("courier-1", { ...submission, actorId: "someone-else" }),
    ).resolves.toEqual({ ok: false, error: "no_application" });
    expect(state.db.courierApplication.update).not.toHaveBeenCalled();
    expect(state.db.user.update).not.toHaveBeenCalled();
    expect(state.adminNotifications).toEqual([]);
  });

  it("alerts nobody when the courier has no application to submit", async () => {
    state.db.application = null;
    state.db.profile = { id: "courier-1", userId: "courier-user-1", vendorId: null };

    await expect(submitCourierApplication("courier-1", submission)).resolves.toEqual({
      ok: false,
      error: "no_application",
    });
    expect(state.adminNotifications).toEqual([]);
  });

  it("refuses a second submission instead of overwriting the review state", async () => {
    state.db.application = {
      id: "application-9",
      courierId: "courier-1",
      status: "PENDING_REVIEW",
    };
    state.db.profile = { id: "courier-1", userId: "courier-user-1", vendorId: null };

    const result = await submitCourierApplication("courier-1", submission);

    expect(result).toEqual({ ok: false, error: "already_submitted" });
    expect(state.db.courierApplication.update).not.toHaveBeenCalled();
    expect(state.db.user.update).not.toHaveBeenCalled();
    expect(state.audit).toEqual([]);
    expect(state.adminNotifications).toEqual([]);
  });

  it("treats a concurrent submit that lost the race as already submitted", async () => {
    state.db.application = { id: "application-9", courierId: "courier-1", status: "DRAFT" };
    state.db.profile = { id: "courier-1", userId: "courier-user-1", vendorId: null };
    state.db.courierApplication.update.mockRejectedValueOnce(
      Object.assign(new Error("Record not found"), { code: "P2025" }),
    );

    await expect(submitCourierApplication("courier-1", submission)).resolves.toEqual({
      ok: false,
      error: "already_submitted",
    });
    expect(state.adminNotifications).toEqual([]);
  });

  it("records the submission with the previous status and timestamp in the audit trail", async () => {
    state.db.application = { id: "application-9", courierId: "courier-1", status: "DRAFT" };
    state.db.profile = { id: "courier-1", userId: "courier-user-1", vendorId: null };

    await submitCourierApplication("courier-1", submission);

    expect(state.audit).toEqual([
      expect.objectContaining({
        actorId: "courier-user-1",
        action: "COURIER_APPLICATION_SUBMITTED",
        targetType: "courier",
        targetId: "courier-1",
        metadata: expect.objectContaining({
          applicationId: "application-9",
          source: "onboarding",
          previousStatus: "DRAFT",
          submittedAt: expect.any(String),
        }),
      }),
    ]);
  });
});

describe("courier application review guards", () => {
  const readyApplication = () => ({
    id: "application-1",
    courierId: "courier-1",
    status: "PENDING_REVIEW",
    courier: { userId: "courier-user-1", vehicles: [{ type: "BICYCLE" }] },
    documents: [
      { type: "NATIONAL_ID", status: "APPROVED" },
      { type: "SELFIE", status: "APPROVED" },
    ],
    reviewNote: null,
    rejectionReason: null,
  });

  beforeEach(() => {
    state.db.application = readyApplication();
    state.db.profile = { id: "courier-1", userId: "courier-user-1", status: "PENDING" };
  });

  it("refuses any decision on an application the driver never submitted", async () => {
    state.db.application.status = "DRAFT";

    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "APPROVED", undefined, {
        confirmed: true,
      }),
    ).resolves.toEqual({ ok: false, error: "application_not_submitted" });
    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "REJECTED", "Bad file"),
    ).resolves.toEqual({ ok: false, error: "application_not_submitted" });
    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "RESUBMISSION_REQUIRED", "Fix"),
    ).resolves.toEqual({ ok: false, error: "application_not_submitted" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
    expect(state.notifications).toEqual([]);
  });

  it("refuses to approve an application that is already approved", async () => {
    state.db.application.status = "APPROVED";

    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "APPROVED", undefined, {
        confirmed: true,
      }),
    ).resolves.toEqual({ ok: false, error: "already_approved" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
    expect(state.notifications).toEqual([]);
  });

  it("refuses transitions that do not start from a reviewable state", async () => {
    state.db.application.status = "APPROVED";

    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "REJECTED", "Late change"),
    ).resolves.toEqual({ ok: false, error: "invalid_state" });

    state.db.application.status = "REJECTED";
    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "SUSPENDED", "Late"),
    ).resolves.toEqual({ ok: false, error: "invalid_state" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });

  it("still suspends an approved courier", async () => {
    state.db.application.status = "APPROVED";

    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "SUSPENDED", "Abuse report"),
    ).resolves.toEqual({ ok: true });
    expect(state.db.courierApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "application-1", status: "APPROVED" },
        data: expect.objectContaining({ status: "SUSPENDED" }),
      }),
    );
  });

  it("requires explicit confirmation before approving", async () => {
    const result = await reviewCourierApplication("application-1", "admin-user-1", "APPROVED");

    expect(result).toEqual({ ok: false, error: "approval_confirmation_required" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
    expect(state.db.courierProfile.update).not.toHaveBeenCalled();
    expect(state.notifications).toEqual([]);
  });

  it("refuses to approve an independent courier who has no active vehicle", async () => {
    state.db.application.courier.vehicles = [];

    const result = await reviewCourierApplication(
      "application-1",
      "admin-user-1",
      "APPROVED",
      undefined,
      { confirmed: true },
    );

    expect(result).toEqual({ ok: false, error: "vehicle_required" });
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });

  it("treats a concurrent decision that lost the race as an invalid state", async () => {
    state.db.courierApplication.update.mockRejectedValueOnce(
      Object.assign(new Error("Record not found"), { code: "P2025" }),
    );

    await expect(
      reviewCourierApplication("application-1", "admin-user-1", "APPROVED", undefined, {
        confirmed: true,
      }),
    ).resolves.toEqual({ ok: false, error: "invalid_state" });
    expect(state.notifications).toEqual([]);
  });
});

describe("courier availability", () => {
  it.each(["PENDING", "REJECTED", "SUSPENDED"] as const)(
    "does not let a %s courier go online",
    async (status) => {
      state.db.profile = { id: "courier-1", userId: "courier-user-1", status };

      const result = await setCourierAvailability("courier-1", "courier-user-1", "ONLINE");

      expect(result).toEqual({ ok: false, error: "not_approved" });
      expect(state.db.courierProfile.update).not.toHaveBeenCalled();
    },
  );

  it("lets an approved courier change availability", async () => {
    state.db.profile = { id: "courier-1", userId: "courier-user-1", status: "APPROVED" };

    const result = await setCourierAvailability("courier-1", "courier-user-1", "ONLINE");

    expect(result).toEqual({ ok: true });
    expect(state.db.courierProfile.update).toHaveBeenCalledWith({
      where: { id: "courier-1" },
      data: { availability: "ONLINE" },
    });
  });
});
