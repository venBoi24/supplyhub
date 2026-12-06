// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: null as any,
  created: null as any,
  audit: [] as any[],
  notified: [] as any[],
  stored: [] as string[],
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: vi.fn(async () => state.actor),
  getPendingSignIn: vi.fn(async () => null),
}));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({
    locale: "en",
    dir: "ltr",
    t: (key: string) => key,
    formatDate: (value: Date) => String(value),
    formatTime: (value: Date) => String(value),
    formatNumber: (value: number) => String(value),
    formatCurrency: (value: number) => String(value),
  }),
}));

vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: vi.fn(async (input: any) => state.notified.push(input)),
  notifyAdmins: vi.fn(async (input: any) => state.notified.push(input)),
}));

vi.mock("@/server/storage/object-storage", () => ({
  getStorage: () => ({
    put: vi.fn(async (key: string) => state.stored.push(key)),
    delete: vi.fn(async () => undefined),
  }),
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    vendor: {
      findUnique: async ({ where }: any) => (where.id === VENDOR_ID ? { id: VENDOR_ID } : null),
      update: async () => ({}),
    },
    category: { findFirst: async () => ({ id: CATEGORY_ID }) },
    product: { findFirst: async () => null },
    $transaction: async (run: (tx: any) => Promise<any>) =>
      run({
        product: {
          create: async ({ data }: any) => {
            state.created = data;
            return { id: data.id };
          },
        },
        productImage: { create: async () => ({}) },
        inventoryMovement: { create: async () => ({}) },
        vendor: { update: async () => ({}) },
        auditLog: { create: async ({ data }: any) => state.audit.push(data) },
      }),
  }),
}));

import { saveProductAction } from "@/features/catalog/vendor-actions";
import { initialFormState } from "@/features/identity/form-state";

const VENDOR_ID = "11111111-1111-4111-8111-111111111111";
const CATEGORY_ID = "22222222-2222-4222-8222-222222222222";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x01]);

function actor(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-seller",
    name: "Seller",
    email: "seller@example.com",
    role: "VENDOR",
    status: "ACTIVE",
    vendor: { id: VENDOR_ID, status: "APPROVED", verificationStatus: "APPROVED" },
    ...overrides,
  };
}

function newProductForm(extra: Record<string, string> = {}) {
  const formData = new FormData();
  formData.set("name", "Handwoven basket");
  formData.set("slug", "handwoven-basket");
  formData.set("categoryId", CATEGORY_ID);
  formData.set("price", "25000");
  formData.set(
    "description",
    "A wide basket woven by hand from local grass, finished with a leather handle.",
  );
  formData.set("initialStock", "5");
  formData.set("image", new File([JPEG], "basket.jpg", { type: "image/jpeg" }));
  for (const [key, value] of Object.entries(extra)) formData.set(key, value);
  return formData;
}

beforeEach(() => {
  state.actor = null;
  state.created = null;
  state.audit = [];
  state.notified = [];
  state.stored = [];
});

describe("saveProductAction review queue", () => {
  it("holds a seller's new product for an administrator instead of publishing it", async () => {
    state.actor = actor();

    await expect(saveProductAction(initialFormState, newProductForm())).rejects.toThrow(
      /^redirect:\/vendor\/products\/.+submitted=1$/,
    );

    expect(state.created.status).toBe("PENDING_REVIEW");
    expect(state.created.publishedAt).toBeNull();
    expect(state.created.submittedAt).toBeInstanceOf(Date);
    expect(state.audit.some((row) => row.action === "PRODUCT_SUBMITTED")).toBe(true);
    expect(state.notified.map((row) => row.type)).toContain("product_submitted_for_review");
  });

  it("publishes straight away when an administrator saves on the seller's behalf", async () => {
    state.actor = actor({ id: "user-admin", role: "ADMIN" });

    const result = await saveProductAction(
      initialFormState,
      newProductForm({ adminVendorId: VENDOR_ID }),
    );

    expect(result.status).toBe("success");
    expect(state.created.status).toBe("PUBLISHED");
    expect(state.created.publishedAt).toBeInstanceOf(Date);
    expect(state.notified).toHaveLength(0);
  });

  it("refuses the mutation outright for a seller whose verification is still open", async () => {
    state.actor = actor({
      vendor: { id: VENDOR_ID, status: "APPROVED", verificationStatus: "SUBMITTED" },
    });

    await expect(saveProductAction(initialFormState, newProductForm())).rejects.toThrow(
      "redirect:/vendor/onboarding/verification",
    );

    expect(state.created).toBeNull();
    expect(state.stored).toHaveLength(0);
  });
});
