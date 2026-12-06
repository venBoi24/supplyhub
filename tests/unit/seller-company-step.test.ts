// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  tx: {} as any,
  audit: [] as any[],
  actor: null as any,
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({ t: (key: string) => key }),
}));

vi.mock("@/server/auth/session", () => ({ getSessionActor: async () => state.actor }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

vi.mock("@/server/audit/audit-log", () => ({
  recordAuditEvent: async (_client: unknown, input: any) => {
    state.audit.push(input);
  },
}));

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: () => true,
  getClientAddress: async () => "127.0.0.1",
}));

vi.mock("@/server/delivery/notifications", () => ({ notifyAdmins: async () => undefined }));

vi.mock("@/server/vendors/documents", () => ({
  OPTIONAL_SELLER_DOCUMENT_FIELDS: {},
  REQUIRED_SELLER_DOCUMENT_TYPES: [],
  prepareVendorDocument: vi.fn(),
  storePreparedVendorDocument: vi.fn(),
  deletePreparedVendorDocument: vi.fn(),
  SELLER_DOCUMENTS_TOTAL_MAX_BYTES: 20_000_000,
}));

import { saveCompanyStepAction } from "@/features/vendors/onboarding-actions";

const DEPARTMENT_ID = "6f1a2c34-0b0d-4a51-9cde-1b2f3a4c5d6e";
const COMPANY_NAME = "Kariakobo Textiles";

/** The row `createSellerAccount` writes at the account step: opened, nothing filled in. */
const registeredRow = {
  id: "vendor-1",
  ownerId: "seller-user-1",
  name: "Amina Juma",
  slug: "amina-juma",
  companyName: null,
  status: "ONBOARDING",
  verificationStatus: "PENDING",
  companyCompletedAt: null,
  shopCompletedAt: null,
  verificationSubmittedAt: null,
};

function buildForm() {
  const formData = new FormData();
  formData.set("companyName", COMPANY_NAME);
  formData.set("businessType", "Manufacturer");
  formData.set("businessDescription", "We weave and sell cotton fabric.");
  formData.set("additionalDetails", "");
  formData.append("departmentIds", DEPARTMENT_ID);
  return formData;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.actor = {
    id: "seller-user-1",
    name: "Amina Juma",
    email: "amina@example.com",
    role: "CUSTOMER",
    status: "ACTIVE",
    vendor: { id: "vendor-1", status: "ONBOARDING", verificationStatus: "PENDING" },
  };
  state.audit = [];

  const tx = {
    vendorDepartment: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    vendor: {
      create: vi.fn(),
      update: vi.fn(async ({ data }: any) => ({ id: "vendor-1", ...data })),
    },
  };

  state.db = {
    vendor: { findUnique: vi.fn(async () => registeredRow) },
    category: { count: vi.fn(async () => 1) },
    $transaction: vi.fn(async (callback: any) => callback(tx)),
  };
  state.tx = tx;
});

describe("company step for an account opened by seller registration", () => {
  it("fills the existing application instead of creating a second one", async () => {
    await expect(saveCompanyStepAction({ status: "idle" }, buildForm())).rejects.toThrow(
      "redirect:/vendor/onboarding/shop?saved=1",
    );

    expect(state.db.vendor.findUnique).toHaveBeenCalledWith({
      where: { ownerId: "seller-user-1" },
      select: expect.any(Object),
    });
    expect(state.tx.vendor.create).not.toHaveBeenCalled();

    const data = state.tx.vendor.update.mock.calls[0][0].data;
    expect(data.companyName).toBe(COMPANY_NAME);
    expect(data.companyCompletedAt).toBeInstanceOf(Date);
    // The studio display name follows the company until the shop step owns it.
    expect(data.name).toBe(COMPANY_NAME);
    expect(data.intendedCategories).toEqual([DEPARTMENT_ID]);
  });

  it("leaves a drafted shop name as the studio title", async () => {
    // Step three has already typed a shop name into `vendors.name` through the auto-save channel.
    // Going back to step two and pressing Continue must not pull that title out from under it.
    state.db.vendor.findUnique.mockResolvedValueOnce({
      ...registeredRow,
      name: "Zawadi Basket Studio",
      companyName: "Earlier company name",
    });

    await expect(saveCompanyStepAction({ status: "idle" }, buildForm())).rejects.toThrow(
      "redirect:/vendor/onboarding/shop?saved=1",
    );

    const data = state.tx.vendor.update.mock.calls[0][0].data;
    expect(data.companyName).toBe(COMPANY_NAME);
    expect(data).not.toHaveProperty("name");
  });

  it("asks what the business type is when Other has no words behind it", async () => {
    const formData = new FormData();
    formData.set("companyName", COMPANY_NAME);
    formData.set("businessType", "Other");
    formData.set("businessTypeOther", "");
    formData.set("businessDescription", "We weave and sell cotton fabric.");
    formData.append("departmentIds", DEPARTMENT_ID);

    const result = await saveCompanyStepAction({ status: "idle" }, formData);

    // Without the free text the column would store the bare word "Other", which tells an
    // administrator nothing about the business.
    expect(result.status).toBe("error");
    expect(result.fieldErrors).toEqual({ businessTypeOther: "validation.specifyBusinessType" });
    expect(state.tx.vendor.update).not.toHaveBeenCalled();
  });

  it("refuses the step once an administrator has moved the shop out of onboarding", async () => {
    state.db.vendor.findUnique.mockResolvedValueOnce({
      ...registeredRow,
      status: "PENDING",
    });

    const result = await saveCompanyStepAction({ status: "idle" }, buildForm());

    expect(result).toEqual({ status: "error", message: "studio.onboarding.errors.stepClosed" });
    expect(state.tx.vendor.update).not.toHaveBeenCalled();
  });
});
