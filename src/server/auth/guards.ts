import "server-only";

import { redirect } from "next/navigation";

import { safeNextPath } from "@/lib/security/safe-redirect";

import {
  canOpenStep,
  currentOnboardingStep,
  onboardingHref,
  type OnboardingStep,
} from "@/features/vendors/onboarding";
import { canReadStudio } from "@/features/vendors/verification";
import {
  canOpenVerificationStep,
  currentVerificationFlowStep,
  evaluateVerificationProgress,
  verificationStepHref,
  type VerificationFlowStep,
} from "@/features/vendors/verification";
import { getVendorVerificationPack } from "@/features/vendors/queries";
import {
  canOpenCourierStep,
  courierOnboardingHref,
  currentCourierOnboardingStep,
  type CourierOnboardingStep,
} from "@/features/delivery/courier-onboarding";
import {
  courierResumeStep,
  courierStateOf,
  loadCourierOnboardingRow,
} from "@/server/delivery/courier-onboarding-row";

import type { Actor } from "./actor";
import {
  canApplyForVendor,
  canCheckout,
  canPerformAdminAction,
  isApprovedVendor,
  isVerifiedSeller,
} from "./policies";
import { getPendingSignIn, getSessionActor } from "./session";
import { getDatabase } from "@/server/db/client";

export async function requireActor(nextPath = "/account"): Promise<Actor> {
  const actor = await getSessionActor();

  if (!actor) {
    // A social session that has not entered its emailed code is signed out everywhere
    // except here, where it is sent back to the step that finishes it. The destination travels
    // with it: a seller who scanned a verification handoff on a phone that then asked them to sign
    // in with Google would otherwise arrive back at the studio overview with the one-time code
    // already burned on a page they never saw.
    if (await getPendingSignIn()) {
      redirect(`/verify-sign-in?next=${encodeURIComponent(safeNextPath(nextPath, "/account"))}`);
    }

    redirect(`/sign-in?next=${encodeURIComponent(safeNextPath(nextPath, "/account"))}`);
  }

  return actor;
}

export async function requireCustomer(nextPath = "/checkout"): Promise<Actor> {
  const actor = await requireActor(nextPath);

  if (!canCheckout(actor)) {
    redirect("/account?denied=checkout");
  }

  return actor;
}

export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor("/admin/vendors");

  if (!canPerformAdminAction(actor)) {
    redirect("/account?denied=admin");
  }

  return actor;
}

export async function requireApprovedVendor(
  nextPath = "/vendor",
): Promise<{ actor: Actor; vendorId: string }> {
  const actor = await requireActor(nextPath);

  if (actor.role === "ADMIN") {
    redirect("/admin/products");
  }

  if (!isApprovedVendor(actor) || !actor.vendor) {
    // /vendor dispatches on the seller's real state: onboarding, in review, appeal, suspension.
    redirect("/vendor");
  }

  if (!isVerifiedSeller(actor)) {
    redirect("/vendor/onboarding/verification");
  }

  return { actor, vendorId: actor.vendor.id };
}

/**
 * Read access to the seller studio.
 *
 * A seller whose pack is with the review team, or who was refused, still has a shop and still has
 * things to fix — the dashboard is where they see what they sent and what is missing. This opens
 * that view without opening trading: every action that publishes a listing, prices an item, ships
 * an order or moves money still calls `requireApprovedVendor()` or `isVerifiedSeller()`, so a
 * pending seller reading their own numbers cannot turn a read door into a trading one.
 */
export async function requireVendorStudioRead(
  nextPath = "/vendor",
): Promise<{ actor: Actor; vendorId: string; canTrade: boolean }> {
  const actor = await requireActor(nextPath);

  if (actor.role === "ADMIN") {
    redirect("/admin/products");
  }

  if (!actor.vendor) {
    redirect(canApplyForVendor(actor) ? "/vendor/onboarding" : "/account?denied=vendor");
  }

  // A suspended shop keeps nothing, not even the read view. /vendor is where that seller is
  // told, and it stays the only screen that explains a suspension.
  if (!canReadStudio(actor.vendor)) {
    redirect("/vendor");
  }

  return {
    actor,
    vendorId: actor.vendor.id,
    canTrade: isApprovedVendor(actor) && isVerifiedSeller(actor),
  };
}

/**
 * Access rule for the four-step seller onboarding surface, including the in-review page.
 *
 * Skipping is refused from the persisted step timestamps, never from a query string, so a
 * seller cannot reach verification by typing the URL. A shop that is already approved and
 * verified has no reason to be here and is sent to its dashboard.
 *
 * `returnTo` is the address the visitor actually asked for, query included. A signed-out phone
 * that scanned a verification handoff QR only carries its single-use token in `?handoff=`, so a
 * bare step path would drop it through the sign-in redirect and the code would expire unseen.
 */
export async function requireOnboardingAccess(
  step: OnboardingStep,
  returnTo = `/vendor/onboarding/${step}`,
) {
  const actor = await requireActor(returnTo);
  const database = getDatabase();

  if (actor.role === "ADMIN") {
    redirect("/admin/vendors");
  }

  const vendor = await database.vendor.findUnique({
    where: { ownerId: actor.id },
    select: {
      id: true,
      status: true,
      verificationStatus: true,
      companyName: true,
      name: true,
      slug: true,
      // The note an administrator wrote is part of the gate's answer, not an extra read: step four
      // has to show a refused seller *why*, and this row is already in flight.
      reviewNote: true,
      companyCompletedAt: true,
      shopCompletedAt: true,
      verificationSubmittedAt: true,
    },
  });

  if (!vendor) {
    // Only the first step can create the row, and only for a customer who may apply.
    if (step !== "company" || !canApplyForVendor(actor)) {
      redirect("/account?denied=vendor");
    }

    return { actor, vendor: null };
  }

  if (vendor.status === "APPROVED") {
    // Steps two and three stay editable for a live shop: they are the only place these
    // details are entered. Step four reopens only when a decision is still outstanding.
    if (step !== "verification") {
      return { actor, vendor };
    }
    if (vendor.verificationStatus === "APPROVED") {
      redirect("/vendor");
    }
    return { actor, vendor };
  }

  if (vendor.status === "PENDING") {
    redirect("/vendor/onboarding/review");
  }

  if (vendor.status === "REJECTED" || vendor.status === "SUSPENDED") {
    redirect("/vendor");
  }

  const resume = currentOnboardingStep(vendor);
  if (!canOpenStep(step, vendor)) {
    redirect(resume === "review" ? "/vendor/onboarding/review" : onboardingHref(resume));
  }

  return { actor, vendor };
}

/**
 * Access rule for one page of step four.
 *
 * The question is asked in two halves on purpose. `requireOnboardingAccess()` decides whether the
 * verification step is open at all — an approved-and-verified shop has no business here, and a pack
 * with the review team belongs on the in-review page. This function then decides which capture of it
 * may be read, from the same `vendor_documents` rows the progress bar counts, so typing
 * `/vendor/onboarding/verification/selfie` cannot skip a national ID that was never photographed.
 *
 * Both halves read persisted facts, never a query string: the seller who closes a tab mid-capture,
 * loses a phone, or finishes on a different device is returned to the first capture genuinely owed.
 */
export async function requireVerificationStepAccess(
  step: VerificationFlowStep,
  returnTo = verificationStepHref(step),
) {
  const access = await requireOnboardingAccess("verification", returnTo);
  const { actor, vendor } = access;
  const pack = await getVendorVerificationPack(actor.id);

  if (!vendor || !pack) {
    // No shop row means no captures can exist. The company step is what creates the row, and the
    // outer guard has already sent an eligible applicant there.
    redirect("/vendor/onboarding/company");
  }

  const progress = evaluateVerificationProgress(pack.documents, pack);
  const resume = currentVerificationFlowStep(progress);

  if (!canOpenVerificationStep(step, progress)) {
    redirect(verificationStepHref(resume));
  }

  return { actor, vendor, pack, progress, resume };
}

export async function requireCourier(
  nextPath = "/courier",
): Promise<{ actor: Actor; courierId: string }> {
  const actor = await requireActor(nextPath);

  if (actor.role !== "COURIER") {
    // A buyer who already started courier registration keeps a courier row and only gains
    // the COURIER role when they submit it: send them back to the step that finishes the
    // registration instead of a dead end that reads as "no access".
    if (actor.role === "CUSTOMER") {
      const row = await loadCourierOnboardingRow(actor.id);
      if (row) {
        redirect(
          courierOnboardingHref(
            row.applicationStatus === "DRAFT" ? courierResumeStep(row) : "review",
          ),
        );
      }
    }
    redirect("/account?denied=courier");
  }

  const database = getDatabase();
  const courier = await database.courierProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true, status: true },
  });

  if (!courier) {
    redirect("/courier/register");
  }

  return { actor, courierId: courier.id };
}

/**
 * The first registration page is the one page an anonymous visitor may open, because creating the
 * account is what happens there. Everything after it belongs to a signed-in applicant.
 *
 * An applicant who already has a courier file is sent onward to the step they are genuinely on, so
 * the account page cannot be used to open a second application for the same person.
 */
export async function requireCourierAccountAccess() {
  const actor = await getSessionActor();

  if (actor && actor.role !== "CUSTOMER" && actor.role !== "COURIER") {
    redirect("/account?denied=courier");
  }

  if (!actor) return { actor: null, row: null };

  const row = await loadCourierOnboardingRow(actor.id);
  if (row) {
    redirect(
      courierOnboardingHref(row.applicationStatus === "DRAFT" ? courierResumeStep(row) : "review"),
    );
  }

  return { actor, row: null };
}

/**
 * Read the review page for either state it can be in: an applicant still completing DRAFT, or one
 * whose application has already gone to the review team. Unlike the step pages it must not refuse a
 * submitted application, because that is exactly what this screen exists to show.
 */
export async function requireCourierReviewAccess() {
  const actor = await requireActor("/courier/register/review");

  if (actor.role !== "CUSTOMER" && actor.role !== "COURIER") {
    redirect("/account?denied=courier");
  }

  const row = await loadCourierOnboardingRow(actor.id);
  if (!row) {
    redirect("/courier/register/account");
  }

  return { actor, row };
}

/**
 * Read access to the courier registration surface.
 *
 * `returnTo` lets the verification page keep a scanned handoff token inside the sign-in destination,
 * exactly like the seller selfie step: a phone that walks away from a desk with a QR has nothing but
 * `?handoff=` to identify itself, so the token must survive the login redirect to still be spendable.
 */
export async function requireCourierOnboardingAccess(
  step: CourierOnboardingStep,
  returnTo?: string,
) {
  const actor = await requireActor(returnTo ?? courierOnboardingHref(step));

  if (actor.role !== "CUSTOMER" && actor.role !== "COURIER") {
    redirect("/account?denied=courier");
  }

  const row = await loadCourierOnboardingRow(actor.id);

  if (row && row.applicationStatus !== "DRAFT") {
    redirect("/courier/register/review");
  }

  const state = courierStateOf(row);
  const resume = currentCourierOnboardingStep(state);

  if (!canOpenCourierStep(step, state)) {
    redirect(courierOnboardingHref(resume));
  }

  return { actor, row };
}

export async function requireApprovedCourier(
  nextPath = "/courier",
): Promise<{ actor: Actor; courierId: string }> {
  const { actor, courierId } = await requireCourier(nextPath);

  const database = getDatabase();
  const courier = await database.courierProfile.findUnique({
    where: { id: courierId },
    select: { status: true },
  });

  if (!courier || courier.status !== "APPROVED") {
    redirect("/courier?denied=notApproved");
  }

  if (actor.status !== "ACTIVE") {
    redirect("/courier?denied=suspended");
  }

  return { actor, courierId };
}

export async function requireDeliveryCompany(
  nextPath = "/courier/company",
): Promise<{ actor: Actor; companyId: string }> {
  const actor = await requireActor(nextPath);

  if (actor.role !== "DELIVERY_COMPANY") {
    redirect("/account?denied=company");
  }

  const database = getDatabase();
  const company = await database.deliveryCompany.findUnique({
    where: { userId: actor.id },
    select: { id: true, status: true },
  });

  if (!company) {
    redirect("/courier/company/register");
  }

  return { actor, companyId: company.id };
}

export async function requireApprovedDeliveryCompany(
  nextPath = "/courier/company",
): Promise<{ actor: Actor; companyId: string }> {
  const { actor, companyId } = await requireDeliveryCompany(nextPath);

  const database = getDatabase();
  const company = await database.deliveryCompany.findUnique({
    where: { id: companyId },
    select: { status: true },
  });

  if (!company || company.status !== "APPROVED") {
    redirect("/courier/company?denied=notApproved");
  }

  if (actor.status !== "ACTIVE") {
    redirect("/courier/company?denied=suspended");
  }

  return { actor, companyId };
}
