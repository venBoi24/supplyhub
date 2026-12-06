import "server-only";

import { firstFieldErrors } from "@/features/identity/form-state";
import type { OnboardingStep } from "@/features/vendors/onboarding";
import { createCompanyDraftSchema, createShopDraftSchema } from "@/features/vendors/validation";
import type { Translator } from "@/i18n/dictionary";
import { logger } from "@/lib/logging/logger";
import { getDatabase } from "@/server/db/client";

import { loadOnboardingRow, stepGateFailure } from "./onboarding-row";

/**
 * The auto-save channel for seller onboarding.
 *
 * Three rules separate a draft from a completed step, and they are the reason this is its own
 * module instead of a flag on the step actions:
 *
 * 1. A draft never stamps `companyCompletedAt`, `shopCompletedAt`, `verificationSubmittedAt`,
 *    `status` or `verificationStatus`. Those columns are the onboarding state machine
 *    (`features/vendors/onboarding.ts` derives the step from them alone), so a draft that touched
 *    one would move a seller forward — or open the next step — just because they started typing.
 * 2. A draft never deletes. A field that is missing, blank or rejected keeps whatever the
 *    database already holds, so a cleared input mid-thought cannot empty a saved profile. Only the
 *    validated `Continue` submit decides what an intentional blank means.
 * 3. A draft writes field by field, so the newest value for each column wins on its own. Two tabs
 *    or a retried request therefore converge on the latest typing instead of rolling one column
 *    back to the state of another.
 */

export type OnboardingDraftStep = Extract<OnboardingStep, "company" | "shop">;

export type DraftOutcome =
  | { ok: true; savedAt: string; changed: string[] }
  | {
      ok: false;
      reason: "no-row" | "step-closed" | "invalid";
      fieldErrors?: Record<string, string>;
    };

/** Nothing a browser may send to itself twice a second should need a schema this forgiving. */
const DRAFT_KEYS_BY_STEP: Record<OnboardingDraftStep, readonly string[]> = {
  company: [
    "companyName",
    "businessType",
    "businessTypeOther",
    "businessDescription",
    "additionalDetails",
    "departmentIds",
  ],
  shop: ["shopName", "shopPhone", "shopDescription", "address", "latitude", "longitude"],
};

function keepsOnlyKnownValues(step: OnboardingDraftStep, values: Record<string, unknown>) {
  const picked: Record<string, unknown> = {};
  for (const key of DRAFT_KEYS_BY_STEP[step]) {
    if (key in values) picked[key] = values[key];
  }
  return picked;
}

/** The `business type: Other` free text is what the profile shows, exactly as step two stores it. */
function resolveBusinessType(
  businessType?: string,
  businessTypeOther?: string,
): string | undefined {
  if (businessType === "Other") {
    const other = businessTypeOther?.trim();
    return other ? other : undefined;
  }
  return businessType?.trim() || undefined;
}

/** Empty string means "not typed yet" here, never "erase the column". */
function text(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export async function applyOnboardingDraft(input: {
  actorId: string;
  step: OnboardingDraftStep;
  values: Record<string, unknown>;
  t: Translator;
}): Promise<DraftOutcome> {
  const { actorId, step, t } = input;
  const row = await loadOnboardingRow(actorId);

  // A draft never opens an application. The account step creates the row, and a seller who has no
  // row has nothing to auto-save into.
  if (!row || row.ownerId !== actorId) return { ok: false, reason: "no-row" };
  if (stepGateFailure(step, row)) return { ok: false, reason: "step-closed" };

  const values = keepsOnlyKnownValues(step, input.values);
  const schema = step === "company" ? createCompanyDraftSchema(t) : createShopDraftSchema(t);
  const parsed = schema.safeParse(values);

  if (!parsed.success) {
    return { ok: false, reason: "invalid", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const database = getDatabase();
  const data: Record<string, unknown> = {};
  let departmentWrite: string[] | null = null;

  if (step === "company") {
    const draft = parsed.data as {
      companyName?: string;
      businessType?: string;
      businessTypeOther?: string;
      businessDescription?: string;
      additionalDetails?: string;
      departmentIds?: string[];
    };

    const companyName = text(draft.companyName);
    if (companyName) data.companyName = companyName;

    const businessType = resolveBusinessType(draft.businessType, draft.businessTypeOther);
    if (businessType) data.businessType = businessType;

    const description = text(draft.businessDescription);
    if (description) data.businessDescription = description;

    const additional = text(draft.additionalDetails);
    if (additional) data.additionalInfo = additional;

    if (draft.departmentIds) {
      const unique = [...new Set(draft.departmentIds)];
      const stored = await database.vendor.findUnique({
        where: { id: row.id },
        select: { intendedCategories: true },
      });

      // Rewriting the join rows on every keystroke burst would be churn, and an empty selection is
      // "nothing chosen yet" rather than a request to clear the seller's departments.
      const same =
        !!stored &&
        stored.intendedCategories.length === unique.length &&
        unique.every((id) => stored.intendedCategories.includes(id));

      if (unique.length > 0 && !same) {
        // Read before the transaction opens: in development the pool holds one connection, and an
        // interactive transaction keeps its connection for the whole block.
        const active = await database.category.count({
          where: { id: { in: unique }, status: "ACTIVE" },
        });

        if (active !== unique.length) {
          return {
            ok: false,
            reason: "invalid",
            fieldErrors: { departmentIds: t("studio.errors.departmentsInactive") },
          };
        }

        data.intendedCategories = unique;
        departmentWrite = unique;
      }
    }
  } else {
    const draft = parsed.data as {
      shopName?: string;
      shopPhone?: string;
      shopDescription?: string;
      address?: string;
      latitude?: string;
      longitude?: string;
    };

    // The studio title is the shop name, so a typed shop name owns it from now on. The company
    // step no longer reseeds `name` once that has happened.
    const shopName = text(draft.shopName);
    if (shopName) data.name = shopName;

    const phone = text(draft.shopPhone);
    if (phone) data.contactPhone = phone;

    const description = text(draft.shopDescription);
    if (description) data.description = description;

    const address = text(draft.address);
    if (address) {
      data.address = address;
      data.location = address;
    }

    // Both coordinates come from one map drop, so one without the other is a partial write and is
    // skipped instead of guessed at.
    if (draft.latitude && draft.longitude) {
      const lat = Number(draft.latitude);
      const lng = Number(draft.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        data.latitude = lat.toFixed(7);
        data.longitude = lng.toFixed(7);
      }
    }
  }

  const keys = Object.keys(data);
  if (keys.length === 0 && !departmentWrite) {
    // Nothing was typed that this channel is allowed to keep. Report a quiet success so the form
    // does not show a failure for an empty draft, and write nothing.
    return { ok: true, savedAt: new Date().toISOString(), changed: [] };
  }

  // One transaction for the department rows and the vendor columns: a completed step submit that
  // races this write replaces the same rows, and serialising them keeps the pair consistent.
  const updated = await database.$transaction(async (transaction) => {
    if (departmentWrite) {
      await transaction.vendorDepartment.deleteMany({ where: { vendorId: row.id } });
      await transaction.vendorDepartment.createMany({
        data: departmentWrite.map((categoryId) => ({ vendorId: row.id, categoryId })),
      });
    }

    const result = await transaction.vendor.updateMany({
      // Re-checked in the write itself: the id came from a lookup on the caller's own user id, and
      // this is the backstop against a row that moved owner between the read and the update.
      where: { id: row.id, ownerId: actorId },
      data,
    });

    return result.count;
  });

  if (updated !== 1) return { ok: false, reason: "no-row" };

  logger.info("vendor.onboarding_draft_saved", { actorId, vendorId: row.id, step, fields: keys });
  return { ok: true, savedAt: new Date().toISOString(), changed: keys };
}
