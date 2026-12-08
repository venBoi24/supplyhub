import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { VendorStatus, VendorVerificationStatus } from "@/generated/prisma/enums";
import {
  canOpenStep,
  type OnboardingState,
  type OnboardingStep,
} from "@/features/vendors/onboarding";
import { needsResubmission } from "@/features/vendors/verification";
import { getDatabase } from "@/server/db/client";

/**
 * The onboarding row both the step forms and the draft endpoint read. It lives here, rather than
 * inside `features/vendors/onboarding-actions.ts`, because that module is a `"use server"` file —
 * every export of it becomes a callable endpoint, and a row loader or a gate predicate has no
 * business being reachable from a browser.
 */

export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export const onboardingSelect = {
  id: true,
  ownerId: true,
  status: true,
  name: true,
  slug: true,
  companyName: true,
  verificationStatus: true,
  companyCompletedAt: true,
  shopCompletedAt: true,
  verificationSubmittedAt: true,
} as const;

export type OnboardingRow = {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  companyName: string | null;
  status: VendorStatus;
  verificationStatus: VendorVerificationStatus;
} & OnboardingState;

/**
 * Ownership is expressed by the lookup itself: `ownerId` is the caller's own user id, so there is
 * no query here that can return another seller's application.
 */
export async function loadOnboardingRow(ownerId: string): Promise<OnboardingRow | null> {
  return getDatabase().vendor.findUnique({ where: { ownerId }, select: onboardingSelect });
}

export function stateOf(row: OnboardingRow): OnboardingState {
  return {
    companyCompletedAt: row.companyCompletedAt,
    shopCompletedAt: row.shopCompletedAt,
    verificationSubmittedAt: row.verificationSubmittedAt,
  };
}

/**
 * Steps are re-checked on every write as well as in the page. A page guard only stops someone
 * typing a URL; this stops a crafted form post or a scripted fetch, which are the requests the
 * server has to distrust.
 *
 * An approved shop keeps editing its company and shop details from the same two steps — that is
 * where those fields live now — but verification only reopens when an administrator has asked for
 * the documents again.
 */
export function stepGateFailure(target: OnboardingStep, row: OnboardingRow | null): boolean {
  if (!row) return target !== "company";

  // An administrator asking for one specific capture back outranks whichever lifecycle the shop is
  // in, including an approved one: the answer to "may I open the verification step" is yes, because
  // somebody with review rights asked for it.
  if (target === "verification" && needsResubmission(row)) return false;

  if (row.status === "ONBOARDING") return !canOpenStep(target, stateOf(row));
  if (row.status === "APPROVED") {
    return target === "verification" && row.verificationStatus === "APPROVED";
  }

  return true;
}
