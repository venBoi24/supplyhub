// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

interface FakeRow extends Record<string, unknown> {
  id: string;
  ownerId: string;
}

const state = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  intendedCategories: [] as string[],
  activeCategoryCount: 0,
  updates: [] as { where: Record<string, unknown>; data: Record<string, unknown> }[],
  departmentReplacements: [] as unknown[],
  wroteInsideTransaction: false,
  updateCount: 1,
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    vendor: {
      // The application row is read by owner, the stored departments by id.
      findUnique: async ({ where }: { where: Record<string, unknown> }) =>
        "ownerId" in where ? state.row : { intendedCategories: state.intendedCategories },
      updateMany: async (input: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        state.updates.push(input);
        return { count: state.updateCount };
      },
    },
    category: { count: async () => state.activeCategoryCount },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        vendorDepartment: {
          deleteMany: async (input: unknown) => ({
            count: state.departmentReplacements.push(input),
          }),
          createMany: async (input: unknown) => ({
            count: state.departmentReplacements.push(input),
          }),
        },
        vendor: {
          updateMany: async (input: {
            where: Record<string, unknown>;
            data: Record<string, unknown>;
          }) => {
            state.wroteInsideTransaction = true;
            state.updates.push(input);
            return { count: state.updateCount };
          },
        },
      }),
  }),
}));

import { applyOnboardingDraft } from "@/server/vendors/drafts";

const translate = (key: string) => key;
const CATEGORY = "0f9f2b2a-6d6b-4a37-9d1a-0f3b1c2d3e4f";

const onboardingRow: FakeRow = {
  id: "vendor-1",
  ownerId: "seller-1",
  name: "Amina Juma",
  slug: "amina-juma",
  companyName: null,
  status: "ONBOARDING",
  verificationStatus: "PENDING",
  companyCompletedAt: null,
  shopCompletedAt: null,
  verificationSubmittedAt: null,
};

function draft(values: Record<string, unknown>, step: "company" | "shop" = "company") {
  return applyOnboardingDraft({ actorId: "seller-1", step, values, t: translate });
}

/** Step three only opens once step two is complete, so a shop draft needs that row. */
function shopIsOpen() {
  state.row = {
    ...onboardingRow,
    companyName: "Amina Foods",
    companyCompletedAt: new Date("2026-12-01T09:00:00.000Z"),
  };
}

function savedData() {
  expect(state.updates).toHaveLength(1);
  return state.updates[0]?.data ?? {};
}

beforeEach(() => {
  vi.clearAllMocks();
  state.row = { ...onboardingRow };
  state.intendedCategories = [];
  state.activeCategoryCount = 1;
  state.updates = [];
  state.departmentReplacements = [];
  state.wroteInsideTransaction = false;
  state.updateCount = 1;
});

describe("onboarding draft writes", () => {
  it("stores the text that was typed, and nothing that was not", async () => {
    const outcome = await draft({
      companyName: "Amina Foods",
      businessDescription: "We dry, pack and deliver fish.",
      additionalDetails: "",
      businessType: "",
    });

    expect(outcome.ok).toBe(true);
    expect(state.wroteInsideTransaction).toBe(true);
    expect(savedData()).toEqual({
      companyName: "Amina Foods",
      businessDescription: "We dry, pack and deliver fish.",
    });
  });

  it("never completes or advances the step", async () => {
    await draft({ companyName: "Amina Foods" });
    await draft({ shopName: "Amina Foods Live", shopDescription: "x".repeat(30) }, "shop");

    for (const update of state.updates) {
      expect(update.data).not.toHaveProperty("companyCompletedAt");
      expect(update.data).not.toHaveProperty("shopCompletedAt");
      expect(update.data).not.toHaveProperty("verificationSubmittedAt");
      expect(update.data).not.toHaveProperty("status");
      expect(update.data).not.toHaveProperty("verificationStatus");
    }
  });

  it("scopes the write to the caller's own application", async () => {
    await draft({ companyName: "Amina Foods" });

    expect(state.updates[0]?.where).toEqual({ id: "vendor-1", ownerId: "seller-1" });
  });

  it("treats a blank field as no change rather than a delete", async () => {
    const outcome = await draft({
      companyName: "   ",
      businessDescription: "",
      additionalDetails: "",
      departmentIds: [],
    });

    expect(outcome).toMatchObject({ ok: true, changed: [] });
    expect(state.updates).toHaveLength(0);
    expect(state.departmentReplacements).toHaveLength(0);
  });

  it("ignores keys the step does not own", async () => {
    await draft({ companyName: "Amina Foods", role: "ADMIN", ownerId: "someone-else" });

    expect(savedData()).toEqual({ companyName: "Amina Foods" });
  });

  it("refuses an over-long value and names the field", async () => {
    const outcome = await draft({ companyName: "n".repeat(120) });

    expect(outcome).toEqual({
      ok: false,
      reason: "invalid",
      fieldErrors: { companyName: "validation.maxCharacters" },
    });
    expect(state.updates).toHaveLength(0);
  });

  it("rewrites departments only when the selection changed", async () => {
    const outcome = await draft({ departmentIds: [CATEGORY] });

    expect(outcome.ok).toBe(true);
    expect(state.departmentReplacements).toHaveLength(2);
    expect(savedData().intendedCategories).toEqual([CATEGORY]);

    state.intendedCategories = [CATEGORY];
    state.updates = [];
    state.departmentReplacements = [];

    await expect(draft({ departmentIds: [CATEGORY] })).resolves.toMatchObject({
      ok: true,
      changed: [],
    });
    expect(state.departmentReplacements).toHaveLength(0);
    expect(state.updates).toHaveLength(0);
  });

  it("leaves stored departments alone when the keystroke did not touch them", async () => {
    // A seller who edits the company name while a selection is on screen sends no `departmentIds`
    // at all until that field changes. Deleting the rows then would empty a saved profile because
    // of an unrelated keystroke.
    state.intendedCategories = [CATEGORY];

    const outcome = await draft({ companyName: "Amina Foods" });

    expect(outcome).toMatchObject({ ok: true, changed: ["companyName"] });
    expect(state.departmentReplacements).toHaveLength(0);
    expect(savedData()).toEqual({ companyName: "Amina Foods" });
  });

  it("refuses a department that is not an open category", async () => {
    state.activeCategoryCount = 0;

    await expect(draft({ departmentIds: [CATEGORY] })).resolves.toEqual({
      ok: false,
      reason: "invalid",
      fieldErrors: { departmentIds: "studio.errors.departmentsInactive" },
    });
    expect(state.updates).toHaveLength(0);
  });

  it("refuses a department id that is not an id", async () => {
    await expect(draft({ departmentIds: ["drop-me"] })).resolves.toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(state.updates).toHaveLength(0);
  });

  it("titles the studio from a shop name and keeps the handle out of drafts", async () => {
    shopIsOpen();
    await draft({ shopName: "Amina Foods", shopSlug: "amina", shopPhone: "0754 123 456" }, "shop");

    expect(savedData()).toEqual({ name: "Amina Foods", contactPhone: "0754 123 456" });
  });

  it("stores the address in both columns the marketplace reads", async () => {
    shopIsOpen();
    await draft({ address: "Mikocheni, Arusha Road" }, "shop");

    expect(savedData()).toEqual({
      address: "Mikocheni, Arusha Road",
      location: "Mikocheni, Arusha Road",
    });
  });

  it("stores coordinates only as a pair from one map drop", async () => {
    shopIsOpen();
    await draft({ latitude: "-6.79", longitude: "" }, "shop");
    expect(state.updates).toHaveLength(0);

    await draft({ latitude: "-6.7924", longitude: "39.2083" }, "shop");
    expect(savedData()).toEqual({ latitude: "-6.7924000", longitude: "39.2083000" });
  });

  it("refuses a coordinate that is not a number", async () => {
    shopIsOpen();
    await expect(draft({ latitude: "here", longitude: "there" }, "shop")).resolves.toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(state.updates).toHaveLength(0);
  });

  it("does nothing when the seller has no application row", async () => {
    state.row = null;

    await expect(draft({ companyName: "Amina Foods" })).resolves.toEqual({
      ok: false,
      reason: "no-row",
    });
    expect(state.updates).toHaveLength(0);
  });

  it("refuses a row that belongs to another seller", async () => {
    state.row = { ...onboardingRow, ownerId: "someone-else" };

    await expect(draft({ companyName: "Amina Foods" })).resolves.toEqual({
      ok: false,
      reason: "no-row",
    });
    expect(state.updates).toHaveLength(0);
  });

  it("refuses shop drafts before the company step is complete", async () => {
    await expect(draft({ shopName: "Amina Foods" }, "shop")).resolves.toEqual({
      ok: false,
      reason: "step-closed",
    });
    expect(state.updates).toHaveLength(0);
  });

  it("refuses drafts on a row that has moved out of onboarding", async () => {
    state.row = { ...onboardingRow, status: "PENDING" };

    await expect(draft({ companyName: "Amina Foods" })).resolves.toEqual({
      ok: false,
      reason: "step-closed",
    });
  });

  it("reports a write that landed on no row as a failure", async () => {
    state.updateCount = 0;

    await expect(draft({ companyName: "Amina Foods" })).resolves.toEqual({
      ok: false,
      reason: "no-row",
    });
  });
});
